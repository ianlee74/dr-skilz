import { _electron as electron } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import os from "node:os";
const home = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-test-"));
const dir = path.join(home, "invoice-extractor");
fs.mkdirSync(path.join(dir, "references"), { recursive: true });
const file = path.join(dir, "SKILL.md");
const original =
  "---\nname: invoice-extractor\ndescription: Extracts invoice fields.\n---\n\n# Invoice extractor\n\nRead the invoice.\n\n```mermaid\nflowchart LR\n A --> B\n```\n\n$$\nx^2\n$$\n\n```js\nconst x = 1\n```\n";
fs.writeFileSync(file, original);
fs.writeFileSync(path.join(dir, "references", "fields.md"), "# Fields\n");
const prompt = path.join(home, "support-reply.txt");
fs.writeFileSync(prompt, "Be kind.\n");
const mod = process.platform === "darwin" ? "Meta" : "Control";
const env = { ...process.env, DRSKILZ_TEST_HOME: home };
async function launch(args, run) {
  const start = performance.now();
  const app = await electron.launch({
    args: [".", ...args],
    env,
    timeout: 15000,
  });
  try {
    const page = await app.firstWindow({ timeout: 8000 });
    // macOS CI runners draw slowly: a click waits for two steady frames and a screenshot
    // took 1-4 s there (100 fresh runners), so 6 s left too little headroom.
    page.setDefaultTimeout(15000);
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 300));
    });
    page.on("pageerror", console.log);
    try {
      await page.waitForSelector(".ProseMirror,.cm-content");
      console.log("editor ready", Math.round(performance.now() - start), "ms");
      await run(page, app);
      console.log("launch passed", Math.round(performance.now() - start), "ms");
    } catch (e) {
      console.log((await page.locator("body").innerText()).slice(0, 600));
      // Say whether the window was still drawing when the step gave up.
      const state = await Promise.all([
        app.evaluate(({ BrowserWindow }) => {
          const w = BrowserWindow.getAllWindows()[0];
          return { visible: w.isVisible(), focused: w.isFocused(), minimized: w.isMinimized() };
        }),
        page.evaluate(() => Promise.race([
          new Promise((r) => requestAnimationFrame(() => r({ page: document.visibilityState, frame: true }))),
          new Promise((r) => setTimeout(() => r({ page: document.visibilityState, frame: false }), 1000)),
        ])),
      ]).catch((x) => [String(x)]);
      console.log("failed after", Math.round(performance.now() - start), "ms; window", JSON.stringify(state));
      throw e;
    }
  } finally {
    await app.close();
  }
}
await launch([dir], async (p, app) => {
  await p.waitForSelector(".katex");
  await p.waitForSelector(".fence svg");
  await p.waitForSelector(".shiki");
  // Copy goes through main's clipboard; every permission request is still refused (#26).
  await p.locator(".ProseMirror .fence button", { hasText: "Copy" }).click();
  await p.locator(".ProseMirror .fence button", { hasText: "Copied" }).waitFor();
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), "const x = 1");
  assert.equal(await p.locator(".notice").count(), 0);
  assert.equal(await p.evaluate(() => window.drskilz.call("copy", "dr-skilz copy ✓\n")), true);
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), "dr-skilz copy ✓\n");
  assert.equal(await p.evaluate(() => Notification.requestPermission()), "denied");
  assert.match(await p.locator(".skill-switch").innerText(), /invoice-extractor/);
  await p.locator(".node", { hasText: "fields.md" }).waitFor();
  await p.keyboard.press(mod + "+,");
  await p.selectOption(".settings select", "Paper");
  await p.click('[title="Close settings"]');
  await p.waitForSelector(".shiki.github-light");
  const shot = performance.now();
  await p.screenshot({ path: path.join(home, "screen.png"), timeout: 30000 });
  console.log("screenshot", Math.round(performance.now() - shot), "ms");
  console.log(home);
  await p.click(".ProseMirror h1");
  await p.keyboard.press(
    process.platform === "darwin" ? "Meta+ArrowRight" : "End",
  );
  await p.keyboard.type(" updated");
  await p.click('[title="Toggle Markdown"]');
  await p.waitForSelector(".cm-content");
  assert.match(await p.locator(".cm-content").innerText(), /updated/);
  await p.keyboard.press(
    process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End",
  );
  await p.keyboard.type("Recovery");
  await p.waitForTimeout(1250);
  assert.equal(fs.readdirSync(path.join(home, "history")).length, 1);
  assert.equal(fs.readFileSync(file, "utf8"), original);
  assert.match(
    fs.readFileSync(path.join(home, "recovery.json"), "utf8"),
    /Recovery/,
  );
  await p.keyboard.press(mod + "+=");
  await p.keyboard.press(mod + "+=");
  await p.waitForTimeout(300);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(home, "recovery.json"), "utf8")).zoom,
    2,
  );
  // Zoom scales the document through CSS; the page itself is never zoomed.
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.getZoomLevel(),
    ),
    0,
  );
  assert.equal(await p.locator("article").evaluate((a) => a.style.getPropertyValue("--zoom")), "1.44");
});
await launch([], async (p, app) => {
  assert.equal(await p.locator("html").getAttribute("data-theme"), "Paper");
  await p.waitForSelector(".cm-content");
  // CodeMirror renders only visible lines, so go to the end first.
  await p.locator(".cm-content").focus();
  await p.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
  await p.locator(".cm-content", { hasText: "Recovery" }).waitFor();
  const zoomLevel = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.getZoomLevel(),
    );
  const cssZoom = () => p.locator("article").evaluate((a) => a.style.getPropertyValue("--zoom"));
  // The saved level comes back through CSS, not page zoom.
  assert.equal(await zoomLevel(), 0);
  assert.equal(await cssZoom(), "1.44");
  await p.keyboard.press(mod + "+0");
  await p.waitForTimeout(100);
  assert.equal(await zoomLevel(), 0);
  assert.equal(await cssZoom(), "1");
  // A page zoom left by an older build is cleared on load.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomLevel(2));
  assert.equal(await zoomLevel(), 2);
  await p.waitForTimeout(1250);
  await p.reload();
  await p.waitForSelector(".cm-content");
  await p.waitForTimeout(200);
  assert.equal(await zoomLevel(), 0);
  // CodeMirror renders only visible lines, so go to the end again.
  await p.locator(".cm-content").focus();
  await p.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
  await p.locator(".cm-content", { hasText: "Recovery" }).waitFor();
  await p.keyboard.press(mod + "+s");
  await p.waitForSelector("dialog.confirm[open]");
  await p.keyboard.press("Enter");
  await p.waitForTimeout(350);
  assert.match(fs.readFileSync(file, "utf8"), /Recovery/);
  // Local history lives in app data, never in the skill folder. Commit clears the undo list and keeps a version (#44).
  await p.waitForTimeout(900);
  const kept = fs.readdirSync(path.join(home, "history"));
  assert.equal(kept.length, 1);
  const { history } = JSON.parse(fs.readFileSync(path.join(home, "history", kept[0]), "utf8"));
  assert.equal(history.steps.length, 0);
  assert.equal(history.versions.at(-1).kind, "commit");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["SKILL.md", "references"]);
});
await launch([prompt], async (p, app) => {
  await p.waitForSelector(".cm-content");
  await p.waitForTimeout(300);
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isFullScreen(),
    ),
    false,
  );
  assert.match(await p.locator(".skill-switch").innerText(), /support-reply\.txt/);
  assert.match(await p.locator("header .flip").innerText(), /invoice-extractor/);
  // The title bar shows and hides the assistant; the shortcut works, on Settings too.
  await p.locator('header [aria-label="Assistant"]').waitFor();
  await p.locator(".assistant").waitFor();
  await p.keyboard.press(mod + "+Shift+A");
  await p.locator(".assistant").waitFor({ state: "detached" });
  await p.keyboard.press(mod + "+Shift+A");
  await p.locator(".assistant").waitFor();
  await p.keyboard.press(mod + "+,");
  await p.locator("main.settings").waitFor();
  await p.locator('header [aria-label="Assistant"]').waitFor();
  await p.keyboard.press(mod + "+Shift+A");
  await p.locator(".assistant").waitFor({ state: "detached" });
  await p.keyboard.press(mod + "+Shift+A");
  await p.locator(".assistant").waitFor();
  await p.click('[title="Close settings"]');
  await p.waitForSelector(".cm-content");
  // History mode's shortcut works through the menu, here on a prompt file (#44): the file compares with itself.
  await p.keyboard.press(mod + "+Shift+H");
  await p.locator(".hm-side").waitFor();
  await p.locator(".hm-edit .side-diff").waitFor();
  assert.match(await p.locator(".hm-crumb").innerText(), /support-reply\.txt/);
  await p.keyboard.press(mod + "+Shift+H");
  await p.locator(".hm-side").waitFor({ state: "detached" });
  await p.waitForSelector(".cm-content");
  // A file outside any opened workspace can't be read.
  const denied = await p.evaluate((f) => window.drskilz.call("read", f).then(() => "read", (e) => String(e)), path.join(home, "recovery.json"));
  assert.match(denied, /Open this file first/);
  // Providers load in the real main process, subscriptions included.
  const list = await p.evaluate(() => window.drskilz.call("providers"));
  assert.deepEqual(list.map((x) => x.id), ["anthropic", "openai", "ollama", "claude-code", "codex"]);
  assert.ok(!list.some((x) => x.gated));
  assert.equal(list.find((x) => x.id === "codex").serves, "openai");
  // Model profiles load from the app folder, without problems.
  const loaded = await p.evaluate(() => window.drskilz.call("profiles"));
  assert.deepEqual(loaded.problems, []);
  assert.ok(loaded.profiles.length >= 7, "profiles: " + loaded.profiles.length);
  assert.ok(loaded.profiles.some((x) => x.id === "claude-opus-5-5"));
});
{
  const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
  const marker = "NOTESMARKER" + Date.now();
  const fixture = path.join(home, "releases.json");
  fs.writeFileSync(
    fixture,
    JSON.stringify([
      {
        tag_name: "v" + version,
        draft: false,
        prerelease: false,
        body: "## What's Changed\n* " + marker,
      },
    ]),
  );
  fs.writeFileSync(
    path.join(home, "version.json"),
    JSON.stringify({ version: "0.0.1" }),
  );
  const saved = env.DRSKILZ_TEST_NOTES;
  env.DRSKILZ_TEST_NOTES = fixture;
  try {
    await launch([], async (p) => {
      await p.waitForSelector(".notes-dialog");
      assert.match(
        await p.locator(".notes-dialog").innerText(),
        new RegExp("What's New in Dr Skilz " + version.replace(/\./g, "\\.")),
      );
      await p.waitForSelector("text=" + marker);
      assert.equal(
        JSON.parse(fs.readFileSync(path.join(home, "version.json"), "utf8"))
          .version,
        version,
      );
    });
  } finally {
    if (saved === undefined) delete env.DRSKILZ_TEST_NOTES;
    else env.DRSKILZ_TEST_NOTES = saved;
  }
  await launch([], async (p) => {
    await p.waitForTimeout(800);
    assert.equal(await p.locator(".notes-dialog").count(), 0);
    assert.doesNotMatch(
      fs.readFileSync(path.join(home, "recovery.json"), "utf8"),
      new RegExp(marker),
    );
  });
}
console.log("Passed");
