// Live benchmark for the review: how repeatable its score is, and whether accepting its fixes
// raises the score. It runs real reviews through the app's own provider path (an API key, or the
// signed-in Claude Code), so it costs money and isn't part of `npm test`.
//
//   node scripts/review-bench.mjs repeat  [--runs 10] [--model claude-haiku-5-5] [--fixtures good,bad] [--files a/SKILL.md,b.md]
//   node scripts/review-bench.mjs improve [--rounds 6] [--one] [--model ...]
//
// Fixtures are tests/fixtures/review/*.md (reviewed as a SKILL.md) or any --files (reviewed as a
// SKILL.md when named SKILL.md, otherwise as a prompt).
//
// repeat: reviews each file --runs times from scratch (nothing carried over) and reports the spread
// of the overall score, the checks whose verdict changed, and the checks whose failing places changed.
//
// improve: reviews, accepts every offered fix (or with --one, only the first), reviews again as the
// app does, and repeats. Each round's text is also reviewed from scratch, so the score the app shows
// can be compared with what a review with nothing carried over finds. Reports drops (the score
// went down), stalls (problems left but no fix offered) and gaps (carried and fresh disagree).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Providers } from "../desktop/providers.ts";
import { systemPrompt, messagesFor } from "../src/assistant.ts";
import { review, overall, applyComment, checkedFix, SAMPLES } from "../src/review.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const argv = process.argv.slice(2);
const mode = argv[0] ?? "repeat";
const opt = (k, d) => {
  const i = argv.indexOf("--" + k);
  return i < 0 ? d : argv[i + 1];
};
const flag = (k) => argv.includes("--" + k);
const runs = Number(opt("runs", 10));
const rounds = Number(opt("rounds", 6));
const samples = Number(opt("samples", SAMPLES));
const modelId = opt("model", "claude-haiku-5-5");
const targetId = opt("target", "claude-opus-5-5");
const parallel = Number(opt("parallel", 6));
const fixDir = path.join(root, "tests", "fixtures", "review");
const named = opt("fixtures", "");
const extra = opt("files", "");
const files = [
  ...(extra ? extra.split(",") : []),
  ...(named ? named.split(",") : extra ? [] : fs.readdirSync(fixDir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3))).map((f) => path.join(fixDir, f + ".md")),
];
const out = opt("out", path.join(os.tmpdir(), `review-bench-${mode}-${Date.now()}.json`));

const profile = (id) => {
  const j = JSON.parse(fs.readFileSync(path.join(root, "profiles", id + ".json"), "utf8"));
  return { ...j, guide: fs.readFileSync(path.join(root, "profiles", id + ".md"), "utf8") };
};
const model = profile(modelId),
  target = profile(targetId);
const vault = { available: () => false, encrypt: () => Buffer.alloc(0), decrypt: () => "" };
const providers = new Providers(path.join(os.tmpdir(), "review-bench-providers.json"), vault);

let running = 0;
const queue = [];
const slot = () => (running < parallel ? (running++, Promise.resolve()) : new Promise((r) => queue.push(r)));
const free = () => (queue.length ? queue.shift()() : running--);
let calls = 0;
/** What the app sends: the assistant's system prompt for the target, and only the file as context. */
const askAs = (kind, rel) => async (prompt, text) => {
  await slot();
  try {
    calls++;
    const r = await providers.chat({
      provider: model.provider,
      model: model.id,
      system: systemPrompt(target),
      messages: messagesFor([], prompt, { kind, name: "bench", rel, text }),
    });
    return r.text;
  } finally {
    free();
  }
};
const inFixtures = (f) => path.dirname(path.resolve(f)) === path.resolve(fixDir);
const nameOf = (f) => (inFixtures(f) ? path.basename(f, ".md") : path.basename(path.dirname(f)) + "/" + path.basename(f));
const prevOf = (text, r, accepted) => ({ text, verdicts: r.verdicts, ahead: r.ahead, rubric: r.rubric, skill: r.skill, accepted });
const failing = (r) => r.verdicts.filter((v) => !v.pass).map((v) => v.id);
const places = (r) => Object.fromEntries(r.verdicts.filter((v) => !v.pass).map((v) => [v.id, (v.issues ?? []).map((i) => i.quote ?? "").sort().join(" | ")]));

const report = { mode, model: modelId, target: targetId, samples, files: {} };
const save = () => fs.writeFileSync(out, JSON.stringify(report, null, 2));
const t0 = Date.now();

