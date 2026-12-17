import { test } from "node:test";
import assert from "node:assert/strict";
import { hashText, entryOf, sameSetup, addEntry, changeOf, chart, HISTORY_CAP, HISTORY_FILES } from "../src/scores.ts";
import { overall } from "../src/review.ts";

const sc = (area, score, exact) => ({ area, score, passed: 1, total: 1, note: "", ...(exact === undefined ? {} : { exact }) });
const review = (scores, rubric = 9) => ({ summary: "", scores, comments: [], verdicts: [], rubric, skill: true });
const SKILL = review([sc("Clarity", 4.3), sc("Consistency", 5), sc("Token efficiency", 4.6), sc("Description", 5), sc("Fit for target", 4)]);
const PROMPT = review([sc("Clarity", 4), sc("Consistency", 5), sc("Token efficiency", 4), sc("Fit for target", 3)]);
const setup = { target: "Claude Haiku 5.5", model: "Claude Opus 5.5" };
const e = (overall, o = {}) => ({ at: 0, overall, scores: { Clarity: overall ?? 1 }, ...setup, rubric: 9, text: "aaaaaaaa", ...o });

test("constants", () => {
  assert.equal(HISTORY_CAP, 50);
  assert.equal(HISTORY_FILES, 40);
});

test("entryOf copies the scores and the setup", () => {
  const x = entryOf(SKILL, { at: 123, ...setup, text: "hello" });
  assert.equal(x.at, 123);
  assert.equal(x.overall, 4.6);
  assert.deepEqual(x.scores, { Clarity: 4.3, Consistency: 5, "Token efficiency": 4.6, Description: 5, "Fit for target": 4 });
  assert.equal(x.target, setup.target);
  assert.equal(x.model, setup.model);
  assert.equal(x.rubric, 9);
  assert.equal(x.text, hashText("hello"));
});

test("entryOf: a prompt review has no Description", () => {
  const x = entryOf(PROMPT, { at: 1, ...setup, text: "p" });
  assert.equal("Description" in x.scores, false);
  assert.equal(x.overall, 4);
});

test("entryOf: no scores gives a null overall", () => {
  assert.equal(entryOf(review([]), { at: 1, ...setup, text: "" }).overall, null);
});

test("entryOf: overall uses the exact scores like overall()", () => {
  const x = entryOf(review([sc("Clarity", 4.3, 4.34), sc("Consistency", 4.3, 4.34)]), { at: 1, ...setup, text: "" });
  assert.equal(x.overall, 4.3);
});

test("entryOf's overall matches overall() from review.ts", () => {
  const cases = [SKILL, PROMPT, review([]), review([sc("Clarity", 3.7, 3.666), sc("Consistency", 5), sc("Fit for target", 4.3, 4.25)])];
  for (const r of cases) assert.equal(entryOf(r, { at: 1, ...setup, text: "" }).overall, overall(r));
});

test("hashText is stable and tells texts apart", () => {
  assert.equal(hashText("hello"), hashText("hello"));
  assert.notEqual(hashText("hello"), hashText("hellp"));
  assert.match(hashText(""), /^[0-9a-f]{8}$/);
  assert.match(hashText("a long text ".repeat(100)), /^[0-9a-f]{8}$/);
});

test("sameSetup compares target, model and rubric", () => {
  assert.equal(sameSetup(e(4), e(3)), true);
  assert.equal(sameSetup(e(4), e(4, { target: "x" })), false);
  assert.equal(sameSetup(e(4), e(4, { model: "x" })), false);
  assert.equal(sameSetup(e(4), e(4, { rubric: 10 })), false);
});

test("addEntry appends oldest first", () => {
  const a = e(4, { at: 1 }),
    b = e(4.5, { at: 2, text: "bbbbbbbb" });
  const list = addEntry(addEntry([], a), b);
  assert.deepEqual(list, [a, b]);
});

test("addEntry skips an exact repeat of the last entry", () => {
  const list = [e(4, { at: 1 })];
  assert.equal(addEntry(list, e(4, { at: 2 })), list);
});

