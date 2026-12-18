// Pure helpers for comparing two versions of a skill in History mode.
import type { Op } from "./diff";
import { summarize, type ConfigResult } from "./evals.ts";
import type { SetupTally, VersionTests } from "./history";

/** One row of a side-by-side diff: the line on each side, null where that side has none. */
export type SideRow = { a: string | null; b: string | null; changed: boolean };
/** Lines a diff up side by side: deletions on the left beside the additions that replaced them. */
export function sideBySide(ops: Op[]): SideRow[] {
  const rows: SideRow[] = [];
  let i = 0;
  while (i < ops.length) {
    if (ops[i].type === "eq") {
      rows.push({ a: ops[i].text, b: ops[i].text, changed: false });
      i++;
      continue;
    }
    const dels: string[] = [],
      adds: string[] = [];
    while (i < ops.length && ops[i].type === "del") dels.push(ops[i++].text);
    while (i < ops.length && ops[i].type === "add") adds.push(ops[i++].text);
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push({ a: dels[k] ?? null, b: adds[k] ?? null, changed: true });
  }
  return rows;
}

/** A test run's results, down to passes per case, as a version keeps them. */
export function tally(results: ConfigResult[], name: (c: ConfigResult["config"]) => string, runs: number, partial: boolean, at = Date.now()): VersionTests {
  const setups: SetupTally[] = results.map((r) => {
    const sm = summarize(r);
    const picks = r.triggers.flatMap((t) => t.picks.map((p) => p === (t.should === "use")));
    return {
      key: r.config.model + (r.config.effort ? " · " + r.config.effort : ""),
      label: name(r.config),
      pass: sm.pass,
      cost: sm.cost,
      time: sm.time,
      tokens: sm.tokens,
      cases: r.cases.map((c) => ({ name: c.name, passed: c.runs.filter((x) => x.ok).length, runs: c.runs.length })),
      triggers: picks.length ? { passed: picks.filter(Boolean).length, runs: picks.length } : null,
    };
  });
  return { at, runs, partial, setups };
}

export type Cell = { passed: number; runs: number } | null;
export type TestRow = { name: string; cells: { a: Cell; b: Cell }[] };
export type TestTable = { setups: { key: string; label: string }[]; rows: TestRow[]; better: number; worse: number };
const rate = (c: Cell) => (c && c.runs ? c.passed / c.runs : null);
/**
 * Lines up two versions' test results: a row per case (and one for the trigger tests),
 * an A and B cell per model setup, and how many cells got better or worse.
 */
export function testTable(a: VersionTests | undefined, b: VersionTests | undefined): TestTable {
  const setups: { key: string; label: string }[] = [];
  for (const s of [...(a?.setups ?? []), ...(b?.setups ?? [])]) if (!setups.some((x) => x.key === s.key)) setups.push({ key: s.key, label: s.label });
  const names: string[] = [];
  for (const s of [...(a?.setups ?? []), ...(b?.setups ?? [])]) for (const c of s.cases) if (!names.includes(c.name)) names.push(c.name);
  const cell = (t: VersionTests | undefined, key: string, name: string | null): Cell => {
    const s = t?.setups.find((x) => x.key === key);
    if (!s) return null;
    if (name === null) return s.triggers;
    const c = s.cases.find((x) => x.name === name);
    return c && c.runs ? { passed: c.passed, runs: c.runs } : null;
  };
  const rows: TestRow[] = names.map((name) => ({ name, cells: setups.map((s) => ({ a: cell(a, s.key, name), b: cell(b, s.key, name) })) }));
  const triggers = setups.map((s) => ({ a: cell(a, s.key, null), b: cell(b, s.key, null) }));
  if (triggers.some((c) => c.a || c.b)) rows.push({ name: "Trigger tests", cells: triggers });
  let better = 0,
    worse = 0;
  for (const r of rows)
    for (const c of r.cells) {
      const ra = rate(c.a),
        rb = rate(c.b);
      if (ra === null || rb === null || ra === rb) continue;
      if (rb > ra) better++;
      else worse++;
    }
  return { setups, rows, better, worse };
}
/** A setup's figures for the headline: the one for the target model, else the first. */
export function headline(t: VersionTests | undefined, target?: string): SetupTally | undefined {
  return t?.setups.find((s) => target && s.key.split(" · ")[0] === target) ?? t?.setups[0];
}
