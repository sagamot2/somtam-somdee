const firebaseConfig = {
    apiKey: "AIzaSyBS__oDn1BoIBG8TiYQks6mFwQd9sBFn_Q",
    authDomain: "somtam-da7ab.firebaseapp.com",
    databaseURL: "https://somtam-da7ab-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "somtam-da7ab",
    storageBucket: "somtam-da7ab.appspot.com",
    messagingSenderId: "388718531258",
    appId: "1:388718531258:web:f673d147f1c3357d4ea883"
};

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const db = firebase.database();
// Preserve the inventory path that was already used by the customer menu.
const inventoryRef = db.ref("menuAvailability");
const ordersRef = db.ref("orders");
const pendingOrdersRef = db.ref("pendingOrders");
const queueBoardRef = db.ref("queueBoard");
const storeAcceptanceRef = db.ref("storeSettings/isAcceptingOrders");
const loginView = document.getElementById("loginView");
const adminView = document.getElementById("adminView");
const loginError = document.getElementById("loginError");
let inventory = {};
let orders = [];
let pendingOrders = [];
let activeFilter = "all";
let inventoryListener = null;
let ordersListener = null;
let pendingOrdersListener = null;
let storeSettingsListener = null;
let queueBoardSeeded = false;
let storeSettingsLoaded = false;
let isStoreAcceptingOrders = false;
let storeTogglePending = false;
let queueResetTimer = null;
let queueResetInProgress = false;
let queueStateReady = false;
let lastQueueResetAttemptDate = null;
const adminThemeStorageKey = "somdee.adminTheme";
const adminOrderSoundStorageKey = "somdee.adminOrderSoundEnabled";
let adminOrderSoundsEnabled = true;
let adminOrderAudioContext = null;
let pendingOrderAlertCount = 0;
let pendingOrdersInitialized = false;
let knownPendingOrderIds = new Set();
let autoConfirmAttemptedIds = new Set();

function applyAdminTheme(theme, persist = false) {
    const activeTheme = theme === "dark" ? "dark" : "light";
    const isDark = activeTheme === "dark";
    document.documentElement.dataset.theme = activeTheme;
    const button = document.getElementById("themeToggleButton");
    button.textContent = isDark ? "☀️ สว่าง" : "🌙 มืด";
    button.setAttribute("aria-label", isDark ? "เปลี่ยนเป็นธีมสว่าง" : "เปลี่ยนเป็นธีมมืด");
    button.setAttribute("aria-pressed", String(isDark));
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = isDark ? "#0d1719" : "#f4f7f6";

    if (persist) {
        try {
            localStorage.setItem(adminThemeStorageKey, activeTheme);
        } catch (error) {
            console.warn("Could not save admin theme preference", error);
        }
    }
}

let savedAdminTheme = "light";
try {
    const storedTheme = localStorage.getItem(adminThemeStorageKey);
    if (storedTheme === "dark" || storedTheme === "light") savedAdminTheme = storedTheme;
} catch (error) {
    console.warn("Could not load admin theme preference", error);
}
applyAdminTheme(savedAdminTheme);
document.getElementById("themeToggleButton").addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyAdminTheme(nextTheme, true);
});

function updateOrderSoundButton() {
    const button = document.getElementById("orderSoundToggleButton");
    button.textContent = adminOrderSoundsEnabled ? "🔔 ปิดเสียง" : "🔕 เปิดเสียง";
    button.setAttribute("aria-label", adminOrderSoundsEnabled
        ? "ปิดเสียงแจ้งเตือนออเดอร์"
        : "เปิดเสียงแจ้งเตือนออเดอร์");
    button.setAttribute("aria-pressed", String(adminOrderSoundsEnabled));
}

function playOrderArrivalChime() {
    const context = adminOrderAudioContext;
    if (!context || context.state !== "running") return;
    [784, 1046.5, 1318.5].forEach((frequency, index) => {
        const start = context.currentTime + 0.02 + index * 0.15;
        const oscillator = context.createOscillator();
        const volume = context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, start);
        volume.gain.setValueAtTime(0.0001, start);
        volume.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
        oscillator.connect(volume);
        volume.connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.19);
    });
}

