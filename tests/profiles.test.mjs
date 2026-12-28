import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { loadProfiles } from "../desktop/profiles.ts";
import { cost, money, validProfile } from "../src/profiles.ts";
import { CLAUDE_CODE_MODELS, DEFAULT_MODELS } from "../desktop/providers.ts";
import { empty } from "../src/model.ts";
test("shipped profiles load with guidance and no problems", () => {
  const { profiles, problems } = loadProfiles(["profiles"]);
  assert.deepEqual(problems, []);
  const opus = profiles.find((p) => p.id === "claude-opus-5-5");
  assert.equal(opus.pricing.input, 4);
  assert.equal(opus.defaultEffort, "medium");
  assert.match(opus.guide, /Effort/);
  for (const p of profiles) assert.ok(p.guide.length > 50, p.id + " has guidance");
  assert.equal(profiles.find((p) => p.id === "gpt-5").pricing.input, 1.25);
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
  assert.equal(cost(p, { input: 1_000_000, output: 100_000, cacheRead: 500_000 }), 4 + 0.1 + 2);
  assert.equal(cost(validProfile({ id: "x", name: "X", provider: "openai" }), { input: 5, output: 5 }), null);
  assert.equal(money(0.0039), "$0.0039");
  assert.equal(money(null), "price unknown");
  assert.throws(() => validProfile({ id: "../evil", name: "x", provider: "anthropic" }));
});
test("profiles/index.json lists every shipped profile with its date", async () => {
  const { buildIndex } = await import("../scripts/profiles-index.mjs");
  const index = JSON.parse(fs.readFileSync("profiles/index.json", "utf8"));
  assert.deepEqual(index, buildIndex("profiles"), "run node scripts/profiles-index.mjs");
});
test("newer profiles are downloaded into app data and bad ones are skipped", async (t) => {
  const { refreshProfiles } = await import("../desktop/profiles.ts");
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-remote-"));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const opus = JSON.parse(fs.readFileSync("profiles/claude-opus-5-5.json", "utf8"));
  const remote = {
    "index.json": JSON.stringify([
      { id: "claude-opus-5-5", updated: "2099-01-01" },
      { id: "claude-haiku-5-5", updated: "2000-01-01" },
      { id: "bad-one", updated: "2099-01-01" },
      { id: "../etc", updated: "2099-01-01" },
    ]),
    "claude-opus-5-5.json": JSON.stringify({ ...opus, updated: "2099-01-01" }),
    "claude-opus-5-5.md": "# New guidance",
    "bad-one.json": JSON.stringify({ id: "other", name: "x", provider: "anthropic" }),
  };
  const fetcher = async (url) => {
    const name = url.split("/").pop();
    return name in remote ? new Response(remote[name]) : new Response("", { status: 404 });
  };
  const { profiles } = loadProfiles(["profiles"]);
  const r = await refreshProfiles(profiles, out, "https://example.test/", fetcher);
  assert.deepEqual(r.updated, ["claude-opus-5-5"]);
  assert.equal(r.problems.length, 1);
  const merged = loadProfiles(["profiles", out]).profiles.find((p) => p.id === "claude-opus-5-5");
  assert.equal(merged.guide, "# New guidance");
});
test("every default and Claude Code model has a shipped profile", () => {
  const ids = new Set(loadProfiles(["profiles"]).profiles.map((p) => p.id));
  for (const id of [empty.assistantModel, ...Object.values(DEFAULT_MODELS), ...CLAUDE_CODE_MODELS]) assert.ok(ids.has(id), id + " has a profile");
  assert.ok(CLAUDE_CODE_MODELS.includes(empty.assistantModel), "a Claude subscription can run the default model");
});
