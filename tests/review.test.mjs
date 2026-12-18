import { test } from "node:test";
import assert from "node:assert/strict";
import {
  overall,
  commentStatus,
  plainText,
  findOnce,
  findPlain,
  stack,
  judgePrompt,
  checksFor,
  isSkillFile,
  scoresOf,
  parseJudgment,
  vote,
  codeVerdicts,
  changedLines,
  anchor,
  review,
  applyComment,
  applyAll,
  parseVerify,
  parseRepair,
  afterFixes,
  RUBRIC,
  unfinished,
  credit,
  checkedFix,
  offered,
  assemble,
  writeFix,
  WHY,
} from "../src/review.ts";
const SKILL = "---\nname: demo\ndescription: Does a thing. Use when asked.\n---\n\n# Demo\n\nSay hello.\nBe nice.\nReturn JSON.\n";
const pass = (checks) => JSON.stringify({ checks: checks.map((c) => ({ id: c.id, pass: true })) });
/** A fake model: fails the given checks (id -> {quote, rewrite}) and accepts every edit. */
function fake(fails = {}, { verify = true, log = [] } = {}) {
  return async (prompt, text) => {
    log.push(prompt);
    if (prompt.startsWith("These edits")) {
      const ns = [...prompt.matchAll(/Edit (\d+), for/g)].map((m) => Number(m[1]));
      return JSON.stringify({ edits: ns.map((n) => ({ n, fixes: verify, breaks: [] })) });
    }
    if (prompt.startsWith("The open file")) return JSON.stringify({ fixes: [] });
    return JSON.stringify({
      checks: checksFor(true)
        .filter((c) => !c.code)
        .map((c) => (fails[c.id] && text.includes(fails[c.id].quote) ? { id: c.id, pass: false, comment: "bad", ...fails[c.id] } : { id: c.id, pass: true })),
    });
  };
}
test("the judge prompt names the target and lists the skill checks only for SKILL.md", () => {
  assert.match(judgePrompt(true, "Claude Haiku 5.5"), /for Claude Haiku 5\.5[\s\S]*desc-when/);
  assert.doesNotMatch(judgePrompt(false, "GPT-5"), /desc-when/);
  assert.doesNotMatch(judgePrompt(true, "x"), /desc-present/, "code checks aren't asked of the model");
  assert.equal(isSkillFile("skill", "SKILL.md"), true);
  assert.equal(isSkillFile("skill", "references/a.md"), false);
  assert.equal(isSkillFile("prompt", "SKILL.md"), false);
});
test("the score comes only from which checks pass", () => {
  const checks = checksFor(false);
  const all = checks.map((c) => ({ id: c.id, pass: true }));
  assert.equal(overall({ scores: scoresOf(all, checks) }), 5);
  const one = all.map((v) => (v.id === "tok-repeat" ? { ...v, pass: false } : v));
  const s = scoresOf(one, checks);
  assert.deepEqual(s.find((x) => x.area === "Token efficiency"), { area: "Token efficiency", score: 3, passed: 1, total: 2, note: "Fails: tok-repeat.", exact: 3 });
  assert.equal(overall({ scores: s }), 4.5);
  assert.equal(s.some((x) => x.area === "Description"), false);
});
test("judgments parse leniently and samples vote by majority, place by place", () => {
  const checks = checksFor(false);
  const j = parseJudgment('Sure!\n{"checks":[{"id":"tok-filler","pass":false,"quote":"Say hello.","comment":"x","rewrite":""},{"id":"nope","pass":false},{"id":"clear-order","pass":"true"}]}', checks);
  assert.deepEqual([...j.keys()], ["tok-filler", "clear-order"]);
  assert.deepEqual(j.get("tok-filler").issues, [{ quote: "Say hello.", also: undefined, comment: "x", rewrite: "" }]);
  assert.throws(() => parseJudgment("nope", checks));
  const f = (...quotes) => new Map([["tok-filler", { id: "tok-filler", pass: false, issues: quotes.map((quote) => ({ quote, comment: "c", rewrite: "r" })) }]]);
  const p = new Map([["tok-filler", { id: "tok-filler", pass: true }]]);
  const text = "Say hello.\nReturn JSON.\nBe brief.";
  const get = (samples) => vote(samples, checks, text).find((v) => v.id === "tok-filler");
  // 1 of 3 fail: passes.
  assert.equal(get([f("Say hello."), p, p]).pass, true);
  // 2 of 3 fail at the same place: fails there, and only there.
  const v = get([f("Not there", "Be brief."), f("Return JSON.", "Be brief."), p]);
  assert.deepEqual([v.pass, v.issues.map((i) => i.quote), v.votes], [false, ["Be brief."], [2, 3]]);
  // 2 of 3 fail, but at different places: nothing is sure, so it passes.
  assert.equal(get([f("Say hello."), f("Return JSON."), p]).pass, true);
  // Every place most samples agree on is its own issue, in file order.
  assert.deepEqual(get([f("Be brief.", "Say hello."), f("Say hello.", "Be brief."), f("Return JSON.")]).issues.map((i) => i.quote), ["Say hello.", "Be brief."]);
  // A repeat needs both places.
  const r = (quote, also) => new Map([["tok-repeat", { id: "tok-repeat", pass: false, issues: [{ quote, also, comment: "c" }] }]]);
  assert.equal(vote([r("Say hello."), r("Say hello.")], checks, text).find((x) => x.id === "tok-repeat").pass, true);
  assert.equal(vote([r("Say hello.", "Be brief."), r("Say hello.", "Be brief.")], checks, text).find((x) => x.id === "tok-repeat").pass, false);
  // Unanswered checks pass.
  assert.equal(vote([new Map()], checks, text)[0].pass, true);
});
test("code checks find frontmatter problems and flagged words without the model", () => {
  const checks = checksFor(true);
  const by = (t) => Object.fromEntries(codeVerdicts(checks, t).map((v) => [v.id, v.pass]));
  assert.deepEqual(by(SKILL), { "clear-concrete": true, "cons-firm": true, "tok-length": true, "desc-present": true, "desc-limits": true, "desc-voice": true, "fit-think": true, "fit-shouting": true });
  assert.equal(by(SKILL + "Think step by step before you answer.\n")["fit-think"], false);
  assert.equal(by("---\nname: a\ndescription: I help you write notes.\n---\n")["desc-voice"], false);
  assert.equal(by("---\nname: a\ndescription: Writes notes. Use when the user asks for notes.\n---\n")["desc-voice"], true);
  assert.equal(by("---\nname: a\ndescription: Lists US holidays, i.e. federal ones. Use when asked.\n---\n")["desc-voice"], true, "not i.e. or US");
  assert.equal(by("---\nname: a\ndescription: Writes notes for you.\n---\n")["desc-voice"], false);
  assert.equal(by("---\nname: a\ndescription: Interviews the user. Use when the user says \"interview me\" or 'ask me your questions'.\n---\n")["desc-voice"], true, "quoted user phrases are not the voice");
  assert.equal(by("---\nname: a\ndescription: \"I write notes for you.\"\n---\n")["desc-voice"], false, "a fully quoted value is still checked");
  assert.equal(by("# No frontmatter")["desc-present"], false);
  assert.equal(by("---\nname: Bad Name\ndescription: x\n---\n")["desc-limits"], false);
  assert.equal(by("---\nname: a\ndescription: >\n  folded\n  text\n---\n")["desc-present"], true);
  assert.equal(by("---\nname: a\ndescription: x\n---\n" + "line\n".repeat(600))["tok-length"], false);
  // One issue per flagged line, quoting it; words in code don't count.
  const v = codeVerdicts(checks, SKILL + "Format it appropriately.\nTry to be brief.\nYou MUST reply!!\nList them as needed.\n`etc.`\n```\nas needed\n```\n");
  const f = Object.fromEntries(v.map((x) => [x.id, x]));
  assert.deepEqual(f["clear-concrete"].issues.map((i) => i.quote), ["Format it appropriately.", "List them as needed."]);
  assert.equal(f["cons-firm"].issues[0].quote, "Try to be brief.");
  assert.match(f["fit-shouting"].issues[0].comment, /"MUST", "!!"/);
  assert.equal(by(SKILL + "Use `etc.` in code.\nReturn ONLY the SQL. NOT a list.\n")["clear-concrete"], true);
  assert.equal(by(SKILL + "Return ONLY the SQL. NOT a list. WARNING: slow.\n")["fit-shouting"], true, "acronym-like caps aren't shouting");
});
test("verdicts carry over where their evidence didn't change", () => {
  const before = "one\ntwo\nthree\nfour";
  const after = "one\nTWO\nthree\nfour";
  assert.deepEqual(changedLines(before, after), { old: new Set([1]), new: new Set([1]) });
  const fail = (...quotes) => ({ pass: false, issues: quotes.map((quote) => ({ quote, comment: "c" })) });
  const prev = {
    text: before,
    verdicts: [
      { id: "tok-filler", pass: true },
      { id: "cons-examples", pass: true },
      { id: "fit-positive", ...fail("two", "four") },
      { id: "clear-output", ...fail("four") },
      { id: "clear-order", ...fail("two") },
    ],
  };
  const fresh = [
    { id: "tok-filler", ...fail("four") }, // noise on unchanged text: still passes
    { id: "cons-examples", ...fail("TWO", "three") }, // new issue on the edited line counts, the other doesn't
    { id: "fit-positive", ...fail("one") }, // "two" was edited and is gone; "four" stays; it already failed, so "one" counts too
    { id: "clear-output", pass: true }, // noise: its line wasn't edited
    { id: "clear-order", pass: true }, // its line was edited: judged again
  ];
  const got = anchor(prev, after, fresh);
  assert.deepEqual(
    got.map((v) => [v.id, v.pass, (v.issues ?? []).map((i) => i.quote)]),
    [
      ["tok-filler", true, []],
      ["cons-examples", false, ["TWO"]],
      ["fit-positive", false, ["four", "one"]],
      ["clear-output", false, ["four"]],
      ["clear-order", true, []],
    ],
  );
  // Same text: the last verdicts, whatever the samples said.
  assert.deepEqual(anchor(prev, before, fresh), prev.verdicts);
  // A paragraph on one line: an old sentence that's still there is the same problem, not a new one.
  const para = "Be brief. Use JSON. Say hi.";
  const edited = "Be brief. Return one JSON object. Say hi.";
  const p2 = { text: para, verdicts: [{ id: "tok-filler", pass: false, issues: [{ quote: "Say hi.", comment: "c" }] }, { id: "fit-positive", pass: true }] };
  const f2 = [
    { id: "tok-filler", pass: false, issues: [{ quote: "Say hi.", comment: "c" }, { quote: "Be brief.", comment: "noise" }] },
    { id: "fit-positive", pass: false, issues: [{ quote: "Be brief.", comment: "noise on old text" }] },
  ];
  assert.deepEqual(
    anchor(p2, edited, f2).map((v) => [v.id, v.pass, (v.issues ?? []).map((i) => i.quote)]),
    [
      ["tok-filler", false, ["Say hi."]],
      ["fit-positive", true, []],
    ],
  );
  // An insertion next to a quote counts as editing it.
  assert.deepEqual([...changedLines("a\nb", "a\nnew\nb").old].sort(), [0, 1]);
});
test("a review votes, checks each rewrite and ties every comment to a failing check", async () => {
  const log = [];
  const ask = fake({ "clear-output": { quote: "Be nice.", rewrite: "Greet the user by name." } }, { log });
  const { review: r, calls } = await review({ skillFile: true, target: "T", text: SKILL, ask });
  assert.equal(calls, 17, "seven votes, three verifiers, then seven votes on the file with the fix in");
  assert.equal(r.comments.length, 1);
  assert.deepEqual(
    { check: r.comments[0].check, rewrite: r.comments[0].rewrite, severity: r.comments[0].severity },
    { check: "clear-output", rewrite: "Greet the user by name.", severity: "high" },
  );
  assert.equal(r.comments[0].unchecked, undefined);
  assert.equal(checkedFix(r.comments[0]), true);
  assert.ok(log.some((p) => /Edit 1, for clear-output/.test(p)));
  // A rewrite that fails its check isn't offered as checked: it's shown as not checked, with the reason.
  const bad = await review({ skillFile: true, target: "T", text: SKILL, ask: fake({ "clear-output": { quote: "Be nice.", rewrite: "x" } }, { verify: false }) });
  assert.equal(bad.review.comments[0].rewrite, "x");
  assert.equal(bad.review.comments[0].unchecked, "Checking didn't confirm it fixes this problem.");
  assert.equal(checkedFix(bad.review.comments[0]), false);
  assert.equal(bad.calls, 10);
});
test("a fix that fails another check once it's in is not offered", async () => {
  // The judge fails clear-output on "Be nice." and, once the fix is in, fit-positive on its new line.
  const ask = async (prompt, text) => {
    if (prompt.startsWith("These edits")) return JSON.stringify({ edits: [{ n: 1, fixes: true, breaks: [] }] });
    const checks = checksFor(true).filter((c) => !c.code);
    return JSON.stringify({
      checks: checks.map((c) =>
        c.id === "clear-output" && text.includes("Be nice.")
          ? { id: c.id, pass: false, quote: "Be nice.", comment: "x", rewrite: "Greet the user, client or customer." }
          : c.id === "fit-positive" && text.includes("Greet the user, client or customer.")
            ? { id: c.id, pass: false, quote: "Greet the user, client or customer.", comment: "three names" }
            : { id: c.id, pass: true },
      ),
    });
  };
  const { review: r, calls } = await review({ skillFile: true, target: "T", text: SKILL, ask });
  assert.equal(calls, 24, "seven votes, three verifiers, a lookahead, and the same fix alone");
  const c = r.comments.find((c) => c.check === "clear-output");
  assert.equal(c.rewrite, "Greet the user, client or customer.");
  assert.match(c.unchecked, /^(No set of fixes passed checking together\.|With all the fixes in)/);
  assert.equal(checkedFix(c), false);
});
test("places the vote missed are found by the lookahead and fixed in the same review", async () => {
  // The judge names one filler place at a time: "Say hello." first, then "Be nice." once it's gone.
  const ask = async (prompt, text) => {
    if (prompt.startsWith("These edits")) {
      const ns = [...prompt.matchAll(/Edit (\d+), for/g)].map((m) => Number(m[1]));
      return JSON.stringify({ edits: ns.map((n) => ({ n, fixes: true, breaks: [] })) });
    }
    const where = text.includes("Say hello.") ? { quote: "Say hello.", rewrite: "" } : text.includes("Be nice.") ? { quote: "Be nice.", rewrite: "" } : null;
    return JSON.stringify({ checks: checksFor(true).filter((c) => !c.code).map((c) => (c.id === "tok-filler" && where ? { id: c.id, pass: false, comment: "filler", ...where } : { id: c.id, pass: true })) });
  };
  const { review: r } = await review({ skillFile: true, target: "T", text: SKILL, ask });
  const filler = r.comments.filter((c) => c.check === "tok-filler");
  assert.deepEqual(filler.map((c) => [c.key, c.quote, c.rewrite]), [["tok-filler#0", "Say hello.", ""], ["tok-filler#1", "Be nice.", ""]]);
  assert.equal(r.ahead.find((v) => v.id === "tok-filler").pass, true, "with both fixes in, the check passes");
  let text = SKILL;
  for (const c of filler) text = applyComment(text, c);
  const prev = { text: SKILL, ...r, accepted: filler.map((c) => c.key) };
  const next = await review({ skillFile: true, target: "T", text, prev, ask, fixes: false });
  assert.equal(next.calls, 0);
  assert.equal(next.review.verdicts.find((v) => v.id === "tok-filler").pass, true);
  assert.ok(overall(next.review) > overall(r));
});
test("after accepting offered fixes, the next review knows the result without asking", async () => {
  const fails = { "clear-output": { quote: "Be nice.", rewrite: "Greet the user by name." }, "tok-filler": { quote: "Say hello.", rewrite: "" } };
  const first = await review({ skillFile: true, target: "T", text: SKILL, ask: fake(fails) });
  assert.equal(first.review.comments.filter(checkedFix).length, 2);
  assert.ok(first.review.ahead, "the lookahead's verdicts are kept");
  const c = first.review.comments.find((x) => x.check === "tok-filler");
  assert.equal(c.key, "tok-filler#0");
  const next = applyComment(SKILL, c);
  const log = [];
  const prev = { text: SKILL, ...first.review, accepted: ["tok-filler#0"] };
  const second = await review({ skillFile: true, target: "T", text: next, prev, ask: fake(fails, { log }) });
  assert.ok(overall(second.review) > overall(first.review));
  assert.equal(log.filter((p) => p.startsWith("Check the open file")).length, 7, "only the lookahead for the fix still open");
  // Both accepted: the lookahead's result, with nothing asked.
  const both = applyComment(next, first.review.comments.find((x) => x.check === "clear-output"));
  const none = async () => {
    throw Error("asked");
  };
  const third = await review({ skillFile: true, target: "T", text: both, prev: { ...prev, accepted: ["tok-filler#0", "clear-output#0"] }, ask: none });
  assert.equal(overall(third.review), 5);
  // Something else changed too: it's reviewed.
  await assert.rejects(review({ skillFile: true, target: "T", text: next + "More.\n", prev, ask: none }));
});
test("a review rejects when every request throws (Optimize's Stop relies on it)", async () => {
  // A fresh review of text with no last review: the judge's samples, retry included, all throw.
  class Stopped extends Error {}
  let calls = 0;
  const stopped = async () => {
    calls++;
    throw new Stopped();
  };
  await assert.rejects(review({ skillFile: true, target: "T", text: SKILL, ask: stopped }), Stopped);
  assert.ok(calls > 0);
});
test("a problem left unfixed is judged again when an accepted fix touched its text", () => {
  const v = (quote2) => [
    { id: "clear-output", pass: false, issues: [{ quote: "Say hello.\nBe nice.", rewrite: "Greet the user.", verified: true, comment: "x" }] },
    { id: "clear-order", pass: false, issues: [{ quote: quote2, comment: "y" }] },
  ];
  const text = "Greet the user.\nReturn JSON.\n";
  const base = { text: "Say hello.\nBe nice.\nReturn JSON.\n", rubric: RUBRIC, skill: false, accepted: ["clear-output#0"] };
  assert.equal(afterFixes({ ...base, verdicts: v("Be nice.") }, text), null, "its quote is gone");
  const kept = afterFixes({ ...base, verdicts: v("Return JSON.") }, text);
  assert.deepEqual(kept.map((x) => [x.id, x.pass]), [["clear-output", true], ["clear-order", false]]);
});
test("with samples that split, accepting the offered fixes never lowers the score", async () => {
  // A seeded random judge: filler at "Say hello." in 60% of samples and "Be nice." in 40%, and a
  // check that fails "Return JSON." in 30% of samples whatever the text (noise on unchanged lines).
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ask = async (prompt, text) => {
    if (prompt.startsWith("These edits")) {
      const ns = [...prompt.matchAll(/Edit (\d+), for/g)].map((m) => Number(m[1]));
      return JSON.stringify({ edits: ns.map((n) => ({ n, fixes: true, breaks: [] })) });
    }
    if (prompt.startsWith("The open file")) return JSON.stringify({ fixes: [] });
    const filler = text.includes("Say hello.") && rand() < 0.6 ? "Say hello." : text.includes("Be nice.") && rand() < 0.4 ? "Be nice." : null;
    return JSON.stringify({
      checks: checksFor(true)
        .filter((c) => !c.code)
        .map((c) =>
          c.id === "tok-filler" && filler
            ? { id: c.id, pass: false, quote: filler, comment: "filler", rewrite: "" }
            : c.id === "clear-order" && rand() < 0.3
              ? { id: c.id, pass: false, quote: "Return JSON.", comment: "noise" }
              : { id: c.id, pass: true },
        ),
    });
  };
  let tried = 0,
    rose = 0,
    split = 0;
  for (let run = 0; run < 25; run++) {
    seed = 1000 + run;
    const first = (await review({ skillFile: true, target: "T", text: SKILL, ask })).review;
    const fixes = first.comments.filter(checkedFix);
    if (first.verdicts.some((v) => v.votes && v.votes[0] > 0 && v.votes[0] < v.votes[1])) split++;
    if (!fixes.length) continue;
    tried++;
    let text = SKILL;
    for (const c of fixes) text = applyComment(text, c) ?? text;
    const derived = (await review({ skillFile: true, target: "T", text, ask, prev: { text: SKILL, ...first, accepted: fixes.map((c) => c.key) } })).review;
    const judged = (await review({ skillFile: true, target: "T", text, ask, prev: { text: SKILL, ...first } })).review;
    assert.ok(overall(derived) >= overall(first), `run ${run}: derived ${overall(derived)} < ${overall(first)}`);
    assert.ok(overall(judged) >= overall(first), `run ${run}: judged again ${overall(judged)} < ${overall(first)}`);
    // Rounded to 0.1, a small gain can show as the same score; the exact one must rise.
    const exact = (r) => r.scores.reduce((a, x) => a + x.exact, 0);
    if (exact(derived) > exact(first)) rose++;
  }
  assert.ok(tried >= 20 && rose >= 20 && split >= 20, `fixes offered in ${tried}, score rose in ${rose}, samples split in ${split}`);
});
test("a fix that leaves a sentence unfinished is caught in code", () => {
  const old = "Intro.\n\nWhen the server runs this (the parse offer), the reply fills in the form.\n\nNext.\n";
  assert.equal(unfinished(old, old.replace(" the reply fills in the form.", "")), true, "ends on a comma before a blank line");
  assert.equal(unfinished(old, old.replace("Intro.", "Read the posting and")), true, "ends on 'and'");
  assert.equal(unfinished(old, old.replace(" the reply fills in the form.", " fill in the form.")), false);
  assert.equal(unfinished("A list, wrapped\nover lines.\n", "A list, wrapped and\nover lines.\n"), false, "a wrapped line goes on");
  assert.equal(unfinished("x,\n", "x,\ny\n"), false, "an unchanged line doesn't count");
});
test("a check most samples pass loses credit to an edit when the others point at new text", () => {
  const before = "Do the steps.\nReturn JSON.\n";
  const after = "Do the steps,\nReturn JSON.\n";
  const prev = { text: before, verdicts: [{ id: "clear-output", pass: true, votes: [0, 7] }] };
  const fresh = [{ id: "clear-output", pass: true, votes: [3, 7], minority: { quote: "Do the steps,", comment: "cut" } }];
  const [v] = anchor(prev, after, fresh);
  assert.deepEqual(v.votes, [3, 7]);
  assert.ok(credit(v) < 1);
  // The same split pointing at old text costs nothing.
  const [w] = anchor(prev, after, [{ ...fresh[0], minority: { quote: "Return JSON.", comment: "noise" } }]);
  assert.equal(credit(w), 1);
});
test("each applied fix knows which lines it changed, deletions included", () => {
  const text = "a\nb\nc\nd\ne";
  const { text: t, applied, region } = applyAll(text, [
    { n: 1, quote: "b\n", rewrite: "" }, // deleted: the lines either side are its region
    { n: 2, quote: "d", rewrite: "D1\nD2" },
    { n: 3, quote: "nowhere", rewrite: "x" },
  ]);
  assert.equal(t, "a\nc\nD1\nD2\ne");
  assert.deepEqual(applied.map((e) => e.n), [1, 2]);
  assert.deepEqual([...region.get(1)].sort(), [0, 1]);
  assert.deepEqual([...region.get(2)].sort(), [2, 3]);
  // Two fixes for the same lines: only the first goes in, even though the title is still there once.
  const fm = "---\nname: a\ndescription: B.\n---\n# Title";
  const twice = applyAll("# Title\nBody", [
    { n: 1, quote: "# Title", rewrite: fm },
    { n: 2, quote: "# Title", rewrite: fm },
  ]);
  assert.equal(twice.text, fm + "\nBody");
  assert.deepEqual(twice.applied.map((e) => e.n), [1]);
});
test("verifiers vote, and parse repairs by problem number", () => {
  const edits = [{ n: 1 }, { n: 2 }];
  const reply = (e) => JSON.stringify({ edits: e });
  const out = parseVerify(
    [reply([{ n: 1, fixes: true, breaks: ["c"] }, { n: 2, fixes: true, breaks: [] }]), reply([{ n: 1, fixes: true, breaks: [] }, { n: 2, fixes: false }]), "garbage"],
    edits,
    ["c"],
  );
  // Two replies parsed: a break needs both, a fix needs both.
  assert.deepEqual(out.get(1), { fixes: true, breaks: [] });
  assert.deepEqual(out.get(2), { fixes: false, breaks: [] });
  assert.deepEqual(parseRepair('{"fixes":[{"n":3,"quote":"x","rewrite":"y"},{"n":9,"quote":"x","rewrite":"y"}]}', [3]), new Map([[3, { quote: "x", rewrite: "y" }]]));
});
test("a missing frontmatter is repaired and the repair is checked in code", async () => {
  const text = "# Demo\n\nSay hello.\n";
  const ask = async (prompt) => {
    if (prompt.startsWith("These edits")) return JSON.stringify({ edits: [...prompt.matchAll(/Edit (\d+)/g)].map((m) => ({ n: Number(m[1]), fixes: false, breaks: [] })) });
    if (prompt.startsWith("The open file")) {
      const n = Number(/(\d+)\. desc-present/.exec(prompt)[1]);
      return JSON.stringify({ fixes: [{ n, quote: "# Demo", rewrite: "---\nname: demo\ndescription: Says hello. Use when greeted.\n---\n\n# Demo" }] });
    }
    return pass(checksFor(true).filter((c) => !c.code));
  };
  const { review: r } = await review({ skillFile: true, target: "T", text, ask });
  const c = r.comments.find((x) => x.check === "desc-present");
  assert.equal(c.quote, "# Demo");
  assert.match(c.rewrite, /^---\nname: demo/);
  assert.equal(codeVerdicts(checksFor(true), applyComment(text, c)).every((v) => v.pass), true);
  // With no description, the description checks aren't left to the model.
  assert.deepEqual(
    r.verdicts.filter((v) => v.id === "desc-what" || v.id === "desc-when").map((v) => [v.id, v.pass]),
    [["desc-what", false], ["desc-when", false]],
  );
});
test("the same text reviewed again gets the same score without asking the model", async () => {
  const first = await review({ skillFile: true, target: "T", text: SKILL, ask: fake({ "tok-filler": { quote: "Say hello.", rewrite: "" } }) });
  const prev = { text: SKILL, ...first.review };
  const again = await review({ skillFile: true, target: "T", text: SKILL, prev, ask: fake({}) });
  assert.equal(again.calls, 0);
  assert.equal(overall(again.review), overall(first.review));
});
test("accepting a verified fix raises the score, and noise elsewhere can't lower it", async () => {
  const fails = { "clear-output": { quote: "Be nice.", rewrite: "Greet the user by name." } };
  const first = await review({ skillFile: true, target: "T", text: SKILL, ask: fake(fails) });
  const next = applyComment(SKILL, first.review.comments[0]);
  assert.equal(next, SKILL.replace("Be nice.", "Greet the user by name."));
  // The next review's samples wrongly fail a check on a line nobody touched.
  const noisy = fake({ "tok-repeat": { quote: "Return JSON.", rewrite: "" } });
  const second = await review({ skillFile: true, target: "T", text: next, prev: { text: SKILL, ...first.review }, ask: noisy });
  assert.ok(overall(second.review) > overall(first.review));
  assert.equal(overall(second.review), 5);
  // CRLF files keep their line ends.
  assert.equal(applyComment("a\r\nb\r\n", { quote: "a\nb", rewrite: "c\nd" }), "c\r\nd\r\n");
  assert.equal(applyComment("a", { quote: "", rewrite: "x" }), null);
});
test("a comment's status: the user's choice first, then whether its quote is there once", () => {
  const text = "# Title\n\nSay hello.\nSay hello.\nReturn JSON.\n";
  assert.equal(commentStatus(text, { quote: "Return JSON." }, "open"), "open");
  assert.equal(commentStatus(text, { quote: "Return YAML." }, "open"), "missing");
  assert.equal(commentStatus(text, { quote: "Say hello." }, "open"), "repeated");
  assert.equal(commentStatus(text, { quote: "" }), "general");
  for (const quote of ["Return JSON.", "Return YAML.", "Say hello."]) {
    assert.equal(commentStatus(text, { quote }, "accepted"), "accepted");
    assert.equal(commentStatus(text, { quote }, "rejected"), "rejected");
  }
  // CRLF files match LF quotes (models reply with LF), and a BOM doesn't get in the way.
  assert.equal(commentStatus("﻿One\r\nTwo\r\nThree\r\n", { quote: "One\nTwo" }), "open");
});
test("quotes are found in rendered text despite markdown and whitespace", () => {
  const rendered = "Intro\nTitle with bold and a link here\nNext";
  const quote = "## Title with **bold** and a [link](https://example.com) here";
  const at = findPlain(rendered, quote);
  assert.deepEqual(at, { from: 6, to: 6 + "Title with bold and a link here".length });
  assert.equal(rendered.slice(at.from, at.to), "Title with bold and a link here");
  // Whitespace and line breaks only need to agree loosely.
  const loose = findPlain("Read the file,\nthen   return JSON.", "Read the file, then return JSON.");
  assert.deepEqual(loose, { from: 0, to: 34 });
  assert.equal(findPlain("a b a b", "a b"), "repeated");
  assert.equal(findPlain("a b", "c"), "missing");
  // The map points back into the original string.
  const p = plainText("- **x**  `y`");
  assert.equal(p.text, "x y");
  assert.deepEqual(p.map, [4, 7, 10]);
  assert.deepEqual(findOnce("abcabc", "bc"), "repeated");
  assert.deepEqual(findOnce("abc", "bc"), { from: 1, to: 3 });
});
test("bubbles stack without overlapping, around the active one", () => {
  // Apart: they stay where they want to be.
  assert.deepEqual(stack([0, 100, 300], [50, 50, 50]), [0, 100, 300]);
  // Overlapping: pushed down with an 8px gap.
  assert.deepEqual(stack([0, 20, 40], [50, 50, 50]), [0, 58, 116]);
  // The active bubble keeps its place; those above move up and those below move down.
  assert.deepEqual(stack([0, 20, 40], [50, 50, 50], 1), [-38, 20, 78]);
  assert.deepEqual(stack([0, 20, 40], [50, 50, 50], 2), [-76, -18, 40]);
});
test("a fix dropped for leaving a sentence unfinished is kept, not checked, with the reason", async () => {
  const r = (await review({ skillFile: true, target: "T", text: SKILL, ask: fake({ "clear-output": { quote: "Return JSON.", rewrite: "Return JSON and" } }) })).review;
  const c = r.comments.find((x) => x.check === "clear-output");
  assert.deepEqual([c.quote, c.rewrite, c.unchecked], ["Return JSON.", "Return JSON and", WHY.unfinished]);
  // A rewrite whose quote can't be placed, with no repair that comes back, can't be applied: no fix at all.
  const none = (await review({ skillFile: true, target: "T", text: SKILL, ask: fake({ "tok-filler": { quote: "Say hello.", rewrite: "Say hello." } }) })).review;
  const f = none.comments.find((x) => x.check === "tok-filler");
  assert.deepEqual([f.rewrite, f.unchecked], [undefined, undefined]);
});
test("an edit skipped for overlapping an earlier fix is kept with the overlap reason", async () => {
  const fails = { "clear-output": { quote: "Say hello.\nBe nice.", rewrite: "Greet the user by name." }, "tok-filler": { quote: "Say hello.", rewrite: "" } };
  const r = (await review({ skillFile: true, target: "T", text: SKILL, ask: fake(fails) })).review;
  const out = r.comments.find((x) => x.check === "clear-output");
  const filler = r.comments.find((x) => x.check === "tok-filler");
  assert.equal(checkedFix(out), true);
  assert.deepEqual([filler.quote, filler.rewrite, filler.unchecked], ["Say hello.", "", WHY.overlap]);
});
test("unchecked fixes are never offered, and accepting one means the file is judged again", async () => {
  const fails = { "clear-output": { quote: "Be nice.", rewrite: "x" } };
  const first = (await review({ skillFile: true, target: "T", text: SKILL, ask: fake(fails, { verify: false }) })).review;
  assert.deepEqual(offered(first.verdicts), []);
  const c = first.comments[0];
  assert.equal(c.key, "clear-output#0");
  const text = applyComment(SKILL, c);
  const prev = { text: SKILL, ...first, accepted: [c.key] };
  assert.equal(afterFixes(prev, text), null);
  const next = await review({ skillFile: true, target: "T", text, prev, ask: fake(fails, { verify: false }), fixes: false });
  assert.ok(next.calls > 0);
});
test("drafts stay on a review of unchanged text and are dropped when the text changes", async () => {
  const fails = { "clear-output": { quote: "Be nice.", rewrite: "x" } };
  const first = (await review({ skillFile: true, target: "T", text: SKILL, ask: fake(fails, { verify: false }) })).review;
  const prev = { text: SKILL, ...first };
  const again = await review({ skillFile: true, target: "T", text: SKILL, prev, ask: fake({}) });
  assert.equal(again.calls, 0);
  assert.deepEqual(again.review.comments.map((c) => [c.rewrite, c.unchecked]), [["x", "Checking didn't confirm it fixes this problem."]]);
  // Changed text: the old draft isn't a candidate; the judge gives no rewrite now, so one is asked for.
  const log = [];
  const changed = await review({ skillFile: true, target: "T", text: SKILL + "More.\n", prev, ask: fake({ "clear-output": { quote: "Be nice." } }, { log }) });
  assert.ok(log.some((p) => p.startsWith("The open file")), "a repair request is sent");
  assert.ok(!log.some((p) => p.startsWith("These edits")), "the old draft isn't verified again");
  const c = changed.review.comments.find((x) => x.check === "clear-output");
  assert.deepEqual([c.rewrite, c.unchecked], [undefined, undefined]);
});
test("a failing verdict with no issues keeps a written fix on unchanged text only", async () => {
  const draft = { quote: "Be nice.", rewrite: "Greet the user.", why: WHY.written };
  const verdicts = checksFor(true).map((c) => (c.id === "clear-output" ? { id: c.id, pass: false, issues: [{ comment: "", draft }] } : { id: c.id, pass: true }));
  const prev = { text: SKILL, verdicts, rubric: RUBRIC, skill: true };
  const same = await review({ skillFile: true, target: "T", text: SKILL, prev, ask: fake({}) });
  assert.equal(same.calls, 0);
  const c = same.review.comments.find((x) => x.check === "clear-output");
  assert.deepEqual([c.quote, c.rewrite, c.unchecked], ["Be nice.", "Greet the user.", WHY.written]);
  const changed = await review({ skillFile: true, target: "T", text: SKILL + "More.\n", prev, ask: fake({ "clear-output": { quote: "Be nice." } }) });
  assert.ok(changed.review.comments.every((x) => x.unchecked === undefined && x.rewrite === undefined));
});
test("assemble shows a draft as an unchecked fix, and a verified fix ignores any draft", () => {
  const draft = { quote: "Be nice.\nReturn JSON.", rewrite: "r", why: "w" };
  const [a] = assemble([{ id: "clear-output", pass: false, issues: [{ quote: "Be nice.", comment: "c", draft }] }], true).comments;
  assert.deepEqual([a.quote, a.rewrite, a.unchecked, checkedFix(a)], ["Be nice.\nReturn JSON.", "r", "w", false]);
  const [b] = assemble([{ id: "clear-output", pass: false, issues: [{ quote: "Be nice.", comment: "c", rewrite: "v", verified: true, draft }] }], true).comments;
  assert.deepEqual([b.quote, b.rewrite, b.unchecked, checkedFix(b)], ["Be nice.", "v", undefined, true]);
});
test("writeFix sends one repair request and checks the reply in code", async () => {
  const verdicts = checksFor(true).map((c) => (c.id === "clear-output" ? { id: c.id, pass: false, issues: [{ quote: "Be nice.", comment: "bad" }] } : { id: c.id, pass: true }));
  const comment = { check: "clear-output", comment: "Say what to return.", quote: "Be nice." };
  const run = async (fixes, o = {}) => {
    const log = [];
    const ask = async (prompt) => {
      log.push(prompt);
      return JSON.stringify({ fixes });
    };
    const out = await writeFix({ skillFile: true, target: "T", text: SKILL, ask, verdicts, comment, ...o });
    return { out, log };
  };
  const ok = await run([{ n: 1, quote: "Be nice.", rewrite: "Return one JSON object." }]);
  assert.equal(ok.log.length, 1);
  assert.match(ok.log[0], /Say what to return\.\n   At: "Be nice\."/);
  assert.deepEqual(ok.out, { quote: "Be nice.", rewrite: "Return one JSON object.", why: WHY.written });
  assert.equal((await run([{ n: 1, quote: "Nowhere.", rewrite: "x" }])).out, null);
  assert.equal((await run([])).out, null);
  assert.equal((await run([{ n: 1, quote: "Be nice.", rewrite: "Be nice." }])).out, null);
  assert.equal((await run([{ n: 1, quote: "Return JSON.", rewrite: "Return JSON and" }])).out.why, WHY.unfinished);
  assert.equal((await run([{ n: 1, quote: "name: demo", rewrite: "" }])).out.why, WHY.code("desc-present"));
  const offline = async () => {
    throw Error("offline");
  };
  await assert.rejects(writeFix({ skillFile: true, target: "T", text: SKILL, verdicts, comment, ask: offline }), /offline/);
  await assert.rejects(writeFix({ skillFile: true, target: "T", text: SKILL, verdicts, comment, ask: async () => "nope" }));
  const general = await run([{ n: 1, quote: "Return JSON.", rewrite: "Return one JSON object." }], { comment: { ...comment, quote: "" } });
  assert.doesNotMatch(general.log[0], /At:/);
  assert.equal(general.out.quote, "Return JSON.");
});
