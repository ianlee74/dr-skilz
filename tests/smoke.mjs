import { _electron as electron } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import os from "node:os";
const home = fs.mkdtempSync(path.join(os.tmpdir(), "markus-test-"));
const dir = path.join(home, "Trips");
fs.mkdirSync(dir);
const file = path.join(dir, "Trail planner.md");
const original =
  "# Trail planner\n\nFollow the ridge.\n\n## Route overview\n\n```mermaid\nflowchart LR\n A --> B\n```\n\n$$\nx^2\n$$\n\n```js\nconst x = 1\n```\n";
fs.writeFileSync(file, original);
fs.writeFileSync(path.join(dir, "Ridge.md"), "ridge ridge");
const mod = process.platform === "darwin" ? "Meta" : "Control";
const env = { ...process.env, MARKUS_TEST_HOME: home };
async function launch(args, run) {
  const start = performance.now();
  const app = await electron.launch({
    args: [".", ...args],
    env,
    timeout: 15000,
  });
  try {
    const page = await app.firstWindow({ timeout: 8000 });
    page.setDefaultTimeout(6000);
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 300));
    });
    page.on("pageerror", console.log);
    try {
      await page.waitForSelector(".ProseMirror,.cm-content");
      console.log("editor ready", Math.round(performance.now() - start), "ms");
      await run(page, app);
    } catch (e) {
      console.log((await page.locator("body").innerText()).slice(0, 600));
      throw e;
    }
  } finally {
    await app.close();
  }
}
await launch([dir], async (p, app) => {
  await p.locator(".file").filter({ hasText: "Trail planner" }).click();
  await p.waitForSelector(".katex");
  await p.waitForSelector(".fence svg");
  await p.waitForSelector(".shiki");
  await p.keyboard.press(mod + "+,");
  await p.selectOption("select", "Paper");
  await p.click('[title="Close settings"]');
  await p.waitForSelector(".shiki.github-light");
  await p.keyboard.press(mod + "+f");
  await p.fill("#find", "ridge");
  await p.press("#find", "Enter");
  await p.waitForSelector('.summary:has-text("4 matches")');
  await p.screenshot({ path: path.join(home, "screen.png") });
  console.log(home);
  await p.keyboard.press("Escape");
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
  assert.equal(fs.readFileSync(file, "utf8"), original);
  assert.match(
    fs.readFileSync(path.join(home, "recovery.json"), "utf8"),
    /Recovery/,
  );
});
await launch([], async (p) => {
  assert.equal(await p.locator("html").getAttribute("data-theme"), "Paper");
  await p.waitForSelector(".cm-content");
  assert.match(await p.locator(".cm-content").innerText(), /Recovery/);
  await p.keyboard.press(mod + "+s");
  await p.waitForTimeout(350);
  assert.match(fs.readFileSync(file, "utf8"), /Recovery/);
});
await launch([file], async (p, app) => {
  await p.waitForSelector(".cm-content, .ProseMirror");
  await p.waitForTimeout(300);
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isFullScreen(),
    ),
    false,
  );
  assert.equal(await p.locator("aside").count(), 0);
  assert.equal(await p.locator(".shell.full").count(), 0);
});
console.log("Passed");
