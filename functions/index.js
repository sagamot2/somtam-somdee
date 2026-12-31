"use strict";

const { createHash, randomBytes } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { setGlobalOptions } = require("firebase-functions/v2");
const { HttpsError, onCall } = require("firebase-functions/v2/https");

setGlobalOptions({ region: "asia-southeast1", maxInstances: 10 });

initializeApp({
    databaseURL: "https://somtam-da7ab-default-rtdb.asia-southeast1.firebasedatabase.app"
});

const database = getDatabase();
const ADMIN_UID = "J7VBjsDwIBNw9NEJgwZQIhw5AXt2";
const TIME_ZONE = "Asia/Bangkok";
const MAX_ITEM_QUANTITY = 99;
const MAX_ORDER_TOTAL = 1000000;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_ORDERS_PER_IP_PER_WINDOW = 30;
const TRACKING_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_STORE_SETTINGS = Object.freeze({
    acceptingOrders: false,
    openingTime: "10:00",
    closingTime: "22:00",
    prepMinutes: 30,
    slotMinutes: 15,
    maxOrdersPerSlot: 0
});

// Keep these prices in sync with public/menu-data.js.
const MENU_PRICES = Object.freeze({
    "เหลาปูม้า+กุ้งสด+หอยแครง": 180,
    "เหลาปูม้า+กุ้งสด": 160,
    "เหลาปูม้า+หอยแครง": 170,
    "เหลาปูม้า+หอยโข่ง": 160,
    "เหลาหอยแครง/หอยโข่ง": 110,
    "เหลากุ้งสด/กุ้งสุก": 100,
    "เหลาหอยแครง+กุ้งสด": 130,
    "ตำปูม้า+หอยแครง+กุ้งสด": 160,
    "ตำปูม้า+หอยแครง": 140,
    "ตำปูม้า+กุ้งสด": 130,
    "ตำกุ้งสด+หอยแครง": 100,
    "ตำปูม้าสด": 90,
    "ตำหอยแครง": 80,
    "ตำหอยโข่ง": 60,
    "ตำกุ้งสด/กุ้งสุก": 70,
    "ตำทะเลน้อย": 60,
    "ตำปูปลาร้า": 40,
    "ตำลาว": 40,
    "ตำไทย": 40,
    "ตำโคราช": 40,
    "ตำแตง": 40,
    "ตำถั่วฝักยาว": 50,
    "ตำป่า": 50,
    "ตำมั่ว": 50,
    "ตำเส้นแก้ว": 50,
    "ตำป่าเส้นแก้ว/ขนมจีน": 55,
    "ตำซั่วขนมจีน": 45,
    "ตำผลไม้": 50,
    "ตำข้าวโพด": 50,
    "ตำมะม่วง": 50,
    "ตำส้มโอ": 50,
    "ตำกระท้อน": 60,
    "ไข่เค็ม": 12,
    "ไข่เยี่ยวม้า": 12,
    "หมูยอ": 10,
    "หอยดอง": 20,
    "ขนมจีน": 5
});

const FLAVORS = new Set(["", "ไทย หวานเปรี้ยว", "ลาว มั่วปลาร้า", "ไม่ใส่น้ำตาล"]);
const SPICE_LEVELS = new Set(["ไม่เผ็ด", "เผ็ดน้อย", "เผ็ดกลาง", "เผ็ด", "เผ็ดมาก", "ไม่พริก"]);
const PAYMENT_METHODS = new Set(["เงินสด", "โอนหน้าร้าน"]);

function isDateKey(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function bangkokDate(date) {
    const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        timeZone: TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(date).map(({ type, value }) => [type, value]));
    return values.year + "-" + values.month + "-" + values.day;
}

function bangkokParts(date) {
    const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        timeZone: TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(date).map(({ type, value }) => [type, value]));
    const hour = Number(values.hour);
    const minute = Number(values.minute);
    return {
        year: Number(values.year),
        month: Number(values.month),
        day: Number(values.day),
        dateKey: values.year + "-" + values.month + "-" + values.day,
        minutes: hour * 60 + minute
    };
}

