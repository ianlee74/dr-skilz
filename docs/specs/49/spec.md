---
issue: 49
type: Feature
risk: high
files_touched:
  - src/history.ts
  - src/versions.ts
  - src/app.tsx
  - src/style.css
  - desktop/runner.ts
  - package.json
  - package-lock.json
  - tests/history.test.mjs
  - tests/versions.test.mjs
  - tests/runner.test.mjs
  - tests/renderer.mjs
  - docs/decisions/0049-suite-history-follow-ups.md
  - docs/design.md
  - README.md
---

# Spec for #49: Suite history: follow-ups to History mode

This spec is written against the proposed answers in `intent.md`. If the owner picks an alternative, only the sections marked **(Q1)** to **(Q5)** change.

## Goal
History mode can fill its own gaps and explain what it shows:
- **Fill gaps:** review an unreviewed version, and run the tests at a version that has no results. The working files are never touched, and the result is stored on that version.
- **Explain changes:** list the checks that moved a review score from A to B, each with the edit that caused it.
- **Keep comments:** a version's review comments come back when you look at it.
- **Move faster:**
  - drag the A and B markers;
  - edit B in place when B is now;
  - filter the Tests comparison by case folder;
  - jump in from a score chip.

## Scope
1. **Stored review detail** (`src/history.ts`):
   - `VersionReview` gains optional `rubric` and `detail` (a key into `blobs`).
   - New `updateVersion(h, id, patch)`.
   - `prune` keeps detail blobs and enforces a 4 MB detail budget.
2. **What moved the score** (`src/versions.ts` `movedChecks`, `src/app.tsx` `CompareReview`).
3. **Per-version comments** (`CompareReview`, a Comments list per side).
4. **Review that version** (`src/app.tsx` `reviewVersion`, a button in the Review empty state).
5. **Run tests at a version**:
   - `src/app.tsx`: `runTests` gains an `at` option, and the Tests empty state gets buttons.
   - `desktop/runner.ts`: `workspaceCopy` and `CaseRequest` gain `remove`.
