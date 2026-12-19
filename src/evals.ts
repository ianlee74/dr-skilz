import { isSeq, LineCounter, parseDocument, stringify } from "yaml";
import type { Profile, Usage } from "./profiles";
import { cost } from "./profiles.ts";

export type Expect = { equals?: string; includes?: string[]; excludes?: string[]; rubric?: string };
/** A fixed answer for a tool call: matched on the tool's name and, optionally, a subset of its input. */
export type Mock = { tool: string; match?: Record<string, unknown>; result?: string; error?: string };
/** A tool the suite declares itself. With a `script`, live runs run it with the input as JSON on stdin. */
export type DeclaredTool = { name: string; description: string; input: Record<string, unknown>; script?: string };
export type SuiteTool = "web_fetch" | DeclaredTool;
/** One tool call in a run. Mirrors the main process's type in desktop/tools.ts. */
export type ToolCall = { name: string; input: Record<string, unknown>; output: string; error?: boolean; mocked: boolean };
/** Which runs a grader counts in when the baseline (the run without the skill) is on. */
export type Arm = "with-only" | "both";
/**
 * A grader file from a case folder (graders/<file>.md) that isn't one of the plain checks in `expect`:
 * regex, llm, tool_used, tool_order, file_exists or baseline, with its frontmatter options and body.
 */
