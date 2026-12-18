# Plan for #56: Run page UI

The work is in four phases. Commit at the end of each phase, so any later phase can be dropped without undoing an earlier one. Every step ends with `npm test` still passing.

## Phase 1: Alignment
1. **Control height and row layout.**
   - Files: `src/style.css`, `src/app.tsx` (`RunView`).
   - Work:
     - Add `--run-control-h: 30px` and give every control in `.run-options` that height: the selects, the `.segmented` group (border included, inner buttons `height: 100%` with no vertical padding) and the primary button (padding `0 14px`, only inside `.run-options`).
     - Use `inline-flex` with centred alignment for `.field.inline`, and set the label `line-height` to the control height.
     - Push the button to the end with `margin-left: auto`.
     - Change the Tools group to use `aria-labelledby`.
   - Check:
     - New `tests/renderer.mjs` case: the bounding boxes have equal `top` and `height` (±1 px), in Live and Mocked modes and with and without Effort.
     - Look at it by hand in the light and dark themes, and at a narrow width.

## Phase 2: Run handle, Stop and live log
2. **Shared log module.**
   - Files: `src/runlog.ts` (new), `tests/runlog.test.mjs` (new).
   - Work: add the `RunEvent` type, `toolLine`, `claudeStreamEvents`, `codexEvents` and the `ClaudeTotals` accumulator. The module has no runtime imports.
   - Check: `node --test tests/runlog.test.mjs` passes on the recorded sample lines.
3. **`spawnCli` line streaming and abort.**
   - Files: `desktop/cli.ts`, `tests/cli.test.mjs`.
   - Work:
     - Add `onLine` and `signal` to the `Spawner` options.
     - Split lines with a `StringDecoder` and a carry-over buffer, and flush the last line on close.
     - Tree kill: `taskkill /pid /T /F` on Windows, `detached` plus `-pid` signals elsewhere.
     - Reject with `AbortError` only after `close` (3 s at most).
   - Check: the real-child tests (slow line printer; abort; on Windows, no grandchild left after aborting a `.cmd` shim).
4. **Claude Code and Codex parsing.**
   - Files: `desktop/cli.ts`, `tests/cli.test.mjs`.
   - Work:
     - Add optional `onEvent` and `signal` to `CliRun`.
     - When `onEvent` is passed, switch `claudeCode` to `--output-format stream-json --verbose` and take the last `result` line. Without it, keep `json` and today's parsing.
     - Send `codex` lines to `codexEvents` when `onEvent` is passed.
   - Check:
     - A pinned-args test shows that without the new fields the args are exactly today's.
     - The fake-spawner tests give the same `ChatResult` as before, plus the expected events.
     - Run one real `claude -p` by hand to confirm whether `--verbose` is needed.
5. **Abortable API calls and agent events.**
   - Files: `desktop/providers.ts`, `desktop/tools.ts`, `tests/providers.test.mjs`.
   - Work:
     - `json()` uses `AbortSignal.any`.
     - Pass `signal` to the SDK calls in `chat` and `agent`.
     - `agent` checks `signal.aborted` before each turn and tool call, and sends `status`, `usage`, `tool` and `tool-error` events through a new optional `onEvent` argument.
     - `viaCli` forwards `signal` and `onEvent`.
     - `ToolCtx.signal` reaches `runScript` (kill) and `webFetch` (linked controller).
   - Check: the provider tests for abort and the event order.
6. **`runCase` plumbing.**
   - Files: `desktop/runner.ts`, `tests/runner.test.mjs`.
   - Work: `RunDeps` gains `signal` and `onEvent`. Pass them to `chat`, `viaCli` and `agent`. The temporary folders are still removed on abort.
   - Check:
     - A runner test aborts in the middle of a tool call and checks the temporary folder is gone.
     - A "no new fields gives today's results" test.
7. **Main and preload.**
   - Files: `desktop/main.ts`, `desktop/preload.ts`.
   - Work:
     - Keep `runs: Map<runId, AbortController>`.
     - When there is a `runId`, `runCase` sends `runProgress`.
     - Add the `cancelRun` action.
     - Abort every run on window close and before-quit.
     - The preload exposes `progress(fn)`.
   - Check: `npm run build` (tsc and esbuild) passes.
