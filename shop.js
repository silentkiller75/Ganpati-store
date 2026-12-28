// Everything you need to edit is in this file.
const SHOP = {
  address: "",    // left as "", these show as "to be added" on the page
  hours: "",      // e.g. "7 am to 10 pm, every day"
  phone: "",      // as customers should see it, e.g. "+91 98xxx xxxxx"
  whatsapp: "",   // digits only with country code, e.g. "9198xxxxxxxx"
  sample: true,   // set to false once the products and prices below are yours
};

// SAMPLE PRODUCTS AND PRICES: replace with what the shop really sells.
//   name, hi    English and Hindi names (search finds both)
//   size        pack size
//   price, mrp  price in rupees; add mrp only when it is higher than price
//   stock       leave out when available, "low" for a few left, "out" for none
//   image       your photo, e.g. "photos/atta.jpg"; it replaces the drawing
//   art         the drawing: [shape, main colour, second colour, words on pack]
const CATEGORIES = [
  { id: "chips", name: "Chips & namkeen", tint: "#fdf3d7", products: [
    { name: "Salted potato chips", hi: "आलू चिप्स", size: "50 g", price: 20, art: ["pouch", "#f2b90f", "#d7261e", "CHIPS"] },
    { name: "Masala chips", hi: "मसाला चिप्स", size: "50 g", price: 20, art: ["pouch", "#1f5fc4", "#f7b500", "MASALA"] },
    { name: "Aloo bhujia", hi: "आलू भुजिया", size: "200 g", price: 52, mrp: 55, art: ["pouch", "#d8341f", "#ffd23f", "BHUJIA"] },
    { name: "Moong dal namkeen", hi: "मूंग दाल नमकीन", size: "200 g", price: 55, stock: "low", art: ["pouch", "#2f8f46", "#ffe27a", "MOONG"] },
    { name: "Butter popcorn", hi: "पॉपकॉर्न", size: "40 g", price: 10, stock: "out", art: ["pouch", "#6b3fa0", "#ffd23f", "POPCORN"] },
  ]},
  { id: "dairy", name: "Dairy, bread & eggs", tint: "#e6f1fb", products: [
    { name: "Toned milk", hi: "दूध", size: "500 ml", price: 28, art: ["carton", "#2c7fd1", "#ffffff", "MILK"] },
    { name: "Sandwich bread", hi: "ब्रेड", size: "400 g", price: 45, art: ["loaf", "#e7a94f", "#2456a6", "BREAD"] },
    { name: "Eggs", hi: "अंडे", size: "6 pcs", price: 48, art: ["eggs", "#d99a6c", "#8a9bb0", ""] },
    { name: "Curd", hi: "दही", size: "400 g", price: 35, art: ["tub", "#ffffff", "#2c7fd1", "CURD"] },
    { name: "Paneer", hi: "पनीर", size: "200 g", price: 90, stock: "low", art: ["brick", "#3aa05a", "#ffffff", "PANEER"] },
    { name: "Butter", hi: "मक्खन", size: "100 g", price: 60, art: ["brick", "#ffd23f", "#d7261e", "BUTTER"] },
  ]},
  { id: "biscuits", name: "Biscuits & bakery", tint: "#fbe9dc", products: [
    { name: "Glucose biscuits", hi: "ग्लूकोज़ बिस्कुट", size: "100 g", price: 10, art: ["roll", "#f4c430", "#c8321f", "GLUCOSE"] },
    { name: "Marie biscuits", hi: "मैरी बिस्कुट", size: "200 g", price: 35, art: ["roll", "#d64527", "#fff0cf", "MARIE"] },
    { name: "Choco cream biscuits", hi: "चॉकलेट क्रीम बिस्कुट", size: "120 g", price: 30, art: ["roll", "#4b2a1c", "#f0a84b", "CHOCO"] },
    { name: "Rusk", hi: "टोस्ट", size: "300 g", price: 50, art: ["pouch", "#c9772b", "#fff0cf", "RUSK"] },
    { name: "Butter cookies", hi: "बटर कुकीज़", size: "150 g", price: 40, art: ["box", "#24508f", "#f6d27a", "COOKIES"] },
  ]},
  { id: "grains", name: "Atta, rice & dal", tint: "#f3ecd9", products: [
    { name: "Wheat flour", hi: "आटा", size: "5 kg", price: 240, mrp: 260, art: ["sack", "#e8892b", "#fff6df", "ATTA"] },
    { name: "Basmati rice", hi: "बासमती चावल", size: "1 kg", price: 120, art: ["sack", "#1f7a4d", "#ffe9a8", "RICE"] },
    { name: "Toor dal", hi: "तूर दाल", size: "1 kg", price: 160, art: ["sack", "#f0be3c", "#a5321e", "TOOR"] },
    { name: "Moong dal", hi: "मूंग दाल", size: "500 g", price: 70, art: ["sack", "#7fae3a", "#fffbe0", "MOONG"] },
    { name: "Gram flour", hi: "बेसन", size: "500 g", price: 50, art: ["sack", "#d9532c", "#ffe9a8", "BESAN"] },
    { name: "Poha", hi: "पोहा", size: "500 g", price: 35, art: ["sack", "#3f78b5", "#ffffff", "POHA"] },
  ]},
  { id: "oil", name: "Oil, ghee & sugar", tint: "#fff3c9", products: [
    { name: "Mustard oil", hi: "सरसों का तेल", size: "1 litre", price: 165, art: ["bottle", "#e0a21b", "#b8231c", "OIL"] },
    { name: "Sunflower oil", hi: "सूरजमुखी तेल", size: "1 litre", price: 150, art: ["bottle", "#f7d046", "#1f7a4d", "OIL"] },
    { name: "Cow ghee", hi: "घी", size: "500 ml", price: 330, art: ["jar", "#f5c542", "#b8231c", "GHEE"] },
    { name: "Sugar", hi: "चीनी", size: "1 kg", price: 46, art: ["sack", "#f3f6fa", "#2c7fd1", "SUGAR"] },
    { name: "Salt", hi: "नमक", size: "1 kg", price: 28, art: ["sack", "#ffffff", "#c8321f", "SALT"] },
  ]},
  { id: "masala", name: "Masala & spices", tint: "#fde4dc", products: [
    { name: "Turmeric powder", hi: "हल्दी", size: "100 g", price: 32, art: ["box", "#f0b21b", "#a5321e", "HALDI"] },
    { name: "Red chilli powder", hi: "लाल मिर्च", size: "100 g", price: 45, art: ["box", "#c8231c", "#ffd88a", "MIRCH"] },
    { name: "Coriander powder", hi: "धनिया", size: "100 g", price: 30, art: ["box", "#3c8a43", "#fff0c2", "DHANIA"] },
    { name: "Garam masala", hi: "गरम मसाला", size: "50 g", price: 42, art: ["box", "#6a2f1a", "#f3b548", "GARAM"] },
    { name: "Cumin seeds", hi: "जीरा", size: "100 g", price: 48, art: ["jar", "#a8743a", "#3c8a43", "JEERA"] },
  ]},
  { id: "drinks", name: "Drinks & juices", tint: "#e2f3ee", products: [
    { name: "Orange drink", hi: "ऑरेंज ड्रिंक", size: "600 ml", price: 40, art: ["bottle", "#f58220", "#1e5fb3", "ORANGE"] },
    { name: "Cola can", hi: "कोला", size: "300 ml", price: 40, art: ["can", "#c4161c", "#ffffff", "COLA"] },
    { name: "Mango juice", hi: "आम का जूस", size: "1 litre", price: 110, mrp: 120, art: ["carton", "#f6a41c", "#fff3c9", "MANGO"] },
    { name: "Lemon soda", hi: "नींबू सोडा", size: "600 ml", price: 40, art: ["bottle", "#b9dc4a", "#16803c", "LEMON"] },
    { name: "Drinking water", hi: "पानी", size: "1 litre", price: 20, art: ["bottle", "#bfe3f5", "#1e5fb3", "WATER"] },
  ]},
  { id: "sweets", name: "Chocolates & sweets", tint: "#efe4f5", products: [
    { name: "Milk chocolate", hi: "मिल्क चॉकलेट", size: "50 g", price: 45, art: ["bar", "#5b2a86", "#f3d37a", "MILK"] },
    { name: "Dark chocolate", hi: "डार्क चॉकलेट", size: "50 g", price: 60, art: ["bar", "#3a1f16", "#d9a24b", "DARK"] },
    { name: "Wafer bar", hi: "वेफ़र", size: "36 g", price: 25, art: ["bar", "#cf2027", "#ffffff", "WAFER"] },
    { name: "Soan papdi", hi: "सोन पापड़ी", size: "250 g", price: 80, art: ["box", "#e08a1e", "#fff3d1", "SOAN"] },
    { name: "Gulab jamun tin", hi: "गुलाब जामुन", size: "500 g", price: 130, stock: "low", art: ["can", "#a3283b", "#ffe3a1", "GULAB"] },
  ]},
  { id: "produce", name: "Fruit & vegetables", tint: "#e8f4dc", products: [
    { name: "Bananas", hi: "केले", size: "6 pcs", price: 40, art: ["banana", "#f7cf3d", "#8a6a1c", ""] },
    { name: "Apples", hi: "सेब", size: "500 g", price: 90, art: ["round", "#cf2a2a", "#4c9a3b", ""] },
    { name: "Tomatoes", hi: "टमाटर", size: "500 g", price: 25, art: ["round", "#e8462b", "#3f8a35", ""] },
    { name: "Onions", hi: "प्याज़", size: "1 kg", price: 40, art: ["round", "#a8406b", "#d9b38c", ""] },
    { name: "Potatoes", hi: "आलू", size: "1 kg", price: 30, art: ["round", "#c99a5b", "", ""] },
    { name: "Lemons", hi: "नींबू", size: "4 pcs", price: 20, art: ["round", "#f2d92e", "#4c9a3b", ""] },
  ]},
  { id: "tea", name: "Tea & coffee", tint: "#e4efe3", products: [
    { name: "Assam tea", hi: "चायपत्ती", size: "250 g", price: 130, art: ["box", "#1d7a3e", "#ffd23f", "TEA"] },
    { name: "Instant coffee", hi: "कॉफ़ी", size: "50 g", price: 175, art: ["jar", "#4a2a1a", "#c8321f", "COFFEE"] },
    { name: "Green tea bags", hi: "ग्रीन टी", size: "25 bags", price: 145, art: ["box", "#a5cf5a", "#ffffff", "GREEN"] },
    { name: "Malt drink", hi: "माल्ट ड्रिंक", size: "500 g", price: 240, art: ["jar", "#c98b45", "#23489c", "MALT"] },
  ]},
  { id: "instant", name: "Noodles & instant food", tint: "#fff0d2", products: [
    { name: "Masala noodles", hi: "मसाला नूडल्स", size: "70 g", price: 14, art: ["pouch", "#ffcb1f", "#cf2027", "NOODLES"] },
    { name: "Vermicelli", hi: "सेवई", size: "400 g", price: 48, art: ["pouch", "#2e8b57", "#fff0c2", "SEVAI"] },
    { name: "Upma mix", hi: "उपमा मिक्स", size: "180 g", price: 55, art: ["box", "#e2572b", "#fff3d1", "UPMA"] },
    { name: "Tomato soup", hi: "टमाटर सूप", size: "50 g", price: 55, art: ["pouch", "#c4261d", "#cfe8a5", "SOUP"] },
    { name: "Oats", hi: "ओट्स", size: "400 g", price: 85, art: ["box", "#2b63b0", "#ffe4a8", "OATS"] },
  ]},
  { id: "sauces", name: "Sauces & spreads", tint: "#fce6e2", products: [
    { name: "Tomato ketchup", hi: "टमाटर केचप", size: "500 g", price: 120, art: ["bottle", "#c4261d", "#ffffff", "KETCHUP"] },
    { name: "Honey", hi: "शहद", size: "250 g", price: 125, art: ["jar", "#d98a17", "#f7c93e", "HONEY"] },
    { name: "Mixed fruit jam", hi: "जैम", size: "200 g", price: 80, art: ["jar", "#a81e3c", "#ffffff", "JAM"] },
    { name: "Mango pickle", hi: "आम का अचार", size: "300 g", price: 95, art: ["jar", "#c7641c", "#2f8f46", "ACHAR"] },
    { name: "Green chilli sauce", hi: "ग्रीन चिली सॉस", size: "200 g", price: 60, stock: "out", art: ["bottle", "#3f8a35", "#f7c93e", "CHILLI"] },
  ]},
  { id: "bath", name: "Bath & body", tint: "#e3eefa", products: [
    { name: "Bath soap", hi: "नहाने का साबुन", size: "100 g", price: 38, art: ["brick", "#e986a8", "#ffffff", "SOAP"] },
    { name: "Handwash", hi: "हैंडवॉश", size: "200 ml", price: 85, art: ["pump", "#5bbf9a", "#ffffff", "WASH"] },
    { name: "Body lotion", hi: "बॉडी लोशन", size: "200 ml", price: 180, art: ["pump", "#24509e", "#ffffff", "LOTION"] },
    { name: "Toothpaste", hi: "टूथपेस्ट", size: "150 g", price: 95, art: ["tube", "#ffffff", "#cf2027", "PASTE"] },
    { name: "Face wash", hi: "फ़ेस वॉश", size: "100 ml", price: 140, art: ["tube", "#8cc46a", "#ffffff", "NEEM"] },
  ]},
  { id: "hair", name: "Hair care", tint: "#f0e8f7", products: [
    { name: "Shampoo", hi: "शैम्पू", size: "180 ml", price: 150, art: ["flip", "#6d3fa8", "#f3e2a6", "SHINE"] },
    { name: "Coconut hair oil", hi: "नारियल तेल", size: "200 ml", price: 95, art: ["flip", "#1f62c4", "#ffffff", "COCO"] },
    { name: "Amla hair oil", hi: "आंवला तेल", size: "200 ml", price: 105, art: ["flip", "#1c6b3c", "#ffe27a", "AMLA"] },
    { name: "Conditioner", hi: "कंडीशनर", size: "180 ml", price: 165, art: ["tube", "#b8405f", "#ffe9ee", "SOFT"] },
  ]},
  { id: "cleaning", name: "Cleaning & laundry", tint: "#dff2f5", products: [
    { name: "Washing powder", hi: "कपड़े धोने का पाउडर", size: "1 kg", price: 110, mrp: 120, art: ["sack", "#1f6fd0", "#ffe14a", "WASH"] },
    { name: "Dishwash bar", hi: "बर्तन का साबुन", size: "200 g", price: 20, art: ["brick", "#4aa84e", "#fff27a", "DISH"] },
    { name: "Dishwash liquid", hi: "डिशवॉश लिक्विड", size: "500 ml", price: 105, art: ["flip", "#c9d92e", "#16803c", "LEMON"] },
    { name: "Floor cleaner", hi: "फ़र्श क्लीनर", size: "1 litre", price: 190, art: ["bottle", "#e2719c", "#5a2a86", "FLOOR"] },
  ]},
  { id: "puja", name: "Puja items", tint: "#fdeccf", products: [
    { name: "Incense sticks", hi: "अगरबत्ती", size: "100 g", price: 60, art: ["incense", "#b8231c", "#f5c542", "AGARBATTI"] },
    { name: "Clay diya", hi: "मिट्टी का दीया", size: "12 pcs", price: 40, art: ["diya", "#b5592b", "#f7a91b", ""] },
    { name: "Camphor", hi: "कपूर", size: "50 g", price: 75, art: ["tub", "#fdfdfd", "#e08a1e", "KAPUR"] },
    { name: "Coconut", hi: "नारियल", size: "1 pc", price: 35, art: ["coconut", "#7a4a26", "#b98a52", ""] },
    { name: "Cotton wicks", hi: "रुई की बत्ती", size: "100 pcs", price: 20, art: ["pouch", "#e2571e", "#fff6df", "BATTI"] },
  ]},
];
