const firebaseConfig = {
    apiKey: "AIzaSyBS__oDn1BoIBG8TiYQks6mFwQd9sBFn_Q",
    authDomain: "somtam-da7ab.firebaseapp.com",
    databaseURL: "https://somtam-da7ab-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "somtam-da7ab",
    storageBucket: "somtam-da7ab.appspot.com",
    messagingSenderId: "388718531258",
    appId: "1:388718531258:web:f673d147f1c3357d4ea883"
};

if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

const cart = {};
let latestOrderKey = null;
let latestOrderCopyText = '';
let queueBoardListenerRef = null;
let isStoreAcceptingOrders = false;
const activeOrderStorageKey = 'somdee.activeOrderKey';
const storeAcceptanceRef = firebase.database().ref('storeSettings/isAcceptingOrders');
let notificationAudioContext = null;
let readySoundPending = false;
let activeMenuTab = 'lao';

const menu = window.SOMTAM_MENU;
const categoryIcons = Object.fromEntries(window.SOMTAM_CATEGORIES.map(category => [category.id, category.icon]));
let menuAvailability = {};
let selectedReviewRating = 0;

function showTab(tabId, event) {
    activeMenuTab = tabId;
    document.querySelectorAll('.menu-section').forEach(section => {
        section.classList.remove('active');
        section.hidden = section.id !== tabId;
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
    });
    
    document.getElementById(tabId).classList.add('active');
    
    if (event && event.target) {
        event.target.classList.add('active');
        event.target.setAttribute('aria-pressed', 'true');
        event.target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
    filterMenus();
}

function escapeId(name) {
    return btoa(unescape(encodeURIComponent(name))).replace(/=+$/, '');
}

function menuEmoji(item) {
    const name = item.name;
    if (name.includes('ปู') && name.includes('กุ้ง') && !name.includes('หอย')) return '🦐';
    if (name.includes('ปู')) return '🦀';
    if (name.includes('กุ้ง')) return '🦐';
    if (name.includes('หอย')) return '🐚';
    if (name.includes('ข้าวโพด')) return '🌽';
    if (name.includes('มะม่วง')) return '🥭';
    if (name.includes('ส้มโอ')) return '🍊';
    if (name.includes('ผลไม้')) return '🍉';
    if (name.includes('กระท้อน')) return '🍐';
    if (name.includes('ไข่')) return '🥚';
    if (name.includes('หมู')) return '🍖';
    if (name.includes('ขนมจีน')) return '🍜';
    return '🌶️';
}

function menuControlHtml(item) {
    const name = item.name.replace(/'/g, "\\'");
    const addDisabled = !isStoreAcceptingOrders || isMenuSoldOut(item.name) ? ' disabled' : '';
    if (cart[item.name] > 0) {
        return `<div class="quantity-stepper"><button class="step-button" type="button" aria-label="ลด ${item.name}" onclick="changeQty('${name}', -1)">−</button><span class="qty-number" id="qty-${escapeId(item.name)}">${cart[item.name]}</span><button class="step-button step-add" data-add-item="true" type="button" aria-label="เพิ่ม ${item.name}"${addDisabled} onclick="changeQty('${name}', 1)">+</button></div>`;
    }
    return `<button class="menu-add" data-add-item="true" type="button" aria-label="เพิ่ม ${item.name}"${addDisabled} onclick="changeQty('${name}', 1)">+</button>`;
}

function updateMenuOrderControls() {
    document.querySelectorAll('.menu-item[data-menu-key]').forEach(card => {
        const itemName = card.querySelector('h3').textContent;
        const disabled = !isStoreAcceptingOrders || isMenuSoldOut(itemName);
        card.querySelectorAll('[data-add-item]').forEach(button => {
            button.disabled = disabled;
        });
    });
    document.getElementById('randomMenuButton').disabled = !isStoreAcceptingOrders;
}

function menuIngredientTags(item, categoryId) {
    const name = item.name;
    if (categoryId === 'topping') return [name];

    const knownIngredients = [
        ['ปูปลาร้า', 'ปูปลาร้า'], ['ปูม้า', 'ปูม้า'], ['กุ้งสด', 'กุ้งสด'], ['กุ้งสุก', 'กุ้งสุก'],
        ['หอยแครง', 'หอยแครง'], ['หอยโข่ง', 'หอยโข่ง'], ['ปลาร้า', 'ปลาร้า'], ['ทะเล', 'ทะเล'],
        ['ขนมจีน', 'ขนมจีน'], ['เส้นแก้ว', 'เส้นแก้ว'], ['ไข่เค็ม', 'ไข่เค็ม'], ['ไข่เยี่ยวม้า', 'ไข่เยี่ยวม้า'],
        ['หมูยอ', 'หมูยอ'], ['หอยดอง', 'หอยดอง'], ['ข้าวโพด', 'ข้าวโพด'], ['มะม่วง', 'มะม่วง'],
        ['ส้มโอ', 'ส้มโอ'], ['กระท้อน', 'กระท้อน'], ['ผลไม้', 'ผลไม้รวม'], ['ถั่วฝักยาว', 'ถั่วฝักยาว'],
        ['แตง', 'แตงกวา']
    ];
    const tags = knownIngredients.filter(([ingredient]) => name.includes(ingredient)).map(([, label]) => label);

    if (name.startsWith('ตำ') && tags.length < 2) {
        if (name.includes('ไทย')) tags.push('มะละกอ', 'ถั่วลิสง');
        else if (name.includes('แตง')) tags.push('แตงกวา', 'ปลาร้า');
        else if (name.includes('ลาว') || name.includes('โคราช') || name.includes('ป่า') || name.includes('มั่ว')) tags.push('มะละกอ', 'ปลาร้า');
        else tags.push('มะละกอ');
    }
    if (!tags.length) tags.push(categoryId === 'season' ? 'ตามฤดูกาล' : 'เมนูสด');
    return [...new Set(tags)].slice(0, 3);
}

function renderMenus() {
    Object.entries(menu).forEach(([cat, items]) => {
        const container = document.getElementById(cat);
        container.innerHTML = '';
        items.forEach(item => {
            if (!Object.hasOwn(cart, item.name)) cart[item.name] = 0;
            const div = document.createElement('div');
            div.className = `menu-item glass${cart[item.name] > 0 ? ' is-selected' : ''}`;
            div.dataset.menuName = item.name.toLocaleLowerCase('th');
            const id = escapeId(item.name);
            const menuKey = window.somtamMenuKey(item.name);
            const ingredientTags = menuIngredientTags(item, cat)
                .map((tag, index) => `<span class="menu-tag menu-tag-tone-${index % 4}">${tag}</span>`)
                .join('');
            div.dataset.menuKey = menuKey;
            div.innerHTML = `
                <div class="menu-img-placeholder" aria-hidden="true">${menuEmoji(item)}</div>
                <div class="menu-info">
                    <h3>${item.name}</h3>
                    <div class="menu-tags" aria-label="ส่วนประกอบหลัก">${ingredientTags}</div>
                    <p>${item.price.toFixed(2)} ฿</p>
                    <span class="stock-chip" hidden>หมดชั่วคราว</span>
                </div>
                <div class="menu-controls">${menuControlHtml(item)}</div>
            `;
            container.appendChild(div);
        });
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'search-empty';
        emptyMessage.textContent = 'ไม่พบเมนูที่ค้นหา ลองพิมพ์ชื่ออื่น';
        emptyMessage.hidden = true;
        container.appendChild(emptyMessage);
    });
    updateTotalPrice();
    updateOrderSummary();
}

function changeQty(name, delta) {
    if (delta > 0 && (!isStoreAcceptingOrders || isMenuSoldOut(name))) return;
    document.getElementById('menuAvailabilityNotice').hidden = true;
    cart[name] = Math.min(99, Math.max(0, (cart[name] || 0) + delta));
    const item = Object.values(menu).flat().find(menuItem => menuItem.name === name);
    const card = document.querySelector(`.menu-item[data-menu-key="${window.somtamMenuKey(name)}"]`);
    if (card && item) {
        card.classList.toggle('is-selected', cart[name] > 0);
        card.querySelector('.menu-controls').innerHTML = menuControlHtml(item);
    }

    updateTotalPrice();
    updateOrderSummary();
    validateCheckoutButton();
}

function findPriceByName(name) {
    for (const catItems of Object.values(menu)) {
        const item = catItems.find(i => i.name === name);
        if (item) return item.price;
    }
    return 0;
}

function updateTotalPrice() {
    let total = 0;
    let count = 0;
    for (const [name, qty] of Object.entries(cart)) {
        if (qty > 0) {
            total += findPriceByName(name) * qty;
            count += qty;
        }
    }
    document.getElementById('totalPrice').textContent = total.toLocaleString('th-TH');
    document.getElementById('cartCount').textContent = count;
    document.getElementById('mobileCartCount').textContent = count;
    document.getElementById('mobileCartTotal').textContent = total.toFixed(2);
    const hasActiveOrder = document.getElementById('trackerSection').style.display !== 'none';
    const cartButton = document.getElementById('mobileCartButton');
    cartButton.hidden = count === 0 && !hasActiveOrder;
    cartButton.classList.toggle('tracking-order', count === 0 && hasActiveOrder);
    document.getElementById('mobileCartLabel').textContent = count === 0 && hasActiveOrder ? '🔔 ดูสถานะคิว' : '🛒 ดูตะกร้า';
}

function updateOrderSummary() {
    const summaryContainer = document.getElementById('orderSummary');
    summaryContainer.innerHTML = '';
    let hasItems = false;

    for (const [name, qty] of Object.entries(cart)) {
        if (qty > 0) {
            hasItems = true;
            const price = findPriceByName(name);
            const totalItemPrice = (price * qty).toLocaleString('th-TH');
            const emoji = menuEmoji({ name });
            
            summaryContainer.innerHTML += `
                <div class="cart-item">
                    <div class="cart-item-info">
                        <span class="item-name"><span class="cart-item-emoji" aria-hidden="true">${emoji}</span>${name}</span>
                        <span class="item-qty">฿${price.toFixed(0)} × ${qty} = ฿${totalItemPrice}</span>
                    </div>
                    <div class="cart-item-actions">
                        <div class="cart-quantity-control">
                            <button class="btn-qty" type="button" aria-label="ลด ${name}" onclick="changeQty('${name.replace(/'/g, "\\'")}', -1)">−</button>
                            <span class="cart-quantity-number">${qty}</span>
                            <button class="btn-qty" type="button" aria-label="เพิ่ม ${name}" onclick="changeQty('${name.replace(/'/g, "\\'")}', 1)">+</button>
                        </div>
                    </div>
                </div>
            `;
        }
    }

    if (!hasItems) {
        summaryContainer.innerHTML = `
            <div class="empty-state">
                <span class="empty-icon">🍽️</span>
                <p>ยังไม่มีอาหารในตะกร้า</p>
            </div>
        `;
    }
}

function selectPayment(btn) {
    document.querySelectorAll('.pay-card').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    validateCheckoutButton();
}

function validateCheckoutButton() {
    const btn = document.getElementById('checkoutBtn');
    const hasItems = Object.values(cart).some(qty => qty > 0);
    const hasName = document.getElementById('customerName').value.trim().length > 0;
    const hasSpice = document.getElementById('spiceChoice').value.length > 0;

    if (!isStoreAcceptingOrders) {
        btn.disabled = true;
        btn.textContent = "ร้านปิดรับออเดอร์ชั่วคราว";
        return;
    }

    if (!hasItems) {
        btn.disabled = true;
        btn.textContent = "โปรดเลือกอาหารก่อน";
        return;
    }

    if (!hasName) {
        btn.disabled = true;
        btn.textContent = "กรุณาระบุชื่อลูกค้า";
    } else if (!hasSpice) {
        btn.disabled = true;
        btn.textContent = "เลือกระดับความเผ็ด";
    } else {
        btn.disabled = false;
        btn.textContent = "ยืนยันคำสั่งซื้อ 🚀";
    }
}

function listenForStoreStatus() {
    storeAcceptanceRef.on("value", snapshot => {
        isStoreAcceptingOrders = snapshot.val() === true;
        const notice = document.getElementById("storeStatusNotice");
        notice.hidden = isStoreAcceptingOrders;
        notice.textContent = "ร้านปิดรับออเดอร์ชั่วคราว กรุณากลับมาใหม่ภายหลัง";
        updateMenuOrderControls();
        validateCheckoutButton();
    }, error => {
        isStoreAcceptingOrders = false;
        const notice = document.getElementById("storeStatusNotice");
        notice.hidden = false;
        notice.textContent = "ตรวจสอบสถานะร้านไม่ได้ กรุณาลองใหม่ภายหลัง";
        updateMenuOrderControls();
        validateCheckoutButton();
        console.error("Could not read store order availability", error);
    });
}

function playOrderSound() {
    const audio = new Audio('https://cdn.pixabay.com/download/audio/2021/08/04/audio_0625c1539c.mp3?filename=success-1-6297.mp3');
    audio.play().catch(e => console.log(e));
}
function unlockNotificationAudio() {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
        console.warn("Audio notifications are not supported by this browser");
        return;
    }

    try {
        if (!notificationAudioContext || notificationAudioContext.state === 'closed') {
            notificationAudioContext = new AudioContextConstructor();
        }
        const resumePromise = notificationAudioContext.state === 'running'
            ? Promise.resolve()
            : notificationAudioContext.resume();
        resumePromise.then(() => {
            if (readySoundPending && notificationAudioContext.state === 'running') {
                playReadyChime();
                readySoundPending = false;
            }
        }).catch(error => {
            console.warn("Could not enable customer sound notifications", error);
        });
    } catch (error) {
        console.warn("Could not initialize customer sound notifications", error);
    }
}

function playReadyChime() {
    const context = notificationAudioContext;
    if (!context || context.state !== 'running') return;

    const notes = [880, 1174.66, 1567.98];
    const startTime = context.currentTime + 0.02;
    notes.forEach((frequency, index) => {
        const noteStart = startTime + index * 0.2;
        const oscillator = context.createOscillator();
        const volume = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, noteStart);
        volume.gain.setValueAtTime(0.0001, noteStart);
        volume.gain.exponentialRampToValueAtTime(0.18, noteStart + 0.02);
        volume.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.24);
        oscillator.connect(volume);
        volume.connect(context.destination);
        oscillator.start(noteStart);
        oscillator.stop(noteStart + 0.25);
    });
}

