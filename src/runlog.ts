// The Run page's live log (#56): the event type, and pure parsers for the Claude Code
// `stream-json` and Codex `--json` lines. No runtime imports, so the main process, the
// renderer and `node --test` can all load it.

export type RunUsage = { input: number; output: number; cacheRead?: number };
export type RunEvent = {
  /** Milliseconds since the run started. */
  t: number;
  kind: "status" | "tool" | "tool-error" | "text" | "usage" | "denied" | "note";
  /** One line, already cut to 300 characters. */
  text: string;
  /** Running totals, on "usage" events. */
  usage?: RunUsage;
};
export const LINE_MAX = 300;
/** The error a stopped run rejects with, at every layer. */
export function stoppedError(): Error {
  return Object.assign(new Error("Stopped."), { name: "AbortError" });
}
/** Whether an error comes from a stopped run (ours, fetch's or the SDK's). */
export function isStopped(e: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (e instanceof Error && (e.name === "AbortError" || e.name === "APIUserAbortError"));
}

/** The first non-empty line of a text, cut to `max` characters. */
export function oneLine(s: unknown, max = LINE_MAX): string {
  const line =
    String(s ?? "")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .find(Boolean) ?? "";
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
/** A path inside the run's temporary copy, shown relative to it. */
function shortPath(p: string) {
  return p.replace(/^.*?drskilz-[a-z]+-[^\\/]+[\\/]/i, "").replace(/\\/g, "/");
}
/** One line for a tool call: `Read SKILL.md`, `Bash: python scripts/x.py`, `Grep "TODO" in src`. */
export function toolLine(name: string, input: unknown): string {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const file = str(i.file_path) || str(i.notebook_path) || str(i.path);
  let s: string;
  if (name === "Bash") s = "Bash: " + oneLine(i.command);
  else if (name === "Grep") s = `Grep "${str(i.pattern)}"` + (str(i.path) ? " in " + shortPath(str(i.path)) : "");
  else if (name === "Glob") s = "Glob " + str(i.pattern) + (str(i.path) ? " in " + shortPath(str(i.path)) : "");
  else if (name === "run_script") s = ["run_script", shortPath(str(i.path)), ...(Array.isArray(i.args) ? i.args.map(String) : [])].join(" ");
  else if (name === "web_fetch" || name === "WebFetch") s = name + " " + str(i.url);
  else if (file) s = name + " " + shortPath(file);
  else {
    const keys = Object.keys(i);
    const json = keys.length ? JSON.stringify(i) : "";
    s = json ? name + " " + json : name;
  }
  return oneLine(s);
}

/**
 * Running token totals. Each source (a Claude Code message id, a Codex turn) keeps only its latest
 * usage, so a message reported once per content block isn't counted twice.
 */
export class ClaudeTotals {
  private seen = new Map<string, RunUsage>();
  private n = 0;
  /** Records a source's usage and returns the new totals. */
  add(id: string | undefined, u: RunUsage): RunUsage {
    this.seen.set(id || "#" + this.n++, u);
    return this.usage;
  }
  get usage(): RunUsage {
    const out = { input: 0, output: 0, cacheRead: 0 };
    for (const u of this.seen.values()) {
      out.input += u.input;
      out.output += u.output;
      out.cacheRead += u.cacheRead ?? 0;
    }
    return out;
  }
}
const parse = (line: string): any => {
  const s = line.trim();
  if (!s.startsWith("{")) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
/** Claude's usage block as Dr Skilz counts it: cache writes count as input. */
export function claudeUsage(u: any): RunUsage {
  return {
    input: (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0),
    output: u?.output_tokens ?? 0,
    cacheRead: u?.cache_read_input_tokens ?? 0,
  };
}
/** A tool Claude Code wasn't allowed to use, from the result's `permission_denials`. */
export type Denial = { tool: string; line: string };
export function claudeDenials(result: any): Denial[] {
  const list = Array.isArray(result?.permission_denials) ? result.permission_denials : [];
  return list
    .filter((d: any) => d && typeof d === "object")
    .map((d: any) => {
      const tool = str(d.tool_name) || str(d.name) || "a tool";
      return { tool, line: toolLine(tool, d.tool_input ?? d.input) };
    });
}
/** The log events in one Claude Code `stream-json` line. Lines it can't read give none. */
export function claudeStreamEvents(line: string, t: number, totals?: ClaudeTotals): RunEvent[] {
  const e = parse(line);
  if (!e || typeof e !== "object") return [];
  const out: RunEvent[] = [];
  const push = (kind: RunEvent["kind"], text: string, usage?: RunUsage) => {
    if (text || usage) out.push({ t, kind, text: oneLine(text), ...(usage ? { usage } : {}) });
  };
  if (e.type === "system" && e.subtype === "init") push("status", `Claude Code started${e.model ? ` (${e.model})` : ""}`);
  else if (e.type === "assistant" && e.message) {
    const blocks = Array.isArray(e.message.content) ? e.message.content : [];
    for (const b of blocks) {
      if (b?.type === "tool_use") push("tool", toolLine(str(b.name), b.input));
      else if (b?.type === "text" && str(b.text).trim()) push("text", b.text);
    }
    if (totals && e.message.usage) {
      const u = totals.add(str(e.message.id) || undefined, claudeUsage(e.message.usage));
      push("usage", "", u);
    }
  } else if (e.type === "user" && e.message) {
    const blocks = Array.isArray(e.message.content) ? e.message.content : [];
    for (const b of blocks) {
      if (b?.type !== "tool_result" || !b.is_error) continue;
      const c = Array.isArray(b.content) ? b.content.map((x: any) => str(x?.text)).join("\n") : b.content;
      push("tool-error", oneLine(c) || "A tool call failed.");
    }
  } else if (e.type === "result") {
    for (const d of claudeDenials(e)) push("denied", `Claude Code wasn't allowed to use ${d.tool} (${d.line})`);
    if (e.usage) push("usage", "", claudeUsage(e.usage));
  }
  return out;
}
/** Whether a failed Codex command was stopped by its sandbox. */
const SANDBOX = /sandbox|permission denied|operation not permitted|read-only file system|access is denied/i;
/** The log events in one `codex exec --json` line. Lines it can't read give none. */
export function codexEvents(line: string, t: number, totals?: ClaudeTotals): RunEvent[] {
  const e = parse(line);
  if (!e || typeof e !== "object") return [];
  const out: RunEvent[] = [];
  const push = (kind: RunEvent["kind"], text: string, usage?: RunUsage) => {
    if (text || usage) out.push({ t, kind, text: oneLine(text), ...(usage ? { usage } : {}) });
  };
  const item = e.item ?? {};
  if (e.type === "thread.started") push("status", "Codex started");
  else if (e.type === "item.started" && item.type === "reasoning") push("status", "Thinking…");
  else if (e.type === "item.completed") {
    if (item.type === "command_execution") {
      const cmd = oneLine(item.command);
      const failed = item.status === "failed" || (typeof item.exit_code === "number" && item.exit_code !== 0);
      if (!failed) push("tool", "Ran: " + cmd);
      else if (SANDBOX.test(str(item.aggregated_output)) || item.status === "declined") push("denied", `Codex's sandbox blocked: ${cmd}`);
      else push("tool-error", `Failed${typeof item.exit_code === "number" ? ` (exit ${item.exit_code})` : ""}: ${cmd}`);
    } else if (item.type === "file_change") {
      const changes = Array.isArray(item.changes) ? item.changes : [];
      if (!changes.length) push("tool", "Edited files");
      for (const c of changes) push(item.status === "failed" ? "tool-error" : "tool", `${item.status === "failed" ? "Couldn't edit" : "Edited"} ${shortPath(str(c?.path))}`);
    } else if (item.type === "agent_message") push("text", str(item.text));
    else if (item.type === "error") push("tool-error", str(item.message));
  } else if (e.type === "turn.completed" && e.usage) {
    const cached = e.usage.cached_input_tokens ?? 0;
    const u: RunUsage = { input: (e.usage.input_tokens ?? 0) - cached, output: e.usage.output_tokens ?? 0, cacheRead: cached };
    push("usage", "", totals ? totals.add(undefined, u) : u);
  } else if (e.type === "turn.failed") push("tool-error", str(e.error?.message) || "The turn failed.");
  else if (e.type === "error") push("tool-error", str(e.message) || str(e.error?.message) || "Codex reported an error.");
  return out;
}
