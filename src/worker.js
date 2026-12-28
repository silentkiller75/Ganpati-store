// The store's server: catalogue, customer accounts, orders and admin.
// Runs on Cloudflare Workers with a D1 (SQLite) database bound as DB.
import { CATEGORIES, PRODUCTS } from "./seed.js";

const DAY = 86400;
const CUSTOMER_DAYS = 60, ADMIN_DAYS = 7;
// Shown after the total on every order. The owner can change it in Shop details.
const DELIVERY = "Delivery charge of ₹4 to ₹5 will be added after the order.";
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
const SCHEMA = "5";
const UPGRADES = [
  `ALTER TABLE users ADD COLUMN address TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN khata INTEGER NOT NULL DEFAULT 0`, // 1 = may buy on udhaar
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
  `CREATE INDEX IF NOT EXISTS orders_open ON orders (no) WHERE status NOT IN ('done', 'cancelled')`,
];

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
const imageRef = (v) => {
  if (!v) return "";
  if (!/^[0-9a-f]{24}$/.test(v)) throw new Fail(400, "That picture is not valid.");
  return v;
};
const addressOf = (v, needed) => {
  const s = text(v, 300, "Address");
  if (needed && !s) throw new Fail(400, "Add your delivery address.");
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
  return env.DB.prepare(`SELECT u.id, u.name, u.phone, u.address, u.khata, u.khata_link, u.verified FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires > ?`)
    .bind(await sha(token), now()).first();
}
const userOut = (u) => ({ name: u.name, phone: u.phone, address: u.address || "", verified: !!u.verified, khata: !!u.khata, khataLink: u.khata ? u.khata_link : "" });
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
let cached = { at: 0 };
async function catalogue(db, fresh) {
  if (!fresh && Date.now() - cached.at < 10000) return cached.data;
  const [shop, cats, prods] = await db.batch([
    db.prepare(`SELECT key, value FROM shop WHERE key IN ('address','hours','phone','whatsapp','delivery','upi','closed','closed_note','edit_on','edit_minutes')`),
    db.prepare(`SELECT id, name, tint, image FROM categories ORDER BY pos`),
    db.prepare(`SELECT id, cat, name, hi, size, mrp, price, stock, image, art, checked FROM products ORDER BY pos`),
  ]);
  const data = {
    shop: { address: "", hours: "", phone: "", whatsapp: "", delivery: DELIVERY, upi: "", closed: "", closed_note: "", edit_on: "1", edit_minutes: "10", ...Object.fromEntries(shop.results.map((r) => [r.key, r.value])) },
    categories: cats.results,
    products: prods.results.map((p) => ({ ...p, art: p.art ? JSON.parse(p.art) : null })),
  };
  cached = { at: Date.now(), data };
  return data;
}
// Shoppers see "a few left", not the exact count.
// The UPI ID is given only to customers who have placed an order.
const forShoppers = (d) => ({ ...d, shop: { ...d.shop, upi: !!d.shop.upi, closed: !!d.shop.closed, editMinutes: d.shop.edit_on ? +d.shop.edit_minutes : 0 }, products: d.products.map(({ checked, stock, ...p }) => ({ ...p, stock: stock === null || stock > 5 ? "in" : stock > 0 ? "low" : "out", max: stock === null ? 50 : Math.min(stock, 50) })),
  pricesChecked: d.products.every((p) => p.checked) });

// Seconds left in which the customer may still change this order. Confirmed money ends it at once.
const editFor = (o, shop) => (shop.edit_on && o.status === "new" && !o.paid && !o.noted ? Math.max(0, o.created + shop.edit_minutes * 60 - now()) : 0);
const orderOut = (shop) => (o) => ({ ...o, items: JSON.parse(o.items), status: STATUSES.includes(o.status) ? o.status : "new", editFor: editFor(o, shop) });
const TAKE = `UPDATE products SET stock = stock - (SELECT json_extract(value,'$.qty') FROM json_each(?1) WHERE json_extract(value,'$.id') = products.id)
  WHERE stock IS NOT NULL AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?1))`;
