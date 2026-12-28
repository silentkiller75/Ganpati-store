const $ = (id) => document.getElementById(id);
const KEY = "ganpati-cart-2";
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let DB = { shop: {}, categories: [], products: [] }, byId = new Map(), user = null, justPlaced = null, afterLogin = "", upi = "", orders = [], cartNews = "", editing = null, moreOrders = false, sent = null;

// Every request to our server goes through here. Errors come back as readable messages.
async function api(method, path, body) {
  let res, data;
  try {
    res = await fetch("/api" + path, { method, credentials: "same-origin", headers: { "x-store": "1" }, signal: AbortSignal.timeout?.(body instanceof Blob ? 60000 : 20000), body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) });
    data = await res.json();
  } catch { throw new Error("Can't reach the shop. Check your internet and try again."); }
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: res.status });
  return data;
}

const rupees = (n) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const things = (n) => `${n} ${n === 1 ? "item" : "items"}`;
const when = (t) => new Date(t * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const inCat = (id) => DB.products.filter((p) => p.cat === id);

// cart: product id -> quantity. wanted: out-of-stock products the customer asked for.
// deliver, address and pay are how this customer wants the order.
let cart = new Map(), wanted = new Set(), note = "", deliver = true, address = "", pay = "cod";
try {
  const s = JSON.parse(localStorage.getItem(KEY)) || {};
  cart = new Map(s.cart || []); wanted = new Set(s.wanted || []); note = s.note || ""; deliver = s.deliver !== false; address = s.address || ""; pay = s.pay || "cod"; editing = s.editing || null;
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ cart: [...cart], wanted: [...wanted], note, deliver, address, pay, editing })); } catch {} };
// editing: the order being changed. The cart shows it meanwhile, and was keeps the customer's own cart.
function stopEdit() {
  const s = editing.was;
  editing = null; cart = new Map(s.cart); wanted = new Set(s.wanted); note = s.note; deliver = s.deliver; address = s.address; pay = s.pay;
  save();
}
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
  // What this order already holds is still theirs to keep.
  for (const [id, q] of editing?.held || []) {
    const p = byId.get(id);
    if (p && p.max < 50) { p.max = Math.min(50, p.max + q); if (p.stock === "out") p.stock = "low"; }
  }
  tidyCart();
  document.querySelectorAll("[data-shop]").forEach((dd) => {
    const key = dd.dataset.shop, value = DB.shop[key];
    dd.parentElement.hidden = !value;
    dd.innerHTML = key === "phone" ? `<a href="tel:${value.replace(/[^\d+]/g, "")}">${esc(value)}</a>` : esc(value);
  });
  $("visit").hidden = !(DB.shop.address || DB.shop.hours || DB.shop.phone);
}

const closedText = () => esc("The shop is closed right now. " + (DB.shop.closed_note || "You can fill your cart and order later."));
// Lines above every page. They are part of the page, so nothing jumps when they appear.
const notices = (page) => (DB.shop.closed ? `<p class="notice shut" id="closed">${closedText()}</p>` : DB.pricesChecked ? "" : `<p class="notice" id="sample">Prices are being updated. The shop will confirm your total.</p>`)
  + (editing && page !== "cart" ? `<p class="notice" id="editing">You are changing order ${editing.no}. <a href="#cart">See it and save</a></p>` : "");
// Grey shapes shown while a page loads.
const skeleton = (page) => `<div class="skeleton" aria-hidden="true"><i class="s-title"></i>${["orders", "cart", "account"].includes(page) ? `<ul class="orders">${`<li class="order"><i></i><i></i><i></i></li>`.repeat(2)}</ul>`
  : page && page !== "store" ? `<ul class="cards">${`<li class="card"><i class="s-pic"></i><i></i><i></i></li>`.repeat(8)}</ul>` : `<ul class="cats">${`<li><i class="tile"></i><i></i></li>`.repeat(16)}</ul>`}</div><p class="sr" role="status">Loading</p>`;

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
const card = (p) => `<li class="card${p.stock === "out" ? " out" : ""}" data-card="p-${p.id}">${p.mrp > p.price ? `<span class="off">${rupees(p.mrp - p.price)} off</span>` : ""}<div class="pic">${productArt(p)}</div>
    <h3>${esc(p.name)}</h3><p class="hi" lang="hi">${esc(p.hi)}</p><p class="size">${esc(p.size)}</p>
    <p class="price">${price(p)}</p><p class="${STOCK[p.stock][0]}">${STOCK[p.stock][1]}</p><div class="ctl" data-ctl="${p.id}">${control(p)}</div></li>`;
