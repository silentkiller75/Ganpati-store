// A database from before the latest change must be brought up to date by the first request, with its orders kept.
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
const DB = { prepare, async batch(list) {
  db.exec("BEGIN");
  try { const r = list.map((s) => s.sync()); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
} };
const env = { ADMIN_PASSWORD: "correct-horse-battery", APP_SECRET: "x".repeat(40), DB };
let cookie = "";
const go = async (code, method, path, body) => {
  const res = await code.fetch(new Request("https://shop.example" + path, { method, headers: { "x-store": "1", cookie }, body: body && JSON.stringify(body) }), env, { waitUntil() {} });
  cookie = res.headers.getSetCookie()[0]?.split(";")[0] || cookie;
  return { status: res.status, ...await res.json() };
};
const order = { deliver: true, address: "12 Temple Road, Pune", pay: "cod", items: [{ id: "eggs", qty: 1 }] };
const log = console.log;
console.log = () => {};
await go(worker, "POST", "/api/signup", { name: "Asha", phone: "9876543210", pin: "493817" });
const { order: old } = await go(worker, "POST", "/api/orders", order);
db.run("UPDATE users SET verified = 1; UPDATE orders SET paid = 1");
// Take the newest columns and table away again and put back the version that the live store had then.
for (const sql of ["ALTER TABLE orders DROP COLUMN fee", "DROP TABLE ledger", "DROP TABLE waits", "ALTER TABLE orders DROP COLUMN paid_by", "ALTER TABLE users DROP COLUMN extra", "ALTER TABLE products DROP COLUMN fam", "ALTER TABLE products DROP COLUMN front", "ALTER TABLE products DROP COLUMN milk", "ALTER TABLE orders DROP COLUMN lacks"]) db.run(sql);
db.run("UPDATE shop SET value = '7' WHERE key = 'schema'");
const { default: fresh } = await import("../src/worker.js?again"); // as after a deploy, nothing kept in memory
const next = await go(fresh, "POST", "/api/orders", order), { orders } = await go(fresh, "GET", "/api/orders");
const mine = await go(fresh, "GET", "/api/khata");
assert.deepEqual(orders.map((o) => o.status), ["new", "done"]); // money that was already confirmed
console.log = log;
assert.deepEqual([mine.status, mine.owes, mine.due.length], [200, next.order.total, 1]);
assert.equal(next.status, 200);
assert.deepEqual(orders.map((o) => [o.no, o.total, o.fee]), [[next.order.no, old.total, 4], [old.no, old.total, 0]]);
console.log("Upgrade check passed.");
