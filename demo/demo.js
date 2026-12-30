// Runs the store's real server code (worker.js) inside the browser, on a private practice
// database. Used only for the test copy, never on the live site.
const ADMIN_PASSWORD = "practice-shop-2026";
window.localServer = (async () => {
  // Browsers hide set-cookie on responses, so keep a copy of it.
  const Plain = Response;
  window.Response = class extends Plain { constructor(b, i = {}) { super(b, i); this.newCookie = i.headers?.["set-cookie"]; } };
  const [{ default: worker }, SQL] = await Promise.all([import("./worker.js"), initSqlJs()]);

  const idb = (mode, fn) => new Promise((ok) => {
    try {
      const open = indexedDB.open("ganpati-demo", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("s");
      open.onerror = () => ok();
      open.onsuccess = () => { const r = fn(open.result.transaction("s", mode).objectStore("s")); r.onsuccess = () => ok(r.result); r.onerror = () => ok(); };
    } catch { ok(); }
  });
  const kept = await idb("readonly", (s) => s.get("db"));
  const db = new SQL.Database(kept?.file);
  const jar = kept?.jar || {}, pictures = {};
  const keep = () => idb("readwrite", (s) => s.put({ file: db.export(), jar }, "db"));

  const exec = (sql, args) => {
    const st = db.prepare(sql), results = [];
    try { st.bind(args.map((a) => (a instanceof ArrayBuffer ? new Uint8Array(a) : a))); while (st.step()) results.push(st.getAsObject()); } finally { st.free(); }
    return { results, meta: { changes: db.getRowsModified() } };
  };
  const prepare = (sql, args = []) => ({ bind: (...a) => prepare(sql, a), sync: () => exec(sql, args), all: async () => exec(sql, args), run: async () => exec(sql, args), first: async () => exec(sql, args).results[0] || null });
  const env = { ADMIN_PASSWORD, APP_SECRET: "practice only, this copy holds no real customers", DB: { prepare, async batch(list) {
    db.exec("BEGIN");
    try { const r = list.map((s) => s.sync()); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
  } } };

  const show = (id, data) => { pictures[id] = URL.createObjectURL(new Blob([data], { type: "image/jpeg" })); };
  window.localImage = (id) => pictures[id] || "";
  const real = window.fetch.bind(window);
  window.fetch = async (url, o = {}) => {
    if (typeof url !== "string" || !url.startsWith("/api")) return real(url, o);
    const data = o.body instanceof Blob ? await o.body.arrayBuffer() : null;
    const headers = { "x-store": "1", cookie: Object.entries(jar).map((e) => e.join("=")).join("; ") };
    const res = await worker.fetch({ url: "https://practice.invalid" + url, method: o.method || "GET", headers: { get: (k) => headers[k.toLowerCase()] || null }, text: async () => o.body || "", arrayBuffer: async () => data }, env, { waitUntil: (p) => p });
    if (res.newCookie) { const [k, v] = res.newCookie.split(";")[0].split("="); v ? (jar[k] = v) : delete jar[k]; }
    if (data && res.ok) show((await res.clone().json()).id, data);
    if ((o.method || "GET") !== "GET") await keep();
    return res;
  };
  // The ready photos were taken out, so a test copy that was using them goes back to the drawings.
  if (kept?.file) for (const t of ["products", "categories"]) exec(`UPDATE ${t} SET image = '' WHERE image LIKE 'ready-%'`, []);
  await window.fetch("/api/shop");
  for (const r of exec("SELECT id, data FROM images", []).results) show(r.id, r.data);
})();
const bar = Object.assign(document.createElement("p"), { innerHTML: `Test copy: orders and changes stay in this browser. <a href="#admin" style="color:inherit;font-weight:700">Open admin</a> (password ${ADMIN_PASSWORD})` });
bar.style.cssText = "margin:0;background:#14251b;color:#fff;text-align:center;padding:.45rem 1rem";
document.body.prepend(bar);