function speakOrderArrival(count) {
    if (typeof window.speechSynthesis === "undefined" ||
        typeof window.SpeechSynthesisUtterance === "undefined") return;
    try {
        window.speechSynthesis.cancel();
        const message = count === 1 ? "ออเดอร์มาแล้ว" : `มีออเดอร์ใหม่ ${count} รายการ`;
        const utterance = new SpeechSynthesisUtterance(message);
        utterance.lang = "th-TH";
        utterance.rate = 1;
        utterance.volume = 0.9;
        window.speechSynthesis.speak(utterance);
    } catch (error) {
        console.warn("Could not speak the new-order alert", error);
    }
}

function flushPendingOrderAlert() {
    if (!adminOrderSoundsEnabled || pendingOrderAlertCount === 0) return;
    if (adminOrderAudioContext && adminOrderAudioContext.state !== "running") return;
    const count = pendingOrderAlertCount;
    pendingOrderAlertCount = 0;
    playOrderArrivalChime();
    speakOrderArrival(count);
}

function unlockAdminOrderAudio() {
    if (!adminOrderSoundsEnabled) return;
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
        flushPendingOrderAlert();
        return;
    }

    try {
        if (!adminOrderAudioContext || adminOrderAudioContext.state === "closed") {
            adminOrderAudioContext = new AudioContextConstructor();
        }
        if (adminOrderAudioContext.state === "running") {
            flushPendingOrderAlert();
            return;
        }
        adminOrderAudioContext.resume().then(flushPendingOrderAlert).catch(error => {
            console.warn("Could not enable new-order audio alerts", error);
        });
    } catch (error) {
        console.warn("Could not initialize new-order audio alerts", error);
    }
}

function alertForNewOrders(count) {
    if (!adminOrderSoundsEnabled || count < 1) return;
    pendingOrderAlertCount += count;
    unlockAdminOrderAudio();
}

let storedOrderSoundPreference = null;
try {
    storedOrderSoundPreference = localStorage.getItem(adminOrderSoundStorageKey);
} catch (error) {
    console.warn("Could not load admin alert sound preference", error);
}
if (storedOrderSoundPreference === "false") adminOrderSoundsEnabled = false;
updateOrderSoundButton();
document.getElementById("orderSoundToggleButton").addEventListener("click", () => {
    adminOrderSoundsEnabled = !adminOrderSoundsEnabled;
    if (!adminOrderSoundsEnabled) {
        pendingOrderAlertCount = 0;
        if (typeof window.speechSynthesis !== "undefined") window.speechSynthesis.cancel();
    }
    updateOrderSoundButton();
    try {
        localStorage.setItem(adminOrderSoundStorageKey, String(adminOrderSoundsEnabled));
    } catch (error) {
        console.warn("Could not save admin alert sound preference", error);
    }
    if (adminOrderSoundsEnabled) unlockAdminOrderAudio();
});
document.addEventListener("pointerdown", unlockAdminOrderAudio);
document.addEventListener("keydown", unlockAdminOrderAudio);

document.getElementById("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    unlockAdminOrderAudio();
    loginError.hidden = true;
    const submit = event.currentTarget.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
        await auth.signInWithEmailAndPassword(
            document.getElementById("email").value.trim(),
            document.getElementById("password").value
        );
    } catch (error) {
        loginError.textContent = "เข้าสู่ระบบไม่สำเร็จ ตรวจอีเมล รหัสผ่าน และเปิดใช้ Email/Password ใน Firebase Authentication";
        loginError.hidden = false;
    } finally {
        submit.disabled = false;
    }
});

document.getElementById("logoutButton").addEventListener("click", () => auth.signOut());
document.getElementById("resetQueueButton").addEventListener("click", resetQueueNumber);
document.getElementById("storeToggleButton").addEventListener("click", toggleStoreAcceptance);
document.getElementById("stockSearch").addEventListener("input", filterStock);
document.getElementById("orderFilters").addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    activeFilter = button.dataset.filter;
    document.querySelectorAll(".filter-pill").forEach(pill => pill.classList.toggle("active", pill === button));
    renderOrders();
});

auth.onAuthStateChanged(user => {
    if (user) {
        loginView.hidden = true;
        adminView.hidden = false;
        document.getElementById("adminEmail").textContent = user.email || "ผู้ดูแลร้าน";
        startDashboard();
    } else {
        stopDashboard();
        adminView.hidden = true;
        loginView.hidden = false;
    }
});