function playReadySound() {
    readySoundPending = true;
    unlockNotificationAudio();
}
async function sendOrder() {
    if (!isStoreAcceptingOrders) {
        alert("ร้านปิดรับออเดอร์ชั่วคราว กรุณากลับมาใหม่ภายหลัง");
        return;
    }
    unlockNotificationAudio();
    const items = [];
    const databaseItems = {};
    let total = 0;
    for (const [name, qty] of Object.entries(cart)) {
        if (qty > 0) {
            const price = findPriceByName(name);
            total += price * qty;
            items.push({ name, qty, price });
            databaseItems[window.somtamMenuKey(name)] = qty;
        }
    }
    const customerName = document.getElementById("customerName").value.trim();
    const extraNote = document.getElementById("orderNote").value.trim();
    const flavor = document.getElementById("flavorChoice").value;
    const spice = document.getElementById("spiceChoice").value;
    const paymentMethod = document.querySelector('.pay-card.active')?.getAttribute('data-method') || "";
    const orderNote = [
        flavor ? "รสชาติ: " + flavor : "",
        "ระดับความเผ็ด: " + spice,
        extraNote ? "หมายเหตุเพิ่มเติม: " + extraNote : ""
    ].filter(Boolean).join(" | ");

    if (!items.length) {
        alert("โปรดเลือกอาหารก่อนยืนยันคำสั่งซื้อ");
        return;
    }
    if (!customerName) {
        alert("กรุณาระบุชื่อลูกค้าเพื่อให้ทางร้านเรียกคิวได้ถูกต้องครับ");
        document.getElementById("customerName").focus();
        return;
    }
    if (!spice) {
        alert("กรุณาเลือกระดับความเผ็ดก่อนยืนยันคำสั่งซื้อ");
        return;
    }
    const checkoutBtn = document.getElementById('checkoutBtn');
    checkoutBtn.disabled = true;
    checkoutBtn.textContent = "กำลังส่งคำสั่งซื้อ...";

    try {
        const database = firebase.database();
        const orderData = {
            name: customerName,
            items: databaseItems,
            total,
            paymentMethod,
            note: orderNote,
            status: "รอยืนยัน",
            timestamp: firebase.database.ServerValue.TIMESTAMP
        };
        const orderRef = database.ref("pendingOrders").push();
        latestOrderKey = orderRef.key;
        await orderRef.set(orderData);
        playOrderSound();
        showQueuePopup(null, { ...orderData, items, flavor, spice, extraNote });
        if (!saveActiveOrderKey(latestOrderKey)) {
            document.getElementById('receiptStatusMessage').textContent =
                'ออเดอร์ส่งแล้ว แต่เบราว์เซอร์บันทึกสถานะติดตามไม่ได้ กรุณาอย่าปิดหน้านี้';
        }
        listenForOrderStatus(latestOrderKey);
        resetCart();

    } catch (err) {
        console.error(err);
        alert(err.message || "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง");
        checkoutBtn.disabled = false;
        validateCheckoutButton();
    }
}

