import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeCode, codex, codexUsage, transcript, subscriptionEnv, codexModels, codexModelList, spawnCli } from "../desktop/cli.ts";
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
// #56: the Tests page and the assistant chat send none of the new CliRun fields, and must get exactly today's arguments.
test("without the new fields, Claude Code and Codex get exactly today's arguments", async () => {
  const req = { provider: "anthropic", model: "claude-haiku-5-5", effort: "low", system: "S", messages: [{ role: "user", content: "x" }] };
  const seen = [];
  const claudeSpawn = async (cmd, args, opts) => (seen.push(args.map((a) => (a === args[args.indexOf("--system-prompt-file") + 1] ? "<sys>" : a))), { code: 0, out: claudeJson(), err: "" });
  await claudeCode("claude", req, {}, claudeSpawn);
  await claudeCode("claude", req, { cwd: "/skill", files: true }, claudeSpawn);
  await claudeCode("claude", req, { cwd: "/skill", files: true, scripts: true }, claudeSpawn);
  const base = ["-p", "--output-format", "json", "--model", "claude-haiku-5-5", "--system-prompt-file", "<sys>", "--no-session-persistence", "--safe-mode", "--strict-mcp-config", "--tools"];
  assert.deepEqual(seen[0], [...base, "", "--effort", "low"]);
  assert.deepEqual(seen[1], [...base, "Read,Glob,Grep", "--allowedTools", "Read,Glob,Grep", "--permission-mode", "dontAsk", "--max-turns", "12", "--effort", "low"]);
  assert.deepEqual(seen[2], [...base, "Read,Glob,Grep,Bash", "--allowedTools", "Read,Glob,Grep,Bash", "--permission-mode", "dontAsk", "--max-turns", "12", "--effort", "low"]);
  const codexSeen = [];
  const codexSpawn = async (cmd, args) => {
    codexSeen.push(args.map((a) => (a === args[args.indexOf("--output-last-message") + 1] ? "<last>" : a)));
    fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], "ok");
    return { code: 0, out: "", err: "" };
  };
  await codex("codex", { ...req, provider: "openai", model: "gpt-6-sol", effort: "max" }, { cwd: "/skill", files: true }, codexSpawn);
  await codex("codex", { ...req, provider: "openai", model: "gpt-6-sol", effort: "max" }, { cwd: "/skill", files: true, scripts: true }, codexSpawn);
  const cbase = ["exec", "--json", "--skip-git-repo-check", "--ephemeral", "--model", "gpt-6-sol", "--sandbox"];
  const ctail = ["--output-last-message", "<last>", "-c", "model_reasoning_effort=xhigh", "-"];
  assert.deepEqual(codexSeen[0], [...cbase, "read-only", ...ctail]);
  assert.deepEqual(codexSeen[1], [...cbase, "workspace-write", ...ctail]);
});
const J = (o) => JSON.stringify(o);
const streamLines = (result = {}) => [
  J({ type: "system", subtype: "init", model: "claude-haiku-5-5" }),
  J({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", name: "Read", input: { file_path: "SKILL.md" } }], usage: { input_tokens: 2, output_tokens: 4 } } }),
  J({ type: "assistant", message: { id: "m2", content: [{ type: "text", text: "Hello" }], usage: { input_tokens: 1, output_tokens: 1 } } }),
  claudeJson(result),
];
/** A fake spawner that feeds each line to onLine, as spawnCli does, and records the args. */
const streaming = (lines, seen = []) => async (cmd, args, opts) => {
  seen.push(args);
  for (const l of lines) opts.onLine?.(l, "out");
  return { code: 0, out: lines.join("\n") + "\n", err: "" };
};
test("with onEvent, Claude Code streams events and returns the same result", async () => {
  const req = { provider: "anthropic", model: "claude-haiku-5-5", messages: [{ role: "user", content: "x" }] };
  const plain = await claudeCode("claude", req, { cwd: "/skill", files: true }, async () => ({ code: 0, out: claudeJson(), err: "" }));
  const events = [];
  const seen = [];
  const r = await claudeCode("claude", req, { cwd: "/skill", files: true, onEvent: (e) => events.push(e) }, streaming(streamLines(), seen));
  assert.deepEqual({ ...r, ms: 0 }, { ...plain, ms: 0 });
  assert.deepEqual(seen[0].slice(0, 4), ["-p", "--output-format", "stream-json", "--verbose"]);
  assert.deepEqual(
    events.filter((e) => e.kind !== "usage").map((e) => e.text),
    ["Claude Code started (claude-haiku-5-5)", "Read SKILL.md", "Hello"],
  );
  assert.deepEqual(events.filter((e) => e.kind === "usage")[1].usage, { input: 3, output: 5, cacheRead: 0 });
  // No result line: today's error text.
  await assert.rejects(claudeCode("claude", req, { onEvent: () => {} }, async () => ({ code: 1, out: streamLines()[0], err: "Not logged in" })), /^Error: Claude Code: Not logged in$/);
});
test("live tools: Claude Code may edit and run Bash with acceptEdits; Codex gets workspace-write", async () => {
  const req = { provider: "anthropic", model: "m", messages: [{ role: "user", content: "x" }] };
  const seen = [];
  await claudeCode("claude", req, { cwd: "/skill", files: true, scripts: true, live: true, onEvent: () => {} }, streaming(streamLines(), seen));
  const a = seen[0];
  assert.equal(a[a.indexOf("--tools") + 1], "Read,Glob,Grep,Edit,Write,Bash");
  assert.equal(a[a.indexOf("--allowedTools") + 1], "Read,Glob,Grep,Bash");
  assert.equal(a[a.indexOf("--permission-mode") + 1], "acceptEdits");
  assert.equal(a[a.indexOf("--max-turns") + 1], "30");
  // A prompt (no files) still gets no tools, even with live set.
  await claudeCode("claude", req, { live: true }, streaming([claudeJson()], seen));
  assert.equal(seen[1][seen[1].indexOf("--tools") + 1], "");
  assert.ok(!seen[1].includes("--permission-mode"));
  let cargs;
  const codexSpawn = async (cmd, args) => {
    cargs = args;
    fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], "ok");
    return { code: 0, out: "", err: "" };
  };
  await codex("codex", { ...req, provider: "openai", model: "" }, { cwd: "/skill", files: true, live: true, images: ["/skill/attachments/a.png", "/skill/attachments/b.jpg"] }, codexSpawn);
  assert.equal(cargs[cargs.indexOf("--sandbox") + 1], "workspace-write");
  assert.deepEqual(cargs.slice(cargs.indexOf("--image"), cargs.indexOf("--image") + 4), ["--image", "/skill/attachments/a.png", "--image", "/skill/attachments/b.jpg"]);
  assert.equal(cargs.at(-1), "-");
  assert.ok(cargs[cargs.lastIndexOf("--image") + 2].startsWith("--"), "--image is followed by a flag");
});
test("tools Claude Code wasn't allowed to use become warnings", async () => {
  const req = { provider: "anthropic", model: "m", messages: [{ role: "user", content: "x" }] };
  const denied = { permission_denials: [{ tool_name: "Write", tool_input: { file_path: "out.txt" } }] };
  const events = [];
  const no = await claudeCode("claude", req, { cwd: "/s", files: true, onEvent: (e) => events.push(e) }, streaming(streamLines(denied)));
  assert.deepEqual(no.warnings, ['Claude Code wasn\'t allowed to use Write (Write out.txt). Choose "Allow live tools" to let it.']);
  assert.ok(events.some((e) => e.kind === "denied" && e.text === "Claude Code wasn't allowed to use Write (Write out.txt)"));
  const yes = await claudeCode("claude", req, { cwd: "/s", files: true, live: true, onEvent: () => {} }, streaming(streamLines(denied)));
  assert.deepEqual(yes.warnings, ["Claude Code wasn't allowed to use Write (Write out.txt). It's outside what Dr Skilz allows."]);
  // Without the Run page's onEvent, results stay as they were.
  const plain = await claudeCode("claude", req, { cwd: "/s", files: true }, async () => ({ code: 0, out: claudeJson(denied), err: "" }));
  assert.equal(plain.warnings, undefined);
});
test("running out of turns gives a plain message", async () => {
  const req = { provider: "anthropic", model: "m", messages: [{ role: "user", content: "x" }] };
  const out = claudeJson({ subtype: "error_max_turns", is_error: true, num_turns: 31, result: "" });
  await assert.rejects(claudeCode("claude", req, { cwd: "/s", files: true, live: true, onEvent: () => {} }, streaming([out])), /^Error: Claude Code stopped after 30 turns without finishing\.$/);
  // Without onEvent (the Tests page, the assistant), today's error text.
  await assert.rejects(claudeCode("claude", req, { cwd: "/s", files: true }, async () => ({ code: 1, out, err: "" })), /^Error: Claude Code: error_max_turns$/);
});
test("Codex lines become events", async () => {
  const lines = [J({ type: "item.completed", item: { type: "command_execution", command: "ls", exit_code: 0, status: "completed" } }), J({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } })];
  const events = [];
  const r = await codex("codex", { provider: "openai", model: "", messages: [{ role: "user", content: "x" }] }, { onEvent: (e) => events.push(e) }, async (cmd, args, opts) => {
    for (const l of lines) opts.onLine(l, "out");
    fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], "ok");
    return { code: 0, out: lines.join("\n"), err: "" };
  });
  assert.equal(r.text, "ok");
  assert.deepEqual(events.map((e) => e.kind), ["tool", "usage"]);
});