const grid = (list) => `<ul class="cards">${list.map(card).join("")}</ul>`;
// Sorting and filters above a list of products. They start fresh on every page.
let sift = { sort: "", offer: false, stock: false }, listed = [];
const SORTS = { "": "Shop order", low: "Price: low to high", high: "Price: high to low", off: "Biggest saving" };
const sifted = () => {
  const by = { low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price, off: (a, b) => b.mrp - b.price - (a.mrp - a.price) }[sift.sort];
  const list = listed.filter((p) => (!sift.offer || p.mrp > p.price) && (!sift.stock || p.stock !== "out"));
  return by ? list.sort(by) : list;
};
const found = () => { const list = sifted(); return `<p class="sub" role="status">${list.length ? things(list.length) : "Nothing matches these choices."}</p>${grid(list)}`; };
const chip = (k, words) => `<button type="button" class="chip" data-act="sift" data-k="${k}" aria-pressed="${sift[k]}">${words}</button>`;
const products = (list) => {
  listed = list;
  // A filter that would keep everything, or nothing, isn't offered.
  const some = (fn) => list.some(fn) && !list.every(fn), chips = (some((p) => p.mrp > p.price) ? chip("offer", "On offer") : "") + (some((p) => p.stock !== "out") ? chip("stock", "In stock") : "");
  return `${list.length < 4 ? "" : `<div class="sift"><label><span class="sr">Sort by</span><select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === sift.sort ? "selected" : ""}>${v}</option>`).join("")}</select></label>${chips}</div>`}<div id="found">${found()}</div>`;
};
// The cards slide to their new places where the browser can do that. Long lists on slow phones just change.
function resift() {
  const draw = () => { $("found").innerHTML = found(); }, name = () => { for (const c of $("found").querySelectorAll("[data-card]")) c.style.viewTransitionName = c.dataset.card; };
  if (!document.startViewTransition || calm.matches || listed.length > 30) return draw();
  name();
  document.startViewTransition(() => { draw(); name(); }).finished.finally(() => { for (const c of document.querySelectorAll("[data-card]")) c.style.viewTransitionName = ""; });
}
const back = `<a class="back" href="#store"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>All categories</a>`;

// What this customer buys most often. The server works it out from their own orders.
const usual = () => {
  const list = (user?.again || []).map((id) => byId.get(id)).filter((p) => p && p.stock !== "out");
  return list.length ? `<section class="usual"><h2>Buy again</h2><ul class="cards row" tabindex="0" aria-label="Buy again">${list.map(card).join("")}</ul></section>` : "";
};
const home = () => `${usual()}<h1>Shop by category</h1><ul class="cats">${DB.categories.filter((c) => inCat(c.id).length).map((c) =>
  `<li><a href="#${c.id}"><span class="tile" style="background:${esc(c.tint)}">${categoryArt(c, inCat(c.id))}</span>${esc(c.name)}</a></li>`).join("")}</ul>${installPanel()}`;
const category = (c) => `${back}<h1>${esc(c.name)}</h1>${products(inCat(c.id))}`;
const results = (q) => {
  const words = q.toLowerCase().split(/\s+/), catName = Object.fromEntries(DB.categories.map((c) => [c.id, c.name]));
  const hits = DB.products.filter((p) => {
    const hay = `${p.name} ${p.hi} ${catName[p.cat]} ${p.art?.[3] || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return `<h1>Results for “${esc(q)}”</h1>${hits.length ? products(hits) : `<p class="sub">Nothing matches. Try another word, or write what you need in the cart note.</p>`}`;
};

