// Runs the server code directly, with a pretend clock and pretend alert services, to check
// what a real browser and Google or Apple would check: the signature, and who gets an alert.
import assert from "node:assert/strict";
import initSqlJs from "sql.js";
import worker from "../src/worker.js";

const SQL = await initSqlJs(), db = new SQL.Database();
const exec = (sql, args) => {
  const st = db.prepare(sql), results = [];
  try { st.bind(args); while (st.step()) results.push(st.getAsObject()); } finally { st.free(); }
  return { results, meta: { changes: db.getRowsModified() } };
};
const prepare = (sql, args = []) => ({ bind: (...a) => prepare(sql, a), sync: () => exec(sql, args), all: async () => exec(sql, args), run: async () => exec(sql, args), first: async () => exec(sql, args).results[0] || null });
const env = { ADMIN_PASSWORD: "correct-horse-battery", APP_SECRET: "x".repeat(40), DB: { prepare, async batch(list) {
  db.exec("BEGIN");
  try { const r = list.map((s) => s.sync()); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
} } };
console.log = ((log) => (s) => { if (!String(s).startsWith("{")) log(s); })(console.log); // hides the server's own log lines

const SITE = "https://shop.example";
let sent = [], answer = () => 201;
globalThis.fetch = async (url, o) => { sent.push({ url, ...o }); const status = answer(url); if (!status) throw new Error("offline"); return new Response(null, { status }); };
const jars = {};
const go = async (who, method, path, body) => {
  const jar = (jars[who] ||= {}), jobs = [];
  const res = await worker.fetch(new Request(SITE + path, { method, headers: { "x-store": "1", cookie: Object.entries(jar).map((e) => e.join("=")).join("; ") }, body: body && JSON.stringify(body) }), env, { waitUntil: (p) => jobs.push(p) });
  for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(";")[0].split("="); jar[k] = v; }
  const out = { status: res.status, ...(await res.json()) };
  await Promise.all(jobs);
  return out;
};
const test = async (name, fn) => { await fn(); console.log("ok   " + name); };
const un = (s) => Buffer.from(s, "base64url");
const order = (extra) => go("asha", "POST", "/api/orders", { items: [{ id: "eggs", qty: 1 }], deliver: false, pay: "cod", ...extra });

await go("owner", "POST", "/api/admin/login", { password: env.ADMIN_PASSWORD });
await go("asha", "POST", "/api/signup", { name: "Asha", phone: "9876543210", pin: "493817" });
db.run("UPDATE users SET verified = 1");
const google = "https://fcm.googleapis.com/fcm/send/abc", apple = "https://web.push.apple.com/xyz";

