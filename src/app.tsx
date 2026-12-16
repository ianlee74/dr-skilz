import { createRoot } from "react-dom/client";
import { useLayoutEffect, useRef } from "react";
import { confirm, ConfirmDialog, isAsking } from "./confirm";
import {
  Menu,
  ArrowLeft,
  PanelLeft,
  CodeXml,
  BookOpen,
  Maximize2,
  Minimize2,
  Settings,
  Minus,
  Square,
  X,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Search,
  Save,
  Undo2,
  ArrowLeftRight,
  FilePlus2,
  FolderOpen,
  FileText,
  Plus,
  PencilLine,
  ClipboardCheck,
  FlaskConical,
  Coins,
  History as HistoryIcon,
} from "lucide-react";
import {
  dirty,
  fresh,
  nameOf,
  empty,
  clampZoom,
  reconcile,
  markdownFile,
  join,
  relative,
  buildTree,
  touch,
  newWorkspace,
  type Session,
  type Doc,
  type ThemeChoice,
  type Workspace,
  type Kind,
  type View,
  type Entry,
  type Tree,
} from "./model";
import { tasks, type Controller } from "./editor";
import { SettingsPage } from "./settings";
import "./style.css";
declare global {
  interface Window {
    drskilz: {
      mac: boolean;
      call: (key: string, ...args: unknown[]) => Promise<any>;
      persist: (s: Session) => string;
      listen: (f: (cmd: string, args?: string[]) => void) => void;
    };
  }
}
const api = window.drskilz,
  call = api.call;
const root = createRoot(document.getElementById("root")!);
let themes: ThemeChoice[] = [],
  importing = false,
  importMessage = "";
async function importPackage() {
  importing = true;
  importMessage = "";
  draw();
  try {
    const result = await call("importTheme");
    if (!result) return;
    themes = result.themes;
    const installed = themes.filter((t) => t.packageId === result.packageId);
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    const selected =
      installed.find((t) => t.id === s.theme) ??
      installed.find((t) =>
        t.name.toLowerCase().includes(scheme === "light" ? "light" : "dark"),
      ) ??
      installed[0];
    if (!selected) throw Error("No themes found.");
    s.theme = selected.id;
    importMessage = "Available now: " + installed.map((t) => t.name).join(", ");
    changed();
  } catch (e) {
    importMessage = String(e);
  } finally {
    importing = false;
    draw();
  }
}
let s: Session = empty,
  ctl: Controller | undefined,
  version = 0;
const trees = new Map<string, Entry[]>();
const collapsed = new Set<string>();
let settings = false,
  error = "",
  searching = false,
  input = "",
  q = "",
  match = "",
  saving = false,
  switcher = false,
  filter = "",
  naming: string | null = null,
  notes: { version: string; text: string } | null = null;
let update = false,
  installing = false;
let timer: number,
  ready = false;
export const ws = (): Workspace | undefined =>
  s.workspaces.find((w) => w.id === s.current);
const docOf = (w?: Workspace) => w?.docs.find((d) => d.id === w.active);
const current = () => docOf(ws());
const relOf = (w: Workspace, d: Doc) =>
  w.kind === "prompt" ? nameOf(d.path) : relative(w.root, d.path);
function draw() {
  root.render(<App />);
}
function fail(e: unknown) {
  error = String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, "");
  draw();
}
window.onunhandledrejection = (e) => fail(e.reason);
function persist() {
  if (!ready) return;
  const problem = api.persist(s);
  if (problem) fail(problem);
  return problem;
}
async function installUpdate() {
  if (installing) return;
  installing = true;
  draw();
  if (persist()) {
    installing = false;
    draw();
    return;
  }
  try {
    await call("install");
  } catch (e) {
    installing = false;
    fail(e);
  }
}
function changed(edit = false) {
  draw();
  if (edit && !s.autosave) return;
  clearTimeout(timer);
  timer = window.setTimeout(persist, edit ? 1000 : 100);
}
window.onbeforeunload = (e) => {
  if (persist()) {
    e.preventDefault();
    e.returnValue = false;
  }
};
function full(v: boolean) {
  s.full = v;
  void call("full", v);
  changed();
}

