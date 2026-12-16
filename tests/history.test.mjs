import { test } from "node:test";
import assert from "node:assert/strict";
import { blank, record, stateAfter, checkpoint, changedFiles, MAX_STEPS } from "../src/history.ts";
const step = (rel, before, after, time, author = "you", label = "edited") => ({ rel, before, after, time, author, label });
test("quick typing in one file merges into one step", () => {
  let h = blank();
  h = record(h, step("SKILL.md", "a", "ab", 1000));
  h = record(h, step("SKILL.md", "ab", "abc", 2000));
  assert.equal(h.steps.length, 1);
  assert.equal(h.steps[0].before, "a");
  assert.equal(h.steps[0].after, "abc");
  // A pause, another file or the assistant starts a new step.
  h = record(h, step("SKILL.md", "abc", "abcd", 9000));
  h = record(h, step("refs.md", "x", "y", 9100));
  h = record(h, step("refs.md", "y", "z", 9200, "assistant"));
  assert.equal(h.steps.length, 4);
  // Typing back to where the step started removes it.
  h = record(h, step("notes.md", "1", "12", 20000));
  h = record(h, step("notes.md", "12", "1", 20500));
  assert.equal(h.steps.length, 4);
  // No-op changes are ignored.
  assert.equal(record(h, step("x", "same", "same", 1)), h);
});
test("restoring to a step returns the earliest text after it for each file", () => {
  let h = blank();
  h = record(h, step("a", "a0", "a1", 0));
  h = record(h, step("b", null, "b1", 10000));
  h = record(h, step("a", "a1", "a2", 20000));
  h = record(h, step("a", "a2", "a3", 30000));
  const first = h.steps[0].id;
  assert.deepEqual(stateAfter(h, first), { a: "a1", b: null });
  assert.deepEqual(stateAfter(h, h.steps.at(-1).id), {});
  assert.throws(() => stateAfter(h, "missing"));
});
test("history is capped", () => {
  let h = blank();
  for (let i = 0; i < MAX_STEPS + 10; i++) h = record(h, step("f" + i, null, "x", i * 10000));
  assert.equal(h.steps.length, MAX_STEPS);
  assert.equal(h.steps[0].rel, "f10");
});
test("checkpoints copy files and metrics and get a default label", () => {
  const files = { "SKILL.md": "v1" };
  let h = checkpoint(blank(), "  ", files, { pass: 0.9 });
  files["SKILL.md"] = "changed";
  assert.equal(h.checkpoints[0].label, "Checkpoint 1");
  assert.equal(h.checkpoints[0].files["SKILL.md"], "v1");
  assert.equal(h.checkpoints[0].metrics.pass, 0.9);
  h = checkpoint(h, "tighter fields", { "SKILL.md": "v2", "refs.md": "r" });
  assert.deepEqual(changedFiles(h.checkpoints[0].files, h.checkpoints[1].files), ["SKILL.md", "refs.md"]);
});
