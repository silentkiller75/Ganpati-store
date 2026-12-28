const $ = (id) => document.getElementById(id);
const KEY = "ganpati-cart-2";
let DB = { shop: {}, categories: [], products: [] }, byId = new Map(), user = null, justPlaced = null, afterLogin = "";

// Every request to our server goes through here. Errors come back as readable messages.
async function api(method, path, body) {
  let res, data;
  try {
    res = await fetch("/api" + path, { method, credentials: "same-origin", headers: { "x-store": "1" }, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) });
    data = await res.json();
  } catch { throw new Error("Can't reach the shop. Check your internet and try again."); }
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: res.status });
  return data;
}

const rupees = (n) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const things = (n) => `${n} ${n === 1 ? "item" : "items"}`;
const when = (t) => new Date(t * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const inCat = (id) => DB.products.filter((p) => p.cat === id);

// cart: product id -> quantity. wanted: out-of-stock products the customer asked for.
let cart = new Map(), wanted = new Set(), note = "";
try {
  const s = JSON.parse(localStorage.getItem(KEY)) || {};
  cart = new Map(s.cart || []); wanted = new Set(s.wanted || []); note = s.note || "";
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ cart: [...cart], wanted: [...wanted], note })); } catch {} };
const emptyCart = () => { cart.clear(); wanted.clear(); note = ""; save(); };
// Drops products that are gone, and lowers quantities to what is left.
function tidyCart() {
  for (const [id, q] of cart) {
    const max = byId.get(id)?.max || 0;
    if (!max) cart.delete(id); else if (q > max) cart.set(id, max);
  }
  for (const id of wanted) if (byId.get(id)?.stock !== "out") wanted.delete(id);
  save();
}
async function loadShop() {
  DB = await api("GET", "/shop");
  byId = new Map(DB.products.map((p) => [p.id, p]));
  tidyCart();
  document.querySelectorAll("[data-shop]").forEach((dd) => {
    const key = dd.dataset.shop, value = DB.shop[key];
    dd.parentElement.hidden = !value;
    dd.innerHTML = key === "phone" ? `<a href="tel:${value.replace(/[^\d+]/g, "")}">${esc(value)}</a>` : esc(value);
  });
  $("visit").hidden = !(DB.shop.address || DB.shop.hours || DB.shop.phone);
  $("sample").hidden = DB.pricesChecked;
}

const count = () => [...cart.values()].reduce((a, b) => a + b, 0);
const total = () => [...cart].reduce((sum, [id, q]) => sum + byId.get(id).price * q, 0);
const saved = () => [...cart].reduce((sum, [id, q]) => sum + (byId.get(id).mrp - byId.get(id).price) * q, 0);

// ---- store ----
const control = (p) => {
  const n = esc(p.name), q = cart.get(p.id);
  if (p.stock === "out") return `<button type="button" class="want" data-act="want" data-p="${p.id}" aria-pressed="${wanted.has(p.id)}" aria-label="I want ${n}">${wanted.has(p.id) ? "Asked for" : "I want this"}</button>`;
  if (!q) return `<button type="button" class="add" data-act="add" data-p="${p.id}" aria-label="Add ${n}">Add +</button>`;
  return `<div class="step"><button type="button" data-act="less" data-p="${p.id}" aria-label="One less ${n}">−</button><b>${q}</b><button type="button" data-act="add" data-p="${p.id}" aria-label="One more ${n}" ${q >= p.max ? "disabled" : ""}>+</button></div>`;
};
const STOCK = { in: ["ok", "Available"], low: ["low", "Only a few left"], out: ["low", "Out of stock"] };
const price = (p) => `${rupees(p.price)}${p.mrp > p.price ? ` <s><span class="sr">MRP </span>${rupees(p.mrp)}</s>` : ""}`;
const card = (p) => `<li class="card${p.stock === "out" ? " out" : ""}">${p.mrp > p.price ? `<span class="off">${rupees(p.mrp - p.price)} off</span>` : ""}<div class="pic">${productArt(p)}</div>
    <h3>${esc(p.name)}</h3><p class="hi" lang="hi">${esc(p.hi)}</p><p class="size">${esc(p.size)}</p>
    <p class="price">${price(p)}</p><p class="${STOCK[p.stock][0]}">${STOCK[p.stock][1]}</p><div class="ctl" data-ctl="${p.id}">${control(p)}</div></li>`;
const grid = (list) => `<ul class="cards">${list.map(card).join("")}</ul>`;
const back = `<a class="back" href="#store"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>All categories</a>`;

const home = () => `<h1>Shop by category</h1><ul class="cats">${DB.categories.filter((c) => inCat(c.id).length).map((c) =>
  `<li><a href="#${c.id}"><span class="tile" style="background:${esc(c.tint)}">${categoryArt(c, inCat(c.id))}</span>${esc(c.name)}</a></li>`).join("")}</ul>`;
