# Plan for #49: Suite history: follow-ups to History mode

**(Q1)** The steps fall into three PRs, each shippable alone. If the owner wants one PR, build the steps in the same order on one branch.

Every step ends with `npm test`, `npx tsc` and the build passing. The renderer step for each feature extends `tests/renderer.mjs` and runs `npm run test:renderer` (or the repo's renderer script).

## PR 1: no model calls

1. **Case folder on tallies.**
   - In `src/versions.ts`, add `dir?: string` to `CaseTally` (via `src/history.ts`), and give `tally` a `dirOf` callback.
   - `testTable` gains `filter?: string`: prefix match on `dir ?? name`, the triggers row only when unfiltered, and counts over the kept rows.
   - Add a `folderOptions(table)` helper that returns the sorted distinct prefixes.
   - In `src/app.tsx`, pass `dirOf` from the current suite in both `runTests` and `testsAt` (now's tally).

   Files: `src/history.ts`, `src/versions.ts`, `src/app.tsx`, `tests/versions.test.mjs`.
   *Check:* the unit tests in spec "Tests that prove it" → versions (filter, prefix, triggers, counts, fallback).

2. **Case folder select.**
   - Add `folder` to `Compare`.
   - In `CompareTests`, add the *Case folder* select, the filtered table and flips, the hint *Pass rate, cost and time are for all cases.*, and the empty row *No cases in this folder at A or B.*
   - Add styles to `src/style.css`.

   Files: `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
   *Check:* the renderer folder-filter step.

3. **Drag the markers.**
   - In `CompareSide`, make the rail markers sliders, using the pointer-capture pattern from `assistant-resize`.
   - Add drop highlighting (`drop-a`/`drop-b`), a ghost, swap on the other marker, Escape and release-outside to cancel, the 4 px threshold, and the keys (arrows, Home and End).
   - Add `cursor: grab`, the focus ring and the drop styles to `src/style.css`.

   Files: `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
   *Check:* the renderer drag steps: set, swap, cancel and keyboard. The existing marker-button and Swap steps still pass.

4. **Open from a score chip.**
   - Add the `view` and `rel` parameters to `enterCompare`, and add `versionForEntry(w, rel, e)`. It hashes version texts with `hashText` and caches per blob key for the render.
   - `ScoreHistory` gets `w` and `rel`. Its score cells and dots become buttons (or plain text with the "No saved version…" title).
   - The pass figure in `Metrics` becomes a button that opens Tests with A set to the newest tested version.

   Files: `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
   *Check:* the renderer score-chip steps (Review row, a row with no match, the metrics card).

5. **Docs for PR 1.**
   - Start `docs/decisions/0049-suite-history-follow-ups.md`, covering what was built and the decisions so far.
   - Update `docs/design.md`'s History mode bullet with drag, the folder filter and chips.

   *Check:* the links resolve, and 0044 is linked from 0049.

## PR 2: stored review detail

6. **Detail in history.**
   - In `src/history.ts`:
     - add `rubric?` and `detail?` to `VersionReview`, and add `ReviewDetail` and `MAX_DETAIL = 4_000_000`;
     - `addVersion` puts the detail JSON in blobs;
     - add `updateVersion(h, id, patch)` and `detailOf(h, r)`;
     - in `prune`, `used` includes detail keys, then apply the detail budget (oldest first, scores kept);
     - `addVersion`'s merge path and `updateVersion` both end in `prune`.
   - `normalize` needs no shape change. Add tests for old files.

   Files: `src/history.ts`, `tests/history.test.mjs`.
   *Check:* the history unit tests in the spec (stored once, update by id, pruned version, budget, the 100 cap, old file, bad JSON).

7. **Fill detail on review.**
   - In `src/versions.ts`, add `detailFromReview(review)` (credit rounded to 0.01 via `credit` from `src/review.ts`, and the issue quotes per verdict).
   - In `src/app.tsx` `reviewFile`, pass `rubric` and `detail` into `saveVersion`.
   - Give `reviewAt` the lookup order from spec §1 (the version's own review, then a version with the same text that has a review, then score history), and add `detailAt` with the same order, so now shows its detail.

   Files: `src/versions.ts`, `src/app.tsx`, `tests/versions.test.mjs`.
   *Check:* the unit test for `detailFromReview`. After a review in the renderer, the version in app data has a `detail` key.

8. **Per-version comments.** In `CompareReview`, add **Comments (N)** per side, the read-only list, and *Comments weren't saved for this version.*
   Files: `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
   *Check:* the renderer comments step, also after a reload.

9. **What moved the score.**
   - Add `movedChecks(a, b, textA, textB)` to `src/versions.ts`, using `sideBySide`/`diffLines` and `CHECKS`.
   - Add the section to `CompareReview` with its three empty states.
   - **Line N** links set `c.rel`, switch to Edit, and scroll to and outline the row. `CompareEdit` takes a `focusRow` stored in `Compare`.

   Files: `src/versions.ts`, `src/app.tsx`, `src/style.css`, `tests/versions.test.mjs`, `tests/renderer.mjs`.
   *Check:* the `movedChecks` unit tests, and the renderer step with `clear-output` Failed → Passed and the link.

10. **Docs for PR 2.** In 0049, add the detail storage and budget. Add the README line on comments and "what moved the score".

## PR 3: model calls and editing

11. **Review this version.**
    - In `src/app.tsx`, add `reviewVersion(w, id, rel)`:
      - `reviewText` with `prev: undefined`, and `askModel(w, undefined, …, ctx)`;
      - `entryOf` for the scores and `detailFromReview`;
      - re-read the history, then `updateVersion`;
      - add `Stopped` support and per-workspace state.
    - The now side calls `reviewFile` on the file's doc instead.
    - Add the button, the busy state, Stop and errors to the Review empty state.

    Files: `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
    *Check:* the renderer step. The A score shows, and the Review page's score history and saved review for the working file are unchanged. The version count is unchanged.

12. **Temporary copy without newer files.**
    - In `desktop/runner.ts`, add `remove?: string[]` to `CaseRequest`.
    - `workspaceCopy(root, files, remove)` deletes those paths using `inside`, and ignores missing ones.
    - `runCase` passes `r.remove` to each `workspaceCopy` call.

    Files: `desktop/runner.ts`, `tests/runner.test.mjs`.
    *Check:* the runner unit tests (removed, missing, `../` rejected, the copy used by the run lacks the file).

13. **Run tests at a version.**
    - In `src/app.tsx`, `runTests(w, keys, at?)`:
      - with `at`, use the version's skill files, all rows and no suggested cases;
      - send `remove` to `runCase`;
      - show the confirm *Run the tests at “{label}”?*;
      - keep a `versionRun` state;
      - skip `testResults`, `setMetrics`, `saveVersion`, `diagnose`, the diagnosis clearing and `persist`;
      - when it finishes, re-read the history and call `updateVersion(…, { tests })`.
    - `CompareTests`: add the **Run tests at A/B** buttons, progress and Stop.

    Files: `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
    *Check:* the renderer steps. `window.runs` holds A's files and `remove`, A shows results, B and the metrics card are unchanged, and Stop stores nothing.

14. **Editable B.**
    - `npm install -D @codemirror/merge`, then check that `npm ls @codemirror/state @codemirror/view` shows one deduped version of each.
    - In `CompareEdit`, when B is now and the file is in now, mount a `MergeView` (a read-only, b editable, with the `src/raw.ts` base extensions) in `.side-merge`.
    - B's changes go through `track(…, "edited", "you")`, `d.text` and `changed(true)`. Outside changes are dispatched into b.
    - Add the theme styles in `src/style.css`.
    - If it fails under the build or CSP, stop, keep B read-only, and record why in 0049.

    Files: `package.json`, `package-lock.json`, `src/app.tsx`, `src/style.css`, `tests/renderer.mjs`.
    *Check:* the renderer step: typing in B changes the file, shows it as unsaved, and Undo in History reverts it. The read-only grid steps still pass when B is a saved version.

15. **Final docs and checks.**
    - Finish 0049: what was built, the decisions (Q1 to Q5 as answered), what's not done, and the test counts.
    - Update the History mode bullet in `docs/design.md` and the history line in `README.md`.
    - Run `npm test`, the build, `tests/renderer.mjs` and `tests/smoke.mjs`.

    *Check:* all pass, and the docs match the shipped labels in `design.md`.
