import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isFolderSuite,
  suiteRel,
  splitFront,
  literalPattern,
  fromLiteral,
  parseFolder,
  convertYaml,
  folderAppendCase,
  folderReplaceCase,
  folderRemoveCase,
  folderRemoveTrigger,
  folderSetConfigs,
  folderSetBaseline,
  folderMergeDraft,
  folderTemplate,
  explainFolderFile,
  drskilzOnly,
  caseDirOf,
  slug,
  SIDE,
} from "../src/folder.ts";
import { gradeGraders, llmCriteria, countsIn, runResult, caseContext } from "../src/evals.ts";

/** Applies changes to a files map the way the app writes them. */
const apply = (files, changes) => {
  const out = { ...files };
  for (const [k, v] of Object.entries(changes))
    if (v === null) delete out[k];
    else out[k] = v;
  return out;
};
const OLD = `runs: 2
configs:
  - model: claude-haiku-5-5
cases:
  - name: Typical page
    input: |
      Fill in page 1.
    expect:
      includes: [Sam Rivera, "555-0142"]
      excludes: [sorry]
      rubric: Matches every field.
    mocks:
      - tool: web_fetch
        result: ok
  - name: Exact (a.b)
    input: hi
    expect:
      equals: "Total: $5.00"
triggers:
  - prompt: Fill out this job application
    should: use
  - prompt: Write a cover letter
    should: skip
`;

test("detects case folder suites and the files they're read from", () => {
  assert.equal(isFolderSuite(["SKILL.md", "evals/cases.yaml"]), false);
  assert.equal(isFolderSuite(["evals/a/prompt.md"]), true);
  assert.equal(isFolderSuite(["evals/drskilz.yaml"]), true);
  assert.equal(isFolderSuite(["evals/files/x/prompt.md"]), false);
  assert.equal(suiteRel("evals/a/graders/x.md"), true);
  assert.equal(suiteRel("evals/files/answers.md"), false);
  assert.equal(suiteRel("evals/results/2026/report.html"), false);
  assert.equal(suiteRel("evals/cases.yaml"), false);
});

test("frontmatter and literal patterns round-trip", () => {
  assert.deepEqual(splitFront("---\nruns: 3\n---\n\nHello\nthere\n"), { data: { runs: 3 }, body: "Hello\nthere" });
  assert.deepEqual(splitFront("No front"), { data: {}, body: "No front" });
  assert.equal(literalPattern("Total:  $5.00 (net)"), "Total:\\s+\\$5\\.00\\s+\\(net\\)");
  assert.equal(fromLiteral(literalPattern("Total:  $5.00 (net)")), "Total: $5.00 (net)");
  assert.equal(fromLiteral("hel+o"), null);
  assert.equal(new RegExp(literalPattern("Sam Rivera"), "i").test("sam\n rivera"), true);
});

test("converting cases.yaml keeps every case, check, mock, trigger and setup", () => {
  const ch = convertYaml(OLD, "job-application-filler");
  assert.equal(ch["evals/cases.yaml"], null);
  const files = apply({ "evals/cases.yaml": OLD }, ch);
  assert.ok(files["evals/typical-page/prompt.md"].includes("Fill in page 1."));
  assert.match(files["evals/typical-page/prompt.md"], /name: Typical page/);
  assert.ok(files["evals/typical-page/graders/rubric.md"].startsWith("---\ntype: llm\n---\n\nMatches every field."));
  assert.match(files["evals/trigger-write-a-cover-letter/graders/skill-not-used.md"], /max: 0/);
  const s = parseFolder(files);
  assert.equal(s.format, "folder");
  assert.equal(s.runs, 2);
  assert.deepEqual(s.configs, [{ model: "claude-haiku-5-5", effort: undefined }]);
  assert.equal(s.baseline, true);
  const c = s.cases.find((x) => x.name === "Typical page");
  assert.deepEqual(c.expect, { includes: ["Sam Rivera", "555-0142"], excludes: ["sorry"], rubric: "Matches every field." });
  assert.deepEqual(c.mocks, [{ tool: "web_fetch", result: "ok" }]);
  assert.deepEqual(c.graders, []);
  assert.equal(s.cases.find((x) => x.name === "Exact (a.b)").expect.equals, "Total: $5.00");
  assert.deepEqual(
    s.triggers.map((t) => [t.prompt, t.should]),
    [
      ["Fill out this job application", "use"],
      ["Write a cover letter", "skip"],
    ],
  );
  assert.equal(s.problems, undefined);
});

