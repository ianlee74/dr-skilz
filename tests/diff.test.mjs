import { test } from "node:test";
import assert from "node:assert/strict";
import { diffLines, counts, hunks } from "../src/diff.ts";
const apply = (ops) => ops.filter((o) => o.type !== "del").map((o) => o.text).join("\n");
const undo = (ops) => ops.filter((o) => o.type !== "add").map((o) => o.text).join("\n");
test("line diff reproduces both sides", () => {
  const cases = [
    ["", ""],
    ["a", ""],
    ["", "a"],
    ["a\nb\nc", "a\nc"],
    ["a\nb\nc", "a\nB\nc\nd"],
    ["x\ny\nz", "z\ny\nx"],
    ["one\r\ntwo", "one\ntwo\nthree"],
  ];
  for (const [a, b] of cases) {
    const ops = diffLines(a, b);
    assert.equal(apply(ops), b.replace(/\r\n/g, "\n"), JSON.stringify([a, b]));
    assert.equal(undo(ops), a.replace(/\r\n/g, "\n"), JSON.stringify([a, b]));
  }
  assert.deepEqual(counts(diffLines("a\nb\nc", "a\nB\nc\nd")), { add: 2, del: 1 });
  assert.equal(counts(diffLines("same\ntext", "same\ntext")).add, 0);
});
test("hunks keep context around changes", () => {
  const a = Array.from({ length: 20 }, (_, i) => "line " + i).join("\n");
  const b = a.replace("line 10", "changed");
  const h = hunks(diffLines(a, b));
  assert.deepEqual(h.map((o) => o.type), ["gap", "eq", "eq", "del", "add", "eq", "eq", "gap"]);
  assert.equal(h[0].text, "8 unchanged lines");
});