// ---- cart and orders ----
const forDelivery = (o) => o.address !== ""; // "" means the customer collects it
const deliveryLine = (o) => (DB.shop.delivery && forDelivery(o) ? `<p class="delivery">${esc(DB.shop.delivery)}</p>` : "");
const PAY = { cod: "Cash on delivery", upi: "UPI in advance", khata: "Udhaar" };
const payName = (o) => (o.pay === "cod" && !forDelivery(o) ? "Cash at the shop" : PAY[o.pay]) + (o.pay === "upi" && o.no ? (o.paid || o.status === "done" ? ", paid" : ", not confirmed yet") : "");
const payChoices = () => ["cod", ...(DB.shop.upi ? ["upi"] : []), ...(user?.khata ? ["khata"] : [])];
const howLines = (o) => `<dl class="how">${o.address === null ? "" : `<div><dt>${o.address ? "Deliver to" : "Collect"}</dt><dd>${o.address ? esc(o.address) : "From the shop"}</dd></div>`}<div><dt>Payment</dt><dd>${payName(o)}</dd></div></dl>`;
const fullNote = () => [wanted.size ? "Please get when in stock: " + [...wanted].map((id) => byId.get(id).name).join(", ") : "", note.trim()].filter(Boolean).join(". ").slice(0, 500);
const waLink = (o) => {
  const lines = [o.no ? `Hello Ganpati Store, this is ${o.edited ? "my changed order" : "order"} ${o.no}` + (user ? ` from ${user.name} (${user.phone})` : "") + ":" : "Hello Ganpati Store, my order:",
    ...o.items.map((i) => `- ${i.name}${i.size ? ` (${i.size})` : ""} x ${i.qty}: ${rupees(i.price * i.qty)}`),
    ...(o.items.length ? [`Total: ${rupees(o.total)}`] : []), ...(DB.shop.delivery && forDelivery(o) ? [DB.shop.delivery] : []),
    ...(o.address === null ? [] : [o.address ? "Deliver to: " + o.address : "I will collect it from the shop."]), "Payment: " + payName(o), ...(o.note ? ["Note: " + o.note] : [])];
  return `https://wa.me/${DB.shop.whatsapp}?text=${encodeURIComponent(lines.join("\n")).replace(/'/g, "%27")}`;
};
const cartOrder = () => ({ items: [...cart].map(([id, qty]) => ({ ...byId.get(id), qty })), total: total(), note: fullNote(), address: deliver ? address.trim() || "(I will send my address)" : "", pay: payChoices().includes(pay) ? pay : "cod" });
const pickChat = () => (DB.shop.whatsapp ? "" : " WhatsApp will ask you to pick the shop's chat.");
const radio = (name, value, now, label, hint) => `<label class="pick"><input type="radio" name="${name}" value="${value}" ${value === now ? "checked" : ""}><span>${label}${hint ? `<small>${hint}</small>` : ""}</span></label>`;
const checkout = () => `<fieldset><legend>How do you want it?</legend>${radio("deliver", "yes", deliver ? "yes" : "no", "Deliver it")}${radio("deliver", "no", deliver ? "yes" : "no", "I'll collect it")}</fieldset>
  ${deliver ? `<label for="address">Delivery address</label><textarea id="address" rows="3" maxlength="300" autocomplete="street-address" placeholder="House, street, area, landmark">${esc(address)}</textarea>` : ""}
  <fieldset><legend>How will you pay?</legend>${payChoices().map((k) => radio("pay", k, payChoices().includes(pay) ? pay : "cod", k === "cod" && !deliver ? "Cash at the shop" : PAY[k],
    { cod: "", upi: "Pay with any UPI app right after you order.", khata: "Added to your account with the shop." }[k])).join("")}</fieldset>`;
