const $ = (id) => document.getElementById(id);
const KEY = "ganpati-cart-2";
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let DB = { shop: {}, categories: [], products: [] }, byId = new Map(), user = null, justPlaced = null, afterLogin = "", upi = "", orders = [], cartNews = "", editing = null, moreOrders = false, sent = null, query = "", who = "";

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
// The sizes of one product are products of their own, tied by fam. Lists show one card for all of them, with a button for each size.
let families = new Map(), guide = null;
const picks = new Map(); // the size this customer chose
const kin = (p) => families.get(p.fam) || [p];
const oneEach = (list) => {
  const one = new Map();
  for (const p of list) {
    const k = p.fam || p.id, had = one.get(k), mine = picks.get(p.fam);
    if (!had || p.id === mine || (had.id !== mine && had.stock === "out" && p.stock !== "out")) one.set(k, p);
  }
  return [...one.values()];
};
const inCat = (id) => DB.products.filter((p) => p.cat === id);

// cart: product id -> quantity. wanted: products that were out of stock when the customer wanted them. The server keeps
// them for a logged-in customer; before that, this phone does.
// deliver and address are how this customer wants the order.
let cart = new Map(), wanted = new Set(), note = "", deliver = true, address = "";
try {
  const s = JSON.parse(localStorage.getItem(KEY)) || {};
  cart = new Map(s.cart || []); wanted = new Set(s.wanted || []); note = s.note || ""; deliver = s.deliver !== false; address = s.address || ""; editing = s.editing || null; who = s.who || "";
  if (s.sent?.at > Date.now() - 3600000) sent = s.sent;
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ cart: [...cart], wanted: user ? [] : [...wanted], note, deliver, address, editing, sent, who })); } catch {} };
// editing: the order being changed. The cart shows it meanwhile, and was keeps the customer's own cart.
function stopEdit() {
  const s = editing.was;
  editing = null; cart = new Map(s.cart); note = s.note; deliver = s.deliver; address = s.address;
  save();
}
const emptyCart = () => { cart.clear(); note = ""; save(); };
// Drops products that are gone, and lowers quantities to what is left.
function tidyCart() {
  for (const [id, q] of cart) {
    const max = byId.get(id)?.max || 0;
    if (!max) cart.delete(id); else if (q > max) cart.set(id, max);
  }
  save();
}
async function loadShop() {
  DB = await api("GET", "/shop");
  byId = new Map(DB.products.map((p) => [p.id, p]));
  guide = suggester(DB.products);
  localStorage.setItem(OFF, `${DB.shop.wishes_off}|${DB.shop.wishes_dates}`); // so that the next visit opens in the right colours
  families = new Map();
  for (const p of DB.products) if (p.fam) families.set(p.fam, [...(families.get(p.fam) || []), p]);
  // What this order already holds is still theirs to keep.
  for (const [id, q] of editing?.held || []) {
    const p = byId.get(id);
    if (p && p.max < 50) { p.max = Math.min(50, p.max + q); if (p.stock === "out") p.stock = "low"; }
  }
  tidyCart();
  document.querySelectorAll("[data-shop]").forEach((dd) => {
    const key = dd.dataset.shop, value = DB.shop[key];
    dd.parentElement.hidden = !value;
    dd.innerHTML = key === "phone" ? `<a href="tel:${mobile(value).replace(/[^\d+]/g, "")}">${esc(mobile(value))}</a>` : esc(value);
  });
  $("visit").hidden = !(DB.shop.address || DB.shop.hours || DB.shop.phone);
}

const closedText = () => esc("The shop is closed right now. " + (DB.shop.closed_note || "You can fill your cart and order later."));
// Lines above every page. They are part of the page, so nothing jumps when they appear.
const notices = (page) => (DB.shop.closed ? `<p class="notice shut" id="closed">${closedText()}</p>` : "")
  + (editing && page !== "cart" ? `<p class="notice" id="editing">You are changing order ${editing.no}. <a href="#cart">See it and save</a></p>` : "");
// Grey shapes shown while a page loads.
const skeleton = (page) => `<div class="skeleton" aria-hidden="true"><i class="s-title"></i>${["orders", "cart", "account"].includes(page) ? `<ul class="orders">${`<li class="order"><i></i><i></i><i></i></li>`.repeat(2)}</ul>`
  : page && page !== "store" ? `<ul class="cards">${`<li class="card"><i class="s-pic"></i><i></i><i></i></li>`.repeat(8)}</ul>` : `<section class="hero"></section>${garland(wish())}<ul class="cats">${`<li><i class="tile"></i><i></i></li>`.repeat(16)}</ul>`}</div><p class="sr" role="status">Loading</p>`;

const count = () => [...cart.values()].reduce((a, b) => a + b, 0);
const total = () => [...cart].reduce((sum, [id, q]) => sum + byId.get(id).price * q, 0);
const saved = () => [...cart].reduce((sum, [id, q]) => sum + (byId.get(id).mrp - byId.get(id).price) * q, 0);

// ---- store ----
const control = (p) => {
  const n = esc(p.name), q = cart.get(p.id);
  if (p.stock === "out") return `<button type="button" class="want" data-act="want" data-p="${p.id}" aria-pressed="${wanted.has(p.id)}" aria-label="Tell me when ${n} is back">${wanted.has(p.id) ? "Will tell you" : "Tell me"}</button>`;
  if (!q) return `<button type="button" class="add" data-act="add" data-p="${p.id}" aria-label="Add ${n}">Add</button>`;
  return `<div class="step"><button type="button" data-act="less" data-p="${p.id}" aria-label="One less ${n}">−</button><b>${q}</b><button type="button" data-act="add" data-p="${p.id}" aria-label="One more ${n}" ${q >= p.max ? "disabled" : ""}>+</button></div>`;
};
const STOCK = { in: ["ok", "Available"], low: ["low", "Only a few left"], out: ["low", "Out of stock"] };
const price = (p) => `${rupees(p.price)}${p.mrp > p.price ? ` <s><span class="sr">MRP </span>${rupees(p.mrp)}</s>` : ""}`;
const tint = (p) => esc(DB.categories.find((c) => c.id === p.cat)?.tint || "#eef1f4");
// The name is the button, and it covers the whole card, so a tap anywhere but on Add opens the product.
const sizes = (p) => (kin(p).length < 2 ? `<p class="size">${esc(p.size)}</p>` : `<div class="sizes" role="group" aria-label="Size of ${esc(p.name)}">${kin(p).map((x) => `<button type="button" class="chip${x.stock === "out" ? " none" : ""}" data-act="size" data-p="${x.id}" aria-pressed="${x === p}">${esc(x.size)}</button>`).join("")}</div>`);
// A discount in the way that says most, and always true: "30% off" from 15% up, or when the rupees sound smaller. Never rounded up.
const percent = (p) => Math.floor(((p.mrp - p.price) * 100) / p.mrp + 1e-6);
const offer = (p) => (percent(p) >= 15 || (percent(p) >= 5 && percent(p) >= p.mrp - p.price) ? `${percent(p)}% off` : `${rupees(p.mrp - p.price)} off`);
const byOffer = (a, b) => percent(b) - percent(a) || b.mrp - b.price - (a.mrp - a.price);
const card = (p) => `<li class="card${p.stock === "out" ? " out" : ""}" data-fam="${p.fam}" data-card="p-${p.id}" style="--tint:${tint(p)}"><div class="shelf"><div class="pic">${productArt(p)}</div>${p.mrp > p.price ? `<span class="off${percent(p) >= 15 ? " big" : ""}">${offer(p)}</span>` : ""}<div class="ctl" data-ctl="${p.id}">${control(p)}</div></div>
    <p class="price">${price(p)}</p>${offer(p).endsWith("% off") ? `<p class="save">Save ${rupees(p.mrp - p.price)}</p>` : ""}<h3><button type="button" data-act="open" data-p="${p.id}">${esc(p.name)}</button></h3><p class="hi" lang="hi">${esc(p.hi)}</p>${sizes(p)}${p.stock === "in" ? (wanted.has(p.id) ? `<p class="ok">Back in stock</p>` : "") : `<p class="low">${STOCK[p.stock][1]}</p>`}</li>`;
