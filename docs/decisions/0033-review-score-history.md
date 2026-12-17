# 0033: Review score history

Issue #33. The Review page shows how a file's scores changed across reviews: an overall chart, a small chart per area and a list of past reviews with the change from the one before.

## What was built
- **Helpers** (new `src/scores.ts`, pure): `HistoryEntry` (time, overall, area scores, target, reviewer, `RUBRIC`, FNV-1a text hash), `entryOf`, `sameSetup`, `addEntry` (skips an exact repeat, caps at 50, never mutates), `changeOf` (rounded to 0.1, never -0, `null` across a setup change) and `chart`. It keeps its own copy of `overall()` because it may only import types from `review.ts`; a unit test checks they agree.
- **Storage** (`src/app.tsx`): localStorage `dr-skilz.reviewHistory`, keyed like `dr-skilz.reviews`, 40 files, most recent first, writes in a `try` so full storage only stops growth. Helpers are `scoreHistoryOf`/`reviewedAt` (`historyOf`/`whenOf` were taken).
- **UI**: a Score history block above Comments (or under the buttons with no current review): inline SVG overall chart with 1/3/5 labels, coloured dots with titles, dashed `.setup-break` lines; per-area mini charts; one-review message; newest-first table with 10 rows then Show all / Show fewer. Styles scoped under `.review .score-history`; `docs/design.md` updated.
- **Tests**: `tests/scores.test.mjs` (21 cases) and renderer steps counting rows relative to the step before, plus a reload and a seeded 12-entry history. 150 unit tests, type check, build and renderer pass. Light theme and 0/2-entry states not checked by eye.

## Decisions and why
- **One history per file, setup recorded per entry.** Charts break and the list shows `—` ("New setup, not compared") where target, reviewer or checklist changes. Turned down: resetting or splitting the history per setup, which would hide progress across a model switch.
- **Only dedupe rule is an exact repeat** (same text hash, setup and scores). No gate on `r.calls`, because a review after accepted fixes can send nothing yet raise the score. Turned down: recording only reviews that sent requests.
- **Scores only, not comments or checklists**, to keep storage small; the current review stays the only full one. Kept out of checkpoints and `evals/`, so Commit and Discard don't touch it.
- **Inline SVG, no chart dependency**; points spaced by index, not time, since reviews come in bursts.
- **A `div`, not a `section`**: the global `section { display: flex }` rule laid the history out sideways.