function listenForOrderStatus(orderKey) {
    const db = firebase.database();
    const pendingRef = db.ref("pendingOrders/" + orderKey);
    const trackerSection = document.getElementById('trackerSection');
    const trackQueueNumber = document.getElementById('trackQueueNumber');
    const trackStatus = document.getElementById('trackStatus');
    trackerSection.style.display = 'block';
    trackQueueNumber.textContent = 'กำลังจัดคิว';
    pendingRef.on("value", snapshot => {
        const pending = snapshot.val();
        if (!pending) {
            pendingRef.off("value");
            trackStatus.textContent = 'ไม่พบออเดอร์';
            document.getElementById('trackQueueAhead').textContent = 'ไม่พบออเดอร์ที่บันทึกไว้ในระบบ';
            clearActiveOrderKey(orderKey);
            return;
        }
        const currentStatus = pending.status;
        trackStatus.className = 'status-pill';
        updateReceiptStage(currentStatus);
        if (currentStatus === "รอยืนยัน") {
            trackStatus.innerHTML = '⌛ กำลังจัดคิว';
            trackStatus.classList.add('status-waiting');
            document.getElementById('receiptStatusMessage').textContent = 'ระบบกำลังจัดคิวอัตโนมัติ กรุณารอสักครู่';
        } else if (currentStatus === "กำลังยืนยัน") {
            trackStatus.innerHTML = '⌛ กำลังรับคิว';
            trackStatus.classList.add('status-waiting');
            document.getElementById('receiptStatusMessage').textContent = 'ระบบกำลังออกหมายเลขคิว กรุณารอสักครู่';
        } else if (currentStatus === "ยืนยันแล้ว") {
            const queueNumber = pending.orderNumber;
            trackQueueNumber.textContent = queueNumber;
            document.getElementById('popupQueueNumber').textContent = queueNumber;
            document.getElementById('receiptTitle').textContent = 'ออเดอร์เข้าคิวแล้ว';
            document.getElementById('receiptStatusMessage').textContent = 'ระบบรับออเดอร์แล้ว กำลังรอคิวปรุง';
            document.getElementById('receiptStatusMessage').classList.add('is-confirmed');
            latestOrderCopyText = latestOrderCopyText.replace('กำลังจัดคิว', String(queueNumber));
            listenForQueueAhead(db, pending.queueDate, queueNumber);
            pendingRef.off("value");
            listenForConfirmedOrder(db, orderKey, queueNumber);
            trackStatus.innerHTML = '⏳ รอทำ';
            trackStatus.classList.add('status-waiting');
        } else if (currentStatus === "รอทำ") {
            trackStatus.innerHTML = '⏳ รอทำ';
            trackStatus.classList.add('status-waiting');
        } else if (currentStatus === "ปฏิเสธ") {
            trackStatus.innerHTML = 'ไม่รับออเดอร์';
            trackStatus.classList.add('status-waiting');
            document.getElementById('receiptStatusMessage').textContent = 'ร้านไม่สามารถรับออเดอร์นี้ได้ กรุณาติดต่อร้าน';
            pendingRef.off("value");
            clearActiveOrderKey(orderKey);
        }
    }, error => {
        trackStatus.textContent = 'โหลดสถานะไม่สำเร็จ';
        document.getElementById('trackQueueAhead').textContent = 'เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาลองใหม่';
        console.error("Could not read order status", error);
    });
}

