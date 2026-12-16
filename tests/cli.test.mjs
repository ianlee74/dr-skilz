import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeCode, codex, codexUsage, transcript, subscriptionEnv, codexModels, codexModelList } from "../desktop/cli.ts";
import { Providers } from "../desktop/providers.ts";

const vault = { available: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() };
const claudeJson = (over = {}) =>
  JSON.stringify({
    type: "result", subtype: "success", is_error: false, result: "Hello", stop_reason: "end_turn", num_turns: 1,
    usage: { input_tokens: 2, cache_creation_input_tokens: 3000, cache_read_input_tokens: 500, output_tokens: 4 },
    modelUsage: { "claude-haiku-5-5": {} }, ...over,
  });

test("conversations become one prompt", () => {
  assert.equal(transcript([{ role: "user", content: "hi" }]), "hi");
  assert.match(transcript([{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }]), /User: a\n\nAssistant: b[\s\S]*latest message:\n\nc$/);
});
test("API keys are removed so the subscription is used", () => {
  const env = subscriptionEnv({ PATH: "x", ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "k" });
  assert.deepEqual(env, { PATH: "x" });
});
test("claude -p gets the system prompt from a file and the prompt on stdin", async () => {
  let seen;
  const spawner = async (cmd, args, opts) => {
    seen = { cmd, args, opts, system: fs.readFileSync(args[args.indexOf("--system-prompt-file") + 1], "utf8") };
    return { code: 0, out: claudeJson(), err: "" };
  };
  const r = await claudeCode("claude", { provider: "anthropic", model: "claude-haiku-5-5", effort: "low", system: "Be brief.", messages: [{ role: "user", content: "hi" }] }, {}, spawner);
  assert.equal(r.text, "Hello");
  assert.deepEqual(r.usage, { input: 3002, output: 4, cacheRead: 500 });
  assert.equal(seen.system, "Be brief.");
  assert.equal(seen.opts.input, "hi");
  assert.deepEqual(seen.args.slice(seen.args.indexOf("--tools"), seen.args.indexOf("--tools") + 2), ["--tools", ""]);
  assert.ok(seen.args.includes("--effort") && seen.args.includes("--safe-mode"));
  assert.ok(!("ANTHROPIC_API_KEY" in seen.opts.env));
});
test("claude -p can read files, and run commands only when scripts are allowed", async () => {
  const calls = [];
  const spawner = async (cmd, args, opts) => (calls.push({ args, cwd: opts.cwd }), { code: 0, out: claudeJson({ num_turns: 3 }), err: "" });
  const req = { provider: "anthropic", model: "m", messages: [{ role: "user", content: "x" }] };
  const r = await claudeCode("claude", req, { cwd: "/skill", files: true }, spawner);
  await claudeCode("claude", req, { cwd: "/skill", files: true, scripts: true }, spawner);
  assert.equal(calls[0].cwd, "/skill");
  assert.equal(calls[0].args[calls[0].args.indexOf("--tools") + 1], "Read,Glob,Grep");
  assert.equal(calls[1].args[calls[1].args.indexOf("--tools") + 1], "Read,Glob,Grep,Bash");
  assert.deepEqual(r.tools, ["2 tool turns"]);
});
test("Claude Code errors are reported", async () => {
  const req = { provider: "anthropic", model: "m", messages: [{ role: "user", content: "x" }] };
  await assert.rejects(claudeCode("claude", req, {}, async () => ({ code: 1, out: claudeJson({ is_error: true, result: "Not logged in" }), err: "" })), /Not logged in/);
  await assert.rejects(claudeCode("claude", req, {}, async () => ({ code: 1, out: "", err: "boom" })), /Claude Code: boom/);
});
test("codex exec reads the last message and its token counts", async () => {
  const events = [
    '{"type":"thread.started"}',
    '{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}',
    '{"type":"turn.completed","usage":{"input_tokens":17166,"cached_input_tokens":8320,"output_tokens":5}}',
  ].join("\n");
  let seen;
  const spawner = async (cmd, args, opts) => {
    seen = { args, opts };
    fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], "ok\n");
    return { code: 0, out: events, err: "" };
  };
  const r = await codex("codex", { provider: "openai", model: "", effort: "high", system: "Rules", messages: [{ role: "user", content: "hi" }] }, {}, spawner);
  assert.equal(r.text, "ok");
  assert.deepEqual(r.usage, { input: 8846, output: 5, cacheRead: 8320 });
  assert.ok(!seen.args.includes("--model"));
  assert.ok(seen.args.includes("model_reasoning_effort=high"));
  assert.equal(seen.args[seen.args.indexOf("--sandbox") + 1], "read-only");
  assert.match(seen.opts.input, /<instructions>\nRules\n<\/instructions>\n\nhi/);
  assert.equal(codexUsage('{"type":"turn.failed","error":{"message":"usage limit"}}').error, "usage limit");
});
test("requests go to a subscription when there's no key or it's preferred", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-route-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  t.after(() => saved !== undefined && (process.env.ANTHROPIC_API_KEY = saved));
  let installed = true;
  const ran = [];
  const cli = {
    find: (n) => (installed && n === "claude" ? "/bin/claude" : null),
    spawn: async (cmd, args) => (ran.push(cmd), { code: 0, out: claudeJson(), err: "" }),
  };
  const p = new Providers(path.join(dir, "p.json"), vault, fetch, cli);
  assert.equal(p.route("anthropic"), "claude-code");
  assert.equal(p.route("openai"), "openai");
  const r = await p.chat({ provider: "anthropic", model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.text, "Hello");
  assert.deepEqual(ran, ["/bin/claude"]);
  p.setKey("anthropic", "sk-ant-test");
  assert.equal(p.route("anthropic"), "anthropic");
  p.setPrefer("anthropic", true);
  assert.equal(p.route("anthropic"), "claude-code");
  const sub = p.status().find((x) => x.id === "claude-code");
  assert.equal(sub.configured, true);
  assert.equal(sub.preferred, true);
  assert.equal(sub.serves, "anthropic");
  installed = false;
  assert.equal(p.route("anthropic"), "anthropic");
  assert.equal(p.status().find((x) => x.id === "codex").configured, false);
});
test("Codex's model cache: hidden models are skipped and the rest sorted by priority", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-codexhome-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, ".codex"));
  const write = (j) => fs.writeFileSync(path.join(home, ".codex", "models_cache.json"), typeof j === "string" ? j : JSON.stringify(j));
  write({ models: [{ slug: "gpt-6-sol", priority: 2, display_name: "GPT-6-Sol" }, { slug: "gpt-6-luna", priority: 1 }, { slug: "secret", visibility: "hide", priority: 0 }] });
  assert.deepEqual(codexModels(home), ["gpt-6-luna", "gpt-6-sol"]);
  assert.deepEqual(codexModelList(home)[1], { id: "gpt-6-sol", name: "GPT-6-Sol" });
  // An older file without these fields keeps its order and contents.
  write([{ slug: "b" }, { id: "a" }, { slug: "c" }]);
  assert.deepEqual(codexModels(home), ["b", "a", "c"]);
  write("not json{");
  assert.deepEqual(codexModels(home), []);
});
