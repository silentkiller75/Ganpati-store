// The Sales report screen in admin, made with React. Only the owner's browser loads it, when that tab opens.
// After changing this file, run "npm run build", which writes public/report.js.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

const SHORT = { day: "numeric", month: "short" };
const name = (day, style = SHORT) => new Date(day * 864e5).toLocaleDateString("en-IN", { ...style, timeZone: "UTC" });
const spanName = (from, to) => (to - from === 1 ? name(from, { weekday: "short", ...SHORT }) : `${name(from)} to ${name(to - 1)}`);
const hourName = (h) => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const best = (list, key) => list.reduce((a, b) => (b[key] > (a?.[key] || 0) ? b : a), null);

// One bar per day up to a month, then per week, then per calendar month, so bars never get too thin to tap.
function groups({ from, to, days }) {
  const n = to - from, out = [];
  const monthEnd = (d) => { const x = new Date(d * 864e5); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 1) / 864e5; };
  for (let start = from; start < to;) {
    const end = Math.min(to, n <= 31 ? start + 1 : n <= 184 ? start + 7 : monthEnd(start));
    out.push({ from: start, to: end, sales: 0, orders: 0 });
    start = end;
  }
  for (const d of days) { const g = out.find((x) => d.day >= x.from && d.day < x.to); if (g) { g.sales += d.sales; g.orders += d.orders; } }
  return { bars: out, unit: n <= 31 ? "day" : n <= 184 ? "week" : "month" };
}
const scale = (max) => {
  const unit = 10 ** Math.floor(Math.log10(max)), step = [0.25, 0.5, 1, 2, 2.5, 5].map((k) => k * unit).find((k) => k >= 1 && Number.isInteger(k) && max / k <= 4) || unit * 5;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
};

// bars: [{ key, value, label, words }]. words is the full sentence, for the pointer, the keyboard and screen readers.
function Bars({ bars, every, show, onPick }) {
  const [at, setAt] = useState(-1), { top, ticks } = scale(Math.max(...bars.map((b) => b.value))), x = ((at + 0.5) / bars.length) * 100;
  return <div className="chart">
    <div className="y" aria-hidden="true">{ticks.map((t) => <span key={t}>{show(t)}</span>)}{ticks.map((t) => <i key={t} style={{ bottom: `${(t / top) * 100}%` }}>{show(t)}</i>)}</div>
    <div className="bars" onPointerLeave={() => setAt(-1)}>
      {ticks.slice(1).map((t) => <hr key={t} style={{ bottom: `${(t / top) * 100}%` }} />)}
      {bars.map((b, i) => <button type="button" key={b.key} aria-label={b.words} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(-1)} onClick={() => (onPick ? onPick(b) : setAt(i))}><i style={{ height: `${(b.value / top) * 100}%` }} /></button>)}
      {bars[at] && <div className="r-tip" style={{ left: `${x}%`, transform: `translateX(-${x}%)` }}>{bars[at].words}</div>}
    </div>
    <div className={every === 1 ? "x wrap" : "x"} aria-hidden="true">{bars.map((b, i) => <span key={b.key}>{i % every ? "" : b.label}</span>)}</div>
  </div>;
}

function Choice({ options, value, onPick, label }) {
  return <div className="a-tabs r-choice" role="group" aria-label={label}>{Object.entries(options).map(([k, v]) => <button type="button" key={k} aria-pressed={k === value} onClick={() => onPick(k)}>{v}</button>)}</div>;
}

const MOST = { today: "Today", week: "Last 7 days", month: "Last 30 days" };
function Most({ most, art }) {
  const [shown, setShown] = useState("today");
  return <section><h2 className="r-title">What sells most</h2><div className="r-phone"><Choice options={MOST} value={shown} onPick={setShown} label="Period for what sells most" /></div>
    <div className="r-most">{Object.entries(MOST).map(([k, title]) => <div className={`r-card${k === shown ? "" : " r-wide"}`} key={k}><h3>{title}</h3>
      {!most ? <p className="sub">Loading</p> : most[k].length ? <ol>{most[k].map((p) => <li key={p.id}><span className="thumb" dangerouslySetInnerHTML={{ __html: art(p.id) }} /><span><b>{p.name}</b> <span className="size">{p.size}</span></span><b className="r-n">{p.qty} sold</b></li>)}</ol> : <p className="sub">Nothing sold yet.</p>}
    </div>)}</div></section>;
}