function saveActiveOrderKey(orderKey) {
    try {
        localStorage.setItem(activeOrderStorageKey, orderKey);
        return true;
    } catch (error) {
        console.error("Could not save order tracking on this browser", error);
        return false;
    }
}

function clearActiveOrderKey(orderKey) {
    try {
        if (localStorage.getItem(activeOrderStorageKey) === orderKey) {
            localStorage.removeItem(activeOrderStorageKey);
        }
    } catch (error) {
        console.error("Could not clear saved order tracking", error);
    }
}

function restoreActiveOrderTracking() {
    let orderKey;
    try {
        orderKey = localStorage.getItem(activeOrderStorageKey);
    } catch (error) {
        console.error("Could not restore saved order tracking", error);
        return;
    }
    if (!orderKey) return;
    if (!/^[A-Za-z0-9_-]{20}$/.test(orderKey)) {
        clearActiveOrderKey(orderKey);
        return;
    }

    latestOrderKey = orderKey;
    document.getElementById('trackerSection').style.display = 'block';
    document.getElementById('trackStatus').textContent = 'กำลังโหลดสถานะ…';
    document.getElementById('trackQueueAhead').textContent = 'กำลังโหลดจำนวนคิวก่อนหน้า…';
    listenForOrderStatus(orderKey);
}

