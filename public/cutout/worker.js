// Cuts the product out of a photo, on the owner's own phone: no photo is sent anywhere.
// admin.js starts this only when a photo is added. See LICENSES.txt for the model and the library.
importScripts("ort.js");
const SIDE = 320, FIELD = 512; // the two models look at pictures of these sizes
const FILES = { "ort.wasm": 10595041, "model.onnx": 2333237, "touch.onnx": 6187499 }, ALL = Object.values(FILES).reduce((a, b) => a + b);

// The two big files, fetched here so that the page can show how far it is. The size sent along can't be used: it is of the packed file.
let come = 0;
const load = async (name) => {
  const res = await fetch(name), parts = [];
  if (!res.ok) throw new Error(name + " did not load");
  for (const r = res.body.getReader(); ;) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value); come += value.length;
    postMessage({ loaded: Math.min(1, come / ALL) });
  }
  return new Blob(parts).arrayBuffer();
};
let ready;
const start = async () => {
  come = 0;
  const [wasm, model, touch] = await Promise.all(Object.keys(FILES).map(load));
  self.fetch = async () => new Response(wasm, { headers: { "content-type": "application/wasm" } }); // the library asks for the file we already have
  ort.env.wasm.numThreads = 1; // more would need special headers on the whole site
  const open = (file) => ort.InferenceSession.create(file, { executionProviders: ["wasm"] });
  return { finder: await open(model), toucher: await open(touch) };
};

// How sure the model is that each spot belongs to the product. The photo first gets a margin made of its own edge:
// a pack that fills the photo is otherwise taken for the background, and only its logo is kept.
const look = async (session, { data, width: w, height: h }, margin) => {
  const n = Math.max(w, h) * (1 + 2 * margin), left = (n - w) / 2, top = (n - h) / 2, step = n / SIDE, per = Math.max(1, Math.round(step)), input = new Float32Array(3 * SIDE * SIDE);
  const at = (i, k, off, max) => Math.min(max - 1, Math.max(0, Math.floor((i + (k + 0.5) / per) * step - off)));
  let most = 1;
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) {
      const p = (at(y, j, top, h) * w + at(x, i, left, w)) * 4;
      r += data[p]; g += data[p + 1]; b += data[p + 2];
    }
    [r, g, b].forEach((v, c) => { v /= per * per; if (v > most) most = v; input[c * SIDE * SIDE + y * SIDE + x] = v; });
  }
  [[0.485, 0.229], [0.456, 0.224], [0.406, 0.225]].forEach(([mean, spread], c) => { for (let i = c * SIDE * SIDE, end = i + SIDE * SIDE; i < end; i++) input[i] = (input[i] / most - mean) / spread; });
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIDE, SIDE]) }), sure = out[session.outputNames[0]].data;
  return (x, y) => between(sure, SIDE, SIDE, (x * w + left) / step - 0.5, (y * h + top) / step - 0.5); // x and y: 0 to 1 across the photo
};
const between = (m, w, h, x, y) => {
  x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.min(w - 2, x | 0), y0 = Math.min(h - 2, y | 0), a = x - x0, b = y - y0, i = y0 * w + x0;
  return (m[i] * (1 - a) + m[i + 1] * a) * (1 - b) + (m[i + w] * (1 - a) + m[i + w + 1] * a) * b;
};

// Joins neighbouring spots that pass the test, and calls each(list of spots, touches the photo's edge).
const groups = (w, h, test, each) => {
  const seen = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !test(s)) continue;
    const list = [s];
    let edge = false;
    seen[s] = 1;
    for (let k = 0; k < list.length; k++) {
      const i = list[k], x = i % w, y = (i - x) / w;
      if (!x || !y || x === w - 1 || y === h - 1) edge = true;
      for (const [ok, j] of [[x, i - 1], [x < w - 1, i + 1], [y, i - w], [y < h - 1, i + w]]) if (ok && !seen[j] && test(j)) { seen[j] = 1; list.push(j); }
    }
    each(list, edge);
  }
};

// Grows the spots with this value (1: the product, 0: the rest) by a round brush.
const spread = (m, w, h, size, value) => {
  const out = m.slice(), brush = [];
  for (let y = -size; y <= size; y++) for (let x = -size; x <= size; x++) if (x * x + y * y <= size * size + 1) brush.push([x, y]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (m[i] !== value || (m[i - 1] === value && m[i + 1] === value && m[i - w] === value && m[i + w] === value)) continue; // only the outline matters
    for (const [a, b] of brush) if (x + a >= 0 && x + a < w && y + b >= 0 && y + b < h) out[i + b * w + a] = value;
  }
  return out;
};