export type Grader = { file: string; type: string; options: Record<string, unknown>; body: string; arm?: Arm; weight?: number };
/** Where a fixture file's text comes from: a file below evals/, or inline text. */
export type FileSource = { from: string } | { content: string };
export type Case = {
  name: string;
  input: string;
  expect: Expect;
  mocks: Mock[];
  /** Case folder format only: the folder below evals/, graders beyond `expect`, fixture files and other skills. */
  dir?: string;
  graders?: Grader[];
  files?: Record<string, FileSource>;
  skills?: string[];
  /** The case's own runs (prompt.md), over the suite's. */
  runs?: number;
};
export type Trigger = { prompt: string; should: "use" | "skip"; dir?: string };
export type Config = { model: string; effort?: string; off?: boolean };
export type Suite = {
  configs: Config[];
  runs: number;
  cases: Case[];
  triggers: Trigger[];
  tools: SuiteTool[];
  mocks: Mock[];
  /** "folder" for evals/<case>/prompt.md suites, the claude plugin eval layout. */
  format?: "yaml" | "folder";
  /** Also run each case without the skill and report the gain. Folder suites only; on unless turned off. */
  baseline?: boolean;
  /** Fixture files and other skills for every case. */
  files?: Record<string, FileSource>;
  skills?: string[];
  /** Case folders that couldn't be read, with why. */
  problems?: string[];
};
/** `skipped`: a check Dr Skilz can't run (shown, but not counted). */
export type Check = { ok: boolean; label: string; skipped?: boolean };
export type RunResult = {
  ok: boolean;
  checks: Check[];
  text: string;
  ms: number;
  usage: Usage;
  cost: number | null;
  tools?: ToolCall[];
  warnings?: string[];
  error?: string;
};
export const BUILTIN_TOOLS = ["read_file", "run_script", "web_fetch"];
const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** `na`: the case can't run on this setup (mocked tools need the Anthropic API). `without`: runs without the skill (the baseline). */
export type CaseResult = { name: string; runs: RunResult[]; na?: boolean; without?: RunResult[]; skipped?: number };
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
# Tools the model can call besides the skill's own files, and fixed results for them.
# Tests never call web_fetch or declared tools for real: an unmatched call gets a tool error.
# Tools and mocks run on the Anthropic API only.
# tools:
#   - web_fetch
#   - name: lookup_order
#     description: Look up an order by id in the shop's API.
#     input:
#       type: object
#       properties: { id: { type: string } }
#       required: [id]
#     script: scripts/lookup_order.py   # optional; used by live runs only
# mocks:                                 # defaults for every case; a case can have its own mocks too
#   - tool: web_fetch
#     match: { url: https://status.example.com }
#     result: All systems normal.
#   - tool: lookup_order
#     result: { id: "42", status: shipped }
`;
export function parseMocks(v: unknown, where: string): Mock[] {
  if (v == null) return [];
  if (!Array.isArray(v)) throw Error(`cases.yaml: mocks${where} must be a list.`);
  return v.map((m: any) => {
    if (!isMap(m) || typeof m.tool !== "string" || !m.tool) throw Error(`cases.yaml: each mock${where} needs a tool.`);
    if ("result" in m && "error" in m) throw Error(`cases.yaml: the mock for ${m.tool}${where} has both a result and an error; keep one.`);
    if (m.match != null && !isMap(m.match)) throw Error(`cases.yaml: the mock for ${m.tool}${where} has a match that isn't a map of input values.`);
    const out: Mock = { tool: m.tool };
    if (isMap(m.match)) out.match = m.match;
    if ("error" in m) out.error = String(m.error ?? "");
    else out.result = typeof m.result === "string" ? m.result : "result" in m ? JSON.stringify(m.result ?? null, null, 2) : "";
    return out;
  });
}
function parseTools(v: unknown): SuiteTool[] {
  if (v == null) return [];
  if (!Array.isArray(v)) throw Error("cases.yaml: tools must be a list.");
  const out: SuiteTool[] = [];
  const seen = new Set<string>();
  for (const t of v as unknown[]) {
    if (typeof t === "string") {
      if (t === "web_fetch") {
        if (!out.includes("web_fetch")) out.push("web_fetch");
      } else if (t !== "read_file" && t !== "run_script")
        throw Error(`cases.yaml: ${t} isn't a built-in tool. Declare it with a name, description and input.`);
      continue;
    }
    if (!isMap(t)) throw Error("cases.yaml: each tool is web_fetch or a map with a name, description and input.");
    const name = String(t.name ?? "");
    if (!TOOL_NAME.test(name)) throw Error(`cases.yaml: “${name}” isn't a valid tool name. Use 1 to 64 letters, digits, _ or -.`);
    if (BUILTIN_TOOLS.includes(name)) throw Error(`cases.yaml: ${name} is a built-in tool; give your tool another name.`);
    if (seen.has(name)) throw Error(`cases.yaml: the tool ${name} is declared twice.`);
    if (!isMap(t.input)) throw Error(`cases.yaml: the tool ${name} needs an input schema (a map, like type: object).`);
    seen.add(name);
    out.push({
      name,
      description: String(t.description ?? ""),
      input: t.input,
      ...(typeof t.script === "string" && t.script ? { script: t.script } : {}),
    });
  }
  return out;
}
/** Strict JSON equality: same types, same keys, same values. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isMap(a) && isMap(b)) {
    const ka = Object.keys(a),
      kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => k in b && same(a[k], b[k]));
  }
  return false;
}
/** Each key in `mock.match` must equal the input's value; other input keys are ignored. */
export function matches(mock: Mock, input: Record<string, unknown>) {
  return Object.entries(mock.match ?? {}).every(([k, v]) => k in (input ?? {}) && same(v, input[k]));
}
/** The case's mocks first, then the suite's, each in file order; the first match wins. */
export function mockFor(name: string, input: Record<string, unknown>, caseMocks: Mock[] = [], suiteMocks: Mock[] = []) {
  return [...caseMocks, ...suiteMocks].find((m) => m.tool === name && matches(m, input));
}
/** The names of the tools a run offers the model. Live runs leave out declared tools without a script. */
export function toolNames(suite: Pick<Suite, "tools"> | null, kind: "skill" | "prompt" | "folder", mode: "live" | "mocked" = "mocked") {
  const out = kind === "prompt" ? [] : ["read_file", "run_script"];
  for (const t of suite?.tools ?? []) {
    if (t === "web_fetch") out.push(t);
    else if (mode === "mocked" || t.script) out.push(t.name);
  }
  return out;
}
const unusedMock = (t: string) => `A mock for ${t} is never used: no tool by that name is offered.`;
/** Notes for mocks that can never be used, because no tool by that name is offered. */
export function toolNotes(suite: Suite, kind: "skill" | "prompt" | "folder" = "skill") {
  const offered = new Set(toolNames(suite, kind));
  const unused = new Set([...suite.mocks, ...suite.cases.flatMap((c) => c.mocks)].map((m) => m.tool).filter((t) => !offered.has(t)));
  return [...unused].map(unusedMock);
}
/** Tool calls in today's shape, from either records or older "name path" strings. */
export function toolCalls(v: unknown): ToolCall[] {
  if (!Array.isArray(v)) return [];
  const out: ToolCall[] = [];
  for (const x of v) {
    if (typeof x === "string" && x.trim()) {
      const [name, ...rest] = x.trim().split(" ");
      out.push({ name, input: rest.length ? { path: rest.join(" ") } : {}, output: "", mocked: false });
    } else if (isMap(x) && typeof x.name === "string") {
      out.push({
        name: x.name,
        input: isMap(x.input) ? x.input : {},
        output: typeof x.output === "string" ? x.output : "",
        ...(x.error ? { error: true } : {}),
        mocked: !!x.mocked,
      });
    }
  }
  return out;
}
/** A short form of a tool call's input for one-line lists: the path or URL, or compact JSON. */
export function shortInput(input: Record<string, unknown>, max = 60) {
  const v = typeof input.url === "string" ? input.url : typeof input.path === "string" ? input.path : Object.keys(input).length ? JSON.stringify(input) : "";
  return v.length > max ? v.slice(0, max - 1) + "…" : v;
}
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x != null).map(String) : typeof v === "string" ? [v] : []);
/** One item of `cases:` as the runner reads it; `i` is its index in the list. Shared by parseSuite and the explainer. */
export function readCase(c: any, i: number): Case {
  const e = c?.expect ?? {};
  const name = String(c?.name ?? `Case ${i + 1}`);
  return {
    name,
    input: String(c?.input ?? ""),
    expect: {
      equals: e.equals != null ? String(e.equals) : undefined,
      includes: strings(e.includes),
      excludes: strings(e.excludes),
      rubric: typeof e.rubric === "string" && e.rubric.trim() ? e.rubric : undefined,
    },
    mocks: parseMocks(c?.mocks, ` in case “${name}”`),
  };
}
/** One item of `triggers:` as the runner reads it, or null when it has no prompt and is skipped. */
function readTrigger(t: any): Trigger | null {
  if (!t || typeof t.prompt !== "string") return null;
  return { prompt: t.prompt, should: t.should === "skip" ? "skip" : "use" };
}
export function parseSuite(text: string): Suite {
  const doc = parseDocument(text || "{}");
  if (doc.errors.length) throw Error("cases.yaml: " + doc.errors[0].message.split("\n")[0]);
  const j: any = doc.toJS() ?? {};
  const cases: Case[] = (Array.isArray(j.cases) ? j.cases : []).map(readCase);
  const tools = parseTools(j.tools);
  const mocks = parseMocks(j.mocks, "");
  const configs: Config[] = (Array.isArray(j.configs) ? j.configs : [])
    .filter((c: any) => c && typeof c.model === "string")
    .map((c: any) => ({ model: c.model, effort: typeof c.effort === "string" ? c.effort : undefined, ...(c.off === true ? { off: true } : {}) }));
  const triggers: Trigger[] = (Array.isArray(j.triggers) ? j.triggers : []).map(readTrigger).filter((t: Trigger | null): t is Trigger => !!t);
  const runs = Math.max(1, Math.min(20, Math.round(Number(j.runs) || 3)));
  return { configs, runs, cases, triggers, tools, mocks };
}
/** Rewrites the configs and runs of a suite, keeping the rest of the file and its comments. */
export function setConfigs(text: string, configs: Config[], runs: number) {
  const doc = parseDocument(text || "{}");
  doc.set("runs", runs);
  doc.set(
    "configs",
    configs.map((c) => ({ model: c.model, ...(c.effort ? { effort: c.effort } : {}), ...(c.off ? { off: true } : {}) })),
  );
  return doc.toString();
}
/** Adds a case, editing the document in place so the other cases' mocks and comments survive. */
export function appendCase(text: string, c: Pick<Case, "name" | "input" | "expect"> & { mocks?: Mock[] }) {
  const doc = parseDocument(text || "{}");
  const list: any = doc.get("cases");
  const item = { name: c.name, input: c.input, expect: c.expect, ...(c.mocks?.length ? { mocks: c.mocks } : {}) };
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
/** Dr Skilz's tool names for the claude plugin eval runner's. */
const TOOL_ALIAS: Record<string, string> = { Read: "read_file", Bash: "run_script", WebFetch: "web_fetch" };
const toolName = (t: unknown) => TOOL_ALIAS[String(t)] ?? String(t);
/** Which arm a run is in: with the skill, or the baseline without it. */
export type RunArm = "with" | "without";
const isSkillCheck = (g: Grader) => g.type === "tool_used" && String(g.options.tool) === "Skill";
/** Whether a grader counts in this arm: with-only graders, and skill-fired checks unless marked both, count only with the skill. */
export function countsIn(g: Grader, arm: RunArm) {
  if (arm === "with") return true;
  return g.arm === "both" || (g.arm !== "with-only" && !isSkillCheck(g));
}
function regexOf(pattern: unknown, flags: unknown) {
  const f = String(flags ?? "").replace(/[^is]/g, "");
  return new RegExp(String(pattern ?? ""), f + "g");
}
/**
 * Checks for a case's graders beyond `expect`, other than llm graders (judged like a rubric).
 * Graders Dr Skilz can't run (file_exists, baseline, file targets) are shown as skipped.
 */
export function gradeGraders(text: string, graders: Grader[], o: { tools?: ToolCall[]; skill?: string; arm?: RunArm } = {}): Check[] {
  const arm = o.arm ?? "with";
  const tools = o.tools ?? [];
  const out: Check[] = [];
  for (const g of graders) {
    if (!countsIn(g, arm) || g.type === "llm") continue;
    const name = g.file.replace(/\.md$/, "");
    const skip = (why: string) => out.push({ ok: true, skipped: true, label: `${name}: not run in Dr Skilz (${why})` });
    try {
      if (g.type === "regex") {
        const target = g.options.target ?? "last_message";
        let hay: string;
        if (target === "last_message") hay = text;
        else if (target === "trace") hay = JSON.stringify(tools.map((t) => ({ name: t.name, input: t.input, output: t.output }))) + "\n" + text;
        else if (target === "mock_calls") hay = JSON.stringify(tools.filter((t) => t.mocked).map((t) => ({ name: t.name, input: t.input })));
        else {
          skip("files after the run aren't kept");
          continue;
        }
        const n = (hay.match(regexOf(g.options.pattern, g.options.flags)) ?? []).length;
        const match = String(g.options.match ?? "contains");
        const count = /^count:(\d+)$/.exec(match);
        const ok = match === "not_contains" ? n === 0 : count ? n === Number(count[1]) : n > 0;
        const what = match === "not_contains" ? "Avoids" : count ? `Matches ${count[1]} times:` : "Matches";
        out.push({ ok, label: `${name}: ${what} /${g.options.pattern}/${count ? ` (found ${n})` : ""}` });
      } else if (g.type === "tool_used") {
        const want = String(g.options.tool ?? "");
        const re = g.options.input_match != null ? regexOf(g.options.input_match, "") : null;
        const hits =
          want === "Skill"
            ? arm === "with" && (!re || re.test(JSON.stringify({ skill: o.skill ?? "" })))
              ? 1
              : 0
            : tools.filter((t) => toolName(t.name) === toolName(want) && (!re || ((re.lastIndex = 0), re.test(JSON.stringify(t.input))))).length;
        const min = g.options.min == null ? 1 : Number(g.options.min);
        const max = g.options.max == null ? Infinity : Number(g.options.max);
        const never = max === 0;
        out.push({ ok: hits >= min && hits <= max, label: never ? `${name}: never uses ${want}` : `${name}: uses ${want} (${hits} time${hits === 1 ? "" : "s"})` });
      } else if (g.type === "tool_order") {
        const first = (t: unknown) => tools.findIndex((x) => toolName(x.name) === toolName(t));
        const a = first(g.options.before),
          b = first(g.options.after);
        out.push({ ok: a >= 0 && b >= 0 && a < b, label: `${name}: ${g.options.before} before ${g.options.after}` });
      } else if (g.type === "file_exists") skip("files after the run aren't kept");
      else if (g.type === "baseline") skip("baseline graders need the official runner");
      else skip(`unknown grader type ${g.type}`);
    } catch (e) {
      out.push({ ok: false, label: `${name}: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  return out;
}
/** The rubric text of each llm grader that counts in this arm. */
export function llmCriteria(graders: Grader[], arm: RunArm = "with") {
  return graders
    .filter((g) => g.type === "llm" && countsIn(g, arm))
    .map((g) => ({ name: g.file.replace(/\.md$/, ""), criteria: [g.options.criteria, g.body].filter((x) => typeof x === "string" && x.trim()).join("\n\n") }))
    .filter((x) => x.criteria);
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
export function runResult(text: string, checks: Check[], ms: number, usage: Usage, profile?: Profile, tools?: unknown, warnings?: string[]): RunResult {
  return {
    ok: checks.every((c) => c.ok || c.skipped),
    checks,
    text,
    ms,
    usage,
    cost: cost(profile, usage),
    tools: tools == null ? undefined : toolCalls(tools),
    ...(warnings?.length ? { warnings } : {}),
  };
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
/** A plain-English note for one case or trigger of an evals file, with the lines it explains. */
export type Note = {
  /** "note:case:<i>" or "note:trigger:<i>"; i is the item's index in its YAML list. */
  id: string;
  kind: "case" | "trigger";
  title: string;
  text: string;
  warnings: string[];
  /** 1-based first line of the list item. */
  line: number;
  /** 1-based last non-blank line of the list item. */
  endLine: number;
};
/** Notes for an evals file; `head` holds the sentences every note would share. */
export type Explained = { notes: Note[]; head: string[]; warnings: string[]; error?: string };
type Kind = "skill" | "prompt" | "folder";
const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + "…" : s);
const q = (s: string) => `“${s}”`;
/** "A", "A and B", "A, B and C". */
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const builtin = (t: string) => t === "read_file" || t === "run_script";
export const hasText = (e: Expect) => e.equals !== undefined || !!e.includes?.length || !!e.excludes?.length;
function mockWhat(m: Mock) {
  const when = Object.entries(m.match ?? {}).map(([k, v]) => `${k} is ${JSON.stringify(v)}`);
  const gives = m.error !== undefined ? `returns an error ${q(cut(oneLine(m.error), 60))}` : `returns ${q(cut(oneLine(m.result ?? ""), 60))}`;
  return (when.length ? `(when ${and(when)}) ` : "") + gives;
}
/** What one case sends, how it passes and what its tools do, from the same rules `grade` and `mockFor` follow. */
export function explainCase(c: Case, suite: Suite, kind: Kind = "skill"): { text: string; warnings: string[] } {
  const out: string[] = [];
  const warnings: string[] = [];
  const lines = c.input.trim() ? c.input.replace(/^\s*\n|\s+$/g, "").split(/\r?\n/) : [""];
  out.push(`Sends ${q(cut(lines[0].trim(), 80))}${lines.length > 1 ? ` (${lines.length} lines)` : ""}.`);
  const e = c.expect;
  const pass: string[] = [];
  if (e.equals !== undefined) pass.push(`the whole answer is ${q(e.equals)}`);
  if (e.includes?.length) pass.push(`the answer contains ${and(e.includes.map(q))}`);
  if (e.excludes?.length) pass.push(`it never says ${and(e.excludes.map(q))}`);
  if (e.rubric) pass.push(`a judge model agrees with the rubric ${q(cut(oneLine(e.rubric), 160))}`);
  if (pass.length) out.push(`Passes when ${and(pass)}.`);
  const offered = toolNames(suite, kind);
  const tools = [...new Set([...offered.filter((t) => !builtin(t)), ...c.mocks.map((m) => m.tool), ...suite.mocks.map((m) => m.tool)])];
  const clauses = tools.map((t) => {
    const mine = c.mocks.filter((m) => m.tool === t);
    const theirs = suite.mocks.some((m) => m.tool === t);
    if (mine.length && theirs) return `${t}: this case's mock, then the suite's`;
    if (mine.length === 1) return `${t}: this case's mock ${mockWhat(mine[0])}`;
    if (mine.length) return `${t}: this case's ${mine.length} mocks, and the first that matches wins`;
    if (theirs) return `${t}: the suite's default mock`;
    return `${t} has no mock, so a call gets a tool error`;
  });
  if (clauses.length) out.push(clauses.join("; ") + ".");
  if (!hasText(e) && !e.rubric) warnings.push("No checks: this case always passes.");
  if (!c.input.trim()) warnings.push("The input is empty: the model gets a blank request.");
  const banned = new Set((e.excludes ?? []).map(norm));
  const clash = new Set<string>();
  for (const s of e.includes ?? [])
    if (banned.has(norm(s)) && !clash.has(norm(s))) {
      clash.add(norm(s));
      warnings.push(`${q(s)} is both required and forbidden, so this case can never pass.`);
    }
  for (const t of new Set(c.mocks.map((m) => m.tool))) if (!offered.includes(t)) warnings.push(unusedMock(t));
  return { text: out.join(" "), warnings };
}
/** The number of other skills a trigger test offers beside this one. */
const decoys = (name?: string) => DECOYS.filter((d) => d.name !== name).length;
/** What one trigger test checks, from the same rules `triggerPrompt` and `picked` follow. */
export function explainTrigger(t: Trigger, _suite: Suite, o: { kind?: Kind; skill?: { name: string; description: string } } = {}): { text: string; warnings: string[] } {
  const n = decoys(o.skill?.name);
  const target = t.should === "skip" ? "another skill, or none," : "this skill";
  const text = `Checks that a model choosing among this skill and ${n} others picks ${target} for ${q(cut(oneLine(t.prompt), 80))}. Each run is one pick.`;
  const warnings: string[] = [];
  if (o.kind === "prompt") warnings.push("Prompts don't run trigger tests; only skills do.");
  else if (o.skill && !o.skill.description.trim()) warnings.push("Trigger tests need a description in SKILL.md's frontmatter to run.");
  return { text, warnings };
}
/** Notes for every case and trigger in an evals file, written by code with no model call. */
export function explainSuite(text: string, o: { kind?: Kind; skill?: { name: string; description: string }; model?: string } = {}): Explained {
  let suite: Suite;
  try {
    suite = parseSuite(text);
  } catch (e) {
    return { notes: [], head: [], warnings: [], error: e instanceof Error ? e.message : String(e) };
  }
  const kind = o.kind ?? "skill";
  const lineCounter = new LineCounter();
  const doc = parseDocument(text || "{}", { lineCounter });
  const j: any = doc.toJS() ?? {};
  /** The 1-based lines an item node covers, ignoring trailing blank lines. */
  const span = (node: any, fallback: number) => {
    const r = node?.range;
    if (!r) return { line: fallback, endLine: fallback };
    let end = r[1];
    while (end > r[0] && /\s/.test(text[end - 1])) end--;
    return { line: lineCounter.linePos(r[0]).line, endLine: lineCounter.linePos(Math.max(r[0], end - 1)).line };
  };
  const keyLine = (key: string) => {
    const pair: any = (doc.contents as any)?.items?.find?.((p: any) => p?.key?.value === key);
    return pair?.key?.range ? lineCounter.linePos(pair.key.range[0]).line : 1;
  };
  const notes: Note[] = [];
  const cases = doc.get("cases");
  if (isSeq(cases) && Array.isArray(j.cases))
    cases.items.forEach((node, i) => {
      const c = readCase(j.cases[i], i);
      const { text: t, warnings } = explainCase(c, suite, kind);
      notes.push({ id: `note:case:${i}`, kind: "case", title: c.name, text: t, warnings, ...span(node, keyLine("cases")) });
    });
  const triggers = doc.get("triggers");
  if (isSeq(triggers) && Array.isArray(j.triggers))
    triggers.items.forEach((node, i) => {
      const raw = j.triggers[i];
      const t = readTrigger(raw) ?? { prompt: "", should: raw?.should === "skip" ? "skip" : "use" };
      const { text: s, warnings } = explainTrigger(t, suite, o);
      const own: string[] = [];
      if (typeof raw?.prompt !== "string") own.push("This trigger has no prompt, so it is skipped.");
      if (raw?.should != null && raw.should !== "use" && raw.should !== "skip") own.push(`should: ${q(String(raw.should))} isn't use or skip, so it counts as use.`);
      notes.push({ id: `note:trigger:${i}`, kind: "trigger", title: `Trigger: ${t.should}`, text: s, warnings: [...own, ...warnings], ...span(node, keyLine("triggers")) });
    });
  if (!notes.length) return { notes, head: [], warnings: [] };
  const head: string[] = [];
  const times = suite.runs === 1 ? "once" : `${suite.runs} times`;
  if (suite.configs.length > 1) head.push(`Each case runs ${times} on each of ${suite.configs.length} setups.`);
  else head.push(`Each case runs ${times} on ${suite.configs[0]?.model ?? o.model ?? "the default model"}.`);
  if (suite.cases.some((c) => hasText(c.expect))) head.push("Text checks ignore case and extra spaces.");
  if (suite.tools.length || suite.mocks.length || suite.cases.some((c) => c.mocks.length)) head.push("Tools and mocks run on the Anthropic API only.");
  const warnings: string[] = [];
  const should = suite.triggers.map((t) => t.should);
  if (should.length >= 2 && should.every((s) => s === "use")) warnings.push("All trigger tests say use: add some that should skip, so over-triggering is caught.");
  if (should.length >= 2 && should.every((s) => s === "skip")) warnings.push("All trigger tests say skip: add some that should use the skill.");
  warnings.push(...toolNotes({ ...suite, cases: [] }, kind));
  return { notes, head, warnings };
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
  // A redrafted case keeps the mocks written by hand for the case of the same name.
  const raw: any = doc.toJS() ?? {};
  const oldMocks = new Map<string, unknown>();
  for (const c of Array.isArray(raw.cases) ? raw.cases : []) if (c?.mocks != null && c?.name != null) oldMocks.set(String(c.name), c.mocks);
  doc.set(
    "cases",
    d.cases.map((c) => ({
      name: c.name,
      input: c.input,
      expect: Object.fromEntries(Object.entries(c.expect).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))),
      ...(oldMocks.has(c.name) ? { mocks: oldMocks.get(c.name) } : {}),
    })),
  );
  doc.set("triggers", d.triggers);
  return doc.toString();
}

// Tests page: editing one case, diagnosing failures and suggesting cases ----------------
/** A case's expect block as written to YAML, without empty lists. */
export function expectOut(e: Expect) {
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)));
}
/** Whether a case's runs need tools, which only the Anthropic API can run. */
export const needsTools = (suite: Pick<Suite, "tools" | "mocks">, c: Pick<Case, "mocks">) => suite.tools.length > 0 || suite.mocks.length > 0 || c.mocks.length > 0;
const caseIndex = (items: any[], name: string) => items.findIndex((x, k) => readCase(x?.toJSON?.() ?? x, k).name === name);
/** Replaces the case named `name`, keeping its mocks and the rest of the file. */
export function replaceCase(text: string, name: string, c: Pick<Case, "name" | "input" | "expect">) {
  const doc = parseDocument(text || "{}");
  const list: any = doc.get("cases");
  const items: any[] = list?.items ?? [];
  const i = caseIndex(items, name);
  if (i < 0) throw Error(`There's no case named “${name}” in the tests file any more.`);
  const old: any = items[i];
  old.set("name", c.name);
  old.set("input", c.input);
  old.set("expect", doc.createNode(expectOut(c.expect)));
  return doc.toString();
}
/** Removes the case named `name`. */
export function removeCase(text: string, name: string) {
  const doc = parseDocument(text || "{}");
  const list: any = doc.get("cases");
  const i = caseIndex(list?.items ?? [], name);
  if (i >= 0) list.delete(i);
  return doc.toString();
}
/** Removes the trigger test with this prompt. */
export function removeTrigger(text: string, prompt: string) {
  const doc = parseDocument(text || "{}");
  const list: any = doc.get("triggers");
  const items: any[] = list?.items ?? [];
  const i = items.findIndex((x) => (x?.toJSON?.() ?? x)?.prompt === prompt);
  if (i >= 0) list.delete(i);
  return doc.toString();
}
/** What a case folder adds beyond its YAML: fixture files, other skills and other graders, for prompts. */
export function caseContext(c: Partial<Pick<Case, "files" | "skills" | "graders">>) {
  const out: string[] = [];
  const files = Object.entries(c.files ?? {});
  if (files.length)
    out.push(
      "Fixture files written over the skill's own files for this case's runs (the skill sees these, not the originals): " +
        files.map(([d, s]) => `${d} <- ${"from" in s ? "evals/" + s.from : "inline text"}`).join("; ") +
        ".",
    );
  if (c.skills?.length) out.push(`Other skills copied into the run as skills/<name>/: ${c.skills.join(", ")}.`);
  if (c.graders?.length)
    out.push(`Other graders: ${c.graders.map((g) => `${g.file} (${g.type}${Object.keys(g.options).length ? " " + JSON.stringify(g.options) : ""}${g.arm ? ", " + g.arm : ""})`).join("; ")}.`);
  return out.length ? out.join("\n") + "\n" : "";
}
/** A case as YAML, for prompts and for showing a suggested change. */
export function caseYaml(c: Pick<Case, "name" | "input" | "expect">) {
  return stringify([{ name: c.name, input: c.input, expect: expectOut(c.expect) }]).trimEnd();
}
/** Share of completed runs that passed, or null when none completed. */
export function passRate(runs: RunResult[]) {
  const done = runs.filter((x) => !x.error);
  return done.length ? done.filter((x) => x.ok).length / done.length : null;
}
/** Adds `add` on the line after the first line containing `after`, or at the end. */
export function insertAfter(text: string, after: string, add: string) {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const at = after.trim() ? lines.findIndex((l) => l.includes(after.trim())) : -1;
  const block = add.trimEnd().split(/\r?\n/);
  if (at < 0) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return [...lines, "", ...block, ""].join(nl);
  }
  lines.splice(at + 1, 0, ...block);
  return lines.join(nl);
}
const json = (reply: string) => {
  const m = /\{[\s\S]*\}/.exec(reply);
  return JSON.parse(m ? m[0] : reply);
};
export type Cause = "test" | "skill";
export type Diagnosis = {
  verdict: Cause | "both";
  summary: string;
  groups: { setups: string[]; cause: Cause; why: string }[];
  /** A rewritten case, when the test is wrong. */
  fixCase?: Pick<Case, "name" | "input" | "expect">;
  /** Text to add to the skill, after the line containing `after`, when the skill is wrong. */
  fixSkill?: { after: string; add: string };
};
export type Failure = { setup: string; runs: { checks: Check[]; text: string }[] };
export function diagnosePrompt(c: Case, failures: Failure[], skill: string, kind: "skill" | "prompt" | "folder" = "skill") {
  const what = kind === "prompt" ? "prompt" : "skill";
  const runs = failures
    .map(
      (f) =>
        `Setup ${f.setup}:\n` +
        f.runs
          .map((r, i) => `  Run ${i + 1} failed: ${r.checks.filter((k) => !k.ok).map((k) => k.label).join("; ") || "no check passed"}\n  Answer: """${r.text.slice(0, 1500)}"""`)
          .join("\n"),
    )
    .join("\n\n");
  return `A test case for an AI ${what} failed. Decide, for each setup, whether the TEST is wrong (the answer was good, but a check is too strict, too literal or contradictory, or its mocks don't match what a good answer does) or the ${what.toUpperCase()} is wrong (the answer really is bad, and the instructions should change).

The ${what}:
"""
${skill.slice(0, 12000)}
"""

The test case:
${caseYaml(c)}
${caseContext(c)}
Failing runs:
${runs}

Reply with only JSON:
{"verdict": "test" | "skill" | "both",
 "summary": one or two plain sentences a non-programmer understands,
 "groups": [{"setups": [setup names exactly as given], "cause": "test" | "skill", "why": one sentence}],
 "fixCase": the whole corrected case {"name", "input", "expect": {"includes": [], "excludes": [], "rubric": ""}} when the test is wrong, else null,
 "fixSkill": {"after": an exact line from the ${what} to add after, or "" for the end, "add": the text to add} when the ${what} is wrong, else null}`;
}
const cause = (v: unknown): Cause => (v === "test" ? "test" : "skill");
export function parseDiagnosis(reply: string): Diagnosis {
  const j = json(reply);
  const groups = (Array.isArray(j.groups) ? j.groups : [])
    .filter((g: any) => g && Array.isArray(g.setups))
    .map((g: any) => ({ setups: g.setups.map(String), cause: cause(g.cause), why: String(g.why ?? "") }));
  const verdict = j.verdict === "test" || j.verdict === "both" ? j.verdict : "skill";
  const out: Diagnosis = { verdict, summary: String(j.summary ?? ""), groups };
  if (j.fixCase && typeof j.fixCase === "object" && typeof j.fixCase.input === "string") {
    const { name, input, expect } = readCase(j.fixCase, 0);
    out.fixCase = { name, input, expect };
  }
  if (j.fixSkill && typeof j.fixSkill === "object" && typeof j.fixSkill.add === "string" && j.fixSkill.add.trim())
    out.fixSkill = { after: String(j.fixSkill.after ?? ""), add: j.fixSkill.add };
  return out;
}
/** What the check before a run found for a suggested case. In memory only. */
export type SuggestionCheck =
  | { state: "ok" }
  | { state: "fixed"; problems: string[]; before?: Pick<Case, "input" | "expect"> }
  | { state: "flagged"; problems: string[] }
  | { state: "undone"; problems: string[] }
  | { state: "unchecked"; error: string };