const grid = (list) => `<ul class="cards">${list.map(card).join("")}</ul>`;
// Sorting and filters above a list of products. They start fresh on every page.
let sift = { sort: "", offer: false, stock: false }, listed = [];
const SORTS = { "": "Usual order", low: "Price: low to high", high: "Price: high to low", off: "Biggest discount" };
const sifted = () => {
  const by = { low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price, off: byOffer }[sift.sort];
  const list = oneEach(listed.filter((p) => (!sift.offer || p.mrp > p.price) && (!sift.stock || p.stock !== "out")));
  return by ? list.sort(by) : list;
};
const found = () => { const list = sifted(); return list.length ? grid(list) : `<p class="sub">Nothing matches these choices.</p>`; };
const tally = () => things(sifted().length);
const chip = (k, words) => `<button type="button" class="chip" data-act="sift" data-k="${k}" aria-pressed="${sift[k]}">${words}</button>`;
const products = (list) => {
  listed = list;
  // A filter that would keep everything, or nothing, isn't offered.
  const some = (fn) => list.some(fn) && !list.every(fn), chips = (some((p) => p.mrp > p.price) ? chip("offer", "On offer") : "") + (some((p) => p.stock !== "out") ? chip("stock", "In stock") : "");
  return `<div class="sift"><p class="sub" id="tally" role="status">${tally()}</p>${oneEach(list).length < 4 ? "" : `<label><span class="sr">Sort by</span><select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === sift.sort ? "selected" : ""}>${v}</option>`).join("")}</select></label>${chips}`}</div><div id="found">${found()}</div>`;
};
// The cards slide to their new places where the browser can do that. Long lists on slow phones just change.
function resift() {
  const draw = () => { $("tally").textContent = tally(); $("found").innerHTML = found(); }, name = () => { for (const c of $("found").querySelectorAll("[data-card]")) c.style.viewTransitionName = c.dataset.card; };
  if (!document.startViewTransition || calm.matches || listed.length > 30) return draw();
  name();
  document.startViewTransition(() => { draw(); name(); }).finished.finally(() => { for (const c of document.querySelectorAll("[data-card]")) c.style.viewTransitionName = ""; });
}
const known = (ids) => (ids || []).map((id) => byId.get(id)).filter((p) => p && p.stock !== "out");
const onOffer = () => DB.products.filter((p) => p.mrp > p.price && p.stock !== "out").sort(byOffer);
// The arrow at the end of a row: to all of the row's own list if it has a page, or else to the full menu.
const onward = (link) => {
  const own = link.match(/href="([^"]+)"/);
  return link && !own ? "" : `<li class="onward"><a href="${own ? own[1] : "#menu"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>${own ? "See all" : "Full menu"}</a></li>`;
};
const shelf = (title, all, link = "", list = oneEach(all)) => (list.length ? `<section class="row-of"><div class="head"><h2>${title}</h2>${link}</div><ul class="cards row" tabindex="0" aria-label="${title}">${list.slice(0, 12).map(card).join("")}${onward(link)}</ul></section>` : "");

// ---- you may also like: see suggest.js ----
// The products this customer opened last, kept on this phone only.
const SEEN = "ganpati-seen";
const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || []; } catch { return []; } };
const keepSeen = (list) => { try { localStorage.setItem(SEEN, JSON.stringify(list.slice(0, 20))); } catch {} };
// What was suggested on earlier days but never opened or added moves back a little each day, so the rows don't go stale.
// Also kept on this phone only. now: suggested today, n: on how many earlier days.
const PASSED = "ganpati-passed", indianDay = () => Math.floor((Date.now() / 1000 + 19800) / 86400);
const noneYet = () => ({ day: indianDay(), now: [], n: {} });
let passed = noneYet();
try { passed = { ...passed, ...JSON.parse(localStorage.getItem(PASSED)) }; } catch {}
const keepPassed = (x) => { passed = x; try { localStorage.setItem(PASSED, JSON.stringify(x)); } catch {} };
const one = (p) => p.fam || p.id;
const suggested = (list) => {
  const day = indianDay(), n = { ...passed.n };
  if (day !== passed.day) for (const id of passed.now) n[id] = (n[id] || 0) + 1;
  keepPassed({ day, now: [...new Set([...(day === passed.day ? passed.now : []), ...list.slice(0, 4).map(one)])].slice(-80), n: Object.fromEntries(Object.entries(n).slice(-200)) });
};
const chosen = (p) => { const { [one(p)]: _, ...n } = passed.n; keepPassed({ ...passed, now: passed.now.filter((id) => id !== one(p)), n }); };
const tired = (p) => 0.85 ** Math.min(6, passed.n[one(p)] || 0);
// What this customer buys again and again, most likely now first: see habitsOf in suggest.js.
const habits = () => habitsOf(user?.habits, indianDay()).filter((h) => known([h.id]).length);
const usual = () => known(habits().map((h) => h.id)).slice(0, 12);
const usualNow = () => habits().filter((h) => h.due && !cart.has(h.id)).slice(0, 6).map((h) => [byId.get(h.id), Math.min(h.qty, byId.get(h.id).max)]);
const usualBox = () => {
  const list = usualNow();
  return list.length < 2 ? "" : `<section class="usual"><div><h2>Time for your usual?</h2><p>${list.map(([p, q]) => `${q}\u00a0x\u00a0${esc(p.name)}${p.size ? ` ${esc(p.size)}` : ""}`).join(", ")}</p></div><button type="button" class="go" data-act="usual">Add all, ${rupees(list.reduce((n, [p, q]) => n + p.price * q, 0))}</button></section>`;
};
const goesWith = (from, count) => guide.goesWith(from, { together: DB.shop.together, usual: usual().map((p) => p.id), best: DB.shop.best, tired, count }).map((p) => byId.get(picks.get(p.fam)) || p); // in the size they chose
// What this customer seems to like, from what they buy, what is in the cart and what they opened. Nothing known: undefined.
const taste = () => {
  const mine = habits(), most = mine[0]?.score || 1, from = [...mine.map((h) => [byId.get(h.id), h.score / most]), ...inCart().map(([p]) => [p, 0.7]), ...known(seen()).map((p, i) => [p, 0.5 * 0.85 ** i])];
  return from.length ? guide.tasteFor(from) : undefined;
};
const myOffers = () => { const t = taste(), n = new Map(); if (!t) return onOffer(); const all = onOffer(); for (const p of all) n.set(p, percent(p) * (0.4 + t(p)) * tired(p)); return all.sort((a, b) => n.get(b) - n.get(a)); };
// The last thing put in the cart counts most.
// Back in stock: what this customer wanted while it was finished, and hasn't bought since.
const backAgain = () => known([...wanted]).filter((p) => !cart.has(p.id));
const backShelf = () => shelf("Back in stock for you", backAgain(), `<button type="button" data-act="unwait">Clear</button>`);
const withCart = (count) => { const back = backAgain().slice(0, 3), ids = new Set(back.map(one)); return [...back, ...goesWith(inCart(), count).filter((p) => !ids.has(one(p)))].slice(0, count); };
const inCart = () => [...cart.keys()].map((id, i) => [byId.get(id), 1 + i / cart.size]);
const few = (title, list) => { if (list.length < 3) return ""; suggested(list); return shelf(title, list); };
// For a list of products, such as a category or what a search found: what goes with the main kinds in it.
const pairsWell = (list) => {
  const kinds = new Map();
  for (const p of list) { const k = guide.kindOf(p); if (!kinds.has(k) && kinds.size < 5) kinds.set(k, p); }
  const here = new Set(list.map((p) => p.fam || p.id));
  return few("Goes well with these", goesWith([...kinds.values()].map((p, i) => [p, 1 / (i + 1)]), 24).filter((p) => !here.has(p.fam || p.id)).slice(0, 12));
};
// A long mixed shelf to browse at the end of a page: what goes with the cart, what was looked at and what is usually
// bought, then best sellers, then something from every category, which starts elsewhere each day.
let feeding = [];
const feed = (shown = []) => { // shown: what the page has already
  const looked = known(seen()), from = [...inCart(), ...looked.slice(0, 8).map((p, i) => [p, 0.9 * 0.85 ** i]), ...usual().slice(0, 6).map((p, i) => [p, 0.5 * 0.9 ** i])];
  const likely = goesWith(from, 24), again = looked.filter((p) => !cart.has(p.id)), good = known(DB.shop.best);
  const shelves = DB.categories.map((c) => inCat(c.id).filter((p) => p.stock !== "out")).filter((l) => l.length), day = Math.floor(Date.now() / DAY), mixed = [];
  for (let i = 0; shelves.some((l) => i < l.length); i++) shelves.forEach((_, j) => { const l = shelves[(j + day) % shelves.length]; if (i < l.length) mixed.push(l[(i + day) % l.length]); });
  const t = taste(), own = new Set(habits().map((h) => one(byId.get(h.id)))), liked = t ? DB.products.filter((p) => p.stock !== "out" && !own.has(one(p))).map((p) => [p, t(p) * tired(p)]).filter((x) => x[1] > 0.3).sort((a, b) => b[1] - a[1]).map((x) => x[0]) : [];
  const lists = [backAgain(), likely, again, likely, liked, good, mixed], at = new Map(), all = [];
  for (let round = 0; round < DB.products.length; round++) for (const l of lists) { const i = at.get(l) || 0; if (l[i]) { all.push(l[i]); at.set(l, i + 1); } }
  const taken = new Set([...shown, ...[...cart.keys()].map((id) => byId.get(id))].map((p) => p.fam || p.id));
  feeding = oneEach(all).filter((p) => !taken.has(p.fam || p.id));
  if (from.length) suggested(feeding);
  return feeding.length < 4 ? "" : `<section class="feed"><h2>${from.length ? "You may also like" : "More from the shop"}</h2><ul class="cards">${feeding.splice(0, 12).map(card).join("")}</ul>${feeding.length ? `<button type="button" class="go plain" data-act="more">Show more</button>` : ""}</section>`;
};
// The festival that the store wishes people today, if any. trying is the one that the owner is looking at from admin.
let trying = "";
const OFF = "ganpati-wishes-off";
const wish = () => trying ? WISHES.all().find((w) => w.id === trying) : WISHES.now(...(DB.shop.wishes_off === undefined ? (localStorage.getItem(OFF) || "").split("|") : [DB.shop.wishes_off, DB.shop.wishes_dates]));
const dress = (w) => {
  document.body.dataset.wish = w?.look || "";
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.body).getPropertyValue("--sun").trim();
};
const garland = (w) => (w ? WISHES.garland(w) : toran());
// The products that the owner put at the top of the home page, in the order they were chosen.
const atTop = () => DB.products.filter((p) => p.front && p.stock !== "out").sort((a, b) => a.front - b.front);
// The offer area on the home page: the owner's own words, or else a line that is true for any discount, large or small.
const hero = () => {
  const { banner, banner_note: small, banner_to: to } = DB.shop, top = oneEach(atTop()), offers = oneEach(onOffer()).filter((p) => !top.length || p.front), c = DB.categories.find((x) => x.id === to);
  const w = wish(), line = `We deliver, or you collect.`;
  const words = w ? w.en : banner ? esc(banner) : offers.length ? "Save on your daily needs" : "From our shop to your door";
  const button = c && banner ? `<a class="go" href="#${c.id}">Shop now</a>` : offers.length && (!banner || to === "offers") ? `<a class="go" href="#offers">${top.length ? "See all offers" : "See the offers"}</a>` : "";
  const list = top.length ? top : oneEach(c && banner ? inCat(c.id) : offers.length > 1 ? offers : known(DB.shop.best).length > 4 ? known(DB.shop.best) : DB.categories.slice(0, 5).flatMap((x) => inCat(x.id).slice(0, 1)));
  const photos = list.filter((p) => p.image).slice(0, 3), drawn = list.filter((p) => !p.image).slice(0, 5);
  return `<section class="hero"${w ? ` data-day="${w.id}"` : ""}>${w ? WISHES.around(w) : ""}<div><h1>${words}</h1>${w ? `<p class="wish-hi" lang="hi">${w.hi}</p>` : ""}<p>${w && banner ? `<b>${esc(banner)}</b>${small ? `<br>${esc(small)}` : ""}` : banner && small ? esc(small) : `${banner || w || offers.length ? "" : "Groceries, snacks and everyday needs. "}${line}`}</p>${button}</div>
    <div class="hero-pic">${photos.length > (top.length ? 0 : 2) || !drawn.length ? `<div class="fan">${photos.map(productArt).join("")}</div>` : categoryArt({}, drawn)}</div></section>${garland(w)}`;
};
const home = () => `${hero()}${notices("store")}${backShelf()}${usualBox()}${shelf("Buy again", usual())}${shelf("Best sellers", known(DB.shop.best).length > 3 ? known(DB.shop.best) : [])}${byCategory()}
  ${onOffer().length ? `<div class="deals row">${shelf("Offers", myOffers(), `<a href="#offers">See all</a>`)}</div>` : ""}${feed(backAgain())}${installPanel()}`;