const cartPage = () => {
  const news = cartNews ? `<p class="notice" role="status">${esc(cartNews)}</p>` : "";
  cartNews = "";
  const title = editing ? `Change order ${editing.no}` : "Your cart", keep = `<p class="links"><button type="button" data-act="keep">Keep the order as it was</button></p>`;
  if (editing && !cart.size) return `<h1>${title}</h1>${news}<div class="empty"><p>An order needs at least one item. To cancel it, message the shop.</p><a class="go" href="#store">Browse the store</a>${keep}</div>`;
  if (!cart.size && !wanted.size) return `<h1>Your cart</h1>${news}<div class="empty"><p>Your cart is empty.</p><a class="go" href="#store">Browse the store</a></div>`;
  return `<h1>${title}</h1>${news}<div class="cart"><ul class="lines">${[...cart.keys(), ...wanted].map((id) => {
    const p = byId.get(id), q = cart.get(id);
    return `<li><div class="thumb">${productArt(p)}</div><div class="what"><h2>${esc(p.name)}</h2><p>${esc(p.size)}${p.size ? ", " : ""}${q ? rupees(p.price) + " each" : "out of stock"}</p></div>
      <div class="ctl">${control(p)}</div><b class="sum">${q ? rupees(p.price * q) : ""}</b></li>`;
  }).join("")}</ul>
  <aside class="bill"><p class="total"><span>Total</span><b>${rupees(total())}</b></p>${deliveryLine({ address: deliver ? null : "" })}${saved() > 0 ? `<p class="ok">You save ${rupees(saved())}</p>` : ""}
    ${checkout()}
    <label for="note">Anything else?</label><textarea id="note" rows="3" maxlength="300" placeholder="A brand, a size, something not listed">${esc(note)}</textarea>
    ${DB.shop.closed ? `<p class="notice">${closedText()}</p>` : user ? `<button type="button" class="go" data-act="place">${editing ? "Save changes" : "Place order"}</button><p class="error" id="error" role="alert"></p><p class="hint">${editing ? "Uses today's prices." : `Next, you send it to the shop on WhatsApp.${DB.shop.editMinutes ? ` You can change it for ${DB.shop.editMinutes} ${DB.shop.editMinutes === 1 ? "minute" : "minutes"}.` : ""}`}</p>`
      : `<button type="button" class="go" data-act="login">Log in to order</button><p class="hint">Your orders are saved to your account.</p>
         <p class="links"><a id="guest" href="${waLink(cartOrder())}" target="_blank" rel="noopener">Order on WhatsApp without an account</a></p>`}
    ${editing ? keep : `<p class="links"><button type="button" data-act="clear">Empty cart</button></p>`}</aside></div>`;
};
const STATUS = { new: "Placed", done: "Paid", cancelled: "Cancelled" };
const clock = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const orderCard = (o) => `<li class="order"><div class="order-top"><h2>Order ${o.no}</h2><span class="status ${o.status}">${STATUS[o.status]}</span></div><p class="sub">${when(o.created)}</p>
  <ul>${o.items.map((i) => `<li><span>${esc(i.name)} <span class="size">${esc(i.size)} × ${i.qty}</span></span><b>${rupees(i.price * i.qty)}</b></li>`).join("")}</ul>
  ${o.note ? `<p class="size">${esc(o.note)}</p>` : ""}<p class="total"><span>Total</span><b>${rupees(o.total)}</b></p>${deliveryLine(o)}${howLines(o)}
  <p class="links">${o.items.length ? `<button type="button" data-act="again" data-no="${o.no}">Order again</button>` : ""}${o.status === "cancelled" ? "" : `<a href="${waLink(o)}" target="_blank" rel="noopener">Send on WhatsApp</a>${Date.now() < o.until ? `<button type="button" data-act="edit" data-no="${o.no}">Change order (until ${clock(o.until)})</button>` : ""}${o.pay === "upi" && !o.paid && o.status === "new" && upi ? `<button type="button" data-act="payNow" data-no="${o.no}">Pay by UPI</button>` : ""}`}</p></li>`;
const placedPage = (o) => `<div class="done"><h1>Order ${o.no} is ${o.edited ? "changed" : "saved"}</h1><p>${o.edited ? "Send the new list to the shop on WhatsApp." : "Send it to the shop on WhatsApp so they start on it."}${user && !user.verified ? ` <b>Send it from ${user.phone}.</b> The shop packs your order only after it arrives from this number.` : ""}${pickChat()}</p>
  <a class="go" href="${waLink(o)}" target="_blank" rel="noopener">Send on WhatsApp</a>${o.pay === "upi" && upi ? `<button type="button" class="go plain" data-act="payNow" data-no="${o.no}">Then pay ${rupees(o.total)} by UPI</button>` : ""}</div>`;
