// The model catalog: every model a connected provider offers, merged with the model profiles and
// with prices from Anthropic's pricing page. Rows without a profile live only in memory and in the
// cache file; they are never written as profiles.
import fs from "node:fs";
import path from "node:path";
import { atomic } from "./files.ts";
import type { ListedModel, ProviderId, ProviderStatus } from "./providers.ts";
import type { Pricing, Profile } from "../src/profiles.ts";
import { ANTHROPIC_PRICES_COPY, ANTHROPIC_PRICES_COPY_READ, claudeBaseId, claudePriceFor, readAnthropicPrices, toPricing, type ClaudePrice } from "./price-pages.ts";

/** The live lists the catalog reads, in the order their rows are listed. */
export const SOURCES = ["anthropic", "claude-code", "openai", "codex", "ollama"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_NAMES: Record<Source, string> = {
  anthropic: "Anthropic API",
  openai: "OpenAI API",
  codex: "Codex",
  "claude-code": "Claude Code",
  ollama: "Ollama",
};
/** The API provider a source's models belong to. */
const API_OF: Record<Source, "anthropic" | "openai" | "ollama"> = {
  anthropic: "anthropic",
  "claude-code": "anthropic",
  openai: "openai",
  codex: "openai",
  ollama: "ollama",
};
/** Provider order for rows that share an id. */
const PROVIDER_ORDER = ["anthropic", "openai", "ollama"];
const apiOf = (p: Profile["provider"]) => (p === "claude-code" ? "anthropic" : p === "codex" ? "openai" : p);
const HOUR = 3600_000;
const LIST_TIMEOUT = 15_000;
const OLLAMA_TIMEOUT = 3_000;

type PriceFrom = NonNullable<Profile["priceFrom"]>;
type CachedPrice = { pricing: Pricing; priceFrom: "vendor" | "earlier" };
export type CatalogCache = {
  version: 1;
  /** When the network was last read (ms since 1970), for the once-an-hour rule. */
  at: number;
  lists: Partial<Record<Source, { at: string; models: ListedModel[] }>>;
  /** Prices read from the vendor's page, by row key. */
  prices: Record<string, CachedPrice>;
  /** The sources the last refresh couldn't read. */
  failed?: Source[];
};
export type Catalog = {
  models: Profile[];
  /** Names of the sources that couldn't be read on the last refresh, e.g. "OpenAI API". */
  problems: string[];
  /** The date (YYYY-MM-DD) of the oldest list kept for a source that couldn't be read. */
  stale: string | null;
  /** When the network was last read, or 0. */
  at: number;
  /** Model ids only Codex offers. */
  codexOnly: string[];
  /** Model ids only Claude Code offers. */
  claudeCodeOnly: string[];
};
/** What the catalog needs from `Providers`. */
export type ModelSource = {
  status: () => ProviderStatus[];
  modelList: (id: ProviderId, timeoutMs?: number) => Promise<ListedModel[]>;
};

const emptyCache = (): CatalogCache => ({ version: 1, at: 0, lists: {}, prices: {} });
const validModels = (m: unknown): m is ListedModel[] =>
  Array.isArray(m) && m.every((x) => x && typeof x.id === "string" && (x.name === undefined || typeof x.name === "string"));
const validPricing = (p: any): p is Pricing =>
  p && (typeof p.input === "number" || p.input === null) && (typeof p.output === "number" || p.output === null) && (typeof p.verified === "string" || p.verified === null);

/** The cache file, or an empty cache when it's missing, corrupt or from an older shape. */
export function readCache(file: string): CatalogCache {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!j || j.version !== 1 || typeof j.at !== "number" || typeof j.lists !== "object" || typeof j.prices !== "object" || !j.lists || !j.prices) return emptyCache();
    const lists: CatalogCache["lists"] = {};
    for (const s of SOURCES) {
      const l = j.lists[s];
      if (l && typeof l.at === "string" && validModels(l.models)) lists[s] = { at: l.at, models: l.models.map((m: ListedModel) => ({ id: m.id, ...(m.name ? { name: m.name } : {}) })) };
    }
    const prices: CatalogCache["prices"] = {};
    for (const [k, v] of Object.entries(j.prices as Record<string, any>))
      if (v && validPricing(v.pricing) && (v.priceFrom === "vendor" || v.priceFrom === "earlier")) prices[k] = { pricing: v.pricing, priceFrom: v.priceFrom };
    const failed = Array.isArray(j.failed) ? SOURCES.filter((s) => j.failed.includes(s)) : [];
    return { version: 1, at: j.at, lists, prices, failed };
  } catch {
    return emptyCache();
  }
}

