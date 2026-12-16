export type Question = { q: string; options: string[] };
export type Built = { name: string; files: Record<string, string> };
export function questionsPrompt(kind: "skill" | "prompt", description: string) {
  return `Someone wants to build an AI ${kind}. In their words:
"""
${description}
"""
Before writing it, ask what you need to know to make it give the right output every time: the inputs it gets, the exact output, edge cases, tone. Ask only what matters and what you can't sensibly assume.

Reply with only JSON: {"questions": [{"q": a short plain question, "options": up to 4 likely answers, or []}]} with 2 to 4 questions.`;
}
export function parseQuestions(reply: string): Question[] {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) throw Error("The assistant didn't send questions in the expected format.");
  const j = JSON.parse(m[0]);
  return (Array.isArray(j.questions) ? j.questions : [])
    .filter((x: any) => x && typeof x.q === "string" && x.q.trim())
    .slice(0, 4)
    .map((x: any) => ({ q: x.q, options: Array.isArray(x.options) ? x.options.filter((o: unknown) => typeof o === "string").slice(0, 4) : [] }));
}
export function buildPrompt(kind: "skill" | "prompt", description: string, answers: { q: string; a: string }[], target: string) {
  const qa = answers.filter((x) => x.a.trim()).map((x) => `Q: ${x.q}\nA: ${x.a}`).join("\n\n");
  const files =
    kind === "skill"
      ? `"SKILL.md": the skill, starting with YAML frontmatter containing name (the same kebab-case name) and description (what it does and exactly when to use it, so a model picks it at the right times), then concise instructions;
  "evals/cases.yaml": tests in this shape:
cases:
  - name: ...
    input: a realistic request
    expect:
      includes: [strings a correct answer must contain, only when certain]
      rubric: what a good answer does
triggers:
  - prompt: a request that should use the skill
    should: use
  - prompt: a related request that should not
    should: skip
  with 3 to 5 cases and 4 triggers. Add other files (references/..., scripts/...) only if they're clearly needed.`
      : `"prompt.md": the prompt itself;
  "tests.yaml": 3 to 5 tests in the shape {cases: [{name, input, expect: {includes: [...], rubric: ...}}]}.`;
  return `Build the ${kind} described below for ${target}. Make it short and specific: every sentence should help the model get the right output; nothing repeated, nothing vague.

What they want:
"""
${description}
"""
${qa ? "\nTheir answers to your questions:\n" + qa + "\n" : ""}
Reply with only JSON: {"name": a short kebab-case name, "files": {${files}}}`;
}
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
export function parseBuilt(reply: string, kind: "skill" | "prompt"): Built {
  const start = reply.indexOf("{"),
    end = reply.lastIndexOf("}");
  if (start < 0 || end < start) throw Error("The assistant didn't send the files in the expected format. Try again.");
  const j = JSON.parse(reply.slice(start, end + 1));
  const name = String(j.name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (!NAME.test(name)) throw Error("The assistant didn't suggest a usable name.");
  const files: Record<string, string> = {};
  for (const [rel, text] of Object.entries(j.files ?? {})) {
    if (typeof text !== "string") continue;
    const clean = rel.replace(/\\/g, "/");
    if (clean.startsWith("/") || clean.split("/").some((p) => p === ".." || p === "." || !p)) continue;
    files[clean] = text.endsWith("\n") ? text : text + "\n";
  }
  if (kind === "skill" && !files["SKILL.md"]) throw Error("The assistant's draft had no SKILL.md.");
  if (kind === "prompt" && !files["prompt.md"]) throw Error("The assistant's draft had no prompt.");
  return { name, files };
}