// The QR code is made on this device. Nothing here can see whether the money arrived: the shop checks its UPI app.
async function showPay(o) {
  if (!window.qrcode) await new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"), { src: "qr.js", onload: ok, onerror: () => no(new Error("Check your internet and try again.")) })));
  const link = "upi://pay?" + Object.entries({ pa: upi, pn: "Ganpati Store", am: o.total.toFixed(2), cu: "INR", tn: "Order " + o.no }).map(([k, v]) => `${k}=${encodeURIComponent(v).replace("%40", "@")}`).join("&");
  const qr = qrcode(0, "M");
  qr.addData(link); qr.make();
  const d = $("pay");
  d.innerHTML = `<h2>Pay ${rupees(o.total)}</h2><p>Scan with any UPI app. The amount is filled in.</p><div class="qr" role="img" aria-label="UPI QR code for ${rupees(o.total)}">${qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true })}</div>
    <p>On this phone? <a href="${esc(link)}">Open your UPI app</a>, or pay to this UPI ID:</p><p class="upi"><b>${esc(upi)}</b><button type="button" class="btn" data-copy="${esc(upi)}">Copy</button></p>
    ${deliveryLine(o)}<p class="hint">After paying, send the payment screenshot to the shop on WhatsApp. Your order shows as paid once the shop has checked it.</p><button type="button" class="go" data-close>Done</button>`;
  d.showModal();
}
const timed = (list) => { for (const o of list) o.until = Date.now() + o.editFor * 1000; return list; };
async function ordersPage() {
  if (!user) return needLogin("orders");
  ({ orders, upi, more: moreOrders } = await api("GET", "/orders"));
  timed(orders);
  const top = justPlaced ? placedPage(justPlaced) : "";
  return `${top}<h1>Your orders</h1>${orders.length ? `<ul class="orders">${orders.map(orderCard).join("")}</ul>${moreOrders ? `<button type="button" class="btn older" data-act="older">Show older orders</button>` : ""}` : `<div class="empty"><p>No orders yet.</p><a class="go" href="#store">Browse the store</a></div>`}`;
}

// ---- account ----
let mode = "signup";
const needLogin = (next) => { afterLogin = next; return loginPage(); };
const privacy = `<details class="privacy"><summary>What the shop keeps about you</summary><p>Your name, mobile number, delivery address and orders. The shop uses them to deliver your orders and keep its accounts, and to show you what you buy often. It also sees whether you have the app. Other customers can't see them. Your PIN is stored scrambled, so the shop can't read it. To correct something, or to ask about your details, message the shop.</p></details>`;
const loginPage = () => `<form class="panel" id="login"><h1>${mode === "signup" ? "Create your account" : "Log in"}</h1>
  <div class="tabs"><button type="button" data-act="mode" data-mode="signup" aria-pressed="${mode === "signup"}">I'm new</button><button type="button" data-act="mode" data-mode="login" aria-pressed="${mode === "login"}">I have an account</button></div>
  ${mode === "signup" ? `<label for="f-name">Name</label><input id="f-name" name="name" autocomplete="name" maxlength="60" required>` : ""}
  <label for="f-phone">${mode === "signup" ? "Your WhatsApp number" : "Mobile number"}</label><input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="10 digits" required>
  <label for="f-pin">6-digit PIN</label><input id="f-pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="${mode === "signup" ? "new-password" : "current-password"}" required>
  <p class="hint">${mode === "signup" ? "Choose a PIN only you know. The shop checks that your first order comes from this WhatsApp number." : "Forgot your PIN? Message the shop on WhatsApp from this number and ask for a new one."}</p>
  <p class="error" id="error" role="alert"></p><button class="go">${mode === "signup" ? "Create account" : "Log in"}</button>${mode === "signup" ? privacy : ""}</form>`;
