const $ = (id) => document.getElementById(id);
const KEY = "ganpati-cart";
const all = CATEGORIES.flatMap((c) => c.products);
const byName = new Map(all.map((p) => [p.name, p]));
const rupees = (n) => "₹" + n.toLocaleString("en-IN");
const waNumber = SHOP.whatsapp.replace(/\D/g, "");

// cart: product name -> quantity. wanted: out-of-stock products the customer asked for.
let cart = new Map(), wanted = new Set(), note = "";
try {
  const s = JSON.parse(localStorage.getItem(KEY)) || {};
  cart = new Map((s.cart || []).filter(([n, q]) => q > 0 && byName.has(n) && byName.get(n).stock !== "out"));
  wanted = new Set((s.wanted || []).filter((n) => byName.get(n)?.stock === "out"));
  note = s.note || "";
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ cart: [...cart], wanted: [...wanted], note })); } catch {} };

const count = () => [...cart.values()].reduce((a, b) => a + b, 0);
const total = () => [...cart].reduce((sum, [n, q]) => sum + byName.get(n).price * q, 0);

const control = (p) => {
  const n = esc(p.name), q = cart.get(p.name);
  if (p.stock === "out") return `<button type="button" class="want" data-act="want" data-p="${n}" aria-pressed="${wanted.has(p.name)}" aria-label="I want ${n}">${wanted.has(p.name) ? "Asked for" : "I want this"}</button>`;
  if (!q) return `<button type="button" class="add" data-act="add" data-p="${n}" aria-label="Add ${n}">Add +</button>`;
  return `<div class="step"><button type="button" data-act="less" data-p="${n}" aria-label="One less ${n}">−</button><b>${q}</b><button type="button" data-act="add" data-p="${n}" aria-label="One more ${n}">+</button></div>`;
};
const STOCK = { low: ["low", "Only a few left"], out: ["low", "Out of stock"] };
const price = (p) => `${rupees(p.price)}${p.mrp > p.price ? ` <s><span class="sr">was </span>${rupees(p.mrp)}</s>` : ""}`;
const card = (p) => {
  const [cls, label] = STOCK[p.stock] || ["ok", "Available"];
  return `<li class="card${p.stock === "out" ? " out" : ""}"><div class="pic">${productArt(p)}</div>
    <h3>${esc(p.name)}</h3><p class="hi" lang="hi">${esc(p.hi || "")}</p><p class="size">${esc(p.size)}</p>
    <p class="price">${price(p)}</p><p class="${cls}">${label}</p><div class="ctl" data-ctl="${esc(p.name)}">${control(p)}</div></li>`;
};
const things = (n) => `${n} ${n === 1 ? "item" : "items"}`;
const grid = (list) => `<ul class="cards">${list.map(card).join("")}</ul>`;
const back = `<a class="back" href="#/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>All categories</a>`;

const home = () => `<h1>Shop by category</h1><ul class="cats">${CATEGORIES.map((c) =>
  `<li><a href="#/c/${c.id}"><span class="tile" style="background:${c.tint}">${categoryArt(c)}</span>${esc(c.name)}</a></li>`).join("")}</ul>`;