function startDashboard() {
    stopDashboard();
    pendingOrdersInitialized = false;
    knownPendingOrderIds.clear();
    autoConfirmAttemptedIds.clear();
    lastQueueResetAttemptDate = null;
    queueBoardSeeded = false;
    storeSettingsLoaded = false;
    storeTogglePending = false;
    // Render the complete menu immediately. A database permission/network error
    // must not make every menu disappear from the admin screen.
    renderStock();
    inventoryListener = snapshot => {
        inventory = snapshot.val() || {};
        renderStock();
        document.getElementById("connectionMessage").textContent = "";
    };
    ordersListener = snapshot => {
        orders = [];
        snapshot.forEach(child => {
            const value = child.val();
            if (value && typeof value === "object") orders.push({ id: child.key, ...value });
        });
        orders.sort((a, b) => orderTime(b) - orderTime(a));
        renderStats();
        renderChart();
        renderOrders();
        if (!queueBoardSeeded) {
            queueBoardSeeded = true;
            seedQueueBoard(orders).catch(error => {
                console.error("Could not initialize the public queue board", error);
                document.getElementById("connectionMessage").textContent =
                    "เตรียมกระดานคิวไม่สำเร็จ ตรวจสอบสิทธิ์ฐานข้อมูล";
            });
        }
        document.getElementById("connectionMessage").textContent = "";
    };
    pendingOrdersListener = snapshot => {
        const nextPendingOrders = [];
        snapshot.forEach(child => {
            const value = child.val();
            if (value && value.status === "รอยืนยัน") {
                nextPendingOrders.push({ id: child.key, ...value, isPending: true });
            }
        });
        const nextOrderIds = new Set(nextPendingOrders.map(order => order.id));
        let newOrderCount = 0;
        if (pendingOrdersInitialized) {
            nextOrderIds.forEach(orderId => {
                if (!knownPendingOrderIds.has(orderId)) newOrderCount += 1;
            });
        }
        pendingOrders = nextPendingOrders;
        knownPendingOrderIds = nextOrderIds;
        pendingOrdersInitialized = true;
        pendingOrders.sort((a, b) => orderTime(b) - orderTime(a));
        renderOrders();
        if (newOrderCount > 0) alertForNewOrders(newOrderCount);
        nextPendingOrders.forEach(order => {
            if (autoConfirmAttemptedIds.has(order.id)) return;
            autoConfirmAttemptedIds.add(order.id);
            confirmPendingOrder(order, null);
        });
        document.getElementById("connectionMessage").textContent = "";
    };
    storeSettingsListener = snapshot => {
        isStoreAcceptingOrders = snapshot.val() === true;
        storeSettingsLoaded = true;
        renderStoreControls();
    };
    inventoryRef.on("value", inventoryListener, handleDatabaseError);
    // Read all recent children without ordering by timestamp. Legacy orders may
    // not have that field, and Firebase's orderByChild would silently omit them.
    ordersRef.limitToLast(500).on("value", ordersListener, handleDatabaseError);
    pendingOrdersRef.on("value", pendingOrdersListener, handleDatabaseError);
    storeAcceptanceRef.on("value", storeSettingsListener, error => {
        storeSettingsLoaded = false;
        document.getElementById("storeStatusLabel").textContent = "อ่านสถานะร้านไม่ได้";
        document.getElementById("storeToggleButton").disabled = true;
        handleDatabaseError(error);
    });
    queueStateReady = false;
    initializeQueueState().then(() => {
        queueStateReady = true;
        checkDailyQueueReset(true);
    }).catch(error => {
        console.error("Could not initialize the shared queue state", error);
        document.getElementById("connectionMessage").textContent =
            "เตรียมระบบเลขคิวไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ฐานข้อมูล";
    });
    queueResetTimer = window.setInterval(checkDailyQueueReset, 30_000);
}

function stopDashboard() {
    if (inventoryListener) inventoryRef.off("value", inventoryListener);
    if (ordersListener) ordersRef.limitToLast(500).off("value", ordersListener);
    if (pendingOrdersListener) pendingOrdersRef.off("value", pendingOrdersListener);
    if (storeSettingsListener) storeAcceptanceRef.off("value", storeSettingsListener);
    if (queueResetTimer !== null) window.clearInterval(queueResetTimer);
    inventoryListener = null;
    ordersListener = null;
    pendingOrdersListener = null;
    storeSettingsListener = null;
    storeSettingsLoaded = false;
    queueResetTimer = null;
    queueStateReady = false;
}

