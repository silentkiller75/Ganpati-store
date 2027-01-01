// "You may also like" and the discount labels, as the customer's phone works them out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRODUCTS } from "../src/seed.js";

const box = { exports: {} };
new Function("module", readFileSync("public/suggest.js", "utf8"))(box);
const { KINDS, habitsOf, suggester } = box.exports;
const all = PRODUCTS.map((p) => ({ fam: "", stock: "in", image: "", price: p.mrp, ...p })), one = (id) => all.find((p) => p.id === id);
const shop = (extra = []) => suggester([...all, ...extra]), names = (list) => list.map((p) => p.id);
const made = (name, cat = "chips", x = {}) => ({ id: name, name, cat, size: "", mrp: 10, price: 10, fam: "", stock: "in", image: "", ...x });

const kindOf = (p) => shop([p]).kindOf(p);

for (const [kind, { goes }] of Object.entries(KINDS)) for (const g of goes) assert.ok(KINDS[g], `${kind} goes with ${g}, which is not a kind`);
for (const p of all) assert.ok(shop().kindOf(p), `${p.name} is not known`);

// Named after food, but something else.
for (const [name, kind] of Object.entries({ "Tomato Ketchup": "sauce", "Cadbury Dairy Milk": "chocolate", "Parachute Coconut Oil": "hairoil", "Lay's Cream & Onion": "chips", "MDH Chana Masala": "masala", "Chana Dal": "dal", "Peanut Butter": "jam", "Milk Bread": "bread", "Kellogg's Corn Flakes": "cereal", "Khand": "sugar", "Pooja Ghee Diya": "diya", "Chilli Chicken Noodles": "noodles" }))
  assert.equal(kindOf(made(name, "none")), kind, name);
assert.equal(kindOf(made("Special 90 g", "chips")), "chips"); // its category says it

const milk = names(shop().goesWith([[one("amul-taaza-toned-milk"), 1]], { count: 8 }));
for (const id of ["britannia-sandwich-bread", "sugar", "quaker-oats"]) assert.ok(milk.includes(id), id);
const puja = names(shop().goesWith([[one("cycle-agarbatti"), 1]]));
for (const id of ["mangaldeep-camphor", "clay-diya", "cotton-wicks", "coconut"]) assert.ok(puja.includes(id), id);

// Never what is already there, another size of it, more of the same kind, or what is finished.
const sizes = [made("Milk 500 ml", "dairy", { id: "m1", fam: "m" }), made("Milk 1 l", "dairy", { id: "m2", fam: "m" }), made("Brown Bread", "dairy", { id: "b1", stock: "out" }), made("Jam Small", "sauces", { id: "j1", fam: "j" }), made("Jam Big", "sauces", { id: "j2", fam: "j" })], s = shop(sizes);
const row = names(s.goesWith([[sizes[0], 1]], { count: 40 }));
assert.ok(!row.includes("m1") && !row.includes("m2") && !row.includes("b1") && !row.includes("amul-taaza-toned-milk"));
const jams = names(s.goesWith([[one("britannia-sandwich-bread"), 1]], { count: 40 })).filter((id) => /^j\d$/.test(id));
assert.equal(jams.length, 1);

// What customers really buy together comes first, even when no line above knows it. Unknown ids don't matter.
assert.equal(names(shop().goesWith([[one("lays-classic-salted"), 1]], { together: { "lays-classic-salted": ["gone", "harpic-toilet-cleaner"] } }))[0], "harpic-toilet-cleaner");
assert.deepEqual(shop().goesWith([]), []);

// A mixed row: not one kind after another.
const kinds = shop().goesWith([[one("tata-tea-gold"), 1]], { count: 4 }).map((p) => shop().kindOf(p));
assert.equal(new Set(kinds).size, 4);

// Habits: bought every 3 days and 3 days ago is due, yesterday isn't yet, and what stopped long ago isn't any more.
const today = 20000, habits = (list) => habitsOf(list, today);
const [first, ...rest] = habits([["new", 1, today - 2, today - 2, 1], ["fresh", 5, today - 13, today - 1, 1], ["due", 5, today - 15, today - 3, 2], ["old", 5, today - 212, today - 200, 1]]);
assert.deepEqual([first.id, first.due, first.qty], ["due", true, 2]);
assert.deepEqual(rest.map((h) => [h.id, h.due]), [["fresh", false], ["new", false], ["old", false]]);
assert.ok(!habits([["twice", 2, today - 10, today - 5, 1]])[0].due); // two times is no habit yet
assert.ok(!habits([["today", 4, today - 9, today, 1]])[0].due);
assert.deepEqual(habitsOf(undefined, today), []);

// Taste: the kinds and categories this customer goes for. What they keep passing by moves back.
const likes = shop().tasteFor([[one("lays-classic-salted"), 1]]);
assert.ok(likes(one("kurkure-masala-munch")) > likes(one("harpic-toilet-cleaner")));
assert.equal(shop().tasteFor([])(one("sugar")), 0);
const before = names(shop().goesWith([[one("amul-taaza-toned-milk"), 1]], { count: 8 }));
assert.notEqual(names(shop().goesWith([[one("amul-taaza-toned-milk"), 1]], { count: 8, tired: (p) => (p.id === before[0] ? 0.38 : 1) }))[0], before[0]);

// Discount labels: never more than is true.
const app = readFileSync("public/app.js", "utf8"), [percent, offer] = new Function(`const rupees = (n) => "₹" + n; ${app.match(/^const percent = .*$/m)[0]} ${app.match(/^const offer = .*$/m)[0]} return [percent, offer];`)();
for (const [mrp, price, words] of [[20, 14, "30% off"], [600, 300, "50% off"], [100, 70.5, "29% off"], [500, 450, "₹50 off"], [60, 54, "10% off"], [30, 29, "₹1 off"], [1, 0.71, "29% off"]]) {
  assert.equal(offer({ mrp, price }), words);
  assert.ok(percent({ mrp, price }) <= ((mrp - price) * 100) / mrp + 1e-3);
}
console.log("Suggestions: all checks passed.");