// Until the owner has checked a customer's number, they can have only one order waiting. ?2 is the customer.
const ORDER = "no, items, total, note, status, address, pay, paid, noted, edited, created", PAGE = 20;
const MAY_ORDER = `(EXISTS (SELECT 1 FROM users WHERE id = ?2 AND verified = 1) OR NOT EXISTS (SELECT 1 FROM orders WHERE user_id = ?2 AND status NOT IN ('done', 'cancelled')))`;
const putBack = (db, also = "") => db.prepare(`UPDATE products SET stock = stock + (SELECT SUM(json_extract(i.value,'$.qty')) FROM orders o, json_each(o.items) i WHERE o.no = ?1 AND json_extract(i.value,'$.id') = products.id)
  WHERE stock IS NOT NULL AND id IN (SELECT json_extract(i.value,'$.id') FROM orders o, json_each(o.items) i WHERE o.no = ?1 AND o.status = ?2 ${also})`);
async function saveOrder(env, statements) {
  try { return await env.DB.batch(statements); } catch (e) {
    if (/CHECK/i.test(e.message)) throw new Fail(409, "Something in your cart just sold out. Reload the page and try again.");
    throw e;
  } finally { cached.at = 0; }
}
// Checks what the customer sent. held: what this order already has, when it is being changed.
async function readOrder(env, u, body, held = new Map()) {
  const note = text(body.note, 500, "Note"), want = new Map();
  for (const i of Array.isArray(body.items) ? body.items.slice(0, 100) : []) {
    if (!Number.isInteger(i?.qty) || i.qty < 1 || i.qty > 50) throw new Fail(400, "Check the quantities in your cart.");
    want.set(String(i.id), i.qty);
  }
  // Prices come from the database, never from the browser.
  const { products, shop } = await catalogue(env.DB, true);
  if (shop.closed) throw new Fail(409, "The shop is closed right now. " + (shop.closed_note || "Please order later."));
  const address = body.deliver === false ? "" : addressOf(body.address, true), pay = body.pay;
  if (!["cod", "upi", "khata"].includes(pay)) throw new Fail(400, "Choose how you will pay.");
  if (pay === "upi" && !shop.upi) throw new Fail(400, "Paying in advance isn't available right now.");
  if (pay === "khata" && !u.khata) throw new Fail(403, "Udhaar isn't switched on for your account. Please ask the shop.");
  const items = products.filter((p) => want.has(p.id)).map((p) => ({ id: p.id, name: p.name, size: p.size, price: p.price, qty: want.get(p.id) }));
  if (items.length !== want.size) throw new Fail(409, "Some items are no longer sold. Reload the page and check your cart.");
  if (!items.length && !note) throw new Fail(400, "Your cart is empty.");
  const left = (p) => p.stock + (held.get(p.id) || 0), short = products.filter((p) => p.stock !== null && want.get(p.id) > left(p));
  if (short.length) throw new Fail(409, `Not enough left: ${short.map((p) => `${p.name} (${left(p)})`).join(", ")}.`);
  return { items, json: JSON.stringify(items), total: Math.round(items.reduce((s, i) => s + i.price * i.qty, 0) * 100) / 100, note, address, pay, shop };
}

