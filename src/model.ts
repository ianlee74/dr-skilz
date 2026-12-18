export const extensions = ["md", "markdown", "mdown", "mkd", "mdx", "txt"];
export type Doc = {
  id: string;
  path: string;
  text: string;
  base: string;
  time: number;
  raw: boolean;
  conflict?: boolean;
  /** Created in Dr Skilz; not on disk until saved. */
  created?: boolean;
  /** Removed in Dr Skilz; a commit moves the file on disk to the trash. */
  removed?: boolean;
};
export type Row = {
  path: string;
  folder: string;
  time: number;
  preview: string;
  hits: number;
};
export type Session = {
  workspaces: Workspace[];
  current: string;
  previous: string;
  theme: string;
  custom: string;
  hidden: boolean;
  assistant: boolean;
  /** Profile id of the model the assistant runs on. */
  assistantModel: string;
  /** Width of the assistant panel in pixels. */
  assistantWidth: number;
  full: boolean;
  spell: boolean;
  autosave: boolean;
  wrap: boolean;
  lines: boolean;
  zoom: number;
};
export const ZOOM_MIN = -3,
  ZOOM_MAX = 4;
export function clampZoom(z: unknown): number {
  const n = typeof z === "number" && Number.isFinite(z) ? Math.round(z) : 0;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, n));
}
/** The CSS `zoom` factor for a level: ×1.2 per step, like Chromium's page zoom. */
export function zoomScale(z: unknown): number {
  return 1.2 ** clampZoom(z);
}
export const ASSISTANT_MIN = 280,
  ASSISTANT_DEFAULT = 360;