// ---- install as an app: the browser offers it, we only show the button ----
let installer = null;
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const isApple = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installPanel = () => installed() || !document.querySelector("link[rel=manifest]") || !(installer || isApple) ? "" : `<div class="panel" id="install"><h2>Install the app</h2>${installer
  ? `<p>Puts Ganpati Store on your home screen. It's free and takes almost no space.</p><button type="button" class="go" data-act="install">Install</button>`
  : `<p>In Safari, tap the Share button, then <b>Add to Home Screen</b>.</p>`}</div>`;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installer = e; if (["", "#store", "#account"].includes(location.hash) && !$("search").value && !$("view").contains(document.activeElement)) render(); });
addEventListener("appinstalled", () => { installer = null; $("install")?.remove(); closeOffer({ have: true }); });
// ---- the "get the app" pop-up: for everyone who doesn't have the app, new or old ----
// Chrome offers its installer only while the app is not installed. iPhones can't tell us, so there the
// customer's account remembers it, and "I have it" stops the question.
const OFFER = "ganpati-app", DAY = 864e5;
const offered = () => { try { return JSON.parse(localStorage.getItem(OFFER)) || {}; } catch { return {}; } };
const closeOffer = (x) => { $("getapp").hidden = true; try { localStorage.setItem(OFFER, JSON.stringify({ ...offered(), ...x })); } catch {} };
const inOtherApp = /FBAN|FBAV|Instagram/.test(navigator.userAgent); // these can't add to the home screen
function offerApp() {
  const o = offered(), page = location.hash.slice(1), calmPage = !["cart", "account", "admin"].includes(page) && !justPlaced && !$("pay").open && !document.activeElement?.matches("input, textarea, select");
  if (installed() || !document.querySelector("link[rel=manifest]") || !$("getapp").hidden || !calmPage || document.hidden || Date.now() < (o.next || 0)) return;
  if (!installer && !(isApple && !inOtherApp && !o.have && !user?.app)) return;
  $("getapp").innerHTML = `<img src="icons/192.png" width="56" height="56" alt=""><div><h2>Get the Ganpati Store app</h2><p>${installer ? "Opens in one tap. Free, and takes almost no space." : "Tap the Share button, then <b>Add to Home Screen</b>. It's free."}</p></div>
    <div class="offer-end">${installer ? `<button type="button" class="go" data-offer="install">Install</button>` : `<button type="button" class="go plain" data-offer="have">I have it</button>`}<button type="button" class="go plain" data-offer="later">Not now</button></div>`;
  $("getapp").hidden = false;
  if (!calm.matches) $("getapp").animate([{ transform: "translateY(1.5rem)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "ease-out" });
}
$("getapp").addEventListener("click", async (e) => {
  const act = e.target.closest("[data-offer]")?.dataset.offer, times = (offered().times || 0) + 1;
  if (!act) return;
  if (act === "have") return closeOffer({ have: true });
  const p = installer;
  closeOffer({ times, next: Date.now() + (times > 1 ? 7 : 3) * DAY }); // asks again after 3 days, then once a week
  if (act === "install" && p) { installer = null; await p.prompt(); $("install")?.remove(); }
});
setTimeout(() => { offerApp(); setInterval(offerApp, 10000); }, 5000);
const accountPage = () => !user ? loginPage() + installPanel() : `<div class="panel"><h1>${esc(user.name)}</h1><p class="sub">+91 ${user.phone}</p>
  <p class="links"><a href="#orders">Your orders</a><button type="button" data-act="logout">Log out</button></p></div>
  ${user.khata ? `<div class="panel"><h2>Udhaar</h2><p>You can choose Udhaar when you order. The shop keeps your account in Khatabook.</p>${user.khataLink ? `<p class="links"><a href="${esc(user.khataLink)}" target="_blank" rel="noopener">See your Khatabook account</a></p>` : ""}</div>` : ""}
  ${installPanel()}
  <form class="panel" id="me"><h2>Your details</h2><label for="m-name">Name</label><input id="m-name" name="name" maxlength="60" autocomplete="name" value="${esc(user.name)}" required>
  <label for="m-address">Delivery address</label><textarea id="m-address" name="address" rows="3" maxlength="300" autocomplete="street-address">${esc(user.address)}</textarea>
  <p class="error" role="alert"></p><button class="go">Save</button></form>
  <form class="panel" id="pin"><h2>Change PIN</h2><label for="p-old">Current PIN</label><input id="p-old" name="old" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="current-password" required>
  <label for="p-new">New PIN</label><input id="p-new" name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="new-password" required>
  <p class="error" role="alert"></p><button class="go">Change PIN</button></form><div class="panel">${privacy}</div>`;
const showUser = () => { $("who").textContent = user ? "Account" : "Log in"; };

// ---- showing pages ----
let turn = 0;
async function render() {
  const mine = ++turn, page = location.hash.slice(1), q = $("search").value.trim();
  document.body.classList.toggle("is-admin", page === "admin");
  // The owner can put admin on the home screen as its own app. iPhones allow order alerts only there.
  const app = document.querySelector("link[rel=manifest]"), file = page === "admin" ? "admin.webmanifest" : "app.webmanifest";
  if (app && app.getAttribute("href") !== file) app.href = file;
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
  $("view").innerHTML = notices(page) + html;
  document.title = `${q ? "Search" : { cart: "Your cart", orders: "Your orders", account: "Account" }[page] || c?.name || "Shop groceries"} | Ganpati Store`;
  document.querySelectorAll("[data-nav]").forEach((a) => a.dataset.nav === nav ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  badge();
}
function badge() {
  const n = count(), page = location.hash.slice(1), bar = $("cartbar");
  if (n > Number($("badge").textContent) && !calm.matches) $("badge").animate([{ transform: "scale(1)" }, { transform: "scale(1.45)" }, { transform: "scale(1)" }], { duration: 260, easing: "ease-out" });
  $("badge").hidden = !n;
  $("badge").textContent = n;
  bar.hidden = !n || (["cart", "orders", "account", "admin"].includes(page) && !$("search").value.trim());
  bar.firstElementChild.textContent = `${things(n)}, ${rupees(n ? total() : 0)}`;
}
function openAdmin() {
  document.title = "Admin | Ganpati Store";
  if (window.admin) return window.admin();
  const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "admin.css" });
  const js = Object.assign(document.createElement("script"), { src: "admin.js", onload: () => window.admin() });
  document.head.append(css, js);
}
const copy = async (t) => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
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
  sift: (b) => { const k = b.dataset.k; sift[k] = !sift[k]; b.setAttribute("aria-pressed", sift[k]); resift(); },
  login: () => { afterLogin = "cart"; goTo("account"); },
  mode: (b) => { mode = b.dataset.mode; const phone = $("f-phone").value; $("view").innerHTML = notices() + loginPage(); $("f-phone").value = phone; $("view").querySelector(`[data-mode=${mode}]`).focus(); },
  clear: (b) => { if (sure(b, "Tap again to empty")) { emptyCart(); render(); $("view").focus(); } },
  async place(b) {
    b.disabled = true;
    try {
      const body = { items: [...cart].map(([id, qty]) => ({ id, qty })), note: fullNote(), deliver, address, pay: payChoices().includes(pay) ? pay : "cod" };
      // The same cart keeps the same key until it is saved, so trying again can never order twice.
      const same = JSON.stringify(body);
      if (sent?.same !== same) sent = { same, key: crypto.randomUUID() };
      const { order } = await api(editing ? "PUT" : "POST", "/orders" + (editing ? "/" + editing.no : ""), { ...body, key: sent.key });
      sent = null;
      justPlaced = order;
      if (order.address) user.address = order.address;
      if (editing) stopEdit(); else emptyCart();
      badge();
      loadShop().catch(() => {});
      api("GET", "/me").then((r) => { user = r.user || user; }).catch(() => {}); // "Buy again" now knows this order too
      goTo("orders");
    } catch (e) {
      if (e.status === 401) { user = null; showUser(); render(); } else {
        // Stock, prices or opening may have changed, so show the cart as it is now.
        if (e.status === 409) { await loadShop().catch(() => {}); await render(); }
        showError(e); b.disabled = false;
      }
    }
  },
  async edit(b) {
    const o = orders.find((x) => x.no === +b.dataset.no);
    if (editing) stopEdit();
    editing = { no: o.no, held: o.items.map((i) => [i.id, i.qty]), was: { cart: [...cart], wanted: [...wanted], note, deliver, address, pay } };
    cart = new Map(editing.held); wanted = new Set(); note = o.note; deliver = forDelivery(o); address = o.address || address; pay = o.pay;
    save();
    await loadShop();
    goTo("cart");
  },
  async keep() { stopEdit(); await loadShop(); goTo("orders"); },
  again(b) {
    if (editing) stopEdit();
    const o = orders.find((x) => x.no === +b.dataset.no), missed = [];
    for (const i of o.items) {
      const max = byId.get(i.id)?.max || 0, q = Math.min(max, (cart.get(i.id) || 0) + i.qty);
      if (q) cart.set(i.id, q);
      if (!max) missed.push(i.name);
    }
    cartNews = `Order ${o.no} is in your cart, at today's prices.` + (missed.length ? ` Not available now: ${missed.join(", ")}.` : "");
    save(); goTo("cart");
  },
  async older(b) {
    b.disabled = true;
    const r = await api("GET", "/orders?before=" + orders.at(-1).no);
    orders.push(...timed(r.orders));
    $("view").querySelector(".orders").insertAdjacentHTML("beforeend", r.orders.map(orderCard).join(""));
    r.more ? (b.disabled = false) : b.remove();
  },
  payNow: (b) => showPay(orders.find((x) => x.no === +b.dataset.no)),
  async install() { const p = installer; installer = null; await p.prompt(); render(); },
  async logout() { await api("POST", "/logout", {}); signedOut(); },
};
function signedOut() { user = null; editing = null; justPlaced = null; sent = null; mode = "login"; deliver = true; address = ""; pay = "cod"; upi = ""; orders = []; emptyCart(); showUser(); goTo("store"); }
const markApp = () => { if (installed() && user && !user.app) api("POST", "/app", {}).then(() => { if (user) user.app = true; }).catch(() => {}); };
const useAddress = () => { if (!address && user?.address) { address = user.address; save(); } };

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
$("view").addEventListener("input", (e) => { if (["note", "address"].includes(e.target.id)) { e.target.id === "note" ? (note = e.target.value) : (address = e.target.value); save(); if ($("guest")) $("guest").href = waLink(cartOrder()); } });
$("view").addEventListener("change", async (e) => {
  if (e.target.id === "sort") { sift.sort = e.target.value; return resift(); }
  const { name, value } = e.target;
  if (e.target.type !== "radio" || !["deliver", "pay"].includes(name)) return;
  name === "pay" ? (pay = value) : (deliver = value === "yes");
  save();
  await render();
  $("view").querySelector(`[name=${name}][value=${value}]`).focus({ preventScroll: true });
});
$("pay").addEventListener("click", async (e) => {
  if (e.target.closest("[data-close]")) $("pay").close();
  const c = e.target.closest("[data-copy]");
  if (c) c.textContent = await copy(c.dataset.copy) ? "Copied" : "Copy by hand";
});
$("view").addEventListener("submit", async (e) => {
  if (!["login", "pin", "me"].includes(e.target.id)) return;
  e.preventDefault();
  const form = e.target, data = Object.fromEntries(new FormData(form)), b = form.querySelector(".go"), problem = form.querySelector(".error");
  b.disabled = true;
  try {
    if (form.id === "pin") {
      await api("POST", "/pin", data);
      form.reset(); problem.textContent = ""; b.textContent = "PIN changed";
    } else if (form.id === "me") {
      user = (await api("PUT", "/me", data)).user;
      address = user.address; save();
      problem.textContent = ""; b.textContent = "Saved";
    } else {
      user = (await api("POST", mode === "signup" ? "/signup" : "/login", data)).user;
      mode = "login"; showUser(); useAddress(); markApp();
      const next = afterLogin || "store";
      afterLogin = "";
      goTo(next);
    }
  } catch (err) {
    problem.textContent = err.message;
    if (err.status === 401 && form.id !== "login") { user = null; showUser(); render(); }
  }
  b.disabled = false;
});
let typed;
$("search").addEventListener("input", () => { clearTimeout(typed); typed = setTimeout(render, 150); });
const go = async () => {
  clearTimeout(typed);
  sift = { sort: "", offer: false, stock: false };
  $("search").value = ""; if (location.hash !== "#orders") justPlaced = null;
  scrollTo(0, 0);
  if (["#cart", "#account", "#admin"].includes(location.hash) || justPlaced) $("getapp").hidden = true;
  if (location.hash === "#orders" && user) $("view").innerHTML = notices() + skeleton("orders");
  await render();
  if (!calm.matches && !document.body.classList.contains("is-admin")) $("view").animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "ease-out" });
};
addEventListener("hashchange", async () => {
  if (location.hash !== "#account") afterLogin = "";
  await go();
  if (!document.body.classList.contains("is-admin")) $("view").focus({ preventScroll: true });
});
// A link to the page you are already on doesn't fire hashchange, so it clears the search here.
document.addEventListener("click", (e) => { const a = e.target.closest('a[href^="#"]'); if (a && a.hash === (location.hash || "#store")) { e.preventDefault(); go(); } });

if (location.hash !== "#admin") $("view").innerHTML = skeleton(location.hash.slice(1));
(async () => {
  if (window.localServer) await window.localServer;
  try {
    const [me] = await Promise.all([api("GET", "/me"), loadShop()]);
    user = me.user;
    if (user) mode = "login";
    useAddress();
    showUser();
    markApp();
    await render();
  } catch (e) {
    if (location.hash === "#admin") return render();
    $("view").innerHTML = `<div class="empty"><p>${esc(e.message)}</p><button type="button" class="go" data-act="retry">Try again</button></div>`;
  }
})();
