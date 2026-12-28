import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSuite, setConfigs, appendCase, grade, parseJudge, summarize, runResult, triggerPrompt, picked, frontmatter, mergeDraft, TEMPLATE, needsTools, replaceCase, removeCase, removeTrigger, caseYaml, passRate, insertAfter, diagnosePrompt, parseDiagnosis, advisePrompt, parseAdvice } from "../src/evals.ts";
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
const { explainSuite, explainCase, explainTrigger } = await import("../src/evals.ts");
const caseNote = (yaml, o) => explainSuite(yaml, o).notes.find((n) => n.kind === "case");
test("the template gets one note per case and trigger, on the item's lines", () => {
  const x = explainSuite(TEMPLATE);
  assert.equal(x.error, undefined);
  assert.deepEqual(
    x.notes.map((n) => [n.id, n.title, n.line, n.endLine]),
    [
      ["note:case:0", "First example", 7, 13],
      ["note:trigger:0", "Trigger: use", 15, 16],
      ["note:trigger:1", "Trigger: skip", 17, 18],
    ],
  );
  const lines = TEMPLATE.split("\n");
  assert.match(lines[6], /- name: First example/);
  assert.match(lines[12], /rubric:/);
  assert.match(lines[16], /- prompt: A request that should not/);
  assert.match(lines[17], /should: skip/);
});
test("case notes say what is sent and how it passes", () => {
  const n = caseNote(`cases:
  - name: Refund
    input: I bought it 3 days ago, can I get my money back?
    expect:
      includes: [refund, 7 days]
      excludes: [guarantee]
      rubric: Apologises once and gives the next step
`);
  assert.equal(
    n.text,
    "Sends “I bought it 3 days ago, can I get my money back?”. Passes when the answer contains “refund” and “7 days”, it never says “guarantee” and a judge model agrees with the rubric “Apologises once and gives the next step”.",
  );
  assert.deepEqual(n.warnings, []);
  assert.match(caseNote("cases:\n  - input: hi\n    expect:\n      equals: Hello there\n").text, /Passes when the whole answer is “Hello there”\./);
  assert.equal(caseNote("cases:\n  - input: hi\n").title, "Case 1");
  const long = "x".repeat(200);
  assert.match(caseNote(`cases:\n  - input: hi\n    expect:\n      rubric: ${long}\n`).text, new RegExp(`rubric “${"x".repeat(159)}…”\\.$`));
});
test("the head holds the shared sentences only when they apply", () => {
  const text = "cases:\n  - input: hi\n    expect:\n      includes: [a]\n";
  assert.ok(explainSuite(text).head.includes("Text checks ignore case and extra spaces."));
  assert.ok(!explainSuite(text).head.includes("Tools and mocks run on the Anthropic API only."));
  const rubric = explainSuite("cases:\n  - input: hi\n    expect:\n      rubric: r\n");
  assert.ok(!rubric.head.includes("Text checks ignore case and extra spaces."));
  assert.ok(explainSuite("tools: [web_fetch]\ncases:\n  - input: hi\n").head.includes("Tools and mocks run on the Anthropic API only."));
  assert.ok(explainSuite("cases:\n  - input: hi\n    mocks:\n      - tool: web_fetch\n").head.includes("Tools and mocks run on the Anthropic API only."));
  const two = "runs: 3\nconfigs:\n  - model: a\n  - model: b\ncases:\n  - input: hi\n";
  assert.equal(explainSuite(two).head[0], "Each case runs 3 times on each of 2 setups.");
  assert.equal(explainSuite("runs: 3\ncases:\n  - input: hi\n", { model: "claude-haiku-5-5" }).head[0], "Each case runs 3 times on claude-haiku-5-5.");
  assert.equal(explainSuite("runs: 3\ncases:\n  - input: hi\n").head[0], "Each case runs 3 times on the default model.");
});
test("multi-line inputs show the first line and a line count, cut at 80 characters", () => {
  assert.match(caseNote("cases:\n  - input: |\n      First line\n      second\n      third\n").text, /^Sends “First line” \(3 lines\)\./);
  const n = caseNote(`cases:\n  - input: ${"a".repeat(100)}\n`);
  assert.ok(n.text.startsWith(`Sends “${"a".repeat(79)}…”.`), n.text);
});
test("case warnings: no checks, empty input, required and forbidden", () => {
  assert.deepEqual(caseNote("cases:\n  - name: x\n    input: hi\n").warnings, ["No checks: this case always passes."]);
  assert.deepEqual(caseNote("cases:\n  - name: x\n").warnings, ["No checks: this case always passes.", "The input is empty: the model gets a blank request."]);
  assert.deepEqual(caseNote("cases:\n  - name: x\n    input: hi\n    expect:\n      rubric: r\n").warnings, []);
  assert.ok(caseNote("cases:\n  - name: x\n    input: '  '\n    expect:\n      rubric: r\n").warnings.includes("The input is empty: the model gets a blank request."));
  const clash = caseNote('cases:\n  - input: hi\n    expect:\n      includes: ["Refund "]\n      excludes: [refund]\n');
  assert.deepEqual(clash.warnings, ["“Refund ” is both required and forbidden, so this case can never pass."]);
  assert.deepEqual(explainSuite("- just a string").notes, [], "a list at the top has no cases");
  assert.deepEqual(caseNote("cases:\n  - plain text\n").warnings[0], "No checks: this case always passes.", "an item that isn't a map");
});
test("case notes say which mock answers each tool", () => {
  const x = explainSuite(SUITE);
  const [missing, plain] = x.notes.filter((n) => n.kind === "case");
  assert.match(missing.text, /lookup_order: this case's mock, then the suite's/);
  assert.match(missing.text, /web_fetch: this case's mock, then the suite's/);
  assert.match(plain.text, /web_fetch: the suite's default mock; lookup_order: the suite's default mock; send_note has no mock, so a call gets a tool error; send_mail: the suite's default mock\./);
  const own = caseNote('tools:\n  - name: lookup_order\n    input: { type: object }\ncases:\n  - input: hi\n    mocks:\n      - tool: lookup_order\n        match: { id: "99" }\n        error: Order not found\n');
  assert.match(own.text, /lookup_order: this case's mock \(when id is "99"\) returns an error “Order not found”\./);
  assert.match(caseNote("tools: [web_fetch]\ncases:\n  - input: hi\n").text, /web_fetch has no mock, so a call gets a tool error\./);
  assert.doesNotMatch(caseNote("cases:\n  - input: hi\n").text, /read_file|run_script/);
  const unused = caseNote("cases:\n  - input: hi\n    expect:\n      rubric: r\n    mocks:\n      - tool: send_mail\n        result: sent\n");
  const s = parseSuite("cases:\n  - input: hi\n    mocks:\n      - tool: send_mail\n");
  assert.deepEqual(unused.warnings, toolNotes(s));
  assert.deepEqual(x.warnings, ["A mock for send_mail is never used: no tool by that name is offered."], "suite-level unused mocks go in the head");
});
test("trigger notes count the decoys and warn about what won't run", () => {
  const x = explainSuite("triggers:\n  - prompt: Can I return my shoes?\n    should: use\n  - prompt: Write a poem\n    should: skip\n");
  assert.equal(x.notes[0].text, "Checks that a model choosing among this skill and 8 others picks this skill for “Can I return my shoes?”. Each run is one pick.");
  assert.equal(x.notes[1].text, "Checks that a model choosing among this skill and 8 others picks another skill, or none, for “Write a poem”. Each run is one pick.");
  assert.deepEqual(x.warnings, []);
  assert.match(explainSuite("triggers:\n  - prompt: p\n", { skill: { name: "translator", description: "d" } }).notes[0].text, /and 7 others/);
  const odd = explainSuite("triggers:\n  - prompt: p\n    should: maybe\n  - should: skip\n");
  assert.deepEqual(odd.notes[0].warnings, ["should: “maybe” isn't use or skip, so it counts as use."]);
  assert.equal(odd.notes[0].title, "Trigger: use");
  assert.deepEqual(odd.notes[1].warnings, ["This trigger has no prompt, so it is skipped."]);
  assert.equal(odd.notes[1].title, "Trigger: skip");
  assert.deepEqual(explainSuite("triggers:\n  - prompt: p\n", { kind: "prompt" }).notes[0].warnings, ["Prompts don't run trigger tests; only skills do."]);
  assert.deepEqual(explainSuite("triggers:\n  - prompt: p\n", { kind: "skill", skill: { name: "s", description: "" } }).notes[0].warnings, ["Trigger tests need a description in SKILL.md's frontmatter to run."]);
  const s = parseSuite("triggers:\n  - prompt: p\n");
  assert.equal(explainTrigger(s.triggers[0], s).warnings.length, 0);
  assert.equal(explainCase(parseSuite("cases:\n  - input: hi\n").cases[0], s).warnings[0], "No checks: this case always passes.");
});
test("suite warnings catch trigger tests that are all use or all skip", () => {
  assert.deepEqual(explainSuite("triggers:\n  - prompt: a\n  - prompt: b\n").warnings, ["All trigger tests say use: add some that should skip, so over-triggering is caught."]);
  assert.deepEqual(explainSuite("triggers:\n  - prompt: a\n    should: skip\n  - prompt: b\n    should: skip\n").warnings, ["All trigger tests say skip: add some that should use the skill."]);
  assert.deepEqual(explainSuite("triggers:\n  - prompt: a\n").warnings, []);
});
test("invalid files give parseSuite's error and no notes", () => {
  const bad = 'cases:\n  - name: "unclosed\n    input: hi\n';
  let message;
  try {
    parseSuite(bad);
  } catch (e) {
    message = e.message;
  }
  const x = explainSuite(bad);
  assert.match(x.error, /^cases\.yaml: /);
  assert.equal(x.error, message);
  assert.deepEqual(x.notes, []);
  const both = explainSuite("cases:\n  - name: Missing order\n    mocks:\n      - tool: lookup_order\n        result: x\n        error: y\n");
  assert.equal(both.error, "cases.yaml: the mock for lookup_order in case “Missing order” has both a result and an error; keep one.");
  assert.deepEqual(both.notes, []);
});
test("CRLF and a BOM don't shift lines; duplicate names get distinct ids; empty files give nothing", () => {
  const lf = explainSuite(SUITE).notes.map((n) => [n.id, n.line, n.endLine]);
  assert.deepEqual(explainSuite(SUITE.replaceAll("\n", "\r\n")).notes.map((n) => [n.id, n.line, n.endLine]), lf);
  assert.deepEqual(explainSuite("﻿" + SUITE).notes.map((n) => [n.id, n.line, n.endLine]), lf);
  assert.deepEqual(explainSuite("﻿" + SUITE.replaceAll("\n", "\r\n")).notes.map((n) => [n.id, n.line, n.endLine]), lf);
  assert.deepEqual(lf.slice(0, 2), [["note:case:0", 22, 31], ["note:case:1", 32, 33]]);
  const dup = explainSuite("cases:\n  - name: Same\n    input: a\n  - name: Same\n    input: b\n").notes;
  assert.deepEqual(dup.map((n) => n.id), ["note:case:0", "note:case:1"]);
  assert.deepEqual(explainSuite(""), { notes: [], head: [], warnings: [] });
  assert.deepEqual(explainSuite("runs: 2\n"), { notes: [], head: [], warnings: [] });
  assert.deepEqual(explainSuite("cases: nope\n"), { notes: [], head: [], warnings: [] });
});
test("the template's commented tools example parses when uncommented", () => {
  const s = parseSuite(TEMPLATE);
  assert.deepEqual([s.tools, s.mocks], [[], []]);
  const example = TEMPLATE.split("# Tools and mocks run on the Anthropic API only.\n")[1];
  const u = parseSuite(example.replace(/^# ?/gm, ""));
  assert.equal(u.tools.length, 2);
  assert.equal(u.mocks.length, 2);
});

const PAGE_SUITE = `# My tests
runs: 2
cases:
  - name: A
    input: first
    expect:
      includes: [x]
    mocks:
      - tool: web_fetch
        returns: ok
  - name: B # keep me
    input: second
    expect:
      rubric: good
triggers:
  - prompt: Use it
    should: use
  - prompt: Skip it
    should: skip
`;
test("a setup can be off and stays in the file", () => {
  const out = setConfigs(PAGE_SUITE, [{ model: "m1" }, { model: "m2", effort: "low", off: true }], 2);
  assert.match(out, /off: true/);
  assert.deepEqual(parseSuite(out).configs, [{ model: "m1", effort: undefined }, { model: "m2", effort: "low", off: true }]);
});
test("one case can be replaced or removed, keeping comments and mocks", () => {
  const out = replaceCase(PAGE_SUITE, "A", { name: "A2", input: "changed", expect: { rubric: "r", includes: [] } });
  const s = parseSuite(out);
  assert.deepEqual(s.cases.map((c) => c.name), ["A2", "B"]);
  assert.deepEqual([s.cases[0].expect.rubric, s.cases[0].expect.includes], ["r", []]);
  assert.doesNotMatch(out.split("name: B")[0], /includes/);
  assert.equal(s.cases[0].input, "changed");
  assert.equal(s.cases[0].mocks.length, 1);
  assert.match(out, /^# My tests/);
  assert.match(out, /# keep me/);
  assert.throws(() => replaceCase(PAGE_SUITE, "Nope", { name: "x", input: "y", expect: {} }), /no case named/);
  assert.deepEqual(parseSuite(removeCase(PAGE_SUITE, "A")).cases.map((c) => c.name), ["B"]);
  assert.deepEqual(parseSuite(removeTrigger(PAGE_SUITE, "Skip it")).triggers.map((t) => t.prompt), ["Use it"]);
  assert.deepEqual(parseSuite(removeCase(PAGE_SUITE, "Nope")).cases.length, 2);
});
test("needsTools, caseYaml and passRate", () => {
  const s = parseSuite(PAGE_SUITE);
  assert.equal(needsTools(s, s.cases[0]), true);
  assert.equal(needsTools(s, s.cases[1]), false);
  assert.match(caseYaml(s.cases[1]), /^- name: B\n {2}input: second\n {2}expect:\n {4}rubric: good$/);
  const run = (ok, error) => ({ ok, checks: [], text: "", ms: 0, usage: { input: 0, output: 0 }, cost: 0, ...(error ? { error } : {}) });
  assert.equal(passRate([]), null);
  assert.equal(passRate([run(false, "boom")]), null);
  assert.equal(passRate([run(true), run(false), run(false, "boom")]), 0.5);
});
test("insertAfter adds lines after a match, or at the end", () => {
  assert.equal(insertAfter("a\nb\nc", "b", "new"), "a\nb\nnew\nc");
  assert.equal(insertAfter("a\r\nb", "a", "x\ny"), "a\r\nx\r\ny\r\nb");
  assert.equal(insertAfter("a\nb\n\n", "missing", "z"), "a\nb\n\nz\n");
  assert.equal(insertAfter("a", "", "z"), "a\n\nz\n");
});
test("diagnoses: the prompt carries the failures, and replies are checked", () => {
  const s = parseSuite(PAGE_SUITE);
  const p = diagnosePrompt(s.cases[1], [{ setup: "Haiku", runs: [{ checks: [{ ok: false, label: "Rubric: bad" }], text: "an answer" }] }], "# Skill", "skill");
  assert.match(p, /^A test case for an AI skill failed/);
  assert.match(p, /Setup Haiku:\n {2}Run 1 failed: Rubric: bad\n {2}Answer: """an answer"""/);
  const d = parseDiagnosis(
    'Here: {"verdict":"both","summary":"S","groups":[{"setups":["Haiku"],"cause":"test","why":"W"},{"bad":1}],"fixCase":{"name":"B","input":"i","expect":{"rubric":"r2"}},"fixSkill":{"after":"# Skill","add":"Be clear."}}',
  );
  assert.equal(d.verdict, "both");
  assert.deepEqual(d.groups, [{ setups: ["Haiku"], cause: "test", why: "W" }]);
  assert.deepEqual([d.fixCase.name, d.fixCase.input, d.fixCase.expect.rubric], ["B", "i", "r2"]);
  assert.deepEqual(d.fixSkill, { after: "# Skill", add: "Be clear." });
  const bare = parseDiagnosis('{"verdict":"odd","summary":"S","fixCase":null,"fixSkill":{"add":"  "}}');
  assert.deepEqual([bare.verdict, bare.fixCase, bare.fixSkill, bare.groups], ["skill", undefined, undefined, []]);
  assert.throws(() => parseDiagnosis("no json"));
});
test("advice drops repeats and unknown retire targets", () => {
  const s = parseSuite(PAGE_SUITE);
  assert.match(advisePrompt(s, "# Skill", "", "prompt"), /^You review the test suite of an AI prompt[\s\S]*No runs yet\./);
  const a = parseAdvice(
    JSON.stringify({
      add: [
        { name: "C", input: "third", expect: { rubric: "r" }, why: "edge" },
        { name: "A", input: "dup", expect: {} },
        { name: "D", input: "  " },
      ],
      retire: [
        { kind: "case", name: "B", why: "dup" },
        { kind: "case", name: "Z", why: "?" },
        { kind: "trigger", name: "Skip it", why: "easy" },
        { kind: "trigger", name: "Other", why: "?" },
      ],
    }),
    s,
  );
  assert.deepEqual(a.add.map((x) => [x.name, x.why]), [["C", "edge"]]);
  assert.deepEqual(a.retire.map((r) => r.kind + ":" + r.name), ["case:B", "trigger:Skip it"]);
});

test("test runs go out in lanes by route, each up to its own limit, side by side", async () => {
  const { runLanes, laneLimit } = await import("../src/evals.ts");
  const jobs = [...Array.from({ length: 20 }, (_, i) => ({ lane: "anthropic", i })), ...Array.from({ length: 6 }, (_, i) => ({ lane: "ollama", i }))];
  const now = new Map(), peak = new Map(), order = [];
  await runLanes(jobs, (j) => j.lane, laneLimit, async (j) => {
    now.set(j.lane, (now.get(j.lane) ?? 0) + 1);
    peak.set(j.lane, Math.max(peak.get(j.lane) ?? 0, now.get(j.lane)));
    await new Promise((r) => setTimeout(r, 5));
    if (j.lane === "anthropic") order.push(j.i);
    now.set(j.lane, now.get(j.lane) - 1);
  });
  assert.equal(peak.get("anthropic"), laneLimit("anthropic"));
  assert.equal(peak.get("ollama"), laneLimit("ollama"));
  assert.equal(order.length, 20);
  assert.equal(laneLimit("someday-provider"), 3);
});

test("stopping a lane run starts no new jobs but lets started ones finish", async () => {
  const { runLanes } = await import("../src/evals.ts");
  let stop = false, done = 0;
  await runLanes(Array.from({ length: 10 }, () => ({})), () => "x", () => 2, async () => {
    await new Promise((r) => setTimeout(r, 1));
    stop = true;
    done++;
  }, () => stop);
  assert.equal(done, 2);
});

test("the check prompt for suggested cases holds each case and its why, and isn't keyed like the advisor or diagnosis", async () => {
  const { checkCasesPrompt } = await import("../src/evals.ts");
  const cases = [
    { name: "Vendor", input: "Who is the vendor?", expect: { includes: ["ACME"], rubric: "Names the vendor" }, why: "No case asks for the vendor." },
    { name: "Two", input: "Two invoices", expect: { excludes: ["sorry"] }, why: "Nothing checks two." },
  ];
  const p = checkCasesPrompt(cases, "SKILL TEXT");
  assert.match(p, /^You check new test cases for an AI skill before they run\./);
  assert.match(checkCasesPrompt(cases, "x", "prompt"), /^You check new test cases for an AI prompt/);
  assert.ok(p.includes("SKILL TEXT"));
  for (const c of cases) {
    assert.ok(p.includes(caseYaml(c)), c.name);
    assert.ok(p.includes(c.why), c.why);
  }
  assert.ok(!p.includes("You review the test suite"));
  assert.ok(!p.includes("A test case for an AI skill failed"));
});

test("the check's reply is read by name, with fixes forced to the original name and empty or no-op fixes dropped", async () => {
  const { parseCheck } = await import("../src/evals.ts");
  const cases = [
    { name: "A", input: "a", expect: { includes: ["x"] } },
    { name: "B", input: "b", expect: { rubric: "r" } },
    { name: "C", input: "c", expect: { rubric: "r" } },
    { name: "D", input: "d", expect: { rubric: "r" } },
    { name: "E", input: "e", expect: { rubric: "r" } },
    { name: "F", input: "f", expect: { rubric: "r" } },
  ];
  const m = parseCheck(
    "Here: " +
      JSON.stringify({
        cases: [
          { name: "A", problems: ["Too literal."], fixed: { name: "A renamed", input: "a", expect: { rubric: "Mentions x" } } },
          { name: "B", problems: ["Bad."], fixed: { name: "B", input: "  ", expect: { rubric: "r2" } } },
          { name: "C", problems: ["Same."], fixed: { name: "C", input: "c", expect: { rubric: "r" } } },
          { name: "D", problems: [], fixed: { name: "D", input: "d2", expect: { rubric: "r" } } },
          { name: "E", problems: ["No fix."], fixed: null },
          { name: "Z", problems: ["Unknown."], fixed: { name: "Z", input: "z", expect: {} } },
        ],
      }),
    cases,
  );
  assert.deepEqual([...m.keys()], ["A", "B", "C", "D", "E", "F"]);
  assert.deepEqual(m.get("A").problems, ["Too literal."]);
  assert.equal(m.get("A").fixed.name, "A");
  assert.equal(m.get("A").fixed.expect.rubric, "Mentions x");
  assert.equal(m.get("B").fixed, undefined);
  assert.deepEqual(m.get("B").problems, ["Bad."]);
  assert.equal(m.get("C").fixed, undefined);
  assert.equal(m.get("D").fixed, undefined);
  assert.deepEqual(m.get("D").problems, []);
  assert.deepEqual(m.get("E"), { problems: ["No fix."] });
  assert.deepEqual(m.get("F"), { problems: [] });
  assert.equal(m.has("Z"), false);
  assert.throws(() => parseCheck("not json at all", cases));
});

test("a lane run with skip never hands skipped jobs to work", async () => {
  const { runLanes } = await import("../src/evals.ts");
  const seen = [];
  await runLanes(Array.from({ length: 10 }, (_, i) => i), () => "x", () => 3, async (j) => {
    await new Promise((r) => setTimeout(r, 1));
    seen.push(j);
  }, undefined, { skip: (j) => j % 3 === 0 });
  assert.deepEqual(seen.sort((a, b) => a - b), [1, 2, 4, 5, 7, 8]);
});

test("a lane run waits at the gate: no new job starts while it's closed, started ones finish, the rest run after", async () => {
  const { runLanes } = await import("../src/evals.ts");
  let open = null, release;
  const started = [], finished = [];
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const run = runLanes(Array.from({ length: 6 }, (_, i) => i), () => "x", () => 2, async (j) => {
    started.push(j);
    if (j === 0) open = new Promise((r) => (release = r)); // close the gate while job 0 runs
    await tick();
    finished.push(j);
  }, undefined, { gate: () => open ?? undefined });
  await tick();
  await tick();
  await tick();
  assert.deepEqual([...started].sort(), [0, 1]);
  assert.deepEqual([...finished].sort(), [0, 1]);
  release();
  await run;
  assert.equal(started.length, 6);
  assert.equal(finished.length, 6);
});

test("stopping during the gate starts no more jobs", async () => {
  const { runLanes } = await import("../src/evals.ts");
  let stop = false, closed = false, release;
  const gate = new Promise((r) => (release = r));
  const started = [];
  const run = runLanes(Array.from({ length: 6 }, (_, i) => i), () => "x", () => 2, async (j) => {
    started.push(j);
    closed = true;
    await new Promise((r) => setTimeout(r, 1));
  }, () => stop, { gate: () => (closed ? gate : undefined) });
  await new Promise((r) => setTimeout(r, 15));
  stop = true;
  release();
  await run;
  assert.deepEqual([...started].sort(), [0, 1]);
});

test("a gate released with more workers waiting than jobs left never calls work with undefined", async () => {
  const { runLanes } = await import("../src/evals.ts");
  let closed = false, begun = 0, release;
  const gate = new Promise((r) => (release = r));
  const seen = [];
  const run = runLanes(Array.from({ length: 5 }, (_, i) => i), () => "x", () => 4, async (j) => {
    seen.push(j);
    if (++begun === 4) closed = true;
    await new Promise((r) => setTimeout(r, 1));
  }, undefined, { gate: () => (closed ? gate : undefined) });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(seen.length, 4);
  release();
  await run;
  assert.equal(seen.length, 5);
  assert.ok(seen.every((j) => j !== undefined));
});
