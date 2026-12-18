import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { workspaceCopy, inside, cleanEnv, runScript, skillSystem } from "../desktop/runner.ts";
function skill(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-skill-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.mkdirSync(path.join(root, ".git"));
  fs.writeFileSync(path.join(root, "SKILL.md"), "on disk");
  fs.writeFileSync(path.join(root, "scripts", "hi.js"), "process.stdin.on('data',d=>console.log('got '+d+' '+process.argv[2]+' '+(process.env.ANTHROPIC_API_KEY?'key':'nokey')))");
  fs.writeFileSync(path.join(root, "scripts", "slow.js"), "setTimeout(()=>{}, 60000)");
  return root;
}
test("each run gets a fresh copy with the current edits, without Git", (t) => {
  const root = skill(t);
  const dir = workspaceCopy(root, { "SKILL.md": "edited", "references/new.md": "x" });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8"), "edited");
  assert.equal(fs.readFileSync(path.join(root, "SKILL.md"), "utf8"), "on disk");
  assert.ok(fs.existsSync(path.join(dir, "references", "new.md")));
  assert.ok(!fs.existsSync(path.join(dir, ".git")));
  assert.throws(() => inside(dir, "../escape.txt"), /outside/);
  assert.throws(() => workspaceCopy(root, { "../../evil": "x" }), /outside/);
});
test("scripts run with a clean environment, arguments, stdin and a timeout", async (t) => {
  const root = skill(t);
  const env = cleanEnv({ PATH: "/bin", ANTHROPIC_API_KEY: "sk", OPENAI_API_KEY: "sk" });
  assert.deepEqual(Object.keys(env), ["PATH"]);
  process.env.ANTHROPIC_API_KEY ??= "set-for-test";
  const out = await runScript(root, "scripts/hi.js", ["arg"], "input");
  assert.match(out, /\[exit code 0\]\ngot input arg nokey/);
  assert.match(await runScript(root, "scripts/slow.js", [], "", 300), /stopped after 0\.3s/);
  await assert.rejects(runScript(root, "scripts/missing.js"), /doesn't exist/);
  await assert.rejects(runScript(root, "SKILL.md"), /doesn't know how to run/);
});
test("the skill system prompt lists the other files", () => {
  const s = skillSystem({ "SKILL.md": "Do X", "scripts/a.py": "", "evals/cases.yaml": "" }, true);
  assert.match(s, /<skill>\nDo X\n<\/skill>/);
  assert.match(s, /scripts\/a\.py\. Use read_file/);
  assert.doesNotMatch(s, /evals/);
});
test("the skill system prompt names only the tools offered", () => {
  const files = { "SKILL.md": "Do X", "scripts/a.py": "" };
  const s = skillSystem(files, ["read_file", "web_fetch"]);
  assert.match(s, /Use read_file to open one\./);
  assert.doesNotMatch(s, /run_script/);
  assert.match(s, /You can also use these tools: web_fetch\./);
  const all = skillSystem(files, ["read_file", "run_script", "web_fetch", "lookup_order"]);
  assert.match(all, /run_script to run a script/);
  assert.match(all, /web_fetch, lookup_order\./);
  assert.doesNotMatch(skillSystem(files, []), /read_file|run_script|tools/);
});

// runCase with a fake provider that plays back scripted tool uses through the real handler.
const { runCase } = await import("../desktop/runner.ts");
const { webFetch, toolsFor } = await import("../desktop/tools.ts");
function fake({ route = "anthropic", uses = [] } = {}) {
  const log = { chat: [], cli: [], agent: [] };
  const done = (model, extra = {}) => ({ text: "done", model, usage: { input: 1, output: 1 }, ms: 1, stop: "end_turn", ...extra });
  return {
    log,
    route: () => route,
    chat: async (req) => (log.chat.push(req), done(req.model)),
    viaCli: async (via, req, run) => (log.cli.push([via, req, run]), done(req.model)),
    agent: async (req, tools, run) => {
      log.agent.push({ req, tools });
      const calls = [];
      for (const u of uses) {
        try {
          const r = await run(u.name, u.input);
          calls.push({ name: u.name, input: u.input, output: typeof r === "string" ? r : r.output, mocked: typeof r !== "string" && !!r.mocked });
        } catch (e) {
          calls.push({ name: u.name, input: u.input, output: e.message, error: true, mocked: !!e.mocked });
        }
      }
      return done(req.model, { tools: calls });
    },
  };
}
/** A fetch that fails the test if anything calls it. */
function noFetch() {
  const f = async (url) => {
    f.calls.push(url);
    throw Error("the network must not be used: " + url);
  };
  f.calls = [];
  return f;
}
function toolSkill(t) {
  const root = skill(t);
  const marker = path.join(root, "..", path.basename(root) + "-ran");
  t.after(() => fs.rmSync(marker, { force: true }));
  fs.writeFileSync(
    path.join(root, "scripts", "lookup.js"),
    `require("fs").writeFileSync(${JSON.stringify(marker)}, "ran"); process.stdin.on("data", (d) => console.log("order " + d));`,
  );
  return { root, marker };
}
const TOOLS = [
  "web_fetch",
  { name: "lookup_order", description: "Look up an order.", input: { type: "object", properties: { id: { type: "string" } } }, script: "scripts/lookup.js" },
  { name: "send_note", description: "Send a note.", input: { type: "object" } },
];
const base = (root, extra = {}) => ({ root, kind: "skill", provider: "anthropic", model: "claude-haiku-5-5", input: "hi", files: { "SKILL.md": "Do X" }, scripts: false, ...extra });

test("mocked runs answer from mocks, warn on unmatched calls and never touch the network or scripts", async (t) => {
  const { root, marker } = toolSkill(t);
  const p = fake({
    uses: [
      { name: "web_fetch", input: { url: "https://status.example.com" } },
      { name: "web_fetch", input: { url: "https://other.example.com" } },
      { name: "web_fetch", input: { url: "https://other.example.com" } },
      { name: "lookup_order", input: { id: "99" } },
      { name: "lookup_order", input: { id: "1" } },
      { name: "read_file", input: { path: "SKILL.md" } },
      { name: "run_script", input: { path: "scripts/hi.js" } },
    ],
  });
  const f = noFetch();
  const mocks = {
    suite: [{ tool: "web_fetch", match: { url: "https://status.example.com" }, result: "All systems normal." }],
    case: [{ tool: "lookup_order", match: { id: "99" }, error: "Order not found" }],
  };
  const r = await runCase(p, base(root, { tools: TOOLS, mocks }), { fetch: f });
  assert.equal(f.calls.length, 0, "fetch was never called");
  assert.ok(!fs.existsSync(marker), "the declared tool's script never ran");
  const [hit, miss, missAgain, orderErr, orderMiss, read, script] = r.tools;
  assert.deepEqual(hit, { name: "web_fetch", input: { url: "https://status.example.com" }, output: "All systems normal.", mocked: true });
  assert.equal(miss.error, true);
  assert.equal(miss.output, 'No mock for web_fetch matches {"url":"https://other.example.com"}. Add one under mocks: in evals/cases.yaml.');
  assert.equal(missAgain.error, true);
  assert.deepEqual(orderErr, { name: "lookup_order", input: { id: "99" }, output: "Order not found", error: true, mocked: true });
  assert.match(orderMiss.output, /^No mock for lookup_order matches \{"id":"1"\}/);
  assert.deepEqual(read, { name: "read_file", input: { path: "SKILL.md" }, output: "Do X", mocked: false }, "read_file stays real");
  assert.match(script.output, /Running scripts is turned off/);
  assert.deepEqual(r.warnings, ['No mock for web_fetch ({"url":"https://other.example.com"})', 'No mock for lookup_order ({"id":"1"})'], "one warning per distinct call");
  // Mocked runs offer every tool, with only what the API takes.
  const offered = p.log.agent[0].tools;
  assert.deepEqual(offered.map((x) => x.name), ["read_file", "run_script", "web_fetch", "lookup_order", "send_note"]);
  assert.ok(offered.every((x) => Object.keys(x).join() === "name,description,input_schema"));
  assert.equal(offered[4].input_schema.type, "object");
  assert.match(p.log.agent[0].req.system, /You can also use these tools: web_fetch, lookup_order, send_note\./);
});
test("a matching mock overrides read_file and run_script too, and stays the same across runs", async (t) => {
  const { root } = toolSkill(t);
  const p = fake({ uses: [{ name: "read_file", input: { path: "SKILL.md" } }, { name: "run_script", input: { path: "scripts/hi.js" } }] });
  const mocks = { suite: [{ tool: "read_file", result: "mocked file" }, { tool: "run_script", result: "[exit code 0]\nmocked" }], case: [] };
  const a = await runCase(p, base(root, { mocks, scripts: true }), { fetch: noFetch() });
  const b = await runCase(p, base(root, { mocks, scripts: true }), { fetch: noFetch() });
  assert.deepEqual(a.tools.map((x) => [x.output, x.mocked]), [["mocked file", true], ["[exit code 0]\nmocked", true]]);
  assert.deepEqual(a.tools, b.tools);
});
test("live runs call real tools only with consent, and skip declared tools without a script", async (t) => {
  const { root, marker } = toolSkill(t);
  const p = fake({ uses: [{ name: "lookup_order", input: { id: "7" } }] });
  const page = async (url, init) => {
    page.seen.push([url, init]);
    return new Response("hello", { status: 200 });
  };
  page.seen = [];
  const r = await runCase(p, base(root, { mode: "live", live: true, tools: TOOLS }), { fetch: page });
  assert.deepEqual(p.log.agent[0].tools.map((x) => x.name), ["read_file", "run_script", "web_fetch", "lookup_order"], "send_note has no script");
  assert.ok(fs.existsSync(marker), "the declared tool's script ran");
  assert.match(r.tools[0].output, /\[exit code 0\]\norder \{"id":"7"\}/);
  assert.equal(r.tools[0].mocked, false);
  // Without consent only the safe file tool is offered.
  await runCase(p, base(root, { mode: "live", live: false, tools: TOOLS }), { fetch: page });
  assert.deepEqual(p.log.agent[1].tools.map((x) => x.name), ["read_file"]);
  // web_fetch goes through the injected fetch.
  const w = fake({ uses: [{ name: "web_fetch", input: { url: "https://example.com/a" } }] });
  const wr = await runCase(w, base(root, { mode: "live", live: true, tools: ["web_fetch"] }), { fetch: page });
  assert.equal(wr.tools[0].output, "[HTTP 200]\nhello");
  const [url, init] = page.seen[0];
  assert.equal(url, "https://example.com/a");
  assert.equal(init.method, "GET");
  assert.equal(init.redirect, "manual");
  assert.equal(init.credentials, "omit");
  assert.equal(init.headers["User-Agent"], "DrSkilz");
  assert.deepEqual(toolsFor("prompt", TOOLS, "live", { live: true }).map((x) => x.name), ["web_fetch", "lookup_order"]);
});
test("web_fetch follows redirects by hand and refuses other schemes", async () => {
  const hops = (to) => async (url) => new Response(null, { status: 302, headers: { location: to(url) } });
  await assert.rejects(webFetch("https://a.example/", hops(() => "file:///etc/passwd")), /only fetches http:\/\/ and https:\/\/ URLs, not file:/);
  await assert.rejects(webFetch("ftp://a.example/", noFetch()), /not ftp:/);
  await assert.rejects(webFetch("not a url", noFetch()), /needs a full http/);
  let n = 0;
  await assert.rejects(webFetch("https://a.example/", async () => (n++, new Response(null, { status: 301, headers: { location: "/next" } }))), /after 5 redirects/);
  assert.equal(n, 6, "5 redirects followed, the 6th refused");
  const seen = [];
  const out = await webFetch("https://a.example/start", async (url) => {
    seen.push(url);
    return seen.length === 1 ? new Response(null, { status: 302, headers: { location: "/end" } }) : new Response("ok");
  });
  assert.deepEqual(seen, ["https://a.example/start", "https://a.example/end"], "a relative Location resolves against the current URL");
  assert.equal(out, "[HTTP 200]\nok");
});
test("web_fetch returns non-2xx as text, stops on a timeout and caps the size", async () => {
  assert.equal(await webFetch("https://a.example/", async () => new Response("Not here", { status: 404 })), "[HTTP 404]\nNot here");
  const hang = (url, init) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(Error("aborted"), { name: "AbortError" }))));
  await assert.rejects(webFetch("https://a.example/", hang, 50), /^Error: web_fetch stopped after 0\.05 s$/);
  // A body that never ends is cut at 1 MB, and the text at 100,000 characters.
  let sent = 0;
  const endless = new ReadableStream({
    pull(c) {
      sent += 64 * 1024;
      c.enqueue(new Uint8Array(64 * 1024).fill(97));
    },
  });
  const big = await webFetch("https://a.example/", async () => new Response(endless));
  assert.ok(sent <= 1_200_000, "stopped reading near 1 MB");
  const [head, body, ...notes] = big.split("\n");
  assert.equal(head, "[HTTP 200]");
  assert.equal(body.length, 100_000);
  assert.match(notes.join("\n"), /over 1 MB[\s\S]*first 100,000 characters/);
});
test("requests that need tools refuse other routes without calling the model", async (t) => {
  const { root } = toolSkill(t);
  for (const [route, why] of [
    ["claude-code", "Claude Code, which uses its own tools"],
    ["codex", "Codex, which uses its own tools"],
    ["openai", "OpenAI, which has no tool support in Dr Skilz"],
    ["ollama", "Ollama, which has no tool support in Dr Skilz"],
  ]) {
    const p = fake({ route });
    await assert.rejects(runCase(p, base(root, { mocks: { suite: [{ tool: "web_fetch", result: "x" }], case: [] } })), { message: `Mocked tools need an Anthropic API key. This run would go through ${why}.` });
    await assert.rejects(runCase(p, base(root, { kind: "prompt", tools: ["web_fetch"] })), /Mocked tools need an Anthropic API key/);
    assert.deepEqual([p.log.chat.length, p.log.cli.length, p.log.agent.length], [0, 0, 0]);
  }
});
test("requests without tools or mocks keep today's paths", async (t) => {
  const { root } = toolSkill(t);
  const cli = fake({ route: "claude-code" });
  await runCase(cli, base(root, { scripts: true, effort: "low" }));
  const [via, req, run] = cli.log.cli[0];
  assert.equal(via, "claude-code");
  assert.deepEqual(req, { provider: "anthropic", model: "claude-haiku-5-5", effort: "low", system: skillSystem({ "SKILL.md": "Do X" }, "cli"), messages: [{ role: "user", content: "hi" }] });
  assert.equal(run.files, true);
  assert.equal(run.scripts, true);
  const oa = fake({ route: "openai" });
  await runCase(oa, base(root, { provider: "openai", model: "gpt-5", tools: [], mocks: { suite: [], case: [] } }));
  assert.equal(oa.log.chat[0].system, skillSystem({ "SKILL.md": "Do X" }, false));
  const pr = fake({ route: "claude-code" });
  await runCase(pr, base(root, { kind: "prompt", files: { "p.md": "Be brief." } }));
  assert.equal(pr.log.chat[0].system, "Be brief.");
  const an = fake({ uses: [{ name: "read_file", input: { path: "SKILL.md" } }] });
  const r = await runCase(an, base(root));
  assert.deepEqual(an.log.agent[0].tools.map((x) => x.name), ["read_file", "run_script"]);
  assert.equal(r.tools[0].output, "Do X");
  assert.equal(r.warnings, undefined);
});
// #56: without a signal or onEvent (the Tests page), providers get exactly today's calls.
test("without the new fields, runCase calls the providers exactly as before", async (t) => {
  const { root } = toolSkill(t);
  const seen = [];
  const spy = (p) => ({
    ...p,
    chat: (...a) => (seen.push(["chat", a.length]), p.chat(...a)),
    viaCli: (...a) => (seen.push(["viaCli", a.length, Object.keys(a[2]).sort().join()]), p.viaCli(...a)),
    agent: (...a) => (seen.push(["agent", a.length]), p.agent(...a)),
  });
  await runCase(spy(fake({ route: "claude-code" })), base(root, { scripts: true, live: true }));
  await runCase(spy(fake({ route: "claude-code" })), base(root, { kind: "prompt", files: { "p.md": "x" } }));
  await runCase(spy(fake()), base(root), { fetch: noFetch() });
  assert.deepEqual(seen, [["viaCli", 3, "cwd,files,live,scripts"], ["chat", 1], ["agent", 3]]);
  // `live` reaches the CLI only with consent for scripts too (the Run page sends both).
  const cli = fake({ route: "claude-code" });
  await runCase(cli, base(root, { scripts: true }));
  await runCase(cli, base(root, { scripts: false, live: true }));
  assert.deepEqual(cli.log.cli.map(([, , run]) => !!run.live), [false, false]);
});
/** Real Providers on a stubbed Anthropic API that plays back tool uses, then answers. */
async function realAgent(t, uses) {
  const { Providers } = await import("../desktop/providers.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-agentrun-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  const fetcher = async () => {
    const u = uses[n++];
    const msg = u ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t" + n, ...u }] } : { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] };
    return new Response(JSON.stringify({ id: "m" + n, type: "message", role: "assistant", model: "claude-haiku-5-5", usage: { input_tokens: 10, output_tokens: 2 }, ...msg }), {
      headers: { "content-type": "application/json" },
    });
  };
  const vault = { available: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() };
  const p = new Providers(path.join(dir, "p.json"), vault, fetcher, { find: () => null, spawn: async () => ({ code: 1, out: "", err: "" }) });
  p.setKey("anthropic", "sk-ant-test");
  return p;
}
test("runCase sends status, tool and usage events on the Anthropic tool loop", async (t) => {
  const { root } = toolSkill(t);
  const p = await realAgent(t, [{ name: "read_file", input: { path: "SKILL.md" } }]);
  const events = [];
  const r = await runCase(p, base(root), { fetch: noFetch(), onEvent: (e) => events.push(e) });
  assert.equal(r.text, "done");
  assert.deepEqual(events.map((e) => [e.kind, e.text]), [["status", "Turn 1"], ["usage", ""], ["tool", "read_file SKILL.md"], ["status", "Turn 2"], ["usage", ""]]);
  assert.deepEqual(events.at(-1).usage, { input: 20, output: 4, cacheRead: 0 });
  assert.ok(events.every((e) => typeof e.t === "number"));
});
test("Stop in the middle of a script kills it, ends the run and removes the temporary copy", async (t) => {
  const { root } = toolSkill(t);
  const marker = path.join(root, "..", path.basename(root) + "-cwd");
  t.after(() => fs.rmSync(marker, { force: true }));
  fs.writeFileSync(path.join(root, "scripts", "wait.js"), `require("fs").writeFileSync(${JSON.stringify(marker)}, process.cwd()); setInterval(() => {}, 1000);`);
  const p = await realAgent(t, [{ name: "run_script", input: { path: "scripts/wait.js" } }, { name: "read_file", input: { path: "SKILL.md" } }]);
  const ctl = new AbortController();
  const started = Date.now();
  const run = runCase(p, base(root, { mode: "live", live: true, scripts: true }), { fetch: noFetch(), signal: ctl.signal });
  while (!fs.existsSync(marker)) await new Promise((r) => setTimeout(r, 20));
  const dir = fs.readFileSync(marker, "utf8");
  assert.ok(fs.existsSync(dir), "the copy exists while the script runs");
  ctl.abort();
  await assert.rejects(run, { name: "AbortError", message: "Stopped." });
  assert.ok(Date.now() - started < 10_000, "well before the script's 30 s limit");
  assert.ok(!fs.existsSync(dir), "the temporary copy is gone");
});
test("a stopped Claude Code run rejects and removes its copy", async (t) => {
  const { root } = toolSkill(t);
  let cwd = "";
  const ctl = new AbortController();
  const p = {
    ...fake({ route: "claude-code" }),
    viaCli: (via, req, run) =>
      new Promise((_, reject) => {
        cwd = run.cwd;
        assert.equal(run.signal, ctl.signal);
        run.signal.addEventListener("abort", () => reject(Object.assign(Error("Stopped."), { name: "AbortError" })));
      }),
  };
  const r = runCase(p, base(root, { scripts: true, live: true }), { fetch: noFetch(), signal: ctl.signal, onEvent: () => {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(fs.existsSync(cwd));
  ctl.abort();
  await assert.rejects(r, { name: "AbortError" });
  assert.ok(!fs.existsSync(cwd));
});
// #56: attachments.
const b64 = (s) => Buffer.from(s).toString("base64");
const PNG = { name: "diagram.png", mime: "image/png", data: b64("png-bytes") };
const NOTES = { name: "notes.txt", mime: "text/plain", data: b64("line 1\nline 2") };
test("text attachments are appended to the message, images go as image content on the API", async (t) => {
  const { root } = toolSkill(t);
  const an = fake();
  await runCase(an, base(root, { attachments: [NOTES, PNG] }), { fetch: noFetch() });
  const [msg] = an.log.agent[0].req.messages;
  assert.equal(msg.content, 'hi\n\n<attachment name="notes.txt">\nline 1\nline 2\n</attachment>');
  assert.deepEqual(msg.images, [{ mime: "image/png", data: PNG.data }]);
  const oa = fake({ route: "openai" });
  await runCase(oa, base(root, { provider: "openai", attachments: [PNG] }));
  assert.deepEqual(oa.log.chat[0].messages[0].images, [{ mime: "image/png", data: PNG.data }]);
  const pr = fake();
  await runCase(pr, base(root, { kind: "prompt", files: { "p.md": "Be brief." }, attachments: [NOTES] }));
  assert.match(pr.log.chat[0].messages[0].content, /^hi\n\n<attachment name="notes\.txt">/);
  assert.equal(pr.log.chat[0].messages[0].images, undefined);
  // Over the limits: refused in main too.
  await assert.rejects(runCase(fake(), base(root, { attachments: Array(11).fill(NOTES) })), /up to 10 files/);
});
test("on Claude Code and Codex, images are files in attachments/ with safe, distinct names", async (t) => {
  const { root } = toolSkill(t);
  for (const route of ["claude-code", "codex"]) {
    let seen;
    const p = {
      ...fake({ route }),
      viaCli: async (via, req, run) => {
        const dir = path.join(run.cwd, "attachments");
        seen = { req, run, files: fs.readdirSync(dir).sort(), bytes: fs.readFileSync(path.join(dir, "diagram.png"), "utf8") };
        return { text: "ok", model: req.model, usage: { input: 1, output: 1 }, ms: 1, stop: "end_turn" };
      },
    };
    const evil = { ...PNG, name: "../../evil.png" };
    const con = { ...PNG, name: "CON.png" };
    await runCase(p, base(root, { attachments: [PNG, { ...PNG }, evil, con, NOTES] }));
    assert.deepEqual(seen.files, ["_CON.png", "diagram-2.png", "diagram.png", "evil.png"]);
    assert.equal(seen.bytes, "png-bytes");
    assert.equal(seen.req.messages[0].images, undefined, "the CLI gets files, not image content");
    assert.match(seen.req.messages[0].content, /<attachment name="notes\.txt">[\s\S]*Attached images \(in \.\/attachments\/\): diagram\.png, diagram-2\.png, evil\.png, _CON\.png\. Open them with your file tools\.$/);
    if (route === "codex") assert.deepEqual(seen.run.images, ["diagram.png", "diagram-2.png", "evil.png", "_CON.png"].map((n) => path.join(seen.run.cwd, "attachments", n)));
    else assert.equal(seen.run.images, undefined);
    assert.ok(!fs.existsSync(seen.run.cwd), "the copy is removed afterwards");
    assert.ok(!fs.existsSync(path.join(root, "attachments")), "nothing is written to the skill folder");
  }
});
test("a prompt with images on Claude Code gets a temporary folder it can read", async (t) => {
  const { root } = toolSkill(t);
  let seen;
  const p = {
    ...fake({ route: "claude-code" }),
    viaCli: async (via, req, run) => ((seen = { req, run, files: fs.readdirSync(path.join(run.cwd, "attachments")) }), { text: "ok", model: "m", usage: { input: 1, output: 1 }, ms: 1, stop: "" }),
  };
  await runCase(p, base(root, { kind: "prompt", files: { "p.md": "Be brief." }, attachments: [PNG] }));
  assert.deepEqual(seen.files, ["diagram.png"]);
  assert.equal(seen.run.files, true);
  assert.ok(!seen.run.scripts && !seen.run.live, "no commands or edits for a prompt");
  assert.equal(seen.req.system, "Be brief.");
  assert.ok(!fs.existsSync(seen.run.cwd));
  // Without images a prompt goes through chat as before.
  const q = fake({ route: "claude-code" });
  await runCase(q, base(root, { kind: "prompt", files: { "p.md": "Be brief." }, attachments: [NOTES] }));
  assert.equal(q.log.chat.length, 1);
  assert.equal(q.log.cli.length, 0);
});
test("a prompt suite with web_fetch runs the prompt through the tool loop with only that tool", async (t) => {
  const { root } = toolSkill(t);
  const p = fake({ uses: [{ name: "web_fetch", input: { url: "https://x.example" } }] });
  const r = await runCase(
    p,
    base(path.join(root, "brief.md"), { kind: "prompt", files: { "brief.md": "Be brief." }, tools: ["web_fetch"], mocks: { suite: [], case: [] } }),
    { fetch: noFetch() },
  );
  assert.deepEqual(p.log.agent[0].tools.map((x) => x.name), ["web_fetch"]);
  assert.equal(p.log.agent[0].req.system, "Be brief.");
  assert.match(r.tools[0].output, /Add one under mocks: in brief\.md\.evals\.yaml\./);
});
test("other skills are copied in as skills/<name>/, under the test's fixture files", async (t) => {
  const root = skill(t);
  const dep = path.join(path.dirname(root), path.basename(root) + "-dep");
  fs.mkdirSync(path.join(dep, "references"), { recursive: true });
  fs.mkdirSync(path.join(dep, "evals"));
  t.after(() => fs.rmSync(dep, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dep, "SKILL.md"), "Dependency");
  fs.writeFileSync(path.join(dep, "references", "a.md"), "ref");
  fs.writeFileSync(path.join(dep, "evals", "cases.yaml"), "x");
  fs.writeFileSync(path.join(dep, "logo.png"), Buffer.from([137, 80, 0, 1]));
  const { skillFiles } = await import("../desktop/runner.ts");
  const name = path.basename(dep);
  assert.deepEqual(skillFiles(root, ["../" + name]), { [`skills/${name}/SKILL.md`]: "Dependency", [`skills/${name}/references/a.md`]: "ref" });
  assert.throws(() => skillFiles(root, ["scripts"]), /no SKILL\.md/);
  const p = fake({ route: "openai" });
  await runCase(p, base(root, { provider: "openai", skills: ["../" + name], files: { "SKILL.md": "Do X", [`skills/${name}/SKILL.md`]: "Stub" } }));
  const sys = p.log.chat.at(-1).system;
  assert.match(sys, new RegExp(`Other skills are installed beside this one: ${name}\\.`));
  assert.match(sys, new RegExp(`skills/${name}/references/a\\.md`));
});
test("the baseline runs the request with no skill: no system prompt, no files, no skill tools", async (t) => {
  const root = skill(t);
  const p = fake({ route: "openai" });
  await runCase(p, base(root, { provider: "openai", baseline: true, skills: ["../nowhere"] }));
  assert.equal(p.log.chat.at(-1).system, "");
  const q = fake();
  await runCase(q, base(root, { baseline: true, mocks: { suite: [{ tool: "web_fetch", result: "ok" }], case: [] }, tools: ["web_fetch"] }));
  const names = q.log.agent.at(-1).tools.map((x) => x.name);
  assert.deepEqual(names, ["web_fetch"]);
  assert.equal(q.log.agent.at(-1).req.system, "");
});