const keyOf = (p: { provider: string; id: string }) => apiOf(p.provider as Profile["provider"]) + "/" + p.id;
const hasPrice = (p: Pricing | undefined) => !!p && p.input != null && p.output != null;

/**
 * Merges the profiles with the live lists and prices into catalog rows.
 * `page`: Anthropic's prices read now (null: not read). `fresh`: a refresh, so cached vendor prices
 * count as earlier reads.
 */
export function buildCatalog(profiles: Profile[], cache: CatalogCache, page: ClaudePrice[] | null, today: string, fresh: boolean) {
  const profileAt = new Map(profiles.map((p) => [keyOf(p), p]));
  const rows = new Map<string, Profile>();
  const names = new Map<string, string>();
  const add = (source: Source, id: string, name?: string) => {
    const provider = API_OF[source];
    const key = provider + "/" + id;
    let row = rows.get(key);
    if (!row) {
      const prof = profileAt.get(key);
      row = prof
        ? { ...prof, offeredBy: [] }
        : {
            id,
            name: name || id,
            family: "",
            provider,
            contextWindow: null,
            maxOutput: null,
            effort: [],
            defaultEffort: null,
            tokenizer: "",
            thinking: "",
            pricing: { input: null, output: null, verified: null },
            source: "Listed by " + SOURCE_NAMES[source],
            updated: "",
            guide: "",
            profiled: false,
            offeredBy: [],
          };
      rows.set(key, row);
    }
    if (name && !names.has(key)) names.set(key, name);
    if (!row.offeredBy!.includes(source)) row.offeredBy!.push(source);
  };
  for (const source of SOURCES) {
    const list = cache.lists[source]?.models ?? [];
    const ids = new Set(list.map((m) => m.id));
    for (const m of list) {
      let id = m.id;
      if (API_OF[source] === "anthropic") {
        // A dated id is the same model as its base id: one row, under the base's profile if any.
        const base = claudeBaseId(id);
        if (base !== id) {
          if (ids.has(base)) continue;
          if (profileAt.has("anthropic/" + base)) id = base;
        }
      }
      if (source === "ollama" && id.endsWith(":latest") && profileAt.has("ollama/" + id.slice(0, -7))) id = id.slice(0, -7);
      add(source, id, m.name);
    }
  }
  // Profiles no live source lists are still rows, after the listed ones.
  for (const p of profiles) if (!rows.has(keyOf(p))) rows.set(keyOf(p), { ...p, offeredBy: [] });

  const prices: CatalogCache["prices"] = {};
  for (const [key, row] of rows) {
    const prof = profileAt.get(key);
    const claude = apiOf(row.provider) === "anthropic";
    const set = (pricing: Pricing, from: PriceFrom) => {
      row.pricing = pricing;
      row.priceFrom = from;
      if (from === "vendor" || from === "earlier") prices[key] = { pricing, priceFrom: from };
    };
    // 1. Anthropic's page, read now.
    const hit = claude && page ? claudePriceFor(row.id, names.get(key), page) : undefined;
    if (hit) {
      set(toPricing(hit.price, today, "From Anthropic's pricing page."), "vendor");
      continue;
    }
    // 2. An earlier read of the page, or the profile, whichever was checked later.
    const cached = cache.prices[key];
    const earlier = cached && hasPrice(cached.pricing) ? { pricing: cached.pricing, from: (fresh ? "earlier" : cached.priceFrom) as PriceFrom } : null;
    const own = prof && hasPrice(prof.pricing) ? prof.pricing : null;
    if (earlier && (!own || !own.verified || (earlier.pricing.verified ?? "") >= own.verified)) {
      set(earlier.pricing, earlier.from);
      continue;
    }
    if (own) {
      set(own, "profile");
      continue;
    }
    // 3. The dated copy of Anthropic's prices.
    const copy = claude ? claudePriceFor(row.id, names.get(key), ANTHROPIC_PRICES_COPY) : undefined;
    if (copy) {
      set(toPricing(copy.price, ANTHROPIC_PRICES_COPY_READ, "From Dr Skilz's copy of Anthropic's prices."), "built-in");
      continue;
    }
    // 4. A local model with no profile costs nothing per token.
    if (apiOf(row.provider) === "ollama" && row.profiled === false) {
      set({ input: 0, output: 0, verified: null, note: "Runs on this computer." }, "local");
      continue;
    }
    // 5. Unknown: never a guess.
    row.pricing = { input: null, output: null, verified: null, ...(prof?.pricing.note ? { note: prof.pricing.note } : {}) };
    delete row.priceFrom;
  }
  const models = [...rows.values()];
  const only = (s: Source) => models.filter((m) => m.offeredBy?.length === 1 && m.offeredBy[0] === s).map((m) => m.id);
  return { models, prices, codexOnly: only("codex"), claudeCodeOnly: only("claude-code") };
}

