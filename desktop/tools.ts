import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { mockFor, type DeclaredTool, type Mock, type SuiteTool } from "../src/evals.ts";
import { stoppedError } from "../src/runlog.ts";

/** One tool call in a run: what was asked, what came back, and whether a mock answered it. */
export type ToolCall = { name: string; input: Record<string, unknown>; output: string; error?: boolean; mocked: boolean };
export type ToolCtx = {
  /** The temporary copy of the skill folder. */
  dir: string;
  /** The fetch `web_fetch` uses. Separate from the one the Anthropic SDK uses, so tests can stub it. */
  fetch: typeof fetch;
  /** How long `web_fetch` waits, in milliseconds (15 s unless a test shortens it). */
  timeoutMs?: number;
  /** Stop: kills a running script and aborts a fetch. */
  signal?: AbortSignal;
};
export type InputSchema = { type: "object"; properties?: Record<string, unknown>; required?: string[]; [k: string]: unknown };
export type ToolDef = {
  name: string;
  description: string;
  input_schema: InputSchema;
  /** Can do something real (run code, reach the network), so live runs ask first. */
  risky: boolean;
  /** What the tool does in a live run. Without it the tool can only be mocked. */
  live?: (input: Record<string, unknown>, ctx: ToolCtx) => Promise<string>;
};
export type { Mock, SuiteTool };
export { mockFor };

const MAX_OUT = 20_000;
export function inside(dir: string, rel: string) {
  const p = path.resolve(dir, rel);
  if (p !== dir && !p.startsWith(dir + path.sep)) throw Error("That path is outside the skill folder.");
  return p;
}
/** Only what a script needs to run; no API keys or tokens. */
export function cleanEnv(env = process.env) {
  const keep = ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "ComSpec", "PATHEXT", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "WINDIR"];
  const out: Record<string, string> = {};
  for (const k of keep) if (env[k]) out[k] = env[k]!;
  return out;
}
export function interpreter(file: string): [string, string[]] {
  const ext = path.extname(file).toLowerCase();
  const win = process.platform === "win32";
  if (ext === ".py") return [win ? "python" : "python3", [file]];
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return ["node", [file]];
  if (ext === ".sh") return ["bash", [file]];
  if (ext === ".ps1") return [win ? "powershell" : "pwsh", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file]];
  throw Error(`Dr Skilz doesn't know how to run ${ext || "this"} files.`);
}
export async function runScript(dir: string, rel: string, args: string[] = [], stdin = "", timeout = 30_000, stop?: AbortSignal): Promise<string> {
  const file = inside(dir, rel);
  if (!fs.existsSync(file)) throw Error(`${rel} doesn't exist.`);
  const [cmd, base] = interpreter(file);
  if (stop?.aborted) return "[stopped]";
  return new Promise((resolve) => {
    const child = spawn(cmd, [...base, ...args.map(String)], { cwd: dir, env: cleanEnv(), windowsHide: true });
    let out = "",
      err = "";
    const cap = (s: string, d: Buffer) => (s.length < MAX_OUT ? s + d.toString() : s);
    child.stdout.on("data", (d) => (out = cap(out, d)));
    child.stderr.on("data", (d) => (err = cap(err, d)));
    const timer = setTimeout(() => child.kill(), timeout);
    // Stop kills the script; the caller sees the signal and ends the run.
    const onStop = () => child.kill();
    stop?.addEventListener("abort", onStop);
    child.on("error", (e) => {
      clearTimeout(timer);
      stop?.removeEventListener("abort", onStop);
      resolve(`Couldn't start ${cmd}: ${e.message}`);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      stop?.removeEventListener("abort", onStop);
      const status = stop?.aborted ? "stopped" : signal ? `stopped after ${timeout / 1000}s` : `exit code ${code}`;
      resolve(`[${status}]\n${out.slice(0, MAX_OUT)}${err ? "\n[stderr]\n" + err.slice(0, MAX_OUT) : ""}`);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(stdin);
  });
}
export function readFile(dir: string, input: Record<string, unknown>) {
  return fs.readFileSync(inside(dir, String(input.path ?? "")), "utf8").slice(0, 100_000);
}
export function scriptTool(dir: string, input: Record<string, unknown>, stop?: AbortSignal) {
  return runScript(dir, String(input.path ?? ""), Array.isArray(input.args) ? (input.args as string[]) : [], String(input.stdin ?? ""), undefined, stop);
}

export const WEB_LIMITS = { redirects: 5, timeoutMs: 15_000, bytes: 1_000_000, chars: 100_000 };
/** Reads at most `max` bytes of a response body, then stops reading. */
async function readCapped(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) return { text: "", cut: false };
  const chunks: Uint8Array[] = [];
  let n = 0,
    cut = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > max) {
      chunks.push(value.subarray(0, max - n));
      cut = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    n += value.length;
  }
  // Binary content decodes lossily, which is safe.
  return { text: new TextDecoder().decode(Buffer.concat(chunks)), cut };
}
/**
 * GETs a web page: http and https only, redirects followed by hand (at most 5, each re-checked),
 * no cookies or credentials, a time limit, and at most 1 MB read and 100,000 characters returned.
 * A non-2xx status is returned as text, not thrown.
 */
