import { createRoot } from "react-dom/client";
import { Fragment, useLayoutEffect, useRef } from "react";
import { confirm, ConfirmDialog, isAsking } from "./confirm";
import {
  Menu,
  ArrowLeft,
  PanelLeft,
  PanelRight,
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
  Sparkles,
  Send,
  Check,
  Copy,
  Play,
  SquarePen,
  MessagesSquare,
  Archive,
  ArchiveRestore,
  Trash2,
  Flag,
  GitCommitHorizontal,
  Paperclip,
  Image as ImageIcon,
} from "lucide-react";
import {
  dirty,
  fresh,
  nameOf,
  empty,
  clampZoom,
  zoomScale,
  clampAssistantWidth,
  ASSISTANT_DEFAULT,
  reconcile,
  markdownFile,
  codeLanguage,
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
import { tasks, typingElsewhere, type Controller, type Mark } from "./editor";
import { blank, record, stateAfter, checkpoint, addVersion, filesOf, normalize, statusOf as fileStatus, type History, type NewVersion, type Version, type VersionReview, type VersionTests } from "./history";
import { sideBySide, tally, testTable, headline, type Cell } from "./versions";
import { diffLines, counts, hunks } from "./diff";
import { cost, money, type Profile } from "./profiles";
import {
  review as reviewText,
  applyComment,
  checkedFix,
  writeFix,
  isSkillFile,
  CHECKS,
  AREAS,
  RUBRIC,
  overall,
  commentStatus,
  stack,
  SEVERITY,
  STATUS,
  type Review,
  type Comment,
  type CommentState,
  type CommentStatus,
} from "./review";
import { estimate, sections, skillParts, perRun } from "./tokens";
import { addEntry, changeOf, chart, entryOf, sameSetup, hashText, HISTORY_FILES, type HistoryEntry } from "./scores";
import {
  afterReview,
  limitHit,
  parseLimits,
  progressLine,
  stopMessage,
  storedFields,
  EMPTY as EMPTY_LIMITS,
  type Fields,
  type Limits,
  type StopReason,
} from "./optimize";
import { questionsPrompt, parseQuestions, buildPrompt, parseBuilt, type Question } from "./interview";
import {
  isFolderSuite,
  suiteRel,
  parseFolder,
  explainFolderFile,
  convertYaml,
  folderTemplate,
  folderAppendCase,
  folderReplaceCase,
  folderRemoveCase,
  folderRemoveTrigger,
  folderSetConfigs,
  folderSetBaseline,
  folderMergeDraft,
  drskilzOnly,
  caseDirOf,
  joinFront,
  SIDE,
  type SuiteFiles,
  type Changes,
  type CaseEdit,
} from "./folder";
import {
  parseSuite,
  setConfigs,
  appendCase,
  grade,
  gradeGraders,
  llmCriteria,
  meanDelta,
  judgePrompt,
  parseJudge,
  runResult,
  summarize,
  triggerPrompt,
  picked as pickedSkill,
  frontmatter,
  mergeDraft,
  TEMPLATE,
  DRAFT,
  toolCalls,
  toolNames,
  toolNotes,
  shortInput,
  explainSuite,
  needsTools,
  replaceCase,
  removeCase,
  removeTrigger,
  caseYaml,
  caseContext,
  passRate,
  insertAfter,
  diagnosePrompt,
  parseDiagnosis,
  advisePrompt,
  parseAdvice,
  checkCasesPrompt,
  parseCheck,
  EARLY_FAILS,
  type Advice,
  type Case,
  type CaseResult,
  type Failure,
  type Suggested,
  type Diagnosis,
  type Retire,
  type Explained,
  type Note,
  type Config,
  type ConfigResult,
  type RunResult,
  type Suite,
  type ToolCall,
  laneLimit,
  runLanes,
} from "./evals";
import {
  systemPrompt,
  messagesFor,
  segments,
  parseSuggestions,
  applySuggestion,
  SUGGEST,
  type Context,
  type Suggestion,
} from "./assistant";
import {
  openChat,
  addEntry as addChatEntry,
  listChats,
  setArchived,
  reopen,
  removeChat,
  toStored,
  parseStore,
  whenText,
  countText,
  type ChatEntry,
  type ChatSession,
  type ChatStore,
} from "./chats";
import { SettingsPage, CATALOG_EVENT } from "./settings";
import "./style.css";
import { copyText, onCopyFail, COPIED_MS } from "./copy";
import type { RunEvent, RunUsage } from "./runlog";
import { attachmentProblem, attachmentMime, toBase64, fmtSize, middle, isImage, MAX_ATTACHMENTS, type Attachment } from "./attachments";
declare global {
  interface Window {
    drskilz: {
      mac: boolean;
      call: (key: string, ...args: unknown[]) => Promise<any>;
      persist: (s: Session) => string;
      listen: (f: (cmd: string, args?: string[]) => void) => void;
      /** Live log events for Run page runs, by run id (#56). */
      progress?: (f: (id: string, ev: RunEvent) => void) => void;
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
const histories = new Map<string, History>();
const histTimers = new Map<string, number>();
let currentFiles: Record<string, string> | null = null,
  currentRoot = "",
  cpLabel = "";
/** History mode, per workspace: the two versions compared ("now" is the files as they are), and what the sidebar shows. */
type Compare = { a: string; b: string; tab: "timeline" | "files"; rel: string; changedOnly: boolean };
const compares = new Map<string, Compare>();
const NOW = "now";
/** The sidebar's list outside History mode. */
let sideTab: "files" | "timeline" = "files";
type Card = Suggestion & { state?: "applied" | "rejected" | "missing"; docId: string };
// `catalog` is every model the providers offer, merged with the profiles; `profiles` is the
// profiled rows of it (with the catalog's merged prices), for the pickers and cost tables.
let catalog: Profile[] = [],
  profiles: Profile[] = [],
  ready_providers: string[] = [],
  // API providers turned off in Settings with no subscription that's on (and set up) to run their models.
  off_providers: string[] = [];
function takeModels(rows: Profile[] | undefined) {
  if (!Array.isArray(rows) || !rows.length) return;
  catalog = rows;
  // In profile order (provider, then name), whatever order the providers listed them in.
  profiles = rows.filter((m) => m.profiled !== false).sort((a, b) => a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name));
}
// The assistant's chats per scope (workspace id, or APP_CHAT), and the open chat's suggestion cards.
const chats = new Map<string, ChatStore>();
const cards = new Map<string, Card[]>();
// The Chats popover: whether it's open, for which scope, and whether it lists archived chats.
let chatsOpen = false,
  chatsScope = "",
  showArchived = false;
let asking = false,
  question = "",
  assistantEdit = 0;
const reviews = new Map<string, { review: Review; meta: string; text: string; target: string; model: string; states: CommentState[] }>();
// Review comments in the editor: shown or hidden app-wide, the active one, and whether its popover is open.
let showComments = true,
  active: { doc: string; i: number } | null = null,
  popover: "" | "active" | "unshown" = "",
  narrow = false,
  anchored: Set<string> | null = null,
  restoreScroll: number | undefined;
// Test notes beside the evals file: shown or hidden app-wide, the active one, which popover is open, and the last notes derived.
let notesOn = true,
  activeNote: string | null = null,
  notePop: "" | "note" | "head" = "",
  anchoredNotes: Set<string> | null = null,
  noteCache: { doc: string; key: string; ex: Explained } | null = null;
const testResults = new Map<string, { at: number; results: ConfigResult[]; written?: number }>();
const suiteCache = new Map<string, string>();
// Text being written, so quick successive changes build on each other.
const suitePending = new Map<string, string>();
const scriptsOk = new Set<string>();
// The Run page: its form and last result per workspace, the skills allowed live tools this
// session, and which provider each model routes to (Claude Code, Codex... can't run our tools).
type RunOutcome = {
  mode: "live" | "mocked";
  model: string;
  effort?: string;
  via: string;
  text: string;
  ms: number;
  usage: { input: number; output: number };
  cost: number | null;
  tools: ToolCall[];
  warnings: string[];
  input: string;
  /** The names of the files attached to the run. */
  attachments?: string[];
};
type RunState = {
  input: string;
  model: string;
  effort: string;
  mode: "live" | "mocked";
  from: string;
  busy: boolean;
  error: string;
  result?: RunOutcome;
  /** The run in flight (#56): its id (for Stop and the log events), and the model it runs on. */
  runId?: string;
  running?: { model: string };
  /** The live log of the latest run, its last 500 events. */
  log: RunEvent[];
  /** Running token totals from the log's usage events; undefined until the first one. */
  usage?: RunUsage;
  startedAt: number;
  /** Set when the user stopped the latest run, with how long it had run. */
  stopped?: { ms: number };
  /** Files and images attached to the request, kept until removed (not saved with the session). */
  attachments: (Attachment & { size: number })[];
  /** Why files weren't attached, one line each. */
  attachWarn: string[];
  dragging?: boolean;
};
const runState = new Map<string, RunState>();
const liveOk = new Set<string>();
const routes = new Map<string, string>();
let testing: {
    done: number;
    total: number;
    stop: boolean;
    /** What's running, for the live panel, and whether other rows keep older results. */
    label: string;
    partial: boolean;
    /** Runs left and cells started, by "row|setup index". */
    pending: Map<string, number>;
    started: Set<string>;
    /** Waiting for the user's choice about a case that looks like a bad test; runs skipped after that choice. */
    paused: boolean;
    skipped: number;
  } | null = null,
  testError = "",
  drafting = false;
let describe = "",
  interview: {
    kind: "skill" | "prompt";
    questions: Question[];
    answers: string[];
    target: string;
    busy: "" | "asking" | "building";
    error: string;
  } | null = null;
const exact = new Map<string, { tokens: number; model: string; text: string }>();
let typicalIn = 500,
  typicalOut = 400,
  counting = false;
let reviewing = false,
  reviewError = "",
  /** Whether the score history lists every review instead of the newest 10. */
  historyAll = false;
const MODEL_ORDER = ["anthropic", "openai", "ollama"];
const apiOf = (p: string) => (p === "claude-code" ? "anthropic" : p === "codex" ? "openai" : p);
/** A model by id: a profiled row first, then by provider (anthropic, openai, ollama). */
const profileOf = (id?: string) => {
  const hits = catalog.filter((p) => p.id === id);
  return hits.find((p) => p.profiled !== false) ?? hits.sort((a, b) => MODEL_ORDER.indexOf(apiOf(a.provider)) - MODEL_ORDER.indexOf(apiOf(b.provider)))[0];
};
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
const historyOf = (w: Workspace) => histories.get(w.id) ?? blank();
function storeHistory(w: Workspace, h: History) {
  histories.set(w.id, h);
  clearTimeout(histTimers.get(w.id));
  histTimers.set(
    w.id,
    window.setTimeout(() => {
      const empty = !h.steps.length && !h.versions.length;
      call("history", w.root, empty ? null : h).catch(fail);
    }, 800),
  );
}
// One load per workspace; edits made while it loads are recorded after it, in order.
const historyLoads = new Map<string, Promise<void>>();
function loadHistory(w: Workspace) {
  if (histories.has(w.id)) return Promise.resolve();
  let p = historyLoads.get(w.id);
  if (!p) {
    p = call("history", w.root)
      .catch(() => null)
      .then((h: History | null) => {
        if (!histories.has(w.id)) histories.set(w.id, normalize(h));
        historyLoads.delete(w.id);
      });
    historyLoads.set(w.id, p);
  }
  return p;
}
function track(w: Workspace, d: Doc, before: string | null, after: string | null, label: string, author: "you" | "assistant" = "you") {
  const step = { rel: relOf(w, d), before, after, label, author };
  if (histories.has(w.id)) storeHistory(w, record(historyOf(w), step));
  else void loadHistory(w).then(() => storeHistory(w, record(historyOf(w), step)));
}
const workspaceOf = (d: Doc) => s.workspaces.find((w) => w.docs.includes(d));
function fail(e: unknown) {
  error = String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, "");
  draw();
}
window.onunhandledrejection = (e) => fail(e.reason);
onCopyFail(fail);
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
  void activate(w);
}
// Loads what a workspace needs when it becomes current: its files, its local history and its chats.
async function activate(w: Workspace) {
  await Promise.all([refreshTree(w), loadHistory(w), loadChats(w)]);
  draw();
}
export async function openWorkspace(rootPath: string, kind: Kind) {
  let w = s.workspaces.find((x) => x.root === rootPath);
  if (!w) {
    w = newWorkspace(rootPath, kind);
    s.workspaces.push(w);
  } else w.kind = kind;
  switchTo(w);
  await Promise.all([refreshTree(w), loadHistory(w), loadChats(w)]);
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
  // Its Run page goes too: a run in flight is stopped, and late events find no run to land in.
  stopRun(w);
  runState.delete(w.id);
  changed();
}
async function refreshTree(w = ws()) {
  if (!w) return;
  try {
    trees.set(w.root, await call("tree", w.root));
    w.kind = await call("kind", w.root);
    if (w.kind !== "prompt" && (folderCache.has(w.id) || isFolderSuite(skillRels(w)))) await loadFolderFiles(w);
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
  track(w, d, null, "", "created");
  changed();
}
async function save(d = current(), force = false) {
  if (!d || saving) return false;
  saving = true;
  try {
    const text = d.text;
    const result = await call("save", d, force);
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
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
async function commit() {
  const w = ws();
  if (!w || isAsking()) return;
  await writeResults(w);
  const list = w.docs.filter((d) => dirty(d) || d.created);
  if (!list.length) return;
  const h = historyOf(w);
  const kept = h.steps.length ? plural(h.steps.length, "change") : "";
  const rows = list.map((d) => {
    const c = counts(diffLines(d.created ? "" : d.base, d.text));
    return {
      label: relOf(w, d),
      note: d.removed ? "removed" : d.conflict ? "changed on disk — committing replaces it" : d.created ? "new file" : `+${c.add} −${c.del}`,
      kind: d.conflict ? ("warn" as const) : undefined,
    };
  });
  const choice = await confirm({
    title: `Commit ${plural(list.length, "file")} to ${w.name}?`,
    detail:
      "Writes your changes to the files on disk." +
      (kept ? ` The undo list (${kept}) is cleared; versions stay in History.` : ""),
    list: rows,
    focus: 1,
    buttons: [{ label: "Cancel" }, { label: "Commit", kind: "primary" }],
  });
  if (choice !== 1) return;
  for (const d of list) {
    if (d.removed) {
      try {
        await call("remove", d.path);
      } catch (e) {
        fail(e);
        return;
      }
      w.docs = w.docs.filter((x) => x !== d);
      continue;
    }
    if (!(await save(d, !!d.conflict))) return;
  }
  void refreshTree();
  persist();
  storeHistory(w, { ...historyOf(w), steps: [] });
  await saveVersion(w, { kind: "commit", label: "Committed " + plural(list.length, "file"), metrics: w.metrics });
  draw();
}
async function discard(d = current()) {
  const w = ws();
  if (!w || !d || saving || !(dirty(d) || d.conflict || d.created)) return;
  const name = relOf(w, d).slice(0, 200);
  const choice = await confirm({
    title: d.created ? `Remove the new file ${name}?` : `Discard unsaved changes to ${name}?`,
    detail: "You can get it back from History.",
    buttons: [{ label: "Cancel" }, { label: "Discard", kind: "danger" }],
  });
  if (choice !== 1 || !w.docs.includes(d)) return;
  track(w, d, d.text, d.created ? null : d.base, "discarded");
  if (d.created) return closeDoc(w, d);
  if (d.conflict) {
    const disk = await call("read", d.path).catch(() => null);
    if (!disk) return closeDoc(w, d);
    Object.assign(d, { text: disk.text, base: disk.text, time: disk.time, conflict: false });
  } else Object.assign(d, { text: d.base, conflict: false, removed: false });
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
    detail: "Files go back to what's on disk. You can get your changes back from History.",
    buttons: [{ label: "Cancel" }, { label: "Discard", kind: "danger" }],
  });
  if (choice !== 1) return;
  for (const d of list) {
    track(w, d, d.text, d.created ? null : d.base, "discarded");
    if (d.created) w.docs = w.docs.filter((x) => x !== d);
    else Object.assign(d, { text: d.base, conflict: false, removed: false });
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
  if (codeLanguage(d.path)) return fail("Export works on Markdown files.");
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
  // Exports are always at 100%: the zoom lives on <article>, never on the clone.
  clone.style.removeProperty("--zoom");
  clone.style.removeProperty("zoom");
  if (!clone.getAttribute("style")) clone.removeAttribute("style");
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
  void loadProviders();
  draw();
  requestAnimationFrame(() => {
    // Leave focus alone if the user already moved on to another field, such as the assistant's.
    if (settings || (typingElsewhere() && !document.activeElement?.closest(".settings"))) return;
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
  if (v === "history" || v === "cost") void refreshCurrent();
  if (v === "tests" || v === "run") void refreshSuite(w);
  // Keys and preferences may have changed in Settings since the last visit.
  if (v === "run") routes.clear();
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
    // Zoom still changes the stored level; it shows once the Edit view is back.
    else if (!["Settings…", "Assistant", "Quit", "update-ready", "Zoom In", "Zoom Out", "Reset Zoom"].includes(cmd)) return;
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
    case "History Mode":
      return toggleCompare();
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
    case "Commit…":
      return commit();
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
      if (!s.assistant) closeChats();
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
  // Applied through CSS on the Edit view's <article> (see EditView), not page zoom.
  s.zoom = clampZoom(level);
  changed();
}
window.addEventListener(
  "keydown",
  (e) => {
    if (!ready || isAsking()) return;
    if (e.key === "Escape") {
      // Esc on the Run page stops a busy run (#56).
      const rw = ws();
      if (rw && rw.view === "run" && runState.get(rw.id)?.busy && document.activeElement?.closest(".view.run")) {
        e.preventDefault();
        stopRun(rw);
        return;
      }
      if (chatsOpen) {
        closeChats(true);
        draw();
      } else if (switcher) {
        switcher = false;
        draw();
      } else if (settings) backToEditor();
      else if (naming !== null) {
        naming = null;
        draw();
      } else if (searching) {
        resetSearch();
        draw();
      } else if (active || popover) clearActive();
      else if (activeNote || notePop) clearNote();
      else if (s.full) full(false);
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
      s: "Commit…",
      f: "Find",
      "/": "Toggle Markdown",
      ",": "Settings…",
      B: "Sidebar",
      A: "Assistant",
      H: "History Mode",
      q: "Quit",
    };
    const cmd = e.key === "F11" ? "Full Screen" : mod ? map[e.key] : undefined;
    if (cmd && (!settings || ["Settings…", "Assistant", "Quit", "Switch Skill…"].includes(cmd))) {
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
    // Always swallow it so Chromium never zooms the page; step only over the document.
    e.preventDefault();
    e.stopPropagation();
    if (settings || !(e.target as Element | null)?.closest?.("article")) {
      wheelAcc = 0;
      return;
    }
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
  const lang = codeLanguage(doc.path);
  useLayoutEffect(() => {
    ctl?.configure(s);
  }, [s.lines, s.wrap, s.spell, s.theme]);
  useLayoutEffect(() => {
    let alive = true;
    const host = ref.current!;
    ctl = undefined;
    async function load() {
      const [mod, base] = await Promise.all([
        // Code files never reach Milkdown: their formatted view is the code editor too.
        doc.raw || lang ? import("./raw") : import("./rich"),
        doc.path && !doc.created ? call("base", doc.path) : "",
      ]);
      if (!alive) return;
      const instance = await mod.mount(host, {
        text: doc.text,
        base,
        spell: s.spell,
        lines: s.lines,
        wrap: s.wrap,
        language: lang?.id,
        formatted: !doc.raw && !!lang,
        link: (url) => call("link", url),
        raw: () => command("Toggle Markdown"),
        change: (text) => {
          if (!alive || text === doc.text) return;
          const before = doc.text;
          doc.text = text;
          const w = workspaceOf(doc);
          if (w) track(w, doc, before, text, "edited", Date.now() < assistantEdit ? "assistant" : "you");
          scheduleMarks();
          changed(true);
        },
        pick: (id) => alive && pickComment(doc, Number(id.slice(1))),
        moved: () => alive && moved(),
      });
      if (!alive) {
        instance.destroy();
        return;
      }
      ctl = instance;
      instance.configure(s);
      applyMarks();
      const top = restoreScroll;
      restoreScroll = undefined;
      if (top !== undefined) instance.scroll(top);
      if (searching) {
        document.getElementById("find")?.focus();
        highlight();
      }
      await instance.ready();
      if (!alive) return;
      applyMarks();
      // Late content (diagrams, formulas) may have changed the height since.
      if (top !== undefined) instance.scroll(top);
      if (q) highlight();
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
      anchored = null;
      anchoredNotes = null;
    };
  }, []);
  return <div id={doc.raw || lang ? "source" : "write"} className={!doc.raw && lang ? "formatted" : undefined} ref={ref} />;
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
  ["run", "Run", Play],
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
  const removed = new Set(w.docs.filter((d) => d.removed).map((d) => relOf(w, d)));
  const entries = (trees.get(w.root) ?? []).filter((e) => !removed.has(e.rel));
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
            {v === "review" && optimizing && (
              <b className="dot optimizing" title="Optimize is running">
                ●
              </b>
            )}
          </button>
        ))}
      </nav>
      <div role="tablist" aria-label="Sidebar list" className="side-tabs">
        <button role="tab" aria-selected={sideTab === "files"} onClick={() => ((sideTab = "files"), draw())}>
          Files
        </button>
        <button role="tab" aria-selected={sideTab === "timeline"} onClick={() => ((sideTab = "timeline"), void loadHistory(w).then(draw))}>
          Timeline
        </button>
      </div>
      {sideTab === "files" ? <Files w={w} /> : <TimelineList w={w} />}
      <div className="side-actions">
        <button className="primary" disabled={!n} onClick={() => void commit()}>
          {n ? "Commit " + plural(n, "file") : "Committed"}
        </button>
        <button disabled={!w.docs.some((d) => dirty(d) || d.created || d.conflict)} onClick={() => void discardAll()}>
          Discard
        </button>
      </div>
    </aside>
  );
}
// History ------------------------------------------------------------------
async function snapshotFiles(w: Workspace): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const open = new Map(w.docs.map((d) => [relOf(w, d), d]));
  const rels =
    w.kind === "prompt"
      ? [nameOf(w.root)]
      : (trees.get(w.root) ?? []).filter((e) => !e.dir && e.size < 1_000_000).map((e) => e.rel).slice(0, 300);
  for (const rel of rels) {
    const d = open.get(rel);
    if (d?.removed) continue;
    if (d) out[rel] = d.text;
    else
      await call("read", w.kind === "prompt" ? w.root : join(w.root, rel))
        .then((r: { text: string }) => (out[rel] = r.text))
        .catch(() => {});
  }
  for (const [rel, d] of open) if (d.created) out[rel] = d.text;
  return out;
}
async function refreshCurrent() {
  const w = ws();
  if (!w) return;
  currentFiles = await snapshotFiles(w);
  currentRoot = w.root;
  draw();
}
/** Saves a version of every file as it is now (see addVersion). */
async function saveVersion(w: Workspace, v: Omit<NewVersion, "files">) {
  await loadHistory(w);
  const files = await snapshotFiles(w);
  storeHistory(w, addVersion(historyOf(w), { ...v, files }));
  if (ws() === w) {
    currentFiles = files;
    currentRoot = w.root;
  }
  draw();
}
const evalsRel = (w: Workspace) => (w.kind === "prompt" ? nameOf(w.root) + ".evals.yaml" : "evals/cases.yaml");
const pathOf = (w: Workspace, rel: string) =>
  w.kind === "prompt" ? (rel === evalsRel(w) ? w.root + ".evals.yaml" : w.root) : join(w.root, rel);
async function setFileText(w: Workspace, rel: string, text: string | null, label: string, author: "you" | "assistant" = "you") {
  const path = pathOf(w, rel);
  let d = w.docs.find((x) => x.path === path);
  if (text === null) {
    if (!d) {
      // A file on disk: keep it as a doc marked removed, which a commit moves to the trash.
      const disk = await call("read", path).catch(() => null);
      if (!disk) return;
      d = { ...fresh(), path, text: disk.text, base: disk.text, time: disk.time, raw: !markdownFile(path) };
      w.docs.push(d);
    }
    if (d.removed) return;
    const gone = d;
    track(w, gone, gone.text, null, label, author);
    if (gone.created) w.docs = w.docs.filter((x) => x !== gone);
    else gone.removed = true;
    if (w.active === gone.id) w.active = w.docs.find((x) => x !== gone && !x.removed)?.id ?? "";
    return;
  }
  if (d?.removed) {
    track(w, d, null, text, label, author);
    d.removed = false;
    d.text = text;
    return;
  }
  if (!d) {
    const disk = await call("read", path).catch(() => null);
    d = disk
      ? { ...fresh(), path, text: disk.text, base: disk.text, time: disk.time, raw: !markdownFile(path) }
      : { ...fresh(), path, raw: !markdownFile(path), created: true };
    w.docs.push(d);
  }
  if (d.text === text) return;
  track(w, d, d.created && !d.text ? null : d.text, text, label, author);
  d.text = text;
}
async function makeCheckpoint() {
  const w = ws();
  if (!w) return;
  const files = await snapshotFiles(w);
  storeHistory(w, checkpoint(historyOf(w), cpLabel, files, w.metrics));
  cpLabel = "";
  currentFiles = files;
  currentRoot = w.root;
  draw();
}
async function restoreFiles(w: Workspace, files: Record<string, string | null>, label: string, dropCreated = false) {
  for (const [rel, text] of Object.entries(files)) await setFileText(w, rel, text, label);
  if (dropCreated)
    for (const d of [...w.docs]) if (d.created && !(relOf(w, d) in files)) await setFileText(w, relOf(w, d), null, label);
  version++;
  persist();
  changed();
  void refreshCurrent();
}
async function restoreVersion(w: Workspace, v: Version) {
  const choice = await confirm({
    title: `Restore “${v.label}”?`,
    detail: "Your files go back to this version. Nothing is written to disk until you commit, and you can undo this from History.",
    focus: 1,
    buttons: [{ label: "Cancel" }, { label: "Restore", kind: "primary" }],
  });
  if (choice === 1) await restoreFiles(w, filesOf(historyOf(w), v), "restored " + v.label, true);
}
async function restoreStep(id: string, when: number) {
  const w = ws();
  if (!w) return;
  let files: Record<string, string | null>;
  try {
    files = stateAfter(historyOf(w), id);
  } catch (e) {
    return fail(e);
  }
  await restoreFiles(w, files, "went back to " + timeOf(when));
}
const timeOf = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const whenOf = (t: number) =>
  new Date(t).toDateString() === new Date().toDateString() ? timeOf(t) : dateOf(t) + ", " + timeOf(t);
// History mode ---------------------------------------------------------------
// Compares two versions of the whole skill (files, review scores, test results); "now" is the files as they are.
const KIND_NAME: Record<Version["kind"], string> = { checkpoint: "Checkpoint", commit: "Commit", review: "Review", tests: "Test run" };
const KIND_ICON: Record<Version["kind"], typeof PencilLine> = { checkpoint: Flag, commit: GitCommitHorizontal, review: ClipboardCheck, tests: FlaskConical };
const findVersion = (w: Workspace, id: string) => historyOf(w).versions.find((v) => v.id === id);
/** The files as they are: the last snapshot of the folder with the open docs' text over it. */
function nowFiles(w: Workspace): Record<string, string> {
  const out = currentRoot === w.root && currentFiles ? { ...currentFiles } : {};
  for (const d of w.docs) {
    const rel = relOf(w, d);
    if (d.removed) delete out[rel];
    else out[rel] = d.text;
  }
  return out;
}
let refreshing = false;
function ensureNow(w: Workspace) {
  if ((currentRoot === w.root && currentFiles) || refreshing || ws() !== w) return;
  refreshing = true;
  void refreshCurrent().finally(() => (refreshing = false));
}
function filesAt(w: Workspace, id: string): Record<string, string> {
  if (id === NOW) return nowFiles(w);
  const v = findVersion(w, id);
  return v ? filesOf(historyOf(w), v) : {};
}
const labelAt = (w: Workspace, id: string) => (id === NOW ? "Now" : findVersion(w, id)?.label ?? "Removed version");
/** Where a version sits in time, for ordering A and B; now is last. */
const orderAt = (w: Workspace, id: string) => (id === NOW ? Infinity : findVersion(w, id)?.time ?? 0);
const sameText = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);
/** A file's review scores at a version: the ones saved with it, or a score-history entry for the same text. */
function reviewAt(w: Workspace, id: string, rel: string): VersionReview | undefined {
  const saved = id === NOW ? undefined : findVersion(w, id)?.reviews?.[rel];
  if (saved) return saved;
  const text = filesAt(w, id)[rel];
  const list = scoreHistory()[w.root + "|" + rel];
  if (text === undefined || !Array.isArray(list)) return undefined;
  const h = hashText(text);
  const e = list.filter((x) => x.text === h).sort((x, y) => y.at - x.at)[0];
  return e && { overall: e.overall, scores: e.scores, target: e.target, model: e.model, comments: -1 };
}
/** Test results at a version; for now, this session's run, or the latest version's when the files haven't changed since. */
function testsAt(w: Workspace, id: string): VersionTests | undefined {
  if (id !== NOW) return findVersion(w, id)?.tests;
  const t = testResults.get(w.id);
  const suite = suiteOf(w).suite;
  if (t && suite) return tally(keptResults(t.results, suite), setupName, suite.runs, false, t.at);
  const last = historyOf(w).versions.at(-1);
  return last?.tests && sameText(filesOf(historyOf(w), last), nowFiles(w)) ? last.tests : undefined;
}
function enterCompare(w: Workspace, a?: string, b = NOW) {
  const h = historyOf(w);
  const commit = [...h.versions].reverse().find((v) => v.kind === "commit");
  const first = a ?? commit?.id ?? h.versions.at(-1)?.id ?? NOW;
  compares.set(w.id, { a: first, b, tab: "timeline", rel: "", changedOnly: false });
  if (w.view === "history" || w.view === "run" || w.view === "cost") w.view = "edit";
  void refreshCurrent();
  draw();
}
function exitCompare(w: Workspace) {
  compares.delete(w.id);
  draw();
}
function toggleCompare() {
  const w = ws();
  if (!w) return;
  if (compares.has(w.id)) exitCompare(w);
  else void loadHistory(w).then(() => enterCompare(w));
}
function setMarker(w: Workspace, which: "a" | "b", id: string) {
  const c = compares.get(w.id);
  if (!c) return;
  c[which] = id;
  draw();
}
function swapMarkers(w: Workspace) {
  const c = compares.get(w.id);
  if (!c) return;
  [c.a, c.b] = [c.b, c.a];
  draw();
}
const fmtScore = (n: number | null | undefined) => (n == null ? "—" : n.toFixed(1));
const fmtPct = (n: number | null | undefined) => (n == null ? "—" : Math.round(n * 100) + "%");
/** The R and T chips: the main file's review score and the test pass rate at a version. */
function VersionChips({ w, id }: { w: Workspace; id: string }) {
  const rel = mainRel(w);
  const r = reviewAt(w, id, rel);
  const t = headline(testsAt(w, id), w.target);
  if (!r && !t) return null;
  return (
    <span className="chips">
      {r && (
        <span className="chip review" title={`Review score of ${rel}`}>
          R {fmtScore(r.overall)}
        </span>
      )}
      {t && (
        <span className="chip tests" title={`Test pass rate on ${t.label}`}>
          T {fmtPct(t.pass)}
        </span>
      )}
    </span>
  );
}
/** The Timeline tab outside History mode: each version offers Compare with now. */
function TimelineList({ w }: { w: Workspace }) {
  if (!histories.has(w.id)) void loadHistory(w).then(draw);
  const list = [...historyOf(w).versions].reverse();
  if (!list.length)
    return <p className="timeline-empty">No versions yet. Saving a checkpoint, committing, reviewing or running tests saves one.</p>;
  return (
    <ul className="timeline">
      {list.map((v) => {
        const Icon = KIND_ICON[v.kind];
        return (
          <li key={v.id} className={"version " + v.kind}>
            <Icon size={14} aria-hidden="true" />
            <div>
              <strong>{v.label}</strong>
              <small>
                {whenOf(v.time)} · {KIND_NAME[v.kind]}
              </small>
              <VersionChips w={w} id={v.id} />
              <button className="compare-now" onClick={() => enterCompare(w, v.id)}>
                <ArrowLeftRight size={13} />
                Compare with now
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
function Marker({ which }: { which: "A" | "B" }) {
  return <span className={"marker " + which.toLowerCase()}>{which}</span>;
}
/** The sidebar in History mode. */
function CompareSide({ w, c }: { w: Workspace; c: Compare }) {
  const h = historyOf(w);
  const ids = [NOW, ...[...h.versions].reverse().map((v) => v.id)];
  const lo = Math.min(ids.indexOf(c.a), ids.indexOf(c.b)),
    hi = Math.max(ids.indexOf(c.a), ids.indexOf(c.b));
  const fa = filesAt(w, c.a),
    fb = filesAt(w, c.b);
  const changed = [...new Set([...Object.keys(fa), ...Object.keys(fb)])].filter((r) => fileStatus(fa, fb, r)).length;
  return (
    <aside className="skill-side hm-side">
      <button className="skill-switch compact" onClick={openSwitcher} aria-haspopup="dialog" title="Switch skill or prompt (Ctrl+P)">
        <span>
          <small>{kindLabel(w.kind)}</small>
          <strong>{w.name}</strong>
        </span>
        <kbd>{api.mac ? "⌘P" : "Ctrl+P"}</kbd>
      </button>
      <nav aria-label="Skill views" className="icon-nav">
        {NAV.map(([v, label, Icon]) => (
          <button key={v} className={w.view === v ? "selected" : ""} aria-current={w.view === v} aria-label={label} title={label} onClick={() => setView(v)}>
            <Icon size={16} />
          </button>
        ))}
      </nav>
      <div className="hm-head">
        <strong>History</strong>
        <button onClick={() => swapMarkers(w)} title="Swap A and B">
          <ArrowLeftRight size={13} />
          Swap
        </button>
        <button onClick={() => exitCompare(w)} title={`Leave History mode (${api.mac ? "⌘⇧H" : "Ctrl+Shift+H"})`}>
          <X size={13} />
          Exit
        </button>
      </div>
      <div className="ab-card" aria-label="Compared versions">
        {(["a", "b"] as const).map((k) => {
          const v = c[k] === NOW ? undefined : findVersion(w, c[k]);
          return (
            <div key={k}>
              <Marker which={k === "a" ? "A" : "B"} />
              <span>{labelAt(w, c[k])}</span>
              <small>{v ? whenOf(v.time) : pending(w) ? plural(pending(w), "uncommitted file") : "matches disk"}</small>
            </div>
          );
        })}
      </div>
      <div role="tablist" aria-label="Sidebar list" className="side-tabs">
        <button role="tab" aria-selected={c.tab === "timeline"} onClick={() => ((c.tab = "timeline"), draw())}>
          Timeline
        </button>
        <button role="tab" aria-selected={c.tab === "files"} onClick={() => ((c.tab = "files"), draw())}>
          Files {changed > 0 && <span className="changed-count">· {changed} changed</span>}
        </button>
      </div>
      {c.tab === "timeline" ? (
        <ol className="timeline hm-timeline">
          {ids.map((id, i) => {
            const v = id === NOW ? undefined : findVersion(w, id);
            const Icon = v ? KIND_ICON[v.kind] : PencilLine;
            const mark = id === c.a ? "A" : id === c.b ? "B" : null;
            return (
              <li key={id} className={(i >= lo && i <= hi ? "in-range" : "") + (mark ? " marked" : "")}>
                <span className="rail">{mark ? <Marker which={mark} /> : <Icon size={13} aria-hidden="true" />}</span>
                <div>
                  <strong>{labelAt(w, id)}</strong>
                  <small>{v ? `${whenOf(v.time)} · ${KIND_NAME[v.kind]}` : pending(w) ? plural(pending(w), "uncommitted file") : "Matches disk"}</small>
                  <VersionChips w={w} id={id} />
                </div>
                <span className="set-marks">
                  <button aria-pressed={c.a === id} aria-label={`Set A to ${labelAt(w, id)}`} title="Set A here" onClick={() => setMarker(w, "a", id)}>
                    A
                  </button>
                  <button aria-pressed={c.b === id} aria-label={`Set B to ${labelAt(w, id)}`} title="Set B here" onClick={() => setMarker(w, "b", id)}>
                    B
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <CompareFiles w={w} c={c} fa={fa} fb={fb} />
      )}
      <div className="side-actions">
        {(() => {
          const v = c.a === NOW ? undefined : findVersion(w, c.a);
          return (
            <button disabled={!v} onClick={() => v && void restoreVersion(w, v)}>
              Restore A
            </button>
          );
        })()}
        <button onClick={() => void makeCheckpoint()}>Checkpoint now</button>
      </div>
    </aside>
  );
}
function lineCounts(a: string | undefined, b: string | undefined) {
  return counts(diffLines(a ?? "", b ?? ""));
}
/** The Files tab in History mode: the tree of both versions' files, each marked with how it changed from A to B. */
function CompareFiles({ w, c, fa, fb }: { w: Workspace; c: Compare; fa: Record<string, string>; fb: Record<string, string> }) {
  const rels = [...new Set([...Object.keys(fa), ...Object.keys(fb)])];
  const shown = c.changedOnly ? rels.filter((r) => fileStatus(fa, fb, r)) : rels;
  const tree = buildTree(shown.map((rel) => ({ rel, dir: false, size: 0 })));
  const pick = (rel: string) => {
    c.rel = rel;
    if (w.view !== "edit") setView("edit");
    else draw();
  };
  const Node = ({ t, depth }: { t: Tree; depth: number }): React.ReactElement => {
    if (t.dir)
      return (
        <li>
          <div className="node dir" style={{ paddingLeft: 8 + depth * 14 }}>
            {t.name}/
          </div>
          <ul>
            {t.children.map((x) => (
              <Node key={x.rel} t={x} depth={depth + 1} />
            ))}
          </ul>
        </li>
      );
    const st = fileStatus(fa, fb, t.rel);
    const n = st ? lineCounts(fa[t.rel], fb[t.rel]) : null;
    return (
      <li>
        <button
          className={"node leaf st-" + (st || "same") + (c.rel === t.rel && w.view === "edit" ? " selected" : "")}
          style={{ paddingLeft: 22 + depth * 14 }}
          title={t.rel}
          onClick={() => pick(t.rel)}
        >
          <span className="name">{t.name}</span>
          {n && (
            <small>
              {n.add > 0 && <span className="good">+{n.add}</span>} {n.del > 0 && <span className="bad">−{n.del}</span>}
            </small>
          )}
          <b className="st" title={st === "M" ? "Changed from A to B" : st === "A" ? "Added after A" : st === "D" ? "Not in B" : "The same in A and B"}>
            {st}
          </b>
        </button>
      </li>
    );
  };
  return (
    <div className="files hm-files">
      <div className="files-head">
        <small>Files · A → B</small>
        <label className="changed-only">
          <input type="checkbox" checked={c.changedOnly} onChange={(e) => ((c.changedOnly = e.target.checked), draw())} /> Changed only
        </label>
      </div>
      <ul className="tree">
        {tree.map((t) => (
          <Node key={t.rel} t={t} depth={0} />
        ))}
        {!tree.length && <li className="empty">{c.changedOnly ? "No files changed." : "No files."}</li>}
      </ul>
    </div>
  );
}
/** A and B at the top of each page in History mode. */
function CompareHead({ w, c, note }: { w: Workspace; c: Compare; note: string }) {
  return (
    <div className="hm-bar">
      <span className="pill a">
        <Marker which="A" />
        {labelAt(w, c.a)}
      </span>
      <span className="arrow">→</span>
      <span className="pill b">
        <Marker which="B" />
        {labelAt(w, c.b)}
      </span>
      <small>{note}</small>
    </div>
  );
}
function CompareEdit({ w, c }: { w: Workspace; c: Compare }) {
  ensureNow(w);
  const fa = filesAt(w, c.a),
    fb = filesAt(w, c.b);
  const rels = [...new Set([...Object.keys(fa), ...Object.keys(fb)])].sort();
  const changed = rels.filter((r) => fileStatus(fa, fb, r));
  const total = changed.reduce(
    (t, r) => {
      const n = lineCounts(fa[r], fb[r]);
      return { add: t.add + n.add, del: t.del + n.del };
    },
    { add: 0, del: 0 },
  );
  const rel = c.rel && rels.includes(c.rel) ? c.rel : changed[0] ?? (rels.includes(mainRel(w)) ? mainRel(w) : rels[0]);
  const rows = rel ? sideBySide(diffLines(fa[rel] ?? "", fb[rel] ?? "")) : [];
  const n = rel ? lineCounts(fa[rel], fb[rel]) : { add: 0, del: 0 };
  let ln = 0,
    rn = 0;
  const editable = c.b === NOW && rel && rel in fb;
  return (
    <main className="hm-view hm-edit" data-screen>
      <CompareHead w={w} c={c} note={changed.length ? `${plural(changed.length, "file")} changed · +${total.add} −${total.del}` : "No files changed"} />
      {!rel ? (
        <p className="empty">There are no files to compare.</p>
      ) : (
        <>
          <div className="hm-crumb">
            <FileText size={13} />
            <strong>{rel}</strong>
            {fileStatus(fa, fb, rel) ? (
              <small>
                <span className="good">+{n.add}</span> <span className="bad">−{n.del}</span>
              </small>
            ) : (
              <small>No changes</small>
            )}
            <span className="grow" />
            {editable && (
              <button
                onClick={() => {
                  exitCompare(w);
                  void openFile(w.kind === "prompt" ? w.root : join(w.root, rel)).catch(fail);
                }}
              >
                <PencilLine size={13} />
                Edit this file
              </button>
            )}
          </div>
          <div className="side-diff" role="table" aria-label={`${rel}: A beside B`}>
            <div className="side-head a" role="columnheader">
              A · {labelAt(w, c.a)}
              {!(rel in fa) && " (not in this version)"}
            </div>
            <div className="side-head b" role="columnheader">
              B · {labelAt(w, c.b)}
              {!(rel in fb) && " (not in this version)"}
            </div>
            {rows.map((r, i) => (
              <Fragment key={i}>
                <div className={"line a" + (r.a === null ? " none" : r.changed ? " del" : "")}>
                  <span className="ln">{r.a === null ? "" : ++ln}</span>
                  <span className="tx">{r.a ?? ""}</span>
                </div>
                <div className={"line b" + (r.b === null ? " none" : r.changed ? " add" : "")}>
                  <span className="ln">{r.b === null ? "" : ++rn}</span>
                  <span className="tx">{r.b ?? ""}</span>
                </div>
              </Fragment>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
const Change = ({ a, b, lower, fmt }: { a?: number | null; b?: number | null; lower?: boolean; fmt?: (n: number) => string }) => {
  if (a == null || b == null) return <span className="muted">—</span>;
  const show = fmt ?? ((n: number) => n.toFixed(1));
  // The same when it reads the same at the precision shown.
  if (show(a) === show(b)) return <span className="muted">no change</span>;
  const d = b - a;
  const good = lower ? d < 0 : d > 0;
  return (
    <span className={good ? "good" : "bad"}>
      {d > 0 ? "▲" : "▼"} {show(Math.abs(d))}
    </span>
  );
};
function CompareReview({ w, c }: { w: Workspace; c: Compare }) {
  ensureNow(w);
  const h = historyOf(w);
  const ids = [...h.versions.map((v) => v.id), NOW];
  const reviewed = [...new Set(ids.flatMap((id) => Object.keys(filesAt(w, id)).filter((rel) => reviewAt(w, id, rel))))].sort();
  const rel = c.rel && reviewed.includes(c.rel) ? c.rel : reviewed.includes(mainRel(w)) ? mainRel(w) : reviewed[0] ?? mainRel(w);
  const ra = reviewAt(w, c.a, rel),
    rb = reviewAt(w, c.b, rel);
  const points = ids.map((id) => ({ id, r: reviewAt(w, id, rel) })).filter((p) => p.r && p.r.overall != null);
  const areas = AREAS.filter((a) => ra?.scores[a] != null || rb?.scores[a] != null);
  const W = 640,
    H = 120,
    x = (i: number) => (points.length < 2 ? W / 2 : 24 + (i * (W - 48)) / (points.length - 1)),
    y = (v: number) => 10 + ((5 - v) / 4) * (H - 30);
  const ia = points.findIndex((p) => p.id === c.a),
    ib = points.findIndex((p) => p.id === c.b);
  const Side = ({ which, r, id }: { which: "A" | "B"; r?: VersionReview; id: string }) => (
    <div className={"hm-score " + which.toLowerCase()}>
      <small>
        <Marker which={which} /> {labelAt(w, id)}
      </small>
      {r ? (
        <>
          <strong>{fmtScore(r.overall)}</strong>
          <small>
            for {r.target}
            {r.comments >= 0 && ` · ${plural(r.comments, "comment")}`}
          </small>
        </>
      ) : (
        <p className="empty">{rel in filesAt(w, id) ? "Not reviewed at this version." : `${rel} isn't in this version.`}</p>
      )}
    </div>
  );
  return (
    <main className="hm-view hm-review" data-screen>
      <CompareHead w={w} c={c} note={`Review scores of ${rel}`} />
      <div className="hm-body">
        <div className="row">
          <h2>Review</h2>
          {reviewed.length > 1 && (
            <select aria-label="File" value={rel} onChange={(e) => ((c.rel = e.target.value), draw())}>
              {reviewed.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}
        </div>
        <div className="hm-scores">
          <Side which="A" r={ra} id={c.a} />
          <Side which="B" r={rb} id={c.b} />
          <div className="hm-score change">
            <small>Change</small>
            <strong>
              <Change a={ra?.overall} b={rb?.overall} />
            </strong>
          </div>
        </div>
        {points.length > 1 && (
          <figure className="hm-chart">
            <figcaption>Overall score at each reviewed version</figcaption>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Overall score of ${rel} across ${points.length} versions`}>
              {ia >= 0 && ib >= 0 && <rect className="range" x={Math.min(x(ia), x(ib))} y={4} width={Math.abs(x(ib) - x(ia))} height={H - 20} />}
              <polyline points={points.map((p, i) => `${x(i)},${y(p.r!.overall!)}`).join(" ")} />
              {points.map((p, i) => (
                <circle key={p.id} cx={x(i)} cy={y(p.r!.overall!)} r={i === ia || i === ib ? 6 : 4} className={i === ia ? "a" : i === ib ? "b" : ""}>
                  <title>
                    {labelAt(w, p.id)}: {fmtScore(p.r!.overall)}
                  </title>
                </circle>
              ))}
            </svg>
          </figure>
        )}
        {(ra || rb) && (
          <table className="hm-table">
            <thead>
              <tr>
                <th scope="col">Area</th>
                <th scope="col" className="a">
                  A
                </th>
                <th scope="col" className="b">
                  B
                </th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Overall</th>
                <td>{fmtScore(ra?.overall)}</td>
                <td>{fmtScore(rb?.overall)}</td>
                <td>
                  <Change a={ra?.overall} b={rb?.overall} />
                </td>
              </tr>
              {areas.map((a) => (
                <tr key={a}>
                  <th scope="row">{a}</th>
                  <td>{fmtScore(ra?.scores[a])}</td>
                  <td>{fmtScore(rb?.scores[a])}</td>
                  <td>
                    <Change a={ra?.scores[a]} b={rb?.scores[a]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
function CompareTests({ w, c }: { w: Workspace; c: Compare }) {
  ensureNow(w);
  const ta = testsAt(w, c.a),
    tb = testsAt(w, c.b);
  const table = testTable(ta, tb);
  const ha = headline(ta, w.target),
    hb = headline(tb, w.target);
  const cellText = (x: Cell) => (x ? `${x.passed}/${x.runs}` : "—");
  const tone = (x: Cell) => (!x || !x.runs ? "" : x.passed / x.runs >= 0.8 ? "good" : x.passed / x.runs >= 0.6 ? "warn" : "bad");
  const Fig = ({ label, a, b, fmt, lower }: { label: string; a?: number | null; b?: number | null; fmt: (n: number) => string; lower?: boolean }) => (
    <div className="hm-fig">
      <small>{label}</small>
      <span>
        <span className="a">{a == null ? "—" : fmt(a)}</span> → <strong className="b">{b == null ? "—" : fmt(b)}</strong>
      </span>
      <Change a={a} b={b} lower={lower} fmt={fmt} />
    </div>
  );
  return (
    <main className="hm-view hm-tests" data-screen>
      <CompareHead w={w} c={c} note={ha && hb ? `Headline figures on ${hb.label}` : "Test results saved with each version"} />
      <div className="hm-body">
        <h2>Tests</h2>
        {!ta && !tb ? (
          <p className="empty">Neither version has test results. Running tests saves a version with its results.</p>
        ) : (
          <>
            <div className="hm-figs">
              <Fig label="Pass rate" a={ha?.pass} b={hb?.pass} fmt={(n) => Math.round(n * 100) + "%"} />
              <Fig label="Cost per run" a={ha?.cost} b={hb?.cost} fmt={(n) => fmtMoney(n)} lower />
              <Fig label="Time" a={ha?.time} b={hb?.time} fmt={(n) => n.toFixed(1) + "s"} lower />
              <div className="hm-fig">
                <small>Flipped</small>
                <span>
                  <span className="good">{table.better} better</span> · <span className="bad">{table.worse} worse</span>
                </span>
              </div>
            </div>
            {(!ta || !tb) && <p className="hint">{!ta ? "A" : "B"} has no test results, so only the other version's are shown.</p>}
            {(ta?.partial || tb?.partial) && (
              <p className="hint">
                {ta?.partial && tb?.partial ? "Both runs" : ta?.partial ? "A's run" : "B's run"} covered only some rows; the other rows are from the run before it.
              </p>
            )}
            <div className="table-scroll">
              <table className="hm-table tests">
                <thead>
                  <tr>
                    <th scope="col">Case</th>
                    {table.setups.map((s) => (
                      <Fragment key={s.key}>
                        <th scope="col" className="a">
                          {s.label} · A
                        </th>
                        <th scope="col" className="b">
                          {s.label} · B
                        </th>
                      </Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((r) => (
                    <tr key={r.name}>
                      <th scope="row">{r.name}</th>
                      {r.cells.map((x, i) => {
                        const ra = x.a && x.a.runs ? x.a.passed / x.a.runs : null,
                          rb = x.b && x.b.runs ? x.b.passed / x.b.runs : null;
                        return (
                          <Fragment key={i}>
                            <td className="muted">{cellText(x.a)}</td>
                            <td className={tone(x.b)}>
                              {cellText(x.b)}
                              {ra !== null && rb !== null && rb !== ra && <span className={rb > ra ? "good" : "bad"}>{rb > ra ? " ▲" : " ▼"}</span>}
                            </td>
                          </Fragment>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">— means the case or setup wasn't run at that version.</p>
          </>
        )}
      </div>
    </main>
  );
}
function HistoryView({ w }: { w: Workspace }) {
  const h = historyOf(w);
  const versions = [...h.versions].reverse();
  const steps = [...h.steps].reverse();
  return (
    <div className="view history" data-screen>
      <h2>History</h2>
      <p className="lede">
        Kept on this computer, outside the skill folder. {plural(h.versions.length, "version")}, and{" "}
        {plural(h.steps.length, "change")} you can undo since the last commit.
      </p>
      <div className="row">
        <input
          className="cp-label"
          aria-label="Checkpoint name"
          placeholder="Name this checkpoint, e.g. tighter field list"
          value={cpLabel}
          onChange={(e) => ((cpLabel = e.target.value), draw())}
          onKeyDown={(e) => e.key === "Enter" && void makeCheckpoint()}
        />
        <button className="primary" onClick={() => void makeCheckpoint()}>
          Save checkpoint
        </button>
        <button onClick={() => enterCompare(w)} title={`Compare any two versions (${api.mac ? "⌘⇧H" : "Ctrl+Shift+H"})`}>
          <ArrowLeftRight size={14} />
          History mode
        </button>
      </div>
      <h3>Versions</h3>
      <p className="hint">Saved at each checkpoint, commit, review and test run. Compare one with now to see what changed across every file, the review scores and the tests.</p>
      <ul className="checkpoints versions">
        {versions.map((v) => {
          const Icon = KIND_ICON[v.kind];
          return (
            <li key={v.id}>
              <Icon size={14} aria-hidden="true" />
              <strong>{v.label}</strong>
              <span className="sub">
                {whenOf(v.time)} · {KIND_NAME[v.kind]} · {plural(Object.keys(v.files).length, "file")}
              </span>
              <VersionChips w={w} id={v.id} />
              <span className="grow" />
              <button onClick={() => enterCompare(w, v.id)}>Compare with now</button>
              <button onClick={() => void restoreVersion(w, v)}>Restore</button>
            </li>
          );
        })}
        {!versions.length && <li className="empty">No versions yet.</li>}
      </ul>
      <h3>Changes</h3>
      <ul className="steps">
        {steps.map((st, i) => {
          const c = counts(diffLines(st.before ?? "", st.after ?? ""));
          return (
            <li key={st.id}>
              <time>{whenOf(st.time)}</time>
              <span className={"who " + st.author}>{st.author === "you" ? "You" : "Assistant"}</span>
              <span className="what">
                {st.label} <b>{st.rel}</b>
              </span>
              <small>
                <span className="good">+{c.add}</span> <span className="bad">−{c.del}</span>
              </small>
              {i > 0 && (
                <button title="Put every file back the way it was right after this change" onClick={() => void restoreStep(st.id, st.time)}>
                  Go back here
                </button>
              )}
            </li>
          );
        })}
        {!steps.length && <li className="empty">No changes since the last commit.</li>}
      </ul>
    </div>
  );
}
// Assistant ----------------------------------------------------------------
async function loadProviders() {
  type Status = { id: string; kind: string; configured: boolean; enabled?: boolean; gated?: string; serves?: string };
  const list: Status[] = await call("providers").catch(() => []);
  // Usable: set up, not gated and turned on. A subscription that's usable runs its API provider's models too.
  const usable = (p: Status) => p.configured && !p.gated && p.enabled !== false;
  ready_providers = list.filter(usable).flatMap((p) => (p.serves ? [p.id, p.serves] : [p.id]));
  off_providers = list
    .filter((p) => p.kind !== "subscription" && p.enabled === false && !list.some((s) => s.serves === p.id && usable(s)))
    .map((p) => p.id);
  draw();
}
function contextFor(w: Workspace, d: Doc) {
  return {
    kind: w.kind,
    name: w.name,
    files: (trees.get(w.root) ?? []).filter((e) => !e.dir).map((e) => e.rel).slice(0, 200),
    rel: relOf(w, d),
    text: d.text,
    selection: ctl?.selection() || undefined,
  };
}
/** Keys the chat and card lists used when no skill or prompt is open. */
const APP_CHAT = "app";
const BLOCKS = new Set([
  "DIV", "P", "LI", "TR", "H1", "H2", "H3", "H4", "SECTION", "UL", "OL", "TABLE", "MAIN",
  "HEADER", "FOOTER", "DETAILS", "SUMMARY", "PRE", "BLOCKQUOTE", "FORM", "FIELDSET", "ARTICLE", "NAV", "HR",
]);
const SKIPPED = new Set(["SCRIPT", "STYLE", "TEMPLATE", "CANVAS", "NOSCRIPT", "OPTION"]);
/** A form control's name: its aria-label, or the text of its label without the controls inside. */
function labelOf(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) {
  const a = el.getAttribute("aria-label")?.trim();
  if (a) return a;
  const l = el.labels?.[0];
  if (!l) return "";
  const c = l.cloneNode(true) as HTMLElement;
  c.querySelectorAll("select, input, textarea").forEach((x) => x.remove());
  return (c.textContent ?? "").replace(/\s+/g, " ").trim();
}
/** Writes what a page shows as plain text: chosen options only, never password fields. */
function serialiseScreen(root: Element) {
  let out = "";
  const line = () => {
    if (out && !out.endsWith("\n")) out += "\n";
  };
  const field = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) => {
    const label = labelOf(el);
    out += ` ${label ? label + ": " : ""}${value} `;
  };
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      out += n.textContent ?? "";
      return;
    }
    if (!(n instanceof Element) || n instanceof SVGElement || SKIPPED.has(n.tagName)) return;
    if (n instanceof HTMLElement) {
      if (n.hidden || n.getAttribute("aria-hidden") === "true") return;
      if (typeof n.checkVisibility === "function" && !n.checkVisibility()) return;
    }
    if (n instanceof HTMLSelectElement) {
      const o = n.selectedOptions[0];
      if (o) field(n, o.text.trim());
      return;
    }
    if (n instanceof HTMLInputElement) {
      if (n.type === "password") return;
      if (n.type === "checkbox" || n.type === "radio") out += n.checked ? " [x] " : " [ ] ";
      else if (!["button", "submit", "reset", "hidden", "file", "image"].includes(n.type) && n.value) field(n, n.value);
      return;
    }
    if (n instanceof HTMLTextAreaElement) {
      if (n.value) field(n, n.value);
      return;
    }
    if (n.tagName === "BR") {
      out += "\n";
      return;
    }
    if ((n.tagName === "TD" || n.tagName === "TH") && n.previousElementSibling) out += " | ";
    const block = BLOCKS.has(n.tagName);
    if (block) line();
    for (const c of n.childNodes) walk(c);
    if (block) line();
  };
  walk(root);
  return out
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
/** The visible text of the page on screen, picked by state so a hidden view is never read. */
function screenText() {
  const el = settings
    ? document.querySelector("main.settings[data-screen]")
    : document.querySelector("section [data-screen]");
  return el ? serialiseScreen(el) : "";
}
/** What the assistant sees with a question typed or picked in the panel, by page. */
function askContext(): Context {
  const w = ws(),
    d = docOf(w);
  if (!w) return { page: settings ? "Settings" : "Welcome", screen: screenText() };
  const c: Context = {
    kind: w.kind,
    name: w.name,
    files: (trees.get(w.root) ?? []).filter((e) => !e.dir).map((e) => e.rel).slice(0, 200),
  };
  if (d) c.rel = relOf(w, d);
  if (settings) return { ...c, page: "Settings", screen: screenText() };
  if (w.view === "edit") return d ? contextFor(w, d) : c;
  if (d && w.view === "review") c.text = d.text;
  if (w.view === "run") return { ...c, page: "Run", screen: runContext(w) };
  return { ...c, page: NAV.find((n) => n[0] === w.view)![1], screen: screenText() };
}
async function askModel(w: Workspace | undefined, d: Doc | undefined, prompt: string, history: ChatEntry[], ctx?: Context) {
  const model = profileOf(s.assistantModel);
  if (!model) throw Error("Pick a model for the assistant in Settings → AI providers.");
  const target = profileOf(w?.target) ?? model;
  const turns = history.filter((h) => !h.error).map((h) => ({ role: h.role, content: h.content }));
  const r = await call("chat", {
    provider: model.provider,
    model: model.id,
    system: systemPrompt(target),
    messages: messagesFor(turns, prompt, ctx ?? contextFor(w!, d!)),
  });
  const spent = cost(model, r.usage);
  return { text: r.text as string, meta: `${model.name} · ${(r.ms / 1000).toFixed(1)}s · ${money(spent)}`, cost: spent, ms: r.ms as number, model: model.name };
}
// Chats ---------------------------------------------------------------------
const chatKey = (w?: Workspace) => w?.id ?? APP_CHAT;
// One load per scope. A scope whose saved chats couldn't be read is never written over.
const chatLoads = new Map<string, Promise<void>>();
const chatsUnsaved = new Set<string>();
// Writes per scope run one after another, so an older write never lands after a newer one.
const chatSaves = new Map<string, Promise<unknown>>();
function loadChats(w?: Workspace) {
  const key = chatKey(w);
  if (chats.has(key)) return Promise.resolve();
  let p = chatLoads.get(key);
  if (!p) {
    p = call("chats", w?.root ?? "")
      .then(
        (raw: unknown) => {
          // A null (no file, or a corrupt or foreign one) gives an empty store.
          if (!chats.has(key)) chats.set(key, parseStore(raw));
        },
        () => {
          if (chats.has(key)) return;
          chats.set(key, { open: null, chats: [] });
          chatsUnsaved.add(key);
          fail("Couldn't read the saved chats. New messages won't be saved until Dr Skilz restarts.");
        },
      )
      .finally(() => {
        chatLoads.delete(key);
        draw();
      });
    chatLoads.set(key, p);
  }
  return p;
}
function saveChats(key: string, root: string) {
  const store = chats.get(key);
  if (!store || chatsUnsaved.has(key)) return;
  const stored = toStored(store);
  const value = stored && structuredClone(stored);
  const p = (chatSaves.get(key) ?? Promise.resolve()).then(() => call("chats", root, value)).catch(fail);
  chatSaves.set(key, p);
}
const newId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
/** The scope's open chat, created on the first message; waits for the scope's saved chats first. */
async function chatFor(w?: Workspace) {
  await loadChats(w);
  return openChat(chats.get(chatKey(w))!, Date.now(), newId());
}
function newChat(w?: Workspace) {
  const key = chatKey(w),
    store = chats.get(key);
  if (!store || asking) return;
  store.open = null;
  cards.delete(key);
  saveChats(key, w?.root ?? "");
  draw();
}
function closeChats(focus = false) {
  if (!chatsOpen) return;
  chatsOpen = false;
  showArchived = false;
  if (focus) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".chats-toggle")?.focus());
}
function pickChat(w: Workspace | undefined, id: string) {
  const key = chatKey(w),
    store = chats.get(key);
  if (!store || asking) return;
  reopen(store, id);
  cards.delete(key);
  saveChats(key, w?.root ?? "");
  closeChats();
  draw();
  requestAnimationFrame(() => document.querySelector(".chat-log")?.scrollTo({ top: 1e9 }));
}
function archiveChat(w: Workspace | undefined, id: string, on: boolean) {
  const key = chatKey(w),
    store = chats.get(key);
  if (!store || asking) return;
  if (on && store.open === id) cards.delete(key);
  setArchived(store, id, on);
  saveChats(key, w?.root ?? "");
  draw();
}
async function deleteChat(w: Workspace | undefined, c: ChatSession) {
  const key = chatKey(w);
  if (!chats.has(key) || asking) return;
  const choice = await confirm({
    title: `Delete "${c.title}"?`,
    detail: "Its messages are removed for good. This can't be undone.",
    buttons: [{ label: "Cancel" }, { label: "Delete chat", kind: "danger" }],
  });
  const store = chats.get(key);
  if (choice !== 1 || !store || asking) return;
  if (store.open === c.id) cards.delete(key);
  removeChat(store, c.id);
  saveChats(key, w?.root ?? "");
  draw();
}
// A click outside the Chats popover closes it (not while the delete dialog is up).
document.addEventListener(
  "pointerdown",
  (e) => {
    if (!chatsOpen || isAsking()) return;
    const t = e.target as Element | null;
    if (t?.closest?.(".chats-pop, .chats-toggle")) return;
    closeChats();
    draw();
  },
  true,
);
/** Asks about what's on screen; withFile also sends the open file's text (quick buttons that act on the file). */
async function ask(prompt: string, shown = prompt, withFile = false) {
  const w = ws(),
    d = current();
  if (asking || !prompt.trim()) return;
  const key = chatKey(w),
    root = w?.root ?? "";
  // Read the page before the panel redraws with the new message.
  const ctx = askContext();
  if (withFile && w && d) ctx.text = d.text;
  asking = true;
  question = "";
  draw();
  try {
    // The reply goes to this chat: it can't be switched away from or deleted while asking.
    const chat = await chatFor(w);
    const history = [...chat.entries];
    addChatEntry(chat, { role: "user", content: shown }, Date.now());
    saveChats(key, root);
    draw();
    try {
      const r = await askModel(w, d, prompt, history, ctx);
      addChatEntry(chat, { role: "assistant", content: r.text, meta: r.meta }, Date.now());
    } catch (e) {
      addChatEntry(chat, { role: "assistant", content: errorText(e), error: true }, Date.now());
    }
    saveChats(key, root);
  } finally {
    asking = false;
    draw();
    requestAnimationFrame(() => document.querySelector(".chat-log")?.scrollTo({ top: 1e9 }));
  }
}
const errorText = (e: unknown) => String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, "");
async function suggest() {
  const w = ws(),
    d = current();
  if (!w || !d || asking) return;
  const key = chatKey(w);
  asking = true;
  draw();
  try {
    const chat = await chatFor(w);
    addChatEntry(chat, { role: "user", content: "Suggest improvements to " + relOf(w, d) }, Date.now());
    saveChats(key, w.root);
    draw();
    try {
      const r = await askModel(w, d, SUGGEST, []);
      const list = parseSuggestions(r.text).map((x) => ({ ...x, docId: d.id }));
      cards.set(key, list);
      addChatEntry(
        chat,
        {
          role: "assistant",
          content: list.length ? `I found ${list.length} thing${list.length > 1 ? "s" : ""} to improve. Each card says why.` : "This file reads well. Nothing to change.",
          meta: r.meta,
        },
        Date.now(),
      );
    } catch (e) {
      addChatEntry(chat, { role: "assistant", content: errorText(e), error: true }, Date.now());
    }
    saveChats(key, w.root);
  } finally {
    asking = false;
    draw();
  }
}
function acceptCard(w: Workspace, c: Card) {
  const d = w.docs.find((x) => x.id === c.docId);
  const next = d && applySuggestion(d.text, c);
  if (!d || next == null) {
    c.state = "missing";
    return draw();
  }
  track(w, d, d.text, next, c.kind === "remove" ? "removed text (suggestion)" : "reworded (suggestion)", "assistant");
  d.text = next;
  c.state = "applied";
  if (current() === d) version++;
  persist();
  changed();
}
function locate(c: Card) {
  const plain = c.quote.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (ctl) ctl.search(plain, 0);
}
async function applyFile(w: Workspace, rel: string, body: string) {
  await setFileText(w, rel, body.endsWith("\n") ? body : body + "\n", "replaced by the assistant", "assistant");
  version++;
  persist();
  changed();
}
function insertSnippet(body: string) {
  if (!ctl) return;
  assistantEdit = Date.now() + 1500;
  ctl.insert(body, true);
}
// The snippet that shows "Copied", keyed by message index and snippet index.
let copied = "",
  copiedTimer = 0;
async function copySnippet(key: string, body: string) {
  if (!(await copyText(body))) return;
  copied = key;
  clearTimeout(copiedTimer);
  copiedTimer = window.setTimeout(() => {
    copied = "";
    draw();
  }, COPIED_MS);
  draw();
}
function Reply({ text, w, at }: { text: string; w?: Workspace; at: string }) {
  return (
    <>
      {segments(text).map((sg, i) =>
        sg.type === "text" ? (
          <p key={i}>{sg.body.trim()}</p>
        ) : (
          <div key={i} className="snippet">
            <div className="snippet-bar">
              <small>{sg.file ?? (sg.lang || "snippet")}</small>
              {!w ? null : sg.file ? (
                <button onClick={() => void applyFile(w, sg.file!, sg.body)}>
                  <Check size={14} /> Replace {sg.file}
                </button>
              ) : (
                <button disabled={!current() || w.view !== "edit" || settings} onClick={() => insertSnippet(sg.body)}>
                  Insert
                </button>
              )}
              {(() => {
                const key = at + ":" + i,
                  label = copied === key ? "Copied" : "Copy";
                return (
                  <button title={label} aria-label={label} onClick={() => void copySnippet(key, sg.body)}>
                    {copied === key ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                );
              })()}
            </div>
            <pre>{sg.body}</pre>
          </div>
        ),
      )}
    </>
  );
}
const RESIZE_STEP = 20;
let resizing: { x: number; width: number } | null = null;
function setAssistantWidth(px: number) {
  s.assistantWidth = clampAssistantWidth(px, window.innerWidth);
}
function ResizeHandle({ width }: { width: number }) {
  const max = clampAssistantWidth(Number.MAX_SAFE_INTEGER, window.innerWidth);
  const end = () => {
    if (!resizing) return;
    resizing = null;
    document.body.classList.remove("resizing");
    changed();
  };
  return (
    <div
      className="assistant-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize assistant"
      aria-valuemin={clampAssistantWidth(0, window.innerWidth)}
      aria-valuemax={max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        resizing = { x: e.clientX, width };
        document.body.classList.add("resizing");
      }}
      onPointerMove={(e) => {
        if (!resizing) return;
        setAssistantWidth(resizing.width + (resizing.x - e.clientX));
        draw();
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={() => {
        s.assistantWidth = ASSISTANT_DEFAULT;
        changed();
      }}
      onKeyDown={(e) => {
        const step = e.key === "ArrowLeft" ? RESIZE_STEP : e.key === "ArrowRight" ? -RESIZE_STEP : 0;
        if (!step) return;
        e.preventDefault();
        setAssistantWidth(width + step);
        changed();
      }}
    />
  );
}
function emptyText(w?: Workspace) {
  if (settings) return "Ask about any of these settings.";
  if (!w) return "Ask how to get started, or anything about what you see here.";
  if (w.view !== "edit") return "Ask anything about what's on this page.";
  return `Ask anything about this ${w.kind === "prompt" ? "prompt" : "skill"}, or select text first to ask about just that part.`;
}
/** The Chats list under the assistant's header: reopen, archive, unarchive or delete a chat. */
function ChatsPopover({ w, store }: { w?: Workspace; store?: ChatStore }) {
  const WAIT = "Wait for the reply first";
  if (!store)
    return (
      <div className="chats-pop" role="dialog" aria-label="Chats">
        <h3>Chats</h3>
        <p className="muted">Loading chats…</p>
      </div>
    );
  const now = Date.now();
  const active = listChats(store, false),
    archived = listChats(store, true);
  const row = (c: ChatSession) => {
    const isOpen = c.id === store.open;
    return (
      <li key={c.id} className={isOpen ? "current" : undefined} title={c.title}>
        <button
          className="chat-pick"
          aria-current={isOpen ? "true" : undefined}
          title={asking ? WAIT : c.title}
          disabled={asking}
          onClick={() => pickChat(w, c.id)}
        >
          <span className="chat-title">{c.title}</span>
          <small>
            {countText(c.entries.length)} · {whenText(c.updated, now)}
          </small>
        </button>
        {c.archived ? (
          <button className="icon" aria-label={`Unarchive "${c.title}"`} title={asking ? WAIT : `Unarchive "${c.title}"`} disabled={asking} onClick={() => archiveChat(w, c.id, false)}>
            <ArchiveRestore size={15} />
          </button>
        ) : (
          <button className="icon" aria-label={`Archive "${c.title}"`} title={asking ? WAIT : `Archive "${c.title}"`} disabled={asking} onClick={() => archiveChat(w, c.id, true)}>
            <Archive size={15} />
          </button>
        )}
        <button className="icon" aria-label={`Delete "${c.title}"`} title={asking ? WAIT : `Delete "${c.title}"`} disabled={asking} onClick={() => void deleteChat(w, c)}>
          <Trash2 size={15} />
        </button>
      </li>
    );
  };
  return (
    <div className="chats-pop" role="dialog" aria-label="Chats">
      <h3>Chats</h3>
      {active.length > 0 ? (
        <ul className="chat-rows">{active.map(row)}</ul>
      ) : (
        !archived.length && <p className="muted">No chats yet. They're listed here once you ask something.</p>
      )}
      {showArchived && archived.length > 0 && (
        <>
          <h4>Archived</h4>
          <ul className="chat-rows archived">{archived.map(row)}</ul>
        </>
      )}
      {archived.length > 0 && (
        <label className="chats-foot">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => {
              showArchived = e.target.checked;
              draw();
            }}
          />
          Show archived ({archived.length})
        </label>
      )}
    </div>
  );
}
function Assistant({ w }: { w?: Workspace }) {
  const d = docOf(w);
  const key = chatKey(w);
  const store = chats.get(key);
  const openOne = store?.open ? store.chats.find((c) => c.id === store.open) : undefined;
  const log = openOne?.entries ?? [];
  const list = (cards.get(key) ?? []).filter((c) => !c.state || c.state === "missing");
  // The popover closes when the scope changes: another workspace, closing it, or Settings with none open.
  const scope = key + (w ? "" : settings ? ":settings" : "");
  if (chatsOpen && chatsScope !== scope) closeChats();
  const WAIT = "Wait for the reply first";
  const canNew = !!store && (log.length > 0 || list.length > 0);
  const model = profileOf(s.assistantModel);
  const noProvider = model && !ready_providers.includes(model.provider);
  const width = clampAssistantWidth(s.assistantWidth, window.innerWidth);
  return (
    <aside className="assistant" aria-label="Assistant" style={{ width }}>
      <ResizeHandle width={width} />
      <div className="assistant-top">
        <div className="assistant-head">
          <Sparkles size={16} />
          <strong>Assistant</strong>
          {w && (
            <label className="target">
              <small>Writing for</small>
              <select
                aria-label="Model this skill is written for"
                value={w.target ?? s.assistantModel}
                onChange={(e) => {
                  w.target = e.target.value;
                  changed();
                }}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="chat-buttons">
            <button
              className="icon chat-new"
              aria-label="New chat"
              title={asking ? WAIT : !store ? "Loading chats…" : !canNew ? "This chat is already empty" : "New chat"}
              disabled={asking || !canNew}
              onClick={() => newChat(w)}
            >
              <SquarePen size={16} />
            </button>
            <button
              className={"icon chats-toggle" + (chatsOpen ? " on" : "")}
              aria-label="Chats"
              title="Chats"
              aria-haspopup="dialog"
              aria-expanded={chatsOpen}
              onClick={() => {
                if (chatsOpen) closeChats();
                else {
                  chatsOpen = true;
                  chatsScope = scope;
                }
                draw();
              }}
            >
              <MessagesSquare size={16} />
            </button>
          </div>
        </div>
        {chatsOpen && <ChatsPopover w={w} store={store} />}
      </div>
      {(noProvider || (!model && s.assistantModel)) && (
        <div className="assistant-note">
          {model && off_providers.includes(model.provider)
            ? `The assistant runs on ${model.name}, but its provider is turned off in Settings.`
            : model
            ? `The assistant runs on ${model.name}. Add a key for it to start.`
            : `The assistant's model, ${s.assistantModel}, isn't available now. Pick another one or set up its provider.`}
          {!settings && <button onClick={() => void command("Settings…")}>Open settings</button>}
        </div>
      )}
      <div className="quick">
        <button disabled={!d || asking} onClick={() => void suggest()}>
          Suggest improvements
        </button>
        <button
          disabled={!d || asking}
          onClick={() => void ask("Explain what this file does and how a model will use it, in plain words.", "Explain this file", true)}
        >
          Explain
        </button>
        <button
          disabled={!d || asking}
          onClick={() =>
            void ask(
              "Rewrite the open file to use fewer tokens without changing what it makes the model do. Return the whole file.",
              "Make it shorter",
              true,
            )
          }
        >
          Make it shorter
        </button>
      </div>
      <div className="chat-log">
        {list.map((c, i) => (
          <div key={i} className={"card " + c.kind} onMouseEnter={() => locate(c)}>
            <small>{c.kind === "remove" ? "Remove" : "Reword"}</small>
            <blockquote>{c.quote}</blockquote>
            <p>{c.why}</p>
            {c.rewrite !== undefined && c.kind === "reword" && <pre>{c.rewrite}</pre>}
            {c.state === "missing" ? (
              <p className="bad">This text changed since the suggestion was made.</p>
            ) : (
              <div className="row">
                <button className="primary" onClick={() => w && acceptCard(w, c)}>
                  {c.kind === "remove" ? "Remove it" : "Use rewrite"}
                </button>
                <button
                  onClick={() => {
                    c.state = "rejected";
                    draw();
                  }}
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        ))}
        {log.map((m, i) => (
          <div key={i} className={"msg " + m.role + (m.error ? " error" : "")}>
            {m.role === "assistant" && !m.error ? <Reply text={m.content} w={w} at={(w?.id ?? "") + ":" + (openOne?.id ?? "") + ":" + i} /> : <p>{m.content}</p>}
            {m.meta && <small>{m.meta}</small>}
          </div>
        ))}
        {asking && <div className="msg assistant thinking">Thinking…</div>}
        {!log.length && !list.length && !asking && (
          <p className="empty">{emptyText(w)}</p>
        )}
      </div>
      <div className="ask">
        <textarea
          aria-label="Ask the assistant"
          placeholder="Ask the assistant…"
          value={question}
          onChange={(e) => {
            question = e.target.value;
            draw();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void ask(question);
            }
          }}
        />
        <button className="primary" aria-label="Send" disabled={!question.trim() || asking} onClick={() => void ask(question)}>
          <Send size={16} />
        </button>
      </div>
    </aside>
  );
}
// Review -------------------------------------------------------------------
/** The last review of each file, kept across restarts so an unchanged file keeps its verdicts. */
const REVIEWS_KEY = "dr-skilz.reviews";
type SavedReview = { text: string; target: string; model: string; review: Review; meta: string };
function savedReviews(): Record<string, SavedReview> {
  try {
    return JSON.parse(localStorage.getItem(REVIEWS_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}
const reviewKey = (w: Workspace, d: Doc) => w.root + "|" + relOf(w, d);
function saveReview(w: Workspace, d: Doc, x: SavedReview) {
  const all = savedReviews();
  delete all[reviewKey(w, d)];
  const keep = Object.entries({ [reviewKey(w, d)]: x, ...all }).slice(0, 40);
  try {
    localStorage.setItem(REVIEWS_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    // Storage full: the review still works, it just isn't kept.
  }
}
/** The scores of every finished review of each file, oldest first, kept apart from the last full review. */
const HISTORY_KEY = "dr-skilz.reviewHistory";
function scoreHistory(): Record<string, HistoryEntry[]> {
  try {
    const all = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}");
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch {
    return {};
  }
}
/** The file's score history (historyOf is the workspace's version history). */
function scoreHistoryOf(w: Workspace, d: Doc): HistoryEntry[] {
  const list = scoreHistory()[reviewKey(w, d)];
  return Array.isArray(list) ? list : [];
}
function recordReview(w: Workspace, d: Doc, e: HistoryEntry) {
  const all = scoreHistory();
  const key = reviewKey(w, d);
  const before = Array.isArray(all[key]) ? all[key] : [];
  // A repeat leaves the list as it is but still makes this the most recently reviewed file.
  const list = addEntry(before, e);
  delete all[key];
  const keep = Object.entries({ [key]: list, ...all }).slice(0, HISTORY_FILES);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    // Storage full: the review still shows, it just isn't added to the history.
  }
}
/** The review to show for a doc: this session's, or the one kept from an earlier session. */
function reviewOf(w: Workspace, d: Doc) {
  const r = reviews.get(d.id);
  if (r) return r;
  const saved = savedReviews()[reviewKey(w, d)];
  if (!saved || saved.review?.rubric !== RUBRIC) return undefined;
  const x = { ...saved, states: saved.review.comments.map((): CommentState => "open") };
  reviews.set(d.id, x);
  return x;
}
/** Thrown by an Optimize run's checks to end a pass: a stop, a limit, or a change to the file or setup. */
class Stopped extends Error {}
type ReviewHooks = {
  /** Called before each request; may throw Stopped. */
  before?: () => void;
  /** Given each request as it's sent, so a run can wait for the ones still in flight. */
  sent?: (p: Promise<unknown>) => void;
  /** Called with each request's cost as it finishes (null when its price is unknown). */
  onCost?: (cost: number | null) => void;
  /** Checked once the review resolves, before anything is saved: true throws Stopped and keeps nothing. */
  discard?: () => boolean;
};
/** The names a review is for: the target model and the reviewer model. */
function setupOf(w: Workspace) {
  return { target: (profileOf(w.target) ?? profileOf(s.assistantModel))?.name ?? "the target model", model: profileOf(s.assistantModel)?.name ?? "" };
}
/** Reviews a file and keeps the result: saves the review and adds a score-history entry. Throws on errors. */
async function reviewFile(w: Workspace, d: Doc, o: ReviewHooks = {}) {
  const { target: targetName, model } = setupOf(w);
  const text = d.text;
  const last = reviewOf(w, d);
  // Verdicts carry over only from a review of the same checklist, for the same target, by the same model.
  const accepted = last ? last.review.comments.flatMap((c, i) => (last.states[i] === "accepted" && c.key ? [c.key] : [])) : [];
  const prev = last && last.target === targetName && last.model === model ? { text: last.text, ...last.review, accepted } : undefined;
  let spent: number | null = 0;
  const began = Date.now();
  const r = await reviewText({
    skillFile: isSkillFile(w.kind, relOf(w, d)),
    target: targetName,
    text,
    prev,
    ask: async (prompt, shown) => {
      o.before?.();
      // Only the file: a selection or file list would make the same text read differently.
      const p = askModel(w, d, prompt, [], { kind: w.kind, name: w.name, rel: relOf(w, d), text: shown });
      o.sent?.(p);
      const a = await p;
      spent = spent === null || a.cost === null ? null : spent + a.cost;
      o.onCost?.(a.cost);
      return a.text;
    },
  });
  // Some requests' errors are swallowed inside the review, so one that resolves after a stop isn't trusted.
  if (o.discard?.()) throw new Stopped();
  const meta = r.calls
    ? `${model} · ${r.calls} request${r.calls > 1 ? "s" : ""} · ${((Date.now() - began) / 1000).toFixed(0)}s · ${money(spent)}`
    : `${model} · no changes since the last review, so nothing was sent`;
  const saved = { text, target: targetName, model, review: r.review, meta };
  reviews.set(d.id, { ...saved, states: r.review.comments.map(() => "open") });
  for (const k of [...fixing.keys()]) if (k.startsWith(d.id + "#")) fixing.delete(k);
  saveReview(w, d, saved);
  // Every finished review counts, even one after accepted fixes that sent nothing; addEntry skips exact repeats.
  const entry = entryOf(r.review, { at: Date.now(), target: targetName, model, text });
  recordReview(w, d, entry);
  void saveVersion(w, {
    kind: "review",
    label: "Review of " + relOf(w, d),
    review: { rel: relOf(w, d), overall: entry.overall, scores: entry.scores, target: targetName, model, comments: r.review.comments.length },
  });
  showComments = true;
  if (active?.doc === d.id) active = null;
  return { review: r.review, spent, calls: r.calls, text };
}
async function runReview() {
  const w = ws(),
    d = current();
  if (!w || !d || reviewing || optimizing) return;
  reviewing = true;
  reviewError = "";
  optimizeEnd = null;
  draw();
  try {
    await reviewFile(w, d);
  } catch (e) {
    reviewError = errorText(e);
  } finally {
    reviewing = false;
    draw();
  }
}
// Optimize ---------------------------------------------------------------------
/** The last limits used, kept in local storage and shown beside the button. */
const OPTIMIZE_KEY = "dr-skilz.optimize";
function readLimits(): Fields {
  try {
    return storedFields(localStorage.getItem(OPTIMIZE_KEY));
  } catch {
    return { ...EMPTY_LIMITS };
  }
}
let limitFields: Fields = readLimits();
type Run = {
  w: Workspace;
  d: Doc;
  limits: Limits;
  /** The target and reviewer names when it started. */
  setup: string;
  began: number;
  spent: number | null;
  passes: { overall: number | null; applied: number }[];
  /** The score before the run (or after its first pass); undefined until known. */
  start: number | null | undefined;
  stopping: boolean;
  /** The text the pass under way is reviewing. */
  text: string;
  /** Why the pass under way must end; once set it stays set. */
  hit: StopReason | null;
};
let optimizing: Run | null = null,
  /** The end message of the last run, shown on its file until the next Review or Optimize. */
  optimizeEnd: { doc: string; text: string } | null = null;
const priced = (p?: Profile) => p?.pricing?.input != null && p?.pricing?.output != null;
const setupKey = (w: Workspace) => {
  const x = setupOf(w);
  return x.target + "|" + x.model;
};
const summaryOf = (run: Run) => ({
  passes: run.passes.length,
  start: run.start ?? null,
  end: run.passes.at(-1)?.overall ?? null,
  elapsedMs: Date.now() - run.began,
  spent: run.spent,
});
/** Repeats review, then accept all fixes, on the open file until a stop rule, a limit, Stop or an error ends it. */
async function optimize() {
  const w = ws(),
    d = current();
  if (!w || !d || reviewing || optimizing) return;
  // A cost limit can't be kept without a price; the field is disabled then, so it's off.
  const { limits, invalid } = parseLimits({ ...limitFields, cost: priced(profileOf(s.assistantModel)) ? limitFields.cost : "" });
  if (invalid.length) return;
  try {
    localStorage.setItem(OPTIMIZE_KEY, JSON.stringify(limits));
  } catch {
    // Storage full: the limits just aren't kept.
  }
  const last = reviewOf(w, d);
  const run: Run = {
    w,
    d,
    limits,
    setup: setupKey(w),
    began: Date.now(),
    spent: 0,
    passes: [],
    start: last && last.text === d.text && last.target === setupOf(w).target && last.model === setupOf(w).model ? overall(last.review) : undefined,
    stopping: false,
    text: d.text,
    hit: null,
  };
  optimizing = run;
  optimizeEnd = null;
  reviewError = "";
  const tick = window.setInterval(draw, 1000);
  const inflight = new Set<Promise<unknown>>();
  // Why the run must stop now, or null. Time and cost come last: a review that finishes past them is still kept.
  const why = (): StopReason | null => {
    if (run.stopping) return "stopped";
    if (ws() !== w || docOf(w) !== d || !s.workspaces.includes(w) || !w.docs.includes(d)) return "switched";
    if (setupKey(w) !== run.setup) return "setup";
    if (d.text !== run.text) return "changed";
    return limitHit(run.limits, { elapsedMs: Date.now() - run.began, spent: run.spent });
  };
  const check = () => {
    run.hit ??= why();
    if (run.hit) throw new Stopped();
  };
  let reason: StopReason = "stopped";
  try {
    for (;;) {
      check();
      reviewing = true;
      draw();
      let res: Awaited<ReturnType<typeof reviewFile>>;
      try {
        res = await reviewFile(w, d, {
          before: check,
          sent: (p) => {
            inflight.add(p);
            void p.catch(() => {}).finally(() => inflight.delete(p));
          },
          onCost: (c) => {
            run.spent = run.spent === null || c === null ? null : run.spent + c;
          },
          discard: () => {
            if (!run.hit) {
              const r = why();
              if (r && r !== "time" && r !== "cost" && r !== "cost-unknown") run.hit = r;
            }
            return !!run.hit;
          },
        });
      } finally {
        // Requests already sent can't be cancelled: wait for them so their cost counts.
        while (inflight.size) await Promise.allSettled([...inflight]);
        reviewing = false;
      }
      const score = overall(res.review);
      run.passes.push({ overall: score, applied: 0 });
      if (run.start === undefined) run.start = score;
      const kept = reviews.get(d.id)!;
      const fixable = kept.review.comments.filter((c, i) => checkedFix(c) && statusOf(d, kept, i) === "open").length;
      const previous = run.passes.length > 1 ? run.passes[run.passes.length - 2].overall : null;
      const stop = afterReview(run.limits, { pass: run.passes.length, overall: score, previous, fixable });
      if (stop) {
        reason = stop;
        break;
      }
      if (d.text !== res.text) {
        reason = "changed";
        break;
      }
      const applied = acceptAll(w, d);
      run.passes[run.passes.length - 1].applied = applied;
      run.text = d.text;
      if (!applied) {
        reason = "no-fixes";
        break;
      }
    }
  } catch (e) {
    if (e instanceof Stopped || run.hit) reason = run.hit ?? "stopped";
    else {
      reason = "error";
      reviewError = errorText(e);
    }
  } finally {
    clearInterval(tick);
    reviewing = false;
    optimizing = null;
    optimizeEnd = { doc: d.id, text: stopMessage(reason, run.limits, summaryOf(run)) };
    draw();
  }
}
function stopOptimize() {
  if (!optimizing || optimizing.stopping) return;
  optimizing.stopping = true;
  draw();
}
// Review comments in the editor ------------------------------------------------
const statusOf = (d: Doc, r: { review: Review; states: CommentState[] }, i: number): CommentStatus =>
  commentStatus(d.text, r.review.comments[i], r.states[i]);
const isActive = (d: Doc, i: number) => active?.doc === d.id && active.i === i;
/** Marks for the doc's open comments whose quote is in the file once. */
function openMarks(d: Doc): Mark[] {
  const r = reviews.get(d.id);
  if (!r || !showComments) return [];
  return r.review.comments.flatMap((c, i) =>
    statusOf(d, r, i) === "open" ? [{ id: "c" + i, quote: c.quote, severity: c.severity, active: isActive(d, i) }] : [],
  );
}
let markTimer = 0;
function applyMarks() {
  const d = current(),
    w = ws();
  clearTimeout(markTimer);
  if (!ctl || !d) return;
  ctl.marks(openMarks(d));
  if (!w || !isEvalsDoc(w, d)) return;
  const before = noteCache?.ex;
  const ex = notesFor(w, d, true);
  if (activeNote && !ex.notes.some((n) => n.id === activeNote)) {
    activeNote = null;
    if (notePop === "note") notePop = "";
  }
  ctl.spans(notesShow(w, d) && d.raw ? ex.notes.map((n) => ({ id: n.id, line: n.line, endLine: n.endLine, active: n.id === activeNote })) : []);
  if (ex !== before) draw();
}
function scheduleMarks() {
  clearTimeout(markTimer);
  markTimer = window.setTimeout(applyMarks, 300);
}
/** The margin shows while the doc's review has comments left to act on and comments are shown. */
function marginFor(d: Doc) {
  const r = reviews.get(d.id);
  const open = r ? r.states.filter((x) => x === "open").length : 0;
  return { r, open, show: !!r && open > 0 && showComments };
}
function pickComment(d: Doc, i: number) {
  active = { doc: d.id, i };
  popover = "active";
  applyMarks();
  draw();
  moved();
}
function clearActive() {
  active = null;
  popover = "";
  applyMarks();
  draw();
}
let frame = 0;
/** Re-lays out the margin at most once per frame. */
function moved() {
  if (!frame) frame = requestAnimationFrame(layout);
}
function layout() {
  frame = 0;
  const d = current(),
    w = ws();
  if (!ctl || !d) return;
  if (w && notesShow(w, d)) return layoutNotes(ctl, d);
  const anchors = ctl.anchors().sort((a, b) => a.top - b.top);
  const ids = new Set(anchors.map((a) => a.id));
  if (!anchored || anchored.size !== ids.size || [...ids].some((id) => !anchored!.has(id))) {
    // Which comments can be pointed to changed: redraw, and the margin lays out again.
    anchored = ids;
    draw();
    return;
  }
  const margin = document.querySelector<HTMLElement>(".review-margin");
  if (!margin) return;
  const base = margin.getBoundingClientRect().top;
  if (narrow) {
    for (const a of anchors) {
      const dot = margin.querySelector<HTMLElement>(`.review-dot[data-id="${a.id}"]`);
      if (dot) dot.style.top = a.top - base + "px";
    }
    const pop = document.querySelector<HTMLElement>(".review-popover");
    const pane = pop?.parentElement?.getBoundingClientRect();
    if (pop && pane) {
      const a = anchors.find((x) => x.id === pop.dataset.id);
      const want = a ? a.top - pane.top : 8;
      pop.style.top = Math.max(8, Math.min(want, pane.height - pop.offsetHeight - 8)) + "px";
      pop.style.visibility = "visible";
    }
    return;
  }
  const items = anchors
    .map((a) => ({ a, el: margin.querySelector<HTMLElement>(`.bubbles .bubble[data-id="${a.id}"]`) }))
    .filter((x): x is { a: (typeof anchors)[number]; el: HTMLElement } => !!x.el);
  const act = active?.doc === d.id ? items.findIndex((x) => x.a.id === "c" + active!.i) : -1;
  const tops = stack(
    items.map((x) => x.a.top - base),
    items.map((x) => x.el.offsetHeight),
    act,
  );
  items.forEach((x, i) => {
    x.el.style.top = tops[i] + "px";
    x.el.style.visibility = "visible";
  });
}
document.addEventListener(
  "pointerdown",
  (e) => {
    if (activeNote || notePop) {
      if (!(e.target as Element).closest?.(".bubble.note, .review-dot.note, .review-more.notes, .review-popover.note")) clearNote();
    }
    if (!popover) return;
    if ((e.target as Element).closest?.(".review-popover, .review-dot, .review-more, [data-mark-id]")) return;
    popover = "";
    draw();
  },
  true,
);
function acceptComment(w: Workspace, d: Doc, i: number) {
  const r = reviews.get(d.id);
  if (!r) return;
  const c = r.review.comments[i];
  const next = applyComment(d.text, c);
  if (next == null) return draw();
  track(w, d, d.text, next, checkedFix(c) ? "accepted review comment" : "accepted review comment (not checked)", "assistant");
  d.text = next;
  r.states[i] = "accepted";
  if (isActive(d, i)) active = null;
  popover = "";
  if (current() === d) {
    restoreScroll = ctl?.scroll();
    version++;
  }
  persist();
  changed();
}
/** Fixes being written on request, by doc id and comment index: busy, failed, or nothing usable came back. */
const fixing = new Map<string, "busy" | { error: string } | "none">();
/**
 * Asks for a fix for a comment that has none (one request) and shows it as not checked. Its result is
 * kept on the comment and on its verdict's issue, so a review of unchanged text keeps it too.
 */
async function writeFixFor(w: Workspace, d: Doc, i: number) {
  const key = d.id + "#" + i;
  const r = reviews.get(d.id);
  if (!r || reviewing || optimizing || fixing.get(key) === "busy") return;
  const c = r.review.comments[i];
  fixing.set(key, "busy");
  draw();
  let result: Awaited<ReturnType<typeof writeFix>>;
  try {
    result = await writeFix({
      skillFile: r.review.skill,
      target: r.target,
      text: d.text,
      verdicts: r.review.verdicts,
      comment: c,
      // Only the file, as a review sends it.
      ask: async (prompt, shown) => (await askModel(w, d, prompt, [], { kind: w.kind, name: w.name, rel: relOf(w, d), text: shown })).text,
    });
  } catch (e) {
    if (reviews.get(d.id) === r) fixing.set(key, { error: errorText(e) });
    return draw();
  }
  // A new review replaced this one: its comments may not line up, and the map was cleared for it.
  if (reviews.get(d.id) !== r) return draw();
  if (reviewing || optimizing || !result) {
    if (result) fixing.delete(key);
    else fixing.set(key, "none");
    return draw();
  }
  fixing.delete(key);
  const draft = result;
  const now = r.review.comments[i];
  const [id, at] = (now.key ?? "").split("#");
  const k = Number(at);
  // New arrays and objects throughout: a review in flight may hold the old verdicts.
  const verdicts = r.review.verdicts.map((v) => {
    if (v.id !== (now.check ?? id) || v.pass) return v;
    const issues = v.issues?.length ? v.issues : [{ comment: "" }];
    return { ...v, issues: issues.map((x, j) => (j === k ? { ...x, draft } : x)) };
  });
  const comments = r.review.comments.map((x, j) => (j === i ? { ...x, quote: draft.quote, rewrite: draft.rewrite, unchecked: draft.why } : x));
  r.review = { ...r.review, comments, verdicts };
  saveReview(w, d, { text: r.text, target: r.target, model: r.model, review: r.review, meta: r.meta });
  applyMarks();
  draw();
}
function rejectComment(d: Doc, i: number) {
  const r = reviews.get(d.id);
  if (!r) return;
  r.states[i] = "rejected";
  if (isActive(d, i)) active = null;
  popover = "";
  applyMarks();
  draw();
}
function restoreComment(d: Doc, i: number) {
  const r = reviews.get(d.id);
  if (!r) return;
  r.states[i] = "open";
  draw();
}
function discussComment(c: Comment) {
  const quote = c.quote.length > 300 ? c.quote.slice(0, 299) + "…" : c.quote;
  question =
    `About this review comment on "${quote}": ${c.comment}` + (c.rewrite !== undefined ? ` Suggested rewrite: "${c.rewrite}".` : "") + "\n\n";
  popover = "";
  if (!s.assistant) {
    s.assistant = true;
    changed();
  } else draw();
  requestAnimationFrame(() => {
    const box = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Ask the assistant"]');
    if (!box) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  });
}
/** Switches to Edit and shows a comment there: the given one or the first open one. */
function showComment(i?: number) {
  const d = current(),
    r = d && reviews.get(d.id);
  if (!d || !r) return;
  const at = i ?? r.review.comments.findIndex((_, j) => statusOf(d, r, j) === "open");
  showComments = true;
  active = at >= 0 ? { doc: d.id, i: at } : null;
  popover = active ? "active" : "";
  setView("edit");
  if (!active) return;
  const id = "c" + at;
  let tries = 0;
  const go = () => {
    if (!ctl) {
      if (tries++ < 20) setTimeout(go, 100);
      return;
    }
    const c = ctl;
    applyMarks();
    c.reveal(id);
    void c.ready().then(() => ctl === c && c.reveal(id));
  };
  setTimeout(go, 60);
}
function Bubble({ w, d, i, status, hint, place }: { w: Workspace; d: Doc; i: number; status: CommentStatus; hint?: string; place?: boolean }) {
  const c = reviews.get(d.id)!.review.comments[i];
  const unchecked = c.rewrite !== undefined && !checkedFix(c);
  // No fix yet: one can be asked for, unless the text it was about is already gone.
  const canWrite = c.rewrite === undefined && (status === "open" || status === "general" || status === "repeated");
  const state = fixing.get(d.id + "#" + i);
  const stop = (f: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    f();
  };
  return (
    <div
      className={"card bubble " + c.severity + (isActive(d, i) ? " active" : "") + (place ? "" : " static")}
      data-id={"c" + i}
      onClick={() => {
        if (status === "open" && !isActive(d, i)) pickComment(d, i);
      }}
    >
      <small>{SEVERITY[c.severity]}</small>
      <p>{c.comment}</p>
      {unchecked && (
        <small className="unchecked" title="This fix wasn't checked against the checklist. Accepting it may lower the score.">
          Not checked
        </small>
      )}
      {c.rewrite !== undefined && <pre>{c.rewrite}</pre>}
      {unchecked && <p className="hint reason">{c.unchecked}</p>}
      {hint && <p className="hint">{hint}</p>}
      {canWrite && state && state !== "busy" && (
        <p className="hint fix-error">
          {state === "none" ? "No fix that fits the file came back. Try again, or edit it by hand." : "Couldn't write a fix: " + state.error}
        </p>
      )}
      <div className="row">
        {c.rewrite !== undefined && status === "open" && (
          <button className={unchecked ? undefined : "primary"} onClick={stop(() => acceptComment(w, d, i))}>
            Accept
          </button>
        )}
        {canWrite && (
          <button
            className="primary"
            disabled={state === "busy" || reviewing || !!optimizing}
            title={reviewing || optimizing ? "Wait for the review to finish" : undefined}
            onClick={stop(() => void writeFixFor(w, d, i))}
          >
            {state === "busy" ? "Writing a fix…" : state ? "Try again" : "Write a fix"}
          </button>
        )}
        <button onClick={stop(() => rejectComment(d, i))}>Reject</button>
        <button onClick={stop(() => discussComment(c))}>Discuss</button>
      </div>
    </div>
  );
}
function ReviewMargin({ w, d }: { w: Workspace; d: Doc }) {
  useLayoutEffect(() => moved());
  const { r, open } = marginFor(d);
  if (!r) return null;
  const items = r.review.comments
    .map((_, i) => ({ i, status: statusOf(d, r, i) }))
    .filter((x) => x.status !== "accepted" && x.status !== "rejected");
  const shown = items.filter((x) => x.status === "open" && (!anchored || anchored.has("c" + x.i)));
  const unshown = items.filter((x) => !shown.includes(x));
  const hint = (status: CommentStatus) =>
    status === "missing" ? "Already changed" : status === "general" ? "About the whole file" : status === "repeated" ? "Appears more than once: write a fix or edit it by hand" : d.raw ? undefined : "Switch to Source to see this text.";
  const pop = popover === "active" && active?.doc === d.id && shown.find((x) => x.i === active!.i);
  if (narrow)
    return (
      <>
        <div className="review-margin narrow" role="complementary" aria-label="Review comments">
          {unshown.length > 0 && (
            <button
              className="review-more"
              aria-label={`Not shown here (${unshown.length})`}
              title={`Not shown here (${unshown.length})`}
              onClick={() => {
                popover = popover === "unshown" ? "" : "unshown";
                draw();
              }}
            >
              {unshown.length}
            </button>
          )}
          {shown.map(({ i }) => {
            const c = r.review.comments[i];
            return (
              <button
                key={i}
                className={"review-dot " + c.severity + (isActive(d, i) ? " active" : "")}
                data-id={"c" + i}
                aria-label={`${SEVERITY[c.severity]}: ${c.comment.slice(0, 60)}`}
                title={`${SEVERITY[c.severity]}: ${c.comment.slice(0, 60)}`}
                onClick={() => pickComment(d, i)}
              />
            );
          })}
        </div>
        {pop && (
          <div className="review-popover" data-id={"c" + pop.i}>
            <Bubble w={w} d={d} i={pop.i} status={pop.status} />
          </div>
        )}
        {popover === "unshown" && unshown.length > 0 && (
          <div className="review-popover unshown">
            <strong>Not shown here ({unshown.length})</strong>
            {unshown.map((x) => (
              <Bubble key={x.i} w={w} d={d} i={x.i} status={x.status} hint={hint(x.status)} />
            ))}
          </div>
        )}
      </>
    );
  return (
    <div className="review-margin" role="complementary" aria-label="Review comments">
      <div className="bubbles">
        {shown.map((x) => (
          <Bubble key={x.i} w={w} d={d} i={x.i} status={x.status} place />
        ))}
      </div>
      <div className="review-head">
        <div className="row">
          <strong>Review · {open} open</strong>
          <button
            onClick={() => {
              showComments = false;
              clearActive();
            }}
          >
            Hide
          </button>
        </div>
        {unshown.length > 0 && (
          <details>
            <summary>Not shown here ({unshown.length})</summary>
            {unshown.map((x) => (
              <Bubble key={x.i} w={w} d={d} i={x.i} status={x.status} hint={hint(x.status)} />
            ))}
          </details>
        )}
      </div>
    </div>
  );
}
// Test notes beside the evals file -----------------------------------------------
const isEvalsDoc = (w: Workspace, d: Doc) => {
  const rel = relOf(w, d);
  if (!folderMode(w)) return rel === evalsRel(w);
  return suiteRel(rel) && (rel === SIDE || !!caseDirOf(rel, suiteFiles(w)));
};
function noteOptions(w: Workspace) {
  const skillDoc = w.kind === "prompt" ? undefined : w.docs.find((x) => relOf(w, x) === "SKILL.md");
  return { kind: w.kind, skill: skillDoc ? frontmatter(skillDoc.text) : undefined, model: w.target ?? s.assistantModel };
}
/**
 * The notes for the evals doc. They are derived again only when `fresh` (applyMarks, after typing pauses)
 * or for a doc seen for the first time, so notes, error and spans change together.
 */
function notesFor(w: Workspace, d: Doc, fresh = false): Explained {
  const o = noteOptions(w);
  const key = JSON.stringify([d.text, o]);
  if (noteCache?.doc === d.id && (noteCache.key === key || !fresh)) return noteCache.ex;
  const ex = folderMode(w) ? explainFolderFile(relOf(w, d), { ...suiteFiles(w), [relOf(w, d)]: d.text }, o) : explainSuite(d.text, o);
  noteCache = { doc: d.id, key, ex };
  return noteCache.ex;
}
/** The notes margin shows for the evals file while notes are on and the review margin isn't showing. */
const notesShow = (w: Workspace, d: Doc) => isEvalsDoc(w, d) && notesOn && !marginFor(d).show;
function pickNote(id: string) {
  activeNote = id;
  notePop = narrow ? "note" : "";
  applyMarks();
  draw();
  moved();
}
function clearNote() {
  activeNote = null;
  notePop = "";
  applyMarks();
  draw();
  moved();
}
function toggleNotes(on: boolean) {
  notesOn = on;
  activeNote = null;
  notePop = "";
  applyMarks();
  draw();
}
function layoutNotes(c: Controller, d: Doc) {
  const anchors = c.spanAnchors().sort((a, b) => a.top - b.top);
  const ids = new Set(anchors.map((a) => a.id));
  if (!anchoredNotes || anchoredNotes.size !== ids.size || [...ids].some((id) => !anchoredNotes!.has(id))) {
    anchoredNotes = ids;
    draw();
    return;
  }
  const margin = document.querySelector<HTMLElement>(".review-margin.notes");
  if (!margin || !d.raw) return;
  const base = margin.getBoundingClientRect().top;
  // The head (or the Notes info button) stays at the top: notes never go under it, and items scrolled under it hide theirs.
  const head = margin.querySelector<HTMLElement>(narrow ? ".review-more.notes" : ".review-head");
  const floor = head ? head.offsetTop + head.offsetHeight + (narrow ? 4 : 8) : 0;
  const hide = (el: HTMLElement, a: (typeof anchors)[number]) => {
    const gone = a.bottom - base < floor;
    el.style.visibility = gone ? "hidden" : "visible";
    return gone;
  };
  if (narrow) {
    for (const a of anchors) {
      const dot = margin.querySelector<HTMLElement>(`.review-dot.note[data-id="${a.id}"]`);
      if (dot) {
        dot.style.top = Math.max(floor, a.top - base) + "px";
        hide(dot, a);
      }
    }
    const pop = document.querySelector<HTMLElement>(".review-popover.note");
    const pane = pop?.parentElement?.getBoundingClientRect();
    if (pop && pane) {
      const a = anchors.find((x) => x.id === pop.dataset.id);
      const want = a ? a.top - pane.top : 8;
      pop.style.top = Math.max(8, Math.min(want, pane.height - pop.offsetHeight - 8)) + "px";
      pop.style.visibility = "visible";
    }
    return;
  }
  const items = anchors
    .map((a) => ({ a, el: margin.querySelector<HTMLElement>(`.bubbles .bubble.note[data-id="${a.id}"]`) }))
    .filter((x): x is { a: (typeof anchors)[number]; el: HTMLElement } => !!x.el)
    .filter((x) => !hide(x.el, x.a));
  const act = items.findIndex((x) => x.a.id === activeNote);
  const tops = stack(
    items.map((x) => Math.max(floor, x.a.top - base)),
    items.map((x) => x.el.offsetHeight),
    act,
  );
  // Notes pushed up under the head by the active one are hidden rather than overlapped.
  items.forEach((x, i) => {
    x.el.style.top = Math.max(floor, tops[i]) + "px";
    if (tops[i] < floor - 0.5 && i !== act) x.el.style.visibility = "hidden";
  });
}
/** Hands a case or trigger to the assistant: fills in the question box with its exact lines, without sending. */
function explainNote(w: Workspace, d: Doc, note: Note) {
  const lines = d.text.split(/\r?\n/).slice(note.line - 1, note.endLine).join("\n");
  const what = note.kind === "trigger" ? "this trigger test" : "this test case";
  question = `Explain ${what} from ${relOf(w, d)} and how I could make it better:\n\n\`\`\`${relOf(w, d).endsWith(".md") ? "markdown" : "yaml"}\n${lines}\n\`\`\`\n\n`;
  notePop = "";
  if (!s.assistant) {
    s.assistant = true;
    changed();
  } else draw();
  requestAnimationFrame(() => {
    const box = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Ask the assistant"]');
    if (!box) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  });
}
function NoteBubble({ w, d, note, place }: { w: Workspace; d: Doc; note: Note; place?: boolean }) {
  const on = activeNote === note.id;
  const full = on || !place;
  return (
    <div
      className={"card bubble note" + (on ? " active" : "") + (full ? "" : " collapsed") + (note.warnings.length ? " warned" : "") + (place ? "" : " static")}
      data-id={note.id}
      onClick={() => {
        if (!on) pickNote(note.id);
      }}
    >
      <small>
        <span>{note.title}</span>
        {!full && note.warnings.length > 0 && <span className="badge">⚠ {note.warnings.length}</span>}
      </small>
      <p>{note.text}</p>
      {full &&
        note.warnings.map((x, i) => (
          <p key={i} className="warn">
            ⚠ {x}
          </p>
        ))}
      {full && (
        <div className="row">
          <button
            onClick={(e) => {
              e.stopPropagation();
              explainNote(w, d, note);
            }}
          >
            Explain
          </button>
        </div>
      )}
    </div>
  );
}
/** What heads the notes margin: the shared sentences and suite warnings, the error, or the Rendered-mode hint. */
function NotesHead({ d, ex }: { d: Doc; ex: Explained }) {
  if (!d.raw) return <p className="hint">Switch to Source to see a note beside each case.</p>;
  if (ex.error)
    return (
      <>
        <p className="warn">{ex.error}</p>
        <p className="hint">Notes come back when the file is valid YAML.</p>
      </>
    );
  return (
    <>
      {ex.head.map((x, i) => (
        <p key={i} className="hint">
          {x}
        </p>
      ))}
      {ex.warnings.map((x, i) => (
        <p key={"w" + i} className="warn">
          ⚠ {x}
        </p>
      ))}
    </>
  );
}
function NotesMargin({ w, d }: { w: Workspace; d: Doc }) {
  useLayoutEffect(() => moved());
  const ex = notesFor(w, d);
  const notes = d.raw && !ex.error ? ex.notes : [];
  const cases = ex.notes.filter((n) => n.kind === "case").length,
    triggers = ex.notes.length - cases;
  const title = ex.error || !d.raw ? "Notes" : `Notes · ${cases} ${cases === 1 ? "case" : "cases"}, ${triggers} ${triggers === 1 ? "trigger" : "triggers"}`;
  if (narrow) {
    const pop = notePop === "note" ? notes.find((n) => n.id === activeNote) : undefined;
    const mark = ex.error ? "!" : ex.warnings.length && d.raw ? String(ex.warnings.length) : "i";
    return (
      <>
        <div className="review-margin narrow notes" role="complementary" aria-label="Test notes">
          <button
            className={"review-more notes" + (mark === "i" ? "" : " warned")}
            aria-label="Notes info"
            title="Notes info"
            onClick={() => {
              activeNote = null;
              notePop = notePop === "head" ? "" : "head";
              applyMarks();
              draw();
            }}
          >
            {mark}
          </button>
          {notes.map((n) => (
            <button
              key={n.id}
              className={"review-dot note" + (n.warnings.length ? " warned" : "") + (activeNote === n.id ? " active" : "")}
              data-id={n.id}
              aria-label={`${n.title}: ${n.text.slice(0, 60)}`}
              title={`${n.title}: ${n.text.slice(0, 60)}`}
              onClick={() => pickNote(n.id)}
            />
          ))}
        </div>
        {pop && (
          <div className="review-popover note" data-id={pop.id}>
            <NoteBubble w={w} d={d} note={pop} />
          </div>
        )}
        {notePop === "head" && (
          <div className="review-popover note head">
            <strong>{title}</strong>
            <NotesHead d={d} ex={ex} />
          </div>
        )}
      </>
    );
  }
  return (
    <div className="review-margin notes" role="complementary" aria-label="Test notes">
      <div className="bubbles">
        {notes.map((n) => (
          <NoteBubble key={n.id} w={w} d={d} note={n} place />
        ))}
      </div>
      <div className="review-head">
        <div className="row">
          <strong>{title}</strong>
          <button onClick={() => toggleNotes(false)}>Hide</button>
        </div>
        <NotesHead d={d} ex={ex} />
      </div>
    </div>
  );
}
/** The editor and, beside it, the review margin; narrow panes get a gutter of dots instead. */
function ReviewPane({ w, d, children }: { w: Workspace; d: Doc; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const check = () => {
      const next = el.getBoundingClientRect().width < 760;
      if (next !== narrow) {
        narrow = next;
        draw();
      }
      moved();
    };
    check();
    const o = new ResizeObserver(check);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <div className={"review-pane" + (narrow ? " narrow" : "")} ref={ref}>
      {children}
      {marginFor(d).show ? <ReviewMargin w={w} d={d} /> : notesShow(w, d) && <NotesMargin w={w} d={d} />}
    </div>
  );
}
/** Applies every open comment's fix as one History step; returns how many were applied. */
function acceptAll(w: Workspace, d: Doc): number {
  const r = reviews.get(d.id);
  if (!r) return 0;
  let text = d.text;
  const done: number[] = [];
  r.review.comments.forEach((c, i) => {
    // Only checked fixes: one that wasn't checked could lower the score.
    if (r.states[i] !== "open" || !checkedFix(c)) return;
    const next = applyComment(text, c);
    if (next == null) return;
    text = next;
    done.push(i);
  });
  if (!done.length) return 0;
  track(w, d, d.text, text, `accepted ${done.length} review comment${done.length > 1 ? "s" : ""}`, "assistant");
  d.text = text;
  for (const i of done) r.states[i] = "accepted";
  active = null;
  popover = "";
  if (current() === d) version++;
  persist();
  changed();
  return done.length;
}
const reviewedAt = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const toneOf = (v: number) => (v >= 4 ? "good" : v >= 3 ? "warn" : "bad");
/** A 1–5 line chart of one value across the score history: a line per same-setup run, a dot per review. */
function HistoryChart({ list, pick, label, height, axis }: { list: HistoryEntry[]; pick: (e: HistoryEntry) => number | null | undefined; label: string; height: number; axis?: boolean }) {
  // The overall chart is 900 wide, the page's max width, so it's 140px tall at full width.
  const width = axis ? 900 : 200,
    pad = axis ? 14 : 8;
  const c = chart(list, pick, { width, height, pad });
  const yOf = (v: number) => pad + ((5 - v) / 4) * (height - 2 * pad);
  return (
    <svg className="history-chart" role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`}>
      {[1, 2, 3, 4, 5].map((v) => (
        <g key={v}>
          <line className="grid" x1={pad} x2={width - pad} y1={yOf(v)} y2={yOf(v)} />
          {axis && v % 2 === 1 && (
            <text className="axis" x={2} y={yOf(v) + 4}>
              {v}
            </text>
          )}
        </g>
      ))}
      {c.breaks.map((b) => {
        const e = list[b.i];
        return (
          <line key={"b" + b.i} className="setup-break" x1={b.x} x2={b.x} y1={pad / 2} y2={height - pad / 2}>
            <title>{`New setup: written for ${e.target}, reviewed by ${e.model}, checklist ${e.rubric}`}</title>
          </line>
        );
      })}
      {c.lines.map((points, k) => (
        <polyline key={k} className="line" points={points} />
      ))}
      {c.dots.map((dot) => (
        <circle key={dot.i} className={"dot " + toneOf(dot.v)} cx={dot.x} cy={dot.y} r={axis ? 4 : 3}>
          <title>{`${reviewedAt(list[dot.i].at)} · ${dot.v.toFixed(1)}`}</title>
        </circle>
      ))}
    </svg>
  );
}
const HISTORY_ROWS = 10;
/** Every earlier review of the file: charts of the overall and area scores, and a list with each change. */
function ScoreHistory({ list }: { list: HistoryEntry[] }) {
  const n = list.length;
  const rows = list.map((e, i) => ({ e, i })).reverse();
  const shown = historyAll ? rows : rows.slice(0, HISTORY_ROWS);
  const areas = AREAS.filter((a) => list.some((e) => e.scores[a] != null));
  return (
    <div className="score-history">
      <h3>Score history</h3>
      {n === 1 ? (
        <p className="muted">One review so far. Review again after changing the file to see the trend.</p>
      ) : (
        <>
          <HistoryChart list={list} pick={(e) => e.overall} label={`Overall score over ${n} reviews`} height={140} axis />
          <div className="history-dates">
            <small>{reviewedAt(list[0].at)}</small>
            <small>{reviewedAt(list[n - 1].at)}</small>
          </div>
          <div className="history-areas">
            {areas.map((a) => {
              const latest = [...list].reverse().find((e) => e.scores[a] != null)?.scores[a];
              return (
                <figure key={a}>
                  <figcaption>
                    {a} <b>{latest?.toFixed(1)}</b>
                  </figcaption>
                  <HistoryChart list={list} pick={(e) => e.scores[a]} label={`${a} score over ${n} reviews`} height={70} />
                </figure>
              );
            })}
          </div>
        </>
      )}
      <table className="history-list">
        <thead>
          <tr>
            <th>When</th>
            <th>Score</th>
            <th>Change</th>
            <th>Written for</th>
            <th>Reviewed by</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ e, i }) => {
            const c = changeOf(list, i);
            const newSetup = i > 0 && !sameSetup(list[i - 1], e);
            return (
              <tr key={i}>
                <td>{reviewedAt(e.at)}</td>
                <td className={e.overall == null ? "" : toneOf(e.overall)}>{e.overall?.toFixed(1) ?? "—"}</td>
                {c == null ? (
                  <td className="change" title={newSetup ? "New setup, not compared" : undefined}>
                    —
                  </td>
                ) : (
                  <td className={"change " + (c > 0 ? "good" : c < 0 ? "bad" : "muted")}>
                    {c > 0 ? "+" + c.toFixed(1) : c < 0 ? "−" + (-c).toFixed(1) : "0.0"}
                  </td>
                )}
                <td>{e.target}</td>
                <td>{e.model}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {n > HISTORY_ROWS && (
        <button
          onClick={() => {
            historyAll = !historyAll;
            draw();
          }}
        >
          {historyAll ? "Show fewer" : `Show all ${n} reviews`}
        </button>
      )}
    </div>
  );
}
function ReviewView({ w }: { w: Workspace }) {
  const d = docOf(w);
  if (!d) return <Placeholder title="Review" text="Open a file to review it." />;
  const r = reviewOf(w, d);
  const history = scoreHistoryOf(w, d);
  const model = profileOf(s.assistantModel);
  const stale = r && r.text !== d.text;
  const score = r && overall(r.review);
  const fixable = r ? r.review.comments.filter((c, i) => checkedFix(c) && statusOf(d, r, i) === "open").length : 0;
  const uncheckedOpen = !!r && r.review.comments.some((c, i) => c.rewrite !== undefined && !checkedFix(c) && statusOf(d, r, i) === "open");
  const verdict = (id: string) => r?.review.verdicts.find((v) => v.id === id);
  const run = optimizing;
  const costOk = priced(model);
  const { invalid } = parseLimits({ ...limitFields, cost: costOk ? limitFields.cost : "" });
  const limitField = (k: keyof Fields, label: string, title: string, o: { min: number; max?: number; step: number; off?: boolean }) => (
    <label className="field inline">
      <span>{label}</span>
      <input
        type="number"
        min={o.min}
        max={o.max}
        step={o.step}
        placeholder="off"
        title={o.off ? "The reviewer model has no price, so a cost limit can't be kept" : title}
        disabled={!!run || o.off}
        aria-invalid={invalid.includes(k) ? "true" : undefined}
        value={limitFields[k]}
        onChange={(e) => {
          limitFields = { ...limitFields, [k]: e.target.value };
          draw();
        }}
      />
    </label>
  );
  return (
    <div className="view review" data-screen>
      <h2>Review</h2>
      <p className="lede">
        Checks {relOf(w, d)} against a fixed checklist for the model below. Several independent reads vote on each check, and a check
        earns the share of reads that pass it. Unchanged text keeps its score, and a suggested fix is checked before it's shown, or labelled Not checked. The review itself runs on{" "}
        {model?.name ?? "the assistant's model"}.
      </p>
      <div className="row">
        <label className="field inline">
          <span>Written for</span>
          <select
            value={w.target ?? s.assistantModel}
            disabled={!!run}
            onChange={(e) => {
              w.target = e.target.value;
              changed();
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={reviewing || !!run} onClick={() => void runReview()}>
          {run ? "Optimizing…" : reviewing ? "Reviewing…" : r ? "Review again" : "Review " + relOf(w, d)}
        </button>
        {run ? (
          <button className="primary" disabled={run.stopping} onClick={stopOptimize}>
            {run.stopping ? "Stopping…" : "Stop"}
          </button>
        ) : (
          <button disabled={reviewing || invalid.length > 0} title={invalid.length ? "Fix the highlighted limit first" : undefined} onClick={() => void optimize()}>
            Optimize
          </button>
        )}
      </div>
      <div className="row optimize-limits">
        {limitField("target", "Stop at score", "Stop when the overall score reaches this (1–5)", { min: 1, max: 5, step: 0.1 })}
        {limitField("minutes", "Max minutes", "Stop after this many minutes", { min: 0, step: 1 })}
        {limitField("cost", "Max cost ($)", "Stop after spending this much", { min: 0, step: 0.1, off: !costOk })}
      </div>
      {run ? (
        <p className="optimize-status muted" aria-live="polite">
          {run.stopping ? "Stopping after the requests in progress…" : progressLine(summaryOf(run))}
        </p>
      ) : (
        optimizeEnd?.doc === d.id && (
          <p className="optimize-status" aria-live="polite">
            {optimizeEnd.text}
          </p>
        )
      )}
      {reviewError && <p className="bad">{reviewError}</p>}
      {!r && history.length > 0 && <ScoreHistory list={history} />}
      {r && (
        <>
          {stale && <p className="warn">The file changed since this review.</p>}
          <div className="scorecard">
            <div className="overall">
              <b className={score! >= 4 ? "good" : score! >= 3 ? "warn" : "bad"}>{score?.toFixed(1) ?? "—"}</b>
              <small>out of 5 for {r.target}</small>
            </div>
            <ul>
              {r.review.scores.map((sc) => (
                <li key={sc.area}>
                  <span>{sc.area}</span>
                  <span className="bar" aria-label={sc.score + " out of 5"}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <i key={i} className={i <= Math.round(sc.score) ? (sc.score >= 4 ? "on good" : sc.score >= 3 ? "on warn" : "on bad") : ""} />
                    ))}
                  </span>
                  <small>
                    {sc.score.toFixed(1)} · {sc.passed} of {sc.total} checks pass
                  </small>
                </li>
              ))}
            </ul>
          </div>
          {r.review.summary && <p>{r.review.summary}</p>}
          <small className="muted">{r.meta}</small>
          {history.length > 0 && <ScoreHistory list={history} />}
          {r.review.comments.length > 0 && (
            <>
              <div className="row comments-head">
                <h3>Comments</h3>
                {fixable > 1 && (
                  <button disabled={!!run} title={uncheckedOpen ? "Applies the checked fixes only" : undefined} onClick={() => acceptAll(w, d)}>
                    Accept all {fixable} fixes
                  </button>
                )}
                <button className="primary" onClick={() => showComment()}>
                  Show in editor
                </button>
              </div>
              <ul className="comments">
                {r.review.comments.map((c, i) => {
                  const status = statusOf(d, r, i);
                  return (
                    <li key={i} className={"card " + c.severity}>
                      <div className="row">
                        <small>{SEVERITY[c.severity]}</small>
                        <span className="first">{c.comment.split("\n")[0]}</span>
                        <small className={"status " + status}>{STATUS[status]}</small>
                        <button disabled={status !== "open"} onClick={() => showComment(i)}>
                          Show in editor
                        </button>
                        {status === "rejected" && <button onClick={() => restoreComment(d, i)}>Restore</button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <details className="checklist">
            <summary>The checklist</summary>
            <ul>
              {CHECKS.filter((c) => r.review.skill || !c.skillOnly).map((c) => {
                const v = verdict(c.id);
                const reads = v?.votes && v.votes[0] > 0 && v.votes[0] < v.votes[1] ? v.votes : null;
                return (
                  <li key={c.id} className={v?.pass === false ? "bad" : "good"}>
                    <b>{v?.pass === false ? "✗" : "✓"}</b> <small>{c.area}</small> {c.text}
                    {reads && (
                      <small className="reads">
                        {" "}
                        Passed by {reads[1] - reads[0]} of {reads[1]} reads.
                        {v?.minority?.quote && <> Some reads flagged “{v.minority.quote.length > 90 ? v.minority.quote.slice(0, 90) + "…" : v.minority.quote}”: {v.minority.comment}</>}
                      </small>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
// Tokens & cost ------------------------------------------------------------
async function countExact(w: Workspace, rel: string, text: string) {
  const target = profileOf(w.target);
  const model = target?.provider === "anthropic" ? target.id : "claude-opus-5-5";
  counting = true;
  draw();
  try {
    exact.set(w.id + "|" + rel, { tokens: await call("countTokens", model, text), model: profileOf(model)?.name ?? model, text });
  } catch (e) {
    fail(e);
  } finally {
    counting = false;
    draw();
  }
}
function CostView({ w }: { w: Workspace }) {
  const files = currentFiles ?? {};
  const isSkill = w.kind !== "prompt";
  const mainRel = isSkill ? "SKILL.md" : nameOf(w.root);
  const main = files[mainRel] ?? docOf(w)?.text ?? "";
  const parts = isSkill
    ? skillParts(files)
    : [{ label: mainRel, when: "Every run", tokens: estimate(main), exact: false }];
  const ex = exact.get(w.id + "|" + mainRel);
  const exactNow = ex && ex.text === main;
  const perUse = isSkill ? parts[0].tokens + parts[1].tokens : parts[0].tokens;
  const promptTokens = exactNow ? ex!.tokens : perUse;
  const rows = perRun(profiles, promptTokens, typicalIn, typicalOut).sort(
    (a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity),
  );
  const cheapest = rows.find((r) => r.cost != null && r.cost > 0);
  const big = sections(main).slice(0, 6);
  const max = Math.max(1, ...big.map((b) => b.tokens));
  const num = (v: number) => v.toLocaleString();
  return (
    <div className="view cost" data-screen>
      <h2>Tokens &amp; cost</h2>
      <p className="lede">
        Every token the model reads or writes costs money and time. Estimates use about 3.6 characters per token;
        count exactly for a precise number.
      </p>
      {w.metrics?.cost !== undefined && (
        <p>
          Measured in your last test run: <b>{fmtMoney(w.metrics.cost)}</b> per run, {fmtTokens(w.metrics.tokens)} tokens.
        </p>
      )}
      <h3>What the model reads</h3>
      <table className="parts">
        <thead>
          <tr>
            <th>Part</th>
            <th>When it's loaded</th>
            <th>Tokens</th>
          </tr>
        </thead>
        <tbody>
          {parts.map((pt) => (
            <tr key={pt.label}>
              <td>{pt.label}</td>
              <td className="muted">{pt.when}</td>
              <td className="n">≈ {num(pt.tokens)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <button disabled={counting || !ready_providers.includes("anthropic")} onClick={() => void countExact(w, mainRel, main)}>
          {counting ? "Counting…" : "Count " + mainRel + " exactly"}
        </button>
        {exactNow && (
          <span>
            {mainRel}: <b>{num(ex!.tokens)}</b> tokens on {ex!.model}
          </span>
        )}
        {!ready_providers.includes("anthropic") && <small className="muted">Needs an Anthropic key (counting is free).</small>}
      </div>
      <h3>Cost per run</h3>
      <div className="row">
        <label className="field inline">
          <span>Typical input</span>
          <input
            type="number"
            min={0}
            aria-label="Typical input tokens"
            value={typicalIn}
            onChange={(e) => ((typicalIn = Math.max(0, Number(e.target.value) || 0)), draw())}
          />
          <small className="muted">tokens</small>
        </label>
        <label className="field inline">
          <span>Typical answer</span>
          <input
            type="number"
            min={0}
            aria-label="Typical answer tokens"
            value={typicalOut}
            onChange={(e) => ((typicalOut = Math.max(0, Number(e.target.value) || 0)), draw())}
          />
          <small className="muted">tokens</small>
        </label>
      </div>
      <table className="models">
        <thead>
          <tr>
            <th>Model</th>
            <th>Per run</th>
            <th>Per 1,000 runs</th>
            <th>Context used</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.profile.id} className={r === cheapest ? "best" : ""}>
              <td>
                {r.profile.name}
                {r.profile.id === (w.target ?? s.assistantModel) && <small className="muted"> · written for</small>}
                {r === cheapest && <small className="good"> · cheapest paid</small>}
              </td>
              <td className="n">{money(r.cost)}</td>
              <td className="n">{r.cost == null ? "—" : money(r.cost * 1000)}</td>
              <td className="n">{r.contextShare == null ? "—" : (r.contextShare * 100).toFixed(2) + "%"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Prices come from each model's profile. Whether a cheaper model still passes is what Tests are for.</p>
      {big.length > 1 && (
        <>
          <h3>Biggest sections of {mainRel}</h3>
          <ul className="sections">
            {big.map((b) => (
              <li key={b.heading}>
                <span>{b.heading}</span>
                <span className="bar-track">
                  <i style={{ width: (b.tokens / max) * 100 + "%" }} />
                </span>
                <small className="n">≈ {num(b.tokens)}</small>
              </li>
            ))}
          </ul>
          {isSkill && (
            <p className="hint">
              Everything in SKILL.md is read each time the skill is used. Detail that's only sometimes needed can move to a
              file in references/, which the model reads only when it needs it.
            </p>
          )}
        </>
      )}
    </div>
  );
}
// Tests --------------------------------------------------------------------
/** Text of a skill's case folder test files (evals/**), as last read from disk. Open docs win over it. */
const folderCache = new Map<string, SuiteFiles>();
/** Paths in the skill folder now, counting new files and leaving out removed ones. */
function skillRels(w: Workspace) {
  const removed = new Set(w.docs.filter((d) => d.removed).map((d) => relOf(w, d)));
  const rels = new Set((trees.get(w.root) ?? []).filter((e) => !e.dir && !removed.has(e.rel)).map((e) => e.rel));
  for (const d of w.docs) if (!d.removed) rels.add(relOf(w, d));
  return rels;
}
/**
 * Whether a skill's tests are case folders (the claude plugin eval layout). Skills without an old
 * evals/cases.yaml use them, so new tests start as folders; prompts keep their single .evals.yaml file.
 */
function folderMode(w: Workspace) {
  if (w.kind === "prompt") return false;
  const rels = skillRels(w);
  // Until the folder's file list has loaded, only clear signs count, so an old cases.yaml skill never gets folders.
  if (!trees.has(w.root)) return isFolderSuite(rels);
  return isFolderSuite(rels) || !rels.has("evals/cases.yaml");
}
/** The case folder test files, with uncommitted edits. */
function suiteFiles(w: Workspace): SuiteFiles {
  const out: SuiteFiles = { ...(folderCache.get(w.id) ?? {}) };
  for (const d of w.docs) {
    const rel = relOf(w, d);
    if (!suiteRel(rel)) continue;
    if (d.removed) delete out[rel];
    else out[rel] = d.text;
  }
  return out;
}
/** Reads the case folder test files on disk into the cache. */
async function loadFolderFiles(w: Workspace) {
  const files: SuiteFiles = {};
  for (const e of trees.get(w.root) ?? [])
    if (!e.dir && suiteRel(e.rel) && e.size < 1_000_000)
      await call("read", join(w.root, e.rel))
        .then((r: { text: string }) => (files[e.rel] = r.text))
        .catch(() => {});
  folderCache.set(w.id, files);
}
async function refreshSuite(w: Workspace) {
  if (w.kind !== "prompt") await loadFolderFiles(w);
  const p = pathOf(w, evalsRel(w));
  const open = w.docs.find((d) => d.path === p && !d.removed);
  if (open) suiteCache.set(w.id, open.text);
  else suiteCache.set(w.id, (await call("read", p).catch(() => null))?.text ?? "");
  draw();
}
/** Writes changes to case folder test files (null removes a file), as one labelled edit each. */
async function writeChanges(w: Workspace, changes: Changes, label: string, author: "you" | "assistant" = "you") {
  for (const [rel, text] of Object.entries(changes)) await setFileText(w, rel, text, label, author);
  version++;
  persist();
  changed();
}
/** Edits the tests in whichever format the skill uses: the single YAML file, or case folders. */
async function changeSuite(w: Workspace, label: string, yaml: (text: string) => string, folder: (files: SuiteFiles) => Changes, author: "you" | "assistant" = "you") {
  if (folderMode(w)) await writeChanges(w, folder(suiteFiles(w)), label, author);
  else await writeSuite(w, yaml(suiteText(w)), label, author);
}
const skillName = (w: Workspace) => frontmatter(w.docs.find((d) => relOf(w, d) === "SKILL.md")?.text ?? "").name || nameOf(w.root);
/** Converts the old evals/cases.yaml into case folders; nothing is written to disk until commit. */
async function convertTests(w: Workspace) {
  const choice = await confirm({
    title: "Convert these tests to case folders?",
    detail:
      "Each case and trigger test becomes a folder in evals/ with a prompt.md and graders, the layout the claude plugin eval runner reads. Setups, runs, tools and mocks move to evals/drskilz.yaml, and evals/cases.yaml is removed. Nothing is written to disk until you commit, and you can undo this from History.",
    focus: 1,
    buttons: [{ label: "Cancel" }, { label: "Convert", kind: "primary" }],
  });
  if (choice !== 1) return;
  try {
    await writeChanges(w, convertYaml(suiteText(w), skillName(w), suiteFiles(w)), "converted tests to case folders");
    testResults.delete(w.id);
  } catch (e) {
    testError = errorText(e);
  }
  draw();
}
function suiteText(w: Workspace) {
  if (suitePending.has(w.id)) return suitePending.get(w.id)!;
  const open = w.docs.find((d) => d.path === pathOf(w, evalsRel(w)));
  return open ? open.text : suiteCache.get(w.id) ?? "";
}
async function writeSuite(w: Workspace, text: string, label: string, author: "you" | "assistant" = "you") {
  suitePending.set(w.id, text);
  draw();
  try {
    await setFileText(w, evalsRel(w), text, label, author);
  } finally {
    if (suitePending.get(w.id) === text) suitePending.delete(w.id);
  }
  suiteCache.set(w.id, text);
  persist();
  changed();
}
async function openSuite(w: Workspace) {
  if (folderMode(w)) {
    if (!Object.keys(suiteFiles(w)).length) await writeChanges(w, folderTemplate(skillName(w)), "created tests");
    else if (suiteFiles(w)[SIDE] == null) await writeChanges(w, folderSetConfigs(suiteFiles(w), [{ model: "claude-haiku-5-5", effort: "low" }], 3), "created test settings");
    return openFile(pathOf(w, SIDE));
  }
  if (!suiteText(w)) await writeSuite(w, TEMPLATE, "created tests");
  await openFile(pathOf(w, evalsRel(w)));
}
async function draftTests(w: Workspace) {
  const d = w.docs.find((x) => relOf(w, x) === (w.kind === "prompt" ? nameOf(w.root) : "SKILL.md")) ?? docOf(w);
  if (!d || drafting) return;
  drafting = true;
  testError = "";
  draw();
  try {
    const r = await askModel(w, d, DRAFT, []);
    await changeSuite(w, "drafted tests", (t) => mergeDraft(t, r.text), (f) => folderMergeDraft(f, r.text, skillName(w)), "assistant");
  } catch (e) {
    testError = errorText(e);
  } finally {
    drafting = false;
    draw();
  }
}
function setMetrics(w: Workspace, results: ConfigResult[], runs: number) {
  const pick = results.find((r) => r.config.model === (w.target ?? s.assistantModel)) ?? results[0];
  if (!pick) return;
  const sm = summarize(pick);
  const prof = profileOf(pick.config.model);
  w.metrics = {
    pass: sm.pass,
    cost: sm.cost ?? undefined,
    time: sm.time,
    tokens: sm.tokens,
    setup: `${prof?.name ?? pick.config.model}${pick.config.effort ? " · " + pick.config.effort : ""} · ${runs} runs`,
  };
}
async function writeResults(w: Workspace) {
  const t = testResults.get(w.id);
  if (!t || t.written === t.at || w.kind === "prompt") return;
  const out = {
    ranAt: new Date(t.at).toISOString(),
    configs: keptResults(t.results, suiteOf(w).suite).map((r) => {
      const sm = summarize(r);
      return {
        model: r.config.model,
        effort: r.config.effort ?? null,
        passRate: sm.pass,
        triggerPassRate: sm.triggerPass,
        avgSeconds: Math.round(sm.time * 100) / 100,
        avgTokens: sm.tokens,
        avgCostUSD: sm.cost,
        ...(r.cases.some((c) => c.without?.length) ? { meanDelta: meanDelta(r) } : {}),
        cases: r.cases.map((c) => ({
          name: c.name,
          passed: c.runs.filter((x) => x.ok).length,
          runs: c.runs.length,
          ...(c.without?.length ? { passedWithout: c.without.filter((x) => x.ok).length, runsWithout: c.without.length } : {}),
        })),
      };
    }),
  };
  await setFileText(w, "evals/results.json", JSON.stringify(out, null, 2) + "\n", "test results");
  t.written = t.at;
}
// Tests page: rows are cases (kept "c:", suggested "s:") and the trigger tests ("t"); columns are setups.
type TestUi = { sel: Set<string>; active: string; tab: string; menu: boolean; gear: boolean };
const testUi = new Map<string, TestUi>();
function uiOf(w: Workspace) {
  let u = testUi.get(w.id);
  if (!u) testUi.set(w.id, (u = { sel: new Set(), active: "", tab: "", menu: false, gear: false }));
  return u;
}
type DiagState = { busy?: boolean; error?: string; d?: Diagnosis; dismissed?: boolean };
const diagnoses = new Map<string, Map<string, DiagState>>();
const diagOf = (w: Workspace) => {
  let m = diagnoses.get(w.id);
  if (!m) diagnoses.set(w.id, (m = new Map()));
  return m;
};
/** `phase`: "checking" while the new suggestions are being checked, before they're shown. */
type AdviceState = Advice & { busy: boolean; error: string; phase?: "checking" };
const advice = new Map<string, AdviceState>();
const adviceOf = (w: Workspace) => {
  let a = advice.get(w.id);
  if (!a) advice.set(w.id, (a = { add: [], retire: [], busy: false, error: "" }));
  return a;
};
const cfgKey = (c: Config) => c.model + "|" + (c.effort ?? "");
const activeConfigs = (w: Workspace, suite: Suite | null): Config[] =>
  suite?.configs.length ? suite.configs.filter((c) => !c.off) : [{ model: w.target ?? s.assistantModel }];
/** The skill's main file (SKILL.md, or the prompt file itself). */
function mainRel(w: Workspace) {
  return w.kind === "prompt" ? nameOf(w.root) : "SKILL.md";
}
async function mainText(w: Workspace) {
  const d = w.docs.find((x) => relOf(w, x) === mainRel(w));
  return d ? d.text : (await snapshotFiles(w))[mainRel(w)] ?? "";
}
/** A JSON task for the assistant's model, without the chat's system prompt. */
async function assistantJson(prompt: string) {
  const m = profileOf(s.assistantModel);
  if (!m) throw Error("Pick a model for the assistant in Settings → AI providers.");
  const r = await call("chat", { provider: m.provider, model: m.id, messages: [{ role: "user", content: prompt }], maxTokens: 8000 });
  return r.text as string;
}
const setupName = (c: Config) => `${profileOf(c.model)?.name ?? c.model}${c.effort ? " · " + c.effort : ""}`;
/** Whether a case can run on a setup: mocked tools need the Anthropic API. Unknown routes count as yes. */
function canRun(suite: Suite, c: Pick<Case, "mocks">, cfg: Config) {
  if (!needsTools(suite, c)) return true;
  const via = routeOf(cfg.model);
  return !via || via === "anthropic";
}
function suggestedCases(w: Workspace): Case[] {
  return adviceOf(w).add.map((x) => ({ name: x.name, input: x.input, expect: x.expect, mocks: [] }));
}
function rowKeys(w: Workspace, suite: Suite, triggersOn: boolean) {
  return [...suite.cases.map((c) => "c:" + c.name), ...(triggersOn && suite.triggers.length ? ["t"] : []), ...adviceOf(w).add.map((x) => "s:" + x.name)];
}
/** Whether each case also runs without the skill: case folder suites of skills, unless turned off. */
const baselineOn = (w: Workspace, suite: Suite | null) => w.kind !== "prompt" && suite?.format === "folder" && suite.baseline !== false;
/** Runs per setup for one case: its own runs (prompt.md) or the suite's. */
const caseRuns = (suite: Suite, c: Pick<Case, "runs">) => c.runs ?? suite.runs;
/** How many runs a set of rows takes on the setups that are on, counting runs without the skill. */
function runCount(w: Workspace, suite: Suite, keys: string[], configs: Config[]) {
  const cases = [...suite.cases, ...suggestedCases(w)];
  const arms = baselineOn(w, suite) ? 2 : 1;
  let n = 0;
  for (const k of keys)
    for (const cfg of configs) {
      if (k === "t") n += suite.triggers.length * suite.runs;
      else {
        const c = cases.find((x) => x.name === k.slice(2));
        if (c && canRun(suite, c, cfg)) n += caseRuns(suite, c) * arms;
      }
    }
  return n;
}
/** A case's files for a run: the skill's files with the suite's fixture files, then the case's, written over them. */
async function caseFilesFor(w: Workspace, base: Record<string, string>, suite: Suite, c: Case, cache: Map<string, string>) {
  const out = { ...base };
  for (const map of [suite.files, c.files])
    for (const [dest, src] of Object.entries(map ?? {})) {
      if ("content" in src) out[dest] = src.content;
      else {
        if (!cache.has(src.from)) {
          const r = await call("read", join(w.root, "evals/" + src.from)).catch(() => null);
          if (!r) throw Error(`The fixture file evals/${src.from} for ${dest} doesn't exist.`);
          cache.set(src.from, r.text);
        }
        out[dest] = cache.get(src.from)!;
      }
    }
  return out;
}
/** Results for kept cases only: suggested cases don't count until they're kept. */
function keptResults(results: ConfigResult[], suite: Suite | null) {
  const names = new Set(suite?.cases.map((c) => c.name) ?? []);
  return results.map((r) => ({ ...r, cases: r.cases.filter((c) => names.has(c.name) && !c.na) }));
}
async function runTests(w: Workspace, keys?: string[]) {
  if (testing) return;
  testError = "";
  const got = suiteOf(w);
  if (!got.suite) {
    testError = got.problem;
    return draw();
  }
  const suite = got.suite;
  const sug = suggestedCases(w);
  if (!suite.cases.length && !suite.triggers.length && !sug.length) {
    testError = "Add at least one test case first.";
    return draw();
  }
  const configs = activeConfigs(w, suite);
  if (!configs.length) {
    testError = "Every setup is off. Turn one on with the gear in the table's corner.";
    return draw();
  }
  const missing = configs.filter((c) => !profileOf(c.model) || !ready_providers.includes(profileOf(c.model)!.provider));
  if (missing.length) {
    testError = `Set up a provider for ${missing.map((c) => profileOf(c.model)?.name ?? c.model).join(", ")} in Settings first.`;
    return draw();
  }
  const files = await snapshotFiles(w);
  delete files[evalsRel(w)];
  // Fixture sources come from the files as edited here, including ones not committed yet.
  const fixtures = new Map<string, string>(
    Object.entries(files)
      .filter(([k]) => k.startsWith("evals/"))
      .map(([k, v]) => [k.slice("evals/".length), v]),
  );
  for (const d of w.docs) if (!d.removed && relOf(w, d).startsWith("evals/")) fixtures.set(relOf(w, d).slice("evals/".length), d.text);
  if (w.kind !== "prompt") for (const k of Object.keys(files)) if (k.startsWith("evals/")) delete files[k];
  const arms = baselineOn(w, suite);
  let scripts = false;
  if (w.kind !== "prompt" && Object.keys(files).some((f) => f.startsWith("scripts/"))) {
    if (scriptsOk.has(w.id)) scripts = true;
    else {
      const choice = await confirm({
        title: "Let tests run this skill's scripts?",
        detail:
          "During tests the model can run the scripts in scripts/ on this computer, in a temporary copy of the skill folder, with a 30-second limit and no API keys in their environment. This isn't a security sandbox: only allow scripts you trust.",
        focus: 2,
        buttons: [{ label: "Cancel" }, { label: "Run without scripts" }, { label: "Allow scripts", kind: "primary" }],
      });
      if (choice === 0) return;
      scripts = choice === 2;
      if (scripts) scriptsOk.add(w.id);
    }
  }
  const judge = profileOf(s.assistantModel);
  const fm = frontmatter(files["SKILL.md"] ?? "");
  const triggersOn = w.kind !== "prompt" && !!fm.description;
  const all = rowKeys(w, suite, triggersOn);
  const run = new Set(keys?.length ? keys.filter((k) => all.includes(k)) : all);
  const cases = [...suite.cases, ...sug];
  const rowOf = (c: Case) => (suite.cases.includes(c) ? "c:" : "s:") + c.name;
  const routesFor = await Promise.all(configs.map((c) => call("route", profileOf(c.model)!.provider, profileOf(c.model)!.id).catch(() => "")));
  // Rows not in this run keep their last results, when the setup is the same.
  const prev = new Map((testResults.get(w.id)?.results ?? []).map((r) => [cfgKey(r.config), r]));
  const triggers = triggersOn ? suite.triggers : [];
  const results: ConfigResult[] = configs.map((config, ci) => {
    const old = prev.get(cfgKey(config));
    const keepTriggers = !run.has("t") && old && old.triggers.length === triggers.length && old.triggers.every((t, i) => t.prompt === triggers[i].prompt);
    return {
      config,
      cases: cases.map((c) => {
        const na = needsTools(suite, c) && !!routesFor[ci] && routesFor[ci] !== "anthropic";
        const was = old?.cases.find((x) => x.name === c.name);
        const fresh = run.has(rowOf(c)) || !was;
        return {
          name: c.name,
          runs: fresh ? [] : was.runs,
          ...(!fresh && was.skipped ? { skipped: was.skipped } : {}),
          ...(arms ? { without: fresh ? [] : (was.without ?? []) } : {}),
          ...(na ? { na } : {}),
        };
      }),
      triggers: keepTriggers
        ? old!.triggers
        : triggers.map((t) => ({ prompt: t.prompt, should: t.should, picks: [] as boolean[], errors: [] as string[] })),
    };
  });
  const pending = new Map<string, number>();
  const started = new Set<string>();
  // `row` and `arm` for the early check; `begun` once a lane takes the job; `skip` when the user skipped its case.
  type Job = { cell: string; lane: string; row: string; arm: "with" | "without" | "trigger"; begun: boolean; skip?: boolean; res?: CaseResult; go: () => Promise<void> };
  const jobs: Job[] = [];
  results.forEach((res, ci) => {
    const prof = profileOf(res.config.model)!;
    // Requests go out in lanes by route (API, subscription CLI, Ollama), each with its own limit.
    const lane = routesFor[ci] || prof.provider;
    cases.forEach((c, k) => {
      const row = rowOf(c);
      if (!run.has(row) || res.cases[k].na) return;
      for (const arm of arms ? (["with", "without"] as const) : (["with"] as const))
        for (let i = 0; i < caseRuns(suite, c); i++)
          jobs.push({
            cell: row + "|" + ci,
            lane,
            row,
            arm,
            begun: false,
            res: res.cases[k],
            go: async () => {
              const into = arm === "with" ? res.cases[k].runs : res.cases[k].without!;
              try {
                const r = await call("runCase", {
                  root: w.root,
                  kind: w.kind,
                  provider: prof.provider,
                  model: prof.id,
                  effort: res.config.effort,
                  input: c.input,
                  files: arm === "with" ? await caseFilesFor(w, files, suite, c, fixtures) : {},
                  skills: arm === "with" ? [...(suite.skills ?? []), ...(c.skills ?? [])] : [],
                  scripts,
                  // Tests are always mocked: web_fetch and declared tools answer from mocks, never for real.
                  mode: "mocked",
                  tools: suite.tools,
                  mocks: { suite: suite.mocks, case: c.mocks },
                  baseline: arm === "without",
                  ...(c.dir ? { suiteFile: `evals/${c.dir}/drskilz.yaml` } : {}),
                });
                if (r.stop === "max_tokens") throw Error("The answer was cut off at the output limit.");
                const checks = grade(r.text, c.expect);
                checks.push(...gradeGraders(r.text, c.graders ?? [], { tools: toolCalls(r.tools), skill: fm.name || skillName(w), arm }));
                const rubrics = [...(c.expect.rubric ? [{ name: "", criteria: c.expect.rubric }] : []), ...llmCriteria(c.graders ?? [], arm)];
                if (judge)
                  for (const rb of rubrics) {
                    const j = await call("chat", {
                      provider: judge.provider,
                      model: judge.id,
                      messages: [{ role: "user", content: judgePrompt(rb.criteria, c.input, r.text) }],
                      maxTokens: 8000,
                    });
                    if (j.stop === "max_tokens") throw Error("The judge's answer was cut off.");
                    const v = parseJudge(j.text);
                    checks.push(rb.name ? { ...v, label: v.label.replace(/^Rubric/, rb.name) } : v);
                  }
                into.push(runResult(r.text, checks, r.ms, r.usage, prof, r.tools, r.warnings));
              } catch (e) {
                into.push({ ok: false, checks: [], text: "", ms: 0, usage: { input: 0, output: 0 }, cost: 0, error: errorText(e) });
              }
            },
          });
    });
    if (run.has("t"))
      triggers.forEach((t, k) => {
        for (let i = 0; i < suite.runs; i++)
          jobs.push({
            cell: "t|" + ci,
            lane,
            row: "t",
            arm: "trigger",
            begun: false,
            go: async () => {
              try {
                const r = await call("chat", {
                  provider: prof.provider,
                  model: prof.id,
                  effort: res.config.effort,
                  maxTokens: 8000,
                  messages: [{ role: "user", content: triggerPrompt(fm, t.prompt, ci * 31 + k * 7 + i) }],
                });
                if (r.stop === "max_tokens") throw Error("The answer was cut off at the output limit.");
                res.triggers[k].picks.push(pickedSkill(r.text, fm.name));
              } catch (e) {
                res.triggers[k].errors!.push(errorText(e));
              }
            },
          });
      });
  });
  for (const j of jobs) pending.set(j.cell, (pending.get(j.cell) ?? 0) + 1);
  // A rerun clears the old diagnosis of the rows it runs.
  for (const k of run) if (k.startsWith("c:") || k.startsWith("s:")) diagOf(w).delete(k.slice(2));
  const onlySug = [...run].every((k) => k.startsWith("s:"));
  const label =
    run.size === all.length ? "All cases" : onlySug ? `${run.size} suggested case${run.size === 1 ? "" : "s"}` : `${run.size} of ${all.length} rows`;
  const skillText = await mainText(w);
  // The early check: a case whose first failures point to a bad test pauses the run and asks what to do.
  const early = { asked: new Set<string>(), skipped: new Set<string>(), all: false, queue: [] as string[], over: false };
  const caseByRow = new Map(cases.map((c) => [rowOf(c), c]));
  const unstarted = (row: string) => jobs.filter((j) => j.row === row && !j.begun && !j.skip).length;
  const failuresOf = (name: string): Failure[] =>
    results
      .map((r) => ({ setup: setupName(r.config), runs: (r.cases.find((x) => x.name === name)?.runs ?? []).filter((x) => !x.ok && !x.error) }))
      .filter((f) => f.runs.length);
  let gate: Promise<void> | null = null;
  let openGate: (() => void) | null = null;
  let asking = false;
  const live = () => !!testing && !testing.stop && !early.all && !early.over;
  const skipRow = (row: string) => {
    early.skipped.add(row);
    for (const j of jobs)
      if (j.row === row && !j.begun && !j.skip) {
        j.skip = true;
        pending.set(j.cell, pending.get(j.cell)! - 1);
        if (testing) {
          testing.total--;
          testing.skipped++;
        }
        if (j.res) j.res.skipped = (j.res.skipped ?? 0) + 1;
      }
  };
  const pause = async () => {
    asking = true;
    if (testing) testing.paused = true;
    gate ??= new Promise((r) => (openGate = r));
    draw();
    try {
      // Lanes already past the gate take their job first, so the count below is what's really left.
      await new Promise((r) => setTimeout(r, 0));
      while (early.queue.length && live()) {
        // confirm() answers 0 at once while another dialog is open, which would read as Stop.
        while (isAsking()) await new Promise((r) => setTimeout(r, 200));
        const row = early.queue.shift()!;
        const n = unstarted(row);
        if (!n || !live()) continue;
        const name = row.slice(2);
        const d = diagOf(w).get(name)?.d;
        const choice = await confirm({
          title: `“${name}” looks like a bad test`,
          detail: `${d?.summary ? d.summary + " " : ""}${n} of its runs haven't started yet.`,
          buttons: [{ label: "Stop the run" }, { label: "Run them all" }, { label: "Skip this case", kind: "primary" }],
          focus: 2,
        });
        if (choice === 2) skipRow(row);
        else if (choice === 1) early.all = true;
        else if (testing) testing.stop = true;
      }
    } finally {
      asking = false;
      if (testing) testing.paused = false;
      const open = openGate;
      gate = null;
      openGate = null;
      open?.();
      draw();
    }
  };
  const checkEarly = (j: Job) => {
    if (j.arm !== "with" || j.row === "t" || early.asked.has(j.row) || !live()) return;
    const c = caseByRow.get(j.row);
    if (!c) return;
    const failures = failuresOf(c.name);
    if (failures.reduce((n, f) => n + f.runs.length, 0) < EARLY_FAILS || !unstarted(j.row)) return;
    early.asked.add(j.row);
    void (async () => {
      const d = parseDiagnosis(await assistantJson(diagnosePrompt(c, failures, skillText, w.kind)));
      if (!live() || d.verdict !== "test" || !unstarted(j.row)) return;
      diagOf(w).set(c.name, { d });
      early.queue.push(j.row);
      draw();
      if (!asking) await pause();
    })().catch(() => {
      // A failed early check changes nothing: kept cases are still diagnosed after the run.
    });
  };
  testing = { done: 0, total: jobs.length, stop: false, label, partial: run.size < all.length, pending, started, paused: false, skipped: 0 };
  testResults.set(w.id, { at: Date.now(), results });
  uiOf(w).menu = false;
  draw();
  await runLanes(
    jobs,
    (j) => j.lane,
    laneLimit,
    async (j) => {
      j.begun = true;
      started.add(j.cell);
      draw();
      await j.go();
      pending.set(j.cell, pending.get(j.cell)! - 1);
      if (testing) testing.done++;
      checkEarly(j);
      draw();
    },
    () => !!testing?.stop,
    { gate: () => gate ?? undefined, skip: (j) => !!j.skip },
  );
  early.over = true;
  const stopped = testing?.stop;
  testing = null;
  testResults.set(w.id, { at: Date.now(), results });
  // Skipping a kept case leaves its numbers incomplete, so the run doesn't update the metrics.
  const partial = run.size < all.length || [...early.skipped].some((k) => k.startsWith("c:"));
  if (!stopped && !partial) setMetrics(w, keptResults(results, suite), suite.runs);
  if (!stopped) void saveVersion(w, { kind: "tests", label: "Test run", tests: tally(keptResults(results, suite), setupName, suite.runs, partial), metrics: w.metrics });
  persist();
  changed();
  // Each kept case that failed somewhere gets a diagnosis: is the test wrong, or the skill? A skipped case keeps its early one.
  if (!stopped)
    for (const c of suite.cases)
      if (
        run.has("c:" + c.name) &&
        !early.skipped.has("c:" + c.name) &&
        results.some((r) => r.cases.find((x) => x.name === c.name)?.runs.some((x) => !x.ok && !x.error))
      )
        await diagnose(w, c.name);
}
async function diagnose(w: Workspace, name: string) {
  const { suite } = suiteOf(w);
  const c = suite?.cases.find((x) => x.name === name);
  const t = testResults.get(w.id);
  if (!suite || !c || !t) return;
  const failures = t.results
    .map((r) => ({ setup: setupName(r.config), runs: (r.cases.find((x) => x.name === name)?.runs ?? []).filter((x) => !x.ok && !x.error) }))
    .filter((f) => f.runs.length);
  if (!failures.length) return;
  const st: DiagState = { busy: true };
  diagOf(w).set(name, st);
  draw();
  try {
    st.d = parseDiagnosis(await assistantJson(diagnosePrompt(c, failures, await mainText(w), w.kind)));
  } catch (e) {
    st.error = errorText(e);
  } finally {
    st.busy = false;
    draw();
  }
}
/** Applies a diagnosis's fix, then reruns just that case. */
async function applyFix(w: Workspace, name: string) {
  const d = diagOf(w).get(name)?.d;
  if (!d || testing) return;
  try {
    let row = "c:" + name;
    if (d.fixSkill) await setFileText(w, mainRel(w), insertAfter(await mainText(w), d.fixSkill.after, d.fixSkill.add), "applied a fix from a test diagnosis", "assistant");
    if (d.fixCase) {
      const fix = d.fixCase;
      await changeSuite(w, "applied a fix from a test diagnosis", (t) => replaceCase(t, name, fix), (f) => folderReplaceCase(f, name, fix), "assistant");
      row = "c:" + d.fixCase.name;
      const u = uiOf(w);
      if (u.active === "c:" + name) u.active = row;
    }
    diagOf(w).delete(name);
    await runTests(w, [row]);
  } catch (e) {
    testError = errorText(e);
    draw();
  }
}
function resultsText(w: Workspace) {
  const t = testResults.get(w.id);
  if (!t) return "";
  return t.results
    .map((r) => `${setupName(r.config)}: ` + r.cases.map((c) => `${c.name} ${pct(passRate(c.runs))}`).join(", "))
    .join("\n");
}
async function suggestCases(w: Workspace) {
  const a = adviceOf(w);
  const { suite, problem } = suiteOf(w);
  if (a.busy) return;
  if (!suite) {
    a.error = problem;
    return draw();
  }
  a.busy = true;
  a.phase = undefined;
  a.error = "";
  draw();
  try {
    const r = parseAdvice(await assistantJson(advisePrompt(suite, await mainText(w), resultsText(w), w.kind)), suite);
    const have = new Set(a.add.map((x) => x.name));
    const fresh = r.add.filter((x) => !have.has(x.name));
    a.retire = r.retire;
    if (fresh.length) {
      // Each new suggestion is checked before it's shown, so a bad test is caught before anyone pays for a run.
      a.phase = "checking";
      draw();
      await checkInto(w, fresh);
      a.add.push(...fresh);
    }
    if (!r.add.length && !r.retire.length) a.error = "The advisor has nothing to add: the cases cover the skill well.";
  } catch (e) {
    a.error = errorText(e);
  } finally {
    a.busy = false;
    a.phase = undefined;
    draw();
  }
}
/** Drops a suggestion's results: they came from another version of it. */
function dropResults(w: Workspace, name: string) {
  for (const r of testResults.get(w.id)?.results ?? []) r.cases = r.cases.filter((c) => c.name !== name);
}
/** Checks suggestions with one request and applies its fixes, keeping the advisor's version for Undo. A failed check marks them "unchecked". */
async function checkInto(w: Workspace, list: Suggested[]) {
  try {
    const m = parseCheck(await assistantJson(checkCasesPrompt(list, await mainText(w), w.kind)), list);
    for (const x of list) {
      const r = m.get(x.name) ?? { problems: [] };
      if (r.fixed) {
        const before = { input: x.input, expect: x.expect };
        x.input = r.fixed.input;
        x.expect = r.fixed.expect;
        x.check = { state: "fixed", problems: r.problems, before };
        dropResults(w, x.name);
      } else x.check = r.problems.length ? { state: "flagged", problems: r.problems } : { state: "ok" };
    }
  } catch (e) {
    const error = errorText(e);
    for (const x of list) x.check = { state: "unchecked", error };
  }
}
/** Checks the named suggestions again ("Check again"). */
async function checkSuggestions(w: Workspace, names: string[]) {
  const a = adviceOf(w);
  if (a.busy || testing) return;
  const list = a.add.filter((x) => names.includes(x.name));
  if (!list.length) return;
  a.busy = true;
  a.phase = "checking";
  draw();
  try {
    await checkInto(w, list);
  } finally {
    a.busy = false;
    a.phase = undefined;
    draw();
  }
}
/** Restores the advisor's version of a suggestion the check fixed. */
function undoCheck(w: Workspace, name: string) {
  const x = adviceOf(w).add.find((y) => y.name === name);
  if (!x || x.check?.state !== "fixed" || !x.check.before || testing) return;
  x.input = x.check.before.input;
  x.expect = x.check.before.expect;
  x.check = { state: "undone", problems: x.check.problems };
  dropResults(w, name);
  diagOf(w).delete(name);
  draw();
}
/** Takes the fixed case from a suggestion's early diagnosis, keeping its name; Undo brings the old one back. */
function takeFixedCase(w: Workspace, name: string) {
  const x = adviceOf(w).add.find((y) => y.name === name);
  const d = diagOf(w).get(name)?.d;
  if (!x || !d?.fixCase || testing) return;
  const before = { input: x.input, expect: x.expect };
  x.input = d.fixCase.input;
  x.expect = d.fixCase.expect;
  x.check = { state: "fixed", problems: [d.summary], before };
  dropResults(w, name);
  diagOf(w).delete(name);
  draw();
}
async function keepSuggestion(w: Workspace, name: string) {
  const a = adviceOf(w);
  const x = a.add.find((y) => y.name === name);
  if (!x) return;
  // Only the case itself goes to the tests file, never the check's notes.
  const c = { name: x.name, input: x.input, expect: x.expect };
  await changeSuite(w, "kept a suggested test case", (t) => appendCase(t, c), (f) => folderAppendCase(f, c));
  a.add = a.add.filter((y) => y !== x);
  const u = uiOf(w);
  if (u.sel.delete("s:" + name)) u.sel.add("c:" + name);
  if (u.active === "s:" + name) u.active = "c:" + name;
  draw();
}
function discardSuggestion(w: Workspace, name: string) {
  const a = adviceOf(w);
  a.add = a.add.filter((y) => y.name !== name);
  const u = uiOf(w);
  u.sel.delete("s:" + name);
  if (u.active === "s:" + name) u.active = "";
  dropResults(w, name);
  diagOf(w).delete(name);
  draw();
}
async function retire(w: Workspace, r: Retire) {
  await changeSuite(
    w,
    r.kind === "case" ? "removed a test case" : "removed a trigger test",
    (t) => (r.kind === "case" ? removeCase(t, r.name) : removeTrigger(t, r.name)),
    (f) => (r.kind === "case" ? folderRemoveCase(f, r.name) : folderRemoveTrigger(f, r.name)),
  );
  const a = adviceOf(w);
  a.retire = a.retire.filter((x) => x !== r);
  const u = uiOf(w);
  if (r.kind === "case") {
    u.sel.delete("c:" + r.name);
    if (u.active === "c:" + r.name) u.active = "";
  }
  draw();
}
/** Hands a case to the assistant: fills in the question box without sending. */
function askAboutCase(c: Pick<Case, "name" | "input" | "expect">, d?: Diagnosis) {
  const where = "dir" in c && c.dir ? `evals/${c.dir}/` : "";
  question = `Help me with this test case${where ? ` (${where})` : ""}${d ? `. The test diagnosis says: ${d.summary}` : ""}\n\n\`\`\`yaml\n${caseYaml(c)}\n\`\`\`\n${caseContext(c as Case)}\n`;
  if (!s.assistant) {
    s.assistant = true;
    changed();
  } else draw();
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Ask the assistant"]')?.focus());
}
const pct = (n: number | null | undefined) => (n == null ? "—" : Math.round(n * 100) + "%");
const rateClass = (n: number) => (n >= 1 ? "all" : n <= 0 ? "none" : "some");
const lines = (v: string) =>
  v
    .split(/\n|,/)
    .map((x) => x.trim())
    .filter(Boolean);
/** One result cell: the share of runs that passed, or its live state. */
/** A gain in pass rate as signed points: "+67", "−10", "±0". */
const points = (d: number) => {
  const n = Math.round(d * 100);
  return n > 0 ? "+" + n : n < 0 ? "−" + -n : "±0";
};
function Cell(props: { cell: string; runs: number; na?: boolean; rate: number | null; errors: number; base?: number | null; skipped?: number }) {
  const { rate, base } = props;
  const main = <RateCell {...props} />;
  if (base === undefined || props.na || rate == null || (testing?.pending.get(props.cell) ?? 0) > 0) return main;
  const d = base == null ? null : rate - base;
  return (
    <span className="arms">
      {main}
      <small className="muted" title="Pass rate without the skill">
        {pct(base)}
      </small>
      <small className={d == null ? "muted" : d > 0 ? "good" : d < 0 ? "bad" : "muted"} title="How much the skill adds">
        {d == null ? "—" : points(d)}
      </small>
    </span>
  );
}
function RateCell({ cell, runs, na, rate, errors, skipped }: { cell: string; runs: number; na?: boolean; rate: number | null; errors: number; skipped?: number }) {
  if (na) return <span className="rate na" title="Mocked tools run on the Anthropic API only">n/a</span>;
  if ((testing?.pending.get(cell) ?? 0) > 0)
    return testing!.started.has(cell) ? (
      <span className="rate running" title="Running">…</span>
    ) : (
      <span className="rate queued" title="Waiting to run">–</span>
    );
  const skip = skipped ? `${skipped} runs skipped: the test looked wrong` : undefined;
  if (rate == null)
    return errors ? (
      <span className="rate none" title={`${errors} run${errors === 1 ? "" : "s"} couldn't complete`}>!</span>
    ) : (
      <span className="rate empty" title={skip ?? (runs ? "" : "Not run yet")}>—</span>
    );
  return (
    <span className={"rate " + rateClass(rate)} title={skip}>
      {pct(rate)}
    </span>
  );
}
const CAUSE: Record<string, [string, string]> = { test: ["TEST", "The test is wrong"], skill: ["SKILL", "The skill is wrong"], both: ["BOTH", "Partly the test, partly the skill"] };
function Verdict({ v }: { v: string }) {
  return (
    <span className={"verdict " + v} title={CAUSE[v][1]}>
      {CAUSE[v][0]}
    </span>
  );
}
/** One case's YAML against another's, as - and + lines. */
function CaseDiff({ from, to }: { from: Pick<Case, "name" | "input" | "expect">; to: Pick<Case, "name" | "input" | "expect"> }) {
  return (
    <pre className="diff">
      {diffLines(caseYaml(from), caseYaml(to)).map((o, j) => (
        <span key={j} className={o.type}>
          {(o.type === "add" ? "+ " : o.type === "del" ? "- " : "  ") + o.text + "\n"}
        </span>
      ))}
    </pre>
  );
}
/** A suggestion's line from the check before a run, under its status in the Diagnosis column. */
function CheckLine({ w, x }: { w: Workspace; x: Suggested }) {
  const k = x.check;
  if (!k) return null;
  if (k.state === "ok") return <span className="muted">✓ Checked</span>;
  if (k.state === "unchecked")
    return (
      <div className="row">
        <span className="warn" title={k.error}>
          Not checked
        </span>
        <button className="small" disabled={adviceOf(w).busy || !!testing} onClick={() => void checkSuggestions(w, [x.name])}>
          Check again
        </button>
      </div>
    );
  const title = k.problems.join("\n");
  if (k.state === "fixed")
    return (
      <div className="row">
        <span className="good" title={title}>
          Fixed by the check
        </span>
        {k.before && (
          <button className="small" disabled={!!testing} onClick={() => undoCheck(w, x.name)}>
            Undo
          </button>
        )}
      </div>
    );
  return k.state === "flagged" ? (
    <span className="warn" title={title}>
      Check found a problem
    </span>
  ) : (
    <span className="muted" title={title}>
      Original kept
    </span>
  );
}
/** "What the check found", on a suggestion's Why tab. */
function CheckFound({ w, x }: { w: Workspace; x: Suggested }) {
  const k = x.check;
  if (!k) return null;
  const list = (ps: string[]) => (
    <ul>
      {ps.map((p, i) => (
        <li key={i}>{p}</li>
      ))}
    </ul>
  );
  return (
    <>
      <h4>What the check found</h4>
      {k.state === "ok" ? (
        <p>No problems found.</p>
      ) : k.state === "unchecked" ? (
        <>
          <p className="warn">Couldn't check this case: {k.error}</p>
          <button disabled={adviceOf(w).busy || !!testing} onClick={() => void checkSuggestions(w, [x.name])}>
            Check again
          </button>
        </>
      ) : (
        <>
          {list(k.problems)}
          {k.state === "fixed" && k.before && (
            <>
              <p>The check changed the case:</p>
              <CaseDiff from={{ name: x.name, ...k.before }} to={x} />
              <button disabled={!!testing} onClick={() => undoCheck(w, x.name)}>
                Undo the fix
              </button>
            </>
          )}
          {k.state === "flagged" && <p className="muted">The check couldn't fix it. Edit it on the Case tab, or discard it.</p>}
          {k.state === "undone" && <p className="muted">You kept the advisor's original.</p>}
        </>
      )}
    </>
  );
}
function SetupsPanel({ w, suite, text }: { w: Workspace; suite: Suite | null; text: string }) {
  const u = uiOf(w);
  const configs: Config[] = suite?.configs.length ? suite.configs : [{ model: w.target ?? s.assistantModel }];
  const runs = suite?.runs ?? 3;
  const update = (next: Config[], r = runs) =>
    void changeSuite(w, "changed test settings", (t) => setConfigs(t || text || TEMPLATE, next, r), (f) => folderSetConfigs(f, next, r));
  const last = new Map((testResults.get(w.id)?.results ?? []).map((r) => [cfgKey(r.config), summarize(r).cost]));
  const perPass = (c: Config) => {
    const each = last.get(cfgKey(c));
    if (each == null || !suite) return "—";
    return money(each * runCount(w, suite, suite.cases.map((x) => "c:" + x.name), [c]));
  };
  const on = configs.filter((c) => !c.off);
  const total = suite ? runCount(w, suite, rowKeys(w, suite, true), on) : 0;
  return (
    <>
      <div className="backdrop" onClick={() => ((u.gear = false), draw())} />
      <div className="setups-panel" role="dialog" aria-label="Setups">
        <div className="row">
          <h3>Setups</h3>
          <button aria-label="Close" title="Close" onClick={() => ((u.gear = false), draw())}>
            <X size={14} />
          </button>
        </div>
        <p className="hint">Each case runs on every setup that's on. Untick one to skip it without losing it.</p>
        <table>
          <thead>
            <tr>
              <th scope="col">On</th>
              <th scope="col">Model</th>
              <th scope="col">Effort</th>
              <th scope="col">Runs through</th>
              <th scope="col">Per pass</th>
              <th scope="col">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {configs.map((c, i) => {
              const prof = profileOf(c.model);
              const via = routeOf(c.model);
              return (
                <tr key={i}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={"Use setup " + (i + 1)}
                      checked={!c.off}
                      onChange={(e) => update(configs.map((x, j) => (j === i ? { ...x, off: !e.target.checked || undefined } : x)))}
                    />
                  </td>
                  <td>
                    <select
                      aria-label={"Model " + (i + 1)}
                      value={c.model}
                      onChange={(e) => update(configs.map((x, j) => (j === i ? { model: e.target.value, off: x.off } : x)))}
                    >
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {prof && prof.effort?.length > 0 ? (
                      <select
                        aria-label={"Effort " + (i + 1)}
                        value={c.effort ?? ""}
                        onChange={(e) => update(configs.map((x, j) => (j === i ? { ...x, effort: e.target.value || undefined } : x)))}
                      >
                        <option value="">default ({prof.defaultEffort})</option>
                        {prof.effort.map((e) => (
                          <option key={e} value={e}>
                            {e}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    {prof && !ready_providers.includes(prof.provider) ? (
                      <small className="warn">needs setup</small>
                    ) : (
                      <>
                        {via ? ROUTE_LABEL[via] ?? "Anthropic API" : "…"}
                        {via && via !== "anthropic" && suite && (suite.tools.length > 0 || suite.mocks.length > 0 || suite.cases.some((x) => x.mocks.length)) && (
                          <small className="warn">no mocked tools</small>
                        )}
                      </>
                    )}
                  </td>
                  <td className="n">{perPass(c)}</td>
                  <td>
                    {configs.length > 1 && (
                      <button aria-label={"Remove setup " + (i + 1)} title="Remove" onClick={() => update(configs.filter((_, j) => j !== i))}>
                        <X size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row">
          <button onClick={() => update([...configs, { model: configs.at(-1)!.model }])}>
            <Plus size={14} /> Add a setup
          </button>
          <span className="grow" />
          <label className="field inline">
            <span>Runs per case</span>
            <input
              type="number"
              min={1}
              max={20}
              aria-label="Runs per case"
              value={runs}
              onChange={(e) => update(configs, Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
            />
          </label>
        </div>
        <div className="row foot">
          <span className="grow">
            <b>{total} runs</b> a full pass on {on.length} setup{on.length === 1 ? "" : "s"}
            <small className="muted">Judging rubrics uses the assistant's model; that isn't counted.</small>
          </span>
          <button className="primary" onClick={() => ((u.gear = false), draw())}>
            Done
          </button>
        </div>
      </div>
    </>
  );
}
function CaseForm({ w, c, suggested }: { w: Workspace; c: Case; suggested: boolean }) {
  const save = (next: Case) => {
    if (suggested) {
      const a = adviceOf(w);
      const x = a.add.find((y) => y.name === c.name);
      if (x) {
        Object.assign(x, { name: next.name, input: next.input, expect: next.expect });
        // After the user's own edit, Undo can't go back past it.
        if (x.check?.state === "fixed") delete x.check.before;
      }
      const u = uiOf(w);
      if (u.active === "s:" + c.name) u.active = "s:" + next.name;
      return draw();
    }
    const edit: CaseEdit = { name: next.name, input: next.input, expect: next.expect, ...(folderMode(w) ? { files: next.files ?? {}, skills: next.skills ?? [] } : {}) };
    void changeSuite(w, "edited a test case", (t) => replaceCase(t, c.name, next), (f) => folderReplaceCase(f, c.name, edit)).then(() => {
      const u = uiOf(w);
      if (u.active === "c:" + c.name) u.active = "c:" + next.name;
      draw();
    });
  };
  const field = (label: string, value: string, change: (v: string) => Case, rows = 1) => {
    const id = "case-" + label.replace(/\W+/g, "-").toLowerCase();
    const props = {
      id,
      defaultValue: value,
      key: c.name + "|" + value,
      onBlur: (e: { target: { value: string } }) => e.target.value !== value && save(change(e.target.value)),
    };
    return (
      <label className="field" htmlFor={id}>
        <span>{label}</span>
        {rows > 1 ? <textarea rows={rows} {...props} /> : <input {...props} />}
      </label>
    );
  };
  const e = c.expect;
  return (
    <div className="case-form">
      {field("Name", c.name, (v) => ({ ...c, name: v.trim() || c.name }))}
      {field("Sends", c.input, (v) => ({ ...c, input: v }), 4)}
      {field("Must include (one per line)", (e.includes ?? []).join("\n"), (v) => ({ ...c, expect: { ...e, includes: lines(v) } }), 2)}
      {field("Must avoid (one per line)", (e.excludes ?? []).join("\n"), (v) => ({ ...c, expect: { ...e, excludes: lines(v) } }), 2)}
      {field("Judge passes it when", e.rubric ?? "", (v) => ({ ...c, expect: { ...e, rubric: v.trim() || undefined } }), 2)}
      {e.equals !== undefined && field("Exact answer", e.equals, (v) => ({ ...c, expect: { ...e, equals: v } }), 2)}
      <p className="hint">
        {suggested ? "Changes stay with the suggestion until you keep it." : "Changes are saved to the tests file when you leave a field."}
        {c.mocks.length > 0 && (c.dir ? ` Its mocks are edited in evals/${c.dir}/drskilz.yaml.` : " Its mocks are edited in the tests file.")}
      </p>
      {!suggested && c.dir && <CaseExtras w={w} c={c} save={save} />}
    </div>
  );
}
/** A case folder's graders beyond the plain checks, its fixture files and the other skills it can use. */
function CaseExtras({ w, c, save }: { w: Workspace; c: Case; save: (next: Case) => void }) {
  const dir = `evals/${c.dir}/`;
  const files = Object.entries(c.files ?? {});
  const setFiles = (next: [string, string][]) =>
    save({ ...c, files: Object.fromEntries(next.filter(([d, f]) => d.trim() && f.trim()).map(([d, f]) => [d.trim(), { from: f.trim() }])) });
  const addGrader = async () => {
    let rel = dir + "graders/new-grader.md";
    for (let i = 2; skillRels(w).has(rel); i++) rel = dir + `graders/new-grader-${i}.md`;
    await writeChanges(w, { [rel]: joinFront({ type: "regex", pattern: "text the answer must contain", flags: "i" }, "") }, "added a grader");
    void openFile(join(w.root, rel));
  };
  return (
    <div className="case-extras">
      <div className="row">
        <h4>Graders</h4>
        <span className="grow" />
        <button className="small" onClick={() => void openFile(join(w.root, dir + "prompt.md"))}>
          Open case folder
        </button>
      </div>
      {c.graders?.length ? (
        <ul className="grader-list">
          {c.graders.map((g) => (
            <li key={g.file}>
              <span className="tag">{g.type}</span>{" "}
              <button className="link" onClick={() => void openFile(join(w.root, dir + "graders/" + g.file))}>
                {g.file}
              </button>{" "}
              <small className="muted">
                {String(g.options.pattern ?? g.options.tool ?? (g.body || "").slice(0, 60))}
                {g.arm ? ` · ${g.arm}` : ""}
                {["file_exists", "baseline"].includes(g.type) ? " · not run in Dr Skilz" : ""}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Only the checks above. Add a grader for tool use, tool order or a custom regex.</p>
      )}
      <button className="small" onClick={() => void addGrader()}>
        <Plus size={12} /> Add grader
      </button>
      <h4>
        Fixture files <span className="tag drskilz">Dr Skilz only</span>
      </h4>
      <p className="hint">Written over the skill's own files for this case's runs. Sources are files below evals/, such as files/sample-answers.md.</p>
      {files.map(([dest, src], i) => (
        <div className="row fixture-row" key={dest + i}>
          <input
            aria-label={"Fixture destination " + (i + 1)}
            defaultValue={dest}
            placeholder="references/answers.md"
            onBlur={(e) => e.target.value !== dest && setFiles(files.map(([d, f], j) => [j === i ? e.target.value : d, "from" in f ? f.from : ""]))}
          />
          <span aria-hidden="true">←</span>
          <input
            aria-label={"Fixture source " + (i + 1)}
            defaultValue={"from" in src ? src.from : ""}
            placeholder="files/sample-answers.md"
            disabled={"content" in src}
            title={"content" in src ? "Inline content: edit it in drskilz.yaml" : ""}
            onBlur={(e) => setFiles(files.map(([d, f], j) => [d, j === i ? e.target.value : "from" in f ? f.from : ""]))}
          />
          <button aria-label={"Remove fixture " + (i + 1)} title="Remove" onClick={() => setFiles(files.filter((_, j) => j !== i).map(([d, f]) => [d, "from" in f ? f.from : ""]))}>
            <X size={12} />
          </button>
        </div>
      ))}
      <button className="small" onClick={() => setFiles([...files.map(([d, f]) => [d, "from" in f ? f.from : ""] as [string, string]), ["references/answers.md", "files/answers.md"]])}>
        <Plus size={12} /> Add fixture file
      </button>
      <h4>
        Other skills <span className="tag drskilz">Dr Skilz only</span>
      </h4>
      <label className="field">
        <span>Skill folders, one per line (copied into each run as skills/&lt;name&gt;/)</span>
        <textarea
          rows={2}
          key={(c.skills ?? []).join("|")}
          defaultValue={(c.skills ?? []).join("\n")}
          placeholder="../other-skill"
          onBlur={(e) => e.target.value !== (c.skills ?? []).join("\n") && save({ ...c, skills: lines(e.target.value) })}
        />
      </label>
      <p className="hint">To stand in for another skill, add a fixture file that replaces skills/&lt;name&gt;/SKILL.md.</p>
    </div>
  );
}
function RunsList({ w, name, configs }: { w: Workspace; name: string; configs: Config[] }) {
  const t = testResults.get(w.id);
  const by = new Map((t?.results ?? []).map((r) => [cfgKey(r.config), r]));
  return (
    <div className="runs-list">
      {configs.map((cfg) => {
        const cr = by.get(cfgKey(cfg))?.cases.find((x) => x.name === name);
        return (
          <div className="runs-setup" key={cfgKey(cfg)}>
            <h4>
              {setupName(cfg)} <span className="muted">{cr?.na ? "can't run here" : pct(passRate(cr?.runs ?? []))}</span>
            </h4>
            {cr?.skipped ? <p className="muted">{cr.skipped} runs were skipped because the test looked wrong.</p> : null}
            {!cr?.runs.length ? (
              cr?.skipped ? null : <p className="muted">{cr?.na ? "Mocked tools run on the Anthropic API only." : "Not run yet."}</p>
            ) : (
              cr.runs.map((x, i) => {
                const calls = toolCalls(x.tools);
                return (
                  <details key={i}>
                    <summary>
                      <span className={x.ok ? "good" : "bad"}>{x.ok ? "✓" : "✗"}</span> Run {i + 1}
                      {x.error ? <span className="bad"> · {x.error}</span> : <span className="muted"> · {(x.ms / 1000).toFixed(1)}s</span>}
                    </summary>
                    {x.checks.map((k, j) => (
                      <p key={j} className={k.ok ? "muted" : "bad"}>
                        {k.ok ? "✓" : "✗"} {k.label}
                      </p>
                    ))}
                    {x.warnings?.map((m, j) => (
                      <p key={j} className="warn tool-warn">
                        ⚠ {m}
                      </p>
                    ))}
                    {calls.length > 0 && (
                      <div className="tool-calls compact">
                        <small className="muted">Tool calls:</small>
                        <ul>
                          {calls.map((k, j) => (
                            <li key={j}>
                              <code>{k.name}</code> <span className="muted">{shortInput(k.input)}</span> <ToolTags call={k} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {x.text && <pre>{x.text.slice(0, 4000)}</pre>}
                  </details>
                );
              })
            )}
          </div>
        );
      })}
    </div>
  );
}
function Inspector({ w, suite, configs, triggersOn }: { w: Workspace; suite: Suite; configs: Config[]; triggersOn: boolean }) {
  const u = uiOf(w);
  const key = u.active;
  const close = () => ((u.active = ""), draw());
  const head = (sub: string, title: string, tabs: string[]) => {
    const tab = tabs.includes(u.tab) ? u.tab : tabs[0];
    return {
      tab,
      el: (
        <div className="inspector-head">
          <div className="row">
            <small className={key.startsWith("s:") ? "suggested-note" : "muted"}>{sub}</small>
            <span className="grow" />
            <button aria-label="Close" title="Close" onClick={close}>
              <X size={14} />
            </button>
          </div>
          <h3>{title}</h3>
          <div className="tabs" role="tablist">
            {tabs.map((x) => (
              <button key={x} role="tab" aria-selected={x === tab} onClick={() => ((u.tab = x), draw())}>
                {x}
              </button>
            ))}
          </div>
        </div>
      ),
    };
  };
  if (key === "t") {
    const t = testResults.get(w.id);
    const { el } = head("Trigger tests", "Does the description pick the skill?", ["Prompts"]);
    const retiring = adviceOf(w).retire.filter((r) => r.kind === "trigger");
    return (
      <aside className="inspector" aria-label="Trigger tests">
        {el}
        <div className="body">
          {!triggersOn && <p className="warn">Trigger tests need a description in SKILL.md's frontmatter to run.</p>}
          <ul className="trigger-list">
            {suite.triggers.map((tr) => {
              const r = retiring.find((x) => x.name === tr.prompt);
              return (
                <li key={tr.prompt}>
                  <div>
                    <strong>{tr.should === "use" ? "Should use" : "Should skip"}:</strong> {tr.prompt}
                  </div>
                  <div className="row">
                    {(t?.results ?? []).map((res) => {
                      const x = res.triggers.find((y) => y.prompt === tr.prompt);
                      const ok = x?.picks.filter((p) => p === (tr.should === "use")).length ?? 0;
                      return (
                        <small key={cfgKey(res.config)} className="muted">
                          {setupName(res.config)}: {x?.picks.length ? `${ok}/${x.picks.length}` : "—"}
                        </small>
                      );
                    })}
                  </div>
                  {r && (
                    <div className="row">
                      <small className="warn">Advisor: {r.why}</small>
                      <button className="small" onClick={() => void retire(w, r)}>
                        Remove
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="hint">Add or edit trigger tests in the tests file.</p>
        </div>
      </aside>
    );
  }
  const sug = key.startsWith("s:");
  const name = key.slice(2);
  const c = sug ? suggestedCases(w).find((x) => x.name === name) : suite.cases.find((x) => x.name === name);
  if (!c) return null;
  if (sug) {
    const x = adviceOf(w).add.find((y) => y.name === name)!;
    const { tab, el } = head("Suggested by the test advisor", c.name, ["Why", "Case", "Runs"]);
    const rates = (testResults.get(w.id)?.results ?? []).map((r) => passRate(r.cases.find((y) => y.name === name)?.runs ?? []));
    const ran = rates.some((r) => r != null);
    const gap = rates.some((r) => r != null && r < 1);
    const early = diagOf(w).get(name)?.d;
    return (
      <aside className="inspector" aria-label={"Suggested case " + c.name}>
        {el}
        <div className="body">
          {tab === "Why" && (
            <>
              <h4>Why it was suggested</h4>
              <p>{x.why || "It covers something the other cases don't."}</p>
              <h4>What the last run showed</h4>
              <p>
                {!ran
                  ? "It hasn't run yet. Tick it and press Run to see whether it catches anything."
                  : gap
                    ? "It fails on some setups, so it catches a real gap: worth keeping."
                    : "It passes on every setup, so it may not add much."}
              </p>
              <CheckFound w={w} x={x} />
              {early && (
                <>
                  <h4>What the run showed</h4>
                  <div className="row">
                    <Verdict v={early.verdict} />
                    <strong>{CAUSE[early.verdict][1]}</strong>
                  </div>
                  <p>{early.summary}</p>
                  {early.groups.map((g, j) => (
                    <div key={j} className="diag-group">
                      <div className="row">
                        <Verdict v={g.cause} />
                        <strong>{g.setups.join(", ")}</strong>
                      </div>
                      <p>{g.why}</p>
                    </div>
                  ))}
                  {early.fixCase && (
                    <>
                      <h4>Suggested change to the case</h4>
                      <CaseDiff from={c} to={{ ...early.fixCase, name: c.name }} />
                      <button className="primary" disabled={!!testing} onClick={() => takeFixedCase(w, name)}>
                        Use the fixed case
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
          {tab === "Case" && <CaseForm w={w} c={c} suggested />}
          {tab === "Runs" && <RunsList w={w} name={name} configs={configs} />}
          <div className="row">
            <button className="primary keep" onClick={() => void keepSuggestion(w, name)}>
              Keep: add to my tests
            </button>
            <button onClick={() => discardSuggestion(w, name)}>Discard</button>
            <button onClick={() => askAboutCase(c)}>Ask the assistant</button>
          </div>
        </div>
      </aside>
    );
  }
  const st = diagOf(w).get(name);
  const failing = (testResults.get(w.id)?.results ?? []).some((r) => r.cases.find((y) => y.name === name)?.runs.some((y) => !y.ok && !y.error));
  const tabs = st || failing ? ["Diagnosis", "Case", "Runs"] : ["Case", "Runs"];
  const i = suite.cases.indexOf(c);
  const { tab, el } = head(`Case ${i + 1} of ${suite.cases.length}`, c.name, tabs);
  const d = st?.d;
  return (
    <aside className="inspector" aria-label={"Case " + c.name}>
      {el}
      <div className="body">
        {tab === "Diagnosis" &&
          (st?.busy ? (
            <p className="muted">Reading the failing runs…</p>
          ) : st?.error ? (
            <>
              <p className="bad">{st.error}</p>
              <button onClick={() => void diagnose(w, name)}>Try again</button>
            </>
          ) : !d ? (
            <>
              <p className="muted">Not diagnosed yet.</p>
              <button onClick={() => void diagnose(w, name)}>Diagnose</button>
            </>
          ) : (
            <>
              <div className="row">
                <Verdict v={d.verdict} />
                <strong>{CAUSE[d.verdict][1]}</strong>
              </div>
              <p>{d.summary}</p>
              {d.groups.map((g, j) => (
                <div key={j} className="diag-group">
                  <div className="row">
                    <Verdict v={g.cause} />
                    <strong>{g.setups.join(", ")}</strong>
                  </div>
                  <p>{g.why}</p>
                </div>
              ))}
              {d.fixCase && (
                <>
                  <h4>Suggested change to the case</h4>
                  <pre className="diff">
                    {diffLines(caseYaml(c), caseYaml(d.fixCase))
                      .map((o, j) => (
                        <span key={j} className={o.type}>
                          {(o.type === "add" ? "+ " : o.type === "del" ? "- " : "  ") + o.text + "\n"}
                        </span>
                      ))}
                  </pre>
                </>
              )}
              {d.fixSkill && (
                <>
                  <h4>Suggested addition to {mainRel(w)}</h4>
                  {d.fixSkill.after && <p className="hint">After the line “{d.fixSkill.after}”</p>}
                  <pre className="diff">
                    {d.fixSkill.add.split("\n").map((l, j) => (
                      <span key={j} className="add">
                        {"+ " + l + "\n"}
                      </span>
                    ))}
                  </pre>
                </>
              )}
              <div className="row">
                {(d.fixCase || d.fixSkill) && (
                  <button className="primary" disabled={!!testing} onClick={() => void applyFix(w, name)}>
                    Apply &amp; rerun this case
                  </button>
                )}
                <button onClick={() => askAboutCase(c, d)}>Ask the assistant</button>
                <button onClick={() => ((st!.dismissed = true), (u.tab = "Case"), draw())}>Dismiss</button>
              </div>
            </>
          ))}
        {tab === "Case" && <CaseForm w={w} c={c} suggested={false} />}
        {tab === "Runs" && <RunsList w={w} name={name} configs={configs} />}
      </div>
    </aside>
  );
}
function TestsView({ w }: { w: Workspace }) {
  const text = suiteText(w);
  const folders = folderMode(w);
  const { suite, problem } = suiteOf(w);
  const arms = baselineOn(w, suite);
  const where = folders ? "evals/ (a folder per case)" : evalsRel(w);
  const u = uiOf(w);
  const t = testResults.get(w.id);
  const configs = activeConfigs(w, suite);
  const allConfigs: Config[] = suite?.configs.length ? suite.configs : configs;
  const skillDoc = w.docs.find((d) => relOf(w, d) === "SKILL.md");
  const triggersOn = w.kind !== "prompt" && (!skillDoc || !!frontmatter(skillDoc.text).description);
  const a = adviceOf(w);
  const sug = suggestedCases(w);
  const keys = suite ? rowKeys(w, suite, triggersOn) : [];
  for (const k of [...u.sel]) if (!keys.includes(k)) u.sel.delete(k);
  const sel = keys.filter((k) => u.sel.has(k));
  const allRuns = suite ? runCount(w, suite, keys, configs) : 0;
  const selRuns = suite ? runCount(w, suite, sel, configs) : 0;
  const byCfg = (c: Config) => t?.results.find((r) => cfgKey(r.config) === cfgKey(c));
  const kept = keptResults(t?.results ?? [], suite);
  const summaries = configs.map((c) => {
    const r = kept.find((x) => cfgKey(x.config) === cfgKey(c));
    return r && r.cases.some((x) => x.runs.length) ? summarize(r) : null;
  });
  const top = Math.max(0, ...summaries.map((x) => x?.pass ?? 0));
  const bestI = summaries
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => x && x.pass >= top && x.cost != null)
    .sort((p, q) => p.x!.cost! - q.x!.cost!)[0]?.i;
  const errors = (t?.results ?? []).reduce((n, r) => n + summarize(r).errors, 0);
  const diags = diagOf(w);
  const counts = { test: 0, skill: 0 };
  for (const c of suite?.cases ?? []) {
    const d = diags.get(c.name);
    if (d?.d && !d.dismissed) {
      if (d.d.verdict !== "skill") counts.test++;
      if (d.d.verdict !== "test") counts.skill++;
    }
  }
  const toggle = (k: string) => (u.sel.has(k) ? u.sel.delete(k) : u.sel.add(k), draw());
  const open = (k: string) => ((u.active = u.active === k ? "" : k), (u.tab = ""), draw());
  const runAll = () => {
    u.sel = new Set(keys);
    u.menu = false;
    void runTests(w);
  };
  const empty = folders ? !suite || (!suite.cases.length && !suite.triggers.length && !sug.length) : !text || (suite && !suite.cases.length && !suite.triggers.length && !sug.length);
  const oldFormat = !folders && w.kind !== "prompt" && !!text.trim();
  const caseRow = (c: Case, suggested: boolean) => {
    const k = (suggested ? "s:" : "c:") + c.name;
    const st = diags.get(c.name);
    const ret = a.retire.find((r) => r.kind === "case" && r.name === c.name);
    const running = configs.some((_, ci) => (testing?.pending.get(k + "|" + ci) ?? 0) > 0);
    const rates = configs.map((cfg) => byCfg(cfg)?.cases.find((x) => x.name === c.name));
    const errs = rates.reduce((n, r) => n + (r?.runs.filter((x) => x.error).length ?? 0), 0);
    const ran = rates.some((r) => r?.runs.some((x) => !x.error));
    const gap = rates.some((r) => !r?.na && passRate(r?.runs ?? []) != null && passRate(r!.runs)! < 1);
    const n = configs.filter((cfg) => canRun(suite!, c, cfg)).length * caseRuns(suite!, c) * (arms ? 2 : 1);
    const only = suggested || !folders ? [] : drskilzOnly(c, suite!);
    const checks =
      [
        c.expect.equals !== undefined && "exact answer",
        c.expect.includes?.length && `${c.expect.includes.length} must include`,
        c.expect.excludes?.length && `${c.expect.excludes.length} must avoid`,
        c.expect.rubric && "rubric",
        c.graders?.length && `${c.graders.length} other grader${c.graders.length === 1 ? "" : "s"}`,
        c.files && `${Object.keys(c.files).length} fixture file${Object.keys(c.files).length === 1 ? "" : "s"}`,
        c.skills && `${c.skills.length} other skill${c.skills.length === 1 ? "" : "s"}`,
        c.mocks.length && "mocked tools",
      ]
        .filter(Boolean)
        .join(" · ") || "no checks";
    return (
      <tr key={k} className={(suggested ? "suggested " : "") + (u.active === k ? "active" : "")}>
        <th scope="row">
          <div className="case-cell">
            <input type="checkbox" aria-label={"Select " + c.name} checked={u.sel.has(k)} onChange={() => toggle(k)} />
            <button className="case-name" onClick={() => open(k)}>
              {suggested && <span className="tag suggested">Suggested</span>}
              <strong>{c.name}</strong>{" "}
              {only.length > 0 && (
                <span className="tag drskilz" title={`Uses ${only.join(", ")}, which only Dr Skilz runs: the official claude plugin eval runner will run this case differently.`}>
                  {only.join(" · ")}
                </span>
              )}{" "}
              <small>
                {suggested ? (a.add.find((x) => x.name === c.name)?.why || checks) : checks} · {n} run{n === 1 ? "" : "s"}
              </small>
            </button>
          </div>
        </th>
        {configs.map((cfg, ci) => {
          const r = rates[ci];
          return (
            <td key={ci} className="c">
              <Cell
                cell={k + "|" + ci}
                runs={r?.runs.length ?? 0}
                na={r?.na ?? !canRun(suite!, c, cfg)}
                rate={passRate(r?.runs ?? [])}
                errors={r?.runs.filter((x) => x.error).length ?? 0}
                skipped={r?.skipped}
                {...(arms && !suggested ? { base: passRate(r?.without ?? []) } : {})}
              />
            </td>
          );
        })}
        <td className="diag">
          {suggested ? (
            <div className="stack">
              <span className={running ? "muted" : !ran ? "muted" : gap ? "good" : "warn"}>
                {running ? "Running…" : !ran ? "Not run yet" : gap ? "Catches a real gap" : "Passes everywhere: may not add much"}
              </span>
              {st?.d && !st.dismissed ? (
                <button className="diag-link" onClick={() => ((u.active = k), (u.tab = "Why"), draw())}>
                  <Verdict v={st.d.verdict} /> <span>{st.d.summary}</span>
                </button>
              ) : (
                (() => {
                  const x = a.add.find((y) => y.name === c.name);
                  return x ? <CheckLine w={w} x={x} /> : null;
                })()
              )}
              <div className="row">
                <button className="small keep" onClick={() => void keepSuggestion(w, c.name)}>
                  Keep
                </button>
                <button className="small" onClick={() => discardSuggestion(w, c.name)}>
                  Discard
                </button>
              </div>
            </div>
          ) : running ? (
            <span className="muted">Running…</span>
          ) : st?.busy ? (
            <span className="muted">Diagnosing…</span>
          ) : st?.d && !st.dismissed ? (
            <button className="diag-link" onClick={() => ((u.active = k), (u.tab = "Diagnosis"), draw())}>
              <Verdict v={st.d.verdict} /> <span>{st.d.summary}</span>
            </button>
          ) : st?.error ? (
            <span className="bad">Couldn't diagnose</span>
          ) : ret ? (
            <div className="row">
              <span className="warn" title={ret.why}>
                Low value: {ret.why}
              </span>
              <button className="small" onClick={() => void retire(w, ret)}>
                Remove
              </button>
            </div>
          ) : errs ? (
            <span className="warn">
              {errs} run{errs === 1 ? "" : "s"} couldn't complete
            </span>
          ) : null}
        </td>
      </tr>
    );
  };
  return (
    <div className="view tests" data-screen>
      <h2>Tests</h2>
      {suite && !empty ? (
        <p className="lede">
          {suite.cases.length} case{suite.cases.length === 1 ? "" : "s"}
          {triggersOn && suite.triggers.length ? ` and ${suite.triggers.length} trigger test${suite.triggers.length === 1 ? "" : "s"}` : ""} · {configs.length} setup
          {configs.length === 1 ? "" : "s"} · {suite.runs} run{suite.runs === 1 ? "" : "s"} each ·{" "}
          {runCount(w, suite, keys.filter((k) => !k.startsWith("s:")), configs)} runs in all{arms ? ", counting runs without the skill" : ""}. Tests live in {where}.
        </p>
      ) : (
        <p className="lede">
          Each case is a sample request and what a good answer looks like. Cases run several times on each model, so you can see
          how consistent, fast and cheap the {w.kind === "prompt" ? "prompt" : "skill"} is. Tests live in {where}.
        </p>
      )}
      {oldFormat && (
        <div className="convert-banner" role="status">
          <span>
            This skill's tests are in the old cases.yaml format. Case folders work with the official <code>claude plugin eval</code> runner too, and add
            fixture files, other skills and runs without the skill.
          </span>
          <button onClick={() => void convertTests(w)}>Convert to case folders</button>
        </div>
      )}
      {empty ? (
        <div className="empty-tests">
          <p>No tests yet.</p>
          {problem && <p className="bad">{problem}</p>}
          <div className="row">
            <button className="primary" disabled={drafting} onClick={() => void draftTests(w)}>
              {drafting ? "Drafting…" : "Draft tests with the assistant"}
            </button>
            <button onClick={() => void openSuite(w)}>{folders ? "Start with an example case" : "Open tests file"}</button>
          </div>
        </div>
      ) : (
        <>
          {problem && <p className="bad">{problem}</p>}
          <div className="tests-main">
            <div className="tests-table">
              {testing ? (
                <div className="live-panel" role="status">
                  <span className="live">
                    <i aria-hidden="true" /> Live · {testing.label} ·{" "}
                    {testing.paused ? "Paused for your choice" : `${testing.done} of ${testing.total} runs${testing.skipped ? ` · ${testing.skipped} skipped` : ""}`}
                  </span>
                  <progress value={testing.done} max={testing.total} aria-label="Test progress" />
                  {testing.partial && <small className="muted">Other rows show their last run</small>}
                  <button onClick={() => testing && ((testing.stop = true), draw())}>Stop</button>
                </div>
              ) : (
                <div className="run-bar">
                  <span className="count">
                    {sel.length} of {keys.length} selected
                  </span>
                  <div className="split">
                    <button className="primary" disabled={!(sel.length ? selRuns : allRuns)} onClick={() => (sel.length ? void runTests(w, sel) : runAll())}>
                      <Play size={13} /> {sel.length ? `Run selected · ${selRuns} runs` : `Run all · ${allRuns} runs`}
                    </button>
                    <button
                      className="primary caret"
                      aria-label="More run options"
                      aria-haspopup="menu"
                      aria-expanded={u.menu}
                      onClick={() => ((u.menu = !u.menu), draw())}
                    >
                      <ChevronDown size={14} />
                    </button>
                    {u.menu && (
                      <>
                        <div className="backdrop" onClick={() => ((u.menu = false), draw())} />
                        <div className="menu" role="menu">
                          <button role="menuitem" disabled={!sel.length} onClick={() => void runTests(w, sel)}>
                            <strong>Run selected</strong>
                            <small>
                              {sel.length} row{sel.length === 1 ? "" : "s"} · {selRuns} runs
                            </small>
                          </button>
                          <button role="menuitem" onClick={runAll}>
                            <strong>Run all</strong>
                            <small>Ticks every row first · {allRuns} runs</small>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                  {sel.length > 0 && <button onClick={() => (u.sel.clear(), draw())}>Clear</button>}
                </div>
              )}
              {testError && <p className="bad">{testError}</p>}
              <div className="matrix-wrap">
                {u.gear && <SetupsPanel w={w} suite={suite} text={text} />}
                <div className="scroll-x">
                  <table className="matrix">
                  <thead>
                    <tr>
                      <th scope="col" className="corner">
                        <div className="row">
                          <button className="gear" aria-label="Setups" aria-expanded={u.gear} onClick={() => ((u.gear = !u.gear), draw())}>
                            <Settings size={14} /> {configs.length} setup{configs.length === 1 ? "" : "s"} · {suite?.runs ?? 3} runs
                          </button>{" "}
                          <span>Case</span>
                        </div>
                      </th>
                      {configs.map((c, i) => (
                        <th scope="col" key={i} className={"c" + (bestI === i && configs.length > 1 ? " best" : "")}>
                          {profileOf(c.model)?.name ?? c.model}{" "}
                          <small>{c.effort ?? (profileOf(c.model)?.effort?.length ? "default effort" : "")}</small>
                          {arms && <small className="arms-head">with · without · gain</small>}
                        </th>
                      ))}
                      <th scope="col" className="diag">
                        Diagnosis
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {suite?.cases.map((c) => caseRow(c, false))}
                    {suite && suite.triggers.length > 0 && w.kind !== "prompt" && (
                      <tr className={u.active === "t" ? "active" : ""}>
                        <th scope="row">
                          <div className="case-cell">
                            <input
                              type="checkbox"
                              aria-label="Select trigger tests"
                              disabled={!triggersOn}
                              checked={u.sel.has("t")}
                              onChange={() => toggle("t")}
                            />
                            <button className="case-name" onClick={() => open("t")}>
                              <strong>Trigger tests</strong>{" "}
                              <small>
                                {suite.triggers.filter((x) => x.should === "use").length} use · {suite.triggers.filter((x) => x.should === "skip").length} skip ·{" "}
                                {suite.triggers.length * suite.runs * configs.length} runs
                              </small>
                            </button>
                          </div>
                        </th>
                        {configs.map((c, ci) => {
                          const tr = byCfg(c)?.triggers ?? [];
                          const picks = tr.flatMap((x) => x.picks.map((p) => p === (x.should === "use")));
                          return (
                            <td key={ci} className="c">
                              <Cell
                                cell={"t|" + ci}
                                runs={picks.length}
                                rate={picks.length ? picks.filter(Boolean).length / picks.length : null}
                                errors={tr.reduce((n, x) => n + (x.errors?.length ?? 0), 0)}
                              />
                            </td>
                          );
                        })}
                        <td className="diag">
                          {!triggersOn ? (
                            <span className="warn">Need a description in SKILL.md's frontmatter to run.</span>
                          ) : a.retire.some((r) => r.kind === "trigger") ? (
                            <button className="diag-link" onClick={() => open("t")}>
                              <span className="warn">
                                Advisor: {a.retire.filter((r) => r.kind === "trigger").length} to retire
                              </span>
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    )}
                    {sug.map((c) => caseRow(c, true))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">
                        <div className="lines">
                          <b>Pass rate</b> {arms && <span>Gain from the skill</span>} <span>Avg cost per run</span> <span>Avg time</span> <i>kept cases only</i>
                        </div>
                      </th>
                      {configs.map((c, i) => {
                        const sm = summaries[i];
                        return (
                          <td key={i} className={"c" + (bestI === i && configs.length > 1 ? " best" : "")}>
                            <div className="lines">
                              <b className={sm ? (sm.pass >= 0.9 ? "good" : sm.pass >= 0.6 ? "warn" : "bad") : ""}>{pct(sm?.pass)}</b>{" "}
                              {arms && <span>{(() => {
                                const r = kept.find((x) => cfgKey(x.config) === cfgKey(c));
                                const d = r ? meanDelta(r) : null;
                                return d == null ? "—" : points(d) + " avg";
                              })()}</span>}{" "}
                              <span>{sm ? money(sm.cost) : "—"}</span> <span>{sm ? sm.time.toFixed(1) + "s" : "—"}</span>{" "}
                              <i className="good">{bestI === i && configs.length > 1 ? "best value" : " "}</i>
                            </div>
                          </td>
                        );
                      })}
                      <td className="diag">
                        <div className="lines">
                          <span>
                            {counts.test} test fix{counts.test === 1 ? "" : "es"}
                          </span>{" "}
                          <span>
                            {counts.skill} skill fix{counts.skill === 1 ? "" : "es"}
                          </span>{" "}
                          <span>{sug.length} to review</span>
                        </div>
                      </td>
                    </tr>
                  </tfoot>
                  </table>
                </div>
              </div>
              <div className="row">
                <button
                  onClick={() => {
                    const base = "New case";
                    let name = base,
                      n = 2;
                    while (suite?.cases.some((c) => c.name === name)) name = `${base} ${n++}`;
                    const blank = { name, input: "A realistic request", expect: { rubric: "What a good answer does" } };
                    void changeSuite(w, "added a test case", (t) => appendCase(t || text, blank), (f) => folderAppendCase(f, blank)).then(() => {
                      u.active = "c:" + name;
                      u.tab = "Case";
                      draw();
                    });
                  }}
                >
                  <Plus size={14} /> Add case
                </button>
                <button className="advise" disabled={a.busy} onClick={() => void suggestCases(w)}>
                  <Sparkles size={14} /> {a.busy ? (a.phase === "checking" ? "Checking…" : "Suggesting…") : "Suggest more cases"}
                </button>
                <button onClick={() => void openSuite(w)}>{folders ? "Open test settings" : "Open tests file"}</button>
                {sug.length > 0 && <small className="muted">Suggested cases aren't saved to your tests until you keep them.</small>}
              </div>
              {folders && w.kind !== "prompt" && suite && (
                <label className="baseline-switch">
                  <input
                    type="checkbox"
                    checked={suite.baseline !== false}
                    onChange={(e) => void changeSuite(w, e.target.checked ? "turned on runs without the skill" : "turned off runs without the skill", (t) => t, (f) => folderSetBaseline(f, e.target.checked))}
                  />{" "}
                  Also run each case without the skill, to show how much it helps (doubles the model calls)
                </label>
              )}
              {suite?.problems?.length ? (
                <div className="warn suite-problems">
                  <p>
                    {suite.problems.length} problem{suite.problems.length === 1 ? "" : "s"} in the test files; the cases they're in aren't run:
                  </p>
                  <ul>
                    {suite.problems.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {a.error && <p className={a.add.length || a.retire.length ? "bad" : "muted"}>{a.error}</p>}
              {errors > 0 && (
                <p className="warn">
                  {errors} runs couldn't complete and aren't counted in these numbers. Open a case's Runs to see why.
                </p>
              )}
              <p className="hint">
                Judging rubrics, checking suggested cases and diagnosing failures (after a run, or early when a test looks wrong) use the assistant's model; that cost
                isn't counted in the cost per run.
              </p>
            </div>
            {suite && u.active && <Inspector w={w} suite={suite} configs={configs} triggersOn={triggersOn} />}
          </div>
          {allConfigs.length > configs.length && (
            <p className="hint">
              {allConfigs.length - configs.length} setup{allConfigs.length - configs.length === 1 ? " is" : "s are"} off. Turn{" "}
              {allConfigs.length - configs.length === 1 ? "it" : "them"} on with the gear in the table's corner.
            </p>
          )}
        </>
      )}
    </div>
  );
}
// Run ----------------------------------------------------------------------
function ToolTags({ call: c }: { call: ToolCall }) {
  return (
    <>
      <span className={"tag " + (c.mocked ? "mocked" : "live")}>{c.mocked ? "mocked" : "live"}</span>
      {c.error && <span className="tag error">error</span>}
    </>
  );
}
const ROUTE_LABEL: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", openai: "OpenAI", ollama: "Ollama" };
/** Models whose provider is set up, for the Run page's picker. */
const runModels = () => profiles.filter((p) => ready_providers.includes(p.provider));
function runOf(w: Workspace): RunState {
  let st = runState.get(w.id);
  if (!st) {
    const ids = runModels().map((p) => p.id);
    const want = [w.target, s.assistantModel].find((m) => m && ids.includes(m)) ?? ids[0] ?? w.target ?? s.assistantModel;
    st = { input: "", model: want, effort: "", mode: "live", from: "", busy: false, error: "", log: [], startedAt: 0, attachments: [], attachWarn: [] };
    runState.set(w.id, st);
  }
  return st;
}
/** The provider a model's requests go through, looked up once per visit. */
function routeOf(model: string): string | undefined {
  const prof = profileOf(model);
  if (!prof) return undefined;
  const key = prof.provider + "|" + prof.id;
  if (!routes.has(key)) {
    routes.set(key, "");
    void call("route", prof.provider, prof.id)
      .then((r: string) => routes.set(key, r || prof.provider))
      .catch(() => routes.set(key, prof.provider))
      .finally(draw);
  }
  return routes.get(key) || undefined;
}
function suiteOf(w: Workspace): { suite: Suite | null; problem: string } {
  try {
    if (folderMode(w)) return { suite: parseFolder(suiteFiles(w)), problem: "" };
    return { suite: parseSuite(suiteText(w)), problem: "" };
  } catch (e) {
    return { suite: null, problem: errorText(e) };
  }
}
/** The risky tools a live run would offer: web_fetch, run_script when there are scripts, and declared tools with a script. */
function riskyTools(w: Workspace, suite: Suite | null, files: Record<string, string>, via: string) {
  // Claude Code and Codex can edit files and run commands for any skill or folder, so their
  // live tools are offered whether or not there's a scripts/ folder (#56). Prompts run without tools.
  if (via === "claude-code" || via === "codex") return { web: false, scripts: w.kind === "prompt" ? [] : [via === "claude-code" ? "Bash" : "shell commands"] };
  // OpenAI and Ollama run as a plain chat, so nothing can run there.
  const canScript = via === "anthropic";
  const scripts = canScript && w.kind !== "prompt" && Object.keys(files).some((f) => f.startsWith("scripts/")) ? ["run_script"] : [];
  if (via !== "anthropic") return { web: false, scripts };
  for (const t of suite?.tools ?? []) if (t !== "web_fetch" && t.script) scripts.push(t.name);
  return { web: !!suite?.tools.includes("web_fetch"), scripts };
}
function runContext(w: Workspace) {
  const r = runState.get(w.id)?.result;
  if (!r) return "No run yet.";
  const calls = r.tools.map(
    (c) => `- ${c.name} ${JSON.stringify(c.input)} (${c.mocked ? "mocked" : "live"}${c.error ? ", error" : ""}):\n${c.output.slice(0, 1000)}`,
  );
  return [
    `Last run (${r.mode === "mocked" ? "Mocked" : "Live"}, ${profileOf(r.model)?.name ?? r.model}):`,
    "Input:",
    r.input,
    ...(r.attachments?.length ? [`Attachments: ${r.attachments.join(", ")}`] : []),
    "Answer:",
    r.text,
    `Tool calls (${r.tools.length}):`,
    ...(calls.length ? calls : ["none"]),
    ...r.warnings.map((x) => "⚠ " + x),
  ].join("\n");
}
async function runOnce(w: Workspace) {
  const st = runOf(w);
  if (st.busy || !st.input.trim()) return;
  st.error = "";
  const prof = profileOf(st.model);
  if (!prof || !ready_providers.includes(prof.provider)) {
    st.error = `Set up a provider for ${prof?.name ?? st.model} in Settings first.`;
    return draw();
  }
  const { suite } = suiteOf(w);
  const via: string = await call("route", prof.provider, prof.id).catch(() => prof.provider);
  routes.set(prof.provider + "|" + prof.id, via);
  const toolsOk = via === "anthropic";
  const mode = toolsOk ? st.mode : "live";
  const files = await snapshotFiles(w);
  delete files[evalsRel(w)];
  if (w.kind !== "prompt") for (const k of Object.keys(files)) if (k.startsWith("evals/")) delete files[k];
  let live = false;
  if (mode === "live") {
    const risky = riskyTools(w, suite, files, via);
    if (risky.web || risky.scripts.length) {
      if (liveOk.has(w.id)) live = true;
      else {
        const can = [risky.web && "fetch web pages with web_fetch", risky.scripts.length && `run scripts from scripts/ (${risky.scripts.join(", ")})`].filter(Boolean);
        const cliName = via === "claude-code" || via === "codex" ? ROUTE_LABEL[via] : "";
        const choice = await confirm({
          title: "Let this run use live tools?",
          detail: cliName
            ? `${cliName} can edit files and run commands on this computer. It starts in a temporary copy of the skill folder and its file changes there are thrown away, but commands aren't confined to that folder. This isn't a security sandbox: only allow skills you trust.`
            : `The model can ${can.join(", and ")} on this computer. Scripts run in a temporary copy of the skill folder, with a 30-second limit and no API keys in their environment. Anything these tools do is real, and web pages can try to steer the model. This isn't a security sandbox: only allow skills you trust.`,
          focus: 2,
          buttons: [{ label: "Cancel" }, { label: "Run without live tools" }, { label: "Allow live tools", kind: "primary" }],
        });
        if (choice !== 1 && choice !== 2) return;
        live = choice === 2;
        if (live) liveOk.add(w.id);
      }
    }
  }
  const caseMocks = (mode === "mocked" && suite?.cases.find((c) => c.name === st.from)?.mocks) || [];
  if (st.busy) return;
  // A fresh run id: Stop and the live log find this run by it, and a stopped run's late answer is dropped.
  const runId = newRunId();
  Object.assign(st, { busy: true, error: "", runId, running: { model: prof.id }, log: [], usage: undefined, stopped: undefined, startedAt: Date.now() });
  startRunTicker();
  draw();
  const attached = st.attachments.map(({ name, mime, data }) => ({ name, mime, data }));
  const started = { input: st.input, model: prof.id, effort: st.effort || undefined, mode, ...(attached.length ? { attachments: attached.map((a) => a.name) } : {}) };
  try {
    const r = await call("runCase", {
      runId,
      ...(attached.length ? { attachments: attached } : {}),
      root: w.root,
      kind: w.kind,
      provider: prof.provider,
      model: prof.id,
      effort: started.effort,
      input: started.input,
      files,
      // Mocked runs never run anything for real; live runs follow the consent choice.
      scripts: mode === "live" && live,
      live: mode === "live" && live,
      mode,
      // Only the Anthropic API runs Dr Skilz's tools. Live runs never use mocks.
      ...(toolsOk ? { tools: suite?.tools ?? [], ...(mode === "mocked" && suite ? { mocks: { suite: suite.mocks, case: caseMocks } } : {}) } : {}),
    });
    if (st.runId !== runId) return;
    st.result = {
      ...started,
      via,
      text: r.text ?? "",
      ms: r.ms ?? 0,
      usage: r.usage ?? { input: 0, output: 0 },
      cost: cost(prof, r.usage ?? { input: 0, output: 0 }),
      tools: toolCalls(r.tools),
      warnings: Array.isArray(r.warnings) ? r.warnings : [],
    };
  } catch (e) {
    if (st.runId !== runId) return;
    st.error = errorText(e);
  } finally {
    // A stopped run (or one a newer run replaced) leaves the state alone.
    if (st.runId === runId) {
      st.busy = false;
      st.runId = undefined;
      draw();
    }
  }
}
/** Adds files from the picker, a drop or a paste, checking each; rejected ones become warnings. */
async function attachFiles(st: RunState, files: File[]) {
  const warn: string[] = [];
  for (const f of files) {
    if (st.attachments.length >= MAX_ATTACHMENTS) {
      warn.push(`You can attach up to ${MAX_ATTACHMENTS} files.`);
      break;
    }
    const name = f.name || (isImage(f.type) ? "pasted-image." + f.type.split("/")[1] : "attachment.txt");
    const bytes = new Uint8Array(await f.arrayBuffer());
    const problem = attachmentProblem(name, f.type, bytes);
    if (problem) warn.push(problem);
    else st.attachments.push({ name, mime: attachmentMime(f.type), data: toBase64(bytes), size: bytes.length });
  }
  st.attachWarn = warn;
  draw();
}
function newRunId() {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
}
/** Stop: the page changes at once; main kills the process or aborts the request in the background. */
function stopRun(w: Workspace) {
  const st = runState.get(w.id);
  if (!st?.busy || !st.runId) return;
  void call("cancelRun", st.runId).catch(() => {});
  const ms = Date.now() - st.startedAt;
  st.busy = false;
  st.stopped = { ms };
  pushRunEvent(st, { t: ms, kind: "note", text: "Stopped by you." });
  st.runId = undefined;
  draw();
}
const RUN_LOG_MAX = 500;
function pushRunEvent(st: RunState, ev: RunEvent) {
  // Usage events carry running totals for the stats line; they aren't log rows.
  if (ev.kind === "usage") {
    if (ev.usage) st.usage = ev.usage;
    return;
  }
  st.log.push(ev);
  if (st.log.length > RUN_LOG_MAX) st.log.splice(0, st.log.length - RUN_LOG_MAX);
}
/** Log events from main, routed to the run with that id; events for old or unknown runs are dropped. */
function onRunProgress(id: string, ev: RunEvent) {
  for (const st of runState.values())
    if (st.runId === id) {
      pushRunEvent(st, ev);
      draw();
      return;
    }
}
// The elapsed time ticks once a second, only while some run is busy.
let runTicker = 0;
function startRunTicker() {
  if (runTicker) return;
  runTicker = window.setInterval(() => {
    if (![...runState.values()].some((x) => x.busy)) {
      clearInterval(runTicker);
      runTicker = 0;
    }
    draw();
  }, 1000);
}
const secs = (ms: number) => (ms / 1000).toFixed(1) + " s";
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `+${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
/** "12.4 s · 3.2k tokens · ~$0.04", with "—" before the first usage and "cost unknown" without a price. */
function runStats(st: RunState, ms: number) {
  const prof = profileOf(st.running?.model ?? st.model);
  const u = st.usage;
  const priced = prof?.pricing?.input != null && prof?.pricing?.output != null;
  const c = u ? cost(prof, u) : null;
  return [secs(ms), u ? fmtTokens(u.input + u.output) + " tokens" : "— tokens", !priced ? "cost unknown" : c == null ? "—" : c === 0 ? "free" : "~" + money(c)].join(" · ");
}
function RunLog({ log }: { log: RunEvent[] }) {
  const ref = useRef<HTMLOListElement>(null);
  // Follows new rows unless the user has scrolled up.
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  const rows = log.filter((e) => e.kind !== "usage");
  return (
    <ol
      className="run-log"
      role="log"
      aria-live="polite"
      aria-label="Run log"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      }}
    >
      {rows.map((e, i) => (
        <li key={i} className={"run-ev " + e.kind}>
          <span className="t">{clock(e.t)}</span> {e.kind === "denied" || e.kind === "tool-error" ? "⚠ " : ""}
          {e.text}
        </li>
      ))}
      {!rows.length && <li className="run-ev muted">Waiting for the first step…</li>}
    </ol>
  );
}
function RunView({ w }: { w: Workspace }) {
  const isPrompt = w.kind === "prompt";
  if (w.kind === "folder" && !(trees.get(w.root) ?? []).some((e) => e.rel === "SKILL.md") && !w.docs.some((d) => relOf(w, d) === "SKILL.md"))
    return <Placeholder title={w.name} text="This folder has no SKILL.md yet. Create one with New file, or pick a file on the left." />;
  const st = runOf(w);
  const { suite, problem } = suiteOf(w);
  const models = runModels();
  const prof = profileOf(st.model);
  const via = routeOf(st.model);
  const toolsOk = !via || via === "anthropic";
  const mode = toolsOk ? st.mode : "live";
  const offered = toolNames(suite, w.kind, mode);
  const set = (patch: Partial<RunState>) => {
    Object.assign(st, patch);
    draw();
  };
  const notes: string[] = [];
  if (toolsOk && suite) {
    if (mode === "live") for (const t of suite.tools) if (t !== "web_fetch" && !t.script) notes.push(`${t.name} has no script, so it's only offered in mocked runs.`);
    notes.push(...toolNotes(suite, w.kind));
  }
  const routeNote =
    via === "claude-code"
      ? "Claude Code runs with its own tools, so Dr Skilz can't show or mock its tool calls. Add an Anthropic API key in Settings to use Mocked runs."
      : via === "codex"
        ? "Codex runs with its own tools, so Dr Skilz can't show or mock its tool calls. Mocked runs need a Claude model with an Anthropic API key."
        : via === "openai" || via === "ollama"
          ? `${ROUTE_LABEL[via]} runs without tools in Dr Skilz.`
          : "";
  const r = st.result;
  const cli = r && (r.via === "claude-code" || r.via === "codex");
  const logRows = st.log.filter((e) => e.kind !== "usage").length;
  const logDetails = logRows > 0 && (
    <details className="run-log-details">
      <summary>
        Log ({logRows} {logRows === 1 ? "event" : "events"})
      </summary>
      <RunLog log={st.log} />
    </details>
  );
  return (
    <div className="view run" data-screen>
      <h2>Run {w.name}</h2>
      <div className="run-form">
        <div className="field run-input">
          <div className="run-input-head">
            <label htmlFor="run-input">Input</label>
            <button className="attach" onClick={() => document.getElementById("run-attach")?.click()}>
              <Paperclip size={14} aria-hidden /> Attach
            </button>
            <input
              id="run-attach"
              type="file"
              multiple
              hidden
              aria-label="Attach files"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                void attachFiles(st, files);
              }}
            />
          </div>
          <textarea
            id="run-input"
            aria-label="Input"
            rows={5}
            className={st.dragging ? "dragging" : undefined}
            placeholder={st.dragging ? "Drop files to attach" : `Type a request for this ${isPrompt ? "prompt" : "skill"}`}
            value={st.input}
            onChange={(e) => set({ input: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void runOnce(w);
              }
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              if (!st.dragging) set({ dragging: true });
            }}
            onDragLeave={() => st.dragging && set({ dragging: false })}
            onDrop={(e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              st.dragging = false;
              void attachFiles(st, [...e.dataTransfer.files]);
            }}
            onPaste={(e) => {
              // Pasted images are attached; pasted text goes in as usual.
              const images = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
              if (!images.length) return;
              e.preventDefault();
              void attachFiles(st, images);
            }}
          />
          {st.attachments.length > 0 && (
            <ul className="attachments" aria-label="Attachments">
              {st.attachments.map((a, i) => (
                <li key={i} className="chip" title={a.name}>
                  {isImage(a.mime) ? <ImageIcon size={14} aria-hidden /> : <FileText size={14} aria-hidden />}
                  <span className="name">{middle(a.name)}</span>
                  <span className="size">{fmtSize(a.size)}</span>
                  <button
                    aria-label={"Remove " + a.name}
                    onClick={() => {
                      st.attachments.splice(i, 1);
                      st.attachWarn = [];
                      draw();
                    }}
                  >
                    <X size={12} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {st.attachWarn.map((x, i) => (
            <p key={i} className="warn attach-warn">
              ⚠ {x}
            </p>
          ))}
        </div>
        <div className="row run-options">
          <label className="field inline">
            <span>Model</span>
            <select aria-label="Model" value={st.model} onChange={(e) => set({ model: e.target.value, effort: "" })}>
              {!models.some((p) => p.id === st.model) && <option value={st.model}>{prof?.name ?? st.model}</option>}
              {models.map((p) => (
                <option key={p.provider + p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {prof && prof.effort?.length > 0 && (
            <label className="field inline">
              <span>Effort</span>
              <select aria-label="Effort" value={st.effort} onChange={(e) => set({ effort: e.target.value })}>
                <option value="">default effort ({prof.defaultEffort})</option>
                {prof.effort.map((x) => (
                  <option key={x} value={x}>
                    {x} effort
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="field inline">
            <span id="run-tools-label">Tools</span>
            <div className="segmented" role="group" aria-labelledby="run-tools-label">
              <button aria-pressed={mode === "live"} className={mode === "live" ? "on" : ""} onClick={() => set({ mode: "live" })}>
                Live
              </button>
              <button
                aria-pressed={mode === "mocked"}
                className={mode === "mocked" ? "on" : ""}
                disabled={!toolsOk}
                title={toolsOk ? undefined : "Mocked runs need a Claude model with an Anthropic API key."}
                onClick={() => set({ mode: "mocked" })}
              >
                Mocked
              </button>
            </div>
          </div>
          {mode === "mocked" && (
            <label className="field inline">
              <span>Mocks from</span>
              <select aria-label="Mocks from" value={st.from} onChange={(e) => set({ from: e.target.value })}>
                <option value="">Suite defaults only</option>
                {suite?.cases.map((c, i) => (
                  <option key={i} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {st.busy ? (
            <button className="danger run-go" title="Stop this run (Esc)" onClick={() => stopRun(w)}>
              Stop
            </button>
          ) : (
            <button className="primary run-go" disabled={!st.input.trim()} onClick={() => void runOnce(w)}>
              Run
            </button>
          )}
        </div>
        {toolsOk && (
          <p className="tools-offered">
            Tools offered:{" "}
            {offered.length
              ? offered.map((n, i) => (
                  <span key={n}>
                    {i > 0 && ", "}
                    <code>{n}</code>
                  </span>
                ))
              : "none"}{" "}
            <button className="link" onClick={() => void openSuite(w)}>
              Edit tools
            </button>
          </p>
        )}
        {problem && <p className="warn">{problem}</p>}
        {notes.map((n) => (
          <p key={n} className="hint">
            {n}
          </p>
        ))}
        {routeNote && <p className="hint route-note">{routeNote}</p>}
      </div>
      {st.busy ? (
        <div className="run-panel">
          <p className="running run-stats">
            <span className="spinner" /> Running on {profileOf(st.running?.model ?? st.model)?.name ?? st.running?.model ?? st.model} · {runStats(st, Date.now() - st.startedAt)}
          </p>
          <RunLog log={st.log} />
        </div>
      ) : st.stopped ? (
        <div className="run-panel stopped">
          <p className="run-stats">Stopped after {runStats(st, st.stopped.ms)}</p>
          <RunLog log={st.log} />
        </div>
      ) : st.error ? (
        <div className="run-result">
          {logDetails}
          <p className="bad">{st.error}</p>
        </div>
      ) : !r ? (
        <p className="hint">The answer, a live log and every tool call show here.</p>
      ) : (
        <div className="run-result">
          {logDetails}
          <p className="run-meta">
            <span className={"tag " + (r.mode === "mocked" ? "mocked" : "live")}>{r.mode === "mocked" ? "Mocked" : "Live"}</span>{" "}
            {[
              profileOf(r.model)?.name ?? r.model,
              r.effort,
              (r.ms / 1000).toFixed(1) + " s",
              fmtTokens(r.usage.input + r.usage.output) + " tokens",
              money(r.cost),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h3>Answer</h3>
          <pre className="answer">{r.text}</pre>
          {r.warnings.map((x, i) => (
            <p key={i} className="warn">
              ⚠ {x}
            </p>
          ))}
          {cli ? (
            <p className="hint">{ROUTE_LABEL[r.via]} doesn't report its tool calls in detail; see the log.</p>
          ) : (
            <>
              <h3>Tool calls ({r.tools.length})</h3>
              {!r.tools.length ? (
                <p className="hint">No tool calls.</p>
              ) : (
                <div className="tool-calls">
                  {r.tools.map((c, i) => (
                    <details key={i}>
                      <summary>
                        <code>{c.name}</code> <span className="muted">{shortInput(c.input)}</span> <ToolTags call={c} />
                      </summary>
                      <h4>Input</h4>
                      <pre>{JSON.stringify(c.input, null, 2)}</pre>
                      <h4>Output</h4>
                      <pre>{c.output.length >= 2000 ? c.output.slice(0, 2000) + "…cut" : c.output}</pre>
                    </details>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="placeholder" data-screen>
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
          {relOf(w, d)} changed or was removed on disk. Your uncommitted work is kept.
          <button onClick={() => void commit()}>Commit mine…</button>
          <button onClick={() => void discard(d)}>Use the disk version</button>
        </div>
      )}
      <div className="crumbs">
        <span>{relOf(w, d)}</span>
        {d.raw ? <small>Source</small> : codeLanguage(d.path) ? <small>Formatted</small> : <small>Rendered</small>}
        {marginFor(d).open > 0 && (
          <button
            className={"comments-toggle" + (showComments ? " on" : "")}
            aria-pressed={showComments}
            onClick={() => {
              showComments = !showComments;
              if (!showComments) clearActive();
              else {
                applyMarks();
                draw();
              }
            }}
          >
            Comments ({marginFor(d).open})
          </button>
        )}
        {isEvalsDoc(w, d) && (
          <button className={"comments-toggle" + (notesOn ? " on" : "")} aria-pressed={notesOn} onClick={() => toggleNotes(!notesOn)}>
            Notes ({notesFor(w, d).error ? "!" : notesFor(w, d).notes.length})
          </button>
        )}
      </div>
      <ReviewPane w={w} d={d}>
        <article style={{ "--zoom": zoomScale(s.zoom) } as React.CSSProperties}>
          <Editor key={[d.id, d.path, d.raw, version].join("|")} doc={d} />
        </article>
      </ReviewPane>
    </main>
  );
}
function MainView({ w }: { w: Workspace }) {
  const c = compares.get(w.id);
  if (c && w.view === "edit") return <CompareEdit w={w} c={c} />;
  if (c && w.view === "review") return <CompareReview w={w} c={c} />;
  if (c && w.view === "tests") return <CompareTests w={w} c={c} />;
  switch (w.view) {
    case "review":
      return <ReviewView w={w} />;
    case "run":
      return <RunView w={w} />;
    case "tests":
      return <TestsView w={w} />;
    case "cost":
      return <CostView w={w} />;
    case "history":
      return <HistoryView w={w} />;
    default:
      return <EditView w={w} />;
  }
}
// New skill interview ------------------------------------------------------
async function assistantCall(prompt: string, target?: Profile) {
  const model = profileOf(s.assistantModel);
  if (!model) throw Error("Pick a model for the assistant in Settings → AI providers.");
  const r = await call("chat", {
    provider: model.provider,
    model: model.id,
    system: systemPrompt(target ?? model),
    messages: [{ role: "user", content: prompt }],
  });
  return r.text as string;
}
/** A new skill's files with its drafted evals/cases.yaml turned into case folders. */
function folderFiles(files: Record<string, string>, name: string) {
  if (files["evals/cases.yaml"] == null) return files;
  try {
    const out = { ...files };
    for (const [rel, text] of Object.entries(convertYaml(files["evals/cases.yaml"], name))) {
      if (text === null) delete out[rel];
      else out[rel] = text;
    }
    return out;
  } catch {
    return files;
  }
}
async function startInterview(kind: "skill" | "prompt") {
  if (!describe.trim() || interview?.busy) return;
  interview = { kind, questions: [], answers: [], target: s.assistantModel, busy: "asking", error: "" };
  draw();
  try {
    const qs = parseQuestions(await assistantCall(questionsPrompt(kind, describe)));
    if (!interview) return;
    interview.questions = qs;
    interview.answers = qs.map(() => "");
  } catch (e) {
    if (interview) interview.error = errorText(e);
  } finally {
    if (interview) interview.busy = "";
    draw();
  }
}
async function buildFromInterview() {
  const iv = interview;
  if (!iv || iv.busy) return;
  iv.busy = "building";
  iv.error = "";
  draw();
  try {
    const target = profileOf(iv.target);
    const reply = await assistantCall(
      buildPrompt(iv.kind, describe, iv.questions.map((q, i) => ({ q: q.q, a: iv.answers[i] ?? "" })), target?.name ?? "the target model"),
      target,
    );
    const built = parseBuilt(reply, iv.kind);
    const where: string | null = await call("pick", "location");
    if (!where) return;
    const r =
      iv.kind === "skill"
        ? await call("create", where, built.name, folderFiles(built.files, built.name))
        : await call("createPrompt", where, built.name + ".md", { text: built.files["prompt.md"], evals: built.files["tests.yaml"] });
    interview = null;
    describe = "";
    await openWorkspace(r.root, r.kind);
    const w = ws();
    if (w) {
      w.target = iv.target;
      changed();
    }
  } catch (e) {
    iv.error = errorText(e);
  } finally {
    iv.busy = "";
    draw();
  }
}
function Interview() {
  const iv = interview!;
  return (
    <div className="hero interview">
      <h1>{iv.kind === "skill" ? "A few questions about your skill" : "A few questions about your prompt"}</h1>
      <blockquote>{describe}</blockquote>
      {iv.busy === "asking" && <p className="muted">The assistant is thinking of questions…</p>}
      {iv.questions.map((q, i) => (
        <div key={i} className="question">
          <label htmlFor={"answer-" + i}>{q.q}</label>
          {q.options.length > 0 && (
            <div className="chips">
              {q.options.map((o) => (
                <button
                  key={o}
                  className={iv.answers[i] === o ? "selected" : ""}
                  onClick={() => {
                    iv.answers[i] = o;
                    draw();
                  }}
                >
                  {o}
                </button>
              ))}
            </div>
          )}
          <input
            id={"answer-" + i}
            value={iv.answers[i] ?? ""}
            placeholder="Your answer (optional)"
            onChange={(e) => {
              iv.answers[i] = e.target.value;
              draw();
            }}
          />
        </div>
      ))}
      {!iv.busy || iv.busy === "building" ? (
        <>
          <label className="field">
            <span>It will run on</span>
            <select value={iv.target} onChange={(e) => ((iv.target = e.target.value), draw())}>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <button className="primary" disabled={!!iv.busy} onClick={() => void buildFromInterview()}>
              {iv.busy === "building" ? "Writing it…" : iv.kind === "skill" ? "Write the skill and its tests" : "Write the prompt and its tests"}
            </button>
            <button disabled={!!iv.busy} onClick={() => ((interview = null), draw())}>
              Back
            </button>
          </div>
          <p className="hint">Next, you'll choose the folder to save it in.</p>
        </>
      ) : null}
      {iv.error && <p className="bad">{iv.error}</p>}
    </div>
  );
}
function Welcome() {
  return (
    <div className="welcome" data-screen>
      {interview ? (
        <Interview />
      ) : (
      <div className="hero">
        <h1>What do you want an AI to do?</h1>
        <p>Describe it in plain words. The assistant drafts the skill, writes tests for it and shows you what each run costs.</p>
        <label htmlFor="describe">Describe your skill or prompt</label>
        <textarea
          id="describe"
          placeholder="e.g. Pull the vendor, date and totals out of invoices and receipts as JSON"
          value={describe}
          onChange={(e) => ((describe = e.target.value), draw())}
        />
        {profileOf(s.assistantModel) && !ready_providers.includes(profileOf(s.assistantModel)!.provider) && (
          <p className="warn">
            Set up an AI provider first. <button onClick={() => void command("Settings…")}>Open settings</button>
          </p>
        )}
        <div className="row">
          <button className="primary" disabled={!describe.trim()} onClick={() => void startInterview("skill")}>
            Build a skill
          </button>
          <button disabled={!describe.trim()} onClick={() => void startInterview("prompt")}>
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
      )}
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
  const assistantButton = (
    <button
      aria-label="Assistant"
      aria-pressed={s.assistant}
      className={s.assistant ? "on" : undefined}
      title={`${s.assistant ? "Hide" : "Show"} assistant (${api.mac ? "Cmd" : "Ctrl"}+Shift+A)`}
      onClick={() => command("Assistant")}
    >
      <PanelRight />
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
              <ArrowLeft /> Back
            </button>
            <i />
            <img src="./mark.svg" alt="" />
            <strong>Dr Skilz</strong>
            <span className="filename">Settings</span>
            {updateButton}
            {assistantButton}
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
            {w && pending(w) > 0 && icon("Commit…", <Save />, "Commit")}
            {editing && (dirty(d!) || d!.conflict) && icon("Discard Changes", <Undo2 />)}
            {editing &&
              icon(
                "Toggle Markdown",
                d!.raw ? <BookOpen /> : <CodeXml />,
                codeLanguage(d!.path) ? (d!.raw ? "Show formatted code" : "Show code as saved") : "Toggle Markdown",
              )}
            {assistantButton}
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
      <div className="body">
        <section hidden={settings}>
          {w ? (
            <>
              {!s.hidden && (compares.get(w.id) ? <CompareSide w={w} c={compares.get(w.id)!} /> : <Sidebar w={w} />)}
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
        {s.assistant && <Assistant w={w} />}
      </div>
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
  // Kept as saved (only a corrupt value is reset); the panel clamps it to the window when drawn.
  if (typeof s.assistantWidth !== "number" || !Number.isFinite(s.assistantWidth)) s.assistantWidth = ASSISTANT_DEFAULT;
  themes = data.themes ?? [];
  const loaded = await call("profiles").catch(() => null);
  catalog = profiles = loaded?.profiles ?? [];
  takeModels((await call("catalog").catch(() => null))?.models);
  const refreshModels = (force: boolean) =>
    call("refreshCatalog", force)
      .then((c: { models: Profile[] } | null) => {
        takeModels(c?.models);
        draw();
      })
      .catch(() => {});
  window.addEventListener(CATALOG_EVENT, (e) => {
    takeModels((e as CustomEvent<Profile[]>).detail);
    draw();
  });
  void refreshModels(false);
  void call("refreshProfiles", false)
    .then(async (r: { updated: string[] } | null) => {
      if (r?.updated.length) {
        // New profiles change the catalog's rows: rebuild it from the cache, with no network read.
        const fresh = await call("profiles").catch(() => null);
        if (fresh?.profiles) catalog = profiles = fresh.profiles;
        takeModels((await call("catalog").catch(() => null))?.models);
      }
      draw();
    })
    .catch(() => {});
  void loadProviders();
  update = !!data.update;
  if (s.theme.startsWith("zip-") && !themes.some((t) => t.id === s.theme)) s.theme = "Midnight";
  if (s.current && !ws()) s.current = "";
  ready = true;
  // Redraw on window resize so the assistant panel keeps within 60% of the window.
  window.addEventListener("resize", draw);
  api.listen(command);
  api.progress?.(onRunProgress);
  draw();
  void loadChats();
  const launched = (data.open ?? []) as { root: string; kind: Kind }[];
  if (launched.length) s.full = false; // never resume full screen on a launch with a file
  else if (s.full) full(true);
  for (const o of launched) await openWorkspace(o.root, o.kind);
  if (!launched.length && ws()) void activate(ws()!);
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
