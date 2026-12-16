import { test } from "node:test";
import assert from "node:assert/strict";
import { questionsPrompt, parseQuestions, buildPrompt, parseBuilt } from "../src/interview.ts";
test("questions parse and are capped", () => {
  assert.match(questionsPrompt("skill", "pull invoice totals"), /pull invoice totals/);
  const q = parseQuestions('ok {"questions":[{"q":"What format?","options":["JSON","CSV",3]},{"q":""},{"q":"Which fields?"},{"q":"a"},{"q":"b"},{"q":"c"}]}');
  assert.equal(q.length, 4);
  assert.deepEqual(q[0].options, ["JSON", "CSV"]);
  assert.throws(() => parseQuestions("no"));
});
test("the build prompt carries answers and the target", () => {
  const p = buildPrompt("skill", "invoices", [{ q: "Format?", a: "JSON" }, { q: "Skip?", a: " " }], "Claude Haiku 5.5");
  assert.match(p, /for Claude Haiku 5\.5/);
  assert.match(p, /Q: Format\?\nA: JSON/);
  assert.doesNotMatch(p, /Skip\?/);
  assert.match(buildPrompt("prompt", "x", [], "M"), /"prompt\.md"/);
});
test("built files are checked for a safe name and paths", () => {
  const b = parseBuilt('{"name":"Invoice Extractor!","files":{"SKILL.md":"---\\nname: invoice-extractor\\n---\\nDo it","../evil":"x","evals/cases.yaml":"cases: []","a\\\\b.md":"y"}}', "skill");
  assert.equal(b.name, "invoice-extractor");
  assert.deepEqual(Object.keys(b.files).sort(), ["SKILL.md", "a/b.md", "evals/cases.yaml"]);
  assert.ok(b.files["SKILL.md"].endsWith("\n"));
  assert.throws(() => parseBuilt('{"name":"x","files":{}}', "skill"), /SKILL\.md/);
  assert.throws(() => parseBuilt('{"name":"!!!","files":{"prompt.md":"x"}}', "prompt"), /name/);
});