function listenForQueueAhead(database, queueDate, queueNumber) {
    if (queueBoardListenerRef) queueBoardListenerRef.off("value");
    queueBoardListenerRef = database.ref("queueBoard");
    queueBoardListenerRef.on("value", snapshot => {
        let aheadCount = 0;
        snapshot.forEach(child => {
            const queuedOrder = child.val();
            if (queuedOrder && queuedOrder.queueDate === queueDate &&
                Number(queuedOrder.orderNumber) < Number(queueNumber) &&
                ["รอทำ", "กำลังทำ"].includes(queuedOrder.status)) {
                aheadCount += 1;
            }
        });
        const message = aheadCount === 0
            ? "คุณคือคิวถัดไป 🎉"
            : `ก่อนถึงคิวคุณยังมี ${aheadCount} คิว`;
        document.getElementById('trackQueueAhead').textContent = message;
        document.getElementById('receiptQueueAhead').textContent = message;
    }, error => {
        console.error("Could not read the public queue board", error);
        document.getElementById('trackQueueAhead').textContent = 'โหลดจำนวนคิวก่อนหน้าไม่ได้';
        document.getElementById('receiptQueueAhead').textContent = 'โหลดจำนวนคิวก่อนหน้าไม่ได้';
    });
}

function listenForConfirmedOrder(database, orderKey, queueNumber) {
    const statusRef = database.ref(`orders/${orderKey}/status`);
    statusRef.on("value", snapshot => {
        const currentStatus = snapshot.val();
        const trackStatus = document.getElementById('trackStatus');
        if (!snapshot.exists()) {
            trackStatus.textContent = 'ออเดอร์ถูกยกเลิก';
            trackStatus.className = 'status-pill status-waiting';
            document.getElementById('receiptStatusMessage').textContent = 'ร้านลบออเดอร์นี้แล้ว หากต้องการสั่งใหม่ กรุณาติดต่อร้าน';
            document.getElementById('trackQueueAhead').textContent = 'ออเดอร์นี้ถูกนำออกจากคิวแล้ว';
            document.getElementById('receiptQueueAhead').textContent = 'ออเดอร์นี้ถูกนำออกจากคิวแล้ว';
            if (queueBoardListenerRef) queueBoardListenerRef.off("value");
            clearActiveOrderKey(orderKey);
            statusRef.off("value");
            return;
        }
        trackStatus.className = 'status-pill';
        updateReceiptStage(currentStatus);
        if (currentStatus === "รอทำ") {
            trackStatus.innerHTML = '⏳ รอทำ';
            trackStatus.classList.add('status-waiting');
        } else if (currentStatus === "กำลังทำ") {
            trackStatus.innerHTML = '🍳 กำลังปรุง';
            trackStatus.classList.add('status-cooking');
        } else if (currentStatus === "ทำเสร็จแล้ว") {
            trackStatus.innerHTML = '✅ พร้อมเสิร์ฟ!';
            trackStatus.classList.add('status-done');
            document.getElementById('receiptStatusMessage').textContent = 'อาหารพร้อมรับแล้ว';
            document.getElementById('trackQueueAhead').textContent = 'คิวของคุณพร้อมรับแล้ว';
            document.getElementById('receiptQueueAhead').textContent = 'คิวของคุณพร้อมรับแล้ว';
            if (queueBoardListenerRef) queueBoardListenerRef.off("value");
            clearActiveOrderKey(orderKey);
            playReadySound();
            document.getElementById("readyPopupQueueNumber").textContent = queueNumber;
            document.getElementById("readyPopup").style.display = "flex";
            statusRef.off("value");
        }
    });
}

