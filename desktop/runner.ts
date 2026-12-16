import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import type { Providers, ChatResult, ProviderId } from "./providers.ts";

export type CaseRequest = {
  root: string;
  kind: "skill" | "prompt" | "folder";
  provider: ProviderId;
  model: string;
  effort?: string;
  input: string;
  /** Current text of the skill's files, including uncommitted edits. */
  files: Record<string, string>;
  scripts: boolean;
};
const SKIP = new Set([".git", "node_modules", "__pycache__", ".venv", "evals"]);
const MAX_OUT = 20_000;
/** A fresh copy of the skill folder with the current edits written over it. */
export function workspaceCopy(root: string, files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-run-"));
  fs.cpSync(root, dir, { recursive: true, filter: (src) => !SKIP.has(path.basename(src)) });
  for (const [rel, text] of Object.entries(files)) {
    const p = inside(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  }
  return dir;
}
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
export async function runScript(dir: string, rel: string, args: string[] = [], stdin = "", timeout = 30_000): Promise<string> {
  const file = inside(dir, rel);
  if (!fs.existsSync(file)) throw Error(`${rel} doesn't exist.`);
  const [cmd, base] = interpreter(file);
  return new Promise((resolve) => {
    const child = spawn(cmd, [...base, ...args.map(String)], { cwd: dir, env: cleanEnv(), windowsHide: true });
    let out = "",
      err = "";
    const cap = (s: string, d: Buffer) => (s.length < MAX_OUT ? s + d.toString() : s);
    child.stdout.on("data", (d) => (out = cap(out, d)));
    child.stderr.on("data", (d) => (err = cap(err, d)));
    const timer = setTimeout(() => child.kill(), timeout);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve(`Couldn't start ${cmd}: ${e.message}`);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const status = signal ? `stopped after ${timeout / 1000}s` : `exit code ${code}`;
      resolve(`[${status}]\n${out.slice(0, MAX_OUT)}${err ? "\n[stderr]\n" + err.slice(0, MAX_OUT) : ""}`);
    });
    child.stdin.end(stdin);
  });
}
export function skillSystem(files: Record<string, string>, tools: boolean | "cli") {
  const others = Object.keys(files).filter((r) => r !== "SKILL.md" && !r.startsWith("evals/"));
  return `You have decided to use this skill to handle the user's request. Follow it.

<skill>
${files["SKILL.md"] ?? ""}
</skill>
${others.length ? `\nOther files in the skill folder: ${others.join(", ")}.${tools === "cli" ? " They're in the current folder; open them with your file tools when needed." : tools ? " Use read_file to open one and run_script to run a script." : ""}` : ""}`;
}
const TOOLS = [
  {
    name: "read_file",
    description: "Read a file from the skill folder.",
    input_schema: { type: "object" as const, properties: { path: { type: "string", description: "Path relative to the skill folder" } }, required: ["path"] },
  },
  {
    name: "run_script",
    description: "Run a script from the skill folder and get its output.",
    input_schema: {
      type: "object" as const,
      properties: {
        path: { type: "string", description: "Path relative to the skill folder, for example scripts/parse.py" },
        args: { type: "array", items: { type: "string" } },
        stdin: { type: "string" },
      },
      required: ["path"],
    },
  },
];
export async function runCase(providers: Providers, r: CaseRequest): Promise<ChatResult & { tools?: string[] }> {
  const effort = r.effort as "low" | "medium" | "high" | "xhigh" | "max" | undefined;
  if (r.kind === "prompt") {
    const system = Object.values(r.files)[0] ?? "";
    return providers.chat({ provider: r.provider, model: r.model, effort, system, messages: [{ role: "user", content: r.input }] });
  }
  const via = providers.route(r.provider, r.model);
  const messages = [{ role: "user" as const, content: r.input }];
  if (via === "claude-code" || via === "codex") {
    // The subscription tools read the skill's files themselves, in a temporary copy.
    const dir = workspaceCopy(r.root, r.files);
    try {
      const system = skillSystem(r.files, "cli");
      return await providers.viaCli(via, { provider: r.provider, model: r.model, effort, system, messages }, { cwd: dir, files: true, scripts: r.scripts });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const useTools = via === "anthropic";
  const system = skillSystem(r.files, useTools);
  if (!useTools) return providers.chat({ provider: r.provider, model: r.model, effort, system, messages });
  const dir = workspaceCopy(r.root, r.files);
  try {
    return await providers.agent({ provider: r.provider, model: r.model, effort, system, messages }, TOOLS, async (name, input) => {
      const rel = String(input.path ?? "");
      if (name === "read_file") return fs.readFileSync(inside(dir, rel), "utf8").slice(0, 100_000);
      if (name === "run_script") {
        if (!r.scripts) throw Error("Running scripts is turned off for this test run.");
        return runScript(dir, rel, Array.isArray(input.args) ? (input.args as string[]) : [], String(input.stdin ?? ""));
      }
      throw Error("Unknown tool " + name);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
