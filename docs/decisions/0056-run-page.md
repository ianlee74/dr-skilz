# 0056: Run page

Issue #56. Five changes to the Run page: the controls line up, files and images can be attached, a live log shows each step with time, tokens and cost, **Stop** ends a run at once, and the open skill runs without its tools being silently denied.

## What was built
- **Alignment** (`src/style.css`, `RunView`): every control on the Model / Effort / Tools / Mocks from row is 30 px tall (`--run-control-h`) and centred on one line, with Run/Stop at the right end. The real cause of the screenshot's misalignment was `.run-form .field:first-child`, meant for the Input field, which also matched the Model field (the first child of `.run-options`) and stacked its label above the select. The rule now uses `>`. The Tools group is named through `aria-labelledby`.
- **Run handle and Stop**: the Run page sends a `runId` with `runCase`. Main keeps an `AbortController` per run (`runs` in `desktop/main.ts`), `cancelRun` aborts it, and every run is aborted when the window closes or the app quits. The signal reaches `spawnCli` (which kills the process tree: `taskkill /T /F` on Windows, the process group elsewhere, and rejects only after the process closes so the temporary copy can be removed), the Anthropic SDK calls, `json()` for OpenAI and Ollama, `runScript` and `web_fetch`. Every layer rejects with the same `AbortError` ("Stopped."). The renderer changes at once and drops a stopped run's late answer and events. Esc stops a busy run while the focus is on the Run page.
- **Live log** (`src/runlog.ts`, shared by main, the renderer and the tests): the `RunEvent` type, `toolLine`, and parsers for Claude Code `stream-json` and Codex `--json` lines. `spawnCli` reports whole lines (through a `StringDecoder`, so a character split across chunks survives). The Anthropic tool loop sends `Turn n`, running usage and each tool call. Plain chats send "Waiting for …" and the usage at the end. Events go to the renderer over the `runProgress` IPC channel. The page shows a stats line (`Running on <model> · 12.4 s · 3.2k tokens · ~$0.04`, ticking every second) and a log of up to 500 rows, kept collapsed above the answer afterwards.
- **Permissions**: see "Item 5" below.
- **Attachments**: see `docs/design.md` § Running.

## Decisions and why
- **The Tests page and the assistant chat are unchanged.** Every new `CaseRequest`, `RunDeps` and `CliRun` field is optional, and without them `runCase` calls the providers with exactly the same arguments, and `claudeCode`/`codex` build exactly the same command lines. Tests pin both.
- **Claude Code streams only when the Run page asks.** With `onEvent` it runs `--output-format stream-json --verbose` and reads the last `result` line, so the returned result is the same as with `json`. Without it, today's `json` parsing stays.
- **Consent now covers edits and commands for every skill on Claude Code and Codex.** This reverses part of decision 0030 ("only when something can actually run"): Claude Code and Codex can always edit files and run commands, so whether the skill has `scripts/` doesn't decide what's at risk. After consent, Claude Code gets `--tools Read,Glob,Grep,Edit,Write,Bash`, `--allowedTools Read,Glob,Grep,Bash`, `--permission-mode acceptEdits` and `--max-turns 30`. Codex gets `--sandbox workspace-write`. Without consent the read-only tools stay, as before. The dialog says that commands aren't confined to the temporary copy.
- **Denials are reported, not dropped.** On the Run page, Claude Code's `permission_denials` become warnings (with a "Choose Allow live tools" hint, or "outside what Dr Skilz allows" after consent) and `denied` log rows. A Codex command its sandbox blocks becomes a `denied` row. Running out of turns gives "Claude Code stopped after N turns without finishing."
- **Roots aren't normalised.** The spec made this conditional on reproducing "Open this skill first." That wasn't reproduced (see below), so `roots` in `main.ts` is unchanged.
- **The answer isn't streamed** token by token, and raw CLI events aren't shown: the log shows progress and stats.

## Item 5: what was and wasn't verified
The build ran unattended without access to the Claude Code or Codex command-line tools or to the issue's screenshots, so step zero (reproducing the failure) **wasn't done**. The changes above go in for the likely cause the intent names: on Claude Code the Run page offered only `Read,Glob,Grep` (plus `Bash` with consent, and only when the skill had `scripts/`) under `dontAsk`, so any write or other tool was silently denied. Codex ran `read-only` under the same two conditions.

Still to check by hand before merging:
- Run a skill that writes a file and runs a command on Claude Code and on Codex, with and without consent, and note the exact error the owner saw. If it's "Open this skill first.", normalise `roots` (spec, Behaviour 5.2). If it's a nested skill (a `SKILL.md` in a subfolder of a folder workspace), that's out of scope and needs its own issue.
- **`acceptEdits` in print mode must deny edits outside the working folder** (the temporary copy). If it doesn't, switch to `dontAsk` with `Edit(./**)` and `Write(./**)` rules. This is the security-relevant check.
- `--verbose` is needed with `stream-json` in print mode, and the result's field is `permission_denials` (with `tool_name` and `tool_input`).
- Codex accepts `--image <path>` on `exec` (each `--image` is followed by another flag, so it never takes the prompt's `-`).
- A real run shows a live log; Stop leaves no `claude`/`node`/`codex` process in Task Manager; an image attachment is described correctly on Claude Code, Codex and the Anthropic API.

The parsers ignore lines and fields they don't know, so if an event shape differs the log is thinner but the run still finishes.
