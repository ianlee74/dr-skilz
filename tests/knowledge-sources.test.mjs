import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { applyResults, check, fingerprint } from "../plugins/dr-skilz/skills/knowledge-refresh/scripts/check-sources.mjs";

const SOURCES = "plugins/dr-skilz/skills/knowledge-refresh/references/sources.json";

test("fingerprints ignore scripts, styles, tags and whitespace", () => {
  const a = '<html><script>build="abc"</script><style>p{}</style><p class="x">Price: $4</p></html>';
  const b = '<html><script>build="xyz"</script><p  class="y">Price:\n $4</p><!-- 12:00 --></html>';
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint("<p>Price: $5</p>"));
});

test("check reports new, unchanged, changed and unreachable sources", async () => {
  const page = (body, status = 200) => async () => new Response(body, { status, headers: { etag: '"e1"' } });
  const hash = fingerprint("<p>hello</p>");
  assert.equal((await check({ url: "u", hash: null }, page("<p>hello</p>"))).status, "new");
  assert.equal((await check({ url: "u", hash }, page("<p>hello</p>"))).status, "unchanged");
  assert.equal((await check({ url: "u", hash }, page("<p>bye</p>"))).status, "changed");
  assert.equal((await check({ url: "u", hash, etag: '"e1"' }, page(null, 304))).status, "unchanged");
  assert.equal((await check({ url: "u", hash }, page("", 404))).status, "unreachable");
  const failing = async () => { throw new Error("offline"); };
  assert.equal((await check({ url: "u", hash }, failing)).status, "unreachable");
});

test("applyResults keeps old fingerprints for unreachable sources", () => {
  const data = { sources: [{ url: "a", hash: "old" }, { url: "b", hash: "old" }, { url: "c", hash: "old" }] };
  applyResults(data, [
    { url: "a", status: "changed", hash: "new", etag: null, lastModified: null },
    { url: "b", status: "unchanged" },
    { url: "c", status: "unreachable", error: "HTTP 500" },
  ], "2026-12-16");
  assert.deepEqual(data.sources[0], { url: "a", hash: "new", etag: null, lastModified: null, lastChecked: "2026-12-16", lastChanged: "2026-12-16" });
  assert.deepEqual(data.sources[1], { url: "b", hash: "old", lastChecked: "2026-12-16" });
  assert.deepEqual(data.sources[2], { url: "c", hash: "old" });
});

test("the source list is valid and lists each URL once", () => {
  const data = JSON.parse(fs.readFileSync(SOURCES, "utf8"));
  const urls = [...data.sources, ...data.suggested, ...data.rejected].map((s) => s.url);
  assert.equal(new Set(urls).size, urls.length, "a URL appears in more than one place");
  for (const s of data.sources) {
    assert.ok(/^https:\/\//.test(s.url), s.url);
    assert.ok(s.provider && s.covers, s.url + " needs provider and covers");
  }
});
