// Checks which pinned sources changed since the last knowledge refresh.
//
//   node check-sources.mjs [sources.json]          fetch every pinned source, print a report,
//                                                  and save the new fingerprints as pending
//   node check-sources.mjs --commit [sources.json] copy the pending fingerprints into sources.json
//
// A page counts as changed when its readable text (scripts, styles and tags removed) hashes
// differently from last time. Pending fingerprints are kept in .cache/ until --commit, so a
// run that stops halfway re-reads the same pages next time.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const commit = args.includes("--commit");
const file = path.resolve(args.find((a) => !a.startsWith("--")) ?? path.join(here, "..", "references", "sources.json"));
const pendingFile = path.resolve(".cache", "knowledge-refresh-pending.json");

export function readableText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export const fingerprint = (html) => crypto.createHash("sha256").update(readableText(html)).digest("hex");

export async function check(source, fetcher = fetch) {
  const headers = { "user-agent": "dr-skilz-knowledge-refresh" };
  if (source.hash && source.etag) headers["if-none-match"] = source.etag;
  if (source.hash && source.lastModified) headers["if-modified-since"] = source.lastModified;
  try {
    const res = await fetcher(source.url, { headers, redirect: "follow" });
    if (res.status === 304) return { url: source.url, status: "unchanged" };
    if (!res.ok) return { url: source.url, status: "unreachable", error: "HTTP " + res.status };
    const hash = fingerprint(await res.text());
    const status = !source.hash ? "new" : hash === source.hash ? "unchanged" : "changed";
    return {
      url: source.url,
      status,
      finalUrl: res.url && res.url !== source.url ? res.url : undefined,
      hash,
      etag: res.headers.get("etag") ?? null,
      lastModified: res.headers.get("last-modified") ?? null,
    };
  } catch (e) {
    return { url: source.url, status: "unreachable", error: String(e.cause?.code ?? e.message) };
  }
}

export function applyResults(data, results, today) {
  for (const r of results) {
    const s = data.sources.find((x) => x.url === r.url);
    if (!s || r.status === "unreachable") continue;
    s.lastChecked = today;
    if (r.status === "unchanged") continue;
    Object.assign(s, { hash: r.hash, etag: r.etag, lastModified: r.lastModified, lastChanged: today });
  }
  return data;
}

async function main() {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const today = new Date().toISOString().slice(0, 10);
  if (commit) {
    if (!fs.existsSync(pendingFile)) throw new Error("Nothing pending: run without --commit first.");
    const pending = JSON.parse(fs.readFileSync(pendingFile, "utf8"));
    fs.writeFileSync(file, JSON.stringify(applyResults(data, pending.results, pending.date), null, 2) + "\n");
    fs.rmSync(pendingFile);
    console.log("Updated", file);
    return;
  }
  const results = await Promise.all(data.sources.map((s) => check(s)));
  fs.mkdirSync(path.dirname(pendingFile), { recursive: true });
  fs.writeFileSync(pendingFile, JSON.stringify({ date: today, results }, null, 2));
  for (const r of results) {
    const extra = r.error ? " (" + r.error + ")" : r.finalUrl ? " -> moved to " + r.finalUrl : "";
    console.log(r.status.padEnd(12) + r.url + extra);
  }
  const count = (st) => results.filter((r) => r.status === st).length;
  console.log(`\n${count("changed")} changed, ${count("new")} new, ${count("unchanged")} unchanged, ${count("unreachable")} unreachable`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