// The model's outline is rough. This looks at the colours near it: what is surely the product, what is surely not, and
// which of the two each spot in between resembles. Neighbours of the same colour then settle on the same side, so the
// line comes to lie on the pack's real edge.
// It runs twice: first small, where big mistakes are put right, then large and close to the line, for sharp corners.
const refine = (img, rough, rw, rh, paper) => {
  const k = 480 / Math.max(img.width, img.height), w = Math.max(2, Math.round(img.width * k)), h = Math.max(2, Math.round(img.height * k)), n = w * h;
  const rgb = new Float32Array(n * 3), was = new Float32Array(n), sx = img.width / w, sy = img.height / h, per = Math.max(1, Math.round(sx));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    was[i] = between(rough, rw, rh, (x + 0.5) * rw / w - 0.5, (y + 0.5) * rh / h - 0.5) > 0.5 ? 1 : 0;
    for (let b = 0; b < per; b++) for (let a = 0; a < per; a++) {
      const p = (Math.min(img.height - 1, Math.floor((y + (b + 0.5) / per) * sy)) * img.width + Math.min(img.width - 1, Math.floor((x + (a + 0.5) / per) * sx))) * 4;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] += img.data[p + c] / (per * per);
    }
  }
  const inside = far(was, w, h, 0), outside = far(was, w, h, 1), deep = inside.reduce((a, b) => Math.max(a, b), 0), INSIDE = Math.min(28, deep * 0.4), OUTSIDE = 10, side = 16, cw = Math.ceil(w / side), ch = Math.ceil(h / side);
  const cells = [0, 1].map(() => Array.from({ length: cw * ch }, () => [])); // colours of the surely outside and surely inside spots, by place
  const gap = 3;
  for (let y = 1; y < h; y += gap) for (let x = 1; x < w; x += gap) {
    const i = y * w + x, sure = inside[i] > INSIDE ? 1 : outside[i] > OUTSIDE ? 0 : -1;
    if (sure < 0) continue;
    cells[sure][Math.floor(y / side) * cw + Math.floor(x / side)].push(i * 3);
  }
  const nearest = (which, i, x, y) => { // how far the colour is from the closest ones nearby: the mean of the best three
    let a = 1e9, b = 1e9, c = 1e9;
    const cx = Math.floor(x / side), cy = Math.floor(y / side);
    for (let v = Math.max(0, cy - 2); v <= Math.min(ch - 1, cy + 2); v++) for (let u = Math.max(0, cx - 2); u <= Math.min(cw - 1, cx + 2); u++) for (const q of cells[which][v * cw + u]) {
      const dr = rgb[q] - rgb[i * 3], dg = rgb[q + 1] - rgb[i * 3 + 1], db = rgb[q + 2] - rgb[i * 3 + 2], d = dr * dr + dg * dg + db * db;
      if (d < a) { c = b; b = a; a = d; } else if (d < b) { c = b; b = d; } else if (d < c) c = d;
    }
    return c === 1e9 ? -1 : (a + b + c) / 3;
  };
  const m = was.slice(), hint = new Float32Array(n), open = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (inside[i] > INSIDE || outside[i] > OUTSIDE) continue;
    const yes = nearest(1, i, x, y), other = nearest(0, i, x, y), no = paper.plain && other >= 0 ? Math.min(other, shade(rgb, i * 3, paper)) : other, colour = yes < 0 || no < 0 ? was[i] : (no + 400) / (yes + no + 800); // when both are close, as for a white pack on paper, neither side wins
    hint[i] = 0.6 * colour + 0.4 * (was[i] ? Math.min(1, 0.5 + inside[i] / 2 / INSIDE) : Math.max(0, 0.5 - outside[i] / 2 / OUTSIDE));
    open.push(i);
  }
  const alike = (i, j) => { const a = i * 3, b = j * 3, d = (rgb[a] - rgb[b]) ** 2 + (rgb[a + 1] - rgb[b + 1]) ** 2 + (rgb[a + 2] - rgb[b + 2]) ** 2; return Math.exp(-d / 500) + 0.02; };
  const ties = open.map((i) => { const x = i % w; return [[x > 0, i - 1], [x < w - 1, i + 1], [i >= w, i - w], [i < n - w, i + w]].map(([ok, j]) => (ok ? [j, alike(i, j)] : [i, 0])); });
  for (const i of open) m[i] = hint[i];
  for (let round = 0; round < 120; round++) for (let t = 0; t < open.length; t++) {
    const k = round % 2 ? open.length - 1 - t : t, i = open[k], [a, b, c, d] = ties[k];
    m[i] = (0.06 * hint[i] + a[1] * m[a[0]] + b[1] * m[b[0]] + c[1] * m[c[0]] + d[1] * m[d[0]]) / (0.06 + a[1] + b[1] + c[1] + d[1]);
  }
  // Only the largest piece and others of some size, without holes; then a smooth line.
  let r = m.map((v) => (v > 0.5 ? 1 : 0));
  const R = 4, bw = w + 2 * R, bh = h + 2 * R; // room around, as above
  let room = new Float32Array(bw * bh);
  for (let y = 0; y < h; y++) room.set(r.subarray(y * w, (y + 1) * w), (y + R) * bw + R);
  for (const [size, value] of [[3, 0], [3, 1], [4, 1], [4, 0]]) room = spread(room, bw, bh, size, value);
  for (let y = 0; y < h; y++) r.set(room.subarray((y + R) * bw + R, (y + R) * bw + R + w), y * w);
  const found = [], holes = [];
  groups(w, h, (i) => was[i] < 0.5, (list, edge) => { if (!edge) holes.push(list); }); // such as inside the handle of a cup
  groups(w, h, (i) => r[i] > 0.5, (list) => found.push(list));
  const biggest = Math.max(0, ...found.map((l) => l.length));
  for (const l of found) if (l.length < biggest * 0.1) for (const i of l) r[i] = 0;
  const seen = r.slice();
  groups(w, h, (i) => r[i] < 0.5, (list, edge) => { if (!edge) for (const i of list) r[i] = 1; });
  r = even(r, w, h);
  for (const list of holes) if (list.length > n * 0.0008) for (const i of list) r[i] = Math.min(r[i], seen[i]);
  for (let round = 0; round < (paper.plain ? 2 : 5); round++) for (const [across, max] of [[1, w], [w, h]]) {
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = across === 1 ? i % w : Math.floor(i / w); next[i] = ((p > 0 ? r[i - across] : r[i]) + 2 * r[i] + (p < max - 1 ? r[i + across] : r[i])) / 4; }
    r = next;
  }
  return { m: r, w, h };
};
// The colour of what lies around the product, and whether it is plain, such as a sheet of paper.
const around = ({ data, width: w, height: h }, m, mw, mh) => {
  const lists = [[], [], []];
  for (let y = 0; y < mh; y += 2) for (let x = 0; x < mw; x += 2) {
    if (m[y * mw + x] > 0.05) continue;
    const p = (Math.floor((y + 0.5) * h / mh) * w + Math.floor((x + 0.5) * w / mw)) * 4;
    lists.forEach((l, c) => l.push(data[p + c]));
  }
  if (lists[0].length < 200) return { plain: false, colour: null };
  const sorted = lists.map((l) => l.slice().sort((a, b) => a - b)), colour = sorted.map((l) => l[l.length >> 1]);
  const off = lists[0].map((_, i) => shade([lists[0][i], lists[1][i], lists[2][i]], 0, { colour })).sort((a, b) => a - b);
  return { colour, plain: Math.min(...colour) > 90 && off[Math.floor(off.length * 0.85)] < 260 };
};
// How far a colour is from the paper's, in light or in shadow: a shadow is the same colour, only darker.
const shade = (rgb, i, { colour: [r, g, b] }) => {
  const t = Math.min(1.12, Math.max(0.5, (rgb[i] * r + rgb[i + 1] * g + rgb[i + 2] * b) / (r * r + g * g + b * b)));
  return (rgb[i] - r * t) ** 2 + (rgb[i + 1] - g * t) ** 2 + (rgb[i + 2] - b * t) ** 2 + (t < 0.8 ? ((0.8 - t) * 90) ** 2 : 0);
};
// Packs and bottles have calm outlines. Each of the four sides is followed along its length, and short bumps and notches
// are replaced by what lies around them. A shape that this would change much, such as a bunch of bananas, is left alone.
const even = (m, w, h) => {
  const side = (count, max, at) => {
    const from = new Float32Array(count).fill(NaN), to = new Float32Array(count).fill(NaN);
    let first = -1, last = -1;
    for (let i = 0; i < count; i++) for (let k = 0; k < max; k++) if (at(i, k) > 0.5) { if (Number.isNaN(from[i])) from[i] = k; to[i] = k; if (first < 0) first = i; last = i; }
    const calm = (line) => {
      const reach = Math.max(2, Math.round((last - first) * 0.045)), pick = line.slice(), out = line.slice();
      for (let i = first; i <= last; i++) { const near = Math.min(reach, i - first, last - i), l = Array.from(line.subarray(i - near, i + near + 1)).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b); pick[i] = l[l.length >> 1]; }
      for (let i = first; i <= last; i++) { const near = Math.min(4, i - first, last - i); let t = 0; for (let j = i - near; j <= i + near; j++) t += pick[j]; out[i] = t / (2 * near + 1); }
      return out;
    };
    return first < 0 ? [from, to] : [calm(from), calm(to)];
  };
  const [left, right] = side(h, w, (y, x) => m[y * w + x]), [top, bottom] = side(w, h, (x, y) => m[y * w + x]), out = new Float32Array(m.length);
  let both = 0, any = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = m[i] > 0.5, b = x >= left[y] - 0.5 && x <= right[y] + 0.5 && y >= top[x] - 0.5 && y <= bottom[x] + 0.5;
    out[i] = b ? 1 : 0;
    if (a && b) both++;
    if (a || b) any++;
  }
  return both > any * 0.93 ? out : m;
};
// For every spot, about how many steps it is from the nearest spot with this value.
const far = (m, w, h, value) => {
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = m[i] === value ? 0 : 1e6;
  const pass = (i, x, y, s) => {
    let v = d[i];
    if (x - s >= 0 && x - s < w) v = Math.min(v, d[i - s] + 1);
    if (y - s >= 0 && y - s < h) { v = Math.min(v, d[i - s * w] + 1); for (const e of [-1, 1]) if (x + e >= 0 && x + e < w) v = Math.min(v, d[i - s * w + e] + 1.41); }
    d[i] = v;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pass(y * w + x, x, y, 1);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) pass(y * w + x, x, y, -1);
  return d;
};
// How far a pack leans, if turning it a little clearly makes it fit an upright box better. 0 for round things.
const lean = (m, w, h) => {
  const rim = [];
  let area = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (m[i] <= 0.5) continue; area++; if (!x || !y || x === w - 1 || y === h - 1 || m[i - 1] <= 0.5 || m[i + 1] <= 0.5 || m[i - w] <= 0.5 || m[i + w] <= 0.5) rim.push([x, y]); }
  const size = (t) => {
    const c = Math.cos(t), s = Math.sin(t);
    let a = 1e9, b = -1e9, e = 1e9, f = -1e9;
    for (const [x, y] of rim) { const u = x * c + y * s, v = y * c - x * s; if (u < a) a = u; if (u > b) b = u; if (v < e) e = v; if (v > f) f = v; }
    return (b - a) * (f - e);
  };
  const now = size(0);
  let best = 0, least = now;
  for (let deg = -14; deg <= 14; deg += 0.5) { const z = size(deg * Math.PI / 180); if (z < least) { least = z; best = deg; } }
  return Math.abs(best) < 14 && least < now * 0.985 && area > least * 0.7 ? best * Math.PI / 180 : 0;
};

