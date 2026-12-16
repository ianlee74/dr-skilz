import type { Profile } from "./profiles";
export type Turn = { role: "user" | "assistant"; content: string };
export type Context = {
  kind: "skill" | "prompt" | "folder";
  name: string;
  files: string[];
  rel: string;
  text: string;
  selection?: string;
};
export type Segment = { type: "text"; body: string } | { type: "code"; lang: string; file?: string; body: string };
export type Suggestion = { quote: string; kind: "reword" | "remove"; why: string; rewrite?: string };

const ROLE = `You are the assistant inside Dr Skilz, an editor for AI skills and prompts. You are an expert in writing skills (a folder with SKILL.md, YAML frontmatter with name and description, plus optional scripts/ and references/) and prompts that get the desired output consistently, with the fewest tokens.

The person you help may not be technical. Explain in plain words, briefly, and say why a change helps (consistency, fewer tokens, less confusion). Do as much of the work for them as you can.

When you propose text they can use, put it in a fenced code block. To replace a whole file, open the fence with \`\`\`file:<path> using the path shown in the context, and include the complete new file. Use an ordinary fence for a snippet to insert.`;

export function systemPrompt(target?: Profile) {
  if (!target) return ROLE;
  return `${ROLE}

The skill will run on ${target.name}. Advice for writing for it:

${target.guide.trim()}`;
}
/** The working state the assistant sees with each question. */
export function contextBlock(c: Context, limit = 60_000) {
  const text = c.text.length > limit ? c.text.slice(0, limit) + "\n[file truncated]" : c.text;
  return [
    `<${c.kind} name="${c.name}">`,
    c.files.length ? `Files:\n${c.files.map((f) => "- " + f).join("\n")}` : "",
    `Open file: ${c.rel}`,
    "```",
    text,
    "```",
    c.selection ? `Selected text:\n"""\n${c.selection}\n"""` : "",
    `</${c.kind}>`,
  ]
    .filter(Boolean)
    .join("\n");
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
