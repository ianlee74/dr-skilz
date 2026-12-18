// Case folder tests: the claude plugin eval layout (evals/<case>/prompt.md + graders/*.md), read into the
// same Suite the runner and grader use, plus evals/drskilz.yaml and evals/<case>/drskilz.yaml for what only
// Dr Skilz runs: setups, fixture files, other skills, declared tools, mocks and the baseline switch.
import { parseDocument, stringify } from "yaml";
import {
  type Case,
  type Config,
  type Expect,
  type Explained,
  type FileSource,
  type Grader,
  type Mock,
  type Suite,
  type Trigger,
  explainCase,
  expectOut,
  hasText,
  parseMocks,
  parseSuite,
  readCase,
  setConfigs,
} from "./evals.ts";

/** Text of a skill's files, by path from the skill folder ("evals/x/prompt.md"). */
export type SuiteFiles = Record<string, string>;
/** Files to write (text) or remove (null), by path from the skill folder. */
export type Changes = Record<string, string | null>;

export const SIDE = "evals/drskilz.yaml";
export const FIXTURES = "evals/files/";
/** Keys prompt.md's frontmatter may hold; the official runner rejects any other. */
export const PROMPT_KEYS = [
  "name",
  "description",
  "tags",
  "plugins",
  "runs",
  "expected_outcome",
  "model",
  "max_turns",
  "timeout_seconds",
  "allowed_tools",
  "disallowed_tools",
  "append_system_prompt",
  "env",
  "schema_version",
];
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const sorted = (xs: Iterable<string>) => [...xs].sort((a, b) => a.localeCompare(b));
/** Folders below evals/ that hold no cases: fixtures, the official runner's MCP mocks and its results. */
const outside = (rel: string) => /^evals\/(files|mocks|results)\//.test(rel);
const caseFile = /^evals\/(.+)\/(prompt\.md|case\.yaml)$/;

/** Whether a skill's tests use case folders, from the paths in the skill folder. */
export function isFolderSuite(rels: Iterable<string>) {
  for (const r of rels) if (r === SIDE || (caseFile.test(r) && !outside(r))) return true;
  return false;
}
/** The files a folder suite is read from: case files, graders and drskilz.yaml; not fixtures, mocks or results. */
export function suiteRel(rel: string) {
  return rel.startsWith("evals/") && !outside(rel) && /\.(md|ya?ml)$/.test(rel) && rel !== "evals/cases.yaml";
}
/** The case folder (below evals/) a file belongs to, or "" for evals/drskilz.yaml and files outside any case. */
export function caseDirOf(rel: string, files: SuiteFiles) {
  const dirs = caseDirs(files);
  let best = "";
  for (const d of dirs) if (rel.startsWith(`evals/${d}/`) && d.length > best.length) best = d;
  return best;
}
function caseDirs(files: SuiteFiles) {
  const out = new Set<string>();
  for (const rel of Object.keys(files)) {
    const m = caseFile.exec(rel);
    if (m && !outside(rel)) out.add(m[1]);
  }
  return sorted(out);
}

// Frontmatter --------------------------------------------------------------------------
/** Splits a Markdown file into its YAML frontmatter and body. */
export function splitFront(text: string): { data: Record<string, unknown>; body: string; error?: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!m) return { data: {}, body: text.trim() };
  const doc = parseDocument(m[1] || "{}");
  if (doc.errors.length) return { data: {}, body: m[2].trim(), error: doc.errors[0].message.split("\n")[0] };
  const data = doc.toJS();
  return { data: isMap(data) ? data : {}, body: m[2].replace(/^\s*\n/, "").trimEnd() };
}
export function joinFront(data: Record<string, unknown>, body: string) {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  const front = keys.length ? stringify(Object.fromEntries(keys.map((k) => [k, data[k]]))) : "";
  return `---\n${front}---\n${body.trim() ? "\n" + body.trim() + "\n" : ""}`;
}

