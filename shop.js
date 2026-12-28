// Everything you need to edit is in this file.
// Anything left as "" shows up on the page as a dashed "to be added" note.
const SHOP = {
  address: "",
  hours: "",      // e.g. "7 am to 10 pm, every day"
  phone: "",      // as customers should see it, e.g. "+91 98xxx xxxxx"
  whatsapp: "",   // digits only with country code, e.g. "9198xxxxxxxx"
};

// SAMPLE STOCK: replace with what the shop really sells.
// Each item: [English name, Hindi name, unit, amount added per tap]
const SHELVES = [
  { en: "Atta, rice & dal", hi: "आटा, चावल, दाल", items: [
    ["Wheat flour", "आटा", "kg", 5],
    ["Basmati rice", "बासमती चावल", "kg", 1],
    ["Toor dal", "तूर दाल", "kg", 0.5],
    ["Moong dal", "मूंग दाल", "kg", 0.5],
    ["Chana dal", "चना दाल", "kg", 0.5],
    ["Gram flour", "बेसन", "kg", 0.5],
    ["Poha", "पोहा", "kg", 0.5],
    ["Semolina", "सूजी", "kg", 0.5],
  ]},
  { en: "Oil, sugar & masala", hi: "तेल, चीनी, मसाला", items: [
    ["Mustard oil", "सरसों का तेल", "litre", 1],
    ["Ghee", "घी", "litre", 0.5],
    ["Sugar", "चीनी", "kg", 1],
    ["Jaggery", "गुड़", "kg", 0.5],
    ["Salt", "नमक", "packet", 1],
    ["Turmeric", "हल्दी", "packet", 1],
    ["Red chilli powder", "लाल मिर्च", "packet", 1],
    ["Cumin", "जीरा", "packet", 1],
  ]},
  { en: "Milk, bread & eggs", hi: "दूध, ब्रेड, अंडे", items: [
    ["Milk", "दूध", "litre", 0.5],
    ["Curd", "दही", "packet", 1],
    ["Paneer", "पनीर", "packet", 1],
    ["Bread", "ब्रेड", "packet", 1],
    ["Eggs", "अंडे", "pcs", 6],
  ]},
  { en: "Tea & snacks", hi: "चाय, नाश्ता", items: [
    ["Tea", "चायपत्ती", "packet", 1],
    ["Biscuits", "बिस्कुट", "packet", 1],
    ["Namkeen", "नमकीन", "packet", 1],
    ["Instant noodles", "नूडल्स", "packet", 1],
    ["Papad", "पापड़", "packet", 1],
  ]},
  { en: "Soap & cleaning", hi: "साबुन, सफ़ाई", items: [
    ["Bath soap", "नहाने का साबुन", "pcs", 1],
    ["Washing powder", "कपड़े धोने का पाउडर", "kg", 1],
    ["Dishwash bar", "बर्तन का साबुन", "pcs", 1],
    ["Toothpaste", "टूथपेस्ट", "pcs", 1],
  ]},
  { en: "Puja items", hi: "पूजा सामग्री", items: [
    ["Incense sticks", "अगरबत्ती", "packet", 1],
    ["Camphor", "कपूर", "packet", 1],
    ["Cotton wicks", "रुई की बत्ती", "packet", 1],
    ["Coconut", "नारियल", "pcs", 1],
  ]},
];
