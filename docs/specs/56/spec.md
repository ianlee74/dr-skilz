---
issue: 56
type: Feature
risk: high
files_touched:
  - src/app.tsx
  - src/style.css
  - src/runlog.ts
  - desktop/cli.ts
  - desktop/runner.ts
  - desktop/providers.ts
  - desktop/tools.ts
  - desktop/main.ts
  - desktop/preload.ts
  - tests/cli.test.mjs
  - tests/runner.test.mjs
  - tests/providers.test.mjs
  - tests/runlog.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - docs/decisions/0056-run-page.md
---

# Spec for #56: Run page UI

## Goal
Make the Run page a usable place to try a skill or prompt:
1. The controls line up.
2. Files and images can be attached to the request.
3. A live log shows what the run is doing, with elapsed time, tokens and estimated cost.
4. **Stop** cancels the run at once.
5. The open skill runs, unsaved edits included, without tools being silently denied.

## Scope
- **Alignment:** CSS for `.run-options` (`src/style.css`) plus small markup changes in `RunView` (`src/app.tsx`).
- **Run handle:** an optional `runId` on the `runCase` request.
  - Main keeps an `AbortController` per run.
  - A new `cancelRun` action aborts it.
  - A new IPC channel `runProgress` carries log events from main to the renderer. The preload exposes it as `drskilz.progress(fn)`.
- **Cancellation:** an `AbortSignal` passed through every layer:
  - `spawnCli` (which kills the process tree)
  - `Providers.json`, `Providers.chat`, `Providers.agent` and `Providers.viaCli`
  - `runScript` and `webFetch` in `desktop/tools.ts`
  - `runCase`
- **Live log:** a new shared module `src/runlog.ts` holds the `RunEvent` type and the pure parsers for Claude Code `stream-json` lines and Codex `--json` lines. `spawnCli` reports stdout line by line. The agent loop sends an event for each turn and each tool call.
- **Permissions:** new Claude Code and Codex flags in `desktop/cli.ts`, a new consent rule in `riskyTools`/`runOnce`, path normalisation in `checkRoot`/`register` (only if the reproduction shows a root mismatch), and denied tools surfaced as warnings.
- **Attachments:**
  - Picker, drop and paste on the Run page.
  - An `attachments` field on `CaseRequest`.
  - `images` on `Message`.
  - Delivery for each route (see the table under Behaviour).
- **Tests:** `tests/cli.test.mjs`, `tests/runner.test.mjs`, `tests/providers.test.mjs`, a new `tests/runlog.test.mjs`, and `tests/renderer.mjs`.
- **Docs:** `docs/design.md` § Running, and a new `docs/decisions/0056-run-page.md`.

## Non-goals
- Any change to the Tests page or the assistant chat. The Tests page's `runCase` call (`src/app.tsx:4565`) stays as it is. Every new `CaseRequest` and `CliRun` field is optional, and leaving it out gives today's behaviour, including today's exact Claude Code and Codex arguments. A Stop for test runs is not part of this work (the Tests page already has its own `testing.stop`).
- Streaming the answer text token by token. The answer still appears when the run ends. The log shows progress, not partial answers.
- Showing raw `stream-json` or Codex events.
- Per-call tool approval in the middle of a run. Consent stays once per skill per session (decision 0030).
- Running a nested skill: a `SKILL.md` in a subfolder of a folder workspace whose root has no `SKILL.md`. The placeholder at `src/app.tsx:5936` stays. If the item 5 reproduction shows this was the owner's case, raise it on the issue instead of widening this build.
- Sandboxing Bash. Claude Code's Bash and Codex's `workspace-write` start in the temporary copy but are not confined to it. Consent says so.
- PDFs, Office documents or other binary attachments. Saving attachments with the suite, or keeping them across app restarts.
- Tool support for OpenAI or Ollama.

## Behaviour

### 1. Control alignment (`RunView`, `src/style.css`)
- Every control in `.run-options` has the same outer height, `--run-control-h: 30px`:
  - the Model and Effort `select`s
  - the `.segmented` group, measured including its border
  - the Mocks from `select`
  - the Run/Stop button
