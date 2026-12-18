// Optimize: pure stop rules, limits and messages for the Review page's review-and-accept loop.
// Imports nothing but types, so `node --test` can load it on its own.

/** The optional limits of a run; null means off. */
export type Limits = { target: number | null; minutes: number | null; cost: number | null };
/** The limit fields as typed (or as stored). */
export type Fields = { target: string; minutes: string; cost: string };
/** A safety limit that always applies: a run never reviews more than this many times. */
export const MAX_PASSES = 20;
export type StopReason =
  | "target"
  | "no-fixes"
  | "no-gain"
  | "max-passes"
  | "time"
  | "cost"
  | "cost-unknown"
  | "stopped"
  | "changed"
  | "switched"
  | "setup"
  | "error";

const round = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? 0 : r;
};
export const EMPTY: Fields = { target: "", minutes: "", cost: "" };

/** Limits from the fields: empty is off, anything else must be a valid number or it's listed as invalid. */
export function parseLimits(raw: Partial<Record<keyof Limits, unknown>>): { limits: Limits; invalid: (keyof Limits)[] } {
  const limits: Limits = { target: null, minutes: null, cost: null };
  const invalid: (keyof Limits)[] = [];
  for (const k of ["target", "minutes", "cost"] as const) {
    const v = raw[k];
    if (v == null || (typeof v === "string" && !v.trim())) continue;
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN;
    const ok = Number.isFinite(n) && (k === "target" ? n >= 1 && n <= 5 : n > 0);
    if (!ok) invalid.push(k);
    else limits[k] = k === "target" ? round(n) : n;
  }
  return { limits, invalid };
}

/** The fields to show from the stored JSON ({ target, minutes, cost }); anything corrupt or invalid is empty. */
export function storedFields(raw: string | null | undefined): Fields {
  try {
    const o = JSON.parse(raw ?? "null");
    if (!o || typeof o !== "object" || Array.isArray(o)) return { ...EMPTY };
    const { limits } = parseLimits({
      target: typeof o.target === "number" ? o.target : null,
      minutes: typeof o.minutes === "number" ? o.minutes : null,
      cost: typeof o.cost === "number" ? o.cost : null,
    });
    const f = (n: number | null) => (n == null ? "" : String(n));
    return { target: f(limits.target), minutes: f(limits.minutes), cost: f(limits.cost) };
  } catch {
    return { ...EMPTY };
  }
}

/** A time or cost limit reached before the next request, or null. spent is null once any request's price was unknown. */
export function limitHit(limits: Limits, o: { elapsedMs: number; spent: number | null }): StopReason | null {
  if (limits.minutes != null && o.elapsedMs >= limits.minutes * 60000) return "time";
  if (limits.cost != null && o.spent === null) return "cost-unknown";
  if (limits.cost != null && o.spent !== null && o.spent >= limits.cost) return "cost";
  return null;
}

/**
 * Whether to stop after a finished review, in this order: the target is met, nothing is left to fix,
 * the score didn't rise since the run's previous pass, or this was the last pass allowed.
 */
export function afterReview(
  limits: Limits,
  o: { pass: number; overall: number | null; previous: number | null; fixable: number },
): StopReason | null {
  if (limits.target != null && o.overall != null && round(o.overall) >= round(limits.target)) return "target";
  if (o.fixable <= 0) return "no-fixes";
  if (o.pass >= 2 && (o.overall == null || o.previous == null || round(o.overall) <= round(o.previous))) return "no-gain";
  if (o.pass >= MAX_PASSES) return "max-passes";
  return null;
}

/** "45s", "2m 14s", "1h 03m". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** The same as money() in profiles.ts, kept here so this module needs nothing from it. */
export function money(n: number | null | undefined) {
  if (n == null) return "price unknown";
  if (n === 0) return "free";
  return "$" + (n < 0.01 ? n.toFixed(4) : n.toFixed(2));
}

const score = (n: number | null | undefined) => (n == null ? "—" : n.toFixed(1));
const passes = (n: number) => n + (n === 1 ? " pass" : " passes");

/** What a run has done so far. start is the score before the run (or after its first pass), end the latest pass's. */
export type Summary = { passes: number; start: number | null; end: number | null; elapsedMs: number; spent: number | null };

/** The text after "Optimize stopped: " for each reason. */
export function reasonText(reason: StopReason, limits: Limits): string {
  switch (reason) {
    case "target":
      return `reached the target score of ${score(limits.target)}`;
    case "no-fixes":
      return "no fixes left to apply";
    case "no-gain":
      return "the score stopped improving";
    case "max-passes":
      return `reached ${MAX_PASSES} passes`;
    case "time":
      return `reached the ${limits.minutes}-minute limit`;
    case "cost":
      return `reached the ${money(limits.cost)} cost limit`;
    case "cost-unknown":
      return "a request's price is unknown, so the cost limit can't be kept";
    case "stopped":
      return "you stopped it";
    case "changed":
      return "the file changed during the run";
    case "switched":
      return "you switched to another file";
    case "setup":
      return "the target or reviewer model changed";
    case "error":
      return "an error";
  }
}

/** The end message: why it stopped, then passes · score · time · cost (the score left out when no pass finished). */
export function stopMessage(reason: StopReason, limits: Limits, o: Summary): string {
  const head = reason === "error" ? "Optimize stopped after an error." : `Optimize stopped: ${reasonText(reason, limits)}.`;
  const parts = [passes(o.passes)];
  if (o.passes > 0) parts.push(`${score(o.start)} → ${score(o.end)}`);
  parts.push(duration(o.elapsedMs), money(o.spent));
  return head + " " + parts.join(" · ");
}

/** The line shown while a run goes: the pass under way, the score so far, time and cost. */
export function progressLine(o: Summary): string {
  const sc = o.passes > 0 ? `score ${score(o.start)} → ${score(o.end)}` : "score —";
  return `Optimizing · pass ${o.passes + 1} · ${sc} · ${duration(o.elapsedMs)} · ${money(o.spent)}`;
}
