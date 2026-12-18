// Runs the Claude Code (`claude -p`) and Codex (`codex exec`) command-line tools,
// so requests use the subscription the user is signed in with.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { ChatRequest, ChatResult, Message } from "./providers.ts";
import { claudeStreamEvents, codexEvents, claudeDenials, ClaudeTotals, stoppedError, type RunEvent } from "../src/runlog.ts";

export type Cli = "claude" | "codex";
export type SpawnOpts = {
  cwd: string;
  input: string;
  env: NodeJS.ProcessEnv;
  timeout: number;
  /** Stops the process and its children; the promise then rejects with an AbortError. */
  signal?: AbortSignal;
  /** Called with each whole line of output as it arrives. */
  onLine?: (line: string, stream: "out" | "err") => void;
};
export type Spawner = (cmd: string, args: string[], opts: SpawnOpts) => Promise<{ code: number; out: string; err: string }>;

/** Finds a command on PATH, as the shell would. */
export function findCli(name: Cli, env = process.env): string | null {
  const win = process.platform === "win32";
  const exts = win ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter(Boolean) : [""];
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  if (!win) dirs.push(path.join(os.homedir(), ".local", "bin"), "/usr/local/bin", "/opt/homebrew/bin");
  else dirs.push(path.join(os.homedir(), ".local", "bin"), path.join(env.APPDATA ?? "", "npm"));
  const isFile = (f: string) => {
    try {
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  };
  for (const d of dirs) for (const e of exts) if (isFile(path.join(d, name + e.toLowerCase()))) return path.join(d, name + e.toLowerCase());
  // The Codex desktop app keeps its command-line tool in a versioned folder.
  if (name === "codex" && win && env.LOCALAPPDATA) {
    const app = path.join(env.LOCALAPPDATA, "OpenAI", "Codex", "bin");
    let builds: string[] = [];
    try {
      builds = fs.readdirSync(app);
    } catch {}
    const newest = builds
      .map((b) => path.join(app, b, "codex.exe"))
      .filter(isFile)
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    if (newest) return newest;
  }
  if (name === "codex" && !win && isFile("/Applications/Codex.app/Contents/Resources/codex")) return "/Applications/Codex.app/Contents/Resources/codex";
  return null;
}
/**
 * The models the signed-in Codex account offers, from Codex's own cache: hidden ones are
 * skipped and the rest sorted by Codex's `priority` (as `codex debug models` shows them).
 */
export function codexModelList(home = os.homedir()): { id: string; name?: string }[] {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, ".codex", "models_cache.json"), "utf8"));
    const list: any[] = Array.isArray(j) ? j : j.models ?? j.data ?? [];
    const prio = (m: any) => (typeof m?.priority === "number" ? m.priority : 999);
    return list
      .filter((m) => m && m.visibility !== "hide")
      .map((m, i) => ({ m, i }))
      .sort((a, b) => prio(a.m) - prio(b.m) || a.i - b.i)
      .map(({ m }): { id: unknown; name?: string } => ({ id: m.slug ?? m.id, name: typeof m.display_name === "string" ? m.display_name : undefined }))
      .filter((x): x is { id: string; name?: string } => typeof x.id === "string");
  } catch {
    return [];
  }
}
/** Model ids the signed-in Codex account offers, from Codex's own cache. */
export function codexModels(home = os.homedir()): string[] {
  return codexModelList(home).map((m) => m.id);
}

/** The environment for the tools: API keys are removed so the subscription is used. */
export function subscriptionEnv(env = process.env) {
  const out = { ...env };
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY"]) delete out[k];
  return out;
}

/**
 * Kills a process and everything it started. On Windows `.cmd` shims run under cmd.exe, so
 * `child.kill()` alone would leave the real process running; `taskkill /T` follows the tree.
 * Elsewhere the child leads its own process group (spawned detached), which gets SIGTERM, then
 * SIGKILL if it hasn't closed 2 s later. Errors (the process already gone) are ignored.
 */
