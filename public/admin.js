// The owner's screens, at #admin. Loaded only when that page is opened.
// The server checks the admin login on every request; nothing here is what keeps others out.
{
  const view = $("view");
  let data = null, tab = "orders", orders = [], picked = new Set(), find = "", inCategory = "", only = "", editing = null, latest = null, people = [], seek = "", found = { n: 0, total: 0, cancelled: 0 }, sold = { n: 0, sales: 0, paid: 0 }, stopReport = null, reportAgain = null, edits = new Map();
  const cat = (id) => data.categories.find((c) => c.id === id)?.name || "";
  const percent = (p) => Math.round(((p.mrp - p.price) / p.mrp) * 100);
  const discounted = (mrp, off) => (off > 0 ? Math.min(mrp, Math.max(1, Math.round((mrp * (100 - off)) / 100))) : mrp);
  const message = (m, bad) => { const t = $("toast"); if (!t) return; t.textContent = m; t.className = bad ? "bad" : ""; clearTimeout(t.timer); t.timer = setTimeout(() => { t.textContent = ""; }, bad ? 8000 : 3000); };
  // Runs a change; on failure shows why. An ended login goes back to the password screen.
  const run = async (fn, done) => {
    try { const r = await fn(); if (done) message(done); return r ?? true; } catch (e) {
      if (e.status === 401) { data = null; login(); } else message(e.message, true);
      return false;
    }
  };
  const reload = async () => { data = await api("GET", "/admin/all"); refill(); };
  const FEW = 5; // the same number at which shoppers see "Only a few left"
  // How many customers wanted this finished product: they tapped "Tell me", or it was taken out of their order.
  const waitingFor = (p) => (p.stock === 0 && data.waiting?.[p.id]) || 0, customers = (n) => `${n} ${n === 1 ? "customer" : "customers"}`;
  const running = () => data.products.filter((p) => p.stock !== null && p.stock <= FEW);
  // The low stock alert, at the top of every tab.
  const refill = () => {
    const box = $("a-refill"), list = running();
    if (!box) return;
    box.hidden = !list.length;
    box.innerHTML = `<p><b>Low stock:</b> ${list.slice(0, 4).map((p) => `${esc(p.name)}${p.fam ? " " + esc(p.size) : ""} (${p.stock || "finished"})`).join(", ")}${list.length > 4 ? ` and ${list.length - 4} more` : ""}</p><button type="button" class="btn" data-a="refill">Show ${list.length === 1 ? "it" : "them"}</button>`;
  };

  // ---- new order sound. Browsers only allow sound after a tap, so it starts from a button. ----
  let audio = null, awake = null;
  const soundOn = () => audio?.state === "running";
  const ring = () => {
    if (!soundOn()) return;
    for (let i = 0; i < 6; i++) {
      const t = audio.currentTime + 0.05 + i * 0.35 + (i > 2 ? 0.5 : 0), o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = [880, 1109, 1319][i % 3];
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.55);
    }
  };
  // Keeps a phone's screen on while the sound is on, because a sleeping phone stops checking.
  const stayAwake = async () => { try { awake = await navigator.wakeLock?.request("screen"); } catch {} };
  document.addEventListener("visibilitychange", () => { if (!document.hidden && soundOn()) stayAwake(); });
  const check = async () => {
    if (!data) return;
    let no, edited;
    try { ({ no, edited } = await api("GET", "/admin/latest")); } catch { return; } // the next check tries again
    const isNew = latest !== null && no > latest;
    const changed = latest === null ? [] : edited.filter(([n, t]) => edits.get(n) !== t).map(([n]) => n);
    latest = no; edits = new Map(edited);
    if (!isNew && !changed.length) return;
    kept.clear();
    ring();
    if (location.hash !== "#admin") return;
    message(isNew ? `New order: ${no}` : `Changed by the customer: order ${changed.join(", ")}`);
    await run(reload);
    if (data && tab === "orders" && !busy()) refreshOrders();
    reportAgain?.();
  };
  setInterval(check, 20000);
  // ---- order alerts: arrive even when this page is closed ----
  const canAlert = !window.localServer && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  let alertsOn = false;
  const device = async () => (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) || null;
  // Tells the server this device is still on. Done each time admin opens, because changing the password ends alerts.
  const syncAlerts = async () => {
    if (!canAlert) return;
    const d = Notification.permission === "granted" && await device().catch(() => null);
    alertsOn = !!d && await api("PUT", "/admin/push", { endpoint: d.endpoint, on: true, quiet: true }).then(() => true, () => false);
    drawAlerts();
  };
  // Off: shown above the orders. On: kept with the other settings, out of the way.
  const drawAlerts = () => { if ($("a-alerts")) { $("a-alerts").innerHTML = alertsOn ? "" : alertsBar(); $("a-alerts-on").innerHTML = alertsOn ? alertsBar() : ""; } };
  const alertsBar = () => canAlert ? `<button type="button" class="btn${alertsOn ? "" : " main"}" data-a="alerts">${alertsOn ? "Turn alerts off" : "Turn on order alerts"}</button><span class="sub">${alertsOn ? "This device gets an alert for each order, even when this page is closed." : "Get an alert on this phone or computer for each order, even when this page is closed."}</span>`
    : `<span class="sub">${window.localServer ? "Order alerts work on your live store, not on this test copy." : isApple && !installed() ? "To get order alerts on iPhone: tap Share, then Add to Home Screen, and open Store admin from there." : "This browser can't show order alerts. Try Chrome."}</span>`;
  const alertsStart = async () => {
    if (await Notification.requestPermission() !== "granted") throw new Error("Alerts are blocked for this site. Allow notifications for it in your browser's settings, then try again.");
    const { key } = await api("GET", "/admin/push");
    await navigator.serviceWorker.register("sw.js");
    const reg = await navigator.serviceWorker.ready;
    await (await device())?.unsubscribe(); // an old one may belong to an old key
    let d;
    try { d = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); } catch {
      throw new Error(navigator.brave ? "Brave has alerts switched off. In Brave's settings, open Privacy and security, turn on “Use Google services for push messaging”, restart Brave and try again." : "This browser couldn't start alerts. Try again, or use Chrome.");
    }
    reg.active.postMessage("test");
    await api("PUT", "/admin/push", { endpoint: d.endpoint, on: true });
  };
  const alertsStop = async () => {
    const d = await device();
    if (d) { await api("PUT", "/admin/push", { endpoint: d.endpoint, on: false }); await d.unsubscribe(); }
  };

  // ---- files to keep: a full backup, and orders for Excel ----
  const today = () => new Date().toLocaleDateString("en-CA");
  const download = (name, parts, type) => {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(parts, { type })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const sql = (v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/\0/g, "").replace(/'/g, "''").replace(/BEGIN(?= TRANSACTION)/gi, "$&' || '")}'`); // these two words together can stop a restore
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  // Writes the whole database as SQL that recreates it. Pictures go in pieces, because one statement can't be over 100 KB.
  const backup = async () => {
    const { tables, make, images } = await api("GET", "/admin/backup"), out = [`-- Ganpati Mart backup, ${new Date().toISOString()}. Private: it holds customer details.\n`];
    for (const m of make) if (m.type === "table") out.push(`DROP TABLE IF EXISTS ${m.name};\n`);
    for (const m of make) out.push(m.sql + ";\n");
    for (const t of tables) for (let after = 0; ;) {
      const { rows } = await api("GET", `/admin/backup?table=${t}&after=${after}`);
      for (const { _row, ...r } of rows) { out.push(`INSERT INTO ${t} (${Object.keys(r).join(", ")}) VALUES (${Object.values(r).map(sql).join(", ")});\n`); after = _row; }
      if (rows.length < 200) break;
    }
    for (const id of images) {
      const res = await fetch(imgSrc(id));
      if (!res.ok) throw new Error("A photo couldn't be read, so no backup was made. Try again.");
      const b = new Uint8Array(await res.arrayBuffer());
      out.push(`INSERT INTO images (id, data) VALUES (${sql(id)}, x'${hex(b.subarray(0, 40000))}');\n`);
      for (let i = 40000; i < b.length; i += 40000) out.push(`UPDATE images SET data = CAST(data || x'${hex(b.subarray(i, i + 40000))}' AS BLOB) WHERE id = ${sql(id)};\n`);
    }
    download(`ganpati-backup-${today()}.sql`, out, "application/sql");
    await api("PUT", "/admin/backup", {});
  };
  const spaceWords = () => (space ? `Your products, photos and orders use ${Math.max(1, Math.round(space / 1e6))} MB of the free 500 MB.` : "");
  const backupLast = () => (data.backupAt ? `Last backup: ${new Date(data.backupAt * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.` : "No backup yet.");
  // A cell that starts like a formula gets a ' in front, so a customer's text can't run in Excel.
  const cell = (v) => { const s = String(v ?? "").replace(/^(?=[=+\-@\t\r])/, "'"); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const excel = async (filter, label) => {
    const all = [];
    for (let before = ""; ;) {
      const { orders: o } = await api("GET", `/admin/orders?${filter}&before=${before}`);
      all.push(...o);
      if (o.length < 50) break;
      before = o.at(-1).no;
    }
    const lines = [["Order", "Date", "Time", "Name", "Phone", "Items", "Delivery charge", "Total", "Payment", "Status", "Deliver to", "Note"], ...all.reverse().map((o) => {
      const d = new Date(o.created * 1000), z = { timeZone: "Asia/Kolkata" };
      return [o.no, d.toLocaleDateString("en-CA", z), d.toLocaleTimeString("en-GB", { ...z, hour: "2-digit", minute: "2-digit" }), o.name, o.phone, o.items.map((i) => `${i.name}${i.size ? ` ${i.size}` : ""} x ${i.qty}`).join("; "), o.fee, o.total,
        PAYS[o.pay], PAID[o.status], o.address === "" ? "Collects" : o.address, o.note];
    })];
    download(`ganpati-orders-${label}.csv`, ["\ufeff" + lines.map((l) => l.map(cell).join(",")).join("\r\n")], "text/csv");
  };
  // Shows a button as busy while its file is made.
  const making = async (b, fn, done) => {
    const words = b.textContent;
    b.disabled = true; b.textContent = "Preparing…";
    const ok = await run(fn, done);
    if (b.isConnected) { b.disabled = false; b.textContent = words; }
    return ok;
  };

  const busy = () => $("o-list")?.contains(document.activeElement) && document.activeElement.matches("input, select");

  // ---- choosing days: shared by the orders list and the sales report. A day is its number since 1970, by the Indian clock. ----
  const PERIODS = { today: "Today", yesterday: "Yesterday", week: "Last 7 days", days30: "Last 30 days", month: "This month", last: "Last month", dates: "Choose dates" };
  const TIMES = { morning: "Morning, 6 to 12", afternoon: "Afternoon, 12 to 5", evening: "Evening, 5 to 9", night: "Night, 9 to 6" };
  const PAIDS = { open: "Not paid (udhaar)", paid: "Paid" };
  const PAYS = { cod: "Cash", upi: "UPI", khata: "Udhaar" };
  const dayNo = () => Math.floor((Date.now() / 1000 + 19800) / 86400);
  const iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
  const span = ({ period, from, to }) => {
    const t = dayNo(), d = new Date(t * 864e5), month = (n) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) / 864e5;
    return { today: [t, t + 1], yesterday: [t - 1, t], week: [t - 6, t + 1], days30: [t - 29, t + 1], month: [month(0), t + 1], last: [month(-1), month(0)], dates: [Date.parse(from) / 864e5, Date.parse(to) / 864e5 + 1] }[period];
  };
  const anyOrder = { period: "", from: "", to: "", time: "", show: "" }, todays = { ...anyOrder, period: "today" }; // the orders list opens on today
  const kept = new Map(); // answers for the sales report
  let look = { ...todays }, reportLook = { ...anyOrder, period: "week" };

  const login = (error = "") => {
    leaveReport();
    view.innerHTML = `<form class="panel" id="admin-login"><h1>Shop admin</h1><label for="a-pass">Admin password</label><input id="a-pass" type="password" autocomplete="current-password" required>
      <p class="error" id="error" role="alert">${esc(error)}</p><button class="go">Log in</button><p class="links"><a href="#store">Back to the store</a></p></form>`;
  };
  window.admin = async () => {
    try { await reload(); } catch (e) { return login(e.status === 401 ? "" : e.message); }
    if (location.hash !== "#admin") return;
    frame();
    check();
    syncAlerts();
    catchUp().then(() => { if ($("b-space")) $("b-space").textContent = spaceWords(); }).catch(() => {});
  };

  const TABS = { orders: "Orders", khata: "Udhaar", products: "Products", report: "Sales report", categories: "Categories", shop: "Shop details", customers: "Customers" };
  const frame = () => {
    leaveReport();
    view.innerHTML = `<div class="a-top"><h1>Shop admin</h1><p class="links"><a href="#store">View store</a><button type="button" data-a="logout">Log out</button></p></div>
      <div class="a-tabs" role="group" aria-label="Sections">${Object.entries(TABS).map(([k, v]) => `<button type="button" data-a="tab" data-v="${k}" aria-pressed="${tab === k}">${v}</button>`).join("")}</div><div class="notice a-refill" id="a-refill" hidden></div>
      <div id="a-body"></div><p id="toast" role="status"></p><dialog id="edit"></dialog>`;
    drawOpen();
    refill();
    screens[tab]();
  };
  const leaveReport = () => { stopReport?.(); stopReport = reportAgain = null; };
  const body = (html) => { leaveReport(); $("a-body").innerHTML = html; };
  // How many orders came today, on the Orders button.
  const drawOpen = () => { const b = view.querySelector('.a-tabs [data-v="orders"]'); if (b) b.innerHTML = `Orders${sold.n ? ` <span class="a-n">${sold.n}<span class="sr"> today</span></span>` : ""}`; };

  const screens = {
    async orders() {
      body(`<p class="sub">Loading</p>`);
      await refreshOrders();
    },
    products() {
      const todo = data.products.filter((p) => !p.checked).length;
      body(`${todo ? `<p class="notice">${things(todo)} still ${todo === 1 ? "has" : "have"} a starting price. Correct it, or tick the product and choose “Price is right”. Shoppers see a “prices are being updated” line until all are done.</p>` : ""}
        <div class="a-tools"><input id="a-find" type="search" placeholder="Find a product" aria-label="Find a product" value="${esc(find)}">
          <select id="a-cat" aria-label="Category"><option value="">All categories</option>${data.categories.map((c) => `<option value="${c.id}" ${c.id === inCategory ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
          <select id="a-only" aria-label="Show">${[["", "All products"], ["check", "Price to check"], ["out", "Out of stock"], ["wait", "Customers are waiting"], ["low", "Low stock"], ["off", "On discount"], ["front", "At the top of the store"], ["photo", "No photo"]].map(([k, v]) => `<option value="${k}" ${k === only ? "selected" : ""}>${v}</option>`).join("")}</select>
          <button type="button" class="btn main" data-a="new">Add product</button></div>
        <div class="a-bulk"><label><input type="checkbox" id="a-all"> Select all shown</label><span id="a-count"></span>
          <span class="a-off"><input id="a-off" type="number" min="0" max="90" inputmode="decimal" aria-label="Discount percent" placeholder="%"><button type="button" class="btn" data-a="bulk" data-v="discount">Set discount</button></span>
          <button type="button" class="btn" data-a="bulk" data-v="in">In stock</button><button type="button" class="btn" data-a="bulk" data-v="out">Out of stock</button><button type="button" class="btn" data-a="bulk" data-v="checked">Price is right</button></div>
        <div class="a-head" aria-hidden="true"><span></span><span></span><span>Product</span><span>MRP ₹</span><span>Discount %</span><span>Price ₹</span><span>Stock</span><span></span></div>
        <ul class="a-rows" id="a-rows"></ul><p class="hint">Changes in the list save by themselves. Turn off <b>In stock</b> when something runs out. Leave the stock box empty if you don't count it. Online orders lower the count, counter sales don't.</p>`);
      rows();
    },
    categories() {
      body(`<form class="a-tools" id="new-cat"><input id="c-name" maxlength="60" placeholder="New category name" aria-label="New category name" required><button class="btn main">Add category</button></form>
        <ul class="a-rows">${data.categories.map((c) => `<li class="a-cat" data-id="${c.id}"><span class="thumb">${categoryArt(c, data.products.filter((p) => p.cat === c.id))}</span>
          <input value="${esc(c.name)}" maxlength="60" data-c="name" aria-label="Category name"><span class="size">${things(data.products.filter((p) => p.cat === c.id).length)}</span>
          ${photoButtons("photo")}${c.image ? `<button type="button" class="btn" data-a="cat-nophoto">Remove photo</button>` : ""}<button type="button" class="btn danger" data-a="cat-delete">Delete</button></li>`).join("")}</ul>`);
    },
    shop() {
      const s = { ...data.shop, whatsapp: data.shop.whatsapp.replace(/^91(?=\d{10}$)/, "") }, time = (k, l) => `<div><label for="s-${k}">${l}</label><input id="s-${k}" name="${k}" type="time" value="${s[k]}"></div>`, f = (k, l, t, h) => `<label for="s-${k}">${l}</label><input id="s-${k}" name="${k}" value="${esc(s[k])}" type="${t}" maxlength="300">${h ? `<p class="hint">${h}</p>` : ""}`;
      body(`<form class="panel" id="shop-form">${f("whatsapp", "WhatsApp number for orders", "tel", "Type the 10 digits, without 91. Orders open a chat with this number.")}${f("phone", "Phone shown to customers", "tel", "The store adds +91- in front of a mobile number.")}${f("upi", "UPI ID", "text", "For example: name@okaxis. It shows in each hisab, so customers can pay it by UPI. Check it twice: money goes to this ID.")}${f("address", "Address", "text")}${f("hours", "Opening hours", "text", "For example: 7 am to 10 pm, every day")}<div class="e-two even">${time("open_from", "Take orders from")}${time("open_to", "Until")}</div><p class="hint">Outside these times the store takes no orders and tells customers when it opens. Leave both empty to take orders day and night.</p><label for="s-fee">Delivery charge (₹)</label><input id="s-fee" name="fee" type="number" inputmode="decimal" min="0" max="1000" step="any" required value="${esc(s.fee)}"><p class="hint">Added to the total of every order you deliver. Nothing is added when the customer collects it. Type 0 for free delivery.</p><label for="s-milk">Delivery charge for one milk packet (₹)</label><input id="s-milk" name="fee_milk" type="number" inputmode="decimal" min="0" max="1000" step="any" required value="${esc(s.fee_milk)}"><p class="hint">Only when the whole order is one milk packet. With anything else, or two packets, the normal charge above is added. To choose what counts as milk, open <b>Products</b> and tap <b>Edit</b>.</p><div class="e-two even">${time("deliver_at", "You deliver at")}${time("order_by", "Last order for that day")}</div><p class="hint">The cart tells customers when their order comes: today, or tomorrow after the last order time. Empty the first box to say nothing.</p><label for="s-points">Delivery points</label><textarea id="s-points" name="points" rows="4" maxlength="1200" placeholder="Boys hostel gate&#10;Girls hostel gate&#10;Main gate">${esc(s.points)}</textarea><p class="hint">Write one on each line, up to 12. Customers tap one instead of typing an address, or choose “Somewhere else”. Leave empty to always ask for an address.</p>
        <h2 class="a-part">Home page banner</h2><label for="s-banner">Big words</label><input id="s-banner" name="banner" value="${esc(s.banner)}" maxlength="60" placeholder="10% off all atta this week"><p class="hint">Leave this empty and the store writes a line by itself. To choose the products shown there, turn on “Show at the top” in Products.</p>
        <label for="s-banner_note">Small line</label><input id="s-banner_note" name="banner_note" value="${esc(s.banner_note)}" maxlength="100" placeholder="Till Sunday">
        <label for="s-banner_to">Its button opens</label><select id="s-banner_to" name="banner_to">${[["", "Nothing, no button"], ["offers", "Everything on offer"], ...data.categories.map((c) => [c.id, c.name])].map(([k, v]) => `<option value="${esc(k)}" ${k === s.banner_to ? "selected" : ""}>${esc(v)}</option>`).join("")}</select><p class="hint">These are only words. To lower the prices too, set the discount in Products.</p><button class="go">Save</button></form>
        <div class="panel"><h2>Festival wishes</h2><p class="sub">The store changes its colours and greets people on these days.</p><div id="w-days">${wishDays()}</div></div>
        <div class="panel"><h2>Backup</h2><p>One file with all your products, photos, customers and orders. Keep it in Google Drive or on a computer, and don't share it: it holds your customers' details.</p><p class="sub" id="b-last">${backupLast()}</p><p class="sub" id="b-space">${spaceWords()}</p><button type="button" class="btn main" data-a="backup">Download backup</button></div>`);
    },
    async report() {
      body(`<div id="r-root"><p class="sub">Loading</p></div>`);
      if (!window.salesReport && !await run(() => new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"), { src: "report.js", onload: ok, onerror: () => no(new Error("Check your internet, then open Sales report again.")) }))))) return;
      const root = $("r-root");
      if (!root || stopReport) return;
      root.textContent = "";
      stopReport = window.salesReport(root, {
        PERIODS, TIMES, PAIDS, span, iso, dayNo, rupees, art: (id) => { const p = data.products.find((x) => x.id === id); return p ? productArt(p) : ""; },
        // Reports read many orders, so an answer is kept until an order changes or 10 minutes pass.
        get: async (path) => {
          const k = kept.get(path);
          if (k && Date.now() - k.at < 600000) return k.r;
          const r = await run(() => api("GET", path));
          if (r) kept.set(path, { at: Date.now(), r });
          return r;
        },
        excel: (filter, label) => run(() => excel(filter, label), "Made. Look in your Downloads."),
        keep: (l) => { reportLook = l; },
        onRefresh: (fn) => { reportAgain = fn; },
        showOrders: (l) => { look = { ...anyOrder, ...l }; seek = ""; tab = "orders"; frame(); scrollTo(0, 0); },
      }, reportLook);
    },
    async khata() {
      body(`<p class="sub">Every order goes here by itself and stays until it is paid. Tap a name to see the hisab, send it on WhatsApp or write down money received. To add an old notebook amount for someone else, search for them.</p>
        <div class="a-tabs" role="group" aria-label="Count up to">${[["", "Till today"], ["1", `Till ${lastDay()}`]].map(([k, v]) => `<button type="button" data-a="till" data-v="${k}" aria-pressed="${tillLast === !!k}">${v}</button>`).join("")}<input id="k-find" type="search" placeholder="Find by name or number" aria-label="Find a customer"></div>
        <dl class="stats" id="k-stats"></dl><ul class="a-rows a-owing" id="k-rows"><li class="sub">Loading</li></ul>`);
      await loadOwing();
    },
    async customers() {
      body(`<p class="sub">Every order that isn't paid is counted in the Udhaar tab. “Udhaar limit” is the most someone may owe; over it, they can't order until they pay some. “Blocked” stops someone from ordering; their account and orders stay. “Has the app” shows once they open the installed app and are logged in.</p><div class="a-tools two"><input id="p-find" type="search" placeholder="Find by name or number" aria-label="Find a customer"></div><ul class="a-rows a-people" id="p-rows"></ul><button type="button" class="btn" id="p-more" data-a="more-people" hidden>Show more customers</button>`);
      await findPeople("");
    },
  };

  // ---- hisab: what each customer owes ----
  let owing = [], tillLast = false, hisab = null;
  const IN = { timeZone: "Asia/Kolkata" };
  const monthOf = (t) => new Date(t * 1000).toLocaleDateString("en-IN", { ...IN, month: "long", year: "numeric" });
  const thisMonth = () => span({ period: "month" })[0]; // its first day
  const fullDay = (d) => new Date(d * 864e5).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "long" });
  const lastDay = () => fullDay(thisMonth() - 1);
  // When each hisab was last sent, kept on this device only.
  const sent = () => { try { return JSON.parse(localStorage.getItem("ganpati-hisab")) || {}; } catch { return {}; } };
  const loadOwing = async () => {
    const last = tillLast, r = await run(() => api("GET", `/admin/khata${last ? `?till=${thisMonth()}` : ""}`));
    if (r && last === tillLast && $("k-rows")) { owing = r.people; drawOwing(); }
  };
  const drawOwing = () => {
    const q = $("k-find").value.trim().toLowerCase(), list = owing.filter((u) => u.name.toLowerCase().includes(q) || u.phone.includes(q)).filter((u) => q || u.n || u.owes), who = owing.filter((u) => u.owes > 0), when = sent();
    $("k-stats").innerHTML = [["Total udhaar", rupees(who.reduce((s, u) => s + u.owes, 0))], ["People who owe", who.length]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    $("k-rows").innerHTML = list.map((u) => `<li><button type="button" data-a="hisab" data-id="${u.id}"><span><b>${esc(u.name)}</b><span class="size">${u.phone}${u.n ? ` · ${u.n} unpaid since ${dayOf(u.since)}` : ""}${when[u.id] ? ` · <span class="ok">Hisab sent ${dayOf(when[u.id])}</span>` : ""}</span></span><b class="k-sum">${u.owes < 0 ? `<span class="size">Advance</span> ${rupees(-u.owes)}` : rupees(u.owes)}</b></button></li>`).join("") || `<li class="sub">${q ? "Nobody matches." : "Nobody owes you anything. To add an old notebook amount, type the customer's name above."}</li>`;
  };
  // The unpaid entries up to the chosen day, by month.
  const adding = (h) => {
    const cut = tillLast ? thisMonth() * 86400 - 19800 : Infinity, due = h.due.filter((d) => d.created < cut), months = new Map();
    for (const d of due) { const m = monthOf(d.created); months.set(m, [...(months.get(m) || []), d]); }
    return { due, months: [...months].map(([name, list]) => ({ name, list, sum: list.reduce((s, d) => s + d.amount, 0) })), total: Math.round((due.reduce((s, d) => s + d.amount, 0) - h.extra) * 100) / 100 };
  };
  const hisabText = (h) => {
    const { months, total } = adding(h);
    return [`*HISAB, GANPATI MART*\n${h.name}\nTill ${tillLast ? lastDay() : fullDay(dayNo())}`,
      ...months.map((m) => `*${m.name}*\n${perDay(m.list).map((x) => `${x.day} = ${rupees(x.sum)}`).join("\n")}${months.length > 1 ? `\n${m.name.split(" ")[0]} total = ${rupees(m.sum)}` : ""}`),
      `${h.extra > 0 ? `Already received = ${rupees(h.extra)}\n` : ""}*TOTAL TO PAY = ${rupees(Math.max(0, total))}*`,
      `${data.shop.upi && total > 0 ? `Pay by UPI to ${data.shop.upi}\n` : ""}See what you bought: ${location.origin}/#account`].join("\n\n");
  };
  const drawHisab = (words = "", bad) => {
    const h = hisab, d = $("edit"), { months, total } = adding(h);
    h.key = crypto.randomUUID();
    d.innerHTML = `<div class="hisab"><h2>${esc(h.name)}</h2><p class="size">${h.phone} · Till ${tillLast ? lastDay() : "today"}</p><p id="k-said" class="${bad ? "error" : "ok"}" role="status">${esc(words)}</p>
      <p class="total"><span>${total < 0 ? "Advance with you" : "Total to pay"}</span><b>${rupees(Math.abs(total))}</b></p>
      ${total > 0 ? `<a class="btn main k-send" data-a="hisab-sent" href="${waTo(h.phone, hisabText(h))}" target="_blank" rel="noopener">Send hisab on WhatsApp</a>` : ""}
      <form id="k-paid" novalidate><label for="k-got">Money received ₹</label><div class="k-line"><input id="k-got" type="number" min="1" step="any" inputmode="decimal" value="${total > 0 ? total : ""}"><button class="btn main">Save</button></div><p class="size">Change the amount if they paid only a part. The oldest entries are paid first.</p></form>
      ${months.map((m) => `<h3><span>${m.name}</span><span>${rupees(m.sum)}</span></h3>${dayRows(m.list, (x) => (x.kind === "add" ? `<button type="button" class="k-undo" data-a="hisab-undo" data-id="${x.id}">Remove</button>` : ""))}`).join("") || `<p class="sub">Nothing unpaid.</p>`}
      ${h.extra > 0 ? `<p class="fee"><span>Money already received</span><span>− ${rupees(h.extra)}</span></p>` : ""}
      <details><summary>Add old notebook or counter udhaar</summary><form id="k-add" novalidate><div class="e-two"><div><label for="k-note">What for</label><input id="k-note" maxlength="100" placeholder="Old notebook hisab"></div><div><label for="k-amount">Amount ₹</label><input id="k-amount" type="number" min="1" step="any" inputmode="decimal"></div></div><label for="k-day">Date</label><div class="k-line"><input id="k-day" type="date" value="${iso(dayNo())}" max="${iso(dayNo())}"><button class="btn main">Add</button></div></form></details>
      ${h.paid.length ? `<details><summary>Payments received</summary><ul>${h.paid.map((p, i) => `<li><span>${dayOf(p.created)}</span><span>${rupees(p.amount)}${i ? "" : `<button type="button" class="k-undo" data-a="hisab-undo" data-id="${p.id}">Undo</button>`}</span></li>`).join("")}</ul></details>` : ""}
      <div class="e-end"><button type="button" class="btn" data-a="close">Close</button></div></div>`;
  };
  // Saves one entry, or takes one back, and shows the new hisab. A failed try keeps its key, so trying again can't save it twice.
  const changeHisab = async (fn, words) => {
    const said = $("k-said"), mine = hisab, buttons = [...$("edit").querySelectorAll("button")];
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const h = await fn();
      kept.clear(); loadOwing();
      if (mine === hisab) { hisab = h; drawHisab(words(h)); $("edit").scrollTop = 0; }
    } catch (e) {
      if (e.status === 401) { data = null; login(); } else if (mine === hisab) { said.className = "error"; said.textContent = e.message; $("edit").scrollTop = 0; buttons.forEach((b) => { b.disabled = false; }); }
    }
  };

  // ---- customers and udhaar ----
  let asked = 0;
  const findPeople = async (q, skip = 0) => {
    const mine = ++asked, r = await run(() => api("GET", `/admin/customers?q=${encodeURIComponent(q)}&skip=${skip}`));
    if (!r || mine !== asked || !$("p-rows")) return;
    people = skip ? [...people, ...r.customers] : r.customers;
    $("p-more").hidden = !r.more;
    $("p-rows").innerHTML = people.map((u) => `<li data-id="${u.id}"><div><h2>${esc(u.name)}</h2><p class="size"><a href="tel:+91${u.phone}">${u.phone}</a> · ${u.orders} ${u.orders === 1 ? "order" : "orders"}${u.app ? ` · <b class="ok">Has the app</b>` : ""}</p>${u.address ? `<p class="size">${esc(u.address)}</p>` : ""}</div>
      <div><label class="a-tick"><input type="checkbox" data-u="verified" ${u.verified ? "checked" : ""}>Number checked</label><br><label class="a-tick"><input type="checkbox" data-u="blocked" ${u.blocked ? "checked" : ""}>Blocked</label></div>
      <div><div class="a-khata"><label>Udhaar limit ₹<input type="number" data-u="khata_limit" min="0" step="1" inputmode="numeric" value="${u.khata_limit ?? ""}" placeholder="No limit"></label><p class="size">Udhaar to pay: ${rupees(u.owes)}</p>
        <input type="url" data-u="khata_link" value="${esc(u.khata_link)}" placeholder="Khatabook link (optional)" aria-label="Khatabook link for ${esc(u.name)}"></div></div>
      <div class="a-side">${u.app || window.localServer ? "" : `<a class="btn" href="${waTo(u.phone, `Hello ${u.name}, Ganpati Mart now has a free app. Open this link and tap Install: ${location.origin}/`)}" target="_blank" rel="noopener">Send app link</a>`}<button type="button" class="btn" data-a="pin">New PIN</button></div><p class="notice pin" role="status" hidden></p></li>`).join("") || `<li class="sub">${q ? "Nobody matches." : "No customers yet."}</li>`;
  };
  const savePerson = async (input) => {
    const li = input.closest("[data-id]"), u = people.find((x) => x.id === li.dataset.id), seen = li.querySelector('[data-u="verified"]'), stop = li.querySelector('[data-u="blocked"]'), max = li.querySelector('[data-u="khata_limit"]'), link = li.querySelector('[data-u="khata_link"]');
    const next = { khata_link: link.value.trim(), khata_limit: max.validity.badInput ? -1 : max.value === "" ? null : Number(max.value), verified: seen.checked ? 1 : 0, blocked: stop.checked ? 1 : 0 };
    if (await run(() => api("PUT", "/admin/customers/" + u.id, next), `${u.name} ${next.blocked !== u.blocked ? (next.blocked ? "is blocked" : "can order again") : "saved"}`)) Object.assign(u, next); else { seen.checked = !!u.verified; stop.checked = !!u.blocked; link.value = u.khata_link; max.value = u.khata_limit ?? ""; }
  };

  // ---- orders ----
  const waTo = (phone, words) => `https://wa.me/91${phone}?text=${encodeURIComponent(words).replace(/'/g, "%27")}`;
  const lackList = (o) => o.lacks.map((l) => `${l.qty} x ${l.name}${l.size ? ` ${l.size}` : ""}`).join(", ");
  let lacking = 0; // the number of the order in which the owner is choosing what isn't there
  const gone = new Set(); // what ran out since admin was opened, to point it out in the other orders that have it
  const itemRow = (o, i) => `<li><span>${esc(i.name)} <span class="size">${esc(i.size)} × ${i.qty}</span>${o.status === "new" && gone.has(i.id) && !o.lacks.some((l) => l.id === i.id) ? ` <b class="low">Out of stock now</b>` : ""}</span><b>${rupees(i.price * i.qty)}</b>
    ${lacking === o.no && o.status === "new" ? `<div class="a-lack" data-id="${esc(i.id)}">${i.qty > 1 ? `<label>I have <select aria-label="How many ${esc(i.name)} you have">${Array.from({ length: i.qty }, (_, n) => `<option value="${n}">${n || "none"}</option>`).join("")}</select></label>` : ""}<button type="button" class="btn danger" data-a="lack" aria-label="${esc(i.name)} is not available">Not available</button></div>` : ""}</li>`;
  const updateText = (o) => {
    const money = rupees(o.total), what = { new: o.lacks.length ? `sorry, this is not available for your order ${o.no}: ${lackList(o)}. We have taken it out. Your new total is ${money}.` : `we have received your ${o.edited ? "changed " : ""}order ${o.no} for ${money}.`, done: `we have received ${money} for order ${o.no}. Thank you for shopping with us!`, cancelled: `your order ${o.no} has been cancelled.` }[o.status];
    const ask = o.pay === "upi" && o.status === "new" && data.shop.upi ? ` Please pay ${money} by UPI to ${data.shop.upi} and send the screenshot here.` : "";
    return `Hello ${o.name}, ${what}${ask}\n- Ganpati Mart`;
  };
  const PAID = { ...STATUS, new: "Not paid" };
  const orderRow = (o) => `<li class="order" data-no="${o.no}"><div class="order-top"><h2>Order ${o.no}</h2><span class="status ${o.status}">${PAID[o.status]}</span></div>
    <p>${esc(o.name)}${o.phone ? `, <a href="tel:+91${o.phone}">${o.phone}</a>${o.verified ? ` <span class="ok">Number checked</span>` : ""}${o.blocked ? ` <span class="low">Blocked</span>` : ""}` : ""}</p><p class="sub">${when(o.created)}</p>
    ${o.phone && !o.verified && o.status === "new" ? `<div class="notice"><p><b>Check the number before packing.</b> Open the chat. If this order is there, the number is really theirs. If the chat is empty, the number is wrong or fake.</p><div class="a-jobs"><a class="btn" href="https://wa.me/91${o.phone}" target="_blank" rel="noopener">Open chat</a><button type="button" class="btn main" data-a="verify">Number matches</button></div></div>` : ""}
    ${o.edited ? `<p class="notice"><b>Changed by the customer</b> on ${when(o.edited)}. Use this list, not the first WhatsApp message.</p>` : ""}${Date.now() < o.until ? `<p class="notice">The customer can change this until ${clock(o.until)}. Pack it after that.</p>` : ""}
    <ul>${o.items.map((i) => itemRow(o, i)).join("")}</ul>
    ${o.lacks.length ? `<p class="notice"><b>Not available:</b> ${esc(lackList(o))}. The total is already lower.${o.phone && o.status === "new" ? " Tell the customer with the button below." : ""}</p>` : ""}${o.note ? `<p class="notice">${esc(o.note)}</p>` : ""}${feeLine(o.fee)}<p class="total"><span>Total</span><b>${rupees(o.total)}</b></p>${howLines(o)}
    ${o.pay === "upi" && o.status === "cancelled" ? `<p class="notice">If they already paid by UPI, return ${rupees(o.total)}.</p>` : ""}
    ${o.status === "cancelled" ? "" : `<label class="a-tick paid"><input type="checkbox" data-o="done" ${o.status === "done" ? "checked" : ""}>Paid</label>`}
    ${o.phone || o.status === "new" ? `<div class="a-jobs">${o.phone ? `<a class="btn${o.lacks.length && o.status === "new" ? " main" : ""}" href="${waTo(o.phone, updateText(o))}" target="_blank" rel="noopener">${o.lacks.length && o.status === "new" ? "Tell the customer" : "Send update"}</a>` : ""}${/^https:/.test(o.khata_link) ? `<a class="btn" href="${esc(o.khata_link)}" target="_blank" rel="noopener">Open Khatabook</a>` : ""}${o.status === "new" && o.items.length ? `<button type="button" class="btn" data-a="lacking" aria-expanded="${lacking === o.no}">${lacking === o.no ? "Close" : "Item not available"}</button>` : ""}${o.status === "new" ? `<button type="button" class="btn danger" data-a="cancel-order">Cancel order</button>` : ""}</div>` : ""}</li>`;
  const wishesOff = () => new Set((data.shop.wishes_off || "").split(",").filter(Boolean));
  // The festival calendar: one month at a time. cal holds the month, the chosen festival, and whether its new day is being picked.
  let cal = null;
  const monthAt = (day) => { const d = new Date(day * 864e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; };
  const inMonth = () => WISHES.year(cal.y, data.shop.wishes_dates).filter((w) => monthAt(w.day).m === cal.m);
  const shortDay = (day) => WISHES.when(day).replace(/ \d{4}$/, "");
  const wishDays = () => {
    const off = wishesOff(), none = off.has("*"), box = (id, name, on) => `<label class="a-front"><input type="checkbox" role="switch" data-f="wish" data-id="${id}" ${on ? "checked" : ""}>${name}</label>`;
    const top = box("*", "<b>Wish people on festivals</b>", !none);
    if (none) return top;
    if (!cal) { const next = WISHES.all(undefined, data.shop.wishes_dates).filter((w) => w.day !== undefined).sort((a, b) => a.day - b.day)[0]; cal = { ...monthAt(next.day), id: next.id, move: false }; }
    const first = Date.UTC(cal.y, cal.m, 1) / 864e5, days = new Date(Date.UTC(cal.y, cal.m + 1, 0)).getUTCDate(), year = WISHES.year(cal.y, data.shop.wishes_dates), w = year.find((x) => x.id === cal.id);
    const start = cal.move ? cal.y : monthAt(dayNo()).y, end = cal.move ? cal.y : WISHES.LAST;
    const cell = (day) => {
      const here = year.filter((x) => x.day === day), around = year.filter((x) => !off.has(x.id) && day >= x.from && day <= x.to), hit = here.find((x) => x.id === cal.id) || here[0] || around[0], n = new Date(day * 864e5).getUTCDate();
      const look = `class="${around.length ? "lit" : ""}${here.length && here.every((x) => off.has(x.id)) ? " off" : ""}" ${day === dayNo() ? `aria-current="date"` : ""}`, inside = `${n}${here.length ? WISHES.icon(hit.id) : ""}`;
      return cal.move || hit ? `<button type="button" ${look} data-a="w-day" data-v="${day}" ${cal.move ? "" : `data-id="${hit.id}" aria-pressed="${hit.id === cal.id}"`} aria-label="${shortDay(day)}${here.length ? ", " + here.map((x) => x.name).join(", ") : ""}">${inside}</button>` : `<span ${look}>${inside}</span>`;
    };
    const same = w ? year.filter((x) => x.day === w.day) : []; // two festivals on one day get a button each
    const shown = w && (w.from === w.to ? WISHES.when(w.day) : `${WISHES.when(w.day)}, shown ${monthAt(w.from).m === monthAt(w.to).m ? shortDay(w.from).split(" ")[0] : shortDay(w.from)} to ${shortDay(w.to)}`);
    return `${top}<div class="w-cal"><div class="w-head"><button type="button" class="btn" data-a="w-go" data-v="-1" aria-label="Month before" ${cal.y <= start && !cal.m ? "disabled" : ""}>‹</button><b>${new Date(first * 864e5).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}</b><button type="button" class="btn" data-a="w-go" data-v="1" aria-label="Next month" ${cal.y >= end && cal.m === 11 ? "disabled" : ""}>›</button></div>
      <div class="w-grid">${["S", "M", "T", "W", "T", "F", "S"].map((x) => `<i aria-hidden="true">${x}</i>`).join("")}${"<i></i>".repeat((first + 4) % 7)}${[...Array(days).keys()].map((i) => cell(first + i)).join("")}</div>
      ${cal.move ? `<div class="w-one w-do"><b>Tap the new day for ${w.name}</b><button type="button" class="btn" data-a="w-stay">Cancel</button></div>`
      : `${same.length > 1 ? `<div class="w-names">${same.map((x) => `<button type="button" class="chip" data-a="w-name" data-v="${x.id}" aria-pressed="${x.id === cal.id}">${x.name}</button>`).join("")}</div>` : ""}
      ${w ? `<div class="w-one"><p><b>${w.name}</b><br><span class="sub">${shown}${w.day === w.own ? "" : `. Moved from ${shortDay(w.own)}.`}</span></p><div class="w-do">${box(w.id, "Show", !off.has(w.id))}<button type="button" class="btn" data-a="w-move">Change date</button><button type="button" class="btn" data-a="wish" data-v="${w.id}">See it</button>${w.day === w.own ? "" : `<button type="button" class="btn" data-a="w-back">Back to ${shortDay(w.own)}</button>`}</div></div>` : `<p class="sub">No festivals this month.</p>`}`}</div>`;
  };
  const drawWishes = (focus) => { $("w-days").innerHTML = wishDays(); $("w-days").querySelector(focus)?.focus(); };
  const saveWishes = async (change, done) => {
    const r = await run(() => api("PUT", "/admin/wishes", change), done);
    if (r) { data.shop.wishes_off = r.off ?? data.shop.wishes_off; data.shop.wishes_dates = r.dates ?? data.shop.wishes_dates; }
    return r;
  };
  // Keeps the chosen festival's date for this year only. Dates of past years are dropped.
  const moveWish = async (day) => {
    const w = WISHES.year(cal.y).find((x) => x.id === cal.id), now = monthAt(dayNo()).y;
    const rest = (data.shop.wishes_dates || "").split(",").filter((x) => x && !x.startsWith(`${w.id}:${cal.y}-`) && Number(x.split(":")[1].slice(0, 4)) >= now);
    if (!await saveWishes({ dates: day === w.own ? rest : [...rest, `${w.id}:${iso(day)}`] }, `${w.name} is on ${WISHES.when(day)}`)) return;
    cal = { ...monthAt(day), id: w.id, move: false };
    drawWishes("[data-a=w-move]");
  };
  const openBar = () => data.shop.closed ? `<div class="a-bar shut"><span class="dot"></span><b>Shop is closed. No new orders.</b><button type="button" class="btn main" data-a="open">Open the shop</button></div>`
    : data.resting ? `<div class="a-bar shut"><span class="dot"></span><b>Closed for now. Opens by itself at ${data.times.from}.</b><span class="sub">Change the times in Shop details.</span></div>`
    : `<div class="a-bar"><span class="dot"></span><b>Shop is open${data.times ? ` until ${data.times.to}` : ""}</b><input id="a-closed" maxlength="120" placeholder="Message, like: Opens at 7 am" aria-label="Message to show while closed"><button type="button" class="btn" data-a="shut">Close the shop</button></div>`;
  const select = (id, label, any, options, now) => `<select id="${id}" aria-label="${label}"><option value="">${any}</option>${Object.entries(options).map(([k, v]) => `<option value="${k}" ${k === now ? "selected" : ""}>${v}</option>`).join("")}</select>`;
  const dateBox = (k, label) => `<label>${label}<input type="date" id="o-${k}" value="${look[k]}" max="${iso(dayNo())}"></label>`;
  const filtered = () => !!(look.period !== "today" || look.time || look.show || seek.trim());
  const more = () => orders.length > 0 && orders.length % 50 === 0;
  const drawFilters = () => { $("o-filters").innerHTML = `${select("o-period", "Day", "Any day", PERIODS, look.period)}${look.period === "dates" ? dateBox("from", "From") + dateBox("to", "To") : ""}${select("o-time", "Order time", "Any time", TIMES, look.time)}${select("o-show", "Paid or not", "Paid and not paid", PAIDS, look.show)}`;
    view.querySelectorAll('[data-a="day"]').forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === look.period)); };
  const drawSound = () => { $("a-sound").innerHTML = `<button type="button" class="btn" data-a="sound">${soundOn() ? "Turn sound off" : "Turn on new order sound"}</button><span class="sub">${soundOn() ? "Rings for new orders while this page stays open." : "Off. Tap to hear a ring for each new order."}</span>`; };
  // Draws the page once, then only the parts that change, so typing and choosing are never interrupted.
  const drawOrders = () => {
    if (!$("o-list")) {
      body(`<div id="o-top"></div><div class="a-bar" id="a-alerts"></div><details class="a-more"><summary>Sound and order settings</summary><div class="a-bar" id="a-alerts-on"></div><div class="a-bar" id="a-sound"></div>
        <div class="a-bar"><label class="a-tick"><input type="checkbox" id="a-edits" ${data.shop.edit_on ? "checked" : ""}>Customers can change an order for</label><input id="a-minutes" type="number" min="1" max="1440" step="1" inputmode="numeric" value="${data.shop.edit_minutes}" aria-label="Minutes"><span>minutes after placing it</span></div></details>
        <dl class="stats" id="o-stats"></dl>
        <div class="a-tabs" role="group" aria-label="Which orders">${[["today", "Today"], ["yesterday", "Yesterday"], ["", "All days"]].map(([k, v]) => `<button type="button" data-a="day" data-v="${k}">${v}</button>`).join("")}<input id="o-find" type="search" value="${esc(seek)}" enterkeyhint="search" placeholder="Number, name or phone, then Enter" aria-label="Find an order"></div>
        <div class="o-filters" id="o-filters"></div><div id="o-list"></div>`);
      drawFilters(); drawSound(); drawAlerts();
    }
    const due = (orders.length || filtered()) && Date.now() / 1000 - data.backupAt > 30 * 86400;
    if (document.activeElement?.id !== "a-closed") $("o-top").innerHTML = `${due ? `<div class="notice a-refill"><p><b>${backupLast()}</b> Save one each month, so you never lose your orders and customers.</p><button type="button" class="btn" data-a="backup">Download backup</button></div>` : ""}${openBar()}`;
    $("o-stats").innerHTML = [["Sales today", rupees(sold.sales)], ["Orders today", sold.n], ["Paid today", rupees(sold.paid)], ["In udhaar today", rupees(sold.sales - sold.paid)]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    $("o-list").innerHTML = `${filtered() ? `<div class="a-bar"><b role="status">${found.n ? `${found.n} ${found.n === 1 ? "order" : "orders"}${found.cancelled ? ` (${found.cancelled} cancelled)` : ""}, ${rupees(found.total)}` : "No order matches."}</b><button type="button" class="btn" data-a="unfilter">Clear filters</button></div>` : orders.length ? "" : `<p class="sub">No orders today yet. For older ones, tap Yesterday or All days.</p>`}<ul class="orders">${orders.map(orderRow).join("")}</ul>
      ${more() ? `<button type="button" class="btn" data-a="older">Show older orders</button>` : ""}`;
    drawOpen();
  };
  const timed = (list) => list.map((o) => ({ ...o, until: Date.now() + o.editFor * 1000 }));
  const listing = () => {
    const [from, to] = look.period ? span(look) : [];
    return `/admin/orders?show=${look.show}&q=${encodeURIComponent(seek.trim())}&time=${look.time}${from < to ? `&from=${from}&to=${to}` : ""}`;
  };
  const refreshOrders = async () => {
    const want = listing(), r = await run(() => api("GET", want));
    if (r && tab === "orders" && want === listing() && $("a-body")) { orders = timed(r.orders); ({ found, today: sold } = r); data.resting = r.resting; drawOrders(); }
  };
  // New and changed orders are noticed by check() above. This only keeps the times and the open sign right.
  setInterval(() => {
    if (data && tab === "orders" && location.hash === "#admin" && !document.hidden && orders.length <= 50 && !filtered() && !busy()) refreshOrders();
  }, 300000);

  // ---- products ----
  const shown = () => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return data.products.filter((p) => (!inCategory || p.cat === inCategory) && words.every((w) => `${p.name} ${p.hi}`.toLowerCase().includes(w)) &&
      ({ "": true, check: !p.checked, out: p.stock === 0, wait: waitingFor(p) > 0, low: p.stock !== null && p.stock <= FEW, off: p.price < p.mrp, front: p.front > 0, photo: !p.image })[only]);
  };
  const row = (p) => `<li class="a-row" data-id="${p.id}"><input type="checkbox" data-f="pick" ${picked.has(p.id) ? "checked" : ""} aria-label="Select ${esc(p.name)}"><span class="thumb">${productArt(p)}</span>
    <div class="what"><h2>${esc(p.name)}</h2><p>${esc(p.size)}${p.size ? " · " : ""}${esc(cat(p.cat))}${p.checked ? "" : ` · <b class="low">price to check</b>`}${waitingFor(p) ? ` · <b class="waits">${customers(waitingFor(p))} waiting</b>` : ""}</p><label class="a-front"><input type="checkbox" role="switch" data-f="have" ${p.stock === 0 ? "" : "checked"} aria-label="${esc(p.name)} ${esc(p.size)} is in stock">In stock</label>${kin(p)[0] === p ? `<label class="a-front"><input type="checkbox" role="switch" data-f="front" ${p.front ? "checked" : ""} aria-label="Show ${esc(p.name)} at the top of the home page">Show at the top</label>` : ""}</div>
    <label><span>MRP ₹</span><input type="number" data-f="mrp" min="1" step="any" inputmode="decimal" value="${p.mrp}" aria-label="MRP of ${esc(p.name)}"></label>
    <label><span>Discount %</span><input type="number" data-f="off" min="0" max="90" step="any" inputmode="decimal" value="${percent(p)}" aria-label="Discount on ${esc(p.name)}"></label>
    <label><span>Price ₹</span><input type="number" data-f="price" min="1" step="any" inputmode="decimal" value="${p.price}" aria-label="Price of ${esc(p.name)}"></label>
    <label><span>Stock</span><input type="number" data-f="stock" min="0" step="1" inputmode="numeric" value="${p.stock ?? ""}" placeholder="any" aria-label="Stock of ${esc(p.name)}"></label>
    <div class="a-do"><button type="button" class="btn" data-a="edit" aria-label="Edit ${esc(p.name)}">Edit</button>${kin(p)[0] === p ? `<button type="button" class="btn" data-a="similar" aria-label="Add another flavour of ${esc(p.name)}">Add flavour</button>` : ""}</div></li>`;
  const rows = () => {
    if (!$("a-rows")) return;
    const list = shown();
    $("a-rows").innerHTML = list.map(row).join("") || `<li class="sub">Nothing matches.</li>`;
    counted();
  };
  const counted = () => {
    const list = shown();
    $("a-count").textContent = picked.size ? `${picked.size} selected` : "";
    $("a-all").checked = list.length > 0 && list.every((p) => picked.has(p.id));
    view.querySelectorAll('[data-a="bulk"]').forEach((b) => { b.disabled = !picked.size; });
  };
  const queue = new Map(); // one save at a time per product, so quick edits can't overwrite each other
  const changeWish = async (input) => {
    const off = wishesOff(), id = input.dataset.id;
    input.checked ? off.delete(id) : off.add(id);
    if (!await saveWishes({ off: [...off] }, input.checked ? "Turned on" : "Turned off")) { input.checked = !input.checked; return; }
    drawWishes(`[data-id="${id}"][data-f]`);
  };
  const shelf = new Map(); // the count each product had when it was switched off, in case that was a slip
  const saveRow = (p, done = `${p.name} saved`) => {
    const job = (queue.get(p.id) || Promise.resolve()).then(() => run(() => api("PUT", "/admin/products/" + p.id, p), done));
    queue.set(p.id, job);
    return job;
  };
  const changeRow = async (input) => {
    const li = input.closest(".a-row"), p = data.products.find((x) => x.id === li.dataset.id), f = input.dataset.f;
    if (f === "pick") { input.checked ? picked.add(p.id) : picked.delete(p.id); return counted(); }
    if (f === "front") {
      const on = input.checked, r = await run(() => api("PUT", "/admin/front/" + p.id, { on }), `${p.name} ${on ? "is at the top of the home page" : "is off the top"}`);
      if (r) kin(p).forEach((x) => { x.front = r.front; }); else input.checked = !on;
      return;
    }
    const box = (k) => li.querySelector(`[data-f=${k}]`), before = { ...p }, n = Number(input.value);
    if (f === "have") {
      if (!input.checked) shelf.set(p.id, p.stock);
      p.stock = input.checked ? shelf.get(p.id) ?? null : 0;
      box("stock").value = p.stock ?? "";
    } else if (f === "stock") {
      if (input.validity.badInput || (input.value !== "" && !(Number.isInteger(n) && n >= 0))) { input.value = p.stock ?? ""; return message("Stock must be a whole number, or empty.", true); }
      p.stock = input.value === "" ? null : n;
      box("have").checked = p.stock !== 0;
    } else {
      if (f === "off" ? !(n >= 0 && n <= 90) : !(n > 0)) { input.value = f === "off" ? percent(p) : p[f]; return message(f === "off" ? "Discount must be from 0 to 90%." : "Enter an amount above 0.", true); }
      if (f === "price" && n > p.mrp) { input.value = p.price; return message("The price can't be more than the MRP. Change the MRP first.", true); }
      if (f === "mrp") { const off = percent(p); p.mrp = n; p.price = discounted(n, off); }
      if (f === "off") p.price = discounted(p.mrp, n);
      if (f === "price") p.price = n;
      p.checked = 1;
      box("mrp").value = p.mrp; box("price").value = p.price;
      if (f !== "off") box("off").value = percent(p);
      li.querySelector(".low")?.remove();
    }
    // Send the stock only when it was typed here, so a price change can't undo a sale made meanwhile.
    const { stock, ...rest } = p;
    const about = f === "stock" || f === "have", told = before.stock === 0 && p.stock !== 0 && waitingFor(before);
    if (await saveRow(about ? { ...p } : rest, f === "have" ? `${p.name} is ${input.checked ? `in stock again.${told ? ` ${customers(told)} will see it at the top of the store.` : ""}` : "out of stock"}` : undefined)) { if (about) p.stock === 0 ? gone.add(p.id) : gone.delete(p.id); refill(); } else { Object.assign(p, before); if ($("a-rows")) rows(); }
  };

  // ---- pictures: shrunk in the browser first, so uploads are quick and pages stay light ----
  // Draws a picture no larger than max on white, and saves it as WebP (some iPhones can only make JPEG).
  const scaled = (img, max) => {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  };
  const packed = async (c, quality) => {
    const as = (type) => new Promise((ok) => c.toBlob(ok, type, quality)), webp = await as("image/webp");
    return webp?.type === "image/webp" ? webp : await as("image/jpeg");
  };
  const SIZE = 1000; // of a photo; the small copies are SMALL
  const SMALL = 400;
  const opened = async (file, max = SIZE) => {
    const url = URL.createObjectURL(file), img = new Image();
    try {
      img.src = url;
      await img.decode().catch(() => { throw new Error("That file can't be read as a picture. Try a JPG or PNG."); });
      return scaled(img, max);
    } finally { URL.revokeObjectURL(url); }
  };
  // The small copy that the store's pages show.
  const addSmall = async (id, big) => {
    const c = scaled(big, SMALL);
    for (const quality of [0.75, 0.55, 0.35]) {
      const blob = await packed(c, quality), data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
      if (data.length < 40000 || quality < 0.5) return api("PUT", "/admin/thumbs/" + id, { data });
    }
  };
  const upload = async (big) => {
    const { id } = await api("POST", "/admin/image", await packed(big, 0.8));
    await addSmall(id, big).catch(() => {}); // the store uses the photo itself until the next visit to admin makes it
    return id;
  };
  // Once per visit: makes the small copies that are missing, and notes how full the database is.
  let space = 0;
  const catchUp = async () => {
    const { missing, size } = await api("GET", "/admin/thumbs");
    space = size;
    for (const id of missing) await fetch(imgSrc(id)).then((r) => r.blob()).then(opened).then((big) => addSmall(id, big)).catch(() => {});
    if (missing.length) space = (await api("GET", "/admin/thumbs")).size;
  };

  // ---- background removal, by cutout/worker.js in this browser. Its files (about 11 MB) load when the first photo is added. ----
  let cutter = null, resting = 0, onLoad = null, line = Promise.resolve();
  const stopCutter = () => { cutter?.terminate(); cutter = null; };
  // Gives the product cut out, or null if that didn't work. One photo at a time; one that is no longer wanted is skipped.
  const cutOut = (big, wanted, more) => (line = line.then(() => wanted() && new Promise((ok) => {
    clearTimeout(resting);
    let timer = 0;
    const end = (done, stop) => { clearTimeout(timer); if (stop) stopCutter(); else resting = setTimeout(stopCutter, 120000); ok(done); }; // it holds much memory, so not for long
    const patience = () => { clearTimeout(timer); timer = setTimeout(() => end(null, true), 60000); };
    try {
      cutter ||= new Worker("cutout/worker.js");
      cutter.onerror = () => end(null, true);
      cutter.onmessage = ({ data: d }) => { if ("loaded" in d) { patience(); onLoad?.(d.loaded); } else end(d.done, "failed" in d); };
      patience();
      cutter.postMessage({ photo: big.getContext("2d").getImageData(0, 0, big.width, big.height), more });
    } catch { end(null, true); }
  })));
  // The brightness around each spot, counting only the product itself.
  const blurred = (rgb, d, w, h, reach) => {
    let light = new Float32Array(w * h), mass = new Float32Array(w * h);
    for (let i = 0; i < light.length; i++) { mass[i] = d[i * 4 + 3] / 255; light[i] = (0.3 * rgb[i * 4] + 0.59 * rgb[i * 4 + 1] + 0.11 * rgb[i * 4 + 2]) * mass[i]; }
    const along = (from, count, lines, step, jump) => {
      const to = new Float32Array(from.length);
      for (let l = 0; l < lines; l++) { let sum = 0; for (let k = -reach; k < count; k++) { if (k + reach < count) sum += from[l * jump + (k + reach) * step]; if (k - reach - 1 >= 0) sum -= from[l * jump + (k - reach - 1) * step]; if (k >= 0) to[l * jump + k * step] = sum; } }
      return to;
    };
    for (let round = 0; round < 2; round++) [light, mass] = [light, mass].map((a) => along(along(a, w, h, 1, w), h, w, w, 1));
    return light.map((v, i) => v / Math.max(1e-3, mass[i]));
  };
  // What a photo studio would do, gently: true whites, more depth, crisp print, and light that falls from the upper right.
  const develop = (g, w, h, paper) => {
    const photo = g.getImageData(0, 0, w, h), d = photo.data, count = new Uint32Array(256), gain = [1, 1, 1];
    // White paper that looks yellow in the photo tells the colour of the lamp. A blue sheet is just blue.
    if (paper && paper[0] > paper[2] - 12 && Math.max(...paper) > 120 && Math.min(...paper) > Math.max(...paper) * 0.72) { const mean = (paper[0] + paper[1] + paper[2]) / 3; paper.forEach((v, c) => { gain[c] = 1 + (mean / v - 1) * 0.8; }); }
    let n = 0, low = 0, high = 255;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { count[Math.max(d[i], d[i + 1], d[i + 2])]++; n++; }
    for (let seen = 0; low < 60 && (seen += count[low]) < n * 0.01;) low++;
    for (let seen = 0; high > 100 && (seen += count[high]) < n * 0.02;) high--;
    // Plain paper behind the product shows how bright the photo is, so a dark red cup isn't mistaken for a badly lit one.
    if (paper) high = Math.max(high, Math.min(250, Math.max(...paper) * 1.02));
    low *= 0.35;
    const k = Math.min(1.45, 250 / (high - low)), lift = Math.min(1, Math.max(0.78, high / 250)); // dark photos also get lighter middle tones
    const tone = Float32Array.from({ length: 256 }, (_, v) => { const t = Math.min(1, Math.max(0, ((v - low) * k) / 255)) ** lift; return 255 * (t + 0.05 * t * (1 - t) * (2 * t - 1)); });
    const soft = new Float32Array(d.length);
    for (let i = 0; i < d.length; i += 4) {
      const x = (i / 4) % w, y = Math.floor(i / 4 / w), light = 1.05 - 0.1 * (0.65 * (1 - x / w) + 0.35 * (y / h));
      const r = tone[Math.min(255, Math.round(d[i] * gain[0]))], a = tone[Math.min(255, Math.round(d[i + 1] * gain[1]))], b = tone[Math.min(255, Math.round(d[i + 2] * gain[2]))], grey = 0.3 * r + 0.59 * a + 0.11 * b;
      soft[i] = (grey + (r - grey) * 1.02) * light; soft[i + 1] = (grey + (a - grey) * 1.02) * light; soft[i + 2] = (grey + (b - grey) * 1.02) * light;
    }
    // Brings out folds, print and texture: each spot is compared with the wider area around it.
    const area = blurred(soft, d, w, h, Math.round(w / 28));
    for (let i = 0; i < d.length; i += 4) { const more = Math.max(-16, Math.min(16, 0.22 * (0.3 * soft[i] + 0.59 * soft[i + 1] + 0.11 * soft[i + 2] - area[i / 4]))); soft[i] += more; soft[i + 1] += more; soft[i + 2] += more; }
    for (let i = 0; i < d.length; i += 4) {
      const x = (i / 4) % w, inner = x > 0 && x < w - 1 && i >= w * 4 && i < d.length - w * 4 && d[i - 1] > 250 && d[i + 7] > 250 && d[i - w * 4 + 3] > 250 && d[i + w * 4 + 3] > 250;
      for (let c = 0; c < 3; c++) { const p = i + c, v = soft[p]; d[p] = inner ? v + Math.max(-22, Math.min(22, 0.6 * (4 * v - soft[p - 4] - soft[p + 4] - soft[p - w * 4] - soft[p + w * 4]) / 2)) : v; }
    }
    g.putImageData(photo, 0, 0);
  };
  // The product standing upright on a white square, with a soft shadow and the same margin for all.
  // turns: how many quarters the owner turned it, clockwise.
  const onWhite = ({ photo, tilt, box, paper }, turns = 0) => {
    let [x0, y0, x1, y1] = box;
    for (let i = 0; i < turns; i++) [x0, y0, x1, y1] = [-y1, x0, -y0, x1];
    const raw = document.createElement("canvas"), from = document.createElement("canvas"), c = document.createElement("canvas"), k = (SIZE * 0.88) / Math.max(x1 - x0, y1 - y0);
    const w = from.width = Math.ceil((x1 - x0) * k) + 2, h = from.height = Math.ceil((y1 - y0) * k) + 2, x = (SIZE - w) / 2, y = (SIZE - h) / 2 - 6, z = SIZE / 700, f = from.getContext("2d"), g = c.getContext("2d");
    raw.width = photo.width; raw.height = photo.height; raw.getContext("2d").putImageData(photo, 0, 0);
    f.imageSmoothingQuality = "high";
    f.setTransform(k, 0, 0, k, 1 - x0 * k, 1 - y0 * k); f.rotate((turns * Math.PI) / 2 - tilt); f.drawImage(raw, 0, 0);
    develop(f, w, h, paper);
    c.width = c.height = SIZE;
    g.fillStyle = "#fff"; g.fillRect(0, 0, SIZE, SIZE);
    // Shadows are drawn far outside the picture, so only their blur lands inside (Safari has no blur filter). They are the
    // product's foot pressed flat: a dark one where it touches the ground, and a wide soft one that falls to the left.
    const foot = Math.max(1, Math.round(h * 0.05)), room = Math.min(w * 0.42, x * 0.8);
    g.shadowOffsetX = 2000;
    for (const [dark, blur, left, right, tall, down] of [[0.26, 44, room, -w * 0.3, Math.min(w, h) * 0.2, 0.35], [0.3, 26, room * 0.4, -w * 0.1, Math.min(w, h) * 0.1, 0.4], [0.5, 9, 0, 0, 9 * z, 0.5]]) {
      g.shadowColor = `rgba(20,22,28,${dark})`; g.shadowBlur = blur * z;
      g.drawImage(from, 0, h - foot, w, foot, x - 2000 - left, y + h - 2 * z - tall * (1 - down), w + left + right, tall);
    }
    g.shadowColor = "rgba(20,22,28,.13)"; g.shadowBlur = 5 * z; g.drawImage(from, x - 2000, y); // so that a white pack still shows on white
    g.shadowColor = "transparent"; g.shadowOffsetX = 0;
    g.drawImage(from, x, y);
    return c;
  };
  const quarter = (from) => {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = from.height; c.height = from.width;
    g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(from, 0, 0);
    return c;
  };
  // editing.photo is a new photo that isn't uploaded yet: { big, original, cut, found, more, turns, use: "cut" or "original", failed, note }.
  // found holds what the cutter gave: first the normal result, then the one that keeps more. They stay here so that the
  // product can be turned with its light and shadow in the right place.
  const takePhoto = async (file) => {
    const mine = editing, here = () => mine === editing;
    $("e-error").textContent = ""; $("e-save").disabled = true;
    let big;
    try { big = await opened(file, 1600); } catch (x) { if (here()) { $("e-error").textContent = x.message; drawPhoto(); } return; }
    if (!here()) return;
    mine.photo = { big, original: scaled(big, SIZE), cut: null, found: [], more: false, turns: 0, use: "cut", failed: false, note: "" };
    await removeBack();
  };
  const removeBack = async () => {
    const mine = editing, p = mine.photo, k = +p.more, wanted = () => mine === editing && mine.photo === p && k === +p.more;
    p.cut = null; p.note = "Removing the background…";
    drawPhoto();
    const cut = await cutOut(p.big, () => {
      if (wanted()) onLoad = (part) => { p.note = part < 1 ? `Getting ready, only the first time: ${Math.floor(part * 10) * 10}%` : "Removing the background…"; if (wanted()) drawNote(); };
      return wanted();
    }, p.more);
    if (!wanted()) return;
    if (cut) { p.found[k] = cut; p.cut = onWhite(cut, p.turns); } else if (k) { p.more = false; p.cut = onWhite(p.found[0], p.turns); } else { p.use = "original"; p.failed = true; }
    p.note = cut ? "" : k ? "No more could be kept. Use Keep original, or take the photo on a darker cloth or table." : "The background couldn't be removed, so the original photo is used.";
    drawPhoto();
  };
  // Two ways to a photo: the phone's camera, or a picture that is already there. Computers have no use for the first, so it hides there.
  const photoButtons = (c) => `<label class="btn file cam">Take photo<input type="file" accept="image/*" capture="environment" data-c="${c}"></label><label class="btn file">Choose photo<input type="file" accept="image/*" data-c="${c}"></label>`;
  const photoBox = (more = "") => `<div class="e-photo"><div class="pic" id="e-pic"></div><div>${photoButtons("file")}<button type="button" class="btn" id="e-turn" data-a="turn" hidden>Turn photo</button><button type="button" class="btn" id="e-more" data-a="more" hidden></button>${more}</div></div>
      <div class="a-tabs e-use" id="e-use" role="group" aria-label="Which photo to use" hidden><button type="button" data-a="use" data-v="cut">Background removed</button><button type="button" data-a="use" data-v="original">Keep original</button></div><p class="sub" id="e-note" role="status"></p>`;
  const drawNote = () => { if ($("e-note").textContent !== editing.photo.note) $("e-note").textContent = editing.photo.note; };
  const drawPhoto = () => {
    const p = editing.photo, waiting = !!p && p.use === "cut" && !p.cut;
    if (p) { $("e-pic").replaceChildren(p[p.use] || p.original); drawNote(); }
    else { $("e-pic").innerHTML = editing.of ? categoryArt(editing.of, []) : productArt({ ...editing, name: $("e-name").value || "New" }); $("e-note").textContent = ""; }
    $("e-pic").classList.toggle("busy", waiting);
    $("e-use").hidden = !p || p.failed;
    $("e-turn").hidden = !p;
    $("e-more").hidden = !p?.found[0] || p.use !== "cut" || waiting; // for a pack that lost a part, such as a white one on white paper
    $("e-more").textContent = p?.more ? "Undo keep more" : "Part missing? Keep more";
    $("e-use").querySelectorAll("button").forEach((b) => { b.setAttribute("aria-pressed", p?.use === b.dataset.v); });
    $("edit").querySelectorAll("#e-save, #e-again, #e-flavour").forEach((b) => { b.disabled = waiting || !!editing.saving || (!!editing.of && !p); }); // no saving while the photo isn't ready
    const none = view.querySelector('[data-a="nophoto"]');
    if (none) none.hidden = !editing.image && !p;
  };
  // Uploads the new photo in the form, if there is one, and only the version that was chosen. Saving again after an error doesn't upload it twice.
  const sendPhoto = async ({ photo: p, image }) => { if (!p) return image; const c = p[p.use]; return (c.sent ||= await upload(c)); };
  // While saving, the photo can't be changed and Save can't be pressed again.
  const saving = (e, on) => { e.saving = on; view.querySelector(".e-photo").inert = $("e-use").inert = on; drawPhoto(); };
  const openDialog = () => { const d = $("edit"); d.onclose = () => { editing = null; }; drawPhoto(); if (!d.open) d.showModal(); };
  const openCatPhoto = (c, file) => {
    editing = { of: c, image: c.image };
    $("edit").innerHTML = `<form id="cat-photo" novalidate><h2>Photo for ${esc(c.name)}</h2>${photoBox()}
      <p class="error" id="e-error" role="alert"></p><div class="e-end"><button type="button" class="btn" data-a="close">Cancel</button><button class="btn main" id="e-save">Save</button></div></form>`;
    openDialog();
    takePhoto(file);
  };

  // One size in the form. Its picture, name and category are the product's.
  const sizeRow = (s = { size: "", mrp: "", price: "", stock: null }) => {
    const box = (k, label, value, more = `type="number" min="1" step="any" inputmode="decimal"`) => `<label>${label}<input data-s="${k}" ${more} value="${value}"></label>`;
    return `<fieldset class="e-size" data-id="${s.id || ""}" data-stock="${s.stock ?? ""}">${box("size", "Size", esc(s.size), `maxlength="40" placeholder="200 g"`)}${box("stock", "Stock", s.stock ?? "", `type="number" min="0" step="1" inputmode="numeric" placeholder="any"`)}
      ${box("mrp", "MRP ₹", s.mrp)}${box("off", "Discount %", s.mrp ? percent(s) : 0, `type="number" min="0" max="90" step="any" inputmode="decimal"`)}${box("price", "Price ₹", s.price)}<button type="button" class="btn" data-a="size-off">Remove this size</button></fieldset>`;
  };
  const kin = (p) => (p.fam ? data.products.filter((x) => x.fam === p.fam) : [p]);
  // p: the product to change. like: one to copy for a new flavour, where only the name and photo are asked. done: what was just saved.
  const openEdit = (p, like, done = "") => {
    const from = p || like;
    editing = p ? { ...p, gone: [] } : { id: "", gone: [], hi: "", image: "", cat: from?.cat || inCategory || data.categories[0]?.id, name: from?.name || "", art: from?.art || null, like };
    const e = editing, d = $("edit"), list = !from ? [undefined] : p ? kin(p) : kin(like).map(({ size, mrp, price }) => ({ size, mrp, price, stock: null }));
    const rest = `<label for="e-hi">Hindi name</label><input id="e-hi" maxlength="100" value="${esc(e.hi)}">
      <label for="e-cat">Category</label><select id="e-cat">${data.categories.map((c) => `<option value="${c.id}" ${c.id === e.cat ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
      <h3 class="e-part">Sizes and prices</h3><div id="e-sizes">${list.map(sizeRow).join("")}</div><div class="e-more"><button type="button" class="btn" data-a="size-on">+ Add another size</button>${like ? "" : `<button type="button" class="btn" id="e-flavour" data-a="again">+ Add another flavour</button>`}</div>${like ? "" : `<p class="hint">A flavour gets its own name and photo. This product is saved first.</p>`}
      <label class="tick"><input type="checkbox" id="e-milk" ${(p || like)?.milk ? "checked" : ""}> Milk packet (${rupees(+data.shop.fee_milk)} delivery when ordered alone)</label>`;
    d.innerHTML = `<form id="edit-form" novalidate><h2>${p ? "Edit product" : like ? "Add another flavour" : "Add product"}</h2>${done ? `<p class="notice" role="status">${esc(done)} saved. Now change the name and photo for the next one, or tap Close.</p>` : ""}
      ${photoBox(`<button type="button" class="btn" data-a="nophoto">Remove photo</button>`)}
      <label for="e-name">${like ? "New name" : "Name"}</label><input id="e-name" maxlength="100" value="${esc(e.name)}">
      ${like ? `<details class="e-same"><summary>Same as ${esc(like.name)}: ${esc(list.map((s) => `${s.size ? s.size + " " : ""}${rupees(s.price)}`).join(", "))}</summary>${rest}</details>` : rest}
      <p class="error" id="e-error" role="alert"></p><div class="e-end">${p ? `<button type="button" class="btn danger" data-a="delete">${list.length > 1 ? "Delete all sizes" : "Delete"}</button>` : ""}<button type="button" class="btn" data-a="close">${done ? "Close" : "Cancel"}</button>${like ? `<button type="button" class="btn" id="e-again" data-a="again">Save and add another</button>` : ""}<button class="btn main" id="e-save">Save</button></div></form>`;
    openDialog();
    d.scrollTop = 0;
    if (like) { const n = $("e-name"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } // often only the last word changes
  };

  // ---- events ----
  const acts = {
    wish: (b) => { trying = b.dataset.v; location.hash = "store"; },
    "w-go": (b) => {
      const d = new Date(Date.UTC(cal.y, cal.m + Number(b.dataset.v), 1));
      cal = { ...cal, y: d.getUTCFullYear(), m: d.getUTCMonth() };
      if (!cal.move) cal.id = inMonth()[0]?.id || "";
      drawWishes(`[data-a=w-go][data-v="${b.dataset.v}"]`);
    },
    "w-day": (b) => { if (cal.move) return moveWish(Number(b.dataset.v)); cal.id = b.dataset.id; drawWishes(`[data-a=w-day][data-v="${b.dataset.v}"]`); },
    "w-name": (b) => { cal.id = b.dataset.v; drawWishes(`[data-a=w-name][data-v=${cal.id}]`); },
    "w-move": () => { cal.move = true; drawWishes("[data-a=w-stay]"); },
    "w-stay": () => { cal = { ...monthAt(WISHES.year(cal.y, data.shop.wishes_dates).find((x) => x.id === cal.id).day), id: cal.id, move: false }; drawWishes("[data-a=w-move]"); },
    "w-back": () => moveWish(WISHES.year(cal.y).find((x) => x.id === cal.id).own),
    tab: (b) => { tab = b.dataset.v; frame(); view.querySelector(`[data-v=${tab}]`).focus(); },
    logout: async () => { await run(() => api("POST", "/admin/logout", {})); data = null; login(); },
    "more-people": () => findPeople($("p-find").value, people.length),
    refill: () => { find = ""; inCategory = ""; only = "low"; tab = "products"; frame(); },
    day: (b) => { look.period = b.dataset.v; drawFilters(); refreshOrders(); },
    unfilter: () => { look = { ...todays }; seek = $("o-find").value = ""; drawFilters(); refreshOrders(); },
    verify: async (b) => { const no = b.closest("[data-no]").dataset.no; if (await run(() => api("PUT", "/admin/orders/" + no, { verified: true }), "Number checked. You won't be asked again for this customer.")) refreshOrders(); },
    "cancel-order": async (b) => {
      if (!sure(b, "Tap again to cancel")) return;
      const no = +b.closest("[data-no]").dataset.no;
      kept.clear();
      if (await run(async () => { await api("PUT", "/admin/orders/" + no, { status: "cancelled" }); await reload(); }, `Order ${no} cancelled`)) refreshOrders();
    },
    lacking: (b) => { const no = +b.closest("[data-no]").dataset.no; lacking = lacking === no ? 0 : no; drawOrders(); view.querySelector(`[data-no="${no}"] [data-a=lacking]`).focus(); },
    lack: async (b) => {
      const no = +b.closest("[data-no]").dataset.no, box = b.closest("[data-id]"), id = box.dataset.id, o = orders.find((x) => x.no === no), name = o.items.find((i) => i.id === id).name;
      b.disabled = true;
      kept.clear();
      const r = await run(() => api("PUT", "/admin/orders/" + no, { lack: id, have: Number(box.querySelector("select")?.value || 0), total: o.total }));
      if (!r) return refreshOrders();
      Object.assign(o, r); lacking = 0; gone.add(id);
      const p = data.products.find((x) => x.id === id), also = orders.filter((x) => x.no !== no && x.status === "new" && x.items.some((i) => i.id === id) && !x.lacks.some((l) => l.id === id)).map((x) => x.no);
      if (p) p.stock = 0;
      refill(); drawOrders();
      message(`${name} is taken out, and out of stock in the store.${also.length ? ` Also in order ${also.join(", ")}.` : ""}`);
      refreshOrders(); // today's amounts
    },
    alerts: async (b) => {
      b.disabled = true;
      const next = !alertsOn;
      if (await run(next ? alertsStart : alertsStop, next ? "Alerts are on. A first one should appear now." : "Alerts are off on this device")) alertsOn = next;
      drawAlerts();
    },
    backup: async (b) => {
      if (!await making(b, backup, "Backup made. Look in your Downloads.")) return;
      data.backupAt = Math.floor(Date.now() / 1000);
      if (tab === "orders") drawOrders(); else if ($("b-last")) $("b-last").textContent = backupLast();
    },
    open: () => setOpen(true),
    shut: () => setOpen(false),
    sound: async () => {
      if (soundOn()) { await audio.suspend(); awake?.release().catch(() => {}); } else {
        try { audio ||= new AudioContext(); await audio.resume(); } catch { return message("This browser can't play the sound.", true); }
        ring(); stayAwake();
      }
      drawSound();
    },
    till: (b) => { tillLast = !!b.dataset.v; view.querySelectorAll('[data-a="till"]').forEach((x) => x.setAttribute("aria-pressed", x === b)); loadOwing(); },
    hisab: async (b) => {
      const h = await run(() => api("GET", "/admin/khata/" + b.dataset.id));
      if (!h || tab !== "khata") return;
      hisab = h; drawHisab();
      const d = $("edit"); d.onclose = () => { hisab = null; }; d.showModal(); d.scrollTop = 0;
    },
    "hisab-sent": () => { try { localStorage.setItem("ganpati-hisab", JSON.stringify({ ...sent(), [hisab.id]: Math.floor(Date.now() / 1000) })); } catch {} drawOwing(); },
    "hisab-undo": (b) => { if (sure(b, "Tap again")) changeHisab(() => api("PUT", "/admin/khata/" + b.dataset.id, {}), () => "Taken back."); },
    pin: async (b) => {
      const li = b.closest("[data-id]"), u = people.find((x) => x.id === li.dataset.id), out = li.querySelector(".pin");
      if (!sure(b, "Tap again to change PIN")) { out.hidden = false; out.textContent = "Do this only if they messaged you from their own number. Anyone else asking could be trying to see their orders."; return; }
      const x = await run(() => api("POST", "/admin/reset-pin", { phone: u.phone }));
      if (x) { out.hidden = false; out.innerHTML = `New PIN: <b class="big">${x.pin}</b><br>Send it to ${esc(u.name)} on WhatsApp. They can change it under Account.`; }
    },
    older: async () => { const r = await run(() => api("GET", `${listing()}&before=${orders.at(-1).no}`)); if (r) { orders.push(...timed(r.orders)); drawOrders(); if (r.orders.length < 50) view.querySelector('[data-a="older"]')?.remove(); } },
    new: () => openEdit(null),
    edit: (b) => openEdit(data.products.find((p) => p.id === b.closest("[data-id]").dataset.id)),
    similar: (b) => openEdit(null, data.products.find((p) => p.id === b.closest("[data-id]").dataset.id)),
    "size-on": () => { $("e-sizes").insertAdjacentHTML("beforeend", sizeRow()); $("e-sizes").lastElementChild.querySelector("input").focus(); },
    "size-off": (b) => { const row = b.closest(".e-size"); if (row.dataset.id) editing.gone.push(row.dataset.id); row.remove(); $("e-sizes").querySelector("input").focus(); },
    again: () => { editing.again = true; $("edit-form").requestSubmit(); }, // saves this one, then asks for the next flavour
    close: () => $("edit").close(),
    nophoto: () => { editing.image = ""; editing.photo = null; drawPhoto(); },
    turn: () => { const p = editing.photo; p.turns = (p.turns + 1) % 4; p.original = quarter(p.original); if (p.found[+p.more]) p.cut = onWhite(p.found[+p.more], p.turns); drawPhoto(); },
    more: () => { const p = editing.photo, had = p.found[+!p.more]; p.more = !p.more; if (!had) return removeBack(); p.cut = onWhite(had, p.turns); p.note = ""; drawPhoto(); },
    use: (b) => { editing.photo.use = b.dataset.v; drawPhoto(); },
    delete: async (b) => {
      if (!sure(b, "Tap again to delete")) return;
      const { id } = editing, all = kin(editing);
      if (await run(async () => { await api("DELETE", `/admin/products/${id}?all=1`); await reload(); }, "Product deleted")) { all.forEach((p) => picked.delete(p.id)); $("edit").close(); screens.products(); }
    },
    bulk: async (b) => {
      const action = b.dataset.v, value = $("a-off").value;
      if (action === "discount" && value === "") return message("Type a discount percent first.", true);
      if (await run(async () => { await Promise.all(queue.values()); await api("POST", "/admin/bulk", { action, value: Number(value), ids: [...picked] }); await reload(); }, `${things(picked.size)} updated`)) { picked.clear(); screens.products(); }
    },
    "cat-delete": async (b) => { if (sure(b, "Tap again to delete") && await run(async () => { await api("DELETE", "/admin/categories/" + b.closest("[data-id]").dataset.id); await reload(); }, "Category deleted")) screens.categories(); },
    "cat-nophoto": (b) => saveCat(b.closest("[data-id]").dataset.id, { image: "" }),
  };
  const setOpen = async (open) => { const note = open ? "" : $("a-closed").value; if (await run(async () => { await api("PUT", "/admin/open", { open, note }); await reload(); }, open ? "The shop is open" : "The shop is closed")) drawOrders(); };
  // A search looks through every day; clearing it goes back to today.
  const findOrder = (q) => { seek = q; look.period = q.trim() ? "" : "today"; drawFilters(); refreshOrders(); };
  let typing;
  const saveCat = async (id, change) => {
    const c = data.categories.find((x) => x.id === id);
    if (await run(async () => { await api("PUT", "/admin/categories/" + id, { name: c.name, image: c.image, ...change }); await reload(); }, "Category saved") || !("image" in change)) screens.categories();
  };
  const on = (type, fn) => view.addEventListener(type, (e) => { if (location.hash === "#admin") fn(e); });
  on("click", (e) => { const b = e.target.closest("[data-a]"); if (b) acts[b.dataset.a](b); });
  on("input", (e) => {
    const t = e.target;
    if (t.id === "p-find") { clearTimeout(typing); typing = setTimeout(() => findPeople(t.value), 300); }
    if (t.id === "k-find") drawOwing();
    if (t.id === "o-find" && !t.value && seek) findOrder("");
    if (t.id === "a-find") { find = t.value; clearTimeout(typing); typing = setTimeout(rows, 150); }
    if (t.dataset.s) {
      const box = (k) => t.closest(".e-size").querySelector(`[data-s=${k}]`), m = Number(box("mrp").value), n = Number(t.value);
      if (["mrp", "off"].includes(t.dataset.s) && m > 0) box("price").value = discounted(m, Number(box("off").value));
      if (t.dataset.s === "price" && m > 0 && n > 0 && n <= m) box("off").value = percent({ mrp: m, price: n });
    }
  });
  on("change", async (e) => {
    const t = e.target;
    if (t.id === "a-edits" || t.id === "a-minutes") {
      const on = $("a-edits").checked, minutes = Number($("a-minutes").value);
      if (await run(async () => { await api("PUT", "/admin/edits", { on, minutes }); await reload(); }, on ? `Customers can change orders for ${minutes} ${minutes === 1 ? "minute" : "minutes"}` : "Customers can't change orders")) refreshOrders();
      else { $("a-edits").checked = !!data.shop.edit_on; $("a-minutes").value = data.shop.edit_minutes; }
    }
    // Searching old orders reads many rows, so it waits for Enter.
    else if (t.id === "o-find") { if (seek !== t.value) findOrder(t.value); }
    else if (t.closest("#o-filters")) {
      look[t.id.slice(2)] = t.value;
      if (t.id === "o-period") {
        if (t.value === "dates") look.from = look.to = iso(dayNo());
        drawFilters(); $("o-period").focus();
      }
      if (look.period === "dates" && !(look.from <= look.to && look.from)) return message("Choose both dates, the first one before the last.", true);
      refreshOrders();
    }
    else if (t.id === "a-cat") { inCategory = t.value; rows(); }
    else if (t.id === "a-only") { only = t.value; rows(); }
    else if (t.id === "a-all") { shown().forEach((p) => (t.checked ? picked.add(p.id) : picked.delete(p.id))); rows(); }
    else if (t.dataset.f === "wish") changeWish(t);
    else if (t.dataset.f) changeRow(t);
    else if (t.dataset.u) savePerson(t);
    else if (t.dataset.o === "done") {
      const no = +t.closest("[data-no]").dataset.no, status = t.checked ? "done" : "new";
      kept.clear();
      if (await run(() => api("PUT", "/admin/orders/" + no, { status, total: orders.find((x) => x.no === no).total }), t.checked ? `Order ${no} is paid` : `Order ${no} is not paid`)) {
        const r = await run(() => api("GET", "/admin/orders?sum")); // only today's amounts
        if (r) sold = r.today;
        orders.find((x) => x.no === no).status = status;
      } else refreshOrders();
      if (tab === "orders") drawOrders();
    } else if (t.dataset.c === "name") { if (t.value.trim()) saveCat(t.closest("[data-id]").dataset.id, { name: t.value }); else screens.categories(); }
    else if (t.dataset.c === "photo" && t.files[0]) { const file = t.files[0]; openCatPhoto(data.categories.find((c) => c.id === t.closest("[data-id]").dataset.id), file); t.value = ""; }
    else if (t.dataset.c === "file" && t.files[0]) { const file = t.files[0]; takePhoto(file); t.value = ""; } // emptied, so the same photo can be chosen again
  });
  on("submit", async (e) => {
    e.preventDefault();
    const id = e.target.id;
    if (id === "admin-login") {
      try { await api("POST", "/admin/login", { password: $("a-pass").value }); await window.admin(); } catch (x) { showError(x); }
    } else if (id === "k-paid" || id === "k-add") {
      const kind = id.slice(2), amount = $(kind === "add" ? "k-amount" : "k-got").value, entry = { user: hisab.id, key: hisab.key, kind, amount };
      if (kind === "add") { entry.note = $("k-note").value; entry.day = Date.parse($("k-day").value) / 864e5; }
      changeHisab(() => api("POST", "/admin/khata", entry), (h) => (kind === "add" ? "Added." : `${rupees(Number(amount))} received.${h.owes > 0 ? ` ${rupees(h.owes)} is left.` : ""}`));
    } else if (id === "new-cat") {
      if (await run(async () => { await api("POST", "/admin/categories", { name: $("c-name").value }); await reload(); }, "Category added. It shows in the store once it has a product.")) screens.categories();
    } else if (id === "shop-form") {
      if (await run(async () => { await api("PUT", "/admin/shop", Object.fromEntries(new FormData(e.target))); await reload(); }, "Shop details saved")) screens.shop();
    } else if (id === "edit-form") {
      const mine = editing, again = mine.again, p = { id: mine.id, like: mine.like?.id, gone: mine.gone, name: $("e-name").value.trim(), hi: $("e-hi").value, cat: $("e-cat").value };
      if ($("e-milk").checked !== $("e-milk").defaultChecked) p.milk = $("e-milk").checked; // not touched: its name decides
      p.sizes = [...$("e-sizes").children].map((row) => {
        const box = (k) => row.querySelector(`[data-s=${k}]`), s = { id: row.dataset.id, size: box("size").value.trim(), mrp: box("mrp").value, price: box("price").value, stock: box("stock").validity.badInput ? -1 : box("stock").value };
        if (s.id && s.stock === row.dataset.stock) delete s.stock; // not touched, so an order made meanwhile still counts
        return s;
      });
      mine.again = false;
      if (mine.like && p.name.toLowerCase() === mine.like.name.toLowerCase()) { $("e-error").textContent = "Change the name first, for example to the new flavour."; return $("e-name").focus(); }
      saving(mine, true);
      try {
        p.image = await sendPhoto(mine);
        if (mine !== editing) return; // closed meanwhile
        await Promise.all(p.sizes.map((s) => queue.get(s.id)));
        const { id } = await api("POST", "/admin/products", p);
        await reload();
        if (mine !== editing) return screens.products();
        screens.products();
        if (again) return openEdit(null, data.products.find((x) => x.id === (mine.like?.id || id)) || mine.like, p.name);
        $("edit").close(); message(`${p.name} saved`);
      } catch (x) { if (mine === editing) { $("e-error").textContent = x.message; saving(mine, false); } }
    } else if (id === "cat-photo") {
      const mine = editing;
      saving(mine, true);
      try {
        const image = await sendPhoto(mine);
        if (mine !== editing) return;
        $("edit").close(); saveCat(mine.of.id, { image });
      } catch (x) { if (mine === editing) { $("e-error").textContent = x.message; saving(mine, false); } }
    }
  });
  // Leaving admin: the store should show what was just changed.
  addEventListener("hashchange", (e) => { if (!e.oldURL.endsWith("#admin")) return; leaveReport(); loadShop().then(render).catch(() => {}); });
}
