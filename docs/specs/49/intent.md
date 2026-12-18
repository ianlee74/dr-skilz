# Intent for #49: Suite history: follow-ups to History mode

The owner's intent comment on the issue, with what this spec proposes for its open questions. Nobody has answered the open questions yet. The answers below are **proposed defaults** (marked *Proposed*). The owner confirms or changes them before the build starts (see the owner decision on the issue).

## Summary
Finish History mode (the A/B version comparison added for #44 in PR #48) with the eight parts the first slice left out:
1. review an old version;
2. run tests at A;
3. show what moved a score;
4. keep review comments per version;
5. drag the A/B markers;
6. edit the B side;
7. filter Tests by case folder;
8. open History mode from a score chip.

## Type and rationale
Feature. `docs/decisions/0044-suite-history.md` lists all eight items under "Not done (follow-up issue)". The first slice left them out on purpose: markers are set by buttons and B is read-only. Nothing that exists is broken.

## Problem or goal
Today History mode only shows what was saved at each version. If a version was never reviewed or tested, it shows an empty state and the user can't do anything about it. Other gaps:
- Score changes come with no explanation.
- Comments are lost, because only scores are saved.
- Moving between versions takes clicks instead of a drag.

The goal is to let users fill those gaps from inside History mode without changing their working files. Reviewing and testing old files happens away from the working files: the review sends the text only, and tests run in a temporary copy. Users should also be able to:
- see why a score changed;
- edit B when B is now;
- filter the test table;
- jump into History mode from a score chip.

## Affected areas
- `src/app.tsx`:
  - `enterCompare`, `CompareSide` (timeline markers), `CompareEdit`, `CompareReview`, `CompareTests`;
  - `ScoreHistory`/`HistoryChart` and the metrics card (`Metrics`);
  - `reviewFile` and `runTests`.
- `src/history.ts`: version review detail (comments and checks), `updateVersion`, and `normalize`/`prune`.
- `src/versions.ts`: `tally` (case folder), `testTable` (filter), and a new helper for "what moved the score".
- `desktop/runner.ts`: a temporary copy that leaves out files the version doesn't have.
- `src/style.css`, `package.json` (`@codemirror/merge`).
- Tests: `tests/history.test.mjs`, `tests/versions.test.mjs`, `tests/runner.test.mjs`, `tests/renderer.mjs`. `tests/smoke.mjs` must keep passing.
- Docs: `docs/decisions/0049-suite-history-follow-ups.md`, `docs/design.md`, `README.md`.

## Acceptance hints
- Reviewing or testing a version never changes the user's files. The result is stored on that version and shows up in Review or Tests.
- A review change from A to B lists the checks that changed and links to the edits that caused them.
- Comments come back when you look at an old version.
- Dragging the A or B marker on the timeline sets the version, like the buttons do. Swap still works.
- When B is now, the B side of the diff can be edited and saves to the working file.
- The Tests comparison can be filtered by case folder, and the counts and flips update.
- Clicking a point in Review score history or the metrics card opens History mode with A set to that version.
- Old history files still load, and the cap of 100 versions still holds.

## Open questions and proposed answers
1. **One PR or several, and in what order?** *Proposed:* three PRs from one spec, in this order:
   - **PR 1 (no model calls):** drag the markers, filter Tests by case folder, open from a score chip.
   - **PR 2 (stored detail):** per-version comments and checks, and "What moved the score".
   - **PR 3 (spends money):** review that version, run tests at a version, and the editable B side.

   Each PR ships alone. *Alternative:* one PR with all eight.
2. **Where does the temporary copy go, and is there a confirm step for cost?**
   - *Proposed copy:* the OS temp folder, as test runs already use (`workspaceCopy`, `drskilz-run-*`). Files the version doesn't have are deleted from the copy. A review needs no copy: it sends only the file's text, as reviews do today.
   - *Proposed confirm:* running tests at a version asks first and says how many runs it makes. Reviewing a version doesn't ask, like the Review button.
   - *Alternatives:* confirm both, or confirm neither.
3. **Check-level results per version, and the size budget?** *Proposed:*
   - Each review saved on a version keeps its comments and verdicts as one stored text. Like file texts, it is kept once however many versions share it.
   - Detail is capped at 4 MB across all versions. Past that, the oldest versions lose their detail first, but keep their scores.
   - The 100-version cap is unchanged.
4. **Does "Review that version" add a new version or merge into the old one?** *Proposed:* it merges into that version, matched by id. The version keeps its kind, label, time and place, and gains the review. (This follows from the hint "the result is stored on that version".)
5. **Which tests run at an old version?** (A question the spec raised.) *Proposed:* the test cases and fixture files as they are now, run against the version's skill files, so A and B are compared on the same tests. *Alternative:* the version's own `evals/` files.