// Plain checks as regex graders ------------------------------------------------------------
const META = /[.*+?^${}()|[\]\\/]/g;
/** A regex that matches `s` word for word, any spacing between words (as Dr Skilz's text checks do). */
export function literalPattern(s: string) {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(META, "\\$&"))
    .join("\\s+");
}
/** The text a literalPattern() regex matches, or null when the pattern is anything else. */
export function fromLiteral(p: string): string | null {
  if (!p) return null;
  const words = p.split("\\s+").map((w) => w.replace(/\\(.)/g, "$1"));
  const text = words.join(" ");
  return literalPattern(text) === p ? text : null;
}
const EQ = /^\^\\s\*([\s\S]*)\\s\*\$$/;
type Plain = { kind: "includes" | "excludes" | "equals" | "rubric"; text: string };
/** Which plain check a grader is, when it is exactly what Dr Skilz writes for one. */
function plainOf(g: Grader): Plain | null {
  const extra = Object.keys(g.options).filter((k) => !["pattern", "flags", "match", "target"].includes(k));
  if (g.arm || g.weight != null || extra.length) return null;
  if (g.type === "llm") return Object.keys(g.options).length || !g.body.trim() ? null : { kind: "rubric", text: g.body.trim() };
  if (g.type !== "regex" || g.options.flags !== "i" || (g.options.target ?? "last_message") !== "last_message") return null;
  const p = String(g.options.pattern ?? "");
  const match = g.options.match ?? "contains";
  const eq = EQ.exec(p);
  if (eq && match === "contains") {
    const t = fromLiteral(eq[1]);
    return t === null ? null : { kind: "equals", text: t };
  }
  const t = fromLiteral(p);
  if (t === null) return null;
  if (match === "contains") return { kind: "includes", text: t };
  if (match === "not_contains") return { kind: "excludes", text: t };
  return null;
}
/** Grader files for a case's plain checks, by file name. */
function expectGraders(e: Expect): Record<string, string> {
  const out: Record<string, string> = {};
  if (e.equals !== undefined) out["equals.md"] = joinFront({ type: "regex", pattern: `^\\s*${literalPattern(e.equals)}\\s*$`, flags: "i" }, "");
  (e.includes ?? []).forEach((s, i) => (out[`includes-${i + 1}.md`] = joinFront({ type: "regex", pattern: literalPattern(s), flags: "i" }, "")));
  (e.excludes ?? []).forEach(
    (s, i) => (out[`excludes-${i + 1}.md`] = joinFront({ type: "regex", pattern: literalPattern(s), flags: "i", match: "not_contains" }, "")),
  );
  if (e.rubric?.trim()) out["rubric.md"] = joinFront({ type: "llm" }, e.rubric);
  return out;
}