// Workspaces ---------------------------------------------------------------
function firstFile(w: Workspace) {
  if (w.kind === "prompt") return w.root;
  const files = (trees.get(w.root) ?? []).filter((e) => !e.dir);
  const pick =
    files.find((e) => e.rel === "SKILL.md") ??
    files.find((e) => !e.rel.includes("/") && markdownFile(e.rel)) ??
    files.find((e) => markdownFile(e.rel));
  return pick ? join(w.root, pick.rel) : "";
}
function switchTo(w: Workspace) {
  if (s.current && s.current !== w.id) s.previous = s.current;
  s.current = w.id;
  s.workspaces = touch(s.workspaces, w);
  switcher = false;
  filter = "";
  settings = false;
  naming = null;
  resetSearch();
  changed();
}
export async function openWorkspace(rootPath: string, kind: Kind) {
  let w = s.workspaces.find((x) => x.root === rootPath);
  if (!w) {
    w = newWorkspace(rootPath, kind);
    s.workspaces.push(w);
  } else w.kind = kind;
  switchTo(w);
  await refreshTree(w);
  if (!w.docs.length) {
    const first = firstFile(w);
    if (first) await openFile(first);
  }
  changed();
}
async function pickWorkspace(what: "skill" | "prompt") {
  const r = await call("pick", what);
  if (r) await openWorkspace(r.root, r.kind);
}
function previousSkill() {
  const p = s.workspaces.find((w) => w.id === s.previous);
  if (p) switchTo(p);
}
async function closeSkill() {
  if (!ws()) return;
  if (s.current) s.previous = s.current;
  s.current = "";
  resetSearch();
  changed();
}
async function forget(w: Workspace) {
  if (w.docs.some((d) => dirty(d) || d.created)) {
    const choice = await confirm({
      title: `Remove ${w.name} from recent and discard its unsaved changes?`,
      detail: "Files on disk aren't touched. Unsaved changes can't be recovered.",
      buttons: [{ label: "Cancel" }, { label: "Discard and remove", kind: "danger" }],
    });
    if (choice !== 1) return;
  }
  s.workspaces = s.workspaces.filter((x) => x !== w);
  if (s.current === w.id) s.current = "";
  if (s.previous === w.id) s.previous = "";
  changed();
}
async function refreshTree(w = ws()) {
  if (!w) return;
  try {
    trees.set(w.root, await call("tree", w.root));
    w.kind = await call("kind", w.root);
  } catch (e) {
    fail(e);
  }
  draw();
}

