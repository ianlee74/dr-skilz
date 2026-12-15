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
  Search,
  FilePlus2,
  FolderOpen,
  Save,
  Undo2,
} from "lucide-react";
import {
  dirty,
  fresh,
  nameOf,
  row,
  empty,
  clampZoom,
  reconcile,
  type Session,
  type Doc,
  type Row,
  type ThemeChoice,
} from "./model";
import { tasks, type Controller } from "./editor";
import { SettingsPage } from "./settings";
import "./style.css";
declare global {
  interface Window {
    markus: {
      mac: boolean;
      call: (key: string, ...args: unknown[]) => Promise<any>;
      persist: (s: Session) => string;
      listen: (f: (cmd: string, args?: string[]) => void) => void;
    };
  }
}
const api = window.markus,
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
  version = 0,
  rows: Row[] = [],
  scanId = 0;
let settings = false,
  error = "",
  searching = false,
  input = "",
  q = "",
  match = "",
  saving = false;
let update = false,
  installing = false;
let timer: number,
  scanTimer: number,
  ready = false;
const current = () => s.docs.find((d) => d.id === s.active)!;
const title = (d: Doc) =>
  d.path
    ? nameOf(d.path)
    : d.notes
      ? "What's New in Markus " + d.notes
      : "Untitled " + (s.docs.filter((x) => !x.path && !x.notes).indexOf(d) + 1);
let reveal = false;
const panel = () =>
  (s.full ? reveal : !s.hidden) && !!(s.root || s.docs.length > 1);
