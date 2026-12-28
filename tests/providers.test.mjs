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
// --- Turning providers off (#45) ---
const ALL = ["anthropic", "openai", "ollama", "claude-code", "codex"];
const msg = [{ role: "user", content: "hi" }];
/** A fetcher and spawner that fail the test if called. */
function spies() {
  const calls = { fetch: 0, spawn: 0 };
  const fetcher = async () => {
    calls.fetch++;
    throw Error("fetch must not be called");
  };
  const spawn = async () => {
    calls.spawn++;
    throw Error("spawn must not be called");
  };
  return { calls, fetcher, spawn };
}
function offSetup(t, { find = (n) => "/bin/" + n, fetcher, spawn } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-off-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "providers.json");
  const s = spies();
  const p = new Providers(file, vault, fetcher ?? s.fetcher, { find, spawn: spawn ?? s.spawn });
  return { file, p, calls: s.calls };
}
/** Clears the API key variables for one test and restores them after. */
function withEnv(t, vars) {
  const saved = {};
  for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) {
    saved[k] = process.env[k];
    if (k in vars) process.env[k] = vars[k];
    else delete process.env[k];
  }
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}
test("every provider is on by default, with a fresh store or a file without `disabled`", (t) => {
  const { file, p } = offSetup(t);
  assert.deepEqual(p.status({}).map((s) => [s.id, s.enabled]), ALL.map((id) => [id, true]));
  fs.writeFileSync(file, JSON.stringify({ keys: {}, ollamaUrl: "http://127.0.0.1:1234" }));
  assert.ok(p.status({}).every((s) => s.enabled === true));
  for (const id of ALL) assert.equal(p.enabled(id), true);
});
test("setEnabled stores `disabled`, other setters keep it, and turning back on keeps key, URL and prefer", (t) => {
  const { file, p } = offSetup(t);
  p.setKey("anthropic", "sk-ant-9876");
  p.setOllama("http://127.0.0.1:5555");
  p.setPrefer("openai", true);
  p.setEnabled("openai", false);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).disabled, ["openai"]);
  p.setEnabled("openai", false);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).disabled, ["openai"], "no duplicates");
  p.setKey("openai", "sk-oa-1111");
  p.setOllama("http://127.0.0.1:6666");
  p.setPrefer("anthropic", true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).disabled, ["openai"]);
  for (const id of ["anthropic", "ollama", "claude-code", "codex"]) {
    p.setEnabled(id, false);
    const s = p.status({}).find((x) => x.id === id);
    assert.equal(s.enabled, false);
  }
  const off = p.status({});
  assert.equal(off.find((s) => s.id === "anthropic").keyHint, "…9876", "hint still reported while off");
  assert.equal(off.find((s) => s.id === "anthropic").configured, true);
  for (const id of ALL) p.setEnabled(id, true);
  const st = p.status({});
  assert.ok(st.every((s) => s.enabled));
  assert.equal(st.find((s) => s.id === "anthropic").keyHint, "…9876");
  assert.equal(st.find((s) => s.id === "openai").keyHint, "…1111");
  assert.equal(st.find((s) => s.id === "ollama").url, "http://127.0.0.1:6666");
  assert.equal(st.find((s) => s.id === "codex").preferred, true);
  assert.equal(st.find((s) => s.id === "claude-code").preferred, true);
  assert.throws(() => p.setEnabled("nope", false), /Unknown provider nope\./);
});
test("a corrupt `disabled` value is ignored", (t) => {
  const { file, p } = offSetup(t);
  fs.writeFileSync(file, JSON.stringify({ keys: {}, disabled: "openai" }));
  assert.ok(p.status({}).every((s) => s.enabled));
  fs.writeFileSync(file, JSON.stringify({ keys: {}, disabled: ["bogus", 3, "codex"] }));
  assert.deepEqual(p.status({}).filter((s) => !s.enabled).map((s) => s.id), ["codex"]);
  p.setPrefer("openai", true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).disabled, ["codex"], "unknown ids are dropped on save");
});
test("chat, models and countTokens on a provider that's off reject without fetching or spawning", async (t) => {
  withEnv(t, {});
  const { p, calls } = offSetup(t, { find: () => null });
  p.setKey("anthropic", "sk-ant-1");
  p.setKey("openai", "sk-oa-1");
  for (const id of ALL) p.setEnabled(id, false);
  await assert.rejects(p.chat({ provider: "anthropic", model: "claude-haiku-5-5", messages: msg }), /Anthropic API is turned off\. Turn it on in Settings → AI providers\./);
  await assert.rejects(p.chat({ provider: "openai", model: "gpt-5", messages: msg }), /OpenAI API is turned off/);
  await assert.rejects(p.chat({ provider: "ollama", model: "llama3.2", messages: msg }), /Ollama \(on this computer\) is turned off/);
  for (const id of ALL) await assert.rejects(p.models(id), /is turned off/);
  await assert.rejects(p.countTokens("claude-haiku-5-5", "x"), /is turned off/);
  await assert.rejects(p.agent({ provider: "anthropic", model: "claude-haiku-5-5", messages: msg }, [], async () => ""), /Anthropic API is turned off/);
  assert.deepEqual(calls, { fetch: 0, spawn: 0 });
});
test("an API key from the environment is ignored while its provider is off", async (t) => {
  withEnv(t, { OPENAI_API_KEY: "sk-env-1", ANTHROPIC_API_KEY: "sk-ant-env" });
  const { p, calls } = offSetup(t, { find: () => null });
  p.setEnabled("openai", false);
  p.setEnabled("anthropic", false);
  await assert.rejects(p.chat({ provider: "openai", model: "gpt-5", messages: msg }), /OpenAI API is turned off/);
  await assert.rejects(p.chat({ provider: "anthropic", model: "claude-haiku-5-5", messages: msg }), /Anthropic API is turned off/);
  assert.equal(calls.fetch, 0);
  // Its card still says where the key comes from, for when it's turned back on.
  assert.match(p.status().find((s) => s.id === "openai").note, /OPENAI_API_KEY/);
});
for (const [api, sub, apiName, model] of [
  ["openai", "codex", "OpenAI API", "gpt-7"],
  ["anthropic", "claude-code", "Anthropic API", "claude-only-1"],
]) {
  test(`routing skips what's off: ${api} / ${sub}`, async (t) => {
    withEnv(t, {});
    const { p, calls } = offSetup(t);
    p.setSubscriptionOnly({ codex: api === "openai" ? [model] : [], "claude-code": api === "anthropic" ? [model] : [] });
    // Subscription off: never chosen, even with no key, prefer set or a subscription-only model.
    p.setEnabled(sub, false);
    assert.equal(p.route(api), api, "no key");
    p.setPrefer(api, true);
    assert.equal(p.route(api), api, "prefer set");
    assert.equal(p.route(api, model), api, "subscription-only model");
    await assert.rejects(p.viaCli(sub, { provider: sub, model: "x", messages: msg }), /is turned off/);
    // API off, subscription on: the subscription, even with a key.
    p.setPrefer(api, false);
    p.setKey(api, "sk-1");
    p.setEnabled(sub, true);
    p.setEnabled(api, false);
    assert.equal(p.route(api), sub);
    assert.equal(p.route(api, "anything"), sub);
    // Both off: the API, and the request names it.
    p.setEnabled(sub, false);
    assert.equal(p.route(api), api);
    await assert.rejects(p.chat({ provider: api, model: "m", messages: msg }), new RegExp(`^Error: ${apiName} is turned off`));
    assert.deepEqual(calls, { fetch: 0, spawn: 0 });
  });
}
test("viaCli on Codex that's off rejects without spawning", async (t) => {
  const { p, calls } = offSetup(t);
  p.setEnabled("codex", false);
  await assert.rejects(p.viaCli("codex", { provider: "codex", model: "gpt-7", messages: msg }), /ChatGPT subscription \(Codex\) is turned off/);
  assert.equal(calls.spawn, 0);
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
// #56: images on each API route.
test("chat with images builds Anthropic image blocks, OpenAI image_url parts and Ollama images", async (t) => {
  const bodies = {};
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    if (url.includes("anthropic")) {
      bodies.anthropic = body;
      return anthropicReply({ stop_reason: "end_turn", content: [{ type: "text", text: "a cat" }] });
    }
    if (url.includes("openai")) {
      bodies.openai = body;
      return new Response(JSON.stringify({ model: "gpt-5", choices: [{ message: { content: "a cat" }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2 } }));
    }
    bodies.ollama = body;
    return new Response(JSON.stringify({ model: "llava", message: { content: "a cat" }, done_reason: "stop" }));
  };
  const { p } = setup(t, vault, fetcher);
  p.setKey("anthropic", "sk-ant-test");
  p.setKey("openai", "sk-test");
  const messages = [{ role: "user", content: "What is this?", images: [{ mime: "image/png", data: "iVBORw0KGgo=" }] }];
  await p.chat({ provider: "anthropic", model: "claude-haiku-5-5", messages });
  assert.deepEqual(bodies.anthropic.messages, [
    { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } }, { type: "text", text: "What is this?" }] },
  ]);
  await p.chat({ provider: "openai", model: "gpt-5", system: "S", messages });
  assert.deepEqual(bodies.openai.messages, [
    { role: "system", content: "S" },
    { role: "user", content: [{ type: "text", text: "What is this?" }, { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } }] },
  ]);
  await p.chat({ provider: "ollama", model: "llava", messages });
  assert.deepEqual(bodies.ollama.messages, [{ role: "user", content: "What is this?", images: ["iVBORw0KGgo="] }]);
  // Without images the messages are as before.
  await p.chat({ provider: "openai", model: "gpt-5", messages: [{ role: "user", content: "hi" }] });
  assert.deepEqual(bodies.openai.messages, [{ role: "user", content: "hi" }]);
});
test("a model that rejects images says so", async (t) => {
  const fetcher = async () => new Response(JSON.stringify({ error: { message: "image input is not supported" } }), { status: 400 });
  const { p } = setup(t, vault, fetcher);
  p.setKey("openai", "sk-test");
  await assert.rejects(
    p.chat({ provider: "openai", model: "gpt-text", messages: [{ role: "user", content: "x", images: [{ mime: "image/png", data: "AA==" }] }] }),
    { message: "This model may not accept images: image input is not supported" },
  );
  await assert.rejects(p.chat({ provider: "openai", model: "gpt-text", messages: [{ role: "user", content: "x" }] }), { message: "image input is not supported" });
});
// #56: Stop and the live log.
const anthropicReply = (msg) =>
  new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", usage: { input_tokens: 5, output_tokens: 3 }, ...msg }), {
    headers: { "content-type": "application/json" },
  });