await Promise.all(
  files.map(async (file) => {
    const name = nameOf(file);
    const skillFile = path.basename(file) === "SKILL.md" || inFixtures(file);
    const base = askAs(skillFile ? "skill" : "prompt", skillFile ? "SKILL.md" : path.basename(file));
    // Every judge reply, kept in repeat mode so voting rules can be replayed offline.
    const raw = [];
    const ask = async (prompt, text) => {
      const r = await base(prompt, text);
      if (mode === "repeat") raw.push(r);
      return r;
    };
    const traces = [];
    const run = (text, prev, fixes = true) => review({ skillFile, target: target.name, text, ask, prev, samples, fixes, trace: (l) => traces.push(l) });
    let text = fs.readFileSync(file, "utf8");
    if (mode === "repeat") {
      let requests = 0;
      const results = await Promise.all(
        Array.from({ length: runs }, () =>
          run(text, undefined, false).then(
            (x) => ((requests += x.calls), x.review),
            (e) => ({ error: String(e) }),
          ),
        ),
      );
      const ok = results.filter((r) => !r.error);
      const scores = ok.map((r) => overall(r));
      const fails = {},
        where = {};
      for (const r of ok) {
        for (const id of failing(r)) fails[id] = (fails[id] ?? 0) + 1;
        for (const [id, p] of Object.entries(places(r))) (where[id] ??= new Set()).add(p);
      }
      const unstable = Object.fromEntries(Object.entries(fails).filter(([, n]) => n < ok.length));
      const moving = Object.fromEntries(Object.entries(where).filter(([, s]) => s.size > 1).map(([id, s]) => [id, s.size]));
      const spread = scores.length ? Math.round((Math.max(...scores) - Math.min(...scores)) * 10) / 10 : null;
      report.files[name] = { file: path.resolve(file), skill: skillFile, scores, spread, errors: results.length - ok.length, errorText: [...new Set(results.filter((r) => r.error).map((r) => r.error))], failing: fails, unstable, moving, requests: requests / runs, raw };
      console.log(`${name}: spread ${spread} scores ${scores.join(" ")}  unstable ${JSON.stringify(unstable)}  places vary ${JSON.stringify(moving)}${results.length - ok.length ? `  ${results.length - ok.length} ERRORS` : ""}`);
    } else {
      let prev;
      const steps = [];
      for (let k = 0; k <= rounds; k++) {
        const began = Date.now();
        traces.length = 0;
        const { review: r, calls: requests } = await run(text, prev);
        const why = [...traces];
        const cost = { requests, seconds: Math.round((Date.now() - began) / 1000) };
        const f = (await run(text, undefined, false)).review;
        const fresh = overall(f);
        // Only checked fixes, as Accept all applies them: unchecked ones carry no score guarantee.
        const offered = r.comments.filter(checkedFix);
        const score = overall(r);
        steps.push({ score, fresh, failing: failing(r), freshFailing: failing(f), problems: r.comments.length, offered: offered.length, ...cost, why, text });
        const accepted = [];
        prev = prevOf(text, r, accepted);
        if (!offered.length || k === rounds) break;
        let next = text;
        for (const c of flag("one") ? offered.slice(0, 1) : offered) {
          const t = applyComment(next, c);
          if (t !== null) (next = t), accepted.push(c.key);
        }
        if (next === text) break;
        text = next;
      }
      const scores = steps.map((s) => s.score);
      const drops = scores.slice(1).filter((s, i) => s < scores[i]).length;
      const flat = scores.slice(1).filter((s, i) => s === scores[i]).length;
      const last = steps.at(-1);
      const stall = last.problems > 0 && last.offered === 0;
      const gaps = steps.filter((s) => s.score !== s.fresh).length;
      report.files[name] = { scores, fresh: steps.map((s) => s.fresh), drops, flat, stall, gaps, steps };
      console.log(
        `${name}: ${scores.join(" → ")}  fresh ${steps.map((s) => s.fresh).join(" → ")}` +
          `${drops ? `  ${drops} DROP(S)` : ""}${flat ? `  ${flat} flat` : ""}${stall ? `  STALL (${last.problems} problems, no fix: ${last.failing.join(", ")})` : ""}${gaps ? `  ${gaps} gap(s)` : ""}` +
          `  requests/round ${steps.map((s) => s.requests).join(",")}`,
      );
    }
    save();
  }),
);
report.calls = calls;
report.seconds = Math.round((Date.now() - t0) / 1000);
save();
console.log(`${calls} requests in ${report.seconds}s. Report: ${out}`);