const byCategory = () => `<h2>Shop by category</h2><ul class="cats">${DB.categories.filter((c) => inCat(c.id).length).map((c) =>
  `<li><a href="#${c.id}"><span class="tile" style="--tint:${esc(c.tint)}">${categoryArt(c, oneEach(inCat(c.id)))}</span>${esc(c.name)}</a></li>`).join("")}</ul>`;
// Everything in the shop on one page: what suits this customer first, then the rest with "Show more".
const menuPage = () => `${rail("menu")}<h1>Full menu</h1>${feed()}${byCategory()}`;
// Every category page has the others one tap away.
const rail = (id) => `<nav class="rail" aria-label="Categories"><a href="#store">All</a>${onOffer().length ? `<a href="#offers" ${id === "offers" ? `aria-current="page"` : ""}>Offers</a>` : ""}${DB.categories.filter((c) => inCat(c.id).length).map((c) => `<a href="#${c.id}" ${c.id === id ? `aria-current="page"` : ""}>${esc(c.name)}</a>`).join("")}</nav>`;
const category = (c) => `${rail(c.id)}<h1>${esc(c.name)}</h1>${products(inCat(c.id))}${pairsWell(inCat(c.id))}`;
// Offers stand in groups, the strongest first, so every heading is true for all that is under it.
const offersPage = () => {
  const all = oneEach(onOffer()), groups = [];
  let list = [];
  for (const from of all.length < 12 ? [0] : [50, 30, 15, 0]) { // a few offers stay together, and a group of one or two joins the next
    list.push(...all.filter((p) => percent(p) >= from && !list.includes(p) && !groups.some((g) => g[1].includes(p))));
    if (list.length > 3 || (!from && list.length)) { groups.push([from ? `${from}% off or more` : groups.length ? "More savings" : "", list]); list = []; }
  }
  return `${rail("offers")}<section class="deals"><h1>Offers</h1><p>${things(all.length)} below MRP. The biggest discounts come first.</p></section>${groups.map(([title, list]) => `<section class="deal">${title && `<h2>${title}</h2>`}${grid(list)}</section>`).join("")}${feed(all)}`;
};