function queueResetTargetDate(date) {
    const parts = bangkokParts(date);
    const target = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
    if (parts.minutes < 23 * 60) target.setUTCDate(target.getUTCDate() - 1);
    return target.toISOString().slice(0, 10);
}

function normalizeCounter(value) {
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 && number <= 9999 ? number : 0;
}

function normalizeQueueState(value, today) {
    return {
        lastOrderNumber: normalizeCounter(value && value.lastOrderNumber),
        initializedDate: isDateKey(value && value.initializedDate) ? value.initializedDate : today,
        lastResetDate: isDateKey(value && value.lastResetDate) ? value.lastResetDate : "",
        updatedAt: Number.isFinite(value && value.updatedAt) ? value.updatedAt : Date.now()
    };
}

function isDailyResetDue(state, targetDate) {
    const initializedDate = isDateKey(state.initializedDate) ? state.initializedDate : targetDate;
    const lastResetDate = isDateKey(state.lastResetDate) ? state.lastResetDate : "";
    return targetDate >= initializedDate && targetDate > lastResetDate;
}

async function ensureQueueState(now) {
    const queueStateRef = database.ref("queueState");
    const existing = await queueStateRef.once("value");
    if (existing.exists()) return;

    const legacySnapshot = await database.ref("lastOrderNumber").once("value");
    const legacyCounter = normalizeCounter(legacySnapshot.val());
    const today = bangkokDate(now);
    const result = await queueStateRef.transaction(current => {
        if (current && typeof current === "object") return current;
        return {
            lastOrderNumber: legacyCounter,
            initializedDate: today,
            lastResetDate: "",
            updatedAt: now.getTime()
        };
    }, undefined, false);
    if (!result.committed) throw new HttpsError("internal", "ไม่สามารถเตรียมระบบเลขคิวได้");
}

function requireString(value, label, maxLength, allowEmpty) {
    if (typeof value !== "string") {
        throw new HttpsError("invalid-argument", "ข้อมูล" + label + "ไม่ถูกต้อง");
    }
    const normalized = value.trim();
    if ((!allowEmpty && !normalized) || normalized.length > maxLength) {
        throw new HttpsError("invalid-argument", "ข้อมูล" + label + "ไม่ถูกต้อง");
    }
    return normalized;
}

function normalizeOrder(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new HttpsError("invalid-argument", "ข้อมูลคำสั่งซื้อไม่ถูกต้อง");
    }

    const name = requireString(data.name, "ชื่อลูกค้า", 60, false);
    const spice = requireString(data.spice, "ระดับความเผ็ด", 20, false);
    const paymentMethod = requireString(data.paymentMethod, "วิธีชำระเงิน", 30, false);
    const pickupAt = requireString(data.pickupAt, "เวลารับอาหาร", 40, false);
    const flavor = data.flavor === undefined ? "" : requireString(data.flavor, "รสชาติ", 40, true);
    const extraNote = data.extraNote === undefined ? "" : requireString(data.extraNote, "หมายเหตุ", 250, true);

    if (!SPICE_LEVELS.has(spice)) throw new HttpsError("invalid-argument", "กรุณาเลือกระดับความเผ็ดจากตัวเลือก");
    if (!FLAVORS.has(flavor)) throw new HttpsError("invalid-argument", "ตัวเลือกรสชาติไม่ถูกต้อง");
    if (!PAYMENT_METHODS.has(paymentMethod)) throw new HttpsError("invalid-argument", "วิธีชำระเงินไม่ถูกต้อง");
    if (Number.isNaN(Date.parse(pickupAt))) throw new HttpsError("invalid-argument", "เวลารับอาหารไม่ถูกต้อง");
    if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > Object.keys(MENU_PRICES).length) {
        throw new HttpsError("invalid-argument", "รายการอาหารไม่ถูกต้อง");
    }

    const seen = new Set();
    let total = 0;
    const items = data.items.map(item => {
        if (!item || typeof item !== "object" || Array.isArray(item) ||
            Object.keys(item).some(key => key !== "name" && key !== "qty")) {
            throw new HttpsError("invalid-argument", "รายการอาหารไม่ถูกต้อง");
        }
        const itemName = item.name;
        const quantity = item.qty;
        if (typeof itemName !== "string" || !Object.hasOwn(MENU_PRICES, itemName) ||
            !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY || seen.has(itemName)) {
            throw new HttpsError("invalid-argument", "รายการอาหารหรือจำนวนไม่ถูกต้อง");
        }
        seen.add(itemName);
        const price = MENU_PRICES[itemName];
        total += price * quantity;
        return { name: itemName, qty: quantity, price };
    });

    if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_ORDER_TOTAL) {
        throw new HttpsError("invalid-argument", "ยอดคำสั่งซื้อเกินขอบเขตที่ระบบรับได้");
    }
    const note = [
        flavor ? "รสชาติ: " + flavor : "",
        "ระดับความเผ็ด: " + spice,
        extraNote ? "หมายเหตุเพิ่มเติม: " + extraNote : ""
    ].filter(Boolean).join(" | ");
    return { name, items, total, paymentMethod, flavor, spice, extraNote, note, pickupAt };
}

