import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLimits, storedFields, limitHit, afterReview, duration, money, stopMessage, reasonText, progressLine, MAX_PASSES } from "../src/optimize.ts";
import { money as appMoney } from "../src/profiles.ts";

const off = { target: null, minutes: null, cost: null };
const L = (o) => ({ ...off, ...o });

test("MAX_PASSES is 20", () => {
  assert.equal(MAX_PASSES, 20);
});

test("afterReview: target comes before no-fixes, no-gain and max-passes", () => {
  assert.equal(afterReview(L({ target: 4 }), { pass: 20, overall: 4, previous: 4.5, fixable: 0 }), "target");
  assert.equal(afterReview(L({ target: 4.5 }), { pass: 20, overall: 4, previous: 4.5, fixable: 0 }), "no-fixes");
  assert.equal(afterReview(L({ target: 4.5 }), { pass: 20, overall: 4, previous: 4.5, fixable: 2 }), "no-gain");
  assert.equal(afterReview(L({ target: 4.5 }), { pass: 20, overall: 4.2, previous: 4.1, fixable: 2 }), "max-passes");
  assert.equal(afterReview(L({ target: 4.5 }), { pass: 3, overall: 4.2, previous: 4.1, fixable: 2 }), null);
});

test("afterReview: target is met at or above it", () => {
  assert.equal(afterReview(L({ target: 4.5 }), { pass: 1, overall: 4.5, previous: null, fixable: 1 }), "target");
  assert.equal(afterReview(L({ target: 4.5 }), { pass: 1, overall: 4.6, previous: null, fixable: 1 }), "target");
  assert.equal(afterReview(L({ target: 4.5 }), { pass: 1, overall: 4.4, previous: null, fixable: 1 }), null);
  assert.equal(afterReview(off, { pass: 1, overall: 5, previous: null, fixable: 1 }), null, "no target, no target stop");
});

test("afterReview: no no-gain on pass 1", () => {
  assert.equal(afterReview(off, { pass: 1, overall: 3, previous: null, fixable: 1 }), null);
  assert.equal(afterReview(off, { pass: 1, overall: 3, previous: 4, fixable: 1 }), null);
});

test("afterReview: an equal score is no gain, a strictly higher one is", () => {
  assert.equal(afterReview(off, { pass: 2, overall: 4.1, previous: 4.1, fixable: 1 }), "no-gain");
  assert.equal(afterReview(off, { pass: 2, overall: 4.0, previous: 4.1, fixable: 1 }), "no-gain");
  assert.equal(afterReview(off, { pass: 2, overall: 4.2, previous: 4.1, fixable: 1 }), null);
  // Rounded to 0.1 first.
  assert.equal(afterReview(off, { pass: 2, overall: 4.14, previous: 4.1, fixable: 1 }), "no-gain");
});

test("afterReview: a null overall never meets the target and counts as no gain", () => {
  assert.equal(afterReview(L({ target: 1 }), { pass: 1, overall: null, previous: null, fixable: 1 }), null);
  assert.equal(afterReview(L({ target: 1 }), { pass: 2, overall: null, previous: 3, fixable: 1 }), "no-gain");
  assert.equal(afterReview(off, { pass: 2, overall: 3, previous: null, fixable: 1 }), "no-gain");
});

test("afterReview: pass 20 stops, pass 19 doesn't", () => {
  assert.equal(afterReview(off, { pass: 19, overall: 4.2, previous: 4.1, fixable: 1 }), null);
  assert.equal(afterReview(off, { pass: 20, overall: 4.2, previous: 4.1, fixable: 1 }), "max-passes");
});

test("limitHit: time at and past the limit", () => {
  assert.equal(limitHit(L({ minutes: 2 }), { elapsedMs: 119999, spent: 0 }), null);
  assert.equal(limitHit(L({ minutes: 2 }), { elapsedMs: 120000, spent: 0 }), "time");
  assert.equal(limitHit(L({ minutes: 2 }), { elapsedMs: 200000, spent: 0 }), "time");
});

test("limitHit: cost at and past the limit", () => {
  assert.equal(limitHit(L({ cost: 1 }), { elapsedMs: 0, spent: 0.99 }), null);
  assert.equal(limitHit(L({ cost: 1 }), { elapsedMs: 0, spent: 1 }), "cost");
  assert.equal(limitHit(L({ cost: 1 }), { elapsedMs: 0, spent: 1.5 }), "cost");
});

test("limitHit: an unknown cost stops only with a cost limit", () => {
  assert.equal(limitHit(L({ cost: 1 }), { elapsedMs: 0, spent: null }), "cost-unknown");
  assert.equal(limitHit(L({ minutes: 5 }), { elapsedMs: 0, spent: null }), null);
});

test("limitHit: no limits never stops", () => {
  assert.equal(limitHit(off, { elapsedMs: 1e9, spent: 1e6 }), null);
  assert.equal(limitHit(off, { elapsedMs: 1e9, spent: null }), null);
});

test("parseLimits: empty fields are off", () => {
  assert.deepEqual(parseLimits({ target: "", minutes: " ", cost: "" }), { limits: off, invalid: [] });
  assert.deepEqual(parseLimits({}), { limits: off, invalid: [] });
});