function Products({ top, rupees }) {
  const [by, setBy] = useState("qty"), [all, setAll] = useState(false);
  const list = [...top].sort((a, b) => b[by] - a[by] || b.sales - a.sales), max = list[0]?.[by] || 1;
  return <div className="r-card"><div className="r-head"><h3>Products sold</h3><Choice options={{ qty: "By number", sales: "By money" }} value={by} onPick={setBy} label="Sort products" /></div>
    <table><thead><tr><th>Product</th><th>Sold</th><th>Sales</th></tr></thead><tbody>{list.slice(0, all ? undefined : 10).map((p) => <tr key={p.id}><td>{p.name} <span className="size">{p.size}</span><i className="r-line" style={{ width: `${(p[by] / max) * 100}%` }} /></td><td>{p.qty}</td><td>{rupees(p.sales)}</td></tr>)}</tbody></table>
    {list.length > 10 && <button type="button" className="btn" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}</div>;
}

function Result({ r, kit, onPick }) {
  const { rupees, PAIDS } = kit, whole = (x) => rupees(Math.round(x)), many = r.to - r.from > 1;
  const sales = r.days.reduce((s, d) => s + d.sales, 0), orders = r.days.reduce((s, d) => s + d.orders, 0);
  const before = many ? `The ${r.to - r.from} days before` : name(r.from - 1, { weekday: "short", ...SHORT });
  const summary = <><p className="r-big"><b>{whole(sales)}</b> from {plural(orders, "order")}</p><p className="sub">{before}: {whole(r.before.sales)} from {plural(r.before.orders, "order")}</p></>;
  if (!orders) return <div className="r-card">{summary}<p>No sales here.{r.cancelled ? ` ${plural(r.cancelled, "order")} cancelled.` : ""}</p></div>;
  const { bars, unit } = groups(r), day = best(bars, "sales"), hour = best(r.hours, "orders");
  const first = Math.min(6, r.hours[0].hour), last = Math.max(22, r.hours.at(-1).hour), hours = Array.from({ length: last - first + 1 }, (_, i) => r.hours.find((h) => h.hour === first + i) || { hour: first + i, orders: 0, sales: 0 });
  const words = (d) => `${spanName(d.from, d.to)}: ${rupees(d.sales)}, ${plural(d.orders, "order")}`;
  return <>
    <div className="r-card">{summary}<dl className="r-facts">
      {many && <div><dt>Best {unit}</dt><dd>{spanName(day.from, day.to)}<small>{whole(day.sales)}</small></dd></div>}
      <div><dt>Busiest time</dt><dd>{hourName(hour.hour)} to {hourName(hour.hour + 1)}<small>{plural(hour.orders, "order")}</small></dd></div>
      <div><dt>Average order</dt><dd>{whole(sales / orders)}</dd></div>
      <div><dt>Not paid yet</dt><dd>{whole(r.unpaid)}</dd></div>
      <div><dt>Cancelled</dt><dd>{r.cancelled}</dd></div></dl></div>
    {many && <div className="r-card"><h3>Sales each {unit}</h3><p className="sub">Tap a bar to see only that {unit}.</p>
      <Bars bars={bars.map((d) => ({ ...d, key: d.from, value: d.sales, words: words(d), label: name(d.from, unit === "month" ? { month: "short" } : SHORT) }))} every={bars.length <= 7 ? 1 : unit === "day" ? 7 : unit === "week" ? 5 : 3} show={rupees} onPick={onPick} />
      <details><summary>Show as a table</summary><table><thead><tr><th>{unit[0].toUpperCase() + unit.slice(1)}</th><th>Orders</th><th>Sales</th></tr></thead><tbody>{bars.map((d) => <tr key={d.from}><td>{spanName(d.from, d.to)}</td><td>{d.orders}</td><td>{rupees(d.sales)}</td></tr>)}</tbody></table></details></div>}
    <div className="r-two">
      <div className="r-card"><h3>Orders by time of day</h3>
        <Bars bars={hours.map((h) => ({ key: h.hour, value: h.orders, words: `${hourName(h.hour)} to ${hourName(h.hour + 1)}: ${plural(h.orders, "order")}, ${rupees(h.sales)}`, label: hourName(h.hour) }))} every={4} show={String} />
        <details><summary>Show as a table</summary><table><thead><tr><th>Time</th><th>Orders</th><th>Sales</th></tr></thead><tbody>{r.hours.map((h) => <tr key={h.hour}><td>{hourName(h.hour)} to {hourName(h.hour + 1)}</td><td>{h.orders}</td><td>{rupees(h.sales)}</td></tr>)}</tbody></table></details></div>
      <div className="r-card"><h3>Paid and udhaar</h3><table><thead><tr><th>Orders that are</th><th>Orders</th><th>Sales</th></tr></thead><tbody>{r.paid.map((p) => <tr key={p.paid}><td>{PAIDS[p.paid ? "paid" : "open"]}</td><td>{p.orders}</td><td>{rupees(p.sales)}</td></tr>)}</tbody></table></div>
    </div>
    <Products top={r.top} rupees={rupees} />
  </>;
}