// ---- search ----
// How many letters differ between two words, so that "biscut" still finds biscuits.
const apart = (a, b) => {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) row = row.reduce((out, up, j) => { out.push(j ? Math.min(up + 1, out[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])) : i); return out; }, []);
  return row[b.length];
};
const match = (q) => {
  const words = q.toLowerCase().split(/\s+/), catName = Object.fromEntries(DB.categories.map((c) => [c.id, c.name]));
  const all = DB.products.map((p) => ({ p, hay: `${p.name} ${p.hi} ${catName[p.cat]} ${p.art?.[3] || ""}`.toLowerCase() }));
  const near = (w, hay) => hay.includes(w) || (w.length > 3 && hay.split(/[^\p{L}\p{M}\p{N}]+/u).some((h) => h[0] === w[0] && Math.min(apart(w, h), apart(w, h.slice(0, w.length)), apart(w, h.slice(0, w.length + 1))) <= (w.length > 5 ? 2 : 1)));
  let hits = all.filter(({ hay }) => words.every((w) => hay.includes(w)));
  const close = !hits.length;
  if (close) hits = all.filter(({ hay }) => words.every((w) => near(w, hay)));
  // Names that start with the word come first, and things that are out of stock come last.
  const rank = ({ p, hay }) => (p.stock === "out" ? 4 : 0) + (hay.startsWith(words[0]) ? 0 : ` ${p.name.toLowerCase()}`.includes(" " + words[0]) ? 1 : 2);
  return { close, list: hits.sort((a, b) => rank(a) - rank(b)).map((x) => x.p) };
};
const results = (q) => {
  const { close, list } = match(q);
  return `<h1>${list.length ? "Results for" : "Nothing for"} “${esc(q)}”</h1>${!list.length ? `<p class="sub">Try another word, or write what you need in the cart note.</p>` : `${close ? `<p class="sub">No exact match. These are close.</p>` : ""}${products(list)}${pairsWell(list.slice(0, close ? 1 : 6))}`}`;
};
// Suggestions under the search box while typing, and the last few searches before that.
const FINDS = "ganpati-finds", tips = $("suggest");
const finds = () => { try { return JSON.parse(localStorage.getItem(FINDS)) || []; } catch { return []; } };
const keepFinds = (list) => { try { localStorage.setItem(FINDS, JSON.stringify(list.slice(0, 5))); } catch {} };
const remember = (q) => { if (q.length > 1) keepFinds([q, ...finds().filter((x) => x.toLowerCase() !== q.toLowerCase())]); };
function suggest() {
  const q = $("search").value.trim();
  if (!DB.products.length) return;
  if (!q) {
    tips.innerHTML = finds().length ? `<h2>You searched for</h2><p class="chips">${finds().map((x) => `<button type="button" class="chip" data-find="${esc(x)}">${esc(x)}</button>`).join("")}</p>` : "";
  } else {
    const { close, list: all } = match(q), list = oneEach(all), low = q.toLowerCase(), cats = DB.categories.filter((c) => inCat(c.id).length && c.name.toLowerCase().split(/[^\p{L}\p{M}]+/u).some((w) => w.startsWith(low))).slice(0, 2);
    tips.innerHTML = (cats.length ? `<p class="chips">${cats.map((c) => `<a class="chip" href="#${c.id}">${esc(c.name)}</a>`).join("")}</p>` : "") + (close && list.length ? `<h2>Did you mean</h2>` : "")
      + `<ul class="lines">${list.slice(0, 6).map((p) => `<li data-card="s-${p.id}"><div class="thumb">${productArt(p)}</div><div class="what"><h3><button type="button" data-act="open" data-p="${p.id}">${esc(p.name)}</button></h3><p>${[p.size, rupees(p.price), kin(p).length > 1 && `${kin(p).length} sizes`].filter(Boolean).map(esc).join(", ")}</p></div><div class="ctl" data-ctl="${p.id}">${control(p)}</div></li>`).join("")}</ul>`
      + (list.length > 6 ? `<button type="button" class="more" data-find="${esc(q)}">See all ${list.length} results</button>` : list.length ? "" : `<p class="none">Nothing for “${esc(q)}”. Try another word.</p>`);
    $("live").textContent = list.length ? things(list.length) + " found" : "Nothing found";
  }
  tips.hidden = !tips.innerHTML;
}
const seeAll = (q) => { if (!q) return; query = q; if (match(q).list.length) remember(q); $("search").blur(); goTo("find"); };
let typed;
$("search").addEventListener("input", () => { clearTimeout(typed); typed = setTimeout(suggest, 120); });
$("search").addEventListener("focus", suggest);
$("finder").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(typed); seeAll($("search").value.trim()); });
tips.addEventListener("click", (e) => { const f = e.target.closest("[data-find]"); if (f) seeAll(f.dataset.find); else if (e.target.closest("[data-act=open], a")) remember($("search").value.trim()); });
$("finder").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !tips.hidden) { e.preventDefault(); $("search").focus(); tips.hidden = true; }
  if (!["ArrowDown", "ArrowUp"].includes(e.key) || tips.hidden) return;
  const list = [$("search"), ...tips.querySelectorAll(".chip, h3 button, .more")], i = list.indexOf(document.activeElement);
  e.preventDefault();
  list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length].focus();
});
$("finder").addEventListener("focusout", (e) => { if (e.relatedTarget && !$("finder").contains(e.relatedTarget) && !sheet.contains(e.relatedTarget)) tips.hidden = true; });
document.addEventListener("pointerdown", (e) => { if (!sheet.open && !$("finder").contains(e.target)) tips.hidden = true; });

// ---- the sheet: a product, or the cart, sliding up over the page. The phone's back button closes it. ----
const sheet = $("sheet");
let showing = null;
// "₹27.50 for 100 g", from the pack size, so packs can be compared.
const rate = (p) => {
  const m = /^([\d.]+)\s*(kg|g|ml|l|litres?|liters?)$/i.exec(p.size.trim()), big = m && /^(kg|l)/i.test(m[2]), n = m ? m[1] * (big ? 1000 : 1) : 0;
  if (!n) return "";
  const [per, words] = n >= 1000 ? [1000, /g$/i.test(m[2]) ? "1 kg" : "1 litre"] : [100, /g$/i.test(m[2]) ? "100 g" : "100 ml"];
  return n === per ? "" : `${rupees(Math.round((p.price / n) * per * 100) / 100)} for ${words}`;
};
const alike = (p) => {
  const words = new Set(p.name.toLowerCase().split(/[^\p{L}\p{N}]+/u)), score = (x) => x.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => words.has(w)).length + (x.art?.[0] === p.art?.[0] ? 1 : 0);
  return inCat(p.cat).filter((x) => !kin(p).includes(x) && x.stock !== "out").sort((a, b) => score(b) - score(a) || Math.abs(a.price - p.price) - Math.abs(b.price - p.price)).slice(0, 8);
};
const productSheet = (p) => {
  const c = DB.categories.find((x) => x.id === p.cat), facts = [["Pack", kin(p).length < 2 && esc(p.size)], ["Works out to", rate(p)], ["In the shop", `<span class="${STOCK[p.stock][0]}">${STOCK[p.stock][1]}</span>`]];
  return `<div class="s-main two" data-card="b-${p.id}" style="--tint:${tint(p)}"><div class="shelf"><div class="pic">${productArt(p, true)}</div></div><div><h2>${esc(p.name)}</h2><p class="hi" lang="hi">${esc(p.hi)}</p>
    <p class="price">${price(p)}${p.mrp > p.price ? ` <span class="off">${offer(p)}</span>` : ""}</p>${p.mrp > p.price ? `<p class="ok">You save ${rupees(p.mrp - p.price)}</p>` : ""}${kin(p).length > 1 ? sizes(p) : ""}
    <dl class="how">${facts.filter((f) => f[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl></div>
    ${few("Goes well with this", goesWith([[p, 1]], 10))}${shelf("More like this", alike(p), c ? `<a href="#${c.id}">All ${esc(c.name)}</a>` : "")}</div>
    <div class="s-foot"><div class="ctl" data-ctl="${p.id}">${control(p)}</div><a class="go plain" href="#cart" id="s-cart"></a></div>`;
};
const cartSheet = () => `<div class="s-main"><h2>Your cart</h2><ul class="lines">${lines()}</ul>${few("You may also like", withCart(10))}</div>
  <div class="s-foot stack"><p class="total"><span>Items</span><b>${rupees(total())}</b></p>${saved() > 0 ? `<p class="ok">You save ${rupees(saved())}</p>` : ""}<a class="go" href="#cart">Go to checkout</a></div>`;
