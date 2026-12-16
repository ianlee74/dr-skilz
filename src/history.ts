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
export type Checkpoint = {
  id: string;
  label: string;
  time: number;
  files: Record<string, string>;
  metrics?: Metrics;
};
export type History = { steps: Step[]; checkpoints: Checkpoint[] };
export const MAX_STEPS = 500;
export const blank = (): History => ({ steps: [], checkpoints: [] });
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
export function checkpoint(
  h: History,
  label: string,
  files: Record<string, string>,
  metrics?: Metrics,
  time = Date.now(),
): History {
  const cp: Checkpoint = {
    id: crypto.randomUUID(),
    label: label.trim() || "Checkpoint " + (h.checkpoints.length + 1),
    time,
    files: { ...files },
    metrics: metrics ? { ...metrics } : undefined,
  };
  return { ...h, checkpoints: [...h.checkpoints, cp] };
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
