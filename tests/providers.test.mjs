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
test("subscriptions say how to set them up when the tool isn't installed", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-sub-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = new Providers(path.join(dir, "p.json"), { available: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() }, fetch, { find: () => null, spawn: async () => ({ code: 0, out: "", err: "" }) });
  for (const id of ["claude-code", "codex"]) {
    const s = p.status().find((x) => x.id === id);
    assert.equal(s.configured, false);
    assert.ok(!s.gated);
    assert.match(s.note, /Install/);
    await assert.rejects(p.chat({ provider: id, model: "x", messages: [{ role: "user", content: "hi" }] }), /Install/);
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
test("a model only Codex offers runs through Codex even with an OpenAI key", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-subonly-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let installed = true;
  const cli = { find: (n) => (installed && n === "codex" ? "/bin/codex" : null), spawn: async () => ({ code: 0, out: "", err: "" }) };
  const p = new Providers(path.join(dir, "p.json"), vault, fetch, cli);
  p.setKey("openai", "sk-test");
  p.setSubscriptionOnly({ codex: ["gpt-6-luna"], "claude-code": [] });
  assert.equal(p.route("openai", "gpt-6-luna"), "codex");
  assert.equal(p.route("openai", "gpt-5"), "openai");
  assert.equal(p.route("openai"), "openai");
  installed = false;
  assert.equal(p.route("openai", "gpt-6-luna"), "openai");
});
test("Test connection counts only OpenAI's chat models", async (t) => {
  const fetcher = async (url) => {
    assert.match(url, /\/v1\/models$/);
    return new Response(JSON.stringify({ data: [{ id: "gpt-5", created: 1 }, { id: "gpt-7", created: 2 }, { id: "whisper-1", created: 3 }, { id: "text-embedding-3-small", created: 4 }] }));
  };
  const { p } = setup(t, vault, fetcher);
  p.setKey("openai", "sk-test");
  assert.deepEqual(await p.models("openai"), ["gpt-7", "gpt-5"]);
});
test("OpenAI responses are parsed", () => {
  const r = parseOpenAI({ model: "gpt-5", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3 } });
  assert.deepEqual(r, { text: "ok", model: "gpt-5", stop: "stop", usage: { input: 10, output: 3, cacheRead: 0 } });
  assert.equal(parseOllama({}).text, "");
});
test("the tool loop keeps its tools and stops with an error after the turn limit", async () => {
  const { Providers } = await import("../desktop/providers.ts");
  const bodies = [];
  const fetcher = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({
        id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "t" + bodies.length, name: "read_file", input: { path: "SKILL.md" } }],
        usage: { input_tokens: 5, output_tokens: 5 },
      }),
      { headers: { "content-type": "application/json" } },
    );
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-agent-"));
  const vault = { available: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() };
  const p = new Providers(path.join(dir, "p.json"), vault, fetcher);
  p.setKey("anthropic", "sk-ant-test");
  const tools = [{ name: "read_file", description: "Read", input_schema: { type: "object", properties: {} } }];
  await assert.rejects(
    p.agent({ provider: "anthropic", model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }] }, tools, async () => "text", 3),
    /still using tools after 3 turns/,
  );
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every((b) => b.tools?.length === 1));
  fs.rmSync(dir, { recursive: true, force: true });
});
test("the tool loop records each call: input, capped output, mocked and errors", async (t) => {
  const bodies = [];
  const uses = [
    { name: "read_file", input: { path: "SKILL.md" } },
    { name: "web_fetch", input: { url: "https://status.example.com" } },
    { name: "web_fetch", input: { url: "https://nowhere.example.com" } },
  ];
  const fetcher = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    const u = uses[bodies.length - 1];
    const msg = u
      ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t" + bodies.length, ...u }] }
      : { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] };
    return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", usage: { input_tokens: 5, output_tokens: 5 }, ...msg }), {
      headers: { "content-type": "application/json" },
    });
  };
  // Any request besides the stubbed SDK fetcher fails the test.
  const real = globalThis.fetch;
  let stray = 0;
  globalThis.fetch = async () => {
    stray++;
    throw Error("no network in this test");
  };
  t.after(() => (globalThis.fetch = real));
  const { p } = setup(t, vault, fetcher);
  p.setKey("anthropic", "sk-ant-test");
  const long = "x".repeat(3000);
  const tools = [{ name: "read_file", description: "Read", input_schema: { type: "object", properties: {} } }];
  const r = await p.agent({ provider: "anthropic", model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }] }, tools, async (name, input) => {
    if (name === "read_file") return long;
    if (input.url.includes("status")) return { output: "All systems normal.", mocked: true };
    throw Error("No mock for web_fetch matches …");
  });
  assert.equal(r.text, "done");
  assert.equal(stray, 0);
  assert.deepEqual(r.tools, [
    { name: "read_file", input: { path: "SKILL.md" }, output: "x".repeat(2000), mocked: false },
    { name: "web_fetch", input: { url: "https://status.example.com" }, output: "All systems normal.", mocked: true },
    { name: "web_fetch", input: { url: "https://nowhere.example.com" }, output: "No mock for web_fetch matches …", error: true, mocked: false },
  ]);
  // The model still gets the whole output, and errors as tool errors.
  assert.equal(bodies[1].messages.at(-1).content[0].content, long);
  assert.equal(bodies[3].messages.at(-1).content[0].is_error, true);
});
