// Score history: pure helpers for the Review page's list and charts of earlier reviews of a file.
import type { Area, Review } from "./review.ts";

/** One finished review, scores only. */
export type HistoryEntry = {
  /** Date.now() when the review finished. */
  at: number;
  /** overall(review), already rounded to 0.1. */
  overall: number | null;
  /** Each area's score, only the areas the review had. */
  scores: Partial<Record<Area, number>>;
  /** The target model's name. */
  target: string;
  /** The reviewer model's name. */
  model: string;
  /** The checklist version (RUBRIC). */
  rubric: number;
  /** hashText of the reviewed text. */
  text: string;
};
/** Entries kept per file. */
export const HISTORY_CAP = 50;
/** Files kept, the same as the saved reviews. */
export const HISTORY_FILES = 40;

const round = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? 0 : r;
};

/** FNV-1a 32-bit, as 8 hex characters. */
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The same as overall() in review.ts, kept here so this module needs only types from it. */
function overallOf(r: Pick<Review, "scores">) {
  if (!r.scores.length) return null;
  return round(r.scores.reduce((a, s) => a + (s.exact ?? s.score), 0) / r.scores.length);
}

export function entryOf(review: Review, o: { at: number; target: string; model: string; text: string }): HistoryEntry {
  const scores: Partial<Record<Area, number>> = {};
  for (const s of review.scores) scores[s.area] = round(s.score);
  return { at: o.at, overall: overallOf(review), scores, target: o.target, model: o.model, rubric: review.rubric, text: hashText(o.text) };
}

/** Whether two entries came from the same target, reviewer and checklist. */
export const sameSetup = (a: HistoryEntry, b: HistoryEntry) => a.target === b.target && a.model === b.model && a.rubric === b.rubric;

function sameScores(a: HistoryEntry, b: HistoryEntry) {
  const ka = Object.keys(a.scores) as Area[],
    kb = Object.keys(b.scores) as Area[];
  return ka.length === kb.length && ka.every((k) => a.scores[k] === b.scores[k]);
}

/** The list with e appended (oldest first, capped), or the same list when e repeats the last entry. */
export function addEntry(list: HistoryEntry[], e: HistoryEntry, cap = HISTORY_CAP): HistoryEntry[] {
  const last = list[list.length - 1];
  if (last && last.text === e.text && sameSetup(last, e) && last.overall === e.overall && sameScores(last, e)) return list;
  const next = [...list, e];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** The overall score's change from the entry before, or null when there's nothing to compare. */
export function changeOf(list: HistoryEntry[], i: number): number | null {
  if (i < 1 || i >= list.length) return null;
  const a = list[i - 1],
    b = list[i];
  if (!sameSetup(a, b) || a.overall == null || b.overall == null) return null;
  return round(b.overall - a.overall);
}

const px = (n: number) => Math.round(n * 10) / 10;

/** Chart points for a value of each entry on a 1–5 scale, spaced evenly by index. */
export function chart(
  list: HistoryEntry[],
  pick: (e: HistoryEntry) => number | null | undefined,
  box: { width: number; height: number; pad: number },
): { lines: string[]; dots: { x: number; y: number; i: number; v: number }[]; breaks: { x: number; i: number }[] } {
  const n = list.length;
  const inner = box.width - 2 * box.pad;
  const xOf = (i: number) => px(n === 1 ? box.width / 2 : box.pad + (i * inner) / (n - 1));
  const yOf = (v: number) => px(box.pad + ((5 - Math.min(5, Math.max(1, v))) / 4) * (box.height - 2 * box.pad));
  const lines: string[] = [];
  const dots: { x: number; y: number; i: number; v: number }[] = [];
  const breaks: { x: number; i: number }[] = [];
  let run: string[] = [];
  const end = () => {
    if (run.length) lines.push(run.join(" "));
    run = [];
  };
  list.forEach((e, i) => {
    const x = xOf(i);
    if (i > 0 && !sameSetup(list[i - 1], e)) {
      breaks.push({ x, i });
      end();
    }
    const v = pick(e);
    if (v == null || Number.isNaN(v)) {
      end();
      return;
    }
    const y = yOf(v);
    run.push(x + "," + y);
    dots.push({ x, y, i, v });
  });
  end();
  return { lines, dots, breaks };
}