export type Suggested = Pick<Case, "name" | "input" | "expect"> & { why: string; check?: SuggestionCheck };
export type Retire = { kind: "case" | "trigger"; name: string; why: string };
export type Advice = { add: Suggested[]; retire: Retire[] };
export function advisePrompt(suite: Suite, skill: string, results: string, kind: "skill" | "prompt" | "folder" = "skill") {
  const what = kind === "prompt" ? "prompt" : "skill";
  return `You review the test suite of an AI ${what}. Suggest up to 3 new test cases that would catch problems the current cases miss (a rule in the ${what} nothing checks, a tricky or edge input, a realistic mistake users make), and name cases or trigger tests that aren't pulling their weight (duplicates, or checks other cases already cover). Don't suggest a case that repeats one that exists. Name nothing to retire unless you're sure.

The ${what}:
"""
${skill.slice(0, 12000)}
"""

The tests:
${stringify({ cases: suite.cases.map((c) => ({ name: c.name, input: c.input, expect: expectOut(c.expect) })), triggers: suite.triggers }).trimEnd()}

Last results:
${results || "No runs yet."}

Reply with only JSON:
{"add": [{"name": short name, "input": a realistic request, "expect": {"includes": [only words a correct answer must contain], "excludes": [], "rubric": what a good answer does}, "why": one sentence on what it catches}],
 "retire": [{"kind": "case" | "trigger", "name": the case's name or the trigger's prompt exactly, "why": one sentence}]}`;
}
export function parseAdvice(reply: string, suite: Suite): Advice {
  const j = json(reply);
  const names = new Set(suite.cases.map((c) => c.name));
  const add: Suggested[] = (Array.isArray(j.add) ? j.add : [])
    .filter((a: any) => a && typeof a.input === "string" && a.input.trim())
    .map((a: any, i: number) => {
      const { name, input, expect } = readCase(a, i);
      return { name, input, expect, why: String(a.why ?? "") };
    })
    .filter((a: Suggested) => !names.has(a.name));
  const prompts = new Set(suite.triggers.map((t) => t.prompt));
  const retire: Retire[] = (Array.isArray(j.retire) ? j.retire : [])
    .filter((r: any) => r && typeof r.name === "string")
    .map((r: any) => ({ kind: r.kind === "trigger" ? "trigger" : "case", name: r.name, why: String(r.why ?? "") }))
    .filter((r: Retire) => (r.kind === "case" ? names.has(r.name) : prompts.has(r.name)));
  return { add, retire };
}
/** A prompt that checks new suggested cases, without running them, for checks a good answer could fail. */
export function checkCasesPrompt(cases: Suggested[], skill: string, kind: "skill" | "prompt" | "folder" = "skill") {
  const what = kind === "prompt" ? "prompt" : "skill";
  const list = cases.map((c) => `${caseYaml(c)}\n# Why it was suggested: ${c.why || "(not given)"}`).join("\n\n");
  return `You check new test cases for an AI ${what} before they run. For each case, decide whether a GOOD answer from this ${what} could fail it. That happens when:
- an "includes" word is one a correct answer may not use (too literal);
- an "excludes" word is one a correct answer might use;
- "includes" and "excludes" contradict each other, or contradict the rubric;
- the rubric asks for something the ${what} doesn't do and a user wouldn't reasonably expect;
- the input lacks what the expected answer needs (for example, asking for an invoice's vendor with no invoice);
- the case is impossible to judge.
A case that tests a real rule of the ${what}, or a reasonable user expectation, is NOT a problem: those are the gaps these cases are meant to find.

The ${what}:
"""
${skill.slice(0, 12000)}
"""

The new cases:
${list}

Reply with only JSON:
{"cases": [{"name": the case's name exactly as given, "problems": [one plain sentence each; empty when there are none], "fixed": the whole corrected case {"name", "input", "expect": {"includes": [], "excludes": [], "rubric": ""}} when it has problems you can fix, else null}]}`;
}
export type CheckResult = { problems: string[]; fixed?: Pick<Case, "name" | "input" | "expect"> };
/** Reads the check's reply, by case name. Unknown names are ignored; a case missing from the reply has no problems. */
export function parseCheck(reply: string, cases: Pick<Case, "name" | "input" | "expect">[]): Map<string, CheckResult> {
  const j = json(reply);
  const out = new Map<string, CheckResult>(cases.map((c) => [c.name, { problems: [] }]));
  const byName = new Map(cases.map((c) => [c.name, c]));
  for (const e of Array.isArray(j?.cases) ? j.cases : []) {
    if (!e || typeof e.name !== "string" || !byName.has(e.name)) continue;
    const orig = byName.get(e.name)!;
    const problems: string[] = (Array.isArray(e.problems) ? e.problems : []).map((p: unknown) => String(p ?? "").trim()).filter(Boolean);
    const r: CheckResult = { problems };
    if (problems.length && e.fixed && typeof e.fixed === "object") {
      const { input, expect } = readCase(e.fixed, 0);
      const fixed = { name: orig.name, input, expect };
      if (input.trim() && caseYaml(fixed) !== caseYaml(orig)) r.fixed = fixed;
    }
    out.set(e.name, r);
  }
  return out;
}
export { stringify };
/** The skill's average gain on one setup: pass rate with it minus without it, over cases run both ways. */
export function meanDelta(r: ConfigResult): number | null {
  const ds = r.cases
    .map((c) => {
      const a = passRate(c.runs),
        b = passRate(c.without ?? []);
      return a == null || b == null ? null : a - b;
    })
    .filter((x): x is number => x != null);
  return ds.length ? ds.reduce((a, x) => a + x, 0) / ds.length : null;
}

