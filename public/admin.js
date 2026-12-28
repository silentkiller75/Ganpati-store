// The owner's screens, at #admin. Loaded only when that page is opened.
// The server checks the admin login on every request; nothing here is what keeps others out.
{
  const view = $("view");
  let data = null, tab = "orders", orders = [], picked = new Set(), find = "", inCategory = "", only = "", editing = null, timer;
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
  const reload = async () => { data = await api("GET", "/admin/all"); };

  const login = (error = "") => {
    view.innerHTML = `<form class="panel" id="admin-login"><h1>Shop admin</h1><label for="a-pass">Admin password</label><input id="a-pass" type="password" autocomplete="current-password" required>
      <p class="error" id="error" role="alert">${esc(error)}</p><button class="go">Log in</button><p class="links"><a href="#store">Back to the store</a></p></form>`;
  };
  window.admin = async () => {
    try { await reload(); } catch (e) { return login(e.status === 401 ? "" : e.message); }
    if (location.hash !== "#admin") return;
    frame();
  };

  const TABS = { orders: "Orders", products: "Products", categories: "Categories", shop: "Shop details", customers: "Customer PIN" };
  const frame = () => {
    view.innerHTML = `<div class="a-top"><h1>Shop admin</h1><p class="links"><a href="#store">View store</a><button type="button" data-a="logout">Log out</button></p></div>
      <div class="a-tabs" role="group" aria-label="Sections">${Object.entries(TABS).map(([k, v]) => `<button type="button" data-a="tab" data-v="${k}" aria-pressed="${tab === k}">${v}</button>`).join("")}</div>
      <div id="a-body"></div><p id="toast" role="status"></p><dialog id="edit"></dialog>`;
    screens[tab]();
  };
  const body = (html) => { $("a-body").innerHTML = html; };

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
          <select id="a-only" aria-label="Show">${[["", "All products"], ["check", "Price to check"], ["out", "Out of stock"], ["low", "Few left"], ["off", "On discount"], ["photo", "No photo"]].map(([k, v]) => `<option value="${k}" ${k === only ? "selected" : ""}>${v}</option>`).join("")}</select>
          <button type="button" class="btn main" data-a="new">Add product</button></div>
        <div class="a-bulk"><label><input type="checkbox" id="a-all"> Select all shown</label><span id="a-count"></span>
          <span class="a-off"><input id="a-off" type="number" min="0" max="90" inputmode="decimal" aria-label="Discount percent" placeholder="%"><button type="button" class="btn" data-a="bulk" data-v="discount">Set discount</button></span>
          <button type="button" class="btn" data-a="bulk" data-v="in">In stock</button><button type="button" class="btn" data-a="bulk" data-v="out">Out of stock</button><button type="button" class="btn" data-a="bulk" data-v="checked">Price is right</button></div>
        <div class="a-head" aria-hidden="true"><span></span><span></span><span>Product</span><span>MRP ₹</span><span>Discount %</span><span>Price ₹</span><span>Stock</span><span></span></div>
        <ul class="a-rows" id="a-rows"></ul><p class="hint">Changes in the list save by themselves. Leave stock empty if you don't count it; type 0 when it runs out. Online orders lower the count, counter sales don't.</p>`);
      rows();
    },
    categories() {
      body(`<form class="a-tools" id="new-cat"><input id="c-name" maxlength="60" placeholder="New category name" aria-label="New category name" required><button class="btn main">Add category</button></form>
        <ul class="a-rows">${data.categories.map((c) => `<li class="a-cat" data-id="${c.id}"><span class="thumb">${categoryArt(c, data.products.filter((p) => p.cat === c.id))}</span>
          <input value="${esc(c.name)}" maxlength="60" data-c="name" aria-label="Category name"><span class="size">${things(data.products.filter((p) => p.cat === c.id).length)}</span>
          <label class="btn file">Change photo<input type="file" accept="image/*" data-c="photo"></label>${c.image ? `<button type="button" class="btn" data-a="cat-nophoto">Remove photo</button>` : ""}<button type="button" class="btn danger" data-a="cat-delete">Delete</button></li>`).join("")}</ul>`);
    },
    shop() {
      const s = data.shop, f = (k, l, t, h) => `<label for="s-${k}">${l}</label><input id="s-${k}" name="${k}" value="${esc(s[k])}" type="${t}" maxlength="300">${h ? `<p class="hint">${h}</p>` : ""}`;
      body(`<form class="panel" id="shop-form">${f("whatsapp", "WhatsApp number for orders", "tel", "Orders open a chat with this number.")}${f("phone", "Phone shown to customers", "tel")}${f("address", "Address", "text")}${f("hours", "Opening hours", "text", "For example: 7 am to 10 pm, every day")}${f("delivery", "Delivery line", "text", "Shown after the total on every order. Leave empty to hide it.")}<button class="go">Save</button></form>`);
    },
    customers() {
      body(`<form class="panel" id="pin-form"><h2>Give a customer a new PIN</h2><p>Do this only when they message you <b>from their own number</b> on WhatsApp. Anyone else asking could be trying to see their orders.</p>
        <label for="r-phone">Customer's mobile number</label><input id="r-phone" type="tel" inputmode="tel" required><button class="go">Make a new PIN</button><p id="r-out" role="status"></p></form>`);
    },
  };

  // ---- orders ----
  const orderRow = (o) => `<li class="order" data-no="${o.no}"><div class="order-top"><h2>Order ${o.no}</h2>
    ${o.status === "cancelled" ? `<span class="status cancelled">Cancelled</span>` : `<select data-o="status" aria-label="Status of order ${o.no}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === o.status ? "selected" : ""}>${v}</option>`).join("")}</select>`}</div>
    <p>${esc(o.name)}${o.phone ? `, <a href="tel:+91${o.phone}">${o.phone}</a> · <a href="https://wa.me/91${o.phone}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</p><p class="sub">${when(o.created)}</p>
    <ul>${o.items.map((i) => `<li><span>${esc(i.name)} <span class="size">${esc(i.size)} × ${i.qty}</span></span><b>${rupees(i.price * i.qty)}</b></li>`).join("")}</ul>
    ${o.note ? `<p class="notice">${esc(o.note)}</p>` : ""}<p class="total"><span>Total</span><b>${rupees(o.total)}</b></p>${data.shop.delivery ? `<p class="delivery">${esc(data.shop.delivery)}</p>` : ""}</li>`;
  const drawOrders = (more) => {
    const open = orders.filter((o) => o.status === "new").length;
    body(`<p class="sub">${orders.length ? `${open} waiting to be packed. This list updates every 30 seconds.` : "No orders yet. They appear here as customers place them."}</p><ul class="orders">${orders.map(orderRow).join("")}</ul>
      ${more ? `<button type="button" class="btn" data-a="older">Show older orders</button>` : ""}`);
  };
  const refreshOrders = async () => {
    const r = await run(() => api("GET", "/admin/orders"));
    if (r && tab === "orders" && $("a-body")) { orders = r.orders; drawOrders(orders.length === 50); }
  };
  clearInterval(timer);
  timer = setInterval(() => {
    if (data && tab === "orders" && location.hash === "#admin" && !document.hidden && orders.length <= 50 && !$("a-body")?.contains(document.activeElement)) refreshOrders();
  }, 30000);

  // ---- products ----
  const shown = () => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return data.products.filter((p) => (!inCategory || p.cat === inCategory) && words.every((w) => `${p.name} ${p.hi}`.toLowerCase().includes(w)) &&
      ({ "": true, check: !p.checked, out: p.stock === 0, low: p.stock > 0 && p.stock <= 5, off: p.price < p.mrp, photo: !p.image })[only]);
  };
  const row = (p) => `<li class="a-row" data-id="${p.id}"><input type="checkbox" data-f="pick" ${picked.has(p.id) ? "checked" : ""} aria-label="Select ${esc(p.name)}"><span class="thumb">${productArt(p)}</span>
    <div class="what"><h2>${esc(p.name)}</h2><p>${esc(p.size)}${p.size ? " · " : ""}${esc(cat(p.cat))}${p.checked ? "" : ` · <b class="low">price to check</b>`}</p></div>
    <label><span>MRP ₹</span><input type="number" data-f="mrp" min="1" step="any" inputmode="decimal" value="${p.mrp}" aria-label="MRP of ${esc(p.name)}"></label>
    <label><span>Discount %</span><input type="number" data-f="off" min="0" max="90" step="any" inputmode="decimal" value="${percent(p)}" aria-label="Discount on ${esc(p.name)}"></label>
    <label><span>Price ₹</span><input type="number" data-f="price" min="1" step="any" inputmode="decimal" value="${p.price}" aria-label="Price of ${esc(p.name)}"></label>
    <label><span>Stock</span><input type="number" data-f="stock" min="0" step="1" inputmode="numeric" value="${p.stock ?? ""}" placeholder="any" aria-label="Stock of ${esc(p.name)}"></label>
    <button type="button" class="btn" data-a="edit" aria-label="Edit ${esc(p.name)}">Edit</button></li>`;
  const rows = () => {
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
  const saveRow = (p) => {
    const job = (queue.get(p.id) || Promise.resolve()).then(() => run(() => api("PUT", "/admin/products/" + p.id, p), `${p.name} saved`));
    queue.set(p.id, job);
    return job;
  };
  const changeRow = async (input) => {
    const li = input.closest(".a-row"), p = data.products.find((x) => x.id === li.dataset.id), f = input.dataset.f;
    if (f === "pick") { input.checked ? picked.add(p.id) : picked.delete(p.id); return counted(); }
    const box = (k) => li.querySelector(`[data-f=${k}]`), before = { ...p }, n = Number(input.value);
    if (f === "stock") {
      if (input.validity.badInput || (input.value !== "" && !(Number.isInteger(n) && n >= 0))) { input.value = p.stock ?? ""; return message("Stock must be a whole number, or empty.", true); }
      p.stock = input.value === "" ? null : n;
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
    if (!(await saveRow({ ...p }))) { Object.assign(p, before); if ($("a-rows")) rows(); }
  };

  // ---- pictures: shrunk in the browser first, so uploads are quick and pages stay light ----
  const shrink = async (file) => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => { throw new Error("That file can't be read as a picture. Try a JPG or PNG."); });
      const k = Math.min(1, 700 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.82));
    } finally { URL.revokeObjectURL(url); }
  };
  const upload = async (file) => (await api("POST", "/admin/image", await shrink(file))).id;

  const openEdit = (p) => {
    editing = p ? { ...p } : { id: "", cat: inCategory || data.categories[0]?.id, name: "", hi: "", size: "", mrp: "", price: "", stock: null, image: "", art: null };
    const e = editing, d = $("edit");
    d.innerHTML = `<form id="edit-form" novalidate><h2>${p ? "Edit product" : "Add product"}</h2>
      <div class="e-photo"><div class="pic" id="e-pic"></div><div><label class="btn file">${e.image ? "Change photo" : "Add photo"}<input type="file" accept="image/*" id="e-file"></label><button type="button" class="btn" data-a="nophoto">Remove photo</button></div></div>
      <label for="e-name">Name</label><input id="e-name" maxlength="100" value="${esc(e.name)}">
      <div class="e-two"><div><label for="e-hi">Hindi name</label><input id="e-hi" maxlength="100" value="${esc(e.hi)}"></div><div><label for="e-size">Size</label><input id="e-size" maxlength="40" placeholder="500 g" value="${esc(e.size)}"></div></div>
      <label for="e-cat">Category</label><select id="e-cat">${data.categories.map((c) => `<option value="${c.id}" ${c.id === e.cat ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
      <div class="e-four"><div><label for="e-mrp">MRP ₹</label><input id="e-mrp" type="number" min="1" step="any" inputmode="decimal" value="${e.mrp}"></div><div><label for="e-off">Discount %</label><input id="e-off" type="number" min="0" max="90" step="any" inputmode="decimal" value="${p ? percent(p) : 0}"></div>
      <div><label for="e-price">Price ₹</label><input id="e-price" type="number" min="1" step="any" inputmode="decimal" value="${e.price}"></div><div><label for="e-stock">Stock</label><input id="e-stock" type="number" min="0" step="1" inputmode="numeric" placeholder="any" value="${e.stock ?? ""}"></div></div>
      <p class="error" id="e-error" role="alert"></p><div class="e-end">${p ? `<button type="button" class="btn danger" data-a="delete">Delete</button>` : ""}<button type="button" class="btn" data-a="close">Cancel</button><button class="btn main" id="e-save">Save</button></div></form>`;
    drawPhoto();
    d.showModal();
  };
  const drawPhoto = () => { $("e-pic").innerHTML = productArt({ ...editing, name: $("e-name").value || "New" }); view.querySelector('[data-a="nophoto"]').hidden = !editing.image; };

  // ---- events ----
  const acts = {
    tab: (b) => { tab = b.dataset.v; frame(); view.querySelector(`[data-v=${tab}]`).focus(); },
    logout: async () => { await run(() => api("POST", "/admin/logout", {})); data = null; login(); },
    older: async () => { const r = await run(() => api("GET", "/admin/orders?before=" + orders.at(-1).no)); if (r) { orders.push(...r.orders); drawOrders(r.orders.length === 50); } },
    new: () => openEdit(null),
    edit: (b) => openEdit(data.products.find((p) => p.id === b.closest("[data-id]").dataset.id)),
    close: () => $("edit").close(),
    nophoto: () => { editing.image = ""; drawPhoto(); },
    delete: async (b) => {
      if (!sure(b, "Tap again to delete")) return;
      if (await run(async () => { await api("DELETE", "/admin/products/" + editing.id); await reload(); }, "Product deleted")) { picked.delete(editing.id); $("edit").close(); screens.products(); }
    },
    bulk: async (b) => {
      const action = b.dataset.v, value = $("a-off").value;
      if (action === "discount" && value === "") return message("Type a discount percent first.", true);
      if (await run(async () => { await Promise.all(queue.values()); await api("POST", "/admin/bulk", { action, value: Number(value), ids: [...picked] }); await reload(); }, `${things(picked.size)} updated`)) { picked.clear(); screens.products(); }
    },
    "cat-delete": async (b) => { if (sure(b, "Tap again to delete") && await run(async () => { await api("DELETE", "/admin/categories/" + b.closest("[data-id]").dataset.id); await reload(); }, "Category deleted")) screens.categories(); },
    "cat-nophoto": (b) => saveCat(b.closest("[data-id]").dataset.id, { image: "" }),
  };
  const saveCat = async (id, change) => {
    const c = data.categories.find((x) => x.id === id);
    if (await run(async () => { await api("PUT", "/admin/categories/" + id, { name: c.name, image: c.image, ...change }); await reload(); }, "Category saved") || !("image" in change)) screens.categories();
  };
  const on = (type, fn) => view.addEventListener(type, (e) => { if (location.hash === "#admin") fn(e); });
  on("click", (e) => { const b = e.target.closest("[data-a]"); if (b) acts[b.dataset.a](b); });
  on("input", (e) => {
    const t = e.target;
    if (t.id === "a-find") { find = t.value; rows(); }
    if (t.id === "e-mrp" || t.id === "e-off") { const m = Number($("e-mrp").value); if (m > 0) $("e-price").value = discounted(m, Number($("e-off").value)); }
    if (t.id === "e-price") { const m = Number($("e-mrp").value), n = Number(t.value); if (m > 0 && n > 0 && n <= m) $("e-off").value = percent({ mrp: m, price: n }); }
  });
  on("change", async (e) => {
    const t = e.target;
    if (t.id === "a-cat") { inCategory = t.value; rows(); }
    else if (t.id === "a-only") { only = t.value; rows(); }
    else if (t.id === "a-all") { shown().forEach((p) => (t.checked ? picked.add(p.id) : picked.delete(p.id))); rows(); }
    else if (t.dataset.f) changeRow(t);
    else if (t.dataset.o) {
      const no = t.closest("[data-no]").dataset.no, o = orders.find((x) => x.no === +no);
      if (await run(() => api("PUT", "/admin/orders/" + no, { status: t.value }), `Order ${no}: ${STATUS[t.value].toLowerCase()}`)) o.status = t.value;
      if (tab === "orders") drawOrders(orders.length % 50 === 0 && orders.length > 0);
    } else if (t.dataset.c === "name") { if (t.value.trim()) saveCat(t.closest("[data-id]").dataset.id, { name: t.value }); else screens.categories(); }
    else if (t.dataset.c === "photo" && t.files[0]) { const id = t.closest("[data-id]").dataset.id, image = await run(() => upload(t.files[0])); if (image) saveCat(id, { image }); }
    else if (t.id === "e-file" && t.files[0]) {
      $("e-error").textContent = ""; $("e-save").disabled = true;
      const mine = editing;
      try { mine.image = await upload(t.files[0]); if (mine === editing) drawPhoto(); } catch (x) { $("e-error").textContent = x.message; }
      if ($("e-save")) $("e-save").disabled = false;
    }
  });
  on("submit", async (e) => {
    e.preventDefault();
    const id = e.target.id;
    if (id === "admin-login") {
      try { await api("POST", "/admin/login", { password: $("a-pass").value }); await window.admin(); } catch (x) { showError(x); }
    } else if (id === "new-cat") {
      if (await run(async () => { await api("POST", "/admin/categories", { name: $("c-name").value }); await reload(); }, "Category added. It shows in the store once it has a product.")) screens.categories();
    } else if (id === "shop-form") {
      if (await run(async () => { await api("PUT", "/admin/shop", Object.fromEntries(new FormData(e.target))); await reload(); }, "Shop details saved")) screens.shop();
    } else if (id === "pin-form") {
      const r = await run(() => api("POST", "/admin/reset-pin", { phone: $("r-phone").value }));
      $("r-out").innerHTML = r ? `New PIN for ${esc(r.name)}: <b class="big">${r.pin}</b><br>Send it to them on WhatsApp. They can change it under Account.` : "";
    } else if (id === "edit-form") {
      const p = { ...editing, checked: true, name: $("e-name").value, hi: $("e-hi").value, size: $("e-size").value, cat: $("e-cat").value, mrp: $("e-mrp").value, price: $("e-price").value, stock: $("e-stock").validity.badInput ? -1 : $("e-stock").value };
      $("e-save").disabled = true;
      try {
        await queue.get(p.id);
        await (p.id ? api("PUT", "/admin/products/" + p.id, p) : api("POST", "/admin/products", p));
        await reload();
        $("edit").close(); screens.products(); message(`${p.name} saved`);
      } catch (x) { $("e-error").textContent = x.message; $("e-save").disabled = false; }
    }
  });
  // Leaving admin: the store should show what was just changed.
  addEventListener("hashchange", (e) => { if (e.oldURL.endsWith("#admin")) loadShop().then(render).catch(() => {}); });
}
