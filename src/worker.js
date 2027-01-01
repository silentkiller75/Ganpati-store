// The store's server: catalogue, customer accounts, orders and admin.
// Runs on Cloudflare Workers with a D1 (SQLite) database bound as DB.
import { CATEGORIES, PRODUCTS } from "./seed.js";

const DAY = 86400;
const CUSTOMER_DAYS = 60, ADMIN_DAYS = 7;
// Shown after the total on every order. The owner can change it in Shop details.
const STATUSES = ["new", "done", "cancelled"]; // done = delivered and paid. Older versions also had packed and sent; both count as new.
const IST = 19800; // reports use Indian days

const TABLES = [
  `CREATE TABLE IF NOT EXISTS shop (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, name TEXT NOT NULL, tint TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', pos INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, cat TEXT NOT NULL, name TEXT NOT NULL, hi TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '',
    mrp REAL NOT NULL CHECK (mrp > 0), price REAL NOT NULL CHECK (price > 0 AND price <= mrp),
    stock INTEGER CHECK (stock IS NULL OR stock >= 0), image TEXT NOT NULL DEFAULT '', art TEXT NOT NULL DEFAULT '', checked INTEGER NOT NULL DEFAULT 0, pos INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, data BLOB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL, salt TEXT NOT NULL, pin TEXT NOT NULL, created INTEGER NOT NULL)`,
  // user_id is '' for an admin session; tag ties that session to the current admin password.
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, tag TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS orders (no INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
    items TEXT NOT NULL, total REAL NOT NULL, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new', created INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, no)`,
  `CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)`,
];

// Changes made after the first version went live. Each is added once; data already there is kept.
const UPGRADES = [
  `ALTER TABLE users ADD COLUMN address TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN khata INTEGER NOT NULL DEFAULT 0`, // not used any more: every unpaid order is udhaar
  `ALTER TABLE users ADD COLUMN khata_link TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE orders ADD COLUMN address TEXT`, // NULL = order from before addresses, '' = customer collects
  `ALTER TABLE orders ADD COLUMN pay TEXT NOT NULL DEFAULT 'cod'`,
  `ALTER TABLE orders ADD COLUMN paid INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE orders ADD COLUMN noted INTEGER NOT NULL DEFAULT 0`, // 1 = written in Khatabook
  `CREATE INDEX IF NOT EXISTS orders_created ON orders (created)`,
  `ALTER TABLE orders ADD COLUMN edited INTEGER NOT NULL DEFAULT 0`, // when the customer last changed it
  `ALTER TABLE users ADD COLUMN verified INTEGER NOT NULL DEFAULT 0`, // 1 = the owner saw a WhatsApp message from this number
  `ALTER TABLE orders ADD COLUMN key TEXT`, // made by the customer's browser, so sending the same order twice saves it once
  `CREATE UNIQUE INDEX IF NOT EXISTS orders_key ON orders (user_id, key) WHERE key IS NOT NULL`,
  `ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0`, // 1 = may log in and see their orders, but not order
  `ALTER TABLE users ADD COLUMN khata_limit REAL`, // most they may owe on udhaar, NULL = no limit
  `CREATE TABLE IF NOT EXISTS pushes (endpoint TEXT PRIMARY KEY, tag TEXT NOT NULL, created INTEGER NOT NULL)`, // the owner's devices that get order alerts
  `ALTER TABLE users ADD COLUMN app INTEGER NOT NULL DEFAULT 0`, // 1 = has opened the installed app while logged in
  `CREATE INDEX IF NOT EXISTS orders_open ON orders (no) WHERE status NOT IN ('done', 'cancelled')`,
  `ALTER TABLE orders ADD COLUMN fee REAL NOT NULL DEFAULT 0`, // the delivery charge, already part of total
  `CREATE TABLE IF NOT EXISTS thumbs (id TEXT PRIMARY KEY, data TEXT NOT NULL)`, // the small copy of each picture, as a data: address
  // Udhaar outside orders. kind 'add' = the customer owes it (old notebook, counter), 'paid' = money received.
  // state: 0 = counts, 1 = an 'add' that is paid, 2 = taken back by the owner. key stops a double tap from saving twice.
  `CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL CHECK (amount > 0),
    note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, state INTEGER NOT NULL DEFAULT 0, paid_by INTEGER, key TEXT UNIQUE)`,
  `CREATE INDEX IF NOT EXISTS ledger_user ON ledger (user_id, id)`,
  `CREATE INDEX IF NOT EXISTS ledger_due ON ledger (user_id) WHERE kind = 'add' AND state = 0`,
  `ALTER TABLE orders ADD COLUMN paid_by INTEGER`, // the 'paid' row that covered this udhaar order
  `ALTER TABLE users ADD COLUMN extra REAL NOT NULL DEFAULT 0`, // money received that hasn't covered a whole order yet
  `ALTER TABLE products ADD COLUMN fam TEXT NOT NULL DEFAULT ''`, // the same in every size of one product, '' = only one size
  `ALTER TABLE products ADD COLUMN front INTEGER NOT NULL DEFAULT 0`, // above 0 = the owner put it at the top of the home page, smallest number first
  `ALTER TABLE orders ADD COLUMN lacks TEXT NOT NULL DEFAULT '[]'`, // what the owner took out because the shop didn't have it: [{ id, name, size, qty }]
  // "Money received" and "Paid" became one tick. Safe to run again: nothing sets paid any more.
  `UPDATE orders SET status = 'done' WHERE paid = 1 AND status NOT IN ('done', 'cancelled')`,
  `ALTER TABLE products ADD COLUMN milk INTEGER`, // 1 = a milk packet, 0 = not, NULL = its name decides
  // Who wanted something that wasn't there: they tapped "Tell me when it's back", or the owner took it out of their order.
  `CREATE TABLE IF NOT EXISTS waits (user_id TEXT NOT NULL, product TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, product))`,
];
// Counts the changes, so adding one above is enough for every existing database to get it.
const SCHEMA = "u" + UPGRADES.length;

class Fail extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const now = () => Math.floor(Date.now() / 1000);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const random = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const enc = new TextEncoder();
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const hmac = async (secret, s) => {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(s)));
};
const same = (a, b) => {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  return d === 0;
};
const reply = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
});

// ---- input checks ----
const text = (v, max, label, needed) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (needed && !s) throw new Fail(400, `${label} is missing.`);
  if (s.length > max) throw new Fail(400, `${label} is too long.`);
  return s;
};
const phoneOf = (v) => {
  const d = String(v ?? "").replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");
  if (!/^[6-9]\d{9}$/.test(d)) throw new Fail(400, "Enter a 10-digit mobile number.");
  return d;
};
const pinOf = (v) => {
  const s = String(v ?? "");
  if (!/^\d{6}$/.test(s)) throw new Fail(400, "The PIN must be 6 digits.");
  return s;
};
const weakPin = (pin) => /^(\d)\1+$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin);
const timeOf = (v) => {
  if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Fail(400, "That time is not valid.");
  return v || "";
};
const imageRef = (v) => {
  if (!v) return "";
  if (!/^[0-9a-f]{24}$/.test(v)) throw new Fail(400, "That picture is not valid.");
  return v;
};
// points: the shop's own delivery points. They may be short, like "Gate 2".
const addressOf = (v, needed, points = []) => {
  const s = text(v, 300, "Address");
  if (points.includes(s)) return s;
  if (needed && !s) throw new Fail(400, points.length ? "Choose where we should deliver." : "Add your delivery address.");
  if (s && s.length < 8) throw new Fail(400, "Write the full delivery address.");
  return s;
};
const productOf = (b) => {
  const mrp = Math.round(Number(b.mrp) * 100) / 100, price = Math.round(Number(b.price) * 100) / 100;
  if (!(mrp > 0 && mrp < 1e6)) throw new Fail(400, "Enter the MRP.");
  if (!(price > 0)) throw new Fail(400, "Enter the selling price.");
  if (price > mrp) throw new Fail(400, "The selling price can't be more than the MRP.");
  const stock = b.stock === null || b.stock === "" || b.stock === undefined ? null : Number(b.stock);
  if (stock !== null && !(Number.isInteger(stock) && stock >= 0 && stock < 1e6)) throw new Fail(400, "Stock must be a whole number, or empty.");
  return { cat: text(b.cat, 40, "Category", true), name: text(b.name, 100, "Name", true), hi: text(b.hi, 100, "Hindi name"),
    size: text(b.size, 40, "Size"), mrp, price, stock, image: imageRef(b.image) };
};

// ---- too many tries ----
// Counts before the secret is checked, so parallel guesses can't slip past the limit.
async function limit(db, key, max, seconds) {
  const t = now();
  const row = await db.prepare(`INSERT INTO attempts (key, n, until) VALUES (?1, 1, ?2)
    ON CONFLICT (key) DO UPDATE SET n = CASE WHEN until < ?3 THEN 1 ELSE n + 1 END, until = CASE WHEN until < ?3 THEN ?2 ELSE until END
    RETURNING n, until`).bind(key, t + seconds, t).first();
  if (row.n > max) throw new Fail(429, `Too many tries. Wait ${Math.max(1, Math.ceil((row.until - t) / 60))} minutes and try again.`);
}

// One home has a huge number of IPv6 addresses that share their first half, so only that half is counted.
const lineOf = (ip) => {
  if (!ip.includes(":")) return ip;
  const [a, b] = ip.split("::").map((x) => (x ? x.split(":") : []));
  return (b ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a).slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":");
};