const category = (c) => `${back}<h1>${esc(c.name)}</h1><p class="sub">${things(inCat(c.id).length)}</p>${grid(inCat(c.id))}`;
const results = (q) => {
  const words = q.toLowerCase().split(/\s+/), catName = Object.fromEntries(DB.categories.map((c) => [c.id, c.name]));
  const found = DB.products.filter((p) => {
    const hay = `${p.name} ${p.hi} ${catName[p.cat]} ${p.art?.[3] || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return `<h1>Results for “${esc(q)}”</h1><p class="sub">${found.length ? things(found.length) : "Nothing matches. Try another word, or write what you need in the cart note."}</p>${grid(found)}`;
};

// ---- cart and orders ----
const deliveryLine = () => (DB.shop.delivery ? `<p class="delivery">${esc(DB.shop.delivery)}</p>` : "");
const fullNote = () => [wanted.size ? "Please get when in stock: " + [...wanted].map((id) => byId.get(id).name).join(", ") : "", note.trim()].filter(Boolean).join(". ").slice(0, 500);
const waLink = (o) => {
  const lines = [o.no ? `Hello Ganpati Store, this is order ${o.no}` + (user ? ` from ${user.name} (${user.phone})` : "") + ":" : "Hello Ganpati Store, my order:",
    ...o.items.map((i) => `- ${i.name}${i.size ? ` (${i.size})` : ""} x ${i.qty}: ${rupees(i.price * i.qty)}`),
    ...(o.items.length ? [`Total: ${rupees(o.total)}`] : []), ...(DB.shop.delivery ? [DB.shop.delivery] : []), ...(o.note ? ["Note: " + o.note] : [])];
  return `https://wa.me/${DB.shop.whatsapp}?text=${encodeURIComponent(lines.join("\n")).replace(/'/g, "%27")}`;
};
const cartOrder = () => ({ items: [...cart].map(([id, qty]) => ({ ...byId.get(id), qty })), total: total(), note: fullNote() });
const pickChat = () => (DB.shop.whatsapp ? "" : " WhatsApp will ask you to pick the shop's chat.");
const cartPage = () => {
  if (!cart.size && !wanted.size) return `<h1>Your cart</h1><div class="empty"><p>Your cart is empty.</p><a class="go" href="#store">Browse the store</a></div>`;
  return `<h1>Your cart</h1><div class="cart"><ul class="lines">${[...cart.keys(), ...wanted].map((id) => {
    const p = byId.get(id), q = cart.get(id);
    return `<li><div class="thumb">${productArt(p)}</div><div class="what"><h2>${esc(p.name)}</h2><p>${esc(p.size)}${p.size ? ", " : ""}${q ? rupees(p.price) + " each" : "out of stock"}</p></div>
      <div class="ctl">${control(p)}</div><b class="sum">${q ? rupees(p.price * q) : ""}</b></li>`;
  }).join("")}</ul>
  <aside class="bill"><p class="total"><span>Total</span><b>${rupees(total())}</b></p>${deliveryLine()}${saved() > 0 ? `<p class="ok">You save ${rupees(saved())}</p>` : ""}
    <label for="note">Anything else?</label><textarea id="note" rows="3" maxlength="300" placeholder="A brand, a size, something not listed">${esc(note)}</textarea>
    ${user ? `<button type="button" class="go" data-act="place">Place order</button><p class="error" id="error" role="alert"></p><p class="hint">Next, you send it to the shop on WhatsApp.</p>`
      : `<button type="button" class="go" data-act="login">Log in to order</button><p class="hint">Your orders are saved to your account.</p>
         <p class="links"><a id="guest" href="${waLink(cartOrder())}" target="_blank" rel="noopener">Order on WhatsApp without an account</a></p>`}
    <p class="links"><button type="button" data-act="clear">Empty cart</button></p></aside></div>`;
};
const STATUS = { new: "Placed", packed: "Packed", done: "Completed", cancelled: "Cancelled" };
const orderCard = (o) => `<li class="order"><div class="order-top"><h2>Order ${o.no}</h2><span class="status ${o.status}">${STATUS[o.status]}</span></div><p class="sub">${when(o.created)}</p>
  <ul>${o.items.map((i) => `<li><span>${esc(i.name)} <span class="size">${esc(i.size)} × ${i.qty}</span></span><b>${rupees(i.price * i.qty)}</b></li>`).join("")}</ul>
  ${o.note ? `<p class="size">${esc(o.note)}</p>` : ""}<p class="total"><span>Total</span><b>${rupees(o.total)}</b></p>${deliveryLine()}
  ${o.status === "cancelled" ? "" : `<p class="links"><a href="${waLink(o)}" target="_blank" rel="noopener">Send on WhatsApp</a>${o.status === "new" ? `<button type="button" data-act="cancel" data-no="${o.no}">Cancel order</button>` : ""}</p>`}</li>`;
const placedPage = (o) => `<div class="done"><h1>Order ${o.no} is saved</h1><p>Send it to the shop on WhatsApp so they start on it.${pickChat()}</p>
  <a class="go" href="${waLink(o)}" target="_blank" rel="noopener">Send on WhatsApp</a></div>`;
async function ordersPage() {
  if (!user) return needLogin("orders");
  const { orders } = await api("GET", "/orders");
  const top = justPlaced ? placedPage(justPlaced) : "";
  return `${top}<h1>Your orders</h1>${orders.length ? `<ul class="orders">${orders.map(orderCard).join("")}</ul>` : `<div class="empty"><p>No orders yet.</p><a class="go" href="#store">Browse the store</a></div>`}`;
}

// ---- account ----
let mode = "signup";
const needLogin = (next) => { afterLogin = next; return loginPage(); };
const loginPage = () => `<form class="panel" id="login"><h1>${mode === "signup" ? "Create your account" : "Log in"}</h1>
  <div class="tabs"><button type="button" data-act="mode" data-mode="signup" aria-pressed="${mode === "signup"}">I'm new</button><button type="button" data-act="mode" data-mode="login" aria-pressed="${mode === "login"}">I have an account</button></div>
  ${mode === "signup" ? `<label for="f-name">Name</label><input id="f-name" name="name" autocomplete="name" maxlength="60" required>` : ""}
  <label for="f-phone">Mobile number</label><input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="10 digits" required>
  <label for="f-pin">6-digit PIN</label><input id="f-pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="${mode === "signup" ? "new-password" : "current-password"}" required>
  <p class="hint">${mode === "signup" ? "Choose a PIN only you know. It keeps your orders private." : "Forgot your PIN? Message the shop on WhatsApp from this number and ask for a new one."}</p>
  <p class="error" id="error" role="alert"></p><button class="go">${mode === "signup" ? "Create account" : "Log in"}</button></form>`;
const accountPage = () => !user ? loginPage() : `<div class="panel"><h1>${esc(user.name)}</h1><p class="sub">+91 ${user.phone}</p>
  <p class="links"><a href="#orders">Your orders</a><button type="button" data-act="logout">Log out</button></p></div>
  <form class="panel" id="pin"><h2>Change PIN</h2><label for="p-old">Current PIN</label><input id="p-old" name="old" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="current-password" required>
  <label for="p-new">New PIN</label><input id="p-new" name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="new-password" required>
  <p class="error" id="error" role="alert"></p><button class="go">Change PIN</button></form>
  <div class="panel"><h2>Delete account</h2><p>This removes your name and number, including from past orders.</p><p class="links"><button type="button" class="danger" data-act="delete">Delete my account</button></p></div>`;
const showUser = () => { $("who").textContent = user ? "Account" : "Log in"; };

// ---- showing pages ----
let turn = 0;
async function render() {
  const mine = ++turn, page = location.hash.slice(1), q = $("search").value.trim();
  document.body.classList.toggle("is-admin", page === "admin");
  if (page === "admin") return openAdmin();
  const c = DB.categories.find((x) => x.id === page);
  const nav = q ? "store" : ["cart", "orders", "account"].includes(page) ? page : "store";
  let html;
  try {
    html = q ? results(q) : page === "cart" ? cartPage() : page === "orders" ? await ordersPage() : page === "account" ? accountPage() : c ? category(c) : home();
  } catch (e) {
    if (e.status === 401) { user = null; showUser(); html = needLogin("orders"); } else html = `<div class="empty"><p>${esc(e.message)}</p><button type="button" class="go" data-act="retry">Try again</button></div>`;
  }
  if (mine !== turn) return; // the visitor has already moved on
  $("view").innerHTML = html;
  document.title = `${q ? "Search" : { cart: "Your cart", orders: "Your orders", account: "Account" }[page] || c?.name || "Shop groceries"} | Ganpati Store`;
  document.querySelectorAll("[data-nav]").forEach((a) => a.dataset.nav === nav ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  badge();
}
function badge() {
  const n = count();
  $("badge").hidden = !n;
  $("badge").textContent = n;
}
function openAdmin() {
  document.title = "Admin | Ganpati Store";
  if (window.admin) return window.admin();
  const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "admin.css" });
  const js = Object.assign(document.createElement("script"), { src: "admin.js", onload: () => window.admin() });
  document.head.append(css, js);
}
const showError = (e) => { if ($("error")) $("error").textContent = e.message; };
const goTo = (hash) => { if (location.hash === "#" + hash) return go(); location.hash = hash; };
// Buttons that can't be undone ask once more by changing their own words.
const sure = (b, words) => {
  if (b.dataset.sure) return true;
  const old = b.textContent;
  b.dataset.sure = "1"; b.textContent = words;
  setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = old; } }, 4000);
  return false;
};