const routes = {
  "GET /api/shop": async ({ env }) => reply(forShoppers(await catalogue(env.DB))),
  "GET /api/me": async ({ req, env }) => {
    const u = await userOf(req, env);
    return reply({ user: u && userOut(u) });
  },

  // ---- customers ----
  "POST /api/signup": async ({ env, body, ip }) => {
    needSecrets(env);
    const name = text(body.name, 60, "Name", true), phone = phoneOf(body.phone), pin = pinOf(body.pin);
    if (weakPin(pin)) throw new Fail(400, "That PIN is too easy to guess. Choose another.");
    await limit(env.DB, "signup:" + ip, 10, 3600);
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
    return reply({ user: userOut(u) }, 200, await startSession(env, "user", u.id));
  },
  "POST /api/logout": async ({ req, env }) => {
    const token = readCookie(req, "user");
    if (token) await env.DB.prepare(`DELETE FROM sessions WHERE id = ?`).bind(await sha(token)).run();
    return reply({ ok: true }, 200, { "set-cookie": cookie("user", "", 0) });
  },
  "PUT /api/me": async ({ req, env, body }) => {
    const u = await needUser(req, env), name = text(body.name, 60, "Name", true), address = addressOf(body.address);
    await env.DB.prepare(`UPDATE users SET name = ?, address = ? WHERE id = ?`).bind(name, address, u.id).run();
    return reply({ user: userOut({ ...u, name, address }) });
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
  "POST /api/orders": async ({ req, env, body }) => {
    const u = await needUser(req, env);
    const key = /^[\w-]{16,64}$/.test(body.key) ? body.key : null;
    // The same order sent again (a double tap, or a lost reply) gets the saved one back.
    const already = async () => {
      const o = key && await env.DB.prepare(`SELECT ${ORDER} FROM orders WHERE user_id = ? AND key = ?`).bind(u.id, key).first();
      if (!o) return null;
      const { shop } = await catalogue(env.DB);
      return reply({ order: orderOut(shop)(o), upi: o.pay === "upi" ? shop.upi : "" });
    };
    const first = await already();
    if (first) return first;
    await limit(env.DB, "order:" + u.id, 20, 3600);
    const o = await readOrder(env, u, body), created = now();
    // If two people take the last one together, the stock check fails and nothing is saved.
    let res;
    try { res = await saveOrder(env, [
      env.DB.prepare(`${TAKE} AND ${MAY_ORDER}`).bind(o.json, u.id),
      env.DB.prepare(`INSERT INTO orders (user_id, name, phone, items, total, note, created, address, pay, key) SELECT ?2, ?3, ?4, ?1, ?5, ?6, ?7, ?8, ?9, ?10 WHERE ${MAY_ORDER} RETURNING no`).bind(o.json, u.id, u.name, u.phone, o.total, o.note, created, o.address, o.pay, key),
      env.DB.prepare(`UPDATE users SET address = ?1 WHERE id = ?2 AND ?1 <> ''`).bind(o.address, u.id),
    ]); } catch (e) {
      const twin = await already();
      if (twin) return twin;
      throw e;
    }
    const twin = !res[1].results.length && await already();
    if (twin) return twin;
    if (!res[1].results.length) throw new Fail(409, `Your first order is waiting. Send it to the shop on WhatsApp from ${u.phone}. You can order again once the shop has checked your number.`);
    const order = { no: res[1].results[0].no, items: o.items, total: o.total, note: o.note, status: "new", address: o.address, pay: o.pay, paid: 0, noted: 0, edited: 0, created };
    return reply({ order: { ...order, editFor: editFor(order, o.shop) }, upi: o.pay === "upi" ? o.shop.upi : "" });
  },
  // A customer may change an order for a short time after placing it, at today's prices.
  "PUT /api/orders/:id": async ({ req, env, body, id }) => {
    const u = await needUser(req, env), no = Number(id);
    const old = await env.DB.prepare(`SELECT items, status, paid, noted, created FROM orders WHERE no = ? AND user_id = ?`).bind(no, u.id).first();
    if (!old) throw new Fail(404, "Order not found.");
    await limit(env.DB, "edit:" + u.id, 30, 3600);
    const was = JSON.parse(old.items), o = await readOrder(env, u, body, new Map(was.map((i) => [i.id, i.qty])));
    if (!editFor(old, o.shop)) throw new Fail(409, "This order can't be changed any more. Please message the shop.");
    if (was.length && !o.items.length) throw new Fail(400, "Keep at least one item. To cancel the order, message the shop.");
    const edited = now(), still = `o.status = 'new' AND o.paid = 0 AND o.noted = 0`;
    // One transaction: the old items go back on the shelf and the new ones come off, or nothing changes.
    const res = await saveOrder(env, [
      putBack(env.DB, `AND ${still}`).bind(no, "new"),
      env.DB.prepare(`${TAKE} AND EXISTS (SELECT 1 FROM orders o WHERE o.no = ?2 AND ${still})`).bind(o.json, no),
      env.DB.prepare(`UPDATE orders AS o SET items = ?, total = ?, note = ?, address = ?, pay = ?, edited = ? WHERE no = ? AND ${still}`).bind(o.json, o.total, o.note, o.address, o.pay, edited, no),
    ]);
    if (!res[2].meta.changes) throw new Fail(409, "This order can't be changed any more. Please message the shop.");
    const order = { no, items: o.items, total: o.total, note: o.note, status: "new", address: o.address, pay: o.pay, paid: 0, noted: 0, edited, created: old.created };
    return reply({ order: { ...order, editFor: editFor(order, o.shop) }, upi: o.pay === "upi" ? o.shop.upi : "" });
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
  "GET /api/admin/all": async ({ env }) => reply(await catalogue(env.DB, true)),
  "POST /api/admin/products": async ({ env, body }) => {
    const p = productOf(body), id = random(6);
    await needCategory(env.DB, p.cat);
    await env.DB.prepare(`INSERT INTO products (id, cat, name, hi, size, mrp, price, stock, image, checked, pos) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, (SELECT COALESCE(MAX(pos), 0) + 1 FROM products))`)
      .bind(id, p.cat, p.name, p.hi, p.size, p.mrp, p.price, p.stock, p.image).run();
    return reply({ id });
  },
  "PUT /api/admin/products/:id": async ({ env, body, id }) => {
    const p = productOf(body);
    await needCategory(env.DB, p.cat);
    const r = await env.DB.prepare(`UPDATE products SET cat = ?, name = ?, hi = ?, size = ?, mrp = ?, price = ?, stock = CASE WHEN ? THEN ? ELSE stock END, image = ?, checked = ? WHERE id = ?`)
      // Stock changes only when it was sent, so editing a price can't undo what orders have taken.
      .bind(p.cat, p.name, p.hi, p.size, p.mrp, p.price, "stock" in body ? 1 : 0, p.stock, p.image, body.checked ? 1 : 0, id).run();
    if (!r.meta.changes) throw new Fail(404, "That product no longer exists.");
    await tidyImages(env.DB);
    return reply({ ok: true });
  },
  "DELETE /api/admin/products/:id": async ({ env, id }) => {
    await env.DB.prepare(`DELETE FROM products WHERE id = ?`).bind(id).run();
    await tidyImages(env.DB);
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
    await tidyImages(env.DB);
    return reply({ ok: true });
  },
  "DELETE /api/admin/categories/:id": async ({ env, id }) => {
    const r = await env.DB.prepare(`DELETE FROM categories WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM products WHERE cat = ?1)`).bind(id).run();
    if (!r.meta.changes) throw new Fail(409, "Move or delete this category's products first.");
    await tidyImages(env.DB);
    return reply({ ok: true });
  },
  "PUT /api/admin/shop": async ({ env, body }) => {
    const whatsapp = String(body.whatsapp ?? "").replace(/\D/g, "").replace(/^0?(?=\d{10}$)/, "91");
    if (whatsapp && !/^\d{11,15}$/.test(whatsapp)) throw new Fail(400, "Enter the full WhatsApp number.");
    const upi = text(body.upi, 100, "UPI ID");
    if (upi && !/^[\w.-]{2,}@[a-z][a-z0-9]+$/i.test(upi)) throw new Fail(400, "That UPI ID doesn't look right. It should be like name@bank.");
    const v = { upi, address: text(body.address, 300, "Address"), hours: text(body.hours, 120, "Hours"), phone: text(body.phone, 30, "Phone"), whatsapp, delivery: text(body.delivery, 200, "Delivery line") };
    await env.DB.batch(Object.entries(v).map(([k, x]) => env.DB.prepare(`INSERT INTO shop (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2`).bind(k, x)));
    return reply({ ok: true });
  },
  "PUT /api/admin/open": async ({ env, body }) => {
    const v = { closed: body.open ? "" : "1", closed_note: text(body.note, 120, "Message") };
    await env.DB.batch(Object.entries(v).map(([k, x]) => env.DB.prepare(`INSERT INTO shop (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2`).bind(k, x)));
    return reply({ ok: true });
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
    const r = await env.DB.prepare(`SELECT no, edited FROM orders ORDER BY no DESC LIMIT 20`).all();
    return reply({ no: r.results[0]?.no || 0, edited: r.results.filter((o) => o.edited).map((o) => [o.no, o.edited]) });
  },
  "GET /api/admin/report": async ({ env, url }) => {
    const day = Math.floor((now() + IST) / DAY), date = new Date((now() + IST) * 1000), y = date.getUTCFullYear(), m = date.getUTCMonth();
    const month = (k) => Date.UTC(y, m + k, 1) / 1000 / DAY;
    const span = { today: [day, day + 1], week: [day - 6, day + 1], month: [month(0), day + 1], last: [month(-1), month(0)] }[url.searchParams.get("period")];
    if (!span) throw new Fail(400, "Unknown period.");
    const range = span.map((d) => d * DAY - IST), live = `created >= ?1 AND created < ?2 AND status <> 'cancelled'`;
    const [days, pays, top, gone, owed] = await env.DB.batch([
      env.DB.prepare(`SELECT CAST((created + ${IST}) / ${DAY} AS INTEGER) AS day, COUNT(*) AS orders, SUM(total) AS sales FROM orders WHERE ${live} GROUP BY 1`).bind(...range),
      env.DB.prepare(`SELECT pay, COUNT(*) AS orders, SUM(total) AS sales FROM orders WHERE ${live} GROUP BY pay`).bind(...range),
      env.DB.prepare(`SELECT json_extract(i.value,'$.name') AS name, json_extract(i.value,'$.size') AS size, SUM(json_extract(i.value,'$.qty')) AS qty, SUM(json_extract(i.value,'$.qty') * json_extract(i.value,'$.price')) AS sales
        FROM orders, json_each(orders.items) i WHERE ${live} GROUP BY json_extract(i.value,'$.id') ORDER BY sales DESC LIMIT 10`).bind(...range),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM orders WHERE created >= ? AND created < ? AND status = 'cancelled'`).bind(...range),
      env.DB.prepare(`SELECT SUM(total) AS n FROM orders WHERE ${live} AND status <> 'done' AND paid = 0`).bind(...range),
    ]);
    return reply({ from: span[0], to: span[1], days: days.results, pays: pays.results, top: top.results, cancelled: gone.results[0].n, unpaid: owed.results[0].n || 0 });
  },
  "GET /api/admin/customers": async ({ env, url }) => {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 60);
    const r = await env.DB.prepare(`SELECT id, name, phone, address, khata, khata_link, verified, (SELECT COUNT(*) FROM orders WHERE user_id = users.id) AS orders FROM users
      WHERE ?1 = '' OR instr(lower(name), lower(?1)) OR instr(phone, ?1) ORDER BY created DESC, id LIMIT 51 OFFSET ?2`).bind(q, Math.max(0, parseInt(url.searchParams.get("skip"), 10) || 0)).all();
    return reply({ customers: r.results.slice(0, 50), more: r.results.length > 50 });
  },
  "PUT /api/admin/customers/:id": async ({ env, body, id }) => {
    const link = text(body.khata_link, 500, "Link");
    if (link && !(URL.canParse(link) && new URL(link).protocol === "https:")) throw new Fail(400, "Paste the full link, starting with https://");
    const r = await env.DB.prepare(`UPDATE users SET khata = ?, khata_link = ?, verified = COALESCE(?, verified) WHERE id = ?`).bind(body.khata ? 1 : 0, link, "verified" in body ? (body.verified ? 1 : 0) : null, id).run();
    if (!r.meta.changes) throw new Fail(404, "That customer no longer has an account.");
    return reply({ ok: true });
  },
  "GET /api/admin/orders": async ({ env, url }) => {
    const before = Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
    const open = `status NOT IN ('done', 'cancelled')`, { shop } = await catalogue(env.DB);
    const [r, sum] = await env.DB.batch([env.DB.prepare(`SELECT o.no, o.name, o.phone, o.items, o.total, o.note, o.status, o.address, o.pay, o.paid, o.noted, o.edited, o.created, COALESCE(u.khata_link, '') AS khata_link, COALESCE(u.verified, 0) AS verified
      FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.no < ? ${url.searchParams.get("show") === "open" ? `AND o.${open}` : ""} ORDER BY o.no DESC LIMIT 50`).bind(before),
      env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN paid = 0 THEN total END), 0) AS owed FROM orders WHERE ${open}`)]);
    return reply({ orders: r.results.map(orderOut(shop)), open: sum.results[0] });
  },
  "PUT /api/admin/orders/:id": async ({ env, body, id }) => {
    const no = Number(id);
    if ("verified" in body) {
      const r = await env.DB.prepare(`UPDATE users SET verified = ? WHERE id = (SELECT user_id FROM orders WHERE no = ?)`).bind(body.verified ? 1 : 0, no).run();
      if (!r.meta.changes) throw new Fail(404, "That customer no longer has an account.");
      return reply({ ok: true });
    }
    for (const k of ["paid", "noted"]) if (k in body) {
      const r = await env.DB.prepare(`UPDATE orders SET ${k} = ? WHERE no = ?`).bind(body[k] ? 1 : 0, no).run();
      if (!r.meta.changes) throw new Fail(404, "Order not found.");
      return reply({ ok: true });
    }
    if (!STATUSES.includes(body.status)) throw new Fail(400, "Unknown status.");
    const o = await env.DB.prepare(`SELECT status FROM orders WHERE no = ?`).bind(no).first();
    if (!o) throw new Fail(404, "Order not found.");
    if (o.status === "cancelled") throw new Fail(409, "This order was cancelled.");
    const set = env.DB.prepare(`UPDATE orders SET status = ? WHERE no = ? AND status = ?`).bind(body.status, no, o.status);
    await env.DB.batch(body.status === "cancelled" ? [putBack(env.DB).bind(no, o.status), set] : [set]);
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
    await env.DB.batch([env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(u.id), env.DB.prepare(`DELETE FROM attempts WHERE key = ?`).bind("login:" + phone)]);
    return reply({ name: u.name, pin });
  },
};
async function needCategory(db, id) {
  if (!(await db.prepare(`SELECT 1 FROM categories WHERE id = ?`).bind(id).first())) throw new Fail(400, "Choose a category.");
}
const tidyImages = (db) => db.prepare(`DELETE FROM images WHERE id NOT IN (SELECT image FROM products UNION SELECT image FROM categories) AND id < ?`)
  .bind(imageStamp(now() - DAY)).run();
// Picture ids start with their upload time, so unused ones can be cleared after a day.
const imageStamp = (t) => t.toString(16).padStart(8, "0");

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
  const row = /^[0-9a-f]{24}$/.test(id) && await env.DB.prepare(`SELECT data FROM images WHERE id = ?`).bind(id).first();
  if (!row) return new Response("Not found", { status: 404 });
  const data = new Uint8Array(row.data);
  return new Response(data, { headers: { "content-type": pictureType(data) || "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}

async function handle(req, env, log) {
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
  const res = await route({ req, env, url, body, id, ip: req.headers.get("cf-connecting-ip") || "local" });
  if (path.startsWith("/api/admin/") && method !== "GET") cached.at = 0;
  return res;
}

// One line of JSON per request, for Cloudflare's logs. Only the kind of request is written, never names, numbers or searches.
export default {
  async fetch(req, env) {
    const start = Date.now(), log = { route: "other" };
    let res;
    try {
      res = await handle(req, env, log);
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
