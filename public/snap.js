// Quick photos: the camera stays open, one tap takes a product's photo and moves to the next product.
// Photos are saved in the background, so nobody waits for the internet. Loaded only when the owner opens it.
window.quickPhotos = ({ box, products, categories, best, api, art, esc, pack, toCanvas, done }) => {
  const at = new Map(best.map((id, i) => [id, i])), first = (p) => at.get(p.id) ?? 99;
  let group = "", list = [], i = 0, stream = null, blocked = false, closing = false, taken = 0;
  const shots = new Map(); // product id -> { url, blob, state: "saving" | "saved" | "failed" }
  const $$ = (s) => box.querySelector(s), fits = (p, c) => (c === "ready" ? p.image.startsWith("ready-") : !p.image && (!c || p.cat === c)), left = (c) => products.filter((p) => fits(p, c)).length;
  const fill = () => { list = products.filter((p) => fits(p, group)); if (!group || group === "ready") list.sort((a, b) => first(a) - first(b)); i = 0; };
  const busy = () => [...shots.values()].filter((s) => s.state === "saving").length, failed = () => [...shots].filter(([, s]) => s.state === "failed");

  // A light, plain background is turned white, so photos taken on paper all match. Other backgrounds stay as they are.
  const whiten = (c) => {
    const g = c.getContext("2d"), w = c.width, h = c.height, all = g.getImageData(0, 0, w, h), d = all.data, edge = Math.round(Math.min(w, h) * 0.05), rim = [[], [], []];
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) if (x < edge || y < edge || x >= w - edge || y >= h - edge) for (let k = 0; k < 3; k++) rim[k].push(d[(y * w + x) * 4 + k]);
    const mid = rim.map((v) => v.sort((a, b) => a - b)[Math.floor(v.length * 0.4)]);
    if (Math.min(...mid) < 110 || Math.max(...mid) - Math.min(...mid) > 40) return c;
    const up = mid.map((v) => Math.min(2, 250 / v));
    for (let n = 0; n < d.length; n += 4) for (let k = 0; k < 3; k++) d[n + k] *= up[k]; // the array itself stops at 255
    g.putImageData(all, 0, 0);
    return c;
  };

  const progress = () => {
    const wait = busy(), bad = failed().length;
    $$("#q-count").textContent = `${taken} done, ${left(group)} left` + (wait ? `. Saving ${wait}` : "");
    $$("#q-retry").hidden = !bad;
    $$("#q-retry").textContent = `${bad} not saved. Try again`;
    if (closing && !wait) shut();
  };
  const draw = () => {
    const p = list[i], shot = p && shots.get(p.id);
    $$("#q-item").hidden = !p; $$("#q-end").hidden = !!p;
    box.classList.toggle("has-shot", !!shot);
    if (p) {
      $$("#q-pic").innerHTML = shot ? `<img src="${shot.url}" alt="Your new photo">` : art(p);
      $$("#q-name").textContent = p.name;
      $$("#q-more").textContent = [p.hi, p.size].filter(Boolean).join(", ");
      $$("#q-mrp").value = p.mrp; $$("#q-price").value = p.price; $$("#q-ok").checked = !!p.checked;
      $$("#q-error").textContent = "";
    }
    $$("#q-back").disabled = !i;
    $$("#q-skip").textContent = shot ? "Next" : "Skip";
    $$("#q-shoot").setAttribute("aria-label", shot ? "Take this photo again" : "Take photo");
    $$("#q-end p").textContent = left(group) ? `You skipped ${left(group)}. You can do them later.` : "Every product here has a photo.";
    progress();
  };
  // What was typed for the price. Returns false when it can't be right, so that a slip isn't saved.
  const typed = (p) => {
    const mrp = Number($$("#q-mrp").value), price = Number($$("#q-price").value), checked = $$("#q-ok").checked;
    if (!(mrp > 0) || !(price > 0) || price > mrp) { $$("#q-error").textContent = "Check the MRP and price. The price can't be more than the MRP."; return false; }
    return mrp !== p.mrp || price !== p.price || checked !== !!p.checked ? { mrp, price, checked } : {};
  };
  const jobs = new Map(); // one save at a time for each product
  const send = (p, change, shot) => {
    if (shot) shot.state = "saving";
    const job = (jobs.get(p.id) || Promise.resolve()).then(async () => {
      try {
        const image = shot ? (await api("POST", "/admin/image", shot.blob)).id : p.image, { stock, ...rest } = p; // the count is left alone
        await api("PUT", "/admin/products/" + p.id, { ...rest, ...change, image });
        Object.assign(p, change, { image });
        if (shot) { shot.state = "saved"; if (!shot.again) taken++; }
      } catch (e) {
        if (shot) Object.assign(shot, { state: "failed", change }); else $$("#q-error").textContent = `${p.name}: ${e.message}`;
      }
      progress();
    });
    jobs.set(p.id, job);
    return job;
  };
  const move = (n) => { i = Math.max(0, Math.min(list.length, i + n)); draw(); };
  async function keep(canvas) {
    const p = list[i], change = p && typed(p);
    if (!p || !change) return;
    const blob = await pack(whiten(canvas)), old = shots.get(p.id), shot = { blob, url: URL.createObjectURL(blob), again: old?.state === "saved" };
    if (old) URL.revokeObjectURL(old.url);
    shots.set(p.id, shot);
    send(p, change, shot);
    move(1);
  }

  async function start() {
    if (stream?.active || !matchMedia("(pointer: coarse)").matches || !navigator.mediaDevices?.getUserMedia) return look();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (!box.open) return s.getTracks().forEach((t) => t.stop()); // closed while the phone was still asking
      stream = s;
      $$("video").srcObject = s;
      await $$("video").play();
    } catch { stream = null; blocked = true; }
    look();
  }
  const look = () => { box.classList.toggle("live", !!stream); $$("#q-blocked").hidden = !blocked; };
  const stop = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };
  const shut = () => {
    stop(); box.close();
    document.removeEventListener("visibilitychange", wake); removeEventListener("hashchange", shut); removeEventListener("beforeunload", hold);
    for (const s of shots.values()) URL.revokeObjectURL(s.url);
    done();
  };
  const wake = () => { if (!document.hidden && stream && !stream.active) { stream = null; start(); } };
  const hold = (e) => { if (busy()) e.preventDefault(); };

  box.innerHTML = `<div class="q-top"><button type="button" class="btn" id="q-close">Close</button><p id="q-count" role="status"></p><select id="q-group" aria-label="Which products"></select></div>
    <button type="button" class="btn danger" id="q-retry" hidden></button>
    <div id="q-item"><div class="q-view"><video playsinline muted></video><div id="q-pic"></div></div>
      <h2 id="q-name"></h2><p class="sub" id="q-more"></p>
      <div class="q-price"><label>MRP ₹<input id="q-mrp" type="number" min="1" step="any" inputmode="decimal"></label><label>Price ₹<input id="q-price" type="number" min="1" step="any" inputmode="decimal"></label><label class="a-tick"><input id="q-ok" type="checkbox">Price is right</label></div>
      <p class="error" id="q-error" role="alert"></p>
      <p class="hint" id="q-blocked" hidden>The camera is blocked here. Take or choose photos with these buttons, or allow the camera for this site in your browser's settings.</p>
      <div class="q-files"><label class="btn main file">Take photo<input type="file" accept="image/*" capture="environment" data-q="file"></label><label class="btn file">Choose photo<input type="file" accept="image/*" data-q="file"></label></div>
      <div class="q-end-row"><button type="button" class="btn" id="q-back">Back</button><button type="button" id="q-shoot"></button><button type="button" class="btn" id="q-skip">Skip</button></div></div>
    <div id="q-end" hidden><h2>That's all of them</h2><p></p><button type="button" class="go" id="q-done">Done</button></div>`;
  $$("#q-group").innerHTML = `<option value="">All products (${left("")})</option>${categories.filter((c) => left(c.id)).map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${left(c.id)})</option>`).join("")}${left("ready") ? `<option value="ready">Replace ready photos (${left("ready")})</option>` : ""}`;
  if (!left("")) $$("#q-group").value = group = left("ready") ? "ready" : "";
  $$("#q-group").onchange = (e) => { group = e.target.value; fill(); draw(); };
  $$("#q-shoot").onclick = () => {
    const v = $$("video"), side = Math.min(v.videoWidth, v.videoHeight), p = list[i];
    if (!side || !p) return;
    if (shots.has(p.id) && box.classList.contains("has-shot")) { box.classList.remove("has-shot"); $$("#q-pic").innerHTML = art(p); $$("#q-shoot").setAttribute("aria-label", "Take photo"); return; } // first show the camera again
    const c = Object.assign(document.createElement("canvas"), { width: 700, height: 700 });
    c.getContext("2d", { willReadFrequently: true }).drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, 700, 700);
    navigator.vibrate?.(30);
    keep(c);
  };
  $$("#q-skip").onclick = () => { const p = list[i], change = typed(p); if (!change) return; if (Object.keys(change).length) send(p, change); move(1); };
  $$("#q-back").onclick = () => move(-1);
  $$("#q-retry").onclick = () => { for (const [id, s] of failed()) send(products.find((p) => p.id === id), s.change, s); progress(); };
  for (const k of ["mrp", "price"]) $$("#q-" + k).oninput = () => { $$("#q-ok").checked = true; }; // a price typed by the owner is a checked price
  box.onchange = async (e) => {
    if (e.target.dataset.q !== "file" || !e.target.files[0]) return;
    const file = e.target.files[0];
    e.target.value = "";
    try { await keep(await toCanvas(file)); } catch (err) { $$("#q-error").textContent = err.message; }
  };
  const leave = (b) => {
    if (failed().length && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = "Close without them"; return; }
    if (busy()) { closing = true; b.textContent = "Saving"; b.disabled = true; return; }
    shut();
  };
  $$("#q-close").onclick = $$("#q-done").onclick = (e) => leave(e.currentTarget);
  box.oncancel = (e) => { e.preventDefault(); leave($$("#q-close")); };
  document.addEventListener("visibilitychange", wake); addEventListener("hashchange", shut); addEventListener("beforeunload", hold);
  fill(); draw(); box.showModal(); start();
};