// ---- sessions ----
// The browser holds a random token in a cookie that scripts can't read. The database keeps only its hash.
const COOKIE = { user: "__Host-gs", admin: "__Host-gsa" };
const cookie = (kind, value, age) => `${COOKIE[kind]}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const readCookie = (req, kind) => {
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|; )${COOKIE[kind]}=([0-9a-f]{64})(?:;|$)`));
  return m && m[1];
};
async function startSession(env, kind, userId, tag = "") {
  const token = random(32), age = (kind === "admin" ? ADMIN_DAYS : CUSTOMER_DAYS) * DAY;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sessions WHERE expires < ?`).bind(now()),
    env.DB.prepare(`DELETE FROM attempts WHERE until < ?`).bind(now()),
    env.DB.prepare(`INSERT INTO sessions (id, user_id, tag, expires) VALUES (?, ?, ?, ?)`).bind(await sha(token), userId, tag, now() + age),
  ]);
  return { "set-cookie": cookie(kind, token, age) };
}
async function userOf(req, env) {
  const token = readCookie(req, "user");
  if (!token) return null;
  return env.DB.prepare(`SELECT u.id, u.name, u.phone, u.address, u.khata_link, u.khata_limit, u.verified, u.blocked, u.app FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires > ?`)
    .bind(await sha(token), now()).first();
}
// With what this customer buys most often, from their last 10 orders, so the store can offer it again.
async function userWithUsual(env, u) {
  // What this customer buys, for their own suggestions only: on how many days, the first and the last of those days, and how many each time.
  const [r, w] = await env.DB.batch([env.DB.prepare(`SELECT json_extract(i.value,'$.id') AS id, COUNT(DISTINCT day) AS times, MIN(day) AS first, MAX(day) AS last, CAST(ROUND(AVG(json_extract(i.value,'$.qty'))) AS INTEGER) AS qty
    FROM (SELECT no, (created + ${IST}) / ${DAY} AS day, items FROM orders WHERE user_id = ? AND status <> 'cancelled' ORDER BY no DESC LIMIT 60) o, json_each(o.items) i
    GROUP BY 1 ORDER BY COUNT(*) DESC, MAX(o.no) DESC LIMIT 40`).bind(u.id), waitsOf(env.DB, u.id)]);
  return { ...userOut(u), again: r.results.slice(0, 12).map((x) => x.id), habits: r.results.map((x) => [x.id, x.times, x.first, x.last, x.qty]), waits: w.results.map((x) => x.product) };
}
const waitsOf = (db, user) => db.prepare(`SELECT product FROM waits WHERE user_id = ? AND created > ? ORDER BY created DESC LIMIT 60`).bind(user, now() - 90 * DAY);
// They have it now: what is in the order that was just saved (no, or else their newest one) isn't waited for any more.
const gotIt = (db, user, json, no = null) => db.prepare(`DELETE FROM waits WHERE user_id = ?1 AND product IN (SELECT json_extract(value,'$.id') FROM json_each(?2))
  AND (SELECT items FROM orders WHERE no = COALESCE(?3, (SELECT MAX(no) FROM orders WHERE user_id = ?1))) = ?2`).bind(user, json, no);
const userOut = (u) => ({ name: u.name, phone: u.phone, address: u.address || "", verified: !!u.verified, khataLink: u.khata_link, app: !!u.app });
async function needUser(req, env) {
  const u = await userOf(req, env);
  if (!u) throw new Fail(401, "Please log in.");
  return u;
}
const adminTag = (env) => hmac(env.APP_SECRET, "admin:" + env.ADMIN_PASSWORD);
async function isAdmin(req, env) {
  const token = readCookie(req, "admin");
  if (!token || !env.ADMIN_PASSWORD || !env.APP_SECRET) return false;
  const s = await env.DB.prepare(`SELECT tag FROM sessions WHERE id = ? AND user_id = '' AND expires > ?`).bind(await sha(token), now()).first();
  return !!s && same(s.tag, await adminTag(env));
}
const needSecrets = (env) => {
  if ((env.APP_SECRET || "").length < 32 || (env.ADMIN_PASSWORD || "").length < 12)
    throw new Fail(503, "Setup isn't finished: add ADMIN_PASSWORD (12+ characters) and APP_SECRET (32+ characters).");
};

// ---- first run ----
let ready;
async function setup(db) {
  const version = await db.prepare(`SELECT value FROM shop WHERE key = 'schema'`).first().catch((e) => { if (/no such table/i.test(e.message)) return null; throw e; });
  if (version?.value === SCHEMA) return;
  await db.batch(TABLES.map((t) => db.prepare(t)));
  for (const u of UPGRADES) await db.prepare(u).run().catch((e) => { if (!/duplicate column/i.test(e.message)) throw e; });
  await seed(db);
  await db.prepare(`INSERT INTO shop (key, value) VALUES ('schema', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1`).bind(SCHEMA).run();
}
async function seed(db) {
  const seeded = await db.prepare(`SELECT 1 FROM shop WHERE key = 'seeded'`).first();
  if (seeded) return;
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO categories (id, name, tint, pos) SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.tint'), key FROM json_each(?)`).bind(JSON.stringify(CATEGORIES)),
    db.prepare(`INSERT OR IGNORE INTO products (id, cat, name, hi, size, mrp, price, art, pos) SELECT json_extract(value,'$.id'), json_extract(value,'$.cat'), json_extract(value,'$.name'),
      json_extract(value,'$.hi'), json_extract(value,'$.size'), json_extract(value,'$.mrp'), json_extract(value,'$.mrp'), json_extract(value,'$.art'), key FROM json_each(?)`).bind(JSON.stringify(PRODUCTS)),
    db.prepare(`INSERT OR IGNORE INTO shop (key, value) VALUES ('seeded', '1')`),
  ]);
}

// ---- catalogue ----
// Kept in memory for a few seconds, so a rush of visitors doesn't become a rush of database reads.
// The sizes of one product stand together, smallest first, where the first of them stood.
const together = (list) => {
  const at = new Map();
  list.forEach((p, i) => { p.fam && !at.has(p.fam) && at.set(p.fam, i); });
  return at.size ? list.map((p, i) => [p.fam ? at.get(p.fam) : i, p]).sort((a, b) => a[0] - b[0] || a[1].mrp - b[1].mrp).map((x) => x[1]) : list;
};
// One milk packet and nothing else has its own, smaller delivery charge. The owner can say what counts as milk; otherwise the name does.
const saysMilk = (p) => /\b(milk|doodh|dudh)\b|\bamul (taaza|gold|shakti)\b|दूध/i.test(`${p.name} ${p.hi}`) && !/dairy milk|choco|shake|powder|condensed|soap|wash|lotion|cream|bikis|biscuit|cookie|rusk|bread|cake|toffee|candy|badam|butter|ghee|flavou?red|चॉकलेट/i.test(p.name);
const feeFor = (shop, items, products) => (items.length === 1 && items[0].qty === 1 && products.find((p) => p.id === items[0].id)?.milk ? Math.min(+shop.fee, +shop.fee_milk) : +shop.fee);
let cached = { at: 0 };
async function catalogue(db, fresh) {
  if (!fresh && Date.now() - cached.at < 10000) return cached.data;
  const [shop, cats, prods] = await db.batch([
    db.prepare(`SELECT key, value FROM shop WHERE key IN ('address','hours','phone','whatsapp','fee','fee_milk','deliver_at','order_by','upi','closed','closed_note','edit_on','edit_minutes','open_from','open_to','banner','banner_note','banner_to','points','best','best_day','together','wishes_off','wishes_dates')`),
    db.prepare(`SELECT id, name, tint, image FROM categories ORDER BY pos`),
    db.prepare(`SELECT id, cat, name, hi, size, mrp, price, stock, image, art, checked, fam, front, milk FROM products ORDER BY pos, rowid`),
  ]);
  const data = {
    shop: { address: "", hours: "", phone: "", whatsapp: "", fee: "4", fee_milk: "1", deliver_at: "19:30", order_by: "18:30", upi: "", closed: "", closed_note: "", edit_on: "1", edit_minutes: "10", open_from: "", open_to: "", banner: "", banner_note: "", banner_to: "", points: "", best: "[]", best_day: "", together: "{}", wishes_off: "", wishes_dates: "", ...Object.fromEntries(shop.results.map((r) => [r.key, r.value])) },
    categories: cats.results,
    products: together(prods.results).map((p) => ({ ...p, milk: p.milk === null ? saysMilk(p) : !!p.milk, art: p.art ? JSON.parse(p.art) : null })),
  };
  cached = { at: Date.now(), data };
  return data;
}
// Best sellers, and what goes together. Best sellers are the products in the most orders, from the newest 1,000 orders of the last 30 days. Worked out once
// a day and kept with the shop's details, so that opening the store never reads the orders. (json_each has a column
// called id too, so the grouping spells out the product's.)
const findBest = (db) => db.batch([
  db.prepare(`INSERT INTO shop (key, value) SELECT 'best', json_group_array(id) FROM (
    SELECT json_extract(i.value,'$.id') AS id FROM orders o, json_each(o.items) i
    WHERE o.no > (SELECT COALESCE(MAX(no), 0) FROM orders) - 1000 AND o.created >= ? AND o.status <> 'cancelled'
    GROUP BY json_extract(i.value,'$.id') ORDER BY COUNT(*) DESC, SUM(json_extract(i.value,'$.qty')) DESC LIMIT 12) WHERE true ON CONFLICT (key) DO UPDATE SET value = excluded.value`).bind(now() - 30 * DAY),
  // What is bought together in one order, by at least two different customers, so it never shows what one person buys.
  db.prepare(`INSERT INTO shop (key, value) SELECT 'together', json_group_object(id, json(goes)) FROM (SELECT id, json_group_array(other) AS goes FROM (
    WITH bought AS (SELECT DISTINCT o.no, o.user_id, json_extract(i.value,'$.id') AS id FROM orders o, json_each(o.items) i
      WHERE o.no > (SELECT COALESCE(MAX(no), 0) FROM orders) - 1000 AND o.created >= ? AND o.status <> 'cancelled' AND o.user_id <> '')
    SELECT a.id, b.id AS other FROM bought a JOIN bought b ON b.no = a.no AND b.id <> a.id GROUP BY a.id, b.id HAVING COUNT(DISTINCT a.user_id) > 1 ORDER BY COUNT(DISTINCT a.user_id) DESC, COUNT(*) DESC LIMIT 300) GROUP BY id) WHERE true
    ON CONFLICT (key) DO UPDATE SET value = excluded.value`).bind(now() - 90 * DAY),
  db.prepare(`INSERT INTO shop (key, value) VALUES ('best_day', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1`).bind(String(today()))]).catch(() => {});
let bestFor = 0;
// Shoppers see "a few left", not the exact count.
// The UPI ID is given only to customers who have placed an order.
// Closed by the owner's button, or by the clock when order times are set. Both times are Indian time, "HH:MM".
const clockWords = (t) => `${+t.slice(0, 2) % 12 || 12}${t.endsWith(":00") ? "" : t.slice(2)} ${t < "12" ? "am" : "pm"}`;
const resting = ({ open_from: from, open_to: to }) => {
  if (!from || !to) return false;
  const t = new Date((now() + IST) * 1000).toISOString().slice(11, 16);
  return from < to ? t < from || t >= to : t < from && t >= to;
};
const closedNow = (shop) => (shop.closed ? { closed: true, closed_note: shop.closed_note } : resting(shop) ? { closed: true, closed_note: `Opens at ${clockWords(shop.open_from)}.` } : { closed: false, closed_note: "" });
const pointsOf = (shop) => (shop.points ? shop.points.split("\n") : []); // one on each line
const forShoppers = (d) => ({ ...d, shop: { ...d.shop, ...closedNow(d.shop), best: JSON.parse(d.shop.best), together: JSON.parse(d.shop.together), points: pointsOf(d.shop), best_day: undefined, upi: undefined, fee: +d.shop.fee, fee_milk: undefined, feeMilk: Math.min(+d.shop.fee, +d.shop.fee_milk), editMinutes: d.shop.edit_on ? +d.shop.edit_minutes : 0 }, products: d.products.map(({ checked, stock, ...p }) => ({ ...p, stock: stock === null || stock > 5 ? "in" : stock > 0 ? "low" : "out", max: stock === null ? 50 : Math.min(stock, 50) })),
  pricesChecked: d.products.every((p) => p.checked) });

