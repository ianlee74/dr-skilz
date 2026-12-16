import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { loadProfiles } from "../desktop/profiles.ts";
import { cost, money, validProfile } from "../src/profiles.ts";
test("shipped profiles load with guidance and no problems", () => {
  const { profiles, problems } = loadProfiles(["profiles"]);
  assert.deepEqual(problems, []);
  const opus = profiles.find((p) => p.id === "claude-opus-5-5");
  assert.equal(opus.pricing.input, 4);
  assert.equal(opus.defaultEffort, "medium");
  assert.match(opus.guide, /Effort/);
  for (const p of profiles) assert.ok(p.guide.length > 50, p.id + " has guidance");
  assert.equal(profiles.find((p) => p.id === "gpt-5").pricing.input, null);
});
test("a newer profile in app data replaces the shipped one", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-prof-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = JSON.parse(fs.readFileSync("profiles/claude-opus-5-5.json", "utf8"));
  fs.writeFileSync(path.join(dir, "claude-opus-5-5.json"), JSON.stringify({ ...base, updated: "2099-01-01", pricing: { ...base.pricing, input: 3 } }));
  fs.writeFileSync(path.join(dir, "broken.json"), "{");
  const { profiles, problems } = loadProfiles(["profiles", dir]);
  assert.equal(profiles.find((p) => p.id === "claude-opus-5-5").pricing.input, 3);
  assert.equal(problems.length, 1);
});
test("cost uses cache-read prices and reports unknown prices", () => {
  const p = validProfile({ id: "m", name: "M", provider: "anthropic", pricing: { input: 4, output: 20, cacheRead: 0.2 } });
  assert.equal(cost(p, { input: 1_000_000, output: 0 }), 4);
  assert.equal(cost(p, { input: 1_000_000, output: 100_000, cacheRead: 500_000 }), 2 + 0.1 + 2);
  assert.equal(cost(validProfile({ id: "x", name: "X", provider: "openai" }), { input: 5, output: 5 }), null);
  assert.equal(money(0.0039), "$0.0039");
  assert.equal(money(null), "price unknown");
  assert.throws(() => validProfile({ id: "../evil", name: "x", provider: "anthropic" }));
});