test("the official layout reads: extra graders, case.yaml prompts and problems", () => {
  const files = {
    "evals/a/prompt.md": "---\nruns: 5\nmax_turns: 4\n---\nDo it",
    "evals/a/graders/order.md": "---\ntype: tool_order\nbefore: Read\nafter: Bash\n---\n",
    "evals/a/graders/judge.md": "---\ntype: llm\nweight: 2\n---\nBe kind.",
    "evals/a/drskilz.yaml": "files:\n  references/answers.md: files/sam.md\n  notes.txt: { content: hi }\nskills: [../other]\n",
    "evals/b/case.yaml": 'schema_version: "1.1"\nname: from yaml\nexecution:\n  prompt: Hello\n',
    "evals/bad/prompt.md": "---\nfiles: {}\n---\nx",
  };
  const s = parseFolder(files);
  const a = s.cases.find((c) => c.dir === "a");
  assert.equal(a.runs, 5);
  assert.deepEqual(
    a.graders.map((g) => g.type),
    ["llm", "tool_order"],
  );
  assert.deepEqual(a.files, { "references/answers.md": { from: "files/sam.md" }, "notes.txt": { content: "hi" } });
  assert.deepEqual(a.skills, ["../other"]);
  assert.deepEqual(drskilzOnly(a, s), ["files", "skills"]);
  assert.equal(s.cases.find((c) => c.dir === "b").input, "Hello");
  assert.equal(s.cases.find((c) => c.dir === "b").name, "from yaml");
  assert.equal(
    s.cases.some((c) => c.dir === "bad"),
    false,
  );
  assert.match(s.problems[0], /evals\/bad\/prompt\.md: “files” isn't a prompt\.md key/);
  const up = parseFolder({ "evals/x/prompt.md": "x", "evals/x/drskilz.yaml": "files:\n  ../up.md: a\n" });
  assert.equal(up.cases.length, 0);
  assert.match(up.problems[0], /isn't a path inside the skill folder/);
  assert.equal(caseDirOf("evals/a/graders/order.md", files), "a");
  assert.equal(caseDirOf(SIDE, files), "");
});

test("edits write and remove case folders, keeping hand-written graders and settings", () => {
  let files = apply({}, convertYaml(OLD, "s"));
  files = apply(files, folderAppendCase(files, { name: "Typical page", input: "Again", expect: { includes: ["x"] } }));
  assert.ok(files["evals/typical-page-2/prompt.md"]);
  files["evals/typical-page/graders/custom.md"] = "---\ntype: regex\npattern: a+b\n---\n";
  files["evals/typical-page/drskilz.yaml"] = "mocks:\n  - tool: web_fetch\n    result: ok\nskills: [../dep]\n";
  const ch = folderReplaceCase(files, "Typical page", {
    name: "Renamed",
    input: "New input",
    expect: { includes: ["only this"] },
    files: { "references/a.md": { from: "files/a.md" } },
  });
  assert.equal(ch["evals/typical-page/graders/rubric.md"], null);
  assert.equal(ch["evals/typical-page/graders/includes-2.md"], null);
  assert.equal("evals/typical-page/graders/custom.md" in ch, false);
  files = apply(files, ch);
  const s = parseFolder(files);
  const c = s.cases.find((x) => x.name === "Renamed");
  assert.equal(c.dir, "typical-page");
  assert.equal(c.input, "New input");
  assert.deepEqual(c.expect.includes, ["only this"]);
  assert.equal(c.graders.length, 1);
  assert.deepEqual(c.skills, ["../dep"]);
  assert.deepEqual(c.files, { "references/a.md": { from: "files/a.md" } });
  assert.equal(c.mocks.length, 1);
  files = apply(files, folderRemoveCase(files, "Renamed"));
  assert.equal(
    Object.keys(files).some((r) => r.startsWith("evals/typical-page/")),
    false,
  );
  files = apply(files, folderRemoveTrigger(files, "Write a cover letter"));
  assert.deepEqual(
    parseFolder(files).triggers.map((t) => t.should),
    ["use"],
  );
  files = apply(files, folderSetConfigs(files, [{ model: "claude-sonnet-5-5", effort: "medium" }], 4));
  assert.equal(parseFolder(files).runs, 4);
  files = apply(files, folderSetBaseline(files, false));
  assert.equal(parseFolder(files).baseline, false);
  assert.match(files[SIDE], /^# Dr Skilz settings/);
});

test("drafts replace cases and triggers, keeping same-named folders", () => {
  let files = apply({}, convertYaml(OLD, "s"));
  files["evals/typical-page/drskilz.yaml"] = "skills: [../dep]\n";
  const ch = folderMergeDraft(
    files,
    "cases:\n  - name: Typical page\n    input: v2\n    expect: { rubric: r }\n  - name: New one\n    input: n\n    expect: { includes: [y] }\ntriggers:\n  - prompt: p\n    should: use\n",
  );
  files = apply(files, ch);
  const s = parseFolder(files);
  assert.deepEqual(s.cases.map((c) => c.name).sort(), ["New one", "Typical page"]);
  assert.deepEqual(s.cases.find((c) => c.name === "Typical page").skills, ["../dep"]);
  assert.deepEqual(
    s.triggers.map((t) => t.prompt),
    ["p"],
  );
  const t = parseFolder(apply({}, folderTemplate("my-skill")));
  assert.equal(t.cases.length, 1);
  assert.equal(t.triggers.length, 2);
});

test("notes explain each case file and the settings file", () => {
  const files = apply({}, convertYaml(OLD, "s"));
  files["evals/typical-page/drskilz.yaml"] += "files:\n  references/a.md: files/a.md\n";
  const ex = explainFolderFile("evals/typical-page/prompt.md", files);
  assert.equal(ex.notes.length, 1);
  assert.match(ex.notes[0].text, /Sends “Fill in page 1\.”/);
  assert.match(ex.notes[0].text, /Fixture files: references\/a\.md/);
  assert.ok(ex.notes[0].warnings.some((w) => /only Dr Skilz runs/.test(w)));
  assert.ok(ex.head.some((h) => /without the skill/.test(h)));
  assert.match(explainFolderFile(SIDE, files).notes[0].text, /Only Dr Skilz reads this file/);
  assert.match(explainFolderFile("evals/trigger-write-a-cover-letter/prompt.md", files).notes[0].title, /skip/);
  assert.equal(slug("Exact (a.b)!"), "exact-a-b");
});

test("graders beyond the plain checks grade, skip and follow arms", () => {
  const g = (file, type, options = {}, arm) => ({ file, type, options, body: "", ...(arm ? { arm } : {}) });
  const tools = [
    { name: "read_file", input: { path: "references/a.md" }, output: "x", mocked: false },
    { name: "run_script", input: { path: "s.py" }, output: "", mocked: true },
  ];
  const graders = [
    g("re.md", "regex", { pattern: "hel+o", flags: "i" }),
    g("none.md", "regex", { pattern: "sorry", match: "not_contains" }),
    g("count.md", "regex", { pattern: "o", match: "count:2" }),
    g("read.md", "tool_used", { tool: "Read", input_match: "references" }),
    g("order.md", "tool_order", { before: "Read", after: "Bash" }),
    g("skill.md", "tool_used", { tool: "Skill", input_match: '"skill"\\s*:\\s*"(?:[\\w-]+:)?demo"' }),
    g("never.md", "tool_used", { tool: "Skill", max: 0, min: 0 }, "both"),
    g("exists.md", "file_exists", { path: "out.txt" }),
    g("trace.md", "regex", { pattern: "s\\.py", target: "trace" }, "with-only"),
  ];
  const w = gradeGraders("HELLO world, no", graders, { tools, skill: "demo" });
  assert.deepEqual(
    w.map((c) => [c.ok, !!c.skipped]),
    [
      [true, false],
      [true, false],
      [true, false],
      [true, false],
      [true, false],
      [true, false],
      [false, false],
      [true, true],
      [true, false],
    ],
  );
  const wo = gradeGraders("HELLO world, no", graders, { tools: [], skill: "demo", arm: "without" });
  assert.equal(wo.length, 7);
  assert.equal(wo.find((c) => /never uses Skill/.test(c.label)).ok, true);
  assert.equal(countsIn(graders[5], "without"), false);
  assert.equal(
    runResult(
      "",
      w.filter((c) => c.skipped),
      0,
      { input: 0, output: 0 },
    ).ok,
    true,
  );
  assert.deepEqual(llmCriteria([{ file: "j.md", type: "llm", options: {}, body: "Be kind." }]), [{ name: "j", criteria: "Be kind." }]);
  // Claude Code runs report its own tool names; both spellings match.
  const cli = [{ name: "Read", input: { path: "references/a.md" }, output: "", mocked: false }];
  assert.equal(gradeGraders("", [g("r.md", "tool_used", { tool: "Read" })], { tools: cli })[0].ok, true);
  assert.equal(gradeGraders("", [g("r.md", "tool_used", { tool: "read_file" })], { tools: cli })[0].ok, true);
  assert.match(caseContext({ files: { "references/a.md": { from: "files/a.md" } }, skills: ["../dep"], graders: [g("o.md", "tool_order", { before: "Read", after: "Bash" })] }), /references\/a\.md <- evals\/files\/a\.md[\s\S]*\.\.\/dep[\s\S]*o\.md \(tool_order/);
  assert.equal(caseContext({}), "");
  assert.deepEqual(llmCriteria([{ file: "j.md", type: "llm", options: {}, body: "x", arm: "with-only" }], "without"), []);
});
