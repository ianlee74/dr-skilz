import type { Metrics } from "./model";
/** One change to one file. A null text means the file did not exist. */
export type Step = {
  id: string;
  time: number;
  author: "you" | "assistant";
  label: string;
  rel: string;
  before: string | null;
  after: string | null;
};
/** What a version was saved for. Checkpoints and commits are the user's; reviews and test runs save one on their own. */
export type VersionKind = "checkpoint" | "commit" | "review" | "tests";
/** A file's review at a version: the scores only, as in the score history. */
export type VersionReview = {
  overall: number | null;
  scores: Partial<Record<string, number>>;
  /** The target model's name. */
  target: string;
  /** The reviewer model's name. */
  model: string;
  /** How many comments the review made. */
  comments: number;
};
export type CaseTally = { name: string; passed: number; runs: number };
/** One model setup's test results at a version. */
export type SetupTally = {
  /** The model id and effort, as "model" or "model · effort", used to line setups up between versions. */
  key: string;
  /** The name to show. */
  label: string;
  pass: number;
  cost: number | null;
  time: number;
  tokens: number;
  cases: CaseTally[];
  triggers: { passed: number; runs: number } | null;
};
export type VersionTests = { at: number; runs: number; partial: boolean; setups: SetupTally[] };
export type Version = {
  id: string;
  time: number;
  kind: VersionKind;
  label: string;
  /** Every file of the skill: its path → the key of its text in History.blobs. */
  files: Record<string, string>;
  metrics?: Metrics;
  /** Reviews made at this version, by file path. */
  reviews?: Record<string, VersionReview>;
  tests?: VersionTests;
};
/**
 * The local history of one skill: undo steps since the last commit, and versions,
 * which outlive commits. A file's text is stored once in blobs however many versions hold it.
 */
export type History = { steps: Step[]; versions: Version[]; blobs: Record<string, string> };
export const MAX_STEPS = 500;
export const MAX_VERSIONS = 100;
export const blank = (): History => ({ steps: [], versions: [], blobs: {} });
/** Turns stored history, including the older shape with checkpoints, into the current one. */
export function normalize(raw: unknown): History {
  const r = (raw && typeof raw === "object" ? raw : {}) as {
    steps?: Step[];
    versions?: Version[];
    blobs?: Record<string, string>;
    checkpoints?: { id: string; label: string; time: number; files: Record<string, string>; metrics?: Metrics }[];
  };
  let h: History = {
    steps: Array.isArray(r.steps) ? r.steps : [],
    versions: Array.isArray(r.versions) ? r.versions : [],
    blobs: r.blobs && typeof r.blobs === "object" ? r.blobs : {},
  };
  for (const cp of Array.isArray(r.checkpoints) ? r.checkpoints : [])
    h = addVersion(h, { kind: "checkpoint", label: cp.label, files: cp.files, metrics: cp.metrics, time: cp.time, id: cp.id }, Infinity, false);
  return prune(h, MAX_VERSIONS);
}
/** Adds a step, merging quick successive typing in one file into one step. */
export function record(
  h: History,
  step: Omit<Step, "id" | "time"> & { time?: number },
  window = 4000,
): History {
  if (step.before === step.after) return h;
  const time = step.time ?? Date.now();
  const last = h.steps.at(-1);
  if (
    last &&
    step.author === "you" &&
    last.author === "you" &&
    last.rel === step.rel &&
    last.label === step.label &&
    time - last.time < window &&
    last.after === step.before
  ) {
    const merged = { ...last, after: step.after, time };
    const steps = merged.before === merged.after ? h.steps.slice(0, -1) : [...h.steps.slice(0, -1), merged];
    return { ...h, steps };
  }
  const steps = [...h.steps, { ...step, id: crypto.randomUUID(), time }];
  return { ...h, steps: steps.slice(-MAX_STEPS) };
}
/**
 * Returns the text each file had right after the given step (null when the
 * file did not exist), for every file changed after it.
 */
