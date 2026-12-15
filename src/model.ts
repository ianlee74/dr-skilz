export const extensions = ["md", "markdown", "mdown", "mkd", "mdx", "txt"];
export type Doc = {
  id: string;
  path: string;
  text: string;
  base: string;
  time: number;
  raw: boolean;
  conflict?: boolean;
  notes?: string;
};
export type Row = {
  path: string;
  folder: string;
  time: number;
  preview: string;
  hits: number;
};
export type Session = {
  docs: Doc[];
  active: string;
  root: string;
  theme: string;
  custom: string;
  hidden: boolean;
  full: boolean;
  spell: boolean;
  autosave: boolean;
  wrap: boolean;
  lines: boolean;
  hide: string[];
  zoom: number;
};
export const ZOOM_MIN = -3,
  ZOOM_MAX = 4;
export function clampZoom(z: unknown): number {
  const n = typeof z === "number" && Number.isFinite(z) ? Math.round(z) : 0;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, n));
}
export const empty: Session = {
  docs: [],
  active: "",
  root: "",
  theme: "Midnight",
  custom: "",
  hidden: false,
  full: false,
  spell: true,
  autosave: true,
  wrap: true,
  lines: true,
  hide: [],
  zoom: 0,
};
export const nameOf = (p: string) => p.split(/[\\/]/).pop() || "Untitled";
export function count(text: string, q: string) {
  return q ? text.toLowerCase().split(q.toLowerCase()).length - 1 : 0;
}
const fm =
  /^﻿?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
export function splitFrontmatter(text: string): {
  yaml: string | null;
  body: string;
} {
  const m = fm.exec(text);
  if (m) return { yaml: m[1] ?? "", body: text.slice(m[0].length) };
  const open = /^﻿?---[ \t]*\r?\n/.exec(text);
  if (open) return { yaml: text.slice(open[0].length), body: "" };
  return { yaml: null, body: text };
}
function summary(text: string) {
  const { yaml, body } = splitFrontmatter(text);
  if (yaml === null) return text;
  const d = /^description:[ \t]*([^|>\s].*)$/m.exec(yaml)?.[1].trim();
  return d?.replace(/^(["'])(.*)\1$/, "$2") || body.trimStart();
}
export function row(
  path: string,
  folder: string,
  time: number,
  text: string,
  q: string,
): Row {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  const hit = !!q && i >= 0;
  const start = Math.max(0, i - 30);
  const source = hit ? text : summary(text);
  const from = hit ? start : 0;
  return {
    path,
    folder,
    time,
    preview:
      (from ? "…" : "") +
      source
        .slice(from, from + 170)
        .replace(/^#+\s*/, "")
        .replace(/\s+/g, " "),
    hits: count(text, q) + count(nameOf(path), q),
  };
}
export function fresh(): Doc {
  return {
    id: crypto.randomUUID(),
    path: "",
    text: "",
    base: "",
    time: Date.now(),
    raw: false,
  };
}
export const dirty = (d: Doc) => d.text !== d.base;
export function reconcile(d: Doc, disk: string | null): Doc {
  if (disk === d.base) return { ...d, conflict: false };
  if (disk === null || dirty(d)) return { ...d, conflict: true };
  return { ...d, base: disk, text: disk, conflict: false };
}
export type ThemeChoice = {
  id: string;
  name: string;
  url: string;
  packageId: string;
};