function isSoldOut(value) {
    return value === false || value === "soldOut" || value === "sold-out" ||
        value === "หมด" || value === "หมดแล้ว";
}

async function ensureItemsAvailable(items) {
    const snapshot = await database.ref("menuAvailability").once("value");
    const availability = snapshot.val() || {};
    const soldOutNames = items.filter(item => {
        const key = Buffer.from(item.name, "utf8").toString("hex");
        const status = Object.hasOwn(availability, key) ? availability[key] : availability[item.name];
        return isSoldOut(status);
    }).map(item => item.name);
    if (soldOutNames.length) throw new HttpsError("failed-precondition", "เมนูหมดแล้ว: " + soldOutNames.join("、"));
}

function clientIp(request) {
    const rawRequest = request.rawRequest;
    const ip = rawRequest && (rawRequest.ip || (rawRequest.socket && rawRequest.socket.remoteAddress));
    return typeof ip === "string" ? ip.trim().slice(0, 128) : "";
}

async function enforceOrderRateLimit(request) {
    const ip = clientIp(request);
    if (!ip) return;
    const key = createHash("sha256").update(ip).digest("hex");
    const rateLimitRef = database.ref("orderRateLimits/" + key);
    const now = Date.now();
    let requestRateLimited = false;
    const limit = await rateLimitRef.transaction(current => {
        requestRateLimited = false;
        if (!current || !Number.isFinite(current.windowStart) || !Number.isInteger(current.count) ||
            now < current.windowStart || now - current.windowStart >= RATE_WINDOW_MS) {
            return { windowStart: now, count: 1 };
        }
        if (current.count >= MAX_ORDERS_PER_IP_PER_WINDOW) {
            requestRateLimited = true;
            return;
        }
        return { windowStart: current.windowStart, count: current.count + 1 };
    }, undefined, false);
    if (!limit.committed) {
        if (requestRateLimited) throw new HttpsError("resource-exhausted", "ส่งออเดอร์ถี่เกินไป กรุณารอสักครู่");
        throw new HttpsError("unavailable", "เชื่อมต่อฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่");
    }
}

function requireAdmin(request) {
    if (!request.auth || request.auth.uid !== ADMIN_UID) {
        throw new HttpsError("permission-denied", "เฉพาะผู้ดูแลร้านเท่านั้นที่ทำรายการนี้ได้");
    }
}

