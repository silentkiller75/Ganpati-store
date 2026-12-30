// Cuts the product out of a photo, on the owner's own phone: no photo is sent anywhere.
// admin.js starts this only when a photo is added. See LICENSES.txt for the model and the library.
importScripts("ort.js");
const SIDE = 320; // the model looks at a picture of this size
const FILES = { "ort.wasm": 10595041, "model.onnx": 2333237 }, ALL = Object.values(FILES).reduce((a, b) => a + b);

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
  const [wasm, model] = await Promise.all(Object.keys(FILES).map(load));
  self.fetch = async () => new Response(wasm, { headers: { "content-type": "application/wasm" } }); // the library asks for the file we already have
  ort.env.wasm.numThreads = 1; // more would need special headers on the whole site
  return ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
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

const EDGE = 0.45;
const cut = async (img) => {
  const { data, width: w, height: h } = img, session = await (ready ??= start());
  // Two looks with different margins: a part one of them misses, the other mostly finds.
  const one = await look(session, img, 0.15), two = await look(session, img, 0.3);
  const k = 288 / Math.max(w, h), mw = Math.max(2, Math.round(w * k)), mh = Math.max(2, Math.round(h * k));
  let m = new Float32Array(mw * mh);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { const u = (x + 0.5) / mw, v = (y + 0.5) / mh; m[y * mw + x] = Math.max(one(u, v), two(u, v)); }
  // Leave out specks, and fill holes inside the product.
  const found = [];
  groups(mw, mh, (i) => m[i] > EDGE, (list) => found.push(list));
  const biggest = Math.max(0, ...found.map((l) => l.length));
  for (const l of found) if (l.length < biggest * 0.1) for (const i of l) m[i] = 0;
  groups(mw, mh, (i) => m[i] <= EDGE, (list, edge) => { if (!edge) for (const i of list) m[i] = 1; });
  for (let i = 0; i < m.length; i++) m[i] = m[i] > EDGE ? 1 : 0;
  // Packs seldom have bites taken out of them, so fill narrow ones; then take off thin threads, and smooth the outline.
  // This needs free space around the photo, or the gap between the product and the photo's edge would be filled too.
  const R = 5, rw = mw + 2 * R, rh = mh + 2 * R;
  let room = new Float32Array(rw * rh);
  for (let y = 0; y < mh; y++) room.set(m.subarray(y * mw, (y + 1) * mw), (y + R) * rw + R);
  for (const [size, value] of [[R, 1], [R, 0], [2, 0], [2, 1]]) room = spread(room, rw, rh, size, value);
  for (let y = 0; y < mh; y++) m.set(room.subarray((y + R) * rw + R, (y + R) * rw + R + mw), y * mw);
  for (let round = 0; round < 2; round++) for (const [across, max] of [[1, mw], [mw, mh]]) {
    const next = new Float32Array(m.length);
    for (let i = 0; i < m.length; i++) {
      const p = across === 1 ? i % mw : Math.floor(i / mw), a = p > 0 ? m[i - across] : m[i], b = p < max - 1 ? m[i + across] : m[i];
      next[i] = (a + 2 * m[i] + b) / 4;
    }
    m = next;
  }
  // Up to the photo's size. The cut runs a little inside the outline, so no background shows around the product.
  let x0 = w, y0 = h, x1 = -1, y1 = -1, kept = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Math.min(1, Math.max(0, (between(m, mw, mh, (x + 0.5) * mw / w - 0.5, (y + 0.5) * mh / h - 0.5) - 0.5) / 0.3));
    data[(y * w + x) * 4 + 3] = Math.round(a * 255);
    if (a > 0.5) { kept++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (kept < w * h * 0.01 || kept > w * h * 0.985) return null; // nothing found, or nothing removed
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.set(data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x0 + cw) * 4), y * cw * 4);
  return new ImageData(out, cw, ch);
};
onmessage = async (e) => {
  try { const done = await cut(e.data); postMessage({ done }, done ? [done.data.buffer] : []); } catch (x) { postMessage({ failed: String(x?.message || x) }); }
};