// Reading -----------------------------------------------------------------------------------
function readGrader(file: string, text: string): Grader | string {
  const f = splitFront(text);
  if (f.error) return `${file}: ${f.error}`;
  const { type, weight, arm, ...options } = f.data;
  if (typeof type !== "string" || !type) return `${file}: a grader needs a type.`;
  return {
    file,
    type,
    options,
    body: f.body,
    ...(arm === "with-only" || arm === "both" ? { arm } : {}),
    ...(weight != null ? { weight: Number(weight) } : {}),
  };
}
function readFilesMap(v: unknown, where: string): Record<string, FileSource> {
  if (v == null) return {};
  if (!isMap(v)) throw Error(`${where}: files must be a map from a path in the skill to a file below evals/.`);
  const out: Record<string, FileSource> = {};
  for (const [dest, src] of Object.entries(v)) {
    const d = dest.replaceAll("\\", "/");
    if (!d || d.startsWith("/") || /^[A-Za-z]:/.test(d) || d.split("/").includes("..") || d.startsWith("evals/"))
      throw Error(`${where}: “${dest}” isn't a path inside the skill folder (outside evals/).`);
    const from = typeof src === "string" ? src : isMap(src) && typeof src.from === "string" ? src.from : null;
    if (from !== null) {
      const f = from.replaceAll("\\", "/");
      if (!f || f.startsWith("/") || /^[A-Za-z]:/.test(f) || f.split("/").includes(".."))
        throw Error(`${where}: the source of ${dest}, “${from}”, isn't a file below evals/.`);
      out[d] = { from: f };
    } else if (isMap(src) && typeof src.content === "string") out[d] = { content: src.content };
    else throw Error(`${where}: the file ${dest} needs a path below evals/ or content.`);
  }
  return out;
}
function readSkills(v: unknown, where: string): string[] {
  if (v == null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !x.trim())) throw Error(`${where}: skills must be a list of skill folders.`);
  return v.map((x) => String(x).trim());
}
function readSide(text: string | undefined, where: string) {
  if (!text?.trim()) return {};
  const doc = parseDocument(text);
  if (doc.errors.length) throw Error(`${where}: ${doc.errors[0].message.split("\n")[0]}`);
  const j = doc.toJS();
  return isMap(j) ? j : {};
}
/** Whether a case's graders make it a trigger test: one skill-fired check and nothing else. */
function triggerOf(c: Case): Trigger | null {
  const g = c.graders ?? [];
  if (hasText(c.expect) || c.expect.rubric || g.length !== 1 || g[0].type !== "tool_used" || g[0].options.tool !== "Skill") return null;
  return { prompt: c.input, should: Number(g[0].options.max) === 0 ? "skip" : "use", dir: c.dir };
}
function readCaseDir(dir: string, files: SuiteFiles): { case?: Case; trigger?: Trigger; problems: string[] } {
  const problems: string[] = [];
  const base = `evals/${dir}/`;
  const promptRel = base + "prompt.md";
  let data: Record<string, unknown> = {};
  let input = "";
  if (files[promptRel] != null) {
    const f = splitFront(files[promptRel]);
    if (f.error) return { problems: [`${promptRel}: ${f.error}`] };
    const bad = Object.keys(f.data).filter((k) => !PROMPT_KEYS.includes(k));
    if (bad.length)
      return {
        problems: [
          `${promptRel}: ${bad.map((k) => `“${k}”`).join(", ")} isn't a prompt.md key, so the case won't load. Put Dr Skilz settings in ${base}drskilz.yaml.`,
        ],
      };
    data = f.data;
    input = f.body;
  }
  let caseYaml: Record<string, unknown> = {};
  try {
    caseYaml = readSide(files[base + "case.yaml"], base + "case.yaml");
  } catch (e) {
    return { problems: [String(e instanceof Error ? e.message : e)] };
  }
  const exec = isMap(caseYaml.execution) ? caseYaml.execution : {};
  if (!input && typeof exec.prompt === "string") input = exec.prompt;
  const ctx = isMap(caseYaml.context) ? caseYaml.context : {};
  if (ctx.scaffold_script) problems.push(`${base}case.yaml: Dr Skilz doesn't run scaffold scripts; use files: in ${base}drskilz.yaml.`);
  const name = String(data.name ?? caseYaml.name ?? dir.split("/").pop());
  const runsRaw = data.runs ?? exec.runs ?? caseYaml.runs;
  const runs = runsRaw == null ? undefined : Math.max(1, Math.min(50, Math.round(Number(runsRaw)) || 3));
  const graders: Grader[] = [];
  const expect: Expect = { includes: [], excludes: [] };
  const gdir = base + "graders/";
  for (const rel of sorted(Object.keys(files).filter((r) => r.startsWith(gdir) && r.endsWith(".md") && !r.slice(gdir.length).includes("/")))) {
    const g = readGrader(rel.slice(gdir.length), files[rel]);
    if (typeof g === "string") {
      problems.push(gdir + g);
      continue;
    }
    const p = plainOf(g);
    if (p?.kind === "includes") expect.includes!.push(p.text);
    else if (p?.kind === "excludes") expect.excludes!.push(p.text);
    else if (p?.kind === "equals" && expect.equals === undefined) expect.equals = p.text;
    else if (p?.kind === "rubric" && expect.rubric === undefined) expect.rubric = p.text;
    else graders.push(g);
  }
  let side: Record<string, unknown> = {};
  let mocks: Mock[] = [];
  let fixture: Record<string, FileSource> = {};
  let skills: string[] = [];
  try {
    side = readSide(files[base + "drskilz.yaml"], base + "drskilz.yaml");
    mocks = parseMocks(side.mocks, ` in ${base}drskilz.yaml`);
    fixture = readFilesMap(side.files, base + "drskilz.yaml");
    skills = readSkills(side.skills, base + "drskilz.yaml");
  } catch (e) {
    return { problems: [...problems, String(e instanceof Error ? e.message : e).replace(/^cases\.yaml: /, "")] };
  }
  const c: Case = {
    name,
    input,
    expect,
    mocks,
    dir,
    graders,
    ...(Object.keys(fixture).length ? { files: fixture } : {}),
    ...(skills.length ? { skills } : {}),
    ...(runs !== undefined ? { runs } : {}),
  };
  const t = triggerOf(c);
  return t ? { trigger: t, problems } : { case: c, problems };
}
/** Reads a case folder suite. Case folders that can't be read are listed in `problems` and left out. */
export function parseFolder(files: SuiteFiles): Suite {
  let base: Suite;
  try {
    base = parseSuite(files[SIDE] ?? "");
  } catch (e) {
    throw Error(String(e instanceof Error ? e.message : e).replace(/^cases\.yaml:/, SIDE + ":"));
  }
  const side = readSide(files[SIDE], SIDE);
  const problems: string[] = [];
  const cases: Case[] = [];
  const triggers: Trigger[] = [];
  for (const dir of caseDirs(files)) {
    const r = readCaseDir(dir, files);
    problems.push(...r.problems);
    if (r.case) cases.push(r.case);
    if (r.trigger) triggers.push(r.trigger);
  }
  const names = new Set<string>();
  for (const c of cases) {
    if (names.has(c.name)) problems.push(`Two cases are named “${c.name}”; give evals/${c.dir}/prompt.md its own name.`);
    names.add(c.name);
  }
  const fixture = readFilesMap(side.files, SIDE);
  const skills = readSkills(side.skills, SIDE);
  return {
    ...base,
    format: "folder",
    cases,
    triggers,
    baseline: side.baseline !== false,
    ...(Object.keys(fixture).length ? { files: fixture } : {}),
    ...(skills.length ? { skills } : {}),
    ...(problems.length ? { problems } : {}),
  };
}
/** The settings a case uses that only Dr Skilz runs, so the official runner runs it differently. */
export function drskilzOnly(c: Case, suite: Suite): string[] {
  const out: string[] = [];
  if (c.files || suite.files) out.push("files");
  if (c.skills || suite.skills) out.push("skills");
  if (c.mocks.length || suite.mocks.length || suite.tools.length) out.push("mocks");
  return out;
}