await test("only real alert services over https are accepted", async () => {
  for (const endpoint of ["http://fcm.googleapis.com/x", "https://evil.example/x", "https://notgoogleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://localhost/x", "nonsense"])
    assert.equal((await go("owner", "PUT", "/api/admin/push", { endpoint, on: true })).status, 400, endpoint);
  assert.equal(sent.length, 0);
});
await test("turning alerts on sends a first alert with a valid signature and no details", async () => {
  const { key } = await go("owner", "GET", "/api/admin/push");
  assert.equal((await go("owner", "PUT", "/api/admin/push", { endpoint: google, on: true })).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body, undefined);
  const [, t, k] = sent[0].headers.authorization.match(/^vapid t=([\w.-]+), k=([\w-]+)$/), [h, c, sig] = t.split(".");
  assert.equal(k, key);
  assert.equal(un(k).length, 65);
  assert.deepEqual(JSON.parse(un(h)), { typ: "JWT", alg: "ES256" });
  const claims = JSON.parse(un(c)), left = claims.exp - Date.now() / 1000;
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, SITE);
  assert.ok(left > 0 && left <= 86400);
  const pub = await crypto.subtle.importKey("raw", un(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, un(sig), Buffer.from(`${h}.${c}`)));
  assert.equal((await go("owner", "GET", "/api/admin/push")).key, key); // the key stays the same
});
await test("a new order and a changed order alert every device; confirming a device is silent", async () => {
  sent = [];
  await go("owner", "PUT", "/api/admin/push", { endpoint: apple, on: true, quiet: true });
  assert.equal(sent.length, 0);
  const { order: o } = await order();
  assert.deepEqual(sent.map((s) => s.url).sort(), [google, apple]);
  assert.deepEqual((await go("owner", "GET", "/api/admin/latest")).last, { no: o.no, total: o.total, changed: false });
  assert.equal((await go("asha", "PUT", "/api/orders/" + o.no, { items: [{ id: "eggs", qty: 2 }], deliver: false, pay: "cod" })).status, 200);
  assert.equal(sent.length, 4);
  assert.deepEqual((await go("owner", "GET", "/api/admin/latest")).last, { no: o.no, total: o.total * 2, changed: true });
  assert.equal((await order({ items: [{ id: "nope", qty: 1 }] })).status, 409);
  assert.equal(sent.length, 4); // a refused order is no news
});
await test("an order is saved even when alerts fail, and dead devices are forgotten", async () => {
  sent = []; answer = (url) => (url === google ? 410 : 0);
  assert.equal((await order()).status, 200);
  assert.equal(sent.length, 2);
  answer = () => 201; sent = [];
  await order();
  assert.deepEqual(sent.map((s) => s.url), [apple]); // offline for a moment is kept, gone is dropped
});
await test("a new admin password ends alerts until each device is confirmed again", async () => {
  sent = [];
  env.ADMIN_PASSWORD = "another-long-password";
  await order();
  assert.equal(sent.length, 0);
  await go("owner", "POST", "/api/admin/login", { password: env.ADMIN_PASSWORD });
  await go("owner", "PUT", "/api/admin/push", { endpoint: apple, on: true, quiet: true });
  await order();
  assert.equal(sent.length, 1);
  await go("owner", "PUT", "/api/admin/push", { endpoint: apple, on: false });
  await order();
  assert.equal(sent.length, 1);
});
await test("order times: open and closed by the Indian clock, also past midnight", async () => {
  const real = Date.now, base = (Math.floor((real() + 19800e3) / 864e5) + 1) * 864e5 - 19800e3; // the next midnight in India
  const at = async (time, want) => {
    const [h, m] = time.split(":");
    Date.now = () => base + (h * 60 + +m) * 60e3;
    const { shop } = await go("guest", "GET", "/api/shop");
    assert.equal(shop.closed, want, time);
    return shop.closed_note;
  };
  const set = (open_from, open_to) => go("owner", "PUT", "/api/admin/shop", { open_from, open_to });
  try {
    for (const [f, t] of [["07:00", ""], ["", "22:00"], ["07:00", "07:00"], ["7 am", "22:00"], ["25:00", "22:00"]]) assert.equal((await set(f, t)).status, 400);
    assert.equal((await set("07:00", "22:30")).status, 200);
    assert.equal(await at("06:59", true), "Opens at 7 am.");
    assert.equal((await go("owner", "GET", "/api/admin/orders")).resting, true);
    const r = await order();
    assert.equal(r.status, 409); assert.match(r.error, /Opens at 7 am/);
    await at("07:00", false); await at("22:29", false); await at("22:30", true); await at("00:00", true);
    assert.deepEqual((await go("owner", "GET", "/api/admin/all")).times, { from: "7 am", to: "10:30 pm" });
    await go("owner", "PUT", "/api/admin/open", { open: false, note: "Back tomorrow" }); // the button wins over the clock
    assert.equal(await at("12:00", true), "Back tomorrow");
    await go("owner", "PUT", "/api/admin/open", { open: true });
    await set("18:00", "02:00");
    await at("17:59", true); await at("18:00", false); await at("01:59", false); await at("02:00", true);
    await set("", "");
    await at("03:00", false);
  } finally { Date.now = real; }
});
await test("report puts each order in the right Indian day and hour", async () => {
  const day = Math.floor((Date.now() / 1000 + 19800) / 86400) - 20, put = (h, m, total) => db.run("INSERT INTO orders (user_id, name, phone, items, total, created) VALUES ('x', 'X', '', '[]', ?, ?)", [total, day * 86400 - 19800 + h * 3600 + m * 60]);
  put(0, 0, 1); put(5, 59, 2); put(6, 0, 4); put(11, 59, 8); put(12, 0, 16); put(16, 59, 32); put(17, 0, 64); put(20, 59, 128); put(21, 0, 256); put(23, 59, 512);
  const get = async (q = "") => go("owner", "GET", `/api/admin/report?from=${day}&to=${day + 1}${q}`), sales = (r) => r.days.reduce((s, d) => s + d.sales, 0);
  const all = await get();
  assert.equal(sales(all), 1023);
  assert.deepEqual(all.hours.map((h) => h.hour), [0, 5, 6, 11, 12, 16, 17, 20, 21, 23]);
  assert.deepEqual(await Promise.all(["morning", "afternoon", "evening", "night"].map(async (t) => sales(await get("&time=" + t)))), [12, 48, 192, 771]);
  // The orders list agrees, for whole days and page by page.
  const list = async (q) => (await go("owner", "GET", "/api/admin/orders?" + q)), one = `from=${day}&to=${day + 1}`;
  assert.deepEqual((await list(one)).found, { n: 10, total: 1023, cancelled: 0 });
  assert.deepEqual((await list(one + "&time=evening")).orders.map((o) => o.total), [128, 64]);
  for (const q of [`from=${day - 9}&to=${day}`, `from=${day + 1}&to=${day + 2}`, "from=99999", "to=1"]) assert.equal((await list(q)).orders.length, 0, q);
  const { orders } = await list(one), rest = await list(`${one}&before=${orders[3].no}`);
  assert.deepEqual(rest.orders.map((o) => o.no), orders.slice(4).map((o) => o.no));
  const at = (day + 5) * 86400; // two orders arriving together, the later number with the earlier time
  for (const t of [at + 9, at + 7]) db.run("INSERT INTO orders (user_id, name, phone, items, total, created) VALUES ('x', 'X', '', '[]', 1, ?)", [t]);
  assert.equal((await list(`from=${day + 5}&to=${day + 6}`)).orders.length, 2);
  assert.equal((await list("sum")).orders.length, 0);
  assert.ok((await list("sum")).today.n >= 0);
  assert.equal(sales(await go("owner", "GET", `/api/admin/report?from=${day + 1}&to=${day + 2}`)), 0);
  assert.equal((await go("owner", "GET", `/api/admin/report?from=${day + 1}&to=${day + 2}`)).before.sales, 1023);
});
await test("habits: each customer's own buying days, without cancelled orders or anyone else's", async () => {
  db.run("DELETE FROM orders");
  const t = Math.floor(Date.now() / 1000), today = Math.floor((t + 19800) / 86400), id = db.exec("SELECT id FROM users WHERE name = 'Asha'")[0].values[0][0];
  const buy = (who, ago, items, status = "new") => db.run("INSERT INTO orders (user_id, name, phone, items, total, status, created) VALUES (?, 'X', '9', ?, 1, ?, ?)", [who, JSON.stringify(items.map(([id, qty]) => ({ id, name: id, size: "", price: 1, qty }))), status, t - ago * 86400]);
  buy(id, 9, [["eggs", 2]]); buy(id, 6, [["eggs", 2], ["sugar", 1]]); buy(id, 3, [["eggs", 1]]); buy(id, 3, [["eggs", 3]]); buy(id, 1, [["poha", 1]], "cancelled"); buy("other", 1, [["jaggery", 1]]);
  const { user } = await go("asha", "GET", "/api/me");
  assert.deepEqual(user.habits, [["eggs", 3, today - 9, today - 3, 2], ["sugar", 1, today - 6, today - 6, 1]]);
  assert.deepEqual(user.again, ["eggs", "sugar"]);
});
await test("best sellers come from real orders, without cancelled ones or anyone's details", async () => {
  db.run("DELETE FROM orders");
  const t = Math.floor(Date.now() / 1000), add = (items, status, when) => db.run("INSERT INTO orders (user_id, name, phone, items, total, status, created) VALUES ('x', 'X', '', ?, 1, ?, ?)", [JSON.stringify(items.map(([id, qty]) => ({ id, name: id, size: "", price: 1, qty }))), status, when]);
  add([["eggs", 1], ["amul-butter", 9]], "new", t); add([["eggs", 1]], "done", t); add([["amul-butter", 1], ["eggs", 2], ["amul-masti-dahi", 1]], "new", t);
  for (let i = 0; i < 5; i++) add([["amul-fresh-paneer", 5]], "cancelled", t);
  for (let i = 0; i < 5; i++) add([["lays-classic-salted", 5]], "done", t - 40 * 86400);
  db.run("UPDATE users SET verified = 1");
  assert.equal((await order()).status, 200); // a short list is worked out again after each order
  assert.deepEqual(JSON.parse(db.exec("SELECT value FROM shop WHERE key = 'best'")[0].values[0][0]), ["eggs", "amul-butter", "amul-masti-dahi"]);
  const { shop } = await go("guest", "GET", "/api/shop");
  assert.ok(Array.isArray(shop.best) && !("best_day" in shop));
  // Bought together: only what two different customers put in one order, and nobody's details.
  assert.deepEqual(shop.together, {});
  const buy = (who, ids, status = "new") => db.run("INSERT INTO orders (user_id, name, phone, items, total, status, created) VALUES (?, 'Secret', '9', ?, 1, ?, ?)", [who, JSON.stringify(ids.map((id) => ({ id, name: id, size: "", price: 1, qty: 1 }))), status, t]);
  buy("a", ["sugar", "tata-tea-gold"]); buy("a", ["sugar", "tata-tea-gold"]); buy("b", ["sugar", "tata-tea-gold", "poha"]); buy("b", ["sugar", "poha"]); buy("c", ["eggs", "poha"]); buy("d", ["eggs", "poha"], "cancelled"); buy("", ["eggs", "poha"]);
  assert.equal((await order()).status, 200);
  const made = JSON.parse(db.exec("SELECT value FROM shop WHERE key = 'together'")[0].values[0][0]);
  assert.deepEqual(made, { sugar: ["tata-tea-gold"], "tata-tea-gold": ["sugar"] });
});
await test("home page banner: saved, checked, and kept when an older admin page saves", async () => {
  const { shop } = await go("owner", "GET", "/api/admin/all"), save = (x) => go("owner", "PUT", "/api/admin/shop", { ...shop, ...x });
  const kept = () => db.exec("SELECT value FROM shop WHERE key = 'banner'")[0].values[0][0];
  assert.equal((await save({ banner: "10% off <b>atta</b>", banner_note: "Till Sunday", banner_to: "grains" })).status, 200);
  assert.equal(kept(), "10% off <b>atta</b>");
  assert.equal((await save({ banner: "x".repeat(61) })).status, 400);
  assert.equal((await save({ banner: "a", banner_to: "nope" })).status, 400);
  assert.equal((await save({ banner: undefined, banner_note: undefined, banner_to: undefined })).status, 200);
  assert.equal(kept(), "10% off <b>atta</b>");
  assert.equal((await go("guest", "PUT", "/api/admin/shop", { banner: "x" })).status, 401);
});
await test("festival wishes: the owner can switch days off, and shoppers' phones are told", async () => {
  const off = (x) => go("owner", "PUT", "/api/admin/wishes", { off: x }), told = async () => (await go("guest", "GET", "/api/shop")).shop.wishes_off;
  assert.equal(await told(), "");
  assert.equal((await off(["holi", "eid", "holi"])).off, "holi,eid");
  assert.equal(await told(), "holi,eid");
  assert.equal((await off(["<b>"])).status, 400);
  assert.equal((await go("guest", "PUT", "/api/admin/wishes", { off: ["*"] })).status, 401);
  assert.equal(await told(), "holi,eid");
  assert.equal((await off([])).off, "");
  const move = (x) => go("owner", "PUT", "/api/admin/wishes", { dates: x }), dates = async () => (await go("guest", "GET", "/api/shop")).shop.wishes_dates;
  await off(["holi"]);
  assert.equal((await move(["eid:2027-03-11"])).dates, "eid:2027-03-11");
  assert.equal(await dates(), "eid:2027-03-11");
  assert.equal(await told(), "holi", "moving a date leaves the switched-off days as they are");
  for (const bad of ["eid:2027-02-30", "eid:2027-13-01", "eid", "<b>:2027-03-11"]) assert.equal((await move([bad])).status, 400, bad);
  assert.equal((await go("guest", "PUT", "/api/admin/wishes", { dates: [] })).status, 401);
  assert.equal(await dates(), "eid:2027-03-11");
});
console.log("Alert checks passed.");