function renderStoreControls() {
    const label = document.getElementById("storeStatusLabel");
    const button = document.getElementById("storeToggleButton");
    label.textContent = isStoreAcceptingOrders ? "ร้านกำลังเปิดรับออเดอร์" : "ร้านปิดรับออเดอร์อยู่";
    label.classList.toggle("is-open", isStoreAcceptingOrders);
    button.textContent = isStoreAcceptingOrders ? "ปิดรับออเดอร์" : "เปิดรับออเดอร์";
    button.classList.toggle("button-reset", isStoreAcceptingOrders);
    button.classList.toggle("button-next", !isStoreAcceptingOrders);
    button.disabled = !storeSettingsLoaded || storeTogglePending;
}

async function toggleStoreAcceptance() {
    if (!storeSettingsLoaded || storeTogglePending) return;
    const button = document.getElementById("storeToggleButton");
    storeTogglePending = true;
    renderStoreControls();
    try {
        const result = await storeAcceptanceRef.transaction(current => current !== true);
        if (!result.committed) throw new Error("เปลี่ยนสถานะรับออเดอร์ไม่สำเร็จ");
    } catch (error) {
        console.error("Could not change store order availability", error);
        document.getElementById("connectionMessage").textContent =
            error.message || "เปลี่ยนสถานะร้านไม่สำเร็จ กรุณาลองอีกครั้ง";
    } finally {
        storeTogglePending = false;
        renderStoreControls();
    }
}

function handleDatabaseError(error) {
    document.getElementById("connectionMessage").textContent =
        "อ่านข้อมูลไม่ได้: ตรวจสอบสิทธิ์ Realtime Database Rules สำหรับบัญชีผู้ดูแลร้าน";
    console.error("Admin database access error", error);
    if (!inventoryListener) return;
    // Keep the management controls visible if the inventory read fails.
    renderStock();
}

async function resetQueueNumber() {
    const button = document.getElementById("resetQueueButton");
    if (!window.confirm("รีเซ็ตเลขคิวให้คิวถัดไปเริ่มที่ #1 ใช่ไหม? ประวัติออเดอร์เดิมจะยังอยู่ และควรทำตอนร้านไม่มีคิวค้าง")) return;
    button.disabled = true;
    try {
        await initializeQueueState();
        const result = await db.ref("queueState").transaction(current => {
            if (!current || typeof current !== "object") return;
            return { ...current, lastOrderNumber: 0 };
        });
        if (!result.committed) throw new Error("Could not reset the queue counter");
        document.getElementById("connectionMessage").textContent = "รีเซ็ตเลขคิวแล้ว คิวถัดไปจะเริ่มที่ #1 (ประวัติออเดอร์เดิมยังอยู่)";
    } catch (error) {
        console.error("Manual queue reset failed", error);
        document.getElementById("connectionMessage").textContent =
            "รีเซ็ตเลขคิวไม่สำเร็จ ตรวจสอบสิทธิ์ผู้ดูแลและ Realtime Database Rules";
    } finally {
        button.disabled = false;
    }
}

function bangkokQueueTime(now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Bangkok",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23"
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return {
        date: values.year + "-" + values.month + "-" + values.day,
        hour: Number(values.hour)
    };
}

function queueResetTargetDate(now = new Date()) {
    const { date, hour } = bangkokQueueTime(now);
    const [year, month, day] = date.split("-").map(Number);
    const target = new Date(Date.UTC(year, month - 1, day));
    if (hour < 23) target.setUTCDate(target.getUTCDate() - 1);
    return target.toISOString().slice(0, 10);
}

function previousDate(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    const previous = new Date(Date.UTC(year, month - 1, day - 1));
    return previous.toISOString().slice(0, 10);
}

function normalizeQueueCounter(value) {
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 && number <= 9999 ? number : 0;
}

async function initializeQueueState(now = new Date()) {
    const queueRef = db.ref("queueState");
    const today = bangkokQueueTime(now).date;
    const targetDate = queueResetTargetDate(now);
    const initialResetDate = targetDate < today ? targetDate : previousDate(targetDate);
    const legacyCounterSnapshot = await db.ref("lastOrderNumber").once("value");
    const legacyCounter = normalizeQueueCounter(legacyCounterSnapshot.val());
    const result = await queueRef.transaction(current => {
        if (current && typeof current === "object") {
            return {
                lastOrderNumber: normalizeQueueCounter(current.lastOrderNumber),
                initializedDate: /^\d{4}-\d{2}-\d{2}$/.test(current.initializedDate || "") ? current.initializedDate : today,
                lastResetDate: /^\d{4}-\d{2}-\d{2}$/.test(current.lastResetDate || "") ? current.lastResetDate : initialResetDate
            };
        }
        return {
            lastOrderNumber: legacyCounter,
            initializedDate: today,
            lastResetDate: initialResetDate
        };
    });
    if (!result.committed) throw new Error("Could not initialize the queue state");
}

