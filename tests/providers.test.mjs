import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { Providers, parseOpenAI, parseOllama, DEFAULT_OLLAMA } from "../desktop/providers.ts";
const vault = {
  available: () => true,
  encrypt: (s) => Buffer.from("enc:" + s),
  decrypt: (b) => b.toString().replace(/^enc:/, ""),
};
function setup(t, v = vault, fetcher) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-prov-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { file: path.join(dir, "providers.json"), p: new Providers(path.join(dir, "providers.json"), v, fetcher) };
}
test("keys are stored encrypted and only a hint is shown", (t) => {
  const { file, p } = setup(t);
  p.setKey("anthropic", "  sk-ant-secret1234 ");
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /sk-ant-secret/);
  assert.equal(p.key("anthropic"), "sk-ant-secret1234");
  const a = p.status({}).find((s) => s.id === "anthropic");
  assert.equal(a.configured, true);
  assert.equal(a.keyHint, "…1234");
  assert.doesNotMatch(JSON.stringify(p.status({})), /secret/);
  p.setKey("anthropic", null);
  assert.equal(p.key("anthropic"), undefined);
  assert.throws(() => p.setKey("ollama", "x"));
});
test("without secure storage a key is refused, and the environment still works", (t) => {
  const { p } = setup(t, { ...vault, available: () => false });
  assert.throws(() => p.setKey("openai", "sk-1"), /environment variable/);
  const o = p.status({ OPENAI_API_KEY: "x" }).find((s) => s.id === "openai");
  assert.equal(o.configured, true);
  assert.match(o.note, /OPENAI_API_KEY/);
});
test("subscriptions stay gated", async (t) => {
  const { p } = setup(t);
  for (const id of ["claude-code", "codex"]) {
    assert.ok(p.status({}).find((s) => s.id === id).gated);
    await assert.rejects(p.chat({ provider: id, model: "x", messages: [] }), /vendor/);
  }
});
test("Ollama address is validated and used", async (t) => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push([url, init && JSON.parse(init.body ?? "null")]);
    if (url.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "llama3.2" }] }));
    return new Response(JSON.stringify({ model: "llama3.2", message: { content: "hi" }, prompt_eval_count: 5, eval_count: 2, done_reason: "stop" }));
  };
  const { p } = setup(t, vault, fetcher);
  assert.equal(p.ollamaUrl(), DEFAULT_OLLAMA);
  assert.throws(() => p.setOllama("file:///etc"));
  p.setOllama("http://127.0.0.1:9999/some/path");
  assert.equal(p.ollamaUrl(), "http://127.0.0.1:9999");
  assert.deepEqual(await p.models("ollama"), ["llama3.2"]);
  const r = await p.chat({ provider: "ollama", model: "llama3.2", system: "be brief", messages: [{ role: "user", content: "yo" }] });
  assert.equal(r.text, "hi");
  assert.deepEqual(r.usage, { input: 5, output: 2 });
  assert.equal(calls[1][1].messages[0].role, "system");
  const down = setup(t, vault, async () => {
    throw new TypeError("fetch failed");
  }).p;
  await assert.rejects(down.models("ollama"), /Is it running/);
});
test("OpenAI responses are parsed", () => {
  const r = parseOpenAI({ model: "gpt-5", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3 } });
  assert.deepEqual(r, { text: "ok", model: "gpt-5", stop: "stop", usage: { input: 10, output: 3, cacheRead: 0 } });
  assert.equal(parseOllama({}).text, "");
});
