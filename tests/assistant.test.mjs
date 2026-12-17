import { test } from "node:test";
import assert from "node:assert/strict";
import { segments, parseSuggestions, applySuggestion, messagesFor, systemPrompt, contextBlock } from "../src/assistant.ts";
import { clampAssistantWidth } from "../src/model.ts";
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
test("questions on other pages carry what's on screen instead of the file text", () => {
  const c = contextBlock({ kind: "skill", name: "inv", files: ["SKILL.md"], rel: "SKILL.md", page: "Tests", screen: "3 of 4 passed" });
  assert.match(c, /Open file: SKILL\.md/);
  assert.match(c, /On screen: Tests/);
  assert.match(c, /3 of 4 passed/);
  assert.doesNotMatch(c, /```/);
  const app = contextBlock({ page: "Welcome", screen: "What do you want an AI to do?" });
  assert.ok(app.startsWith("<app>"));
  assert.match(app, /No skill or prompt is open\./);
  assert.match(app, /What do you want an AI to do\?/);
  assert.ok(app.endsWith("</app>"));
  const cut = contextBlock({ page: "History", screen: "x".repeat(50) }, 60_000, 10);
  assert.match(cut, /^x{10}\n\[screen truncated\]$/m);
  assert.doesNotMatch(cut, /x{11}/);
  assert.match(systemPrompt(), /On screen/);
});
test("the assistant always knows the test format and how to write good cases", () => {
  for (const p of [systemPrompt(), systemPrompt({ name: "Claude Haiku 5.5", guide: "Be explicit." })]) {
    for (const s of ["cases.yaml", "rubric", "includes", "skip", "realistic", "word for word"]) assert.ok(p.includes(s), s);
  }
});
test("the assistant width stays between 280px and 60% of the window", () => {
  assert.equal(clampAssistantWidth(undefined, 1280), 360);
  assert.equal(clampAssistantWidth(100, 1280), 280);
  assert.equal(clampAssistantWidth(2000, 1280), 768);
  assert.equal(clampAssistantWidth(500.4, 1280), 500);
  assert.equal(clampAssistantWidth(500, 300), 280);
  assert.equal(clampAssistantWidth("wide", 1280), 360);
});
