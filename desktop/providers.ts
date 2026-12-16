import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import { atomic } from "./files.ts";

export type ProviderId = "anthropic" | "openai" | "ollama" | "claude-code" | "codex";
export type Message = { role: "user" | "assistant"; content: string };
export type ChatRequest = {
  provider: ProviderId;
  model: string;
  system?: string;
  messages: Message[];
  maxTokens?: number;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
};
/** `input` is tokens not read from the cache; `cacheRead` is the rest. */
export type Usage = { input: number; output: number; cacheRead?: number };
export type ChatResult = { text: string; model: string; usage: Usage; ms: number; stop: string };
export type ProviderStatus = {
  id: ProviderId;
  name: string;
  kind: "api" | "local" | "subscription";
  configured: boolean;
  keyHint?: string;
  url?: string;
  gated?: string;
  note?: string;
};
/** Encrypts secrets at rest. Electron's safeStorage in the app, a fake in tests. */
export type Vault = {
  available: () => boolean;
  encrypt: (s: string) => Buffer;
  decrypt: (b: Buffer) => string;
};
type Stored = { keys: Partial<Record<ProviderId, string>>; ollamaUrl?: string };
export const DEFAULT_OLLAMA = "http://localhost:11434";
export const DEFAULT_MODELS: Partial<Record<ProviderId, string>> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-5",
  ollama: "llama3.2",
};
const GATED = "Waiting on a review of the vendor's terms before Dr Skilz can use your subscription.";
// Models that accept server-side refusal fallbacks.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"]);