// Writing ------------------------------------------------------------------------------------
/** A folder name from a case name: lowercase words joined by dashes. */
export function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/, "") || "case"
  );
}
function freeDir(files: SuiteFiles, want: string, taken: Set<string> = new Set()) {
  const used = new Set([...caseDirs(files), ...taken]);
  let d = want;
  for (let i = 2; used.has(d) || Object.keys(files).some((r) => r.startsWith(`evals/${d}/`)); i++) d = `${want}-${i}`;
  return d;
}
const filesUnder = (files: SuiteFiles, dir: string) => Object.keys(files).filter((r) => r.startsWith(`evals/${dir}/`));
export type CaseEdit = Pick<Case, "name" | "input" | "expect"> & { mocks?: Mock[]; files?: Record<string, FileSource>; skills?: string[] };
const sourceOut = (s: FileSource) => ("from" in s ? s.from : { content: s.content });
/** Writes a case's files into `out`: prompt.md (keeping its other keys), plain-check graders and drskilz.yaml. */
function writeCase(files: SuiteFiles, dir: string, c: CaseEdit, out: Changes) {
  const base = `evals/${dir}/`;
  const old = files[base + "prompt.md"] != null ? splitFront(files[base + "prompt.md"]) : { data: {} as Record<string, unknown>, body: "" };
  const data = { ...old.data };
  if (c.name !== dir.split("/").pop()) data.name = c.name;
  else delete data.name;
  out[base + "prompt.md"] = joinFront(data, c.input);
  // Plain checks: drop the grader files Dr Skilz wrote for them before, then write the current ones.
  const gdir = base + "graders/";
  const keep = new Set<string>();
  for (const rel of Object.keys(files).filter((r) => r.startsWith(gdir) && r.endsWith(".md"))) {
    const g = readGrader(rel.slice(gdir.length), files[rel]);
    if (typeof g !== "string" && plainOf(g)) out[rel] = null;
    else keep.add(rel);
  }
  for (const [name, text] of Object.entries(expectGraders(c.expect))) {
    let rel = gdir + name;
    for (let i = 2; keep.has(rel); i++) rel = gdir + name.replace(/\.md$/, `-${i}.md`);
    out[rel] = text;
  }
  // drskilz.yaml: only what the edit names; the rest of the file is kept.
  if (c.mocks !== undefined || c.files !== undefined || c.skills !== undefined) {
    const doc = parseDocument(files[base + "drskilz.yaml"] || "{}");
    const set = (k: string, v: unknown, empty: boolean) => (empty ? doc.delete(k) : doc.set(k, v));
    if (c.mocks !== undefined) set("mocks", c.mocks, !c.mocks.length);
    if (c.files !== undefined) set("files", Object.fromEntries(Object.entries(c.files).map(([k, v]) => [k, sourceOut(v)])), !Object.keys(c.files).length);
    if (c.skills !== undefined) set("skills", c.skills, !c.skills.length);
    const j = doc.toJS();
    const rel = base + "drskilz.yaml";
    if (isMap(j) && Object.keys(j).length) out[rel] = doc.toString();
    else if (files[rel] != null) out[rel] = null;
  }
}
function findCase(files: SuiteFiles, name: string) {
  const s = parseFolder(files);
  const c = s.cases.find((x) => x.name === name);
  if (!c?.dir) throw Error(`There's no case named “${name}” in the tests any more.`);
  return c;
}
export function folderAppendCase(files: SuiteFiles, c: CaseEdit): Changes {
  const out: Changes = {};
  writeCase(files, freeDir(files, slug(c.name)), c, out);
  return out;
}
export function folderReplaceCase(files: SuiteFiles, name: string, c: CaseEdit): Changes {
  const out: Changes = {};
  writeCase(files, findCase(files, name).dir!, c, out);
  return out;
}
export function folderRemoveCase(files: SuiteFiles, name: string): Changes {
  return Object.fromEntries(filesUnder(files, findCase(files, name).dir!).map((r) => [r, null]));
}
export function folderRemoveTrigger(files: SuiteFiles, prompt: string): Changes {
  const t = parseFolder(files).triggers.find((x) => x.prompt === prompt);
  return t?.dir ? Object.fromEntries(filesUnder(files, t.dir).map((r) => [r, null])) : {};
}
/** The skill-fired grader for a trigger test, as the official runner checks it. */
function triggerGrader(t: Trigger, skill?: string) {
  const match = skill ? { input_match: `"skill"\\s*:\\s*"(?:[\\w-]+:)?${skill.replace(META, "\\$&")}"` } : {};
  return t.should === "skip"
    ? joinFront({ type: "tool_used", tool: "Skill", ...match, min: 0, max: 0, arm: "both" }, "")
    : joinFront({ type: "tool_used", tool: "Skill", ...match }, "");
}
function writeTriggers(files: SuiteFiles, triggers: Trigger[], skill: string | undefined, out: Changes, taken: Set<string>) {
  for (const t of triggers) {
    const dir = freeDir(files, "trigger-" + slug(t.prompt).slice(0, 40).replace(/-+$/, ""), taken);
    taken.add(dir);
    out[`evals/${dir}/prompt.md`] = joinFront({}, t.prompt);
    out[`evals/${dir}/graders/${t.should === "skip" ? "skill-not-used" : "skill-used"}.md`] = triggerGrader(t, skill);
  }
}
/** Rewrites the setups and runs in evals/drskilz.yaml, keeping the rest of the file. */
export function folderSetConfigs(files: SuiteFiles, configs: Config[], runs: number): Changes {
  return { [SIDE]: setConfigs(files[SIDE] || SIDE_TEMPLATE, configs, runs) };
}
/** Turns the run without the skill on or off. */
export function folderSetBaseline(files: SuiteFiles, on: boolean): Changes {
  const doc = parseDocument(files[SIDE] || SIDE_TEMPLATE);
  if (on) doc.delete("baseline");
  else doc.set("baseline", false);
  return { [SIDE]: doc.toString() };
}
/** Sets the fixture files and other skills of every case, in evals/drskilz.yaml. */
export function folderSetShared(files: SuiteFiles, fixture: Record<string, FileSource>, skills: string[]): Changes {
  const doc = parseDocument(files[SIDE] || SIDE_TEMPLATE);
  if (Object.keys(fixture).length) doc.set("files", Object.fromEntries(Object.entries(fixture).map(([k, v]) => [k, sourceOut(v)])));
  else doc.delete("files");
  if (skills.length) doc.set("skills", skills);
  else doc.delete("skills");
  return { [SIDE]: doc.toString() };
}
/**
 * Replaces the cases and trigger tests with a drafted set (YAML in the old cases.yaml shape). A case that keeps
 * its name keeps its folder, its other graders and its drskilz.yaml; the other case folders are removed.
 */