export function stateAfter(h: History, stepId: string): Record<string, string | null> {
  const at = h.steps.findIndex((s) => s.id === stepId);
  if (at < 0) throw Error("That step is no longer in the history.");
  const out: Record<string, string | null> = {};
  for (let i = h.steps.length - 1; i > at; i--) out[h.steps[i].rel] = h.steps[i].before;
  return out;
}
/** FNV-1a 32-bit with the length, as the key of a text in History.blobs. */
function keyOf(text: string) {
  let x = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    x ^= text.charCodeAt(i);
    x = Math.imul(x, 0x01000193);
  }
  return (x >>> 0).toString(16).padStart(8, "0") + "-" + text.length.toString(36);
}
/** Stores a text in blobs (a copy is made on the first write) and returns its key; a clash gets its own key. */
function put(blobs: Record<string, string>, text: string) {
  const base = keyOf(text);
  for (let n = 0; ; n++) {
    const key = n ? base + "." + n : base;
    if (!(key in blobs)) {
      blobs[key] = text;
      return key;
    }
    if (blobs[key] === text) return key;
  }
}
const rank: Record<VersionKind, number> = { tests: 0, review: 1, checkpoint: 2, commit: 3 };
const sameFiles = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};
export type NewVersion = {
  kind: VersionKind;
  label: string;
  files: Record<string, string>;
  metrics?: Metrics;
  /** A review made at this version: the file it was of, and its scores. */
  review?: { rel: string } & VersionReview;
  tests?: VersionTests;
  time?: number;
  id?: string;
};
/**
 * Saves a version of every file. When the files are the same as the latest version's,
 * that version takes the new review or test results instead, and a checkpoint or commit
 * takes over its kind and label, so a run of reviews on unchanged files makes one version.
 */
export function addVersion(h: History, v: NewVersion, cap = MAX_VERSIONS, merge = true): History {
  const blobs = { ...h.blobs };
  const files: Record<string, string> = {};
  for (const rel of Object.keys(v.files).sort()) files[rel] = put(blobs, v.files[rel]);
  const time = v.time ?? Date.now();
  const reviews = v.review ? { [v.review.rel]: reviewOnly(v.review) } : undefined;
  const last = h.versions.at(-1);
  if (merge && last && sameFiles(last.files, files)) {
    const up = rank[v.kind] >= rank[last.kind];
    const next: Version = {
      ...last,
      ...(up ? { kind: v.kind, label: v.label, time } : {}),
      metrics: v.metrics ? { ...v.metrics } : last.metrics,
      reviews: reviews ? { ...last.reviews, ...reviews } : last.reviews,
      tests: v.tests ?? last.tests,
    };
    return { ...h, blobs, versions: [...h.versions.slice(0, -1), next] };
  }
  const version: Version = {
    id: v.id ?? crypto.randomUUID(),
    time,
    kind: v.kind,
    label: v.label,
    files,
    ...(v.metrics ? { metrics: { ...v.metrics } } : {}),
    ...(reviews ? { reviews } : {}),
    ...(v.tests ? { tests: v.tests } : {}),
  };
  return prune({ ...h, blobs, versions: [...h.versions, version] }, cap);
}
function reviewOnly(r: { rel: string } & VersionReview): VersionReview {
  const { rel: _rel, ...rest } = r;
  return rest;
}
/** Keeps at most cap versions, dropping the oldest that isn't a commit first, then old commits, and texts nothing holds. */
export function prune(h: History, cap = MAX_VERSIONS): History {
  let versions = h.versions;
  while (versions.length > cap) {
    const i = versions.findIndex((v) => v.kind !== "commit");
    versions = versions.filter((_, j) => j !== (i < 0 ? 0 : i));
  }
  const used = new Set(versions.flatMap((v) => Object.values(v.files)));
  const blobs: Record<string, string> = {};
  for (const k of used) if (k in h.blobs) blobs[k] = h.blobs[k];
  return { ...h, versions, blobs };
}
/** A version's files as path → text. */
export function filesOf(h: History, v: Version): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rel, key] of Object.entries(v.files)) if (key in h.blobs) out[rel] = h.blobs[key];
  return out;
}
/** Saves a checkpoint the user named; with no name it's "Checkpoint N". */
export function checkpoint(
  h: History,
  label: string,
  files: Record<string, string>,
  metrics?: Metrics,
  time = Date.now(),
): History {
  const n = h.versions.filter((v) => v.kind === "checkpoint").length + 1;
  return addVersion(h, { kind: "checkpoint", label: label.trim() || "Checkpoint " + n, files, metrics, time });
}
export function describe(before: string | null, after: string | null) {
  if (before === null) return "created";
  if (after === null) return "deleted";
  return "edited";
}
/** Compares two sets of files: which were added, removed or changed. */
export function changedFiles(a: Record<string, string>, b: Record<string, string>) {
  const rels = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return rels.filter((r) => a[r] !== b[r]);
}
/** How a file changed from version A to version B: M changed, A added, D deleted, "" the same. */
export type FileStatus = "M" | "A" | "D" | "";
export function statusOf(a: Record<string, string>, b: Record<string, string>, rel: string): FileStatus {
  if (!(rel in a)) return rel in b ? "A" : "";
  if (!(rel in b)) return "D";
  return a[rel] === b[rel] ? "" : "M";
}
