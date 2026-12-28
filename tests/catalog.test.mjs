import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { loadProfiles } from "../desktop/profiles.ts";
import { refreshCatalog, loadCatalog, findModel } from "../desktop/catalog.ts";
import { parseAnthropicPrices, ANTHROPIC_PRICES_COPY_READ } from "../desktop/price-pages.ts";
import { openaiChatModels } from "../desktop/providers.ts";
import { priceCells, priceLabel, priceSourceLabel } from "../src/profiles.ts";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const TODAY = "2026-12-16";
// Pin the Claude profiles' check date, so refreshing the shipped profiles doesn't change what these tests check.
const profiles = loadProfiles(["profiles"]).profiles.map((p) => (p.provider === "anthropic" ? { ...p, pricing: { ...p.pricing, verified: TODAY } } : p));
const PAGE = `# Pricing

Some text.

## Model pricing

| Model | Base Input Tokens | 5m Cache Writes | 1h Cache Writes | Cache Hits & Refreshes | Output Tokens |
|---|---|---|---|---|---|
| Claude Opus 5.5 | $3 / MTok | $3.75 / MTok | $6 / MTok | $0.30 / MTok | $15 / MTok |
| [Claude Sonnet 5.5](/docs/sonnet) | $2 / MTok | $2.50 / MTok | $4 / MTok | $0.10 / MTok | $10 / MTok |
| Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 / MTok | $0.125 / MTok | $0.20 / MTok | $0.01 / MTok | $0.50 / MTok |
| Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok | $0.625 / MTok | $1 / MTok | $0.05 / MTok | $2.50 / MTok |
| Claude Opus 3 ([retired](/x)) | $15 / MTok | $18.75 / MTok | $30 / MTok | $1.50 / MTok | $75 / MTok |

## Other
`;
const ENV = {};

