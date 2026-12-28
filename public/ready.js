// Ready photos the owner can check and use, and the screen for that. Loaded only when the owner opens it.
// Product id -> barcode; the photo is ready/<barcode>.webp. Where they come from: ready/CREDITS.txt
const READY = {
  "lays-classic-salted": "8901491001021",
  "lays-indias-magic-masala": "06231512",
  "haldirams-aloo-bhujia": "8904004400694",
  "haldirams-moong-dal": "8904063200136",
  "kurkure-masala-munch": "8901491361026",
  "bingo-mad-angles-achaari-masti": "8901725017903",
  "act-ii-butter-popcorn": "8901512541901",
  "amul-taaza-toned-milk": "8901262150217",
  "britannia-sandwich-bread": "8901063342026",
  "amul-masti-dahi": "8901262200011",
  "amul-fresh-paneer": "8901262180115",
  "amul-butter": "8901262010016",
  "amul-cheese-slices": "8901262020015",
  "parle-g-gold": "8901719124143",
  "britannia-marie-gold": "8901063136670",
  "oreo-vanilla-cream": "7622201756697",
  "britannia-toastea-rusk": "8901063325364",
  "britannia-good-day-butter": "8901063092686",
  "sunfeast-dark-fantasy-choco-fills": "8901725118457",
  "aashirvaad-whole-wheat-atta": "8901725121129",
  "india-gate-basmati-rice": "8908014100292",
  "tata-sampann-toor-dal": "8904043926216",
  "tata-sampann-moong-dal": "8904043926322",
  "tata-sampann-chana-dal": "8904043926643",
  "fortune-besan": "8906007285018",
  "fortune-kachi-ghani-mustard-oil": "8906007280952",
  "fortune-sunlite-sunflower-oil": "8906007280272",
  "amul-pure-ghee": "8901262030144",
  "tata-salt": "8904043901015",
  "everest-tikhalal-chilli-powder": "8901786391011",
  "mdh-garam-masala": "8902167000126",
  "mdh-chana-masala": "8902167000089",
  "coca-cola": "8901764012778",
  "thums-up-can": "8901764041259",
  "sprite": "8907525040110",
  "real-mango-juice": "8901207024559",
  "frooti": "8902579103170",
  "bisleri-water": "8906017290040",
  "cadbury-dairy-milk-silk": "8901233028859",
  "nestle-kitkat": "8901058868036",
  "cadbury-5-star": "7622201150419",
  "amul-dark-chocolate": "8901262070454",
  "haldirams-soan-papdi": "8904004405316",
  "haldirams-gulab-jamun": "8904063210012",
  "tata-tea-gold": "8901052000906",
  "red-label-tea": "8901030406249",
  "nescafe-classic": "89009765",
  "bru-instant-coffee": "8901030986888",
  "lipton-green-tea": "8901030781070",
  "bournvita": "8901233020341",
  "maggi-2-minute-masala-noodles": "8901058851656",
  "bambino-vermicelli": "8904287001069",
  "knorr-tomato-soup": "8901030900105",
  "quaker-oats": "8901491103794",
  "kissan-tomato-ketchup": "8901030699085",
  "dabur-honey": "8901207035364",
  "kissan-mixed-fruit-jam": "8901030831706",
  "mothers-recipe-mango-pickle": "8906001050698",
  "chings-green-chilli-sauce": "8901595852338",
  "dettol-original-soap": "8901396602071",
  "lux-rose-soap": "8901030539749",
  "colgate-strong-teeth": "8901314765314",
  "himalaya-neem-face-wash": "8901138818777",
  "clinic-plus-shampoo": "8901030937170",
  "dove-shampoo": "8909106035744",
  "parachute-coconut-oil": "8901088000451",
  "dabur-amla-hair-oil": "8901207031717",
  "surf-excel-easy-wash": "8909106025554",
  "vim-dishwash-bar": "8909106000230",
  "vim-dishwash-liquid": "8909106018006",
  "harpic-toilet-cleaner": "8901396151593",
};
window.readyPhotos = ({ box, products, api, esc, run, done }) => {
  const list = products.filter((p) => READY[p.id] && !p.image);
  box.innerHTML = `<form id="r-form"><h2>Ready photos</h2><p>${list.length ? "Look at each one and untick any that isn't what you sell. Shoppers took these photos, so an offer or size printed on the pack can be different from yours." : "Every product that has a ready photo already has a photo."}</p><button type="button" class="btn" id="r-none"></button>
    <ul class="r-grid">${list.map((p) => `<li><label><input type="checkbox" value="${esc(p.id)}" checked><img src="ready/${READY[p.id]}.webp" alt="" loading="lazy"><b>${esc(p.name)}</b><span class="sub">${esc(p.size)}</span></label></li>`).join("")}</ul>
    <div class="r-end"><button type="button" class="btn" id="r-close">Close</button><button class="btn main" id="r-use"></button></div></form>`;
  const $$ = (s) => box.querySelector(s), ticks = [...box.querySelectorAll("input")];
  const count = () => { const n = ticks.filter((t) => t.checked).length; $$("#r-use").textContent = n === 1 ? "Use 1 photo" : `Use ${n} photos`; $$("#r-use").disabled = !n; $$("#r-none").textContent = n ? "Untick all" : "Tick all"; };
  $$("#r-none").hidden = $$("#r-use").hidden = !list.length;
  $$("#r-none").onclick = () => { const on = !ticks.some((t) => t.checked); ticks.forEach((t) => { t.checked = on; }); count(); };
  $$("#r-close").onclick = () => box.close();
  box.onchange = count;
  $$("form").onsubmit = async (e) => {
    e.preventDefault();
    const photos = Object.fromEntries(ticks.filter((t) => t.checked).map((t) => [t.value, "ready-" + READY[t.value]])), n = Object.keys(photos).length;
    $$("#r-use").disabled = true;
    if (await run(() => api("POST", "/admin/ready", { photos }), n === 1 ? "1 photo added" : `${n} photos added`)) { box.close(); done(); } else if (box.isConnected) count();
  };
  count(); box.showModal(); box.scrollTop = 0;
};