async function checkDailyQueueReset(forceCheck = false) {
    if (queueResetInProgress) return;
    if (!queueStateReady) return;
    const { date, hour } = bangkokQueueTime();
    const targetDate = queueResetTargetDate();
    if (hour >= 23) {
        if (lastQueueResetAttemptDate === date) return;
        lastQueueResetAttemptDate = date;
    } else if (!forceCheck) {
        return;
    }
    queueResetInProgress = true;
    try {
        const stateRef = db.ref("queueState");
        const snapshot = await stateRef.once("value");
        const current = snapshot.val();
        if (!current || targetDate < current.initializedDate || targetDate <= current.lastResetDate) return;

        let resetApplied = false;
        const result = await stateRef.transaction(state => {
            resetApplied = false;
            if (!state || targetDate < state.initializedDate || targetDate <= state.lastResetDate) return;
            resetApplied = true;
            return { ...state, lastOrderNumber: 0, lastResetDate: targetDate };
        });
        if (result.committed && resetApplied) {
            document.getElementById("connectionMessage").textContent =
                "เริ่มคิวใหม่แล้ว ประวัติออเดอร์และสถิติยังอยู่ครบ";
        }
    } catch (error) {
        console.error("Automatic daily queue reset failed", error);
        document.getElementById("connectionMessage").textContent =
            "รีเซ็ตคิวอัตโนมัติไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ฐานข้อมูล";
    } finally {
        queueResetInProgress = false;
    }
}

function allMenuItems() {
    return window.SOMTAM_CATEGORIES.flatMap(category =>
        (window.SOMTAM_MENU[category.id] || []).map(item => ({ ...item, category }))
    );
}

function isSoldOut(value) {
    return value === false || value === "soldOut" || value === "sold-out" || value === "หมด" || value === "หมดแล้ว";
}

function orderTime(order) {
    const raw = order.timestamp ?? order.createdAt ?? order.created_at ?? order.time;
    if (typeof raw === "number") return raw;
    const parsed = Date.parse(raw || "");
    return Number.isNaN(parsed) ? 0 : parsed;
}

function orderItemsText(order) {
    if (Array.isArray(order.items)) {
        return order.items.map(item => item.name + " × " + item.qty).join(" · ");
    }
    if (order.items && typeof order.items === "object") {
        return Object.entries(order.items).map(([key, quantity]) => {
            const item = allMenuItems().find(menuItem => window.somtamMenuKey(menuItem.name) === key);
            return (item ? item.name : "เมนูไม่ทราบชื่อ") + " × " + quantity;
        }).join(" · ");
    }
    return "ไม่มีรายการอาหาร";
}

function renderStock() {
    const root = document.getElementById("stockList");
    root.replaceChildren();
    let availableCount = 0;

    window.SOMTAM_CATEGORIES.forEach(category => {
        const group = document.createElement("section");
        group.className = "stock-group";
        const heading = document.createElement("h3");
        heading.textContent = `${category.icon} ${category.label}`;
        group.append(heading);
        const items = document.createElement("div");
        items.className = "stock-items";

        (window.SOMTAM_MENU[category.id] || []).forEach(item => {
            const key = window.somtamMenuKey(item.name);
            const status = Object.hasOwn(inventory, key) ? inventory[key] : inventory[item.name];
            const soldOut = isSoldOut(status);
            if (!soldOut) availableCount += 1;

            const row = document.createElement("div");
            row.className = "stock-item";
            row.dataset.stockName = item.name.toLocaleLowerCase("th");
            const info = document.createElement("div");
            const name = document.createElement("span");
            name.className = "stock-name";
            name.textContent = item.name;
            const price = document.createElement("span");
            price.className = "stock-price";
            price.textContent = `${item.price.toFixed(2)} บาท`;
            info.append(name, price);

            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = `stock-toggle${soldOut ? " is-sold-out" : ""}`;
            toggle.textContent = soldOut ? "หมด · แตะเพื่อเปิดขาย" : "มีของ · แตะเพื่อปิดขาย";
            toggle.setAttribute("aria-pressed", String(soldOut));
            toggle.addEventListener("click", () => setSoldOut(key, !soldOut, toggle));
            row.append(info, toggle);
            items.append(row);
        });
        group.append(items);
        root.append(group);
    });

    document.getElementById("stockSummary").textContent = `มีเมนูพร้อมขาย ${availableCount} รายการ`;
    filterStock();
}

