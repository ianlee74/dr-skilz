# 0060: Auto-verify test cases

Issue #60. Suggested cases are checked before they appear, and a run pauses to ask when a case's first failures point to a bad test.

## What was built
- **The check** (`src/evals.ts`): `checkCasesPrompt` asks the assistant's model, for each new suggestion, whether a good answer could fail it (too-literal includes, excludes a good answer might use, contradictions, a rubric the skill doesn't support, an input missing what the answer needs, a case that can't be judged). `parseCheck` reads the reply by name, forces a fix back to the original name, and drops fixes that are empty, unchanged, or come with no problems.
- **Suggest more cases** (`suggestCases`, `checkInto`, `checkSuggestions`, `undoCheck` in `src/app.tsx`): one check request per press, covering only that press's new cases. Rows appear only after it replies. The `check` state (`ok`, `fixed`, `flagged`, `undone`, `unchecked`) is in memory only and never reaches the tests file: `keepSuggestion` passes only name, input and expect.
- **The pause** (`runLanes` gains `opts.gate` and `opts.skip`; `runTests`): after each job with the skill, if its case has `EARLY_FAILS` (2) completed failed runs and runs still unstarted, one `diagnosePrompt` request is sent without blocking the lanes. A `test` verdict closes the gate and asks. Skip marks the case's unstarted jobs, counts them on `CaseResult.skipped` and in the live panel. Run them all ends early checks for the run. Stop sets `testing.stop`.
- **Tests**: unit tests for the prompt, the parser, `skip`, and the gate (closed, stopped while closed, more waiting workers than jobs left). Renderer tests for ✓ Checked, the request order, Fixed by the check with diff and Undo, Not checked with Check again, and the pause with each of the three answers.

## Decisions and why
Nobody answered the intent's open questions, so these are the spec's defaults:
- **A review step, no trial runs.** Trial runs would spend test-model runs before the user chose to run anything. Fixes are **applied automatically**, shown with a diff, and can be undone: the owner's complaint was that problems reached the run at all.
- **"Bad" means 2 failed runs plus a `test` verdict.** Errors and runs without the skill don't count. `skill` and `both` verdicts don't pause.
- **Kept and suggested cases** are both checked mid-run: kept cases never went through the pre-run check, so this is their only early warning. The trigger row is never checked.
- **The advisor's limit of 3 stays.** The owner's six cases most likely came from two presses.
- **Esc or a click outside the dialog means Stop the run**, as `confirm()` resolves 0 for both. The run waits for any other dialog to close before asking, because `confirm()` answers 0 at once while one is open.
- **The pause fires only while runs of the case are still unstarted.** Once every run has started, the cost is already spent, so pausing would only add a click; the diagnosis after the run covers it. With small suites (lane limits of 2–8, 2–3 runs per case) this is common, and the docs say so.
- **Before asking, the pause yields one tick** so lanes that were already past the gate take their job, and the count in the dialog is what's really left.
- **Undo, Check again and Use the fixed case are disabled during a run**, so a change to a case can't drop results mid-run.
- A run that skipped a **kept** case is partial: no metrics update, and its version is saved as partial. Skipping only suggestions doesn't make it partial, because suggestions never count in the metrics.

## Not done
Checking cases from Draft tests or Add case before a run, diagnosing suggestions after a run, and counting assistant-model cost in the cost per run. These are the spec's non-goals.
