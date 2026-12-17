# Plan for #33: Review score history

1. **Pure helpers.** Create `src/scores.ts` with `HistoryEntry`, `HISTORY_CAP`, `HISTORY_FILES`, `hashText`, `entryOf`, `sameSetup`, `addEntry`, `changeOf` and `chart`, as set out in spec.md. Use erasable TypeScript only, and `import type { Area, Review } from "./review.ts"`.
   Check: `npx tsc --noEmit` passes.

2. **Unit tests.** Add `tests/scores.test.mjs` with the cases listed under "Tests that prove it" in spec.md.
   Check: `npm test` passes, the new file included.

3. **Storage and recording.** In `src/app.tsx`, next to `REVIEWS_KEY`, add `HISTORY_KEY = "dr-skilz.reviewHistory"`, `scoreHistory()`, `historyOf(w, d)` and `recordReview(w, d, e)`: most recent file first, capped at `HISTORY_FILES`, writes in a `try`. In `runReview`, after `saveReview`, call `recordReview(w, d, entryOf(r.review, { at: Date.now(), target: targetName, model, text }))` after every successful review. Don't gate on `r.calls`: accepting fixes can give new scores with no requests sent. `addEntry`'s repeat check stops duplicates.
   Check: `npx tsc --noEmit`. In the app, review a file twice with no change in between, then accept a fix and review again. `localStorage["dr-skilz.reviewHistory"]` should have two entries for the file.

4. **Score history UI.** In `ReviewView`, add a `ScoreHistory` component fed by `historyOf(w, d)`. Render it after the summary and meta line and before Comments when there's a current review, or under the button row when there isn't. It draws the overall chart, the area charts, the one-entry message and the table with **Show all N reviews** / **Show fewer**, using `chart` and `changeOf`. Use the labels, class names and `aria-label`s in design.md (`.score-history`, `.history-chart`, `.history-areas`, `.setup-break`, `.history-list`).
   Check: `npm run build`. Run the app and look at the page with 0, 1, 2 and 12 or more entries, and after changing **Written for**.

5. **Styles.** In `src/style.css`, add rules under `.review .score-history`. The chart line uses the theme accent, the grid uses the border colour and the dots use the existing `good`/`warn`/`bad` colours. Area charts go in a responsive grid (`repeat(auto-fill, minmax(160px, 1fr))`), and the table is compact. Scope the new rules so they can't hit the scorecard. Keep the `.review p.warn, .review p.bad` rule from #27 as it is.
   Check: the existing #27 meter-alignment assertions in `tests/renderer.mjs` still pass, and the page looks right in the light and dark themes.

6. **Renderer tests.** Extend the review section of `tests/renderer.mjs` with the steps under "Tests that prove it": one row after the first review, no change after "nothing was sent", one more row after accepting a fix and reviewing again, one more row and a setup break after changing **Written for**, then storage contents and a reload. Count rows relative to the step before.
   Check: `npm run test:renderer` passes.

7. **Docs.** In `docs/design.md`, Review section: change the last sentence of the "Verdicts carry over" bullet so it says the last full review of each file is kept in local storage, and a score history of up to 50 reviews per file is kept beside it. Add a Review page bullet describing **Score history** (overall and area charts, list with changes, setup breaks, scores only, not touched by Commit/Discard). A later pipeline step writes the decision record under `docs/decisions/`, so this step doesn't.
   Check: read through the file. No other doc changes.

8. **Final check.** Run `npm test`, `npm run build` and `npm run test:renderer`. Then commit (`feat: review score history (#33)`).
