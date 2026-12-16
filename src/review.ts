export type Score = { area: string; score: number; note: string };
export type Comment = { quote: string; severity: "high" | "medium" | "low"; comment: string; rewrite?: string };
export type Review = { summary: string; scores: Score[]; comments: Comment[]; rewrite?: string };
export function reviewPrompt(kind: "skill" | "prompt" | "folder", target: string) {
  const areas = ["Clarity", "Consistency", "Token efficiency", `Fit for ${target}`];
  if (kind === "skill") areas.splice(3, 0, "Description (when to use it)");
  return `Review the open file as an expert in writing ${kind === "prompt" ? "prompts" : "AI skills"} for ${target}. The goal is output that is right every run, with the fewest tokens.

Reply with only a JSON object, no prose:
{"summary": two plain sentences on the overall state,
 "scores": [{"area": one of ${JSON.stringify(areas)}, "score": 1 to 5, "note": one sentence}] with one entry per area,
 "comments": [{"quote": exact text copied from the file, unique in it, "severity": "high" | "medium" | "low", "comment": what is wrong and why, in plain words, "rewrite": replacement text, if you have one}],
 "rewrite": the complete improved file, only if the problems are structural or there are more than five comments; otherwise leave it out}
Put the most important comments first. At most 12.`;
}
const clamp = (n: unknown) => Math.max(1, Math.min(5, Math.round(Number(n)) || 1));
export function parseReview(reply: string): Review {
  const start = reply.indexOf("{"),
    end = reply.lastIndexOf("}");
  if (start < 0 || end < start) throw Error("The review didn't come back in the expected format. Try again.");
  const j = JSON.parse(reply.slice(start, end + 1));
  const sev = (s: unknown): Comment["severity"] => (s === "high" || s === "low" ? s : "medium");
  return {
    summary: typeof j.summary === "string" ? j.summary : "",
    scores: (Array.isArray(j.scores) ? j.scores : [])
      .filter((x: any) => x && typeof x.area === "string")
      .map((x: any) => ({ area: x.area, score: clamp(x.score), note: String(x.note ?? "") })),
    comments: (Array.isArray(j.comments) ? j.comments : [])
      .filter((x: any) => x && typeof x.quote === "string" && typeof x.comment === "string")
      .map((x: any) => ({
        quote: x.quote,
        severity: sev(x.severity),
        comment: x.comment,
        rewrite: typeof x.rewrite === "string" ? x.rewrite : undefined,
      })),
    rewrite: typeof j.rewrite === "string" && j.rewrite.trim() ? j.rewrite : undefined,
  };
}
export function overall(r: Review) {
  if (!r.scores.length) return null;
  return Math.round((r.scores.reduce((a, s) => a + s.score, 0) / r.scores.length) * 10) / 10;
}

// Comments in the editor ----------------------------------------------------
/** What the user chose for a comment. */
export type CommentState = "open" | "accepted" | "rejected";
/** The choice, or for an open comment whether its quote can still be found. */
export type CommentStatus = CommentState | "missing" | "repeated";
export const SEVERITY: Record<Comment["severity"], string> = { high: "Important", medium: "Worth fixing", low: "Minor" };
export const STATUS: Record<CommentStatus, string> = {
  open: "Open",
  accepted: "Accepted",
  rejected: "Rejected",
  missing: "Already changed",
  repeated: "Appears more than once",
};
export type Found = { from: number; to: number } | "missing" | "repeated";
/** The one place needle occurs in hay, or why there isn't one. */
export function findOnce(hay: string, needle: string): Found {
  if (!needle) return "missing";
  const at = hay.indexOf(needle);
  if (at < 0) return "missing";
  if (hay.indexOf(needle, at + 1) >= 0) return "repeated";
  return { from: at, to: at + needle.length };
}
const lf = (s: string) => s.replace(/\r\n/g, "\n");
/** Finds a quote in text with LF line ends and no BOM; offsets are into that LF text. */
export function findSource(text: string, quote: string): Found {
  return findOnce(lf(text.replace(/^﻿/, "")), lf(quote));
}
export function commentStatus(text: string, c: Pick<Comment, "quote">, state: CommentState = "open"): CommentStatus {
  if (state !== "open") return state;
  const r = findSource(text, c.quote);
  return typeof r === "string" ? r : "open";
}
/**
 * Markdown source or rendered text reduced to what a reader sees: no emphasis or code markers,
 * no heading, quote or list markers, links as their text and whitespace collapsed to one space.
 * map[i] is the offset in s of text[i].
 */
export function plainText(s: string): { text: string; map: number[] } {
  const drop = new Uint8Array(s.length);
  const cut = (from: number, to: number) => drop.fill(1, from, to);
  for (const m of s.matchAll(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)+/gm)) cut(m.index, m.index + m[0].length);
  for (const m of s.matchAll(/(!?\[)([^\]\n]*)(\]\([^)\n]*\))/g)) {
    cut(m.index, m.index + m[1].length);
    const end = m.index + m[1].length + m[2].length;
    cut(end, end + m[3].length);
  }
  for (const m of s.matchAll(/[*_`]|~~/g)) cut(m.index, m.index + m[0].length);
  let text = "";
  const map: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (drop[i]) continue;
    if (/\s/.test(s[i])) {
      if (text && !text.endsWith(" ")) {
        text += " ";
        map.push(i);
      }
      continue;
    }
    text += s[i];
    map.push(i);
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}
/** Finds a markdown quote in text that may have lost its markdown (as rendered); offsets are into hay. */
export function findPlain(hay: string, quote: string): Found {
  const h = plainText(hay);
  const r = findOnce(h.text, plainText(quote).text);
  if (typeof r === "string") return r;
  return { from: h.map[r.from], to: h.map[r.to - 1] + 1 };
}
/**
 * Tops for bubbles that want to sit at `wanted` (sorted top to bottom) with the given heights,
 * so that none overlap. The active one keeps its place: those above move up, those below down.
 */
export function stack(wanted: number[], heights: number[], active = -1, gap = 8): number[] {
  const tops = [...wanted];
  const start = active >= 0 && active < tops.length ? active : 0;
  for (let i = start + 1; i < tops.length; i++) tops[i] = Math.max(wanted[i], tops[i - 1] + heights[i - 1] + gap);
  if (active >= 0) for (let i = start - 1; i >= 0; i--) tops[i] = Math.min(wanted[i], tops[i + 1] - heights[i] - gap);
  return tops;
}