export class Providers {
  private file: string;
  private vault: Vault;
  private fetcher: typeof fetch;
  constructor(file: string, vault: Vault, fetcher: typeof fetch = fetch) {
    this.file = file;
    this.vault = vault;
    this.fetcher = fetcher;
  }
  private load(): Stored {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return { keys: s.keys ?? {}, ollamaUrl: s.ollamaUrl };
    } catch {
      return { keys: {} };
    }
  }
  private store(s: Stored) {
    atomic(this.file, JSON.stringify(s, null, 2));
  }
  key(id: ProviderId): string | undefined {
    const enc = this.load().keys[id];
    if (!enc) return undefined;
    try {
      return this.vault.decrypt(Buffer.from(enc, "base64"));
    } catch {
      return undefined;
    }
  }
  setKey(id: ProviderId, key: string | null) {
    if (id !== "anthropic" && id !== "openai") throw Error("This provider doesn't use a key.");
    const s = this.load();
    if (!key) delete s.keys[id];
    else {
      key = key.trim();
      if (!this.vault.available())
        throw Error("This computer has no secure key storage, so the key can't be saved. Set it as an environment variable instead.");
      s.keys[id] = this.vault.encrypt(key).toString("base64");
    }
    this.store(s);
  }
  ollamaUrl() {
    return this.load().ollamaUrl || DEFAULT_OLLAMA;
  }
  setOllama(url: string) {
    const u = new URL(url.trim() || DEFAULT_OLLAMA);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw Error("Use an http:// or https:// address.");
    const s = this.load();
    s.ollamaUrl = u.origin;
    this.store(s);
  }
  status(env = process.env): ProviderStatus[] {
    const hint = (k?: string) => (k ? "…" + k.slice(-4) : undefined);
    const a = this.key("anthropic"),
      o = this.key("openai");
    return [
      {
        id: "anthropic",
        name: "Anthropic API",
        kind: "api",
        configured: !!a || !!env.ANTHROPIC_API_KEY,
        keyHint: hint(a),
        note: !a && env.ANTHROPIC_API_KEY ? "Using ANTHROPIC_API_KEY from the environment." : undefined,
      },
      {
        id: "openai",
        name: "OpenAI API",
        kind: "api",
        configured: !!o || !!env.OPENAI_API_KEY,
        keyHint: hint(o),
        note: !o && env.OPENAI_API_KEY ? "Using OPENAI_API_KEY from the environment." : undefined,
      },
      { id: "ollama", name: "Ollama (on this computer)", kind: "local", configured: true, url: this.ollamaUrl() },
      { id: "claude-code", name: "Claude subscription (Claude Code)", kind: "subscription", configured: false, gated: GATED },
      { id: "codex", name: "ChatGPT subscription (Codex)", kind: "subscription", configured: false, gated: GATED },
    ];
  }
  private anthropic() {
    const key = this.key("anthropic");
    // Without a saved key the SDK finds ANTHROPIC_API_KEY or an `ant auth login` profile.
    const injected = this.fetcher === fetch ? {} : { fetch: this.fetcher, maxRetries: 0 };
    return new Anthropic({ ...(key ? { apiKey: key } : {}), ...injected });
  }
  private openaiKey() {
    const k = this.key("openai") || process.env.OPENAI_API_KEY;
    if (!k) throw Error("Add an OpenAI API key in Settings first.");
    return k;
  }
  async models(id: ProviderId): Promise<string[]> {
    if (id === "anthropic") {
      const out: string[] = [];
      for await (const m of this.anthropic().models.list()) out.push(m.id);
      return out;
    }
    if (id === "openai") {
      const r = await this.json("https://api.openai.com/v1/models", { headers: { Authorization: "Bearer " + this.openaiKey() } });
      return (r.data ?? []).map((m: { id: string }) => m.id).sort();
    }
    if (id === "ollama") {
      const r = await this.json(this.ollamaUrl() + "/api/tags");
      return (r.models ?? []).map((m: { name: string }) => m.name);
    }
    throw Error(GATED);
  }
  /** Exact input-token count from Anthropic's free counting endpoint. */
  async countTokens(model: string, text: string): Promise<number> {
    const r = await this.anthropic().messages.countTokens({ model, messages: [{ role: "user", content: text || " " }] });
    return r.input_tokens;
  }
  /**
   * Runs a request with tools on the Anthropic API, executing each tool call
   * with `run` until the model answers or `maxTurns` is reached.
   */
  async agent(
    req: ChatRequest,
    tools: Anthropic.Beta.BetaTool[],
    run: (name: string, input: Record<string, unknown>) => Promise<string>,
    maxTurns = 8,
  ): Promise<ChatResult & { tools: string[] }> {
    const start = Date.now();
    const client = this.anthropic();
    const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.map((m) => ({ role: m.role, content: m.content }));
    const usage: Usage = { input: 0, output: 0, cacheRead: 0 };
    const calls: string[] = [];
    const fallback = FALLBACK_MODELS.has(req.model);
    for (let turn = 0; ; turn++) {
      const r = await client.beta.messages.create({
        model: req.model,
        max_tokens: req.maxTokens ?? 16000,
        ...(req.system ? { system: req.system } : {}),
        ...(req.effort ? { output_config: { effort: req.effort } } : {}),
        ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        tools,
        messages,
      });
      usage.input += r.usage.input_tokens;
      usage.output += r.usage.output_tokens;
      usage.cacheRead! += r.usage.cache_read_input_tokens ?? 0;
      if (r.stop_reason === "refusal")
        throw Error("The model declined this request" + (r.stop_details?.explanation ? ": " + r.stop_details.explanation : "."));
      const uses = r.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if ((r.stop_reason === "tool_use" || uses.length) && turn + 1 >= maxTurns)
        throw Error(`The model was still using tools after ${maxTurns} turns.`);
      if (r.stop_reason !== "tool_use" || !uses.length) {
        const text = r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        return { text, model: r.model, usage, ms: Date.now() - start, stop: r.stop_reason ?? "", tools: calls };
      }
      messages.push({ role: "assistant", content: r.content });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const u of uses) {
        const input = (u.input ?? {}) as Record<string, unknown>;
        calls.push(u.name + (typeof input.path === "string" ? " " + input.path : ""));
        try {
          results.push({ type: "tool_result", tool_use_id: u.id, content: await run(u.name, input) });
        } catch (e) {
          results.push({ type: "tool_result", tool_use_id: u.id, content: (e as Error).message, is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
    }
  }
  async chat(req: ChatRequest): Promise<ChatResult> {
    const start = Date.now();
    const done = (r: Omit<ChatResult, "ms">): ChatResult => ({ ...r, ms: Date.now() - start });
    if (req.provider === "anthropic") {
      const client = this.anthropic();
      const params = {
        model: req.model,
        max_tokens: req.maxTokens ?? 16000,
        ...(req.system ? { system: req.system } : {}),
        ...(req.effort ? { output_config: { effort: req.effort } } : {}),
        messages: req.messages,
      };
      const r = FALLBACK_MODELS.has(req.model)
        ? await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
        : await client.messages.create(params);
      const text = r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      if (r.stop_reason === "refusal")
        throw Error("The model declined this request" + (r.stop_details?.explanation ? ": " + r.stop_details.explanation : "."));
      return done({
        text,
        model: r.model,
        stop: r.stop_reason ?? "",
        usage: { input: r.usage.input_tokens, output: r.usage.output_tokens, cacheRead: r.usage.cache_read_input_tokens ?? 0 },
      });
    }
    const messages = [...(req.system ? [{ role: "system", content: req.system }] : []), ...req.messages];
    if (req.provider === "openai") {
      const r = await this.json("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + this.openaiKey(), "Content-Type": "application/json" },
        body: JSON.stringify({ model: req.model, messages, max_completion_tokens: req.maxTokens ?? 16000 }),
      });
      return done(parseOpenAI(r));
    }
    if (req.provider === "ollama") {
      const r = await this.json(this.ollamaUrl() + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: req.model, messages, stream: false }),
      });
      return done(parseOllama(r));
    }
    throw Error(GATED);
  }
  private async json(url: string, init?: RequestInit) {
    let res: Response;
    try {
      res = await this.fetcher(url, { ...init, signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      throw Error(url.startsWith(this.ollamaUrl()) ? `Can't reach Ollama at ${this.ollamaUrl()}. Is it running?` : String(e));
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Error(body?.error?.message ?? body?.error ?? `Request failed (${res.status}).`);
    return body;
  }
}
export function parseOpenAI(r: any): Omit<ChatResult, "ms"> {
  const c = r.choices?.[0];
  return {
    text: c?.message?.content ?? "",
    model: r.model ?? "",
    stop: c?.finish_reason ?? "",
    // Like Anthropic's, `input` counts only tokens not read from the cache.
    usage: {
      input: (r.usage?.prompt_tokens ?? 0) - (r.usage?.prompt_tokens_details?.cached_tokens ?? 0),
      output: r.usage?.completion_tokens ?? 0,
      cacheRead: r.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    },
  };
}
export function parseOllama(r: any): Omit<ChatResult, "ms"> {
  return {
    text: r.message?.content ?? "",
    model: r.model ?? "",
    stop: r.done_reason ?? "",
    usage: { input: r.prompt_eval_count ?? 0, output: r.eval_count ?? 0 },
  };
}
