import { parseDocument, stringify } from "yaml";
import type { Profile, Usage } from "./profiles";
import { cost } from "./profiles.ts";

export type Expect = { equals?: string; includes?: string[]; excludes?: string[]; rubric?: string };
export type Case = { name: string; input: string; expect: Expect };
export type Trigger = { prompt: string; should: "use" | "skip" };
export type Config = { model: string; effort?: string };
export type Suite = { configs: Config[]; runs: number; cases: Case[]; triggers: Trigger[] };
export type Check = { ok: boolean; label: string };
export type RunResult = {
  ok: boolean;
  checks: Check[];
  text: string;
  ms: number;
  usage: Usage;
  cost: number | null;
  tools?: string[];
  error?: string;
};
export type CaseResult = { name: string; runs: RunResult[] };
export type TriggerResult = { prompt: string; should: "use" | "skip"; picks: boolean[]; errors?: string[] };
export type ConfigResult = { config: Config; cases: CaseResult[]; triggers: TriggerResult[] };
export type Summary = { pass: number; runs: number; time: number; tokens: number; cost: number | null; triggerPass: number | null; errors: number };

export const TEMPLATE = `# Tests for this skill. Each case runs once per configuration, "runs" times.
runs: 3
configs:
  - model: claude-haiku-5-5
    effort: low
cases:
  - name: First example
    input: |
      Paste a realistic request here.
    expect:
      includes: []
      excludes: []
      rubric: Describe what a good answer does.
triggers:
  - prompt: A request that should use this skill
    should: use
  - prompt: A request that should not
    should: skip
`;
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x != null).map(String) : typeof v === "string" ? [v] : []);
export function parseSuite(text: string): Suite {
  const doc = parseDocument(text || "{}");
  if (doc.errors.length) throw Error("cases.yaml: " + doc.errors[0].message.split("\n")[0]);
  const j: any = doc.toJS() ?? {};
  const cases: Case[] = (Array.isArray(j.cases) ? j.cases : []).map((c: any, i: number) => {
    const e = c?.expect ?? {};
    return {
      name: String(c?.name ?? `Case ${i + 1}`),
      input: String(c?.input ?? ""),
      expect: {
        equals: e.equals != null ? String(e.equals) : undefined,
        includes: strings(e.includes),
        excludes: strings(e.excludes),
        rubric: typeof e.rubric === "string" && e.rubric.trim() ? e.rubric : undefined,
      },
    };
  });
  const configs: Config[] = (Array.isArray(j.configs) ? j.configs : [])
    .filter((c: any) => c && typeof c.model === "string")
    .map((c: any) => ({ model: c.model, effort: typeof c.effort === "string" ? c.effort : undefined }));
  const triggers: Trigger[] = (Array.isArray(j.triggers) ? j.triggers : [])
    .filter((t: any) => t && typeof t.prompt === "string")
    .map((t: any) => ({ prompt: t.prompt, should: t.should === "skip" ? "skip" : "use" }));
  const runs = Math.max(1, Math.min(20, Math.round(Number(j.runs) || 3)));
  return { configs, runs, cases, triggers };
}
/** Rewrites the configs and runs of a suite, keeping the rest of the file and its comments. */
export function setConfigs(text: string, configs: Config[], runs: number) {
  const doc = parseDocument(text || "{}");
  doc.set("runs", runs);
  doc.set(
    "configs",
    configs.map((c) => (c.effort ? { model: c.model, effort: c.effort } : { model: c.model })),
  );
  return doc.toString();
}
export function appendCase(text: string, c: Case) {
  const doc = parseDocument(text || "{}");
  const list: any = doc.get("cases");
  const item = { name: c.name, input: c.input, expect: c.expect };
  if (list && typeof list.add === "function") list.add(doc.createNode(item));
  else doc.set("cases", [item]);
  return doc.toString();
}
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
/** Checks that don't need a model. The rubric is judged separately. */
export function grade(text: string, e: Expect): Check[] {
  const out: Check[] = [];
  if (e.equals !== undefined) out.push({ ok: norm(text) === norm(e.equals), label: "Matches the expected answer" });
  for (const s of e.includes ?? []) out.push({ ok: norm(text).includes(norm(s)), label: `Includes “${s}”` });
  for (const s of e.excludes ?? []) out.push({ ok: !norm(text).includes(norm(s)), label: `Avoids “${s}”` });
  return out;
}
export function judgePrompt(rubric: string, input: string, answer: string) {
  return `You grade answers produced by an AI skill. Decide whether the answer meets the rubric.

Rubric:
${rubric}

Request the skill received:
"""
${input}
"""

Answer to grade:
"""
${answer}
"""

Reply with only JSON: {"pass": true or false, "reason": one short sentence}.`;
}
export function parseJudge(reply: string): Check {
  const m = /\{[\s\S]*\}/.exec(reply);
  try {
    const j = JSON.parse(m ? m[0] : reply);
    return { ok: j.pass === true, label: "Rubric: " + String(j.reason ?? (j.pass ? "meets it" : "doesn't meet it")) };
  } catch {
    return { ok: false, label: "Rubric: the judge's reply couldn't be read" };
  }
}
export function runResult(text: string, checks: Check[], ms: number, usage: Usage, profile?: Profile, tools?: string[]): RunResult {
  return { ok: checks.every((c) => c.ok), checks, text, ms, usage, cost: cost(profile, usage), tools };
}
/** Runs that couldn't complete (rate limits, refusals, cut-off answers) are counted apart, not as failures. */
export function summarize(r: ConfigResult): Summary {
  const all = r.cases.flatMap((c) => c.runs);
  const runs = all.filter((x) => !x.error);
  const n = runs.length || 1;
  const costs = runs.map((x) => x.cost);
  const known = costs.every((c) => c != null);
  const picks = r.triggers.flatMap((t) => t.picks.map((p) => p === (t.should === "use")));
  return {
    pass: runs.filter((x) => x.ok).length / n,
    runs: runs.length,
    time: runs.reduce((a, x) => a + x.ms, 0) / n / 1000,
    tokens: Math.round(runs.reduce((a, x) => a + x.usage.input + x.usage.output, 0) / n),
    cost: runs.length && known ? (costs as number[]).reduce((a, x) => a + x, 0) / n : null,
    triggerPass: picks.length ? picks.filter(Boolean).length / picks.length : null,
    errors: all.length - runs.length + r.triggers.reduce((a, t) => a + (t.errors?.length ?? 0), 0),
  };
}
/** Other skills a model might pick instead, so trigger tests mean something. */
export const DECOYS = [
  { name: "meeting-notes", description: "Turns a meeting transcript into notes with decisions and action items." },
  { name: "sql-helper", description: "Writes and explains SQL queries for a described database." },
  { name: "email-writer", description: "Drafts a polite, clear email from a few bullet points." },
  { name: "code-reviewer", description: "Reviews a code change for bugs and suggests fixes." },
  { name: "travel-planner", description: "Plans a day-by-day trip itinerary for a destination and budget." },
  { name: "resume-tailor", description: "Tailors a resume to a job description." },
  { name: "csv-cleaner", description: "Cleans and reshapes messy CSV data." },
  { name: "translator", description: "Translates text between languages, keeping tone." },
];
export function triggerPrompt(skill: { name: string; description: string }, prompt: string, seed: number) {
  const all = [...DECOYS.filter((d) => d.name !== skill.name), skill];
  // Deterministic shuffle so the skill isn't always last.
  for (let i = all.length - 1; i > 0; i--) {
    seed = (seed * 9301 + 49297) % 233280;
    const j = Math.floor((seed / 233280) * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return `You can use these skills:
${all.map((s) => `- ${s.name}: ${s.description}`).join("\n")}

A user sends this request:
"""
${prompt}
"""

Which one skill would you use? Reply with only its name, or "none" if no skill fits.`;
}
export function picked(reply: string, name: string) {
  return reply.trim().toLowerCase().replace(/[`"'.*]/g, "").split(/\s+/)[0] === name.toLowerCase();
}
export function frontmatter(skill: string) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(skill);
  if (!m) return { name: "", description: "" };
  try {
    const j: any = parseDocument(m[1]).toJS() ?? {};
    return { name: String(j.name ?? ""), description: String(j.description ?? "") };
  } catch {
    return { name: "", description: "" };
  }
}
export const DRAFT = `Write tests for the open skill. Reply with only YAML for evals/cases.yaml, no prose and no code fence, in this shape:
cases:
  - name: short name
    input: a realistic request a user would send
    expect:
      includes: [exact strings a correct answer must contain]   # only when certain
      excludes: [strings a correct answer must not contain]
      rubric: one or two sentences describing a good answer
triggers:
  - prompt: a request that should use this skill
    should: use
  - prompt: a related request that should not
    should: skip
Write 4 to 6 cases covering typical and tricky inputs, and 4 triggers (2 use, 2 skip).`;
export function mergeDraft(current: string, draft: string) {
  const d = parseSuite(draft.replace(/^```\w*\n|```\s*$/g, ""));
  if (!d.cases.length) throw Error("The assistant's draft had no test cases.");
  const doc = parseDocument(current || TEMPLATE);
  const base = parseSuite(current || "");
  if (!base.configs.length) doc.set("configs", [{ model: "claude-haiku-5-5", effort: "low" }]);
  if (!doc.has("runs")) doc.set("runs", 3);
  doc.set("cases", d.cases.map((c) => ({ name: c.name, input: c.input, expect: Object.fromEntries(Object.entries(c.expect).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) })));
  doc.set("triggers", d.triggers);
  return doc.toString();
}
export { stringify };
