import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { atomic, restore, snapshot, read, scan } from "../desktop/files.ts";
import { fresh, empty, reconcile, dirty } from "../src/model.ts";
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "markus-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test("draft survives relaunch and external changes without writing the original", (t) => {
  const root = fixture(t),
    file = path.join(root, "doc.md"),
    session = path.join(root, "recovery.json");
  const base = "\ufeff# Original\r\n";
  fs.writeFileSync(file, base);
  assert.equal(read(file), base);
  const draft = { ...fresh(), path: file, base, text: "new" };
  const unsaved = { ...fresh(), text: "new document" };
  snapshot(session, { ...empty, docs: [draft, unsaved], active: draft.id });
  assert.equal(read(file), base);
  assert.equal(restore(session).docs[0].text, "new");
  atomic(file, "external");
  const recovered = restore(session);
  assert.equal(recovered.docs[0].conflict, true);
  assert.equal(recovered.docs[0].text, "new");
  assert.equal(recovered.docs[1].text, "new document");
  assert.equal(read(file), "external");
  assert.equal(dirty(recovered.docs[0]), true);
  atomic(file, draft.text);
  assert.equal(read(file), "new");
});
test("clean documents reload while dirty documents stay intact", () => {
  const d = { ...fresh(), base: "a", text: "a" };
  assert.equal(reconcile(d, "b").text, "b");
  assert.equal(reconcile({ ...d, text: "c" }, "b").text, "c");
  assert.ok(reconcile(d, null).conflict);
});
test("nested search counts title, contents and open edits, newest first", async (t) => {
  const root = fixture(t),
    dir = path.join(root, "Trips");
  fs.mkdirSync(dir);
  const a = path.join(root, "Ridge.md"),
    b = path.join(dir, "walk.MARKDOWN");
  fs.writeFileSync(a, "Ridge RIDGE");
  fs.utimesSync(a, new Date(0), new Date(0));
  fs.writeFileSync(b, "old");
  fs.writeFileSync(path.join(root, "ignore.txt"), "ridge");
  fs.writeFileSync(path.join(root, "other.md"), "lake");
  const found = await scan(
    root,
    "ridge",
    new Map([[b, "a ridge"]]),
    new Set(),
    () => false,
  );
  assert.deepEqual(
    found.map((r) => [r.path, r.hits]),
    [
      [b, 1],
      [a, 3],
    ],
  );
  assert.equal(found[0].folder, "Trips");
});
test("non UTF-8 input cannot be silently rewritten", (t) => {
  const p = path.join(fixture(t), "binary.md");
  fs.writeFileSync(p, Buffer.from([255, 254, 1]));
  assert.throws(() => read(p));
});
