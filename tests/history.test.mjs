import { test } from "node:test";
import assert from "node:assert/strict";
import { blank, record, stateAfter, checkpoint, changedFiles, MAX_STEPS, addVersion, filesOf, normalize, prune, statusOf } from "../src/history.ts";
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
  const [first] = h.versions;
  assert.equal(first.kind, "checkpoint");
  assert.equal(first.label, "Checkpoint 1");
  assert.equal(filesOf(h, first)["SKILL.md"], "v1");
  assert.equal(first.metrics.pass, 0.9);
  h = checkpoint(h, "tighter fields", { "SKILL.md": "v2", "refs.md": "r" });
  assert.deepEqual(changedFiles(filesOf(h, h.versions[0]), filesOf(h, h.versions[1])), ["SKILL.md", "refs.md"]);
});
test("a text is stored once however many versions hold it", () => {
  let h = addVersion(blank(), { kind: "commit", label: "one", files: { "SKILL.md": "same", "a.md": "1" }, time: 1 });
  h = addVersion(h, { kind: "tests", label: "two", files: { "SKILL.md": "same", "a.md": "2" }, time: 2 });
  assert.equal(h.versions.length, 2);
  assert.equal(Object.keys(h.blobs).length, 3);
  assert.equal(h.versions[0].files["SKILL.md"], h.versions[1].files["SKILL.md"]);
  assert.deepEqual(filesOf(h, h.versions[1]), { "SKILL.md": "same", "a.md": "2" });
});
test("unchanged files add to the latest version instead of making another", () => {
  const files = { "SKILL.md": "x" };
  const review = (overall) => ({ rel: "SKILL.md", overall, scores: { Clarity: overall }, target: "T", model: "M", comments: 2 });
  let h = addVersion(blank(), { kind: "review", label: "Review", files, review: review(3) });
  h = addVersion(h, { kind: "review", label: "Review", files, review: review(4) });
  h = addVersion(h, { kind: "tests", label: "Test run", files, tests: { at: 1, runs: 3, partial: false, setups: [] } });
  assert.equal(h.versions.length, 1);
  assert.equal(h.versions[0].reviews["SKILL.md"].overall, 4);
  assert.equal(h.versions[0].reviews["SKILL.md"].rel, undefined);
  assert.equal(h.versions[0].kind, "review", "a test run doesn't outrank a review");
  assert.ok(h.versions[0].tests);
  // A checkpoint or commit of the same files takes over the kind and label and keeps the results.
  h = addVersion(h, { kind: "commit", label: "Commit", files });
  assert.equal(h.versions.length, 1);
  assert.equal(h.versions[0].kind, "commit");
  assert.equal(h.versions[0].label, "Commit");
  assert.equal(h.versions[0].reviews["SKILL.md"].overall, 4);
});
test("pruning drops the oldest version that isn't a commit, then old commits, and unused texts", () => {
  let h = blank();
  h = addVersion(h, { kind: "commit", label: "c1", files: { f: "c1" } }, 3);
  h = addVersion(h, { kind: "review", label: "r1", files: { f: "r1" } }, 3);
  h = addVersion(h, { kind: "tests", label: "t1", files: { f: "t1" } }, 3);
  h = addVersion(h, { kind: "checkpoint", label: "k1", files: { f: "k1" } }, 3);
  assert.deepEqual(h.versions.map((v) => v.label), ["c1", "t1", "k1"]);
  assert.ok(!Object.values(h.blobs).includes("r1"), "a text no version holds is dropped");
  h = prune({ ...h, versions: h.versions.map((v) => ({ ...v, kind: "commit" })) }, 2);
  assert.deepEqual(h.versions.map((v) => v.label), ["t1", "k1"]);
});
test("older history with checkpoints becomes versions", () => {
  const h = normalize({ steps: [], checkpoints: [{ id: "a", label: "Old", time: 5, files: { "SKILL.md": "v" }, metrics: { pass: 1 } }] });
  assert.equal(h.versions.length, 1);
  assert.equal(h.versions[0].id, "a");
  assert.equal(h.versions[0].kind, "checkpoint");
  assert.equal(filesOf(h, h.versions[0])["SKILL.md"], "v");
  assert.deepEqual(normalize(null), blank());
  assert.deepEqual(normalize(h), h);
});
test("file status from A to B", () => {
  const a = { same: "1", changed: "1", gone: "1" };
  const b = { same: "1", changed: "2", added: "1" };
  assert.deepEqual(["same", "changed", "gone", "added", "neither"].map((r) => statusOf(a, b, r)), ["", "M", "D", "A", ""]);
});

test("a review of unchanged files keeps the test results already on the version", () => {
  const tests = { at: 1, runs: 2, partial: false, setups: [] };
  let h = addVersion(blank(), { kind: "tests", label: "Test run", files: { "SKILL.md": "x" }, tests, time: 1 });
  h = addVersion(h, { kind: "review", label: "Review of SKILL.md", files: { "SKILL.md": "x" }, review: { rel: "SKILL.md", overall: 4, scores: {}, target: "t", model: "m", comments: 0 }, time: 2 });
  assert.equal(h.versions.length, 1);
  assert.deepEqual(h.versions[0].tests, tests);
  assert.equal(h.versions[0].reviews["SKILL.md"].overall, 4);
  assert.equal(h.versions[0].label, "Review of SKILL.md", "a review outranks a test run");
});