async function setSoldOut(key, soldOut, button) {
    button.disabled = true;
    try {
        // False means sold out; removing the key restores the available-by-default state.
        if (soldOut) await inventoryRef.child(key).set(false);
        else {
            await inventoryRef.child(key).remove();
            // Clear a legacy name-keyed value too, if this menu was saved that way.
            const menuItem = allMenuItems().find(item => window.somtamMenuKey(item.name) === key);
            if (menuItem) await inventoryRef.child(menuItem.name).remove();
        }
        document.getElementById("connectionMessage").textContent = "";
    } catch (error) {
        document.getElementById("connectionMessage").textContent = "บันทึกไม่ได้ ตรวจสอบสิทธิ์ผู้ดูแลใน Realtime Database Rules";
    } finally {
        button.disabled = false;
    }
}

function filterStock() {
    const query = document.getElementById("stockSearch").value.trim().toLocaleLowerCase("th");
    document.querySelectorAll(".stock-item").forEach(row => {
        row.hidden = !row.dataset.stockName.includes(query);
    });
    document.querySelectorAll(".stock-group").forEach(group => {
        group.hidden = !group.querySelector(".stock-item:not([hidden])");
    });
}

function bangkokDateKey(date) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date);
    const part = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${part.year}-${part.month}-${part.day}`;
}

function dateKeysForLastSevenDays() {
    const today = bangkokDateKey(new Date());
    const utcMidnight = new Date(`${today}T00:00:00Z`);
    return Array.from({ length: 7 }, (_, index) => {
        const day = new Date(utcMidnight);
        day.setUTCDate(day.getUTCDate() - (6 - index));
        return day.toISOString().slice(0, 10);
    });
}

function orderDayKey(order) {
    const date = new Date(orderTime(order));
    return Number.isNaN(date.getTime()) ? "" : bangkokDateKey(date);
}

function orderQueueDate(order) {
    return order.queueDate || orderDayKey(order);
}

function dailyTotals(keys) {
    const totals = Object.fromEntries(keys.map(key => [key, 0]));
    orders.forEach(order => {
        const key = orderDayKey(order);
        if (Object.hasOwn(totals, key)) totals[key] += Number(order.total) || 0;
    });
    return totals;
}

function renderStats() {
    const today = bangkokDateKey(new Date());
    const todaysOrders = orders.filter(order => orderDayKey(order) === today);
    const revenue = todaysOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const waiting = todaysOrders.filter(order => (order.status || "รอทำ") === "รอทำ").length;
    document.getElementById("todayRevenue").textContent = formatBaht(revenue);
    document.getElementById("todayOrders").textContent = todaysOrders.length.toLocaleString("th-TH");
    document.getElementById("waitingOrders").textContent = waiting.toLocaleString("th-TH");
}

function formatBaht(value) {
    return `฿${Number(value || 0).toLocaleString("th-TH", { maximumFractionDigits: 0 })}`;
}

function renderChart() {
    const root = document.getElementById("salesChart");
    const keys = dateKeysForLastSevenDays();
    const totals = dailyTotals(keys);
    const values = keys.map(key => totals[key]);
    document.getElementById("weekRevenue").textContent = formatBaht(values.reduce((sum, value) => sum + value, 0));
    if (orders.length === 0) {
        root.innerHTML = '<div class="empty-chart"><strong>ยังไม่มีออเดอร์ให้แสดง</strong><span>เมื่อมีออเดอร์ กราฟ 7 วันจะแสดงตรงนี้</span></div>';
        return;
    }

    const width = 760;
    const height = 260;
    const left = 62;
    const right = 18;
    const top = 22;
    const bottom = 42;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const peak = Math.max(100, ...values);
    const roughStep = peak / 4;
    const magnitude = 10 ** Math.floor(Math.log10(roughStep));
    const normalized = roughStep / magnitude;
    const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
    const maxY = Math.max(step * 4, Math.ceil(peak / step) * step);
    const points = values.map((value, index) => ({
        x: left + (plotWidth * index) / (values.length - 1),
        y: top + plotHeight - (value / maxY) * plotHeight,
        value,
        key: keys[index]
    }));
    const line = points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
    const area = `${line} L${points[points.length - 1].x},${top + plotHeight} L${points[0].x},${top + plotHeight} Z`;
    const grid = Array.from({ length: 5 }, (_, index) => {
        const value = maxY - (maxY * index) / 4;
        const y = top + (plotHeight * index) / 4;
        return `<g><line class="chart-grid" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/><text class="chart-axis" x="${left - 10}" y="${y + 4}" text-anchor="end">${Math.round(value).toLocaleString("th-TH")}</text></g>`;
    }).join("");
    const dateLabels = points.map(point => {
        const label = new Date(`${point.key}T00:00:00Z`).toLocaleDateString("th-TH", { timeZone: "UTC", day: "numeric", month: "short" });
        return `<text class="chart-axis" x="${point.x}" y="${height - 13}" text-anchor="middle">${label}</text>`;
    }).join("");
    const markers = points.map(point => `<circle class="chart-point" cx="${point.x}" cy="${point.y}" r="4"><title>${point.key}: ${formatBaht(point.value)}</title></circle>`).join("");

    root.innerHTML = `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><defs><linearGradient id="salesGradient" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#10b995" stop-opacity=".24"/><stop offset="100%" stop-color="#10b995" stop-opacity="0"/></linearGradient></defs>${grid}<path class="chart-area" d="${area}"/><path class="chart-line" d="${line}"/>${markers}${dateLabels}</svg>`;
}

