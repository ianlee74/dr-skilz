// Claude prices read from Anthropic's published pricing page, ported from night-shift's
// src/providers/price-pages.ts. The model lists carry no prices, so a refresh reads this page.
//
// A reader returns nothing rather than a number it isn't sure of: a row it can't read is left out,
// and a page it can't read at all gives `null`, so the catalog falls back to its last read, the
// profiles or the dated copy below.
import type { Pricing } from "../src/profiles.ts";

export const ANTHROPIC_PRICES_URL = "https://platform.claude.com/docs/en/about-claude/pricing.md";

/** Prices in US dollars per million tokens, as the page gives them. */
export type Price = { input: number; output: number; cacheRead?: number; cacheWrite?: number; longContext?: { above: number } & Omit<Price, "longContext"> };

/** One model on Anthropic's price page. */
export interface ClaudePrice {
  /** e.g. "Claude Opus 5.5". */
  name: string;
  /** e.g. "claude-opus-5-5". */
  id: string;
  /** e.g. "opus". */
  family: string;
  /** e.g. [5, 5]. */
  version: number[];
  price: Price;
}

/** The cells of each row of the first Markdown table after `heading` (a line starting with it). */
export function tableAfter(md: string, heading: RegExp): string[][] {
  const lines = md.split(/\r?\n/);
  const at = lines.findIndex((l) => heading.test(l));
  if (at < 0) return [];
  const rows: string[][] = [];
  let started = false;
  for (const raw of lines.slice(at + 1)) {
    const l = raw.trim();
    if (!l.startsWith("|")) {
      if (started) break;
      if (/^#{1,6}\s/.test(l)) break;
      continue;
    }
    started = true;
    const cells = l
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c) || c === "")) continue;
    rows.push(cells);
  }
  return rows;
}

