import type { Profile } from "./profiles";
import { cost } from "./profiles.ts";
/** Rough token count for English prose and Markdown (about 3.6 characters per token). */
export function estimate(text: string) {
  if (!text) return 0;
  return Math.ceil(text.length / 3.6);
}
export function splitFrontmatter(text: string) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  return m ? { front: m[1], body: text.slice(m[0].length) } : { front: "", body: text };
}
/** Token count of each top-level section, biggest first. */
export function sections(text: string): { heading: string; tokens: number }[] {
  const { body } = splitFrontmatter(text);
  const out: { heading: string; tokens: number }[] = [];
  let heading = "(before the first heading)",
    buf: string[] = [],
    fence = false;
  const flush = () => {
    const t = buf.join("\n");
    if (t.trim()) out.push({ heading, tokens: estimate(t) });
    buf = [];
  };
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && /^(#{1,3})\s+(.*)/.exec(line);
    if (h) {
      flush();
      heading = h[2].trim();
    }
    buf.push(line);
  }
  flush();
  return out.sort((a, b) => b.tokens - a.tokens);
}
export type Part = { label: string; when: string; tokens: number; exact?: boolean };
/**
 * What a skill puts in the model's context: the name and description are
 * always there, SKILL.md is loaded when the skill is used, and other files
 * only when the model opens them.
 */
export function skillParts(files: Record<string, string>): Part[] {
  const skill = files["SKILL.md"] ?? "";
  const { front, body } = splitFrontmatter(skill);
  const parts: Part[] = [
    { label: "Name and description", when: "Always, so the model can decide to use the skill", tokens: estimate(front) },
    { label: "SKILL.md instructions", when: "Each time the skill is used", tokens: estimate(body) },
  ];
  for (const [rel, text] of Object.entries(files).sort()) {
    if (rel === "SKILL.md" || rel.startsWith("evals/")) continue;
    parts.push({ label: rel, when: "Only if the model opens it", tokens: estimate(text) });
  }
  return parts;
}
export type RunEstimate = { profile: Profile; input: number; output: number; cost: number | null; contextShare: number | null };
export function perRun(profiles: Profile[], promptTokens: number, inputTokens: number, outputTokens: number): RunEstimate[] {
  return profiles.map((p) => {
    const input = promptTokens + inputTokens;
    return {
      profile: p,
      input,
      output: outputTokens,
      cost: cost(p, { input, output: outputTokens }),
      contextShare: p.contextWindow ? input / p.contextWindow : null,
    };
  });
}