function renderOrders() {
    const root = document.getElementById("ordersList");
    root.replaceChildren();
    const allOrders = [...orders, ...pendingOrders].sort((a, b) => orderTime(b) - orderTime(a));
    const filtered = activeFilter === "all"
        ? allOrders
        : activeFilter === "รอยืนยัน"
            ? pendingOrders
            : orders.filter(order => (order.status || "รอทำ") === activeFilter);
    if (!filtered.length) {
        const empty = document.createElement("div");
        empty.className = "empty-panel";
        empty.textContent = activeFilter === "all" ? "ยังไม่มีออเดอร์" : "ไม่มีออเดอร์ในสถานะนี้";
        root.append(empty);
        return;
    }

    filtered.slice(0, 80).forEach(order => {
        const card = document.createElement("article");
        card.className = "order-card";
        const main = document.createElement("div");
        const title = document.createElement("div");
        title.className = "order-title";
        const queue = document.createElement("span");
        queue.className = "queue-number";
        queue.textContent = order.isPending ? "กำลังจัดคิว · ยังไม่มีคิว" : `คิว #${order.orderNumber ?? "—"}`;
        const name = document.createElement("span");
        name.textContent = order.name || "ไม่ระบุชื่อ";
        title.append(queue, name);
        const meta = document.createElement("div");
        meta.className = "order-meta";
        const time = new Date(orderTime(order));
        meta.textContent = `${Number.isNaN(time.getTime()) ? "" : time.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })} · ${order.paymentMethod || "ไม่ระบุวิธีชำระ"} · ${formatBaht(order.total)}`;
        main.append(title, meta);

        const detail = document.createElement("div");
        const itemText = document.createElement("div");
        itemText.className = "order-items";
        itemText.textContent = orderItemsText(order);
        detail.append(itemText);
        if (order.note) {
            const note = document.createElement("div");
            note.className = "order-note";
            note.textContent = `หมายเหตุ: ${order.note}`;
            detail.append(note);
        }

        const actions = document.createElement("div");
        actions.className = "order-actions";
        const status = order.status || "รอทำ";
        const badge = document.createElement("span");
        badge.className = `status-badge ${status === "ทำเสร็จแล้ว" ? "status-done" : status === "กำลังทำ" ? "status-cooking" : "status-waiting"}`;
        badge.textContent = status;
        actions.append(badge);
        if (order.isPending) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.className = "button button-delete";
            deleteButton.textContent = "ลบออเดอร์";
            deleteButton.addEventListener("click", () => deleteOrder(order, deleteButton));
            actions.append(deleteButton);
        } else {
            const nextStatus = status === "รอทำ" ? "กำลังทำ" : status === "กำลังทำ" ? "ทำเสร็จแล้ว" : null;
            if (nextStatus) {
                const action = document.createElement("button");
                action.type = "button";
                action.className = "button button-next";
                action.textContent = nextStatus === "กำลังทำ" ? "เริ่มทำออเดอร์" : "ทำเสร็จ · เรียกคิว";
                action.addEventListener("click", async () => {
                    action.disabled = true;
                    try {
                        await db.ref().update({
                            [`orders/${order.id}/status`]: nextStatus,
                            [`queueBoard/${order.id}`]: nextStatus === "ทำเสร็จแล้ว" ? null : {
                                orderNumber: Number(order.orderNumber),
                                queueDate: orderQueueDate(order),
                                status: nextStatus
                            }
                        });
                    } catch (error) {
                        handleDatabaseError(error);
                        action.disabled = false;
                    }
                });
                actions.append(action);
            }
            if (status !== "ทำเสร็จแล้ว") {
                const deleteButton = document.createElement("button");
                deleteButton.type = "button";
                deleteButton.className = "button button-delete";
                deleteButton.textContent = "ลบออเดอร์";
                deleteButton.addEventListener("click", () => deleteOrder(order, deleteButton));
                actions.append(deleteButton);
            }
        }
        card.append(main, detail, actions);
        root.append(card);
    });
}