// Files --------------------------------------------------------------------
async function openFile(path: string) {
  const w = ws();
  if (!w) return;
  const existing = w.docs.find((d) => d.path === path);
  if (existing) {
    w.active = existing.id;
    w.view = "edit";
    resetSearch();
    changed();
    return;
  }
  const { text, time } = await call("read", path);
  const d: Doc = { ...fresh(), path, text, base: text, time, raw: !markdownFile(path) };
  w.docs.push(d);
  w.active = d.id;
  w.view = "edit";
  resetSearch();
  changed();
}
async function createFile(rel: string) {
  const w = ws();
  naming = null;
  rel = rel.trim().replace(/^[\\/]+/, "");
  if (!w || !rel) return draw();
  if (rel.split(/[\\/]/).some((p) => p === ".." || p === "."))
    return fail("Use a name inside the skill folder.");
  const path = join(w.root, rel);
  if ((trees.get(w.root) ?? []).some((e) => e.rel === rel.replaceAll("\\", "/")))
    return openFile(path);
  const d: Doc = { ...fresh(), path, raw: !markdownFile(path), created: true };
  w.docs.push(d);
  w.active = d.id;
  w.view = "edit";
  changed();
  await save(d);
}
async function save(d = current()) {
  if (!d || saving) return false;
  saving = true;
  try {
    const text = d.text;
    const result = await call("save", d);
    if (!result) return false;
    Object.assign(d, result, { base: text, conflict: false, created: false });
    persist();
    changed();
    void refreshTree();
    return !dirty(d);
  } catch (e) {
    fail(e);
    return false;
  } finally {
    saving = false;
  }
}
async function saveAll() {
  const w = ws();
  if (!w) return;
  for (const d of w.docs) if (dirty(d) || d.created) if (!(await save(d))) return;
}
async function discard(d = current()) {
  const w = ws();
  if (!w || !d || saving || !(dirty(d) || d.conflict || d.created)) return;
  const name = relOf(w, d).slice(0, 200);
  const choice = await confirm({
    title: d.created ? `Remove the new file ${name}?` : `Discard unsaved changes to ${name}?`,
    detail: "This can't be undone.",
    buttons: [{ label: "Cancel" }, { label: "Discard", kind: "danger" }],
  });
  if (choice !== 1 || !w.docs.includes(d)) return;
  if (d.created) return closeDoc(w, d);
  if (d.conflict) {
    const disk = await call("read", d.path).catch(() => null);
    if (!disk) return closeDoc(w, d);
    Object.assign(d, { text: disk.text, base: disk.text, time: disk.time, conflict: false });
  } else Object.assign(d, { text: d.base, conflict: false });
  if (current() === d) version++;
  persist();
  changed();
}
async function discardAll() {
  const w = ws();
  if (!w) return;
  const list = w.docs.filter((d) => dirty(d) || d.created || d.conflict);
  if (!list.length) return;
  const choice = await confirm({
    title: `Discard unsaved changes to ${list.length} file${list.length > 1 ? "s" : ""}?`,
    detail: "Files go back to what's on disk. This can't be undone.",
    buttons: [{ label: "Cancel" }, { label: "Discard", kind: "danger" }],
  });
  if (choice !== 1) return;
  for (const d of list) {
    if (d.created) w.docs = w.docs.filter((x) => x !== d);
    else Object.assign(d, { text: d.base, conflict: false });
  }
  if (!w.docs.some((d) => d.id === w.active)) w.active = w.docs[0]?.id ?? "";
  version++;
  persist();
  changed();
}
function closeDoc(w: Workspace, d: Doc) {
  w.docs = w.docs.filter((x) => x !== d);
  if (w.active === d.id) w.active = w.docs[0]?.id ?? "";
  persist();
  changed();
}
function highlight(step = 0) {
  match = ctl?.search(q, step) || "";
  draw();
}
function resetSearch() {
  searching = false;
  q = input = match = "";
  ctl?.search("", 0);
}
function find() {
  if (!current()) return;
  searching = true;
  draw();
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#find")?.select());
}
let checking = false;
async function checkDisk() {
  const w = ws();
  if (!w || checking || saving || !ready) return;
  checking = true;
  try {
    for (const d of w.docs) {
      if (!d.path || d.created) continue;
      const base = d.base,
        p = d.path;
      const disk = await call("read", p).catch(() => null);
      if (saving || d.base !== base || p !== d.path) continue;
      const next = reconcile(d, disk?.text ?? null);
      if (next.text !== d.text || !!next.conflict !== !!d.conflict) {
        if (next.text !== d.text && current() === d) version++;
        Object.assign(d, next, { time: disk?.time || d.time });
        changed();
      }
    }
  } finally {
    checking = false;
  }
}
async function exportDoc(cmd: string) {
  const d = current();
  if (!d) return;
  if (d.raw) {
    d.raw = false;
    changed();
    await new Promise((r) => setTimeout(r, 40));
  }
  for (let i = 0; !ctl && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
  if (!ctl || !document.querySelector(".ProseMirror")) throw Error("Rendered view unavailable.");
  await ctl.ready();
  await document.fonts.ready;
  const clone = document.querySelector("#write")!.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("button").forEach((b) => b.remove());
  clone.querySelectorAll("[contenteditable]").forEach((el) => el.removeAttribute("contenteditable"));
  for (const img of clone.querySelectorAll("img")) {
    if (!img.src.startsWith("markasset:")) continue;
    const blob = await (await fetch(img.src)).blob();
    img.src = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsDataURL(blob);
    });
  }
  const css = Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules, (r) => r.cssText))
    .join("\n");
  const html =
    '<!doctype html><html data-theme="' +
    s.theme +
    '"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;; font-src data:"><style>' +
    css.replace(/<\/style/gi, "") +
    "body{background:var(--paper);color:var(--ink);overflow:auto}</style><body>" +
    clone.outerHTML +
    "</body></html>";
  await call("export", cmd, nameOf(d.path), html);
}
function backToEditor() {
  settings = false;
  draw();
  requestAnimationFrame(() => {
    if (settings) return;
    const find = document.getElementById("find");
    if (find) find.focus();
    else ctl?.focus();
  });
}
function setView(v: View) {
  const w = ws();
  if (!w) return;
  w.view = v;
  resetSearch();
  changed();
}
function openSwitcher() {
  switcher = !switcher;
  filter = "";
  draw();
  if (switcher)
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#switch-filter")?.focus());
}
export async function command(cmd: string, args: string[] = []) {
  if (isAsking() && !["workspace", "update-ready"].includes(cmd)) return;
  const d = current();
  if (settings) {
    if (["workspace", "Open Skill Folder…", "Open Prompt File…", "Switch Skill…", "New Skill…"].includes(cmd))
      backToEditor();
    else if (cmd !== "Settings…" && cmd !== "Quit" && cmd !== "update-ready") return;
  }
  if (tasks[cmd]) {
    if (ws()?.view === "edit") ctl?.insert(tasks[cmd]);
    return;
  }
  switch (cmd) {
    case "workspace": {
      const kind = await call("kind", args[0]).catch(() => null);
      if (kind) await openWorkspace(args[0], kind);
      return;
    }
    case "Open Skill Folder…":
      return pickWorkspace("skill");
    case "Open Prompt File…":
      return pickWorkspace("prompt");
    case "Switch Skill…":
      return openSwitcher();
    case "Previous Skill":
      return previousSkill();
    case "Close Skill":
      return closeSkill();
    case "New Skill…":
      s.current = "";
      changed();
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("#describe")?.focus());
      return;
    case "New File…":
      if (!ws() || ws()!.kind === "prompt") return;
      naming = "";
      s.hidden = false;
      draw();
      return;
    case "Discard Changes":
      return discard(d);
    case "Save":
      return save(d);
    case "Find":
      return find();
    case "Toggle Markdown":
      if (!d) return;
      d.raw = !d.raw;
      break;
    case "Sidebar":
      s.hidden = !s.hidden;
      break;
    case "Assistant":
      s.assistant = !s.assistant;
      break;
    case "Full Screen":
      return full(!s.full);
    case "Settings…":
      settings = !settings;
      break;
    case "Word Wrap":
      s.wrap = !s.wrap;
      break;
    case "Line Numbers":
      s.lines = !s.lines;
      break;
    case "Quit":
      return call("quit");
    case "Report a Bug":
    case "Request a Feature":
      return call("feedback", cmd);
    case "update-ready":
      update = true;
      break;
    case "Export PDF":
    case "Export HTML":
    case "Print":
      return exportDoc(cmd);
    case "Zoom In":
      return zoom(s.zoom + 1);
    case "Zoom Out":
      return zoom(s.zoom - 1);
    case "Reset Zoom":
      return zoom(0);
  }
  changed();
}
function zoom(level: number) {
  s.zoom = clampZoom(level);
  void call("zoom", s.zoom);
  changed();
}
window.addEventListener(
  "keydown",
  (e) => {
    if (!ready || isAsking()) return;
    if (e.key === "Escape") {
      if (switcher) {
        switcher = false;
        draw();
      } else if (settings) backToEditor();
      else if (naming !== null) {
        naming = null;
        draw();
      } else if (searching) {
        resetSearch();
        draw();
      } else if (s.full) full(false);
      return;
    }
    const mod = api.mac ? e.metaKey : e.ctrlKey;
    const zoomKeys: Record<string, string> = { "+": "Zoom In", "=": "Zoom In", "-": "Zoom Out", "0": "Reset Zoom" };
    if (mod && zoomKeys[e.key]) {
      e.preventDefault();
      e.stopPropagation();
      void command(zoomKeys[e.key]);
      return;
    }
    if (e.ctrlKey && e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      void command("Previous Skill");
      return;
    }
    const map: Record<string, string> = {
      n: "New File…",
      o: "Open Prompt File…",
      O: "Open Skill Folder…",
      p: "Switch Skill…",
      s: "Save",
      f: "Find",
      "/": "Toggle Markdown",
      ",": "Settings…",
      B: "Sidebar",
      A: "Assistant",
      q: "Quit",
    };
    const cmd = e.key === "F11" ? "Full Screen" : mod ? map[e.key] : undefined;
    if (cmd && (!settings || ["Settings…", "Quit", "Switch Skill…"].includes(cmd))) {
      e.preventDefault();
      e.stopPropagation();
      void command(cmd);
    }
  },
  true,
);
const WHEEL_STEP = 100;
let wheelAcc = 0,
  wheelTimer = 0;
