import { test } from "node:test";
import assert from "node:assert/strict";
import { segments, parseSuggestions, applySuggestion, messagesFor, systemPrompt } from "../src/assistant.ts";
test("replies split into text and code, with file replacements", () => {
  const s = segments("Try this:\n```file:SKILL.md\n# New\n```\nOr insert:\n```md\n- item\n```\nDone.");
  assert.deepEqual(s.map((x) => x.type + ":" + (x.file ?? x.lang ?? "")), ["text:", "code:SKILL.md", "text:", "code:md", "text:"]);
  assert.equal(s[1].body, "# New");
  // An unfinished fence still counts as code.
  assert.equal(segments("```\nhalf").at(-1).body, "half");
});
test("suggestions parse leniently and apply only to a unique quote", () => {
  const reply = 'Here you go:\n[{"quote":"Be very very careful.","kind":"remove","why":"Repeats."},{"quote":"Do it well","kind":"reword","why":"Vague","rewrite":"Return JSON"},{"quote":"x","kind":"reword","why":"no rewrite"}]';
  const list = parseSuggestions(reply);
  assert.equal(list.length, 2);
  const text = "Read the file. Be very very careful. Do it well.\n";
  assert.equal(applySuggestion(text, list[0]), "Read the file. Do it well.\n");
  assert.equal(applySuggestion(text, list[1]), "Read the file. Be very very careful. Return JSON.\n");
  assert.equal(applySuggestion("a a", { quote: "a", kind: "remove", why: "" }), null);
  assert.equal(applySuggestion("line\nBad line.\nnext", { quote: "Bad line.", kind: "remove", why: "" }), "line\nnext");
  assert.throws(() => parseSuggestions("no json here"));
});
test("each question carries the current file and the target model's guidance", () => {
  const m = messagesFor([{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }], "Shorten it", {
    kind: "skill", name: "inv", files: ["SKILL.md"], rel: "SKILL.md", text: "# Inv", selection: "Inv",
  });
  assert.equal(m.length, 3);
  assert.match(m[2].content, /Open file: SKILL\.md[\s\S]*# Inv[\s\S]*Selected text[\s\S]*Shorten it$/);
  assert.match(systemPrompt({ name: "Claude Haiku 5.5", guide: "Be explicit." }), /run on Claude Haiku 5\.5[\s\S]*Be explicit/);
});