test("parseLimits: valid values", () => {
  assert.deepEqual(parseLimits({ target: "4.5", minutes: "10", cost: "2" }), { limits: { target: 4.5, minutes: 10, cost: 2 }, invalid: [] });
  assert.deepEqual(parseLimits({ target: "1", minutes: "0.5", cost: "0.01" }).limits, { target: 1, minutes: 0.5, cost: 0.01 });
  assert.equal(parseLimits({ target: "5" }).limits.target, 5);
});

test("parseLimits: the target is rounded to 0.1", () => {
  assert.equal(parseLimits({ target: "4.46" }).limits.target, 4.5);
  assert.equal(parseLimits({ target: "4.44" }).limits.target, 4.4);
});

test("parseLimits: zero, negatives, out of range and non-numbers are invalid", () => {
  assert.deepEqual(parseLimits({ minutes: "0", cost: "0" }).invalid, ["minutes", "cost"]);
  assert.deepEqual(parseLimits({ minutes: "-1", cost: "-0.5" }).invalid, ["minutes", "cost"]);
  assert.deepEqual(parseLimits({ target: "5.1" }).invalid, ["target"]);
  assert.deepEqual(parseLimits({ target: "0.9" }).invalid, ["target"]);
  assert.deepEqual(parseLimits({ target: "abc", minutes: "1e", cost: "Infinity" }).invalid, ["target", "minutes", "cost"]);
  const r = parseLimits({ target: "7", minutes: "3" });
  assert.deepEqual(r.limits, { target: null, minutes: 3, cost: null }, "an invalid field stays off, the others still parse");
});

test("storedFields: restores numbers and falls back to empty", () => {
  assert.deepEqual(storedFields(JSON.stringify({ target: 4.5, minutes: 10, cost: null })), { target: "4.5", minutes: "10", cost: "" });
  for (const bad of [null, undefined, "", "{", "[]", "3", "null", JSON.stringify({ target: "4", minutes: -1, cost: 0 }), JSON.stringify({ target: 9 })])
    assert.deepEqual(storedFields(bad), { target: "", minutes: "", cost: "" }, String(bad));
});

test("duration", () => {
  assert.equal(duration(0), "0s");
  assert.equal(duration(45000), "45s");
  assert.equal(duration(59999), "59s");
  assert.equal(duration(134000), "2m 14s");
  assert.equal(duration(242000), "4m 02s");
  assert.equal(duration(3780000), "1h 03m");
});

test("money matches profiles.ts", () => {
  for (const n of [null, undefined, 0, 0.004, 0.84, 1.2, 12.345]) assert.equal(money(n), appMoney(n));
});

test("stopMessage for every reason", () => {
  const limits = { target: 4.5, minutes: 10, cost: 2 };
  const sum = { passes: 3, start: 3.2, end: 4.6, elapsedMs: 242000, spent: 1.2 };
  const tail = " 3 passes · 3.2 → 4.6 · 4m 02s · $1.20";
  const want = {
    target: "reached the target score of 4.5",
    "no-fixes": "no fixes left to apply",
    "no-gain": "the score stopped improving",
    "max-passes": "reached 20 passes",
    time: "reached the 10-minute limit",
    cost: "reached the $2.00 cost limit",
    "cost-unknown": "a request's price is unknown, so the cost limit can't be kept",
    stopped: "you stopped it",
    changed: "the file changed during the run",
    switched: "you switched to another file",
    setup: "the target or reviewer model changed",
  };
  for (const [reason, text] of Object.entries(want)) {
    assert.equal(reasonText(reason, limits), text);
    assert.equal(stopMessage(reason, limits, sum), `Optimize stopped: ${text}.${tail}`);
  }
  assert.equal(stopMessage("error", limits, sum), "Optimize stopped after an error." + tail);
});

test("stopMessage: one pass, no passes, unknown cost", () => {
  assert.equal(stopMessage("no-fixes", off, { passes: 1, start: 4, end: 4, elapsedMs: 12000, spent: 0.05 }), "Optimize stopped: no fixes left to apply. 1 pass · 4.0 → 4.0 · 12s · $0.05");
  assert.equal(stopMessage("stopped", off, { passes: 0, start: 3.2, end: null, elapsedMs: 5000, spent: 0.3 }), "Optimize stopped: you stopped it. 0 passes · 5s · $0.30");
  assert.equal(stopMessage("no-gain", off, { passes: 2, start: null, end: 4, elapsedMs: 0, spent: null }), "Optimize stopped: the score stopped improving. 2 passes · — → 4.0 · 0s · price unknown");
});

test("progressLine", () => {
  assert.equal(progressLine({ passes: 0, start: null, end: null, elapsedMs: 12000, spent: 0.05 }), "Optimizing · pass 1 · score — · 12s · $0.05");
  assert.equal(progressLine({ passes: 2, start: 3.2, end: 4.1, elapsedMs: 134000, spent: 0.84 }), "Optimizing · pass 3 · score 3.2 → 4.1 · 2m 14s · $0.84");
  assert.equal(progressLine({ passes: 1, start: 3, end: 3.5, elapsedMs: 0, spent: null }), "Optimizing · pass 2 · score 3.0 → 3.5 · 0s · price unknown");
});