/** Keeps the assistant panel between 280px and 60% of the window. */
export function clampAssistantWidth(px: unknown, windowWidth: number): number {
  const n = typeof px === "number" && Number.isFinite(px) ? Math.round(px) : ASSISTANT_DEFAULT;
  const max = Math.max(ASSISTANT_MIN, Math.floor(windowWidth * 0.6));
  return Math.min(max, Math.max(ASSISTANT_MIN, n));
}
export const empty: Session = {
  workspaces: [],
  current: "",
  previous: "",
  theme: "Midnight",
  custom: "",
  hidden: false,
  assistant: true,
  assistantModel: "claude-opus-5-5",
  assistantWidth: 360,
  full: false,
  spell: true,
  autosave: true,
  wrap: true,
  lines: true,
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
export const dirty = (d: Doc) => d.text !== d.base || !!d.removed;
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
export type Kind = "skill" | "prompt" | "folder";
export type View = "edit" | "run" | "review" | "tests" | "cost" | "history";
export type Metrics = {
  pass?: number;
  cost?: number;
  time?: number;
  tokens?: number;
  setup?: string;
};
export type Workspace = {
  id: string;
  root: string;
  kind: Kind;
  name: string;
  docs: Doc[];
  active: string;
  view: View;
  opened: number;
  metrics?: Metrics;
  /** Profile id of the model this skill is written for. */
  target?: string;
};
export type Entry = { rel: string; dir: boolean; size: number };
export type Tree = { name: string; rel: string; dir: boolean; children: Tree[] };
export const MAX_RECENT = 12;
export const markdownFile = (p: string) =>
  /\.(md|markdown|mdown|mkd|mdx)$/i.test(p);
/** A known code language: its id (for the highlighter), label (for notes) and Prettier parser, if Prettier can format it. */
export type CodeLang = { id: string; label: string; parser?: string };
const codeLanguages: Record<string, CodeLang> = {
  json: { id: "json", label: "JSON", parser: "json" },
  jsonc: { id: "jsonc", label: "JSON", parser: "jsonc" },
  ts: { id: "typescript", label: "TypeScript", parser: "typescript" },
  mts: { id: "typescript", label: "TypeScript", parser: "typescript" },
  cts: { id: "typescript", label: "TypeScript", parser: "typescript" },
  tsx: { id: "tsx", label: "TypeScript", parser: "typescript" },
  js: { id: "javascript", label: "JavaScript", parser: "babel" },
  mjs: { id: "javascript", label: "JavaScript", parser: "babel" },
  cjs: { id: "javascript", label: "JavaScript", parser: "babel" },
  jsx: { id: "jsx", label: "JavaScript", parser: "babel" },
  py: { id: "python", label: "Python" },
  yaml: { id: "yaml", label: "YAML", parser: "yaml" },
  yml: { id: "yaml", label: "YAML", parser: "yaml" },
  sh: { id: "shell", label: "Shell" },
  bash: { id: "shell", label: "Shell" },
  zsh: { id: "shell", label: "Shell" },
  html: { id: "html", label: "HTML", parser: "html" },
  htm: { id: "html", label: "HTML", parser: "html" },
  css: { id: "css", label: "CSS", parser: "css" },
};
/** The code language of a file, from the extension after the last dot of its name; undefined for Markdown, text and unknown files. */
export function codeLanguage(path: string): CodeLang | undefined {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot < 0) return undefined;
  const lang = codeLanguages[name.slice(dot + 1).toLowerCase()];
  return lang && { ...lang };
}
/** The code language with this id, as codeLanguage gives it. */
export function languageById(id: string): CodeLang | undefined {
  const lang = Object.values(codeLanguages).find((l) => l.id === id);
  return lang && { ...lang };
}
export const sepOf = (root: string) => (root.includes("\\") ? "\\" : "/");
export function join(root: string, rel: string) {
  const sep = sepOf(root);
  return root.replace(/[\\/]+$/, "") + sep + rel.split(/[\\/]/).join(sep);
}
export function relative(root: string, p: string) {
  const r = root.replace(/[\\/]+$/, "");
  return p.startsWith(r) ? p.slice(r.length).replace(/^[\\/]/, "").replaceAll("\\", "/") : p;
}
/** True when p is root itself or a path inside the root folder. */
export function inside(root: string, p: string) {
  if (!root || !p || p.split(/[\\/]/).includes("..")) return false;
  const norm = (x: string) => x.replaceAll("\\", "/").replace(/\/+$/, "");
  const r = norm(root),
    q = norm(p);
  const fold = /^[a-z]:/i.test(r) ? (x: string) => x.toLowerCase() : (x: string) => x;
  return fold(q) === fold(r) || fold(q).startsWith(fold(r) + "/");
}
export function workspaceName(root: string, kind: Kind) {
  const base = nameOf(root);
  return kind === "prompt" ? base : base || root;
}
/** Builds a nested tree from flat entries, folders first, then names. */
export function buildTree(entries: Entry[]): Tree[] {
  const top: Tree[] = [];
  const dirs = new Map<string, Tree>();
  const sorted = [...entries].sort((a, b) => a.rel.localeCompare(b.rel));
  for (const e of sorted) {
    const parts = e.rel.split("/");
    let level = top,
      rel = "";
    for (let i = 0; i < parts.length; i++) {
      rel = rel ? rel + "/" + parts[i] : parts[i];
      const last = i === parts.length - 1;
      if (last && !e.dir) {
        level.push({ name: parts[i], rel, dir: false, children: [] });
        break;
      }
      let d = dirs.get(rel);
      if (!d) {
        d = { name: parts[i], rel, dir: true, children: [] };
        dirs.set(rel, d);
        level.push(d);
      }
      level = d.children;
    }
  }
  const order = (list: Tree[]) => {
    list.sort((a, b) =>
      a.dir !== b.dir
        ? a.dir
          ? -1
          : 1
        : a.name === "SKILL.md"
          ? -1
          : b.name === "SKILL.md"
            ? 1
            : a.name.localeCompare(b.name),
    );
    list.forEach((t) => order(t.children));
    return list;
  };
  return order(top);
}
/** Puts a workspace at the front of the recent list and trims the list. */
export function touch(list: Workspace[], w: Workspace, now = Date.now()) {
  w.opened = now;
  const rest = list.filter((x) => x.id !== w.id && x.root !== w.root);
  const keep = [w, ...rest.sort((a, b) => b.opened - a.opened)];
  // Never drop a workspace that still has unsaved work.
  return keep.filter((x, i) => i < MAX_RECENT || x.docs.some(dirty));
}
export function newWorkspace(root: string, kind: Kind): Workspace {
  return {
    id: crypto.randomUUID(),
    root,
    kind,
    name: workspaceName(root, kind),
    docs: [],
    active: "",
    view: "edit",
    opened: Date.now(),
  };
}