function setup(t, { lists = {}, configured = {}, page = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-cat-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = { lists, configured, page, fetches: 0, reads: [], off: {} };
  const providers = {
    status: () =>
      ["anthropic", "openai", "ollama", "claude-code", "codex"].map((id) => ({ id, configured: id === "ollama" || !!state.configured[id], enabled: !state.off[id] })),
    modelList: async (id, timeoutMs) => {
      state.reads.push([id, timeoutMs]);
      const l = state.lists[id];
      if (!l || l instanceof Error) throw l ?? Error("Can't reach Ollama. Is it running?");
      return l;
    },
  };
  const fetcher = async () => {
    state.fetches++;
    if (state.page === null) throw new TypeError("fetch failed");
    return new Response(state.page);
  };
  const cacheFile = path.join(dir, "models-cache.json");
  const refresh = (over = {}) => refreshCatalog({ profiles, providers, cacheFile, fetcher, env: ENV, now: NOW, force: true, ...over });
  return { state, cacheFile, refresh };
}
const row = (cat, id, provider) => cat.models.find((m) => m.id === id && (!provider || m.provider === provider));

test("OpenAI's list is cut to chat models, newest first", () => {
  const body = {
    data: [
      ["gpt-5", 100],
      ["gpt-7", 300],
      ["gpt-7-2027-01-15", 290],
      ["text-embedding-3-large", 400],
      ["tts-1", 400],
      ["whisper-1", 400],
      ["dall-e-3", 400],
      ["gpt-image-1", 400],
      ["omni-moderation-latest", 400],
      ["gpt-4o-realtime-preview", 400],
      ["o4-mini", 200],
      ["o4-mini-2025-04-16", 199],
      ["gpt-6-sol-0613", 250],
    ].map(([id, created]) => ({ id, created, object: "model", owned_by: "system" })),
  };
  assert.deepEqual(openaiChatModels(body), ["gpt-7", "gpt-6-sol-0613", "o4-mini", "gpt-5"]);
  assert.deepEqual(openaiChatModels({}), []);
});

test("1. OpenAI models without a profile are listed, with no price", async (t) => {
  const ids = ["gpt-7", "gpt-7-2027-01-15", "text-embedding-3-large", "tts-1", "whisper-1", "dall-e-3", "gpt-image-1", "omni-moderation-latest", "gpt-5"];
  const created = { "gpt-7": 300, "gpt-7-2027-01-15": 290, "gpt-5": 100 };
  const list = openaiChatModels({ data: ids.map((id) => ({ id, created: created[id] ?? 400 })) }).map((id) => ({ id }));
  const { refresh } = setup(t, { lists: { openai: list }, configured: { openai: true } });
  const cat = await refresh();
  assert.deepEqual(
    cat.models.filter((m) => m.offeredBy?.includes("openai")).map((m) => m.id),
    ["gpt-7", "gpt-5"],
  );
  const gpt5 = row(cat, "gpt-5");
  assert.notEqual(gpt5.profiled, false);
  assert.match(gpt5.guide, /\w/);
  const gpt7 = row(cat, "gpt-7");
  assert.equal(gpt7.profiled, false);
  assert.equal(gpt7.provider, "openai");
  assert.equal(gpt7.guide, "");
  assert.deepEqual(gpt7.pricing, { input: null, output: null, verified: null });
  assert.equal(priceLabel(gpt7), "price not verified");
  assert.equal(priceSourceLabel(gpt7), "");
});

test("2. Codex's list skips hidden models, is in priority order and is routed to Codex", async (t) => {
  const { refresh } = setup(t, { lists: { codex: [{ id: "gpt-6-luna", name: "GPT-6 Luna" }, { id: "gpt-6-sol" }] }, configured: { codex: true } });
  const cat = await refresh();
  const codex = cat.models.filter((m) => m.offeredBy?.includes("codex"));
  assert.deepEqual(codex.map((m) => m.id), ["gpt-6-luna", "gpt-6-sol"]);
  assert.ok(codex.every((m) => m.provider === "openai"));
  assert.equal(row(cat, "gpt-6-luna").name, "GPT-6 Luna");
  assert.ok(!row(cat, "secret"));
  assert.ok(cat.codexOnly.includes("gpt-6-luna"));
  assert.ok(cat.codexOnly.includes("gpt-6-sol"));
});

test("3. Anthropic's page sets Claude prices, and they're kept when it can't be read", async (t) => {
  assert.equal(parseAnthropicPrices(PAGE).length, 3);
  assert.deepEqual(parseAnthropicPrices("# Pricing\n\nNo table here."), []);
  const haiku = parseAnthropicPrices(PAGE).find((r) => r.id === "claude-haiku-5-5");
  assert.equal(haiku.price.longContext.above, 100000);
  const { state, refresh } = setup(t, { page: PAGE });
  let cat = await refresh();
  const opus = row(cat, "claude-opus-5-5");
  assert.equal(opus.priceFrom, "vendor");
  assert.deepEqual([opus.pricing.input, opus.pricing.output, opus.pricing.cacheRead, opus.pricing.verified], [3, 15, 0.3, TODAY]);
  assert.match(opus.guide, /\w/, "the profile keeps its guidance");
  assert.equal(priceLabel(opus), "$3 in · $15 out per million tokens");
  assert.equal(priceSourceLabel(opus), `from Anthropic's pricing page, ${TODAY}`);
  state.page = null;
  cat = await refresh({ now: NOW + 86400_000 });
  const again = row(cat, "claude-opus-5-5");
  assert.equal(again.priceFrom, "earlier");
  assert.deepEqual([again.pricing.input, again.pricing.verified], [3, TODAY]);
  assert.equal(priceSourceLabel(again), `from Anthropic's pricing page, ${TODAY} (last read)`);
});

test("4. Without the page or a cache, a profile price wins over the built-in copy", async (t) => {
  const { refresh } = setup(t, { lists: { anthropic: [{ id: "claude-opus-5", name: "Claude Opus 5" }, { id: "claude-opus-5-5" }] }, configured: { anthropic: true } });
  const cat = await refresh();
  const opus = row(cat, "claude-opus-5-5");
  assert.equal(opus.priceFrom, "profile");
  assert.equal(opus.pricing.input, 4);
  const old = row(cat, "claude-opus-5");
  assert.equal(old.profiled, false);
  assert.equal(old.priceFrom, "built-in");
  assert.deepEqual([old.pricing.input, old.pricing.output, old.pricing.verified], [5, 25, ANTHROPIC_PRICES_COPY_READ]);
  assert.equal(priceSourceLabel(old), `from Dr Skilz's copy of Anthropic's prices, ${ANTHROPIC_PRICES_COPY_READ}`);
});

test("5. A failed list keeps the last one; a removed key drops it", async (t) => {
  const { state, refresh } = setup(t, { lists: { openai: [{ id: "gpt-7" }] }, configured: { openai: true } });
  let cat = await refresh();
  assert.ok(row(cat, "gpt-7"));
  assert.deepEqual(cat.problems, []);
  state.lists.openai = Error("Request failed (500).");
  cat = await refresh({ now: NOW + 1000 });
  assert.ok(row(cat, "gpt-7"));
  assert.deepEqual(cat.problems, ["OpenAI API"]);
  assert.equal(cat.stale, TODAY);
  // The problem is still reported when the next call within the hour reads nothing.
  const cached = await refresh({ force: false, now: NOW + 1500 });
  assert.deepEqual(cached.problems, ["OpenAI API"]);
  assert.equal(cached.stale, TODAY);
  state.configured.openai = false;
  cat = await refresh({ now: NOW + 2000 });
  assert.ok(!row(cat, "gpt-7"));
  assert.deepEqual(cat.problems, []);
  // Each read is bounded: 15 seconds for lists, 3 for Ollama.
  assert.deepEqual(state.reads.find((r) => r[0] === "openai"), ["openai", 15000]);
  assert.deepEqual(state.reads.find((r) => r[0] === "ollama"), ["ollama", 3000]);
});

test("6. Ollama tags match profiles and other local models are free", async (t) => {
  const { refresh } = setup(t, { lists: { ollama: [{ id: "llama3.2:latest" }, { id: "qwen3:8b" }] } });
  const cat = await refresh();
  const llama = row(cat, "llama3.2");
  assert.notEqual(llama.profiled, false);
  assert.deepEqual(llama.offeredBy, ["ollama"]);
  assert.equal(priceLabel(llama), "free · runs on this computer");
  assert.ok(!row(cat, "llama3.2:latest"));
  const qwen = row(cat, "qwen3:8b");
  assert.equal(qwen.profiled, false);
  assert.equal(qwen.priceFrom, "local");
  assert.deepEqual([qwen.pricing.input, qwen.pricing.output], [0, 0]);
  assert.equal(priceLabel(qwen), "free · runs on this computer");
  assert.equal(priceSourceLabel(qwen), "");
});

test("7. With network reads turned off, nothing is read", async (t) => {
  const { state, refresh } = setup(t, { lists: { openai: [{ id: "gpt-7" }] }, configured: { openai: true }, page: PAGE });
  const cat = await refresh({ env: { DRSKILZ_NO_NETWORK_MODELS: "1" } });
  await refresh({ env: { DRSKILZ_TEST_HOME: "/tmp/x" } });
  assert.equal(state.fetches, 0);
  assert.deepEqual(state.reads, []);
  assert.ok(row(cat, "claude-opus-5-5"), "profiles are still listed");
  // Unless forced, the network is read at most once an hour.
  await refresh();
  const reads = state.reads.length;
  await refresh({ force: false, now: NOW + 60_000 });
  assert.equal(state.reads.length, reads);
  await refresh({ force: false, now: NOW + 2 * 3600_000 });
  assert.ok(state.reads.length > reads);
});

test("8. A corrupt or old cache file is ignored", async (t) => {
  const { cacheFile, refresh } = setup(t, { page: PAGE });
  fs.writeFileSync(cacheFile, "{not json");
  assert.ok(row(loadCatalog(profiles, cacheFile), "claude-opus-5-5"));
  fs.writeFileSync(cacheFile, JSON.stringify({ models: [{ id: "x" }] }));
  assert.equal(loadCatalog(profiles, cacheFile).models.length, profiles.length);
  const cat = await refresh();
  assert.equal(row(cat, "claude-opus-5-5").priceFrom, "vendor");
  // The saved catalog loads back with no network.
  const back = loadCatalog(profiles, cacheFile);
  assert.equal(row(back, "claude-opus-5-5").priceFrom, "vendor");
  assert.equal(row(back, "claude-opus-5-5").pricing.input, 3);
});

test("9. GPT prices come only from profiles, and a newer profile price beats an older page read", async (t) => {
  const { cacheFile, refresh } = setup(t, { lists: { openai: [{ id: "gpt-7" }, { id: "gpt-5" }], codex: [{ id: "gpt-6-sol" }] }, configured: { openai: true, codex: true }, page: PAGE });
  const cat = await refresh();
  // Profiled GPT models carry exactly their profile's price, note included; nothing else prices them.
  for (const id of ["gpt-5", "gpt-6-sol"]) {
    const r = row(cat, id);
    const p = profiles.find((x) => x.id === id);
    assert.ok(p, id);
    assert.equal(r.pricing.input, p.pricing.input, id);
    assert.equal(r.pricing.output, p.pricing.output, id);
    assert.equal(r.pricing.note, p.pricing.note, id + ": the profile's note is kept");
    assert.equal(r.priceFrom, "profile", id);
  }
  // A GPT model with no profile has no price, even though the page lists prices.
  assert.equal(row(cat, "gpt-7").pricing.input, null);
  assert.equal(row(cat, "gpt-7").pricing.output, null);
  assert.deepEqual(row(cat, "gpt-6-sol").offeredBy, ["codex"]);
  assert.deepEqual(row(cat, "gpt-5").offeredBy, ["openai"]);
  // An old page read (before the profile's 2026-11-03 check) loses to the profile; a newer one wins.
  // Pin the profiles' check date so refreshing the shipped profiles doesn't change what this tests.
  const pinned = profiles.map((p) => (p.provider === "anthropic" ? { ...p, pricing: { ...p.pricing, verified: "2026-11-03" } } : p));
  const cache = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  cache.prices["anthropic/claude-opus-5-5"] = { pricing: { input: 9, output: 99, verified: "2026-10-01" }, priceFrom: "vendor" };
  cache.prices["anthropic/claude-sonnet-5-5"] = { pricing: { input: 1, output: 9, verified: "2026-12-01" }, priceFrom: "vendor" };
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
  const offline = await refreshCatalog({ profiles: pinned, providers: { status: () => [], modelList: async () => [] }, cacheFile, fetcher: async () => { throw Error("offline"); }, env: {}, now: NOW, force: true });
  assert.equal(row(offline, "claude-opus-5-5").priceFrom, "profile");
  assert.equal(row(offline, "claude-opus-5-5").pricing.input, profiles.find((p) => p.id === "claude-opus-5-5").pricing.input);
  assert.equal(row(offline, "claude-sonnet-5-5").priceFrom, "earlier");
  assert.equal(row(offline, "claude-sonnet-5-5").pricing.input, 1);
});

test("10. Dated Claude ids fold into their base model", async (t) => {
  const { state, refresh } = setup(t, { lists: { anthropic: [{ id: "claude-opus-5-5", name: "Claude Opus 5.5" }, { id: "claude-opus-5-5-20261101", name: "Claude Opus 5.5" }] }, configured: { anthropic: true }, page: PAGE });
  let cat = await refresh();
  assert.deepEqual(cat.models.filter((m) => m.id.startsWith("claude-opus-5-5")).map((m) => m.id), ["claude-opus-5-5"]);
  state.lists.anthropic = [{ id: "claude-opus-5-5-20261101", name: "Claude Opus 5.5" }];
  cat = await refresh();
  assert.ok(!row(cat, "claude-opus-5-5-20261101"));
  const opus = row(cat, "claude-opus-5-5");
  assert.deepEqual(opus.offeredBy, ["anthropic"]);
  assert.equal(opus.pricing.input, 3);
  // A dated id with no profile for its base is its own row, priced by its base id.
  state.lists.anthropic = [{ id: "claude-opus-5-20260301" }];
  cat = await refresh();
  const dated = row(cat, "claude-opus-5-20260301");
  assert.equal(dated.profiled, false);
  assert.equal(dated.priceFrom, "built-in");
});

test("one row per id across sources, and lookups prefer the profiled row", async (t) => {
  const { refresh } = setup(t, { lists: { openai: [{ id: "gpt-7" }], codex: [{ id: "gpt-7" }], ollama: [{ id: "gpt-7" }] }, configured: { openai: true, codex: true } });
  const cat = await refresh();
  const gpt = cat.models.filter((m) => m.id === "gpt-7");
  assert.deepEqual(gpt.map((m) => m.provider).sort(), ["ollama", "openai"]);
  assert.deepEqual(row(cat, "gpt-7", "openai").offeredBy, ["openai", "codex"]);
  assert.ok(!cat.codexOnly.includes("gpt-7"));
  assert.equal(findModel(cat.models, "gpt-7").provider, "openai");
  assert.equal(findModel([{ id: "x", provider: "ollama", profiled: false }, { id: "x", provider: "openai" }], "x").provider, "openai");
  assert.equal(findModel(cat.models, "nope"), undefined);
});

test("Ollama that's turned off isn't asked for models or reported", async (t) => {
  const { state, refresh } = setup(t, { lists: { ollama: [{ id: "qwen3:8b" }] } });
  let cat = await refresh();
  assert.ok(row(cat, "qwen3:8b"));
  state.reads = [];
  state.off.ollama = true;
  cat = await refresh({ now: NOW + 1000 });
  assert.ok(!state.reads.some((r) => r[0] === "ollama"));
  assert.deepEqual(cat.problems, []);
  assert.ok(!row(cat, "qwen3:8b"), "its unprofiled models leave");
  const llama = row(cat, "llama3.2");
  assert.ok(llama, "profiled models stay");
  assert.ok(!llama.offeredBy?.includes("ollama"));
});

test("Anthropic set up but off: not asked, its list dropped, not failed; profiled rows stay", async (t) => {
  const { state, refresh } = setup(t, { lists: { anthropic: [{ id: "claude-opus-5" }, { id: "claude-opus-5-5" }] }, configured: { anthropic: true } });
  let cat = await refresh();
  assert.ok(row(cat, "claude-opus-5"));
  assert.ok(row(cat, "claude-opus-5-5").offeredBy.includes("anthropic"));
  state.reads = [];
  state.off.anthropic = true;
  state.lists.anthropic = Error("must not be read");
  cat = await refresh({ now: NOW + 1000 });
  assert.ok(!state.reads.some((r) => r[0] === "anthropic"));
  assert.deepEqual(cat.problems, []);
  assert.ok(!row(cat, "claude-opus-5"), "the unprofiled model leaves");
  const opus = row(cat, "claude-opus-5-5");
  assert.ok(opus, "the profiled model stays");
  assert.ok(!(opus.offeredBy ?? []).includes("anthropic"));
});

test("Codex off: its list and codexOnly are empty", async (t) => {
  const { state, refresh } = setup(t, { lists: { codex: [{ id: "gpt-6-luna" }, { id: "gpt-7" }] }, configured: { codex: true } });
  let cat = await refresh();
  assert.ok(cat.codexOnly.includes("gpt-7"));
  state.off.codex = true;
  cat = await refresh({ now: NOW + 1000 });
  assert.deepEqual(cat.codexOnly, []);
  assert.ok(!cat.models.some((m) => m.offeredBy?.includes("codex")));
  assert.ok(!row(cat, "gpt-7"));
});

test("priceCells splits a price into the In and Out cells of the models list", () => {
  const p = (input, output) => ({ pricing: { input, output, verified: TODAY } });
  assert.deepEqual(priceCells(p(3, 15)), { input: "$3", output: "$15" });
  assert.deepEqual(priceCells(p(0.25, 1.25)), { input: "$0.25", output: "$1.25" });
  assert.deepEqual(priceCells(p(0.004, 2)), { input: "$0.0040", output: "$2" });
  assert.deepEqual(priceCells(p(null, null)), { note: "Not verified" });
  assert.deepEqual(priceCells(p(3, null)), { note: "Not verified" });
  assert.deepEqual(priceCells(p(0, 0)), { note: "Free" });
});
