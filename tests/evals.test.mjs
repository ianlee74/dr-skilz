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
const { matches, mockFor, toolCalls, toolNotes, toolNames } = await import("../src/evals.ts");
const SUITE = `tools:
  - web_fetch
  - name: lookup_order
    description: Look up an order by id in the shop's API.
    input:
      type: object
      properties: { id: { type: string } }
      required: [id]
    script: scripts/lookup_order.py
  - name: send_note
    description: Sends a note.
    input: { type: object }
mocks:
  - tool: web_fetch
    match: { url: https://status.example.com }
    result: All systems normal.
  - tool: lookup_order
    result: { id: "42", status: shipped }
  - tool: send_mail
    result: sent
cases:
  - name: Missing order
    input: Where is order 99?
    mocks:
      - tool: lookup_order
        match: { id: "99" }
        error: Order not found
      - tool: web_fetch
        result: ""
    expect:
      includes: [not found]
  - name: Plain
    input: hi
`;
test("suites read tools, suite mocks and case mocks, and non-string results become JSON", () => {
  const s = parseSuite(SUITE);
  assert.equal(s.tools[0], "web_fetch");
  assert.deepEqual(s.tools[1], { name: "lookup_order", description: "Look up an order by id in the shop's API.", input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }, script: "scripts/lookup_order.py" });
  assert.equal(s.tools[2].script, undefined);
  assert.equal(s.mocks.length, 3);
  assert.deepEqual(s.mocks[0], { tool: "web_fetch", match: { url: "https://status.example.com" }, result: "All systems normal." });
  assert.equal(s.mocks[1].result, JSON.stringify({ id: "42", status: "shipped" }, null, 2));
  assert.deepEqual(s.cases[0].mocks[0], { tool: "lookup_order", match: { id: "99" }, error: "Order not found" });
  assert.equal(s.cases[0].mocks[1].result, "", "an empty result is still a result");
  assert.deepEqual(s.cases[1].mocks, []);
  assert.equal(parseSuite("mocks:\n  - tool: x\n    result: null\n  - tool: y\n    result: [1, 2]\n  - tool: z\n    result: 7\n").mocks.map((m) => m.result).join("|"), "null|[\n  1,\n  2\n]|7");
  const plain = parseSuite("cases: []");
  assert.deepEqual([plain.tools, plain.mocks], [[], []]);
  assert.deepEqual(toolNotes(s), ["A mock for send_mail is never used: no tool by that name is offered."]);
  assert.deepEqual(toolNames(s, "skill"), ["read_file", "run_script", "web_fetch", "lookup_order", "send_note"]);
  assert.deepEqual(toolNames(s, "prompt", "live"), ["web_fetch", "lookup_order"]);
});
test("each bad tool or mock is a cases.yaml error", () => {
  const bad = {
    "a bad name": "tools:\n  - name: has space\n    input: { type: object }\n",
    "a built-in clash": "tools:\n  - name: web_fetch\n    input: { type: object }\n",
    "a duplicate": "tools:\n  - name: a\n    input: { type: object }\n  - name: a\n    input: { type: object }\n",
    "an input that isn't a map": "tools:\n  - name: a\n    input: [x]\n",
    "both result and error": "mocks:\n  - tool: a\n    result: x\n    error: y\n",
    "a missing tool": "cases:\n  - name: c\n    mocks:\n      - result: x\n",
  };
  for (const [what, text] of Object.entries(bad)) assert.throws(() => parseSuite(text), /^Error: cases\.yaml: /, what);
  assert.throws(() => parseSuite("tools:\n  - name: web_fetch\n    input: {}\n"), /built-in/);
  assert.throws(() => parseSuite("tools:\n  - name: a\n    input: {}\n  - name: a\n    input: {}\n"), /declared twice/);
  assert.throws(() => parseSuite("mocks:\n  - tool: a\n    result: x\n    error: y\n"), /both a result and an error/);
});
test("mocks match on a subset of the input with strict equality", () => {
  const m = { tool: "t", match: { url: "u", opts: { a: [1, 2] } } };
  assert.ok(matches(m, { url: "u", opts: { a: [1, 2] }, extra: true }), "a subset");
  assert.ok(!matches(m, { url: "u", opts: { a: [1, 2, 3] } }), "deep equality");
  assert.ok(!matches(m, { url: "u" }), "a missing key");
  assert.ok(!matches({ tool: "t", match: { n: 1 } }, { n: "1" }), "no type coercion");
  assert.ok(matches({ tool: "t" }, { anything: 1 }), "no match");
  assert.ok(matches({ tool: "t", match: {} }, {}), "an empty match");
});
test("case mocks are checked before suite mocks, then file order", () => {
  const s = parseSuite(SUITE);
  const c = s.cases[0].mocks;
  assert.equal(mockFor("lookup_order", { id: "99" }, c, s.mocks).error, "Order not found");
  assert.match(mockFor("lookup_order", { id: "1" }, c, s.mocks).result, /shipped/);
  assert.equal(mockFor("web_fetch", { url: "https://status.example.com" }, c, s.mocks).result, "", "the case's catch-all wins");
  assert.equal(mockFor("web_fetch", { url: "https://status.example.com" }, [], s.mocks).result, "All systems normal.");
  assert.equal(mockFor("web_fetch", { url: "https://other" }, [], s.mocks), undefined);
  const twice = [{ tool: "t", result: "first" }, { tool: "t", result: "second" }];
  assert.equal(mockFor("t", {}, [], twice).result, "first");
});
test("tool calls normalize old strings and records, and drop junk", () => {
  assert.deepEqual(toolCalls(["read_file references/x.md", "run_script"]), [
    { name: "read_file", input: { path: "references/x.md" }, output: "", mocked: false },
    { name: "run_script", input: {}, output: "", mocked: false },
  ]);
  const rec = { name: "web_fetch", input: { url: "u" }, output: "ok", mocked: true };
  assert.deepEqual(toolCalls([rec, { ...rec, error: true, mocked: false }]), [rec, { ...rec, error: true, mocked: false }]);
  assert.deepEqual(toolCalls([null, 3, {}, { name: 5 }, ""]), []);
  assert.deepEqual(toolCalls("read_file x"), []);
  const r = runResult("a", [], 1, { input: 0, output: 0 }, undefined, ["read_file x"], ["No mock for web_fetch ({})"]);
  assert.equal(r.tools[0].input.path, "x");
  assert.deepEqual(r.warnings, ["No mock for web_fetch ({})"]);
});
test("redrafting and adding cases keep hand-written mocks and tools", () => {
  const out = mergeDraft(SUITE, "cases:\n  - name: Missing order\n    input: new input\n    expect:\n      rubric: R\n  - name: New one\n    input: I\n    expect:\n      rubric: R\n");
  const s = parseSuite(out);
  assert.equal(s.cases[0].input, "new input");
  assert.equal(s.cases[0].mocks[0].error, "Order not found");
  assert.deepEqual(s.cases[1].mocks, []);
  assert.equal(s.tools.length, 3);
  assert.equal(s.mocks.length, 3);
  assert.match(out, /result: \{ id: "42", status: shipped \}/, "the suite's mocks are left as written");
  const added = parseSuite(appendCase(SUITE, { name: "B", input: "x", expect: { rubric: "y" } }));
  assert.equal(added.cases[0].mocks.length, 2);
  assert.equal(added.cases[2].name, "B");
});
test("the template's commented tools example parses when uncommented", () => {
  const s = parseSuite(TEMPLATE);
  assert.deepEqual([s.tools, s.mocks], [[], []]);
  const example = TEMPLATE.split("# Tools and mocks run on the Anthropic API only.\n")[1];
  const u = parseSuite(example.replace(/^# ?/gm, ""));
  assert.equal(u.tools.length, 2);
  assert.equal(u.mocks.length, 2);
});
