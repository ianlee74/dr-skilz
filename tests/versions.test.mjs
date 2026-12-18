import { test } from "node:test";
import assert from "node:assert/strict";
import { diffLines } from "../src/diff.ts";
import { sideBySide, tally, testTable, headline } from "../src/versions.ts";

test("a side-by-side diff puts each deletion beside the line that replaced it", () => {
  const rows = sideBySide(diffLines("a\nold1\nold2\nb\ngone", "a\nnew1\nb"));
  assert.deepEqual(rows, [
    { a: "a", b: "a", changed: false },
    { a: "old1", b: "new1", changed: true },
    { a: "old2", b: null, changed: true },
    { a: "b", b: "b", changed: false },
    { a: "gone", b: null, changed: true },
  ]);
  assert.deepEqual(sideBySide(diffLines("", "x")), [{ a: null, b: "x", changed: true }]);
});

const run = (ok, ms = 1000) => ({ ok, ms, usage: { input: 10, output: 5 }, cost: 0.01 });
test("a test run is kept as passes per case and setup", () => {
  const results = [
    {
      config: { model: "m1", effort: "low" },
      cases: [
        { name: "one", runs: [run(true), run(false)] },
        { name: "two", runs: [run(true), run(true)] },
      ],
      triggers: [{ prompt: "p", should: "use", picks: [true, false] }],
    },
  ];
  const t = tally(results, (c) => c.model.toUpperCase(), 2, false, 5);
  assert.equal(t.at, 5);
  assert.equal(t.setups[0].key, "m1 · low");
  assert.equal(t.setups[0].label, "M1");
  assert.equal(t.setups[0].pass, 0.75);
  assert.deepEqual(t.setups[0].cases, [
    { name: "one", passed: 1, runs: 2 },
    { name: "two", passed: 2, runs: 2 },
  ]);
  assert.deepEqual(t.setups[0].triggers, { passed: 1, runs: 2 });
});

const setup = (key, cases, triggers = null) => ({ key, label: key, pass: 0, cost: null, time: 0, tokens: 0, cases, triggers });
test("two versions' results line up by case and setup, counting what got better or worse", () => {
  const a = { at: 1, runs: 5, partial: false, setups: [setup("m1", [{ name: "one", passed: 2, runs: 5 }, { name: "two", passed: 5, runs: 5 }], { passed: 8, runs: 10 })] };
  const b = {
    at: 2,
    runs: 5,
    partial: false,
    setups: [
      setup("m1", [{ name: "one", passed: 4, runs: 5 }, { name: "two", passed: 3, runs: 5 }, { name: "new", passed: 5, runs: 5 }], { passed: 9, runs: 10 }),
      setup("m2", [{ name: "one", passed: 1, runs: 5 }]),
    ],
  };
  const t = testTable(a, b);
  assert.deepEqual(t.setups.map((s) => s.key), ["m1", "m2"]);
  assert.deepEqual(t.rows.map((r) => r.name), ["one", "two", "new", "Trigger tests"]);
  assert.deepEqual(t.rows[0].cells, [
    { a: { passed: 2, runs: 5 }, b: { passed: 4, runs: 5 } },
    { a: null, b: { passed: 1, runs: 5 } },
  ]);
  assert.equal(t.rows[2].cells[0].a, null, "a case added after A has no A cell");
  assert.equal(t.better, 2, "one and the trigger tests on m1");
  assert.equal(t.worse, 1, "two on m1");
  assert.deepEqual(testTable(undefined, undefined), { setups: [], rows: [], better: 0, worse: 0 });
});

test("the headline setup is the target model's, else the first", () => {
  const t = { at: 1, runs: 1, partial: false, setups: [setup("m1", []), setup("m2 · high", [])] };
  assert.equal(headline(t, "m2").key, "m2 · high");
  assert.equal(headline(t, "other").key, "m1");
  assert.equal(headline(undefined), undefined);
});
