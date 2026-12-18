import type { Profile } from "./profiles";
export type Turn = { role: "user" | "assistant"; content: string };
export type Context = {
  kind?: "skill" | "prompt" | "folder";
  name?: string;
  files?: string[];
  /** The open file, when there is one. */
  rel?: string;
  /** The open file's text, only when it is sent. */
  text?: string;
  selection?: string;
  /** The page on screen ("Review", "Tests", "Settings"...); absent on Edit. */
  page?: string;
  /** The visible text of that page. */
  screen?: string;
};
export type Segment = { type: "text"; body: string } | { type: "code"; lang: string; file?: string; body: string };
export type Suggestion = { quote: string; kind: "reword" | "remove"; why: string; rewrite?: string };

const ROLE = `You are the assistant inside Dr Skilz, an editor for AI skills and prompts. You are an expert in writing skills (a folder with SKILL.md, YAML frontmatter with name and description, plus optional scripts/ and references/) and prompts that get the desired output consistently, with the fewest tokens.

The person you help may not be technical. Explain in plain words, briefly, and say why a change helps (consistency, fewer tokens, less confusion). Do as much of the work for them as you can.

When you propose text they can use, put it in a fenced code block. To replace a whole file, open the fence with \`\`\`file:<path> using the path shown in the context, and include the complete new file. Use an ordinary fence for a snippet to insert.

You also know the test formats. A skill's tests are case folders, the layout the official claude plugin eval runner reads: evals/<case>/prompt.md (frontmatter such as runs; the body is the request) and evals/<case>/graders/*.md (type regex, llm, tool_used, tool_order and others; a plain "must include" is a case-insensitive regex, a rubric an llm grader). evals/drskilz.yaml and evals/<case>/drskilz.yaml hold what only Dr Skilz runs: setups, files: (fixture files written over the skill's own, so a test brings its own data instead of relying on reference files that change), skills: (other skills a skill relies on, copied in as skills/<name>/; replace skills/<name>/SKILL.md with a fixture to stub one), tools, mocks and baseline (each case also runs without the skill to show what it adds). Never put Dr Skilz keys in prompt.md: the official runner rejects unknown keys. Older skills may still use evals/cases.yaml; prompts use <prompt>.evals.yaml. Each case has an input and expect checks: equals (the whole answer), includes and excludes (substrings), all ignoring case and extra spaces, and a rubric that a judge model grades pass or fail. Each case runs "runs" times per config. Mocks give fixed tool results: case mocks are checked before suite mocks, the first match wins, and match is a subset of the tool's input. Triggers check that the description makes a model use the skill (should: use) or skip it (should: skip). Advise realistic inputs a user would send; includes only for text a correct answer must contain word for word; a rubric over equals unless there is exactly one right answer; tricky and edge inputs, not just typical ones; and a balance of use and skip triggers, with skip prompts close to the skill's topic. When explaining a case, say what it sends, how it is graded and how to make it stronger.

The context may include the page the person is looking at ("On screen"). Answer questions about that page from its text. If no file is open, don't propose file replacements.`;

export function systemPrompt(target?: Profile) {
  if (!target) return ROLE;
  return `${ROLE}

The skill will run on ${target.name}. Advice for writing for it:

${target.guide.trim()}`;
}
/** The working state the assistant sees with each question. */
export function contextBlock(c: Context, limit = 60_000, screenLimit = 20_000) {
  const workspace = !!c.kind && c.name !== undefined;
  const tag = workspace ? c.kind! : "app";
  const out: string[] = [workspace ? `<${tag} name="${c.name}">` : `<${tag}>`];
  if (!workspace) out.push("No skill or prompt is open.");
  if (c.files?.length) out.push(`Files:\n${c.files.map((f) => "- " + f).join("\n")}`);
  if (c.rel) out.push(`Open file: ${c.rel}`);
  if (c.rel && c.text !== undefined) {
    const text = c.text.length > limit ? c.text.slice(0, limit) + "\n[file truncated]" : c.text;
    out.push("```", text, "```");
  }
  if (c.selection) out.push(`Selected text:\n"""\n${c.selection}\n"""`);
  if (c.page) {
    const s = c.screen ?? "";
    const screen = s.length > screenLimit ? s.slice(0, screenLimit) + "\n[screen truncated]" : s;
    out.push(`On screen: ${c.page}`, '"""', screen, '"""');
  }
  out.push(`</${tag}>`);
  return out.filter(Boolean).join("\n");
}
/** Builds the messages for a request: history plus the latest question with fresh context. */
export function messagesFor(history: Turn[], question: string, c: Context): Turn[] {
  return [...history, { role: "user", content: contextBlock(c) + "\n\n" + question }];
}
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  const re = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g;
  let last = 0,
    m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: "text", body: text.slice(last, m.index) });
    const info = m[1].trim();
    const file = /^file:(.+)$/.exec(info)?.[1]?.trim();
    out.push({ type: "code", lang: file ? "" : info, file, body: m[2].replace(/\n$/, "") });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ type: "text", body: text.slice(last) });
  return out.filter((s) => s.type === "code" || s.body.trim());
}
export const SUGGEST = `Review the open file for wording that hurts consistency or wastes tokens: vague, repeated, contradictory or unnecessary text. Reply with only a JSON array, no prose. Each item: {"quote": exact text copied from the file (one sentence or short paragraph, unique in the file), "kind": "reword" or "remove", "why": one or two plain sentences, "rewrite": the replacement text when kind is "reword"}. At most 8 items, most important first. Reply [] if nothing needs changing.`;
export function parseSuggestions(reply: string): Suggestion[] {
  const start = reply.indexOf("["),
    end = reply.lastIndexOf("]");
  if (start < 0 || end < start) throw Error("The assistant didn't return suggestions in the expected format.");
  const list = JSON.parse(reply.slice(start, end + 1));
  if (!Array.isArray(list)) throw Error("The assistant didn't return a list.");
  return list
    .filter((x) => x && typeof x.quote === "string" && x.quote.trim() && typeof x.why === "string")
    .map((x): Suggestion => ({
      quote: x.quote,
      kind: x.kind === "remove" ? "remove" : "reword",
      why: x.why,
      rewrite: typeof x.rewrite === "string" ? x.rewrite : undefined,
    }))
    .filter((x) => x.kind === "remove" || x.rewrite !== undefined);
}
/** Applies a suggestion to the text, or returns null when the quote isn't found exactly once. */
export function applySuggestion(text: string, s: Suggestion): string | null {
  const at = text.indexOf(s.quote);
  if (at < 0 || text.indexOf(s.quote, at + 1) >= 0) return null;
  let before = text.slice(0, at),
    after = text.slice(at + s.quote.length);
  if (s.kind === "remove") {
    // Don't leave a double space or an empty line behind.
    if (/ $/.test(before) && /^[ \n]/.test(after)) before = before.slice(0, -1);
    else if (/(^|\n)$/.test(before) && after.startsWith("\n")) after = after.slice(1);
    return before + after;
  }
  return before + (s.rewrite ?? "") + after;
}