test("addEntry keeps the same scores for different text or setup", () => {
  const list = [e(4, { at: 1 })];
  assert.equal(addEntry(list, e(4, { at: 2, text: "cccccccc" })).length, 2);
  assert.equal(addEntry(list, e(4, { at: 2, target: "Claude Opus 5.5" })).length, 2);
  assert.equal(addEntry(list, e(4, { at: 2, rubric: 10 })).length, 2);
  // Same text and setup but a different area score is not a repeat.
  assert.equal(addEntry(list, e(4, { at: 2, scores: { Clarity: 3 } })).length, 2);
});

test("addEntry: only the last entry counts as a repeat", () => {
  const list = [e(4, { at: 1 }), e(4.5, { at: 2, text: "bbbbbbbb" })];
  assert.equal(addEntry(list, e(4, { at: 3 })).length, 3);
});

test("addEntry caps the list and doesn't change its input", () => {
  let list = [];
  for (let i = 0; i < 5; i++) list = addEntry(list, e(4, { at: i, text: String(i) }), 3);
  assert.deepEqual(
    list.map((x) => x.at),
    [2, 3, 4],
  );
  const before = [...list];
  const next = addEntry(list, e(4, { at: 9, text: "9" }), 3);
  assert.deepEqual(list, before);
  assert.notEqual(next, list);
});

test("changeOf", () => {
  const list = [e(4.4), e(4.7), e(4.7), e(4.5), e(4.6, { target: "other" }), e(null, { target: "other" }), e(4, { target: "other" })];
  assert.equal(changeOf(list, 0), null);
  assert.equal(changeOf(list, 1), 0.3);
  assert.ok(Object.is(changeOf(list, 2), 0));
  assert.equal(changeOf(list, 3), -0.2);
  assert.equal(changeOf(list, 4), null);
  assert.equal(changeOf(list, 5), null);
  assert.equal(changeOf(list, 6), null);
  assert.equal(changeOf(list, 99), null);
});

test("changeOf never gives -0", () => {
  const list = [e(4.1), e(4.1)];
  assert.ok(Object.is(changeOf(list, 1), 0));
});

const box = { width: 200, height: 100, pad: 10 };
const by = (x) => x.overall;

test("chart: one entry sits in the middle", () => {
  const c = chart([e(3)], by, box);
  assert.equal(c.dots.length, 1);
  assert.equal(c.dots[0].x, 100);
  assert.equal(c.dots[0].y, 50);
  assert.deepEqual(c.lines, ["100,50"]);
  assert.deepEqual(c.breaks, []);
});

test("chart: 5 at the top pad, 1 at the bottom, spaced by index", () => {
  const c = chart([e(5), e(1), e(3)], by, box);
  assert.deepEqual(
    c.dots.map((d) => [d.x, d.y, d.i, d.v]),
    [
      [10, 10, 0, 5],
      [100, 90, 1, 1],
      [190, 50, 2, 3],
    ],
  );
  assert.deepEqual(c.lines, ["10,10 100,90 190,50"]);
});

test("chart clamps out-of-range values", () => {
  const c = chart([e(7), e(0)], by, box);
  assert.equal(c.dots[0].y, 10);
  assert.equal(c.dots[1].y, 90);
});

test("chart: a setup change splits the line and adds a break", () => {
  const c = chart([e(4), e(4.5), e(3, { target: "other" })], by, box);
  assert.equal(c.lines.length, 2);
  assert.deepEqual(c.breaks, [{ x: 190, i: 2 }]);
});

test("chart: a missing value splits the line without a break", () => {
  const c = chart([e(4), e(null), e(3)], by, box);
  assert.equal(c.lines.length, 2);
  assert.equal(c.dots.length, 2);
  assert.deepEqual(c.breaks, []);
  const area = chart([e(4), e(4, { scores: {} }), e(4)], (x) => x.scores.Description, box);
  assert.deepEqual(area.lines, []);
  assert.deepEqual(area.dots, []);
});

test("chart of nothing is empty", () => {
  assert.deepEqual(chart([], by, box), { lines: [], dots: [], breaks: [] });
});