export function folderMergeDraft(files: SuiteFiles, draft: string, skill?: string): Changes {
  const d = parseSuite(draft.replace(/^```\w*\n|```\s*$/g, ""));
  if (!d.cases.length) throw Error("The assistant's draft had no test cases.");
  const s = parseFolder(files);
  const out: Changes = {};
  if (files[SIDE] == null) out[SIDE] = SIDE_TEMPLATE;
  const byName = new Map(s.cases.map((c) => [c.name, c]));
  for (const c of s.cases) if (!d.cases.some((x) => x.name === c.name)) for (const r of filesUnder(files, c.dir!)) out[r] = null;
  for (const t of s.triggers) for (const r of filesUnder(files, t.dir!)) out[r] = null;
  const taken = new Set<string>();
  for (const c of d.cases) {
    const old = byName.get(c.name);
    const dir = old?.dir ?? freeDir(files, slug(c.name), taken);
    taken.add(dir);
    writeCase(files, dir, { name: c.name, input: c.input, expect: c.expect }, out);
  }
  writeTriggers(files, d.triggers, skill, out, taken);
  return out;
}
export const SIDE_TEMPLATE = `# Dr Skilz settings for these tests. The official \`claude plugin eval\` runner ignores this file.
# Each case is a folder beside this file: prompt.md (the request) and graders/*.md (the checks).
runs: 3
configs:
  - model: claude-haiku-5-5
    effort: low
# baseline: false          # don't also run each case without the skill
# files:                   # fixture files for every case: a path in the skill <- a file below evals/
#   references/answers.md: files/sample-answers.md
# skills:                  # other skills the skill relies on, copied into each run as skills/<name>/
#   - ../other-skill
# tools: and mocks: work as in the old cases.yaml (Anthropic API only).
`;
/** The files of a new case folder suite: settings, one example case and two trigger tests. */
export function folderTemplate(skill?: string): Changes {
  const out: Changes = { [SIDE]: SIDE_TEMPLATE };
  writeCase(
    {},
    "first-example",
    { name: "First example", input: "Paste a realistic request here.", expect: { rubric: "Describe what a good answer does." } },
    out,
  );
  writeTriggers(
    {},
    [
      { prompt: "A request that should use this skill", should: "use" },
      { prompt: "A request that should not", should: "skip" },
    ],
    skill,
    out,
    new Set(["first-example"]),
  );
  return out;
}
/** Converts an old evals/cases.yaml into case folders, removing cases.yaml. */
export function convertYaml(text: string, skill?: string, files: SuiteFiles = {}): Changes {
  const old = parseSuite(text);
  const raw: any = parseDocument(text || "{}").toJS() ?? {};
  const out: Changes = { "evals/cases.yaml": null };
  const doc = parseDocument(files[SIDE] || SIDE_TEMPLATE);
  doc.set("runs", old.runs);
  if (old.configs.length) doc.set("configs", raw.configs);
  if (raw.tools != null) doc.set("tools", raw.tools);
  if (raw.mocks != null) doc.set("mocks", raw.mocks);
  out[SIDE] = doc.toString();
  const taken = new Set<string>();
  (Array.isArray(raw.cases) ? raw.cases : []).forEach((rc: any, i: number) => {
    const c = readCase(rc, i);
    const dir = freeDir(files, slug(c.name), taken);
    taken.add(dir);
    writeCase(files, dir, { name: c.name, input: c.input.trimEnd(), expect: c.expect }, out);
    if (rc?.mocks != null) {
      out[`evals/${dir}/drskilz.yaml`] = stringify({ mocks: rc.mocks });
    }
  });
  writeTriggers(files, old.triggers, skill, out, taken);
  return out;
}