test("the tool loop sends status, usage, tool and tool-error events in order", async (t) => {
  let n = 0;
  const fetcher = async () =>
    anthropicReply(
      ++n === 1
        ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: "a", name: "read_file", input: { path: "SKILL.md" } }, { type: "tool_use", id: "b", name: "web_fetch", input: { url: "https://x.test" } }] }
        : { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] },
    );
  const { p } = setup(t, vault, fetcher);
  p.setKey("anthropic", "sk-ant-test");
  const events = [];
  const tools = [{ name: "read_file", description: "Read", input_schema: { type: "object", properties: {} } }];
  await p.agent({ provider: "anthropic", model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }] }, tools, async (name) => {
    if (name === "read_file") return { output: "x", mocked: true };
    throw Error("offline");
  }, 8, { onEvent: (e) => events.push(e) });
  assert.deepEqual(
    events.map((e) => [e.kind, e.text]),
    [
      ["status", "Turn 1"],
      ["usage", ""],
      ["tool", "read_file SKILL.md (mocked)"],
      ["tool-error", "web_fetch https://x.test: offline"],
      ["status", "Turn 2"],
      ["usage", ""],
    ],
  );
  assert.deepEqual(events.at(-1).usage, { input: 10, output: 6, cacheRead: 0 });
});
test("Stop during a tool call ends the loop before the next turn", async (t) => {
  let requests = 0;
  const fetcher = async () => (requests++, anthropicReply({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "a", name: "run_script", input: { path: "s.py" } }, { type: "tool_use", id: "b", name: "run_script", input: { path: "t.py" } }] }));
  const { p } = setup(t, vault, fetcher);
  p.setKey("anthropic", "sk-ant-test");
  const ctl = new AbortController();
  let ran = 0;
  await assert.rejects(
    p.agent({ provider: "anthropic", model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }] }, [], async () => {
      ran++;
      ctl.abort();
      return "[stopped]";
    }, 8, { signal: ctl.signal }),
    (e) => e.name === "AbortError" && e.message === "Stopped.",
  );
  assert.equal(requests, 1);
  assert.equal(ran, 1, "the second tool call never starts");
});
test("an aborted API request rejects with AbortError", async (t) => {
  const fetcher = (url, init) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(Error("This operation was aborted"), { name: "AbortError" }))));
  const { p } = setup(t, vault, fetcher);
  p.setKey("anthropic", "sk-ant-test");
  const ctl = new AbortController();
  const run = p.chat({ provider: "anthropic", model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }] }, { signal: ctl.signal });
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(run, { name: "AbortError", message: "Stopped." });
});
test("json() stopped by the signal rejects with AbortError, not a network error", async (t) => {
  const fetcher = (url, init) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(Error("This operation was aborted"), { name: "AbortError" }))));
  const { p } = setup(t, vault, fetcher);
  const ctl = new AbortController();
  const events = [];
  const run = p.chat({ provider: "ollama", model: "llama3.2", messages: [{ role: "user", content: "hi" }] }, { signal: ctl.signal, onEvent: (e) => events.push(e) });
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(run, { name: "AbortError", message: "Stopped." });
  assert.deepEqual(events.map((e) => e.text), ["Waiting for Ollama…"]);
  // The time limit still gives the old message.
  const slow = setup(t, vault, (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Error("timeout")))));
  await assert.rejects(slow.p.modelList("ollama", 20), /Can't reach Ollama/);
});
