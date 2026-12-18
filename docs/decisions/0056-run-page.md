# 0056: Run page

Issue #56. Five changes to the Run page: the controls line up, files and images can be attached, a live log shows each step with time, tokens and cost, **Stop** ends a run at once, and the open skill runs without its tools being silently denied.

## What was built
- **Alignment** (`src/style.css`, `RunView`): every control on the Model / Effort / Tools / Mocks from row is 30 px (`--run-control-h`), centred, Run/Stop at the right. `.run-form .field:first-child` also matched the Model field and stacked its label above the select (likely what the screenshot showed); it now uses `>`. The Tools group is named through `aria-labelledby`.
- **Stop**: the Run page sends a `runId`; main keeps an `AbortController` per run, `cancelRun` aborts it, and all runs abort on window close or quit. The signal reaches `spawnCli` (kills the process tree: `taskkill /T /F` on Windows, the process group elsewhere; rejects only after `close` so the temp copy can be removed), the Anthropic SDK, `json()`, the tool loop, `runScript` and `web_fetch`, all rejecting with one `AbortError`. Esc also stops. A stopped run's late answer and events are dropped.
- **Live log** (`src/runlog.ts`): `RunEvent`, `toolLine`, parsers for Claude Code `stream-json` and Codex `--json`. `spawnCli` reports whole lines through a `StringDecoder`. Events travel over the `runProgress` channel; the page shows a stats line ticking every second (time, tokens, ~cost or "cost unknown") and up to 500 rows, kept collapsed above the answer.
- **Attachments** (`src/attachments.ts`): Attach, drop or paste; up to 10 files (PNG/JPEG/GIF/WebP up to 5 MB, UTF-8 text up to 1 MB). The renderer sends base64, never paths. Text goes in as `<attachment>` blocks on every route; images as Anthropic image blocks, OpenAI `image_url`, Ollama `images`, or files in `attachments/` (safe, de-duplicated names) of the CLI's temp copy, plus `--image` on Codex.
- **Tests**: new `runlog` and `attachments` tests; cli, providers, runner and renderer tests cover pinned old CLI args, streaming, denials, abort (real children, `.cmd` shim), image shapes, alignment, Stop, log, consent and attachments.

## Decisions and why
- **Tests page and assistant chat unchanged**: every new field is optional; without them requests and CLI args are byte for byte today's, and tests pin both.
- **Consent covers every skill on Claude Code and Codex**, reversing part of 0030 ("only when something can actually run"): those CLIs can always edit and run commands, so `scripts/` doesn't decide the risk. After consent: Claude Code gets `Edit,Write,Bash`, `acceptEdits`, 30 turns; Codex `workspace-write`. The dialog says commands aren't confined to the temp copy. Turned down: sandboxing Bash and per-call approval (out of scope).
- **Denials are reported**: `permission_denials` and Codex sandbox blocks become warnings and `denied` rows, instead of failing silently (the named cause of item 5).
- **Claude Code streams only when asked** (`onEvent`), reading the last `result` line so the result is unchanged.
- **Not done**: streaming answer text, showing raw CLI events, normalising `roots` (conditional on reproducing "Open this skill first.", which wasn't), nested skills, binary attachments. Usage events update stats only; main re-checks attachment limits; removing a workspace from recent stops its run.

## Still to check by hand before merging
Item 5 wasn't reproduced (no CLI access, screenshots unseen). Check: **`acceptEdits` in print mode denies edits outside the temp copy** (else use `dontAsk` with `Edit(./**)`/`Write(./**)`); `--verbose` with `stream-json`; the `permission_denials` field; Codex `exec --image`; whether Claude Code without consent ever tries a refused tool (else nothing is reported); a real run's log, Stop leaving no process, images described on each route. Parsers skip unknown lines, so a run still finishes.