const actions = {
  retry: () => location.reload(),
  login: () => { afterLogin = "cart"; goTo("account"); },
  mode: (b) => { mode = b.dataset.mode; const phone = $("f-phone").value; $("view").innerHTML = loginPage(); $("f-phone").value = phone; $("view").querySelector(`[data-mode=${mode}]`).focus(); },
  clear: (b) => { if (sure(b, "Tap again to empty")) { emptyCart(); render(); $("view").focus(); } },
  async place(b) {
    b.disabled = true;
    try {
      const { order } = await api("POST", "/orders", { items: [...cart].map(([id, qty]) => ({ id, qty })), note: fullNote() });
      justPlaced = order;
      emptyCart(); badge();
      loadShop().catch(() => {});
      goTo("orders");
    } catch (e) {
      if (e.status === 401) { user = null; showUser(); render(); } else { showError(e); b.disabled = false; }
    }
  },
  async cancel(b) {
    if (!sure(b, "Tap again to cancel")) return;
    try { await api("POST", `/orders/${b.dataset.no}/cancel`, {}); if (justPlaced?.no === +b.dataset.no) justPlaced = null; } catch (e) { b.textContent = e.message; return; }
    render();
  },
  async logout() { await api("POST", "/logout", {}); signedOut(); },
  async delete(b) { if (sure(b, "Tap again to delete for good")) { await api("DELETE", "/me"); signedOut(); } },
};
function signedOut() { user = null; justPlaced = null; mode = "login"; emptyCart(); showUser(); goTo("store"); }