export async function webFetch(raw: unknown, f: typeof fetch, timeoutMs = WEB_LIMITS.timeoutMs, stop?: AbortSignal): Promise<string> {
  let url: URL;
  try {
    url = new URL(String(raw ?? ""));
  } catch {
    throw Error(`web_fetch needs a full http:// or https:// URL, not “${String(raw ?? "")}”.`);
  }
  if (stop?.aborted) throw stoppedError();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  // Stop aborts the fetch too.
  const onStop = () => ctl.abort();
  stop?.addEventListener("abort", onStop);
  try {
    for (let hop = 0; ; hop++) {
      if (url.protocol !== "http:" && url.protocol !== "https:") throw Error(`web_fetch only fetches http:// and https:// URLs, not ${url.protocol} ones.`);
      const res = await f(url.href, { method: "GET", redirect: "manual", credentials: "omit", headers: { "User-Agent": "DrSkilz" }, signal: ctl.signal });
      const to = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && to) {
        await res.body?.cancel().catch(() => {});
        if (hop >= WEB_LIMITS.redirects) throw Error(`web_fetch stopped after ${WEB_LIMITS.redirects} redirects.`);
        url = new URL(to, url);
        continue;
      }
      const { text, cut } = await readCapped(res, WEB_LIMITS.bytes);
      const notes = [
        cut ? `[web_fetch: the body is over 1 MB, so only the first 1 MB was read.]` : "",
        text.length > WEB_LIMITS.chars ? `[web_fetch: cut to the first ${WEB_LIMITS.chars.toLocaleString("en-US")} characters.]` : "",
      ].filter(Boolean);
      return `[HTTP ${res.status}]\n${text.slice(0, WEB_LIMITS.chars)}${notes.length ? "\n" + notes.join("\n") : ""}`;
    }
  } catch (e) {
    if (stop?.aborted) throw stoppedError();
    if (ctl.signal.aborted) throw Error(`web_fetch stopped after ${timeoutMs / 1000} s`);
    throw e;
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener("abort", onStop);
  }
}

export const READ_FILE: ToolDef = {
  name: "read_file",
  description: "Read a file from the skill folder.",
  input_schema: { type: "object", properties: { path: { type: "string", description: "Path relative to the skill folder" } }, required: ["path"] },
  risky: false,
  live: async (input, ctx) => readFile(ctx.dir, input),
};
export const RUN_SCRIPT: ToolDef = {
  name: "run_script",
  description: "Run a script from the skill folder and get its output.",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path relative to the skill folder, for example scripts/parse.py" },
      args: { type: "array", items: { type: "string" } },
      stdin: { type: "string" },
    },
    required: ["path"],
  },
  risky: true,
  live: (input, ctx) => scriptTool(ctx.dir, input, ctx.signal),
};
export const WEB_FETCH: ToolDef = {
  name: "web_fetch",
  description: "Fetch a web page or URL with GET and get its HTTP status and text.",
  input_schema: { type: "object", properties: { url: { type: "string", description: "A full http:// or https:// URL" } }, required: ["url"] },
  risky: true,
  live: (input, ctx) => webFetch(input.url, ctx.fetch, ctx.timeoutMs, ctx.signal),
};
/** A tool the suite declares. With a script it runs that script with the input as JSON on stdin. */
export function declaredTool(t: DeclaredTool): ToolDef {
  const script = t.script;
  return {
    name: t.name,
    description: t.description || t.name,
    input_schema: { ...t.input, type: "object" },
    risky: !!script,
    ...(script ? { live: (input: Record<string, unknown>, ctx: ToolCtx) => runScript(ctx.dir, script, [], JSON.stringify(input), undefined, ctx.signal) } : {}),
  };
}
/**
 * The tools a run offers the model. Mocked runs offer every tool (mocks answer them, and scripts
 * are still gated by the handler). Live runs offer only tools that can run for real, and risky
 * ones only with consent.
 */
export function toolsFor(kind: "skill" | "prompt" | "folder", suiteTools: SuiteTool[] = [], mode: "live" | "mocked" = "mocked", allow: { live?: boolean } = {}): ToolDef[] {
  const all: ToolDef[] = kind === "prompt" ? [] : [READ_FILE, RUN_SCRIPT];
  for (const t of suiteTools) all.push(t === "web_fetch" ? WEB_FETCH : declaredTool(t));
  if (mode === "mocked") return all;
  return all.filter((t) => t.live && (!t.risky || allow.live));
}
/** Only what the API takes: name, description and input schema. */
export function apiTools(defs: ToolDef[]) {
  return defs.map(({ name, description, input_schema }) => ({ name, description, input_schema }));
}
