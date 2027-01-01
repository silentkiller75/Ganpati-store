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
    if (/^\/api\/orders/.test(path) && body) body = { deliver: false, ...body };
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
    assert.equal((await b.go("PUT", `/api/orders/${no}`, { items: [{ id: P[0].id, qty: 1 }] })).status, 404);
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
  await test("one waiting order until the owner checks the number", async () => {
    const items = [{ id: P[7].id, qty: 1 }];
    assert.equal((await a.go("GET", "/api/me")).user.verified, false);
    // At the same moment, only one of several gets through, and only its stock is taken.
    const base = (await admin.go("GET", "/api/admin/all")).products[7];
    await admin.go("PUT", "/api/admin/products/" + base.id, { ...base, stock: 40 });
    const rs = await Promise.all([1, 2, 3, 4].map(() => b.go("POST", "/api/orders", { items })));
    assert.deepEqual(rs.map((x) => x.status).sort(), [200, 409, 409, 409]);
    assert.match(rs.find((x) => x.status === 409).error, /from 9123456780/);
    assert.equal(await stockOf(base.id), 39);
    const first = rs.find((x) => x.status === 200).order.no;
    assert.equal((await b.go("PUT", "/api/admin/orders/" + first, { verified: true })).status, 401);
    for (const n of [no, first]) assert.equal((await admin.go("PUT", "/api/admin/orders/" + n, { verified: true })).status, 200);
    assert.equal((await b.go("GET", "/api/me")).user.verified, true);
    assert.equal((await b.go("POST", "/api/orders", { items })).status, 200);
  });
  await test("stock goes down, never below zero, even with orders at the same moment", async () => {
    assert.equal((await a.go("POST", "/api/orders", { items: [{ id: P[0].id, qty: 4 }] })).status, 409);
    const rs = await Promise.all([a, b, a, b, a].map((w) => w.go("POST", "/api/orders", { items: [{ id: P[0].id, qty: 1 }] })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 200, 200, 409, 409]);
    assert.equal(await stockOf(P[0].id), 0);
  });
  await test("only the owner can cancel, and stock returns exactly once", async () => {
    const mine = (await admin.go("GET", "/api/admin/orders")).orders[0], who = mine.phone === "9876543210" ? a : b;
    assert.equal((await who.go("POST", `/api/orders/${mine.no}/cancel`, {})).status, 404);
    assert.equal((await who.go("DELETE", `/api/orders/${mine.no}`)).status, 404);
    await Promise.all([1, 2].map(() => admin.go("PUT", "/api/admin/orders/" + mine.no, { status: "cancelled" })));
    await admin.go("PUT", "/api/admin/orders/" + mine.no, { status: "cancelled" });
    assert.equal(await stockOf(P[0].id), 1);
  });
  await test("changing an order: stock and total follow, others can't, and it can't be emptied", async () => {
    const id = P[8].id, other = P[9].id, base = (await admin.go("GET", "/api/admin/all")).products.find((p) => p.id === id);
    await admin.go("PUT", "/api/admin/products/" + id, { ...base, stock: 5 });
    const { order } = await b.go("POST", "/api/orders", { items: [{ id, qty: 3 }] }), at = "/api/orders/" + order.no;
    assert.ok(order.editFor > 500 && order.editFor <= 600);
    assert.equal((await b.go("PUT", at, { items: [{ id, qty: 6 }] })).status, 409);
    assert.equal(await stockOf(id), 2);
    const r = await b.go("PUT", at, { items: [{ id, qty: 5 }, { id: other, qty: 1 }] });
    assert.equal(r.status, 200);
    assert.equal(r.order.total, base.price * 5 + P[9].price);
    assert.equal(await stockOf(id), 0);
    await Promise.all([1, 2, 1, 2].map((qty) => b.go("PUT", at, { items: [{ id, qty }] })));
    const now = (await b.go("GET", "/api/orders")).orders.find((o) => o.no === order.no);
    assert.equal(await stockOf(id) + now.items[0].qty, 5);
    assert.ok(now.edited);
    assert.equal((await a.go("PUT", at, { items: [{ id, qty: 1 }] })).status, 404);
    assert.equal((await b.go("PUT", at, { items: [], note: "nothing" })).status, 400);
    // Switched off and Paid each lock it.
    const locked = async () => assert.equal((await b.go("PUT", at, { items: [{ id, qty: 1 }] })).status, 409);
    assert.equal((await b.go("PUT", "/api/admin/edits", { on: true, minutes: 9 })).status, 401);
    assert.equal((await admin.go("PUT", "/api/admin/edits", { on: true, minutes: 0 })).status, 400);
    await admin.go("PUT", "/api/admin/edits", { on: false, minutes: 10 }); await locked();
    await admin.go("PUT", "/api/admin/edits", { on: true, minutes: 10 });
    await admin.go("PUT", "/api/admin/orders/" + order.no, { status: "done" }); await locked();
    assert.equal(await stockOf(id) + now.items[0].qty, 5);
  });
  await test("the owner can't confirm money for an order that was just changed", async () => {
    const id = P[8].id, { order } = await b.go("POST", "/api/orders", { items: [{ id, qty: 1 }] }), at = "/api/admin/orders/" + order.no;
    await admin.go("PUT", "/api/admin/products/" + id, { ...(await admin.go("GET", "/api/admin/all")).products.find((p) => p.id === id), stock: 50 });
    const { order: now } = await b.go("PUT", "/api/orders/" + order.no, { items: [{ id, qty: 9 }] });
    assert.equal((await admin.go("PUT", at, { status: "done", total: order.total })).status, 409);
    const seen = (await admin.go("GET", "/api/admin/orders")).orders.find((o) => o.no === order.no);
    assert.equal(seen.status, "new");
    assert.equal((await admin.go("PUT", at, { status: "done", total: now.total })).status, 200);
  });
  await test("a price that changed since the cart was shown stops the order", async () => {
    const p = (await admin.go("GET", "/api/admin/all")).products[14], items = [{ id: p.id, qty: 2 }], seen = p.price * 2;
    await admin.go("PUT", "/api/admin/products/" + p.id, { ...p, mrp: p.mrp + 10, price: p.price + 10 });
    assert.match((await b.go("POST", "/api/orders", { items, seen })).error, /Prices have changed/);
    const r = await b.go("POST", "/api/orders", { items, seen: seen + 20 });
    assert.equal(r.order.total, seen + 20);
    assert.equal((await b.go("PUT", "/api/orders/" + r.order.no, { items, seen })).status, 409);
  });
  await test("cancelling gives back only stock that was taken", async () => {
    const id = P[15].id, count = async (stock) => admin.go("PUT", "/api/admin/products/" + id, { ...(await admin.go("GET", "/api/admin/all")).products.find((p) => p.id === id), stock });
    await count(null);
    const { order } = await b.go("POST", "/api/orders", { items: [{ id, qty: 3 }] });
    await count(5);
    await admin.go("PUT", "/api/admin/orders/" + order.no, { status: "cancelled" });
    assert.equal(await stockOf(id), 5);
    // Changing an order from before counting takes its items off the count, once.
    await count(null);
    const { order: o } = await b.go("POST", "/api/orders", { items: [{ id, qty: 3 }] });
    await count(5);
    assert.equal((await b.go("PUT", "/api/orders/" + o.no, { items: [{ id, qty: 2 }] })).status, 200);
    assert.equal(await stockOf(id), 3);
    await admin.go("PUT", "/api/admin/orders/" + o.no, { status: "cancelled" });
    assert.equal(await stockOf(id), 5);
  });
  await test("the same order sent several times is saved once", async () => {
    const id = P[10].id, body = { items: [{ id, qty: 2 }], key: crypto.randomUUID() }, base = (await admin.go("GET", "/api/admin/all")).products[10];
    await admin.go("PUT", "/api/admin/products/" + id, { ...base, stock: 10 });
    const rs = await Promise.all([1, 2, 3].map(() => b.go("POST", "/api/orders", body)));
    rs.push(await b.go("POST", "/api/orders", body));
    assert.deepEqual(rs.map((r) => r.status), [200, 200, 200, 200]);
    assert.equal(new Set(rs.map((r) => r.order.no)).size, 1);
    assert.equal(await stockOf(id), 8);
    const c = new Browser(); // the same key from someone else is a different order
    await c.go("POST", "/api/signup", { name: "Chitra", phone: "9000000001", pin: "273916" });
    const other = await c.go("POST", "/api/orders", body);
    assert.notEqual(other.order.no, rs[0].order.no);
    // Until the owner has checked the number, neither a new nor a changed order can go over ₹5,000.
    const big = { items: P.slice(20, 50).map((p) => ({ id: p.id, qty: 20 })) }, at = "/api/orders/" + other.order.no;
    assert.match((await c.go("PUT", at, big)).error, /up to ₹5,000/);
    assert.match((await c.go("POST", "/api/orders", big)).error, /up to ₹5,000/);
    await admin.go("PUT", "/api/admin/orders/" + other.order.no, { verified: true });
    const r = await c.go("PUT", at, big);
    assert.equal(r.status, 200);
    assert.ok(r.order.total > 5000);
  });
  await test("unpaid list, and what was paid today", async () => {
    const all = (await admin.go("GET", "/api/admin/orders")).orders, r = await admin.go("GET", "/api/admin/orders?show=open"), want = all.filter((o) => o.status === "new");
    assert.deepEqual(r.orders.map((o) => o.no), want.map((o) => o.no));
    assert.equal(r.found.n, want.length);
    const sum = (list) => Math.round(list.reduce((s, o) => s + o.total, 0)), live = all.filter((o) => o.status !== "cancelled");
    assert.deepEqual([r.today.n, Math.round(r.today.sales), Math.round(r.today.paid)], [live.length, sum(live), sum(live.filter((o) => o.status === "done"))]);
    assert.equal((await admin.go("PUT", "/api/admin/orders/" + no, { status: "packed" })).status, 400);
  });
  await test("pictures: only WebP or JPEG, then served", async () => {
    assert.equal((await admin.go("POST", "/api/admin/image", new TextEncoder().encode("<svg onload=alert(1)>"))).status, 400);
    const webp = await admin.go("POST", "/api/admin/image", new TextEncoder().encode("RIFF1234WEBPVP8 "));
    assert.equal((await fetch(`${BASE}/img/${webp.id}`)).headers.get("content-type"), "image/webp");
    const { id } = await admin.go("POST", "/api/admin/image", new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]));
    const res = await fetch(`${BASE}/img/${id}`);
    assert.equal(res.headers.get("content-type"), "image/jpeg");
    assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0xff, 0xd8, 0xff, 1, 2, 3]);
    // Small copies: only for real pictures, only picture data, and many in one request.
    const data = "data:image/webp;base64,UklGRg==", put = (to, d) => admin.go("PUT", "/api/admin/thumbs/" + to, { data: d });
    assert.deepEqual((await admin.go("GET", "/api/admin/thumbs")).missing.sort(), [id, webp.id].sort());
    assert.equal((await put(id, data)).status, 200);
    assert.equal((await put("f".repeat(24), data)).status, 404);
    for (const bad of ["", "data:text/html;base64,UklG", 'data:image/webp;base64,"><b>', "data:image/webp;base64," + "A".repeat(56000)]) assert.equal((await put(id, bad)).status, 400);
    assert.equal((await b.go("PUT", "/api/admin/thumbs/" + id, { data })).status, 401);
    const got = await guest.go("GET", `/api/thumbs?ids=${id},${webp.id},x'--`);
    assert.deepEqual([got[id], webp.id in got], [data, false]);
    assert.equal((await guest.go("GET", "/api/thumbs")).status, 200);
    assert.deepEqual((await admin.go("GET", "/api/admin/thumbs")).missing, [webp.id]);
  });
  await test("products and categories: add, move, delete", async () => {
    const { id: cat } = await admin.go("POST", "/api/admin/categories", { name: "Toys" });
    const { id } = await admin.go("POST", "/api/admin/products", { cat, name: "<b>Ball</b>", mrp: 50, price: 45, stock: "" });
    assert.ok(id);
    assert.equal((await admin.go("DELETE", "/api/admin/categories/" + cat)).status, 409);
    await admin.go("DELETE", "/api/admin/products/" + id);
    assert.equal((await admin.go("DELETE", "/api/admin/categories/" + cat)).status, 200);
  });
  await test("sizes: one product saved at once, each size with its own price and stock", async () => {
    const save = (x) => admin.go("POST", "/api/admin/products", x), of = async (name) => (await admin.go("GET", "/api/admin/all")).products.filter((p) => p.name === name), base = { cat: P[0].cat, name: "Test Jam", hi: "जैम", image: "" };
    const s = (size, mrp, more = {}) => ({ size, mrp, price: mrp, stock: "", ...more });
    for (const sizes of [[], [s("100 g", 50), s("", 90)], [s("100 g", 50), s("100G", 90)], [s("100 g", 50), s("200 g", 0)], Array.from({ length: 13 }, (_, i) => s(i + " g", 5))]) assert.equal((await save({ ...base, sizes })).status, 400);
    assert.equal((await of("Test Jam")).length, 0); // nothing half saved
    const { id } = await save({ ...base, like: P[0].id, sizes: [s("500 g", 200), s("100 g", 50, { stock: 4 }), s("200 g", 90)] });
    let jam = await of("Test Jam");
    assert.deepEqual(jam.map((p) => [p.size, p.price, p.stock]), [["100 g", 50, 4], ["200 g", 90, null], ["500 g", 200, null]]);
    assert.ok(jam[0].fam && jam.every((p) => p.fam === jam[0].fam && p.art[0] === P[0].art[0]));
    // They stand together, right after the product they were copied from.
    const all = (await guest.go("GET", "/api/shop")).products.map((p) => p.name), at = all.indexOf("Test Jam");
    assert.deepEqual([all[at - 1], ...all.slice(at, at + 3)], [P[0].name, "Test Jam", "Test Jam", "Test Jam"]);
    // An order takes only its own size, at its own price. Changing prices later doesn't undo that.
    const j = new Browser();
    await j.go("POST", "/api/signup", { name: "Jaya", phone: "9000000010", pin: "482615" });
    const { order } = await j.go("POST", "/api/orders", { items: [{ id: jam[0].id, qty: 3 }, { id: jam[1].id, qty: 1 }] });
    assert.deepEqual([order.total, order.items.map((i) => i.size)], [240, ["100 g", "200 g"]]);
    assert.equal((await save({ ...base, id, name: "Test Jam 2", gone: [jam[2].id], sizes: [{ id: jam[0].id, size: "100 g", mrp: 60, price: 55 }, s("1 kg", 380)] })).status, 200);
    jam = await of("Test Jam 2");
    assert.deepEqual(jam.map((p) => [p.size, p.price, p.stock]), [["100 g", 55, 1], ["200 g", 90, null], ["1 kg", 380, null]]); // 200 g wasn't sent, so it stays
    // Someone else's product can't be pulled in, and a deleted size isn't brought back.
    assert.equal((await save({ ...base, id: jam[1].id, sizes: [{ ...s("5 g", 5), id: P[1].id }] })).status, 409);
    assert.equal((await save({ ...base, id: "nothing", sizes: [s("5 g", 5)] })).status, 404);
    // Down to one size, it is a plain product again.
    await save({ ...base, id: jam[1].id, gone: [jam[0].id, jam[2].id], sizes: [{ id: jam[1].id, size: "", mrp: 90, price: 90 }] });
    assert.deepEqual((await of("Test Jam")).map((p) => [p.id, p.fam]), [[jam[1].id, ""]]);
    await save({ ...base, id: jam[1].id, sizes: [{ id: jam[1].id, size: "200 g", mrp: 90, price: 90 }, s("1 kg", 380)] });
    assert.equal((await of("Test Jam")).length, 2);
    await admin.go("DELETE", `/api/admin/products/${jam[1].id}?all=1`);
    assert.deepEqual([(await of("Test Jam")).length, (await of(P[1].name)).length], [0, 1]);
  });
  await test("top of the home page: the owner's choice, all sizes together, in the order chosen, 12 at most", async () => {
    const put = (id, on, who = admin) => who.go("PUT", "/api/admin/front/" + id, { on }), seen = async () => (await guest.go("GET", "/api/shop")).products.filter((p) => p.front).sort((x, y) => x.front - y.front).map((p) => p.id);
    assert.equal((await put(P[3].id, true, a)).status, 401);
    assert.equal((await put("nothing", true)).status, 404);
    for (const i of [7, 3, 7]) assert.equal((await put(P[i].id, true)).status, 200); // turning one on twice keeps its place
    assert.deepEqual(await seen(), [P[7].id, P[3].id]);
    const size = (size) => ({ size, mrp: 50, price: 50, stock: "" }), base = { cat: P[0].cat, name: "Top Jam", hi: "", image: "" };
    const { id } = await admin.go("POST", "/api/admin/products", { ...base, sizes: [size("1 kg"), size("2 kg")] });
    await put(id, true);
    assert.equal((await seen()).length, 4);
    // A new size joins the others at the top; a new flavour doesn't.
    await admin.go("POST", "/api/admin/products", { ...base, id, sizes: [{ ...size("1 kg"), id }, size("3 kg")] });
    assert.equal((await seen()).length, 5);
    const other = await admin.go("POST", "/api/admin/products", { ...base, name: "Top Jam 2", like: id, sizes: [size("1 kg")] });
    assert.equal((await seen()).length, 5);
    for (let i = 20; i < 29; i++) assert.equal((await put(P[i].id, true)).status, 200);
    assert.equal((await put(P[30].id, true)).status, 400);
    for (const x of [P[3].id, P[7].id, id, ...P.slice(20, 29).map((p) => p.id)]) await put(x, false);
    assert.deepEqual(await seen(), []);
    for (const x of [id, other.id]) await admin.go("DELETE", `/api/admin/products/${x}?all=1`);
  });
  await test("one milk packet alone is delivered for ₹1, anything more for the normal charge", async () => {
    const all = (await admin.go("GET", "/api/admin/all")).products, milk = all.find((p) => p.milk), other = P[9], m = new Browser();
    assert.deepEqual(all.filter((p) => p.milk).map((p) => p.name), ["Amul Taaza Toned Milk"]); // not Dairy Milk, curd or butter
    const { shop, products } = await guest.go("GET", "/api/shop");
    assert.deepEqual([shop.feeMilk, shop.fee_milk, products.filter((p) => p.milk).length], [1, undefined, 1]);
    await m.go("POST", "/api/signup", { name: "Meena", phone: "9000000013", pin: "482615" });
    const go = async (items, x) => (await m.go("POST", "/api/orders", { items, deliver: true, address: "12 Temple Road, Pune", ...x })).order, one = { id: milk.id, qty: 1 };
    const first = await go([one]);
    assert.deepEqual([first.fee, first.total], [1, milk.price + 1]);
    await admin.go("PUT", "/api/admin/orders/" + first.no, { verified: true });
    assert.equal((await go([{ ...one, qty: 2 }])).fee, 4);
    assert.equal((await go([one], { deliver: false })).fee, 0);
    assert.equal((await go([{ id: other.id, qty: 1 }])).fee, 4);
    // The other thing wasn't there, so only the milk packet is delivered.
    const both = await go([one, { id: other.id, qty: 1 }]);
    assert.equal(both.fee, 4);
    const left = await admin.go("PUT", "/api/admin/orders/" + both.no, { lack: other.id, have: 0, total: both.total });
    assert.deepEqual([left.status, left.fee, left.total], [200, 1, milk.price + 1]);
    assert.equal((await m.go("GET", "/api/orders")).orders.find((o) => o.no === both.no).fee, 1);
    // The owner decides the charge and what counts as milk. Saving a product without touching the tick keeps it.
    for (const fee_milk of ["", "x", -1]) assert.equal((await admin.go("PUT", "/api/admin/shop", { fee_milk })).status, 400);
    await admin.go("PUT", "/api/admin/shop", { fee_milk: 2 });
    const full = ({ id, name, hi, cat, image, size, mrp, price }, x) => ({ id, name, hi, cat, image, sizes: [{ id, size, mrp, price }], ...x });
    await admin.go("POST", "/api/admin/products", full(milk));
    assert.equal((await go([one])).fee, 2);
    await admin.go("POST", "/api/admin/products", full(milk, { milk: false }));
    await admin.go("POST", "/api/admin/products", full(milk));
    assert.equal((await go([one])).fee, 4);
    await admin.go("POST", "/api/admin/products", full(milk, { milk: true }));
    await admin.go("PUT", "/api/admin/shop", { fee_milk: 1 });
    await admin.go("POST", "/api/admin/bulk", { ids: [other.id], action: "in" });
  });
  await test("tell me when it's back: each customer's own list, until they order it", async () => {
    const w = new Browser(), other = new Browser(), [p, q] = [P[12], P[13]], mine = async (x = w) => (await x.go("GET", "/api/me")).user.waits;
    await w.go("POST", "/api/signup", { name: "Wasim", phone: "9000000014", pin: "482615" });
    await other.go("POST", "/api/signup", { name: "Omkar", phone: "9000000015", pin: "482615" });
    assert.equal((await guest.go("PUT", "/api/waits", { add: [p.id] })).status, 401);
    assert.deepEqual((await w.go("PUT", "/api/waits", { add: [p.id, p.id, "nothing-like-this"] })).waits, [p.id]);
    await w.go("PUT", "/api/waits", { add: [p.id] });
    assert.deepEqual([await mine(), await mine(other)], [[p.id], []]);
    assert.equal((await admin.go("GET", "/api/admin/all")).waiting[p.id], 1);
    assert.equal((await guest.go("GET", "/api/shop")).waiting, undefined);
    assert.deepEqual((await w.go("PUT", "/api/waits", { drop: [p.id] })).waits, []);
    // What the owner takes out of an order is waited for too, and not any more once it was ordered.
    const first = (await w.go("POST", "/api/orders", { items: [{ id: p.id, qty: 1 }, { id: q.id, qty: 1 }] })).order;
    await admin.go("PUT", "/api/admin/orders/" + first.no, { lack: p.id, have: 0, total: first.total });
    await admin.go("PUT", "/api/admin/orders/" + first.no, { verified: true });
    assert.deepEqual(await mine(), [p.id]);
    await admin.go("POST", "/api/admin/bulk", { ids: [p.id], action: "in" });
    await w.go("POST", "/api/orders", { items: [{ id: q.id, qty: 1 }] });
    assert.deepEqual(await mine(), [p.id]);
    await w.go("POST", "/api/orders", { items: [{ id: p.id, qty: 1 }] });
    assert.deepEqual(await mine(), []);
  });
  await test("delivery time: shown to customers, the last order time never after it", async () => {
    const times = async () => { const { shop } = await admin.go("GET", "/api/admin/all"); return [shop.deliver_at, shop.order_by]; }, set = (x) => admin.go("PUT", "/api/admin/shop", x);
    assert.deepEqual(await times(), ["19:30", "18:30"]);
    for (const x of [{ deliver_at: "19:30", order_by: "20:00" }, { deliver_at: "25:00" }, { deliver_at: "19:30", order_by: "x" }]) assert.equal((await set(x)).status, 400);
    await set({ deliver_at: "", order_by: "18:00" });
    assert.deepEqual(await times(), ["", ""]);
    await set({ deliver_at: "19:30", order_by: "18:30" });
    await set({});
    assert.deepEqual(await times(), ["19:30", "18:30"]);
  });
  await test("delivery charge: ₹4 on orders we deliver, none when collected, owner can change it", async () => {
    const p = P[5], items = [{ id: p.id, qty: 2 }], f = new Browser(), go = (x) => f.go("POST", "/api/orders", { items, address: "12 Temple Road, Pune", ...x });
    await f.go("POST", "/api/signup", { name: "Farah", phone: "9000000003", pin: "482615" });
    assert.equal((await guest.go("GET", "/api/shop")).shop.fee, 4);
    const { order } = await go({ deliver: true, seen: p.price * 2 + 4 });
    assert.deepEqual([order.total, order.fee], [p.price * 2 + 4, 4]);
    await admin.go("PUT", "/api/admin/orders/" + order.no, { verified: true });
    assert.equal((await go({ deliver: true, seen: p.price * 2 })).status, 409);
    assert.deepEqual([(await go({ deliver: false })).order].map((o) => [o.total, o.fee]), [[p.price * 2, 0]]);
    // Changing the order to collecting it takes the charge off again.
    const now = await f.go("PUT", "/api/orders/" + order.no, { items, deliver: false });
    assert.deepEqual([now.order.total, now.order.fee], [p.price * 2, 0]);
    for (const fee of ["-1", "x", 5000]) assert.equal((await admin.go("PUT", "/api/admin/shop", { fee })).status, 400);
    assert.equal((await admin.go("PUT", "/api/admin/shop", { fee: "10" })).status, 200);
    await admin.go("PUT", "/api/admin/shop", {}); // an old admin page that doesn't know the charge leaves it alone
    const ten = (await go({ deliver: true })).order;
    assert.equal(ten.total, p.price * 2 + 10);
    const seen = (await admin.go("GET", "/api/admin/orders")).orders;
    assert.deepEqual([order.no, ten.no].map((no) => seen.find((o) => o.no === no).fee), [0, 10]);
    await admin.go("PUT", "/api/admin/shop", { fee: 4 });
  });
  await test("delivery address: needed for delivery, saved for next time, private", async () => {
    const items = [{ id: P[5].id, qty: 1 }];
    assert.equal((await a.go("POST", "/api/orders", { items, deliver: true })).status, 400);
    const { order } = await a.go("POST", "/api/orders", { items, deliver: true, address: "12 Temple Road, Pune" });
    assert.equal(order.address, "12 Temple Road, Pune");
    assert.equal((await a.go("GET", "/api/me")).user.address, "12 Temple Road, Pune");
    assert.equal((await b.go("GET", "/api/me")).user.address, "");
  });
  await test("closed shop takes no orders", async () => {
    const items = [{ id: P[5].id, qty: 1 }];
    await admin.go("PUT", "/api/admin/open", { open: false, note: "Opens at 7 am" });
    const r = await a.go("POST", "/api/orders", { items });
    assert.equal(r.status, 409); assert.match(r.error, /Opens at 7 am/);
    assert.equal((await guest.go("GET", "/api/shop")).shop.closed, true);
    await admin.go("PUT", "/api/admin/open", { open: true });
    assert.equal((await a.go("POST", "/api/orders", { items })).status, 200);
  });
  await test("paying: new orders are cash, whatever an older page sends", async () => {
    const items = [{ id: P[5].id, qty: 1 }];
    assert.equal((await admin.go("PUT", "/api/admin/shop", { upi: "not a upi" })).status, 400);
    await admin.go("PUT", "/api/admin/shop", { upi: "shop@okaxis" });
    assert.equal(JSON.stringify(await guest.go("GET", "/api/shop")).includes("okaxis"), false); // only for customers who owe something
    for (const pay of ["upi", "khata", "free", undefined]) assert.equal((await a.go("POST", "/api/orders", { items, pay })).order.pay, "cod");
    const { order } = await a.go("POST", "/api/orders", { items });
    assert.equal((await a.go("GET", "/api/khata")).upi, "shop@okaxis");
    await admin.go("PUT", "/api/admin/orders/" + order.no, { status: "done", total: order.total });
    assert.equal((await a.go("GET", "/api/orders")).orders[0].status, "done");
    const { customers } = await admin.go("GET", "/api/admin/customers?q=asha");
    assert.equal(customers.length, 1);
    assert.equal((await admin.go("PUT", "/api/admin/customers/" + customers[0].id, { khata_link: "javascript:alert(1)" })).status, 400);
    await admin.go("PUT", "/api/admin/customers/" + customers[0].id, { khata_link: "https://khatabook.com/x" });
    const { user } = await a.go("GET", "/api/me");
    assert.deepEqual([user.verified, user.khataLink], [true, "https://khatabook.com/x"]);
  });
  await test("udhaar limit holds, even with orders at the same moment", async () => {
    const at = "/api/admin/customers/", find = async (q) => (await admin.go("GET", "/api/admin/customers?q=" + q)).customers[0];
    const d = new Browser(), item = P[12], items = [{ id: item.id, qty: 1 }];
    await d.go("POST", "/api/signup", { name: "Dev", phone: "9000000002", pin: "394827" });
    const { id } = await find("9000000002"), save = (x) => admin.go("PUT", at + id, { khata_link: "", verified: true, ...x });
    assert.equal((await save({ khata_limit: -5 })).status, 400);
    assert.equal((await save({ khata_limit: item.price * 2 })).status, 200);
    const rs = await Promise.all([1, 2, 3, 4].map(() => d.go("POST", "/api/orders", { items })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 200, 409, 409]);
    assert.equal((await find("9000000002")).owes, item.price * 2);
    const no = rs.find((r) => r.status === 200).order.no;
    assert.match((await d.go("PUT", "/api/orders/" + no, { items: [{ id: item.id, qty: 2 }] })).error, /udhaar limit/);
    assert.equal((await d.go("PUT", "/api/orders/" + no, { items, note: "same amount" })).status, 200);
    // Two are waiting and the limit is reached. A smaller limit still lets them make an order smaller, or keep it as it is.
    await save({ khata_limit: 1 });
    assert.equal((await d.go("PUT", "/api/orders/" + no, { items })).status, 200);
    await save({ khata_limit: item.price * 2 });
    assert.equal((await d.go("POST", "/api/orders", { items })).status, 409);
    await admin.go("PUT", "/api/admin/orders/" + no, { status: "done" });
    assert.equal((await d.go("POST", "/api/orders", { items })).status, 200);
    // Saving other things about the customer keeps the limit.
    await admin.go("PUT", at + id, { khata_link: "" });
    assert.equal((await find("9000000002")).khata_limit, item.price * 2);
    // Blocked: can still log in and see orders, but not place or change them.
    await save({ blocked: true });
    assert.equal((await d.go("POST", "/api/orders", { items })).status, 403);
    assert.equal((await d.go("PUT", "/api/orders/" + no, { items })).status, 403);
    assert.equal((await d.go("GET", "/api/orders")).orders.length, 3);
    await save({ blocked: false });
    assert.equal((await d.go("POST", "/api/orders", { items })).status, 409); // still at the limit, until it is taken away
    await save({ khata_limit: null });
    assert.equal((await d.go("POST", "/api/orders", { items })).status, 200);
  });
  await test("hisab: adding, part payment, advance, undo and double taps keep every rupee", async () => {
    const h = new Browser(), item = P[13], p = item.price, items = [{ id: item.id, qty: 1 }], day = Math.floor((Date.now() / 1000 + 19800) / 86400);
    await h.go("POST", "/api/signup", { name: "Hari", phone: "9000000009", pin: "394827" });
    const { id } = (await admin.go("GET", "/api/admin/customers?q=9000000009")).customers[0], at = "/api/admin/khata", limit = 500 + p;
    await admin.go("PUT", "/api/admin/customers/" + id, { khata_link: "", verified: true, khata_limit: limit });
    let k = 0;
    const post = (kind, amount, x = {}) => admin.go("POST", at, { user: id, kind, amount, key: `hisab-test-key-${++k}`, ...x }), see = () => admin.go("GET", at + "/" + id);
    for (const bad of [0, -5, "x", 1e7]) assert.equal((await post("paid", bad)).status, 400);
    assert.equal((await post("add", 10, { day: day + 1 })).status, 400);
    assert.equal((await post("free", 10)).status, 400);
    assert.equal((await post("add", 10, { user: "nobody" })).status, 404);
    // Old notebook amounts, on older days. The second is sent twice, as by a double tap.
    await post("add", 200, { day: day - 70, note: "Old notebook" });
    const twice = { key: "hisab-test-twice", day: day - 40, note: "Milk" };
    await Promise.all([post("add", 100, twice), post("add", 100, twice)]);
    let r = await see();
    assert.deepEqual([r.owes, r.extra, r.due.map((d) => d.note)], [300, 0, ["Old notebook", "Milk"]]);
    // Counting only up to an earlier day.
    const list = async (q = "") => (await admin.go("GET", at + q)).people.find((x) => x.id === id);
    assert.deepEqual([(await list()).owes, (await list("?till=" + (day - 50))).owes, (await list()).n], [300, 200, 2]);
    // The limit counts these amounts too.
    const o = (await h.go("POST", "/api/orders", { items })).order;
    assert.equal((await post("add", 200, { note: "Counter" })).owes, 500 + p);
    assert.match((await h.go("POST", "/api/orders", { items })).error, /udhaar limit/);
    // A part payment covers the oldest entry, and the rest waits.
    r = await post("paid", 250);
    assert.deepEqual([r.owes, r.extra, r.due.length, r.due[0].note], [250 + p, 50, 3, "Milk"]);
    const tick = (status, no = o.no) => admin.go("PUT", "/api/admin/orders/" + no, { status, total: o.total });
    assert.match((await tick("done")).error, /already given ₹50/);
    // Paying the rest clears everything, the order too, so nothing is left to tick.
    r = await post("paid", 250 + p);
    assert.deepEqual([r.owes, r.extra, r.due.length], [0, 0, 0]);
    assert.equal((await h.go("GET", "/api/orders")).orders[0].status, "done");
    // Unticking brings the order back, and its money too. Ticking it uses that money again.
    await tick("new");
    assert.deepEqual([(await see()).owes, (await see()).extra], [0, p]);
    await tick("done");
    assert.deepEqual([(await see()).owes, (await see()).extra], [0, 0]);
    // An advance is kept, and the customer sees the same numbers.
    r = await post("paid", 30);
    assert.deepEqual([r.owes, r.extra], [-30, 30]);
    const own = await h.go("GET", "/api/khata");
    assert.deepEqual([own.owes, own.paid.length, own.id, own.phone], [-30, 3, undefined, undefined]);
    const other = (await b.go("GET", "/api/khata")).due.map((d) => d.id), his = (await b.go("GET", "/api/orders")).orders.map((x) => x.no); // only their own
    assert.ok(other.length && other.every((x) => his.includes(x)));
    assert.equal((await guest.go("GET", "/api/khata")).status, 401);
    // Taking payments back, newest first, ends where it began.
    const [p3, p2, p1] = r.paid.map((x) => x.id);
    assert.equal((await admin.go("PUT", at + "/" + p1, {})).status, 409);
    await admin.go("PUT", at + "/" + p3, {});
    await Promise.all([1, 2].map(() => admin.go("PUT", at + "/" + p2, {})));
    r = await admin.go("PUT", at + "/" + p1, {});
    assert.deepEqual([r.owes, r.extra, r.due.length, r.paid.length], [500 + p, 0, 4, 0]);
    assert.equal((await h.go("GET", "/api/orders")).orders[0].status, "new");
    r = await admin.go("PUT", at + "/" + r.due.find((d) => d.note === "Counter").id, {});
    assert.equal(r.owes, 300 + p);
    // A cash order is in the hisab by itself.
    const c = (await h.go("POST", "/api/orders", { items })).order;
    assert.equal((await see()).owes, 300 + 2 * p);
    // Without a hisab payment, ticking an order still just clears that order. Cancelling does too.
    await tick("done"); await tick("cancelled", c.no);
    assert.deepEqual([(await see()).owes, (await see()).extra], [300, 0]);
  });
  await test("delivery points: a short one is accepted only while it is on the shop's list", async () => {
    const shop = (await admin.go("GET", "/api/admin/all")).shop, set = (points) => admin.go("PUT", "/api/admin/shop", { ...shop, points });
    const c = new Browser(); // Bala is close to the 20 orders an hour that one customer may send
    assert.equal((await c.go("POST", "/api/login", { phone: "9000000001", pin: "273916" })).status, 200);
    const order = async (address) => (await c.go("POST", "/api/orders", { items: [{ id: P[14].id, qty: 1 }], deliver: true, address }));
    assert.equal((await order("Gate 2")).status, 400);
    assert.equal((await set(Array.from({ length: 13 }, (_, i) => "Gate " + i).join("\n"))).status, 400);
    assert.equal((await set("x".repeat(61))).status, 400);
    assert.equal((await set(" Gate 2 \r\n\nBoys hostel <A>\nGate 2")).status, 200);
    assert.deepEqual((await guest.go("GET", "/api/shop")).shop.points, ["Gate 2", "Boys hostel <A>"]);
    assert.equal((await order("Gate 2")).order.address, "Gate 2");
    assert.equal((await c.go("PUT", "/api/me", { name: "Chitra", address: "Gate 2" })).user.address, "Gate 2");
    assert.equal((await order("Gate 3")).status, 400);
    assert.equal((await order("")).status, 400);
    assert.equal((await order("12 Temple Road, Pune")).status, 200);
    // Saving the shop form of an older page, which doesn't know about points, keeps them.
    const { points, ...old } = shop;
    await admin.go("PUT", "/api/admin/shop", old);
    assert.equal((await guest.go("GET", "/api/shop")).shop.points.length, 2);
    await set("");
    assert.deepEqual((await guest.go("GET", "/api/shop")).shop.points, []);
  });
  await test("finding orders by number, phone, name and day", async () => {
    const find = async (q) => (await admin.go("GET", "/api/admin/orders?" + q)).orders, all = await find("");
    assert.deepEqual((await find("q=" + no)).map((o) => o.no), [no]);
    const dev = all.filter((o) => o.name === "Dev").map((o) => o.no);
    for (const q of ["dEv", "9000000002", "%2B91 90000 00002", "0000002"]) assert.deepEqual((await find("q=" + q)).map((o) => o.no), dev, q);
    assert.equal((await find("q=nobody")).length, 0);
    const day = Math.floor((Date.now() / 1000 + 19800) / 86400);
    assert.equal((await find(`from=${day}&to=${day + 1}`)).length, all.length);
    assert.equal((await find(`from=${day - 3}&to=${day}`)).length, 0);
  });
  await test("backup gives every row, but no login or alert keys", async () => {
    const { tables, make, images } = await admin.go("GET", "/api/admin/backup");
    assert.deepEqual(tables, ["shop", "categories", "products", "users", "orders", "ledger", "waits"]);
    assert.ok(images.length >= 2 && make.some((m) => m.name === "orders_key") && make[0].type === "table");
    await admin.go("GET", "/api/admin/push"); // makes the alert key
    assert.ok(!(await admin.go("GET", "/api/admin/backup?table=shop")).rows.some((r) => r.key === "push_key"));
    assert.equal((await admin.go("GET", "/api/admin/backup?table=products")).rows.length, (await admin.go("GET", "/api/admin/all")).products.length);
    const { rows } = await admin.go("GET", "/api/admin/backup?table=orders");
    assert.equal((await admin.go("GET", "/api/admin/backup?table=orders&after=" + rows[2]._row)).rows.length, rows.length - 3);
    for (const t of ["sessions", "attempts", "pushes", "users; DROP TABLE users"]) assert.equal((await admin.go("GET", "/api/admin/backup?table=" + encodeURIComponent(t))).status, 400);
    assert.equal((await admin.go("GET", "/api/admin/all")).backupAt, 0);
    await admin.go("PUT", "/api/admin/backup", {});
    assert.ok((await admin.go("GET", "/api/admin/all")).backupAt > 1e9);
    assert.ok(!JSON.stringify((await guest.go("GET", "/api/shop")).shop).includes("backup"));
  });
  await test("the app: marked only for the customer who opened it", async () => {
    assert.equal((await guest.go("POST", "/api/app", {})).status, 401);
    assert.equal((await b.go("GET", "/api/me")).user.app, false);
    await b.go("POST", "/api/app", {});
    const { user } = await b.go("GET", "/api/me"), { customers } = await admin.go("GET", "/api/admin/customers");
    assert.equal(user.app, true);
    assert.deepEqual(customers.filter((c) => c.app).map((c) => c.phone), [user.phone]);
  });
  await test("buy again: only the customer's own products, most bought first", async () => {
    const { user } = await b.go("GET", "/api/me"), mine = (await b.go("GET", "/api/orders")).orders.filter((o) => o.status !== "cancelled").slice(0, 10);
    const times = (id) => mine.filter((o) => o.items.some((i) => i.id === id)).length;
    assert.ok(user.again.length > 1 && user.again.length <= 12);
    assert.deepEqual(user.again.map(times), user.again.map(times).sort((x, y) => y - x));
    assert.ok(user.again.every((id) => times(id) > 0));
  });
  await test("editing a price leaves the stock count alone", async () => {
    const p = (await admin.go("GET", "/api/admin/all")).products[6];
    await admin.go("PUT", "/api/admin/products/" + p.id, { ...p, stock: 9 });
    assert.equal((await b.go("POST", "/api/orders", { items: [{ id: p.id, qty: 2 }] })).status, 200);
    const { stock, ...old } = p;
    await admin.go("PUT", "/api/admin/products/" + p.id, { ...old, mrp: 500 });
    assert.equal(await stockOf(p.id), 7);
  });
  await test("sales report adds up and leaves out cancelled orders", async () => {
    const live = (await admin.go("GET", "/api/admin/orders")).orders.filter((o) => o.status !== "cancelled");
    const day = Math.floor((Date.now() / 1000 + 19800) / 86400);
    for (const from of [day, day - 6, day - 365]) {
      const r = await admin.go("GET", `/api/admin/report?from=${from}&to=${day + 1}`), want = live.reduce((s, o) => s + o.total, 0), fees = live.reduce((s, o) => s + o.fee, 0);
      assert.ok(fees > 0); // sales include delivery charges, the products' own sales don't
      assert.equal(Math.round(r.top.reduce((s, x) => s + x.sales, 0)), Math.round(want - fees));
      for (const list of [r.days, r.hours, r.paid]) assert.equal(Math.round(list.reduce((s, x) => s + x.sales, 0)), Math.round(want));
      assert.equal(r.days.reduce((s, x) => s + x.orders, 0), live.length);
      assert.ok(r.cancelled >= 1);
      assert.equal(r.before.orders, 0);
    }
    for (const bad of [`from=${day}&to=${day}`, `from=${day - 366}&to=${day + 1}`, "from=x&to=y", `from=1.5&to=${day}`]) assert.equal((await admin.go("GET", "/api/admin/report?" + bad)).status, 400, bad);
    // Filters: paid or not and order times each split the whole into parts that add up again.
    const get = (q) => admin.go("GET", `/api/admin/report?from=${day}&to=${day + 1}&` + q), sum = (r) => r.days.reduce((s, x) => s + x.orders, 0);
    for (const [k, list] of [["show", ["open", "paid"]], ["time", ["morning", "afternoon", "evening", "night"]]]) {
      const parts = await Promise.all(list.map((v) => get(`${k}=${v}`)));
      assert.equal(parts.reduce((s, r) => s + sum(r), 0), live.length, k);
      const lists = await Promise.all(list.map((v) => admin.go("GET", `/api/admin/orders?${k}=${v}`)));
      assert.deepEqual(lists.map((l) => l.orders.filter((o) => o.status !== "cancelled").length), parts.map(sum));
      for (const l of lists) { assert.equal(l.found.n, l.orders.length); assert.equal(l.found.cancelled, l.orders.filter((o) => o.status === "cancelled").length); }
    }
    for (const v of ["constructor", "x' OR 1=1 --"]) assert.equal(sum(await get("time=" + encodeURIComponent(v) + "&show=" + encodeURIComponent(v))), live.length);
    const most = await admin.go("GET", "/api/admin/most"), byQty = (await get("")).top.map((x) => x.qty).sort((x, y) => y - x);
    for (const k of ["today", "week", "month"]) assert.deepEqual(most[k].map((x) => x.qty), byQty.slice(0, 3));
    const { today } = await admin.go("GET", "/api/admin/orders");
    assert.equal(today.n, live.length);
    assert.equal((await admin.go("GET", "/api/admin/latest")).no, live[0].no);
  });
  await test("new admin pages are closed to customers", async () => {
    for (const [m, p] of [["GET", "report"], ["GET", "most"], ["GET", "latest"], ["GET", "customers"], ["PUT", "customers/x"], ["GET", "khata"], ["GET", "khata/x"], ["POST", "khata"], ["PUT", "khata/1"], ["PUT", "open"], ["PUT", "edits"], ["GET", "backup"], ["GET", "backup?table=users"], ["PUT", "backup"], ["GET", "push"], ["PUT", "push"]])
      assert.equal((await a.go(m, "/api/admin/" + p, m === "GET" ? undefined : {})).status, 401, p);
  });
  await test("PIN guessing is locked after 5 tries, even with the right PIN", async () => {
    const bad = new Browser(), rs = [];
    for (let i = 0; i < 6; i++) rs.push((await bad.go("POST", "/api/login", { phone: "9123456780", pin: "00000" + i })).status);
    assert.deepEqual(rs, [401, 401, 401, 401, 401, 429]);
    assert.equal((await bad.go("POST", "/api/login", { phone: "9123456780", pin: "582046" })).status, 429);
  });
  await test("a new PIN from the owner also ends that lock", async () => {
    const { pin } = await admin.go("POST", "/api/admin/reset-pin", { phone: "9123456780" });
    assert.equal((await b.go("POST", "/api/login", { phone: "9123456780", pin })).status, 200);
  });
  await test("owner resets a PIN: old login ends, new PIN works", async () => {
    const { pin } = await admin.go("POST", "/api/admin/reset-pin", { phone: "9876543210" });
    assert.equal((await a.go("GET", "/api/me")).user, null);
    assert.equal((await a.go("POST", "/api/login", { phone: "9876543210", pin: "493817" })).status, 401);
    assert.equal((await a.go("POST", "/api/login", { phone: "9876543210", pin })).user.name, "Asha");
    assert.equal((await a.go("POST", "/api/pin", { old: pin, pin: "640291" })).status, 200);
    assert.equal((await a.go("GET", "/api/me")).user.name, "Asha");
  });
  await test("older orders come in pages, without gaps or repeats", async () => {
    const seen = [];
    for (let r = await b.go("GET", "/api/orders"); ; r = await b.go("GET", "/api/orders?before=" + seen.at(-1))) {
      assert.ok(r.orders.length <= 20);
      seen.push(...r.orders.map((o) => o.no));
      if (!r.more) break;
    }
    const all = (await admin.go("GET", "/api/admin/orders")).orders.filter((o) => o.phone === "9123456780").map((o) => o.no);
    assert.deepEqual(seen, all);
    assert.equal((await admin.go("GET", "/api/admin/customers?skip=1")).customers.length, 9);
  });
  await test("log out works, and nobody can delete an account", async () => {
    const old = { ...a.jar };
    await a.go("POST", "/api/logout", {});
    a.jar = old;
    assert.equal((await a.go("GET", "/api/me")).user, null);
    assert.equal((await b.go("DELETE", "/api/me")).status, 404);
    assert.equal((await b.go("GET", "/api/me")).user.name, "Bala");
    assert.ok((await admin.go("GET", "/api/admin/orders")).orders.some((o) => o.phone === "9123456780"));
  });
  await test("the owner takes out what isn't there: total, stock and the customer's view follow", async () => {
    const c = new Browser(), [x, y] = [P[20], P[21]], put = (no, body) => admin.go("PUT", "/api/admin/orders/" + no, body), see = async (no) => (await c.go("GET", "/api/orders")).orders.find((o) => o.no === no);
    assert.equal((await c.go("POST", "/api/login", { phone: "9000000001", pin: "273916" })).status, 200);
    for (const p of [x, y]) await admin.go("PUT", "/api/admin/products/" + p.id, { ...p, stock: null });
    const { order: o } = await c.go("POST", "/api/orders", { items: [{ id: x.id, qty: 3 }, { id: y.id, qty: 1 }], deliver: true, address: "12 Temple Road, Pune" });
    assert.equal((await c.go("PUT", "/api/admin/orders/" + o.no, { lack: y.id, have: 0, total: o.total })).status, 401);
    for (const [body, status] of [[{ lack: x.id, have: 3 }, 400], [{ lack: x.id, have: -1 }, 400], [{ lack: x.id }, 400], [{ lack: "nothing", have: 0 }, 409], [{ lack: x.id, have: 0, total: 1 }, 409]]) assert.equal((await put(o.no, { total: o.total, ...body })).status, status);
    assert.equal(await stockOf(x.id), null); // nothing happened yet
    // Two taps at the same moment take it out once.
    const twice = await Promise.all([1, 2].map(() => put(o.no, { lack: x.id, have: 1, total: o.total })));
    assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
    let now = await see(o.no);
    assert.equal(now.total, Math.round((o.total - 2 * x.price) * 100) / 100);
    assert.deepEqual([now.items.map((i) => i.qty).sort(), now.lacks], [[1, 1], [{ id: x.id, name: x.name, size: x.size, qty: 2 }]]);
    assert.equal(await stockOf(x.id), 0);
    // The customer can still change the rest, but can't get back what isn't there.
    assert.equal((await c.go("PUT", "/api/orders/" + o.no, { items: [{ id: x.id, qty: 2 }], deliver: true, address: "12 Temple Road, Pune" })).status, 409);
    const changed = await c.go("PUT", "/api/orders/" + o.no, { items: [{ id: x.id, qty: 1 }, { id: y.id, qty: 2 }], deliver: true, address: "12 Temple Road, Pune" });
    assert.deepEqual([changed.status, changed.order.lacks.length], [200, 1]);
    const rest = await put(o.no, { lack: x.id, have: 0, total: changed.order.total });
    assert.deepEqual([rest.status, rest.total, rest.lacks[0].qty, rest.lacks.length], [200, Math.round((2 * y.price + o.fee) * 100) / 100, 3, 1]);
    assert.equal((await put(o.no, { lack: y.id, have: 0, total: rest.total })).status, 400); // the last item: cancel instead
    assert.equal((await put(o.no, { status: "done", total: rest.total })).status, 200);
    assert.equal((await put(o.no, { lack: y.id, have: 1, total: rest.total })).status, 409); // paid
    // What stayed goes back on the shelf when the order is cancelled.
    await admin.go("PUT", "/api/admin/products/" + x.id, { ...x, stock: null });
    const { order: p } = await c.go("POST", "/api/orders", { items: [{ id: x.id, qty: 3 }] });
    assert.equal((await put(p.no, { lack: x.id, have: 2, total: p.total })).status, 200);
    await put(p.no, { status: "cancelled" });
    assert.equal(await stockOf(x.id), 2);
    await admin.go("PUT", "/api/admin/products/" + x.id, { ...x, stock: null });
  });
  await test("admin password guessing is locked", async () => {
    const rs = [];
    for (let i = 0; i < 6; i++) rs.push((await guest.go("POST", "/api/admin/login", { password: "no" + i })).status);
    assert.equal(rs.at(-1), 429);
  });
  await test("changing the end of an IPv6 address doesn't give more guesses", async () => {
    const guess = async (ip) => (await guest.go("POST", "/api/admin/login", { password: "no" }, { "cf-connecting-ip": ip })).status, rs = [];
    for (const end of ["::1", ":0:0:0:2", "::3:4", ":a:b:c:d", "::5", "::6"]) rs.push(await guess("2001:db8:0:2" + end));
    assert.deepEqual(rs, [401, 401, 401, 401, 401, 429]);
    assert.equal(await guess("2001:db8::3:0:0:0:1"), 401); // another home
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
