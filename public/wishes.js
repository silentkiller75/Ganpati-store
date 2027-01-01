// Festival wishes: on a festival the store changes its colours and garland and greets people by itself.
// Festivals that follow the moon have their dates listed by year. Add more years here when they run out.
const WISHES = (() => {
  // id: [name in admin, greeting, in Hindi, look, drawings, date, days before, days after]
  const list = {
    newyear: ["New Year", "Happy New Year", "नया साल मुबारक हो", "night", "spark", "01-01", 0, 1],
    lohri: ["Lohri", "Happy Lohri", "लोहड़ी की शुभकामनाएँ", "fire", "flame", "01-13", 0, 0],
    sankranti: ["Makar Sankranti", "Happy Makar Sankranti", "मकर संक्रांति की शुभकामनाएँ", "sky", "kite", "01-14", 0, 1],
    republic: ["Republic Day", "Happy Republic Day", "गणतंत्र दिवस की शुभकामनाएँ", "india", "flag", "01-26", 0, 0],
    shivratri: ["Maha Shivratri", "Happy Maha Shivratri", "महाशिवरात्रि की शुभकामनाएँ", "night", "moon bell", "2027-03-06 2028-02-23 2029-02-11 2030-03-02 2031-02-20 2032-03-10", 0, 0],
    holi: ["Holi", "Happy Holi", "होली की शुभकामनाएँ", "pink", "splash", "2027-03-23 2028-03-11 2029-03-01 2030-03-20 2031-03-09 2032-03-27", 1, 0],
    eid: ["Eid ul-Fitr", "Eid Mubarak", "ईद मुबारक", "green", "moon lantern", "2027-03-10 2028-02-27 2029-02-15 2030-02-05 2031-01-25 2032-01-15", 0, 1],
    ramnavami: ["Ram Navami", "Happy Ram Navami", "राम नवमी की शुभकामनाएँ", "saffron", "diya", "2027-04-15 2028-04-03 2029-04-22 2030-04-12 2031-04-01 2032-04-19", 0, 0],
    bakrid: ["Eid ul-Adha", "Eid Mubarak", "ईद मुबारक", "green", "moon lantern", "2027-05-17 2028-05-06 2029-04-25 2030-04-14 2031-04-03 2032-03-23", 0, 1],
    independence: ["Independence Day", "Happy Independence Day", "स्वतंत्रता दिवस की शुभकामनाएँ", "india", "flag", "08-15", 0, 0],
    rakhi: ["Raksha Bandhan", "Happy Raksha Bandhan", "रक्षाबंधन की शुभकामनाएँ", "pink", "rakhi", "2027-08-17 2028-08-05 2029-08-23 2030-08-13 2031-08-02 2032-08-20", 1, 0],
    janmashtami: ["Janmashtami", "Happy Janmashtami", "जन्माष्टमी की शुभकामनाएँ", "sky", "feather", "2027-08-25 2028-08-13 2029-09-01 2030-08-21 2031-08-10 2032-08-28", 1, 0],
    ganesh: ["Ganesh Chaturthi", "Happy Ganesh Chaturthi", "गणेश चतुर्थी की शुभकामनाएँ", "saffron", "modak", "2027-09-04 2028-08-23 2029-09-11 2030-09-01 2031-09-20 2032-09-08", 0, 1],
    navratri: ["Navratri", "Happy Navratri", "नवरात्रि की शुभकामनाएँ", "red", "dandiya", "2027-09-30 2028-09-19 2029-10-08 2030-09-28 2031-10-17 2032-10-05", 0, 1],
    dussehra: ["Dussehra", "Happy Dussehra", "दशहरा की शुभकामनाएँ", "red", "flame", "2027-10-09 2028-09-27 2029-10-16 2030-10-06 2031-10-25 2032-10-14", 0, 0],
    diwali: ["Diwali", "Happy Diwali", "दीपावली की शुभकामनाएँ", "plum", "diya", "2027-10-29 2028-10-17 2029-11-05 2030-10-26 2031-11-14 2032-11-02", 2, 1],
    bhaidooj: ["Bhai Dooj", "Happy Bhai Dooj", "भाई दूज की शुभकामनाएँ", "pink", "diya", "2027-10-31 2028-10-19 2029-11-07 2030-10-28 2031-11-16 2032-11-04", 0, 0],
    chhath: ["Chhath Puja", "Happy Chhath Puja", "छठ पूजा की शुभकामनाएँ", "saffron", "sun", "2027-11-04 2028-10-23 2029-11-11 2030-11-01 2031-11-20 2032-11-09", 1, 0],
    nanak: ["Guru Nanak Jayanti", "Happy Guru Nanak Jayanti", "गुरु नानक जयंती की शुभकामनाएँ", "saffron", "diya", "2027-11-14 2028-11-02 2029-11-21 2030-11-10 2031-11-28 2032-11-17", 0, 0],
    christmas: ["Christmas", "Merry Christmas", "क्रिसमस की शुभकामनाएँ", "green", "tree bauble", "12-25", 1, 0],
  };
  const DAY = 86400000, INDIA = 19800000;
  const today = (at) => Math.floor((at + INDIA) / DAY), dayNo = (iso) => Date.parse(iso) / DAY;
  // moved: the dates that the owner changed, like "holi:2027-03-22,eid:2027-03-11". Each counts for its own year.
  const movesOf = (moved) => new Map((moved || "").split(",").filter(Boolean).map((x) => { const [id, iso] = x.split(":"); return [`${id}:${iso.slice(0, 4)}`, iso]; }));
  const datesOf = (date, year) => (date.length === 5 ? [year - 1, year, year + 1].map((y) => `${y}-${date}`) : date.split(" "));
  const all = (at = Date.now(), moved) => {
    const now = today(at), year = new Date(at + INDIA).getUTCFullYear(), moves = movesOf(moved);
    return Object.entries(list).map(([id, [name, en, hi, look, art, date, before, after]]) => {
      const day = datesOf(date, year).map((iso) => dayNo(moves.get(`${id}:${iso.slice(0, 4)}`) || iso)).find((d) => d + after >= now); // the one that is on now, or else the next
      return { id, name, en: id === "newyear" ? `${en} ${new Date((day || now) * DAY).getUTCFullYear()}` : en, hi, look, art: art.split(" "), day, on: day !== undefined && now >= day - before, far: day === undefined ? Infinity : Math.abs(day - now) };
    });
  };
  // One year for the calendar in admin: when each festival is, on which days it shows, and its day before the owner moved it.
  const year = (y, moved) => {
    const moves = movesOf(moved);
    return Object.entries(list).flatMap(([id, [name, , , , , date, before, after]]) => {
      const own = datesOf(date, y).find((iso) => iso.startsWith(`${y}-`));
      if (!own) return [];
      const day = dayNo(moves.get(`${id}:${y}`) || own);
      return [{ id, name, day, own: dayNo(own), from: day - before, to: day + after }];
    }).sort((a, b) => a.day - b.day);
  };
  // off: the ids that the owner switched off, and * for all of them. On a shared day the festival of that very day wins.
  const now = (off = "", moved, at) => {
    const no = new Set(off.split(","));
    return no.has("*") ? null : all(at, moved).filter((w) => w.on && !no.has(w.id)).sort((a, b) => a.far - b.far)[0] || null;
  };

  // ---- drawings, each in a 48 by 48 box ----
  const ray = (n, a, b, colours, w = 2.6) => [...Array(n).keys()].map((i) => { const t = i / n * Math.PI * 2, at = (r) => `${(24 + Math.sin(t) * r).toFixed(1)} ${(24 - Math.cos(t) * r).toFixed(1)}`; return `<path d="M${at(a)}L${at(i % 2 ? b * 0.74 : b)}" stroke="${colours[i % colours.length]}" stroke-width="${w}" stroke-linecap="round"/>`; }).join("");
  const ring = (n, r, size, colours) => [...Array(n).keys()].map((i) => { const t = i / n * Math.PI * 2; return `<circle cx="${(24 + Math.sin(t) * r).toFixed(1)}" cy="${(24 - Math.cos(t) * r).toFixed(1)}" r="${size}" fill="${colours[i % colours.length]}"/>`; }).join("");
  const fire = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0-20C9-9 11-3 11 4a11 11 0 0 1-22 0C-11-3-6-7 0-20Z" fill="#ff8a1f"/><path d="M0-8C5-2 6 1 6 5A6 6 0 0 1-6 5C-6 1-3-2 0-8Z" fill="#ffe27a"/></g>`;
  const drawings = {
    spark: () => ray(14, 7, 21, ["#ffc220", "#ff7aa8", "#8fd3ff"]) + `<circle cx="24" cy="24" r="2.600" fill="#ffc220"/>`,
    flame: () => fire(24, 25, 1.05) + `<path d="M10 43 38 35M10 35l28 8" stroke="#7a3b16" stroke-width="5" stroke-linecap="round"/>`,
    kite: (i) => { const c = [["#e5344f", "#ffc220"], ["#0a7a45", "#ffd76a"], ["#3a57c4", "#ff9f43"]][i % 3]; return `<path d="M24 2 41 20 24 38 7 20Z" fill="${c[0]}"/><path d="M24 2 41 20H7Z" fill="${c[1]}"/><path d="M24 2v36M7 20h34" stroke="#14251b" stroke-opacity=".35" stroke-width="1"/><path d="M24 38q7 3 1 9" fill="none" stroke="${c[0]}" stroke-width="2" stroke-linecap="round"/>`; },
    flag: (i) => `<path d="M6 5h36L24 43Z" fill="${["#ff8a1f", "#fff", "#138a3d"][i % 3]}" stroke="${["#e67300", "#93a397", "#0d6b2e"][i % 3]}" stroke-width="1.200" stroke-linejoin="round"/>`,
    moon: () => `<path d="M31 5a20 20 0 1 0 13 28A17 17 0 0 1 31 5Z" fill="#f7bd3a"/><path d="m38 12 1.800 4.200 4.500.4-3.400 3 1 4.400-3.900-2.300-3.900 2.300 1-4.400-3.400-3 4.500-.4Z" fill="#f7bd3a"/>`,
    bell: () => `<path d="M24 5c9 0 11 9 11 17 0 6 2 9 5 12H8c3-3 5-6 5-12C13 14 15 5 24 5Z" fill="#f0a91b"/><path d="M8 34h32v4H8Z" fill="#c97f05"/><circle cx="24" cy="42" r="4" fill="#c97f05"/>`,
    lantern: () => `<path d="M24 2v6" stroke="#f0a91b" stroke-width="2"/><path d="M15 8h18l4 7H11ZM13 38h22l-4 6H17Z" fill="#f0a91b"/><path d="M11 15h26l-2 23H13Z" fill="#ffe9a8"/><path d="M19 15v23M29 15v23" stroke="#f0a91b" stroke-width="2"/><circle cx="24" cy="27" r="4" fill="#ff8a1f"/>`,
    splash: (i) => { const c = ["#e5344f", "#2f9be8", "#ffc220", "#35a853", "#8b4ad6"][i % 5]; return `<path d="M24 9c5-4 7 2 11 2s6 4 4 8 5 5 2 10-7 1-9 5-7 6-10 2-8 2-11-2 1-7-2-10-3-8 1-10 9 0 14-5Z" fill="${c}"/><circle cx="9" cy="9" r="3" fill="${c}"/><circle cx="43" cy="41" r="2.600" fill="${c}"/><circle cx="5" cy="35" r="1.800" fill="${c}"/>`; },
    diya: () => fire(24, 17, 0.72) + `<path d="M4 27c6 3 34 3 40 0-1 10-9 16-20 16S5 37 4 27Z" fill="#c4501b"/><path d="M4 27c6 3 34 3 40 0-7-4-33-4-40 0Z" fill="#8f3510"/><path d="M12 35q12 6 24 0" fill="none" stroke="#ffc220" stroke-width="2.400" stroke-dasharray="0 5" stroke-linecap="round"/>`,
    rakhi: () => `<path d="M0 24h48" stroke="#c8203f" stroke-width="3"/>` + ring(10, 12.5, 4.6, ["#ffc220", "#e5344f"]) + `<circle cx="24" cy="24" r="10" fill="#0a7a45"/><circle cx="24" cy="24" r="6" fill="#ffc220"/><circle cx="24" cy="24" r="2.800" fill="#c8203f"/>`,
    feather: () => `<path d="M24 47V24" stroke="#5a7d1e" stroke-width="2.600" stroke-linecap="round"/><path d="M24 2C38 10 38 28 24 37 10 28 10 10 24 2Z" fill="#35a853"/><ellipse cx="24" cy="19" rx="8.500" ry="10.500" fill="#f0a91b"/><ellipse cx="24" cy="20" rx="6" ry="7.500" fill="#1aa3b8"/><circle cx="24" cy="21.500" r="3.800" fill="#1f2f86"/>`,
    modak: () => `<path d="M24 4c2 9 17 15 17 27 0 9-8 13-17 13S7 40 7 31C7 19 22 13 24 4Z" fill="#fff3d6" stroke="#e0b25c" stroke-width="1.600"/><path d="M24 6c-1 12-9 18-9 34M24 6c1 12 9 18 9 34M24 6v38" fill="none" stroke="#e0b25c" stroke-width="1.600"/>`,
    dandiya: () => `<g stroke-linecap="round" stroke-width="6"><path d="M9 41 39 7" stroke="#ffc220"/><path d="M39 41 9 7" stroke="#35a853"/></g><g stroke="#fff" stroke-width="6" stroke-dasharray="3 7"><path d="M12 37.600 36 10.400"/><path d="M36 37.600 12 10.400"/></g><circle cx="9" cy="42" r="3.600" fill="#ff7aa8"/><circle cx="39" cy="42" r="3.600" fill="#ff7aa8"/>`,
    sun: () => ray(16, 15, 23, ["#f0541e", "#ffc220"], 3) + `<circle cx="24" cy="24" r="12" fill="#f0541e"/><circle cx="24" cy="24" r="8" fill="#ffc220"/>`,
    tree: () => `<path d="M21 38h6v8h-6Z" fill="#7a4a1e"/><path d="M24 4 35 18h-5l8 10h-6l8 11H8l8-11h-6l8-10h-5Z" fill="#35a853"/><circle cx="24" cy="4" r="3" fill="#ffc220"/><circle cx="20" cy="22" r="2.200" fill="#ff5a6e"/><circle cx="29" cy="28" r="2.200" fill="#ffc220"/><circle cx="17" cy="34" r="2.200" fill="#8fd3ff"/>`,
    bauble: (i) => `<path d="M21 5h6v6h-6Z" fill="#f0a91b"/><circle cx="24" cy="27" r="16" fill="${["#e5344f", "#ffc220"][i % 2]}"/><path d="M9 25q15 9 30 0" fill="none" stroke="#fff" stroke-width="3"/>`,
  };
  const draw = (w, i) => drawings[w.art[i % w.art.length]](i);
  // The garland: one swag with the festival's own things on it, repeated across the page like the marigolds.
  const garland = (w) => {
    const n = w.art[0] === "flag" ? 6 : w.art[0] === "splash" ? 5 : 4, wide = n * 36, y = (x) => 3 + 26 * (x / wide) * (1 - x / wide);
    return `<svg class="toran" aria-hidden="true"><defs><pattern id="toran" width="${wide}" height="46" patternUnits="userSpaceOnUse"><path d="M0 3Q${wide / 2} 16 ${wide} 3" fill="none" stroke="#7a5a2b" stroke-width="2"/>${[...Array(n).keys()].map((i) => { const x = (i + 0.5) * 36; return `<g transform="translate(${x - 15.6} ${(y(x) - 0.5).toFixed(1)}) scale(.65)">${draw(w, i)}</g>`; }).join("")}</pattern></defs><rect width="100%" height="46" fill="url(#toran)"/></svg>`;
  };
  // A few larger ones around the greeting. Phones show the first three, which stand clear of the words. They come in one after the other and then stay still.
  const SPOTS = [[50, 1, 3.2, 10], [91, 2, 3, 14], [94, 64, 2.4, -8], [47, 66, 2.6, -10], [1, 3, 2.4, -14]];
  const around = (w) => `<div class="wish-art" aria-hidden="true">${SPOTS.map(([x, y, size, turn], i) => `<svg viewBox="0 0 48 48" style="left:${x}%;top:${y}%;--size:${size}rem;--turn:${turn}deg;--n:${i}">${draw(w, w.art[0] === "flag" ? 1 + i % 2 : i)}</svg>`).join("")}</div>`;
  const icon = (id) => `<svg viewBox="0 0 48 48" aria-hidden="true">${drawings[list[id][4].split(" ")[0]](0)}</svg>`;
  return { all, now, year, garland, around, icon, LAST: 2032, when: (day) => new Date(day * DAY).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) };
})();
if (typeof module !== "undefined") module.exports = WISHES;