- Inside the segmented group, each button is `height: 100%` with no vertical padding, so the group's border doesn't add height.
- The primary Run/Stop button gets `height: var(--run-control-h); padding: 0 14px`. This rule only applies inside `.run-options`, so other primary buttons are unchanged.
- `.run-options` uses `align-items: center`, `gap: 8px 16px` and `flex-wrap: wrap`.
- Each `.field.inline` uses `display: inline-flex; align-items: center; gap: 6px` with `margin: 0`. Its `span` label has `line-height: var(--run-control-h)` so label text and control text sit on one line.
- The Run/Stop button is pushed to the end of the row with `margin-left: auto`. When the row wraps at narrow widths, the button wraps with the last group.
- Markup: the `div.field.inline` wrapping the Tools segmented group stays a `div`, because a `label` can't wrap two buttons. Its visible "Tools" text is a `span` with `id="run-tools-label"`, and the group gets `aria-labelledby="run-tools-label"` in place of `aria-label="Tools"`. Its accessible name stays "Tools".

### 2. Run handle, progress channel and Stop

#### Main and preload
- `desktop/preload.ts` adds `progress: (fn) => ipcRenderer.on("runProgress", (_, id, ev) => fn(id, ev))`.
- The `runCase` action in `desktop/main.ts`:
  - When `a.runId` is a string, main creates an `AbortController`, stores it in `runs: Map<string, AbortController>`, and calls `runCase(providers, a, { fetch, signal, onEvent: (ev) => win.webContents.send("runProgress", a.runId, ev) })`.
  - The entry is deleted in `finally`.
  - Without `runId`, behaviour is unchanged.
- The new `cancelRun` action (`call("cancelRun", runId)`) aborts that controller. It is a no-op for unknown ids.
- When the window closes or the app is about to quit, main aborts every entry in `runs`.

#### What abort does at each layer
- **`spawnCli`:**
  - On abort it kills the whole tree.
  - On Windows it runs `taskkill /pid <pid> /T /F` (with `windowsHide`). This matters because `.cmd` shims run under `cmd.exe`, and `child.kill()` would orphan the real process.
  - Elsewhere it spawns with `detached: true` and sends `SIGTERM` to `-pid`, then `SIGKILL` 2 s later if the process hasn't closed.
  - The promise rejects with `Error("Stopped.")` and `name = "AbortError"`, but only after the child's `close` event (or after 3 s at most). That way the caller's `finally` `rmSync` doesn't hit locked files on Windows.
  - If the signal is already aborted, it rejects at once without spawning.
- **`Providers.json`:** uses `AbortSignal.any([AbortSignal.timeout(ms), signal])`. An abort rejects with the same `AbortError`, not the network-error text.
- **`Providers.chat` (Anthropic) and `Providers.agent`:** pass `{ signal }` as the SDK request option. `agent` also checks `signal.aborted` before each turn and before each tool call.
- **Tools:** `ToolCtx` gains `signal`. `runScript` kills its child on abort. `webFetch` links its own controller to the outer signal.
- **`runCase`:** passes the signal and `onEvent` down. Its existing `finally` blocks still remove the temporary copies.

#### Renderer (`runOnce`, `RunState`)
- `RunState` gains:
  - `runId?: string`
  - `log: RunEvent[]`
  - `usage: Usage`
  - `startedAt: number`
  - `stopped?: { ms: number }`
  - `attachments: Attachment[]` (see section 4)
- `runOnce` sets `runId = crypto.randomUUID()`, clears `log`, `usage` and `stopped`, and sends `runId` with `runCase`.
- One global `drskilz.progress` listener, registered at start-up:
  - It finds the `RunState` whose `runId` matches and appends the event. It ignores events for unknown or old ids.
  - `usage` events replace `st.usage`; they are running totals.
  - Each event triggers a redraw.
- While a run is busy, the Run button becomes **Stop** (class `danger`, same position and size). Clicking it:
  1. calls `cancelRun(runId)`
  2. sets `st.busy = false` and `st.stopped = { ms: elapsed }`
  3. appends a `note` event "Stopped by you."
  4. clears `st.runId`

  The UI changes at once and doesn't wait for main.
- When `call("runCase")` settles, `runOnce` first checks that `st.runId` is still the id it started. If it isn't (the run was stopped, or a newer run started), it drops the result or error silently. In that case its `finally` must not touch `busy` either, or a stopped run's late settle would clear the next run's state.
- Pressing **Esc** while the focus is inside the Run page and a run is busy works like Stop. When no run is busy, Esc keeps its existing meaning.
- Switching to another page or workspace doesn't stop the run, as today. Events keep landing in that workspace's `RunState`, and the page shows the live state when the user comes back.

