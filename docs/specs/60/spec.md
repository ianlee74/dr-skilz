---
issue: 60
type: Feature
risk: medium
files_touched:
  - src/evals.ts
  - src/app.tsx
  - tests/evals.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - docs/decisions/0060-auto-verify-test-cases.md
---

# Spec for #60: Auto-verify test cases

## Goal
Two additions to the Tests page:
1. **Check before the run.** Suggested cases are checked by the assistant's model before they appear. The check fixes checks that are too strict, too literal or contradictory, and shows what it changed, with **Undo**.
2. **Ask during the run.** When a case's first failures point to a bad test, the run pauses and asks: **Skip this case**, **Stop the run** or **Run them all**.

Nobody has answered the intent's open questions, so this spec uses defaults (see `intent.md`). The owner can overrule them in review.

## Scope
- `src/evals.ts`:
  - `checkCasesPrompt` and `parseCheck`, the new check step;
  - a `skipped?: number` field on `CaseResult`;
  - an optional `opts` argument on `runLanes` with `gate` (a pause) and `skip`;
  - the constant `EARLY_FAILS = 2`.
- `src/app.tsx`:
  - `suggestCases` runs the check;
  - `checkSuggestions` is new;
  - `undoCheck` is new;
  - `runTests` gets the early check, the pause, the dialog and skip accounting;
  - the suggestion row, the suggestion inspector, the live panel, `Cell`, `RunsList` and the two cost hints change.
- Tests in `tests/evals.test.mjs` and `tests/renderer.mjs`.
- Docs:
  - `docs/design.md`, the Scoped runs, Diagnosis and Test advisor bullets (lines 108–110);
  - a new decision record, `docs/decisions/0060-auto-verify-test-cases.md`.

`src/confirm.tsx` doesn't change: `confirm()` already takes three buttons with values. `src/style.css` doesn't change either: the new lines use the existing `muted`, `warn`, `good`, `tag` and `small` classes.

## Non-goals
- **Trial runs before a run.** The pre-run check sends no test-model requests.
- **Checking cases from other sources before a run.** This covers "Draft tests with the assistant", **Add case**, and cases the user wrote. Only suggestions from **Suggest more cases** get the pre-run check. Kept cases are covered by the mid-run check only.
- **Changing the advisor's limit** of 3 new cases per press.
- **Diagnosing suggested cases after a run.** Post-run diagnosis stays for kept cases only, as today. A suggested case gets a diagnosis only from the mid-run check.
- **Pausing for trigger tests.** The `t` row is never checked mid-run.
- **Counting assistant-model cost** in the cost per run. That stays out, as today, and the hint says so.
- **Writing results to `evals/results.json`.** The new `skipped` field is in memory only, and `writeResults` is unchanged.

## Behaviour

