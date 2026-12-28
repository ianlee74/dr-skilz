import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Providers, ChatResult, ProviderId, RunHooks, Message } from "./providers.ts";
import type { CliRun } from "./cli.ts";
import type { RunEvent } from "../src/runlog.ts";
import { checkAttachments, isImage, safeNames, type Attachment } from "../src/attachments.ts";
import { inside, readFile, scriptTool, toolsFor, apiTools, mockFor, type Mock, type SuiteTool, type ToolCall, type ToolCtx } from "./tools.ts";
export { inside, cleanEnv, interpreter, runScript } from "./tools.ts";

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
  /** Live runs call real tools; mocked runs (every test run) answer web_fetch and declared tools from mocks. */
  mode?: "live" | "mocked";
  /** The suite's `tools:`. */
  tools?: SuiteTool[];
  /** The suite's default mocks and the case's own, which are checked first. */
  mocks?: { suite: Mock[]; case: Mock[] };
  /** Consent for risky tools (web_fetch, scripts) in live runs. */
  live?: boolean;
  /** The file a missing mock should be added to, for the error the model sees. */
  suiteFile?: string;
  /** Other skill folders the test names (relative to `root`), copied into the run as skills/<name>/ under `files`. */
  skills?: string[];
  /** The baseline: run the request with no skill at all (no system prompt, no skill files), to measure what the skill adds. */
  baseline?: boolean;
  /** The Run page's run id (#56): main keeps a Stop handle for it and streams its log back. */
  runId?: string;
  /** Files and images attached on the Run page (#56), base64. */
  attachments?: Attachment[];
};
/** Text attachments appended to the user's message. */
export function withTextAttachments(input: string, list: Attachment[]) {
  const texts = list.filter((a) => !isImage(a.mime));
  return (
    input +
    texts.map((a) => `\n\n<attachment name="${a.name.replace(/["\r\n<>]/g, "_")}">\n${Buffer.from(a.data, "base64").toString("utf8")}\n</attachment>`).join("")
  );
}
/**
 * Writes images into `attachments/` in a run's folder for Claude Code and Codex, with safe,
 * distinct names checked by `inside()`. Returns the names and absolute paths written.
 */
export function writeImages(dir: string, images: Attachment[]) {
  const names = safeNames(images.map((a) => a.name));
  const paths = images.map((a, i) => {
    const p = inside(dir, "attachments/" + names[i]);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, Buffer.from(a.data, "base64"));
    return p;
  });
  return { names, paths };
}
const imagesNote = (names: string[]) => `\n\nAttached images (in ./attachments/): ${names.join(", ")}. Open them with your file tools.`;
export type RunDeps = {
  fetch: typeof fetch;
  timeoutMs?: number;
  /** Stop (#56): aborts the model request, kills a CLI or a script, and rejects with an AbortError. */
  signal?: AbortSignal;
  /** The live log (#56). */
  onEvent?: (ev: RunEvent) => void;
};
export type CaseResult = ChatResult & { tools?: ToolCall[] | string[]; warnings?: string[] };
const SKIP = new Set([".git", "node_modules", "__pycache__", ".venv", "evals"]);
const MAX_SKILL_FILES = 200;
const MAX_FILE = 1_000_000;
/**
 * The text files of other skills a test names, as skills/<name>/<path>. Each folder must hold a SKILL.md;
 * dot files, evals/ and the usual tool folders are left out, and binary or large files are skipped.
 */
export function skillFiles(root: string, dirs: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of dirs) {
    const abs = path.resolve(root, d);
    if (!fs.existsSync(path.join(abs, "SKILL.md"))) throw Error(`The other skill ${d} isn't a skill folder: it has no SKILL.md.`);
    const name = path.basename(abs);
    let n = 0;
    const walk = (dir: string, rel: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith(".") || SKIP.has(e.name) || n >= MAX_SKILL_FILES) continue;
        const p = path.join(dir, e.name);
        const r = rel ? rel + "/" + e.name : e.name;
        if (e.isDirectory()) walk(p, r);
        else if (e.isFile() && fs.statSync(p).size <= MAX_FILE) {
          const buf = fs.readFileSync(p);
          if (buf.includes(0)) continue;
          out[`skills/${name}/${r}`] = buf.toString("utf8");
          n++;
        }
      }
    };
    walk(abs, "");
  }
  return out;
}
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
/**
 * The system prompt for a skill run. `tools` is "cli" for Claude Code and Codex (their own file
 * tools), or the names of the tools offered (`true` means read_file and run_script).
 */