async function deleteOrder(order, button) {
    if (!window.confirm(`ลบออเดอร์ของ ${order.name || "ลูกค้า"}${order.orderNumber ? ` (คิว #${order.orderNumber})` : ""} ใช่ไหม? หมายเลขคิวที่ออกไปแล้วจะไม่ถูกนำกลับมาใช้`)) return;
    button.disabled = true;
    try {
        await db.ref().update({
            [`orders/${order.id}`]: null,
            [`pendingOrders/${order.id}`]: null,
            [`queueBoard/${order.id}`]: null
        });
    } catch (error) {
        console.error("Could not delete order", error);
        document.getElementById("connectionMessage").textContent =
            "ลบออเดอร์ไม่สำเร็จ ตรวจสอบสิทธิ์ผู้ดูแลและลองอีกครั้ง";
        button.disabled = false;
    }
}

async function confirmPendingOrder(order, button) {
    if (button) button.disabled = true;
    const pendingRef = pendingOrdersRef.child(order.id);
    const originalOrder = { ...order };
    delete originalOrder.id;
    delete originalOrder.isPending;
    let lockAcquired = false;
    try {
        const lock = await pendingRef.transaction(current => {
            if (!current || current.status !== "รอยืนยัน") return;
            return { ...current, status: "กำลังยืนยัน" };
        });
        if (!lock.committed) return;
        lockAcquired = true;

        await initializeQueueState();
        const counter = await db.ref("queueState").transaction(current => {
            const state = current && typeof current === "object" ? current : {};
            const previous = normalizeQueueCounter(state.lastOrderNumber);
            return { ...state, lastOrderNumber: previous >= 9999 ? 1 : previous + 1 };
        });
        if (!counter.committed) throw new Error("ไม่สามารถสร้างหมายเลขคิวได้");

        const queueNumber = counter.snapshot.val().lastOrderNumber;
        const queueDate = bangkokDateKey(new Date());
        const confirmedOrder = {
            ...originalOrder,
            orderNumber: queueNumber,
            queueDate,
            status: "รอทำ"
        };
        await db.ref().update({
            [`orders/${order.id}`]: confirmedOrder,
            [`pendingOrders/${order.id}`]: {
                status: "ยืนยันแล้ว",
                orderNumber: queueNumber,
                queueDate
            },
            [`queueBoard/${order.id}`]: {
                orderNumber: queueNumber,
                queueDate,
                status: "รอทำ"
            }
        });
    } catch (error) {
        console.error("Could not confirm pending order", error);
        if (lockAcquired) {
            try {
                await pendingRef.transaction(current =>
                    current && current.status === "กำลังยืนยัน" ? originalOrder : undefined
                );
            } catch (restoreError) {
                console.error("Could not restore pending order after confirmation failed", restoreError);
            }
        }
        document.getElementById("connectionMessage").textContent =
            error.message || "จัดออเดอร์เข้าคิวไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อ";
        if (button) button.disabled = false;
    }
}

async function seedQueueBoard(currentOrders) {
    const entries = currentOrders.filter(order =>
        Number.isInteger(Number(order.orderNumber)) && Number(order.orderNumber) > 0 &&
        ["รอทำ", "กำลังทำ"].includes(order.status || "รอทำ") && orderQueueDate(order)
    );
    if (!entries.length) return;
    const result = await queueBoardRef.transaction(current => {
        const board = current && typeof current === "object" ? { ...current } : {};
        entries.forEach(order => {
            if (!Object.hasOwn(board, order.id)) {
                board[order.id] = {
                    orderNumber: Number(order.orderNumber),
                    queueDate: orderQueueDate(order),
                    status: order.status || "รอทำ"
                };
            }
        });
        return board;
    });
    if (!result.committed) throw new Error("Queue board initialization was not committed");
}