### 3. Live log (`src/runlog.ts`, `desktop/cli.ts`, `desktop/providers.ts`)

#### The event type
```ts
export type RunEvent = {
  t: number;            // ms since the run started
  kind: "status" | "tool" | "tool-error" | "text" | "usage" | "denied" | "note";
  text: string;         // one line, already cut to 300 chars
  usage?: { input: number; output: number; cacheRead?: number }; // running totals, on "usage"
};
```
`src/runlog.ts` has no runtime imports, so main, the renderer and `node --test` can all load it. It exports:
- `claudeStreamEvents(line, t)` and `codexEvents(line, t)`. Each returns `RunEvent[]` and ignores lines it can't parse.
- `ClaudeTotals`, a small accumulator that sums per-turn usage from assistant messages.
- `toolLine(name, input)`. It formats a tool call as one line, for example `Read SKILL.md`, `Bash: python scripts/x.py`, `Grep "TODO" in src`.

#### `spawnCli`
- Gains an optional `onLine(line, stream)`. Stdout is split on `\n` with a carry-over buffer, through a `StringDecoder("utf8")`, so a multi-byte character split across chunks is never broken.
- `out` is still collected in full and returned as today.

#### What is live on each route

| Route | Live events | Tokens shown live | Cost |
|---|---|---|---|
| Claude Code | `--output-format stream-json` (needs `--verbose` in print mode; verify by hand). `system`/`init` → status "Claude Code started (model)". Each assistant `tool_use` → `tool`. `tool_result` with `is_error` → `tool-error`. Assistant text → `text` (first line, cut). Each assistant message's `usage` → `usage` (running sum). | yes, per turn | estimated from the profile's pricing on every `usage` event |
| Codex | `--json` (already used). `item.started`/`item.completed`: `command_execution` → `tool` "Ran: <cmd>" (failed exit → `tool-error`), `file_change` → `tool` "Edited <path>", `agent_message` → `text`, `reasoning` → status "Thinking…". `turn.completed` → `usage`. `error`/`turn.failed` → `tool-error`. | at the end of each turn | estimated |
| Anthropic API (skill runs and prompts with tools: `agent`) | status "Turn n" before each request. After each response, `usage` (running sum). Each tool call → `tool` with `toolLine`, plus "(mocked)" for mock answers. Tool errors → `tool-error`. | per turn | estimated |
| Anthropic API (prompt with no tools: `chat`), OpenAI, Ollama | status "Waiting for <route>…" at the start. `usage` at the end. | at the end only | estimated, at the end |

- **Claude Code result:** the final result event replaces today's single JSON object. `claudeCode` switches to `stream-json` and takes the last line with `type: "result"` as today's `j`, so the returned `ChatResult` is unchanged. If no result line arrives, it falls back to the existing error text.
- **Renderer, while busy:** the spinner line is replaced by a **run panel**:
  - A stats line, updated every second by a 1 s interval that runs only while some `RunState` is busy: `Running on <model> · 12.4 s · 3.2K tokens · ~$0.04`. Tokens and cost show "—" until the first `usage` event. When the profile has no pricing, cost shows "cost unknown".
  - A log list (`.run-log`, `role="log"`, `aria-live="polite"`) with one row per event: `+mm:ss` and the text, with `tool-error` and `denied` rows coloured as warnings.
  - The list keeps its last 500 events. It auto-scrolls to the bottom unless the user has scrolled up.
- **After the run:**
  - The log stays visible above the answer as a collapsed `<details>` titled "Log (n events)".
  - The `run-meta` line keeps today's format.
  - For a stopped run, the panel shows `Stopped after 12.4 s · 3.2K tokens · ~$0.04` (the stats so far), and the log is left open.

### 4. Attachments (`RunView`, `CaseRequest.attachments`, `Message.images`)

#### UI
- An **Attach** button (Paperclip icon) sits on the Input label row, at the right. It opens a hidden `<input type="file" multiple>`.
- Files can also be dropped on the textarea, and images can be pasted into it.
- The renderer reads each file's bytes (`File.arrayBuffer()`); main never receives a path from the renderer.
- Each attachment shows as a chip under the textarea: an icon (image or file), the name, the size, and a × button whose accessible name is "Remove <name>".