function validClockTime(value) {
    return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function normalizeStoreSettings(value) {
    const source = value && typeof value === "object" ? value : {};
    return {
        acceptingOrders: source.acceptingOrders === true,
        openingTime: validClockTime(source.openingTime) ? source.openingTime : DEFAULT_STORE_SETTINGS.openingTime,
        closingTime: validClockTime(source.closingTime) ? source.closingTime : DEFAULT_STORE_SETTINGS.closingTime,
        prepMinutes: Number.isInteger(source.prepMinutes) && source.prepMinutes >= 5 && source.prepMinutes <= 180
            ? source.prepMinutes : DEFAULT_STORE_SETTINGS.prepMinutes,
        slotMinutes: [15, 30, 60].includes(source.slotMinutes) ? source.slotMinutes : DEFAULT_STORE_SETTINGS.slotMinutes,
        maxOrdersPerSlot: Number.isInteger(source.maxOrdersPerSlot) &&
            source.maxOrdersPerSlot >= 0 && source.maxOrdersPerSlot <= 200
            ? source.maxOrdersPerSlot : DEFAULT_STORE_SETTINGS.maxOrdersPerSlot
    };
}

async function readStoreSettings() {
    const snapshot = await database.ref("storeSettings").once("value");
    return normalizeStoreSettings(snapshot.val());
}

function validateStoreSettings(data) {
    if (!data || typeof data !== "object" || typeof data.acceptingOrders !== "boolean" ||
        !validClockTime(data.openingTime) || !validClockTime(data.closingTime) ||
        data.closingTime <= data.openingTime ||
        !Number.isInteger(data.prepMinutes) || data.prepMinutes < 5 || data.prepMinutes > 180 ||
        ![15, 30, 60].includes(data.slotMinutes) ||
        !Number.isInteger(data.maxOrdersPerSlot) || data.maxOrdersPerSlot < 0 || data.maxOrdersPerSlot > 200) {
        throw new HttpsError("invalid-argument", "กรุณาตรวจสอบเวลาเปิด-ปิด เวลาเตรียม และจำนวนออเดอร์ต่อรอบ");
    }
    return {
        acceptingOrders: data.acceptingOrders,
        openingTime: data.openingTime,
        closingTime: data.closingTime,
        prepMinutes: data.prepMinutes,
        slotMinutes: data.slotMinutes,
        maxOrdersPerSlot: data.maxOrdersPerSlot
    };
}

function clockMinutes(value) {
    const parts = value.split(":").map(Number);
    return parts[0] * 60 + parts[1];
}

function displayClock(minutes) {
    return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
}

function pickupSlotValue(parts, minutes) {
    const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, Math.floor(minutes / 60), minutes % 60);
    return new Date(localAsUtc - 7 * 60 * 60 * 1000).toISOString();
}

function pickupSlotKey(parts, minutes) {
    return parts.dateKey + "_" + displayClock(minutes).replace(":", "");
}

function buildPickupSlotCandidates(settings, now) {
    const parts = bangkokParts(now);
    const opening = clockMinutes(settings.openingTime);
    const closing = clockMinutes(settings.closingTime);
    if (!settings.acceptingOrders || closing <= opening || parts.minutes < opening || parts.minutes >= closing) return [];

    const interval = settings.slotMinutes;
    const firstSlot = Math.max(
        Math.ceil(opening / interval) * interval,
        Math.ceil((parts.minutes + settings.prepMinutes) / interval) * interval
    );
    const lastSlot = closing - interval;
    const candidates = [];
    for (let minute = firstSlot; minute <= lastSlot && candidates.length < 12; minute += interval) {
        candidates.push({
            value: pickupSlotValue(parts, minute),
            key: pickupSlotKey(parts, minute),
            label: displayClock(minute) + "–" + displayClock(minute + interval)
        });
    }
    return candidates;
}