function resetCart() {
    Object.keys(cart).forEach(name => {
        cart[name] = 0;
        const item = Object.values(menu).flat().find(menuItem => menuItem.name === name);
        const card = document.querySelector(`.menu-item[data-menu-key="${window.somtamMenuKey(name)}"]`);
        if (card && item) {
            card.classList.remove('is-selected');
            card.querySelector('.menu-controls').innerHTML = menuControlHtml(item);
        }
    });
    document.getElementById('customerName').value = "";
    document.getElementById('orderNote').value = "";
    document.getElementById('flavorChoice').value = "";
    document.getElementById('spiceChoice').value = "";
    document.querySelectorAll('.choice-pills button').forEach(button => {
        button.classList.remove('selected');
        button.setAttribute('aria-pressed', 'false');
    });
    updateTotalPrice();
    updateOrderSummary();
    validateCheckoutButton();
}

function showQueuePopup(number, order) {
    const popup = document.getElementById('queuePopup');
    const itemsContainer = document.getElementById('receiptItems');
    const itemLines = [];
    itemsContainer.replaceChildren();
    updateReceiptStage("รอทำ");

    document.getElementById('receiptCustomer').textContent = order.name;
    document.getElementById('receiptTitle').textContent = 'ส่งออเดอร์แล้ว';
    document.getElementById('receiptStatusMessage').textContent = 'ระบบกำลังจัดคิวอัตโนมัติ กรุณารอสักครู่';
    document.getElementById('receiptStatusMessage').classList.remove('is-confirmed');
    document.getElementById('receiptQueueAhead').textContent = 'กำลังจัดคิวอัตโนมัติ';
    document.getElementById('popupQueueNumber').textContent = number == null ? '—' : number;
    document.getElementById('receiptPayment').textContent = order.paymentMethod === 'เงินสด'
        ? 'จ่ายเงินสดตอนรับอาหาร'
        : 'ชำระโดยโอนที่หน้าร้าน';
    document.getElementById('receiptSpice').textContent = order.spice;
    document.getElementById('receiptFlavor').textContent = order.flavor || '';
    document.getElementById('receiptFlavor').closest('.receipt-row').hidden = !order.flavor;
    document.getElementById('receiptTotal').textContent = `฿${Number(order.total).toLocaleString('th-TH')}`;

    order.items.forEach(item => {
        const row = document.createElement('div');
        row.className = 'receipt-row receipt-item-row';
        const label = document.createElement('span');
        label.textContent = `${item.name} × ${item.qty}`;
        const price = document.createElement('strong');
        price.textContent = `฿${(item.price * item.qty).toLocaleString('th-TH')}`;
        row.append(label, price);
        itemsContainer.append(row);
        itemLines.push(`• ${item.name} × ${item.qty} — ฿${(item.price * item.qty).toLocaleString('th-TH')}`);
    });

    const noteRow = document.getElementById('receiptNoteRow');
    noteRow.hidden = !order.extraNote;
    document.getElementById('receiptNote').textContent = order.extraNote || '';
    latestOrderCopyText = [
        `ออเดอร์ร้านส้มตำสมดี — คิวที่ ${number == null ? 'กำลังจัดคิว' : number}`,
        `ชื่อลูกค้า: ${order.name}`,
        ...itemLines,
        `ความเผ็ด: ${order.spice}`,
        order.flavor ? `รสชาติ: ${order.flavor}` : '',
        order.extraNote ? `หมายเหตุ: ${order.extraNote}` : '',
        `ชำระเงิน: ${order.paymentMethod}`,
        `รวม: ฿${Number(order.total).toLocaleString('th-TH')}`
    ].filter(Boolean).join('\n');

    document.getElementById('copyOrderMessage').textContent = '';
    popup.style.display = 'flex';
}

function closeQueuePopup() {
    document.getElementById("queuePopup").style.display = "none";
    closeCartDrawer();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateReceiptStage(status) {
    const stage = document.getElementById('receiptStage');
    if (!stage) return;
    const steps = [...stage.querySelectorAll('.order-stage-step')];
    let activeIndex = 0;
    if (status === "กำลังทำ") activeIndex = 1;
    if (status === "ทำเสร็จแล้ว") activeIndex = 2;
    steps.forEach((step, index) => {
        step.classList.toggle('active', index === activeIndex);
        step.classList.toggle('complete', index < activeIndex);
    });
}

async function copyOrderReceipt() {
    const message = document.getElementById('copyOrderMessage');
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(latestOrderCopyText);
        } else {
            const temporaryInput = document.createElement('textarea');
            temporaryInput.value = latestOrderCopyText;
            temporaryInput.style.position = 'fixed';
            temporaryInput.style.opacity = '0';
            document.body.append(temporaryInput);
            temporaryInput.select();
            const copied = document.execCommand('copy');
            temporaryInput.remove();
            if (!copied) throw new Error('Clipboard copy is unavailable');
        }
        message.textContent = 'คัดลอกรายละเอียดออเดอร์แล้ว';
    } catch (error) {
        message.textContent = 'คัดลอกไม่สำเร็จ ลองกดค้างที่รายละเอียดออเดอร์';
    }
}

