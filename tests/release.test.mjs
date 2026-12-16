import { candidateVersion, verifyAssets } from "../scripts/release-check.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  collectChanges,
  level,
  nextVersion,
} from "../scripts/release-plan.mjs";

test("a batch takes just the highest bump, regardless of merge order", () => {
  const changes = [
    "fix: search",
    "perf: startup",
    "feat(settings): shortcuts",
    "fix: keyboard",
  ].map((title) => ({ title }));
  assert.equal(nextVersion("v1.2.7", changes), "1.3.0");
  assert.equal(nextVersion("v1.2.7", changes.reverse()), "1.3.0");
  assert.equal(
    nextVersion("v1.2.7", [...changes, { title: "feat(css)!: new format" }]),
    "2.0.0",
  );
  assert.equal(
    level({
      title: "refactor: storage",
      body: "Details\n\nBREAKING CHANGE: storage format",
    }),
    "major",
  );
});

test("no release for empty or maintenance-only batches", () => {
  assert.equal(nextVersion("v1.0.0", []), "");
  const changes = ["docs", "test", "chore(release)", "ci", "build"].map(
    (type) => ({ title: type + ": update" }),
  );
  assert.equal(nextVersion("v1.0.0", changes), "");
  assert.equal(
    nextVersion("v1.0.0", [...changes, { title: "Adjust sidebar" }]),
    "1.0.1",
  );
});

test("overrides affect one PR and contradictory labels stop planning", () => {
  for (const value of ["patch", "none", "minor", "major"]) {
    assert.equal(
      level({
        title: "feat!: change",
        labels: ["enhancement", "release:" + value],
      }),
      value,
    );
  }
  assert.equal(
    nextVersion("v1.2.7", [
      { title: "feat!: change", labels: ["release:none"] },
      { title: "fix: layout" },
    ]),
    "1.2.8",
  );
  assert.throws(
    () =>
      level({
        title: "fix: search",
        labels: ["release:minor", "release:patch"],
      }),
    /Conflicting/,
  );
  assert.throws(() => nextVersion("nightly", []), /published/);
});

test("use merged PR metadata once, with a direct commit fallback", () => {
  const pr = {
    number: 23,
    merged_at: "2026-12-14",
    base: { ref: "main" },
    title: "feat: add search",
    labels: [{ name: "release:patch" }],
  };
  const changes = collectChanges(
    [
      { sha: "a" },
      { sha: "b" },
      { sha: "c", message: "docs: readme\n\nDetails" },
    ],
    (commit) => (commit.sha === "c" ? [{ ...pr, merged_at: null }] : [pr]),
  );
  assert.equal(changes.length, 2);
  assert.equal(changes[0].title, pr.title);
  assert.equal(changes[1].title, "docs: readme");
  assert.equal(nextVersion("v1.0.0", changes), "1.0.1");
});

test("publication requires current, matching candidates and skips empty batches", () => {
  const assets = ["windows", "macos"].map((os) => ({
    name: "DrSkilz-" + os + "-latest-1.1.0",
  }));
  assert.equal(candidateVersion("A", "B", assets), "");
  assert.equal(candidateVersion("A", "A", []), "");
  assert.equal(candidateVersion("A", "A", assets), "1.1.0");
  assert.throws(() => candidateVersion("A", "A", assets.slice(1)), /windows/);
  assets[1].name = "DrSkilz-macos-latest-1.1.1";
  assert.throws(() => candidateVersion("A", "A", assets), /versions/);
});

test("updater metadata must point at the actual release filenames", () => {
  const files = [
    "DrSkilz-Setup-1.1.0.exe",
    "DrSkilz-1.1.0-arm64.dmg",
    "DrSkilz-1.1.0-arm64.zip",
  ];
  const metadata = files.map(
    (f) => "version: 1.1.0\r\nfiles:\r\n  - url: " + f + "\r\n",
  );
  verifyAssets("1.1.0", files, metadata);
  files[0] = "DrSkilz.Setup.1.1.0.exe";
  assert.throws(
    () => verifyAssets("1.1.0", files, metadata),
    /missing download/,
  );
});
