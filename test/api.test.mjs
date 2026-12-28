// Runs the real server on a throwaway database and checks accounts, privacy, orders and admin.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const PORT = 8799, BASE = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), "ganpati-"));
const ADMIN = "correct-horse-battery", SECRET = "x".repeat(40);
const server = spawn("node", ["node_modules/wrangler/bin/wrangler.js", "dev", "--port", PORT, "--persist-to", dir, "--var", `ADMIN_PASSWORD:${ADMIN}`, "--var", `APP_SECRET:${SECRET}`], { stdio: "ignore", detached: true });

class Browser {
  jar = {};
  async go(method, path, body, headers = {}) {
    const res = await fetch(BASE + path, { method, headers: { "x-store": "1", cookie: Object.entries(this.jar).map((e) => e.join("=")).join("; "), ...headers },
      body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(";")[0].split("="); v ? (this.jar[k] = v) : delete this.jar[k]; this.last = c; }
    const isJson = res.headers.get("content-type")?.includes("json");
    return { status: res.status, headers: res.headers, ...(isJson ? await res.json() : {}) };
  }
}
const test = async (name, fn) => { await fn(); console.log("ok  ", name); };

try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(BASE + "/api/shop")).ok) break; } catch {}
    if (i > 100) throw new Error("server did not start");
    await new Promise((r) => setTimeout(r, 300));
  }
  const a = new Browser(), b = new Browser(), guest = new Browser(), admin = new Browser();
  const stockOf = async (id) => (await admin.go("GET", "/api/admin/all")).products.find((p) => p.id === id).stock;
  let P;

  await test("catalogue is filled and hides admin fields", async () => {
    const s = await guest.go("GET", "/api/shop");
    assert.ok(s.products.length > 80);
    assert.equal(s.pricesChecked, false);
    assert.ok(!("checked" in s.products[0]) && s.products[0].stock === "in");
    P = s.products;
  });
  await test("sign up: bad phone, short PIN and easy PIN are refused", async () => {
    for (const x of [{ phone: "123", pin: "493817" }, { phone: "9876543210", pin: "12" }, { phone: "9876543210", pin: "123456" }, { phone: "9876543210", pin: "111111" }])
      assert.equal((await a.go("POST", "/api/signup", { name: "A", ...x })).status, 400);
  });
  await test("two customers sign up; cookie is protected", async () => {
    assert.equal((await a.go("POST", "/api/signup", { name: "Asha", phone: "+91 98765 43210", pin: "493817" })).user.phone, "9876543210");
    assert.match(a.last, /HttpOnly; Secure; SameSite=Lax/);
    assert.equal((await b.go("POST", "/api/signup", { name: "Bala", phone: "9123456780", pin: "582046" })).status, 200);
    assert.equal((await guest.go("POST", "/api/signup", { name: "X", phone: "9876543210", pin: "740268" })).status, 409);
  });
  let no;
  await test("order total uses server prices, not the browser's", async () => {
    const r = await a.go("POST", "/api/orders", { items: [{ id: P[0].id, qty: 2, price: 1 }], note: "ring bell", total: 1 });
    assert.equal(r.order.total, P[0].price * 2);
    no = r.order.no;
  });
  await test("bad quantities, unknown items and guests are refused", async () => {
    for (const qty of [0, -1, 1.5, 51, "2"]) assert.equal((await a.go("POST", "/api/orders", { items: [{ id: P[0].id, qty }] })).status, 400);
    assert.equal((await a.go("POST", "/api/orders", { items: [{ id: "nope", qty: 1 }] })).status, 409);
    assert.equal((await guest.go("POST", "/api/orders", { items: [{ id: P[0].id, qty: 1 }] })).status, 401);
    assert.equal((await guest.go("GET", "/api/orders")).status, 401);
  });
  await test("one customer cannot see or cancel another's order", async () => {
    assert.equal((await a.go("GET", "/api/orders")).orders.length, 1);
    assert.equal((await b.go("GET", "/api/orders")).orders.length, 0);
    assert.equal((await b.go("POST", `/api/orders/${no}/cancel`, {})).status, 404);
    assert.equal((await a.go("GET", "/api/orders")).orders[0].status, "new");
  });
  await test("customers and guests cannot reach admin", async () => {
    for (const who of [a, guest]) for (const [m, p] of [["GET", "all"], ["GET", "orders"], ["POST", "products"], ["PUT", "products/" + P[0].id], ["DELETE", "products/" + P[0].id], ["POST", "bulk"], ["PUT", "shop"], ["POST", "image"], ["POST", "reset-pin"], ["PUT", "orders/" + no]])
      assert.equal((await who.go(m, "/api/admin/" + p, m === "GET" ? undefined : {})).status, 401, m + p);
    const forged = new Browser(); forged.jar = { "__Host-gsa": a.jar["__Host-gs"] };
    assert.equal((await forged.go("GET", "/api/admin/all")).status, 401);
  });
  await test("writes from other websites are refused", async () => {
    assert.equal((await a.go("POST", "/api/orders", { items: [{ id: P[0].id, qty: 1 }] }, { origin: "https://evil.example" })).status, 403);
    assert.equal((await a.go("POST", "/api/logout", {}, { "x-store": "" })).status, 403);
  });
  await test("admin logs in and edits price, discount, stock", async () => {
    assert.equal((await admin.go("POST", "/api/admin/login", { password: "wrong" })).status, 401);
    assert.equal((await admin.go("POST", "/api/admin/login", { password: ADMIN })).status, 200);
    const base = (await admin.go("GET", "/api/admin/all")).products[0];
    assert.equal((await admin.go("PUT", "/api/admin/products/" + base.id, { ...base, mrp: 10, price: 20 })).status, 400);
    assert.equal((await admin.go("PUT", "/api/admin/products/" + base.id, { ...base, mrp: 100, price: 80, stock: 3, checked: true })).status, 200);
    const seen = (await guest.go("GET", "/api/shop")).products[0];
    assert.deepEqual([seen.mrp, seen.price, seen.stock, seen.max], [100, 80, "low", 3]);
    await admin.go("POST", "/api/admin/bulk", { action: "discount", value: 15, ids: [P[1].id] });
    assert.equal((await guest.go("GET", "/api/shop")).products[1].price, Math.round(P[1].mrp * 0.85));
  });
  await test("stock goes down, never below zero, even with orders at the same moment", async () => {
    assert.equal((await a.go("POST", "/api/orders", { items: [{ id: P[0].id, qty: 4 }] })).status, 409);
    const rs = await Promise.all([a, b, a, b, a].map((w) => w.go("POST", "/api/orders", { items: [{ id: P[0].id, qty: 1 }] })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 200, 200, 409, 409]);
    assert.equal(await stockOf(P[0].id), 0);
  });
  await test("cancelling returns stock exactly once", async () => {
    const mine = (await b.go("GET", "/api/orders")).orders[0] || (await a.go("GET", "/api/orders")).orders[0];
    const who = (await b.go("GET", "/api/orders")).orders.length ? b : a;
    await Promise.all([who.go("POST", `/api/orders/${mine.no}/cancel`, {}), who.go("POST", `/api/orders/${mine.no}/cancel`, {})]);
    await admin.go("PUT", "/api/admin/orders/" + mine.no, { status: "cancelled" });
    assert.equal(await stockOf(P[0].id), 1);
  });
  await test("a packed order can't be cancelled by the customer", async () => {
    await admin.go("PUT", "/api/admin/orders/" + no, { status: "packed" });
    assert.equal((await a.go("POST", `/api/orders/${no}/cancel`, {})).status, 409);
  });
  await test("pictures: only JPEG, then served", async () => {
    assert.equal((await admin.go("POST", "/api/admin/image", new TextEncoder().encode("<svg onload=alert(1)>"))).status, 400);
    const { id } = await admin.go("POST", "/api/admin/image", new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]));
    const res = await fetch(`${BASE}/img/${id}`);
    assert.equal(res.headers.get("content-type"), "image/jpeg");
    assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0xff, 0xd8, 0xff, 1, 2, 3]);
  });
  await test("products and categories: add, move, delete", async () => {
    const { id: cat } = await admin.go("POST", "/api/admin/categories", { name: "Toys" });
    const { id } = await admin.go("POST", "/api/admin/products", { cat, name: "<b>Ball</b>", mrp: 50, price: 45, stock: "" });
    assert.ok(id);
    assert.equal((await admin.go("DELETE", "/api/admin/categories/" + cat)).status, 409);
    await admin.go("DELETE", "/api/admin/products/" + id);
    assert.equal((await admin.go("DELETE", "/api/admin/categories/" + cat)).status, 200);
  });
  await test("delivery line: there by default, owner can change or remove it", async () => {
    assert.match((await guest.go("GET", "/api/shop")).shop.delivery, /₹4 to ₹5/);
    for (const delivery of ["Free delivery", ""]) {
      assert.equal((await admin.go("PUT", "/api/admin/shop", { delivery })).status, 200);
      assert.equal((await guest.go("GET", "/api/shop")).shop.delivery, delivery);
    }
  });
  await test("PIN guessing is locked after 5 tries, even with the right PIN", async () => {
    const bad = new Browser(), rs = [];
    for (let i = 0; i < 6; i++) rs.push((await bad.go("POST", "/api/login", { phone: "9123456780", pin: "00000" + i })).status);
    assert.deepEqual(rs, [401, 401, 401, 401, 401, 429]);
    assert.equal((await bad.go("POST", "/api/login", { phone: "9123456780", pin: "582046" })).status, 429);
  });
  await test("owner resets a PIN: old login ends, new PIN works", async () => {
    const { pin } = await admin.go("POST", "/api/admin/reset-pin", { phone: "9876543210" });
    assert.equal((await a.go("GET", "/api/me")).user, null);
    assert.equal((await a.go("POST", "/api/login", { phone: "9876543210", pin: "493817" })).status, 401);
    assert.equal((await a.go("POST", "/api/login", { phone: "9876543210", pin })).user.name, "Asha");
    assert.equal((await a.go("POST", "/api/pin", { old: pin, pin: "640291" })).status, 200);
    assert.equal((await a.go("GET", "/api/me")).user.name, "Asha");
  });
  await test("log out and delete account", async () => {
    const old = { ...a.jar };
    await a.go("POST", "/api/logout", {});
    a.jar = old;
    assert.equal((await a.go("GET", "/api/me")).user, null);
    assert.equal((await b.go("DELETE", "/api/me")).status, 200);
    assert.ok(!(await admin.go("GET", "/api/admin/orders")).orders.some((o) => o.phone === "9123456780"));
  });
  await test("admin password guessing is locked", async () => {
    const rs = [];
    for (let i = 0; i < 6; i++) rs.push((await guest.go("POST", "/api/admin/login", { password: "no" + i })).status);
    assert.equal(rs.at(-1), 429);
  });
  console.log("All checks passed.");
} catch (e) {
  console.error("FAILED\n", e);
  process.exitCode = 1;
} finally {
  try { process.kill(-server.pid); } catch {}
  await new Promise((r) => setTimeout(r, 500));
  rmSync(dir, { recursive: true, force: true });
}