8. **Renderer: run panel and Stop.**
   - Files: `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
   - Work:
     - Add the new `RunState` fields and the global `progress` listener (routed by id, last 500 events).
     - Add the 1 s ticker, which runs only while some run is busy.
     - Replace the spinner with the stats line and the `.run-log` list.
     - The Run button turns into Stop (`danger`) while busy, and Esc does the same.
     - Show the "Stopped after …" state.
     - Ignore stale results: when the id is stale, `finally` must not touch `busy` either.
     - Keep the collapsed log after the run.
   - Check:
     - Renderer cases for the live log, Stop (`cancelRun` gets the id; a late result is ignored) and the stats text.
     - Run `npm run test:renderer`.
   - Commit Phase 2.

## Phase 3: Permissions
9. **Reproduce item 5.**
   - Files: `docs/decisions/0056-run-page.md` (new; notes only at this point).
   - Work:
     - On Claude Code and Codex, run a skill that writes a file and runs a command, both with and without consent.
     - Also try a root whose case differs from how it was opened.
     - Record the exact errors.
   - Check: the cause is written down. If it's the nested-skill case (a non-goal), comment on the issue before going further.
10. **Root normalisation (only if step 9 showed "Open this skill first.").**
    - Files: `desktop/main.ts`.
    - Work:
      - Audit every use of `roots` first: `register`, the "Open this file first." check, `checkRoot`, session restore (`main.ts:321-323`) and the `kind` action.
      - Then add a `normRoot()` helper and use it at all of them.
      - Skip this step if step 9 shows a different cause.
    - Check: build, then by hand reopen a skill through a differently-cased path and Run it.
11. **CLI flags, consent and denials.**
    - Files: `desktop/cli.ts`, `src/app.tsx` (`riskyTools`, `runOnce` dialog text, CLI hint), `tests/cli.test.mjs`, `tests/renderer.mjs`.
    - Work:
      - Add a new optional `CliRun.live`, set only from the Run page after consent.
      - With it, Claude Code gets `--tools` with `Edit,Write,Bash`, `--permission-mode acceptEdits` and `--max-turns 30`, and Codex gets `workspace-write`. Without it, today's args stay.
      - Update the existing Run page renderer cases (about lines 1834-1923) for the new dialog and hint text.
      - `permission_denials` and `error_max_turns` give the new warning and error text, plus `denied` events.
      - `riskyTools` offers Bash or shell commands for every skill on CLI routes, with the new dialog wording.
    - Check:
      - cli tests for the args and warnings.
      - The renderer consent case (a skill with no `scripts/` on the Claude Code route).
      - The unsaved-edit renderer case.
      - By hand: confirm that `acceptEdits` denies a write outside the temporary copy. If it doesn't, switch to `dontAsk` with `Edit(./**)` and `Write(./**)`.
    - Commit Phase 3.

## Phase 4: Attachments
12. **Request shapes and delivery.**
    - Files: `desktop/providers.ts` (`Message.images`; Anthropic image blocks in `chat` and `agent`; OpenAI `image_url`; Ollama `images`), `desktop/runner.ts` (`CaseRequest.attachments`; text appended; CLI `attachments/` files with sanitised and de-duplicated names through `inside()`; a temporary folder for prompt-kind CLI runs with images), `desktop/cli.ts` (Codex `--image`), `tests/providers.test.mjs`, `tests/runner.test.mjs`, `tests/cli.test.mjs`.
    - Check: the unit tests for each route's message shape, the file names written, and path traversal rejected.
13. **Attachment UI.**
    - Files: `src/app.tsx` (Attach button, hidden file input, drop and paste on the textarea, chips, checks and warnings, `runContext` names), `src/style.css` (`.attachments`, `.chip`), `tests/renderer.mjs`.
    - Check: the renderer cases for adding, removing, the oversized and binary warnings, and the base64 payload. By hand: drop an image and paste a screenshot.
14. **Docs.**
    - Files: `docs/design.md` (§ Running), `docs/decisions/0056-run-page.md` (finish it).
    - Check: the docs match what the UI shows (labels in `design.md` of this spec). Then run `npm test`, `npm run build`, `npm run test:renderer` and `npm run test:desktop` (up to the known clipboard failure).
    - Commit Phase 4.
