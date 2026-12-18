import { diffLines } from "./diff.ts";
import { applySuggestion } from "./assistant.ts";

// The review is a fixed checklist. The model only says pass or fail for each check (with the
// text that fails it); the score is worked out here from those verdicts, so a file that passes
// the same checks always gets the same score. See docs/design.md, "Review".

export type Severity = "high" | "medium" | "low";
export type Area = "Clarity" | "Consistency" | "Token efficiency" | "Description" | "Fit for target";
export const AREAS: Area[] = ["Clarity", "Consistency", "Token efficiency", "Description", "Fit for target"];
/** A finding from a check the code makes itself. */
type Finding = { comment: string; quote?: string };
export type Check = {
  id: string;
  area: Area;
  severity: Severity;
  /** What passing means, as the model is told it. */
  text: string;
  /** Only for a skill's SKILL.md. */
  skillOnly?: boolean;
  /** Checked in code instead of by the model: what it finds when it fails. */
  code?: (text: string) => Finding | Finding[] | null;
  /** It can fail in several places, each its own issue (filled in below from INSTANCES). */
  instances?: boolean;
  /** Each failure involves two places (a repeat or a conflict). */
  pair?: boolean;
};
/** Bump when the checks change, so older verdicts aren't carried into a new checklist. */
export const RUBRIC = 9;
/**
 * The prose lines of a file: outside frontmatter and code fences, with inline code and double-quoted
 * literals ("!!!", "interview me") blanked out so words in them don't count. Each keeps its original line for quoting.
 */
