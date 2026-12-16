import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, sections, skillParts, perRun } from "../src/tokens.ts";
import { validProfile } from "../src/profiles.ts";
test("estimates and sections", () => {
  assert.equal(estimate(""), 0);
  assert.equal(estimate("x".repeat(36)), 10);
  const s = sections("---\nname: a\n---\nIntro\n# Big\n" + "word ".repeat(100) + "\n```\n# not a heading\n```\n## Small\nhi");
  assert.deepEqual(s.map((x) => x.heading), ["Big", "Small", "(before the first heading)"]);
});
test("skill parts separate what is always loaded from what is loaded on demand", () => {
  const parts = skillParts({ "SKILL.md": "---\nname: a\ndescription: b\n---\nBody text", "references/x.md": "more", "evals/cases.yaml": "x" });
  assert.deepEqual(parts.map((p) => p.label), ["Name and description", "SKILL.md instructions", "references/x.md"]);
  assert.match(parts[0].when, /Always/);
});
test("cost per run across models", () => {
  const a = validProfile({ id: "a", name: "A", provider: "anthropic", contextWindow: 1000000, pricing: { input: 4, output: 20 } });
  const b = validProfile({ id: "b", name: "B", provider: "openai" });
  const [ra, rb] = perRun([a, b], 1000, 500, 500);
  assert.equal(ra.input, 1500);
  assert.equal(ra.cost, (1500 * 4 + 500 * 20) / 1e6);
  assert.equal(ra.contextShare, 0.0015);
  assert.equal(rb.cost, null);
});