#### Accepted types and limits

| Kind | Rule | Limit |
|---|---|---|
| Image | MIME `image/png`, `image/jpeg`, `image/gif`, `image/webp` | 5 MB each |
| Text | any other file whose bytes have no NUL and decode as UTF-8 | 1 MB each |
| Anything else | rejected: "<name> isn't a text file or a PNG, JPEG, GIF or WebP image." | — |

- At most 10 attachments. More gives "You can attach up to 10 files."
- Over a size limit gives "<name> is larger than 5 MB." or "…1 MB.".
- Rejections show as a `p.warn` under the chips, and the accepted files are still added.

#### Delivery
`CaseRequest.attachments?: { name: string; mime: string; data: string /* base64 */ }[]`. In `runCase`:
- **Text attachments, every route:** appended to the user message as `\n\n<attachment name="…">\n…\n</attachment>`.
- **Images, Anthropic API (`chat` and `agent`):** `Message.images?: { mime; data }[]`. The user message becomes content blocks: one `image` block (base64 source) per image, then the text.
- **Images, OpenAI:** a content array with `image_url` data URLs.
- **Images, Ollama:** the message's `images: [base64]`.
- If the provider rejects images, its error is shown as is, after "This model may not accept images: ".
- **Images, Claude Code and Codex:**
  - Images are written to `attachments/<name>` inside the run's temporary copy. Names pass through `inside()`, characters other than letters, digits, `.`, `-` and `_` become `_`, and duplicates get `-2`, `-3` and so on.
  - The prompt gets `Attached images (in ./attachments/): a.png, b.jpg. Open them with your file tools.`
  - Codex also gets `--image <abs path>` for each image (verify the flag by hand).
  - Prompt-kind runs on a CLI route, which today have no workspace, get a temporary folder with `files: true` when they have images.