6. **Drag the A/B markers** (`CompareSide` timeline).
7. **Editable B** (`CompareEdit`, with `@codemirror/merge`'s `MergeView` when B is now).
8. **Filter Tests by case folder**:
   - `src/versions.ts`: `CaseTally.dir`, and a filter argument for `testTable`.
   - `src/app.tsx`: `CompareTests` gets a select.
9. **Open from a score chip** (`ScoreHistory`, `HistoryChart` and `Metrics` in `src/app.tsx`, plus `enterCompare(w, a, b, view)`).
10. Tests, a decision record (`docs/decisions/0049-suite-history-follow-ups.md`), and updates to `docs/design.md` and `README.md`.

**(Q1)** These ship as three PRs: items 6, 8 and 9 first; then 1 to 3; then 4, 5 and 7. See `plan.md`.

## Non-goals
- Reviewing or testing a version in bulk (every version, or every file at once).
- A "Review again" button for a version that already has a review. The button shows only in the empty state.
- Re-running only some rows at a version. A run at a version always runs every row.
- Keeping undo steps across commits, or linking "what moved the score" to undo steps. The edits come from the A→B diff.
- Adding old-version reviews to the Review page's score history.
- Editing A, or editing B when B is a saved version.
- Changing the History page, the Timeline tab outside History mode, or the 100-version cap.
- Running other skills (`skills:`) at their old versions. Other skills are read from disk as they are now (see Edge cases).

## Behaviour

### 1. Stored review detail (`src/history.ts`)
```ts
export type VersionReview = {
  overall: number | null;
  scores: Partial<Record<string, number>>;
  target: string;
  model: string;
  comments: number;
  /** The checklist version (review.ts RUBRIC) the review used. */
  rubric?: number;
  /** Key in History.blobs of a ReviewDetail as JSON. Missing on reviews saved before #49 or dropped by the detail budget. */
  detail?: string;
};
export type ReviewDetail = {
  summary: string;
  comments: Comment[];                                  // review.ts Comment, as the review made them
  checks: { id: string; credit: number; quotes: string[] }[]; // one per verdict: credit(v) rounded to 0.01, and its issues' quotes
};
```
- **On save:** `addVersion` takes `review.detail` as a `ReviewDetail` object (not a key), stores `JSON.stringify(detail)` with `put`, and saves the key. The same detail text is stored once.
- **`updateVersion(h, id, patch: { review?: { rel } & VersionReview & { detail?: ReviewDetail }; tests?: VersionTests })`:**
  - finds the version by id and merges the review in by file, or replaces `tests`;
  - leaves `id`, `kind`, `label`, `time`, `files` and the order alone;
  - returns `h` unchanged when no version has that id (it was pruned meanwhile);
  - never creates a version.
- **Every path ends in `prune`:** `addVersion`'s merge path and `updateVersion` both return `prune(…)`, the same as when a version is added. A repeat review of unchanged files replaces that file's detail key, and the old detail blob must be dropped, not left behind.
- **`prune(h, cap)`:**
  - The `used` set includes every `reviews[rel].detail` key as well as every `files` key.
  - **Detail budget (Q3):** after the version cap is applied, add up the length of every distinct detail blob. While the total is above `MAX_DETAIL` (4,000,000 characters), remove `detail` from the oldest version that has one, across all its files, and drop blobs nothing uses.
  - Scores, `comments` and `rubric` stay.
- **`normalize`:** loads old files unchanged. A `VersionReview` with no `rubric` or `detail` is valid. A `detail` key whose blob is missing is treated as no detail.
- **`detailOf(h, r: VersionReview): ReviewDetail | undefined`:** parses the blob. It returns `undefined` when the key or blob is missing, or when the JSON doesn't parse.
- **Size:** the main process's `history` handler (`desktop/main.ts`) writes the file whole, with no size cap. The 4 MB budget is the only limit.
- **Lookup at any id, now included** (`reviewAt` in src/app.tsx, and a new `detailAt(w, id, rel)` that follows the same order):
  1. the version's own `reviews[rel]` (now has none);
  2. else the newest version that has a review of `rel` and the identical text for `rel` (same blob key, or the same text for now);
  3. else the score-history entry with the same `hashText`, as today (`comments: -1`, no detail).

  So a reviewed now shows its detail in the default A-vs-Now comparison: the latest review saves a version with the same text. Reviewing `SKILL.md` at one version also fills other versions with the same text.
- **Who fills it in:** `reviewFile` (src/app.tsx) passes `rubric: r.review.rubric` and `detail` to `saveVersion`, built by a new pure helper, `detailFromReview(review)` in `src/versions.ts`.

### 2. What moved the score (`CompareReview`)
`movedChecks(a: ReviewDetail, b: ReviewDetail, textA: string, textB: string): Moved[]` in `src/versions.ts`:
- A check is listed when its credit differs by at least 0.01. A check missing from one side counts as credit 1 there, the same as `credit(undefined)` in review.ts.
- Each `Moved` item is `{ id, area, text, a, b, edits: { rowA: number | null; rowB: number | null }[] }`. `area` and `text` come from `CHECKS` in review.ts. A check id that isn't in `CHECKS` shows its id, under the area "Other".
- **Edits:** take the side-by-side rows of `sideBySide(diffLines(textA, textB))`. For each quote on the side that failed, find the changed rows that touch the lines holding the quote. For a fix (A fails, B passes) look on A; for a new failure, look on B.
  - Each run of changed rows that is hit counts once.
  - A quote that can't be found, or a check with no quotes, gets `edits: []`.

Shown under the area table, as a section **What moved the score**:
- **When it shows:** both A and B have detail with the same `rubric`, target and reviewer model.
- **Rows:** one per check, sorted by how much the credit changed, largest first. Each row shows:
  - the area;
  - the check's text;
  - `Failed → Passed`, `Passed → Failed` or `Partly passed` with percentages;
  - a link for each edit: **Line N** (B's line number, or A's when B has no line). Clicking it switches to Edit (History mode) on that file and scrolls the side-by-side diff to that row, which is outlined for 2 seconds.
  - A row with no edits says *No single edit: this check looks at the whole file.*
- **Empty states**, in this order:
  - either side has no detail: *Check details weren't saved for {A|B|either version}. Review it again to see them.*
  - setups differ: *A and B were reviewed with different setups ({target/model/checklist}), so their checks can't be compared.*
  - nothing moved: *No check changed.*

### 3. Per-version comments (`CompareReview`)
- **Where:** each side's score card (`hm-score a` / `b`) gets a **Comments (N)** button when that side's review has detail. It opens a list under the cards for that side.
- **Each comment shows:**
  - its severity label, from `SEVERITY`;
  - its quote, in code style;
  - the comment text;
  - the rewrite, if there is one.
- **Read-only:** there are no Accept or Reject buttons. These are a past review's comments.
- Only one side's list is open at a time.
- **No detail saved:** a review from the score-history fallback (`comments: -1`), or one saved before #49, shows *Comments weren't saved for this version.* in place of the button's list.

### 4. Review that version (`reviewVersion(w, id, rel)`)
**Button:** in the Review tab, the side that shows *Not reviewed at this version.* gets a **Review this version** button. The file must be in that version.
- **If the side is a saved version:**
  - `text = filesAt(w, id)[rel]`, and the setup comes from `setupOf(w)`.
  - It calls `reviewText({ skillFile: isSkillFile(w.kind, rel), target, text, prev: undefined, ask })`.
  - `ask` calls `askModel(w, undefined, prompt, [], { kind, name, rel, text: shown })`. No `Doc` is needed, because `askModel` uses the context it is given.
  - It does **not** touch `reviews`, `saveReview`, `recordReview`, `showComments` or `active`. It does not call `saveVersion` either.
  - When the review finishes, it re-reads the history with `loadHistory`, then calls `storeHistory(w, updateVersion(historyOf(w), id, { review: { rel, overall, scores, target, model, comments, rubric, detail } }))`. `overall` and `scores` come from `entryOf(review, …)` in src/scores.ts.
  - If the version was pruned meanwhile, nothing is stored and a note says *That version is no longer in the history.*
- **If the side is now:** the button runs the normal review of the working file (`reviewFile` on the file's doc, opened in the background if needed, guarded like `runReview`). This also saves a version, as today.
- **Cost (Q2):** no confirm step, the same as the Review button.
- **While it runs:**
  - The button reads **Reviewing…** and is disabled, and a **Stop** link shows beside it. Stop throws `Stopped` through `before`, and nothing is stored.
  - One version review runs at a time per workspace.
  - It can't start while a review, Optimize or a test run is going, and the button's title says why.
- **On error:** the message shows in the side's card. Nothing is stored.
- **When it finishes:** the side shows the score, and "What moved the score" and Comments light up.

### 5. Run tests at a version (`runTests(w, keys, at?)`)
**Buttons:** the Tests tab shows **Run tests at A** and/or **Run tests at B** for each side whose `testsAt` is empty. They appear in the "Neither version has test results" state and next to the "A has no test results" hint.
- **For now:** the button runs the normal `runTests(w)`.
- **For a saved version:** it calls `runTests(w, undefined, { id, files: filesAt(w, id) })`:
  - **Suite (Q5):** the suite, setups, fixture files and mocks are the current ones (`suiteOf(w)`, and fixtures from the working files). Only the skill's own files come from the version: every path in the version outside `evals/`, with `evalsRel` removed.
  - Trigger tests use the version's `SKILL.md` frontmatter.
  - **Every row runs.** No suggested cases and no rows kept from earlier runs.
  - Each `runCase` request also gets `remove`: the paths that are in the working files (`nowFiles(w)`) but not in the version, outside `evals/`.
  - **Confirm (Q2):** before starting, *Run the tests at “{label}”?* with the detail *This sends {N} requests to the models in your setups and uses the test cases as they are now. Your files don't change.* and the buttons **Cancel** / **Run tests**. N is `runCount(w, suite, keys, configs)` over every case row and the trigger tests, with no suggested cases.
  - **Scripts:** the scripts confirm is the same as for a normal run, and checks the version's files for `scripts/`.
  - Results go into a separate `versionRun` state `{ w, id, results, done, total, stop }`. Progress shows on the side's card as *Running tests at A… 3/12* with **Stop**.
  - **Skipped for a version run:**
    - `testResults.set`, so `testsAt(NOW)` stays as it was;
    - `setMetrics`;
    - `saveVersion`;
    - `diagnose`;
    - `diagOf(w).delete`;
    - `persist()` of the run.
  - **Lock:** the shared `testing` value stays as the lock, so a normal run and a version run never overlap. Its `label` is *Tests at {label}*, so the Tests page shows what's running.
  - **When it finishes:**
    - Stopped: nothing is stored.
    - Otherwise it re-reads the history, then calls `storeHistory(w, updateVersion(h, id, { tests: tally(keptResults(results, suite), setupName, suite.runs, false) }))`. If the version is gone, the note *That version is no longer in the history.* shows.

`desktop/runner.ts`:
- `CaseRequest` gains `remove?: string[]`.
- `workspaceCopy(root, files, remove = [])` deletes each `remove` path from the copy, using `inside(dir, rel)` so a path can't escape. This happens after copying and before writing `files`, and a missing file is ignored.
- `runCase` passes `r.remove` through to every `workspaceCopy` call. The prompt-kind and baseline paths ignore it.

### 6. Drag the A/B markers (`CompareSide`)
- **Grab:** the A and B markers in the timeline rail (`.rail .marker`) can be grabbed: `cursor: grab`, `tabIndex=0`, `role="slider"`.
  - `aria-label` is "Version A" or "Version B".
  - `aria-valuetext` is the version label.
  - `aria-valuemin`/`aria-valuemax`/`aria-valuenow` are row indexes.
- **Pointer:** this follows the `assistant-resize` pattern (`onPointerDown` → `setPointerCapture`, then move, up, cancel and lost capture):
  - While dragging, the row under the pointer (found with `document.elementFromPoint` then `closest("li")`) gets the class `drop-a` or `drop-b`. A ghost marker follows the pointer.
  - On release, `setMarker(w, which, id)` sets that row. Releasing on the other marker's row swaps A and B (`swapMarkers`).
  - Releasing outside the list, or pressing Escape, puts it back as it was.
  - A press with no movement (under 4 px) does nothing, so a click still focuses it.
- **Keyboard:** ArrowUp/ArrowDown move the marker one row and set it at once. Home/End move it to Now or to the oldest version. Moving onto the other marker swaps them.
- The A/B buttons on each row, and Swap, stay as they are.

### 7. Editable B (`CompareEdit`)
- **When it applies:** `c.b === NOW` and the file is in now. The B column becomes editable, with no extra click.
- **How it's built:** the `.side-diff` grid is replaced by a `MergeView` from `@codemirror/merge`, in a new `.side-merge` element:
  - side **a** is read-only (`EditorState.readOnly`, `EditorView.editable.of(false)`);
  - side **b** is editable;
  - both use the same base extensions as the raw editor (`src/raw.ts`: theme, line numbers, wrapping and the file's language);
  - `highlightChanges: true`, `gutter: true`, with no revert buttons.
- **Saving:** each change in B goes through the normal edit path:
  - The doc for the file is found, or opened in the background as `setFileText` does.
  - Then `track(w, d, before, text, "edited", "you")` and `d.text = text`, followed by `changed(true)`.
  - Typing merges into undo steps as it does in the editor, and the file shows as unsaved until commit.
- **When the file changes elsewhere** (undo, the assistant, or another window), B is updated by a dispatch of the new text, unless it already matches. The cursor is kept where possible.
- The heading line (`hm-crumb`) shows the counts, updated as you type. **Edit this file** stays and opens the full editor.
- A saved B, an A that isn't now, or a file not in now: the read-only grid stays exactly as today.
- **Fallback, if `MergeView` can't be made to work under the build or the Electron CSP:** B stays read-only and the builder records this in the decision record. The builder doesn't invent a different editor.

### 8. Filter Tests by case folder (`CompareTests`)
- **Recording the folder:** `CaseTally` gains `dir?: string`, the case's folder below `evals/` (`Case.dir`). `tally` takes it from a `dirOf(name)` callback. Both callers pass one that looks the name up in the current suite: `runTests`, and `testsAt` for now (line ~1534). A row's folder is the first `dir` either side has, else the case name.
- **`testTable(a, b, filter?: string)`:**
  - With a filter, it keeps the case rows whose folder (`dir`, or else the name) equals the filter or starts with `filter + "/"`.
  - The trigger-tests row shows only with no filter.
  - `better` and `worse` are counted over the kept rows only.
- **The select:** *Case folder*, above the table, with **All cases** first. Then every distinct folder prefix of the rows' folders, sorted. For example, `edge` and `edge/long-input` both appear for `evals/edge/long-input/`.
  - It is hidden when there are fewer than two rows.
  - A version saved before #49 has no `dir`. Its rows use the case name, which is the folder name unless `prompt.md` renames it.
  - Prompt suites and `cases.yaml` suites have no folders. Their rows use the case name, so the select lists case names.
- The choice is kept in `Compare` (`folder: string`, where "" means all) while History mode is open.
- **When filtered:**
  - "Flipped" uses the filtered counts.
  - Pass rate, cost and time stay as the whole run's headline figures, because they are per setup and not per case. They get the hint *Pass rate, cost and time are for all cases.*
  - With no rows left, the table shows *No cases in this folder at A or B.*

### 9. Open History mode from a score chip
- **`enterCompare(w, a?, b = NOW, view?)`:** with `view` set to `review` or `tests`, `w.view` is set to it, and `c.rel` can be passed.
- **Review page (`ScoreHistory`):**
  - Each row's score cell and each dot on the overall chart becomes a button, titled *Compare this version with now*.
  - The dots get `tabIndex=0`, `role="button"`, Enter/Space, and a visible focus ring.
  - Whether a cell is a button is decided at render, so `ScoreHistory` loads the history if it isn't loaded yet and draws again, as `TimelineList` does.
  - Clicking one runs `loadHistory(w)`, then `versionForEntry(w, rel, e)`. That returns the newest version whose `rel` text has `hashText(text) === e.text` and whose `time ≤ e.at + 60_000`, or else the newest version with that text.
  - It then calls `enterCompare(w, v.id, NOW, "review")` with `c.rel = rel`.
  - **No version has that text** (the review is older than versions, or its version was pruned): the cell is a plain value, not a button, titled *No saved version has the text of this review.*, and the dot isn't focusable.
  - `ScoreHistory` gains `w` and `rel` props for this.
- **Metrics card (`Metrics`):**
  - The pass figure becomes a button titled *Compare the tested version with now*.
  - It opens History mode with A set to the newest version that has `tests`, in the `tests` view.
  - With no such version, it stays plain text.
- **Already in History mode:** clicking a chip only sets A, and the view.

## Edge cases
- **Old history files:**
  - Versions with no `rubric`, `detail` or `dir` load and show the empty states above.
  - A history with both old and new reviews still prunes to 100 versions and to the detail budget.
- **Detail budget:** a single detail larger than 4 MB is not stored, and the version keeps only its scores.
- **Duplicate text:** several versions sharing one text share one detail blob. Removing detail from one keeps the blob while another version uses it.
- **Pruned or removed versions:** a version pruned while a review or test run at it is going is not updated, and nothing else is changed in its place. A marker on a removed version shows "Removed version", as today.
- **Matching text:** reviewing a version whose text equals now's still stores on that version only. The working file's review isn't changed.
- **Moved files:** a version missing the file shows *{rel} isn't in this version.* and no Review button.
- **A and B are the same version:** "What moved the score" shows *No check changed.*, and the Review button shows once.
- **Test runs at a version:**
  - **Other skills (`skills:`)** are read from disk as they are now, and so are fixtures. The confirm and the decision record say "uses the test cases as they are now".
  - **Version has no `SKILL.md` description:** trigger tests are skipped, as in a normal run.
  - **Files on disk that aren't text** (images and the like) aren't in versions. They come from the folder as it is now, as in today's runs.
  - **The test file itself** (`evals/cases.yaml` or `<prompt>.evals.yaml`) and other `evals/` paths are never in `remove`.
  - **Prompts** (`w.kind === "prompt"`): the version's prompt text is the one file, and `remove` is empty.
- **Starting jobs:**
  - A normal Run tests clicked while a version run is going does nothing, as with any run.
  - Starting a version run or a version review while one is going isn't allowed. The buttons are disabled and their titles say why.
- **Drag:**
  - Dragging onto the row the marker is already on does nothing.
  - Dragging while the Files tab is shown isn't possible, because there are no markers there.
- **Editable B:**
  - **Leaving History mode or switching files** while typing: the last change has already been tracked, so nothing is lost.
  - **Restore A** while B is being edited replaces the text through `restoreFiles`. B then shows the restored text.
  - **A new file in now that isn't open yet** is opened as a doc on the first keystroke, not before.
- **Score chip:** an entry whose text matches a version of a different file can't happen, because the lookup is per `rel`.

## Tests that prove it
**`tests/history.test.mjs`:**
- `addVersion` with a review detail stores one blob, and the same detail twice stores it once.
- `updateVersion`:
  - adds a review to an old version without changing its id, kind, label, time, files or order;
  - replaces tests;
  - with an unknown id, returns the same history;
  - never adds a version.
- `prune`:
  - keeps detail blobs that are in use and drops unused ones;
  - after two reviews of the same file at unchanged files (the merge path), only the second detail blob is left;
  - `updateVersion` that replaces a detail drops the old blob;
  - with a small `MAX_DETAIL`, removes detail from the oldest versions first and keeps their scores;
  - still caps at 100 versions.
- `normalize` loads a pre-#49 file: no `rubric` or `detail`, and a `detail` key with a missing blob.
- `detailOf` returns `undefined` for bad JSON.

**`tests/versions.test.mjs`:**
- `movedChecks`:
  - fail→pass, with the edit found on A;
  - pass→fail, with the edit found on B;
  - a partial credit change;
  - a check missing on one side;
  - a quote that can't be found (`edits: []`);
  - a check with no quotes;
  - ordering by size.
- `detailFromReview` rounds credit and collects quotes.
- `tally` with `dirOf`.
- `testTable(a, b, filter)`:
  - an exact match and a prefix match;
  - no partial folder-name match (`edge` doesn't match `edgecase`);
  - the triggers row is hidden when filtered;
  - `better`/`worse` count only the kept rows;
  - old tallies with no `dir` fall back to the name.

**`tests/runner.test.mjs`:**
- `workspaceCopy(root, files, remove)` deletes a removed file, ignores a missing one, and rejects `../x`.
- `runCase` with `remove` leaves the file out of the run's folder. Check this through the existing fake-provider tool path, by listing or reading the copy.

**`tests/renderer.mjs`**, extending the History mode section near "Not reviewed at this version.":
- **Review this version:**
  - Click **Review this version** on A. The faked model replies, and A shows a score.
  - The working file's review and score history are unchanged: the Review page's history count is the same.
  - The version count in the Timeline is unchanged.
- **Comments:** **Comments (1)** on A lists the faked comment's quote.
- **What moved the score:** with A and B both reviewed (the existing two-review setup), the section lists `clear-output` as **Failed → Passed** with a **Line N** link. Clicking it switches to Edit with that row outlined.
- **Run tests at A:**
  - The confirm appears. After **Run tests**, `window.runs` entries have `files` equal to A's text for `SKILL.md`, and `remove` lists a file added after A.
  - A then shows results.
  - `testsAt(now)` is unchanged: B's column and the metrics card are the same as before.
- **Stop:** with `window.hold`, Stop leaves A with no results.
- **Case folder filter:** on a folder suite, choosing a folder hides the other rows and the triggers row, and "Flipped" changes.
- **Drag:**
  - Dragging the A marker with `page.mouse` (down, move, up) onto another row sets A, so the A/B card updates.
  - Dragging A onto B's row swaps them.
  - Escape during a drag cancels.
  - ArrowUp on a focused marker moves it.
- **Editable B:** with B = now, typing in the B side of `.side-merge` changes the file, the unsaved marker shows, and Undo in History brings the text back.
- **Score chip:** clicking a row's score in Review score history opens History mode, in the Review view, with A set to that version. A row with no matching version isn't a button. Clicking the pass figure in the metrics card opens Tests with A set.
- **Reload:** comments and the version-run results are still there after a reload.

**`tests/smoke.mjs`:** unchanged and must still pass.

**Release checks:** the build, `npm test` and the renderer tests pass. The decision record lists the counts.

## Risks
- **Overwriting the current review.** The old-version review path must not reach `reviews`, `saveReview`, `recordReview` or `saveVersion`. This is the most likely regression, and the renderer test checks it.
- **Leaking now's results into A, or A's into now.** The version-run path must skip `testResults`, `setMetrics`, `saveVersion` and `diagnose`. A missed skip makes History mode show wrong figures, which is worse than an empty state.
- **The A run isn't fully A.** Newer non-text files, other skills and fixtures come from disk as they are now. `remove` covers the skill's text files only. This is stated in the confirm and the decision record (Q5).
- **Sampling noise in "what moved".** A fresh review at an old version doesn't carry over earlier verdicts (no `prev`). Compared with an anchored review at B, a check the samples split on can show as moved with no edit behind it. These rows say *No single edit: this check looks at the whole file.* The decision record notes that such a change can be noise.
- **Cost.** Each run at a version spends real money. Mitigation: the confirm with the run count (Q2), with no auto-run.
- **History file size.** Detail adds up to 4 MB. The file is written whole on every change (`storeHistory`, debounced 800 ms), so large histories write more. The budget keeps this bounded (Q3).
- **`@codemirror/merge` is a new dependency:**
  - its version must match the installed `@codemirror/state`/`view` (check with `npm ls`);
  - its styles need theme variables;
  - it must work under the Electron CSP.

  There's a fallback (B stays read-only), recorded in the decision record.
- **Pointer drag in Electron and Playwright:** pointer capture and `elementFromPoint` work under Playwright's `page.mouse`, so the drag can be tested. The keyboard path covers accessibility.
- **`app.tsx` size and merge conflicts.** Most changes land in one 6,700-line file. Splitting into three PRs (Q1) keeps each diff reviewable.