/** Text without links, footnote marks, code ticks or escapes. */
const plain = (s: string) =>
  s
    .replace(/<sup>.*?<\/sup>/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`/g, "")
    .replace(/\\(.)/g, "$1")
    .trim();

/** "$0.125 / MTok" → 0.125; anything else → undefined. */
export function dollarsPerMTok(cell: string): number | undefined {
  const m = /^\$\s*([\d,]*\.?\d+)\s*\/\s*MTok$/i.exec(plain(cell));
  if (!m) return undefined;
  const n = Number(m[1]!.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** "Claude Opus 5.5" → its id, family and version; null for a name that isn't of that form. */
export function claudeIdOf(name: string): { id: string; family: string; version: number[] } | null {
  const m = /^Claude ([A-Za-z]+) (\d+(?:\.\d+)?)$/.exec(name.trim());
  if (!m) return null;
  const family = m[1]!.toLowerCase();
  const version = m[2]!.split(".").map(Number);
  return { id: `claude-${family}-${version.join("-")}`, family, version };
}

/**
 * The "Model pricing" table of Anthropic's price page. Retired models are left out. A model priced
 * by prompt length (two rows: "for prompts up to N tokens" and "over N tokens") gets the higher
 * prices as `longContext`. Cache writes are the 5-minute cache's price.
 */
export function parseAnthropicPrices(md: string): ClaudePrice[] {
  const rows = tableAfter(md, /^##\s+Model pricing\s*$/);
  const head = rows[0]?.map((c) => c.toLowerCase()) ?? [];
  const col = (re: RegExp) => head.findIndex((c) => re.test(c));
  const ci = { input: col(/^base input/), write: col(/^5m cache write/), read: col(/^cache hits/), output: col(/^output/) };
  if (head[0] !== "model" || Object.values(ci).some((i) => i < 0)) return [];
  const out = new Map<string, ClaudePrice>();
  for (const r of rows.slice(1)) {
    const cell = plain(r[0] ?? "");
    if (/retired/i.test(cell)) continue;
    const tier = /\(for prompts (up to|over) ([\d,]+) tokens\)/i.exec(cell);
    const name = cell.replace(/\s*\(.*\)\s*$/, "").trim();
    const ids = claudeIdOf(name);
    if (!ids) continue;
    const p = { input: dollarsPerMTok(r[ci.input] ?? ""), cacheWrite: dollarsPerMTok(r[ci.write] ?? ""), cacheRead: dollarsPerMTok(r[ci.read] ?? ""), output: dollarsPerMTok(r[ci.output] ?? "") };
    if (Object.values(p).some((v) => v === undefined)) continue;
    const price = p as { input: number; cacheWrite: number; cacheRead: number; output: number };
    if (tier?.[1]?.toLowerCase() === "over") {
      const base = out.get(ids.id);
      if (base) base.price.longContext = { above: Number(tier[2]!.replace(/,/g, "")), ...price };
      continue;
    }
    if (!out.has(ids.id)) out.set(ids.id, { name, ...ids, price: { ...price } });
  }
  return [...out.values()];
}

/** Reads a page's text with the given fetcher (8 seconds at most). */
async function readPage(url: string, fetcher: typeof fetch): Promise<string> {
  const r = await fetcher(url, { signal: AbortSignal.timeout(8_000), headers: { accept: "text/markdown, text/plain", "User-Agent": "DrSkilz" } });
  if (!r.ok) throw Error(`${url} answered ${r.status}`);
  return r.text();
}

/** Anthropic's prices from its page, or null when the page can't be read or has no table we know. */
export async function readAnthropicPrices(fetcher: typeof fetch): Promise<ClaudePrice[] | null> {
  try {
    const rows = parseAnthropicPrices(await readPage(ANTHROPIC_PRICES_URL, fetcher));
    return rows.length ? rows : null;
  } catch {
    return null;
  }
}

/** The date night-shift read the copy below from Anthropic's page. */
export const ANTHROPIC_PRICES_COPY_READ = "2026-12-08";
/**
 * Night-shift's copy of Anthropic's prices (read 2026-12-08), for when the page can't be read:
 * the current models only. A refresh that reads the page replaces it.
 */
export const ANTHROPIC_PRICES_COPY: ClaudePrice[] = (
  [
    ["Claude Fable 5.2", { input: 8, cacheWrite: 10, cacheRead: 0.2, output: 40 }],
    ["Claude Opus 5.5", { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 }],
    ["Claude Opus 5", { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 }],
    ["Claude Opus 4.8", { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 }],
    ["Claude Sonnet 5.5", { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 }],
    ["Claude Sonnet 5", { input: 2, cacheWrite: 2.5, cacheRead: 0.2, output: 10 }],
    ["Claude Sonnet 4.6", { input: 3, cacheWrite: 3.75, cacheRead: 0.3, output: 15 }],
    ["Claude Haiku 5.5", { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5, longContext: { above: 100_000, input: 0.5, cacheWrite: 0.625, cacheRead: 0.05, output: 2.5 } }],
    ["Claude Haiku 4.5", { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 }],
  ] as [string, Price][]
).map(([name, price]) => ({ name, ...claudeIdOf(name)!, price }));

/** The id a dated Claude id stands for: `claude-haiku-4-5-20251001` → `claude-haiku-4-5`. */
export const claudeBaseId = (id: string) => id.replace(/-\d{8}$/, "");

/**
 * The price row for a listed Claude model (night-shift's `withClaudePrices` matching): by display
 * name ("Claude Opus 5.5"), compared without case, else by id without a date suffix.
 */
export function claudePriceFor(id: string, name: string | undefined, rows: ClaudePrice[]): ClaudePrice | undefined {
  return (name ? rows.find((r) => r.name.toLowerCase() === name.trim().toLowerCase()) : undefined) ?? rows.find((r) => r.id === claudeBaseId(id));
}

/** A page price as Dr Skilz's `Pricing` (cache-write and long-context prices aren't used by `cost()`). */
export function toPricing(price: Price, verified: string, note?: string): Pricing {
  return { input: price.input, output: price.output, cacheRead: price.cacheRead ?? null, verified, ...(note ? { note } : {}) };
}