export function killTree(child: ChildProcess, closed: () => boolean) {
  const pid = child.pid;
  if (!pid) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
    } catch {}
    return;
  }
  const signal = (s: NodeJS.Signals) => {
    try {
      process.kill(-pid, s);
    } catch {
      try {
        child.kill(s);
      } catch {}
    }
  };
  signal("SIGTERM");
  setTimeout(() => !closed() && signal("SIGKILL"), 2000).unref();
}
/** Splits a stream into whole lines, keeping multi-byte characters intact across chunks. */
function lineSplitter(emit?: (line: string) => void) {
  const dec = new StringDecoder("utf8");
  let carry = "";
  const feed = (text: string) => {
    if (!emit) return;
    carry += text;
    let i: number;
    while ((i = carry.indexOf("\n")) >= 0) {
      emit(carry.slice(0, i).replace(/\r$/, ""));
      carry = carry.slice(i + 1);
    }
  };
  return {
    write: (d: Buffer) => {
      const text = dec.write(d);
      feed(text);
      return text;
    },
    end: () => {
      const text = dec.end();
      feed(text);
      if (emit && carry) emit(carry.replace(/\r$/, ""));
      carry = "";
      return text;
    },
  };
}
export const spawnCli: Spawner = (cmd, args, { cwd, input, env, timeout, signal, onLine }) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stoppedError());
    // .cmd shims (npm installs on Windows) need cmd.exe. Every argument here is a fixed flag,
    // a model id or a file path; prompts go through stdin or files.
    const shim = /\.(cmd|bat)$/i.test(cmd);
    for (const a of args) if (shim && /["&|<>^%!\r\n]/.test(a)) return reject(Error("Unsafe argument for " + path.basename(cmd)));
    // Its own process group outside Windows, so Stop can end its children too.
    const detached = process.platform !== "win32";
    const child = shim
      ? spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${[cmd, ...args].map((a) => `"${a}"`).join(" ")}"`], {
          cwd,
          env,
          windowsVerbatimArguments: true,
          windowsHide: true,
        })
      : spawn(cmd, args, { cwd, env, windowsHide: true, detached });
    let out = "",
      err = "",
      closed = false,
      settled = false;
    const stdout = lineSplitter(onLine && ((l) => onLine(l, "out")));
    const stderr = lineSplitter(onLine && ((l) => onLine(l, "err")));
    const settle = (f: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      f();
    };
    const timer = setTimeout(() => {
      killTree(child, () => closed);
      settle(() => reject(Error(`${path.basename(cmd)} took longer than ${Math.round(timeout / 1000)} seconds.`)));
    }, timeout);
    // Stop: kill the tree, then reject once the process has closed (3 s at most), so the
    // caller's clean-up doesn't meet files the process still holds open.
    let stopping = false;
    const stopped = () => settle(() => reject(stoppedError()));
    function onAbort() {
      if (settled || stopping) return;
      stopping = true;
      clearTimeout(timer);
      killTree(child, () => closed);
      setTimeout(stopped, 3000).unref();
    }
    signal?.addEventListener("abort", onAbort);
    child.stdout!.on("data", (d: Buffer) => (out += stdout.write(d)));
    child.stderr!.on("data", (d: Buffer) => (err += stderr.write(d)));
    child.on("error", (e) => settle(() => reject(stopping ? stoppedError() : e)));
    child.on("close", (code) => {
      closed = true;
      out += stdout.end();
      err += stderr.end();
      if (stopping) return stopped();
      settle(() => resolve({ code: code ?? 1, out, err }));
    });
    child.stdin!.on("error", () => {});
    child.stdin!.end(input);
  });