const category = (c) => `${back}<h1>${esc(c.name)}</h1><p class="sub">${things(c.products.length)}</p>${grid(c.products)}`;
const results = (q) => {
  const words = q.toLowerCase().split(/\s+/);
  const found = CATEGORIES.flatMap((c) => c.products.filter((p) => {
    const hay = `${p.name} ${p.hi} ${c.name} ${p.art?.[3] || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }));
  return `<h1>Results for “${esc(q)}”</h1><p class="sub">${found.length ? things(found.length) : "Nothing matches. Try another word, or write what you need in the cart note."}</p>${grid(found)}`;
};
const cartPage = () => {
  if (!cart.size && !wanted.size) return `<h1>Your cart</h1><div class="empty"><p>Your cart is empty.</p><a class="go" href="#/">Browse the store</a></div>`;
  return `<h1>Your cart</h1><div class="cart"><ul class="lines">${[...cart.keys(), ...wanted].map((n) => {
    const p = byName.get(n), q = cart.get(n);
    return `<li><div class="thumb">${productArt(p)}</div><div class="what"><h2>${esc(n)}</h2><p>${esc(p.size)}, ${q ? rupees(p.price) + " each" : "out of stock"}</p></div>
      <div class="ctl">${control(p)}</div><b class="sum">${q ? rupees(p.price * q) : ""}</b></li>`;
  }).join("")}</ul>
  <aside class="bill"><p class="total"><span>Total</span><b>${rupees(total())}</b></p>
    <label for="note">Anything else?</label><textarea id="note" rows="3" placeholder="A brand, a size, something not listed">${esc(note)}</textarea>
    <button type="button" class="go" data-act="send">Send order on WhatsApp</button>
    <p class="links"><button type="button" data-act="copy">Copy order</button><button type="button" data-act="clear">Empty cart</button></p>
    <p class="hint">${waNumber ? "" : "WhatsApp will ask you to pick the shop's chat. "}The shop confirms the final total.</p></aside></div>`;
};

const route = () => location.hash.replace(/^#\/?/, "").split("/");
function render() {
  const [page, id] = route(), q = $("search").value.trim();
  const c = page === "c" && CATEGORIES.find((x) => x.id === id);
  $("view").innerHTML = q ? results(q) : page === "cart" ? cartPage() : c ? category(c) : home();
  document.title = `${q ? "Search" : page === "cart" ? "Your cart" : c ? c.name : "Shop groceries"} | Ganpati Store`;
  document.querySelectorAll("[data-nav]").forEach((a) =>
    (a.dataset.nav === "cart") === (page === "cart" && !q) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  badge();
}
function badge() {
  const n = count();
  $("badge").hidden = !n;
  $("badge").textContent = n;
}
const orderText = () => ["Hello Ganpati Store, my order:",
  ...[...cart].map(([n, q]) => `- ${n} (${byName.get(n).size}) x ${q}: ${rupees(byName.get(n).price * q)}`),
  ...(cart.size ? [`Total: ${rupees(total())}`] : []),
  ...(wanted.size ? ["Please get for me when in stock: " + [...wanted].join(", ")] : []),
  ...(note.trim() ? ["Also: " + note.trim()] : [])].join("\n");

$("view").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const { act, p: name } = b.dataset;
  if (act === "send") return void window.open(`https://wa.me/${waNumber}?text=${encodeURIComponent(orderText())}`, "_blank", "noopener");
  if (act === "copy") {
    try { await navigator.clipboard.writeText(orderText()); b.textContent = "Copied"; $("live").textContent = "Order copied"; }
    catch { b.textContent = "Couldn't copy"; }
    return;
  }
  if (act === "clear") {
    cart.clear(); wanted.clear(); note = "";
    save(); render(); $("view").focus();
    return;
  }
  if (act === "want") wanted.has(name) ? wanted.delete(name) : wanted.add(name);
  else {
    const q = (cart.get(name) || 0) + (act === "add" ? 1 : -1);
    q > 0 ? cart.set(name, q) : cart.delete(name);
    $("live").textContent = q > 0 ? `${name}: ${q} in cart` : `${name} removed`;
  }
  save();
  const slot = b.closest("[data-ctl]");
  if (slot) { slot.innerHTML = control(byName.get(name)); badge(); } else render();
  // Keep keyboard focus on the same product after its buttons are redrawn.
  const same = [...$("view").querySelectorAll("[data-act]")].filter((x) => x.dataset.p === name);
  (same.find((x) => x.dataset.act === act) || same[0] || $("view")).focus({ preventScroll: true });
});
$("view").addEventListener("input", (e) => { if (e.target.id === "note") { note = e.target.value; save(); } });
$("search").addEventListener("input", render);
const go = () => { $("search").value = ""; render(); scrollTo(0, 0); };
addEventListener("hashchange", () => { go(); $("view").focus({ preventScroll: true }); });
// A link to the page you are already on doesn't fire hashchange, so it clears the search here.
document.addEventListener("click", (e) => { const a = e.target.closest('a[href^="#/"]'); if (a && a.hash === (location.hash || "#/")) { e.preventDefault(); go(); } });
$("go-visit").onclick = () => $("visit").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });

document.querySelectorAll("[data-shop]").forEach((dd) => {
  const key = dd.dataset.shop, value = SHOP[key];
  dd.innerHTML = !value ? `<span class="todo">to be added</span>` : key === "phone" ? `<a href="tel:${value.replace(/[^\d+]/g, "")}">${esc(value)}</a>` : esc(value);
});
$("sample").hidden = !SHOP.sample;
render();
