import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import { atomic } from "./files.ts";
import { findCli, spawnCli, claudeCode, codex, codexModelList, type Cli, type CliRun, type Spawner } from "./cli.ts";
import type { ToolCall } from "./tools.ts";
import { stoppedError, isStopped, toolLine, oneLine, type RunEvent } from "../src/runlog.ts";
/** Stop and the live log for one run (#56). Both optional; without them nothing changes. */
export type RunHooks = { signal?: AbortSignal; onEvent?: (ev: RunEvent) => void };
/** Rethrows a stopped request as the one AbortError every layer uses. */
function stopCheck(e: unknown, signal: AbortSignal | undefined, req: ChatRequest): never {
  if (signal && isStopped(e, signal)) throw stoppedError();
  imageError(e, req);
}
/** How much of each tool call's output a run records. */
const RECORDED = 2000;

export type ProviderId = "anthropic" | "openai" | "ollama" | "claude-code" | "codex";
/** An image sent with a message (#56): its MIME type and base64 data. */
export type ImagePart = { mime: string; data: string };
/** `images` go before the text, as image content, on the API routes; CLI transcripts ignore them. */
export type Message = { role: "user" | "assistant"; content: string; images?: ImagePart[] };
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
  /** Set up: a key present, the CLI found (Ollama always). Usable means `configured && !gated && enabled`. */
  configured: boolean;
  /** Turned on in Settings. A provider that's off is never contacted. Check this together with `configured` and `gated`. */
  enabled: boolean;
  keyHint?: string;
  url?: string;
  gated?: string;
  note?: string;
  /** For a subscription: the API provider whose models it runs, and whether it's used even when that provider has a key. */
  serves?: ProviderId;
  preferred?: boolean;
};
/** Encrypts secrets at rest. Electron's safeStorage in the app, a fake in tests. */
export type Vault = {
  available: () => boolean;
  encrypt: (s: string) => Buffer;
  decrypt: (b: Buffer) => string;
};
type Stored = {
  keys: Partial<Record<ProviderId, string>>;
  ollamaUrl?: string;
  prefer?: Partial<Record<"anthropic" | "openai", boolean>>;
  /** Providers turned off in Settings. Missing or empty: all on. */
  disabled?: ProviderId[];
};
const PROVIDER_IDS: ProviderId[] = ["anthropic", "openai", "ollama", "claude-code", "codex"];
const PROVIDER_NAMES: Record<ProviderId, string> = {
  anthropic: "Anthropic API",
  openai: "OpenAI API",
  ollama: "Ollama (on this computer)",
  "claude-code": "Claude subscription (Claude Code)",
  codex: "ChatGPT subscription (Codex)",
};
export type CliTools = { find: (name: Cli) => string | null; spawn: Spawner };
export const DEFAULT_OLLAMA = "http://localhost:11434";
export const DEFAULT_MODELS: Partial<Record<ProviderId, string>> = {
  anthropic: "claude-opus-5-6",
  openai: "gpt-6.2-sol",
  ollama: "llama3.2",
};
/** A model a provider lists: its id and, when the provider gives one, its name. */
export type ListedModel = { id: string; name?: string };
/** The models Claude Code runs (it has no list to read). */
export const CLAUDE_CODE_MODELS = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5"];
const SUBSCRIPTION = { anthropic: "claude-code", openai: "codex" } as const;
// Models that accept server-side refusal fallbacks.
const FALLBACK_MODELS = new Set(["claude-opus-5-6", "claude-sonnet-5-6", "claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"]);