function scrollToCart() {
    document.body.classList.add('cart-open');
    document.getElementById('cartScrim').hidden = false;
    document.getElementById('closeCartButton').focus();
}

function closeCartDrawer() {
    document.body.classList.remove('cart-open');
    document.getElementById('cartScrim').hidden = true;
}

function filterMenus() {
    const query = document.getElementById('menuSearch').value.trim().toLocaleLowerCase('th');
    const section = document.getElementById(activeMenuTab);
    let visibleCount = 0;
    section.querySelectorAll('.menu-item').forEach(item => {
        const matches = item.dataset.menuName.includes(query);
        item.hidden = !matches;
        if (matches) visibleCount += 1;
    });
    section.querySelector('.search-empty').hidden = visibleCount !== 0;
}

function isMenuSoldOut(name) {
    const key = window.somtamMenuKey(name);
    const value = Object.hasOwn(menuAvailability, key) ? menuAvailability[key] : menuAvailability[name];
    return value === false || value === 'soldOut' || value === 'sold-out' || value === 'หมด' || value === 'หมดแล้ว';
}

function listenForMenuAvailability() {
    firebase.database().ref('menuAvailability').on('value', snapshot => {
        menuAvailability = snapshot.val() || {};
        const removedNames = [];
        document.querySelectorAll('.menu-item[data-menu-key]').forEach(card => {
            const itemName = card.querySelector('h3').textContent;
            const keyValue = Object.hasOwn(menuAvailability, card.dataset.menuKey) ? menuAvailability[card.dataset.menuKey] : menuAvailability[itemName];
            const soldOut = keyValue === false || keyValue === 'soldOut' || keyValue === 'sold-out' || keyValue === 'หมด' || keyValue === 'หมดแล้ว';
            card.classList.toggle('is-sold-out', soldOut);
            card.querySelector('.stock-chip').hidden = !soldOut;
            const item = Object.values(menu).flat().find(menuItem => menuItem.name === card.querySelector('h3').textContent);
            if (soldOut && item && cart[item.name] > 0) {
                cart[item.name] = 0;
                card.querySelector('.qty-number').textContent = '0';
                removedNames.push(item.name);
            }
        });
        updateMenuOrderControls();
        if (removedNames.length) {
            document.getElementById('menuAvailabilityNotice').textContent = `เมนู ${removedNames.join('、')} หมดแล้ว ระบบนำออกจากตะกร้า`;
            document.getElementById('menuAvailabilityNotice').hidden = false;
            updateTotalPrice();
            updateOrderSummary();
            validateCheckoutButton();
        }
    }, error => {
        // If stock rules are not configured yet, keep the menu usable by default.
        console.warn('Could not read menu availability', error);
    });
}

function randomMenu() {
    if (!isStoreAcceptingOrders) return;
    const allMainItems = [
        ...menu.lao,
        ...menu.tum,
        ...menu.season
    ];
    
    const randomIndex = Math.floor(Math.random() * allMainItems.length);
    const selectedItem = allMainItems[randomIndex];
    
    changeQty(selectedItem.name, 1);
    
    playOrderSound();
    
    alert(`🎲 สุ่มได้เมนู: ${selectedItem.name} 🌶️\nราคา ${selectedItem.price} บาท\n\nระบบเพิ่มลงตะกร้าให้แล้วจ้า!`);
    
    scrollToCart();
}

function setupReviews() {
    const reviewRef = firebase.database().ref('reviews');
    const picker = document.getElementById('ratingPicker');
    const form = document.getElementById('reviewForm');
    const message = document.getElementById('reviewMessage');
    if (!picker || !form || !message) return;

    picker.addEventListener('click', event => {
        const button = event.target.closest('[data-rating]');
        if (!button) return;
        selectedReviewRating = Number(button.dataset.rating);
        picker.querySelectorAll('[data-rating]').forEach(star => {
            const active = Number(star.dataset.rating) <= selectedReviewRating;
            star.classList.toggle('selected', active);
            star.setAttribute('aria-pressed', String(Number(star.dataset.rating) === selectedReviewRating));
        });
        document.getElementById('submitReview').disabled = false;
        message.textContent = '';
    });

    reviewRef.orderByChild('timestamp').limitToLast(100).on('value', snapshot => {
        const reviews = [];
        snapshot.forEach(child => {
            const review = child.val();
            if (review && Number(review.rating) >= 1 && Number(review.rating) <= 5) reviews.push({ id: child.key, ...review });
        });
        reviews.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
        renderReviews(reviews);
    }, error => {
        const root = document.getElementById('reviewsList');
        root.replaceChildren();
        const empty = document.createElement('p');
        empty.className = 'reviews-empty';
        empty.textContent = 'ยังโหลดรีวิวไม่ได้ กรุณาลองใหม่อีกครั้ง';
        root.append(empty);
        console.warn('Could not read reviews', error);
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (selectedReviewRating < 1 || selectedReviewRating > 5) return;
        const submit = document.getElementById('submitReview');
        submit.disabled = true;
        message.textContent = 'กำลังส่งรีวิว…';
        const review = {
            name: document.getElementById('reviewName').value.trim().slice(0, 40) || 'ลูกค้าร้านสมดี',
            rating: selectedReviewRating,
            comment: document.getElementById('reviewComment').value.trim().slice(0, 500),
            timestamp: firebase.database.ServerValue.TIMESTAMP
        };
        try {
            await reviewRef.push().set(review);
            form.reset();
            selectedReviewRating = 0;
            picker.querySelectorAll('[data-rating]').forEach(star => {
                star.classList.remove('selected');
                star.setAttribute('aria-pressed', 'false');
            });
            message.textContent = 'ขอบคุณสำหรับคะแนนและรีวิวค่ะ';
        } catch (error) {
            message.textContent = 'ส่งรีวิวไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
            console.warn('Could not submit review', error);
        } finally {
            submit.disabled = selectedReviewRating === 0;
        }
    });
}