$("view").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || document.body.classList.contains("is-admin")) return;
  const { act, p: id } = b.dataset;
  if (actions[act]) { try { await actions[act](b); } catch (err) { b.textContent = err.message; } return; }
  const p = byId.get(id);
  if (act === "want") wanted.has(id) ? wanted.delete(id) : wanted.add(id);
  else {
    const q = Math.min(p.max, (cart.get(id) || 0) + (act === "add" ? 1 : -1));
    q > 0 ? cart.set(id, q) : cart.delete(id);
    $("live").textContent = q > 0 ? `${p.name}: ${q} in cart` : `${p.name} removed`;
  }
  save();
  const slot = b.closest("[data-ctl]");
  if (slot) { slot.innerHTML = control(p); badge(); } else await render();
  // Keep keyboard focus on the same product after its buttons are redrawn.
  const same = [...$("view").querySelectorAll("[data-act]")].filter((x) => x.dataset.p === id && !x.disabled);
  (same.find((x) => x.dataset.act === act) || same[0] || $("view")).focus({ preventScroll: true });
});
$("view").addEventListener("input", (e) => { if (e.target.id === "note") { note = e.target.value; save(); if ($("guest")) $("guest").href = waLink(cartOrder()); } });
$("view").addEventListener("submit", async (e) => {
  if (!["login", "pin"].includes(e.target.id)) return;
  e.preventDefault();
  const form = e.target, data = Object.fromEntries(new FormData(form)), b = form.querySelector(".go");
  b.disabled = true;
  try {
    if (form.id === "pin") {
      await api("POST", "/pin", data);
      form.reset(); $("error").textContent = ""; b.textContent = "PIN changed";
    } else {
      user = (await api("POST", mode === "signup" ? "/signup" : "/login", data)).user;
      mode = "login"; showUser();
      const next = afterLogin || "store";
      afterLogin = "";
      goTo(next);
    }
  } catch (err) {
    showError(err);
    if (err.status === 401 && form.id === "pin") { user = null; showUser(); render(); }
  }
  b.disabled = false;
});
$("search").addEventListener("input", render);
const go = () => { $("search").value = ""; if (location.hash !== "#orders") justPlaced = null; scrollTo(0, 0); return render(); };
addEventListener("hashchange", async () => {
  if (location.hash !== "#account") afterLogin = "";
  await go();
  if (!document.body.classList.contains("is-admin")) $("view").focus({ preventScroll: true });
});
// A link to the page you are already on doesn't fire hashchange, so it clears the search here.
document.addEventListener("click", (e) => { const a = e.target.closest('a[href^="#"]'); if (a && a.hash === (location.hash || "#store")) { e.preventDefault(); go(); } });

(async () => {
  if (window.localServer) await window.localServer;
  try {
    const [me] = await Promise.all([api("GET", "/me"), loadShop()]);
    user = me.user;
    if (user) mode = "login";
    showUser();
    await render();
  } catch (e) {
    if (location.hash === "#admin") return render();
    $("view").innerHTML = `<div class="empty"><p>${esc(e.message)}</p><button type="button" class="go" data-act="retry">Try again</button></div>`;
  }
})();