- `transcript()` ignores `images`.
- Attachments stay in `RunState` until they are removed or the app quits. They are not saved in the session snapshot.
- `runContext` (the assistant's view of the last run) lists attachment names only.

### 5. Permissions: running the open skill

**Step zero.** Reproduce the failure on both Claude Code and Codex with a skill whose instructions write a file and run a command, and record the exact error in `docs/decisions/0056-run-page.md`. The changes below go in whatever the cause turns out to be.

1. **Unsaved edits.** `runOnce` already sends the editor text of open documents (`snapshotFiles`, `src/app.tsx:1369`). A renderer test now proves this.
2. **Root check (only if step zero shows "Open this skill first.").** If the cause is a root mismatch, key `roots` in `desktop/main.ts` by a normalised path:
   - `path.resolve`
   - trailing separators removed
   - lower-cased on Windows and macOS

   Before changing it, audit every use of `roots`: `register` (`main.ts:99`), the "Open this file first." check (about line 118), `checkRoot`, the session-restore loop (`main.ts:321-323`) and the `kind` action (about line 506). The paths the renderer sends must keep working. If step zero doesn't show this error, leave `roots` alone.
3. **Claude Code tools** (`claudeCode`). The new flags apply only when a new optional `CliRun.live` field is `true`. Only the Run page sets it, and only after consent; it maps to `runCase`'s `scripts && live`.
   - **Without `live`:** today's arguments, byte for byte. The Tests page, the assistant chat and Run without consent all get `Read,Glob,Grep` with `dontAsk` and `--max-turns 12`.
   - **With `live`:**
     - `--tools Read,Glob,Grep,Edit,Write,Bash`
     - `--allowedTools Read,Glob,Grep,Bash`
     - `--permission-mode acceptEdits`, so edits inside the working folder (the temporary copy) are accepted and edits outside it are denied
     - `--max-turns 30`

     Verify `acceptEdits` behaviour in print mode by hand. If it doesn't deny edits outside the working folder, fall back to `dontAsk` with path-scoped `Edit(./**)` and `Write(./**)` rules.
   - **Streaming:** `stream-json --verbose` is used only when `CliRun.onEvent` is passed. Without it, `--output-format json` and today's parsing stay.
   - **Codex:** `--sandbox workspace-write` when `CliRun.live` is set, and today's rule (`files && scripts`) otherwise.

   Edit, Write and Bash sit behind the same consent on both routes. Without consent, a write or command the model tries is denied, and the denial shows as a warning (point 5).
4. **Consent.** `riskyTools` returns `scripts: ["Bash"]` for the Claude Code route and `["shell commands"]` for the Codex route for every skill or folder, not only when `scripts/` exists. When consent is given, `runCase` passes `scripts: true, live: true` to `viaCli` as `CliRun.live`. The dialog text for the CLI routes:
   - Title: "Let this run use live tools?"
   - Detail: "<Claude Code|Codex> can edit files and run commands on this computer. It starts in a temporary copy of the skill folder and its file changes there are thrown away, but commands aren't confined to that folder. This isn't a security sandbox: only allow skills you trust."
   - Buttons: unchanged (Cancel / Run without live tools / Allow live tools).
   - The Anthropic API dialog text is unchanged.
5. **Denials are surfaced.**
   - **Claude Code:** the `result` event's `permission_denials` (verify the field name by hand) become `warnings`, formatted as `Claude Code wasn't allowed to use <tool> (<toolLine>). Choose "Allow live tools" to let it.` When the run had consent, the end of the warning becomes `It's outside what Dr Skilz allows.` Each denial is also a `denied` log event.
   - **Max turns:** `subtype: "error_max_turns"` becomes the error "Claude Code stopped after 30 turns without finishing."
   - **Codex:** a `command_execution` that fails with a sandbox denial becomes a `denied` log event.
   - The Run page already renders `warnings`. The CLI hint "doesn't report its tool calls" changes to "<route> doesn't report its tool calls in detail; see the log."
6. **Prompts** (kind `prompt`) on CLI routes still run with no tools. That's unchanged and is not a permission failure.

## Edge cases
- **Stop clicked twice, or after the result arrived:** `cancelRun` with a finished id is a no-op. The UI ignores the second click because the button is already Run again.
- **Stop during the consent dialog:** there's no run yet, so the dialog's Cancel covers it. Stop only appears once `busy` is true.
- **Stop while a mocked script or `web_fetch` is running:** the signal kills or aborts it, the agent loop doesn't start another turn, and `runCase` rejects with `AbortError`.
- **Process already exited when Stop arrives:** `taskkill` fails quietly, and errors from the kill path are swallowed.
- **App quit mid-run:** every controller is aborted, and the temporary copies are removed in `finally`. A run killed by the OS may leave a `drskilz-*` temp folder behind, which is acceptable.
- **A malformed or partial JSON line in a stream:** skipped. A final line without a newline is flushed on `close`.
- **More than 500 events:** the oldest are dropped from the view. Running totals are unaffected.
- **Model without pricing:** "cost unknown". A model without an effort list: no Effort control, and the row still aligns.
- **Mocked mode adds a "Mocks from" select:** it shares the control height. When the row wraps, every wrapped line still aligns.
- **Attachment named `../x.png` or `CON.txt`:** sanitised, then checked by `inside()`. Windows device names get a `_` prefix.
- **Same attachment added twice:** kept twice, with a de-duplicated file name on CLI routes.
- **Attachments on a mocked run:** delivered the same way. Mocks don't affect them.
- **Workspace closed mid-run:** its `RunState` is dropped. Late events and results find no matching id and are ignored.
- **Two workspaces running at once:** each has its own `runId`. Events are routed by id.

## Tests
- **`tests/runlog.test.mjs` (new):**
  - `claudeStreamEvents` on recorded sample lines: `init`, assistant `tool_use` (Read, Bash), `tool_result` with an error, assistant text, `result` with `permission_denials`. Also running usage sums, and garbage lines ignored.
  - `codexEvents` on `item.started`/`item.completed` for `command_execution` (ok and failed), `file_change`, `agent_message`, `turn.completed`, `error`.
  - `toolLine` formatting and the 300-character cut.
- **`tests/cli.test.mjs`:**
  - `claudeCode` and `codex` with no `live` and no `onEvent` give exactly today's args (pinned list). This guards the Tests page and the assistant chat.
  - With `onEvent`: `stream-json` and `--verbose`. With `live`: `Edit,Write,Bash`, `acceptEdits`, `--max-turns 30`.
  - A fake `Spawner` that calls `onLine` for each line ends up with the same `ChatResult` as before.
  - `permission_denials` become warnings, with the consent and no-consent wording.
  - `error_max_turns` gives the new message.
  - `codex` with `live` → `workspace-write`, and `--image` for image attachments.
  - `spawnCli` with a real child (`node -e` that prints lines slowly):
    - `onLine` gets whole lines, including a split multi-byte character.
    - Aborting rejects with `AbortError` after `close`.
    - On Windows, a `.cmd` shim's grandchild is gone after abort (check its PID with `process.kill(pid, 0)`).
- **`tests/runner.test.mjs`:**
  - `runCase` with `onEvent` on the Anthropic agent path (fake providers) sends `status`, `tool` and `usage` events in order.
  - An aborted signal mid-tool-call stops before the next turn and removes the temporary folder.
  - Text attachments are appended to the message.
  - Images become `Message.images` on API routes, and become `attachments/<name>` files in the CLI workspace (fake `viaCli` checks `cwd`), with sanitised and de-duplicated names.
  - Without the new fields, requests and results equal today's (guarding the Tests page).
- **`tests/providers.test.mjs`:**
  - `json()` aborted by the signal rejects with `AbortError`.
  - `chat` with images builds Anthropic image blocks, OpenAI `image_url` parts and Ollama `images`.
- **`tests/renderer.mjs`** (stub gains `progress: (f) => (window.runProgress = f)` and a `cancelRun` that records its id; the `runCase` stub can be held open):
  - **Alignment:** the bounding boxes of the Model select, the Effort select, the Tools group and the Run button share the same `top` and `height` (±1 px). Run this in Live and Mocked modes.
  - **Live log:** while `runCase` is pending, pushing `runProgress` events shows log rows and updates the stats line (tokens and `~$`).
  - **Stop:** the button reads Stop while busy. Clicking it calls `cancelRun` with the run's id, the page shows "Stopped after", and a late result from the held stub is ignored.
  - **Unsaved edits:** an edit in the open `SKILL.md` that isn't saved reaches the `runCase` stub's `files`.
  - **Attachments:** adding files through the file input shows chips. An oversized file and a binary file show the two warnings. Remove deletes a chip. `runCase` receives `attachments` with base64 data.
  - **Consent:** a Claude Code-routed skill with no `scripts/` asks for consent with the new CLI wording.
- `npm test`, `npm run build` and `npm run test:renderer` pass. `npm run test:desktop` runs up to the known clipboard failure.
- **By hand** (record in the decision file):
  - On Claude Code and Codex: a real run shows a live log, Stop kills the process (Task Manager shows no `claude`/`node` leftover), denials appear as warnings, and an image attachment is described correctly.
  - The Anthropic API with an image.
  - The exact flags: `--verbose`, `permission_denials`, `acceptEdits`, Codex `--image`.

## Risks
- **Security (highest):**
  - Consent now offers edits and Bash, or `workspace-write`, for every skill on CLI routes, not only skills with `scripts/`. Edits stay inside the temporary copy if `acceptEdits` behaves as documented, but Bash is not confined. This reverses part of decision 0030 ("only when something can actually run"), so the decision file must record why.
  - Without consent nothing changes, so a skill that needs to write or run commands still can't. The difference is that it now says so in a warning.
  - If `acceptEdits` in print mode doesn't deny edits outside the working folder, the fallback in Behaviour 5.3 is required before merging.
- **CLI output formats:** `stream-json` event shapes and the Codex item types are not stable interfaces. The parsers ignore what they don't know, so the run still finishes even if the log is thin. The result-line fallback keeps today's error text.
- **Process-tree kill on Windows:** `taskkill /T` relies on parent links. A process that re-parents itself could survive. The test checks the shim case.
- **Size of the change:** five features touch the run path that the Tests page and the assistant chat also use. Every new field is optional. A runner test pins today's results for requests without them, and a cli test pins today's CLI args.
- **Existing renderer cases:** the Run page cases (`tests/renderer.mjs` around lines 1834-1923) will meet the new CLI consent dialog and the changed hint text. Update them in the same phase. The build goes in four separately committed phases, so a later phase can be dropped without undoing an earlier one.
- **Memory:** a 5 MB image becomes about 6.7 MB of base64, sent over IPC on each run. Ten of them is acceptable for a desktop app but not free, which is why the limits exist.
- **Unverified cause of item 5:** if the reproduction shows something else (for example the nested-skill case), the fixes above still go in, but item 5 might stay open. Say so on the issue.
