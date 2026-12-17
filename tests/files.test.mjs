import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { atomic, restore, snapshot, read, tree } from "../desktop/files.ts";
import {
  fresh,
  empty,
  reconcile,
  dirty,
  clampZoom,
  zoomScale,
  buildTree,
  inside,
  join,
  relative,
  touch,
  newWorkspace,
  MAX_RECENT,
} from "../src/model.ts";
test("zoom is clamped, defaults to 0 and survives a snapshot", (t) => {
  assert.equal(clampZoom(undefined), 0);
  assert.equal(clampZoom("2"), 0);
  assert.equal(clampZoom(NaN), 0);
  assert.equal(clampZoom(2.4), 2);
  assert.equal(clampZoom(9), 4);
  assert.equal(clampZoom(-9), -3);
  assert.equal(empty.zoom, 0);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-z-")), "recovery.json");
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  snapshot(file, { ...empty, zoom: 2 });
  assert.equal(restore(file).zoom, 2);
});
test("zoomScale is 1.2 per step, clamped", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} ≈ ${b}`);
  assert.equal(zoomScale(0), 1);
  near(zoomScale(2), 1.44);
  near(zoomScale(4), 2.0736);
  near(zoomScale(-3), 0.5787);
  assert.equal(zoomScale(9), zoomScale(4));
  assert.equal(zoomScale("2"), 1);
});
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test("unsaved edits in every workspace survive relaunch and external changes", (t) => {
  const root = fixture(t),
    file = path.join(root, "SKILL.md"),
    other = path.join(root, "prompt.txt"),
    session = path.join(root, "recovery.json");
  const base = "\ufeff# Original\r\n";
  fs.writeFileSync(file, base);
  fs.writeFileSync(other, "clean");
  assert.equal(read(file), base);
  const a = { ...newWorkspace(root, "skill"), docs: [{ ...fresh(), path: file, base, text: "new" }] };
  const created = { ...fresh(), path: path.join(root, "references", "new.md"), text: "draft", created: true };
  a.docs.push(created);
  const b = { ...newWorkspace(other, "prompt"), docs: [{ ...fresh(), path: other, base: "clean", text: "clean" }] };
  snapshot(session, { ...empty, workspaces: [a, b], current: a.id });
  assert.equal(read(file), base);
  // Clean documents are stored without text and reread from disk.
  assert.doesNotMatch(fs.readFileSync(session, "utf8"), /"clean"/);
  let s = restore(session);
  assert.equal(s.workspaces[0].docs[0].text, "new");
  assert.equal(s.workspaces[0].docs[1].text, "draft");
  assert.equal(s.workspaces[1].docs[0].text, "clean");
  atomic(file, "external");
  s = restore(session);
  assert.equal(s.workspaces[0].docs[0].conflict, true);
  assert.equal(s.workspaces[0].docs[0].text, "new");
  assert.equal(dirty(s.workspaces[0].docs[0]), true);
  assert.equal(read(file), "external");
});
test("clean documents reload while dirty documents stay intact", () => {
  const d = { ...fresh(), base: "a", text: "a" };
  assert.equal(reconcile(d, "b").text, "b");
  assert.equal(reconcile({ ...d, text: "c" }, "b").text, "c");
  assert.ok(reconcile(d, null).conflict);
});
test("the file tree lists a skill folder and skips Git and dependencies", async (t) => {
  const root = fixture(t);
  for (const rel of ["SKILL.md", "references/fields.md", "evals/cases.yaml", ".git/HEAD", "node_modules/x/index.js"]) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), "x");
  }
  const entries = await tree(root);
  const rels = entries.map((e) => e.rel).sort();
  assert.deepEqual(rels, ["SKILL.md", "evals", "evals/cases.yaml", "references", "references/fields.md"]);
  const nested = buildTree(entries);
  assert.deepEqual(
    nested.map((n) => n.name),
    ["evals", "references", "SKILL.md"],
  );
  assert.deepEqual(nested[1].children.map((n) => n.rel), ["references/fields.md"]);
});
test("paths stay inside their workspace", () => {
  assert.ok(inside("C:\\skills\\a", "C:\\skills\\a\\SKILL.md"));
  assert.ok(inside("C:\\skills\\a", "c:\\Skills\\A\\refs\\x.md"));
  assert.ok(!inside("C:\\skills\\a", "C:\\skills\\ab\\x.md"));
  assert.ok(inside("/s/a", "/s/a"));
  assert.ok(!inside("/s/a", "/s/A/x"));
  assert.ok(!inside("/s/a", "/s/a/../b"));
  assert.equal(join("C:\\s\\a", "refs/x.md"), "C:\\s\\a\\refs\\x.md");
  assert.equal(join("/s/a/", "refs/x.md"), "/s/a/refs/x.md");
  assert.equal(relative("C:\\s\\a", "C:\\s\\a\\refs\\x.md"), "refs/x.md");
});
test("the recent list keeps the newest first and never drops unsaved work", () => {
  let list = [];
  for (let i = 0; i < MAX_RECENT + 3; i++) list = touch(list, newWorkspace("/s/" + i, "skill"), i);
  assert.equal(list.length, MAX_RECENT);
  assert.equal(list[0].root, "/s/" + (MAX_RECENT + 2));
  const busy = list.at(-1);
  busy.docs = [{ ...fresh(), path: busy.root + "/x.md", text: "edit", base: "" }];
  list = touch(list, newWorkspace("/s/new", "skill"), 100);
  assert.ok(list.includes(busy));
  // Reopening the same root moves it to the front instead of duplicating it.
  const again = list.find((w) => w.root === "/s/3");
  list = touch(list, again, 200);
  assert.equal(list[0].root, "/s/3");
  assert.equal(list.filter((w) => w.root === "/s/3").length, 1);
});
test("non UTF-8 input cannot be silently rewritten", (t) => {
  const p = path.join(fixture(t), "binary.md");
  fs.writeFileSync(p, Buffer.from([255, 254, 1]));
  assert.throws(() => read(p));
});
