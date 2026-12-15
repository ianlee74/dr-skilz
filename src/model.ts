export const extensions = ["md", "markdown", "mdown", "mkd", "mdx", "txt"];
export type Doc = {
  id: string;
  path: string;
  text: string;
  base: string;
  time: number;
  raw: boolean;
  conflict?: boolean;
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
};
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
};
export const nameOf = (p: string) => p.split(/[\\/]/).pop() || "Untitled";
export function count(text: string, q: string) {
  return q ? text.toLowerCase().split(q.toLowerCase()).length - 1 : 0;
}
export function row(
  path: string,
  folder: string,
  time: number,
  text: string,
  q: string,
): Row {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  const start = Math.max(0, i - 30);
  return {
    path,
    folder,
    time,
    preview:
      (start ? "…" : "") +
      text
        .slice(start, start + 170)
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