function drawSheet() {
  const p = byId.get(showing.id), at = sheet.querySelector(".s-main")?.scrollTop || 0;
  sheet.className = showing.cart ? "is-cart" : "";
  sheet.setAttribute("aria-label", showing.cart ? "Your cart" : p.name);
  sheet.innerHTML = `<div class="grab"></div><button type="button" class="close" data-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>${showing.cart ? cartSheet() : productSheet(p)}<p class="sr" role="status"></p>`;
  if (showing.cart) sheet.querySelector(".s-main").scrollTop = at;
  badge();
}
// Another size of the same product was chosen: every card of it changes, on the page and in the open sheet, and so does the open sheet. The picture is the same, so it stays.
function pickSize(p) {
  picks.set(p.fam, p.id);
  const keep = (was, el) => { const pic = was.querySelector(".pic"); if (pic) el.querySelector(".pic").replaceWith(pic); };
  for (const c of document.querySelectorAll(".card")) if (c.dataset.fam === p.fam) { const t = document.createElement("template"); t.innerHTML = card(p); keep(c, t.content); c.replaceWith(t.content); }
  if (showing && !showing.cart && byId.get(showing.id)?.fam === p.fam) { const was = sheet.querySelector(".s-main"); showing.id = p.id; drawSheet(); keep(was, sheet); }
  (sheet.open ? sheet.querySelector("[role=status]") : $("live")).textContent = `${p.size}, ${rupees(p.price)}`;
}
function openSheet(next) {
  if (next.id) { keepSeen([next.id, ...seen().filter((id) => id !== next.id)]); chosen(byId.get(next.id)); }
  if (!showing) try { history.pushState({ sheet: 1 }, ""); } catch {}
  showing = next;
  drawSheet();
  if (!sheet.open) sheet.showModal();
}
const shut = () => { showing = null; sheet.close(); };
const closeSheet = () => (history.state?.sheet ? history.back() : shut());
addEventListener("popstate", () => { if (showing) shut(); });
sheet.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(); });
sheet.addEventListener("click", (e) => {
  if (e.target === sheet || e.target.closest("[data-close]")) return closeSheet();
  const a = e.target.closest("a[href]");
  if (!a) return;
  // The page takes the sheet's place in the history, so "back" returns to where the sheet was opened.
  e.preventDefault(); e.stopPropagation();
  const mine = history.state?.sheet;
  if (a.hash === location.hash) return closeSheet();
  shut();
  mine ? location.replace(a.hash) : (location.hash = a.hash);
});
// On a phone the sheet can be pulled down to close it.
let pull = null;
sheet.addEventListener("pointerdown", (e) => { if (e.target.closest(".grab")) { pull = e.clientY; e.target.setPointerCapture(e.pointerId); } });
sheet.addEventListener("pointermove", (e) => { if (pull !== null) { sheet.style.transition = "none"; sheet.style.transform = `translateY(${Math.max(0, e.clientY - pull)}px)`; } });
for (const end of ["pointerup", "pointercancel"]) sheet.addEventListener(end, (e) => { if (pull === null) return; const far = e.clientY - pull; pull = null; sheet.style.transition = sheet.style.transform = ""; if (far > 80) closeSheet(); });

// A copy of the picture flies into the cart.
function fly(from) {
  const to = [$("cartbar"), $("badge")].find((x) => x.getClientRects().length);
  if (calm.matches || !from || !to || sheet.open) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), c = from.cloneNode(true), x = b.left + Math.min(b.width / 2, 60) - a.left - a.width / 2, y = b.top + b.height / 2 - a.top - a.height / 2;
  c.classList.add("fly");
  Object.assign(c.style, { left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.height + "px" });
  document.body.append(c);
  c.animate([{ transform: "none" }, { transform: `translate(${x * 0.4}px,${Math.min(y * 0.3, 0) - 40}px) scale(.7)`, offset: 0.35 }, { transform: `translate(${x}px,${y}px) scale(.12)`, opacity: 0.5 }], { duration: 520, easing: "ease-in-out" }).finished.finally(() => c.remove());
}

// ---- cart and orders ----
const forDelivery = (o) => o.address !== ""; // "" means the customer collects it
const feeLine = (fee) => (fee ? `<p class="fee"><span>Delivery charge</span><span>${rupees(fee)}</span></p>` : "");
const oneMilk = () => cart.size === 1 && [...cart].every(([id, q]) => q === 1 && byId.get(id)?.milk); // a milk packet alone costs less to deliver
const toDeliver = () => (oneMilk() ? DB.shop.feeMilk : DB.shop.fee);
const fee = () => (deliver && cart.size ? toDeliver() : 0); // added to the cart's total only when we deliver
const PAY = { cod: "Cash on delivery", upi: "UPI in advance", khata: "Udhaar" };
const payName = (o) => (o.pay === "cod" && !forDelivery(o) ? "Cash at the shop" : PAY[o.pay]) + (o.pay === "upi" ? (o.paid || o.status === "done" ? ", paid" : ", not confirmed yet") : "");
const howLines = (o) => `<dl class="how">${o.address === null ? "" : `<div><dt>${o.address ? "Deliver to" : "Collect"}</dt><dd>${o.address ? esc(o.address) : "From the shop"}</dd></div>`}<div><dt>Payment</dt><dd>${payName(o)}</dd></div></dl>`;
// Written for the shop to read at a glance: *...* is bold in WhatsApp, and an empty line separates the parts.
const waLink = (o) => {
  const parts = [
    [`*${o.edited ? "CHANGED ORDER" : "ORDER"} ${o.no}*`, ...(o.edited ? ["Use this list, not the earlier one."] : [])],
    [`*${user.name}*`, user.phone],
    o.items.length && ["*Items*", ...o.items.map((i) => `*${i.qty} x* ${i.name}${i.size ? `, ${i.size}` : ""} (${rupees(i.price)} each) = ${rupees(i.price * i.qty)}`)],
    o.items.length && [...(o.fee ? [`Delivery charge = ${rupees(o.fee)}`] : []), `*TOTAL = ${rupees(o.total)}*`],
    [`*Payment:* ${payName(o)}`],
    o.address !== null && (o.address ? ["*Deliver to:*", o.address] : ["*Customer will collect it from the shop*"]),
    o.note && ["*Note:*", o.note],
  ];
  const lines = parts.filter(Boolean).map((x) => x.join("\n"));
  return `https://wa.me/${DB.shop.whatsapp}?text=${encodeURIComponent(lines.join("\n\n")).replace(/'/g, "%27")}`;
};
// In the same tab, because browsers often block a new one after a wait. Inside a frame (the test page) only a new tab can open it.
const openChat = (link) => { if (window.top === window) location.href = link; else window.open(link, "_blank", "noopener"); };
const pickChat = () => (DB.shop.whatsapp ? "" : " WhatsApp will ask you to pick the shop's chat.");
const radio = (name, value, now, label, hint) => `<label class="pick"><input type="radio" name="${name}" value="${value}" ${value === now ? "checked" : ""}><span>${label}${hint ? `<small>${hint}</small>` : ""}</span></label>`;
// When an order placed at that moment arrives, in Indian time whatever the phone is set to. "" = the owner gave no time.
const oclock = (t) => `${+t.slice(0, 2) % 12 || 12}${t.endsWith(":00") ? "" : t.slice(2)}\u00a0${t < "12" ? "am" : "pm"}`;
const arrives = (at = Date.now()) => {
  const { deliver_at: then, order_by: last } = DB.shop;
  return then && { today: new Date(at + 19800000).toISOString().slice(11, 16) < (last || then), last: oclock(last || then), then: oclock(then) };
};
const arriving = () => {
  const a = !editing && !DB.shop.closed && arrives();
  return a ? `<p class="eta">${a.today ? `Order by ${a.last} to get it <b>today around ${a.then}</b>` : `Order now to get it <b>tomorrow around ${a.then}</b>`}</p>` : "";
};
// Where to deliver. If the shop has a list of delivery points, one tap is enough; anyone else types an address.
let elsewhere = false;
const whereTo = () => {
  const points = DB.shop.points || [], now = points.includes(address) ? address : address || elsewhere || !points.length ? "?other" : "";
  return `${points.length ? `<fieldset><legend>Where should we deliver?</legend>${points.map((x) => radio("point", esc(x), esc(now), esc(x))).join("")}${radio("point", "?other", now, "Somewhere else")}</fieldset>` : ""}
  ${now === "?other" ? `<label for="address">Delivery address</label><textarea id="address" rows="3" maxlength="300" autocomplete="street-address" placeholder="House, street, area, landmark">${esc(address)}</textarea>` : ""}`;
};
const checkout = () => `<fieldset><legend>How do you want it?</legend>${radio("deliver", "yes", deliver ? "yes" : "no", "Deliver it", toDeliver() ? `${rupees(toDeliver())} delivery charge${oneMilk() && DB.shop.feeMilk < DB.shop.fee ? " for one milk packet" : ""}` : "")}${radio("deliver", "no", deliver ? "yes" : "no", "I'll collect it")}</fieldset>
  ${deliver ? arriving() + whereTo() : ""}
  <p class="fee paying"><span>Payment</span><b>${payName({ pay: "cod", address: deliver ? "x" : "" })}</b></p>`;