// The second model: given some points on a thing, it finds the whole of that thing and nothing else, such as the pack
// but not the hand that holds it. It gets a part of the photo (left, top, right, bottom) and gives a value for each spot.
const touched = async (session, { data, width: w, height: h }, points, [x0, y0, x1, y1]) => {
  const n = FIELD * FIELD, input = new Float32Array(4 * n), sx = (x1 - x0) / FIELD, sy = (y1 - y0) / FIELD, px = Math.max(1, Math.round(sx)), py = Math.max(1, Math.round(sy));
  for (let y = 0; y < FIELD; y++) for (let x = 0; x < FIELD; x++) for (let j = 0; j < py; j++) for (let i = 0; i < px; i++) {
    const p = (Math.min(h - 1, Math.floor(y0 + (y + (j + 0.5) / py) * sy)) * w + Math.min(w - 1, Math.floor(x0 + (x + (i + 0.5) / px) * sx))) * 4;
    for (let c = 0; c < 3; c++) input[c * n + y * FIELD + x] += data[p + c] / (255 * px * py);
  }
  for (const [u, v] of points) {
    const cx = (u * w - x0) / sx, cy = (v * h - y0) / sy;
    for (let y = Math.max(0, Math.ceil(cy - 6)); y <= Math.min(FIELD - 1, cy + 6); y++) for (let x = Math.max(0, Math.ceil(cx - 6)); x <= Math.min(FIELD - 1, cx + 6); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= 36) input[3 * n + y * FIELD + x] = 1;
  }
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 4, FIELD, FIELD]) }), sure = out[session.outputNames[0]].data;
  return (x, y) => (x < x0 || x > x1 || y < y0 || y > y1 ? 0 : between(sure, FIELD, FIELD, (x - x0) / sx - 0.5, (y - y0) / sy - 0.5));
};
// Points spread over the thick middle part of a shape, where the product itself is most likely to be.
const middle = (m, w, h, part) => {
  const d = far(m.map((v) => (v > 0.5 ? 1 : 0)), w, h, 0);
  let best = 0, most = 0;
  for (let i = 0; i < d.length; i++) {
    const x = i % w, y = Math.floor(i / w), near = ((x / w - 0.5) ** 2 + (y / h - 0.5) ** 2) / 0.18;
    d[i] = Math.min(d[i], x + 1, y + 1, w - x, h - y);
    if (d[i] * Math.exp(-near) > most) { most = d[i] * Math.exp(-near); best = i; }
  }
  if (!most) return [];
  let spots = [];
  groups(w, h, (i) => d[i] >= Math.max(1, part * d[best]), (list) => { if (list.includes(best)) spots = list; });
  const points = [best], gap = spots.map(() => Infinity);
  while (points.length < 9) {
    const last = points.at(-1);
    let next = -1, space = Math.max(w, h) * 0.05;
    spots.forEach((i, n) => { gap[n] = Math.min(gap[n], Math.hypot(i % w - last % w, Math.floor(i / w) - Math.floor(last / w))); if (gap[n] > space) { space = gap[n]; next = i; } });
    if (next < 0) break;
    points.push(next);
  }
  return points.map((i) => [(i % w + 0.5) / w, (Math.floor(i / w) + 0.5) / h]);
};
// The thing under the points: first in the whole photo, then once more from nearer by.
const thing = async (session, img, points, mw, mh, again) => {
  const { width: w, height: h } = img;
  let m = new Float32Array(mw * mh), box = [0, 0, w, h];
  for (let round = 0; round < 2; round++) {
    const at = await touched(session, img, points, box);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) m[y * mw + x] = at((x + 0.5) * w / mw, (y + 0.5) * h / mh);
    // Only the pieces that a point lies on, and other large ones.
    const on = new Set(points.map(([u, v]) => Math.min(mh - 1, Math.floor(v * mh)) * mw + Math.min(mw - 1, Math.floor(u * mw)))), found = [];
    groups(mw, mh, (i) => m[i] > 0.5, (list) => found.push(list));
    const biggest = Math.max(0, ...found.map((l) => l.length));
    for (const l of found) if (l.length < biggest * 0.1 && !(l.length > biggest * 0.02 && l.some((i) => on.has(i)))) for (const i of l) m[i] = 0;
    let x0 = mw, y0 = mh, x1 = -1, y1 = -1;
    for (let i = 0; i < m.length; i++) if (m[i] > 0.5) { const x = i % mw, y = Math.floor(i / mw); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) break;
    const mx = (x1 - x0) * 0.12 + 2, my = (y1 - y0) * 0.12 + 2;
    box = [Math.max(0, x0 - mx) * w / mw, Math.max(0, y0 - my) * h / mh, Math.min(mw, x1 + 1 + mx) * w / mw, Math.min(mh, y1 + 1 + my) * h / mh];
    if (again) points = middle(m, mw, mh, again);
  }
  return m;
};