function Report({ kit, start }) {
  const { PERIODS, TIMES, PAIDS, span, get } = kit;
  const [look, setLook] = useState(start), [zoom, setZoom] = useState(null), [again, setAgain] = useState(0);
  const [most, setMost] = useState(null), [news, setNews] = useState(false), [r, setR] = useState(null), [state, setState] = useState("loading"), [making, setMaking] = useState(false);
  const [from, to] = zoom ? [zoom.from, zoom.to] : span(look), valid = from < to, filter = `from=${from}&to=${to}&time=${look.time}&show=${look.show}`;
  const change = (x) => { setZoom(null); setLook({ ...look, ...x }); };
  useEffect(() => { kit.keep(look); }, [look]);
  useEffect(() => { kit.onRefresh(() => setNews(true)); }, []);
  useEffect(() => { let live = true; get("/admin/most").then((x) => { if (live && x) setMost(x); }); return () => { live = false; }; }, [again]);
  // "live" drops an answer that arrives after the owner has already chosen something else.
  useEffect(() => {
    if (!valid) return;
    let live = true;
    setState("loading");
    get("/admin/report?" + filter).then((x) => { if (!live) return; if (x) setR(x); setState(x ? "ready" : "failed"); });
    return () => { live = false; };
  }, [filter, valid, again]);
  const period = (k) => { const [a, b] = span(look); change(k === "dates" ? { period: k, from: kit.iso(valid ? a : kit.dayNo()), to: kit.iso(valid ? b - 1 : kit.dayNo()) } : { period: k }); };
  const date = (k, label) => <label>{label}<input type="date" value={look[k]} max={kit.iso(kit.dayNo())} onChange={(e) => change({ [k]: e.target.value })} /></label>;
  const pick = (k, label, any, options) => <label>{label}<select value={look[k]} onChange={(e) => change({ [k]: e.target.value })}><option value="">{any}</option>{Object.entries(options).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
  return <>
    {news && <p className="notice r-zoom" role="status"><span>New orders have come in.</span><button type="button" className="btn" onClick={() => { setNews(false); setAgain(again + 1); }}>Update the report</button></p>}
    <Most most={most} art={kit.art} />
    <section><h2 className="r-title">Your sales</h2>
      <Choice options={PERIODS} value={look.period} onPick={period} label="Period" />
      <div className="r-filters">{look.period === "dates" && <>{date("from", "From")}{date("to", "To")}</>}{pick("time", "Order time", "Any time", TIMES)}{pick("show", "Paid or not", "Paid and not paid", PAIDS)}
        {(look.time || look.show) && <button type="button" className="btn" onClick={() => change({ time: "", show: "" })}>Clear filters</button>}</div>
      {zoom && <p className="notice r-zoom"><span>Showing only <b>{spanName(zoom.from, zoom.to)}</b></span><button type="button" className="btn" onClick={() => setZoom(null)}>Back to all days</button></p>}
      {!valid ? <p className="notice" role="alert">{look.from && look.to ? "The first date must come before the last." : "Choose both dates."}</p>
        : state === "failed" ? <p className="notice">The report didn't load. <button type="button" className="btn" onClick={() => setAgain(again + 1)}>Try again</button></p>
        : !r ? <p className="sub">Loading</p>
        : <div className="r-result" aria-busy={state === "loading"}>
          <Result r={r} kit={kit} onPick={(b) => { setZoom({ from: b.from, to: b.to }); }} />
          {(r.days.length > 0 || r.cancelled > 0) && <div className="a-jobs"><button type="button" className="btn" onClick={() => kit.showOrders({ ...look, ...(zoom ? { period: "dates", from: kit.iso(from), to: kit.iso(to - 1) } : {}) })}>See these orders</button>
            <button type="button" className="btn" disabled={making} onClick={async () => { setMaking(true); await kit.excel(filter, `${kit.iso(from)}-to-${kit.iso(to - 1)}`); setMaking(false); }}>{making ? "Preparing…" : "Download for Excel"}</button></div>}
        </div>}
      <p className="hint">Counts orders placed on this website that weren't cancelled. Delivery charges are included in sales. Counter sales aren't.</p>
    </section>
  </>;
}

window.salesReport = (el, kit, start) => { const root = createRoot(el); root.render(<Report kit={kit} start={start} />); return () => root.unmount(); };
