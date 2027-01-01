// Festival wishes: the right greeting on the right day, in Indian time.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const box = { exports: {} };
new Function("module", readFileSync("public/wishes.js", "utf8"))(box);
const W = box.exports;
const on = (day, off, time = "12:00", moved = "") => W.now(off, moved, Date.parse(`${day}T${time}:00+05:30`))?.id;
for (const [day, id] of Object.entries({
  "2027-01-01": "newyear", "2027-01-03": undefined, "2027-01-26": "republic", "2027-08-15": "independence", "2031-08-15": "independence", "2027-12-25": "christmas", "2040-01-26": "republic",
  "2027-03-22": "holi", "2027-03-23": "holi", "2027-03-24": undefined, "2027-10-27": "diwali", "2027-10-29": "diwali", "2027-10-31": "bhaidooj", "2028-10-17": "diwali", "2027-09-04": "ganesh",
  "2031-01-26": "republic", // Eid's second day too
  "2027-06-15": undefined, "2040-10-30": undefined,
})) assert.equal(on(day), id, day);
// The day changes at midnight in India, whatever the clock of the phone says.
assert.equal(on("2026-12-31", "", "23:59"), undefined);
assert.equal(on("2027-01-01", "", "00:00"), "newyear");
assert.equal(W.now("", "", Date.parse("2027-01-01T12:00:00+05:30")).en, "Happy New Year 2027");
assert.equal(W.now("", "", Date.parse("2028-01-02T12:00:00+05:30")).en, "Happy New Year 2028");
// Switched off by the owner: that day, or every day.
assert.equal(on("2027-03-23", "eid,holi"), undefined);
assert.equal(on("2027-03-23", "eid"), "holi");
assert.equal(on("2027-01-01", "*"), undefined);
// Each festival comes once a year at about the same time, so a slip in the list shows up here.
const seen = new Map();
for (let d = Date.parse("2027-01-01T06:00:00Z"); d < Date.parse("2033-01-01T00:00:00Z"); d += 864e5) for (const w of W.all(d)) if (w.on && w.far === 0) seen.set(w.id, [...(seen.get(w.id) || []), d]);
assert.equal(seen.size, 20);
for (const [id, days] of seen) {
  assert.equal(days.length, 6, id);
  days.slice(1).forEach((d, i) => { const gap = (d - days[i]) / 864e5; assert.ok(gap > 345 && gap < 390, `${id}: ${gap} days`); });
}
// A date that the owner moved counts for that year only, with the same days around it.
const moved = "holi:2027-03-25,sankranti:2028-01-15";
assert.deepEqual(["2027-03-22", "2027-03-23", "2027-03-24", "2027-03-25", "2027-03-26", "2028-03-11", "2028-01-14", "2028-01-15", "2027-01-14"].map((d) => on(d, "", "12:00", moved)),
  [undefined, undefined, "holi", "holi", undefined, "holi", undefined, "sankranti", "sankranti"]);
const holi = W.year(2027, moved).find((w) => w.id === "holi");
assert.deepEqual([W.when(holi.day), W.when(holi.own), W.when(holi.from)], ["25 March 2027", "23 March 2027", "24 March 2027"]);
assert.equal(W.year(2027).length, 20);
assert.equal(W.year(W.LAST).length, 20);
for (const w of W.all()) assert.match(W.garland(w) + W.around(w), /^(?!.*(undefined|NaN)).+$/s, w.id);
console.log("Festival wishes: all checks passed.");
