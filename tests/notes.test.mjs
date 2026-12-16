import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, pick, compose, parseVersion } from "../desktop/notes.ts";

const real = `## What's Changed
* Hourly update checks by @ianlee74 in https://github.com/ianlee74/dr-skilz/pull/30
* Fix by @ianlee74 in https://github.com/ianlee74/dr-skilz/pull/29

**Full Changelog**: https://github.com/ianlee74/dr-skilz/compare/v1.1.5...v1.1.6`;
const rel = (tag, extra = {}) => ({ tag_name: tag, body: "b" + tag, ...extra });

test("decide", () => {
  assert.equal(decide(null, "1.1.7", false).show, false);
  assert.deepEqual(decide(null, "1.1.7", true), { show: true, after: null });
  assert.deepEqual(decide("1.1.6", "1.1.8", true), { show: true, after: "1.1.6" });
  assert.equal(decide("1.1.7", "1.1.7", true).show, false);
  assert.equal(decide("1.2.0", "1.1.7", true).show, false);
  assert.deepEqual(decide("junk", "1.1.7", true), { show: true, after: null });
  assert.equal(decide("junk", "1.1.7", false).show, false);
});

test("parseVersion", () => {
  assert.deepEqual(parseVersion("v1.2.3"), [1, 2, 3]);
  assert.deepEqual(parseVersion("1.2.3"), [1, 2, 3]);
  assert.equal(parseVersion("v1.2.3-beta"), null);
});

test("pick filters and sorts", () => {
  const rs = [
    rel("v1.1.5"),
    rel("v1.1.6"),
    rel("v1.1.7"),
    rel("v1.1.8"),
    rel("v1.1.9"),
    rel("v1.1.7-rc1"),
    rel("nightly"),
    rel("v1.1.8", { draft: true }),
  ];
  const { list, more } = pick(rs, "1.1.6", "1.1.8");
  assert.deepEqual(list.map((r) => r.version), ["1.1.8", "1.1.7"]);
  assert.equal(more, false);
  assert.deepEqual(pick(rs, null, "1.1.7").list.map((r) => r.version), ["1.1.7"]);
  assert.equal(pick([rel("v1.1.8", { prerelease: true })], "1.1.6", "1.1.8").list.length, 0);
});

test("pick cap", () => {
  const rs = Array.from({ length: 15 }, (_, i) => rel("v1.0." + (i + 1)));
  const r = pick(rs, "1.0.0", "1.0.15");
  assert.equal(r.list.length, 10);
  assert.equal(r.list[0].version, "1.0.15");
  assert.equal(r.more, true);
});

test("compose", () => {
  const t = compose("1.1.6", [{ version: "1.1.6", body: real }], false);
  assert.ok(t.startsWith("# What's New in Dr Skilz 1.1.6\n"));
  assert.ok(t.includes("## Dr Skilz 1.1.6"));
  assert.ok(t.includes("### What's Changed"));
  assert.ok(!t.includes("Full Changelog"));
  assert.ok(t.includes("https://github.com/ianlee74/dr-skilz/pull/30"));
  assert.ok(t.trimEnd().endsWith("[All releases on GitHub](https://github.com/ianlee74/dr-skilz/releases)"));
});

test("compose fences, empty, crlf, more", () => {
  const f = compose("1.0.1", [{ version: "1.0.1", body: "# A\n```\n# keep\n```" }], false);
  assert.ok(f.includes("## A\n```\n# keep\n```"));
  assert.ok(compose("1.0.1", [{ version: "1.0.1", body: "  " }], false).includes("No notes for this release."));
  const c = compose("1.0.1", [{ version: "1.0.1", body: "# A\r\nx\r\n" }], false);
  assert.ok(!c.includes("\r"));
  assert.ok(compose("1.0.1", [], true).includes("releases"));
});