### 1. Checking suggestions (`src/evals.ts`)
`checkCasesPrompt(cases: Suggested[], skill: string, kind)` returns a prompt. It must not contain the strings "You review the test suite" or "A test case for an AI skill failed", because the renderer stub keys on them. The prompt:
- opens with "You check new test cases for an AI {skill|prompt} before they run.";
- gives the skill text, cut to 12000 characters as in the other prompts;
- gives the new cases as YAML (via `caseYaml`), each with its `why`;
- asks, for each case, whether a **good** answer from this skill could fail it. That happens when:
  - an `includes` word is one a correct answer may not use (too literal);
  - an `excludes` word is one a correct answer might use;
  - `includes` and `excludes` contradict each other, or contradict the rubric;
  - the rubric asks for something the skill doesn't do and a user wouldn't reasonably expect;
  - the input lacks what the expected answer needs (for example, asking for an invoice's vendor with no invoice);
  - the case is impossible to judge;
- says that a case testing a real rule of the skill, or a reasonable user expectation, is **not** a problem. Those are the gaps the advisor is meant to find;
- asks for this reply, JSON only:
  `{"cases": [{"name": exactly as given, "problems": [one plain sentence each], "fixed": the whole corrected case {"name", "input", "expect": {"includes", "excludes", "rubric"}} or null}]}`

`parseCheck(reply, cases)` returns `Map<name, { problems: string[]; fixed?: Pick<Case, "name" | "input" | "expect"> }>`:
- Entries are matched by `name`. Names that aren't in `cases` are ignored. A case missing from the reply gets `{ problems: [] }`.
- `fixed` is read with `readCase`. Its `name` is forced to the original name, so the check can't rename a case or clash with another.
- `fixed` is dropped when:
  - its `input` is empty;
  - its `caseYaml` equals the original's;
  - `problems` is empty.
- It throws when the reply isn't JSON, using the same `json` helper as the other parsers.

### 2. Suggest more cases (`suggestCases`, `src/app.tsx`)
`Suggested` gains an optional `check` field. It is in-memory only, like the rest of `adviceOf`:
```ts
check?:
  | { state: "ok" }
  | { state: "fixed"; problems: string[]; before?: Pick<Case, "input" | "expect"> }
  | { state: "flagged"; problems: string[] }   // problems found, no fix
  | { state: "undone"; problems: string[] }    // the user undid the fix
  | { state: "unchecked"; error: string }      // the check request failed
```
The flow:
1. The advisor call runs as today, giving `r.add`, the new ones minus names already suggested.
2. If `r.add` is empty, behave as today.
3. Otherwise, while `a.busy` stays true, a new field `a.phase = "checking"` makes the button read **Checking…**. It sends **one** request: `assistantJson(checkCasesPrompt(r.add, skill, w.kind))`.
4. For each new case:
   - with `fixed`, replace its `input` and `expect`, and set `check = { state: "fixed", problems, before: <the advisor's input and expect> }`;
   - with problems and no `fixed`: `{ state: "flagged", problems }`;
   - with no problems: `{ state: "ok" }`.
5. If the check request or `parseCheck` throws, the cases are still added, each with `{ state: "unchecked", error }`.
6. Only then are the cases pushed onto `a.add`, so a suggestion is never shown before its check has finished.
7. Suggestions from earlier presses are not checked again.

`checkSuggestions(w, names)` re-runs the check for the named suggestions. **Check again** uses it for one row. It has the same request and states, and is guarded by `a.busy`.

`undoCheck(w, name)`: for a `fixed` suggestion that has `before`, restore `input` and `expect` and set `check = { state: "undone", problems }`. It clears that suggestion's old results from `testResults` (as `discardSuggestion` does), because they came from the fixed version.

Editing a suggestion in `CaseForm` (the `suggested` branch of `save`) deletes `check.before`. A suggestion the user has edited can't be undone back past their edit.

### 3. The suggestion row and inspector
The labels are in `design.md`.
- **The row.** In the Diagnosis column, the existing status line ("Not run yet" and the others) stays first. A new check line goes under it, above Keep and Discard:
  - `ok`: "✓ Checked" (muted).
  - `fixed`: "Fixed by the check" (good), with the problems as its title, then a small **Undo** button.
  - `flagged`: "Check found a problem" (warn), with the problems as its title.
  - `undone`: "Original kept" (muted), with the problems as its title.
  - `unchecked`: "Not checked" (warn), with the error as its title, then a small **Check again** button.
  - Suggestions with no `check` field show no check line. These can only be ones from before the change, and memory is cleared on reload.
- **The inspector's Why tab** gets an "What the check found" section under "Why it was suggested":
  - the problems as a list, or "No problems found." for `ok`;
  - for `fixed` with `before`: a diff of `caseYaml(before)` against `caseYaml(current)`, in the same `pre.diff` markup as the Diagnosis tab, then **Undo the fix**;
  - for `unchecked`: the error and **Check again**.

### 4. The early check during a run (`runTests`)
**Bookkeeping.** Each job gains `row` (its row key) and `begun` (set to true in the `runLanes` work wrapper before `j.go()`). A run-scoped `early` record holds:
- `asked: Set<row>`, the rows already diagnosed early or asked about;
- `skipped: Set<row>`;
- `all: boolean`, set by "Run them all";
- `queue`, the rows waiting for the dialog;
- `over: boolean`, set once `runLanes` returns.

**The trigger.** It is checked after a job finishes. It fires when:
- the job's `row` is `c:` or `s:` (not `t`);
- the job's arm is `with`;
- that row now has at least `EARLY_FAILS` (2) failed runs in this run: runs in the rows' fresh `runs` arrays where `!ok && !error`, across all setups;
- that row still has jobs with `begun === false`;
- the row isn't in `early.asked`;
- `early.all`, `testing.stop` and `early.over` are all false.

Runs that errored and runs without the skill (`without`) never count.

**The quick diagnosis.** When the trigger fires, add the row to `early.asked` and, without blocking the lane, send one request: `assistantJson(diagnosePrompt(case, failures, skillText, w.kind))`. `failures` holds the row's failed fresh runs, grouped by setup as in `diagnose`. While it is in flight, jobs keep starting, including this row's. If the request throws, nothing happens, and post-run diagnosis covers kept cases as today.

**When it returns.**
- Ignore the result if `early.over`, `testing.stop` or `early.all` is set, or if its verdict isn't `test`.
- Otherwise, count the row's unstarted jobs. If there are none left, ignore the result. Post-run diagnosis still runs for kept cases.
- Otherwise, store the diagnosis as `diagOf(w).set(name, { d })` and add the row to `early.queue`. If no dialog is showing, start the pause.

**The pause.**
1. Set `testing.paused = true` and redraw.
2. The `gate` passed to `runLanes` awaits a promise that resolves when the pause ends. Every lane worker waits at the gate before taking its next job. Jobs already started run to the end and are recorded, and their cost is counted, as today.
3. If `isAsking()` is true (another dialog is open), wait until it's false, polling every 200 ms, then ask. `confirm()` would otherwise return 0 at once.
4. Ask with `confirm`:
   - title: `“{name}” looks like a bad test`
   - detail: `{diagnosis summary} {n} of its runs haven't started yet.`
   - buttons: `[{ label: "Stop the run" }, { label: "Run them all" }, { label: "Skip this case", kind: "primary" }]`
   - focus: 2
5. Act on the answer:
   - **2, Skip this case.** Add the row to `early.skipped`. For each of the row's unstarted jobs:
     - mark it so `skip(j)` returns true;
     - decrement `pending` for its cell;
     - decrement `testing.total`;
     - increment `testing.skipped` and the `skipped` count on that job's case result (`res.cases[k].skipped`).

     This all happens at once, so cells stop showing queued at once.
   - **1, Run them all.** Set `early.all = true`. There are no more early checks or questions in this run.
   - **0, Stop the run** (also Esc or a click outside the dialog). Set `testing.stop = true`, exactly like the Stop button.
6. Then, if more rows are in `early.queue` and the run isn't stopped or set to all, ask about the next one. Before asking, recount its unstarted jobs and drop it if none are left. Otherwise end the pause: `testing.paused = false`, resolve the gate, redraw.

Each row is asked about at most once per run, and only one dialog shows at a time.

**`runLanes` (`src/evals.ts`).** The new signature is `runLanes(jobs, laneOf, limit, work, stop?, opts?: { gate?: () => Promise<void> | void; skip?: (j) => boolean })`. Each lane worker loops:
```
while (queue.length && !stop()) {
  if (opts?.gate) {
    await opts.gate();
    if (stop()) break;
  }
  const j = queue.shift();
  if (j === undefined) break;          // another worker took the last job while this one waited
  if (opts?.skip?.(j)) continue;
  await work(j);
}
```
- The gate is awaited only when one is passed, so calls without `opts` behave exactly as today: no extra await before each job.
- When the gate resolves, every waiting worker resumes in the same pass. With fewer jobs left than workers, the `undefined` check stops the extra workers cleanly, so they never call `work(undefined)`.
- Both existing tests in `tests/evals.test.mjs` (~417 and ~434) pass unchanged.

### 5. After the run
- `stopped` keeps its meaning (`testing.stop`).
- A run that skipped any **kept** (`c:`) row counts as **partial**. Skipping only suggested rows doesn't, because `keptResults` already leaves suggestions out of the metrics. A partial run means:
  - `setMetrics` is not called;
  - `saveVersion` gets `partial = true` from `tally`'s fourth argument;
  - otherwise, as today when not stopped.
- Post-run diagnosis loops over kept cases as today, but **skips rows in `early.skipped`**: they keep their early diagnosis, which isn't paid for twice. A case that was diagnosed early and then continued ("Run them all", or no jobs left) is diagnosed again with all its failures, as today.
- A rerun of a row clears its old diagnosis. Today only `c:` rows are cleared (`runTests` ~4761); `s:` rows now are too.

### 6. Showing the results
- **The live panel.** While paused, it reads `Live · {label} · Paused for your choice`. Otherwise it reads `Live · {label} · {done} of {total} runs`, followed by ` · {k} skipped` when `testing.skipped > 0`.
- **`Cell`.** A case cell whose case result has `skipped > 0` shows its pass rate over the runs that did complete, with the title `{k} runs skipped: the test looked wrong`. When no run completed, it shows "—" with the same title.
- **`RunsList`.** For a setup with skipped runs, it adds a muted line: "{k} runs were skipped because the test looked wrong."
- **Kept skipped case.** Its Diagnosis column shows the early diagnosis, as any diagnosis is shown today: TEST and the summary. **Apply & rerun this case** works on it.
- **Suggested case with an early diagnosis.** It uses the `diagOf` entry under its name. Names of suggestions never clash with kept cases, because `parseAdvice` filters them.
  - The row's check line is replaced by a button: "TEST: {summary}" (the `Verdict` badge and summary, as on kept rows). It opens the Why tab.
  - The Why tab adds a "What the run showed" diagnosis section with the case diff. When the diagnosis has a `fixCase`, it adds **Use the fixed case**. That button replaces the suggestion's input and expect, keeping its name, drops its results and its `diagOf` entry, and sets `check` to `{ state: "fixed", problems: [summary], before }`, so Undo works.
  - `discardSuggestion` deletes the suggestion's `diagOf` entry. `keepSuggestion` leaves it, so the kept case shows it in the Diagnosis column.

### 7. Cost hints
- `app.tsx` ~5907 becomes: "Judging rubrics, checking suggested cases and diagnosing failures (after a run, or early when a test looks wrong) use the assistant's model; that cost isn't counted in the cost per run."
- The setups popover hint (~5098) is unchanged. It only talks about judging.

## Edge cases
- **Every job has started before the second failure.** This is common: lane limits are 2–8 and runs per case are often 2–3. There is no early diagnosis and no pause, and post-run diagnosis runs as today. With small suites, the pause fires mostly for cases with many runs, several setups, or slow lanes. The docs say "when there are runs of it still to start".
- **The existing renderer runs.** Every test run in `tests/renderer.mjs` was checked:
  - **`Run all · 16 runs` (~1643).** The anthropic lane (limit 8) holds 16 jobs: setup 0's 4 case jobs and 4 trigger jobs, then setup 1's. The case jobs are held by `window.hold`, and the trigger jobs aren't. The trigger workers therefore start setup 1's jobs almost at once, so all 8 case jobs have usually begun before Blank's failures land on release. "Usually" depends on timing, so make it certain: before releasing `window.hold`, the step waits for `window.runs.length === 8`, meaning every case job has started. Then there is no early check, no dialog and no extra request. The later assertions pass unchanged: 12 and 16 runs, and the TEST diagnosis on Blank.
  - **Apply & rerun (~1708, 4 jobs)** and **Run selected on Two invoices (~1725, 4 jobs).** Both cases pass, so nothing fails and the trigger never fires.
  - **The folder suite's Run selected (~2249, 2 jobs: 1 with, 1 without).** At most one run with the skill, so 2 failures can't happen.
  - The Run page runs (~2028–2076) don't use `runTests`.
  - The desktop smoke test (`tests/smoke.mjs`) has no test runs.
- **Two cases flagged at the same moment** are asked about one after the other. If the first answer is Stop or Run them all, the second is never asked.
- **The quick diagnosis returns after Stop** or after the run ends. It is ignored, and no dialog appears.
- **The Stop button while paused.** It stays in the live panel, but the modal dialog covers it, so it can't be clicked. Stopping is done from the dialog: **Stop the run**, Esc, or a click outside.
- **Keeping a suggestion with a `check`.** `appendCase` (`src/evals.ts` ~263) copies only `name`, `input`, `expect` and `mocks`, and `folderAppendCase` writes a `CaseEdit`. So `check` never reaches the tests file. The implementer confirms this for `writeCase` in `src/folder.ts`, and strips `check` in `keepSuggestion` if it doesn't hold.
- **Switching pages or workspaces while paused.** The dialog is global and modal, so the choice is made first.
- **Skipping a case that also runs without the skill.** Its unstarted `without` jobs are skipped too. The baseline delta then covers only completed runs, as `passRate` already does.
- **A skipped suggested case** keeps its partial results and its early diagnosis. Keep and Discard work as today.
- **The check reply fixes a case the advisor never sent**, or renames one. The unknown name is ignored. A rename is forced back to the original name.
- **The check marks every case fixed.** All of them show "Fixed by the check", and each can be undone on its own.
- **The check fails** (no assistant model, a network error, bad JSON). The cases still appear as "Not checked", with **Check again**. The advisor's error handling is unchanged.
- **Suggest pressed again while checking** does nothing, because `a.busy` is still true.
- **An undone suggestion** runs as the advisor wrote it. Its row says "Original kept".
- **A prompt workspace** (`w.kind === "prompt"`) gets "prompt" in place of "skill" in the check prompt, as `advisePrompt` does.

## Tests

### `tests/evals.test.mjs`
- `checkCasesPrompt`:
  - starts with "You check new test cases for an AI skill", or "…AI prompt" for kind prompt;
  - holds each case's YAML and `why`;
  - doesn't contain "You review the test suite" or "A test case for an AI skill failed".
- `parseCheck`:
  - maps problems and a fix by name;
  - forces a renamed fix back to the original name;
  - drops a fix with an empty input, one identical to the original, or one with no problems;
  - ignores unknown names;
  - gives a case missing from the reply no problems;
  - throws on a reply that isn't JSON.
- `runLanes` with `opts.skip`: skipped jobs never reach `work`, and the others all do.
- `runLanes` with `opts.gate`:
  - while the gate's promise is pending, no new job starts, and jobs already running finish;
  - after it resolves, the rest run;
  - `stop` set during the gate starts no more jobs;
  - a gate released with more workers waiting than jobs left (limit 4, 5 jobs, gate closed after the first 4 start): `runLanes` resolves, `work` sees exactly 5 jobs and never `undefined`.
- The two existing `runLanes` tests pass unchanged.

### `tests/renderer.mjs`
The stub gains:
- A branch for `"You check new test cases"`. By default it returns every case with no problems. With `window.checkStub = "fix"`, it returns problems and a `fixed` case for "Two invoices" with `rubric: "Handles both invoices"`. With `window.checkStub = "fail"`, it throws.
- Holding in `runCase` from a given call on: `window.holdFrom = n` makes runCase calls numbered `n` and up await `window.hold2`.

The steps:
- **`Run all · 16 runs` (~1652).** Before releasing `window.hold`, add `await p.waitForFunction(() => window.runs.length === 8)`, as explained under Edge cases.
- **Line ~1716** passes unchanged. The row then also shows "✓ Checked" after "Not run yet".
- **Fix and Undo.** With `checkStub = "fix"`, a second press of **Suggest more cases** (after discarding Two invoices) shows the row with "Fixed by the check" and **Undo**. The Why tab shows the diff with `+ … rubric: Handles both invoices`. **Undo** returns the rubric to "Handles both", and the row reads "Original kept".
- **Failed check.** With `checkStub = "fail"`, the row shows "Not checked" and **Check again**. With the stub reset, clicking it gives "✓ Checked".
- **The check runs first.** The advisor and check requests are sent in that order, and the row appears only after the check reply arrives.
- **Mid-run pause.** Set it up as follows:
  - a suite with one setup, `runs: 5`, and one case whose answer fails `includes` (like Blank);
  - `window.routeAs = "ollama"` (lane limit 2) and `window.holdFrom = 3`.

  Then:
  - Run it. The first two runs fail, the stub's diagnosis returns `test`, and a dialog titled “Blank” looks like a bad test appears. Its detail ends "1 of its runs haven't started yet." and its buttons are Stop the run, Run them all, Skip this case.
  - The live panel reads "Paused for your choice".
  - Click **Skip this case**, then release `hold2`. `window.runs.length` stays 4, the live panel showed "· 1 skipped", the cell's title says "1 runs skipped", and the Diagnosis column shows TEST. No second diagnosis request is sent after the run.
  - Repeat with **Run them all**: 5 runs, no second dialog.
  - Repeat with **Stop the run**, or Esc: the run ends as Stop does, and no version is saved.
- **Cost hint.** It reads the new text.

### Commands
`npm test`, `npx tsc`, `npm run build`, `npm run test:renderer` and `npm run test:desktop` pass.

## Risks
- **The check gets it wrong.** The check is a model call. It can "fix" a good case into a weaker one, or miss a problem. Mitigations:
  - every change is shown as a diff and can be undone;
  - suggestions still aren't saved until kept;
  - post-run diagnosis still runs on kept cases.
- **The pause rarely fires on small suites.** Lane limits often start every job of a case before its second failure. This is accepted: pausing doesn't help once the runs are already paid for. Post-run diagnosis covers it. The docs say when the pause can happen.
- **Concurrency bugs in the runner.** The gate, the skip marks and the late diagnosis replies all touch the shared `testing` and `pending` state. Mitigations:
  - one dialog at a time;
  - every late reply is ignored after Stop or the end of the run;
  - `runLanes` changes only when `opts` is passed;
  - unit tests cover the gate and skip.
- **Extra cost.** Each press of Suggest costs one more assistant-model request. The early check costs at most one request per case per run, and a skipped case's post-run diagnosis is then saved. The hint says these requests aren't in the cost per run.
- **`confirm()` returning 0 when another dialog is open** would read as Stop. The run waits for `isAsking()` to be false before it asks.