/** Prefers a profiled row, then the provider order anthropic, openai, ollama. */
export function findModel<T extends Pick<Profile, "id" | "provider" | "profiled">>(rows: T[], id?: string): T | undefined {
  const hits = rows.filter((r) => r.id === id);
  return (
    hits.find((r) => r.profiled !== false) ??
    hits.sort((a, b) => PROVIDER_ORDER.indexOf(apiOf(a.provider)) - PROVIDER_ORDER.indexOf(apiOf(b.provider)))[0]
  );
}

const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const offline = (env: NodeJS.ProcessEnv) => !!env.DRSKILZ_TEST_HOME || env.DRSKILZ_NO_NETWORK_MODELS === "1";

/** The names of the sources that failed and the date of the oldest list kept for them. */
function failures(cache: CatalogCache) {
  const failed = cache.failed ?? [];
  const kept = failed.map((s) => cache.lists[s]?.at).filter((x): x is string => !!x).sort();
  return { problems: failed.map((s) => SOURCE_NAMES[s]), stale: kept.length ? kept[0]!.slice(0, 10) : null };
}
/** The catalog from the profiles and the cache file, with the last refresh's problems. Reads no network. */
export function loadCatalog(profiles: Profile[], cacheFile: string, now = Date.now()): Catalog {
  const cache = readCache(cacheFile);
  const built = buildCatalog(profiles, cache, null, date(now), false);
  return { models: built.models, ...failures(cache), at: cache.at, codexOnly: built.codexOnly, claudeCodeOnly: built.claudeCodeOnly };
}

export type RefreshOptions = {
  profiles: Profile[];
  providers: ModelSource;
  cacheFile: string;
  fetcher: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: number;
  /** Read the network even when it was read in the last hour. */
  force?: boolean;
};

/**
 * Reads each set-up provider's list and Anthropic's pricing page, merges them with the profiles and
 * the last catalog, and saves the result. A source that fails keeps its last list; a source that's
 * no longer set up or is turned off loses it. Reads nothing under DRSKILZ_TEST_HOME or DRSKILZ_NO_NETWORK_MODELS=1,
 * and nothing when the network was read in the last hour unless `force` is set.
 */
export async function refreshCatalog(o: RefreshOptions): Promise<Catalog> {
  const now = o.now ?? Date.now();
  const env = o.env ?? process.env;
  const old = readCache(o.cacheFile);
  if (offline(env) || (!o.force && now - old.at < HOUR)) return loadCatalog(o.profiles, o.cacheFile, now);
  const status = o.providers.status();
  // A provider that's turned off isn't read; like one no longer set up, it loses its cached list.
  const ready = (id: ProviderId) => !!status.find((s) => s.id === id && s.configured && !s.gated && s.enabled);
  const ollamaOn = !!status.find((s) => s.id === "ollama" && s.enabled);
  const sources = SOURCES.filter((s) => (s === "ollama" ? ollamaOn : ready(s)));
  const [page, ...lists] = await Promise.allSettled([
    readAnthropicPrices(o.fetcher),
    ...sources.map((s) => o.providers.modelList(s, s === "ollama" ? OLLAMA_TIMEOUT : LIST_TIMEOUT)),
  ]);
  const cache: CatalogCache = { version: 1, at: now, lists: {}, prices: old.prices };
  const failed: Source[] = [];
  sources.forEach((s, i) => {
    const r = lists[i]!;
    if (r.status === "fulfilled") cache.lists[s] = { at: new Date(now).toISOString(), models: r.value };
    else {
      if (old.lists[s]) cache.lists[s] = old.lists[s];
      // Ollama that isn't running and has never answered isn't worth a message.
      if (s !== "ollama" || old.lists[s]) failed.push(s);
    }
  });
  const rows = page.status === "fulfilled" ? page.value : null;
  const built = buildCatalog(o.profiles, cache, rows, date(now), true);
  cache.prices = built.prices;
  cache.failed = failed;
  try {
    fs.mkdirSync(path.dirname(o.cacheFile), { recursive: true });
    atomic(o.cacheFile, JSON.stringify(cache));
  } catch (e) {
    console.error(e);
  }
  return {
    models: built.models,
    ...failures(cache),
    at: now,
    codexOnly: built.codexOnly,
    claudeCodeOnly: built.claudeCodeOnly,
  };
}