async function loadOrderOptions(settings, now = new Date()) {
    const currentSettings = settings || await readStoreSettings();
    const parts = bangkokParts(now);
    const opening = clockMinutes(currentSettings.openingTime);
    const closing = clockMinutes(currentSettings.closingTime);
    if (!currentSettings.acceptingOrders) {
        return { settings: currentSettings, acceptingOrders: false, slots: [], message: "ร้านยังปิดรับออเดอร์อยู่" };
    }
    if (closing <= opening || parts.minutes < opening || parts.minutes >= closing) {
        return {
            settings: currentSettings,
            acceptingOrders: false,
            slots: [],
            message: "ร้านเปิดรับออเดอร์เวลา " + currentSettings.openingTime + "–" + currentSettings.closingTime + " น."
        };
    }
    const candidates = buildPickupSlotCandidates(currentSettings, now);
    if (!candidates.length) {
        return { settings: currentSettings, acceptingOrders: false, slots: [], message: "วันนี้ไม่มีรอบรับอาหารเหลือแล้ว" };
    }
    const snapshots = await Promise.all(candidates.map(slot =>
        database.ref("pickupSlots/" + slot.key).once("value")
    ));
    const slots = candidates.filter((slot, index) => {
        const value = snapshots[index].val();
        const count = Math.max(0, Number(value && value.count) || 0);
        return currentSettings.maxOrdersPerSlot === 0 || count < currentSettings.maxOrdersPerSlot;
    });
    return {
        settings: currentSettings,
        acceptingOrders: slots.length > 0,
        slots,
        message: slots.length
            ? "เวลาเตรียมอาหารประมาณ " + currentSettings.prepMinutes + " นาที เลือกรอบรับได้ด้านล่าง"
            : "รอบรับอาหารเต็มแล้ว กรุณาลองใหม่ภายหลัง"
    };
}

function makeTrackingCode() {
    const bytes = randomBytes(12);
    let code = "";
    for (const byte of bytes) code += TRACKING_CHARACTERS[byte & 31];
    return code;
}

function formatTrackingCode(code) {
    return code.slice(0, 4) + "-" + code.slice(4, 8) + "-" + code.slice(8, 12);
}

function normalizeTrackingCode(value) {
    if (typeof value !== "string") throw new HttpsError("invalid-argument", "กรุณากรอกรหัสติดตาม 12 ตัวอักษร");
    const code = value.toUpperCase().replace(/[\s-]/g, "");
    if (code.length !== 12 || Array.from(code).some(character => !TRACKING_CHARACTERS.includes(character))) {
        throw new HttpsError("invalid-argument", "รหัสติดตามไม่ถูกต้อง");
    }
    return code;
}

function trackingCodeHash(code) {
    return createHash("sha256").update(code).digest("hex");
}

async function reservePickupSlot(slot, orderId, capacity) {
    const slotRef = database.ref("pickupSlots/" + slot.key);
    let full = false;
    const result = await slotRef.transaction(current => {
        full = false;
        const value = current && typeof current === "object" ? current : {};
        const reservations = value.reservations && typeof value.reservations === "object"
            ? { ...value.reservations } : {};
        if (reservations[orderId] === "held") return value;
        const count = Math.max(0, Number(value.count) || 0);
        if (capacity > 0 && count >= capacity) {
            full = true;
            return;
        }
        reservations[orderId] = "held";
        return { count: count + 1, reservations };
    }, undefined, false);
    if (!result.committed) {
        if (full) throw new HttpsError("resource-exhausted", "รอบรับนี้เพิ่งเต็ม กรุณาเลือกเวลาอื่น");
        throw new HttpsError("unavailable", "จองรอบรับไม่สำเร็จ กรุณาลองใหม่");
    }
}

async function releasePickupSlot(slotKey, orderId) {
    if (!slotKey) return;
    const slotRef = database.ref("pickupSlots/" + slotKey);
    const result = await slotRef.transaction(current => {
        if (!current || !current.reservations || current.reservations[orderId] !== "held") return;
        const reservations = { ...current.reservations, [orderId]: "released" };
        return { ...current, count: Math.max(0, (Number(current.count) || 0) - 1), reservations };
    }, undefined, false);
    if (!result.committed) {
        const latest = await slotRef.once("value");
        const value = latest.val();
        if (value && value.reservations && value.reservations[orderId] === "held") {
            throw new HttpsError("unavailable", "คืนโควตารอบรับไม่สำเร็จ กรุณาลองอีกครั้ง");
        }
    }
}