export class Providers {
  private file: string;
  private vault: Vault;
  private fetcher: typeof fetch;
  private cli: CliTools;
  constructor(file: string, vault: Vault, fetcher: typeof fetch = fetch, cli: CliTools = { find: (n) => findCli(n), spawn: spawnCli }) {
    this.file = file;
    this.vault = vault;
    this.fetcher = fetcher;
    this.cli = cli;
  }
  /** Use the subscription for this provider's models even when it has an API key. */
  setPrefer(provider: "anthropic" | "openai", on: boolean) {
    const s = this.load();
    s.prefer = { ...s.prefer, [provider]: on };
    this.store(s);
  }
  /** Whether a provider is turned on in Settings (all are by default). */
  enabled(id: ProviderId) {
    return !(this.load().disabled ?? []).includes(id);
  }
  /** Turns a provider on or off. Its key, address and prefer choice are kept. */
  setEnabled(id: ProviderId, on: boolean) {
    if (!PROVIDER_IDS.includes(id)) throw Error(`Unknown provider ${id}.`);
    const s = this.load();
    const rest = (s.disabled ?? []).filter((d) => d !== id);
    s.disabled = on ? rest : [...rest, id];
    this.store(s);
  }
  private assertEnabled(id: ProviderId) {
    if (!this.enabled(id)) throw Error(`${PROVIDER_NAMES[id] ?? id} is turned off. Turn it on in Settings → AI providers.`);
  }
  private hasKey(p: "anthropic" | "openai") {
    if (!this.enabled(p)) return false;
    return!!this.key(p) || !!process.env[p === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY"];
  }
  /** Model ids that only a subscription offers (the API doesn't list them). */
  private subOnly: Record<"claude-code" | "codex", Set<string>> = { "claude-code": new Set(), codex: new Set() };
  setSubscriptionOnly(ids: { codex: string[]; "claude-code": string[] }) {
    this.subOnly = { codex: new Set(ids.codex ?? []), "claude-code": new Set(ids["claude-code"] ?? []) };
  }
  /**
   * Which provider actually runs a request: a subscription when it's preferred, when there's no
   * API key, or when the model is one only the subscription offers. A subscription that's off is
   * never chosen; an API that's off yields to its subscription when that's on and installed.
   */
  route(p: ProviderId, model?: string): ProviderId {
    if (p !== "anthropic" && p !== "openai") return p;
    const sub = SUBSCRIPTION[p];
    if (!this.enabled(sub) || !this.cli.find(sub === "claude-code" ? "claude" : "codex")) return p;
    if (!this.enabled(p)) return sub;
    if (model && this.subOnly[sub].has(model)) return sub;
    return this.load().prefer?.[p] || !this.hasKey(p) ? sub : p;
  }
  /** Runs a request through Claude Code or Codex, optionally letting it read files in `run.cwd`. */
  async viaCli(provider: ProviderId, req: ChatRequest, run: CliRun = {}): Promise<ChatResult & { tools?: string[]; warnings?: string[] }> {
    this.assertEnabled(provider);
    const name = provider === "claude-code" ? "claude" : "codex";
    const exe = this.cli.find(name);
    if (!exe) throw Error(name === "claude" ? "Install Claude Code and sign in to use your Claude subscription." : "Install Codex and sign in to use your ChatGPT subscription.");
    return name === "claude" ? claudeCode(exe, req, run, this.cli.spawn) : codex(exe, req, run, this.cli.spawn);
  }
  private load(): Stored {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const disabled: ProviderId[] = Array.isArray(s.disabled) ? s.disabled.filter((d: unknown) => PROVIDER_IDS.includes(d as ProviderId)) : [];
      return { keys: s.keys ?? {}, ollamaUrl: s.ollamaUrl, prefer: s.prefer, ...(disabled.length ? { disabled } : {}) };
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
    const on = (id: ProviderId) => this.enabled(id);
    return [
      {
        id: "anthropic",
        name: "Anthropic API",
        kind: "api",
        configured: !!a || !!env.ANTHROPIC_API_KEY,
        enabled: on("anthropic"),
        keyHint: hint(a),
        note: !a && env.ANTHROPIC_API_KEY ? "Using ANTHROPIC_API_KEY from the environment." : undefined,
      },
      {
        id: "openai",
        name: "OpenAI API",
        kind: "api",
        configured: !!o || !!env.OPENAI_API_KEY,
        enabled: on("openai"),
        keyHint: hint(o),
        note: !o && env.OPENAI_API_KEY ? "Using OPENAI_API_KEY from the environment." : undefined,
      },
      { id: "ollama", name: "Ollama (on this computer)", kind: "local", configured: true, enabled: on("ollama"), url: this.ollamaUrl() },
      this.subscription("claude-code", "anthropic"),
      this.subscription("codex", "openai"),
    ];
  }
  private subscription(id: "claude-code" | "codex", serves: "anthropic" | "openai"): ProviderStatus {
    const exe = this.cli.find(id === "claude-code" ? "claude" : "codex");
    const tool = id === "claude-code" ? "Claude Code" : "Codex";
    return {
      id,
      name: id === "claude-code" ? "Claude subscription (Claude Code)" : "ChatGPT subscription (Codex)",
      kind: "subscription",
      configured: !!exe,
      enabled: this.enabled(id),
      serves,
      preferred: !!this.load().prefer?.[serves],
      note: exe
        ? `Runs ${tool} at ${exe} with the account it's signed in to.`
        : `Install ${tool} and sign in to it, then reopen this page.`,
    };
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
    return (await this.modelList(id)).map((m) => m.id);
  }
  /**
   * The models a provider offers now, with the name it gives them. OpenAI's list is cut to chat
   * models (see `openaiChatModels`); Codex's skips hidden models. `timeoutMs` bounds each read.
   */
  async modelList(id: ProviderId, timeoutMs = 120_000): Promise<ListedModel[]> {
    this.assertEnabled(id);
    if (id === "anthropic") {
      const out: ListedModel[] = [];
      const client = this.anthropic();
      for await (const m of client.models.list({}, { timeout: timeoutMs })) out.push({ id: m.id, name: m.display_name });
      return out;
    }
    if (id === "openai") {
      const r = await this.json("https://api.openai.com/v1/models", { headers: { Authorization: "Bearer " + this.openaiKey() } }, timeoutMs);
      return openaiChatModels(r).map((m) => ({ id: m }));
    }
    if (id === "ollama") {
      const r = await this.json(this.ollamaUrl() + "/api/tags", undefined, timeoutMs);
      return (r.models ?? []).map((m: { name: string }) => ({ id: m.name }));
    }
    if (id === "claude-code") return CLAUDE_CODE_MODELS.map((m) => ({ id: m }));
    return codexModelList();
  }
  /** Exact input-token count from Anthropic's free counting endpoint. */
  async countTokens(model: string, text: string): Promise<number> {
    this.assertEnabled("anthropic");
    const r = await this.anthropic().messages.countTokens({ model, messages: [{ role: "user", content: text || " " }] });
    return r.input_tokens;
  }
  /**
   * Runs a request with tools on the Anthropic API, executing each tool call
   * with `run` until the model answers or `maxTurns` is reached. Every call is
   * recorded, with its output cut to 2,000 characters (the model gets all of it).
   */
  async agent(
    req: ChatRequest,
    tools: Anthropic.Beta.BetaTool[],
    run: (name: string, input: Record<string, unknown>) => Promise<string | { output: string; mocked?: boolean }>,
    maxTurns = 8,
    hooks: RunHooks = {},
  ): Promise<ChatResult & { tools: ToolCall[] }> {
    this.assertEnabled("anthropic");
    const start = Date.now();
    const { signal } = hooks;
    const emit = (kind: RunEvent["kind"], text: string, u?: Usage) => hooks.onEvent?.({ t: Date.now() - start, kind, text: oneLine(text), ...(u ? { usage: { ...u } } : {}) });
    const stopIfAborted = () => {
      if (signal?.aborted) throw stoppedError();
    };
    const client = this.anthropic();
    const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.map((m) => ({ role: m.role, content: anthropicContent(m) }));
    const usage: Usage = { input: 0, output: 0, cacheRead: 0 };
    const calls: ToolCall[] = [];
    const fallback = FALLBACK_MODELS.has(req.model);
    for (let turn = 0; ; turn++) {
      stopIfAborted();
      emit("status", `Turn ${turn + 1}`);
      const r = await client.beta.messages
        .create(
          {
            model: req.model,
            max_tokens: req.maxTokens ?? 16000,
            ...(req.system ? { system: req.system } : {}),
            ...(req.effort ? { output_config: { effort: req.effort } } : {}),
            ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
            tools,
            messages,
          },
          signal ? { signal } : undefined,
        )
        .catch((e) => stopCheck(e, signal, req));
      usage.input += r.usage.input_tokens;
      usage.output += r.usage.output_tokens;
      usage.cacheRead! += r.usage.cache_read_input_tokens ?? 0;
      emit("usage", "", usage);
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
        stopIfAborted();
        const input = (u.input ?? {}) as Record<string, unknown>;
        try {
          const r = await run(u.name, input);
          // A stopped tool (a killed script) isn't a result to send back.
          stopIfAborted();
          const output = typeof r === "string" ? r : r.output;
          const mocked = typeof r !== "string" && !!r.mocked;
          calls.push({ name: u.name, input, output: output.slice(0, RECORDED), mocked });
          emit("tool", toolLine(u.name, input) + (mocked ? " (mocked)" : ""));
          results.push({ type: "tool_result", tool_use_id: u.id, content: output });
        } catch (e) {
          if (signal?.aborted) throw stoppedError();
          const message = (e as Error).message;
          const mocked = !!(e as { mocked?: boolean }).mocked;
          calls.push({ name: u.name, input, output: message.slice(0, RECORDED), error: true, mocked });
          emit("tool-error", `${toolLine(u.name, input)}${mocked ? " (mocked)" : ""}: ${message}`);
          results.push({ type: "tool_result", tool_use_id: u.id, content: message, is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
    }
  }
  async chat(req: ChatRequest, hooks: RunHooks = {}): Promise<ChatResult> {
    const via = this.route(req.provider, req.model);
    this.assertEnabled(via);
    if (via === "claude-code" || via === "codex") return this.viaCli(via, req, hooks.signal || hooks.onEvent ? { signal: hooks.signal, onEvent: hooks.onEvent } : {});
    const start = Date.now();
    const { signal } = hooks;
    if (signal?.aborted) throw stoppedError();
    hooks.onEvent?.({ t: 0, kind: "status", text: `Waiting for ${ROUTE_NAMES[via] ?? via}…` });
    const done = (r: Omit<ChatResult, "ms">): ChatResult => {
      hooks.onEvent?.({ t: Date.now() - start, kind: "usage", text: "", usage: { ...r.usage } });
      return { ...r, ms: Date.now() - start };
    };
    if (req.provider === "anthropic") {
      const client = this.anthropic();
      const params = {
        model: req.model,
        max_tokens: req.maxTokens ?? 16000,
        ...(req.system ? { system: req.system } : {}),
        ...(req.effort ? { output_config: { effort: req.effort } } : {}),
        messages: req.messages.map((m) => ({ role: m.role, content: anthropicContent(m) })),
      };
      const opts = signal ? { signal } : undefined;
      const r = await (FALLBACK_MODELS.has(req.model)
        ? client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }, opts)
        : client.messages.create(params, opts)
      ).catch((e) => stopCheck(e, signal, req));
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
    const system = req.system ? [{ role: "system", content: req.system }] : [];
    if (req.provider === "openai") {
      const messages = [...system, ...req.messages.map(openaiMessage)];
      const r = await this.json(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          headers: { Authorization: "Bearer " + this.openaiKey(), "Content-Type": "application/json" },
          body: JSON.stringify({ model: req.model, messages, max_completion_tokens: req.maxTokens ?? 16000 }),
        },
        undefined,
        signal,
      ).catch((e) => imageError(e, req));
      return done(parseOpenAI(r));
    }
    if (req.provider === "ollama") {
      const messages = [...system, ...req.messages.map(ollamaMessage)];
      const r = await this.json(
        this.ollamaUrl() + "/api/chat",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: req.model, messages, stream: false }),
        },
        undefined,
        signal,
      ).catch((e) => imageError(e, req));
      return done(parseOllama(r));
    }
    throw Error("Unknown provider " + req.provider);
  }
  /** GETs or POSTs JSON. `signal` (Stop) rejects with an AbortError, kept apart from the time limit. */
  private async json(url: string, init?: RequestInit, timeoutMs = 120_000, signal?: AbortSignal) {
    if (signal?.aborted) throw stoppedError();
    let res: Response;
    try {
      res = await this.fetcher(url, { ...init, signal: signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (signal?.aborted) throw stoppedError();
      throw Error(url.startsWith(this.ollamaUrl()) ? `Can't reach Ollama at ${this.ollamaUrl()}. Is it running?` : String(e));
    }
    const body = await res.json().catch(() => ({}));
    if (signal?.aborted) throw stoppedError();
    if (!res.ok) throw Object.assign(Error(body?.error?.message ?? body?.error ?? `Request failed (${res.status}).`), { status: res.status });
    return body;
  }
}
const ROUTE_NAMES: Partial<Record<ProviderId, string>> = { anthropic: "the Anthropic API", openai: "OpenAI", ollama: "Ollama" };
type AnthropicImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";
type AnthropicBlock = { type: "image"; source: { type: "base64"; media_type: AnthropicImageType; data: string } } | { type: "text"; text: string };
/** A message's content for the Anthropic API: the text, or an image block per image and then the text. */
export function anthropicContent(m: Message): string | AnthropicBlock[] {
  if (!m.images?.length) return m.content;
  return [
    ...m.images.map((i): AnthropicBlock => ({ type: "image", source: { type: "base64", media_type: i.mime as AnthropicImageType, data: i.data } })),
    { type: "text", text: m.content },
  ];
}
/** A message for OpenAI's chat completions; images become `image_url` parts with data URLs. */
export function openaiMessage(m: Message): { role: string; content: unknown } {
  if (!m.images?.length) return { role: m.role, content: m.content };
  return {
    role: m.role,
    content: [{ type: "text", text: m.content }, ...m.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } }))],
  };
}
/** A message for Ollama's chat API; images go in `images` as base64. */
export function ollamaMessage(m: Message): { role: string; content: string; images?: string[] } {
  return { role: m.role, content: m.content, ...(m.images?.length ? { images: m.images.map((i) => i.data) } : {}) };
}
/** A provider's rejection of a request with images, said plainly. */
function imageError(e: unknown, req: ChatRequest): never {
  const status = (e as { status?: number })?.status;
  if (req.messages.some((m) => m.images?.length) && e instanceof Error && e.name !== "AbortError" && (status === 400 || status === 415 || status === 422))
    throw Error("This model may not accept images: " + e.message);
  throw e;
}
/** Models that aren't for chat: embeddings, speech, moderation, realtime and legacy completions (night-shift's rule). */
const NOT_TEXT = /embedding|tts|whisper|transcribe|moderation|audio|realtime|search-preview|davinci|babbage/i;
/**
 * The chat models in an OpenAI `/v1/models` answer: GPT, ChatGPT, Codex and o-series ids, without
 * speech, image or other non-text models, and without dated snapshots of a model that is listed
 * itself. Newest first by `created`, then by id.
 */
export function openaiChatModels(body: any): string[] {
  const rows: { id: string; created: number }[] = (Array.isArray(body?.data) ? body.data : [])
    .filter((m: any) => m && typeof m.id === "string")
    .map((m: any) => ({ id: m.id, created: typeof m.created === "number" ? m.created : 0 }))
    .filter((m: { id: string }) => /^(gpt-|chatgpt-|codex-|o\d)/i.test(m.id) && !NOT_TEXT.test(m.id) && !/image|dall-e/i.test(m.id));
  const ids = new Set(rows.map((m) => m.id));
  const snapshotOf = (id: string) => /^(.+?)-(\d{4}-\d{2}-\d{2}|\d{4})$/.exec(id)?.[1];
  return rows
    .filter((m) => {
      const base = snapshotOf(m.id);
      return !base || !ids.has(base);
    })
    .sort((a, b) => b.created - a.created || a.id.localeCompare(b.id))
    .map((m) => m.id);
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