function prose(text: string): { line: string; plain: string }[] {
  const m = front(text);
  const out: { line: string; plain: string }[] = [];
  let fence = false;
  for (const line of (m ? text.slice(m[0].length) : text).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (!fence && line.trim()) out.push({ line, plain: line.replace(/`[^`]*`|"[^"]*"|“[^”]*”/g, " ") });
  }
  return out;
}
/** A finding for each line matching re; what(matches) says what's wrong with it. */
function lexical(re: RegExp, what: (hits: string[]) => string) {
  const all = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  return (text: string): Finding[] =>
    prose(text)
      .filter((l) => re.test(l.plain))
      .map((l) => ({ comment: what([...new Set([...l.plain.matchAll(all)].map((x) => x[0].trim()))]), quote: l.line.trim() }));
}
const quoted = (hits: string[]) => hits.map((h) => `"${h}"`).join(", ");
const VAGUE = /\b(appropriate(ly)?|proper(ly)?|suitabl[ey]|as (needed|necessary|required)|etc\b\.?|and so on|and stuff|nicely|reasonabl[ey]|whatever (seems|is) (best|appropriate|right)|if (needed|necessary))/i;
const HEDGE = /\b(try to|if possible|where you can|you (may|might) want to|consider (adding|using|including|checking)|ideally|should probably|as much as (you can|possible)|feel free to|if you want)\b/i;
const THINK = /\b(think (step[- ]by[- ]step|carefully|hard|through (this|it|each)|before (you )?(answer|respond))|let'?s think|take a deep breath|reason step[- ]by[- ]step)\b/i;
const SHOUT = /\b(MUST|NEVER|ALWAYS|CRITICAL|IMPORTANT|EXTREMELY|ABSOLUTELY|DO NOT|DON'T)\b|!{2,}/;

const front = (text: string) => /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
const field = (yaml: string, key: string) => {
  const m = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(yaml);
  if (!m) return null;
  let v = m[1].trim();
  // A block scalar (| or >) carries on over the indented lines after it.
  if (/^[|>][-+]?$/.test(v)) {
    const rest = yaml.slice(m.index + m[0].length).split(/\r?\n/).slice(1);
    const lines: string[] = [];
    for (const l of rest) {
      if (l.trim() && !/^\s/.test(l)) break;
      lines.push(l.trim());
    }
    v = lines.join(" ").trim();
  }
  return v.replace(/^(["'])([\s\S]*)\1$/, "$2");
};

export const CHECKS: Check[] = [
  {
    id: "clear-concrete",
    area: "Clarity",
    severity: "high",
    text: 'No instruction rests on a vague word that two runs could read differently ("appropriate", "properly", "relevant", "as needed", "etc.", "reasonable", "if needed").',
    code: lexical(VAGUE, (h) => `${quoted(h)} leaves it to each run to decide what's meant, so runs differ. Say exactly what to do.`),
  },
  {
    id: "clear-output",
    area: "Clarity",
    severity: "high",
    text: "The file says what the result should be: its format, its structure or what it must contain. Fail if a run could finish without knowing what to hand back.",
  },
  {
    id: "clear-order",
    area: "Clarity",
    severity: "medium",
    text: "Steps that must happen in a set order are a numbered list. Pass if the order doesn't matter.",
  },

  {
    id: "cons-contradict",
    area: "Consistency",
    severity: "high",
    text: "No two instructions contradict. Fail only when two instructions can't both be followed in the same run, so following one means breaking the other; quote both. A general rule with a stated exception, a priority order, or different rules for different situations are not contradictions.",
  },

  {
    id: "cons-firm",
    area: "Consistency",
    severity: "medium",
    text: 'Rules are stated firmly, not hedged ("try to", "if possible", "where you can", "you may want to", "ideally", "probably", "if you want").',
    code: lexical(HEDGE, (h) => `${quoted(h)} makes a rule optional, so some runs will skip it. State it firmly, or remove it if it really is optional.`),
  },
  {
    id: "cons-examples",
    area: "Consistency",
    severity: "medium",
    text: "Every example or template follows the file's own rules and output format. Pass if there are none.",
  },
  {
    id: "tok-repeat",
    area: "Token efficiency",
    severity: "high",
    text: 'Nothing is said twice in the body. Fail when the same rule, fact or explanation is stated in two places, even reworded, and one of them could be deleted with nothing lost; quote both. Not repeats: the body restating the frontmatter description (the description is read to choose the skill, the body to run it), a rule followed by its opposite case ("only public companies get a ticker; private ones get none"), and the same idea used in a different context (a step and its output format).',
  },
  {
    id: "tok-filler",
    area: "Token efficiency",
    severity: "medium",
    text: 'No filler: no greetings, pep talk or role-play preamble, nothing the model does by default anyway ("be helpful", "be accurate"), and no notes addressed to the people who edit the file ("edit this file to change…"), in the description or the body.',
  },

  {
    id: "tok-references",
    area: "Token efficiency",
    severity: "low",
    skillOnly: true,
    text: "Long material needed only some of the time (big tables, API docs, long examples) is in a file under references/, not in SKILL.md. Pass if there is none.",
  },
  {
    id: "tok-length",
    area: "Token efficiency",
    severity: "medium",
    skillOnly: true,
    text: "SKILL.md's body is at most 500 lines.",
    code: (t) => {
      const m = front(t);
      const lines = (m ? t.slice(m[0].length) : t).split(/\r?\n/).length;
      return lines > 500 ? { comment: `The body is ${lines} lines. Keep SKILL.md under 500 lines and move detail into files under references/.` } : null;
    },
  },
  {
    id: "desc-present",
    area: "Description",
    severity: "high",
    skillOnly: true,
    text: "The file starts with YAML frontmatter that has a name and a description.",
    code: (t) => {
      const m = front(t);
      if (!m) return { comment: "SKILL.md needs YAML frontmatter (between --- lines) with a name and a description, or the skill can't be found." };
      const missing = ["name", "description"].filter((k) => !field(m[1], k));
      return missing.length ? { comment: `The frontmatter has no ${missing.join(" or ")}. Both are required.` } : null;
    },
  },
  {
    id: "desc-limits",
    area: "Description",
    severity: "medium",
    skillOnly: true,
    text: "The name is at most 64 lowercase letters, digits and hyphens; the description is at most 1024 characters with no angle brackets.",
    code: (t) => {
      const m = front(t);
      if (!m) return null;
      const name = field(m[1], "name"),
        desc = field(m[1], "description");
      const out: string[] = [];
      if (name && !/^[a-z0-9-]{1,64}$/.test(name)) out.push("The name must be at most 64 lowercase letters, digits and hyphens.");
      if (desc && desc.length > 1024) out.push(`The description is ${desc.length} characters; the limit is 1024.`);
      if (desc && /[<>]/.test(desc)) out.push("The description can't contain angle brackets.");
      return out.length ? { comment: out.join(" ") } : null;
    },
  },
  {
    id: "desc-what",
    area: "Description",
    severity: "high",
    skillOnly: true,
    text: 'The frontmatter description names the action the skill performs and what it produces or acts on ("Writes a changelog entry from a PR", "Explains a SQL query"). Fail for a vague purpose with no action, such as "Helps with meeting notes" or "A skill for code".',
  },
  {
    id: "desc-when",
    area: "Description",
    severity: "high",
    skillOnly: true,
    text: "The frontmatter description says when to use the skill, with concrete triggers: what the user says or asks for, file types, or situations.",
  },
  {
    id: "desc-voice",
    area: "Description",
    severity: "low",
    skillOnly: true,
    text: 'The frontmatter description is in the third person ("Extracts…", "Use when…"), with no "I", "we" or "you" outside quoted user phrases.',
    code: (t) => {
      const m = front(t);
      const d = m && field(m[1], "description");
      // Quoted phrases are what the user says ("interview me"), not the description's own voice.
      const own = d ? d.replace(/"[^"\n]*"|“[^”\n]*”|(^|[\s(])'[^'\n]*'(?=[\s,.;:)]|$)/g, "$1") : "";
      const hits = own ? [...new Set([...own.matchAll(/\b(I|I'm|I'll|I've|[Mm]e|[Mm]y|[Ww]e|[Ww]e'll|[Oo]ur|us|[Yy]ou|[Yy]ou'll|[Yy]our|[Yy]ourself)\b/g)].map((x) => x[0]))] : [];
      if (!hits.length) return null;
      const line = m![1].split(/\r?\n/).find((l) => /^description:/.test(l));
      return { comment: `The description uses ${quoted(hits)}. Descriptions are read alongside many others to pick a skill, so write them in the third person ("Extracts…", "Use when the user…").`, ...(line ? { quote: line } : {}) };
    },
  },

  {
    id: "fit-think",
    area: "Fit for target",
    severity: "medium",
    text: 'No instructions on how to think ("think step by step", "think carefully", "take a deep breath"): current models reason on their own, and these add tokens and can make answers worse.',
    code: lexical(THINK, (h) => `${quoted(h)} tells the model how to think. Current models reason on their own; describe the goal and what a good answer looks like instead.`),
  },
  {
    id: "fit-positive",
    area: "Fit for target",
    severity: "medium",
    text: 'Instructions say what to do. Fail if a behaviour is given only as a prohibition ("don\'t…", "never…") with nothing saying what to do instead.',
  },
  {
    id: "fit-shouting",
    area: "Fit for target",
    severity: "low",
    text: 'No shouting: no all-caps emphasis ("MUST", "NEVER", "CRITICAL", "IMPORTANT") and no "!!".',
    code: lexical(SHOUT, (h) => `${quoted(h)} is shouting. Current models follow plain instructions; shouting makes them over-apply the rule. Say it calmly.`),
  },
];
/** Checks that can fail in several places, and those whose failures involve two. */
const INSTANCES = new Set(["cons-contradict", "cons-examples", "tok-repeat", "tok-filler", "fit-positive"]);
const PAIRS = new Set(["cons-contradict", "tok-repeat"]);
for (const c of CHECKS) {
  c.instances = INSTANCES.has(c.id);
  c.pair = PAIRS.has(c.id);
}
/** The checks for a file: a skill's SKILL.md gets the skill checks too. */
export function checksFor(skillFile: boolean) {
  return CHECKS.filter((c) => skillFile || !c.skillOnly);
}
export const isSkillFile = (kind: string, rel: string) => kind === "skill" && /(^|\/)SKILL\.md$/i.test(rel);

// What the model is asked -----------------------------------------------------------------
/** One place a check fails. */
export type Issue = {
  /** The text that fails the check, copied from the file (for something missing, where it belongs). */
  quote?: string;
  /** For a repeat or conflict: the other text involved. */
  also?: string;
  comment: string;
  rewrite?: string;
  /** The rewrite was checked: it fixes this issue and fails no other check, alone and with the other fixes. */
  verified?: boolean;
  /** The text the verified rewrite replaces, when it isn't the quote. */
  fixQuote?: string;
  /**
   * A fix that wasn't checked, or didn't pass checking: the exact text it replaces (which may not be
   * the quote), its replacement, and why it isn't checked, in plain words. Never offered by Accept all
   * or Optimize, and never carried into a new review's fixes.
   */
  draft?: Draft;
};
export type Draft = { quote: string; rewrite: string; why: string };
export type Verdict = {
  id: string;
  pass: boolean;
  issues?: Issue[];
  /** Failing samples out of those that answered, when it came from a vote. */
  votes?: [number, number];
  /** For a check most samples pass but some fail: the place those point to most, to show why it lost credit. */
  minority?: Issue;
};
/**
 * How much of a check's credit a verdict earns, 0 to 1: the share of samples that passed it. A check
 * the samples split on earns part of its credit instead of flipping between all and nothing, so a
 * fresh review of the same text lands on nearly the same score. Code checks earn all or nothing.
 */
export const credit = (v: Verdict | undefined) => (!v ? 1 : v.votes && v.votes[1] ? 1 - v.votes[0] / v.votes[1] : v.pass ? 1 : 0);
const list = (checks: Check[]) =>
  checks.map((c) => `- ${c.id}${c.instances ? " (list every place)" : ""}${c.pair ? " (quote both places)" : ""}: ${c.text}`).join("\n");
const modelChecks = (checks: Check[]) => checks.filter((c) => !c.code);
const about = (skillFile: boolean, target: string) => `${skillFile ? "an AI skill's SKILL.md" : "a prompt"} written for ${target}`;
export function judgePrompt(skillFile: boolean, target: string) {
  return `Check the open file, ${about(skillFile, target)}, against this fixed checklist. The goal is a file that gets the right output every run, with the fewest tokens.

${list(modelChecks(checksFor(skillFile)))}

Judge each check on its own. A check fails only when you can quote text in the file that breaks it; for something missing, quote the line where it belongs. When unsure, it passes. For a check marked "list every place", give one issue for each place it fails; otherwise give one issue. For a check marked "quote both places", put one place in "quote" and the other in "also".

Reply with only a JSON object, no prose:
{"checks": [one entry per check, in the order above: {"id": the check id, "pass": true}, or for a failure {"id": the check id, "pass": false, "issues": [{"quote": exact text copied from the file, one line or less where possible and unique in the file, "also": the other exact text involved, only where asked, "comment": what is wrong and why, one or two plain sentences, "rewrite": the text to put in place of the quote so this issue is gone, changing no more than needed, adding as few words as possible and failing no other check}]}]}`;
}
function json(reply: string, open: string, close: string) {
  const start = reply.indexOf(open),
    end = reply.lastIndexOf(close);
  if (start < 0 || end < start) throw Error("The review didn't come back in the expected format. Try again.");
  return JSON.parse(reply.slice(start, end + 1));
}
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
const issueOf = (x: any): Issue => ({
  quote: str(x?.quote),
  also: str(x?.also),
  comment: str(x?.comment) ?? "",
  rewrite: typeof x?.rewrite === "string" ? x.rewrite : undefined,
});
/** One sample's verdicts, by check id; checks it didn't answer are left out. */
export function parseJudgment(reply: string, checks: Check[]): Map<string, Verdict> {
  const j = json(reply, "{", "}");
  const ids = new Set(modelChecks(checks).map((c) => c.id));
  const out = new Map<string, Verdict>();
  for (const x of Array.isArray(j.checks) ? j.checks : []) {
    if (!x || !ids.has(x.id) || out.has(x.id)) continue;
    if (x.pass === true || x.pass === "true") out.set(x.id, { id: x.id, pass: true });
    else out.set(x.id, { id: x.id, pass: false, issues: Array.isArray(x.issues) ? x.issues.map(issueOf) : [issueOf(x)] });
  }
  return out;
}
/** The lines a quote covers in text, or null when it isn't there exactly once. */
function linesOf(text: string, quote: string | undefined): number[] | null {
  if (!quote) return null;
  const t = lf(text.replace(/^\uFEFF/, ""));
  const at = findOnce(t, lf(quote));
  if (typeof at === "string") return null;
  const first = t.slice(0, at.from).split("\n").length - 1;
  const last = first + t.slice(at.from, at.to).split("\n").length - 1;
  return Array.from({ length: last - first + 1 }, (_, k) => first + k);
}
/** The lines an issue points at, or null when its quote (and, for a pair, its other text) can't be placed. */
function placeIssue(text: string, i: Issue, pair = false): Set<number> | null {
  const a = linesOf(text, i.quote);
  if (!a) return null;
  const b = linesOf(text, i.also);
  if (pair && !b) return null;
  return new Set([...a, ...(b ?? [])]);
}
const meets = (a: Set<number>, b: Set<number>) => [...a].some((n) => b.has(n));
const has = (text: string, quote?: string) => !!quote && lf(text).includes(lf(quote));
/** An issue involves new text: its quote, or the other text it names, wasn't in the old text. */
const isNew = (old: string, i: Issue) => (!!i.quote && !has(old, i.quote)) || (!!i.also && !has(old, i.also));
/**
 * Majority vote over samples. A check fails when more than half of the samples that answered fail
 * it, and for a check that lists places, only at places more than half of them point to (by
 * overlapping lines): when they fail it in different places, nothing is certain enough to fix and
 * it passes. Each place keeps the issue that has a rewrite, when one does.
 */
export function vote(samples: Map<string, Verdict>[], checks: Check[], text: string): Verdict[] {
  return modelChecks(checks).map((c) => {
    const answers = samples.map((s) => s.get(c.id)).filter((v): v is Verdict => !!v);
    const fails = answers.filter((v) => !v.pass);
    const votes: [number, number] = [fails.length, answers.length];
    const groups: { lines: Set<number>; from: Set<number>; issues: Issue[] }[] = [];
    fails.forEach((v, s) => {
      for (const i of v.issues ?? []) {
        const lines = placeIssue(text, i, c.pair);
        if (!lines) continue;
        const g = groups.find((x) => meets(x.lines, lines));
        if (g) {
          lines.forEach((n) => g.lines.add(n));
          g.from.add(s);
          g.issues.push(i);
        } else groups.push({ lines, from: new Set([s]), issues: [i] });
      }
    });
    const pick = (g: (typeof groups)[number]) => g.issues.find((i) => i.rewrite !== undefined) ?? g.issues[0];
    const first = (g: (typeof groups)[number]) => Math.min(...g.lines);
    const most = [...groups].sort((a, b) => b.from.size - a.from.size || first(a) - first(b))[0];
    const why = (): Partial<Verdict> => {
      const i = most ? pick(most) : fails.flatMap((v) => v.issues ?? [])[0];
      return i ? { minority: { quote: i.quote, also: i.also, comment: i.comment } } : {};
    };
    if (fails.length * 2 <= answers.length) return { id: c.id, pass: true, votes, ...(fails.length ? why() : {}) };
    if (c.instances) {
      const sure = groups.filter((g) => g.from.size * 2 > answers.length).sort((a, b) => first(a) - first(b));
      return sure.length ? { id: c.id, pass: false, issues: sure.map(pick), votes } : { id: c.id, pass: true, votes, ...why() };
    }
    const fallback = fails.flatMap((v) => v.issues ?? [])[0];
    return { id: c.id, pass: false, issues: [most ? pick(most) : { comment: fallback?.comment ?? "" }], votes };
  });
}
/** The checks the code makes itself, worked out from the text. */
export function codeVerdicts(checks: Check[], text: string): Verdict[] {
  return checks
    .filter((c) => c.code)
    .map((c) => {
      const f = c.code!(text);
      const found = !f ? [] : Array.isArray(f) ? f : [f];
      return found.length ? { id: c.id, pass: false, issues: found.map((x) => ({ comment: x.comment, ...(x.quote ? { quote: x.quote } : {}) })) } : { id: c.id, pass: true };
    });
}
/** Description checks there's nothing to judge for: with no description, it says neither what nor when. */
export function settled(verdicts: Verdict[], text: string, skillFile: boolean): Verdict[] {
  const m = front(text);
  if (!skillFile || (m && field(m[1], "description"))) return verdicts;
  const none = "There's no description, so models can't tell what the skill does or when to use it.";
  return verdicts.map((v) =>
    v.id === "desc-what" || v.id === "desc-when" ? { id: v.id, pass: false, issues: [{ comment: none }] } : v,
  );
}

// Checking fixes before they're offered ---------------------------------------------------------
/** A fix for one issue: key is "<check id>#<issue index>". */
export type Edit = { n: number; key: string; id: string; quote: string; rewrite: string };
export const keyOf = (id: string, k: number) => `${id}#${k}`;
const fence = (s: string) => `"""\n${s}\n"""`;
export function verifyPrompt(skillFile: boolean, target: string, passing: string[], edits: (Edit & { problem: string })[]) {
  return `These edits are proposed for the open file, ${about(skillFile, target)}. Picture the file with only one edit made at a time, and judge it against this checklist:

${list(modelChecks(checksFor(skillFile)))}

The file passes these checks now: ${passing.join(", ") || "none"}.

${edits.map((e) => `Edit ${e.n}, for ${e.id} (${e.problem}): replace\n${fence(e.quote)}\nwith\n${fence(e.rewrite)}`).join("\n\n")}

Reply with only a JSON object, no prose:
{"edits": [one entry per edit: {"n": the edit number, "fixes": true if the edit removes the problem it is for, "breaks": ids of checks the file passes now that the edited file would fail, or []}]}`;
}
export type Outcome = { fixes: boolean; breaks: string[] };
/**
 * Each edit's outcome by majority over the verifiers' replies: it fixes its problem when more than
 * half say so, and breaks a passing check when more than half say so. Edits no reply answered fix nothing.
 */
export function parseVerify(replies: string[], edits: { n: number }[], passing: string[]): Map<number, Outcome> {
  const now = new Set(passing);
  const tally = new Map(edits.map((e) => [e.n, { fixes: 0, breaks: new Map<string, number>() }]));
  let answered = 0;
  for (const reply of replies) {
    let j: any;
    try {
      j = json(reply, "{", "}");
    } catch {
      continue;
    }
    answered++;
    for (const x of Array.isArray(j.edits) ? j.edits : []) {
      const t = tally.get(Number(x?.n));
      if (!t) continue;
      if (x.fixes === true) t.fixes++;
      for (const id of new Set<unknown>(Array.isArray(x.breaks) ? x.breaks : []))
        if (typeof id === "string" && now.has(id)) t.breaks.set(id, (t.breaks.get(id) ?? 0) + 1);
    }
  }
  return new Map(
    [...tally].map(([n, t]) => [
      n,
      { fixes: answered > 0 && t.fixes * 2 > answered, breaks: [...t.breaks].filter(([, k]) => k * 2 > answered).map(([id]) => id) },
    ]),
  );
}
export function repairPrompt(skillFile: boolean, target: string, passing: string[], problems: { n: number; id: string; comment: string; quote?: string }[]) {
  return `The open file, ${about(skillFile, target)}, has these problems on this checklist:

${list(checksFor(skillFile))}

It passes these checks now: ${passing.join(", ") || "none"}.

Write one fix for each problem below: the exact text to replace and its replacement, so that the problem is gone and every check that passes now still passes. Change as little as possible and add as few words as possible. For something missing, quote the line it belongs next to and repeat that line in the replacement.

${problems.map((p) => `${p.n}. ${p.id}: ${p.comment}${p.quote ? `\n   At: ${JSON.stringify(p.quote)}` : ""}`).join("\n")}

Reply with only a JSON object, no prose:
{"fixes": [{"n": the problem number, "quote": exact text copied from the file, one line or less where possible and unique in the file, "rewrite": the text to put in its place}]}`;
}
export function parseRepair(reply: string, ns: number[]): Map<number, { quote: string; rewrite: string }> {
  const j = json(reply, "{", "}");
  const out = new Map<number, { quote: string; rewrite: string }>();
  for (const x of Array.isArray(j.fixes) ? j.fixes : []) {
    const n = Number(x?.n);
    if (ns.includes(n) && !out.has(n) && str(x.quote) && typeof x.rewrite === "string") out.set(n, { quote: x.quote, rewrite: x.rewrite });
  }
  return out;
}

// Carrying verdicts from the last review ---------------------------------------------------------
/** Line numbers that changed: in the old text (removed, or beside an insertion) and in the new (added, or beside a removal). */
export function changedLines(before: string, after: string) {
  const ops = diffLines(lf(before), lf(after));
  const old = new Set<number>(),
    neu = new Set<number>();
  let i = 0,
    j = 0;
  for (let k = 0; k < ops.length; ) {
    if (ops[k].type === "eq") {
      i++, j++, k++;
      continue;
    }
    // A run of changes: removed lines and added lines, or the lines either side of a pure insertion or removal.
    const i0 = i,
      j0 = j;
    for (; k < ops.length && ops[k].type !== "eq"; k++) ops[k].type === "del" ? old.add(i++) : neu.add(j++);
    if (i === i0) old.add(i0 - 1).add(i0);
    if (j === j0) neu.add(j0 - 1).add(j0);
  }
  return { old, new: neu };
}
/** Where each line of before ends up in after, for lines the change didn't touch. */
function lineMap(before: string, after: string) {
  const map = new Map<number, number>();
  let i = 0,
    j = 0;
  for (const op of diffLines(lf(before), lf(after))) {
    if (op.type === "eq") map.set(i++, j++);
    else if (op.type === "del") i++;
    else j++;
  }
  return map;
}
/**
 * Applies edits in order: the text, the edits that applied, and the lines each one changed in the
 * result. An edit whose quote overlaps one already applied, in the original text, is skipped: two
 * fixes for the same lines (say, three that each add the missing frontmatter above the title) would
 * otherwise both go in.
 */
export function applyAll(text: string, edits: Edit[]) {
  let t = text;
  const applied: Edit[] = [];
  const spans: { from: number; to: number }[] = [];
  const region = new Map<number, Set<number>>();
  for (const e of edits) {
    const at = findSource(text, e.quote);
    if (typeof at === "string" || spans.some((s) => at.from < s.to && s.from < at.to)) continue;
    const next = applyComment(t, e);
    if (next === null) continue;
    const map = lineMap(t, next);
    for (const [n, lines] of region) region.set(n, new Set([...lines].flatMap((l) => (map.has(l) ? [map.get(l)!] : []))));
    region.set(e.n, changedLines(t, next).new);
    t = next;
    applied.push(e);
    spans.push(at);
  }
  return { text: t, applied, region };
}
/**
 * Verdicts for an edited file, given the last review. A verdict only changes where its evidence
 * changed. An issue on lines nobody edited stays; an issue whose text was edited is judged again;
 * a check that passed fails again only for new text. So unchanged text keeps its verdicts, and no
 * check that passed starts failing over text that was already there.
 */
export function anchor(prev: { text: string; verdicts: Verdict[] }, text: string, fresh: Verdict[], checks: Check[] = CHECKS): Verdict[] {
  const out = carry(prev, text, fresh, checks);
  if (lf(prev.text) === lf(text)) return out;
  // Credit: a verdict carried as it was keeps its credit. One judged again takes the fresh credit
  // when the problem is in new text; otherwise whichever is higher, so an edit can't cost credit
  // over text that was already there. "The problem" includes the place a minority of samples
  // point to: a check most samples still pass can lose credit to an edit, and that counts too.
  const ch = changedLines(prev.text, text);
  const votesOf = (v: Verdict): [number, number] => v.votes ?? [v.pass ? 0 : 1, 1];
  return out.map((v) => {
    const p = prev.verdicts.find((x) => x.id === v.id);
    const f = fresh.find((x) => x.id === v.id);
    if (!p || !f) return v;
    const c = checks.find((x) => x.id === v.id);
    const inNew = (i: Issue) => {
      if (c?.instances) return isNew(prev.text, i);
      const at = placeIssue(text, i);
      return !!at && meets(at, ch.new);
    };
    const minorityNew = !!f.minority && inNew(f.minority);
    if (v === p) return minorityNew && p.pass && credit(f) < credit(p) ? { ...p, votes: votesOf(f), minority: f.minority } : v;
    const fromNew = (v.issues ?? []).some(inNew) || minorityNew;
    const best = fromNew || credit(f) >= credit(p) ? f : p;
    const { minority, ...rest } = v;
    return { ...rest, votes: votesOf(best), ...(best.minority && rest.pass ? { minority: best.minority } : {}) };
  });
}
function carry(prev: { text: string; verdicts: Verdict[] }, text: string, fresh: Verdict[], checks: Check[]): Verdict[] {
  const same = lf(prev.text) === lf(text);
  const ch = same ? null : changedLines(prev.text, text);
  return fresh.map((f) => {
    const p = prev.verdicts.find((x) => x.id === f.id);
    if (!p || !ch) return p ?? f;
    const c = checks.find((x) => x.id === f.id);
    if (!c?.instances) {
      // About something missing: judged again once a line it involves changes.
      const fresh = (f.issues ?? []).filter((i) => {
        const at = placeIssue(text, i);
        return !!at && meets(at, ch.new);
      });
      if (p.pass) return fresh.length ? { ...f, issues: fresh } : p;
      const kept = (p.issues ?? []).filter((i) => {
        const at = placeIssue(prev.text, i);
        return !!at && !meets(at, ch.old);
      });
      return kept.length ? p : f;
    }
    // A check that fails in places: a place whose text is still there word for word is the same
    // problem. When the check passed, a new place counts only when it involves text that wasn't
    // there before, so unchanged text can't start failing it. When it already failed, every place
    // found now counts, old text included: the last review may not have named them all, and
    // leaving them out would score the file higher than a fresh review does.
    const placed = (f.issues ?? []).filter((i) => !!placeIssue(text, i));
    if (p.pass) {
      const fresh = placed.filter((i) => isNew(prev.text, i));
      return fresh.length ? { ...f, issues: fresh } : p;
    }
    const kept = (p.issues ?? []).filter((i) => has(text, i.quote) && (!i.also || has(text, i.also)));
    const keptAt = kept.map((i) => placeIssue(text, i)).filter((x): x is Set<number> => !!x);
    const fresh = placed.filter((i) => isNew(prev.text, i) || !keptAt.some((k) => meets(k, placeIssue(text, i)!)));
    const issues = [...kept, ...fresh];
    return issues.length ? { id: f.id, pass: false, issues, votes: f.votes } : { id: f.id, pass: true, votes: f.votes };
  });
}

// Scores ------------------------------------------------------------------------------------
export type Score = { area: Area; score: number; passed: number; total: number; note: string; /** The score before rounding. */ exact?: number };
export type Comment = {
  check?: string;
  key?: string;
  quote: string;
  severity: Severity;
  comment: string;
  rewrite?: string;
  /** Set when the rewrite wasn't checked: why, in plain words. A rewrite without it was checked. */
  unchecked?: string;
};
/** Whether a comment's fix was checked: the only fixes Accept all and Optimize apply. */
export const checkedFix = (c: Pick<Comment, "rewrite" | "unchecked">) => c.rewrite !== undefined && !c.unchecked;
export type Review = {
  summary: string;
  scores: Score[];
  comments: Comment[];
  verdicts: Verdict[];
  /** The verdicts for the text with every offered fix accepted, as the lookahead found them. */
  ahead?: Verdict[];
  rubric: number;
  /** Whether a SKILL.md's checks were used. */
  skill: boolean;
};
const round = (n: number) => Math.round(n * 10) / 10;
/** Each area scores 1 to 5 by the credit its checks earn (see credit). */
export function scoresOf(verdicts: Verdict[], checks: Check[]): Score[] {
  return AREAS.flatMap((area) => {
    const mine = checks.filter((c) => c.area === area);
    if (!mine.length) return [];
    const by = (c: Check) => verdicts.find((v) => v.id === c.id);
    const failed = mine.filter((c) => by(c)?.pass === false);
    const passed = mine.length - failed.length;
    const note = failed.length ? "Fails: " + failed.map((c) => c.id).join(", ") + "." : "Passes every check.";
    const earned = mine.reduce((a, c) => a + credit(by(c)), 0);
    const exact = 1 + (4 * earned) / mine.length;
    return [{ area, score: round(exact), passed, total: mine.length, note, exact }];
  });
}
export function overall(r: Pick<Review, "scores">) {
  if (!r.scores.length) return null;
  return round(r.scores.reduce((a, s) => a + (s.exact ?? s.score), 0) / r.scores.length);
}
const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
export function assemble(verdicts: Verdict[], skillFile: boolean, ahead?: Verdict[]): Review {
  const checks = checksFor(skillFile);
  const by = (id: string) => verdicts.find((v) => v.id === id);
  const failed = checks.filter((c) => by(c.id)?.pass === false).sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const comments: Comment[] = failed.flatMap((c) =>
    (by(c.id)!.issues?.length ? by(c.id)!.issues! : [{ comment: "" } as Issue]).map((i, k) => {
      // A checked fix wins; otherwise a fix the checking dropped (or one written on request), labelled.
      const d = !i.verified ? i.draft : undefined;
      return {
        check: c.id,
        key: keyOf(c.id, k),
        quote: (i.verified && i.fixQuote) || d?.quote || i.quote || "",
        severity: c.severity,
        comment: i.comment || c.text,
        rewrite: i.verified ? i.rewrite : d?.rewrite,
        ...(d ? { unchecked: d.why } : {}),
      };
    }),
  );
  const scores = scoresOf(verdicts, checks);
  const passed = checks.length - failed.length;
  const high = failed.filter((c) => c.severity === "high").length;
  const summary =
    passed === checks.length
      ? `Passes all ${checks.length} checks.`
      : `Passes ${passed} of ${checks.length} checks. ${high || "No"} important problem${high === 1 ? "" : "s"} to fix.`;
  return { summary, scores, comments, verdicts, ...(ahead ? { ahead } : {}), rubric: RUBRIC, skill: skillFile };
}

// Running a review -----------------------------------------------------------------------------
/** Asks the reviewing model a question about text, which it sees as the open file. */
export type Ask = (prompt: string, text: string) => Promise<string>;
export type Previous = {
  text: string;
  verdicts: Verdict[];
  ahead?: Verdict[];
  rubric: number;
  skill: boolean;
  /** Keys of the comments whose fix was accepted since, in the order they were applied. */
  accepted?: string[];
};
export type ReviewOptions = {
  skillFile: boolean;
  target: string;
  text: string;
  ask: Ask;
  /** The last review of this file, to carry verdicts from. */
  prev?: Previous;
  /** How many samples vote on each check at first. */
  samples?: number;
  /** False to skip writing and checking fixes (the score doesn't depend on them). */
  fixes?: boolean;
  /** Told why each fix was dropped, for diagnosis. */
  trace?: (line: string) => void;
};
/** How many samples vote at first, and at most: STEP more are added while the samples disagree on any check. */
export const SAMPLES = 7,
  MAX_SAMPLES = 19,
  STEP = 4,
  /** How many verifiers vote on each fix. */
  VERIFIERS = 3;
async function sample(ask: Ask, prompt: string, text: string, checks: Check[]) {
  try {
    return parseJudgment(await ask(prompt, text), checks);
  } catch {
    // One retry for a reply that didn't parse.
    return parseJudgment(await ask(prompt, text), checks);
  }
}
/** True while the samples disagree on some check, so its credit is still uncertain. */
export function split(samples: Map<string, Verdict>[], checks: Check[]) {
  return modelChecks(checks).some((c) => {
    const a = samples.map((s) => s.get(c.id)).filter(Boolean) as Verdict[];
    const f = a.filter((v) => !v.pass).length;
    return f > 0 && f < a.length;
  });
}
/**
 * Whether an edit left a sentence unfinished: one of the lines it changed ends a paragraph (or the
 * file) on a comma, a semicolon or a word that needs more after it ("and", "the"), and the old text
 * had no such line. A deletion that cuts a sentence in half reads as broken whatever a judge says.
 */
export function unfinished(old: string, edited: string): boolean {
  const lines = lf(edited).split("\n");
  const before = new Set(lf(old).split("\n").map((l) => l.trimEnd()));
  return [...changedLines(old, edited).new].some((n) => {
    const l = (lines[n] ?? "").trimEnd();
    if (before.has(l) || !/(,|;|\b(and|or|but|to|of|with|for|the|a|an))$/i.test(l)) return false;
    const next = lines[n + 1];
    return next === undefined || !next.trim() || /^\s*([-*+]\s|\d+[.)]\s|#)/.test(next);
  });
}
/** A check's text for a reason line, cut to 80 characters. */
function named(id: string) {
  const t = CHECKS.find((c) => c.id === id)?.text ?? id;
  return t.length > 80 ? t.slice(0, 79).trimEnd() + "…" : t;
}
/** Why a fix isn't checked, as the user reads it. */
export const WHY = {
  unfinished: "It may leave a sentence unfinished.",
  code: (id: string) => `It makes another check fail: “${named(id)}”.`,
  unconfirmed: "Checking didn't confirm it fixes this problem.",
  breaks: (id: string) => `It may make another check fail: “${named(id)}”.`,
  still: "With all the fixes in, this problem was still found.",
  ahead: (id: string) => `With all the fixes in, it may make another check fail: “${named(id)}”.`,
  unplaced: "With all the fixes in, another check failed.",
  overlap: "It overlaps another fix, so the two weren't checked together.",
  none: "No set of fixes passed checking together.",
  written: "Written on request; not checked by the reviewers.",
};
/**
 * Asks for one fix for a comment, on request: one repair request, then the checks code can make for
 * free (a sentence left unfinished, the code checks). Null when nothing usable comes back. The fix is
 * never verified, so it's offered as not checked, with the reason. Throws when the request fails or
 * the reply doesn't parse.
 */
export async function writeFix(o: {
  skillFile: boolean;
  target: string;
  text: string;
  ask: Ask;
  verdicts: Verdict[];
  comment: Pick<Comment, "check" | "comment" | "quote">;
}): Promise<Draft | null> {
  const checks = checksFor(o.skillFile);
  const passing = o.verdicts.filter((v) => v.pass).map((v) => v.id);
  const problem = { n: 1, id: o.comment.check ?? "", comment: o.comment.comment, quote: o.comment.quote || undefined };
  const reply = await o.ask(repairPrompt(o.skillFile, o.target, passing, [problem]), o.text);
  const f = parseRepair(reply, [1]).get(1);
  if (!f || f.rewrite === f.quote || typeof findSource(o.text, f.quote) === "string") return null;
  const edited = applyComment(o.text, f);
  if (edited === null) return null;
  if (unfinished(o.text, edited)) return { ...f, why: WHY.unfinished };
  const now = new Set(codeVerdicts(checks, o.text).filter((v) => v.pass).map((v) => v.id));
  const broken = codeVerdicts(checks, edited).find((v) => !v.pass && now.has(v.id));
  return { ...f, why: broken ? WHY.code(broken.id) : WHY.written };
}
/** Fixes offered by a review, as edits, in the order they're listed. */
export function offered(verdicts: Verdict[]): Edit[] {
  let n = 0;
  return verdicts.flatMap((v) =>
    v.pass
      ? []
      : (v.issues ?? []).flatMap((i, k) =>
          i.verified && i.rewrite !== undefined && (i.fixQuote ?? i.quote) ? [{ n: ++n, key: keyOf(v.id, k), id: v.id, quote: (i.fixQuote ?? i.quote)!, rewrite: i.rewrite }] : [],
        ),
  );
}
/**
 * Verdicts for text that is the last review's text with some of its offered fixes applied, and
 * nothing else changed. Every offered fix was checked on its own and with all the others before it
 * was offered: an issue whose fix was accepted is gone, and a check whose every issue was fixed
 * takes the verdict the lookahead found. Everything else stands. Null when the text isn't that.
 */
export function afterFixes(prev: Previous, text: string): Verdict[] | null {
  if (!prev.accepted?.length) return null;
  const edits = offered(prev.verdicts);
  let t: string | null = prev.text;
  for (const key of prev.accepted) {
    const e = edits.find((x) => x.key === key);
    t = e && t !== null ? applyComment(t, e) : null;
  }
  if (t === null || lf(t) !== lf(text)) return null;
  // A problem left unfixed whose text an accepted fix touched (say, the description a frontmatter
  // fix rewrote) can't be carried: it's judged again instead.
  const ch = changedLines(prev.text, text);
  const touched = prev.verdicts.some((v) => {
    const c = CHECKS.find((x) => x.id === v.id);
    if (v.pass || !c || c.code) return false;
    return (v.issues ?? []).some((i, k) => {
      if (prev.accepted!.includes(keyOf(v.id, k))) return false;
      if ((i.quote && !has(text, i.quote)) || (i.also && !has(text, i.also))) return true;
      if (c.instances) return false;
      const at = placeIssue(prev.text, i);
      return !at || meets(at, ch.old);
    });
  });
  if (touched) return null;
  return prev.verdicts.map((v) => {
    if (v.pass) return v;
    const left = (v.issues ?? []).filter((_, k) => !prev.accepted!.includes(keyOf(v.id, k)));
    if (left.length) return { ...v, issues: left.map(({ verified, fixQuote, draft, rewrite, ...i }) => ({ ...i, rewrite })) };
    return prev.ahead?.find((a) => a.id === v.id) ?? { id: v.id, pass: true };
  });
}
/**
 * Reviews text: samples vote on the checklist, verdicts carry over from the last review where the
 * text didn't change, and fixes are offered only once they're shown to remove their problem without
 * failing any other check, one at a time and all together.
 */
export async function review(o: ReviewOptions): Promise<{ review: Review; calls: number }> {
  const checks = checksFor(o.skillFile);
  const prev = o.prev && o.prev.rubric === RUBRIC && o.prev.skill === o.skillFile ? o.prev : undefined;
  let calls = 0;
  const ask: Ask = (p, text) => {
    calls++;
    return o.ask(p, text);
  };
  const isCode = (id: string) => !!checks.find((c) => c.id === id)?.code;
  // Unchanged text: the last review stands, fixes and all.
  if (prev && lf(prev.text) === lf(o.text)) return { review: assemble(prev.verdicts, o.skillFile, prev.ahead), calls };
  const judgeAll = async (text: string) => {
    const prompt = judgePrompt(o.skillFile, o.target);
    const samples = await Promise.all(Array.from({ length: o.samples ?? SAMPLES }, () => sample(ask, prompt, text, checks)));
    while (samples.length < MAX_SAMPLES && split(samples, checks))
      samples.push(...(await Promise.all(Array.from({ length: Math.min(STEP, MAX_SAMPLES - samples.length) }, () => sample(ask, prompt, text, checks)))));
    return settled(vote(samples, checks, text), text, o.skillFile);
  };
  // Fixes carried from the last review were checked against the old text, so they're checked again;
  // unchecked ones (drafts) were made for the old text too, and are dropped.
  const unverify = (v: Verdict): Verdict => (v.issues ? { ...v, issues: v.issues.map(({ verified, fixQuote, draft, ...i }) => i) } : v);
  const derived = prev && afterFixes(prev, o.text);
  let model: Verdict[];
  if (derived) model = derived.filter((v) => !isCode(v.id));
  else {
    model = await judgeAll(o.text);
    if (prev) model = anchor({ text: prev.text, verdicts: prev.verdicts.filter((v) => !isCode(v.id)) }, o.text, model, checks);
  }
  model = model.map(unverify);
  const code = codeVerdicts(checks, o.text);
  let before = [...model, ...code];
  if (o.fixes === false || before.every((v) => v.pass)) return { review: assemble(before, o.skillFile), calls };
  const passing = before.filter((v) => v.pass).map((v) => v.id);
  const placed = (q?: string) => !!q && typeof findSource(o.text, q) !== "string";
  type Item = { key: string; id: string; issue: Issue };
  const itemsOf = (vs: Verdict[]): Item[] => vs.flatMap((v) => (v.issues ?? []).map((issue, k) => ({ key: keyOf(v.id, k), id: v.id, issue })));
  let n = 0;
  // Fixes the checking drops are kept, with the first reason, and shown as not checked.
  const drafts = new Map<string, Draft>();
  const drop = (e: Edit, why: string) => {
    if (!drafts.has(e.key)) drafts.set(e.key, { quote: e.quote, rewrite: e.rewrite, why });
  };
  /** Every edit that survived checking on its own, so one dropped later without a reason still gets one. */
  const tried: Edit[] = [];

  // 1. A candidate fix for every issue: the judge's rewrite, or one asked for now.
  // 2. Each fix on its own: the verifiers vote, and code checks run on the edited text.
  const candidates = async (items: Item[]): Promise<Edit[]> => {
    const edits: (Edit & { problem: string })[] = [];
    const problems: { n: number; key: string; id: string; comment: string; quote?: string }[] = [];
    for (const { key, id, issue: i } of items) {
      if (placed(i.quote) && i.rewrite !== undefined && i.rewrite !== i.quote) edits.push({ n: ++n, key, id, quote: i.quote!, rewrite: i.rewrite, problem: i.comment });
      else problems.push({ n: ++n, key, id, comment: i.comment, quote: i.quote });
    }
    o.trace?.(`${edits.length} rewrites from the judge, ${problems.length} problems to repair`);
    if (problems.length) {
      try {
        const fixes = parseRepair(await ask(repairPrompt(o.skillFile, o.target, passing, problems), o.text), problems.map((p) => p.n));
        for (const p of problems) {
          const f = fixes.get(p.n);
          if (f && placed(f.quote) && f.rewrite !== f.quote) edits.push({ n: p.n, key: p.key, id: p.id, ...f, problem: p.comment });
        }
      } catch {
        // No fixes for these: the problems are still shown.
      }
    }
    if (!edits.length) return [];
    const prompt = verifyPrompt(o.skillFile, o.target, passing, edits);
    const replies = await Promise.all(Array.from({ length: VERIFIERS }, () => ask(prompt, o.text).catch(() => "")));
    const votes = parseVerify(replies, edits, passing);
    const count = (vs: Verdict[], id: string) => vs.find((v) => v.id === id)?.issues?.length ?? 0;
    const kept = edits.filter((e) => {
      const edited = applyComment(o.text, e);
      if (edited === null) return (o.trace?.(`verify drops ${e.key}: doesn't apply`), false);
      if (unfinished(o.text, edited)) return (drop(e, WHY.unfinished), o.trace?.(`verify drops ${e.key}: leaves a sentence unfinished`), false);
      const after = codeVerdicts(checks, edited);
      const broken = after.find((v) => !v.pass && passing.includes(v.id));
      if (broken) return (drop(e, WHY.code(broken.id)), o.trace?.(`verify drops ${e.key}: fails a code check`), false);
      const r = votes.get(e.n)!;
      const fixes = isCode(e.id) ? count(after, e.id) < count(code, e.id) : r.fixes;
      if (!fixes) drop(e, WHY.unconfirmed);
      else if (r.breaks.length) drop(e, WHY.breaks(r.breaks[0]));
      if (!fixes || r.breaks.length) o.trace?.(`verify drops ${e.key}: ${!fixes ? "doesn't fix" : "breaks " + r.breaks.join(",")}`);
      return fixes && !r.breaks.length;
    });
    tried.push(...kept);
    return kept;
  };

  // 3. All the fixes together: review the file as it would be with every one accepted. A fix is
  // dropped when an issue is still on its lines, when it leaves a check about something missing
  // failing, or when a check that passes now fails on its lines; then the rest are tried again.
  const lookahead = async (edits: Edit[], round: number | string) => {
    const { text: t, applied, region } = applyAll(o.text, edits);
    // Every edit here applied alone (candidates made sure), so one left out overlaps another.
    for (const e of edits) if (!applied.includes(e)) drop(e, WHY.overlap);
    const after = [...anchor({ text: o.text, verdicts: model }, t, await judgeAll(t), checks), ...codeVerdicts(checks, t)];
    const bad = new Set<number>();
    const blame = (e: Edit, why: string) => (bad.add(e.n), drop(e, why));
    for (const v of after) {
      const c = checks.find((x) => x.id === v.id)!;
      if (v.pass) {
        // Still passing, but with less credit than now, and the samples that fail it point to a
        // fix's lines: that fix made the check less certain, so it goes.
        const was = model.find((m) => m.id === v.id);
        const at = v.minority && (!c.instances || isNew(o.text, v.minority)) ? placeIssue(t, v.minority) : null;
        if (at && was && credit(v) < credit(was))
          applied
            .filter((e) => meets(region.get(e.n)!, at))
            .forEach((e) => (blame(e, WHY.ahead(v.id)), o.trace?.(`lookahead ${round} drops ${e.key}: ${v.id} loses credit on its lines (${v.minority!.quote})`)));
        continue;
      }
      const mine = applied.filter((e) => e.id === v.id);
      if (mine.length && !c.instances && !c.code) mine.forEach((e) => (blame(e, WHY.still), o.trace?.(`lookahead ${round} drops ${e.key}: ${v.id} still fails`)));
      for (const i of v.issues ?? []) {
        // A problem that was already there, word for word, isn't any fix's doing.
        if (c.instances && !isNew(o.text, i)) continue;
        // Code checks counted their own issues when each fix was verified; here only a new failure counts.
        if (c.code && !passing.includes(v.id)) continue;
        const at = placeIssue(t, i);
        const blamed = at ? applied.filter((e) => meets(region.get(e.n)!, at)) : [];
        if (blamed.length) blamed.forEach((e) => (blame(e, WHY.ahead(v.id)), o.trace?.(`lookahead ${round} drops ${e.key}: ${v.id} fails on its lines (${i.quote})`)));
        else if (passing.includes(v.id)) applied.forEach((e) => blame(e, WHY.unplaced)), o.trace?.(`lookahead ${round} drops all: ${v.id} newly fails, unplaced (${i.quote})`);
      }
    }
    return { applied, after, bad };
  };
  const RANK_OF = (e: Edit) => RANK[checks.find((c) => c.id === e.id)!.severity];
  let ok = await candidates(itemsOf(before));
  const first = [...ok].sort((a, b) => RANK_OF(a) - RANK_OF(b));
  let ahead: Verdict[] | undefined;
  const LOOKAHEADS = 3;
  for (let round = 0; round < LOOKAHEADS && ok.length; round++) {
    const r = await lookahead(ok, round);
    ok = r.applied;
    if (!r.bad.size) {
      ahead = r.after;
      break;
    }
    ok = ok.filter((e) => !r.bad.has(e.n));
    // Out of rounds without a clean lookahead: nothing is offered that wasn't checked together.
    if (round === LOOKAHEADS - 1) {
      ok.forEach((e) => drop(e, WHY.none));
      ok = [];
    }
  }
  // Nothing survived together: offer the most important fix that is clean on its own, trying two.
  if (!ok.length)
    for (const e of first.slice(0, 2)) {
      const r = await lookahead([e], "single");
      if (r.applied.length && !r.bad.size) {
        ok = r.applied;
        ahead = r.after;
        break;
      }
    }

  // 4. Places the vote missed: with the fixes in, the lookahead may still find a check failing in
  // text that was already there. Those are problems in the file now, so they're listed too, and
  // fixed in one more pass so that accepting every fix doesn't leave the check failing.
  if (ahead && ok.length) {
    const left = new Map<string, Issue[]>();
    for (const v of ahead) {
      const c = checks.find((x) => x.id === v.id)!;
      const mine = model.find((m) => m.id === v.id);
      if (v.pass || !c.instances || c.code || !mine || mine.pass) continue;
      const known = (mine.issues ?? []).map((i) => placeIssue(o.text, i, c.pair)).filter((x): x is Set<number> => !!x);
      for (const i of v.issues ?? []) {
        if (isNew(o.text, i)) continue;
        const at = placeIssue(o.text, i, c.pair);
        if (!at || known.some((k) => meets(k, at))) continue;
        known.push(at);
        left.set(v.id, [...(left.get(v.id) ?? []), { quote: i.quote, also: i.also, comment: i.comment, rewrite: i.rewrite }]);
      }
    }
    if (left.size) {
      const items: Item[] = [];
      model = model.map((m) => {
        const more = left.get(m.id);
        if (!more) return m;
        const base = m.issues?.length ?? 0;
        more.forEach((issue, j) => items.push({ key: keyOf(m.id, base + j), id: m.id, issue }));
        return { ...m, issues: [...(m.issues ?? []), ...more] };
      });
      before = [...model, ...code];
      o.trace?.(`${items.length} more places found by the lookahead`);
      let more = await candidates(items);
      for (let round = 0; round < 2 && more.length; round++) {
        const r = await lookahead([...ok, ...more], `more ${round}`);
        if (!r.bad.size) {
          ok = r.applied;
          ahead = r.after;
          break;
        }
        // Only the new fixes are on trial: the others were already clean together.
        more = more.filter((e) => !r.bad.has(e.n) && r.applied.includes(e));
        if (ok.some((e) => r.bad.has(e.n))) more = [];
      }
    }
  }

  // Anything checked on its own but left out since (not picked, or dropped with the fixes it went with).
  for (const e of tried) if (!ok.some((x) => x.key === e.key)) drop(e, WHY.none);
  const fix = (v: Verdict): Verdict =>
    v.pass
      ? v
      : {
          ...v,
          issues: (v.issues ?? []).map((i, k) => {
            const e = ok.find((x) => x.key === keyOf(v.id, k));
            if (!e) {
              const draft = drafts.get(keyOf(v.id, k));
              return { quote: i.quote, also: i.also, comment: i.comment, ...(draft ? { draft } : {}) };
            }
            return { ...i, rewrite: e.rewrite, verified: true, ...(e.quote !== i.quote ? { fixQuote: e.quote } : {}) };
          }),
        };
  return { review: assemble(before.map(fix), o.skillFile, ok.length ? ahead : undefined), calls };
}
/** Applies a comment's rewrite, matching the file's line ends; null when its quote isn't there once. */
export function applyComment(text: string, c: Pick<Comment, "quote" | "rewrite">): string | null {
  if (!c.quote || c.rewrite === undefined) return null;
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const fit = (t: string) => t.replace(/\r?\n/g, nl);
  return applySuggestion(text, { quote: fit(c.quote), kind: "reword", why: "", rewrite: fit(c.rewrite) });
}

// Comments in the editor ----------------------------------------------------
/** What the user chose for a comment. */
export type CommentState = "open" | "accepted" | "rejected";
/** The choice, or for an open comment whether its quote can still be found. */
export type CommentStatus = CommentState | "missing" | "repeated" | "general";
export const SEVERITY: Record<Comment["severity"], string> = { high: "Important", medium: "Worth fixing", low: "Minor" };
export const STATUS: Record<CommentStatus, string> = {
  open: "Open",
  accepted: "Accepted",
  rejected: "Rejected",
  missing: "Already changed",
  repeated: "Appears more than once",
  general: "About the whole file",
};
export type Found = { from: number; to: number } | "missing" | "repeated";
/** The one place needle occurs in hay, or why there isn't one. */
export function findOnce(hay: string, needle: string): Found {
  if (!needle) return "missing";
  const at = hay.indexOf(needle);
  if (at < 0) return "missing";
  if (hay.indexOf(needle, at + 1) >= 0) return "repeated";
  return { from: at, to: at + needle.length };
}
const lf = (s: string) => s.replace(/\r\n/g, "\n");
/** Finds a quote in text with LF line ends and no BOM; offsets are into that LF text. */
export function findSource(text: string, quote: string): Found {
  return findOnce(lf(text.replace(/^﻿/, "")), lf(quote));
}
export function commentStatus(text: string, c: Pick<Comment, "quote">, state: CommentState = "open"): CommentStatus {
  if (state !== "open") return state;
  if (!c.quote) return "general";
  const r = findSource(text, c.quote);
  return typeof r === "string" ? r : "open";
}
/**
 * Markdown source or rendered text reduced to what a reader sees: no emphasis or code markers,
 * no heading, quote or list markers, links as their text and whitespace collapsed to one space.
 * map[i] is the offset in s of text[i].
 */
export function plainText(s: string): { text: string; map: number[] } {
  const drop = new Uint8Array(s.length);
  const cut = (from: number, to: number) => drop.fill(1, from, to);
  for (const m of s.matchAll(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)+/gm)) cut(m.index, m.index + m[0].length);
  for (const m of s.matchAll(/(!?\[)([^\]\n]*)(\]\([^)\n]*\))/g)) {
    cut(m.index, m.index + m[1].length);
    const end = m.index + m[1].length + m[2].length;
    cut(end, end + m[3].length);
  }
  for (const m of s.matchAll(/[*_`]|~~/g)) cut(m.index, m.index + m[0].length);
  let text = "";
  const map: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (drop[i]) continue;
    if (/\s/.test(s[i])) {
      if (text && !text.endsWith(" ")) {
        text += " ";
        map.push(i);
      }
      continue;
    }
    text += s[i];
    map.push(i);
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}
/** Finds a markdown quote in text that may have lost its markdown (as rendered); offsets are into hay. */
export function findPlain(hay: string, quote: string): Found {
  const h = plainText(hay);
  const r = findOnce(h.text, plainText(quote).text);
  if (typeof r === "string") return r;
  return { from: h.map[r.from], to: h.map[r.to - 1] + 1 };
}
/**
 * Tops for bubbles that want to sit at `wanted` (sorted top to bottom) with the given heights,
 * so that none overlap. The active one keeps its place: those above move up, those below down.
 */
export function stack(wanted: number[], heights: number[], active = -1, gap = 8): number[] {
  const tops = [...wanted];
  const start = active >= 0 && active < tops.length ? active : 0;
  for (let i = start + 1; i < tops.length; i++) tops[i] = Math.max(wanted[i], tops[i - 1] + heights[i - 1] + gap);
  if (active >= 0) for (let i = start - 1; i >= 0; i--) tops[i] = Math.min(wanted[i], tops[i + 1] - heights[i] - gap);
  return tops;
}