async function findTrackedOrder(value) {
    const code = normalizeTrackingCode(value);
    const hash = trackingCodeHash(code);
    const tracker = await database.ref("orderTracking/" + hash).once("value");
    const orderId = tracker.val() && tracker.val().orderId;
    if (!orderId) throw new HttpsError("not-found", "ไม่พบออเดอร์จากรหัสนี้");
    const snapshot = await database.ref("orders/" + orderId).once("value");
    const order = snapshot.val();
    if (!order || order.trackingCodeHash !== hash) throw new HttpsError("not-found", "ไม่พบออเดอร์จากรหัสนี้");
    return { code, hash, orderId, order };
}

function requireAdmin(request) {
    if (!request.auth || request.auth.uid !== ADMIN_UID) {
        throw new HttpsError("permission-denied", "เฉพาะผู้ดูแลร้านเท่านั้นที่ทำรายการนี้ได้");
    }
}

exports.getOrderOptions = onCall(async () => loadOrderOptions());

exports.updateStoreSettings = onCall(async request => {
    requireAdmin(request);
    const settings = validateStoreSettings(request.data);
    await database.ref("storeSettings").set(settings);
    return { settings };
});

exports.createOrder = onCall(async request => {
    const normalized = normalizeOrder(request.data);
    await enforceOrderRateLimit(request);
    await ensureItemsAvailable(normalized.items);

    const now = new Date();
    const nowMs = now.getTime();
    const today = bangkokDate(now);
    const resetTargetDate = queueResetTargetDate(now);
    const settings = await readStoreSettings();
    const options = await loadOrderOptions(settings, now);
    if (!options.acceptingOrders) throw new HttpsError("failed-precondition", options.message);
    const pickupSlot = options.slots.find(slot => slot.value === normalized.pickupAt);
    if (!pickupSlot) throw new HttpsError("failed-precondition", "รอบรับนี้ใช้ไม่ได้แล้ว กรุณาโหลดรอบรับใหม่");

    const orderRef = database.ref("orders").push();
    const orderId = orderRef.key;
    let trackingCode = "";
    let codeHash = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
        trackingCode = makeTrackingCode();
        codeHash = trackingCodeHash(trackingCode);
        const existing = await database.ref("orderTracking/" + codeHash).once("value");
        if (!existing.exists()) break;
        trackingCode = "";
    }
    if (!trackingCode) throw new HttpsError("internal", "สร้างรหัสติดตามไม่สำเร็จ");

    await reservePickupSlot(pickupSlot, orderId, settings.maxOrdersPerSlot);
    let orderSaved = false;
    try {
        await ensureQueueState(now);
        let queueNumber = null;
        const counterResult = await database.ref("queueState").transaction(current => {
            queueNumber = null;
            if (!current || typeof current !== "object") return;
            const state = normalizeQueueState(current, today);
            if (isDailyResetDue(state, resetTargetDate)) {
                state.lastOrderNumber = 0;
                state.lastResetDate = resetTargetDate;
            }
            queueNumber = state.lastOrderNumber >= 9999 ? 1 : state.lastOrderNumber + 1;
            state.lastOrderNumber = queueNumber;
            state.updatedAt = nowMs;
            return state;
        }, undefined, false);
        if (!counterResult.committed || !Number.isInteger(queueNumber)) {
            throw new HttpsError("internal", "ไม่สามารถสร้างหมายเลขคิวได้");
        }

        const pickupEnd = new Date(Date.parse(pickupSlot.value) + settings.slotMinutes * 60 * 1000).toISOString();
        const order = {
            orderNumber: queueNumber,
            name: normalized.name,
            items: normalized.items,
            total: normalized.total,
            paymentMethod: normalized.paymentMethod,
            note: normalized.note,
            status: "รอทำ",
            timestamp: nowMs,
            pickupAt: pickupSlot.value,
            pickupWindowEnd: pickupEnd,
            pickupSlotKey: pickupSlot.key,
            trackingCodeHash: codeHash
        };
        await database.ref().update({
            ["orders/" + orderId]: order,
            ["orderTracking/" + codeHash]: { orderId }
        });
        orderSaved = true;
        return { orderId, queueNumber, order, trackingCode: formatTrackingCode(trackingCode) };
    } catch (error) {
        if (!orderSaved) {
            try {
                const savedOrder = await orderRef.once("value");
                if (!savedOrder.exists()) await releasePickupSlot(pickupSlot.key, orderId);
            } catch (releaseError) {
                console.error("Could not release a failed pickup reservation", releaseError);
            }
        }
        throw error;
    }
});

