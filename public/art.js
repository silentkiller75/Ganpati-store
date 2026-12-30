// Draws simple product pictures. Each shape fits a 100 x 120 box, standing at y = 114.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 255000;
};
const word = (t, x, y, max, on) => {
  if (!t) return "";
  const size = Math.min(15, max / (t.length * 0.62));
  return `<text x="${x}" y="${y + size * 0.35}" font-size="${size.toFixed(1)}" fill="${lum(on) > 0.6 ? "#1b2b3c" : "#fff"}">${esc(t)}</text>`;
};
const hi = (d) => `<path d="${d}" fill="#fff" opacity=".28"/>`;
const lo = (d) => `<path d="${d}" fill="#000" opacity=".13"/>`;

const SHAPES = {
  pouch: (a, b, t) => `<path d="M16 8H84L80 24Q88 62 80 100L84 114H16L20 100Q12 62 20 24Z" fill="${a}"/>
    ${lo("M16 8H84L82 16H18ZM18 107H82L84 114H16ZM80 24Q88 62 80 100L84 114H74Q78 62 74 16H82Z")}${hi("M24 20Q19 60 25 102H31Q25 60 31 20Z")}
    <ellipse cx="50" cy="50" rx="29" ry="17" fill="${b}" transform="rotate(-6 50 50)"/><g transform="rotate(-6 50 50)">${word(t, 50, 50, 50, b)}</g>
    <circle cx="42" cy="86" r="9" fill="${b}" opacity=".75"/><circle cx="57" cy="88" r="10" fill="${b}"/>${lo("M57 78a10 10 0 0 1 0 20 12 12 0 0 0 0-20Z")}`,
  sack: (a, b, t) => `<path d="M22 6H78L80 18Q88 30 86 100Q86 114 76 114H24Q14 114 14 100Q12 30 20 18Z" fill="${a}"/>
    ${lo("M20 18H80L79 13H21ZM78 18Q80 60 76 114Q86 114 86 100Q88 30 80 18Z")}${hi("M24 22Q19 34 20 100H26Q25 40 31 22Z")}
    <rect x="22" y="36" width="56" height="48" rx="24" fill="${b}"/>${word(t, 50, 55, 46, b)}
    <path d="M50 78V64M50 72Q43 71 43 65Q50 65 50 72Q57 71 57 65Q50 65 50 72" fill="none" stroke="${a === "#ffffff" || a === "#f3f6fa" ? "#fff" : a}" stroke-width="2.5"/>`,
  roll: (a, b, t) => `<path d="M2 60L8 62V108L2 110ZM98 60L92 62V108L98 110Z" fill="${b}"/><rect x="7" y="58" width="86" height="54" rx="7" fill="${a}"/>
    ${lo("M7 100H93V105Q93 112 86 112H14Q7 112 7 105Z")}${hi("M12 62H88V67H12Z")}
    <rect x="15" y="72" width="46" height="24" rx="5" fill="${b}"/>${word(t, 38, 84, 40, b)}
    <circle cx="76" cy="85" r="12" fill="#d9a05b"/><circle cx="76" cy="85" r="8.5" fill="#e9bb7c"/><g fill="#a8703a"><circle cx="73" cy="82" r="1.3"/><circle cx="79" cy="82" r="1.3"/><circle cx="76" cy="88" r="1.3"/></g>`,
  box: (a, b, t) => `<path d="M18 16H74V114H18Z" fill="${a}"/><path d="M74 16L84 10V107L74 114Z" fill="${a}"/>${lo("M74 16L84 10V107L74 114Z")}
    <path d="M18 16L28 10H84L74 16Z" fill="${a}"/>${hi("M18 16L28 10H84L74 16ZM22 20H27V110H22Z")}
    <path d="M18 34H74V64H18Z" fill="${b}"/>${word(t, 46, 49, 48, b)}<circle cx="46" cy="87" r="14" fill="${b}" opacity=".9"/><path d="M35 88H57Q55 98 46 98Q37 98 35 88Z" fill="${a}"/>`,
  carton: (a, b, t) => `<path d="M24 34L32 12H70L76 34V114H24Z" fill="${b}"/><path d="M32 6H70V13H32Z" fill="${a}"/><path d="M24 34L32 12H70L76 34Z" fill="${a}"/>
    ${lo("M64 34H76V114H64Z")}<path d="M24 62Q38 52 50 62T76 62V114H24Z" fill="${a}"/>${lo("M64 34H76V114H64Z")}${word(t, 46, 48, 38, b)}${hi("M28 70H33V110H28Z")}
    <circle cx="48" cy="90" r="10" fill="${b}"/>`,
  bottle: (a, b, t) => `<rect x="41" y="4" width="18" height="11" rx="2" fill="${b}"/><path d="M43 15H57V25Q72 34 72 50V106Q72 114 64 114H36Q28 114 28 106V50Q28 34 43 25Z" fill="${a}"/>
    ${lo("M64 34Q72 40 72 50V106Q72 114 64 114H60Q65 80 64 34ZM41 11H59V15H41Z")}${hi("M36 38Q32 44 32 52V104H37V50Q37 42 40 36Z")}
    <rect x="28" y="56" width="44" height="32" fill="${b}"/>${word(t, 50, 72, 38, b)}`,
  can: (a, b, t) => `<path d="M26 24Q26 18 32 16H68Q74 18 74 24V106Q74 112 68 114H32Q26 112 26 106Z" fill="${a}"/><path d="M30 18Q50 11 70 18Q50 25 30 18Z" fill="#d5dce2"/>
    ${lo("M64 22H74V106Q74 112 68 114H62Q65 70 64 22ZM26 106H74Q74 112 68 114H32Q26 112 26 106Z")}${hi("M31 26H37V108H31Z")}
    <path d="M26 58Q50 44 74 52V80Q50 72 26 86Z" fill="${b}"/>${word(t, 50, 67, 40, b)}`,
  jar: (a, b, t) => `<path d="M28 34H72Q80 38 80 48V104Q80 114 70 114H30Q20 114 20 104V48Q20 38 28 34Z" fill="${a}"/><rect x="26" y="18" width="48" height="17" rx="4" fill="${b}"/>
    ${lo("M26 29H74V31Q74 35 70 35H30Q26 35 26 31ZM70 34Q80 38 80 48V104Q80 114 70 114H66Q73 74 70 34Z")}${hi("M28 44Q25 48 25 54V102H31V46Z")}
    <rect x="20" y="58" width="60" height="34" fill="#fffdf6"/>${word(t, 50, 75, 48, "#ffffff")}<path d="M20 58H80V62H20ZM20 88H80V92H20Z" fill="${b === "#ffffff" ? a : b}"/>`,
  tub: (a, b, t) => `<path d="M18 52H82L76 106Q75 114 67 114H33Q25 114 24 106Z" fill="${a}"/><rect x="14" y="42" width="72" height="12" rx="5" fill="${b}"/>
    ${lo("M70 54H82L76 106Q75 114 67 114H62ZM16 50H84Q83 54 80 54H20Q17 54 16 50Z")}<path d="M20.5 66H79.500L77 90H23Z" fill="${b}"/>${word(t, 50, 78, 44, b)}`,
  brick: (a, b, t) => `<path d="M10 66L20 56H92L84 66Z" fill="${a}"/><path d="M84 66L92 56V102L84 112Z" fill="${a}"/><rect x="10" y="66" width="74" height="46" fill="${a}"/>
    ${hi("M10 66L20 56H92L84 66Z")}${lo("M84 66L92 56V102L84 112Z")}<rect x="17" y="75" width="60" height="28" rx="14" fill="${b}"/>${word(t, 47, 89, 46, b)}`,
  tube: (a, b, t) => `<path d="M24 8H76L68 98H32Z" fill="${a}"/><path d="M24 8H76L75.300 16H24.700Z" fill="${b}"/><rect x="33" y="98" width="34" height="16" rx="3" fill="${b === "#ffffff" ? "#4f7f38" : b}"/>
    ${lo("M66 8H76L68 98H60Z")}${hi("M31 20H36L40 94H36Z")}<rect x="29" y="38" width="42" height="26" fill="${b}"/>${word(t, 50, 51, 36, b)}`,
  pump: (a, b, t) => `<path d="M46 14H54V32H46ZM30 8H58V15H36L34 20H28Z" fill="#e8edf2"/>${lo("M50 14H54V32H50ZM36 13H58V15H36Z")}<rect x="38" y="28" width="24" height="10" rx="2" fill="#dfe6ec"/>
    <path d="M36 38H64Q74 42 74 54V104Q74 114 64 114H36Q26 114 26 104V54Q26 42 36 38Z" fill="${a}"/>${lo("M64 38Q74 42 74 54V104Q74 114 64 114H60Q67 76 64 38Z")}${hi("M34 46Q31 50 31 56V102H36V46Z")}
    <rect x="33" y="60" width="34" height="34" rx="5" fill="${b}"/>${word(t, 50, 77, 30, b)}`,
  flip: (a, b, t) => `<path d="M38 8H62Q66 8 66 13V28H34V13Q34 8 38 8Z" fill="${b}"/><path d="M34 27H66Q76 34 76 54V100Q76 114 64 114H36Q24 114 24 100V54Q24 34 34 27Z" fill="${a}"/>
    ${lo("M34 24H66V28H34ZM66 28Q76 34 76 54V100Q76 114 64 114H60Q69 70 66 28Z")}${hi("M33 38Q29 46 29 56V100H34V38Z")}
    <ellipse cx="50" cy="70" rx="20" ry="24" fill="${b}"/>${word(t, 50, 70, 33, b)}`,
  bar: (a, b, t) => `<g transform="rotate(-10 50 70)"><path d="M28 14H72V28H28Z" fill="#dfe3e8"/><path d="M31 17H48V28H31ZM52 17H69V28H52Z" fill="#6b3a22"/><path d="M26 26L31 23 36 26 41 23 46 26 51 23 56 26 61 23 66 26 71 23 74 26V114H26Z" fill="${a}"/>
    ${lo("M66 26L71 23 74 26V114H66Z")}${hi("M30 30H35V110H30Z")}<path d="M26 52H74V84H26Z" fill="${b}"/>${word(t, 50, 68, 40, b)}</g>`,
  loaf: (a, b, t) => `<path d="M12 60Q8 40 26 38H74Q92 40 88 60V108Q88 114 82 114H18Q12 114 12 108Z" fill="${a}"/><path d="M19 62Q17 46 29 45H71Q83 46 81 62V107H19Z" fill="#fbe6bd"/>
    <path d="M12 72H88V100H12Z" fill="${b}"/>${word(t, 50, 86, 56, b)}${hi("M16 44H22V110H16Z")}${lo("M82 44Q90 48 88 60V108Q88 114 82 114Z")}`,
  eggs: (a, b) => [18, 50, 82].map((x) => `<ellipse cx="${x}" cy="72" rx="13" ry="17" fill="${a}"/>`).join("") +
    [18, 50, 82].map((x) => `<ellipse cx="${x}" cy="82" rx="15" ry="19" fill="${a}"/><ellipse cx="${x - 5}" cy="74" rx="4" ry="6" fill="#fff" opacity=".4"/>`).join("") +
    `<path d="M1 88Q18 98 34 88Q50 98 66 88Q82 98 99 88L93 110Q92 114 88 114H12Q8 114 7 110Z" fill="${b}"/>${lo("M5 104H95L93 110Q92 114 88 114H12Q8 114 7 110Z")}`,
  round: (a, b) => [[50, 58, 22], [27, 90, 24], [73, 90, 24]].map(([x, y, r]) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${a}"/><path d="M${x + r * 0.3} ${y - r * 0.95}A${r} ${r} 0 0 1 ${x - r * 0.3} ${y + r * 0.95}A${r * 1.25} ${r * 1.25} 0 0 0 ${x + r * 0.3} ${y - r * 0.95}Z" fill="#000" opacity=".13"/>
    <ellipse cx="${x - r * 0.4}" cy="${y - r * 0.4}" rx="${r * 0.2}" ry="${r * 0.3}" fill="#fff" opacity=".45" transform="rotate(35 ${x - r * 0.4} ${y - r * 0.4})"/>` +
    (b ? `<path d="M${x} ${y - r + 3}Q${x + 1} ${y - r - 6} ${x + 9} ${y - r - 6}Q${x + 9} ${y - r + 2} ${x} ${y - r + 3}Z" fill="${b}"/>` : "")).join(""),
  banana: (a, b) => [[-20, 0], [0, 0], [20, 0]].map(([r]) =>
    `<g transform="rotate(${r} 56 22)"><path d="M52 18H60Q62 32 66 50Q70 86 34 112Q26 114 27 107Q46 84 46 54Q47 32 52 18Z" fill="${a}"/><path d="M58 22Q58 78 30 111L34 112Q70 86 66 50Q62 32 60 18Z" fill="#000" opacity=".1"/><path d="M27 107L34 112 28 114Z" fill="${b}"/></g>`).join("") +
    `<path d="M49 10H63L62 24H50Z" fill="${b}"/>`,
  incense: (a, b, t) => `<g stroke="#5b3a24" stroke-width="2.200" stroke-linecap="round"><path d="M34 34L28 6M44 34L41 2M54 34L55 2M64 34L69 6"/></g><path d="M22 30H78V114H22Z" fill="${a}"/>
    ${lo("M68 30H78V114H68ZM22 30H78V34H22Z")}${hi("M26 36H31V110H26Z")}<path d="M22 50H78V74H22Z" fill="${b}"/>${word(t, 50, 62, 50, b)}
    <g fill="${b}"><path d="M50 82Q58 92 50 104Q42 92 50 82ZM34 90Q46 90 49 104Q36 104 34 90ZM66 90Q54 90 51 104Q64 104 66 90Z"/></g>`,
  diya: (a, b) => `<path d="M76 34Q90 54 78 68Q64 66 68 50Q72 44 76 34Z" fill="${b}"/><path d="M76 48Q82 58 77 66Q70 64 72 56Z" fill="#fff1b0"/>
    <path d="M8 74Q50 62 92 70Q88 108 50 112Q16 110 8 74Z" fill="${a}"/><path d="M8 74Q50 62 92 70Q50 86 8 74Z" fill="#6d2f14"/><path d="M20 75Q50 68 82 72Q50 81 20 75Z" fill="#e3a02c"/>
    ${lo("M92 70Q88 108 50 112Q78 98 80 74Z")}<g fill="#ffe7b0"><circle cx="30" cy="92" r="2.500"/><circle cx="43" cy="97" r="2.500"/><circle cx="57" cy="97" r="2.500"/><circle cx="70" cy="91" r="2.500"/></g>`,
  coconut: (a, b) => `<path d="M42 36Q38 12 50 6Q50 18 56 8Q64 20 58 36Z" fill="${b}"/><ellipse cx="50" cy="74" rx="38" ry="41" fill="${a}"/>${lo("M62 35A38 41 0 0 1 50 115Q80 80 62 35Z")}
    <g stroke="${b}" stroke-width="1.800" fill="none" opacity=".7" stroke-linecap="round"><path d="M32 46Q22 70 32 98M46 40Q38 72 46 106M60 42Q60 74 58 104M72 52Q76 74 70 92"/></g><g fill="#3d2210"><circle cx="43" cy="50" r="3"/><circle cx="55" cy="49" r="3"/><circle cx="49" cy="59" r="3.500"/></g>`,
};
const draw = ([shape, a, b, t]) => (SHAPES[shape] || SHAPES.box)(a, b || a, t);
const imgSrc = (id) => (window.localImage ? window.localImage(id) : "/img/" + id);

// ---- photos ----
// Pages show a small copy of each photo. The ones coming into view are fetched together, 12 in one request (more would make the first ones wait),
// and kept on the phone, so they aren't fetched again. A photo opened by itself starts small, then turns sharp.
const small = new Map(), EMPTY = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="; // small: picture id -> address
const photo = (id, big) => `<img alt="" ${small.has(id) ? `src="${esc(small.get(id))}"` : `class="wait" src="${EMPTY}" data-photo="${esc(id)}"`}${big ? ` data-big="${esc(id)}"` : ""}>`;
{
  const need = new Set(), tries = new Map(), asked = new Set(); // asked: on their way now
  const GROUP = 12;
  let timer = 0, shelf;
  const kept = () => (shelf ??= Promise.resolve().then(() => caches.open("photos-1")).catch(() => null)); // not every browser allows it
  const waiting = (id) => document.querySelectorAll(`img[data-photo="${CSS.escape(id)}"]`);
  const show = (id, src) => {
    small.set(id, src);
    for (const img of waiting(id)) { img.removeAttribute("data-photo"); img.onload = img.onerror = () => img.classList.remove("wait"); img.src = src; }
  };
  const place = (id, data) => {
    const [head, body] = data.split(","), bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    show(id, URL.createObjectURL(new Blob([bytes], { type: head.slice(5, head.indexOf(";")) })));
  };
  const load = async () => {
    timer = 0;
    const box = await kept(), ask = [], ids = [...need].filter((id) => !small.has(id) && !asked.has(id));
    need.clear();
    // Fill the last request with the next photos on the page: they come along for free.
    const next = ids.length % GROUP ? [...document.querySelectorAll("img[data-photo]")].map((img) => img.dataset.photo) : [], after = next.indexOf(ids.at(-1));
    for (const id of next.slice(after + 1)) { if (ids.length % GROUP === 0) break; if (!small.has(id) && !asked.has(id) && !ids.includes(id)) ids.push(id); }
    ids.forEach((id) => asked.add(id));
    await Promise.all(ids.map(async (id) => {
      const had = await box?.match("/photo/" + id).then((r) => r?.text()).catch(() => "");
      if (had) { place(id, had); asked.delete(id); } else ask.push(id);
    }));
    for (let i = 0; i < ask.length; i += GROUP) {
      const some = ask.slice(i, i + GROUP), done = () => some.forEach((id) => asked.delete(id));
      api("GET", "/thumbs?ids=" + some.join(",")).finally(done).then((got) => some.forEach((id) => {
        if (!got[id]) return show(id, imgSrc(id)); // no small copy yet: use the photo itself
        place(id, got[id]);
        box?.put("/photo/" + id, new Response(got[id])).catch(() => {});
      })).catch(() => some.forEach((id) => {
        const n = (tries.get(id) || 0) + 1;
        tries.set(id, n);
        if (n < 4) setTimeout(() => { if (waiting(id).length) want(id); }, 4000 * n);
        else { tries.delete(id); waiting(id).forEach((img) => img.classList.remove("wait")); }
      }));
    }
  };
  const want = (id) => { need.add(id); timer ||= setTimeout(load, 40); };
  const near = new IntersectionObserver((list) => list.forEach((e) => {
    if (!e.isIntersecting) return;
    near.unobserve(e.target);
    if (e.target.dataset.photo) want(e.target.dataset.photo);
  }), { rootMargin: "500px" });
  new MutationObserver(() => {
    document.querySelectorAll("img[data-photo]").forEach((img) => near.observe(img));
    document.querySelectorAll("img[data-big]").forEach((img) => {
      const full = new Image();
      full.src = imgSrc(img.dataset.big);
      img.removeAttribute("data-big");
      full.decode().then(() => { img.removeAttribute("data-photo"); img.classList.remove("wait"); img.src = full.src; }).catch(() => {});
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
}
// A product without a photo or its own drawing gets a plain box with its first word on it.
const artOf = (p) => p.art || ["box", "#3f6f9f", "#ffffff", (p.name.match(/[\p{L}\p{N}]+/u) || [""])[0].slice(0, 9).toUpperCase()];
const productArt = (p, big) => p.image
  ? photo(p.image, big)
  : `<svg viewBox="-6 0 112 122" aria-hidden="true"><ellipse cx="50" cy="114" rx="42" ry="5" fill="#1b2b3c" opacity=".14"/>${draw(artOf(p))}</svg>`;

// Up to five products grouped like a shop display: two behind, three in front.
const SPOTS = {
  1: [[62, 50, 0.95, 0]],
  2: [[28, 58, 0.9, 0], [96, 58, 0.9, 1]],
  3: [[62, 24, 0.86, 2], [24, 74, 0.82, 0], [104, 74, 0.82, 1]],
  4: [[35, 24, 0.86, 3], [89, 24, 0.86, 1], [27, 74, 0.82, 0], [101, 74, 0.82, 2]],
  5: [[42, 28, 0.84, 3], [92, 28, 0.84, 4], [14, 74, 0.8, 0], [116, 74, 0.8, 1], [65, 80, 0.78, 2]],
};
// The garland of marigolds and mango leaves that hangs over shop doors. One swag, repeated across the page.
const toran = () => {
  const at = (t) => [t * 120, 5 + 60 * t * (1 - t)], n = 8, leaf = "M0 0Q6 9 0 21Q-6 9 0 0Z";
  const leaves = [...Array(n).keys()].map((i) => { const [x, y] = at((i + 0.5) / n); return `<path d="${leaf}" transform="translate(${x} ${y}) rotate(${(0.5 - (i + 0.5) / n) * 24})" fill="${i % 2 ? "#0a7a45" : "#3f9d3a"}"/>`; });
  const flowers = [...Array(n + 1).keys()].map((i) => { const [x, y] = at(i / n), c = i % 2 ? ["#ffb30f", "#e98a00"] : ["#f0541e", "#c8370c"]; return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="5.500" fill="${c[0]}" stroke="${c[0]}" stroke-width="4" stroke-linecap="round" stroke-dasharray="0 4.320"/><circle r="2.600" fill="${c[1]}"/></g>`; });
  return `<svg class="toran" aria-hidden="true"><defs><pattern id="toran" width="120" height="46" patternUnits="userSpaceOnUse"><path d="${leaf}" transform="translate(0 7) scale(1.25)" fill="#0a7a45"/><path d="${leaf}" transform="translate(120 7) scale(1.25)" fill="#0a7a45"/>${leaves.join("")}${flowers.join("")}</pattern></defs><rect width="100%" height="46" fill="url(#toran)"/></svg>`;
};
const categoryArt = (c, products) => {
  if (c.image) return photo(c.image);
  if (!products.length) return "";
  return `<svg viewBox="8 10 194 178" aria-hidden="true"><ellipse cx="105" cy="168" rx="90" ry="8" fill="#1b2b3c" opacity=".12"/>${
    SPOTS[Math.min(products.length, 5)].map(([x, y, s, i]) => `<g transform="translate(${x} ${y}) scale(${s})">${draw(artOf(products[i]))}</g>`).join("")}</svg>`;
};
