import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSuite, setConfigs, appendCase, grade, parseJudge, summarize, runResult, triggerPrompt, picked, frontmatter, mergeDraft, TEMPLATE } from "../src/evals.ts";
import { validProfile } from "../src/profiles.ts";
test("the template parses and configs rewrite keeps comments", () => {
  const s = parseSuite(TEMPLATE);
  assert.equal(s.runs, 3);
  assert.equal(s.cases.length, 1);
  assert.deepEqual(s.triggers.map((t) => t.should), ["use", "skip"]);
  const out = setConfigs(TEMPLATE, [{ model: "claude-sonnet-5-5", effort: "medium" }, { model: "llama3.2" }], 5);
  assert.match(out, /^# Tests for this skill/);
  const again = parseSuite(out);
  assert.deepEqual(again.configs, [{ model: "claude-sonnet-5-5", effort: "medium" }, { model: "llama3.2", effort: undefined }]);
  assert.equal(again.runs, 5);
  const added = parseSuite(appendCase(out, { name: "B", input: "x", expect: { rubric: "y" } }));
  assert.deepEqual(added.cases.map((c) => c.name), ["First example", "B"]);
  assert.throws(() => parseSuite("cases: [unclosed"), /cases\.yaml/);
});
test("deterministic checks and the judge", () => {
  const checks = grade('{"vendor":"ACME"}  ', { includes: ["acme"], excludes: ["sorry"], equals: '{"vendor":"ACME"}' });
  assert.deepEqual(checks.map((c) => c.ok), [true, true, true]);
  assert.equal(grade("I'm sorry", { excludes: ["sorry"] })[0].ok, false);
  assert.deepEqual(parseJudge('Sure: {"pass": true, "reason": "Valid JSON."}'), { ok: true, label: "Rubric: Valid JSON." });
  assert.equal(parseJudge("garbage").ok, false);
});
test("summaries report pass rate, time, tokens, cost and triggers", () => {
  const p = validProfile({ id: "h", name: "H", provider: "anthropic", pricing: { input: 1, output: 1 } });
  const ok = runResult("a", [{ ok: true, label: "" }], 1000, { input: 100, output: 100 }, p);
  const bad = runResult("b", [{ ok: false, label: "" }], 3000, { input: 300, output: 100 }, p);
  const s = summarize({ config: { model: "h" }, cases: [{ name: "c", runs: [ok, bad] }], triggers: [{ prompt: "x", should: "use", picks: [true, false] }, { prompt: "y", should: "skip", picks: [false] }] });
  assert.equal(s.pass, 0.5);
  assert.equal(s.time, 2);
  assert.equal(s.tokens, 300);
  assert.ok(Math.abs(s.cost - 0.0003) < 1e-12);
  assert.equal(s.triggerPass, 2 / 3);
});
test("trigger prompts include decoys and the skill, and picks are read loosely", () => {
  const p = triggerPrompt({ name: "invoice-extractor", description: "Extracts invoices." }, "pull totals", 7);
  assert.match(p, /- invoice-extractor: Extracts invoices\./);
  assert.match(p, /- sql-helper:/);
  assert.ok(picked("`invoice-extractor`.", "invoice-extractor"));
  assert.ok(!picked("none", "invoice-extractor"));
  assert.deepEqual(frontmatter("---\nname: a\ndescription: >\n  Long\n  text\n---\nbody"), { name: "a", description: "Long text\n" });
});
test("an assistant draft replaces cases and keeps configs", () => {
  const out = mergeDraft(setConfigs(TEMPLATE, [{ model: "claude-opus-5-5" }], 2), "```yaml\ncases:\n  - name: N\n    input: I\n    expect:\n      rubric: R\ntriggers:\n  - prompt: P\n    should: skip\n```");
  const s = parseSuite(out);
  assert.deepEqual(s.configs, [{ model: "claude-opus-5-5", effort: undefined }]);
  assert.equal(s.cases[0].name, "N");
  assert.equal(s.triggers[0].should, "skip");
  assert.throws(() => mergeDraft("", "cases: []"));
});
test("runs that couldn't complete are counted apart from failures", async () => {
  const { summarize } = await import("../src/evals.ts");
  const ok = { ok: true, checks: [], text: "", ms: 1000, usage: { input: 10, output: 10 }, cost: 0.01 };
  const bad = { ...ok, ok: false };
  const err = { ...ok, ok: false, ms: 0, usage: { input: 0, output: 0 }, cost: 0, error: "Rate limited" };
  const sm = summarize({
    config: { model: "m" },
    cases: [{ name: "a", runs: [ok, bad, err] }],
    triggers: [{ prompt: "p", should: "use", picks: [true], errors: ["Rate limited"] }],
  });
  assert.equal(sm.pass, 0.5);
  assert.equal(sm.errors, 2);
  assert.equal(sm.triggerPass, 1);
  assert.equal(sm.time, 1);
});
