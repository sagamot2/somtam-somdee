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

const PROMPTPAY_NUMBER = "0801138627";
const cart = {};
let latestOrderKey = null;
let slipBase64 = null;

const menu = {
    lao: [
        { name: "เทส", price: 0.01},
        { name: "เหลาม้า+กุ้งสด+หอยแครง", price: 170 },
        { name: "เหลาปูม้า+กุ้งสด", price: 150 },
        { name: "เหลาปูม้า+หอยแครง", price: 160 },
        { name: "เหลากุ้งสด+หอยโข่ง", price: 150 },
        { name: "เหลาหอยแครง/หอยโข่ง", price: 100 },
        { name: "เหลากุ้งสด/กุ้งสุก", price: 100 },
        { name: "เหลาหอยแครง+กุ้งสด", price: 120 }
    ],
    tum: [
        { name: "ตำปูม้า+หอยแครง+กุ้งสด", price: 150 },
        { name: "ตำปูม้า+หอยแครง", price: 130 },
        { name: "ตำปูม้า+กุ้งสด", price: 120 },
        { name: "ตำกุ้งสด+หอยแครง", price: 90 },
        { name: "ตำกุ้งสุก", price: 90 },
        { name: "ตำปูม้าสด", price: 90 },
        { name: "ตำหอยแครง", price: 80 },
        { name: "ตำหอยโข่ง", price: 80 },
        { name: "ตำปูปลาร้า", price: 40 },
        { name: "ตำลาว", price: 40 },
        { name: "ตำไทย", price: 40 }
    ],
    season: [
        { name: "ตำส้มโอ", price: 45 },
        { name: "ตำกระท้อน", price: 45 },
        { name: "ตำมะม่วง", price: 45 },
        { name: "ตำผลไม้", price: 50 },
        { name: "ตำข้าวโพด", price: 45 }
    ],
    topping: [
        { name: "ไข่เค็ม", price: 12 },
        { name: "ไข่เยี่ยวม้า", price: 12 },
        { name: "หมูยอ", price: 10 },
        { name: "หอยดอง", price: 10 },
        { name: "ขนมจีน", price: 5 }
    ]
};

const categoryIcons = { lao: '🍲', tum: '🌶️', season: '🥭', topping: '🥚' };

