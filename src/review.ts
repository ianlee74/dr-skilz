export type Score = { area: string; score: number; note: string };
export type Comment = { quote: string; severity: "high" | "medium" | "low"; comment: string; rewrite?: string };
export type Review = { summary: string; scores: Score[]; comments: Comment[]; rewrite?: string };
export function reviewPrompt(kind: "skill" | "prompt" | "folder", target: string) {
  const areas = ["Clarity", "Consistency", "Token efficiency", `Fit for ${target}`];
  if (kind === "skill") areas.splice(3, 0, "Description (when to use it)");
  return `Review the open file as an expert in writing ${kind === "prompt" ? "prompts" : "AI skills"} for ${target}. The goal is output that is right every run, with the fewest tokens.

Reply with only a JSON object, no prose:
{"summary": two plain sentences on the overall state,
 "scores": [{"area": one of ${JSON.stringify(areas)}, "score": 1 to 5, "note": one sentence}] with one entry per area,
 "comments": [{"quote": exact text copied from the file, unique in it, "severity": "high" | "medium" | "low", "comment": what is wrong and why, in plain words, "rewrite": replacement text, if you have one}],
 "rewrite": the complete improved file, only if the problems are structural or there are more than five comments; otherwise leave it out}
Put the most important comments first. At most 12.`;
}
const clamp = (n: unknown) => Math.max(1, Math.min(5, Math.round(Number(n)) || 1));
export function parseReview(reply: string): Review {
  const start = reply.indexOf("{"),
    end = reply.lastIndexOf("}");
  if (start < 0 || end < start) throw Error("The review didn't come back in the expected format. Try again.");
  const j = JSON.parse(reply.slice(start, end + 1));
  const sev = (s: unknown): Comment["severity"] => (s === "high" || s === "low" ? s : "medium");
  return {
    summary: typeof j.summary === "string" ? j.summary : "",
    scores: (Array.isArray(j.scores) ? j.scores : [])
      .filter((x: any) => x && typeof x.area === "string")
      .map((x: any) => ({ area: x.area, score: clamp(x.score), note: String(x.note ?? "") })),
    comments: (Array.isArray(j.comments) ? j.comments : [])
      .filter((x: any) => x && typeof x.quote === "string" && typeof x.comment === "string")
      .map((x: any) => ({
        quote: x.quote,
        severity: sev(x.severity),
        comment: x.comment,
        rewrite: typeof x.rewrite === "string" ? x.rewrite : undefined,
      })),
    rewrite: typeof j.rewrite === "string" && j.rewrite.trim() ? j.rewrite : undefined,
  };
}
export function overall(r: Review) {
  if (!r.scores.length) return null;
  return Math.round((r.scores.reduce((a, s) => a + s.score, 0) / r.scores.length) * 10) / 10;
}
