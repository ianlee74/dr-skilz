import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
  });
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 300));
  });
  p.setDefaultTimeout(5000);
  // End doesn't move to the end of the line in Chromium on macOS; Meta+ArrowRight does.
  const lineEnd = process.platform === "darwin" ? "Meta+ArrowRight" : "End";
  /** The source view's visible line numbers and line tops (screen px), once layout has settled. */
  const numbersAligned = () =>
    p.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      await frame();
      await frame();
      const nums = [...document.querySelectorAll("#source .cm-lineNumbers .cm-gutterElement")]
        .filter((e) => /^\d+$/.test(e.textContent) && getComputedStyle(e).visibility !== "hidden")
        .map((e) => ({ n: Number(e.textContent), top: e.getBoundingClientRect().top }));
      const lines = [...document.querySelectorAll("#source .cm-line")].map((e) => e.getBoundingClientRect().top);
      const active = document.querySelector("#source .cm-activeLine")?.getBoundingClientRect().top ?? null;
      const zoom = Number(getComputedStyle(document.querySelector("article > #source")).zoom) || 1;
      const gutterTop = document.querySelector("#source .cm-gutters").getBoundingClientRect().top;
      const contentTop = document.querySelector("#source .cm-content").getBoundingClientRect().top;
      return { nums, lines, active, zoom, gutterTop, contentTop };
    });
  /** Asserts one number per line, "1" first, each level with its line within 2px × zoom. */
  const assertNumbersAligned = async (what) => {
    const a = await numbersAligned();
    const tol = 2 * a.zoom;
    assert.ok(a.lines.length > 0, what + ": has lines");
    assert.ok(a.gutterTop <= a.contentTop + 1, `${what}: the gutter's background covers the band above line 1`);
    assert.equal(a.nums.length, a.lines.length, what + ": one number per line " + JSON.stringify(a));
    a.nums.forEach((x, i) => {
      assert.equal(x.n, i + 1, what + ": numbered in order");
      assert.ok(Math.abs(x.top - a.lines[i]) <= tol, `${what}: number ${x.n} at ${x.top}, its line at ${a.lines[i]}`);
    });
    return a;
  };
  await p.addInitScript(() => {
    const root = "/skills/invoice-extractor";
    const skill =
      "---\nname: invoice-extractor\ndescription: Extracts vendor, date and totals from invoices. Use when the user shares an invoice.\n---\n\n# Invoice extractor\n\nRead the file, then return the fields as JSON.\n\n```mermaid\nflowchart LR\n A[PDF] --> B[JSON]\n```\n\n$$\nx^2\n$$\n\n```js\nconst total = 1\n```\n";
    const disk = (window.disk = sessionStorage.disk ? JSON.parse(sessionStorage.disk) : {
      [root + "/SKILL.md"]: skill,
      [root + "/references/fields.md"]: "# Fields\n\n- vendor\n- date\n",
      [root + "/scripts/parse.py"]: "print('hi')\n",
      [root + "/evals/cases.yaml"]: "cases: []\n",
      ["/prompts/support-reply.txt"]: "You are a friendly support agent.\n",
      ["/skills/code-review/SKILL.md"]: "# Code review\n",
    });
    const time = Date.now();
    const entries = (r) =>
      Object.keys(disk)
        .filter((k) => k.startsWith(r + "/"))
        .flatMap((k) => {
          const rel = k.slice(r.length + 1);
          const parts = rel.split("/");
          return [
            ...parts.slice(0, -1).map((_, i) => ({ rel: parts.slice(0, i + 1).join("/"), dir: true, size: 0 })),
            { rel, dir: false, size: disk[k].length },
          ];
        })
        .filter((e, i, a) => a.findIndex((x) => x.rel === e.rel) === i);
    window.drskilz = {
      mac: navigator.platform.startsWith("Mac"),
      listen: (f) => (window.command = f),
      // #56: tests push Run page log events through window.runProgress(id, event).
      progress: (f) => (window.runProgress = f),
      persist: (s) => {
        window.session = structuredClone(s);
        sessionStorage.session = JSON.stringify(s);
        return window.failPersist ? "disk full" : "";
      },
      call: async (a, b, c, d) => {
        (window.log ||= []).push(a);
        if (a === "copy") {
          if (window.failCopy) throw new Error("NotAllowedError: Write permission denied.");
          window.copied = b;
          return true;
        }
        if (a === "about")
          return { name: "Dr Skilz", version: "1.2.3", electron: "30.0.0", chrome: "124.0", node: "20.0.0" };
        if (a === "update") return window.updateStatus || "current";
        if (a === "export") {
          window.exported = { cmd: b, name: c, html: d };
          return null;
        }
        if (a === "start")
          return {
            s: window.session || (sessionStorage.session && JSON.parse(sessionStorage.session)) || {},
            open: sessionStorage.launch ? JSON.parse(sessionStorage.launch) : [{ root, kind: "skill" }],
            themes: [],
          };
        if (a === "notes") return sessionStorage.notes ? JSON.parse(sessionStorage.notes) : null;
        if (a === "tree") return b.startsWith("/prompts/") ? [] : entries(b);
        if (a === "kind") return b.startsWith("/prompts/") ? "prompt" : "skill";
        if (a === "pick") return b === "location" ? "/skills" : window.pickResult ?? null;
        if (a === "create") {
          const [where, name, files] = [b, c, d];
          window.created = where + "/" + name;
          for (const [rel, text] of Object.entries(files)) disk[where + "/" + name + "/" + rel] = text;
          sessionStorage.disk = JSON.stringify(disk);
          return { root: where + "/" + name, kind: "skill" };
        }
        if (a === "read") {
          if (!(b in disk)) throw Error("missing " + b);
          return { text: disk[b], time };
        }
        if (a === "save") {
          disk[b.path] = b.text;
          sessionStorage.disk = JSON.stringify(disk);
          (window.saved ||= []).push(b.path);
          return { path: b.path, time: Date.now() };
        }
        if (a === "remove") {
          delete disk[b];
          sessionStorage.disk = JSON.stringify(disk);
          (window.removed ||= []).push(b);
          return;
        }
        if (a === "base") return "markasset://test/";
        if (a === "providers" || a === "setKey" || a === "setOllama" || a === "setPrefer" || a === "setEnabled") {
          if (a === "setPrefer") sessionStorage.prefer = c ? "1" : "";
          if (a === "setKey") sessionStorage.apikey = c ? "…" + c.slice(-4) : "";
          const disabled = JSON.parse(sessionStorage.disabled || "[]");
          if (a === "setEnabled") sessionStorage.disabled = JSON.stringify([...disabled.filter((d) => d !== b), ...(c ? [] : [b])]);
          const off = JSON.parse(sessionStorage.disabled || "[]");
          const enabled = (id) => !off.includes(id);
          const hint = sessionStorage.apikey || undefined;
          return [
            { id: "anthropic", name: "Anthropic API", kind: "api", configured: !!hint, enabled: enabled("anthropic"), keyHint: hint },
            { id: "ollama", name: "Ollama (on this computer)", kind: "local", configured: true, enabled: enabled("ollama"), url: "http://localhost:11434" },
            { id: "codex", name: "ChatGPT subscription (Codex)", kind: "subscription", configured: true, enabled: enabled("codex"), serves: "openai", preferred: !!sessionStorage.prefer, note: "Runs Codex at C:\\codex.exe with the account it's signed in to." },
          ];
        }
        if (a === "models") {
          if (b === "ollama") throw Error("Can't reach Ollama at http://localhost:11434. Is it running?");
          return ["claude-opus-5-5", "claude-sonnet-5-5"];
        }
        if (a === "profiles")
          return {
            profiles: [
              { id: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic", guide: "Say what you want.", effort: ["low", "medium", "high"], defaultEffort: "medium", pricing: { input: 4, output: 20, verified: "2026-11-03" }, updated: "2026-11-03" },
              { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "anthropic", guide: "Be explicit.", effort: ["low", "medium", "high"], defaultEffort: "medium", pricing: { input: 0.1, output: 0.5, verified: null }, updated: "2026-11-03" },
            ],
            problems: [],
          };
        if (a === "catalog" || a === "refreshCatalog") {
          (window.catalogCalls ||= []).push([a, b]);
          return {
            models: [
              { id: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic", guide: "Say what you want.", effort: ["low", "medium", "high"], defaultEffort: "medium", pricing: { input: 4, output: 20, verified: "2026-12-16" }, priceFrom: "vendor", updated: "2026-11-03", offeredBy: ["anthropic"] },
              { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "anthropic", guide: "Be explicit.", effort: ["low", "medium", "high"], defaultEffort: "medium", pricing: { input: 0.1, output: 0.5, verified: null }, priceFrom: "profile", updated: "2026-11-03" },
              { id: "gpt-6-sol", name: "GPT-6 Sol", provider: "openai", guide: "Be direct.", effort: [], defaultEffort: null, pricing: { input: null, output: null, verified: null }, updated: "2026-12-16", offeredBy: ["codex"] },
              { id: "gpt-7", name: "gpt-7", provider: "openai", guide: "", effort: [], defaultEffort: null, pricing: { input: null, output: null, verified: null }, updated: "", profiled: false, offeredBy: ["codex"] },
            ],
            problems: a === "refreshCatalog" && b ? ["OpenAI API"] : [],
            stale: a === "refreshCatalog" && b ? "2026-12-15" : null,
            at: 0,
            codexOnly: ["gpt-6-sol", "gpt-7"],
            claudeCodeOnly: [],
          };
        }
        if (a === "chat" && b.provider === "codex") return { text: "OK", model: "Codex default", usage: { input: 1, output: 1 }, ms: 2100, stop: "end_turn" };
        if (a === "chat") {
          window.lastChat = b;
          // A test holds replies here to keep an Optimize run mid-pass.
          if (window.holdChat) await window.holdChat;
          const q = b.messages.at(-1).content;
          const reply = (text) => ({ text, model: b.model, usage: { input: 100, output: 20 }, ms: 400, stop: "end_turn" });
          if (q.includes("Write tests for the open skill"))
            return reply("cases:\n  - name: ACME invoice\n    input: Invoice from ACME, total 10\n    expect:\n      includes: [ACME]\n      rubric: Valid JSON\n  - name: Blank\n    input: nothing here\n    expect:\n      includes: [vendor]\ntriggers:\n  - prompt: Pull totals from this invoice\n    should: use\n  - prompt: Write a poem\n    should: skip\n");
          if (q.includes("Before writing it, ask"))
            return reply('{"questions":[{"q":"What should it return?","options":["JSON","A table"]},{"q":"Which fields?","options":[]}]}');
          if (q.includes('{"name": a short kebab-case name'))
            return reply(JSON.stringify({ name: "Receipt Reader", files: { "SKILL.md": "---\nname: receipt-reader\ndescription: Reads receipts.\n---\n# Receipt reader\n", "evals/cases.yaml": "cases:\n  - name: one\n    input: a receipt\n    expect:\n      rubric: ok\n" } }));
          if (q.includes("You grade answers")) return reply('{"pass": true, "reason": "Valid JSON."}');
          // #60: the check before suggestions appear. "fix" fixes Two invoices, "fail" throws; checkHold holds the reply.
          if (q.includes("You check new test cases")) {
            (window.chatLog ||= []).push("check");
            if (window.checkHold) await window.checkHold;
            if (window.checkStub === "fail") throw new Error("Check failed");
            const names = [...q.matchAll(/^- name: (.+)$/gm)].map((m) => m[1]);
            return reply(
              JSON.stringify({
                cases: names.map((name) =>
                  window.checkStub === "fix" && name === "Two invoices"
                    ? { name, problems: ["The rubric doesn't say what handling both means."], fixed: { name, input: "Two invoices from ACME", expect: { rubric: "Handles both invoices" } } }
                    : { name, problems: [], fixed: null },
                ),
              }),
            );
          }
          if (q.includes("A test case for an AI skill failed")) (window.chatLog ||= []).push("diagnose");
          if (q.includes("You review the test suite")) (window.chatLog ||= []).push("advise");
          if (q.includes("A test case for an AI skill failed"))
            return reply(
              JSON.stringify({
                verdict: "test",
                summary: "Answers without an invoice can't name a vendor, so the check is too strict.",
                groups: [{ setups: ["Claude Haiku 5.5 · low", "Claude Opus 5.5"], cause: "test", why: "A good answer says there's no invoice." }],
                fixCase: { name: "Blank", input: "nothing here", expect: { rubric: "Says there is no invoice" } },
                fixSkill: null,
              }),
            );
          if (q.includes("You review the test suite"))
            return reply(
              JSON.stringify({
                add: [{ name: "Two invoices", input: "Two invoices from ACME", expect: { rubric: "Handles both" }, why: "Nothing checks more than one invoice." }],
                retire: [{ kind: "trigger", name: "Write a poem", why: "Too easy to skip." }],
              }),
            );
          if (q.includes("Which one skill") && q.includes("Write a poem") && b.model === "claude-opus-5-5") throw new Error("Rate limited");
          if (q.includes("Which one skill")) return reply(/invoice/i.test(q.split('"""')[1]) ? "invoice-extractor" : "none");
          // The review: a judge that fails checks by what the file says, verifiers that accept every fix, and no repairs.
          const text = q.startsWith("<skill") && q.includes("Check the open file")
            ? JSON.stringify({
                checks: [
                  ...(q.includes("Return vendor, date and total as JSON.")
                    ? [{ id: "clear-output", pass: false, issues: [{ quote: "Return vendor, date and total as JSON.", comment: "Say what shape the JSON has.", rewrite: "Return vendor, date and total as one JSON object." }] }]
                    : []),
                  ...(q.includes("one JSON object") && q.includes("written for Claude Opus 5.5")
                    ? [{ id: "fit-positive", pass: false, issues: [{ quote: "# Invoice extractor", comment: "Name what it extracts in the title.", rewrite: "# Invoice field extractor" }] }]
                    : []),
                  ...(q.includes("one JSON object") && q.includes("written for GPT-6 Sol")
                    ? [{ id: "tok-references", pass: false, issues: [{ quote: "description: Extracts vendor, date and totals from invoices.", comment: "Say when not to use it." }] }]
                    : []),
                  // Optimize's steps (#38): two fixable problems, gone once fixed.
                  ...(window.optimizeStub && q.includes("as one JSON object.")
                    ? [{ id: "clear-output", pass: false, issues: [{ quote: "Return vendor, date and total as one JSON object.", comment: "Say it's a single object.", rewrite: "Return vendor, date and total as a single JSON object." }] }]
                    : []),
                  ...(window.optimizeStub && q.includes("Use when the user shares an invoice.")
                    ? [{ id: "desc-when", pass: false, issues: [{ quote: "Use when the user shares an invoice.", comment: "Say what it is used for.", rewrite: "Use it when the user shares an invoice." }] }]
                    : []),
                  // Accept all with an unchecked fix (#53): two checked fixes and one the verifiers don't confirm.
                  ...(window.acceptAllStub && q.includes("as a single JSON object.")
                    ? [{ id: "clear-output", pass: false, issues: [{ quote: "Return vendor, date and total as a single JSON object.", comment: "Name the keys.", rewrite: "Return vendor, date and total as a single JSON object with those keys." }] }]
                    : []),
                  ...(window.acceptAllStub && q.includes("Use it when the user shares an invoice.")
                    ? [{ id: "desc-when", pass: false, issues: [{ quote: "Use it when the user shares an invoice.", comment: "Say what it acts on.", rewrite: "Use it when the user shares or uploads an invoice." }] }]
                    : []),
                  // A check that fails with no place in the file (#53): an "About the whole file" comment.
                  ...(window.generalStub ? [{ id: "clear-order", pass: false, issues: [{ quote: "Not in the file at all.", comment: "Number the steps." }] }] : []),
                  ...(window.acceptAllStub && q.includes("# Invoice extractor")
                    ? [{ id: "fit-positive", pass: false, issues: [{ quote: "# Invoice extractor", comment: "Name what it extracts in the title.", rewrite: "# Invoice field extractor" }] }]
                    : []),
                ],
              })
            : q.includes("These edits are proposed")
            ? JSON.stringify({
                // #53: with acceptAllStub, the verifiers don't confirm the title fix, so it's shown as not checked.
                edits: q
                  .split(/(?=Edit \d+, for)/)
                  .slice(1)
                  .map((part) => ({ n: Number(/^Edit (\d+)/.exec(part)[1]), fixes: !(window.acceptAllStub && part.includes("# Invoice field extractor")), breaks: [] })),
              })
            : q.includes("has these problems")
            ? JSON.stringify({
                // #53: Write a fix gets a fix back only with fixStub.
                fixes: window.fixStub
                  ? [{ n: 1, quote: "description: Extracts vendor, date and totals from invoices.", rewrite: "description: Extracts vendor, date and totals from invoices, not receipts." }]
                  : [],
              })
            : q.includes("JSON array")
            ? JSON.stringify([
                { quote: "Read the file, then return the fields as JSON.", kind: "reword", why: "Name the fields so every run returns the same keys.", rewrite: "Return vendor, date and total as JSON." },
                { quote: "Not in the file.", kind: "remove", why: "Gone." },
              ])
            : q.includes("fewer tokens")
              ? "Here's a shorter version:\n```file:references/fields.md\n# Fields\n\nvendor, date\n```"
              : "You can add this:\n```md\nAlways answer in English.\n```";
          return { text, model: b.model, usage: { input: 1000, output: 200 }, ms: 1500, stop: "end_turn" };
        }
        if (a === "countTokens") return 321;
        if (a === "refreshProfiles") return b ? { updated: ["claude-opus-5-5"], problems: [] } : null;
        if (a === "route") return window.routeAs || "anthropic";
        if (a === "cancelRun") {
          (window.cancelled ||= []).push(b);
          return null;
        }
        if (a === "runCase") {
          (window.runs ||= []).push(b);
          if (window.hold) await window.hold;
          // #60: hold runCase calls numbered holdFrom and up (counted in window.runs) until hold2 resolves.
          if (window.holdFrom && window.runs.length >= window.holdFrom && window.hold2) await window.hold2;
          // The Run page's runs report one step to the live log.
          if (b.runId && window.runProgress) window.runProgress(b.runId, { t: 300, kind: "status", text: "Turn 1" });
          // The Run page's requests (typed there) mention the status page; tests send the cases' inputs.
          if (b.input.includes("status page")) {
            if (window.routeAs === "claude-code") return { text: "Answer from Claude Code.", model: b.model, usage: { input: 10, output: 5 }, ms: 900, stop: "end_turn" };
            const mocked = b.mode === "mocked";
            return {
              text: "Status: All systems normal.",
              model: b.model,
              usage: { input: 2000, output: 300 },
              ms: 2400,
              stop: "end_turn",
              tools: [
                { name: "read_file", input: { path: "references/fields.md" }, output: "# Fields\n\nvendor, date, total", mocked: false },
                { name: "web_fetch", input: { url: "https://status.example.com" }, output: mocked ? "All systems normal." : "[HTTP 200]\nAll systems normal.", mocked },
              ],
              ...(mocked ? { warnings: ['No mock for web_fetch ({"url":"https://other.example.com"})'] } : {}),
            };
          }
          if (b.input.includes("Contact details"))
            return {
              text: b.baseline ? "I can't see your answers." : (b.files["references/answers.md"] ?? "").includes("Sam Rivera") ? "Legal name -> Sam Rivera" : "Legal name -> Ian Lee",
              model: b.model,
              usage: { input: 500, output: 50 },
              ms: 800,
              stop: "end_turn",
            };
          const text = b.input.includes("ACME") ? '{"vendor":"ACME","total":10}' : "Sorry, no invoice.";
          return {
            text,
            model: b.model,
            usage: { input: 1000, output: 100 },
            ms: 1200,
            stop: "end_turn",
            tools: [
              { name: "read_file", input: { path: "references/fields.md" }, output: "# Fields", mocked: false },
              { name: "web_fetch", input: { url: "https://status.example.com" }, output: "All systems normal.", mocked: true },
            ],
            ...(text.startsWith("Sorry") ? { warnings: ['No mock for web_fetch ({"url":"https://status.example.com"})'] } : {}),
          };
        }
        if (a === "history") {
          const h = JSON.parse(sessionStorage.histories || "{}");
          if (b === undefined || c === undefined) return h[b] ?? null;
          if (c === null) delete h[b];
          else h[b] = c;
          sessionStorage.histories = JSON.stringify(h);
          return null;
        }
        if (a === "chats") {
          // Keyed by workspace root, or "app" for the app-wide chats (main's app.json).
          const all = JSON.parse(sessionStorage.chats || "{}");
          const k = b || "app";
          if (c === undefined) return all[k] ?? null;
          if (c === null) delete all[k];
          else all[k] = c;
          sessionStorage.chats = JSON.stringify(all);
          return null;
        }
      },
    };
  });
  const start = performance.now();
  await p.goto(server.resolvedUrls.local[0]);
  try {
    await p.waitForSelector(".ProseMirror");
    console.log("Renderer ready", Math.round(performance.now() - start));
    // The skill opens on SKILL.md with its rich rendering.
    await p.waitForSelector(".katex");
    await p.waitForSelector(".fence svg");
    await p.waitForSelector(".shiki");
    // The code block's Copy button copies its code through main, without leaving Rendered mode (#26).
    const fenceCopy = p.locator(".ProseMirror .fence button", { hasText: "Copy" });
    assert.equal(await fenceCopy.count(), 1, "only the js fence has a Copy button; mermaid has none");
    await fenceCopy.click();
    await p.waitForFunction(() => window.copied === "const total = 1");
    assert.equal(await p.locator(".ProseMirror .fence button").innerText(), "Copied");
    assert.equal(await p.locator(".cm-content").count(), 0, "still in Rendered mode");
    assert.equal(await p.locator(".notice").count(), 0);
    await p.locator(".ProseMirror .fence button", { hasText: /^Copy$/ }).waitFor({ timeout: 2500 });
    assert.match(await p.locator(".frontmatter").innerText(), /description/);
    assert.match(await p.locator("header .crumb").innerText(), /invoice-extractor \/ SKILL\.md/);
    assert.match(await p.locator(".skill-switch").innerText(), /invoice-extractor/);
    // File tree shows folders and files, SKILL.md first.
    const tree = await p.locator(".tree").innerText();
    assert.match(tree, /evals\//);
    assert.match(tree, /references\//);
    assert.ok(tree.indexOf("evals/") < tree.indexOf("SKILL.md"), "folders first");
    // Nav switches views.
    for (const name of ["Run", "Review", "Tests", "Tokens & cost", "History"]) {
      await p.locator(".skill-side nav button", { hasText: name }).click();
      await p.waitForSelector(".placeholder, .view");
    }
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.waitForSelector(".ProseMirror");
    // Opening a non-Markdown file uses the source editor.
    await p.locator(".node", { hasText: "parse.py" }).click();
    await p.waitForSelector(".cm-content");
    assert.match(await p.locator(".cm-content").innerText(), /print/);
    // Edit, see the unsaved dot, save.
    await p.click(".cm-content");
    await p.keyboard.press("ControlOrMeta+End");
    await p.keyboard.type("# done");
    await p.locator("header .crumb b").waitFor();
    await p.locator(".node", { hasText: "parse.py" }).locator("b").waitFor();
    assert.match(await p.locator(".side-actions .primary").innerText(), /Commit 1 file/);
    // Nothing reaches disk before a commit.
    assert.doesNotMatch(await p.evaluate(() => window.disk["/skills/invoice-extractor/scripts/parse.py"]), /# done/);
    await p.keyboard.press("ControlOrMeta+s");
    await p.waitForSelector("dialog.confirm[open]");
    assert.match(await p.locator(".confirm-list").innerText(), /scripts\/parse\.py\s+\+1 −1/);
    await p.keyboard.press("Enter");
    await p.locator("header .crumb b").waitFor({ state: "detached" });
    assert.match(await p.evaluate(() => window.disk["/skills/invoice-extractor/scripts/parse.py"]), /# done/);
    // Discard restores the saved text.
    await p.keyboard.type("x");
    await p.locator("header .crumb b").waitFor();
    await p.click('header [title="Discard Changes"]');
    await p.waitForSelector("dialog.confirm[open]");
    await p.click("dialog.confirm button.danger");
    await p.locator("header .crumb b").waitFor({ state: "detached" });
    // Toggle Markdown on a Markdown file.
    await p.locator(".node", { hasText: "SKILL.md" }).click();
    await p.waitForSelector(".ProseMirror");
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".cm-content");
    // Line numbers (#51): each number is level with the line it labels, from "1" on the first line to the last.
    await assertNumbersAligned("Markdown source, wrap on");
    await p.evaluate(() => window.command("Word Wrap"));
    await p.waitForFunction(() => window.session?.wrap === false);
    await assertNumbersAligned("Markdown source, wrap off");
    await p.evaluate(() => window.command("Word Wrap"));
    await p.waitForFunction(() => window.session?.wrap === true);
    await p.keyboard.press("ControlOrMeta+=");
    await p.keyboard.press("ControlOrMeta+=");
    await p.waitForFunction(() => window.session?.zoom === 2);
    const zoomedNumbers = await assertNumbersAligned("Markdown source at zoom 2");
    assert.ok(Math.abs(zoomedNumbers.zoom - 1.44) < 1e-3, "the source is zoomed: " + zoomedNumbers.zoom);
    await p.keyboard.press("ControlOrMeta+0");
    await p.waitForFunction(() => window.session?.zoom === 0);
    // The number beside the active (highlighted) line is that line's number.
    await p.locator("#source .cm-line").nth(2).click();
    const active = await assertNumbersAligned("Markdown source, line 3 active");
    assert.ok(active.active !== null, "a line is active");
    const activeNumber = active.nums.find((x) => Math.abs(x.top - active.active) <= 2);
    assert.equal(activeNumber?.n, 3, "line 3 is active and numbered 3: " + JSON.stringify(active));
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".ProseMirror");
    // Zoom is kept in the session.
    await p.keyboard.press("ControlOrMeta+=");
    await p.waitForFunction(() => window.session?.zoom === 1);
    await p.keyboard.press("ControlOrMeta+0");
    await p.waitForFunction(() => window.session?.zoom === 0);
    // Zoom scales only the document, through CSS: no page zoom is asked for.
    await p.setViewportSize({ width: 1600, height: 900 });
    const chrome = () =>
      p.evaluate(() =>
        ["header", ".skill-side", ".crumbs", 'aside.assistant[aria-label="Assistant"]'].map((sel) => {
          const b = document.querySelector(sel).getBoundingClientRect();
          return sel + ":" + [b.x, b.y, b.width, b.height].map(Math.round).join(",");
        }),
      );
    const zoomed = () =>
      p.evaluate(() => ({
        level: window.session.zoom,
        varZoom: document.querySelector("article").style.getPropertyValue("--zoom"),
        css: Number(getComputedStyle(document.querySelector("article > #write, article > #source")).zoom),
      }));
    const before = await chrome();
    await p.keyboard.press("ControlOrMeta+=");
    await p.keyboard.press("ControlOrMeta+=");
    await p.waitForFunction(() => window.session?.zoom === 2);
    let z = await zoomed();
    assert.equal(z.varZoom, "1.44");
    assert.ok(Math.abs(z.css - 1.44) < 1e-3, "#write is zoomed: " + z.css);
    assert.deepEqual(await chrome(), before, "the title bar, sidebar, crumbs and assistant stay at 100%");
    await p.keyboard.press("ControlOrMeta+0");
    await p.waitForFunction(() => window.session?.zoom === 0);
    z = await zoomed();
    assert.equal(z.varZoom, "1");
    assert.equal(z.css, 1);
    assert.equal(await p.evaluate(() => window.log.includes("zoom")), false, "no page zoom IPC");
    // Ctrl/⌘+wheel steps the level over the document only.
    const ctrlWheel = async (x, y, dy) => {
      await p.mouse.move(x, y);
      await p.keyboard.down(mac ? "Meta" : "Control");
      await p.mouse.wheel(0, dy);
      await p.keyboard.up(mac ? "Meta" : "Control");
      await p.waitForTimeout(100);
    };
    const mac = await p.evaluate(() => window.drskilz.mac);
    const art = await p.locator("article").boundingBox();
    await ctrlWheel(art.x + art.width / 2, art.y + 200, -120);
    await p.waitForFunction(() => window.session?.zoom === 1);
    const sideBox = await p.locator(".skill-side").boundingBox();
    await ctrlWheel(sideBox.x + sideBox.width / 2, sideBox.y + sideBox.height / 2, -120);
    const asstBox = await p.locator('aside.assistant[aria-label="Assistant"]').boundingBox();
    await ctrlWheel(asstBox.x + asstBox.width / 2, asstBox.y + asstBox.height / 2, -120);
    assert.equal(await p.evaluate(() => window.session.zoom), 1, "wheel outside the document zooms nothing");
    await p.keyboard.press("ControlOrMeta+,");
    await p.getByRole("heading", { name: "Settings" }).waitFor();
    await ctrlWheel(800, 450, -120);
    assert.equal(await p.evaluate(() => window.session.zoom), 1, "wheel with Settings open zooms nothing");
    // The keys still change the stored level with Settings open; it applies back in the editor.
    await p.keyboard.press("ControlOrMeta+=");
    await p.waitForFunction(() => window.session?.zoom === 2);
    assert.equal(await p.locator("article").isVisible(), false, "no zoomed document shows on Settings");
    await p.keyboard.press("ControlOrMeta+-");
    await p.waitForFunction(() => window.session?.zoom === 1);
    await p.keyboard.press("Escape");
    await p.waitForSelector(".ProseMirror");
    // At +4 the column keeps its 640px floor (or the article width if that's narrower).
    for (let i = 0; i < 4; i++) await p.keyboard.press("ControlOrMeta+=");
    await p.waitForFunction(() => window.session?.zoom === 4);
    const col = await p.evaluate(() => ({
      write: document.querySelector("#write").getBoundingClientRect().width,
      article: document.querySelector("article").clientWidth,
    }));
    assert.ok(col.write >= Math.min(640, col.article) - 1, "640px floor at +4: " + JSON.stringify(col));
    assert.ok(col.write <= col.article + 1, "the column fits the article at +4: " + JSON.stringify(col));
    assert.ok(col.write <= Math.max(0.75 * col.article, 640) + 2, "the floor is 640 visual px, not more: " + JSON.stringify(col));
    // Clicking a word puts the caret inside it at +4 and −3, in both modes.
    const clickWord = async (word) => {
      // The editor may still be laying out (a fresh CodeMirror measures its lines, and
      // scrolling renders new ones), so aim only once the word has held still for two frames.
      const at = await p.evaluate(async (word) => {
        const frame = () => new Promise((r) => requestAnimationFrame(r));
        const find = (scroll) => {
          const host = document.querySelector("article > #write, article > #source");
          const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
          for (let n; (n = walk.nextNode()); ) {
            const i = n.data.indexOf(word);
            if (i < 0) continue;
            if (scroll) n.parentElement.scrollIntoView({ block: "center" });
            const r = document.createRange();
            r.setStart(n, i + 1);
            r.setEnd(n, i + word.length - 1);
            const b = r.getBoundingClientRect();
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          }
        };
        let last = find(true);
        for (let tries = 0; tries < 60; tries++) {
          await frame();
          await frame();
          const now = find(false);
          if (now && last && now.x === last.x && now.y === last.y) return now;
          last = now ?? find(true);
        }
        return last;
      }, word);
      await p.mouse.click(at.x, at.y);
      // The caret lands on mouseup; let the editor finish handling the click before reading it.
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      return p.evaluate((word) => {
        const sel = getSelection();
        const text = sel.anchorNode?.textContent ?? "";
        const i = text.indexOf(word);
        return { ok: i >= 0 && sel.anchorOffset > i && sel.anchorOffset < i + word.length, text: text.slice(0, 80), offset: sel.anchorOffset };
      }, word);
    };
    for (const level of [4, -3]) {
      await p.keyboard.press("ControlOrMeta+0");
      for (let i = 0; i < Math.abs(level); i++) await p.keyboard.press(level > 0 ? "ControlOrMeta+=" : "ControlOrMeta+-");
      await p.waitForFunction((level) => window.session?.zoom === level, level);
      let hit = await clickWord("fields");
      assert.ok(hit.ok, `Rendered caret at ${level}: ${JSON.stringify(hit)}`);
      await p.keyboard.press("ControlOrMeta+/");
      await p.waitForSelector(".cm-content");
      hit = await clickWord("fields");
      assert.ok(hit.ok, `Source caret at ${level}: ${JSON.stringify(hit)}`);
      await p.keyboard.press("ControlOrMeta+/");
      await p.waitForSelector(".ProseMirror");
    }
    // Straight after a level change, with the same source editor still mounted.
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".cm-content");
    for (const level of [4, -3]) {
      await p.keyboard.press("ControlOrMeta+0");
      for (let i = 0; i < Math.abs(level); i++) await p.keyboard.press(level > 0 ? "ControlOrMeta+=" : "ControlOrMeta+-");
      await p.waitForFunction((level) => window.session?.zoom === level, level);
      const hit = await clickWord("fields");
      assert.ok(hit.ok, `Source caret right after zooming to ${level}: ${JSON.stringify(hit)}`);
    }
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".ProseMirror");
    // Export HTML comes out at 100%: the clone carries no zoom.
    await p.keyboard.press("ControlOrMeta+0");
    await p.keyboard.press("ControlOrMeta+=");
    await p.keyboard.press("ControlOrMeta+=");
    await p.waitForFunction(() => window.session?.zoom === 2);
    await p.evaluate(() => window.command("Export HTML"));
    await p.waitForFunction(() => window.exported?.cmd === "Export HTML");
    const body = await p.evaluate(() => window.exported.html.split("<body>")[1]);
    assert.match(body, /^<div[^>]*id="write"/);
    assert.doesNotMatch(body, /--zoom|zoom:/, "no zoom on the exported clone");
    await p.keyboard.press("ControlOrMeta+0");
    await p.waitForFunction(() => window.session?.zoom === 0);
    await p.setViewportSize({ width: 1280, height: 800 });
    // New file in the skill.
    await p.keyboard.press("ControlOrMeta+n");
    await p.fill(".naming", "references/notes.md");
    await p.press(".naming", "Enter");
    await p.locator(".node", { hasText: "notes.md" }).waitFor();
    assert.equal(await p.evaluate(() => "/skills/invoice-extractor/references/notes.md" in window.disk), false);
    await p.click(".ProseMirror");
    await p.keyboard.type("First note");
    await p.waitForTimeout(100);
    // History: checkpoint, change, compare, go back.
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    await p.waitForSelector(".view.history");
    assert.match(await p.locator(".steps").innerText(), /created\s+references\/notes\.md/);
    await p.fill(".cp-label", "first draft");
    await p.click("text=Save checkpoint");
    await p.locator(".checkpoints li", { hasText: "first draft" }).waitFor();
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.locator(".node", { hasText: "fields.md" }).click();
    await p.waitForSelector(".ProseMirror");
    await p.click(".ProseMirror h1");
    await p.keyboard.press(lineEnd);
    await p.keyboard.type(" list");
    await p.waitForTimeout(100);
    // The sidebar's Timeline tab lists versions, each with Compare with now (#44).
    await p.getByRole("tab", { name: "Timeline" }).click();
    await p.locator(".timeline .version", { hasText: "first draft" }).waitFor();
    await p.getByRole("tab", { name: "Files" }).click();
    await p.locator(".node", { hasText: "fields.md" }).waitFor();
    // History mode compares the checkpoint with now across the whole skill.
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    await p.locator(".checkpoints li", { hasText: "first draft" }).getByRole("button", { name: "Compare with now" }).click();
    await p.waitForSelector(".hm-side");
    assert.match(await p.locator(".ab-card").innerText(), /A\s+first draft[\s\S]*B\s+Now/);
    await p.waitForSelector(".hm-edit .side-diff");
    assert.match(await p.locator(".hm-bar").innerText(), /1 file changed · \+1 −1/);
    assert.match(await p.locator(".hm-crumb").innerText(), /references\/fields\.md/);
    assert.equal(await p.locator(".side-diff .line.a.del").first().innerText(), "1\n# Fields");
    assert.equal(await p.locator(".side-diff .line.b.add").first().innerText(), "1\n# Fields list");
    if (process.env.HISTORY_SCREENSHOT) await p.screenshot({ path: process.env.HISTORY_SCREENSHOT });
    // The Files tab marks what changed from A to B, and can hide the rest.
    await p.getByRole("tab", { name: /Files · 1 changed/ }).click();
    assert.match(await p.locator(".hm-files .st-M").innerText(), /^fields\.md\s+\+1\s+−1\s+M$/);
    assert.ok((await p.locator(".hm-files .st-same").count()) > 0);
    await p.locator(".hm-files .changed-only input").check();
    assert.equal(await p.locator(".hm-files .node.leaf").count(), 1);
    // Swap, and moving B onto A, change what's compared.
    await p.locator(".hm-head button", { hasText: "Swap" }).click();
    assert.match(await p.locator(".ab-card").innerText(), /A\s+Now[\s\S]*B\s+first draft/);
    await p.locator(".hm-head button", { hasText: "Swap" }).click();
    await p.getByRole("tab", { name: "Timeline" }).click();
    await p.getByRole("button", { name: "Set B to first draft" }).click();
    assert.match(await p.locator(".hm-bar").innerText(), /No files changed/);
    await p.getByRole("button", { name: "Set B to Now" }).click();
    // Review and Tests compare scores; with none saved yet they say so.
    await p.getByRole("button", { name: "Tests", exact: true }).click();
    await p.locator(".hm-tests", { hasText: "Neither version has test results" }).waitFor();
    await p.getByRole("button", { name: "Review", exact: true }).click();
    await p.locator(".hm-review", { hasText: "Not reviewed at this version." }).waitFor();
    await p.locator(".hm-head button", { hasText: "Exit" }).click();
    await p.waitForSelector(".hm-side", { state: "detached" });
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    await p.locator(".checkpoints li", { hasText: "first draft" }).getByRole("button", { name: "Restore" }).click();
    await p.waitForSelector("dialog.confirm[open]");
    await p.keyboard.press("Enter");
    await p.waitForSelector("dialog.confirm", { state: "detached" });
    await p.waitForFunction(() =>
      window.session.workspaces[0].docs.find((d) => d.path.endsWith("fields.md"))?.text === "# Fields\n\n- vendor\n- date\n",
    );
    assert.match(await p.locator(".steps li").first().innerText(), /restored first draft/);
    // Going back to an earlier change undoes the restore.
    await p.locator(".steps li", { hasText: "edited" }).first().getByRole("button", { name: "Go back here" }).click();
    await p.waitForFunction(() =>
      window.session.workspaces[0].docs.find((d) => d.path.endsWith("fields.md"))?.text.includes("Fields list"),
    );
    // History is stored outside the skill folder and survives a reload. Saving waits for
    // 800ms of quiet, so wait for the save itself rather than a fixed time.
    await p.waitForFunction(() => {
      const h = JSON.parse(sessionStorage.histories || "{}")["/skills/invoice-extractor"];
      return h?.steps.length === document.querySelectorAll(".steps li").length && h.versions.some((v) => v.label === "first draft");
    });
    await p.reload();
    await p.waitForSelector(".skill-switch");
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    await p.locator(".checkpoints li", { hasText: "first draft" }).waitFor();
    assert.match(await p.locator(".tree").innerText(), /references\/[\s\S]*SKILL\.md/);
    // An edit right after the reload adds to the restored history instead of replacing it.
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.locator(".node", { hasText: "fields.md" }).click();
    await p.locator(".ProseMirror").click();
    await p.keyboard.press("ControlOrMeta+End");
    await p.keyboard.type(" again");
    // Once the history holding this edit is saved, it must still have the checkpoint.
    await p.waitForFunction(() =>
      JSON.parse(sessionStorage.histories)["/skills/invoice-extractor"].steps.some((s) => s.after?.includes("again")),
    );
    assert.ok(await p.evaluate(() => JSON.parse(sessionStorage.histories)["/skills/invoice-extractor"].versions.some((v) => v.label === "first draft")));
    // Commit writes both files, clears the undo list and keeps the versions, adding one for the commit.
    await p.click(".side-actions .primary");
    await p.waitForSelector("dialog.confirm[open]");
    assert.match(await p.locator("#confirm-detail").innerText(), /The undo list \(\d+ changes\) is cleared; versions stay in History/);
    assert.match(await p.locator(".confirm-list").innerText(), /references\/notes\.md\s+new file/);
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.disk["/skills/invoice-extractor/references/notes.md"]?.includes("First note"));
    await p.waitForFunction(() => window.disk["/skills/invoice-extractor/references/fields.md"].includes("Fields list"));
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    await p.locator(".steps", { hasText: "No changes since the last commit" }).waitFor();
    await p.locator(".checkpoints li", { hasText: "Committed 2 files" }).waitFor();
    assert.ok(await p.locator(".checkpoints li", { hasText: "first draft" }).isVisible());
    await p.waitForFunction(() => {
      const h = JSON.parse(sessionStorage.histories)["/skills/invoice-extractor"];
      return h?.steps.length === 0 && h.versions.at(-1).kind === "commit" && h.versions.some((v) => v.label === "first draft");
    });
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    // Switch to a prompt file through the switcher, then flip back.
    await p.evaluate(() => (window.pickResult = { root: "/prompts/support-reply.txt", kind: "prompt" }));
    await p.keyboard.press("ControlOrMeta+p");
    await p.waitForSelector(".switcher");
    assert.match(await p.locator(".switcher .recent").innerText(), /invoice-extractor/);
    await p.locator(".switcher button", { hasText: "Open prompt file" }).click();
    await p.waitForSelector(".cm-content");
    assert.match(await p.locator(".skill-switch").innerText(), /support-reply\.txt/);
    assert.match(await p.locator("header .flip").innerText(), /invoice-extractor/);
    await p.keyboard.press("Control+Tab");
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("invoice-extractor"));
    await p.keyboard.press("Control+Tab");
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("support-reply"));
    // Unsaved work in one workspace survives switching away and back.
    await p.click(".cm-content");
    await p.keyboard.type("Hi! ");
    await p.keyboard.press("Control+Tab");
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("invoice-extractor"));
    await p.keyboard.press("ControlOrMeta+p");
    assert.match(await p.locator(".switcher .recent").innerText(), /1 unsaved/);
    await p.keyboard.press("Escape");
    await p.waitForSelector(".switcher", { state: "detached" });
    // Recovery: reload restores both workspaces and the unsaved text.
    await p.waitForFunction(() => window.session?.workspaces?.length === 2);
    await p.waitForTimeout(1200);
    await p.evaluate(() => (sessionStorage.launch = "[]"));
    await p.reload();
    await p.waitForSelector(".skill-switch");
    await p.keyboard.press("Control+Tab");
    await p.waitForSelector(".cm-content");
    assert.match(await p.locator(".cm-content").innerText(), /Hi! /);
    // Close skill shows Welcome with the recent list.
    await p.evaluate(() => window.command("Close Skill"));
    await p.waitForSelector(".welcome");
    assert.match(await p.locator(".welcome .recent").innerText(), /support-reply/);
    await p.locator(".welcome .recent .pick", { hasText: "invoice-extractor" }).click();
    await p.waitForSelector(".ProseMirror");
    // Settings.
    await p.keyboard.press("ControlOrMeta+,");
    await p.getByRole("heading", { name: "Settings" }).waitFor();
    assert.equal(await p.locator("section").isVisible(), false);
    await p.getByRole("tab", { name: "AI providers", exact: true }).click();
    const anthropic = p.getByRole("region", { name: "Anthropic API" });
    await anthropic.getByText("Not set up").waitFor();
    await anthropic.getByLabel("Anthropic API key").fill("sk-ant-test-9876");
    await anthropic.getByRole("button", { name: "Save key" }).click();
    await anthropic.getByText("Ready").waitFor();
    assert.equal(await anthropic.getByLabel("Anthropic API key").getAttribute("placeholder"), "Saved key …9876");
    assert.equal(await anthropic.getByLabel("Anthropic API key").inputValue(), "");
    await anthropic.getByRole("button", { name: "Test connection" }).click();
    await anthropic.getByText("Connected. 2 models available.").waitFor();
    const ollama = p.getByRole("region", { name: "Ollama (on this computer)" });
    await ollama.getByRole("button", { name: "Test connection" }).click();
    await ollama.getByText(/Is it running\?/).waitFor();
    const codex = p.getByRole("region", { name: "ChatGPT subscription (Codex)" });
    await codex.getByText("Ready").waitFor();
    await codex.getByRole("button", { name: "Test connection" }).click();
    await codex.getByText("Signed in and working (Codex default, 2.1s).").waitFor();
    const prefer = codex.getByRole("checkbox", { name: /even when an API key is saved/ });
    await prefer.check();
    await p.waitForFunction(() => sessionStorage.prefer === "1");
    assert.ok(await prefer.isChecked());
    // Each provider can be turned off and back on, keeping what it had.
    const codexSwitch = codex.getByRole("checkbox", { name: "Use ChatGPT subscription (Codex)" });
    assert.ok(await codexSwitch.isChecked());
    const pickAssistant = p.getByLabel("Assistant model");
    const gpt7Option = pickAssistant.locator("option", { hasText: "gpt-7 (no profile)" });
    await codexSwitch.uncheck();
    await codex.getByText("Off", { exact: true }).waitFor();
    await codex.getByText("Turned off. Dr Skilz won't run Codex, even for OpenAI models without an API key.").waitFor();
    assert.equal(await codex.getByRole("button", { name: "Test connection" }).count(), 0);
    assert.equal(await prefer.count(), 0);
    assert.match(await codex.getAttribute("class"), /\boff\b/);
    await p.waitForFunction(() => [...document.querySelectorAll("option")].find((o) => o.textContent === "gpt-7 (no profile)")?.disabled === true);
    assert.equal(await gpt7Option.isDisabled(), true, "Codex is off");
    await codexSwitch.check();
    await codex.getByText("Ready").waitFor();
    assert.ok(await prefer.isChecked(), "the prefer choice comes back");
    assert.equal(await gpt7Option.isDisabled(), false);
    const anthropicSwitch = anthropic.getByRole("checkbox", { name: "Use Anthropic API" });
    const opusOption = pickAssistant.locator("option", { hasText: "Claude Opus 5.5" });
    await anthropicSwitch.uncheck();
    await anthropic.getByText("Off", { exact: true }).waitFor();
    assert.equal(await anthropic.getByLabel("Anthropic API key").count(), 0);
    await anthropic.getByText(/ignores its key\. Your saved key is kept\./).waitFor();
    assert.equal(await opusOption.isDisabled(), true, "Claude models can't be picked");
    await anthropicSwitch.check();
    await anthropic.getByText("Ready").waitFor();
    assert.equal(await anthropic.getByLabel("Anthropic API key").getAttribute("placeholder"), "Saved key …9876");
    assert.equal(await opusOption.isDisabled(), false);
    const ollamaSwitch = ollama.getByRole("checkbox", { name: "Use Ollama (on this computer)" });
    await ollamaSwitch.uncheck();
    await ollama.getByText("Turned off. Dr Skilz won't contact Ollama at http://localhost:11434 or list its models.").waitFor();
    assert.equal(await ollama.getByLabel("Ollama address").count(), 0);
    await ollamaSwitch.check();
    assert.equal(await ollama.getByLabel("Ollama address").inputValue(), "http://localhost:11434");
    assert.equal(await p.evaluate(() => sessionStorage.disabled), "[]");
    // Saving a key and changing the preference ask for a fresh model list.
    assert.ok(await p.evaluate(() => window.catalogCalls.filter(([a, force]) => a === "refreshCatalog" && force).length >= 2));
    const prof = p.getByRole("region", { name: "Models" });
    const models = await prof.innerText();
    // Each row reads name, In, Out, details; profiled models come before unprofiled ones.
    assert.match(models, /Claude Opus 5\.5\s+\$4\s*in\s+\$20\s*out\s+from Anthropic's pricing page, 2026-12-16\s+Profile updated 2026-11-03/);
    assert.match(models, /Claude Haiku 5\.5\s+\$0\.10\s*in\s+\$0\.50\s*out\s+from the profile\s+Profile updated 2026-11-03/);
    assert.match(models, /OpenAI[\s\S]*GPT-6 Sol\s+Not verified\s+Profile updated 2026-12-16[\s\S]*gpt-7\s*no profile\s+Not verified/i);
    const openaiRows = prof.getByRole("list", { name: "OpenAI models" });
    await openaiRows.getByText("no profile").waitFor();
    // The columns line up across rows and across groups.
    const layout = await prof.evaluate((sec) => {
      const row = (name) => [...sec.querySelectorAll("li.model-row")].find((li) => li.querySelector(".model-name").textContent.startsWith(name));
      const box = (el) => el.getBoundingClientRect();
      const heads = [...sec.querySelectorAll(".model-head")];
      const names = ["Claude Opus 5.5", "Claude Haiku 5.5", "GPT-6 Sol", "gpt-7"];
      const rows = names.map(row);
      return {
        found: rows.map((r) => !!r),
        heads: heads.length,
        outRights: [
          ...rows.map((r) => box([...r.querySelectorAll(".model-price")].at(-1)).right),
          ...heads.map((h) => box(h.children[2]).right),
        ],
        inRights: [...rows.slice(0, 2).map((r) => box(r.querySelector(".model-price")).right), box(heads[0].children[1]).right],
        detailLefts: rows.slice(0, 3).map((r) => box(r.querySelector(".model-details")).left),
        gpt7Class: rows[3].className,
        margins: [rows[2], rows[3]].map((r) => getComputedStyle(r).marginTop),
      };
    });
    assert.deepEqual(layout.found, [true, true, true, true]);
    assert.equal(layout.heads, 2);
    const lined = (xs, what) => assert.ok(Math.max(...xs) - Math.min(...xs) <= 1, what + " line up: " + xs.join(", "));
    lined(layout.outRights, "Out cells");
    lined(layout.inRights, "In cells");
    lined(layout.detailLefts, "Details cells");
    // Unprofiled models are marked and set apart from the profiled ones.
    assert.match(layout.gpt7Class, /\bunprofiled\b/);
    assert.deepEqual(layout.margins, ["0px", "6px"]);
    // The list's colours come from the theme in every built-in theme.
    const themeColours = await prof.evaluate((sec) => {
      const root = document.documentElement;
      const was = root.dataset.theme;
      const probe = (v) => {
        const el = document.createElement("span");
        el.style.color = `var(${v})`;
        sec.append(el);
        const c = getComputedStyle(el).color;
        el.remove();
        return c;
      };
      const out = {};
      for (const t of ["Sage", "Paper", "Graphite", "Midnight", "Espresso"]) {
        root.dataset.theme = t;
        out[t] = {
          details: getComputedStyle(sec.querySelector(".model-details")).color,
          muted: probe("--muted"),
          price: getComputedStyle(sec.querySelector(".model-price:not(.note)")).color,
          ink: probe("--ink"),
        };
      }
      root.dataset.theme = was;
      return out;
    });
    for (const [t, c] of Object.entries(themeColours)) {
      assert.equal(c.details, c.muted, t + ": details use --muted");
      assert.equal(c.price, c.ink, t + ": prices use --ink");
    }
    assert.ok(new Set(Object.values(themeColours).map((c) => c.ink)).size > 1, "themes change the colours");
    // When the list is narrow (here: a smaller window with the assistant open), details move under the name.
    await p.setViewportSize({ width: 1100, height: 800 });
    const narrow = await prof.evaluate((sec) => {
      const li = sec.querySelector("li.model-row");
      const name = li.querySelector(".model-name").getBoundingClientRect();
      const details = li.querySelector(".model-details").getBoundingClientRect();
      return { nameWidth: name.width, sameLeft: Math.abs(name.left - details.left) <= 1, below: details.top >= name.bottom - 1 };
    });
    await p.setViewportSize({ width: 1280, height: 800 });
    assert.ok(narrow.nameWidth > 120, "names keep room: " + narrow.nameWidth);
    assert.ok(narrow.sameLeft && narrow.below, "details sit under the name: " + JSON.stringify(narrow));
    // The assistant dropdown lists every model, grouped, and an unprofiled one can be chosen.
    const pickModel = p.getByLabel("Assistant model");
    assert.deepEqual(await pickModel.locator("optgroup").evaluateAll((g) => g.map((x) => x.label)), ["Claude", "OpenAI"]);
    const gpt7 = pickModel.locator("option", { hasText: "gpt-7 (no profile)" });
    assert.equal(await gpt7.isDisabled(), false, "Codex is ready");
    await pickModel.selectOption("gpt-7");
    await p.waitForFunction(() => window.session.assistantModel === "gpt-7");
    await pickModel.selectOption("claude-opus-5-5");
    await p.waitForFunction(() => window.session.assistantModel === "claude-opus-5-5");
    await prof.getByRole("button", { name: "Check for new models and profiles" }).click();
    await prof.getByText("Updated profiles: claude-opus-5-5. 4 models listed. Couldn't reach OpenAI API. Showing the last list from 2026-12-15.").waitFor();
    await p.getByRole("tab", { name: "About", exact: true }).click();
    await p.getByText("Version 1.2.3").waitFor();
    await p.getByRole("button", { name: "Check for updates" }).click();
    await p.locator('[role="status"]').filter({ hasText: "Dr Skilz is up to date." }).waitFor();
    await p.keyboard.press("Escape");
    await p.waitForSelector(".ProseMirror");
    // The title-bar button shows and hides the assistant.
    const panel = p.getByRole("complementary", { name: "Assistant" });
    const toggle = p.locator('header [aria-label="Assistant"]');
    assert.ok(await toggle.isVisible());
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await toggle.click();
    await panel.waitFor({ state: "detached" });
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    await p.waitForFunction(() => window.session.assistant === false);
    await toggle.click();
    await panel.waitFor();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    // Its left edge resizes it, with the keyboard or the mouse, and the width is kept.
    const handle = p.locator('[aria-label="Resize assistant"]');
    const panelWidth = async () => Math.round((await panel.boundingBox()).width);
    assert.equal(await panelWidth(), 360);
    assert.equal(await handle.getAttribute("aria-valuemin"), "280");
    assert.equal(await handle.getAttribute("aria-valuemax"), "768");
    assert.equal(await handle.getAttribute("aria-valuenow"), "360");
    await handle.focus();
    await p.keyboard.press("ArrowLeft");
    await p.keyboard.press("ArrowLeft");
    assert.equal(await panelWidth(), 400);
    await p.waitForFunction(() => window.session.assistantWidth === 400);
    await handle.dblclick();
    await p.waitForFunction(() => window.session.assistantWidth === 360);
    assert.equal(await panelWidth(), 360);
    const hb = await handle.boundingBox();
    await p.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await p.mouse.down();
    // Far past the left edge: the panel stops at 60% of the 1280px window.
    await p.mouse.move(0, hb.y + hb.height / 2, { steps: 5 });
    await p.mouse.up();
    assert.equal(await panelWidth(), Math.floor(1280 * 0.6));
    await p.waitForFunction(() => window.session.assistantWidth === 768);
    await handle.dblclick();
    await p.waitForFunction(() => window.session.assistantWidth === 360);
    // With the assistant's provider turned off (and no subscription for it), the note says so.
    const toggleProvider = async (name, on) => {
      await p.keyboard.press("ControlOrMeta+,");
      await p.getByRole("tab", { name: "AI providers", exact: true }).click();
      const sw = p.getByRole("region", { name }).getByRole("checkbox", { name: "Use " + name });
      if (on) await sw.check();
      else await sw.uncheck();
      await p.waitForFunction((v) => JSON.parse(sessionStorage.disabled || "[]").includes("anthropic") === v, !on);
      await p.keyboard.press("Escape");
      await p.waitForSelector(".ProseMirror");
    };
    await toggleProvider("Anthropic API", false);
    await panel.locator(".assistant-note", { hasText: "The assistant runs on Claude Opus 5.5, but its provider is turned off in Settings." }).waitFor();
    assert.equal(await panel.locator(".assistant-note button", { hasText: "Open settings" }).count(), 1);
    await toggleProvider("Anthropic API", true);
    await panel.locator(".assistant-note").waitFor({ state: "detached" });
    // Assistant: suggestions with reasons, accept one; snippets insert or replace a file.
    assert.equal(await panel.locator(".assistant-note").count(), 0, "provider is set up");
    await p.locator(".node", { hasText: "SKILL.md" }).click();
    await panel.getByRole("button", { name: "Suggest improvements" }).click();
    await panel.locator(".card").first().waitFor();
    assert.equal(await panel.locator(".card").count(), 2);
    if (process.env.ASSISTANT_SCREENSHOT) await p.screenshot({ path: process.env.ASSISTANT_SCREENSHOT });
    assert.match(await panel.locator(".msg.assistant").last().innerText(), /found 2 things[\s\S]*Claude Opus 5\.5 · 1\.5s · \$0\.0080/);
    assert.match(await p.evaluate(() => window.lastChat.system), /run on Claude Opus 5\.5/);
    await panel.locator(".card", { hasText: "Reword" }).getByRole("button", { name: "Use rewrite" }).click();
    await p.waitForFunction(() =>
      window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text.includes("Return vendor, date and total as JSON."),
    );
    await p.locator("header .crumb b").waitFor();
    await panel.locator(".card", { hasText: "Remove" }).getByRole("button", { name: "Remove it" }).click();
    await panel.getByText("This text changed since the suggestion was made.").waitFor();
    // The target model changes the guidance the assistant follows.
    await panel.getByLabel("Model this skill is written for").selectOption("claude-haiku-5-5");
    await panel.getByLabel("Ask the assistant").fill("Should it answer in English?");
    await p.keyboard.press("Enter");
    await panel.locator(".snippet").waitFor();
    // Copy puts the snippet on the clipboard through main and flips to "Copied" for 1.5s (#26).
    const snippet = panel.locator(".snippet").last();
    await snippet.getByRole("button", { name: "Copy", exact: true }).click();
    await p.waitForFunction(() => window.copied === "Always answer in English.");
    await snippet.getByRole("button", { name: "Copied", exact: true }).waitFor();
    assert.equal(await p.locator(".notice").count(), 0);
    await snippet.getByRole("button", { name: "Copy", exact: true }).waitFor({ timeout: 2500 });
    // A failed copy shows a plain message, not the raw error.
    await p.evaluate(() => (window.failCopy = true));
    await snippet.getByRole("button", { name: "Copy", exact: true }).click();
    const copyNotice = p.locator(".notice");
    await copyNotice.waitFor();
    const onMac = await p.evaluate(() => window.drskilz.mac);
    assert.equal(await copyNotice.evaluate((n) => n.firstChild.textContent), `Couldn't copy to the clipboard. Select the text and press ${onMac ? "⌘C" : "Ctrl+C"}.`);
    assert.doesNotMatch(await copyNotice.innerText(), /NotAllowedError/);
    assert.equal(await snippet.getByRole("button", { name: "Copy", exact: true }).count(), 1, "button stays in its normal state");
    await copyNotice.getByRole("button", { name: "Dismiss" }).click();
    assert.equal(await p.locator(".notice").count(), 0);
    await p.evaluate(() => (window.failCopy = false));
    assert.match(await p.evaluate(() => window.lastChat.system), /run on Claude Haiku 5\.5[\s\S]*Be explicit/);
    assert.match(await p.evaluate(() => window.lastChat.messages.at(-1).content), /Open file: SKILL\.md[\s\S]*Should it answer in English\?$/);
    await panel.getByRole("button", { name: "Make it shorter" }).click();
    await panel.getByRole("button", { name: "Replace references/fields.md" }).click();
    await p.waitForFunction(() =>
      window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("fields.md"))?.text === "# Fields\n\nvendor, date\n",
    );
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    assert.match(await p.locator(".steps li").first().innerText(), /Assistant\s+replaced by the assistant/);
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    // Chats (#18): New chat, the Chats list, reopen, restart, archive and delete.
    const newChatButton = panel.getByRole("button", { name: "New chat", exact: true });
    const chatsButton = panel.getByRole("button", { name: "Chats", exact: true });
    const chatsPop = panel.getByRole("dialog", { name: "Chats" });
    const chatRows = chatsPop.locator(".chat-rows:not(.archived) > li");
    const storedChats = (key) => p.evaluate((k) => JSON.parse(sessionStorage.chats || "{}")[k] ?? null, key);
    const SKILL_ROOT = "/skills/invoice-extractor";
    await p.waitForFunction((k) => JSON.parse(sessionStorage.chats || "{}")[k]?.chats[0]?.entries.length === 6, SKILL_ROOT);
    assert.equal((await storedChats(SKILL_ROOT)).chats[0].title, "Suggest improvements to SKILL.md");
    assert.equal(await chatsButton.getAttribute("aria-haspopup"), "dialog");
    assert.equal(await chatsButton.getAttribute("aria-expanded"), "false");
    // New chat clears the log and the cards, keeps a typed draft, and the next question sends no earlier turns.
    assert.ok(await panel.locator(".card").count() > 0, "a card is showing");
    await panel.getByLabel("Ask the assistant").fill("How do I write a rubric?");
    await newChatButton.click();
    assert.equal(await panel.locator(".msg").count(), 0);
    assert.equal(await panel.locator(".card").count(), 0);
    await panel.getByText("Ask anything about this skill, or select text first to ask about just that part.").waitFor();
    assert.equal(await panel.getByLabel("Ask the assistant").inputValue(), "How do I write a rubric?", "the draft is kept");
    assert.ok(await newChatButton.isDisabled());
    assert.equal(await newChatButton.getAttribute("title"), "This chat is already empty");
    await panel.getByLabel("Ask the assistant").press("Enter");
    await panel.locator(".msg.assistant:not(.thinking)").waitFor();
    assert.deepEqual(await p.evaluate(() => window.lastChat.messages.map((m) => m.role)), ["user"], "no earlier turns are sent");
    assert.ok(await newChatButton.isEnabled());
    // The list: newest first, with message counts; the open chat is marked.
    await chatsButton.click();
    await chatsPop.waitFor();
    assert.equal(await chatsButton.getAttribute("aria-expanded"), "true");
    assert.equal(await chatsPop.locator("h3").innerText(), "Chats");
    assert.deepEqual(await chatRows.locator(".chat-title").allInnerTexts(), ["How do I write a rubric?", "Suggest improvements to SKILL.md"]);
    assert.match(await chatRows.nth(0).innerText(), /2 messages · Just now/);
    assert.match(await chatRows.nth(1).innerText(), /6 messages · Just now/);
    assert.equal(await chatRows.nth(0).locator(".chat-pick").getAttribute("aria-current"), "true");
    assert.equal(await chatRows.nth(1).locator(".chat-pick").getAttribute("aria-current"), null);
    assert.equal(await chatsPop.getByText("Show archived", { exact: false }).count(), 0, "nothing archived");
    // Reopening the older chat restores its messages, without its cards.
    await chatRows.nth(1).locator(".chat-pick").click();
    await chatsPop.waitFor({ state: "detached" });
    assert.equal(await panel.locator(".msg").count(), 6);
    assert.equal(await panel.locator(".card").count(), 0);
    assert.match(await panel.locator(".msg.user").first().innerText(), /Suggest improvements to SKILL\.md/);
    // Escape closes the list and puts the focus back on Chats; so does a click outside it.
    await chatsButton.click();
    await chatsPop.waitFor();
    await p.keyboard.press("Escape");
    await chatsPop.waitFor({ state: "detached" });
    await p.waitForFunction(() => document.activeElement?.classList.contains("chats-toggle"));
    await chatsButton.click();
    await chatsPop.waitFor();
    await panel.locator(".ask").click({ position: { x: 8, y: 4 } });
    await chatsPop.waitFor({ state: "detached" });
    // After a restart, the chat that was open is open again, and both are listed.
    await p.waitForFunction((k) => {
      const s = JSON.parse(sessionStorage.chats)[k];
      return s.chats.find((c) => c.id === s.open)?.title === "Suggest improvements to SKILL.md";
    }, SKILL_ROOT);
    // Let the edit history from "Replace references/fields.md" save first, so the reload keeps it.
    await p.waitForFunction((k) => JSON.parse(sessionStorage.histories || "{}")[k]?.steps.some((s) => s.label === "replaced by the assistant"), SKILL_ROOT);
    await p.reload();
    await p.waitForSelector(".skill-switch");
    await p.locator(".node", { hasText: "SKILL.md" }).click();
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.waitForFunction(() => document.querySelectorAll(".assistant .msg").length === 6);
    assert.match(await panel.locator(".msg.user").first().innerText(), /Suggest improvements to SKILL\.md/);
    await chatsButton.click();
    assert.equal(await chatRows.count(), 2);
    // Archive hides a chat; Show archived lists it, and Unarchive brings it back.
    await chatsPop.getByRole("button", { name: 'Archive "How do I write a rubric?"' }).click();
    assert.deepEqual(await chatRows.locator(".chat-title").allInnerTexts(), ["Suggest improvements to SKILL.md"]);
    const showArchived = chatsPop.getByLabel("Show archived (1)");
    await showArchived.check();
    await chatsPop.getByRole("heading", { name: "Archived" }).waitFor();
    const archivedRows = chatsPop.locator(".chat-rows.archived > li");
    assert.match(await archivedRows.innerText(), /How do I write a rubric\?\s*2 messages/);
    await p.waitForFunction((k) => JSON.parse(sessionStorage.chats)[k].chats.some((c) => c.archived), SKILL_ROOT);
    await chatsPop.getByRole("button", { name: 'Unarchive "How do I write a rubric?"' }).click();
    assert.equal(await chatRows.count(), 2);
    assert.equal(await chatsPop.getByText("Show archived", { exact: false }).count(), 0);
    // Opening an archived chat brings it back to the list.
    await chatsPop.getByRole("button", { name: 'Archive "How do I write a rubric?"' }).click();
    await chatsPop.getByLabel("Show archived (1)").check();
    await archivedRows.locator(".chat-pick").click();
    await chatsPop.waitFor({ state: "detached" });
    assert.equal(await panel.locator(".msg").count(), 2);
    await chatsButton.click();
    assert.equal(await chatRows.count(), 2);
    assert.equal(await chatRows.nth(0).locator(".chat-pick").getAttribute("aria-current"), "true");
    // Delete asks first: Cancel keeps the chat, Delete chat removes it for good.
    await chatsPop.getByRole("button", { name: 'Delete "How do I write a rubric?"' }).click();
    const confirmDialog = p.locator("dialog.confirm[open]");
    await confirmDialog.waitFor();
    assert.equal(await p.locator("#confirm-title").innerText(), 'Delete "How do I write a rubric?"?');
    assert.equal(await p.locator("#confirm-detail").innerText(), "Its messages are removed for good. This can't be undone.");
    assert.ok(await confirmDialog.getByRole("button", { name: "Cancel" }).evaluate((b) => b === document.activeElement), "Cancel has the focus");
    await confirmDialog.getByRole("button", { name: "Cancel" }).click();
    await confirmDialog.waitFor({ state: "detached" });
    await chatsPop.waitFor();
    assert.equal(await chatRows.count(), 2);
    await chatsPop.getByRole("button", { name: 'Delete "How do I write a rubric?"' }).click();
    await confirmDialog.getByRole("button", { name: "Delete chat" }).click();
    await confirmDialog.waitFor({ state: "detached" });
    await chatsPop.waitFor();
    assert.deepEqual(await chatRows.locator(".chat-title").allInnerTexts(), ["Suggest improvements to SKILL.md"]);
    await p.waitForFunction((k) => JSON.parse(sessionStorage.chats)[k].chats.length === 1, SKILL_ROOT);
    assert.equal((await storedChats(SKILL_ROOT)).chats[0].title, "Suggest improvements to SKILL.md");
    // The deleted chat was open, so the panel is on an empty new chat.
    await panel.getByText("Ask anything about this skill, or select text first to ask about just that part.").waitFor();
    await p.keyboard.press("Escape");
    await chatsPop.waitFor({ state: "detached" });
    // While a reply is pending, New chat and every list action are off; the reply lands in the chat it was asked in.
    await p.evaluate(() => {
      window.holdChat = new Promise((r) => (window.releaseChat = r));
    });
    await panel.getByLabel("Ask the assistant").fill("Is this held?");
    await panel.getByLabel("Ask the assistant").press("Enter");
    await panel.locator(".msg.thinking").waitFor();
    assert.ok(await newChatButton.isDisabled());
    assert.equal(await newChatButton.getAttribute("title"), "Wait for the reply first");
    await chatsButton.click();
    await chatsPop.waitFor();
    assert.equal(await chatRows.count(), 2);
    for (const b of await chatsPop.locator(".chat-rows button").all()) {
      assert.ok(await b.isDisabled(), "list actions are off while asking");
      assert.equal(await b.getAttribute("title"), "Wait for the reply first");
    }
    await p.evaluate(() => {
      window.releaseChat();
      window.holdChat = null;
    });
    await panel.locator(".msg.thinking").waitFor({ state: "detached" });
    assert.equal(await chatsPop.locator(".chat-rows button:disabled").count(), 0);
    assert.match(await chatRows.nth(0).innerText(), /Is this held\?\s*2 messages/);
    await p.waitForFunction((k) => JSON.parse(sessionStorage.chats)[k].chats.find((c) => c.title === "Is this held?")?.entries.length === 2, SKILL_ROOT);
    await p.keyboard.press("Escape");
    await chatsPop.waitFor({ state: "detached" });
    await p.waitForFunction(() => document.activeElement?.classList.contains("chats-toggle"));
    // The toggle already had focus, so let the frame that refocuses it run before focus moves on.
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
    // At the 280px minimum, the header's buttons stay inside the panel on one line, and nothing overflows.
    await handle.focus();
    for (let i = 0; i < 6; i++) await p.keyboard.press("ArrowRight");
    assert.equal(await panelWidth(), 280);
    const fit = await panel.evaluate((a) => {
      const box = a.getBoundingClientRect();
      const head = a.querySelector(".assistant-head");
      const buttons = [...head.querySelectorAll(".chat-buttons button")].map((b) => b.getBoundingClientRect());
      return {
        inside: buttons.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5),
        sameLine: buttons.every((r) => Math.abs(r.top - buttons[0].top) < 1),
        sized: buttons.every((r) => r.width >= 24),
        overflow: head.scrollWidth > head.clientWidth + 1 || a.scrollWidth > a.clientWidth + 1,
        select: Math.round(head.querySelector("select").getBoundingClientRect().width),
      };
    });
    const { select: selectWidth, ...fits } = fit;
    assert.deepEqual(fits, { inside: true, sameLine: true, sized: true, overflow: false }, JSON.stringify(fit));
    assert.ok(selectWidth >= 60, "the model picker keeps room for a short name: " + selectWidth);
    await chatsButton.click();
    const chatsBox = await chatsPop.boundingBox(),
      narrowPanel = await panel.boundingBox();
    assert.ok(chatsBox.x >= narrowPanel.x && chatsBox.x + chatsBox.width <= narrowPanel.x + narrowPanel.width + 0.5, "the list fits in the panel");
    await p.keyboard.press("Escape");
    await handle.dblclick();
    await p.waitForFunction(() => window.session.assistantWidth === 360);
    // Review: a scorecard worked out from the checklist, and comments whose fixes were checked.
    await p.locator(".node", { hasText: "SKILL.md" }).click();
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await p.getByRole("button", { name: "Review SKILL.md" }).click();
    await p.locator(".scorecard").waitFor();
    // One of three Clarity checks fails: Clarity 3.7, the other four areas 5, overall 4.7.
    assert.equal(await p.locator(".scorecard .overall b").innerText(), "4.7");
    // Every block of a meter sits on the same line, whatever its colour (#27).
    const meters = await p.locator(".scorecard .bar").evaluateAll((bars) =>
      bars.map((bar) => [...bar.querySelectorAll("i")].map((i) => {
        const r = i.getBoundingClientRect();
        return { cls: i.className, top: Math.round(r.top), height: Math.round(r.height), marginTop: getComputedStyle(i).marginTop };
      })),
    );
    assert.ok(meters.length >= 2, "the scorecard has meters");
    assert.ok(meters.flat().some((b) => b.cls.includes("on warn")), "an amber meter is shown");
    assert.ok(meters.flat().some((b) => b.cls.includes("on good")), "a green meter is shown");
    assert.ok(meters.some((blocks) => blocks.some((b) => !b.cls.includes("on"))), "a meter has empty blocks");
    for (const blocks of meters) {
      assert.deepEqual(new Set(blocks.map((b) => b.top)).size, 1, `meter blocks share a top edge: ${JSON.stringify(blocks)}`);
      assert.deepEqual(new Set(blocks.map((b) => b.height)).size, 1, `meter blocks share a height: ${JSON.stringify(blocks)}`);
      for (const b of blocks.filter((b) => b.cls.includes("on"))) assert.equal(b.marginTop, "0px", `filled block ${b.cls} has no top margin`);
    }
    assert.equal(await p.locator(".scorecard .overall b").getAttribute("class"), "good");
    assert.equal(await p.locator(".scorecard .overall b").evaluate((b) => getComputedStyle(b).marginTop), "0px", "the overall score doesn't move with its colour");
    assert.match(await p.locator(".scorecard").innerText(), /out of 5 for Claude Haiku 5\.5[\s\S]*Clarity[\s\S]*3\.7 · 2 of 3 checks pass[\s\S]*Consistency/);
    assert.match(await p.evaluate(() => window.lastChat.messages.at(-1).content), /for Claude Haiku 5\.5[\s\S]*desc-when/);
    await p.locator(".checklist summary").click();
    assert.match(await p.locator(".checklist li.bad").innerText(), /✗\s*Clarity\s*The file says what the result should be/);
    // Score history (#33): the first review is one row with no change, and there's no chart yet.
    const history = p.locator(".view.review .score-history");
    const historyRows = history.locator(".history-list tbody tr");
    await history.waitFor();
    assert.equal(await history.locator("h3").textContent(), "Score history");
    assert.equal(await historyRows.count(), 1);
    assert.match(await historyRows.first().innerText(), /4\.7\s+—\s+Claude Haiku 5\.5/);
    await history.getByText("One review so far. Review again after changing the file to see the trend.").waitFor();
    assert.equal(await history.locator("svg").count(), 0, "no chart for one review");
    assert.deepEqual(await history.locator(".history-list th").allInnerTexts(), ["When", "Score", "Change", "Written for", "Reviewed by"]);
    assert.ok(
      await history.evaluate((h) => h.compareDocumentPosition(document.querySelector(".comments-head")) & Node.DOCUMENT_POSITION_FOLLOWING),
      "the score history sits above the comments",
    );
    // Reviewing the same text again sends nothing and gives the same result.
    const lastSent = await p.evaluate(() => JSON.stringify(window.lastChat));
    await p.getByRole("button", { name: "Review again" }).click();
    await p.getByText("no changes since the last review, so nothing was sent").waitFor();
    assert.equal(await p.evaluate(() => JSON.stringify(window.lastChat)), lastSent);
    assert.equal(await p.locator(".scorecard .overall b").innerText(), "4.7");
    assert.equal(await historyRows.count(), 1, "a review of unchanged text adds no history");
    // The review saved a version, and History mode shows its score beside A's (#44).
    await p.keyboard.press("ControlOrMeta+Shift+H");
    await p.waitForSelector(".hm-review");
    assert.equal(await p.locator(".hm-score.b strong").innerText(), "4.7");
    assert.match(await p.locator(".hm-table").innerText(), /Overall\s+\S+\s+4\.7/);
    assert.match(await p.locator(".hm-timeline").innerText(), /R 4\.7/);
    await p.keyboard.press("ControlOrMeta+Shift+H");
    await p.waitForSelector(".hm-side", { state: "detached" });
    await p.locator(".view.review .score-history").waitFor();
    // Review comments are listed with their status and shown beside the text in the editor.
    const skillText = () =>
      p.evaluate(() => window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text);
    const reviewRow = p.locator(".comments .card");
    assert.match(await reviewRow.innerText(), /Important[\s\S]*Say what shape the JSON has\.[\s\S]*Open/);
    // A wider window leaves room for the margin beside the text with the assistant open.
    await p.setViewportSize({ width: 1600, height: 900 });
    await p.locator(".comments-head").getByRole("button", { name: "Show in editor" }).click();
    const mark = p.locator("#write .review-mark.high");
    await mark.waitFor();
    assert.equal(await mark.innerText(), "Return vendor, date and total as JSON.");
    const margin = p.getByRole("complementary", { name: "Review comments" });
    const bubble = margin.locator(".bubbles .bubble");
    await bubble.waitFor();
    assert.equal(await bubble.count(), 1);
    assert.match(await bubble.innerText(), /Important[\s\S]*Say what shape the JSON has\./);
    assert.deepEqual(await bubble.getByRole("button").allInnerTexts(), ["Accept", "Reject", "Discuss"]);
    assert.equal(await p.getByRole("button", { name: "Comments (1)" }).getAttribute("aria-pressed"), "true");
    const [markBox, bubbleBox, marginBox, panelBox] = await Promise.all([mark.boundingBox(), bubble.boundingBox(), margin.boundingBox(), panel.boundingBox()]);
    assert.ok(Math.abs(bubbleBox.y - markBox.y) <= 40, `bubble beside its text: ${bubbleBox.y} vs ${markBox.y}`);
    assert.ok(markBox.x + markBox.width <= marginBox.x, "the margin is beside the text");
    assert.ok(marginBox.x + marginBox.width <= panelBox.x + 1, "the margin stays clear of the assistant");
    // Zoomed, the bubble keeps lining up with its mark and the assistant stays at 100%.
    const lineUp = async (markLoc, at, what) => {
      const gap = async () => {
        const [m, b] = await Promise.all([markLoc.first().boundingBox(), at().boundingBox()]);
        return b.y - m.y;
      };
      const flat = await gap();
      const panelAt100 = await panel.boundingBox();
      await p.keyboard.press("ControlOrMeta+=");
      await p.keyboard.press("ControlOrMeta+=");
      await p.waitForFunction(() => window.session?.zoom === 2);
      await p.waitForTimeout(150);
      const zoomedGap = await gap();
      assert.ok(Math.abs(zoomedGap - flat) <= 4, `${what} lines up at +2: ${zoomedGap} vs ${flat}`);
      assert.deepEqual(await panel.boundingBox(), panelAt100, "the assistant isn't zoomed");
      await p.keyboard.press("ControlOrMeta+0");
      await p.waitForFunction(() => window.session?.zoom === 0);
      await p.waitForTimeout(150);
    };
    await lineUp(mark, () => bubble, "Rendered bubble");
    if (process.env.REVIEW_SCREENSHOT) await p.screenshot({ path: process.env.REVIEW_SCREENSHOT });
    // Discuss opens the assistant and fills in the question without sending it.
    const chatBefore = await p.evaluate(() => JSON.stringify(window.lastChat));
    await toggle.click();
    await panel.waitFor({ state: "detached" });
    await bubble.getByRole("button", { name: "Discuss" }).click();
    await panel.waitFor();
    await p.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask the assistant");
    assert.ok(await panel.isVisible());
    assert.match(
      await panel.getByLabel("Ask the assistant").inputValue(),
      /^About this review comment on "Return vendor, date and total as JSON\.": Say what shape the JSON has\. Suggested rewrite: "Return vendor, date and total as one JSON object\."\./,
    );
    assert.equal(await p.evaluate(() => JSON.stringify(window.lastChat)), chatBefore, "nothing was sent");
    await panel.getByLabel("Ask the assistant").fill("");
    // Accept applies the rewrite, records it in History and closes the margin.
    await bubble.getByRole("button", { name: "Accept" }).click();
    await p.waitForFunction(() =>
      window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text.includes("one JSON object"),
    );
    await margin.waitFor({ state: "detached" });
    await p.waitForSelector(".ProseMirror");
    assert.equal(await p.locator(".review-mark").count(), 0);
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    assert.match(await p.locator(".steps li").first().innerText(), /Assistant\s+accepted review comment/);
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await p.getByText("The file changed since this review.").waitFor();
    assert.equal(await p.getByText("The file changed since this review.").evaluate((el) => getComputedStyle(el).marginTop), "10px", "the stale warning keeps its gap");
    assert.match(await reviewRow.innerText(), /Accepted/);
    // Reviewing after an accepted fix adds a point, newest first, and the charts appear.
    let rowsBefore = await historyRows.count();
    await p.getByRole("button", { name: "Review again" }).click();
    await historyRows.nth(rowsBefore).waitFor();
    assert.equal(await historyRows.count(), rowsBefore + 1);
    assert.match(await historyRows.first().locator(".change").innerText(), /^(\+\d\.\d|0\.0)$/, "accepting a fix doesn't lower the score");
    let overallChart = history.getByRole("img", { name: `Overall score over ${rowsBefore + 1} reviews` });
    assert.equal(await overallChart.locator("circle").count(), rowsBefore + 1, "a dot per review");
    assert.deepEqual(await history.locator(".history-areas figcaption").allInnerTexts().then((t) => t.map((x) => x.replace(/\s*\d\.\d$/, ""))), [
      "Clarity",
      "Consistency",
      "Token efficiency",
      "Description",
      "Fit for target",
    ]);
    assert.equal(await history.locator(".history-areas svg[role=img]").count(), 5);
    assert.equal(await history.getByText("One review so far.", { exact: false }).count(), 0);
    const linesBefore = await overallChart.locator("polyline").count();
    assert.equal(await overallChart.locator(".setup-break").count(), 0);
    // In Source mode too: review again, find the mark, see the dots in a narrow pane, reject and restore.
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.waitForSelector(".ProseMirror");
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".cm-content");
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    // A review for another target model starts fresh.
    rowsBefore = await historyRows.count();
    await p.locator(".view.review").getByLabel("Written for").selectOption("claude-opus-5-5");
    await p.getByRole("button", { name: "Review again" }).click();
    const titleRow = reviewRow.filter({ hasText: "Name what it extracts in the title." });
    await titleRow.waitFor();
    // In the score history it's a new setup: no change figure, and the chart's line breaks at a marker.
    assert.equal(await historyRows.count(), rowsBefore + 1);
    assert.match(await historyRows.first().innerText(), /—\s+Claude Opus 5\.5\s+Claude/);
    assert.equal(await historyRows.first().locator(".change").getAttribute("title"), "New setup, not compared");
    overallChart = history.getByRole("img", { name: `Overall score over ${rowsBefore + 1} reviews` });
    assert.equal(await overallChart.locator(".setup-break").count(), 1);
    assert.match(await overallChart.locator(".setup-break title").textContent(), /^New setup: written for Claude Opus 5\.5, reviewed by .+, checklist \d+$/);
    assert.equal(await overallChart.locator("polyline").count(), linesBefore + 1);
    assert.equal(await overallChart.locator("circle").count(), rowsBefore + 1);
    if (process.env.REVIEW_SCREENSHOT) await history.screenshot({ path: process.env.REVIEW_SCREENSHOT.replace(/(\.\w+)$/, "-history$1") });
    await p.locator(".view.review").getByLabel("Written for").selectOption("claude-haiku-5-5");
    assert.match(await titleRow.innerText(), /Worth fixing[\s\S]*Open/);
    await titleRow.getByRole("button", { name: "Show in editor" }).click();
    const sourceMark = p.locator(".cm-content .review-mark");
    await sourceMark.first().waitFor();
    assert.equal((await sourceMark.allInnerTexts()).join(""), "# Invoice extractor");
    assert.equal(await p.locator(".crumbs").getByRole("button", { name: /^Notes \(/ }).count(), 0, "no test notes on SKILL.md");
    assert.equal(await p.getByRole("complementary", { name: "Test notes" }).count(), 0);
    await bubble.waitFor();
    assert.match(await bubble.innerText(), /Worth fixing[\s\S]*Name what it extracts/);
    await lineUp(sourceMark, () => bubble, "Source bubble");
    // Widening the assistant to its limit narrows the editor: the margin becomes a gutter of dots.
    const hb2 = await handle.boundingBox();
    await p.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
    await p.mouse.down();
    await p.mouse.move(0, hb2.y + hb2.height / 2, { steps: 5 });
    await p.mouse.up();
    const dot = margin.locator(".review-dot");
    await dot.waitFor();
    assert.ok((await margin.boundingBox()).width < 40, "the margin collapses to a gutter");
    await lineUp(sourceMark, () => dot, "Source dot");
    assert.equal(await dot.getAttribute("aria-label"), "Worth fixing: Name what it extracts in the title.");
    await dot.click();
    const popover = p.locator(".review-popover .bubble");
    await popover.waitFor();
    assert.match(await popover.innerText(), /Worth fixing[\s\S]*Name what it extracts/);
    if (process.env.REVIEW_SCREENSHOT) await p.screenshot({ path: process.env.REVIEW_SCREENSHOT.replace(/(\.\w+)$/, "-narrow$1") });
    assert.ok((await popover.boundingBox()).x + (await popover.boundingBox()).width <= (await panel.boundingBox()).x, "the popover stays clear of the assistant");
    await p.keyboard.press("Escape");
    await popover.waitFor({ state: "detached" });
    await handle.dblclick();
    await p.waitForFunction(() => window.session.assistantWidth === 360);
    await bubble.waitFor();
    // Reject leaves the text alone; Restore brings the comment back.
    const beforeReject = await skillText();
    await bubble.getByRole("button", { name: "Reject" }).click();
    await sourceMark.first().waitFor({ state: "detached" });
    await margin.waitFor({ state: "detached" });
    assert.equal(await skillText(), beforeReject);
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    assert.match(await titleRow.innerText(), /Rejected/);
    await titleRow.getByRole("button", { name: "Restore" }).click();
    assert.match(await titleRow.innerText(), /Open/);
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await sourceMark.first().waitFor();
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".ProseMirror");
    // Back in Rendered mode the heading is marked without its "#".
    await p.locator("#write .review-mark.medium").waitFor();
    assert.equal(await p.locator("#write .review-mark.medium").innerText(), "Invoice extractor");
    // A comment on the frontmatter marks the whole block.
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    rowsBefore = await historyRows.count();
    await p.locator(".view.review").getByLabel("Written for").selectOption("gpt-6-sol");
    await p.getByRole("button", { name: "Review again" }).click();
    await reviewRow.filter({ hasText: "Say when not to use it." }).waitFor();
    assert.equal(await historyRows.count(), rowsBefore + 1);
    assert.match(await historyRows.first().innerText(), /—\s+GPT-6 Sol/);
    await p.locator(".view.review").getByLabel("Written for").selectOption("claude-haiku-5-5");
    await p.locator(".comments-head").getByRole("button", { name: "Show in editor" }).click();
    await p.locator("#write .frontmatter.review-block.low").waitFor();
    await bubble.waitFor();
    assert.deepEqual(await bubble.getByRole("button").allInnerTexts(), ["Write a fix", "Reject", "Discuss"], "no rewrite: a fix can be asked for");
    // #53: nothing usable comes back, so the bubble says so and offers Try again.
    await bubble.getByRole("button", { name: "Write a fix" }).click();
    await bubble.getByText("No fix that fits the file came back. Try again, or edit it by hand.").waitFor();
    assert.deepEqual(await bubble.getByRole("button").allInnerTexts(), ["Try again", "Reject", "Discuss"]);
    // A fix that comes back is shown as not checked, with the reason, and a plain Accept.
    await p.evaluate(() => (window.fixStub = true));
    await bubble.getByRole("button", { name: "Try again" }).click();
    const notChecked = p.locator(".bubble .unchecked");
    await notChecked.waitFor();
    await p.evaluate(() => (window.fixStub = false));
    assert.equal(await notChecked.innerText(), "Not checked");
    assert.equal(await notChecked.getAttribute("title"), "This fix wasn't checked against the checklist. Accepting it may lower the score.");
    assert.equal(await bubble.locator(".hint.reason").innerText(), "Written on request; not checked by the reviewers.");
    assert.match(await bubble.locator("pre").innerText(), /invoices, not receipts\./);
    assert.deepEqual(await bubble.getByRole("button").allInnerTexts(), ["Accept", "Reject", "Discuss"]);
    assert.equal(await bubble.getByRole("button", { name: "Accept" }).evaluate((b) => b.classList.contains("primary")), false);
    // Accepting it is one History step, and going back to the step before restores the text.
    const beforeFix = await skillText();
    await bubble.getByRole("button", { name: "Accept" }).click();
    await p.waitForFunction(() =>
      window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text.includes("invoices, not receipts."),
    );
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    assert.match(await p.locator(".steps li").first().innerText(), /Assistant\s+accepted review comment \(not checked\)/);
    assert.doesNotMatch(await p.locator(".steps li").nth(1).innerText(), /accepted review comment \(not checked\)/, "one step");
    await p.locator(".steps li").nth(1).getByRole("button", { name: "Go back here" }).click();
    await p.waitForFunction((t) => window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text === t, beforeFix);
    await p.setViewportSize({ width: 1280, height: 800 });
    // The score history is kept in local storage, keyed by workspace and file, and survives a reload.
    const reviewed = await p.evaluate(() =>
      Object.entries(JSON.parse(localStorage["dr-skilz.reviewHistory"])).find(([k]) => k.endsWith("invoice-extractor|SKILL.md"))?.[1],
    );
    assert.ok(reviewed, "the history is stored under the workspace's SKILL.md");
    assert.equal(reviewed.length, rowsBefore + 1);
    for (const e of reviewed) {
      assert.equal(typeof e.at, "number");
      assert.ok(e.target && e.model, "each entry records its target and reviewer");
      assert.equal(typeof e.rubric, "number");
    }
    await p.waitForTimeout(1200);
    await p.reload();
    await p.waitForSelector(".skill-switch");
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await history.waitFor();
    assert.equal(await historyRows.count(), reviewed.length);
    // A long history lists the newest 10, with a button for the rest.
    await p.evaluate((e) => {
      const all = JSON.parse(localStorage["dr-skilz.reviewHistory"]);
      const key = Object.keys(all).find((k) => k.endsWith("invoice-extractor|SKILL.md"));
      all[key] = Array.from({ length: 12 }, (_, i) => ({ ...e, at: e.at + i * 60000, overall: 3 + i / 10, text: "t" + i, target: i < 8 ? e.target : "Claude Opus 5.5" }));
      localStorage["dr-skilz.reviewHistory"] = JSON.stringify(all);
    }, reviewed[0]);
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await history.getByRole("img", { name: "Overall score over 12 reviews" }).waitFor();
    assert.equal(await historyRows.count(), 10);
    assert.match(await historyRows.first().innerText(), /4\.1\s+\+0\.1/);
    await history.getByRole("button", { name: "Show all 12 reviews" }).click();
    assert.equal(await historyRows.count(), 12);
    await history.getByRole("button", { name: "Show fewer" }).click();
    assert.equal(await historyRows.count(), 10);
    // #53: a comment about the whole file gets Write a fix, then moves beside the line its fix quotes.
    await p.setViewportSize({ width: 1600, height: 900 });
    await p.evaluate(() => (window.generalStub = true));
    await p.locator(".view.review").getByLabel("Written for").selectOption("claude-opus-5-5");
    await p.getByRole("button", { name: "Review again" }).click();
    const generalRow = reviewRow.filter({ hasText: "Number the steps." });
    await generalRow.waitFor();
    await p.evaluate(() => (window.generalStub = false));
    assert.match(await generalRow.innerText(), /About the whole file/);
    await p.locator(".comments-head").getByRole("button", { name: "Show in editor" }).click();
    await margin.locator(".review-head summary", { hasText: "Not shown here (1)" }).click();
    const generalBubble = margin.locator(".review-head .bubble", { hasText: "Number the steps." });
    assert.match(await generalBubble.innerText(), /About the whole file/);
    assert.deepEqual(await generalBubble.getByRole("button").allInnerTexts(), ["Write a fix", "Reject", "Discuss"]);
    await p.evaluate(() => (window.fixStub = true));
    await generalBubble.getByRole("button", { name: "Write a fix" }).click();
    const movedBubble = margin.locator(".bubbles .bubble", { hasText: "Number the steps." });
    await movedBubble.waitFor();
    await p.evaluate(() => (window.fixStub = false));
    assert.equal(await movedBubble.locator(".unchecked").innerText(), "Not checked");
    assert.equal(await margin.locator(".review-head summary", { hasText: "Not shown here" }).count(), 0, "nothing is left unplaced");
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await p.locator(".view.review").getByLabel("Written for").selectOption("claude-haiku-5-5");
    await p.setViewportSize({ width: 1280, height: 800 });
    // Optimize (#38): repeat review and accept all fixes, with live progress, Stop and limits.
    const view = p.locator(".view.review");
    const optimizeBtn = view.getByRole("button", { name: "Optimize", exact: true });
    const stopBtn = view.getByRole("button", { name: /^(Stop|Stopping…)$/ });
    const status = view.locator(".optimize-status");
    const targetField = view.getByLabel("Stop at score");
    const minutesField = view.getByLabel("Max minutes");
    const reviewNavDot = p.locator(".skill-side nav button", { hasText: "Review" }).locator(".dot.optimizing");
    const storedHistory = () =>
      p.evaluate(() => Object.entries(JSON.parse(localStorage["dr-skilz.reviewHistory"])).find(([k]) => k.endsWith("invoice-extractor|SKILL.md"))[1].length);
    const hold = () =>
      p.evaluate(() => {
        window.holdChat = new Promise((r) => (window.releaseChat = r));
      });
    const release = () =>
      p.evaluate(() => {
        window.holdChat = null;
        window.releaseChat();
      });
    assert.deepEqual(await view.locator(".optimize-limits input").evaluateAll((xs) => xs.map((x) => [x.placeholder, x.value])), [
      ["off", ""],
      ["off", ""],
      ["off", ""],
    ]);
    assert.equal(await optimizeBtn.isEnabled(), true);
    // An invalid limit is marked and disables Optimize.
    await targetField.fill("7");
    assert.equal(await targetField.getAttribute("aria-invalid"), "true");
    assert.equal(await optimizeBtn.isDisabled(), true);
    assert.equal(await optimizeBtn.getAttribute("title"), "Fix the highlighted limit first");
    await targetField.fill("");
    assert.equal(await targetField.getAttribute("aria-invalid"), null);
    assert.equal(await optimizeBtn.isEnabled(), true);
    // A review with two fixes, then a run for another target held mid-pass: the controls are disabled until Stop.
    await p.evaluate(() => (window.optimizeStub = true));
    await p.getByRole("button", { name: "Review again" }).click();
    const acceptAllBtn = view.getByRole("button", { name: "Accept all 2 fixes" });
    await acceptAllBtn.waitFor();
    const beforeStop = await skillText();
    await view.getByLabel("Written for").selectOption("claude-opus-5-5");
    await hold();
    await optimizeBtn.click();
    await status.getByText(/^Optimizing · pass 1 · score — · \d+s · /).waitFor();
    assert.equal(await status.getAttribute("aria-live"), "polite");
    assert.equal(await view.getByRole("button", { name: "Optimizing…" }).isDisabled(), true);
    assert.equal(await view.getByLabel("Written for").isDisabled(), true);
    assert.equal(await acceptAllBtn.isDisabled(), true);
    assert.equal(await targetField.isDisabled(), true);
    assert.equal(await reviewNavDot.getAttribute("title"), "Optimize is running");
    assert.equal(await stopBtn.innerText(), "Stop");
    await stopBtn.click();
    assert.equal(await stopBtn.innerText(), "Stopping…");
    assert.equal(await stopBtn.isDisabled(), true);
    await status.getByText("Stopping after the requests in progress…").waitFor();
    await release();
    await status.getByText(/^Optimize stopped: you stopped it\. 0 passes · \d+s · \$\d+\.\d+$/).waitFor();
    assert.equal(await skillText(), beforeStop, "a stopped pass changes nothing");
    assert.equal(await reviewNavDot.count(), 0);
    assert.equal(await acceptAllBtn.isEnabled(), true, "the unfinished pass's review wasn't kept");
    // A run that ends on its own: it accepts both fixes, reviews again and finds nothing left to fix.
    await view.getByLabel("Written for").selectOption("claude-haiku-5-5");
    const historyBefore = await storedHistory();
    await optimizeBtn.click();
    await status.getByText(/^Optimize stopped: (no fixes left to apply|the score stopped improving)\. 2 passes · \d\.\d → \d\.\d · /).waitFor();
    assert.ok((await skillText()).includes("Use it when the user shares an invoice."));
    assert.ok((await skillText()).includes("as a single JSON object."));
    assert.equal(await storedHistory(), historyBefore + 1, "one entry for the pass that changed the text");
    assert.equal(await view.locator(".scorecard .overall b").innerText(), "5.0");
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    assert.match(await p.locator(".steps li").first().innerText(), /Assistant\s+accepted 2 review comments/);
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    assert.match(await status.innerText(), /^Optimize stopped: /, "the end message stays until the next run");
    // A target already met: one pass, nothing changed.
    const beforeTarget = await skillText();
    await targetField.fill("4.5");
    await minutesField.fill("30");
    await optimizeBtn.click();
    await status.getByText(/^Optimize stopped: reached the target score of 4\.5\. 1 pass · 5\.0 → 5\.0 · /).waitFor();
    assert.equal(await skillText(), beforeTarget);
    // Editing the file during a run stops it before anything is applied.
    await view.getByLabel("Written for").selectOption("claude-opus-5-5");
    await targetField.fill("");
    await hold();
    await optimizeBtn.click();
    await status.getByText(/^Optimizing · pass 1/).waitFor();
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await reviewNavDot.waitFor();
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".cm-content");
    await p.click(".cm-content");
    await p.keyboard.press("ControlOrMeta+End");
    await p.keyboard.type("Z");
    await p.waitForFunction(() =>
      window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text.endsWith("Z"),
    );
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await release();
    await status.getByText(/^Optimize stopped: the file changed during the run\. 0 passes · /).waitFor();
    assert.equal(await skillText(), beforeTarget + "Z", "nothing was applied");
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.click(".cm-content");
    await p.keyboard.press("ControlOrMeta+End");
    await p.keyboard.press("Backspace");
    await p.waitForFunction((t) => window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text === t, beforeTarget);
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".ProseMirror");
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await view.getByLabel("Written for").selectOption("claude-haiku-5-5");
    await p.evaluate(() => (window.optimizeStub = false));
    // #53: Accept all applies the checked fixes only, and says so when an unchecked one is open.
    const beforeAll = await skillText();
    await p.evaluate(() => (window.acceptAllStub = true));
    await view.getByLabel("Written for").selectOption("claude-opus-5-5");
    await p.getByRole("button", { name: "Review again" }).click();
    const allBtn = view.getByRole("button", { name: "Accept all 2 fixes" });
    await allBtn.waitFor();
    await p.evaluate(() => (window.acceptAllStub = false));
    assert.equal(await allBtn.getAttribute("title"), "Applies the checked fixes only");
    const titleFix = reviewRow.filter({ hasText: "Name what it extracts in the title." });
    await allBtn.click();
    await p.waitForFunction(() =>
      window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text.includes("shares or uploads an invoice."),
    );
    assert.ok((await skillText()).includes("# Invoice extractor"), "the unchecked fix wasn't applied");
    assert.match(await titleFix.innerText(), /Open/);
    await p.locator(".skill-side nav button", { hasText: "History" }).click();
    assert.match(await p.locator(".steps li").first().innerText(), /Assistant\s+accepted 2 review comments/);
    await p.locator(".steps li").nth(1).getByRole("button", { name: "Go back here" }).click();
    await p.waitForFunction((t) => window.session.workspaces.find((w) => w.root.endsWith("invoice-extractor")).docs.find((d) => d.path.endsWith("SKILL.md")).text === t, beforeAll);
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await view.getByLabel("Written for").selectOption("claude-haiku-5-5");
    // The last limits used are kept across a reload.
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage["dr-skilz.optimize"])), { target: null, minutes: 30, cost: null });
    await p.waitForTimeout(1200);
    await p.reload();
    await p.waitForSelector(".skill-switch");
    await p.locator(".skill-side nav button", { hasText: "Review" }).click();
    await minutesField.waitFor();
    assert.equal(await minutesField.inputValue(), "30");
    assert.equal(await targetField.inputValue(), "");
    // Tokens & cost: what loads when, cost across models, exact count.
    await p.locator(".skill-side nav button", { hasText: "Tokens & cost" }).click();
    await p.locator(".parts").getByText("Only if the model opens it").first().waitFor();
    assert.match(await p.locator(".parts").innerText(), /Name and description[\s\S]*SKILL\.md instructions[\s\S]*references\/fields\.md/);
    assert.match(await p.locator(".models tr.best").innerText(), /Claude Haiku 5\.5/);
    await p.getByLabel("Typical answer tokens").fill("1000000");
    assert.match(await p.locator(".models tr", { hasText: "Claude Opus 5.5" }).innerText(), /\$20\.\d\d/);
    await p.getByRole("button", { name: "Count SKILL.md exactly" }).click();
    await p.getByText(/321\s+tokens on Claude Haiku 5\.5/).waitFor();
    // Tests: the assistant drafts cases; one table compares setups, with live results, diagnoses and suggested cases.
    await p.locator(".skill-side nav button", { hasText: "Tests" }).click();
    await p.getByRole("button", { name: "Draft tests with the assistant" }).click();
    await p.locator(".matrix", { hasText: "ACME invoice" }).waitFor();
    const matrixRow = (name) => p.locator(".matrix tbody tr", { hasText: name });
    assert.match(await matrixRow("ACME invoice").innerText(), /ACME invoice\s+1 must include · rubric · 3 runs/);
    assert.match(await matrixRow("Trigger tests").innerText(), /1 use · 1 skip · 6 runs/);
    // Setups live behind the gear in the table's corner.
    await p.getByRole("button", { name: "Setups" }).click();
    const setups = p.getByRole("dialog", { name: "Setups" });
    await setups.getByLabel("Effort 1").selectOption("low");
    await setups.getByRole("button", { name: "Add a setup" }).click();
    await setups.getByLabel("Model 2").selectOption("claude-opus-5-5");
    await setups.getByLabel("Runs per case").fill("2");
    await setups.getByText("16 runs").waitFor();
    // A setup that's off stays in the file but doesn't run.
    await setups.getByLabel("Use setup 2").uncheck();
    await setups.getByText("8 runs").waitFor();
    assert.doesNotMatch(await p.locator(".matrix thead").innerText(), /Opus/);
    await setups.getByLabel("Use setup 2").check();
    await setups.getByRole("button", { name: "Done" }).click();
    await setups.waitFor({ state: "detached" });
    assert.match(await p.locator(".matrix thead").innerText(), /Claude Haiku 5\.5\s+low[\s\S]*Claude Opus 5\.5/);
    // While tests run, the live panel takes the run bar's place and cells fill in as runs finish.
    await p.evaluate(() => {
      window.hold = new Promise((r) => (window.release = r));
    });
    await p.getByRole("button", { name: "Run all · 16 runs" }).click();
    await p.waitForSelector("dialog.confirm[open]");
    assert.match(await p.locator("#confirm-title").innerText(), /run this skill's scripts/);
    await p.keyboard.press("Enter");
    await p.locator(".live-panel").waitFor();
    // Trigger checks aren't held, so some may already be done.
    assert.match(await p.locator(".live-panel").innerText(), /Live · All cases · \d+ of 16 runs/);
    assert.equal(await p.locator(".run-bar").count(), 0);
    await p.locator(".matrix .rate.running").first().waitFor();
    // #60: every case run has started before any fails, so the early check has nothing to pause.
    await p.waitForFunction(() => window.runs.length === 8);
    await p.evaluate(() => {
      window.hold = null;
      window.release();
    });
    await p.locator(".live-panel").waitFor({ state: "detached" });
    await p.locator(".run-bar").waitFor();
    assert.equal(await p.locator("dialog.confirm[open]").count(), 0, "no early-check dialog");
    const runs = await p.evaluate(() => window.runs);
    assert.equal(runs.length, 8);
    assert.equal(runs[0].scripts, true);
    assert.equal(runs[0].effort, "low");
    assert.ok("SKILL.md" in runs[0].files && !("evals/cases.yaml" in runs[0].files));
    // Tests are always mocked.
    assert.equal(runs[0].mode, "mocked");
    assert.deepEqual([runs[0].tools, runs[0].mocks], [[], { suite: [], case: [] }]);
    assert.match(await matrixRow("ACME invoice").innerText(), /100%\s+100%/);
    assert.match(await matrixRow("Trigger tests").innerText(), /100%\s+100%/);
    assert.match(await p.locator(".matrix tfoot").innerText(), /Pass rate\s+Avg cost per run\s+Avg time\s+kept cases only\s+50%\s+\$0\.000[12]\s+1\.2s\s+best value\s+50%/);
    assert.match(await p.locator(".tests-table > .warn").innerText(), /2 runs couldn't complete/);
    assert.match(await p.locator(".metrics").innerText(), /50%[\s\S]*\$0\.000[12][\s\S]*1\.2s[\s\S]*1\.1k[\s\S]*Claude Haiku 5\.5 · low · 2 runs/);
    // The run saved a version with its results; History mode shows them beside A's (#44).
    await p.waitForFunction(() => JSON.parse(sessionStorage.histories || "{}")["/skills/invoice-extractor"]?.versions.at(-1)?.kind === "tests");
    await p.keyboard.press("ControlOrMeta+Shift+H");
    await p.locator(".hm-tests .hm-table").waitFor();
    assert.match(await p.locator(".hm-figs").innerText(), /Pass rate[\s\S]*50%/);
    assert.match(await p.locator(".hm-tests .hm-table").innerText(), /ACME invoice[\s\S]*Trigger tests/);
    assert.match(await p.locator(".hm-timeline").innerText(), /Test run[\s\S]*T 50%/);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/tests.png" });
    // With both sides reviewed, Review shows the change and shades A to B on the chart.
    await p.getByRole("button", { name: "Review", exact: true }).click();
    await p.getByRole("button", { name: "Set A to Review of SKILL.md" }).last().click();
    const [scoreA, scoreB] = await Promise.all([".hm-score.a strong", ".hm-score.b strong"].map((s) => p.locator(s).innerText()));
    const diff = Number(scoreB) - Number(scoreA);
    assert.ok(!Number.isNaN(diff), "both sides have a score: " + scoreA + " " + scoreB);
    assert.match(
      await p.locator(".hm-score.change").innerText(),
      Math.abs(diff) < 0.05 ? /no change/ : new RegExp((diff > 0 ? "▲ " : "▼ ") + Math.abs(diff).toFixed(1)),
    );
    assert.equal(await p.locator(".hm-chart rect.range").count(), 1);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/review-ab.png" });
    await p.getByRole("button", { name: "Tests", exact: true }).click();
    await p.keyboard.press("ControlOrMeta+Shift+H");
    await p.locator(".view.tests").waitFor();
    // A failing case is diagnosed: here the test is wrong, and the fix can be applied and rerun alone.
    await matrixRow("Blank").getByText("TEST").waitFor();
    assert.match(await matrixRow("Blank").innerText(), /0%\s+0%\s+TEST\s+Answers without an invoice/);
    await matrixRow("Blank").getByRole("button", { name: /^Blank/ }).click();
    const inspector = p.getByRole("complementary", { name: "Case Blank" });
    await inspector.getByRole("tab", { name: "Runs" }).click();
    await inspector.locator("summary").first().click();
    if (process.env.TESTS_SCREENSHOT) await p.screenshot({ path: process.env.TESTS_SCREENSHOT, fullPage: true });
    assert.match(
      await inspector.locator("details").first().innerText(),
      /✗ Includes “vendor”[\s\S]*⚠ No mock for web_fetch \(\{"url":"https:\/\/status\.example\.com"\}\)[\s\S]*Tool calls:\s*read_file references\/fields\.md live\s*web_fetch https:\/\/status\.example\.com mocked/,
    );
    await inspector.getByRole("tab", { name: "Diagnosis" }).click();
    assert.match(await inspector.locator(".diff").innerText(), /- {5}includes:[\s\S]*\+ {5}rubric: Says there is no invoice/);
    await inspector.getByRole("button", { name: "Apply & rerun this case" }).click();
    await p.waitForFunction(() => window.runs.length === 12);
    await p.locator(".run-bar").waitFor();
    assert.match(await matrixRow("Blank").innerText(), /rubric · 4 runs\s+100%\s+100%/);
    assert.match(await matrixRow("ACME invoice").innerText(), /100%\s+100%/);
    // The advisor suggests cases, which run only when picked and join the tests only when kept.
    // #60: each new suggestion is checked first, and its row appears only once the check has replied.
    await p.evaluate(() => {
      window.chatLog = [];
      window.checkHold = new Promise((r) => (window.releaseCheck = r));
    });
    await p.getByRole("button", { name: "Suggest more cases" }).click();
    await p.getByRole("button", { name: "Checking…" }).waitFor();
    assert.equal(await matrixRow("Two invoices").count(), 0, "no row before the check replies");
    await p.evaluate(() => {
      window.checkHold = null;
      window.releaseCheck();
    });
    await matrixRow("Two invoices").waitFor();
    assert.deepEqual(await p.evaluate(() => window.chatLog), ["advise", "check"]);
    assert.match(await matrixRow("Two invoices").innerText(), /Suggested\s+Two invoices\s+Nothing checks more than one invoice\.[\s\S]*Not run yet/);
    assert.match(await matrixRow("Two invoices").innerText(), /Not run yet\s+✓ Checked/);
    assert.match(await matrixRow("Trigger tests").innerText(), /Advisor: 1 to retire/);
    await p
      .getByText("Judging rubrics, checking suggested cases and diagnosing failures (after a run, or early when a test looks wrong) use the assistant's model; that cost isn't counted in the cost per run.")
      .waitFor();
    // A fix from the check is applied and shown as a diff, and Undo brings back the advisor's version.
    await matrixRow("Two invoices").getByRole("button", { name: "Discard" }).click();
    await matrixRow("Two invoices").waitFor({ state: "detached" });
    await p.evaluate(() => (window.checkStub = "fix"));
    await p.getByRole("button", { name: "Suggest more cases" }).click();
    await matrixRow("Two invoices").getByText("Fixed by the check").waitFor();
    assert.match(await matrixRow("Two invoices").innerText(), /Not run yet\s+Fixed by the check\s+Undo/);
    await matrixRow("Two invoices").locator(".case-name").click();
    const sugInsp = p.getByRole("complementary", { name: "Suggested case Two invoices" });
    await sugInsp.getByText("What the check found").waitFor();
    assert.match(await sugInsp.innerText(), /The rubric doesn't say what handling both means\./);
    assert.match(await sugInsp.locator(".diff").innerText(), /- {5}rubric: Handles both\n[\s\S]*\+ {5}rubric: Handles both invoices/);
    await sugInsp.getByRole("button", { name: "Undo the fix" }).click();
    await matrixRow("Two invoices").getByText("Original kept").waitFor();
    assert.match(await sugInsp.innerText(), /You kept the advisor's original\./);
    await sugInsp.getByRole("tab", { name: "Case" }).click();
    assert.equal(await sugInsp.getByLabel("Judge passes it when").inputValue(), "Handles both");
    await sugInsp.getByRole("button", { name: "Close" }).click();
    // A failed check still shows the suggestion, as not checked, with Check again.
    await matrixRow("Two invoices").getByRole("button", { name: "Discard" }).click();
    await matrixRow("Two invoices").waitFor({ state: "detached" });
    await p.evaluate(() => (window.checkStub = "fail"));
    await p.getByRole("button", { name: "Suggest more cases" }).click();
    await matrixRow("Two invoices").getByText("Not checked").waitFor();
    await p.evaluate(() => (window.checkStub = undefined));
    await matrixRow("Two invoices").getByRole("button", { name: "Check again" }).click();
    await matrixRow("Two invoices").getByText("✓ Checked").waitFor();
    // Run all ticked every row; Clear empties the selection.
    assert.match(await p.locator(".run-bar").innerText(), /3 of 4 selected/);
    await p.locator(".run-bar").getByRole("button", { name: "Clear" }).click();
    await p.getByLabel("Select Two invoices").check();
    assert.match(await p.locator(".run-bar").innerText(), /1 of 4 selected/);
    await p.getByRole("button", { name: "More run options" }).click();
    assert.match(await p.getByRole("menu").innerText(), /Run selected\s+1 row · 4 runs\s+Run all\s+Ticks every row first · 20 runs/);
    await p.getByRole("menuitem", { name: /Run selected/ }).click();
    await p.waitForFunction(() => window.runs.length === 16);
    await p.locator(".run-bar").waitFor();
    assert.match(await matrixRow("Two invoices").innerText(), /100%\s+100%\s+Passes everywhere/);
    await matrixRow("Two invoices").getByRole("button", { name: "Keep" }).click();
    await p.waitForFunction(() => !document.querySelector(".matrix tr.suggested"));
    assert.match(await matrixRow("Two invoices").innerText(), /Two invoices\s+rubric · 4 runs\s+100%\s+100%/);
    // The advisor's retire suggestion removes the trigger it named.
    await matrixRow("Trigger tests").getByRole("button", { name: /to retire/ }).click();
    await p.getByRole("complementary", { name: "Trigger tests" }).getByRole("button", { name: "Remove" }).click();
    await p.waitForFunction(() => /1 use · 0 skip/.test(document.querySelector(".matrix").innerText));
    // The assistant answers about the page on screen, not just the open file.
    const lastAsk = () => p.evaluate(() => window.lastChat.messages.at(-1).content);
    await panel.getByLabel("Ask the assistant").fill("How many cases are there?");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.lastChat.messages.at(-1).content.endsWith("How many cases are there?"));
    const onTests = await lastAsk();
    assert.match(onTests, /On screen: Tests[\s\S]*How many cases are there\?$/);
    assert.match(onTests, /ACME invoice/);
    assert.match(onTests, /Claude Haiku 5\.5 low \| Claude Opus 5\.5 default effort/);
    assert.match(onTests, /\[ \] ACME invoice 1 must include · rubric · 4 runs\n\| 100% \| 100% \|/);
    assert.doesNotMatch(onTests, /```/, "the file text isn't sent on Tests");
    await panel.locator(".thinking").waitFor({ state: "detached" });
    // On Settings the panel stays, sees the Settings page, and never a typed key.
    await p.keyboard.press("ControlOrMeta+,");
    await p.getByRole("heading", { name: "Settings" }).waitFor();
    await panel.waitFor();
    assert.ok(await toggle.isVisible());
    await p.getByRole("tab", { name: "AI providers", exact: true }).click();
    await p.getByRole("region", { name: "Anthropic API" }).getByLabel("Anthropic API key").fill("sk-test-secret");
    assert.equal(await panel.locator(".assistant-note button").count(), 0);
    await panel.getByLabel("Ask the assistant").fill("Which providers are ready?");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.lastChat.messages.at(-1).content.endsWith("Which providers are ready?"));
    const onSettings = await lastAsk();
    assert.match(onSettings, /On screen: Settings/);
    assert.match(onSettings, /AI providers/);
    assert.match(onSettings, /Anthropic API/);
    assert.doesNotMatch(onSettings, /sk-test-secret/);
    assert.doesNotMatch(onSettings, /Each case is a sample request/);
    await panel.locator(".thinking").waitFor({ state: "detached" });
    // The shortcut toggles the panel on Settings too.
    await p.keyboard.press("ControlOrMeta+Shift+A");
    await panel.waitFor({ state: "detached" });
    await p.keyboard.press("ControlOrMeta+Shift+A");
    await panel.waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".view.tests").waitFor();
    // Commit writes the tests and their results into evals/.
    await p.click(".side-actions .primary");
    await p.waitForSelector("dialog.confirm[open]");
    assert.match(await p.locator(".confirm-list").innerText(), /evals\/cases\.yaml[\s\S]*evals\/results\.json\s+new file/);
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.disk["/skills/invoice-extractor/evals/results.json"]?.includes('"passRate": 1'));
    // Run: a suite with web_fetch, a mock-only tool and a case with its own mocks.
    await p.getByRole("button", { name: "Open tests file" }).click();
    await p.waitForSelector(".cm-content");
    // Test notes: a plain-English note beside each case and trigger, written by code as you type.
    const typeSuite = async (text) => {
      await p.click(".cm-content");
      await p.keyboard.press("ControlOrMeta+a");
      await p.keyboard.insertText(text);
    };
    const notesYaml = (includes) =>
      [
        "runs: 2",
        "cases:",
        "  - name: Refund request",
        "    input: I bought it 3 days ago, can I get my money back?",
        "    mocks:",
        "      - tool: lookup_order",
        "        error: Order not found",
        "    expect:",
        `      includes: [${includes}]`,
        "      rubric: Apologises once.",
        "  - name: Empty",
        '    input: ""',
        "triggers:",
        "  - prompt: Can I return my shoes?",
        "    should: use",
        "  - prompt: What's the weather?",
        "    should: skip",
        "",
      ].join("\n");
    await p.setViewportSize({ width: 1600, height: 900 });
    await typeSuite(notesYaml("refund"));
    const notesMargin = p.getByRole("complementary", { name: "Test notes" });
    const noteBubbles = notesMargin.locator(".bubbles .bubble.note");
    await noteBubbles.filter({ hasText: "Refund request" }).waitFor();
    await p.waitForFunction(() => document.querySelectorAll(".review-margin.notes .bubbles .bubble.note").length === 4);
    const notesToggle = p.locator(".crumbs").getByRole("button", { name: /^Notes \(/ });
    assert.equal(await notesToggle.innerText(), "Notes (4)");
    assert.equal(await notesToggle.getAttribute("aria-pressed"), "true");
    assert.match(await notesMargin.locator(".review-head").innerText(), /Notes · 2 cases, 2 triggers[\s\S]*Each case runs 2 times on claude-haiku-5-5\.[\s\S]*Text checks ignore case and extra spaces\.[\s\S]*Tools and mocks run on the Anthropic API only\./);
    const caseLine = (name) => p.locator(".cm-line", { hasText: "- name: " + name });
    await p.waitForTimeout(150);
    const [refundLine, firstBubble, notesBox, panelNow, headBox] = await Promise.all([
      caseLine("Refund request").boundingBox(),
      noteBubbles.first().boundingBox(),
      notesMargin.boundingBox(),
      panel.boundingBox(),
      notesMargin.locator(".review-head").boundingBox(),
    ]);
    // The first case sits under the head's height, so its note sits just below the head, visible, not under it.
    assert.ok(firstBubble.y >= headBox.y + headBox.height, "the first note isn't under the head");
    assert.ok(firstBubble.y - Math.max(refundLine.y, headBox.y + headBox.height) <= 12, `the first note is as close to its case as the head allows: ${firstBubble.y} vs ${refundLine.y}`);
    assert.ok(
      await noteBubbles.first().evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
      "the first note is visible",
    );
    assert.ok(notesBox.x + notesBox.width <= panelNow.x + 1, "the notes margin stays clear of the assistant");
    if (process.env.NOTES_SCREENSHOT) await p.screenshot({ path: process.env.NOTES_SCREENSHOT });
    const boxes = (await Promise.all((await noteBubbles.all()).map((b) => b.boundingBox()))).sort((a, b) => a.y - b.y);
    for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i - 1].y + boxes[i - 1].height <= boxes[i].y + 1, "notes don't overlap");
    assert.match(await noteBubbles.first().innerText(), /Refund request[\s\S]*Sends “I bought it 3 days ago, can I get my money back\?”\. Passes when the answer contains “refund” and a judge model agrees with the rubric “Apologises once\.”\./);
    // A collapsed note shows a count of its warnings; clicked, it shows them and Explain, level with its case.
    const emptyBubble = noteBubbles.filter({ hasText: "Empty" });
    assert.match(await emptyBubble.locator(".badge").innerText(), /⚠ 2/);
    await emptyBubble.click();
    await emptyBubble.getByRole("button", { name: "Explain" }).waitFor();
    assert.match(await emptyBubble.innerText(), /⚠ No checks: this case always passes\.[\s\S]*⚠ The input is empty/);
    await p.waitForTimeout(150);
    const [emptyLine, emptyBox] = await Promise.all([caseLine("Empty").boundingBox(), emptyBubble.boundingBox()]);
    assert.ok(Math.abs(emptyBox.y - emptyLine.y) <= 4, `the active note is level with its case: ${emptyBox.y} vs ${emptyLine.y}`);
    assert.equal(await p.locator(".cm-line.eval-span.active").count(), 2, "the case's lines are highlighted");
    await lineUp(caseLine("Empty"), () => emptyBubble, "Active note");
    if (process.env.NOTES_SCREENSHOT) await p.screenshot({ path: process.env.NOTES_SCREENSHOT.replace(/(\.\w+)$/, "-active$1") });
    // Explain opens the assistant and fills in the question with the case's lines, without sending.
    const chatBeforeExplain = await p.evaluate(() => JSON.stringify(window.lastChat));
    await toggle.click();
    await panel.waitFor({ state: "detached" });
    // Clicking elsewhere collapsed the note; open it again.
    await emptyBubble.getByRole("button", { name: "Explain" }).waitFor({ state: "detached" });
    await emptyBubble.click();
    await emptyBubble.getByRole("button", { name: "Explain" }).click();
    await panel.waitFor();
    await p.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask the assistant");
    assert.equal(
      await panel.getByLabel("Ask the assistant").inputValue(),
      'Explain this test case from evals/cases.yaml and how I could make it better:\n\n```yaml\n  - name: Empty\n    input: ""\n```\n\n',
    );
    assert.equal(await p.evaluate(() => JSON.stringify(window.lastChat)), chatBeforeExplain, "nothing was sent");
    await panel.getByLabel("Ask the assistant").fill("");
    // Notes follow edits.
    await typeSuite(notesYaml("refund, 7 days"));
    await noteBubbles.first().filter({ hasText: "“7 days”" }).waitFor({ timeout: 1000 });
    // Invalid YAML: the error instead of notes, until it's fixed.
    await typeSuite(notesYaml("refund") + 'oops: "unclosed\n');
    await notesMargin.getByText(/^cases\.yaml:/).waitFor();
    await notesMargin.getByText("Notes come back when the file is valid YAML.").waitFor();
    assert.equal(await noteBubbles.count(), 0);
    assert.equal(await notesToggle.innerText(), "Notes (!)");
    await typeSuite(notesYaml("refund"));
    await p.waitForFunction(() => document.querySelectorAll(".review-margin.notes .bubbles .bubble.note").length === 4);
    // Hide, and the toggle brings them back.
    await notesMargin.getByRole("button", { name: "Hide" }).click();
    await notesMargin.waitFor({ state: "detached" });
    assert.equal(await notesToggle.getAttribute("aria-pressed"), "false");
    await notesToggle.click();
    await noteBubbles.first().waitFor();
    // At the default size the margin is a gutter of dots; a dot opens its note.
    await p.setViewportSize({ width: 1280, height: 800 });
    const noteDots = notesMargin.locator(".review-dot.note");
    await p.waitForFunction(() => document.querySelectorAll(".review-margin.notes .review-dot.note").length === 4);
    assert.ok((await notesMargin.boundingBox()).width < 40, "the notes margin collapses to a gutter");
    assert.match(await noteDots.nth(1).getAttribute("aria-label"), /^Empty: Sends/);
    await noteDots.nth(1).click();
    const notePopover = p.locator(".review-popover.note .bubble.note");
    await notePopover.waitFor();
    assert.match(await notePopover.innerText(), /Empty[\s\S]*⚠ No checks/);
    if (process.env.NOTES_SCREENSHOT) await p.screenshot({ path: process.env.NOTES_SCREENSHOT.replace(/(\.\w+)$/, "-narrow$1") });
    const popBox = await notePopover.boundingBox();
    assert.ok(popBox.x + popBox.width <= (await panel.boundingBox()).x, "the note popover stays clear of the assistant");
    await p.locator(".crumbs span").first().click();
    await notePopover.waitFor({ state: "detached" });
    // With invalid YAML the gutter has only the head button, which shows the error.
    await typeSuite(notesYaml("refund") + 'oops: "unclosed\n');
    const notesInfo = notesMargin.getByRole("button", { name: "Notes info" });
    await p.waitForFunction(() => document.querySelector('.review-margin.notes [aria-label="Notes info"]')?.textContent === "!");
    assert.equal(await noteDots.count(), 0);
    await notesInfo.click();
    await p.locator(".review-popover.note.head").getByText(/^cases\.yaml:/).waitFor();
    await p.keyboard.press("Escape");
    await typeSuite(
      [
        "runs: 2",
        "configs:",
        "  - model: claude-haiku-5-5",
        "    effort: low",
        "tools:",
        "  - web_fetch",
        "  - name: send_note",
        "    description: Sends a note.",
        "    input: { type: object }",
        "mocks:",
        "  - tool: web_fetch",
        "    match: { url: https://status.example.com }",
        "    result: All systems normal.",
        "  - tool: send_mail",
        "    result: sent",
        "cases:",
        "  - name: ACME invoice",
        "    input: Invoice from ACME, total 10",
        "    mocks:",
        "      - tool: web_fetch",
        "        result: Down for maintenance.",
        "    expect:",
        "      includes: [ACME]",
        "",
      ].join("\n"),
    );
    await p.locator(".skill-side nav button", { hasText: "Run" }).click();
    const run = p.locator(".view.run");
    await run.waitFor();
    assert.equal(await run.locator("h2").innerText(), "Run invoice-extractor");
    await run.getByText("The answer, a live log and every tool call show here.").waitFor();
    assert.equal(await run.locator(".tools-offered").innerText(), "Tools offered: read_file, run_script, web_fetch Edit tools");
    await run.getByText("send_note has no script, so it's only offered in mocked runs.").waitFor();
    await run.getByText("A mock for send_mail is never used: no tool by that name is offered.").waitFor();
    assert.equal(await run.getByRole("button", { name: "Live" }).getAttribute("aria-pressed"), "true");
    assert.equal(await run.getByLabel("Mocks from").count(), 0, "Mocks from shows only in Mocked mode");
    // #56: every control on the options row has the same top and height.
    const runRowBoxes = () =>
      p.evaluate(() =>
        [...document.querySelectorAll(".run-options select, .run-options .segmented, .run-options button.run-go")].map((e) => {
          const r = e.getBoundingClientRect();
          return { what: e.getAttribute("aria-label") || e.className, top: r.top, height: r.height };
        }),
      );
    const assertRunRowAligned = async (what) => {
      // Wide enough for one line: every control shares one top and one height.
      await p.setViewportSize({ width: 2200, height: 800 });
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      let boxes = await runRowBoxes();
      assert.ok(boxes.length >= 3, what + ": controls found " + JSON.stringify(boxes));
      for (const b of boxes) {
        assert.ok(Math.abs(b.top - boxes[0].top) <= 1, `${what}: ${b.what} top ${b.top} vs ${boxes[0].top} ${JSON.stringify(boxes)}`);
        assert.ok(Math.abs(b.height - boxes[0].height) <= 1, `${what}: ${b.what} height ${b.height} vs ${boxes[0].height}`);
      }
      // Narrower, the row wraps, and each wrapped line still lines up.
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      boxes = await runRowBoxes();
      for (const a of boxes)
        for (const b of boxes) {
          assert.ok(Math.abs(a.height - b.height) <= 1, `${what} (wrapped): ${a.what} and ${b.what} heights`);
          const d = Math.abs(a.top - b.top);
          assert.ok(d <= 1 || d >= a.height, `${what} (wrapped): ${a.what} and ${b.what} are on one line but ${d}px apart`);
        }
      assert.equal(await run.getByRole("group", { name: "Tools" }).count(), 1, what + ": the Tools group keeps its name");
    };
    await run.getByLabel("Effort").waitFor();
    await assertRunRowAligned("Live");
    // A model without effort levels has no Effort control, and the row still lines up.
    const modelBefore = await run.getByLabel("Model").inputValue();
    await run.getByLabel("Model").selectOption("gpt-6-sol");
    await run.getByLabel("Effort").waitFor({ state: "detached" });
    await assertRunRowAligned("Live, no Effort");
    await run.getByLabel("Model").selectOption(modelBefore);
    await run.getByLabel("Effort").waitFor();
    const runCount = () => p.evaluate(() => window.runs.length);
    let ranBefore = await runCount();
    await run.getByLabel("Input").fill("Check the status page");
    // The first live run asks; "Run without live tools" isn't remembered.
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForSelector("dialog.confirm[open]");
    assert.equal(await p.locator("#confirm-title").innerText(), "Let this run use live tools?");
    assert.match(await p.locator("dialog.confirm").innerText(), /The model can fetch web pages with web_fetch, and run scripts from scripts\/ \(run_script\) on this computer\.[\s\S]*This isn't a security sandbox/);
    await p.getByRole("button", { name: "Run without live tools" }).click();
    await p.waitForFunction((n) => window.runs.length === n + 1, ranBefore);
    let sent = await p.evaluate(() => window.runs.at(-1));
    assert.deepEqual([sent.mode, sent.live, sent.scripts, sent.input, "mocks" in sent], ["live", false, false, "Check the status page", false]);
    assert.deepEqual(sent.tools.map((t) => (typeof t === "string" ? t : t.name)), ["web_fetch", "send_note"]);
    await run.locator(".run-result").waitFor();
    // Asked again, and allowed: later live runs of this skill don't ask.
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForSelector("dialog.confirm[open]");
    await p.keyboard.press("Enter");
    await p.waitForFunction((n) => window.runs.length === n + 2, ranBefore);
    sent = await p.evaluate(() => window.runs.at(-1));
    assert.deepEqual([sent.mode, sent.live, sent.scripts], ["live", true, true]);
    await run.getByRole("button", { name: "Run", exact: true }).waitFor();
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForFunction((n) => window.runs.length === n + 3, ranBefore);
    assert.equal(await p.locator("dialog.confirm[open]").count(), 0, "no second consent");
    await run.getByRole("button", { name: "Run", exact: true }).waitFor();
    assert.match(await run.locator(".run-meta").innerText(), /^Live Claude Haiku 5\.5 · 2\.4 s · 2\.3k tokens · \$/);
    assert.equal(await run.locator("pre.answer").innerText(), "Status: All systems normal.");
    assert.equal(await run.getByRole("heading", { name: "Tool calls (2)" }).count(), 1);
    assert.deepEqual(await run.locator(".tool-calls summary").allInnerTexts(), ["read_file references/fields.md live", "web_fetch https://status.example.com live"]);
    await run.locator(".tool-calls summary").nth(1).click();
    assert.match(await run.locator(".tool-calls details").nth(1).innerText(), /Input\s*\{\s*"url": "https:\/\/status\.example\.com"\s*\}\s*Output\s*\[HTTP 200\]\nAll systems normal\./);
    // #56: the finished run keeps its log, collapsed above the answer.
    assert.equal(await run.locator(".run-log-details summary").innerText(), "Log (1 event)");
    assert.equal(await run.locator(".run-log-details").getAttribute("open"), null);
    // #56: while a run is busy, a live log and stats show, and Stop ends it at once.
    ranBefore = await runCount();
    // (Braces: evaluate would otherwise wait for the held promise itself.)
    const holdRuns = () =>
      p.evaluate(() => {
        window.hold = new Promise((r) => (window.release = r));
      });
    await holdRuns();
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForFunction((n) => window.runs.length === n + 1, ranBefore);
    const runId = await p.evaluate(() => window.runs.at(-1).runId);
    assert.ok(typeof runId === "string" && runId.length > 8, "each run has an id");
    const stop = run.getByRole("button", { name: "Stop" });
    await stop.waitFor();
    assert.equal(await stop.getAttribute("title"), "Stop this run (Esc)");
    assert.match(await run.locator(".run-stats").innerText(), /^Running on Claude Haiku 5\.5 · \d+\.\d s · — tokens · —$/);
    await p.evaluate((id) => {
      window.runProgress(id, { t: 1200, kind: "status", text: "Turn 1" });
      window.runProgress(id, { t: 2500, kind: "usage", text: "", usage: { input: 3000, output: 200 } });
      window.runProgress(id, { t: 3000, kind: "tool", text: "read_file SKILL.md" });
      window.runProgress(id, { t: 3100, kind: "tool-error", text: "web_fetch https://x.test: offline" });
      window.runProgress("someone-else", { t: 0, kind: "tool", text: "not this run" });
    }, runId);
    await p.waitForFunction(() => document.querySelectorAll(".run-log li").length === 3);
    assert.deepEqual(await run.locator(".run-log li").allInnerTexts(), ["+00:01 Turn 1", "+00:03 read_file SKILL.md", "+00:03 ⚠ web_fetch https://x.test: offline"]);
    assert.equal(await run.locator(".run-log").getAttribute("role"), "log");
    assert.match(await run.locator(".run-stats").innerText(), /^Running on Claude Haiku 5\.5 · \d+\.\d s · 3\.2k tokens · ~\$0\.\d+$/);
    await stop.click();
    assert.deepEqual(await p.evaluate(() => window.cancelled), [runId]);
    await run.getByText(/^Stopped after \d+\.\d s · 3\.2k tokens · ~\$0\.\d+$/).waitFor();
    assert.match(await run.locator(".run-log li").last().innerText(), /^\+00:\d\d Stopped by you\.$/);
    await run.getByRole("button", { name: "Run", exact: true }).waitFor();
    // The held answer and later events arrive after Stop and are dropped.
    await p.evaluate((id) => {
      window.hold = null;
      window.release();
      window.runProgress(id, { t: 9000, kind: "tool", text: "too late" });
    }, runId);
    await p.waitForTimeout(150);
    await run.getByText(/^Stopped after/).waitFor();
    assert.equal(await run.getByText("too late").count(), 0);
    assert.equal(await run.locator("pre.answer").count(), 0, "the stopped run's late answer isn't shown");
    // Esc with the focus on the Run page stops a busy run too.
    await holdRuns();
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await stop.waitFor();
    const escId = await p.evaluate(() => window.runs.at(-1).runId);
    assert.notEqual(escId, runId);
    await stop.focus();
    await p.keyboard.press("Escape");
    await run.getByRole("button", { name: "Run", exact: true }).waitFor();
    assert.deepEqual(await p.evaluate(() => window.cancelled), [runId, escId]);
    await p.evaluate(() => {
      window.hold = null;
      window.release();
    });
    // Mocked: the suite's mocks plus the chosen case's, never scripts or live tools, and no consent.
    ranBefore = await runCount();
    await run.getByRole("button", { name: "Mocked" }).click();
    assert.equal(await run.locator(".tools-offered").innerText(), "Tools offered: read_file, run_script, web_fetch, send_note Edit tools");
    assert.equal(await run.getByText("send_note has no script").count(), 0);
    await run.getByLabel("Mocks from").selectOption("ACME invoice");
    await assertRunRowAligned("Mocked");
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForFunction((n) => window.runs.length === n + 1, ranBefore);
    sent = await p.evaluate(() => window.runs.at(-1));
    assert.deepEqual([sent.mode, sent.live, sent.scripts], ["mocked", false, false]);
    assert.deepEqual(sent.mocks, {
      suite: [
        { tool: "web_fetch", match: { url: "https://status.example.com" }, result: "All systems normal." },
        { tool: "send_mail", result: "sent" },
      ],
      case: [{ tool: "web_fetch", result: "Down for maintenance." }],
    });
    await run.getByText(/^Mocked Claude Haiku/).waitFor();
    assert.deepEqual(await run.locator(".tool-calls summary").allInnerTexts(), ["read_file references/fields.md live", "web_fetch https://status.example.com mocked"]);
    assert.equal(await run.locator(".run-result .warn").innerText(), '⚠ No mock for web_fetch ({"url":"https://other.example.com"})');
    // The assistant sees the last run's input, answer and tool calls.
    await panel.getByLabel("Ask the assistant").fill("What did it fetch?");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.lastChat.messages.at(-1).content.endsWith("What did it fetch?"));
    const onRun = await lastAsk();
    assert.match(onRun, /On screen: Run[\s\S]*Input:\nCheck the status page\nAnswer:\nStatus: All systems normal\.\nTool calls \(2\):[\s\S]*web_fetch \{"url":"https:\/\/status\.example\.com"\} \(mocked\):\nAll systems normal\./);
    await panel.locator(".thinking").waitFor({ state: "detached" });
    // On Claude Code, Mocked is off with a note, and runs send no tools or mocks.
    await p.evaluate(() => (window.routeAs = "claude-code"));
    await p.locator(".skill-side nav button", { hasText: "Run" }).click();
    await run.getByText("Claude Code runs with its own tools, so Dr Skilz can't show or mock its tool calls.", { exact: false }).waitFor();
    assert.ok(await run.getByRole("button", { name: "Mocked" }).isDisabled());
    assert.equal(await run.getByRole("button", { name: "Live" }).getAttribute("aria-pressed"), "true");
    assert.equal(await run.locator(".tools-offered").count(), 0);
    ranBefore = await runCount();
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForFunction((n) => window.runs.length === n + 1, ranBefore);
    sent = await p.evaluate(() => window.runs.at(-1));
    assert.deepEqual([sent.mode, "tools" in sent, "mocks" in sent, sent.scripts], ["live", false, false, true]);
    await run.getByText("Claude Code doesn't report its tool calls in detail; see the log.").waitFor();
    assert.equal(await run.locator("pre.answer").innerText(), "Answer from Claude Code.");
    // On OpenAI or Ollama it's a plain chat: no tools, no scripts and nothing to consent to.
    await p.evaluate(() => (window.routeAs = "openai"));
    await p.locator(".skill-side nav button", { hasText: "Run" }).click();
    await run.getByText("OpenAI runs without tools in Dr Skilz.").waitFor();
    assert.ok(await run.getByRole("button", { name: "Mocked" }).isDisabled());
    ranBefore = await runCount();
    await run.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForFunction((n) => window.runs.length === n + 1, ranBefore);
    sent = await p.evaluate(() => window.runs.at(-1));
    assert.deepEqual([sent.mode, sent.scripts, sent.live, "tools" in sent], ["live", false, false, false]);
    await p.evaluate(() => (window.routeAs = undefined));
    // Commit the edited tests so closing the skill leaves nothing pending.
    await p.click(".side-actions .primary");
    await p.waitForSelector("dialog.confirm[open]");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.disk["/skills/invoice-extractor/evals/cases.yaml"]?.includes("tool: web_fetch"));
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    // New skill: describe it, answer the assistant's questions, pick a folder.
    await p.evaluate(() => window.command("Close Skill"));
    await p.waitForSelector(".welcome");
    // On Welcome the assistant answers about the page; file actions are off.
    assert.ok(await panel.getByLabel("Ask the assistant").isEnabled());
    assert.ok(await panel.getByRole("button", { name: "Suggest improvements" }).isDisabled());
    assert.ok(await panel.getByRole("button", { name: "Explain" }).isDisabled());
    assert.equal(await panel.getByLabel("Model this skill is written for").count(), 0);
    await panel.getByText("Ask how to get started, or anything about what you see here.").waitFor();
    await panel.getByLabel("Ask the assistant").fill("Where do I start?");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.lastChat.messages.at(-1).content.endsWith("Where do I start?"));
    const onWelcome = await lastAsk();
    assert.ok(onWelcome.startsWith("<app>"));
    assert.match(onWelcome, /On screen: Welcome/);
    assert.match(onWelcome, /What do you want an AI to do\?/);
    await panel.locator(".msg.assistant").last().waitFor();
    assert.equal(await panel.getByRole("button", { name: "Insert" }).count(), 0, "no file actions without a workspace");
    // With nothing open, Chats lists only the app-wide chats, and this question isn't in the skill's list (#18).
    await chatsButton.click();
    await chatsPop.waitFor();
    assert.deepEqual(await chatRows.locator(".chat-title").allInnerTexts(), ["Where do I start?"]);
    await p.keyboard.press("Escape");
    await chatsPop.waitFor({ state: "detached" });
    await p.waitForFunction(() => JSON.parse(sessionStorage.chats).app?.chats.length === 1);
    assert.equal((await storedChats("app")).chats[0].title, "Where do I start?");
    assert.ok((await storedChats(SKILL_ROOT)).chats.every((c) => c.title !== "Where do I start?"));
    await p.fill("#describe", "Read the totals off shop receipts");
    await p.getByRole("button", { name: "Build a skill" }).click();
    await p.getByText("What should it return?").waitFor();
    await p.locator(".chips button", { hasText: "JSON" }).click();
    await p.getByLabel("Which fields?").fill("store, date, total");
    await p.locator(".interview select").selectOption("claude-haiku-5-5");
    await p.getByRole("button", { name: "Write the skill and its tests" }).click();
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("receipt-reader"));
    const build = await p.evaluate(() => window.lastChat.messages.at(-1).content);
    assert.match(build, /for Claude Haiku 5\.5[\s\S]*Q: What should it return\?\nA: JSON\n\nQ: Which fields\?\nA: store, date, total/);
    assert.equal(await p.evaluate(() => window.created), "/skills/receipt-reader");
    await p.waitForSelector(".ProseMirror");
    assert.match(await p.locator(".tree").innerText(), /evals\/[\s\S]*SKILL\.md/);
    assert.match(await p.locator(".assistant select").inputValue(), /claude-haiku-5-5/);
    // Release notes appear once, in a dialog.
    await p.evaluate(() => (sessionStorage.notes = JSON.stringify({ version: "9.9.9", text: "# What's New in Dr Skilz 9.9.9\n\n* Thing" })));
    await p.reload();
    await p.waitForSelector(".notes-dialog");
    assert.match(await p.locator(".notes-dialog").innerText(), /What's New in Dr Skilz 9\.9\.9/);
    await p.keyboard.press("Escape");
    await p.click(".notes-dialog button.primary");
    await p.waitForSelector(".notes-dialog", { state: "detached" });
    // #60: when a case's first failures point to a bad test, the run pauses and asks: skip it, run them all, or stop.
    await p.evaluate(() => {
      const r = "/skills/bad-test";
      Object.assign(window.disk, {
        [r + "/SKILL.md"]: "# Bad test\n\nReturn the vendor of the invoice.\n",
        [r + "/evals/cases.yaml"]: "runs: 5\nconfigs:\n  - model: claude-haiku-5-5\ncases:\n  - name: Blank\n    input: nothing here\n    expect:\n      includes: [vendor]\n",
      });
      window.pickResult = { root: r, kind: "skill" };
      // Ollama's lane runs 2 at a time, so the case's later runs are still waiting when the first two fail.
      window.routeAs = "ollama";
    });
    await p.keyboard.press("ControlOrMeta+p");
    await p.waitForSelector(".switcher");
    await p.locator(".switcher button", { hasText: "Open skill folder" }).click();
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("bad-test"));
    await p.locator(".skill-side nav button", { hasText: "Tests" }).click();
    const badRow = p.locator(".matrix tbody tr", { hasText: "Blank" });
    await badRow.waitFor();
    const testVersions = () =>
      p.evaluate(() => (JSON.parse(sessionStorage.histories || "{}")["/skills/bad-test"]?.versions ?? []).filter((v) => v.kind === "tests").length);
    const pausedRun = async () => {
      await p.evaluate(() => {
        window.runs = [];
        window.chatLog = [];
        window.holdFrom = 3;
        window.hold2 = new Promise((r) => (window.release2 = r));
      });
      // Run all ticks the row, so later runs read "Run selected".
      await p.getByRole("button", { name: /^(Run all|Run selected) · 5 runs$/ }).click();
      await p.waitForSelector("dialog.confirm[open]");
      assert.equal(await p.locator("#confirm-title").innerText(), "“Blank” looks like a bad test");
      assert.match(await p.locator("#confirm-detail").innerText(), /can't name a vendor[\s\S]* 1 of its runs haven't started yet\.$/);
      assert.deepEqual(await p.locator("dialog.confirm .actions button").allInnerTexts(), ["Stop the run", "Run them all", "Skip this case"]);
      assert.match(await p.locator(".live-panel").innerText(), /Live · All cases · Paused for your choice/);
    };
    const releaseHeld = async () => {
      await p.evaluate(() => {
        window.hold2 = null;
        window.release2();
      });
      await p.locator(".run-bar").waitFor();
    };
    // Skip this case: its unstarted run is dropped, the cell says so, and the early diagnosis isn't paid for twice.
    await pausedRun();
    await p.locator("dialog.confirm").getByRole("button", { name: "Skip this case" }).click();
    await p.waitForFunction(() => /· 1 skipped/.test(document.querySelector(".live-panel")?.textContent ?? ""));
    assert.match(await p.locator(".live-panel").innerText(), /Live · All cases · 2 of 4 runs · 1 skipped/);
    await releaseHeld();
    assert.equal(await p.evaluate(() => window.runs.length), 4);
    assert.equal(await badRow.locator(".rate").getAttribute("title"), "1 runs skipped: the test looked wrong");
    await badRow.getByText("TEST").waitFor();
    await p.waitForTimeout(200);
    assert.deepEqual(await p.evaluate(() => window.chatLog), ["diagnose"]);
    await badRow.locator(".case-name").click();
    const badInsp = p.getByRole("complementary", { name: "Case Blank" });
    await badInsp.getByRole("tab", { name: "Runs" }).click();
    await badInsp.getByText("1 runs were skipped because the test looked wrong.").waitFor();
    await badInsp.getByRole("button", { name: "Close" }).click();
    // Run them all: every run happens, nothing more is asked, and the case is diagnosed again after the run.
    const versionsBefore = await testVersions();
    await pausedRun();
    await p.locator("dialog.confirm").getByRole("button", { name: "Run them all" }).click();
    await releaseHeld();
    assert.equal(await p.evaluate(() => window.runs.length), 5);
    await p.waitForFunction(() => window.chatLog.length === 2);
    assert.equal(await p.locator("dialog.confirm[open]").count(), 0);
    assert.equal(await badRow.locator(".rate").getAttribute("title"), null);
    await p.waitForFunction((n) => (JSON.parse(sessionStorage.histories || "{}")["/skills/bad-test"]?.versions ?? []).filter((v) => v.kind === "tests").length > n, versionsBefore);
    // Esc means Stop the run: nothing more starts, and no version is saved.
    const versionsStop = await testVersions();
    await pausedRun();
    await p.keyboard.press("Escape");
    await releaseHeld();
    assert.equal(await p.evaluate(() => window.runs.length), 4);
    await p.waitForTimeout(300);
    assert.equal(await testVersions(), versionsStop);
    await p.evaluate(() => {
      window.routeAs = undefined;
      window.holdFrom = undefined;
    });
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.waitForSelector(".ProseMirror");
    // A model without a profile runs the assistant; its cost shows as unknown.
    await p.keyboard.press("ControlOrMeta+,");
    await p.getByRole("tab", { name: "AI providers", exact: true }).click();
    await p.getByLabel("Assistant model").selectOption("gpt-7");
    await p.waitForFunction(() => window.session?.assistantModel === "gpt-7");
    await p.keyboard.press("Escape");
    await p.waitForSelector(".ProseMirror");
    const side = p.getByRole("complementary", { name: "Assistant" });
    assert.equal(await side.locator(".assistant-note").count(), 0, "Codex runs gpt-7");
    await side.getByLabel("Ask the assistant").fill("Anything to fix?");
    await p.keyboard.press("Enter");
    await side.locator(".msg.assistant", { hasText: "gpt-7 · 1.5s · price unknown" }).waitFor();
    assert.deepEqual(await p.evaluate(() => [window.lastChat.provider, window.lastChat.model]), ["openai", "gpt-7"]);
    // A chosen model that no provider lists any more stays selected, marked as not available.
    await p.evaluate(() => {
      delete sessionStorage.notes;
      const saved = JSON.parse(sessionStorage.session);
      sessionStorage.session = JSON.stringify({ ...saved, assistantModel: "gpt-retired" });
      // Keep the page from saving its own session over this one as it unloads.
      window.drskilz.persist = () => "";
    });
    await p.reload();
    await p.waitForSelector(".ProseMirror");
    await p.getByRole("complementary", { name: "Assistant" }).getByText("The assistant's model, gpt-retired, isn't available now.").waitFor();
    await p.keyboard.press("ControlOrMeta+,");
    await p.getByRole("tab", { name: "AI providers", exact: true }).click();
    const stale = p.getByLabel("Assistant model");
    await stale.locator("option", { hasText: "gpt-retired (not available now)" }).waitFor({ state: "attached" });
    assert.equal(await stale.inputValue(), "gpt-retired");
    await p.keyboard.press("Escape");
    // Case folder tests: fixture files replace the skill's own, each case also runs without the skill, and the gain shows.
    await p.evaluate(() => {
      const r = "/skills/job-filler";
      Object.assign(window.disk, {
        [r + "/SKILL.md"]: "---\nname: job-filler\ndescription: Fills job applications.\n---\n\nFill the form from references/answers.md.\n",
        [r + "/references/answers.md"]: "- Full name: Ian Lee\n",
        [r + "/evals/drskilz.yaml"]: "runs: 1\nconfigs:\n  - model: claude-haiku-5-5\n    effort: low\n",
        [r + "/evals/files/sam.md"]: "- Full name: Sam Rivera\n",
        [r + "/evals/typical-page/prompt.md"]: "---\nname: Typical page\n---\n\nPage 1 of 3 (Contact details): Legal name (text). Fill in this page.\n",
        [r + "/evals/typical-page/graders/includes-1.md"]: "---\ntype: regex\npattern: Sam\\s+Rivera\nflags: i\n---\n",
        [r + "/evals/typical-page/graders/order.md"]: "---\ntype: file_exists\npath: out.txt\n---\n",
        [r + "/evals/typical-page/drskilz.yaml"]: "files:\n  references/answers.md: files/sam.md\n",
        [r + "/evals/trigger-fill-this-out/prompt.md"]: "---\n---\n\nFill this out for me\n",
        [r + "/evals/trigger-fill-this-out/graders/skill-used.md"]: "---\ntype: tool_used\ntool: Skill\n---\n",
      });
      window.pickResult = { root: r, kind: "skill" };
      window.runs = [];
    });
    await p.keyboard.press("ControlOrMeta+p");
    await p.waitForSelector(".switcher");
    await p.locator(".switcher button", { hasText: "Open skill folder" }).click();
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("job-filler"));
    await p.locator(".skill-side nav button", { hasText: "Tests" }).click();
    const folderRow = p.locator(".matrix tbody tr", { hasText: "Typical page" });
    await folderRow.waitFor();
    assert.match(await folderRow.innerText(), /files/);
    assert.match(await folderRow.innerText(), /1 must include · 1 other grader · 1 fixture file · 2 runs/);
    assert.match(await p.locator(".tests .lede").innerText(), /Tests live in evals\/ \(a folder per case\)/);
    assert.equal(await p.locator(".convert-banner").count(), 0);
    assert.match(await p.locator(".matrix thead").innerText(), /with · without · gain/);
    assert.equal(await p.getByLabel("Select trigger tests").count(), 1);
    await folderRow.getByLabel("Select Typical page").check();
    await p.getByRole("button", { name: "Run selected · 2 runs" }).click();
    await p.waitForFunction(() => window.runs.length === 2);
    await p.locator(".run-bar").waitFor();
    const fruns = await p.evaluate(() => window.runs);
    const withRun = fruns.find((x) => !x.baseline);
    const without = fruns.find((x) => x.baseline);
    assert.equal(withRun.files["references/answers.md"], "- Full name: Sam Rivera\n");
    assert.ok(!Object.keys(withRun.files).some((k) => k.startsWith("evals/")));
    assert.deepEqual(without.files, {});
    assert.match(await folderRow.innerText(), /100%\s+0%\s+\+100/);
    if (process.env.DRSKILZ_SCREENSHOT_TESTS) await p.screenshot({ path: process.env.DRSKILZ_SCREENSHOT_TESTS });
    assert.match(await p.locator(".matrix tfoot").innerText(), /Gain from the skill[\s\S]*\+100 avg/);
    // The inspector shows the graders, with file_exists not run, and the fixture files.
    await folderRow.locator(".case-name").click();
    const insp = p.getByRole("complementary", { name: "Case Typical page" });
    await insp.getByRole("tab", { name: "Runs" }).click();
    await insp.locator("details summary").first().click();
    assert.match(await insp.innerText(), /order: not run in Dr Skilz/);
    await insp.getByRole("tab", { name: "Case" }).click();
    assert.match(await insp.locator(".case-extras").innerText(), /file_exists[\s\S]*not run in Dr Skilz[\s\S]*Fixture files/i);
    assert.equal(await insp.getByLabel("Fixture source 1").inputValue(), "files/sam.md");
    // Editing a case writes its prompt.md and graders; the baseline switch writes drskilz.yaml.
    await insp.getByLabel("Must include (one per line)").fill("Sam Rivera\n555-0142");
    await insp.getByLabel("Sends").click();
    await p.waitForFunction(() => window.session.workspaces.some((w) => w.docs.some((d) => d.path.endsWith("typical-page/graders/includes-2.md"))));
    await p.getByText("Also run each case without the skill").click();
    await p.locator(".matrix thead", { hasNotText: "with · without" }).waitFor();
    await p.getByRole("button", { name: /Run selected · 1 run/ }).waitFor();
    // The old single-file format offers conversion; converting removes cases.yaml at commit.
    await p.keyboard.press("ControlOrMeta+p");
    await p.waitForSelector(".switcher");
    await p.locator(".switcher .recent button", { hasText: "invoice-extractor" }).first().click();
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("invoice-extractor"));
    await p.locator(".skill-side nav button", { hasText: "Tests" }).click();
    await p.locator(".convert-banner").waitFor();
    const caseRows = await p.locator(".matrix tbody tr").count();
    await p.getByRole("button", { name: "Convert to case folders" }).click();
    await p.waitForSelector("dialog.confirm[open]");
    await p.keyboard.press("Enter");
    await p.locator(".convert-banner").waitFor({ state: "detached" });
    assert.equal(await p.locator(".matrix tbody tr").count(), caseRows);
    assert.match(await p.locator(".tests .lede").innerText(), /a folder per case/);
    await p.keyboard.press("ControlOrMeta+s");
    await p.waitForSelector("dialog.confirm[open]");
    assert.match(await p.locator("dialog.confirm").innerText(), /evals\/cases\.yaml\s+removed/);
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => !("/skills/invoice-extractor/evals/cases.yaml" in window.disk) && "/skills/invoice-extractor/evals/drskilz.yaml" in window.disk);
    // After the commit the cases are read from disk again: same rows, still folders.
    await p.waitForTimeout(300);
    assert.equal(await p.locator(".matrix tbody tr").count(), caseRows);
    assert.match(await p.locator(".tests .lede").innerText(), /a folder per case/);
    await p.locator(".skill-side nav button", { hasText: "Edit" }).click();
    await p.locator(".tree button", { hasText: "SKILL.md" }).click();
    await p.waitForSelector(".ProseMirror h1");
    // A task checkbox's hit area scales with the zoom.
    await p.click(".ProseMirror h1");
    await p.keyboard.press(lineEnd);
    await p.keyboard.press("Enter");
    await p.keyboard.type("- [ ] todo");
    const task = p.locator('#write li[data-item-type="task"]');
    await task.waitFor();
    const clickTask = async (level, dx) => {
      await p.keyboard.press("ControlOrMeta+0");
      for (let i = 0; i < Math.abs(level); i++) await p.keyboard.press(level > 0 ? "ControlOrMeta+=" : "ControlOrMeta+-");
      await p.waitForFunction((level) => window.session?.zoom === level, level);
      const before = await task.getAttribute("data-checked");
      await task.evaluate((li) => li.scrollIntoView({ block: "center" }));
      await p.waitForTimeout(50);
      const b = await task.boundingBox();
      await p.mouse.click(b.x + dx, b.y + 6);
      await p.waitForTimeout(80);
      return before !== (await task.getAttribute("data-checked"));
    };
    assert.equal(await clickTask(4, 30), true, "at +4 the enlarged checkbox toggles");
    assert.equal(await clickTask(-3, 15), false, "at −3 a click past the small checkbox doesn't toggle");
    await p.keyboard.press("ControlOrMeta+0");
    if (process.env.DRSKILZ_SCREENSHOT) await p.screenshot({ path: process.env.DRSKILZ_SCREENSHOT });
    // Code files (#43): coloured for their language; Ctrl+/ shows them formatted, and only an edit changes the file.
    const settingsJson = '{"name":"x","count":1.0, "tags":["a"]}';
    await p.evaluate((json) => {
      Object.assign(window.disk, {
        "/prompts/settings.json": json,
        "/prompts/total.ts": "const  total:number=1 // sum\n",
        "/prompts/bad.json": "{ oops",
        "/prompts/long.txt": "first\n" + "a long line that wraps ".repeat(40) + "\nafter\nlast",
      });
    }, settingsJson);
    const openPrompt = async (path) => {
      await p.evaluate((r) => (window.pickResult = { root: r, kind: "prompt" }), path);
      await p.keyboard.press("ControlOrMeta+p");
      await p.waitForSelector(".switcher");
      await p.locator(".switcher button", { hasText: "Open prompt file" }).click();
      await p.waitForFunction((n) => document.querySelector(".skill-switch")?.textContent.includes(n), path.split("/").pop());
    };
    /** The computed colour of the first token whose text is exactly t, once the language has coloured it. */
    const tokenColor = async (t) => {
      const h = await p.waitForFunction((t) => {
        const el = [...document.querySelectorAll("#source .cm-content span")].find((s) => s.textContent === t);
        return el && getComputedStyle(el).color;
      }, t);
      return h.jsonValue();
    };
    /** A theme variable resolved to a computed colour. */
    const varColor = (name) =>
      p.evaluate((name) => {
        const el = document.createElement("span");
        el.style.color = "var(" + name + ")";
        document.body.append(el);
        const c = getComputedStyle(el).color;
        el.remove();
        return c;
      }, name);
    const note = p.locator("#source .code-note");
    await openPrompt("/prompts/settings.json");
    await p.waitForSelector("#source:not(.formatted) .cm-content");
    assert.equal(await p.locator("#source .cm-content").textContent(), settingsJson);
    assert.equal(await note.count(), 0);
    const keyColor = await tokenColor('"name"');
    const valueColor = await tokenColor('"x"');
    const ink = await varColor("--ink");
    assert.notEqual(keyColor, valueColor);
    assert.notEqual(keyColor, ink);
    assert.notEqual(valueColor, ink);
    assert.equal(await p.getAttribute('header [title="Show formatted code"]', "aria-label"), "Show formatted code");
    // The formatted view: pretty-printed, coloured, and the file isn't touched.
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector("#source.formatted .cm-content");
    await note.waitFor();
    assert.equal(await note.innerText(), "JSON · Formatted for reading. The file changes only if you edit here.");
    assert.equal(await p.locator("#source .cm-line").count(), 6);
    await assertNumbersAligned("formatted JSON with the note panel");
    assert.match(await p.locator("#source .cm-content").textContent(), /"count": 1\.0/);
    assert.notEqual(await tokenColor('"name"'), await tokenColor('"x"'));
    await p.locator('header [title="Show code as saved"]').waitFor();
    await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => window.disk["/prompts/settings.json"]), settingsJson);
    assert.equal(await p.locator('header [title="Discard Changes"]').count(), 0);
    assert.equal(await p.locator("header .crumb b").count(), 0);
    await p.keyboard.press("ControlOrMeta+p");
    await p.waitForSelector(".switcher");
    assert.doesNotMatch(await p.locator(".switcher .recent button.pick", { hasText: "settings.json" }).innerText(), /unsaved/);
    await p.keyboard.press("Escape");
    await p.waitForSelector(".switcher", { state: "detached" });
    // One keystroke makes it dirty; undo makes it clean again.
    await p.click("#source .cm-content");
    await p.keyboard.press("ControlOrMeta+End");
    await p.keyboard.type("x");
    await p.locator("header .crumb b").waitFor();
    await p.locator('header [title="Discard Changes"]').waitFor();
    assert.equal(await note.innerText(), "JSON · Edited. Saving writes the formatted version with your changes.");
    await p.keyboard.press("ControlOrMeta+z");
    await p.locator("header .crumb b").waitFor({ state: "detached" });
    assert.equal(await note.innerText(), "JSON · Formatted for reading. The file changes only if you edit here.");
    assert.equal(await p.evaluate(() => window.disk["/prompts/settings.json"]), settingsJson);
    // Saving after an edit writes the formatted text with the edit.
    await p.keyboard.type("x");
    await p.locator("header .crumb b").waitFor();
    await p.keyboard.press("ControlOrMeta+s");
    await p.waitForSelector("dialog.confirm[open]");
    await p.keyboard.press("Enter");
    await p.locator("header .crumb b").waitFor({ state: "detached" });
    assert.equal(await p.evaluate(() => window.disk["/prompts/settings.json"]), '{\n  "name": "x",\n  "count": 1.0,\n  "tags": ["a"]\n}\nx');
    // TypeScript: keywords and comments in their theme colours; formatted by Prettier.
    await openPrompt("/prompts/total.ts");
    await p.waitForSelector("#source:not(.formatted) .cm-content");
    assert.equal(await tokenColor("const"), await varColor("--syntax-keyword"));
    assert.equal(await tokenColor("// sum"), await varColor("--syntax-comment"));
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector("#source.formatted .cm-content");
    await note.waitFor();
    assert.equal(await p.locator("#source .cm-line").first().textContent(), "const total: number = 1; // sum");
    assert.equal(await p.evaluate(() => window.disk["/prompts/total.ts"]), "const  total:number=1 // sum\n");
    // Export works on Markdown files only.
    await p.evaluate(() => (window.exported = undefined));
    await p.evaluate(() => window.command("Export HTML"));
    await p.locator(".notice", { hasText: "Export works on Markdown files." }).waitFor();
    assert.equal(await p.evaluate(() => window.exported), undefined);
    await p.locator(".notice button").first().click();
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector("#source:not(.formatted) .cm-content");
    assert.equal(await p.locator("#source .cm-content").textContent(), "const  total:number=1 // sum");
    // Invalid JSON is shown as saved, still coloured, with the reason.
    await openPrompt("/prompts/bad.json");
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector("#source.formatted .cm-content");
    await note.waitFor();
    assert.match(await note.innerText(), /^JSON · Couldn't format this file, so it's shown as saved: \S/);
    assert.equal(await p.locator("#source .cm-content").textContent(), "{ oops");
    assert.equal(await p.locator("header .crumb b").count(), 0);
    // A wrapped line keeps one number; the next number sits beside the next line, not its second row (#51).
    await openPrompt("/prompts/long.txt");
    await p.waitForSelector("#source .cm-content");
    const wrapped = await assertNumbersAligned("text file with a wrapped line");
    assert.equal(wrapped.lines.length, 4, await p.locator("#source .cm-content").innerText());
    assert.ok(wrapped.lines[2] - wrapped.lines[1] > 3 * 27 * wrapped.zoom, "the long line wraps: " + JSON.stringify(wrapped.lines));
    // A text file still toggles to the rendered Markdown view.
    await openPrompt("/prompts/support-reply.txt");
    await p.waitForSelector("#source .cm-content");
    assert.equal(await p.locator('header [title="Toggle Markdown"]').count(), 1);
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".ProseMirror");
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector("#source .cm-content");
    // #56: a skill with no scripts/ on Claude Code still asks before live tools, and runs with its unsaved edits.
    await p.evaluate(() => {
      window.pickResult = { root: "/skills/code-review", kind: "skill" };
      window.routeAs = "claude-code";
    });
    await p.keyboard.press("ControlOrMeta+p");
    await p.waitForSelector(".switcher");
    await p.locator(".switcher button", { hasText: "Open skill folder" }).click();
    await p.waitForFunction(() => document.querySelector(".skill-switch")?.textContent.includes("code-review"));
    await p.waitForSelector(".ProseMirror");
    await p.click(".ProseMirror");
    await p.keyboard.press("ControlOrMeta+End");
    await p.keyboard.type(" Check tests first.");
    await p.locator("header .crumb b").waitFor();
    await p.locator(".skill-side nav button", { hasText: "Run" }).click();
    const cr = p.locator(".view.run");
    await cr.getByText("Claude Code runs with its own tools", { exact: false }).waitFor();
    await cr.getByLabel("Input").fill("Review this change");
    let crBefore = await p.evaluate(() => window.runs.length);
    await cr.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForSelector("dialog.confirm[open]");
    assert.equal(await p.locator("#confirm-title").innerText(), "Let this run use live tools?");
    assert.match(
      await p.locator("dialog.confirm").innerText(),
      /Claude Code can edit files and run commands on this computer\. It starts in a temporary copy of the skill folder and its file changes there are thrown away, but commands aren't confined to that folder\. This isn't a security sandbox: only allow skills you trust\./,
    );
    await p.getByRole("button", { name: "Allow live tools" }).click();
    await p.waitForFunction((n) => window.runs.length === n + 1, crBefore);
    const crSent = await p.evaluate(() => window.runs.at(-1));
    assert.deepEqual([crSent.root, crSent.live, crSent.scripts, crSent.mode], ["/skills/code-review", true, true, "live"]);
    assert.match(crSent.files["SKILL.md"], /Check tests first\./, "the unsaved edit is sent");
    assert.doesNotMatch(await p.evaluate(() => window.disk["/skills/code-review/SKILL.md"]), /Check tests first/, "and not saved");
    await cr.getByText("Claude Code doesn't report its tool calls in detail; see the log.").waitFor();
    // #56: attach files through the picker; oversized and binary files are refused with a reason.
    await cr.locator("#run-attach").setInputFiles([
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Release notes\n") },
      { name: "diagram.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]) },
      { name: "big.txt", mimeType: "text/plain", buffer: Buffer.alloc(1024 * 1024 + 1, 97) },
      { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 0xff]) },
    ]);
    await cr.locator(".attachments .chip").nth(1).waitFor();
    assert.deepEqual(await cr.locator(".attachments .chip .name").allInnerTexts(), ["notes.txt", "diagram.png"]);
    assert.deepEqual(await cr.locator(".attachments .chip .size").allInnerTexts(), ["14 B", "7 B"]);
    assert.deepEqual(await cr.locator(".attach-warn").allInnerTexts(), ["⚠ big.txt is larger than 1 MB.", "⚠ report.pdf isn't a text file or a PNG, JPEG, GIF or WebP image."]);
    await cr.getByRole("button", { name: "Remove notes.txt" }).click();
    assert.deepEqual(await cr.locator(".attachments .chip .name").allInnerTexts(), ["diagram.png"]);
    assert.equal(await cr.locator(".attach-warn").count(), 0);
    crBefore = await p.evaluate(() => window.runs.length);
    await cr.getByRole("button", { name: "Run", exact: true }).click();
    await p.waitForFunction((n) => window.runs.length === n + 1, crBefore);
    const withFiles = await p.evaluate(() => window.runs.at(-1));
    assert.deepEqual(withFiles.attachments, [{ name: "diagram.png", mime: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]).toString("base64") }]);
    // Attachments stay for the next run until removed.
    await cr.getByRole("button", { name: "Run", exact: true }).waitFor();
    assert.equal(await cr.locator(".attachments .chip").count(), 1);
    await p.evaluate(() => (window.routeAs = undefined));
    console.log("Renderer passed");
  } catch (e) {
    console.log("FAIL:", e.stack?.slice(0, 1500));
    console.log((await p.locator("body").innerText()).slice(0, 600));
    throw e;
  }
} finally {
  await browser?.close();
  await server.close();
}
