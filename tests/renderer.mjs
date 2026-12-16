import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
  });
  const p = await browser.newPage({ viewport: { width: 1200, height: 780 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 300));
  });
  p.setDefaultTimeout(5000);
  await p.addInitScript(() => {
    const text =
      "---\nname: trail-planner\ndescription: Plan a day hike\n---\n\n# Trail planner\n\nFollow the ridge to the lake.\n\n## Route overview\n\n```mermaid\nflowchart LR\n A[Trailhead] --> B[Ridge] --> C[Lake]\n```\n\n$$\nx^2\n$$\n\n```js\nconst hours = 1\n```\n";
    const path = "/Trips/Trail planner.md",
      time = Date.now();
    const files = {};
    window.drskilz = {
      mac: navigator.platform.startsWith("Mac"),
      listen: (f) => (window.command = f),
      persist: (s) => {
        (window.log ||= []).push("persist");
        window.session = structuredClone(s);
        sessionStorage.session = JSON.stringify(s);
        return window.failPersist ? "disk full" : "";
      },
      call: async (a, b, q, payload) => {
        (window.log ||= []).push(a);
        if (a === "about")
          return { name: "Dr Skilz", version: "1.2.3", electron: "30.0.0", chrome: "124.0", node: "20.0.0" };
        if (a === "update") {
          if (window.updateFail) throw Error("offline");
          return window.updateStatus || "current";
        }
        if (a === "install") window.installed = true;
        if (a === "importTheme")
          return {
            packageId: "sample",
            themes: ["Dark", "Light"].map((name) => ({
              id: "zip-" + name,
              packageId: "sample",
              name: "Sample " + name,
              url: "/sample-" + name + ".css",
            })),
          };
        if (a === "export") window.exported = payload;
        if (a === "zoom") {
          (window.zooms ||= []).push(b);
          return b;
        }
        if (a === "start")
          return {
            s: window.session ||
              (sessionStorage.session && JSON.parse(sessionStorage.session)) || {
              docs: [{ id: "1", path, time, text, base: text, raw: false }],
              active: "1",
              root: "/Trips",
            },
            files: [],
          };
        if (a === "scan")
          return [
            {
              path,
              folder: "Trips",
              time,
              preview: "Follow the ridge to the lake.",
              hits: q ? 2 : 0,
            },
            {
              path: "/Trips/Ridge.md",
              folder: "Trips",
              time,
              preview: "Other notes",
              hits: q ? 1 : 0,
            },
          ];
        if (a === "save") {
          const p = b.path || "/Trips/Untitled.md";
          files[p] = b.text;
          (window.saved ||= []).push({ path: b.path, as: q, others: payload });
          return { path: p, time: Date.now() };
        }
        if (a === "read")
          return { text: window.fixtures?.[b] ?? files[b] ?? text, time };
        if (a === "base") return "markasset://test/";
      },
    };
  });
  const start = performance.now();
  await p.goto(server.resolvedUrls.local[0]);
  try {
    await p.waitForSelector(".ProseMirror");
    console.log("Renderer ready", Math.round(performance.now() - start));
    await p.waitForSelector(".katex");
    await p.waitForSelector(".fence svg");
    await p.waitForSelector(".shiki");
    let savedZoom;
    {
      const lastZoom = () => p.evaluate(() => window.zooms.at(-1));
      // Persisting is debounced; wait for the saved session instead of sleeping.
      savedZoom = (z) =>
        p.waitForFunction((z) => window.session?.zoom === z, z);
      await p.keyboard.press("ControlOrMeta+=");
      assert.equal(await lastZoom(), 1);
      await savedZoom(1);
      assert.equal(await p.evaluate(() => window.session.zoom), 1);
      await p.keyboard.press("ControlOrMeta+0");
      assert.equal(await lastZoom(), 0);
      const scroller = () =>
        p.evaluate(() => {
          const pm = document.querySelector(".ProseMirror");
          let el = pm;
          while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
          return el ? el.scrollTop : 0;
        });
      const top = await scroller();
      await p.mouse.move(600, 400);
      await p.keyboard.down("Control");
      await p.mouse.wheel(0, 100);
      await p.keyboard.up("Control");
      await p.waitForTimeout(100);
      assert.equal(await lastZoom(), -1, "wheel down zooms out");
      assert.equal(await scroller(), top, "ctrl+wheel must not scroll");
      await savedZoom(-1);
    }
    {
      const lastZoom = () => p.evaluate(() => window.zooms.at(-1));
      assert.equal(await p.evaluate(() => window.session.zoom), -1);
      await p.keyboard.down("Control");
      await p.mouse.wheel(0, -100);
      await p.mouse.wheel(0, -100);
      await p.keyboard.up("Control");
      await p.waitForTimeout(100);
      assert.equal(await lastZoom(), 1);
      await p.keyboard.press("ControlOrMeta+0");
      assert.equal(await lastZoom(), 0);
      for (let i = 0; i < 3; i++) await p.keyboard.press("ControlOrMeta+=");
      await savedZoom(3);
      await p.reload();
      await p.waitForSelector(".ProseMirror");
      assert.equal(await p.evaluate(() => window.zooms[0]), 3);
      await p.keyboard.press("ControlOrMeta+,");
      await p.keyboard.press("ControlOrMeta+-");
      assert.equal(await lastZoom(), 2);
      await p.keyboard.press("Escape");
      await p.waitForSelector(".ProseMirror");
      await p.keyboard.press("ControlOrMeta+0");
      assert.equal(await lastZoom(), 0);
      await savedZoom(0);
    }
    {
      const body =
        "Setext title\n============\n\n* one\n* two\n\nSome __bold__ text\n\n## Second\n\n| a | b |\n|---|---|\n| 1 | 2 |";
      const messy = {
        "/Trips/Messy.md": body,
        "/Trips/MessyCrlf.md": "﻿" + body.replace(/\n/g, "\r\n"),
        "/Trips/Tasks.md": "# Tasks\n\n- [ ] task\n",
      };
      await p.evaluate((f) => (window.fixtures = f), messy);
      const clean = async (path, why) => {
        for (const sel of [
          ".filename b",
          'header [title="Save"]',
          'header [title="Discard Changes"]',
        ])
          assert.equal(await p.locator(sel).count(), 0, why + " " + sel);
        assert.equal(
          await p.evaluate(
            (x) => {
              const d = window.session.docs.find((d) => d.path === x);
              return d.text === d.base;
            },
            path,
          ),
          true,
          why + " text",
        );
      };
      const dirty = async (path) =>
        p.evaluate(
          (x) => {
            const d = window.session.docs.find((d) => d.path === x);
            return d.text !== d.base;
          },
          path,
        );
      const discard = async () => {
        await p.click('header [title="Discard Changes"]');
        await p.waitForSelector("dialog.confirm[open]");
        await p.click("dialog.confirm button.danger");
        await p.waitForSelector("dialog.confirm", { state: "detached" });
        await p.locator(".filename b").waitFor({ state: "detached" });
      };
      for (const path of ["/Trips/Messy.md", "/Trips/MessyCrlf.md"]) {
        await p.evaluate((x) => window.command("files", [x]), path);
        await p.waitForSelector(".ProseMirror");
        await p.waitForTimeout(1250);
        await clean(path, "open");
        await p.click('[title="Toggle Markdown"]');
        await p.waitForSelector(".cm-content");
        await p.waitForTimeout(1250);
        await clean(path, "to source");
        await p.keyboard.press("ControlOrMeta+/");
        await p.waitForSelector(".ProseMirror");
        await p.waitForTimeout(1250);
        await clean(path, "to rendered");
        await p.click('[title="Toggle Markdown"]');
        await p.waitForSelector(".cm-content");
        await p.keyboard.press("ControlOrMeta+/");
        await p.waitForSelector(".ProseMirror");
        await p.waitForTimeout(1250);
        await clean(path, "repeat");
        await p.click(".ProseMirror p");
        await p.keyboard.type("x");
        await p.locator(".filename b").waitFor();
        await p.keyboard.press("ControlOrMeta+z");
        await p.locator(".filename b").waitFor({ state: "detached" });
        await p.waitForTimeout(1250);
        await clean(path, "undo");
        // source edit survives toggles
        await p.keyboard.press("ControlOrMeta+/");
        await p.waitForSelector(".cm-content");
        await p.click(".cm-content");
        await p.keyboard.press("ControlOrMeta+End");
        await p.keyboard.type("zz");
        await p.locator(".filename b").waitFor();
        await p.keyboard.press("ControlOrMeta+/");
        await p.waitForSelector(".ProseMirror");
        await p.keyboard.press("ControlOrMeta+/");
        await p.waitForSelector(".cm-content");
        assert.match(await p.locator(".cm-content").innerText(), /zz$/);
        await p.waitForTimeout(1250);
        assert.equal(await dirty(path), true);
        await discard();
        await p.evaluate(() => window.command("Close Document"));
        await p.waitForTimeout(100);
      }
      await p.evaluate(() => window.command("files", ["/Trips/Tasks.md"]));
      await p.waitForSelector(".ProseMirror");
      await p.waitForSelector("li[data-item-type=task]");
      await p.waitForTimeout(1250);
      await clean("/Trips/Tasks.md", "tasks open");
      const box = await p.locator("li[data-item-type=task]").boundingBox();
      await p.mouse.click(box.x + 5, box.y + box.height / 2);
      await p.locator(".filename b").waitFor();
      await discard();
      await p.evaluate(() => window.command("Close Document"));
      await p.waitForTimeout(100);
      await p.evaluate(() => (window.fixtures = undefined));
    }
    assert.match(await p.locator(".frontmatter").innerText(), /description/);
    assert.equal(await p.locator(".ProseMirror hr").count(), 0);
    assert.equal(await p.locator(".ProseMirror h2", { hasText: "name:" }).count(), 0);
    await p.keyboard.press("ControlOrMeta+f");
    await p.fill("#find", "ridge");
    await p.press("#find", "Enter");
    await p.waitForSelector('.summary:has-text("3 matches")');
    assert.deepEqual(await p.locator(".file b").allTextContents(), ["2", "1"]);
    if (process.env.DRSKILZ_SCREENSHOT)
      await p.screenshot({ path: process.env.DRSKILZ_SCREENSHOT });
    await p.keyboard.press("Escape");
    const ridge = () => p.locator(".file", { hasText: "Ridge.md" });
    await p.locator(".item", { hasText: "Ridge.md" }).hover();
    await p
      .locator(".item", { hasText: "Ridge.md" })
      .locator(".remove")
      .click();
    await ridge().waitFor({ state: "detached" });
    await p.waitForFunction(() =>
      window.session?.hide?.includes("/Trips/Ridge.md"),
    );
    await p.keyboard.press("ControlOrMeta+f");
    await p.fill("#find", "ridge");
    await p.press("#find", "Enter");
    await p.waitForSelector('.summary:has-text("2 matches across 1 files")');
    await p.keyboard.press("Escape");
    await p.evaluate(() => window.command("Show Hidden Files"));
    await ridge().waitFor();
    await p.waitForFunction(() => window.session.hide.length === 0);
    await ridge().focus();
    await p.keyboard.press("Delete");
    await ridge().waitFor({ state: "detached" });
    await p.evaluate(() => window.command("Show Hidden Files"));
    await ridge().waitFor();
    await p.click(".ProseMirror h1");
    await p.keyboard.press(
      process.platform === "darwin" ? "Meta+ArrowRight" : "End",
    );
    await p.keyboard.type(" updated");
    await p.keyboard.press("ControlOrMeta+,");
    await p.getByRole("heading", { name: "Settings" }).waitFor();
    assert.equal(await p.locator('[role="dialog"]').count(), 0);
    assert.equal(await p.locator("section").isVisible(), false);
    const tab = (name) => p.getByRole("tab", { name, exact: true });
    assert.equal(await p.getByRole("tab").count(), 5);
    assert.equal(await tab("Appearance").getAttribute("aria-selected"), "true");
    assert.equal(await p.getByRole("checkbox").count(), 0);
    if (process.env.SETTINGS_SCREENSHOT)
      await p.screenshot({ path: process.env.SETTINGS_SCREENSHOT });
    await tab("Appearance").focus();
    await p.keyboard.press("ArrowDown");
    await p.getByRole("tabpanel", { name: "Editor" }).waitFor();
    assert.equal(await p.locator("select").count(), 0);
    await p.getByLabel("Spell check prose").click();
    await tab("Default editor").click();
    if (process.platform === "darwin") {
      await p.getByText(/In Finder, choose Get Info/).waitFor();
    } else {
      await p
        .getByRole("button", { name: "Open default apps settings" })
        .waitFor();
    }
    await p.keyboard.press("End");
    await p.getByRole("tabpanel", { name: "About" }).waitFor();
    await p.getByText("Version 1.2.3").waitFor();
    const status = p.locator('[role="status"]');
    await p.getByRole("button", { name: "Check for updates" }).click();
    await status.filter({ hasText: "Dr Skilz is up to date." }).waitFor();
    assert.ok((await p.evaluate(() => window.log)).includes("update"));
    await p.evaluate(() => (window.updateStatus = "downloading"));
    await p.getByRole("button", { name: "Check for updates" }).click();
    await status.filter({ hasText: "Downloading an update" }).waitFor();
    await p.evaluate(() => (window.updateFail = true));
    await p.getByRole("button", { name: "Check for updates" }).click();
    await status.filter({ hasText: "Could not check for updates" }).waitFor();
    assert.equal(await p.locator(".notice").count(), 0);
    await p.evaluate(() => {
      window.updateFail = false;
      window.updateStatus = "";
    });
    await p.getByRole("button", { name: "Release notes on GitHub" }).click();
    assert.ok((await p.evaluate(() => window.log)).includes("link"));
    await tab("Editor").click();
    assert.equal(await p.getByLabel("Spell check prose").isChecked(), false);
    await p.keyboard.press("Escape");
    await p.waitForSelector(".ProseMirror:focus");
    await p.keyboard.type("!");
    assert.match(await p.locator(".ProseMirror h1").innerText(), /updated!$/);
    await p.keyboard.press("ControlOrMeta+z");
    assert.doesNotMatch(await p.locator(".ProseMirror h1").innerText(), /!$/);
    await p.keyboard.press("ControlOrMeta+Shift+z");
    await p.click('[title="Toggle Markdown"]');
    await p.waitForSelector(".cm-content");
    assert.match(await p.locator(".cm-content").innerText(), /updated/);
    const markColor = () =>
      p.evaluate(() => {
        const s = [...document.querySelectorAll(".cm-line span")].find(
          (e) => e.textContent === "#",
        );
        return s && getComputedStyle(s).color;
      });
    const midnightMark = await markColor();
    assert.notEqual(midnightMark, "rgb(64, 71, 64)");
    assert.equal(midnightMark, "rgb(168, 175, 255)");
    await p.keyboard.press(
      process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End",
    );
    await p.keyboard.type("Recovery");
    await p.waitForTimeout(1250);
    assert.match(
      await p.evaluate(() => window.session.docs[0].text),
      /Recovery/,
    );
    assert.ok(
      (await p.evaluate(() => window.session.docs[0].text)).startsWith(
        "---\nname: trail-planner\ndescription: Plan a day hike\n---\n",
      ),
    );
    await p.keyboard.press("ControlOrMeta+f");
    await p.fill("#find", "ridge");
    await p.press("#find", "Enter");
    await p.waitForSelector(".found");
    await p.keyboard.press("Escape");
    await p.click('[title="Settings…"]');
    await p.selectOption("select", "Sage");
    await p.selectOption("select", "Paper");
    await p.waitForSelector('html[data-theme="Paper"]');
    assert.equal(
      await p
        .locator(".shell")
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(255, 246, 232)",
    );
    assert.equal(await markColor(), "rgb(160, 45, 18)");
    await p.setViewportSize({ width: 680, height: 440 });
    await tab("Editor").click();
    await p.getByLabel("Show line numbers").click();
    await tab("About").click();
    await p.getByText("Version 1.2.3").waitFor();
    assert.equal(
      await p
        .locator(".settings")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    await tab("Feedback").click();
    await p
      .getByRole("button", { name: "Report a bug" })
      .scrollIntoViewIfNeeded();
    assert.equal(
      await p
        .locator(".settings")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    await p.click('[title="Close settings"]');
    await p.waitForSelector(".cm-content:focus");
    await p.keyboard.type("!");
    assert.match(
      await p.locator(".cm-content").innerText(),
      /Follow the ! to the lake/,
    );
    await p.keyboard.press("ControlOrMeta+z");
    assert.match(
      await p.locator(".cm-content").innerText(),
      /Follow the ridge to the lake/,
    );
    await p.setViewportSize({ width: 1200, height: 780 });
    await p.click('[title="Toggle Markdown"]');
    await p.waitForSelector(".ProseMirror");
    assert.match(await p.locator(".ProseMirror").innerText(), /Recovery/);
    const ratio = () =>
      p.evaluate(() => {
        const a = document.querySelector("article");
        const w = document.getElementById("write");
        const cs = getComputedStyle(a);
        const inner =
          a.clientWidth -
          parseFloat(cs.paddingLeft) -
          parseFloat(cs.paddingRight);
        return w.getBoundingClientRect().width / inner;
      });
    for (const width of [1600, 2000]) {
      await p.setViewportSize({ width, height: 780 });
      assert.ok(Math.abs((await ratio()) - 0.75) < 0.01);
      assert.ok(
        await p
          .locator("article")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
    }
    await p.setViewportSize({ width: 1200, height: 780 });
    await p.evaluate(() => window.command("Close Folder"));
    await p.keyboard.press("ControlOrMeta+f");
    await p.waitForSelector("main #find");
    await p.fill("#find", "updated");
    await p.press("#find", "Enter");
    await p.waitForSelector('.bar small:has-text("1 of 1")');
    await p.keyboard.press("Escape");
    await p.evaluate(() => window.command("Export HTML"));
    const html = await p.evaluate(() => window.exported);
    assert.match(html, /Recovery/);
    assert.match(html, /Plan a day hike/);
    assert.doesNotMatch(html.split("<body>")[1], /contenteditable="true"/);
    await p.keyboard.press("F11");
    await p.waitForSelector(".shell.full");
    await p.keyboard.press("Escape");
    await p.waitForSelector(".shell:not(.full)");
    await p.waitForFunction(
      () =>
        window.session?.theme === "Paper" &&
        !window.session.docs[0].raw &&
        window.session.root === "",
    );
    await p.addInitScript(
      (session) => {
        window.session = session;
      },
      await p.evaluate(() => window.session),
    );
    await p.reload();
    await p.waitForSelector('html[data-theme="Paper"] .shiki.github-light');
    await p.route("**/sample-*.css", (route) =>
      route.fulfill({
        contentType: "text/css",
        body: ":root { --bg-color: #dedee0; --text-color: #4b4b4e; } #write { max-width:680px }",
      }),
    );
    await p.click('[title^="Settings"]');
    await p.getByRole("button", { name: /Import theme ZIP/ }).click();
    await p.waitForFunction(
      () =>
        getComputedStyle(document.querySelector(".shell")).backgroundColor ===
        "rgb(222, 222, 224)",
    );
    assert.equal(await p.locator("select").inputValue(), "zip-Light");
    assert.equal(await p.locator('option[value^="zip-"]').count(), 2);
    await p.selectOption("select", "Midnight");
    await p.waitForSelector('link[href^="/sample-"]', { state: "detached" });
    assert.equal(await p.locator('header [title="Save"]').count(), 0);
    await p.click('[title="Close settings"]');
    await p.waitForSelector(".ProseMirror");
    await p.waitForSelector(".filename b");
    assert.equal(await p.locator('header [title="Save"]').count(), 1);
    await p.click('header [title="Save"]');
    await p.waitForSelector(".filename b", { state: "detached" });
    assert.equal(await p.locator('header [title="Save"]').count(), 0);
    const last = () => p.evaluate(() => window.saved.at(-1));
    let sv = await last();
    assert.equal(sv.path, "/Trips/Trail planner.md");
    assert.equal(sv.as, false);
    await p.evaluate(() => window.command("New"));
    await p.click(".ProseMirror");
    await p.keyboard.type("Draft notes");
    await p.waitForSelector(".item .save");
    assert.equal(await p.locator(".item .save").count(), 1);
    await p.locator(".file", { hasText: "Trail planner" }).click();
    await p.click(".item .save");
    await p.waitForFunction(() => !document.querySelector(".item .save"));
    sv = await last();
    assert.equal(sv.as, false);
    assert.ok(!sv.path);
    assert.ok(sv.others.includes("/Trips/Trail planner.md"));
    assert.equal(await p.locator(".filename").innerText(), "Untitled.md");
    await p.click(".ProseMirror");
    await p.keyboard.press("ControlOrMeta+End");
    await p.keyboard.type(" more");
    await p.locator(".file", { hasText: "Trail planner" }).click();
    await p.click(".item .save");
    await p.waitForFunction(() => !document.querySelector(".item .save"));
    sv = await last();
    assert.equal(sv.path, "/Trips/Untitled.md");
    assert.equal(await p.locator(".filename").innerText(), "Trail planner.md");
    // Discard a saved file's edits
    await p.locator(".ProseMirror p").first().click();
    await p.keyboard.press("End");
    await p.keyboard.type(" zzedit");
    await p.waitForSelector(".filename b");
    await p.waitForSelector('header [title="Save"]');
    await p.waitForSelector('header [title="Discard Changes"]');
    await p.click('header [title="Discard Changes"]');
    await p.waitForSelector("dialog.confirm[open]");
    assert.equal(
      await p.evaluate(() => document.activeElement?.textContent),
      "Cancel",
    );
    // Themed with the active theme's panel colour
    assert.match(
      await p.evaluate(
        () => getComputedStyle(document.querySelector("dialog.confirm")).backgroundColor,
      ),
      /^rgb\(/,
    );
    // Escape cancels without touching other state
    await p.keyboard.press("Escape");
    await p.waitForSelector("dialog.confirm", { state: "detached" });
    assert.match(await p.locator(".ProseMirror").innerText(), /zzedit/);
    assert.equal(await p.locator(".shell.full").count(), 0);
    // Cancel button
    await p.click('header [title="Discard Changes"]');
    await p.waitForSelector("dialog.confirm[open]");
    await p.click("dialog.confirm button >> nth=0");
    await p.waitForSelector("dialog.confirm", { state: "detached" });
    assert.match(await p.locator(".ProseMirror").innerText(), /zzedit/);
    // Backdrop click cancels
    await p.click('header [title="Discard Changes"]');
    await p.waitForSelector("dialog.confirm[open]");
    await p.mouse.click(5, 5);
    await p.waitForSelector("dialog.confirm", { state: "detached" });
    assert.match(await p.locator(".ProseMirror").innerText(), /zzedit/);
    // Discard
    await p.click('header [title="Discard Changes"]');
    await p.waitForSelector("dialog.confirm[open]");
    await p.click("dialog.confirm button.danger");
    await p.waitForSelector(".filename b", { state: "detached" });
    assert.ok(
      await p.evaluate(
        () => !window.log.includes("discard") && !window.log.includes("closeDoc"),
      ),
    );
    assert.doesNotMatch(await p.locator(".ProseMirror").innerText(), /zzedit/);
    assert.ok(
      await p.evaluate(() =>
        window.session.docs.every((d) => !d.text.includes("zzedit")),
      ),
    );
    assert.equal(await p.locator('header [title="Discard Changes"]').count(), 0);
    assert.equal(await p.locator('header [title="Save"]').count(), 0);
    // Discard a draft from the sidebar
    await p.evaluate(() => window.command("New"));
    await p.click(".ProseMirror");
    await p.keyboard.type("Throwaway");
    await p.waitForSelector(".item .discard");
    const rows = await p.locator(".item").count();
    await p.click(".item.unsaved .discard");
    await p.waitForSelector("dialog.confirm[open]");
    assert.match(
      await p.locator("dialog.confirm h2").innerText(),
      /^Discard Untitled( \d+)?\?$/,
    );
    await p.click("dialog.confirm button.danger");
    await p.waitForFunction((n) => document.querySelectorAll(".item").length < n, rows);
    assert.ok(
      await p.evaluate(() =>
        window.session.docs.every((d) => !d.text.includes("Throwaway")),
      ),
    );
    // Settings mode ignores the command
    await p.click('header [title="Settings…"]');
    await p.keyboard.type("");
    await p.evaluate(() => window.command("Discard Changes"));
    assert.equal(await p.locator("dialog.confirm").count(), 0);
    await p.click('[title="Close settings"]');
    await p.click(".ProseMirror");
    await p.keyboard.type("x");
    await p.locator(".file", { hasText: "Untitled" }).click();
    await p.click(".ProseMirror");
    await p.keyboard.type(" dirty");
    await p.evaluate(() => (window.log = []));
    await p.locator(".item", { hasText: "Untitled" }).locator(".remove").click();
    await p.waitForSelector("dialog.confirm[open]");
    // No stacking while open
    await p.keyboard.press("Control+w");
    assert.equal(await p.locator("dialog[open]").count(), 1);
    await p.click("dialog.confirm button >> nth=0");
    await p.waitForSelector("dialog.confirm", { state: "detached" });
    assert.equal(await p.locator(".file").count(), 2);
    await p.locator(".item", { hasText: "Untitled" }).locator(".remove").click();
    await p.waitForSelector("dialog.confirm[open]");
    await p.click("dialog.confirm button.danger");
    await p.waitForFunction(() => window.session.docs.length === 1);
    await p.locator("aside").waitFor({ state: "detached" });
    assert.equal(await p.locator("header .update").count(), 0);
    const icons = ["Toggle Markdown", "Full Screen", "Settings…"];
    const xs = async () =>
      Promise.all(
        icons.map(
          async (t) =>
            (await p.locator(`header [title="${t}"]`).boundingBox()).x,
        ),
      );
    const before = await xs();
    await p.evaluate(() => window.command("update-ready"));
    await p.waitForSelector("header .update");
    assert.equal(await p.locator("header .update").innerText(), "Update");
    const after = await xs();
    before.forEach((x, i) => assert.ok(Math.abs(after[i] - x) < 1));
    const pill = (await p.locator("header .update").boundingBox()).x;
    assert.ok(pill < after[0]);
    assert.ok(
      await p.evaluate(() =>
        document
          .querySelector("header .filename")
          .nextElementSibling.classList.contains("update"),
      ),
    );
    await p.evaluate(() => window.command("Settings…"));
    await p.waitForSelector('[title="Close settings"]');
    assert.equal(await p.locator("header .update").count(), 1);
    assert.ok(
      await p.evaluate(() =>
        document
          .querySelector("header .filename")
          .nextElementSibling.classList.contains("update"),
      ),
    );
    await p.click('[title="Close settings"]');
    await p.evaluate(() => window.command("Full Screen"));
    await p.waitForSelector(".shell.full");
    assert.equal(await p.locator("header .update").count(), 1);
    await p.evaluate(() => window.command("Full Screen"));
    await p.waitForSelector(".shell:not(.full)");
    await p.evaluate(() => {
      window.failPersist = true;
      window.log = [];
    });
    await p.click("header .update");
    await p.waitForSelector(".notice");
    assert.ok(!(await p.evaluate(() => window.log.includes("install"))));
    assert.equal(await p.locator("header .update").innerText(), "Update");
    assert.equal(await p.locator("header .update").isDisabled(), false);
    await p.click(".notice button");
    await p.evaluate(() => {
      window.failPersist = false;
      window.log = [];
    });
    await p.click("header .update");
    await p.waitForFunction(() => window.installed);
    const log = await p.evaluate(() => window.log);
    assert.ok(log.indexOf("persist") >= 0);
    assert.ok(log.indexOf("persist") < log.indexOf("install"));
    {
      const n = await browser.newPage({ viewport: { width: 1200, height: 780 } });
      n.on("pageerror", console.error);
      n.setDefaultTimeout(5000);
      await n.addInitScript(() => {
        const note =
          "# What's New in Dr Skilz 9.9.9\n\n## Dr Skilz 9.9.9\n\n### What's Changed\n\n* Thing in [PR 30](https://github.com/ianlee74/dr-skilz/pull/30)\n\n[All releases on GitHub](https://github.com/ianlee74/dr-skilz/releases)\n";
        window.drskilz = {
          mac: false,
          listen: (f) => (window.command = f),
          persist: (s) => {
            window.session = structuredClone(s);
            return "";
          },
          call: async (a) => {
            (window.log ||= []).push(a);
            if (a === "start")
              return {
                s: {
                  docs: [
                    {
                      id: "1",
                      path: "/Trips/A.md",
                      time: 1,
                      text: "# A\n",
                      base: "# A\n",
                      raw: false,
                    },
                  ],
                  active: "1",
                  root: "",
                },
                files: [],
              };
            if (a === "notes") return { version: "9.9.9", text: note };
            if (a === "scan") return [];
            if (a === "read") return { text: "# A\n", time: 1 };
            if (a === "base") return "markasset://test/";
          },
        };
      });
      await n.goto(server.resolvedUrls.local[0]);
      await n.waitForSelector(".ProseMirror a");
      assert.equal(
        (await n.locator(".filename").innerText()).trim(),
        "What's New in Dr Skilz 9.9.9",
      );
      for (const sel of [
        ".filename b",
        'header [title="Save"]',
        'header [title="Discard Changes"]',
      ])
        assert.equal(await n.locator(sel).count(), 0, sel);
      assert.equal(await n.locator(".file").count(), 2);
      await n.waitForFunction(() => window.session);
      assert.equal(
        await n.evaluate(() => window.session.docs.some((d) => d.notes)),
        false,
      );
      await n.locator(".ProseMirror a").first().click();
      assert.ok(await n.evaluate(() => window.log.includes("link")));
      await n.click(".ProseMirror h3");
      await n.keyboard.press("End");
      await n.keyboard.type(" edited");
      await n.waitForSelector(".filename b");
      await n.waitForFunction(() => window.session.docs.some((d) => d.notes));
      await n.close();
    }
    console.log("Renderer passed");
  } catch (e) {
    console.log((await p.locator("body").innerText()).slice(0, 600));
    throw e;
  }
} finally {
  await browser?.close();
  server.httpServer.close();
}