// Seconds left in which the customer may still change this order. Confirmed money ends it at once.
const editFor = (o, shop) => (shop.edit_on && o.status === "new" && !o.paid && !o.noted ? Math.max(0, o.created + shop.edit_minutes * 60 - now()) : 0);
const orderOut = (shop) => (o) => ({ ...o, items: JSON.parse(o.items), lacks: JSON.parse(o.lacks), status: STATUSES.includes(o.status) ? o.status : "new", editFor: editFor(o, shop) });
const TAKE = `UPDATE products SET stock = stock - (SELECT json_extract(value,'$.qty') FROM json_each(?1) WHERE json_extract(value,'$.id') = products.id)
  WHERE stock IS NOT NULL AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?1))`;
const ORDER = "no, items, total, fee, note, status, address, pay, paid, noted, edited, created, lacks", PAGE = 20;
const OPEN = `status NOT IN ('done', 'cancelled')`;
// What a customer still owes. Every order counts, however they said they would pay, until the owner marks it paid; less money received that is left over.
const owes = (who, but = "") => `((SELECT COALESCE(SUM(total), 0) FROM orders WHERE user_id = ${who} AND ${OPEN} ${but})
  + (SELECT COALESCE(SUM(amount), 0) FROM ledger WHERE user_id = ${who} AND kind = 'add' AND state = 0) - (SELECT extra FROM users WHERE id = ${who}))`;
// ?2 is the customer. Blocked customers can't order. Until the owner has checked a customer's number, they can
// have only one order waiting. Nobody goes over the udhaar limit the owner set for them.
const mayOrder = (total) => `EXISTS (SELECT 1 FROM users m WHERE m.id = ?2 AND m.blocked = 0
  AND (m.verified = 1 OR NOT EXISTS (SELECT 1 FROM orders WHERE user_id = ?2 AND ${OPEN}))
  AND (m.khata_limit IS NULL OR ${total} + ${owes("?2")} <= m.khata_limit))`;
// The most, in rupees, that someone can order before the owner has checked their number, so a fake order can't take all the stock.
const FIRST_MAX = 5000;
// Items ordered while their stock wasn't counted took nothing off the shelf. Orders from before this was noted count as taken.
const TAKEN = `COALESCE(json_extract(i.value,'$.counted'), 1) = 1`;
const putBack = (db, also = "") => db.prepare(`UPDATE products SET stock = stock + (SELECT SUM(json_extract(i.value,'$.qty')) FROM orders o, json_each(o.items) i WHERE o.no = ?1 AND json_extract(i.value,'$.id') = products.id AND ${TAKEN})
  WHERE stock IS NOT NULL AND id IN (SELECT json_extract(i.value,'$.id') FROM orders o, json_each(o.items) i WHERE o.no = ?1 AND ${TAKEN} AND o.status = ?2 ${also})`);
// ---- hisab: one customer's udhaar ----
// Everything not paid yet, oldest first. ?1 is the customer.
const DUE = `SELECT 'order' AS kind, no AS id, total AS amount, created, items, '' AS note FROM orders WHERE user_id = ?1 AND ${OPEN}
  UNION ALL SELECT 'add', id, amount, created, NULL, note FROM ledger WHERE user_id = ?1 AND kind = 'add' AND state = 0`;
async function hisab(db, id) {
  const [due, paid, who] = await db.batch([
    db.prepare(`SELECT * FROM (${DUE}) ORDER BY created, kind, id`).bind(id),
    db.prepare(`SELECT id, amount, note, created FROM ledger WHERE user_id = ? AND kind = 'paid' AND state = 0 ORDER BY id DESC LIMIT 12`).bind(id),
    db.prepare(`SELECT id, name, phone, extra, ${owes("u.id")} AS owes FROM users u WHERE id = ?`).bind(id)]);
  if (!who.results[0]) throw new Fail(404, "That customer no longer has an account.");
  return { ...who.results[0], paid: paid.results,
    due: due.results.map(({ items, ...d }) => (items ? { ...d, note: JSON.parse(items).map((i) => `${i.qty} x ${i.name}`).join(", ") } : d)) };
}
const amountOf = (v) => {
  const n = Math.round(Number(v) * 100) / 100;
  if (!(n > 0 && n < 1e6)) throw new Fail(400, "Type the amount in rupees.");
  return n;
};
async function saveOrder(env, statements) {
  try { return await env.DB.batch(statements); } catch (e) {
    if (/CHECK/i.test(e.message)) throw new Fail(409, "Something in your cart just sold out. Reload the page and try again.");
    throw e;
  } finally { cached.at = 0; }
}
// Checks what the customer sent. held, no and was: the items, number and total this order already has, when it is being changed.
async function readOrder(env, u, body, held = new Map(), no = 0, was = 0) {
  if (u.blocked) throw new Fail(403, "Online ordering is switched off for your account. Please message the shop.");
  const note = text(body.note, 500, "Note"), want = new Map();
  for (const i of Array.isArray(body.items) ? body.items.slice(0, 100) : []) {
    if (!Number.isInteger(i?.qty) || i.qty < 1 || i.qty > 50) throw new Fail(400, "Check the quantities in your cart.");
    want.set(String(i.id), i.qty);
  }
  // Prices come from the database, never from the browser.
  const { products, shop } = await catalogue(env.DB, true);
  const shut = closedNow(shop);
  if (shut.closed) throw new Fail(409, "The shop is closed right now. " + (shut.closed_note || "Please order later."));
  const address = body.deliver === false ? "" : addressOf(body.address, true, pointsOf(shop));
  const items = products.filter((p) => want.has(p.id)).map((p) => ({ id: p.id, name: p.name, size: p.size, price: p.price, qty: want.get(p.id), counted: p.stock !== null }));
  if (items.length !== want.size) throw new Fail(409, "Some items are no longer sold. Reload the page and check your cart.");
  if (!items.length && !note) throw new Fail(400, "Your cart is empty.");
  const left = (p) => p.stock + (held.get(p.id) || 0), short = products.filter((p) => p.stock !== null && want.get(p.id) > left(p));
  if (short.length) throw new Fail(409, `Not enough left: ${short.map((p) => `${p.name} (${left(p)})`).join(", ")}.`);
  const fee = address && items.length ? feeFor(shop, items, products) : 0; // nothing is charged when the customer collects it
  const total = Math.round((items.reduce((s, i) => s + i.price * i.qty, 0) + fee) * 100) / 100;
  // The customer agreed to the total on their screen, so a new price is shown to them first.
  if (typeof body.seen === "number" && body.seen !== total) throw new Fail(409, "Prices have changed. Check the new total, then try again. If this comes back, reload the page.");
  if (!u.verified && total - fee > FIRST_MAX) throw new Fail(409, `Your order can be up to ₹${FIRST_MAX.toLocaleString("en-IN")} until the shop has checked your number. Remove something, or message the shop on WhatsApp.`);
  if (u.khata_limit !== null && total > was) { // making an order smaller is always fine
    const { n } = await env.DB.prepare(`SELECT ${owes("?1", "AND no <> ?2")} AS n`).bind(u.id, no).first();
    if (n + total > u.khata_limit) throw new Fail(409, `This is more than your udhaar limit. You have ₹${Math.max(0, Math.floor(u.khata_limit - n))} left. Remove something, or pay the shop some of your hisab first.`);
  }
  return { items, json: JSON.stringify(items), total, fee, note, address, shop };
}