function renderReviews(reviews) {
    const average = reviews.length ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / reviews.length : 0;
    document.getElementById('averageRating').textContent = reviews.length ? average.toFixed(1) : '—';
    document.getElementById('ratingStars').textContent = reviews.length ? '★'.repeat(Math.round(average)) + '☆'.repeat(5 - Math.round(average)) : '☆☆☆☆☆';
    document.getElementById('reviewCount').textContent = reviews.length ? `${reviews.length.toLocaleString('th-TH')} รีวิว` : 'ยังไม่มีรีวิว';
    const root = document.getElementById('reviewsList');
    root.replaceChildren();
    if (!reviews.length) {
        const empty = document.createElement('p');
        empty.className = 'reviews-empty';
        empty.textContent = 'ยังไม่มีรีวิว มาเป็นคนแรกที่ให้คะแนนร้านเราได้เลย';
        root.append(empty);
        return;
    }
    reviews.slice(0, 12).forEach(review => {
        const card = document.createElement('article');
        card.className = 'review-card';
        const top = document.createElement('div');
        top.className = 'review-card-top';
        const name = document.createElement('strong');
        name.textContent = review.name || 'ลูกค้าร้านสมดี';
        const stars = document.createElement('span');
        stars.className = 'review-stars';
        stars.textContent = '★'.repeat(Number(review.rating)) + '☆'.repeat(5 - Number(review.rating));
        top.append(name, stars);
        card.append(top);
        if (review.comment) {
            const comment = document.createElement('p');
            comment.textContent = review.comment;
            card.append(comment);
        }
        if (Number(review.timestamp)) {
            const date = document.createElement('time');
            date.className = 'review-date';
            date.dateTime = new Date(Number(review.timestamp)).toISOString();
            date.textContent = new Date(Number(review.timestamp)).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', year: 'numeric', month: 'short', day: 'numeric' });
            card.append(date);
        }
        root.append(card);
    });
}

renderMenus();
listenForStoreStatus();
listenForMenuAvailability();
setupReviews();
document.addEventListener('pointerdown', unlockNotificationAudio, { once: true });
document.addEventListener('keydown', unlockNotificationAudio, { once: true });
document.getElementById('closeCartButton').addEventListener('click', closeCartDrawer);
document.getElementById('cartScrim').addEventListener('click', closeCartDrawer);
document.getElementById('closeQueuePopupButton').addEventListener('click', closeQueuePopup);
document.getElementById('closeReadyPopupButton').addEventListener('click', closeReadyPopup);
document.getElementById('copyOrderButton').addEventListener('click', copyOrderReceipt);
document.getElementById('againOrderButton').addEventListener('click', closeQueuePopup);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        closeCartDrawer();
        document.getElementById('queuePopup').style.display = 'none';
        closeReadyPopup();
    }
});
document.getElementById('menuSearch').addEventListener('input', filterMenus);
document.getElementById('customerName').addEventListener('input', validateCheckoutButton);
document.getElementById('flavorChoice').addEventListener('change', validateCheckoutButton);
document.getElementById('spiceChoice').addEventListener('change', validateCheckoutButton);
document.querySelectorAll('.choice-pills').forEach(group => {
    group.addEventListener('click', event => {
        const button = event.target.closest('button[data-choice-value]');
        if (!button) return;

        const input = document.getElementById(group.dataset.choiceSet);
        const canClear = group.dataset.choiceSet === 'flavorChoice' && input.value === button.dataset.choiceValue;
        input.value = canClear ? '' : button.dataset.choiceValue;
        group.querySelectorAll('button[data-choice-value]').forEach(option => {
            const selected = option.dataset.choiceValue === input.value && input.value !== '';
            option.classList.toggle('selected', selected);
            option.setAttribute('aria-pressed', String(selected));
        });
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
});
restoreActiveOrderTracking();
validateCheckoutButton();
function closeReadyPopup() {
    document.getElementById("readyPopup").style.display = "none";
}