export function skillSystem(files: Record<string, string>, tools: boolean | "cli" | string[]) {
  const others = Object.keys(files).filter((r) => r !== "SKILL.md" && !r.startsWith("evals/"));
  const names = tools === true ? ["read_file", "run_script"] : Array.isArray(tools) ? tools : [];
  const read = names.includes("read_file"),
    run = names.includes("run_script");
  const fileHint =
    tools === "cli"
      ? " They're in the current folder; open them with your file tools when needed."
      : read && run
        ? " Use read_file to open one and run_script to run a script."
        : read
          ? " Use read_file to open one."
          : "";
  const extra = names.filter((n) => n !== "read_file" && n !== "run_script");
  // Other skills a test copied in (skills/<name>/), which this skill may rely on.
  const deps = others.filter((r) => /^skills\/[^/]+\/SKILL\.md$/.test(r)).map((r) => r.split("/")[1]);
  const depHint = deps.length
    ? `\nOther skills are installed beside this one: ${deps.join(", ")}. When this skill relies on one, read skills/<name>/SKILL.md and follow it.`
    : "";
  return `You have decided to use this skill to handle the user's request. Follow it.

<skill>
${files["SKILL.md"] ?? ""}
</skill>
${others.length ? `\nOther files in the skill folder: ${others.join(", ")}.${fileHint}` : ""}${depHint}${extra.length ? `\nYou can also use these tools: ${extra.join(", ")}.` : ""}`;
}
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const ROUTE_NAME: Partial<Record<ProviderId, string>> = { "claude-code": "Claude Code", codex: "Codex", openai: "OpenAI", ollama: "Ollama" };
/** Why a run that needs tools or mocks can't go through this route. */
export function noToolsError(via: ProviderId) {
  const own = via === "claude-code" || via === "codex";
  return `Mocked tools need an Anthropic API key. This run would go through ${ROUTE_NAME[via] ?? via}, ${own ? "which uses its own tools" : "which has no tool support in Dr Skilz"}.`;
}
export async function runCase(providers: Providers, r: CaseRequest, deps: RunDeps = { fetch: globalThis.fetch }): Promise<CaseResult> {
  // Without the skill: a plain request with no system prompt and no skill files; declared tools and mocks still apply.
  if (r.baseline) return runCase(providers, { ...r, baseline: false, skills: [], kind: "prompt", files: { "": "" }, scripts: false }, deps);
  // Other skills go in first, so a test's fixture files (already in r.files) can replace their files.
  if (r.skills?.length && r.kind !== "prompt") r = { ...r, skills: [], files: { ...skillFiles(r.root, r.skills), ...r.files } };
  const effort = r.effort as "low" | "medium" | "high" | "xhigh" | "max" | undefined;
  const mode = r.mode ?? "mocked";
  const suiteTools = r.tools ?? [];
  const mocks = { suite: r.mocks?.suite ?? [], case: r.mocks?.case ?? [] };
  const needsTools = suiteTools.length > 0 || mocks.suite.length > 0 || mocks.case.length > 0;
  // Attachments (#56): text goes into the message on every route; images go as image content on
  // the API routes, and as files in the run's folder on Claude Code and Codex.
  const attached = checkAttachments(r.attachments);
  const images = attached.filter((a) => isImage(a.mime));
  const text = withTextAttachments(r.input, attached);
  const messages: Message[] = [{ role: "user", content: text, ...(images.length ? { images: images.map(({ mime, data }) => ({ mime, data })) } : {}) }];
  // Stop and the live log, only when the caller asked for them (the Run page); otherwise today's calls exactly.
  const hooks: RunHooks | undefined = deps.signal || deps.onEvent ? { signal: deps.signal, onEvent: deps.onEvent } : undefined;
  const chat = (req: Parameters<Providers["chat"]>[0]) => (hooks ? providers.chat(req, hooks) : providers.chat(req));
  /** A Claude Code or Codex run in `dir`, with images written into it. */
  const viaCli = (via: ProviderId, system: string, dir: string, run: CliRun) => {
    const w = images.length ? writeImages(dir, images) : null;
    const content = text + (w ? imagesNote(w.names) : "");
    const imageRun = w && via === "codex" ? { images: w.paths } : {};
    return providers.viaCli(via, { provider: r.provider, model: r.model, effort, system, messages: [{ role: "user", content }] }, { cwd: dir, ...run, ...imageRun, ...(hooks ?? {}) });
  };
  if (!needsTools) {
    // Today's paths, unchanged.
    if (r.kind === "prompt") {
      const system = Object.values(r.files)[0] ?? "";
      const via = images.length ? providers.route(r.provider, r.model) : r.provider;
      if (images.length && (via === "claude-code" || via === "codex")) {
        // A prompt has no folder: images get a temporary one the CLI can read.
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-run-"));
        try {
          return await viaCli(via, system, dir, { files: true });
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      return chat({ provider: r.provider, model: r.model, effort, system, messages });
    }
    const via = providers.route(r.provider, r.model);
    if (via === "claude-code" || via === "codex") {
      // The subscription tools read the skill's files themselves, in a temporary copy.
      const dir = workspaceCopy(r.root, r.files);
      try {
        const system = skillSystem(r.files, "cli");
        // Live tools (edits and commands) only with the Run page's consent, which sets both flags.
        return await viaCli(via, system, dir, { files: true, scripts: r.scripts, ...(r.scripts && r.live ? { live: true } : {}) });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    if (via !== "anthropic") return chat({ provider: r.provider, model: r.model, effort, system: skillSystem(r.files, false), messages });
  } else {
    const via = providers.route(r.provider, r.model);
    if (via !== "anthropic") throw Error(noToolsError(via));
  }
  const defs = toolsFor(r.kind, suiteTools, mode, { live: !!r.live });
  const names = defs.map((d) => d.name);
  const system = r.kind === "prompt" ? (Object.values(r.files)[0] ?? "") : skillSystem(r.files, names);
  if (r.kind === "prompt" && !defs.length) return { ...(await chat({ provider: r.provider, model: r.model, effort, system, messages })), tools: [] };
  const suiteFile = r.suiteFile ?? (r.kind === "prompt" ? path.basename(r.root) + ".evals.yaml" : "evals/cases.yaml");
  const warnings: string[] = [];
  const warned = new Set<string>();
  const dir = r.kind === "prompt" ? fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-run-")) : workspaceCopy(r.root, r.files);
  const ctx: ToolCtx = { dir, fetch: deps.fetch, timeoutMs: deps.timeoutMs, ...(deps.signal ? { signal: deps.signal } : {}) };
  try {
    const handler = async (name: string, input: Record<string, unknown>) => {
      const def = defs.find((d) => d.name === name);
      if (!def) throw Error("Unknown tool " + name);
      // A matching mock wins for every tool, built-in or declared.
      const m = mockFor(name, input, mocks.case, mocks.suite);
      if (m) {
        if (m.error !== undefined) throw Object.assign(Error(m.error), { mocked: true });
        return { output: m.result ?? "", mocked: true };
      }
      if (mode === "mocked") {
        if (name === "read_file") return readFile(dir, input);
        if (name === "run_script") {
          if (!r.scripts) throw Error("Running scripts is turned off for this test run.");
          return scriptTool(dir, input, deps.signal);
        }
        // Never falls through to a real call.
        const json = JSON.stringify(input);
        if (!warned.has(name + json)) {
          warned.add(name + json);
          warnings.push(`No mock for ${name} (${cut(json, 80)})`);
        }
        throw Error(`No mock for ${name} matches ${cut(json, 200)}. Add one under mocks: in ${suiteFile}.`);
      }
      if (!def.live) throw Error(`${name} has no live implementation.`);
      return def.live(input, ctx);
    };
    const req = { provider: r.provider, model: r.model, effort, system, messages };
    const res = hooks ? await providers.agent(req, apiTools(defs), handler, undefined, hooks) : await providers.agent(req, apiTools(defs), handler);
    return { ...res, ...(warnings.length ? { warnings } : {}) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
