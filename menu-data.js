window.SOMTAM_MENU = {
    lao: [
        { name: "เหลาปูม้า+กุ้งสด+หอยแครง", price: 180 },
        { name: "เหลาปูม้า+กุ้งสด", price: 160 },
        { name: "เหลาปูม้า+หอยแครง", price: 170 },
        { name: "เหลาปูม้า+หอยโข่ง", price: 160 },
        { name: "เหลาหอยแครง/หอยโข่ง", price: 110 },
        { name: "เหลากุ้งสด/กุ้งสุก", price: 100 },
        { name: "เหลาหอยแครง+กุ้งสด", price: 130 }
    ],
    tum: [
        { name: "ตำปูม้า+หอยแครง+กุ้งสด", price: 160 },
        { name: "ตำปูม้า+หอยแครง", price: 140 },
        { name: "ตำปูม้า+กุ้งสด", price: 130 },
        { name: "ตำกุ้งสด+หอยแครง", price: 100 },
        { name: "ตำปูม้าสด", price: 90 },
        { name: "ตำหอยแครง", price: 80 },
        { name: "ตำหอยโข่ง", price: 60 },
        { name: "ตำกุ้งสด/กุ้งสุก", price: 70 },
        { name: "ตำทะเลน้อย", price: 60 },
        { name: "ตำปูปลาร้า", price: 40 },
        { name: "ตำลาว", price: 40 },
        { name: "ตำไทย", price: 40 },
        { name: "ตำโคราช", price: 40 },
        { name: "ตำแตง", price: 40 },
        { name: "ตำถั่วฝักยาว", price: 50 },
        { name: "ตำป่า", price: 50 },
        { name: "ตำมั่ว", price: 50 },
        { name: "ตำเส้นแก้ว", price: 50 },
        { name: "ตำป่าเส้นแก้ว/ขนมจีน", price: 55 },
        { name: "ตำซั่วขนมจีน", price: 45 }
    ],
    season: [
        { name: "ตำผลไม้", price: 50 },
        { name: "ตำข้าวโพด", price: 50 },
        { name: "ตำมะม่วง", price: 50 },
        { name: "ตำส้มโอ", price: 50 },
        { name: "ตำกระท้อน", price: 60 }
    ],
    topping: [
        { name: "ไข่เค็ม", price: 12 },
        { name: "ไข่เยี่ยวม้า", price: 12 },
        { name: "หมูยอ", price: 10 },
        { name: "หอยดอง", price: 20 },
        { name: "ขนมจีน", price: 5 }
    ]
};

window.SOMTAM_CATEGORIES = [
    { id: "lao", label: "เมนูเหลา", icon: "🍲" },
    { id: "tum", label: "เมนูตำ", icon: "🌶️" },
    { id: "season", label: "ตามฤดูกาล", icon: "🥭" },
    { id: "topping", label: "ท็อปปิ้ง", icon: "🥚" }
];

window.somtamMenuKey = function (name) {
    return Array.from(new TextEncoder().encode(name), byte => byte.toString(16).padStart(2, "0")).join("");
};