// spawnCli with real child processes.
const node = process.execPath;
const env = { ...process.env };
test("spawnCli reports whole lines as they arrive, keeping split characters intact", async () => {
  const script = [
    "const w = (b) => process.stdout.write(Buffer.from(b));",
    "w('one\\ntw'); setTimeout(() => { w([0x6f, 0xc3]); setTimeout(() => { w([0xa9, 0x0a]); w('last'); }, 30); }, 30);",
  ].join("");
  const lines = [];
  const r = await spawnCli(node, ["-e", script], { cwd: os.tmpdir(), input: "", env, timeout: 10_000, onLine: (l, s) => s === "out" && lines.push(l) });
  assert.deepEqual(lines, ["one", "twoé", "last"]);
  assert.equal(r.out, "one\ntwoé\nlast");
  assert.equal(r.code, 0);
});
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const gone = async (pid) => {
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50));
  return !alive(pid);
};
test("aborting spawnCli kills the process and rejects with AbortError after it closes", async () => {
  const ctl = new AbortController();
  let pid = 0;
  const started = Date.now();
  const run = spawnCli(node, ["-e", "console.log(process.pid); setInterval(() => {}, 1000)"], {
    cwd: os.tmpdir(),
    input: "",
    env,
    timeout: 30_000,
    signal: ctl.signal,
    onLine: (l) => {
      pid = Number(l);
      ctl.abort();
    },
  });
  await assert.rejects(run, (e) => e.name === "AbortError" && e.message === "Stopped.");
  assert.ok(pid > 0);
  assert.ok(await gone(pid), "the process is gone");
  assert.ok(Date.now() - started < 5000);
  // Already aborted: rejects without starting anything.
  await assert.rejects(spawnCli(node, ["-e", ""], { cwd: os.tmpdir(), input: "", env, timeout: 1000, signal: AbortSignal.abort() }), { name: "AbortError" });
});
test("aborting a .cmd shim also ends the process it started", { skip: process.platform !== "win32" }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-shim-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const inner = path.join(dir, "inner.js");
  fs.writeFileSync(inner, "console.log(process.pid); setInterval(() => {}, 1000);");
  const shim = path.join(dir, "tool.cmd");
  fs.writeFileSync(shim, `@"${node}" "${inner}" %*\r\n`);
  const ctl = new AbortController();
  let pid = 0;
  const run = spawnCli(shim, [], { cwd: dir, input: "", env, timeout: 30_000, signal: ctl.signal, onLine: (l) => ((pid = Number(l)), ctl.abort()) });
  await assert.rejects(run, { name: "AbortError" });
  assert.ok(pid > 0);
  assert.ok(await gone(pid), "the shim's node process is gone");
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