exports.getOrderStatus = onCall(async request => {
    const tracked = await findTrackedOrder(request.data && request.data.trackingCode);
    return {
        orderId: tracked.orderId,
        orderNumber: tracked.order.orderNumber,
        status: tracked.order.status || "รอทำ",
        pickupAt: tracked.order.pickupAt || null,
        pickupWindowEnd: tracked.order.pickupWindowEnd || null,
        cancellable: tracked.order.status === "รอทำ"
    };
});

exports.cancelOrder = onCall(async request => {
    const tracked = await findTrackedOrder(request.data && request.data.trackingCode);
    const orderRef = database.ref("orders/" + tracked.orderId);
    const now = Date.now();
    let rejection = "";
    const result = await orderRef.transaction(current => {
        rejection = "";
        if (!current || current.trackingCodeHash !== tracked.hash) {
            rejection = "not-found";
            return;
        }
        if (current.status === "ยกเลิก") return current;
        if (current.status !== "รอทำ") {
            rejection = "failed-precondition";
            return;
        }
        return { ...current, status: "ยกเลิก", cancelledAt: now };
    }, undefined, false);

    if (!result.committed) {
        if (rejection === "not-found") throw new HttpsError("not-found", "ไม่พบออเดอร์จากรหัสนี้");
        if (rejection === "failed-precondition") {
            throw new HttpsError("failed-precondition", "ยกเลิกไม่ได้ เพราะร้านเริ่มทำออเดอร์แล้ว");
        }
        throw new HttpsError("unavailable", "ยกเลิกออเดอร์ไม่สำเร็จ กรุณาลองอีกครั้ง");
    }
    const order = result.snapshot.val();
    if (order && order.status === "ยกเลิก") await releasePickupSlot(order.pickupSlotKey, tracked.orderId);
    return { status: order && order.status };
});

exports.resetDailyQueue = onCall(async request => {
    requireAdmin(request);
    const now = new Date();
    const today = bangkokDate(now);
    const targetDate = queueResetTargetDate(now);
    await ensureQueueState(now);

    const queueStateRef = database.ref("queueState");
    const currentSnapshot = await queueStateRef.once("value");
    const current = currentSnapshot.val();
    if (!current || !isDailyResetDue(current, targetDate)) {
        return { reset: false, queueNumber: normalizeCounter(current && current.lastOrderNumber) };
    }

    let resetApplied = false;
    const result = await queueStateRef.transaction(state => {
        resetApplied = false;
        if (!state || !isDailyResetDue(state, targetDate)) return;
        resetApplied = true;
        const next = normalizeQueueState(state, today);
        next.lastOrderNumber = 0;
        next.lastResetDate = targetDate;
        next.updatedAt = now.getTime();
        return next;
    }, undefined, false);
    if (!result.committed) {
        const latest = await queueStateRef.once("value");
        const value = latest.val();
        return { reset: false, queueNumber: normalizeCounter(value && value.lastOrderNumber) };
    }
    const value = result.snapshot.val();
    return { reset: resetApplied, queueNumber: normalizeCounter(value && value.lastOrderNumber) };
});

exports.resetQueueNumber = onCall(async request => {
    requireAdmin(request);
    const now = new Date();
    await ensureQueueState(now);
    const result = await database.ref("queueState").transaction(current => {
        if (!current || typeof current !== "object") return;
        const state = normalizeQueueState(current, bangkokDate(now));
        state.lastOrderNumber = 0;
        state.updatedAt = now.getTime();
        return state;
    }, undefined, false);
    if (!result.committed) throw new HttpsError("internal", "ไม่สามารถรีเซ็ตหมายเลขคิวได้");
    return { queueNumber: 0 };
});