function showTab(tabId, event) {
    document.querySelectorAll('.menu-section').forEach(section => {
        section.classList.remove('active');
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    document.getElementById(tabId).classList.add('active');
    
    if (event && event.target) {
        event.target.classList.add('active');
        event.target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
}

function escapeId(name) {
    return btoa(unescape(encodeURIComponent(name))).replace(/=+$/, '');
}

function renderMenus() {
    Object.entries(menu).forEach(([cat, items]) => {
        const container = document.getElementById(cat);
        container.innerHTML = '';
        const icon = categoryIcons[cat];

        items.forEach(item => {
            cart[item.name] = 0;
            const div = document.createElement('div');
            div.className = 'menu-item';
            const id = escapeId(item.name);
            div.innerHTML = `
                <div class="menu-img-placeholder">${icon}</div>
                <div class="menu-info">
                    <h3>${item.name}</h3>
                    <p>${item.price} ฿</p>
                </div>
                <div class="menu-controls">
                    <button class="btn-qty" onclick="changeQty('${item.name.replace(/'/g, "\\'")}', -1)">-</button>
                    <span class="qty-number" id="qty-${id}">0</span>
                    <button class="btn-qty" onclick="changeQty('${item.name.replace(/'/g, "\\'")}', 1)">+</button>
                </div>
            `;
            container.appendChild(div);
        });
    });
    updateTotalPrice();
    updateOrderSummary();
}

function changeQty(name, delta) {
    cart[name] = Math.max(0, (cart[name] || 0) + delta);
    const qtyEl = document.getElementById(`qty-${escapeId(name)}`);
    qtyEl.textContent = cart[name];
    
    qtyEl.style.transform = 'scale(1.3)';
    qtyEl.style.color = '#ff5722';
    setTimeout(() => {
        qtyEl.style.transform = 'scale(1)';
        qtyEl.style.color = 'inherit';
    }, 150);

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
    document.getElementById('totalPrice').textContent = total.toFixed(2);
    document.getElementById('cartCount').textContent = count;
    updatePromptPayQR(total);
}

function updatePromptPayQR(amount) {
    const img = document.getElementById('promptpayQR');
    img.src = `https://promptpay.io/${PROMPTPAY_NUMBER}/${amount.toFixed(2)}.png`;
}

function updateOrderSummary() {
    const summaryContainer = document.getElementById('orderSummary');
    summaryContainer.innerHTML = '';
    let hasItems = false;

    for (const [name, qty] of Object.entries(cart)) {
        if (qty > 0) {
            hasItems = true;
            const price = findPriceByName(name);
            const totalItemPrice = (price * qty).toFixed(2);
            
            summaryContainer.innerHTML += `
                <div class="cart-item">
                    <div class="cart-item-info">
                        <span class="item-name">${name}</span>
                        <span class="item-qty">จำนวน ${qty}</span>
                    </div>
                    <div class="item-price">${totalItemPrice} ฿</div>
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
    const method = btn.getAttribute('data-method');
    const promptpaySection = document.getElementById('promptpaySection');
    
    if (method === 'พร้อมเพย์') {
        promptpaySection.style.display = 'block';
        promptpaySection.style.animation = 'fadeUp 0.3s ease forwards';
    } else {
        promptpaySection.style.display = 'none';
    }
    validateCheckoutButton();
}

function handleSlipUpload(event) {
    const file = event.target.files[0];
    if (file) {
        document.getElementById('slipName').textContent = "✅ อัปโหลดสลิปเรียบร้อย: " + file.name;
        const reader = new FileReader();
        reader.onload = function(e) {
            slipBase64 = e.target.result;
            validateCheckoutButton();
        };
        reader.readAsDataURL(file);
    } else {
        document.getElementById('slipName').textContent = "";
        slipBase64 = null;
        validateCheckoutButton();
    }
}

function validateCheckoutButton() {
    const btn = document.getElementById('checkoutBtn');
    const activeMethod = document.querySelector('.pay-card.active').getAttribute('data-method');
    const hasItems = Object.values(cart).some(qty => qty > 0);

    if (!hasItems) {
        btn.disabled = true;
        btn.textContent = "โปรดเลือกอาหารก่อน";
        return;
    }

    if (activeMethod === 'พร้อมเพย์' && !slipBase64) {
        btn.disabled = true;
        btn.textContent = "กรุณาแนบสลิปโอนเงิน";
    } else {
        btn.disabled = false;
        btn.textContent = "ยืนยันคำสั่งซื้อ 🚀";
    }
}

function playOrderSound() {
    const audio = new Audio('https://cdn.pixabay.com/download/audio/2021/08/04/audio_0625c1539c.mp3?filename=success-1-6297.mp3');
    audio.play().catch(e => console.log(e));
}
function playReadySound() {
    const audio = new Audio('https://cdn.pixabay.com/download/audio/2022/03/10/audio_c8c8a73467.mp3?filename=service-bell-ring-14610.mp3');
    audio.play().catch(e => console.log(e));
}
async function sendToDiscord(orderNumber, customerName, items, total, paymentMethod, note, base64Image) {
    const webhookUrl = "https://discord.com/api/webhooks/1519206658352480406/Ur4uenu-a68_oFjIJ8Dnk2j5pf-tPQUAWInXlhqatMj9QVXjsl4H3xvqyNAaR85bLnrm";

    let orderSummary = "";
    items.forEach(item => {
        orderSummary += `• ${item.name} **x${item.qty}** —  *${(item.price * item.qty).toFixed(2)} ฿*\n`;
    });

    const embedMessage = {
        title: `🚨 ออเดอร์ใหม่เข้า! คิวที่: #${orderNumber}`,
        color: 16734039,
        fields: [
            { name: "👤 ชื่อลูกค้า", value: `**${customerName}**`, inline: true },
            { name: "💳 วิธีชำระเงิน", value: paymentMethod, inline: true },
            { name: "📋 รายการอาหาร", value: orderSummary, inline: false }
        ],
        footer: { text: "ส้มตำสมดี Delivery System 🌶️" },
        timestamp: new Date().toISOString()
    };

    if (note) {
        embedMessage.fields.push({ name: "📝 หมายเหตุจากลูกค้า", value: `\`\`\`${note}\`\`\``, inline: false });
    }

    embedMessage.fields.push({ name: "💰 ยอดรวมทั้งสิ้น", value: `**${total.toFixed(2)} บาท**`, inline: false });

    const formData = new FormData();

    if (base64Image) {
        const res = await fetch(base64Image);
        const blob = await res.blob();
        formData.append('files[0]', blob, 'slip.jpg');
        embedMessage.image = { url: "attachment://slip.jpg" };
        formData.append('payload_json', JSON.stringify({ embeds: [embedMessage] }));
    } else {
        formData.append('payload_json', JSON.stringify({ embeds: [embedMessage] }));
    }

    try {
        await fetch(webhookUrl, { method: 'POST', body: formData });
    } catch (error) {
        console.error(error);
    }
}

async function sendOrder() {
    const items = [];
    let total = 0;
    for (const [name, qty] of Object.entries(cart)) {
        if (qty > 0) {
            const price = findPriceByName(name);
            total += price * qty;
            items.push({ name, qty, price });
        }
    }

    const customerName = document.getElementById("customerName").value.trim();
    const orderNote = document.getElementById("orderNote").value.trim();
    const paymentMethod = document.querySelector('.pay-card.active').getAttribute('data-method');

    if (!customerName) {
        alert("กรุณาระบุชื่อลูกค้าเพื่อให้ทางร้านเรียกคิวได้ถูกต้องครับ");
        document.getElementById("customerName").focus();
        return;
    }

    const db = firebase.database();
    const checkoutBtn = document.getElementById('checkoutBtn');
    checkoutBtn.disabled = true;
    checkoutBtn.textContent = "กำลังส่งคำสั่งซื้อ...";

    try {
        const lastOrderSnap = await db.ref("lastOrderNumber").get();
        let lastOrderNumber = lastOrderSnap.exists() ? lastOrderSnap.val() : 0;

        let newOrderNumber = lastOrderNumber + 1;
        if (newOrderNumber > 9999) newOrderNumber = 1;

        const orderData = {
            orderNumber: newOrderNumber,
            name: customerName,
            items,
            total,
            paymentMethod: paymentMethod,
            slipImage: slipBase64 || "",
            note: orderNote,
            status: "รอทำ", 
            timestamp: new Date().toISOString()
        };

        const orderRef = db.ref("orders").push();
        latestOrderKey = orderRef.key;

        await orderRef.set(orderData);
        await db.ref("lastOrderNumber").set(newOrderNumber);
        
        await sendToDiscord(newOrderNumber, customerName, items, total, paymentMethod, orderNote, slipBase64);

        playOrderSound();
        showQueuePopup(newOrderNumber);
        listenForOrderStatus(latestOrderKey, newOrderNumber);
        resetCart();

    } catch (err) {
        console.error(err);
        alert("เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง");
        checkoutBtn.disabled = false;
        validateCheckoutButton();
    }
}

function listenForOrderStatus(orderKey, queueNumber) {
    const db = firebase.database();
    const statusRef = db.ref("orders/" + orderKey + "/status");

    const trackerSection = document.getElementById('trackerSection');
    const trackQueueNumber = document.getElementById('trackQueueNumber');
    const trackStatus = document.getElementById('trackStatus');
    
    trackerSection.style.display = 'block';
    trackQueueNumber.textContent = queueNumber;

    statusRef.on("value", (snapshot) => {
        const currentStatus = snapshot.val();
        
        if (currentStatus) {
            trackStatus.className = 'status-pill'; 
            
            if (currentStatus === "รอทำ") {
                trackStatus.innerHTML = '⏳ รอทำ';
                trackStatus.classList.add('status-waiting');
            } else if (currentStatus === "กำลังทำ") {
                trackStatus.innerHTML = '🍳 กำลังปรุง';
                trackStatus.classList.add('status-cooking');
          } else if (currentStatus === "ทำเสร็จแล้ว") {
                trackStatus.innerHTML = '✅ พร้อมเสิร์ฟ!';
                trackStatus.classList.add('status-done');
                setTimeout(() => {
                    playReadySound();
                    document.getElementById("readyPopupQueueNumber").textContent = queueNumber;
                    document.getElementById("readyPopup").style.display = "flex";
                }, 500);
                statusRef.off();
            }
        }
    });
}

function resetCart() {
    Object.keys(cart).forEach(name => {
        cart[name] = 0;
        const qtyEl = document.getElementById(`qty-${escapeId(name)}`);
        if (qtyEl) qtyEl.textContent = "0";
    });
    document.getElementById('customerName').value = "";
    document.getElementById('orderNote').value = "";
    document.getElementById('slipUpload').value = "";
    document.getElementById('slipName').textContent = "";
    slipBase64 = null;
    
    updateTotalPrice();
    updateOrderSummary();
    validateCheckoutButton();
}

function showQueuePopup(number) {
    document.getElementById("popupQueueNumber").textContent = number;
    document.getElementById("queuePopup").style.display = "flex";
}

function closeQueuePopup() {
    document.getElementById("queuePopup").style.display = "none";
    document.getElementById('trackerSection').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function randomMenu() {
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
    
    document.getElementById('cartSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

renderMenus();
validateCheckoutButton();
function closeReadyPopup() {
    document.getElementById("readyPopup").style.display = "none";
}