// Whether a small part beside the product looks like the product next to it, and not like what lies around it.
const belongs = ({ data, width: w, height: h }, list, m, mw, mh) => {
  const own = new Set(list), at = (i) => (Math.floor((Math.floor(i / mw) + 0.5) * h / mh) * w + Math.floor((i % mw + 0.5) * w / mw)) * 4, sides = [new Set(), new Set()], REACH = 7;
  for (const i of list) {
    const x = i % mw, y = Math.floor(i / mw);
    for (let b = -REACH; b <= REACH; b += 1) for (let a = -REACH; a <= REACH; a += 1) { const u = x + a, v = y + b, j = v * mw + u; if (u >= 0 && v >= 0 && u < mw && v < mh && !own.has(j)) sides[m[j] > EDGE ? 1 : 0].add(j); }
  }
  if (!sides[0].size || !sides[1].size) return true;
  // How far each spot is from the most alike ones on either side.
  const near = (i, side) => { const q = at(i), all = []; for (const j of side) { const o = at(j); all.push((data[q] - data[o]) ** 2 + (data[q + 1] - data[o + 1]) ** 2 + (data[q + 2] - data[o + 2]) ** 2); } return all.sort((a, b) => a - b)[Math.floor(all.length * 0.1)]; };
  const some = list.filter((_, i) => i % Math.ceil(list.length / 60) === 0);
  return some.filter((i) => near(i, sides[1]) < near(i, sides[0])).length > some.length * 0.5;
};
// Jars, bottles and boxes look the same left and right. When the shape nearly does, a bite on one side is filled from the other.
const mirrored = (img, m, w, h) => {
  let x0 = w, x1 = -1, area = 0, best = null, most = 0;
  for (let i = 0; i < m.length; i++) if (m[i] > 0.5) { const x = i % w; area++; if (x < x0) x0 = x; if (x > x1) x1 = x; }
  const reach = Math.round((x1 - x0) * 0.04);
  for (let sum = x0 + x1 - reach; sum <= x0 + x1 + reach; sum++) {
    let both = 0;
    for (let i = 0; i < m.length; i++) if (m[i] > 0.5) { const x = i % w, o = sum - x; if (o >= 0 && o < w && m[i - x + o] > 0.5) both++; }
    if (both > most) { most = both; best = sum; }
  }
  if (most / (2 * area - most) < 0.93) return m;
  const full = m.map((v, i) => { const x = i % w, o = best - x; return v > 0.5 || (o >= 0 && o < w && m[i - x + o] > 0.5) ? 1 : 0; });
  groups(w, h, (i) => full[i] && m[i] <= 0.5, (list) => { if (!belongs(img, list, m, w, h)) for (const i of list) full[i] = 0; }); // it was paper after all
  return full;
};
// A sheet of paper on a dark floor stands out more than the product on it, so the first model may take the whole sheet.
// The sign of that: the shape is large, runs out of the photo, is one plain pale colour all along its rim, and lies on
// something darker. A white pack is pale too, but it lies whole in the photo, mostly on paper as pale as itself.
// Gives only the sheet then, with the floor painted over, so that the product is the one thing left to find.
const sheet = ({ data, width: w, height: h }, sure, mw, mh) => {
  const m = sure.map((v) => (v > EDGE ? 1 : 0)), size = Math.max(mw, mh), at = (i) => (Math.floor((Math.floor(i / mw) + 0.5) * h / mh) * w + Math.floor((i % mw + 0.5) * w / mw)) * 4;
  groups(mw, mh, (i) => !m[i], (list, edge) => { if (!edge) for (const i of list) m[i] = 1; });
  if (amount(m, 0.5) < 0.35) return null;
  const border = (i) => { const x = i % mw; return !x || x === mw - 1 || i < mw || i >= m.length - mw; };
  if (m.filter((v, i) => v && border(i)).length < size * 0.04) return null;
  const deep = far(m, mw, mh, 0), rim = [], floor = [];
  sure.forEach((v, i) => { if (v < 0.1) floor.push(Math.max(...data.subarray(at(i), at(i) + 3))); });
  for (let i = 0; i < m.length; i++) if (deep[i] > size * 0.012 && deep[i] < size * 0.05) rim.push(at(i));
  const [r, g, b] = [0, 1, 2].map((c) => rim.map((q) => data[q + c]).sort((x, y) => x - y)[rim.length >> 1]);
  if (!rim.length || Math.min(r, g, b) < 100 || Math.max(r, g, b) - Math.min(r, g, b) > 45) return null;
  if (floor.sort((x, y) => x - y)[floor.length >> 1] > Math.max(r, g, b) - 50) return null;
  const pale = rim.filter((q) => { const lo = Math.min(data[q], data[q + 1], data[q + 2]), hi = Math.max(data[q], data[q + 1], data[q + 2]); return lo > 60 && hi - lo < 50; }).length;
  if (pale < rim.length * 0.85) return null;
  // The sheet from its first to its last spot in each row, a little in from its border.
  const inner = m.map((_, i) => (deep[i] > size * 0.012 ? 1 : 0)), from = new Int32Array(mh).fill(-1), to = new Int32Array(mh).fill(-1);
  let x0 = mw, x1 = -1, y0 = mh, y1 = -1;
  for (let i = 0; i < inner.length; i++) if (inner[i]) { const x = i % mw, y = (i - x) / mw; if (from[y] < 0) from[y] = x; to[y] = x; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  const left = Math.floor(x0 * w / mw), top = Math.floor(y0 * h / mh), cw = Math.ceil((x1 + 1) * w / mw) - left, ch = Math.ceil((y1 + 1) * h / mh) - top, out = new ImageData(cw, ch);
  for (let y = 0; y < ch; y++) {
    const row = Math.min(y1, Math.floor((y + top + 0.5) * mh / h)), a = Math.ceil(Math.max(0, from[row]) * w / mw), z = from[row] < 0 ? w - 1 : Math.floor((to[row] + 1) * w / mw) - 1;
    for (let x = 0; x < cw; x++) { const q = ((y + top) * w + Math.min(z, Math.max(a, x + left))) * 4, o = (y * cw + x) * 4; for (let c = 0; c < 4; c++) out.data[o + c] = data[q + c]; }
  }
  return out;
};
// Takes away something lower that stands right beside the product, such as another pack. The sign of that: the product's
// side runs straight down, steps out, and in the photo it goes on straight down to the ground.
const alone = ({ data, width: w, height: h }, m, mw, mh) => {
  let top = mh, bottom = -1, area = 0;
  for (let i = 0; i < m.length; i++) if (m[i] > EDGE) { const y = Math.floor(i / mw); area++; if (y < top) top = y; bottom = y; }
  const high = bottom - top + 1;
  for (const side of [1, -1]) {
    const last = new Int32Array(mh).fill(-1); // the outermost spot of each row, counted from the other side
    for (let y = top; y <= bottom; y++) for (let x = 0; x < mw; x++) if (m[y * mw + (side > 0 ? x : mw - 1 - x)] > EDGE) last[y] = x;
    let best = null;
    for (let slant = -0.3; slant <= 0.301; slant += 0.02) for (let from = 0; from < mw; from++) {
      const at = (y) => from + slant * (y - top);
      let fits = 0, free = 0, y = top + Math.round(high * 0.03);
      for (; y <= bottom && last[y] - at(y) < 3; y++) { free++; if (Math.abs(last[y] - at(y)) <= 1.5) fits++; }
      if (free < high * 0.2 || fits < free * 0.85 || bottom - y < high * 0.12) continue;
      // Another pack begins with a step. A bag that only gets wider towards its foot does so little by little.
      let widest = 0;
      for (let v = y; v <= bottom; v++) widest = Math.max(widest, last[v] - at(v));
      if (last[Math.min(bottom, y + Math.round(high * 0.04))] - at(y) < widest * 0.7) continue;
      let beyond = 0, cut = 0, change = 0, rows = 0;
      for (let v = y; v <= bottom; v++) {
        const x = at(v);
        if (last[v] - x > 3) beyond++;
        for (let u = Math.ceil(x); u <= last[v]; u++) if (m[v * mw + (side > 0 ? u : mw - 1 - u)] > EDGE) cut++;
        const spot = (u) => { const c = Math.min(w - 1, Math.max(0, Math.round(((side > 0 ? u : mw - 1 - u) + 0.5) * w / mw))); return (Math.min(h - 1, Math.round((v + 0.5) * h / mh)) * w + c) * 4; }, a = spot(x - 2), b = spot(x + 3);
        change += Math.hypot(data[a] - data[b], data[a + 1] - data[b + 1], data[a + 2] - data[b + 2]); rows++;
      }
      change /= rows;
      if (beyond < rows * 0.9 || cut < area * 0.03 || cut > area * 0.45 || change < 30) continue;
      const score = change * (fits / free) * Math.min(1, free / high + 0.4);
      if (!best || score > best.score) best = { score, at, y };
    }
    if (best) { m = m.slice(); for (let y = best.y; y <= bottom; y++) for (let x = Math.ceil(best.at(y) + 0.5); x < mw; x++) m[y * mw + (side > 0 ? x : mw - 1 - x)] = 0; }
  }
  return m;
};
// Follows the outline of the product as one calm line, and moves that line onto the real edge in the photo.
// Gives lines in photo points: clockwise around the product, the other way around an opening such as a handle's.
const trace = (img, m, mw, mh) => {
  const { data, width: w, height: h } = img, shape = mirrored(img, m, mw, mh), at = (a, x, y) => x >= 0 && y >= 0 && x < mw && y < mh && a[y * mw + x] > 0.5, on = (x, y) => at(shape, x, y);
  const next = new Map(), W = mw + 1;
  const step = (a, b, c, d) => { const k = b * W + a; if (!next.has(k)) next.set(k, []); next.get(k).push(d * W + c); };
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) if (on(x, y)) {
    if (!on(x, y - 1)) step(x, y, x + 1, y);
    if (!on(x + 1, y)) step(x + 1, y, x + 1, y + 1);
    if (!on(x, y + 1)) step(x + 1, y + 1, x, y + 1);
    if (!on(x - 1, y)) step(x, y + 1, x, y);
  }
  const loops = [];
  for (const [from, ends] of next) while (ends.length) {
    const loop = [];
    for (let i = from; next.get(i)?.length;) { loop.push([(i % W) * w / mw, Math.floor(i / W) * h / mh]); i = next.get(i).pop(); }
    if (loop.length > 24) loops.push(loop);
  }
  if (!loops.length) return [];
  const all = loops.flat(), size = Math.max(...[0, 1].map((c) => all.reduce((t, q) => Math.max(t, q[c]), 0) - all.reduce((t, q) => Math.min(t, q[c]), 1e9))), unit = size / 700;
  const evenly = (line) => { // points one unit apart
    const out = [];
    let over = 0;
    line.forEach(([x, y], i) => {
      const [u, v] = line[(i + 1) % line.length], d = Math.hypot(u - x, v - y);
      for (; over < d; over += unit) out.push([x + ((u - x) * over) / d, y + ((v - y) * over) / d]);
      over -= d;
    });
    return out;
  };
  const calm = (list, width) => { // a soft mean along a closed line, for points or for numbers
    const reach = Math.ceil(width * 2.5), n = list.length, f = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / 2 / width ** 2)), sum = f.reduce((a, b) => a + b), wrap = (i) => ((i % n) + n) % n;
    return list.map((q, i) => (Array.isArray(q) ? [0, 1].map((c) => f.reduce((t, v, j) => t + v * list[wrap(i + j - reach)][c], 0) / sum) : f.reduce((t, v, j) => t + v * list[wrap(i + j - reach)], 0) / sum));
  };
  // Small bites are bridged with a straight line, as if a rubber band lay around the product; deep ones belong to its shape.
  const bridged = (line) => {
    const order = line.map((_, i) => i).sort((a, b) => line[a][0] - line[b][0] || line[a][1] - line[b][1]), turn = (a, b, c) => (line[b][0] - line[a][0]) * (line[c][1] - line[a][1]) - (line[b][1] - line[a][1]) * (line[c][0] - line[a][0]);
    const half = (list) => { const o = []; for (const i of list) { while (o.length > 1 && turn(o.at(-2), o.at(-1), i) <= 0) o.pop(); o.push(i); } return o.slice(0, -1); };
    const band = [...half(order), ...half(order.reverse())].sort((a, b) => a - b), out = [];
    band.forEach((a, j) => {
      const b = band[(j + 1) % band.length], n = (b - a + line.length) % line.length, [x, y] = line[a], [u, v] = line[b], d = Math.hypot(u - x, v - y) || 1;
      let deep = 0;
      for (let i = 1; i < n; i++) { const [p, q] = line[(a + i) % line.length]; deep = Math.max(deep, Math.abs((u - x) * (q - y) - (v - y) * (p - x)) / d); }
      if (deep < size * 0.035) out.push([x, y]); else for (let i = 0; i < n; i++) out.push(line[(a + i) % line.length]);
    });
    return out;
  };
  const K = 20, SIDE = 3, count = 2 * K + 1;
  const areas = loops.map((loop) => loop.reduce((t, [x, y], i) => { const [u, v] = loop[(i + 1) % loop.length]; return t + (x * v - u * y) / 2; }, 0)), biggest = Math.max(...areas);
  return loops.filter((_, i) => areas[i] > 0.05 * biggest || areas[i] < -0.015 * biggest).map((loop) => {
    const area = areas[loops.indexOf(loop)];
    let line = calm(evenly(loop), 5);
    if (area > 0) line = calm(evenly(bridged(line)), 4);
    const n = line.length;
    if (n < 60) return line;
    const out = calm(line.map((_, i) => { const [a, b] = line[(i + n - 2) % n], [c, d] = line[(i + 2) % n], l = Math.hypot(c - a, d - b) || 1; return [(d - b) / l, (a - c) / l]; }), 3); // which way is out
    // The colours along a short line across the outline, at every point of it.
    const wide = count + 2 * SIDE, raw = new Float32Array(n * wide * 3), look = new Float32Array(n * wide * 3);
    line.forEach(([x, y], i) => { for (let k = 0; k < wide; k++) for (let c = 0; c < 3; c++) {
      const off = (k - K - SIDE) * unit, px = Math.min(w - 1.001, Math.max(0, x + out[i][0] * off - 0.5)), py = Math.min(h - 1.001, Math.max(0, y + out[i][1] * off - 0.5)), fx = Math.floor(px), fy = Math.floor(py), u = px - fx, v = py - fy, p = (fy * w + fx) * 4 + c;
      raw[(i * wide + k) * 3 + c] = (data[p] * (1 - u) + data[p + 4] * u) * (1 - v) + (data[p + w * 4] * (1 - u) + data[p + w * 4 + 4] * u) * v;
    } });
    for (let i = 0; i < n; i++) for (let j = -3; j <= 3; j++) { const q = ((i + j + n) % n) * wide * 3; for (let k = 0; k < wide * 3; k++) look[i * wide * 3 + k] += raw[q + k] / 7; }
    const cost = new Float32Array(n * count);
    line.forEach(([x, y], i) => {
      let near = 0; // where the model saw the edge: here, or further in where a bite was bridged
      while (near < K && !at(m, Math.floor((x - out[i][0] * near * unit) * mw / w), Math.floor((y - out[i][1] * near * unit) * mh / h))) near++;
      if (near === K) near = 0;
      for (let k = 0; k < count; k++) {
        const off = k - K, away = Math.max(0, off, -near - off) / K;
        let step = 0;
        for (let c = 0; c < 3; c++) { let d = 0; for (let t = 1; t <= SIDE; t++) d += look[(i * wide + k + SIDE + t) * 3 + c] - look[(i * wide + k + SIDE - t) * 3 + c]; step += (d / SIDE) ** 2; }
        step = Math.sqrt(step);
        cost[i * count + k] = 1.1 * away ** 1.5 + (0.35 * Math.min(near, Math.max(0, -off))) / K - step / (step + 45); // in a bridged bite, rather the outer edge
      }
    });
    // The best line through all of them: on strong edges, and without jumps.
    const extra = Math.min(n, 150), total = n + 2 * extra, came = new Int8Array(total * count), JUMP = 0.45;
    let sum = new Float32Array(count);
    for (let t = 0; t < total; t++) {
      const now = new Float32Array(count), i = (t - extra + n) % n;
      for (let k = 0; k < count; k++) {
        let best = sum[k], move = 0;
        if (k && sum[k - 1] + JUMP < best) { best = sum[k - 1] + JUMP; move = -1; }
        if (k < count - 1 && sum[k + 1] + JUMP < best) { best = sum[k + 1] + JUMP; move = 1; }
        now[k] = best + cost[i * count + k]; came[t * count + k] = move;
      }
      sum = now;
    }
    const off = new Array(n);
    for (let t = total - 1, k = sum.indexOf(Math.min(...sum)); t >= 0; t--) { if (t >= extra && t < extra + n) off[t - extra] = k - K; k += came[t * count + k]; }
    const smooth = calm(off, 3);
    const found = calm(line.map(([x, y], i) => [x + out[i][0] * (smooth[i] - 0.9) * unit, y + out[i][1] * (smooth[i] - 0.9) * unit]), 2); // a little inside, so no background shows
    // Long sides are smoothed much more than corners, which stay sharp.
    const soft = calm(found, 11), REACH = 16;
    const bend = found.map(([x, y], i) => { const [a, b] = found[(i + n - REACH) % n], [c, d] = found[(i + REACH) % n]; return Math.abs(Math.atan2((x - a) * (d - y) - (y - b) * (c - x), (x - a) * (c - x) + (y - b) * (d - y))); });
    const part = calm(bend.map((_, i) => { let most = 0; for (let j = -12; j <= 12; j++) most = Math.max(most, bend[(i + j + n) % n]); return Math.min(1, Math.max(0, (0.95 - most) / 0.3)); }), 4);
    return found.map(([x, y], i) => [x + (soft[i][0] - x) * part[i], y + (soft[i][1] - y) * part[i]]);
  });
};
// Fills the lines: how much of every photo point lies inside, from 0 to 255.
const filled = (lines, w, h) => {
  const PER = 4, rows = Array.from({ length: h * PER }, () => []), out = new Uint8ClampedArray(w * h);
  for (const line of lines) line.forEach(([x, y], i) => {
    let [u, v] = line[(i + 1) % line.length], way = 1;
    if (v === y) return;
    if (v < y) { [x, y, u, v] = [u, v, x, y]; way = -1; }
    for (let r = Math.max(0, Math.ceil(y * PER - 0.5)); r < h * PER && (r + 0.5) / PER < v; r++) rows[r].push([x + ((u - x) * ((r + 0.5) / PER - y)) / (v - y), way]);
  });
  const part = new Float32Array(w);
  for (let y = 0; y < h; y++) {
    part.fill(0);
    for (let r = y * PER; r < (y + 1) * PER; r++) {
      let turns = 0, from = 0;
      for (const [x, way] of rows[r].sort((a, b) => a[0] - b[0])) {
        if (!turns) from = x;
        turns += way;
        if (!turns) for (let a = Math.max(0, from), b = Math.min(w, x), p = Math.floor(a); p < b; p++) part[p] += (Math.min(b, p + 1) - Math.max(a, p)) / PER;
      }
    }
    for (let x = 0; x < w; x++) out[y * w + x] = part[x] * 255;
  }
  return out;
};

