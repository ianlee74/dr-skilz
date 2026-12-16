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
      persist: (s) => {
        window.session = structuredClone(s);
        sessionStorage.session = JSON.stringify(s);
        return window.failPersist ? "disk full" : "";
      },
      call: async (a, b, c) => {
        (window.log ||= []).push(a);
        if (a === "about")
          return { name: "Dr Skilz", version: "1.2.3", electron: "30.0.0", chrome: "124.0", node: "20.0.0" };
        if (a === "update") return window.updateStatus || "current";
        if (a === "zoom") {
          (window.zooms ||= []).push(b);
          return b;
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
        if (a === "pick") return window.pickResult ?? null;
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
        if (a === "base") return "markasset://test/";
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
    assert.match(await p.locator(".frontmatter").innerText(), /description/);
    assert.match(await p.locator("header .crumb").innerText(), /invoice-extractor \/ SKILL\.md/);
    assert.match(await p.locator(".skill-switch").innerText(), /invoice-extractor/);
    // File tree shows folders and files, SKILL.md first.
    const tree = await p.locator(".tree").innerText();
    assert.match(tree, /evals\//);
    assert.match(tree, /references\//);
    assert.ok(tree.indexOf("evals/") < tree.indexOf("SKILL.md"), "folders first");
    // Nav switches views.
    for (const name of ["Review", "Tests", "Tokens & cost", "History"]) {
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
    assert.match(await p.locator(".side-actions .primary").innerText(), /Save 1 file/);
    await p.keyboard.press("ControlOrMeta+s");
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
    await p.keyboard.press("ControlOrMeta+/");
    await p.waitForSelector(".ProseMirror");
    // Zoom is kept in the session.
    await p.keyboard.press("ControlOrMeta+=");
    await p.waitForFunction(() => window.session?.zoom === 1);
    await p.keyboard.press("ControlOrMeta+0");
    await p.waitForFunction(() => window.session?.zoom === 0);
    // New file in the skill.
    await p.keyboard.press("ControlOrMeta+n");
    await p.fill(".naming", "references/notes.md");
    await p.press(".naming", "Enter");
    await p.waitForFunction(() => "/skills/invoice-extractor/references/notes.md" in window.disk);
    await p.locator(".node", { hasText: "notes.md" }).waitFor();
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
    await p.getByRole("tab", { name: "About", exact: true }).click();
    await p.getByText("Version 1.2.3").waitFor();
    await p.getByRole("button", { name: "Check for updates" }).click();
    await p.locator('[role="status"]').filter({ hasText: "Dr Skilz is up to date." }).waitFor();
    await p.keyboard.press("Escape");
    await p.waitForSelector(".ProseMirror");
    // Release notes appear once, in a dialog.
    await p.evaluate(() => (sessionStorage.notes = JSON.stringify({ version: "9.9.9", text: "# What's New in Dr Skilz 9.9.9\n\n* Thing" })));
    await p.reload();
    await p.waitForSelector(".notes-dialog");
    assert.match(await p.locator(".notes-dialog").innerText(), /What's New in Dr Skilz 9\.9\.9/);
    await p.keyboard.press("Escape");
    await p.click(".notes-dialog button.primary");
    await p.waitForSelector(".notes-dialog", { state: "detached" });
    if (process.env.DRSKILZ_SCREENSHOT) await p.screenshot({ path: process.env.DRSKILZ_SCREENSHOT });
    console.log("Renderer passed");
  } catch (e) {
    console.log((await p.locator("body").innerText()).slice(0, 600));
    throw e;
  }
} finally {
  await browser?.close();
  await server.close();
}
