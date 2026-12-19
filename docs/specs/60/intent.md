# Intent for #60: Auto-verify test cases

This comes from the issue's intent comment. Nobody has answered its open questions yet, so each answer below is a **default the spec chose**, not the owner's. The owner can overrule any of them in the pull request review.

## Summary
When **Suggest more cases** adds new test cases, check them before they run, so bad tests are caught before anyone pays for a run. If a running test turns out to be wrong partway through, pause the run and ask the user to choose:
- skip that case;
- stop entirely;
- keep going with all of them.

## Type and rationale
Feature. Suggesting cases works as designed today: the cases it adds are diagnosed after a run. The issue asks for two new steps:
- a check before the run;
- a pause during the run that asks the user what to do.

## Problem or goal
In the owner's sample, the diagnosis later found test problems (verdict `test`) in 5 of the 6 suggested cases. Today:
- `suggestCases` (`src/app.tsx` ~4846) calls `advisePrompt`/`parseAdvice` (`src/evals.ts` ~769–804) and adds the cases to `adviceOf(w).add` without checking them.
- Diagnosis (`diagnose`, `diagnosePrompt`, `parseDiagnosis`) runs only after `runTests` finishes (`src/app.tsx` ~4791). It needs real run output, and it covers only kept cases (`suite.cases`) whose runs failed. Suggested `s:` rows are never diagnosed.
- During a run, the only control is Stop (`src/app.tsx` ~5697). It sets `testing.stop`, which `runLanes` checks (`src/evals.ts` ~831). Nothing notices a bad test while the run is going.

Goal:
1. Check the suggested cases without running them. Look for checks that are too strict, too literal or contradictory, and fix or flag them before the cases are shown.
2. When a test's first failures show it is probably wrong, pause the run and ask: skip this case and continue, stop entirely, or continue and run them all.

## Affected areas
- `src/app.tsx`:
  - `suggestCases`, `runTests`, `diagnose`;
  - on the Tests page: the suggestion rows, the suggestion inspector, the live panel and the cost hints.
- `src/evals.ts`:
  - a new check prompt and its parser;
  - `runLanes`, which needs a pause and a skip;
  - `CaseResult`, which needs a skipped count.
- `src/confirm.tsx`: no change needed. It already takes three buttons with values.
- `docs/design.md`: the Scoped runs, Diagnosis and Test advisor bullets (~lines 108–110).
- `tests/evals.test.mjs` and `tests/renderer.mjs`.

## Acceptance
- After **Suggest more cases**, every suggestion has been checked before it appears. Problems are fixed automatically and shown on the row, and the user can undo a fix.
- During a run, the run pauses with the three choices when a case's early failures point to a bad test:
  - **Skip** drops that case's runs that haven't started yet.
  - **Stop** acts like the current Stop.
  - **Run them all** carries on with everything.
- Requests already sent still finish, and their cost is counted, as now.
- The note about assistant-model cost names the new checking.

## Open questions and the defaults chosen
1. **How should suggestions be checked before running: a review step without runs, a cheap trial run, or both? Should fixes be applied automatically or only shown?**
   *Default: a review step, with no runs.*
   - One assistant-model request checks every new suggestion from that press.
   - Its fixes are **applied automatically** and shown on the row ("Fixed by the check"), with the problems it found and an **Undo** that restores the advisor's original.
   - A problem it can't fix is shown as a warning on the row.
   - Trial runs aren't used: they would cost test-model runs before the user has chosen to run anything.
2. **What makes a test count as "bad" mid-run?**
   *Default: a diagnosis verdict of `test` after 2 failures.*
   - The trigger is 2 failed runs of a case in this run. Only runs with the skill count, and only completed ones (not errors).
   - It fires only while that case still has runs that haven't started.
   - It sends one quick diagnosis request, reusing `diagnosePrompt`. A verdict of `test` pauses the run. `skill` and `both` don't.
3. **Should the mid-run check also apply to cases the user already kept?**
   *Default: yes.* It covers every case in the run, kept or suggested. Cases already kept were never checked by the new pre-run step, so this is their only early warning.
4. **Six cases, but the advisor asks for at most 3 per call?**
   *Default: keep the limit of 3.* Six suggested cases most likely came from two presses, and a press appends to the earlier suggestions. Each press checks only its own new cases.