// Someone ordered a thing the shop doesn't have. It leaves the order, or only as many stay as there are (have), the total
// follows, and the store shows it as out of stock. total is the one on the owner's screen, as the customer may just have changed the order.
async function takeOut(env, no, id, have, total) {
  const o = await env.DB.prepare(`SELECT status, items, lacks, total, fee FROM orders WHERE no = ?`).bind(no).first();
  if (!o) throw new Fail(404, "Order not found.");
  if (o.status !== "new") throw new Fail(409, `This order is ${o.status === "done" ? "paid" : "cancelled"}, so it can't be changed.`);
  const items = JSON.parse(o.items), item = items.find((i) => i.id === id);
  if (!item || o.total !== total) throw new Fail(409, "This order was just changed. Look at it again.");
  if (!Number.isInteger(have) || have < 0 || have >= item.qty) throw new Fail(400, "Choose how many you have.");
  // The ones that stay come off a shelf that is now counted, so cancelling the order puts them back.
  const next = items.flatMap((i) => (i !== item ? [i] : have ? [{ ...i, qty: have, counted: true }] : []));
  if (!next.length) throw new Fail(400, "Nothing else is in this order. Cancel the order instead.");
  const lacks = JSON.parse(o.lacks), was = lacks.find((l) => l.id === id), qty = item.qty - have;
  if (was) was.qty += qty; else lacks.push({ id, name: item.name, size: item.size, qty });
  const { shop, products } = await catalogue(env.DB), fee = Math.min(o.fee, feeFor(shop, next, products)); // never more than before
  const sum = Math.round((next.reduce((s, i) => s + i.price * i.qty, 0) + fee) * 100) / 100, json = JSON.stringify(next);
  const [r] = await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET items = ?1, total = ?2, lacks = ?3, fee = ?7 WHERE no = ?4 AND status = 'new' AND items = ?5 AND total = ?6`).bind(json, sum, JSON.stringify(lacks), no, o.items, o.total, fee),
    env.DB.prepare(`UPDATE products SET stock = 0 WHERE id = ?1 AND EXISTS (SELECT 1 FROM orders WHERE no = ?2 AND items = ?3)`).bind(id, no, json),
    env.DB.prepare(`INSERT OR REPLACE INTO waits (user_id, product, created) SELECT user_id, ?1, ?4 FROM orders WHERE no = ?2 AND items = ?3 AND user_id <> ''`).bind(id, no, json, now()),
  ]);
  if (!r.meta.changes) throw new Fail(409, "This order was just changed. Look at it again.");
  return { items: next, total: sum, fee, lacks };
}

const routes = {
  "GET /api/shop": async ({ env, ctx }) => {
    const d = await catalogue(env.DB), day = today();
    if (ctx && d.shop.best_day !== String(day) && bestFor !== day) { bestFor = day; ctx.waitUntil(findBest(env.DB)); ctx.waitUntil(tidyImages(env.DB)); }
    return reply(forShoppers(d));
  },
  // The small pictures, many in one request, so that a page full of products costs one request and not one each.
  // The database puts the answer together, which keeps the work here tiny.
  "GET /api/thumbs": async ({ env, url }) => {
    const ids = (url.searchParams.get("ids") || "").split(",").filter((x) => PICTURE.test(x)).slice(0, 24);
    const r = await env.DB.prepare(`SELECT json_group_object(id, data) AS all_of_them FROM thumbs WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).first();
    return new Response(r.all_of_them, { headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  },
  "GET /api/me": async ({ req, env }) => {
    const u = await userOf(req, env);
    return reply({ user: u && await userWithUsual(env, u) });
  },

  // ---- customers ----
  "POST /api/signup": async ({ env, body, ip }) => {
    needSecrets(env);
    const name = text(body.name, 60, "Name", true), phone = phoneOf(body.phone), pin = pinOf(body.pin);
    if (weakPin(pin)) throw new Fail(400, "That PIN is too easy to guess. Choose another.");
    await limit(env.DB, "signup:" + ip, 30, 3600);
    const id = random(12), salt = random(16);
    const r = await env.DB.prepare(`INSERT OR IGNORE INTO users (id, phone, name, salt, pin, created) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, phone, name, salt, await hmac(env.APP_SECRET, salt + pin), now()).run();
    if (!r.meta.changes) throw new Fail(409, "This number already has an account. Log in instead.");
    return reply({ user: userOut({ name, phone }) }, 200, await startSession(env, "user", id));
  },
  "POST /api/login": async ({ env, body, ip }) => {
    needSecrets(env);
    const phone = phoneOf(body.phone), pin = pinOf(body.pin);
    await limit(env.DB, "ip:" + ip, 40, 3600);
    await limit(env.DB, `login:${phone}:${ip}`, 5, 900);
    await limit(env.DB, "login:" + phone, 20, 3600);
    const u = await env.DB.prepare(`SELECT * FROM users WHERE phone = ?`).bind(phone).first();
    const hash = await hmac(env.APP_SECRET, (u ? u.salt : "none") + pin);
    if (!u || !same(hash, u.pin)) throw new Fail(401, "The phone number or PIN is wrong.");
    await env.DB.prepare(`DELETE FROM attempts WHERE key IN (?, ?)`).bind(`login:${phone}:${ip}`, "login:" + phone).run();
    return reply({ user: await userWithUsual(env, u) }, 200, await startSession(env, "user", u.id));
  },
  // "Tell me when it's back": { add: [product ids], drop: [product ids] }.
  "PUT /api/waits": async ({ req, env, body }) => {
    const u = await needUser(req, env), ids = (v) => JSON.stringify(Array.isArray(v) ? v.slice(0, 60).map(String) : []);
    await limit(env.DB, "waits:" + u.id, 100, 3600);
    const res = await env.DB.batch([
      env.DB.prepare(`DELETE FROM waits WHERE user_id = ?1 AND (created <= ?3 OR product IN (SELECT value FROM json_each(?2)))`).bind(u.id, ids(body.drop), now() - 90 * DAY),
      env.DB.prepare(`INSERT OR IGNORE INTO waits (user_id, product, created) SELECT ?1, id, ?3 FROM products WHERE id IN (SELECT value FROM json_each(?2)) LIMIT MAX(0, 60 - (SELECT COUNT(*) FROM waits WHERE user_id = ?1))`).bind(u.id, ids(body.add), now()),
      waitsOf(env.DB, u.id),
    ]);
    return reply({ waits: res[2].results.map((x) => x.product) });
  },
  "POST /api/logout": async ({ req, env }) => {
    const token = readCookie(req, "user");
    if (token) await env.DB.prepare(`DELETE FROM sessions WHERE id = ?`).bind(await sha(token)).run();
    return reply({ ok: true }, 200, { "set-cookie": cookie("user", "", 0) });
  },
  "PUT /api/me": async ({ req, env, body }) => {
    const u = await needUser(req, env), name = text(body.name, 60, "Name", true), address = addressOf(body.address, false, pointsOf((await catalogue(env.DB)).shop));
    await env.DB.prepare(`UPDATE users SET name = ?, address = ? WHERE id = ?`).bind(name, address, u.id).run();
    return reply({ user: await userWithUsual(env, { ...u, name, address }) });
  },
  "POST /api/app": async ({ req, env }) => {
    await env.DB.prepare(`UPDATE users SET app = 1 WHERE id = ?`).bind((await needUser(req, env)).id).run();
    return reply({ ok: true });
  },
  "POST /api/pin": async ({ req, env, body }) => {
    const u = await needUser(req, env), old = pinOf(body.old), pin = pinOf(body.pin);
    if (weakPin(pin)) throw new Fail(400, "That PIN is too easy to guess. Choose another.");
    await limit(env.DB, "pin:" + u.id, 5, 900);
    const row = await env.DB.prepare(`SELECT salt, pin FROM users WHERE id = ?`).bind(u.id).first();
    if (!same(await hmac(env.APP_SECRET, row.salt + old), row.pin)) throw new Fail(400, "The current PIN is wrong.");
    const salt = random(16);
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET salt = ?, pin = ? WHERE id = ?`).bind(salt, await hmac(env.APP_SECRET, salt + pin), u.id),
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(u.id),
      env.DB.prepare(`DELETE FROM attempts WHERE key = ?`).bind("pin:" + u.id),
    ]);
    return reply({ ok: true }, 200, await startSession(env, "user", u.id));
  },
  // ---- orders: every query is tied to the logged-in customer's own id ----
  "GET /api/orders": async ({ req, env, url }) => {
    const u = await needUser(req, env), before = Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
    const r = await env.DB.prepare(`SELECT ${ORDER} FROM orders WHERE user_id = ? AND no < ? ORDER BY no DESC LIMIT ${PAGE + 1}`).bind(u.id, before).all();
    const { shop } = await catalogue(env.DB);
    return reply({ orders: r.results.slice(0, PAGE).map(orderOut(shop)), more: r.results.length > PAGE, upi: r.results.length ? shop.upi : "" });
  },
  "POST /api/orders": async ({ req, env, body, url, ctx }) => {
    const u = await needUser(req, env);
    const key = /^[\w-]{16,64}$/.test(body.key) ? body.key : null;
    // The same order sent again (a double tap, or a lost reply) gets the saved one back.
    const already = async () => {
      const o = key && await env.DB.prepare(`SELECT ${ORDER} FROM orders WHERE user_id = ? AND key = ?`).bind(u.id, key).first();
      if (!o) return null;
      const { shop } = await catalogue(env.DB);
      return reply({ order: orderOut(shop)(o) });
    };
    const first = await already();
    if (first) return first;
    await limit(env.DB, "order:" + u.id, 20, 3600);
    const o = await readOrder(env, u, body), created = now();
    // If two people take the last one together, the stock check fails and nothing is saved.
    let res;
    try { res = await saveOrder(env, [
      env.DB.prepare(`${TAKE} AND ${mayOrder("?3")}`).bind(o.json, u.id, o.total),
      env.DB.prepare(`INSERT INTO orders (user_id, name, phone, items, total, note, created, address, key, fee) SELECT ?2, ?3, ?4, ?1, ?5, ?6, ?7, ?8, ?9, ?10 WHERE ${mayOrder("?5")} RETURNING no`).bind(o.json, u.id, u.name, u.phone, o.total, o.note, created, o.address, key, o.fee),
      env.DB.prepare(`UPDATE users SET address = ?1 WHERE id = ?2 AND ?1 <> ''`).bind(o.address, u.id),
      gotIt(env.DB, u.id, o.json),
    ]); } catch (e) {
      const twin = await already();
      if (twin) return twin;
      throw e;
    }
    const twin = !res[1].results.length && await already();
    if (twin) return twin;
    if (!res[1].results.length) throw new Fail(409, u.verified ? "Your order could not be placed. Reload the page and try again." : `Your first order is waiting. Send it to the shop on WhatsApp from ${u.phone}. You can order again once the shop has checked your number.`);
    if (JSON.parse(o.shop.best).length < 8) ctx?.waitUntil(findBest(env.DB)); // a new shop fills its list at once
    const order = { no: res[1].results[0].no, items: o.items, total: o.total, fee: o.fee, note: o.note, status: "new", address: o.address, pay: "cod", paid: 0, noted: 0, edited: 0, created, lacks: [] };
    ctx?.waitUntil(alertOwner(env, url.origin));
    return reply({ order: { ...order, editFor: editFor(order, o.shop) } });
  },
  // A customer may change an order for a short time after placing it, at today's prices.
  "PUT /api/orders/:id": async ({ req, env, body, id, url, ctx }) => {
    const u = await needUser(req, env), no = Number(id);
    const old = await env.DB.prepare(`SELECT items, total, pay, status, paid, noted, created, lacks FROM orders WHERE no = ? AND user_id = ?`).bind(no, u.id).first();
    if (!old) throw new Fail(404, "Order not found.");
    await limit(env.DB, "edit:" + u.id, 30, 3600);
    const was = JSON.parse(old.items), o = await readOrder(env, u, body, new Map(was.filter((i) => i.counted !== false).map((i) => [i.id, i.qty])), no, old.total);
    if (!editFor(old, o.shop)) throw new Fail(409, "This order can't be changed any more. Please message the shop.");
    if (was.length && !o.items.length) throw new Fail(400, "Keep at least one item. To cancel the order, message the shop.");
    // ?1 to ?4 are the same in all three: the order, "new", the customer and the new total.
    const edited = now(), still = `o.status = 'new' AND o.paid = 0 AND o.noted = 0 AND EXISTS (SELECT 1 FROM users m WHERE m.id = ?3 AND (m.khata_limit IS NULL
      OR ?4 <= o.total OR ?4 + ${owes("?3", "AND no <> ?1")} <= m.khata_limit))`, same = [no, "new", u.id, o.total];
    // One transaction: the old items go back on the shelf and the new ones come off, or nothing changes.
    const res = await saveOrder(env, [
      putBack(env.DB, `AND ${still}`).bind(...same),
      env.DB.prepare(`${TAKE.replaceAll("?1", "?5")} AND EXISTS (SELECT 1 FROM orders o WHERE o.no = ?1 AND ?2 = 'new' AND ${still})`).bind(...same, o.json),
      env.DB.prepare(`UPDATE orders AS o SET items = ?5, total = ?4, note = ?6, address = ?7, edited = ?8, fee = ?9 WHERE no = ?1 AND status = ?2 AND ${still}`).bind(...same, o.json, o.note, o.address, edited, o.fee),
      gotIt(env.DB, u.id, o.json, no),
    ]);
    if (!res[2].meta.changes) throw new Fail(409, "This order can't be changed any more. Please message the shop.");
    const order = { no, items: o.items, total: o.total, fee: o.fee, note: o.note, status: "new", address: o.address, pay: old.pay, paid: 0, noted: 0, edited, created: old.created, lacks: JSON.parse(old.lacks) };
    ctx?.waitUntil(alertOwner(env, url.origin));
    return reply({ order: { ...order, editFor: editFor(order, o.shop) } });
  },

  // A customer's own hisab.
  "GET /api/khata": async ({ req, env }) => {
    const u = await needUser(req, env), { id, phone, ...h } = await hisab(env.DB, u.id), { shop } = await catalogue(env.DB);
    return reply({ ...h, upi: h.owes > 0 ? shop.upi : "" });
  },

  // ---- admin: everything under /api/admin/ is checked in handle() below ----
  "POST /api/admin/login": async ({ env, body, ip }) => {
    needSecrets(env);
    await limit(env.DB, "admin:" + ip, 5, 900);
    if (!same(await hmac(env.APP_SECRET, "admin:" + String(body.password ?? "")), await adminTag(env))) throw new Fail(401, "Wrong password.");
    await env.DB.prepare(`DELETE FROM attempts WHERE key = ?`).bind("admin:" + ip).run();
    return reply({ ok: true }, 200, await startSession(env, "admin", "", await adminTag(env)));
  },
  "POST /api/admin/logout": async ({ req, env }) => {
    await env.DB.prepare(`DELETE FROM sessions WHERE id = ?`).bind(await sha(readCookie(req, "admin"))).run();
    return reply({ ok: true }, 200, { "set-cookie": cookie("admin", "", 0) });
  },
  "GET /api/admin/all": async ({ env }) => {
    const d = await catalogue(env.DB, true), [b, w] = await env.DB.batch([env.DB.prepare(`SELECT value FROM shop WHERE key = 'backup_at'`), env.DB.prepare(`SELECT product, COUNT(*) AS n FROM waits WHERE created > ? GROUP BY product`).bind(now() - 90 * DAY)]);
    const { open_from: from, open_to: to } = d.shop;
    return reply({ ...d, backupAt: Number(b.results[0]?.value) || 0, waiting: Object.fromEntries(w.results.map((x) => [x.product, x.n])), resting: resting(d.shop), times: from && to ? { from: clockWords(from), to: clockWords(to) } : null });
  },
  // ---- backup: the admin page collects these pages into one file ----
  "GET /api/admin/backup": async ({ env, url }) => {
    const table = url.searchParams.get("table");
    if (!table) {
      const names = JSON.stringify([...BACKUP, "images", "thumbs", "sessions", "attempts", "pushes"]);
      const [make, images] = await env.DB.batch([
        env.DB.prepare(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND tbl_name IN (SELECT value FROM json_each(?)) ORDER BY type DESC, name`).bind(names),
        env.DB.prepare(`SELECT id FROM images ORDER BY id`)]);
      return reply({ tables: BACKUP, make: make.results, images: images.results.map((i) => i.id) });
    }
    if (!BACKUP.includes(table)) throw new Fail(400, "Unknown table.");
    // The key that signs order alerts stays out of the file; a new one is made when alerts are turned on again.
    const r = await env.DB.prepare(`SELECT rowid AS _row, * FROM ${table} WHERE rowid > ? ${table === "shop" ? "AND key <> 'push_key'" : ""} ORDER BY rowid LIMIT 200`).bind(Number(url.searchParams.get("after")) || 0).all();
    return reply({ rows: r.results });
  },
  "PUT /api/admin/backup": async ({ env }) => {
    await env.DB.prepare(`INSERT INTO shop (key, value) VALUES ('backup_at', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1`).bind(String(now())).run();
    return reply({ ok: true });
  },
  // ---- small pictures ----
  // Which pictures have no small copy yet (from an older version or a restored backup), and how full the database is.
  "GET /api/admin/thumbs": async ({ env }) => {
    const r = await env.DB.prepare(`SELECT id FROM images WHERE id NOT IN (SELECT id FROM thumbs)`).all();
    return reply({ missing: r.results.map((i) => i.id), size: r.meta?.size_after || 0 });
  },
  "PUT /api/admin/thumbs/:id": async ({ env, body, id }) => {
    const data = String(body.data || "");
    if (data.length > 56000 || !/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(data)) throw new Fail(400, "That small picture can't be used.");
    const r = await env.DB.prepare(`INSERT INTO thumbs (id, data) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM images WHERE id = ?1) ON CONFLICT (id) DO UPDATE SET data = ?2`).bind(id, data).run();
    if (!r.meta.changes) throw new Fail(404, "That picture is gone.");
    return reply({ ok: true });
  },
  // ---- order alerts ----
  "GET /api/admin/push": async ({ env }) => reply({ key: (await pushKey(env.DB)).pub }),
  "PUT /api/admin/push": async ({ env, body, url }) => {
    const endpoint = text(body.endpoint, 1000, "Device", true), drop = env.DB.prepare(`DELETE FROM pushes WHERE endpoint = ?`).bind(endpoint);
    if (!body.on) { await drop.run(); return reply({ ok: true }); }
    if (!URL.canParse(endpoint) || new URL(endpoint).protocol !== "https:" || !PUSH_HOSTS.test(new URL(endpoint).hostname)) throw new Fail(400, "This browser's alert service isn't supported. Try Chrome, Edge, Firefox or Safari.");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO pushes (endpoint, tag, created) VALUES (?1, ?2, ?3) ON CONFLICT (endpoint) DO UPDATE SET tag = ?2, created = ?3`).bind(endpoint, await adminTag(env), now()),
      env.DB.prepare(`DELETE FROM pushes WHERE endpoint NOT IN (SELECT endpoint FROM pushes ORDER BY created DESC LIMIT 10)`),
    ]);
    // quiet: the page is only confirming a device that is already on. Otherwise a first alert proves it works.
    if (!body.quiet && !(await alertOwner(env, url.origin, endpoint))) { await drop.run(); throw new Fail(502, "The alert didn't go through. Please try again."); }
    return reply({ ok: true });
  },
  // Saves a product with all its sizes at once: { id, name, hi, cat, image, sizes: [{ id, size, mrp, price, stock }], gone: [ids] }.
  // Each size is a product of its own, with its own price and stock; fam ties them together. Without an id everything is new.
  // like: a product that the new one goes next to and takes its drawing from.
  "POST /api/admin/products": async ({ env, body }) => {
    const db = env.DB, sent = Array.isArray(body.sizes) ? body.sizes : [body], gone = Array.isArray(body.gone) ? body.gone.map(String) : [];
    if (!sent.length || sent.length > 12) throw new Fail(400, "A product can have 1 to 12 sizes.");
    const list = sent.map((s) => ({ ...productOf({ ...body, ...s }), id: String(s?.id || ""), counted: s && "stock" in s })), [p] = list;
    await needCategory(db, p.cat);
    const from = (body.id || body.like) && await db.prepare(`SELECT id, fam, art, pos, front, milk FROM products WHERE id = ?`).bind(String(body.id || body.like)).first();
    if (body.id && !from) throw new Fail(404, "That product no longer exists.");
    const had = body.id ? (await db.prepare(`SELECT id, size FROM products WHERE id = ?1 OR (fam <> '' AND fam = ?2)`).bind(from.id, from.fam).all()).results : [];
    if (list.some((x) => x.id && !had.some((h) => h.id === x.id))) throw new Fail(409, "One of these sizes was deleted meanwhile. Close this and open it again.");
    // Sizes that this page didn't know about stay.
    const others = had.filter((h) => !gone.includes(h.id) && !list.some((x) => x.id === h.id)), names = [...list, ...others].map((x) => x.size.toLowerCase().replace(/\s/g, ""));
    if (names.length > 1 && names.includes("")) throw new Fail(400, "Write each size, like 200 g.");
    if (new Set(names).size < names.length) throw new Fail(400, "Two sizes are the same.");
    for (const x of list) x.key = x.id || random(6);
    const fam = names.length > 1 ? from?.fam && body.id ? from.fam : body.id ? from.id : p.key : "";
    await db.batch([
      ...others.map((o) => db.prepare(`UPDATE products SET cat = ?, name = ?, hi = ?, image = ?, fam = ? WHERE id = ?`).bind(p.cat, p.name, p.hi, p.image, fam, o.id)),
      ...had.filter((h) => gone.includes(h.id) && !list.some((x) => x.id === h.id)).map((h) => db.prepare(`DELETE FROM products WHERE id = ?`).bind(h.id)),
      ...list.map((x) => (x.id
        // Stock changes only when it was sent, so editing a price can't undo what orders have taken.
        ? db.prepare(`UPDATE products SET cat = ?, name = ?, hi = ?, size = ?, mrp = ?, price = ?, stock = CASE WHEN ? THEN ? ELSE stock END, image = ?, checked = 1, fam = ? WHERE id = ?`).bind(x.cat, x.name, x.hi, x.size, x.mrp, x.price, x.counted ? 1 : 0, x.stock, x.image, fam, x.id)
        : db.prepare(`INSERT INTO products (id, cat, name, hi, size, mrp, price, stock, image, art, fam, front, milk, checked, pos) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?13, ?14, 1, COALESCE(?12, (SELECT COALESCE(MAX(pos), 0) + 1 FROM products)))`).bind(x.key, x.cat, x.name, x.hi, x.size, x.mrp, x.price, x.stock, x.image, from?.art || "", fam, from ? from.pos : null, body.id ? from.front : 0, from ? from.milk : null))),
      ...("milk" in body ? [db.prepare(`UPDATE products SET milk = ?1 WHERE id IN (SELECT value FROM json_each(?2))`).bind(body.milk ? 1 : 0, JSON.stringify([...list.map((x) => x.key), ...others.map((o) => o.id)]))] : []),
    ]);
    return reply({ id: p.key });
  },
  "PUT /api/admin/products/:id": async ({ env, body, id }) => {
    const p = productOf(body);
    await needCategory(env.DB, p.cat);
    const r = await env.DB.prepare(`UPDATE products SET cat = ?, name = ?, hi = ?, size = ?, mrp = ?, price = ?, stock = CASE WHEN ? THEN ? ELSE stock END, image = ?, checked = ? WHERE id = ?`)
      // Stock changes only when it was sent, so editing a price can't undo what orders have taken.
      .bind(p.cat, p.name, p.hi, p.size, p.mrp, p.price, "stock" in body ? 1 : 0, p.stock, p.image, body.checked ? 1 : 0, id).run();
    if (!r.meta.changes) throw new Fail(404, "That product no longer exists.");
    return reply({ ok: true });
  },
  // Puts a product, with all its sizes, at the top of the home page or takes it off.
  "PUT /api/admin/front/:id": async ({ env, body, id }) => {
    const { results } = await env.DB.prepare(`SELECT id, fam, front FROM products`).all(), p = results.find((x) => x.id === id), one = (x) => x.fam || x.id;
    if (!p) throw new Fail(404, "That product no longer exists.");
    const others = results.filter((x) => x.front && one(x) !== one(p)), front = body.on ? p.front || Math.max(0, ...others.map((x) => x.front)) + 1 : 0;
    if (body.on && new Set(others.map(one)).size >= 12) throw new Fail(400, "12 products are at the top already. Turn one off first.");
    await env.DB.prepare(`UPDATE products SET front = ?1 WHERE id = ?2 OR (fam <> '' AND fam = ?3)`).bind(front, id, p.fam).run();
    return reply({ front });
  },
  // all=1: every size of it.
  "DELETE /api/admin/products/:id": async ({ env, id, url }) => {
    await env.DB.prepare(`DELETE FROM products WHERE id = ?1 OR (?2 AND fam <> '' AND fam = (SELECT fam FROM products WHERE id = ?1))`).bind(id, url.searchParams.has("all") ? 1 : 0).run();
    return reply({ ok: true });
  },
  "POST /api/admin/bulk": async ({ env, body }) => {
    const ids = JSON.stringify((Array.isArray(body.ids) ? body.ids : []).map(String)), where = `WHERE id IN (SELECT value FROM json_each(?1))`;
    let q;
    if (body.action === "discount") {
      const off = Number(body.value);
      if (!(off >= 0 && off <= 90)) throw new Fail(400, "Discount must be from 0 to 90%.");
      // Whole rupees, never below 1 and never above the MRP.
      q = env.DB.prepare(`UPDATE products SET price = CASE WHEN ?2 = 0 THEN mrp ELSE MIN(mrp, MAX(1, ROUND(mrp * (100 - ?2) / 100))) END, checked = 1 ${where}`).bind(ids, off);
    } else if (body.action === "out") q = env.DB.prepare(`UPDATE products SET stock = 0 ${where}`).bind(ids);
    else if (body.action === "in") q = env.DB.prepare(`UPDATE products SET stock = NULL ${where}`).bind(ids);
    else if (body.action === "checked") q = env.DB.prepare(`UPDATE products SET checked = 1 ${where}`).bind(ids);
    else throw new Fail(400, "Unknown action.");
    await q.run();
    return reply({ ok: true });
  },
  "POST /api/admin/categories": async ({ env, body }) => {
    const id = "c" + random(5);
    await env.DB.prepare(`INSERT INTO categories (id, name, tint, image, pos) VALUES (?, ?, '#eef1f4', ?, (SELECT COALESCE(MAX(pos), 0) + 1 FROM categories))`)
      .bind(id, text(body.name, 60, "Name", true), imageRef(body.image)).run();
    return reply({ id });
  },
  "PUT /api/admin/categories/:id": async ({ env, body, id }) => {
    await env.DB.prepare(`UPDATE categories SET name = ?, image = ? WHERE id = ?`).bind(text(body.name, 60, "Name", true), imageRef(body.image), id).run();
    return reply({ ok: true });
  },
  "DELETE /api/admin/categories/:id": async ({ env, id }) => {
    const r = await env.DB.prepare(`DELETE FROM categories WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM products WHERE cat = ?1)`).bind(id).run();
    if (!r.meta.changes) throw new Fail(409, "Move or delete this category's products first.");
    return reply({ ok: true });
  },
  "PUT /api/admin/shop": async ({ env, body }) => {
    const whatsapp = String(body.whatsapp ?? "").replace(/\D/g, "").replace(/^0?(?=\d{10}$)/, "91");
    if (whatsapp && !/^\d{11,15}$/.test(whatsapp)) throw new Fail(400, "Enter the full WhatsApp number.");
    const upi = text(body.upi, 100, "UPI ID");
    if (upi && !/^[\w.-]{2,}@[a-z][a-z0-9]+$/i.test(upi)) throw new Fail(400, "That UPI ID doesn't look right. It should be like name@bank.");
    const v = { upi, address: text(body.address, 300, "Address"), hours: text(body.hours, 120, "Hours"), phone: text(body.phone, 30, "Phone"), whatsapp, open_from: timeOf(body.open_from), open_to: timeOf(body.open_to) };
    if (!v.open_from !== !v.open_to) throw new Fail(400, "Fill both order times, or leave both empty.");
    if (v.open_from && v.open_from === v.open_to) throw new Fail(400, "The two order times can't be the same.");
    for (const k of ["fee", "fee_milk"]) if (body[k] !== undefined) {
      const fee = body[k] === "" ? NaN : Number(body[k]);
      if (!(fee >= 0 && fee <= 1000)) throw new Fail(400, "Type the delivery charge in rupees, from 0 to 1000.");
      v[k] = String(Math.round(fee * 100) / 100);
    }
    if (body.deliver_at !== undefined) {
      v.deliver_at = timeOf(body.deliver_at); v.order_by = v.deliver_at && timeOf(body.order_by);
      if (v.order_by > v.deliver_at) throw new Fail(400, "The last order time must be before the delivery time.");
    }
    if (body.points !== undefined) {
      const list = [...new Set(text(body.points, 1200, "Delivery points").split("\n").map((x) => text(x, 60, "A delivery point")).filter(Boolean))];
      if (list.length > 12) throw new Fail(400, "Write up to 12 delivery points.");
      v.points = list.join("\n");
    }
    if (body.banner !== undefined) {
      Object.assign(v, { banner: text(body.banner, 60, "Banner"), banner_note: text(body.banner_note, 100, "Small line"), banner_to: String(body.banner_to || "") });
      if (v.banner_to && v.banner_to !== "offers" && !await env.DB.prepare(`SELECT 1 FROM categories WHERE id = ?`).bind(v.banner_to).first()) throw new Fail(400, "Choose the banner's category again.");
    }
    await env.DB.batch(Object.entries(v).map(([k, x]) => env.DB.prepare(`INSERT INTO shop (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2`).bind(k, x)));
    return reply({ ok: true });
  },
  "PUT /api/admin/open": async ({ env, body }) => {
    const v = { closed: body.open ? "" : "1", closed_note: text(body.note, 120, "Message") };
    await env.DB.batch(Object.entries(v).map(([k, x]) => env.DB.prepare(`INSERT INTO shop (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2`).bind(k, x)));
    return reply({ ok: true });
  },
  // off: the festivals that the store should not wish people, with * for all of them. dates: the ones the owner moved, like holi:2027-03-22.
  "PUT /api/admin/wishes": async ({ env, body }) => {
    const v = {}, real = (x) => { const t = Date.parse(x + "T00:00:00Z"); return t > 0 && new Date(t).toISOString().startsWith(x); };
    for (const [k, form] of [["off", /^(\*|[a-z]{2,20})$/], ["dates", /^[a-z]{2,20}:20\d\d-\d\d-\d\d$/]]) {
      if (body[k] === undefined) continue;
      const list = Array.isArray(body[k]) ? [...new Set(body[k].map(String))] : [""];
      if (list.length > 100 || list.some((x) => !form.test(x) || (k === "dates" && !real(x.split(":")[1])))) throw new Fail(400, "Reload this page and try again.");
      v[k] = list.join(",");
    }
    if (Object.keys(v).length) await env.DB.batch(Object.entries(v).map(([k, x]) => env.DB.prepare(`INSERT INTO shop (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2`).bind("wishes_" + k, x)));
    return reply(v);
  },
  "PUT /api/admin/edits": async ({ env, body }) => {
    const minutes = Number(body.minutes);
    if (!(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440)) throw new Fail(400, "Type the minutes, from 1 to 1440.");
    const v = { edit_on: body.on ? "1" : "", edit_minutes: String(minutes) };
    await env.DB.batch(Object.entries(v).map(([k, x]) => env.DB.prepare(`INSERT INTO shop (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2`).bind(k, x)));
    return reply({ ok: true });
  },
  // Asked every few seconds by the admin page, so it reads only the newest orders.
  "GET /api/admin/latest": async ({ env }) => {
    const r = await env.DB.prepare(`SELECT no, total, created, edited FROM orders ORDER BY no DESC LIMIT 20`).all(), at = (o) => Math.max(o.created, o.edited);
    const last = r.results.reduce((a, o) => (!a || at(o) > at(a) ? o : a), null); // the newest news, for the alert
    return reply({ no: r.results[0]?.no || 0, last: last && { no: last.no, total: last.total, changed: !!last.edited }, edited: r.results.filter((o) => o.edited).map((o) => [o.no, o.edited]) });
  },
  "GET /api/admin/report": async ({ env, url }) => {
    const get = (k, none) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : none), day = today();
    const from = get("from", day - 6), to = get("to", day + 1), n = to - from;
    if (!Number.isInteger(from) || !Number.isInteger(to) || n < 1) throw new Fail(400, "Choose the days again.");
    if (n > 366) throw new Fail(400, "Choose up to one year at a time.");
    const range = [from, to].map((d) => d * DAY - IST), before = [from - n, from].map((d) => d * DAY - IST);
    const span = `FROM orders o WHERE o.created >= ?1 AND o.created < ?2 ${filters(url)}`, live = `${span} AND o.status <> 'cancelled'`;
    const [days, hours, paid, top, gone, owed, old] = await env.DB.batch([
      env.DB.prepare(`SELECT CAST((o.created + ${IST}) / ${DAY} AS INTEGER) AS day, COUNT(*) AS orders, SUM(o.total) AS sales ${live} GROUP BY 1`).bind(...range),
      env.DB.prepare(`SELECT ${HOUR} AS hour, COUNT(*) AS orders, SUM(o.total) AS sales ${live} GROUP BY 1`).bind(...range),
      env.DB.prepare(`SELECT o.status = 'done' AS paid, COUNT(*) AS orders, SUM(o.total) AS sales ${live} GROUP BY 1 ORDER BY 1 DESC`).bind(...range),
      env.DB.prepare(`${SOLD.replace("WHERE", `WHERE o.status <> 'cancelled' ${filters(url)} AND`)} ORDER BY sales DESC, name LIMIT 200`).bind(...range),
      env.DB.prepare(`SELECT COUNT(*) AS n ${span} AND o.status = 'cancelled'`).bind(...range),
      env.DB.prepare(`SELECT SUM(o.total) AS n ${live} AND o.status <> 'done' AND o.paid = 0`).bind(...range),
      env.DB.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(o.total), 0) AS sales ${live}`).bind(...before),
    ]);
    return reply({ from, to, days: days.results, hours: hours.results, paid: paid.results, top: top.results, cancelled: gone.results[0].n, unpaid: owed.results[0].n || 0, before: old.results[0] });
  },
  // What sold most today, in the last 7 days and in the last 30 days.
  "GET /api/admin/most": async ({ env }) => {
    const end = (today() + 1) * DAY - IST;
    const r = await env.DB.batch([1, 7, 30].map((n) => env.DB.prepare(`${SOLD.replace("WHERE", "WHERE o.status <> 'cancelled' AND")} ORDER BY qty DESC, sales DESC, name LIMIT 3`).bind(end - n * DAY, end)));
    return reply({ today: r[0].results, week: r[1].results, month: r[2].results });
  },
  "GET /api/admin/customers": async ({ env, url }) => {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 60);
    const r = await env.DB.prepare(`SELECT id, name, phone, address, khata_link, khata_limit, verified, blocked, app, (SELECT COUNT(*) FROM orders WHERE user_id = u.id) AS orders,
      ${owes("u.id")} AS owes FROM
      (SELECT * FROM users WHERE ?1 = '' OR instr(lower(name), lower(?1)) OR instr(phone, ?1) ORDER BY created DESC, id LIMIT 51 OFFSET ?2) u ORDER BY created DESC, id`).bind(q, Math.max(0, parseInt(url.searchParams.get("skip"), 10) || 0)).all();
    return reply({ customers: r.results.slice(0, 50), more: r.results.length > 50 });
  },
  "PUT /api/admin/customers/:id": async ({ env, body, id }) => {
    const link = text(body.khata_link, 500, "Link");
    if (link && !(URL.canParse(link) && new URL(link).protocol === "https:")) throw new Fail(400, "Paste the full link, starting with https://");
    const max = body.khata_limit === undefined || body.khata_limit === null || body.khata_limit === "" ? null : Number(body.khata_limit);
    if (max !== null && !(max >= 0 && max < 1e7)) throw new Fail(400, "Type the udhaar limit in rupees, or leave it empty.");
    const flag = (k) => (k in body ? (body[k] ? 1 : 0) : null);
    const r = await env.DB.prepare(`UPDATE users SET khata_link = ?1, verified = COALESCE(?2, verified), blocked = COALESCE(?3, blocked), khata_limit = CASE WHEN ?4 THEN ?5 ELSE khata_limit END WHERE id = ?6`)
      .bind(link, flag("verified"), flag("blocked"), "khata_limit" in body ? 1 : 0, max, id).run();
    if (!r.meta.changes) throw new Fail(404, "That customer no longer has an account.");
    return reply({ ok: true });
  },
  // ---- udhaar ----
  // Every customer, those who owe the most first, so that an old amount can be added for anyone. till: count only what was bought before that day.
  "GET /api/admin/khata": async ({ env, url }) => {
    const till = Number(url.searchParams.get("till")) || 0, before = till ? till * DAY - IST : Number.MAX_SAFE_INTEGER;
    const r = await env.DB.prepare(`WITH d AS (SELECT user_id, total AS amount, created FROM orders WHERE ${OPEN} AND created < ?1
        UNION ALL SELECT user_id, amount, created FROM ledger WHERE kind = 'add' AND state = 0 AND created < ?1),
      s AS (SELECT user_id, SUM(amount) AS due, COUNT(*) AS n, MIN(created) AS since FROM d GROUP BY user_id)
      SELECT u.id, u.name, u.phone, ROUND(COALESCE(s.due, 0) - u.extra, 2) AS owes, COALESCE(s.n, 0) AS n, s.since FROM users u LEFT JOIN s ON s.user_id = u.id
      ORDER BY owes DESC, u.name`).bind(before).all();
    return reply({ people: r.results });
  },
  "GET /api/admin/khata/:id": async ({ env, id }) => reply(await hisab(env.DB, id)),
  // Writes down an old or counter purchase, or money received. Money covers the oldest entries first;
  // what doesn't cover a whole one waits in users.extra.
  "POST /api/admin/khata": async ({ env, body }) => {
    const db = env.DB, who = String(body.user || ""), amount = amountOf(body.amount), note = text(body.note, 100, "Note"), key = String(body.key || "");
    if (!["add", "paid"].includes(body.kind)) throw new Fail(400, "Unknown entry.");
    if (!/^[\w-]{16,64}$/.test(key)) throw new Fail(400, "Bad request.");
    const day = body.day === undefined ? today() : Number(body.day);
    if (!(Number.isInteger(day) && day > 18000 && day <= today())) throw new Fail(400, "Choose a day that isn't in the future.");
    const created = body.kind === "add" && day < today() ? day * DAY - IST + DAY / 2 : now();
    const line = db.prepare(`INSERT INTO ledger (user_id, kind, amount, note, created, key) SELECT id, ?2, ?3, ?4, ?5, ?6 FROM users WHERE id = ?1`).bind(who, body.kind, amount, note, created, key);
    const mine = `(SELECT id FROM ledger WHERE key = ?2)`;
    // Which entries the money covers: running totals, oldest first.
    const covered = (kind) => `SELECT id FROM (SELECT kind, id, SUM(amount) OVER (ORDER BY created, kind, id) AS upto FROM (${DUE}))
      WHERE kind = '${kind}' AND upto <= (SELECT extra FROM users WHERE id = ?1) + 0.001`;
    try {
      await db.batch(body.kind === "add" ? [line] : [line,
        db.prepare(`UPDATE users SET extra = ROUND(extra + ?2, 2) WHERE id = ?1`).bind(who, amount),
        // First only marked, so that both lists are worked out from the same unpaid entries.
        db.prepare(`UPDATE ledger SET paid_by = ${mine} WHERE user_id = ?1 AND id IN (${covered("add")})`).bind(who, key),
        db.prepare(`UPDATE orders SET paid_by = ${mine} WHERE user_id = ?1 AND no IN (${covered("order")})`).bind(who, key),
        db.prepare(`UPDATE users SET extra = ROUND(extra - (SELECT COALESCE(SUM(total), 0) FROM orders WHERE user_id = ?1 AND paid_by = ${mine}) - (SELECT COALESCE(SUM(amount), 0) FROM ledger WHERE user_id = ?1 AND paid_by = ${mine}), 2) WHERE id = ?1`).bind(who, key),
        db.prepare(`UPDATE orders SET status = 'done' WHERE user_id = ?1 AND paid_by = ${mine}`).bind(who, key),
        db.prepare(`UPDATE ledger SET state = 1 WHERE user_id = ?1 AND paid_by = ${mine}`).bind(who, key),
      ]);
    } catch (e) { if (!/UNIQUE/i.test(e.message)) throw e; } // the same entry sent again: it is already saved
    return reply(await hisab(db, who));
  },
  // Takes back a wrong entry. It stays in the table, marked. Payments go back in order, newest first.
  "PUT /api/admin/khata/:id": async ({ env, id }) => {
    const db = env.DB, no = Number(id), x = await db.prepare(`SELECT user_id, kind, state FROM ledger WHERE id = ?`).bind(no).first();
    if (!x) throw new Fail(404, "That entry is gone.");
    const real = `EXISTS (SELECT 1 FROM ledger p WHERE p.id = ?2 AND p.state = 0)`;
    if (x.kind === "add") {
      const r = await db.prepare(`UPDATE ledger SET state = 2 WHERE id = ? AND state = 0`).bind(no).run();
      if (!r.meta.changes && x.state === 1) throw new Fail(409, "This is already paid. Undo the payment first.");
    } else if (x.state === 0) {
      const last = await db.prepare(`SELECT MAX(id) AS id FROM ledger WHERE user_id = ? AND kind = 'paid' AND state = 0`).bind(x.user_id).first();
      if (last.id !== no) throw new Fail(409, "Undo the newest payment first.");
      await db.batch([
        db.prepare(`UPDATE users SET extra = ROUND(extra - (SELECT amount FROM ledger WHERE id = ?2) + (SELECT COALESCE(SUM(total), 0) FROM orders WHERE user_id = ?1 AND paid_by = ?2) + (SELECT COALESCE(SUM(amount), 0) FROM ledger WHERE user_id = ?1 AND paid_by = ?2), 2) WHERE id = ?1 AND ${real}`).bind(x.user_id, no),
        db.prepare(`UPDATE orders SET status = 'new', paid_by = NULL WHERE user_id = ?1 AND paid_by = ?2 AND ${real}`).bind(x.user_id, no),
        db.prepare(`UPDATE ledger SET state = 0, paid_by = NULL WHERE user_id = ?1 AND paid_by = ?2 AND ${real}`).bind(x.user_id, no),
        db.prepare(`UPDATE ledger SET state = 2 WHERE id = ? AND state = 0`).bind(no),
      ]);
    }
    return reply(await hisab(db, x.user_id));
  },
  "GET /api/admin/orders": async ({ env, url }) => {
    const before = Number(url.searchParams.get("before")) || 0, day = (k) => Number(url.searchParams.get(k)) || 0;
    const { shop } = await catalogue(env.DB), q = (url.searchParams.get("q") || "").trim().slice(0, 60), extra = filters(url).trim();
    // Only the asked-for conditions go in, so the plain list reads its 50 newest orders and not the whole table.
    // Order numbers rise with time, so days become a range of numbers, found through the index on created. The 50 is for orders that
    // arrive together, whose numbers and times can be the other way round. The exact times are still checked.
    const where = [], given = [], add = (sql, ...v) => { where.push(sql); given.push(...v); };
    // A short number is an order number, a longer one is part of a phone number, and anything else is a name.
    if (/^\d{1,6}$/.test(q)) add("o.no = ?", Number(q));
    else if (/^[\d\s+-]+$/.test(q)) {
      const d = q.replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");
      d.length === 10 ? add("o.user_id = (SELECT id FROM users WHERE phone = ?)", d) : add("instr(o.phone, ?)", d);
    }
    else if (q) add("instr(lower(o.name), lower(?))", q);
    if (day("from")) { const t = day("from") * DAY - IST; add("o.no >= (SELECT no FROM orders WHERE created >= ? ORDER BY created LIMIT 1) - 50 AND +o.created >= ?", t, t); }
    if (day("to")) { const t = day("to") * DAY - IST; add("o.no <= (SELECT no FROM orders WHERE created < ? ORDER BY created DESC LIMIT 1) + 50 AND +o.created < ?", t, t); }
    if (extra) add(extra.replace(/^AND /, ""));
    const all = where.join(" AND "), list = env.DB.prepare(`SELECT o.no, o.name, o.phone, o.items, o.total, o.fee, o.note, o.status, o.address, o.pay, o.paid, o.noted, o.edited, o.created, o.lacks, COALESCE(u.khata_link, '') AS khata_link, COALESCE(u.verified, 0) AS verified, COALESCE(u.blocked, 0) AS blocked
      FROM orders o LEFT JOIN users u ON u.id = o.user_id ${all || before ? "WHERE" : ""} ${[all, before ? "o.no < ?" : ""].filter(Boolean).join(" AND ")} ORDER BY o.no DESC LIMIT 50`).bind(...given, ...(before ? [before] : []));
    if (before) return reply({ orders: (await list.all()).results.map(orderOut(shop)) }); // older pages need no totals
    const [sold, r, found] = await env.DB.batch([
      env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS sales, COALESCE(SUM(CASE WHEN status = 'done' THEN total END), 0) AS paid FROM orders WHERE created >= ? AND status <> 'cancelled'`).bind(today() * DAY - IST),
      ...(url.searchParams.has("sum") ? [] : [list]), ...(all ? [env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN o.status <> 'cancelled' THEN o.total END), 0) AS total, COUNT(CASE WHEN o.status = 'cancelled' THEN 1 END) AS cancelled FROM orders o WHERE ${all}`).bind(...given)] : [])]);
    return reply({ orders: (r?.results || []).map(orderOut(shop)), found: found?.results[0] || { n: 0, total: 0, cancelled: 0 }, today: sold.results[0], resting: resting(shop) });
  },
  "PUT /api/admin/orders/:id": async ({ env, body, id }) => {
    const no = Number(id);
    if ("verified" in body) {
      const r = await env.DB.prepare(`UPDATE users SET verified = ? WHERE id = (SELECT user_id FROM orders WHERE no = ?)`).bind(body.verified ? 1 : 0, no).run();
      if (!r.meta.changes) throw new Fail(404, "That customer no longer has an account.");
      return reply({ ok: true });
    }
    if ("lack" in body) return reply(await takeOut(env, no, String(body.lack), body.have, body.total));
    // The total on the owner's screen. If the customer has just changed the order, the owner must look again.
    const saw = typeof body.total === "number" ? body.total : null, changed = new Fail(409, "This order was just changed. Look at it again.");
    if (!STATUSES.includes(body.status)) throw new Fail(400, "Unknown status.");
    const o = await env.DB.prepare(`SELECT status, user_id, total, created, paid_by FROM orders WHERE no = ?`).bind(no).first();
    if (!o) throw new Fail(404, "Order not found.");
    if (o.status === "cancelled") throw new Fail(409, "This order was cancelled.");
    if (o.status === body.status) return reply({ ok: true });
    // Money in the hisab that has covered no order yet pays for this one, if it is enough for everything up to here.
    let from = null;
    if (body.status === "done") {
      const h = await env.DB.prepare(`SELECT extra, (SELECT SUM(amount) FROM (${DUE}) WHERE created <= ?2) AS due, (SELECT MAX(id) FROM ledger WHERE user_id = ?1 AND kind = 'paid' AND state = 0) AS last FROM users WHERE id = ?1`).bind(o.user_id, o.created).first();
      if (h?.extra > 0 && h.extra + 0.001 < h.due) throw new Fail(409, `They have already given ₹${h.extra} towards their hisab. Write the rest under Money received in Udhaar.`);
      if (h?.extra > 0) from = h.last;
    }
    const same = `EXISTS (SELECT 1 FROM orders WHERE no = ?2 AND status = ?3 AND total = ?1)`, move = (sign) => env.DB.prepare(`UPDATE users SET extra = ROUND(extra ${sign} ?1, 2) WHERE id = ?4 AND ${same}`).bind(o.total, no, o.status, o.user_id);
    const set = env.DB.prepare(`UPDATE orders SET status = ?1, paid_by = ?5 WHERE no = ?2 AND status = ?3 AND (?4 IS NULL OR total = ?4)`).bind(body.status, no, o.status, from || o.paid_by ? o.total : body.status === "done" ? saw : null, from);
    if (from && saw !== null && saw !== o.total) throw changed;
    const r = await env.DB.batch([...(body.status === "cancelled" ? [putBack(env.DB).bind(no, o.status)] : []), ...(from ? [move("-")] : o.paid_by ? [move("+")] : []), set]);
    if (body.status === "done" && !r.at(-1).meta.changes) throw changed;
    return reply({ ok: true });
  },
  // For a customer who forgot their PIN. The owner checks it is really them (they message
  // from that WhatsApp number), then passes on the new PIN. Old logins are ended.
  "POST /api/admin/reset-pin": async ({ env, body }) => {
    const phone = phoneOf(body.phone), salt = random(16);
    let pin;
    do pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0"); while (weakPin(pin));
    const u = await env.DB.prepare(`UPDATE users SET salt = ?, pin = ? WHERE phone = ? RETURNING id, name`).bind(salt, await hmac(env.APP_SECRET, salt + pin), phone).first();
    if (!u) throw new Fail(404, "No account has this number.");
    await env.DB.batch([env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(u.id), env.DB.prepare(`DELETE FROM attempts WHERE key = ?1 OR key LIKE ?1 || ':%'`).bind("login:" + phone)]);
    return reply({ name: u.name, pin });
  },
};
// ---- filters for the report and the orders list. A day is its number since 1970, by the Indian clock. ----
const today = () => Math.floor((now() + IST) / DAY);
const TIMES = { morning: [6, 12], afternoon: [12, 17], evening: [17, 21], night: [21, 6] };
const HOUR = `CAST((o.created + ${IST}) % ${DAY} / 3600 AS INTEGER)`;
// Only words from these two lists ever reach the SQL.
const filters = (url) => {
  const time = url.searchParams.get("time"), show = url.searchParams.get("show"), [a, b] = Object.hasOwn(TIMES, time) ? TIMES[time] : [];
  return (a === undefined ? "" : `AND ${HOUR} ${a < b ? `BETWEEN ${a} AND ${b - 1}` : `NOT BETWEEN ${b} AND ${a - 1}`} `) + (show === "open" ? `AND o.${OPEN}` : show === "paid" ? "AND o.status = 'done'" : "");
};
const SOLD = `SELECT json_extract(i.value,'$.id') AS id, json_extract(i.value,'$.name') AS name, json_extract(i.value,'$.size') AS size, SUM(json_extract(i.value,'$.qty')) AS qty, SUM(json_extract(i.value,'$.qty') * json_extract(i.value,'$.price')) AS sales
  FROM orders o, json_each(o.items) i WHERE o.created >= ?1 AND o.created < ?2 GROUP BY json_extract(i.value,'$.id')`;

const BACKUP = ["shop", "categories", "products", "users", "orders", "ledger", "waits"];

// ---- order alerts on the owner's devices (Web Push) ----
// An alert carries no details. The owner's browser then asks this server what is new, using its own admin login.
const PUSH_HOSTS = /(^|\.)(googleapis\.com|google\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => [...atob(s.replace(/-/g, "+").replace(/_/g, "/"))].map((c) => c.charCodeAt(0));
async function pushKey(db) {
  const get = () => db.prepare(`SELECT value FROM shop WHERE key = 'push_key'`).first();
  let row = await get();
  if (!row) {
    const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    await db.prepare(`INSERT OR IGNORE INTO shop (key, value) VALUES ('push_key', ?)`).bind(JSON.stringify(await crypto.subtle.exportKey("jwk", privateKey))).run();
    row = await get();
  }
  const jwk = JSON.parse(row.value);
  return { jwk, pub: b64([4, ...unb64(jwk.x), ...unb64(jwk.y)]) };
}
// Sends to every device, or only to one. Returns how many were accepted. It never throws, so an order can't fail because of it.
async function alertOwner(env, origin, only = "") {
  try {
    const { results } = await env.DB.prepare(`SELECT endpoint FROM pushes WHERE tag = ?1 AND (?2 = '' OR endpoint = ?2)`).bind(await adminTag(env), only).all();
    if (!results.length) return 0;
    const { jwk, pub } = await pushKey(env.DB), key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const sent = await Promise.all(results.map(async ({ endpoint }) => {
      const words = [{ typ: "JWT", alg: "ES256" }, { aud: new URL(endpoint).origin, exp: now() + 43200, sub: origin }].map((x) => b64(enc.encode(JSON.stringify(x)))).join(".");
      const sign = b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(words)));
      const res = await fetch(endpoint, { method: "POST", headers: { authorization: `vapid t=${words}.${sign}, k=${pub}`, ttl: "14400", urgency: "high" }, signal: AbortSignal.timeout(10000) }).catch(() => null);
      // The device turned alerts off, or its browser was removed.
      if (res && [403, 404, 410].includes(res.status)) await env.DB.prepare(`DELETE FROM pushes WHERE endpoint = ?`).bind(endpoint).run();
      if (!res?.ok) console.log(JSON.stringify({ alert: "failed", status: res?.status || 0 }));
      return res?.ok ? 1 : 0;
    }));
    return sent.reduce((a, b) => a + b, 0);
  } catch (e) { console.error(JSON.stringify({ alert: "error", error: String(e).slice(0, 300) })); return 0; }
}

async function needCategory(db, id) {
  if (!(await db.prepare(`SELECT 1 FROM categories WHERE id = ?`).bind(id).first())) throw new Fail(400, "Choose a category.");
}
// Clears pictures that nothing uses. It reads every product, so it runs once a day and not on each save.
const tidyImages = (db) => db.batch([
  db.prepare(`DELETE FROM images WHERE id NOT IN (SELECT image FROM products UNION SELECT image FROM categories) AND id < ?`).bind(imageStamp(now() - DAY)),
  db.prepare(`DELETE FROM thumbs WHERE id NOT IN (SELECT id FROM images)`)]).catch(() => {});
// Picture ids start with their upload time, so unused ones can be cleared after a day.
const imageStamp = (t) => t.toString(16).padStart(8, "0");

const PICTURE = /^[0-9a-f]{24}$/;
const pictureType = (b) => {
  const at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "image/jpeg" : at(0, "RIFF") && at(8, "WEBP") ? "image/webp" : "";
};
async function upload(req, env) {
  const data = await req.arrayBuffer(), b = new Uint8Array(data);
  if (b.length > 400000) throw new Fail(413, "That picture is too large.");
  if (!pictureType(b)) throw new Fail(400, "That file isn't a WebP or JPEG picture.");
  const id = imageStamp(now()) + random(8);
  await env.DB.prepare(`INSERT INTO images (id, data) VALUES (?, ?)`).bind(id, data).run();
  return reply({ id });
}
async function picture(id, env) {
  const row = PICTURE.test(id) && await env.DB.prepare(`SELECT data FROM images WHERE id = ?`).bind(id).first();
  if (!row) return new Response("Not found", { status: 404 });
  const data = new Uint8Array(row.data);
  return new Response(data, { headers: { "content-type": pictureType(data) || "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}

async function handle(req, env, log, ctx) {
  const url = new URL(req.url), path = url.pathname, method = req.method;
  if (!path.startsWith("/api/") && !path.startsWith("/img/")) return env.ASSETS.fetch(req);
  ready ??= setup(env.DB).catch((e) => { ready = undefined; throw e; });
  await ready;
  if (path.startsWith("/img/")) return picture(path.slice(5), env);

  if (method !== "GET") {
    // Refuse writes that another website sends using the visitor's cookies.
    const origin = req.headers.get("origin");
    if (origin && origin !== url.origin) throw new Fail(403, "Not allowed.");
    if (req.headers.get("x-store") !== "1") throw new Fail(403, "Not allowed.");
  }
  if (path.startsWith("/api/admin/") && path !== "/api/admin/login" && !(await isAdmin(req, env))) throw new Fail(401, "Please log in as admin.");
  if (path === "/api/admin/image" && method === "POST") return upload(req, env);

  log.route = `${method} ${path}`;
  let route = routes[log.route], id;
  if (!route) {
    const m = path.match(/^(\/api\/(?:admin\/)?[a-z]+)\/([\w-]+)(\/[a-z]+)?$/);
    if (m) { id = m[2]; log.route = `${method} ${m[1]}/:id${m[3] || ""}`; route = routes[log.route]; }
  }
  if (!route) { log.route = "unknown"; throw new Fail(404, "Not found."); }
  let body = {};
  if (method === "POST" || method === "PUT") {
    const raw = await req.text();
    if (raw.length > 60000) throw new Fail(413, "Too much data.");
    try { body = JSON.parse(raw || "{}") || {}; } catch { throw new Fail(400, "Bad request."); }
  }
  const res = await route({ req, env, url, body, id, ctx, ip: lineOf(req.headers.get("cf-connecting-ip") || "local") });
  if (path.startsWith("/api/admin/") && method !== "GET") cached.at = 0;
  return res;
}

// One line of JSON per request, for Cloudflare's logs. Only the kind of request is written, never names, numbers or searches.
export default {
  async fetch(req, env, ctx) {
    const start = Date.now(), log = { route: "other" };
    let res;
    try {
      res = await handle(req, env, log, ctx);
    } catch (e) {
      if (e instanceof Fail) res = reply({ error: e.message }, e.status);
      else {
        log.error = String(e?.stack || e).slice(0, 2000);
        res = reply({ error: "Something went wrong. Please try again." }, 500);
      }
    }
    if (log.route !== "other" || log.error) console[log.error ? "error" : "log"](JSON.stringify({ ...log, status: res.status, ms: Date.now() - start }));
    return res;
  },
};
