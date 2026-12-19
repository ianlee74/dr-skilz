# Plan for #60: Auto-verify test cases

1. **The check prompt and parser.** In `src/evals.ts`:
   - add `checkCasesPrompt` and `parseCheck` next to `advisePrompt`/`parseAdvice`;
   - add the optional `check` field to `Suggested`, with the union type from the spec.

   Add their cases to `tests/evals.test.mjs`, including the check that the prompt contains neither stub key string.
   *Check:* `npm test` and `npx tsc` pass.

2. **Pause and skip in `runLanes`.** In `src/evals.ts`:
   - add the optional `opts: { gate, skip }` argument and the loop from the spec;
   - add `skipped?: number` to `CaseResult`;
   - add `export const EARLY_FAILS = 2`.

   - After the gate, take the next job with `queue.shift()`, and break if it comes back `undefined`. Await the gate only when one is passed.

   Add the gate and skip tests to `tests/evals.test.mjs`, including a gate released with more waiting workers than jobs left.
   *Check:* `npm test` passes, including the two existing `runLanes` tests, unchanged.

3. **Checking suggestions.** In `src/app.tsx`:
   - `suggestCases` sends the check request after the advisor's reply and before pushing cases onto `a.add`, with `a.phase = "checking"` for the button label. On a check error, the cases are added as `unchecked`;
   - add `checkSuggestions(w, names)` and `undoCheck(w, name)`;
   - in `CaseForm`'s suggested branch, `save` deletes `check.before`.

   *Check:* `npx tsc` passes. In `npm run dev`, **Suggest more cases** reads **Suggesting…**, then **Checking…**, then the rows appear.

4. **Suggestion row and inspector UI.** In `src/app.tsx`:
   - `caseRow`'s suggested branch gets the check line, with **Undo** or **Check again**, under the status line;
   - the suggestion inspector's Why tab gets the "What the check found" section, with the diff, **Undo the fix** and **Check again**.

   Use the labels in `design.md`.
   *Check:* `npm run build` passes. The rows look right in the light and dark themes.

5. **The early check and the pause.** In `src/app.tsx` `runTests`:
   - give jobs `row`, `arm` and `begun`, and add the run-scoped `early` record;
   - after each job, test the trigger, then fire the quick `diagnosePrompt` request without awaiting it;
   - on a `test` verdict with unstarted jobs left, store it in `diagOf` and queue the row;
   - write the pause loop: wait for `isAsking()` to be false, call `confirm` with the three buttons, apply Skip, Run them all or Stop, then move to the next queued row or resolve the gate;
   - pass `{ gate, skip }` to `runLanes`, and set `early.over` once it returns;
   - add `paused` and `skipped` to the `testing` type (~374).

   *Check:* `npx tsc` passes.

6. **After the run.** In `runTests`:
   - a run that skipped any kept (`c:`) row is partial: no `setMetrics`, and `saveVersion` gets partial `tally`;
   - post-run diagnosis skips rows in `early.skipped`;
   - a rerun also clears `diagOf` for `s:` rows.

   `discardSuggestion` deletes the suggestion's `diagOf` entry.
   *Check:* `npx tsc` passes.

7. **Showing skips and early diagnoses.** In `src/app.tsx`:
   - the live panel shows "Paused for your choice" and "· {k} skipped";
   - `Cell` gets the skipped title (pass `skipped` through from `caseRow`);
   - `RunsList` gets the skipped line;
   - a suggested row with a `diagOf` entry shows the "TEST: {summary}" button in place of its check line;
   - the Why tab gets the "What the run showed" section with **Use the fixed case**;
   - the cost hint at ~5907 gets the new text.

   *Check:* `npm run build` passes.

8. **Renderer tests.** In `tests/renderer.mjs`:
   - add the `"You check new test cases"` stub branch with `window.checkStub`, and `window.holdFrom`/`window.hold2` to `runCase`;
   - add the steps from the spec: Checked on the existing suggestion row, Fix and Undo, failed check and Check again, and the mid-run pause with each of the three choices (ollama route, `runs: 5`, `holdFrom = 3`);
   - in the existing `Run all · 16 runs` step, wait for `window.runs.length === 8` before releasing `window.hold`, so no case job is left unstarted when Blank fails;
   - check that line ~1716 and the other runs (~1708, ~1725, ~2249) pass unchanged.

   *Check:* `npm run test:renderer` passes, then `npm run test:desktop`.

9. **Docs.** In `docs/design.md`:
   - **Scoped runs** (line 108): add the pause. It happens when a case has failed twice, a quick diagnosis says the test is wrong, and there are runs of it still to start. It offers three choices, and a run with a skipped case doesn't update the metrics.
   - **Diagnosis** (line 109): add that a case can be diagnosed early, during the run, and that a skipped case keeps that diagnosis.
   - **Test advisor** (line 110): add the check before suggestions appear, with Fixed by the check / Undo, Not checked / Check again.
   - Add a sentence on cost: checking and early diagnosis use the assistant's model and aren't counted in the cost per run.

   Write `docs/decisions/0060-auto-verify-test-cases.md`, recording:
   - the four defaults taken (review step, no trial runs, fixes applied with Undo; 2 failures plus a `test` verdict; kept and suggested cases; the limit of 3 kept);
   - Esc meaning Stop;
   - why the pause fires only when runs remain unstarted.

   *Check:* the docs match the labels in `design.md`.

10. **Final run.** Run `npm test`, `npx tsc`, `npm run build`, `npm run test:renderer` and `npm run test:desktop`.
