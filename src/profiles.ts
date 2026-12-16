export type Pricing = {
  /** US dollars per million tokens; null when not yet verified. */
  input: number | null;
  output: number | null;
  cacheRead?: number | null;
  verified: string | null;
  note?: string;
};
export type Profile = {
  id: string;
  name: string;
  family: string;
  provider: "anthropic" | "openai" | "ollama" | "claude-code" | "codex";
  contextWindow: number | null;
  maxOutput: number | null;
  effort: string[];
  defaultEffort: string | null;
  tokenizer: string;
  thinking: string;
  pricing: Pricing;
  source: string;
  updated: string;
  /** Prompting guidance in Markdown. */
  guide: string;
  /** false for a model a provider lists that has no profile file. Missing means true. */
  profiled?: boolean;
  /** Where `pricing` came from. */
  priceFrom?: "profile" | "vendor" | "earlier" | "built-in" | "local";
  /** Live sources that offer this model now, e.g. ["openai", "codex"]. Empty or missing: profile only. */
  offeredBy?: Profile["provider"][];
};
/** A per-million-token price as text: whole dollars without decimals, smaller ones as needed. */
const perM = (n: number) => "$" + (Number.isInteger(n) ? String(n) : n >= 0.01 ? n.toFixed(2) : n.toFixed(4));
/** The price line for a model in Settings. */
export function priceLabel(p: Pick<Profile, "pricing" | "priceFrom">) {
  const pr = p.pricing;
  // Only local models have no per-token price (an Ollama profile, or an Ollama model without one).
  if (pr.input === 0 && pr.output === 0) return "free · runs on this computer";
  if (pr.input == null || pr.output == null) return "price not verified";
  return `${perM(pr.input)} in · ${perM(pr.output)} out per million tokens`;
}
/** A model's price split into the In / Out cells of the Settings models list, or one note spanning both. */
export type PriceCells = { input: string; output: string } | { note: "Free" | "Not verified" };
export function priceCells(p: Pick<Profile, "pricing">): PriceCells {
  const pr = p.pricing;
  if (pr.input === 0 && pr.output === 0) return { note: "Free" };
  if (pr.input == null || pr.output == null) return { note: "Not verified" };
  return { input: perM(pr.input), output: perM(pr.output) };
}
/** Where a model's price came from, for Settings; empty when there's nothing to say. */
export function priceSourceLabel(p: Pick<Profile, "pricing" | "priceFrom">) {
  const pr = p.pricing;
  if (pr.input == null || pr.output == null) return "";
  switch (p.priceFrom) {
    case "vendor":
      return `from Anthropic's pricing page, ${pr.verified}`;
    case "earlier":
      return `from Anthropic's pricing page, ${pr.verified} (last read)`;
    case "built-in":
      return `from Dr Skilz's copy of Anthropic's prices, ${pr.verified}`;
    case "local":
      return "";
    default:
      return pr.verified ? `price checked ${pr.verified}` : "from the profile";
  }
}
export type Usage = { input: number; output: number; cacheRead?: number };
/** Cost in US dollars, or null when the profile's price isn't known. */
export function cost(p: Profile | undefined, u: Usage): number | null {
  const pr = p?.pricing;
  if (!pr || pr.input == null || pr.output == null) return null;
  const cached = u.cacheRead ?? 0;
  const read = pr.cacheRead ?? pr.input;
  // `input` excludes cache reads, as Anthropic reports it (OpenAI's is converted to match).
  return (u.input * pr.input + cached * read + u.output * pr.output) / 1e6;
}
export function money(n: number | null | undefined) {
  if (n == null) return "price unknown";
  if (n === 0) return "free";
  return "$" + (n < 0.01 ? n.toFixed(4) : n.toFixed(2));
}
/** Checks a profile read from disk and fills defaults; throws on bad input. */
export function validProfile(json: any, guide = ""): Profile {
  if (!json || typeof json.id !== "string" || !/^[\w.:-]+$/.test(json.id)) throw Error("Profile needs an id.");
  if (typeof json.name !== "string") throw Error(`Profile ${json.id} needs a name.`);
  if (!["anthropic", "openai", "ollama", "claude-code", "codex"].includes(json.provider))
    throw Error(`Profile ${json.id} has an unknown provider.`);
  const num = (v: unknown) => (typeof v === "number" && v >= 0 ? v : null);
  const pr = json.pricing ?? {};
  return {
    id: json.id,
    name: json.name,
    family: String(json.family ?? ""),
    provider: json.provider,
    contextWindow: num(json.contextWindow),
    maxOutput: num(json.maxOutput),
    effort: Array.isArray(json.effort) ? json.effort.map(String) : [],
    defaultEffort: typeof json.defaultEffort === "string" ? json.defaultEffort : null,
    tokenizer: String(json.tokenizer ?? ""),
    thinking: String(json.thinking ?? ""),
    pricing: {
      input: num(pr.input),
      output: num(pr.output),
      cacheRead: num(pr.cacheRead),
      verified: typeof pr.verified === "string" ? pr.verified : null,
      note: typeof pr.note === "string" ? pr.note : undefined,
    },
    source: String(json.source ?? ""),
    updated: String(json.updated ?? ""),
    guide,
  };
}
