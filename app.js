const $ = (id) => document.getElementById(id);
const KEY = "ganpati-list";
const items = SHELVES.flatMap((s) => s.items);

let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
const qty = new Map(items.map(([en]) => [en, Number(saved.qty?.[en]) || 0]));
$("note").value = saved.note || "";

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const amount = (n, unit) =>
  `${n} ${unit === "litre" && n > 1 ? "litres" : unit === "packet" && n > 1 ? "packets" : unit === "pcs" && n === 1 ? "pc" : unit}`;

// Shop details
document.querySelectorAll("[data-shop]").forEach((dd) => {
  const key = dd.dataset.shop;
  const value = SHOP[key];
  if (!value) dd.append(el("span", { className: "todo", textContent: "to be added" }));
  else if (key === "phone") dd.append(el("a", { href: "tel:" + value.replace(/[^\d+]/g, ""), textContent: value }));
  else dd.textContent = value;
});
const waNumber = SHOP.whatsapp.replace(/\D/g, "");
$("hint").textContent =
  (waNumber ? "" : "WhatsApp will ask you to pick the shop's chat. ") +
  "Prices aren't shown here, so ask for the total when you send.";

// Shelves
const rows = new Map();
for (const shelf of SHELVES) {
  const list = el("ul");
  for (const [en, hi, unit, step] of shelf.items) {
    const minus = el("button", { type: "button", className: "minus", textContent: "−", ariaLabel: `Less ${en}` });
    const plus = el("button", { type: "button", className: "plus", textContent: "+", ariaLabel: `Add ${en}` });
    const out = el("output");
    const row = el("li", { className: "item" },
      el("div", { className: "name" }, en, el("span", { lang: "hi", textContent: hi })),
      el("div", { className: "step" }, minus, out, plus));
    const change = (by) => {
      qty.set(en, Math.max(0, qty.get(en) + by));
      if (!qty.get(en)) plus.focus({ preventScroll: true }); // minus is about to hide
      $("status").textContent = "";
      render();
    };
    minus.onclick = () => change(-step);
    plus.onclick = () => change(step);
    rows.set(en, { row, out, unit });
    list.append(row);
  }
  $("shelves").append(el("section", { className: "shelf" },
    el("h3", {}, shelf.en, el("span", { lang: "hi", textContent: shelf.hi })), list));
}

const chosen = () => items.filter(([en]) => qty.get(en) > 0);
const message = () => {
  const note = $("note").value.trim();
  return ["Hello Ganpati Store, my list:",
    ...chosen().map(([en, , unit]) => `- ${en}: ${amount(qty.get(en), unit)}`),
    ...(note ? ["Also: " + note] : [])].join("\n");
};

function render() {
  for (const [en, { row, out, unit }] of rows) {
    row.classList.toggle("on", qty.get(en) > 0);
    out.textContent = qty.get(en) ? amount(qty.get(en), unit) : "";
  }
  const picked = chosen();
  $("slip-items").replaceChildren(...picked.map(([en, , unit]) =>
    el("li", {}, en, el("b", { textContent: amount(qty.get(en), unit) }))));
  $("slip-empty").hidden = picked.length > 0;
  const nothing = !picked.length && !$("note").value.trim();
  for (const id of ["send", "copy", "clear"]) $(id).disabled = nothing;
  $("slip-bar").hidden = !picked.length;
  $("slip-bar").replaceChildren(
    el("span", { textContent: `${picked.length} ${picked.length === 1 ? "item" : "items"}` }),
    el("span", { textContent: "See your list" }));
  try { localStorage.setItem(KEY, JSON.stringify({ qty: Object.fromEntries(qty), note: $("note").value })); } catch {}
}

$("note").oninput = render;
$("send").onclick = () =>
  window.open(`https://wa.me/${waNumber}?text=${encodeURIComponent(message())}`, "_blank", "noopener");
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(message());
    $("status").textContent = "List copied.";
  } catch {
    $("status").textContent = "Couldn't copy. Try sending on WhatsApp instead.";
  }
};
$("clear").onclick = () => {
  qty.forEach((_, en) => qty.set(en, 0));
  $("note").value = "";
  render();
  $("status").textContent = "List cleared.";
  $("slip").focus({ preventScroll: true });
};
render();
