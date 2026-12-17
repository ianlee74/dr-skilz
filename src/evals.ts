import { parseDocument, stringify } from "yaml";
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
export type Case = { name: string; input: string; expect: Expect; mocks: Mock[] };
export type Trigger = { prompt: string; should: "use" | "skip" };
export type Config = { model: string; effort?: string };
export type Suite = { configs: Config[]; runs: number; cases: Case[]; triggers: Trigger[]; tools: SuiteTool[]; mocks: Mock[] };
export type Check = { ok: boolean; label: string };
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
function parseMocks(v: unknown, where: string): Mock[] {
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
/** Notes for mocks that can never be used, because no tool by that name is offered. */
export function toolNotes(suite: Suite, kind: "skill" | "prompt" | "folder" = "skill") {
  const offered = new Set(toolNames(suite, kind));
  const unused = new Set([...suite.mocks, ...suite.cases.flatMap((c) => c.mocks)].map((m) => m.tool).filter((t) => !offered.has(t)));
  return [...unused].map((t) => `A mock for ${t} is never used: no tool by that name is offered.`);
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
      mocks: parseMocks(c?.mocks, ` in case “${String(c?.name ?? `Case ${i + 1}`)}”`),
    };
  });
  const tools = parseTools(j.tools);
  const mocks = parseMocks(j.mocks, "");
  const configs: Config[] = (Array.isArray(j.configs) ? j.configs : [])
    .filter((c: any) => c && typeof c.model === "string")
    .map((c: any) => ({ model: c.model, effort: typeof c.effort === "string" ? c.effort : undefined }));
  const triggers: Trigger[] = (Array.isArray(j.triggers) ? j.triggers : [])
    .filter((t: any) => t && typeof t.prompt === "string")
    .map((t: any) => ({ prompt: t.prompt, should: t.should === "skip" ? "skip" : "use" }));
  const runs = Math.max(1, Math.min(20, Math.round(Number(j.runs) || 3)));
  return { configs, runs, cases, triggers, tools, mocks };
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
    ok: checks.every((c) => c.ok),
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
export { stringify };