/** One prompt from a conversation, for tools that take a single message. */
export function transcript(messages: Message[]) {
  if (messages.length === 1) return messages[0].content;
  const earlier = messages
    .slice(0, -1)
    .map((m) => (m.role === "user" ? "User: " : "Assistant: ") + m.content)
    .join("\n\n");
  return `Earlier in this conversation:\n\n${earlier}\n\nReply to the user's latest message:\n\n${messages.at(-1)!.content}`;
}

export type CliRun = {
  cwd?: string;
  /** Let the model read the files in `cwd`, and run commands when `scripts` is set. */
  files?: boolean;
  scripts?: boolean;
  timeout?: number;
  /**
   * The Run page's live tools, after consent (#56): Claude Code may also edit files in `cwd`
   * (acceptEdits) and run Bash, with up to 30 turns; Codex gets `workspace-write`. Needs `files`.
   */
  live?: boolean;
  /** Stops the run. */
  signal?: AbortSignal;
  /** Live log events. Claude Code then streams `stream-json`. */
  onEvent?: (ev: RunEvent) => void;
  /** Absolute paths of images in `cwd`, which Codex also gets with `--image`. */
  images?: string[];
};
const CLAUDE_READ = "Read,Glob,Grep";
/** The Claude Code tool flags for a run. Without `live` they're exactly what they were before #56. */
function claudeTools(run: CliRun) {
  if (!run.files) return { tools: "", flags: [] as string[], turns: 0 };
  if (run.live) {
    return { tools: CLAUDE_READ + ",Edit,Write,Bash", flags: ["--allowedTools", CLAUDE_READ + ",Bash", "--permission-mode", "acceptEdits", "--max-turns", "30"], turns: 30 };
  }
  const tools = run.scripts ? CLAUDE_READ + ",Bash" : CLAUDE_READ;
  return { tools, flags: ["--allowedTools", tools, "--permission-mode", "dontAsk", "--max-turns", "12"], turns: 12 };
}
/** The last `result` line of a Claude Code `stream-json` run. */
function lastResult(out: string) {
  const lines = out.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const s = lines[i].trim();
    if (!s.startsWith("{") || !s.includes('"result"')) continue;
    try {
      const j = JSON.parse(s);
      if (j?.type === "result") return j;
    } catch {}
  }
  return undefined;
}