/**
 * How many test requests run at once on each route. Routes don't share rate limits, so each gets its own lane.
 * The Anthropic SDK retries 429 and 529 with backoff; OpenAI requests have no retry, so their lane is smaller.
 * Subscription CLIs start a process per request, and Ollama runs on this computer.
 */
export const LANE_LIMITS: Record<string, number> = { anthropic: 8, openai: 4, "claude-code": 4, codex: 4, ollama: 2 };
export const DEFAULT_LANE = 3;
/** Failed runs of a case, with the skill, after which a run checks early whether the test itself is wrong. */
export const EARLY_FAILS = 2;
export const laneLimit = (route: string) => LANE_LIMITS[route] ?? DEFAULT_LANE;

/**
 * Runs jobs in lanes: jobs in one lane run at most `limit(lane)` at a time, in order, and lanes run side by side.
 * `stop` is checked before each job starts; jobs already started finish.
 * `opts.gate`, when given, is awaited before each job is taken (a pause); `opts.skip` drops a job without running it.
 */
export async function runLanes<J>(
  jobs: J[],
  laneOf: (j: J) => string,
  limit: (lane: string) => number,
  work: (j: J) => Promise<void>,
  stop: () => boolean = () => false,
  opts?: { gate?: () => Promise<void> | void; skip?: (j: J) => boolean },
) {
  const lanes = new Map<string, J[]>();
  for (const j of jobs) {
    const k = laneOf(j);
    lanes.set(k, [...(lanes.get(k) ?? []), j]);
  }
  await Promise.all(
    [...lanes].flatMap(([k, queue]) =>
      Array.from({ length: Math.max(1, Math.min(limit(k), queue.length)) }, async () => {
        while (queue.length && !stop()) {
          if (opts?.gate) {
            await opts.gate();
            if (stop()) break;
          }
          const j = queue.shift();
          if (j === undefined) break; // another worker took the last job while this one waited
          if (opts?.skip?.(j)) continue;
          await work(j);
        }
      }),
    ),
  );
}
