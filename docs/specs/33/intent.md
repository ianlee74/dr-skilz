# Intent for #33: Review score history

Source: the intent comment on ianlee74/dr-skilz#33. Nobody answered its open questions, so the answers below are the spec's defaults, taken from the assessment notes. The owner can override any of them on the issue.

## Summary
Add a score history to the Review page. You can look back at earlier reviews of the open file and see how the overall score and each area's score changed over time, with a chart of the trend.

## Type and rationale
Feature. Nothing like this exists yet. Today the app keeps only the latest review of each file, so this adds new storage and new UI.

## Problem or goal
Each new review overwrites the last one. `saveReview` in `src/app.tsx` keeps one `SavedReview` per file, keyed by workspace root and file path, in localStorage (`dr-skilz.reviews`, capped at 40 files). `SavedReview` has no timestamp. While improving a skill, the user wants to:
- see a list of earlier reviews with their scores and when they ran
- see a chart of the overall score and of each area (Clarity, Consistency, Token efficiency, Description, Fit for target) across the testing period.

The design says scores are repeatable and accepting fixes never lowers them, so a history is a useful way to show progress.

## Affected areas
- `src/app.tsx`: `saveReview`, `runReview`, `ReviewView` (the scorecard)
- `src/review.ts`: `Score`, `Review`, `overall`, `AREAS`, `RUBRIC` (read only)
- new `src/scores.ts`: pure history helpers
- `src/style.css`: Review page styles
- `docs/design.md`: the Review section
- `tests/scores.test.mjs` (new), `tests/renderer.mjs`

## Acceptance
- Each finished review that sent requests adds an entry with a time, overall score, per-area scores, target model, reviewer model and checklist version (`RUBRIC`).
- The entries are still there after a restart.
- The Review page lists earlier reviews of the open file, each with its overall score and the change from the one before.
- A chart shows the overall score over time, and small charts show each area's score over time, on a 1–5 scale.
- Reviewing unchanged text, where the last review stands and nothing is sent, adds no entry.
- The page still works with a single review or none.

## Open questions and the answers used
1. **Split or reset when the target model, reviewer model or `RUBRIC` changes?** Neither. Keep one history per file and record the setup on each entry. The charts break the line where the setup changes and mark the spot. The list shows each entry's target and reviewer, and shows no change figure across a setup change.
2. **Where does the history live?** In localStorage under a new key, `dr-skilz.reviewHistory`, next to the current review and keyed the same way (workspace root + file path). Up to 50 entries per file and 40 files. It isn't in checkpoints or `evals/`, so Commit and Discard don't touch it.
3. **Open a past review's full comments and checklist?** No. Entries hold scores only, to keep storage small. The current review stays the only one with comments and a checklist.
4. **Does "Review again" on unchanged text count as a new point?** No. An entry is skipped when its text, setup and scores all match the last entry, which is what a review of unchanged text gives. A review after accepting fixes is still recorded, even when it sent nothing.
5. **One chart or small charts per area? A new charting dependency?** One larger chart for the overall score, plus a small chart per area. They're drawn as inline SVG, with no new dependency.