export async function claudeCode(
  exe: string,
  req: ChatRequest,
  run: CliRun = {},
  spawner: Spawner = spawnCli,
): Promise<ChatResult & { tools?: string[]; warnings?: string[] }> {
  const start = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-claude-"));
  const stream = !!run.onEvent;
  try {
    const sys = path.join(tmp, "system.md");
    fs.writeFileSync(sys, req.system || "You are a helpful assistant.");
    const { tools, flags, turns } = claudeTools(run);
    const args = [
      "-p",
      "--output-format",
      // Print mode needs --verbose for stream-json.
      ...(stream ? ["stream-json", "--verbose"] : ["json"]),
      "--model",
      req.model,
      "--system-prompt-file",
      sys,
      "--no-session-persistence",
      "--safe-mode",
      "--strict-mcp-config",
      "--tools",
      tools,
      ...flags,
      ...(req.effort ? ["--effort", req.effort] : []),
    ];
    const totals = new ClaudeTotals();
    const r = await spawner(exe, args, {
      cwd: run.cwd ?? tmp,
      input: transcript(req.messages),
      env: subscriptionEnv(),
      timeout: run.timeout ?? 600_000,
      signal: run.signal,
      ...(stream
        ? {
            onLine: (line: string, s: "out" | "err") => {
              if (s === "out") for (const ev of claudeStreamEvents(line, Date.now() - start, totals)) run.onEvent!(ev);
            },
          }
        : {}),
    });
    let j: any;
    try {
      j = stream ? lastResult(r.out) : JSON.parse(r.out);
      if (!j) throw Error();
    } catch {
      throw Error("Claude Code: " + (r.err.trim() || (stream ? "" : r.out.trim()) || `exited with code ${r.code}`).slice(0, 500));
    }
    // The plain message is for the Run page; other callers keep today's error text.
    if (stream && j.subtype === "error_max_turns") throw Error(`Claude Code stopped after ${turns || j.num_turns || "too many"} turns without finishing.`);
    if (j.is_error) throw Error("Claude Code: " + String(j.result || j.subtype || "the request failed").slice(0, 500));
    if (j.stop_reason === "refusal") throw Error("The model declined this request.");
    const u = j.usage ?? {};
    // On the Run page, tools Claude Code wasn't allowed to use are reported, not dropped.
    const warnings = stream
      ? claudeDenials(j).map(
          (d) => `Claude Code wasn't allowed to use ${d.tool} (${d.line}). ${run.live ? "It's outside what Dr Skilz allows." : 'Choose "Allow live tools" to let it.'}`,
        )
      : [];
    return {
      text: String(j.result ?? ""),
      model: Object.keys(j.modelUsage ?? {})[0] ?? req.model,
      usage: { input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 },
      ms: Date.now() - start,
      stop: j.stop_reason ?? "",
      tools: j.num_turns > 1 ? [`${j.num_turns - 1} tool turns`] : [],
      ...(warnings.length ? { warnings } : {}),
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Reads `codex exec --json` events for the token counts. */
export function codexUsage(jsonl: string) {
  const usage = { input: 0, output: 0, cacheRead: 0 };
  let error = "";
  for (const line of jsonl.split("\n")) {
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const u = e?.usage ?? e?.msg?.info?.total_token_usage;
    if ((e?.type === "turn.completed" || e?.msg?.type === "token_count") && u) {
      const cached = u.cached_input_tokens ?? 0;
      usage.input += (u.input_tokens ?? 0) - cached;
      usage.cacheRead += cached;
      usage.output += u.output_tokens ?? 0;
    }
    if (e?.type === "turn.failed" || e?.type === "error") error = e?.error?.message ?? e?.message ?? error;
  }
  return { usage, error };
}

export async function codex(exe: string, req: ChatRequest, run: CliRun = {}, spawner: Spawner = spawnCli): Promise<ChatResult & { tools?: string[] }> {
  const start = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-codex-"));
  try {
    const last = path.join(tmp, "answer.txt");
    const args = [
      "exec",
      "--json",
      "--skip-git-repo-check",
      "--ephemeral",
      // No model: Codex's own default for the account.
      ...(req.model ? ["--model", req.model] : []),
      "--sandbox",
      (run.files && run.live) || (run.files && run.scripts) ? "workspace-write" : "read-only",
      // Each image is followed by another flag, so `--image` never takes the "-" below as a value.
      ...(run.images ?? []).flatMap((p) => ["--image", p]),
      "--output-last-message",
      last,
      ...(req.effort ? ["-c", `model_reasoning_effort=${req.effort === "max" ? "xhigh" : req.effort}`] : []),
      "-",
    ];
    const prompt = (req.system ? `<instructions>\n${req.system}\n</instructions>\n\n` : "") + transcript(req.messages);
    const totals = new ClaudeTotals();
    const r = await spawner(exe, args, {
      cwd: run.cwd ?? tmp,
      input: prompt,
      env: subscriptionEnv(),
      timeout: run.timeout ?? 600_000,
      signal: run.signal,
      ...(run.onEvent
        ? {
            onLine: (line: string, s: "out" | "err") => {
              if (s === "out") for (const ev of codexEvents(line, Date.now() - start, totals)) run.onEvent!(ev);
            },
          }
        : {}),
    });
    const { usage, error } = codexUsage(r.out);
    const text = fs.existsSync(last) ? fs.readFileSync(last, "utf8").trim() : "";
    if (r.code !== 0 || (!text && error))
      throw Error("Codex: " + (error || r.err.trim().split("\n").at(-1) || `exited with code ${r.code}`).slice(0, 500));
    return { text, model: req.model || "Codex default", usage, ms: Date.now() - start, stop: "end_turn" };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