window.addEventListener(
  "wheel",
  (e) => {
    if (!ready || !(e.ctrlKey || (api.mac && e.metaKey))) return;
    e.preventDefault();
    e.stopPropagation();
    const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
    wheelAcc += px;
    clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => (wheelAcc = 0), 250);
    if (Math.abs(wheelAcc) >= WHEEL_STEP) {
      const dir = wheelAcc < 0 ? 1 : -1;
      wheelAcc = 0;
      zoom(s.zoom + dir);
    }
  },
  { capture: true, passive: false },
);
window.addEventListener(
  "paste",
  async (e) => {
    const img = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith("image/"));
    const d = current();
    if (!img || settings || !ctl || !d) return;
    e.preventDefault();
    e.stopPropagation();
    if (d.created && !(await save(d))) return;
    const bmp = await createImageBitmap(img),
      canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)));
    const p = await call("image", d.path, await blob.arrayBuffer());
    if (d === current()) ctl?.insert("![Image](" + p + ")");
    void refreshTree();
  },
  true,
);

// Components ---------------------------------------------------------------
function Editor({ doc }: { doc: Doc }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ctl?.configure(s);
  }, [s.lines, s.wrap, s.spell, s.theme]);
  useLayoutEffect(() => {
    let alive = true;
    const host = ref.current!;
    ctl = undefined;
    async function load() {
      const [mod, base] = await Promise.all([
        doc.raw ? import("./raw") : import("./rich"),
        doc.path && !doc.created ? call("base", doc.path) : "",
      ]);
      if (!alive) return;
      const instance = await mod.mount(host, {
        text: doc.text,
        base,
        spell: s.spell,
        lines: s.lines,
        wrap: s.wrap,
        link: (url) => call("link", url),
        raw: () => command("Toggle Markdown"),
        change: (text) => {
          if (!alive || text === doc.text) return;
          doc.text = text;
          changed(true);
        },
      });
      if (!alive) {
        instance.destroy();
        return;
      }
      ctl = instance;
      instance.configure(s);
      if (searching) {
        document.getElementById("find")?.focus();
        highlight();
      }
      await instance.ready();
      if (alive && q) highlight();
    }
    load().catch((e) => {
      if (alive) {
        fail(e);
        if (!doc.raw) {
          doc.raw = true;
          changed();
        }
      }
    });
    return () => {
      alive = false;
      ctl?.destroy();
      ctl = undefined;
    };
  }, []);
  return <div id={doc.raw ? "source" : "write"} ref={ref} />;
}
const dateOf = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const kindLabel = (k: Kind) => (k === "skill" ? "Skill" : k === "prompt" ? "Prompt" : "Folder");
const pending = (w: Workspace) => w.docs.filter((d) => dirty(d) || d.created).length;
function Recent({ onPick, query = "" }: { onPick: (w: Workspace) => void; query?: string }) {
  const list = [...s.workspaces]
    .sort((a, b) => b.opened - a.opened)
    .filter((w) => !query || (w.name + " " + w.root).toLowerCase().includes(query.toLowerCase()));
  if (!list.length)
    return <p className="empty">{query ? "No matches." : "Skills and prompts you open appear here."}</p>;
  return (
    <ul className="recent">
      {list.map((w) => {
        const n = pending(w);
        return (
          <li key={w.id} className={w.id === s.current ? "current" : ""}>
            <button className="pick" onClick={() => onPick(w)} title={w.root}>
              <span className="top">
                <strong>{w.name}</strong>
                {n > 0 && <em>● {n} unsaved</em>}
                <time>{w.id === s.current ? "Now" : dateOf(w.opened)}</time>
              </span>
              <span className="sub">
                {kindLabel(w.kind)} · {w.root}
              </span>
              {w.metrics?.pass !== undefined && (
                <span className="pass">{Math.round(w.metrics.pass * 100)}% pass</span>
              )}
            </button>
            <button
              className="remove"
              aria-label={"Remove " + w.name + " from recent"}
              title={"Remove " + w.name + " from recent"}
              onClick={() => void forget(w)}
            >
              <X />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
function Switcher() {
  return (
    <div className="switcher" role="dialog" aria-label="Switch skill or prompt">
      <small>Switch skill or prompt</small>
      <input
        id="switch-filter"
        placeholder="Search recent skills and prompts…"
        value={filter}
        onChange={(e) => {
          filter = e.target.value;
          draw();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const first = [...s.workspaces]
              .sort((a, b) => b.opened - a.opened)
              .find((w) => (w.name + " " + w.root).toLowerCase().includes(filter.toLowerCase()));
            if (first) void openWorkspace(first.root, first.kind);
          }
        }}
      />
      <small>Recent</small>
      <Recent query={filter} onPick={(w) => void openWorkspace(w.root, w.kind)} />
      <div className="row">
        <button onClick={() => void pickWorkspace("skill")}>
          <FolderOpen /> Open skill folder…
        </button>
        <button onClick={() => void pickWorkspace("prompt")}>
          <FileText /> Open prompt file…
        </button>
        <button className="primary" onClick={() => void command("New Skill…")}>
          <Plus /> New skill
        </button>
      </div>
    </div>
  );
}
function fmtMoney(n?: number) {
  if (n === undefined) return "—";
  return "$" + (n < 0.01 ? n.toFixed(4) : n.toFixed(2));
}
function fmtTokens(n?: number) {
  if (n === undefined) return "—";
  return n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);
}
function Metrics({ w }: { w: Workspace }) {
  const m = w.metrics ?? {};
  return (
    <div className="metrics" aria-label="Skill metrics">
      <div>
        <b className={m.pass === undefined ? "" : m.pass >= 0.9 ? "good" : "warn"}>
          {m.pass === undefined ? "—" : Math.round(m.pass * 100) + "%"}
        </b>
        <small>pass</small>
      </div>
      <div>
        <b>{fmtMoney(m.cost)}</b>
        <small>per run</small>
      </div>
      <div>
        <b>{m.time === undefined ? "—" : m.time.toFixed(1) + "s"}</b>
        <small>time</small>
      </div>
      <div>
        <b>{fmtTokens(m.tokens)}</b>
        <small>tokens</small>
      </div>
      <p>{m.setup ?? "Run tests to measure"}</p>
    </div>
  );
}
const NAV: [View, string, typeof PencilLine][] = [
  ["edit", "Edit", PencilLine],
  ["review", "Review", ClipboardCheck],
  ["tests", "Tests", FlaskConical],
  ["cost", "Tokens & cost", Coins],
  ["history", "History", HistoryIcon],
];
function FileNode({ t, w, depth }: { t: Tree; w: Workspace; depth: number }) {
  const path = join(w.root, t.rel);
  if (t.dir) {
    const key = w.root + "|" + t.rel;
    const open = !collapsed.has(key);
    return (
      <li>
        <button
          className="node dir"
          style={{ paddingLeft: 8 + depth * 14 }}
          aria-expanded={open}
          onClick={() => {
            if (open) collapsed.add(key);
            else collapsed.delete(key);
            draw();
          }}
        >
          <ChevronRight className={open ? "open" : ""} />
          {t.name}/
        </button>
        {open && (
          <ul>
            {t.children.map((c) => (
              <FileNode key={c.rel} t={c} w={w} depth={depth + 1} />
            ))}
          </ul>
        )}
      </li>
    );
  }
  const d = w.docs.find((x) => x.path === path);
  const active = d && d.id === w.active && w.view === "edit";
  return (
    <li>
      <button
        className={"node" + (active ? " selected" : "")}
        style={{ paddingLeft: 22 + depth * 14 }}
        title={path}
        onClick={() => void openFile(path).catch(fail)}
      >
        <span>{t.name}</span>
        {d && (dirty(d) || d.created) && <b title="Unsaved changes">●</b>}
      </button>
    </li>
  );
}
function Files({ w }: { w: Workspace }) {
  const entries = [...(trees.get(w.root) ?? [])];
  for (const d of w.docs)
    if (d.created) {
      const rel = relative(w.root, d.path);
      if (!entries.some((e) => e.rel === rel)) entries.push({ rel, dir: false, size: 0 });
    }
  const nodes: Tree[] =
    w.kind === "prompt"
      ? [{ name: nameOf(w.root), rel: "", dir: false, children: [] }]
      : buildTree(entries);
  return (
    <div className="files">
      <div className="files-head">
        <small>Files</small>
        {w.kind !== "prompt" && (
          <button title="New file (Ctrl+N)" aria-label="New file" onClick={() => void command("New File…")}>
            <FilePlus2 size={16} />
          </button>
        )}
      </div>
      {naming !== null && (
        <input
          autoFocus
          className="naming"
          placeholder="references/notes.md"
          aria-label="New file name"
          value={naming}
          onChange={(e) => {
            naming = e.target.value;
            draw();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void createFile(naming ?? "");
          }}
          onBlur={() => {
            if (!naming) {
              naming = null;
              draw();
            }
          }}
        />
      )}
      <ul className="tree">
        {w.kind === "prompt" ? (
          <li>
            <button className={"node" + (w.view === "edit" ? " selected" : "")} onClick={() => void openFile(w.root)}>
              <span>{nameOf(w.root)}</span>
              {w.docs.some(dirty) && <b>●</b>}
            </button>
          </li>
        ) : (
          nodes.map((t) => <FileNode key={t.rel} t={t} w={w} depth={0} />)
        )}
      </ul>
    </div>
  );
}
function Sidebar({ w }: { w: Workspace }) {
  const n = pending(w);
  return (
    <aside className="skill-side">
      <button className="skill-switch" onClick={openSwitcher} aria-haspopup="dialog" title="Switch skill or prompt (Ctrl+P)">
        <span>
          <small>{kindLabel(w.kind)}</small>
          <strong>{w.name}</strong>
          <span className="path">{w.root}</span>
        </span>
        <kbd>{api.mac ? "⌘P" : "Ctrl+P"}</kbd>
      </button>
      <Metrics w={w} />
      <nav aria-label="Skill views">
        {NAV.map(([v, label, Icon]) => (
          <button key={v} className={w.view === v ? "selected" : ""} aria-current={w.view === v} onClick={() => setView(v)}>
            <Icon size={16} />
            <span>{label}</span>
            {v === "edit" && n > 0 && <b className="dot">●</b>}
          </button>
        ))}
      </nav>
      <Files w={w} />
      <div className="side-actions">
        <button className="primary" disabled={!n} onClick={() => void saveAll()}>
          Save {n ? n + " file" + (n > 1 ? "s" : "") : "all"}
        </button>
        <button disabled={!w.docs.some((d) => dirty(d) || d.created || d.conflict)} onClick={() => void discardAll()}>
          Discard
        </button>
      </div>
    </aside>
  );
}
function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="placeholder">
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
function EditView({ w }: { w: Workspace }) {
  const d = docOf(w);
  const bar = searching && d && (
    <div className="bar">
      <Search size={17} />
      <input
        autoFocus
        id="find"
        aria-label="Search"
        placeholder="Find in file"
        value={input}
        onChange={(e) => {
          input = e.target.value;
          draw();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (q && q === input) highlight(e.shiftKey ? -1 : 1);
            else {
              q = input;
              highlight();
            }
          }
        }}
      />
      <small>{match}</small>
      {q && (
        <>
          <button title="Previous match" onClick={() => highlight(-1)}>
            <ChevronUp />
          </button>
          <button title="Next match" onClick={() => highlight(1)}>
            <ChevronDown />
          </button>
        </>
      )}
      <button
        title="Close search"
        onClick={() => {
          resetSearch();
          draw();
        }}
      >
        <X />
      </button>
    </div>
  );
  if (!d)
    return (
      <Placeholder
        title={w.name}
        text={w.kind === "folder" ? "This folder has no SKILL.md yet. Create one with New file, or pick a file on the left." : "Pick a file on the left."}
      />
    );
  return (
    <main>
      {bar}
      {d.conflict && (
        <div className="notice">
          {relOf(w, d)} changed or was removed on disk. Your copy is kept.
          <button onClick={() => void save(d)}>Keep mine</button>
          <button onClick={() => void discard(d)}>Use the disk version</button>
        </div>
      )}
      <div className="crumbs">
        <span>{relOf(w, d)}</span>
        {d.raw ? <small>Source</small> : <small>Rendered</small>}
      </div>
      <article>
        <Editor key={[d.id, d.path, d.raw, version].join("|")} doc={d} />
      </article>
    </main>
  );
}
function MainView({ w }: { w: Workspace }) {
  switch (w.view) {
    case "review":
      return <Placeholder title="Review" text="Review for a chosen model arrives with the assistant." />;
    case "tests":
      return <Placeholder title="Tests" text="Tests live in this skill's evals folder. The test runner is on its way." />;
    case "cost":
      return <Placeholder title="Tokens & cost" text="Token and cost estimates are on their way." />;
    case "history":
      return <Placeholder title="History" text="Local history and checkpoints are on their way." />;
    default:
      return <EditView w={w} />;
  }
}
function Welcome() {
  return (
    <div className="welcome">
      <div className="hero">
        <h1>What do you want an AI to do?</h1>
        <p>Describe it in plain words. The assistant drafts the skill, writes tests for it and shows you what each run costs.</p>
        <label htmlFor="describe">Describe your skill or prompt</label>
        <textarea id="describe" placeholder="e.g. Pull the vendor, date and totals out of invoices and receipts as JSON" />
        <div className="row">
          <button className="primary" disabled title="Arrives with the assistant">
            Build a skill
          </button>
          <button disabled title="Arrives with the assistant">
            Build a prompt
          </button>
        </div>
        <hr />
        <div className="row">
          <button onClick={() => void pickWorkspace("skill")}>
            <FolderOpen /> Open skill folder…
          </button>
          <button onClick={() => void pickWorkspace("prompt")}>
            <FileText /> Open prompt file…
          </button>
        </div>
      </div>
      <div className="recent-col">
        <small>Recent</small>
        <Recent onPick={(w) => void openWorkspace(w.root, w.kind)} />
      </div>
    </div>
  );
}
function Notes() {
  if (!notes) return null;
  return (
    <div className="modal-back" onClick={() => ((notes = null), draw())}>
      <div className="notes-dialog" role="dialog" aria-label="What's New" onClick={(e) => e.stopPropagation()}>
        <div className="notes-body">
          {notes.text.split(/\r?\n/).map((line, i) =>
            /^# /.test(line) ? (
              <h1 key={i}>{line.slice(2)}</h1>
            ) : /^##+ /.test(line) ? (
              <h2 key={i}>{line.replace(/^#+ /, "")}</h2>
            ) : /^[*-] /.test(line) ? (
              <li key={i}>{line.slice(2)}</li>
            ) : line.trim() ? (
              <p key={i}>{line}</p>
            ) : null,
          )}
        </div>
        <div className="row end">
          <button className="primary" autoFocus onClick={() => ((notes = null), draw())}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
function App() {
  const w = ws(),
    d = current(),
    prev = s.workspaces.find((x) => x.id === s.previous && x.id !== s.current);
  document.documentElement.dataset.theme = s.theme;
  const activeTheme = themes.find((t) => t.id === s.theme);
  const icon = (cmd: string, content: React.ReactNode, label = cmd) => (
    <button aria-label={label} title={label} onClick={() => command(cmd)}>
      {content}
    </button>
  );
  const updateButton = update && (
    <button className="update" aria-label="Update" title="Restart Dr Skilz to install the update" disabled={installing} onClick={installUpdate}>
      {installing ? "Updating…" : "Update"}
    </button>
  );
  const editing = !!w && w.view === "edit" && !!d;
  return (
    <div className={"shell " + (s.full && !settings ? "full" : "")}>
      {s.theme === "Imported" && <style>{s.custom}</style>}
      {activeTheme && (
        <link
          key={activeTheme.id}
          rel="stylesheet"
          crossOrigin="anonymous"
          href={activeTheme.url}
          onLoad={() => ctl?.configure(s)}
          onError={() => {
            s.theme = "Midnight";
            importMessage = "Could not load the installed theme.";
            changed();
          }}
        />
      )}
      <header
        onDoubleClick={(e) => {
          if (!(e.target as Element).closest("button")) call("max");
        }}
      >
        {settings ? (
          <>
            <button autoFocus title="Close settings" onClick={backToEditor}>
              <ArrowLeft /> Back
            </button>
            <i />
            <img src="./mark.svg" alt="" />
            <strong>Dr Skilz</strong>
            <span className="filename">Settings</span>
            {updateButton}
          </>
        ) : (
          <>
            <button title="Menu" onClick={() => call("menu")}>
              <Menu />
            </button>
            {w && icon("Sidebar", <PanelLeft />)}
            <img src="./mark.svg" alt="" />
            <strong>Dr Skilz</strong>
            <span className="filename crumb" title={d?.path || w?.root}>
              {w ? (
                <>
                  {w.name}
                  {d && w.kind !== "prompt" && w.view === "edit" && <> / {relOf(w, d)}</>}
                  {w.view !== "edit" && <> / {NAV.find((n) => n[0] === w.view)![1]}</>}
                  {d && (dirty(d) || d.created) && w.view === "edit" && <b title="Unsaved changes"> ●</b>}
                </>
              ) : (
                "Welcome"
              )}
            </span>
            {prev && (
              <button className="flip" title={"Switch to " + prev.name + " (Ctrl+Tab)"} onClick={previousSkill}>
                <ArrowLeftRight size={16} /> {prev.name}
              </button>
            )}
            {updateButton}
            {editing && (dirty(d!) || d!.created) && icon("Save", <Save />)}
            {editing && (dirty(d!) || d!.conflict) && icon("Discard Changes", <Undo2 />)}
            {editing && icon("Toggle Markdown", d!.raw ? <BookOpen /> : <CodeXml />)}
            {icon("Full Screen", s.full ? <Minimize2 /> : <Maximize2 />)}
            {icon("Settings…", <Settings />, "Settings")}
          </>
        )}
        {!s.full && (
          <>
            <i />
            <button title="Minimize" onClick={() => call("min")}>
              <Minus />
            </button>
            <button title="Maximize" onClick={() => call("max")}>
              <Square size={15} />
            </button>
            <button className="exit" title="Close window" onClick={() => call("quit")}>
              <X />
            </button>
          </>
        )}
      </header>
      {error && (
        <div className="notice">
          {error}
          <button
            onClick={() => {
              error = "";
              draw();
            }}
          >
            Dismiss
          </button>
        </div>
      )}
      <section hidden={settings}>
        {w ? (
          <>
            {!s.hidden && <Sidebar w={w} />}
            <MainView w={w} />
          </>
        ) : (
          <Welcome />
        )}
        {switcher && (
          <>
            <div className="switch-back" onClick={() => ((switcher = false), draw())} />
            <Switcher />
          </>
        )}
      </section>
      {settings && (
        <SettingsPage
          session={s}
          themes={themes}
          importing={importing}
          importMessage={importMessage}
          importPackage={importPackage}
          update={(values) => {
            Object.assign(s, values);
            changed();
          }}
        />
      )}
      <Notes />
      <ConfirmDialog restore={() => ctl?.focus()} />
    </div>
  );
}
async function showNotes() {
  const n = await call("notes").catch(() => null);
  if (!n || !n.text) return;
  notes = n;
  draw();
}
async function start() {
  const data = await call("start");
  s = { ...empty, ...data.s };
  if (!Array.isArray(s.workspaces)) s.workspaces = [];
  s.zoom = clampZoom(s.zoom);
  void call("zoom", s.zoom);
  themes = data.themes ?? [];
  update = !!data.update;
  if (s.theme.startsWith("zip-") && !themes.some((t) => t.id === s.theme)) s.theme = "Midnight";
  if (s.current && !ws()) s.current = "";
  ready = true;
  api.listen(command);
  draw();
  const launched = (data.open ?? []) as { root: string; kind: Kind }[];
  if (launched.length) s.full = false; // never resume full screen on a launch with a file
  else if (s.full) full(true);
  for (const o of launched) await openWorkspace(o.root, o.kind);
  if (!launched.length && ws()) void refreshTree();
  void showNotes();
  setInterval(checkDisk, 2500);
  window.onfocus = () => {
    void checkDisk();
    void refreshTree();
  };
}
start().catch((e) => {
  if (ready) fail(e);
  else document.body.textContent = "Could not restore session. " + String(e);
});