function draw() {
  root.render(<App />);
}
function fail(e: unknown) {
  error = String(e);
  draw();
}
window.onunhandledrejection = (e) => fail(e.reason);
function persist() {
  if (!ready) return;
  const problem = api.persist({
    ...s,
    docs: s.docs.filter((d) => !(d.notes && !d.path && !dirty(d))),
  });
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
function select(d: Doc) {
  s.active = d.id;
  changed();
}
function add(d: Doc) {
  if (
    s.docs.length === 1 &&
    !s.docs[0].path &&
    !s.docs[0].notes &&
    !dirty(s.docs[0])
  )
    s.docs = [];
  s.docs.push(d);
  select(d);
}
function full(v: boolean) {
  reveal = false;
  s.full = v;
  void call("full", v);
  changed();
}
async function open(paths: string[], fromList = false) {
  if (!paths.length) return;
  for (const p of paths) {
    const existing = s.docs.find((d) => d.path === p);
    if (existing) {
      select(existing);
      continue;
    }
    const { text, time } = await call("read", p);
    add({
      ...fresh(),
      path: p,
      text,
      base: text,
      time,
      raw: /\.txt$/i.test(p),
    });
  }
  if (!fromList) {
    for (const p of paths) unhide(p);
    resetSearch();
    void refresh();
    if (s.root || s.docs.length > 1) {
      if (s.full) reveal = true;
      else s.hidden = false;
    }
  }
  changed();
}
async function refresh() {
  const id = ++scanId;
  if (!s.root) {
    rows = [];
    draw();
    return;
  }
  const found = await call(
    "scan",
    s.root,
    q,
    s.docs.filter((d) => d.path && dirty(d)).map((d) => [d.path, d.text]),
  );
  if (id === scanId) {
    rows = found;
    draw();
  }
}
async function folder(p: string) {
  if (!p) return;
  s.root = p;
  s.hidden = false;
  s.hide = [];
  rows = [];
  resetSearch();
  full(false);
  await refresh();
  if (rows.length && !current().path && !dirty(current()))
    await open([rows[0].path], true);
}
async function save(as = false, d = current()) {
  if (saving) return false;
  saving = true;
  try {
    const text = d.text;
    const result = await call(
      "save",
      d,
      as,
      s.docs.filter((x) => x !== d).map((x) => x.path),
    );
    if (!result) return false;
    Object.assign(d, result, { base: text, conflict: false });
    delete d.notes;
    unhide(result.path);
    persist();
    changed();
    void refresh();
    return !dirty(d);
  } finally {
    saving = false;
  }
}
function saveDoc(doc: Doc) {
  if (!doc.path || doc.conflict) select(doc);
  return save(false, doc);
}
async function closeDoc(d: Doc): Promise<boolean> {
  if (dirty(d)) {
    const choice = await confirm({
      title: `Save changes to ${title(d).slice(0, 200)}?`,
      detail: "Closing the window instead keeps your recovery copy.",
      buttons: [
        { label: "Cancel", value: 0 },
        { label: "Discard", kind: "danger", value: 2 },
        { label: "Save", kind: "primary", value: 1 },
      ],
    });
    if (!choice || (choice === 1 && !(await save(false, d)))) return false;
  }
  return removeDoc(d);
}
function removeDoc(d: Doc) {
  s.docs = s.docs.filter((x) => x !== d);
  if (!s.docs.length) s.docs.push(fresh());
  if (s.active === d.id) select(s.docs[0]);
  persist();
  changed();
  void refresh();
  return true;
}
function unhide(p: string) {
  if (s.hide.includes(p)) s.hide = s.hide.filter((x) => x !== p);
}
async function remove(path: string, doc?: Doc) {
  if (doc && !(await closeDoc(doc))) return;
  if (path && rows.some((x) => x.path === path) && !s.hide.includes(path))
    s.hide = [...s.hide, path];
  changed();
}
async function discard(d = current()) {
  if (saving || !(dirty(d) || d.conflict)) return;
  const name = title(d).slice(0, 200);
  const choice = await confirm({
    title: !d.path ? `Discard ${name}?` : `Discard unsaved changes to ${name}?`,
    detail: !d.path
      ? "This draft has never been saved and will be removed."
      : "This can't be undone.",
    buttons: [{ label: "Cancel" }, { label: "Discard", kind: "danger" }],
  });
  if (choice !== 1) return;
  if (saving || !s.docs.includes(d)) return;
  clearTimeout(scanTimer);
  if (!d.path) return removeDoc(d);
  if (d.conflict) {
    const disk = await call("read", d.path).catch(() => null);
    if (!disk) return removeDoc(d);
    Object.assign(d, {
      text: disk.text,
      base: disk.text,
      time: disk.time,
      conflict: false,
    });
  } else Object.assign(d, { text: d.base, conflict: false });
  if (current() === d) version++;
  persist();
  changed();
  void refresh();
}
function highlight(step = 0) {
  match = ctl?.search(q, step) || "";
  draw();
}
function resetSearch() {
  searching = false;
  q = input = match = "";
  ctl?.search("", 0);
  draw();
}
function find() {
  searching = true;
  if (s.root || s.docs.length > 1) {
    if (s.full) reveal = true;
    else s.hidden = false;
  }
  draw();
  requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>("#find")?.select(),
  );
}
function submit(step = 1) {
  if (q && q === input) {
    highlight(step);
    return;
  }
  q = input;
  highlight();
  void refresh();
}
let checking = false;
async function checkDisk() {
  if (checking || saving || !ready) return;
  checking = true;
  try {
    for (const d of s.docs) {
      if (!d.path) continue;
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
  if (current().raw) {
    current().raw = false;
    changed();
    await new Promise((r) => setTimeout(r, 40));
  }
  for (let i = 0; !ctl && i < 100; i++)
    await new Promise((r) => setTimeout(r, 50));
  if (!ctl || !document.querySelector(".ProseMirror"))
    throw Error("Rendered view unavailable.");
  await ctl.ready();
  await document.fonts.ready;
  const clone = document
    .querySelector("#write")!
    .cloneNode(true) as HTMLElement;
  clone.querySelectorAll("button").forEach((b) => b.remove());
  clone
    .querySelectorAll("[contenteditable]")
    .forEach((el) => el.removeAttribute("contenteditable"));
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
  await call("export", cmd, title(current()), html);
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
async function command(cmd: string, args: string[] = []) {
  if (isAsking() && !["files", "folder", "update-ready"].includes(cmd)) return;
  const d = current();
  if (settings) {
    if (cmd === "Close Document") return backToEditor();
    if (["files", "folder", "Open File…", "Open Folder…", "New"].includes(cmd))
      backToEditor();
    else if (
      tasks[cmd] ||
      [
        "Find",
        "Print",
        "Export PDF",
        "Export HTML",
        "Toggle Markdown",
        "Sidebar",
        "Discard Changes",
        "Show Hidden Files",
      ].includes(cmd)
    )
      return;
  }
  if (tasks[cmd]) {
    ctl?.insert(tasks[cmd]);
    return;
  }
  switch (cmd) {
    case "files":
      return open(args);
    case "folder":
      return folder(args[0]);
    case "New":
      s.docs.push(fresh());
      select(s.docs.at(-1)!);
      s.hidden = false;
      full(false);
      break;
    case "Open File…":
      return open(await call("pick", "files"));
    case "Open Folder…":
      return folder((await call("pick", "folder"))[0]);
    case "Close Folder":
      s.root = "";
      s.hide = [];
      resetSearch();
      void refresh();
      break;
    case "Show Hidden Files":
      s.hide = [];
      break;
    case "Close Document":
      await closeDoc(d);
      return;
    case "Discard Changes":
      return discard(d);
    case "Save":
    case "Save As…":
      return save(cmd !== "Save");
    case "Find":
      return find();
    case "Toggle Markdown":
      d.raw = !d.raw;
      break;
    case "Sidebar":
      if (!s.root && s.docs.length < 2) return command("Open Folder…");
      if (s.full) reveal = !reveal;
      else s.hidden = !s.hidden;
      if (!panel() && searching) {
        resetSearch();
        void refresh();
      }
      break;
    case "Full Screen":
      return full(!s.full);
    case "Settings…":
      settings = true;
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
    case "Check for Updates":
      return call("update");
    case "About Markus":
      return call("about");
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
      if (settings) {
        backToEditor();
      } else if (searching) {
        resetSearch();
        void refresh();
      } else if (s.full) full(false);
      return;
    }
    const zoomKeys: Record<string, string> = {
      "+": "Zoom In",
      "=": "Zoom In",
      "-": "Zoom Out",
      "0": "Reset Zoom",
    };
    const mod = api.mac ? e.metaKey : e.ctrlKey;
    if (mod && zoomKeys[e.key]) {
      e.preventDefault();
      e.stopPropagation();
      void command(zoomKeys[e.key]);
      return;
    }
    if (settings) return;
    const map: Record<string, string> = {
      n: "New",
      o: "Open File…",
      O: "Open Folder…",
      s: "Save",
      S: "Save As…",
      w: "Close Document",
      f: "Find",
      "/": "Toggle Markdown",
      ",": "Settings…",
      B: "Sidebar",
      p: "Print",
      q: "Quit",
    };
    const cmd =
      e.key === "F11"
        ? "Full Screen"
        : (api.mac ? e.metaKey : e.ctrlKey)
          ? map[e.key]
          : undefined;
    if (cmd) {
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
    const px =
      e.deltaMode === 1
        ? e.deltaY * 40
        : e.deltaMode === 2
          ? e.deltaY * 800
          : e.deltaY;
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
    const img = Array.from(e.clipboardData?.files || []).find((f) =>
      f.type.startsWith("image/"),
    );
    if (!img || settings || !ctl) return;
    e.preventDefault();
    e.stopPropagation();
    const d = current();
    if (!d.path && !(await save())) return;
    const bmp = await createImageBitmap(img),
      canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!)),
    );
    const p = await call("image", d.path, await blob.arrayBuffer());
    if (d === current()) ctl?.insert("![Image](" + p + ")");
  },
  true,
);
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
        doc.path ? call("base", doc.path) : "",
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
          if (s.root) {
            clearTimeout(scanTimer);
            scanTimer = window.setTimeout(refresh, 900);
          }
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
function mark(text: string) {
  if (!q) return text;
  const parts = text.split(
    new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"),
  );
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}
function App() {
  const d = current(),
    side = panel();
  document.documentElement.dataset.theme = s.theme;
  const activeTheme = themes.find((t) => t.id === s.theme);
  const files = s.docs
    .map((doc) => ({
      ...row(
        doc.path || title(doc),
        doc.path
          ? doc.path.split(/[\\/]/).at(-2) || ""
          : doc.notes
            ? "Release notes"
            : "Draft",
        doc.time,
        doc.text,
        q,
      ),
      doc,
    }))
    .filter((r) => (!q || r.hits) && !rows.some((x) => x.path === r.doc.path));
  const shown = rows.filter((r) => !s.hide.includes(r.path));
  const all: (Row & { doc?: Doc })[] = [...files, ...shown].sort(
    (a, b) => b.time - a.time,
  );
  const bar = searching && (
    <div className="bar">
      <Search size={17} />
      <input
        autoFocus
        id="find"
        aria-label="Search"
        placeholder={side ? "Search names and contents" : "Find in document"}
        value={input}
        onChange={(e) => {
          input = e.target.value;
          draw();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit(e.shiftKey ? -1 : 1);
        }}
      />
      {!side && <small>{match}</small>}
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
          void refresh();
        }}
      >
        <X />
      </button>
    </div>
  );
  const icon = (cmd: string, content: React.ReactNode) => (
    <button aria-label={cmd} title={cmd} onClick={() => command(cmd)}>
      {content}
    </button>
  );
  const updateButton = update && (
    <button
      className="update"
      aria-label="Update"
      title="Restart Markus to install the update"
      disabled={installing}
      onClick={installUpdate}
    >
      {installing ? "Updating…" : "Update"}
    </button>
  );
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
              <ArrowLeft /> Back to editor
            </button>
            <i />
            <img src="./mark.svg" alt="" />
            <strong>Markus</strong>
            <span className="filename" />
            {updateButton}
          </>
        ) : (
          <>
            <button title="Menu" onClick={() => call("menu")}>
              <Menu />
            </button>
            {icon("Sidebar", <PanelLeft />)}
            <img src="./mark.svg" alt="" />
            <strong>Markus</strong>
            <span className="filename" title={d.path}>
              {dirty(d) && <b title="Unsaved changes">● </b>}
              {title(d)}
            </span>
            {updateButton}
            {dirty(d) && icon("Save", <Save />)}
            {(dirty(d) || d.conflict) && icon("Discard Changes", <Undo2 />)}
            {icon("Toggle Markdown",d.raw ? <BookOpen /> : <CodeXml />)}
            {icon("Full Screen", s.full ? <Minimize2 /> : <Maximize2 />)}
            {icon("Settings…", <Settings />)}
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
            <button
              className="exit"
              title="Close window"
              onClick={() => call("quit")}
            >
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
        {side && (
          <aside>
            {bar}
            {q && (
              <small className="summary">
                {all.reduce((n, r) => n + r.hits, 0)} matches across{" "}
                {all.length} files
              </small>
            )}
            <div className="list">
              {all.map((r) => {
                const doc = r.doc || s.docs.find((x) => x.path === r.path);
                const unsaved = !!doc && dirty(doc);
                const name = doc ? title(doc) : nameOf(r.path);
                return (
                  <div
                    key={doc?.id || r.path}
                    className={"item" + (unsaved ? " unsaved" : "")}
                  >
                  <button
                    className={"file " + (doc === d ? "selected" : "")}
                    title={r.path}
                    onClick={() => (doc ? select(doc) : open([r.path], true))}
                    onKeyDown={(e) => {
                      if (e.key === "Delete") {
                        e.preventDefault();
                        void remove(r.path, doc);
                      }
                    }}
                  >
                    <small>
                      <span>{r.folder}</span>
                      <time>
                        {new Date(r.time).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                      </time>
                    </small>
                    <strong>
                      <span>
                        {doc && dirty(doc) && "● "}
                        {mark(doc ? title(doc) : nameOf(r.path))}
                      </span>
                      {!!q && <b>{r.hits}</b>}
                    </strong>
                    <div>{mark(r.preview) || "Empty document"}</div>
                  </button>
                  {unsaved && (
                    <button
                      className="discard"
                      title={
                        doc.path
                          ? "Discard changes to " + title(doc)
                          : "Discard " + title(doc)
                      }
                      aria-label={
                        doc.path
                          ? "Discard changes to " + title(doc)
                          : "Discard " + title(doc)
                      }
                      onClick={() => void discard(doc)}
                    >
                      <Undo2 />
                    </button>
                  )}
                  {unsaved && (
                    <button
                      className="save"
                      title={"Save " + title(doc)}
                      aria-label={"Save " + title(doc)}
                      onClick={() => void saveDoc(doc)}
                    >
                      <Save />
                    </button>
                  )}
                  <button
                    className="remove"
                    title={"Remove " + name + " from sidebar"}
                    aria-label={"Remove " + name + " from sidebar"}
                    onClick={() => void remove(r.path, doc)}
                  >
                    <X />
                  </button>
                  </div>
                );
              })}
            </div>
          </aside>
        )}
        <main>
          {!side && bar}
          {d.conflict && (
            <div className="notice">
              File changed or removed on disk. Your copy is preserved.
              <button onClick={() => save(true)}>Save As…</button>
              <button onClick={() => void discard(d)}>Reload from disk</button>
            </div>
          )}
          <article>
            <Editor key={[d.id, d.path, d.raw, version].join("|")} doc={d} />
          </article>
          {!dirty(d) && !d.path && !d.text && (
            <footer>
              {icon("Open File…", "Open file")}
              {icon(
                "Open Folder…",
                <>
                  <FolderOpen />
                  Open folder
                </>,
              )}
              {icon(
                "New",
                <>
                  <FilePlus2 />
                  New
                </>,
              )}
            </footer>
          )}
        </main>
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
      <ConfirmDialog restore={() => ctl?.focus()} />
    </div>
  );
}
async function showNotes(launched: boolean) {
  const n = await call("notes").catch(() => null);
  if (!n || !n.text) return;
  const d: Doc = { ...fresh(), text: n.text, base: n.text, notes: n.version };
  if (launched) {
    s.docs.push(d);
    changed();
  } else {
    add(d);
  }
}
async function start() {
  const data = await call("start");
  s = { ...empty, ...data.s };
  if (!Array.isArray(s.hide)) s.hide = [];
  s.zoom = clampZoom(s.zoom);
  void call("zoom", s.zoom);
  themes = data.themes ?? [];
  update = !!data.update;
  if (s.theme.startsWith("zip-") && !themes.some((t) => t.id === s.theme))
    s.theme = "Midnight";
  if (!s.docs.length) s.docs.push(fresh());
  if (!current()) s.active = s.docs[0].id;
  ready = true;
  api.listen(command);
  draw();
  const launched = data.files.length > 0;
  if (launched) s.full = false; // never resume full screen on a file launch
  if (data.folder) await folder(data.folder);
  else {
    if (s.full) full(true);
    if (s.root) void refresh();
  }
  if (launched) {
    await open(data.files);
    if (data.files.length === 1 && !data.folder) {
      s.hidden = true;
      reveal = false;
    } else s.hidden = false;
    changed();
  }
  void showNotes(launched);
  setInterval(checkDisk, 2500);
  window.onfocus = () => {
    void checkDisk();
    void refresh();
  };
}
start().catch((e) => {
  if (ready) fail(e);
  else document.body.textContent = "Could not restore session. " + String(e);
});
