# 0044: Suite history

Issue #44. The History page could compare two checkpoints, but only file by file, and commit wiped everything. The owner wanted to pick any earlier version from the sidebar and see, across the whole skill, what changed in the files, the review scores and the test results. Three mockups were made; the owner chose C2 (an A/B "History mode" with Timeline | Files tabs) and approved a first slice.

## What was built
- **Versions** (`src/history.ts`): `History` is now `{steps, versions, blobs}`. A version holds `files` (path to a text key), a kind (`checkpoint`, `commit`, `review`, `tests`), a label and time, the metrics, per-file review scores and a tally of the test run. Each text is stored once in `blobs`, keyed by FNV-1a plus length.
  - Saved on checkpoint, commit, a finished review and a finished (not stopped) test run (`saveVersion` in `app.tsx`).
  - A new version whose files match the latest one merges into it instead: reviews merge by file, tests and metrics are replaced, and a checkpoint or commit takes over a review's or test run's name.
  - At most 100 versions. `prune` drops the oldest non-commit versions first, then the oldest commits, then texts no version uses.
  - Old histories load through `normalize`: each old checkpoint becomes a version.
  - Commit keeps the versions, clears only the undo steps and adds a commit version.
- **Test results per case** (`src/versions.ts` `tally`): runs were in memory only and written to `evals/results.json` only at commit, so a version keeps passes per case and setup, trigger passes, pass rate, cost, time and tokens. `testTable` lines two up by setup and case and counts the cells that got better or worse.
- **Sidebar**: Files | Timeline tabs. Timeline rows show the main file's review score (R) and the headline pass rate (T), and **Compare with now**.
- **History mode** (Ctrl/Cmd+Shift+H, "History mode" on the History page, or Compare with now), kept per workspace:
  - Sidebar: compact skill switch, icon navigation, Swap and Exit, an A/B card, then Timeline (each row has A and B buttons; rows between A and B are shaded) and Files (the tree of both versions marked M/A/D with line counts, and Changed only). Restore A and Checkpoint now at the bottom.
  - Edit: read-only side-by-side diff of the chosen file, with **Edit this file** when B is now.
  - Review: A, B and change, a chart of the overall score at each reviewed version, and a table per area. Scores come from the version, or else from the score history entry with the same text hash. "Not reviewed at this version" otherwise.
  - Tests: pass rate, cost and time from A to B, how many cells flipped, and a table with A and B columns per setup. "Neither version has test results" otherwise. Now uses this session's run, or the latest version's when the files haven't changed since.
- **History page**: checkpoint naming and the undo list stay; the checkbox comparison is replaced by a list of versions with Compare with now and Restore.
- **Tests**: `tests/history.test.mjs` (versions, dedupe, merge, prune, migration, file status), `tests/versions.test.mjs` (side-by-side rows, tally, test table, headline), and renderer steps for the Timeline tab, History mode's Edit, Files, Swap, markers, empty Review and Tests, review scores after a review (both sides reviewed: change and chart range), test results after a run, and versions surviving commit. The desktop smoke test checks the shortcut through the real menu on a prompt file, and that commit keeps a commit version in app data. 230 unit tests, build, renderer and desktop tests pass.

## Decisions and why
- **Ctrl/Cmd+Shift+H, not Ctrl+H**: Cmd+H hides the app on a Mac.
- **Versions in the existing history file in app data**, not in the skill folder: same place as before, and review scores aren't written to the skill.
- **Store each text once**: a review or test run that changes nothing new costs a few keys, so saving often is cheap.
- **Markers are set by buttons, not dragged**, and B is read-only: smaller first slice; editing goes through Edit this file.
- **The History page stays**, for naming checkpoints and the undo list.

## Not done (follow-up issue)
Review a version, run tests at A, "what moved the score", comments per version, dragging the markers, an editable B side, filtering tests by case folder, and opening History mode from a score chip.