// Notes -----------------------------------------------------------------------------------
const lastLine = (text: string) => Math.max(1, text.replace(/\s+$/, "").split(/\r?\n/).length);
/**
 * Notes for one file of a case folder suite: a note for its case (or for the suite, in evals/drskilz.yaml)
 * covering the whole file, with warnings about what only Dr Skilz runs.
 */
export function explainFolderFile(rel: string, files: SuiteFiles, o: { skill?: { name: string; description: string }; model?: string } = {}): Explained {
  let suite: Suite;
  try {
    suite = parseFolder(files);
  } catch (e) {
    return { notes: [], head: [], warnings: [], error: e instanceof Error ? e.message : String(e) };
  }
  const text = files[rel] ?? "";
  const head: string[] = [];
  const times = (n: number) => (n === 1 ? "once" : `${n} times`);
  const on = suite.configs.filter((c) => !c.off);
  head.push(
    on.length > 1
      ? `Each case runs ${times(suite.runs)} on each of ${on.length} setups, unless its prompt.md sets runs.`
      : `Each case runs ${times(suite.runs)} on ${on[0]?.model ?? o.model ?? "the default model"}.`,
  );
  if (suite.baseline) head.push("Each case also runs without the skill, to show how much the skill helps.");
  const dir = caseDirOf(rel, files);
  const own = (suite.problems ?? []).filter((p) => (dir ? p.startsWith(`evals/${dir}/`) : p.startsWith(SIDE)));
  if (!dir) {
    if (rel !== SIDE) return { notes: [], head, warnings: own };
    const bits = [
      "Only Dr Skilz reads this file: setups, runs, declared tools and mocks, fixture files, other skills and the baseline switch. The official claude plugin eval runner ignores it.",
    ];
    if (suite.files) bits.push(`Every case gets ${Object.keys(suite.files).length} fixture file(s) written over the skill's own files.`);
    if (suite.skills) bits.push(`Every case can use ${suite.skills.length} other skill(s): ${suite.skills.join(", ")}.`);
    return {
      notes: [{ id: "note:suite", kind: "case", title: "Test settings", text: bits.join(" "), warnings: own, line: 1, endLine: lastLine(text) }],
      head,
      warnings: [],
    };
  }
  const c = suite.cases.find((x) => x.dir === dir);
  const t = suite.triggers.find((x) => x.dir === dir);
  if (t) {
    const target = t.should === "skip" ? "doesn't use this skill" : "uses this skill";
    return {
      notes: [
        {
          id: "note:trigger:" + dir,
          kind: "trigger",
          title: `Trigger: ${t.should}`,
          text: `Checks that a model ${target} for this request. Dr Skilz asks a model to choose among this skill and other skills; the official runner checks whether the Skill tool was called.`,
          warnings: own,
          line: 1,
          endLine: lastLine(text),
        },
      ],
      head,
      warnings: [],
    };
  }
  if (!c) return { notes: [], head, warnings: own };
  const ex = explainCase(c, suite);
  const warnings = [...own, ...ex.warnings];
  const extra = (c.graders ?? []).map((g) => `${g.file.replace(/\.md$/, "")} (${g.type}${g.arm ? ", " + g.arm : ""})`);
  const parts = [ex.text];
  if (extra.length) parts.push(`Other graders: ${extra.join(", ")}.`);
  if (c.files) parts.push(`Fixture files: ${Object.keys(c.files).join(", ")}.`);
  if (c.skills) parts.push(`Other skills: ${c.skills.join(", ")}.`);
  const only = drskilzOnly(c, suite);
  if (only.length) warnings.push(`Uses ${only.join(", ")}, which only Dr Skilz runs: the official runner will run this case differently.`);
  if (!hasText(c.expect) && !c.expect.rubric && extra.length) {
    const i = warnings.indexOf("No checks: this case always passes.");
    if (i >= 0) warnings.splice(i, 1);
  }
  return {
    notes: [{ id: "note:case:" + dir, kind: "case", title: c.name, text: parts.join(" "), warnings, line: 1, endLine: lastLine(text) }],
    head,
    warnings: [],
  };
}
/** Case folders as the old single-file YAML, for prompts to the assistant. */
export function suiteYaml(suite: Suite) {
  return stringify({
    cases: suite.cases.map((c) => ({ name: c.name, input: c.input, expect: expectOut(c.expect) })),
    triggers: suite.triggers.map(({ prompt, should }) => ({ prompt, should })),
  }).trimEnd();
}