const lines = () => [...cart.keys()].map((id) => {
  const p = byId.get(id), q = cart.get(id);
  return `<li data-card="c-${id}"><div class="thumb">${productArt(p)}</div><div class="what"><h3>${esc(p.name)}</h3><p>${esc(p.size)}${p.size ? ", " : ""}${rupees(p.price)} each</p></div>
      <div class="ctl">${control(p)}</div><b class="sum">${rupees(p.price * q)}</b></li>`;
}).join("");
const cartPage = () => {
  const news = cartNews ? `<p class="notice" role="status">${esc(cartNews)}</p>` : "";
  cartNews = "";
  const title = editing ? `Change order ${editing.no}` : "Your cart", keep = `<p class="links"><button type="button" data-act="keep">Keep the order as it was</button></p>`;
  if (editing && !cart.size) return `<h1>${title}</h1>${news}<div class="empty"><p>An order needs at least one item. To cancel it, message the shop.</p><a class="go" href="#store">Browse the store</a>${keep}</div>`;
  if (!cart.size) return `<h1>Your cart</h1>${news}<div class="empty"><p>Your cart is empty.</p><a class="go" href="#store">Browse the store</a></div>`;
  return `<h1>${title}</h1>${news}<div class="cart"><div><ul class="lines">${lines()}</ul>${few("You may also like", withCart(12))}</div>
  <aside class="bill">${fee() ? `<p class="fee"><span>Items</span><span>${rupees(total())}</span></p>` : ""}${feeLine(fee())}<p class="total"><span>Total</span><b>${rupees(total() + fee())}</b></p>${DB.pricesChecked ? "" : `<p class="hint" id="sample">Prices are being updated. The shop will confirm your total.</p>`}${saved() > 0 ? `<p class="ok">You save ${rupees(saved())}</p>` : ""}
    ${checkout()}
    <label for="note">Anything else?</label><textarea id="note" rows="3" maxlength="300" placeholder="A brand, a size, something not listed">${esc(note)}</textarea>
    ${DB.shop.closed ? `<p class="notice">${closedText()}</p>` : user ? `<button type="button" class="go" data-act="place">${editing ? "Save changes and send" : "Place order on WhatsApp"}</button><p class="error" id="error" role="alert"></p><p class="hint">${editing ? "Uses today's prices. WhatsApp opens with the new list. Press send there." : `WhatsApp opens with your order typed. Press send there.${DB.shop.editMinutes ? ` You can change it for ${DB.shop.editMinutes} ${DB.shop.editMinutes === 1 ? "minute" : "minutes"}.` : ""}`}</p>`
      : `<button type="button" class="go" data-act="login">Log in to order</button><p class="hint">New here? Make a free account with your name and WhatsApp number. Your cart stays as it is.</p>`}
    ${editing ? keep : `<p class="links"><button type="button" data-act="clear">Empty cart</button></p>`}</aside></div>`;
};
// Mobile numbers in one form, however they were typed: 91..., 0... or with spaces. Other numbers stay as they are.
const mobile = (v) => v.replace(/(^|\D)(?:\+?91[\s-]*|0)?([6-9]\d{4})[\s-]?(\d{5})(?!\d)/g, "$1+91-$2$3");
const STATUS = { new: "Placed", done: "Paid", cancelled: "Cancelled" };
const clock = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const lackList = (o) => o.lacks.map((l) => `${l.qty} x ${esc(l.name)}${l.size ? ` ${esc(l.size)}` : ""}`).join(", "); // what the shop didn't have
// Only a new customer can send a waiting order again: they can't order more until the shop has seen its message.
const orderCard = (o) => `<li class="order"><div class="order-top"><h2>Order ${o.no}</h2><span class="status ${o.status}">${STATUS[o.status]}</span></div><p class="sub">${when(o.created)}</p>
  <ul>${o.items.map((i) => `<li><span>${esc(i.name)} <span class="size">${esc(i.size)} × ${i.qty}</span></span><b>${rupees(i.price * i.qty)}</b></li>`).join("")}</ul>
  ${o.lacks.length ? `<p class="notice"><b>Not available:</b> ${lackList(o)}. ${o.status === "new" ? "It is taken off your total." : ""}</p>` : ""}${o.note ? `<p class="size">${esc(o.note)}</p>` : ""}${feeLine(o.fee)}<p class="total"><span>Total</span><b>${rupees(o.total)}</b></p>${howLines(o)}
  <p class="links">${o.items.length ? `<button type="button" data-act="again" data-no="${o.no}">Order again</button>` : ""}${o.status === "cancelled" ? "" : `${o.status === "new" && !user.verified ? `<a href="${waLink(o)}" target="_blank" rel="noopener">Send on WhatsApp</a>` : ""}${Date.now() < o.until ? `<button type="button" data-act="edit" data-no="${o.no}">Change order (until ${clock(o.until)})</button>` : ""}${o.pay === "upi" && !o.paid && o.status === "new" && upi ? `<button type="button" data-act="payNow" data-no="${o.no}">Pay by UPI</button>` : ""}`}</p></li>`;
const placedPage = (o) => `<div class="done"><h1>Order ${o.no} is ${o.edited ? "changed" : "saved"}</h1><p>${o.edited ? "Press send in WhatsApp, so the shop gets the new list." : "Press send in WhatsApp, so the shop starts on it."}${user && !user.verified ? ` <b>Send it from ${user.phone}.</b> The shop packs your order only after it arrives from this number.` : ""}${pickChat()}</p>${forDelivery(o) && arrives() ? `<p class="eta">We bring it <b>${arrives(o.created * 1000).today ? "today" : "tomorrow"} around ${arrives().then}</b></p>` : ""}
  <a class="go" href="${waLink(o)}" target="_blank" rel="noopener">Open WhatsApp</a></div>`;