const EDGE = 0.45, PART = 0.6;
const amount = (m, edge) => m.reduce((n, v) => n + (v > edge), 0) / m.length;
// more: the owner saw that a part is missing. Then everything that either model found is kept, and no step takes any away.
const cut = async (img, more, onSheet) => {
  const { data, width: w, height: h } = img, { finder, toucher } = await (ready ??= start().catch((x) => { ready = null; throw x; }));
  const size = (side) => { const k = side / Math.max(w, h); return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))]; }, [mw, mh] = size(400);
  // Two looks with different margins: a part one of them misses, the other mostly finds.
  const one = await look(finder, img, 0.15), two = await look(finder, img, 0.3), all = new Float32Array(mw * mh), found = [];
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { const u = (x + 0.5) / mw, v = (y + 0.5) / mh; all[y * mw + x] = Math.max(one(u, v), two(u, v)); }
  groups(mw, mh, (i) => all[i] > EDGE, (list) => found.push(list));
  const biggest = Math.max(0, ...found.map((l) => l.length));
  for (const l of found) if (l.length < biggest * 0.1) for (const i of l) all[i] = 0;
  const paperOnly = !onSheet && !more && sheet(img, all, mw, mh), done = paperOnly && await cut(paperOnly, false, true);
  if (done) return done;
  let m = all, near = false;
  for (const part of [PART, 0.3]) { // when only a picture printed on the pack was found, once more with points further apart
    const points = middle(all, mw, mh, part), next = points.length ? await thing(toucher, img, points, mw, mh, PART) : null;
    if (next && amount(next, 0.5) > amount(all, EDGE) * 0.45 && amount(next, 0.5) < 0.97) { m = next; near = true; break; }
  }
  if (more) { m = all.map((v, i) => Math.max(v, near ? m[i] : 0)); near = true; }
  else if (near) m = alone(img, m, mw, mh);
  const paper = around(img, m, mw, mh);
  // The second model at times leaves out a small part that the first one is sure of, such as a dark seal. A hand is not small.
  // On white paper it may also leave out a large part of a white pack, such as a bottle's neck. A hand is not that pale.
  if (near && !more) {
    let extra = all.map((v, i) => (v > 0.8 && m[i] <= EDGE ? 1 : 0));
    for (const [size, value] of [[1, 0], [2, 1]]) extra = spread(extra, mw, mh, size, value);
    const own = amount(m, EDGE) * m.length, parts = [], white = (list) => paper.plain && list.filter((i) => { const q = (Math.floor((Math.floor(i / mw) + 0.5) * h / mh) * w + Math.floor((i % mw + 0.5) * w / mw)) * 4, hi = Math.max(data[q], data[q + 1], data[q + 2]), lo = Math.min(data[q], data[q + 1], data[q + 2]); return hi > 140 && hi - lo < hi * 0.2; }).length > list.length * 0.8;
    groups(mw, mh, (i) => extra[i] && all[i] > 0.6, (list) => { const part = list.filter((i) => m[i] <= EDGE); if (part.length && part.length < list.length) parts.push(part); });
    for (const list of parts.filter((l) => (l.length < own * 0.05 && belongs(img, l, m, mw, mh)) || (l.length < own * 0.5 && white(l)))) for (const i of list) m[i] = 1;
  }
  groups(mw, mh, (i) => m[i] <= EDGE, (list, edge) => { // a hole in the product is filled, unless it is surely open, such as the handle of a cup
    if (edge) return;
    const sum = list.reduce((t, i) => t + m[i], 0) / list.length, real = !more && list.length > 80 && (sum < 0.08 || (paper.plain && sum < 0.25 && list.filter((i) => {
      const p = Math.floor((Math.floor(i / mw) + 0.5) * h / mh) * w + Math.floor((i % mw + 0.5) * w / mw);
      return shade(data, p * 4, paper) < 300;
    }).length > list.length * 0.7));
    if (!real) for (const i of list) m[i] = 1;
  });
  for (let i = 0; i < m.length; i++) m[i] = m[i] > EDGE ? 1 : 0;
  // Packs seldom have bites taken out of them, so fill narrow ones; then take off thin threads, and smooth the outline.
  // This needs free space around the photo, or the gap between the product and the photo's edge would be filled too.
  const R = 4, rw = mw + 2 * R, rh = mh + 2 * R;
  let room = new Float32Array(rw * rh);
  for (let y = 0; y < mh; y++) room.set(m.subarray(y * mw, (y + 1) * mw), (y + R) * rw + R);
  for (const [size, value] of near ? [[R, 1], [R, 0], [1, 0], [1, 1]] : [[R, 1], [R, 0], [2, 0], [2, 1]]) room = spread(room, rw, rh, size, value);
  for (let y = 0; y < mh; y++) m.set(room.subarray((y + R) * rw + R, (y + R) * rw + R + mw), y * mw);
  const good = near ? { m, w: mw, h: mh } : refine(img, m, mw, mh, paper), whole = filled(trace(img, good.m, good.w, good.h), w, h); // the first model's outline is rough, the second one's is not
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) m[y * mw + x] = whole[Math.floor((y + 0.5) * h / mh) * w + Math.floor((x + 0.5) * w / mw)] > 127 ? 1 : 0;
  const tilt = lean(m, mw, mh);
  let x0 = w, y0 = h, x1 = -1, y1 = -1, kept = 0;
  const cos = Math.cos(tilt), sin = Math.sin(tilt), box = [Infinity, Infinity, -Infinity, -Infinity]; // the product's bounds once it is turned upright
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = data[(y * w + x) * 4 + 3] = whole[y * w + x];
    if (a < 128) continue;
    kept++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const u = x * cos + y * sin, v = y * cos - x * sin;
    if (u < box[0]) box[0] = u; if (v < box[1]) box[1] = v; if (u > box[2]) box[2] = u; if (v > box[3]) box[3] = v;
  }
  if (kept < w * h * 0.01 || kept > w * h * 0.985) return null; // nothing found, or nothing removed
  return { photo: img, tilt, box, paper: paper.plain ? paper.colour : null };
};
onmessage = async (e) => {
  try { const done = await cut(e.data.photo, e.data.more); postMessage({ done }, done ? [done.photo.data.buffer] : []); } catch (x) { postMessage({ failed: String(x?.message || x) }); }
};