// The QR code is made on this device. Nothing here can see whether the money arrived: the shop checks its UPI app.
async function showPay(o, what = "Order " + o.no) {
  if (!window.qrcode) await new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"), { src: "qr.js", onload: ok, onerror: () => no(new Error("Check your internet and try again.")) })));
  const link = "upi://pay?" + Object.entries({ pa: upi, pn: "Ganpati Mart", am: o.total.toFixed(2), cu: "INR", tn: what }).map(([k, v]) => `${k}=${encodeURIComponent(v).replace("%40", "@")}`).join("&");
  const qr = qrcode(0, "M");
  qr.addData(link); qr.make();
  const d = $("pay");
  d.innerHTML = `<h2>Pay ${rupees(o.total)}</h2><p>Scan with any UPI app. The amount is filled in.</p><div class="qr" role="img" aria-label="UPI QR code for ${rupees(o.total)}">${qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true })}</div>
    <p>On this phone? <a href="${esc(link)}">Open your UPI app</a>, or pay to this UPI ID:</p><p class="upi"><b>${esc(upi)}</b><button type="button" class="btn" data-copy="${esc(upi)}">Copy</button></p>
    <p class="hint">After paying, send the payment screenshot to the shop on WhatsApp. Your order shows as paid once the shop has checked it.</p><button type="button" class="go" data-close>Done</button>`;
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
const privacy = `<details class="privacy"><summary>What the shop keeps about you</summary><p>Your name, mobile number, delivery address and orders. The shop uses them to deliver your orders and keep its accounts, and to suggest things you may like. What is often bought together is shown to everyone, without names. The shop also keeps which finished products you wanted. The products you open, and the suggestions you pass by, are remembered on this phone only. The shop also sees whether you have the app. Other customers can't see them. Your PIN is stored scrambled, so the shop can't read it. To correct something, or to ask about your details, message the shop.</p></details>`;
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
  ? `<p>Puts Ganpati Mart on your home screen. It's free and takes almost no space.</p><button type="button" class="go" data-act="install">Install</button>`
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
  const o = offered(), page = location.hash.slice(1), calmPage = !["cart", "account", "admin"].includes(page) && !justPlaced && !$("pay").open && !sheet.open && !document.activeElement?.matches("input, textarea, select");
  if (installed() || !document.querySelector("link[rel=manifest]") || !$("getapp").hidden || !calmPage || document.hidden || Date.now() < (o.next || 0)) return;
  if (!installer && !(isApple && !inOtherApp && !o.have && !user?.app)) return;
  $("getapp").innerHTML = `<img src="icons/192.png" width="56" height="56" alt=""><div><h2>Get the Ganpati Mart app</h2><p>${installer ? "Opens in one tap. Free, and takes almost no space." : "Tap the Share button, then <b>Add to Home Screen</b>. It's free."}</p></div>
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
const dayOf = (t) => new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
// Unpaid entries as one line a day, with only the date and that day's total. Tapping it opens what was bought. Admin uses this too.
const perDay = (due) => {
  const days = new Map();
  for (const d of due) { const k = Math.floor((d.created + 19800) / 86400); days.set(k, [...(days.get(k) || []), d]); }
  return [...days.values()].map((list) => ({ day: dayOf(list[0].created), list, sum: list.reduce((s, d) => s + d.amount, 0) }));
};
const dayRows = (due, end = () => "") => `<ul class="days">${perDay(due).map((x) => `<li><details><summary><span>${x.day}</span><b>${rupees(x.sum)}</b></summary>${x.list.map((d) => `<div><span>${d.kind === "order" ? `Order ${d.id}` : "Added by the shop"}<span class="size">${esc(d.note || "Old hisab")}</span></span><span>${rupees(d.amount)}${end(d)}</span></div>`).join("")}</details></li>`).join("")}</ul>`;
// What the customer has not paid yet, so both sides see the same numbers.
const khataPanel = (h) => !(user.khataLink || h?.due.length || h?.extra > 0) ? "" : `<div class="panel khata"><h2>Your hisab</h2>${!h ? `<p>It can't be shown right now. Try again later.</p>` : `<p class="total"><span>${h.owes < 0 ? "Advance with the shop" : "Total to pay"}</span><b>${rupees(Math.abs(h.owes))}</b></p>
  ${h.upi ? `<button type="button" class="go" data-act="pay-khata">Pay by UPI</button>` : ""}${h.owes > 0 ? `<p class="hint">Already paid? It clears here once the shop has marked it.</p>` : ""}
  ${h.due.length ? `<details><summary>See what is unpaid</summary>${dayRows(h.due)}${h.extra > 0 ? `<p class="fee"><span>Already received</span><span>− ${rupees(h.extra)}</span></p>` : ""}</details>` : ""}
  ${h.paid.length ? `<details><summary>Your payments</summary><ul>${h.paid.map((p) => `<li><span>${dayOf(p.created)}</span><b>${rupees(p.amount)}</b></li>`).join("")}</ul></details>` : ""}`}
  ${user.khataLink ? `<p class="links"><a href="${esc(user.khataLink)}" target="_blank" rel="noopener">See your Khatabook account</a></p>` : ""}</div>`;
let myHisab = null;
const accountPage = async () => {
  if (!user) return loginPage() + installPanel();
  myHisab = await api("GET", "/khata").catch((e) => { if (e.status === 401) throw e; return null; });
  return `<div class="panel"><h1>${esc(user.name)}</h1><p class="sub">${mobile(user.phone)}</p>
  <p class="links"><a href="#orders">Your orders</a><button type="button" data-act="logout">Log out</button></p></div>
  ${khataPanel(myHisab)}
  ${installPanel()}
  <form class="panel" id="me"><h2>Your details</h2><label for="m-name">Name</label><input id="m-name" name="name" maxlength="60" autocomplete="name" value="${esc(user.name)}" required>
  <label for="m-address">Delivery address</label><textarea id="m-address" name="address" rows="3" maxlength="300" autocomplete="street-address">${esc(user.address)}</textarea>
  <p class="error" role="alert"></p><button class="go">Save</button></form>
  <form class="panel" id="pin"><h2>Change PIN</h2><label for="p-old">Current PIN</label><input id="p-old" name="old" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="current-password" required>
  <label for="p-new">New PIN</label><input id="p-new" name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" title="6 digits" autocomplete="new-password" required>
  <p class="error" role="alert"></p><button class="go">Change PIN</button></form><div class="panel">${privacy}</div>`;
};
const showUser = () => { $("who").textContent = user ? "Account" : "Log in"; };

// ---- showing pages ----
let turn = 0;
async function render() {
  const mine = ++turn, page = location.hash.slice(1), q = page === "find" ? query : "";
  document.body.classList.toggle("is-admin", page === "admin");
  if (page === "admin") trying = "";
  dress(page === "admin" ? null : wish());
  // The owner can put admin on the home screen as its own app. iPhones allow order alerts only there.
  const app = document.querySelector("link[rel=manifest]"), file = page === "admin" ? "admin.webmanifest" : "app.webmanifest";
  if (app && app.getAttribute("href") !== file) app.href = file;
  if (page === "admin") return openAdmin();
  const c = DB.categories.find((x) => x.id === page);
  const nav = ["cart", "orders", "account"].includes(page) ? page : "store";
  let html;
  try {
    html = q ? results(q) : page === "offers" && onOffer().length ? offersPage() : page === "menu" ? menuPage() : page === "cart" ? cartPage() : page === "orders" ? await ordersPage() : page === "account" ? await accountPage() : c ? category(c) : home();
  } catch (e) {
    if (e.status === 401) { user = null; showUser(); html = needLogin("orders"); } else html = `<div class="empty"><p>${esc(e.message)}</p><button type="button" class="go" data-act="retry">Try again</button></div>`;
  }
  if (mine !== turn) return; // the visitor has already moved on
  $("view").innerHTML = html.startsWith(`<section class="hero"`) ? html : notices(page) + html;
  const here = $("view").querySelector(".rail [aria-current]");
  if (here) here.parentElement.scrollLeft = here.offsetLeft - (here.parentElement.clientWidth - here.offsetWidth) / 2;
  document.title = `${q ? "Search" : { cart: "Your cart", orders: "Your orders", account: "Account", offers: "Offers", menu: "Full menu" }[page] || c?.name || "Shop groceries"} | Ganpati Mart`;
  document.querySelectorAll("[data-nav]").forEach((a) => a.dataset.nav === nav ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  badge();
}
function badge() {
  const n = count(), page = location.hash.slice(1), bar = $("cartbar");
  if (n > Number($("badge").textContent) && !calm.matches) $("badge").animate([{ transform: "scale(1)" }, { transform: "scale(1.45)" }, { transform: "scale(1)" }], { duration: 260, easing: "ease-out" });
  $("badge").hidden = !n;
  $("badge").textContent = n;
  bar.hidden = !n || ["cart", "orders", "account", "admin"].includes(page);
  bar.firstElementChild.textContent = `${things(n)}, ${rupees(n ? total() : 0)}`;
  const inSheet = $("s-cart");
  if (inSheet) { inSheet.hidden = !n; inSheet.textContent = `View cart (${n})`; }
}
function openAdmin() {
  document.title = "Admin | Ganpati Mart";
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
  async usual() {
    const list = usualNow();
    for (const [p, q] of list) cart.set(p.id, q);
    save(); badge(); await render(); $("view").focus({ preventScroll: true });
    $("live").textContent = `${things(list.length)} added to your cart`;
  },
  async unwait() {
    const drop = backAgain().map((p) => p.id);
    for (const id of drop) wanted.delete(id);
    save();
    if (user) api("PUT", "/waits", { drop }).catch(() => {});
    await render(); $("view").focus({ preventScroll: true });
  },
  login: () => { afterLogin = "cart"; goTo("account"); },
  mode: (b) => { mode = b.dataset.mode; const phone = $("f-phone").value; $("view").innerHTML = notices() + loginPage(); $("f-phone").value = phone; $("view").querySelector(`[data-mode=${mode}]`).focus(); },
  clear: (b) => { if (sure(b, "Tap again to empty")) { emptyCart(); render(); $("view").focus(); } },
  async place(b) {
    b.disabled = true;
    try {
      const body = { items: [...cart].map(([id, qty]) => ({ id, qty })), note: note.trim(), deliver, address };
      // The same cart keeps the same key until it is saved, so trying again can never order twice.
      const same = JSON.stringify(body);
      if (sent?.same !== same || sent.at < Date.now() - 3600000) sent = { same, key: crypto.randomUUID(), at: Date.now() };
      save(); // kept, so that it holds even if the page is reloaded
      const { order } = await api(editing ? "PUT" : "POST", "/orders" + (editing ? "/" + editing.no : ""), { ...body, key: sent.key, seen: Math.round((total() + fee()) * 100) / 100 });
      sent = null;
      justPlaced = order;
      if (order.address) user.address = order.address;
      if (editing) stopEdit(); else emptyCart();
      badge();
      loadShop().catch(() => {});
      api("GET", "/me").then((r) => { if (r.user) { user = r.user; wanted = new Set(user.waits); } }).catch(() => {}); // "Buy again" now knows this order too
      goTo("orders");
      // Show the saved order first, so it is there, with its own WhatsApp button, when they come back.
      for (let i = 0; i < 15 && !document.querySelector(".done"); i++) await new Promise((ok) => setTimeout(ok, 100));
      openChat(waLink(order));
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
    editing = { no: o.no, held: o.items.map((i) => [i.id, i.qty]), was: { cart: [...cart], note, deliver, address } };
    cart = new Map(editing.held); note = o.note; deliver = forDelivery(o); address = o.address || address;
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
  more(b) {
    const list = b.previousElementSibling, first = list.children.length;
    list.insertAdjacentHTML("beforeend", feeding.splice(0, 12).map(card).join(""));
    if (!feeding.length) b.remove();
    list.children[first]?.querySelector("h3 button").focus({ preventScroll: true });
  },
  async older(b) {
    b.disabled = true;
    const r = await api("GET", "/orders?before=" + orders.at(-1).no);
    orders.push(...timed(r.orders));
    $("view").querySelector(".orders").insertAdjacentHTML("beforeend", r.orders.map(orderCard).join(""));
    r.more ? (b.disabled = false) : b.remove();
  },
  "pay-khata": () => { upi = myHisab.upi; return showPay({ total: myHisab.owes }, "Hisab"); },
  payNow: (b) => showPay(orders.find((x) => x.no === +b.dataset.no)),
  async install() { const p = installer; installer = null; await p.prompt(); render(); },
  async logout() { await api("POST", "/logout", {}); signedOut(); },
};
function signedOut() { user = null; elsewhere = false; editing = null; justPlaced = null; sent = null; who = ""; mode = "login"; deliver = true; address = ""; upi = ""; orders = []; emptyCart(); wanted.clear(); keepFinds([]); keepSeen([]); keepPassed(noneYet()); showUser(); goTo("store"); }
const markApp = () => { if (installed() && user && !user.app) api("POST", "/app", {}).then(() => { if (user) user.app = true; }).catch(() => {}); };
// On a shared phone, the next person must not get the last person's address, note or half-changed order.
// What was wanted on this phone before logging in joins what the server knows.
async function keepWaits() {
  if (!user) return;
  const add = [...wanted];
  wanted = new Set([...(user.waits || []), ...add]);
  if (add.length) await api("PUT", "/waits", { add }).catch(() => {});
}
const useAddress = () => {
  if (!user) return;
  if (who && who !== user.phone) { if (editing) stopEdit(); address = note = ""; sent = null; wanted.clear(); keepFinds([]); keepSeen([]); keepPassed(noneYet()); }
  who = user.phone; address ||= user.address;
  save();
};

const press = async (e) => {
  const b = e.target.closest("[data-act]"), area = e.currentTarget;
  if (!b || document.body.classList.contains("is-admin")) return;
  const { act, p: id } = b.dataset;
  if (act === "open") return openSheet({ id });
  if (actions[act]) { try { await actions[act](b); } catch (err) { b.textContent = err.message; } return; }
  const p = byId.get(id);
  if (act === "size") {
    const same = () => [...area.querySelectorAll('[data-act="size"]')].filter((x) => x.dataset.p === id), i = same().indexOf(b);
    pickSize(p);
    return same()[i]?.focus({ preventScroll: true });
  }
  if (act === "want") {
    const on = !wanted.has(id);
    on ? wanted.add(id) : wanted.delete(id);
    (sheet.open ? sheet.querySelector("[role=status]") : $("live")).textContent = on ? `${p.name} will be at the top of the store when it's back` : `Not waiting for ${p.name} any more`;
    if (user) api("PUT", "/waits", { [on ? "add" : "drop"]: [id] }).catch(() => {});
  }
  else {
    const q = Math.min(p.max, (cart.get(id) || 0) + (act === "add" ? 1 : -1));
    q > 0 ? cart.set(id, q) : cart.delete(id);
    (sheet.open ? sheet.querySelector("[role=status]") : $("live")).textContent = q > 0 ? `${p.name}: ${q} in cart` : `${p.name} removed`;
  }
  save();
  const from = b.closest("[data-card]")?.querySelector(".pic>*, .thumb>*");
  for (const slot of document.querySelectorAll("[data-ctl]")) if (slot.dataset.ctl === id) slot.innerHTML = control(p);
  badge();
  if (act === "add") { chosen(p); fly(from); }
  if (showing?.cart) cart.size ? drawSheet() : closeSheet();
  if (location.hash === "#cart") await render();
  // Keep keyboard focus on the same product after its buttons are redrawn.
  const same = [...area.querySelectorAll("[data-ctl] [data-act], .lines [data-act]")].filter((x) => x.dataset.p === id && x.dataset.act !== "open" && !x.disabled);
  const next = same.find((x) => x.dataset.act === act) || same[0] || (area === $("view") ? area : null);
  next?.focus({ preventScroll: true });
  if (!calm.matches) next?.parentElement.querySelector("b")?.animate([{ transform: "scale(1.5)" }, { transform: "none" }], { duration: 180, easing: "ease-out" });
};
for (const area of [$("view"), sheet, tips]) area.addEventListener("click", press);
$("view").addEventListener("input", (e) => { if (["note", "address"].includes(e.target.id)) { e.target.id === "note" ? (note = e.target.value) : (address = e.target.value); save(); } });
$("view").addEventListener("change", async (e) => {
  if (e.target.id === "sort") { sift.sort = e.target.value; return resift(); }
  const { name, value } = e.target;
  if (e.target.type !== "radio" || !["deliver", "point"].includes(name)) return;
  if (name === "deliver") deliver = value === "yes";
  else { elsewhere = value === "?other"; address = elsewhere ? "" : value; }
  save();
  await render();
  $("view").querySelector(name === "point" && elsewhere ? "#address" : `[name=${name}]:checked`).focus({ preventScroll: true });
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
      mode = "login"; showUser(); useAddress(); await keepWaits(); markApp();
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
const go = async () => {
  clearTimeout(typed);
  sift = { sort: location.hash === "#offers" ? "off" : "", offer: false, stock: false };
  $("search").value = location.hash === "#find" ? query : ""; $("suggest").hidden = true; if (location.hash !== "#orders") justPlaced = null;
  scrollTo(0, 0);
  if (["#cart", "#account", "#admin"].includes(location.hash) || justPlaced) $("getapp").hidden = true;
  if (location.hash === "#orders" && user) $("view").innerHTML = notices() + skeleton("orders");
  await render();
  if (!calm.matches && !document.body.classList.contains("is-admin") && !$("view").querySelector(".hero")) $("view").animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "ease-out" });
};
addEventListener("hashchange", async () => {
  if (location.hash !== "#account") afterLogin = "";
  await go();
  if (!document.body.classList.contains("is-admin")) $("view").focus({ preventScroll: true });
});
// A link to the page you are already on doesn't fire hashchange, so it clears the search here.
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  // With something in it, the cart slides up over the page instead of replacing it.
  if (a?.matches(".dock [data-nav=cart], .cartbar") && count() && !editing && location.hash !== "#cart") { e.preventDefault(); return openSheet({ cart: true }); }
  if (a && a.hash === (location.hash || "#store")) { e.preventDefault(); go(); }
});

if (location.hash !== "#admin") { dress(wish()); $("view").innerHTML = skeleton(location.hash.slice(1)); }
(async () => {
  if (window.localServer) await window.localServer;
  try {
    const [me] = await Promise.all([api("GET", "/me"), loadShop()]);
    user = me.user;
    if (user) mode = "login";
    useAddress();
    await keepWaits();
    showUser();
    markApp();
    await render();
  } catch (e) {
    if (location.hash === "#admin") return render();
    $("view").innerHTML = `<div class="empty"><p>${esc(e.message)}</p><button type="button" class="go" data-act="retry">Try again</button></div>`;
  }
})();
