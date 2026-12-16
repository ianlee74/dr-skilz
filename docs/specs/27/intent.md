# Intent for #27: Review meter misalignment

## Summary
On the review screen, the score meter's filled blocks don't line up with the empty shaded blocks when they are yellow (warn) or red (bad). Green blocks line up fine. All meter blocks should sit on the same line whatever their colour.

## Type and rationale
Bug: the meter already exists and only renders wrong for some scores.

## Problem (reproduction and cause)
**Reproduce:** run a review that returns area scores of 1–3 (red or yellow) and 4–5 (green). In the scorecard, the filled blocks of rows scoring 1–3 sit lower than the grey empty blocks to their right. Rows scoring 4–5 line up.

**Cause (confirmed in the assessment):** `src/style.css` (around line 1706) has `.review .warn, .review .bad { margin: 10px 0 0; }`, meant for the warning and error paragraphs on the review screen. Filled meter segments are `<i className="on warn">` / `<i className="on bad">` inside `div.view.review` (`src/app.tsx` around line 2234), so they match the rule and get a 10px top margin inside the flex `.bar`, which pushes them down. `on good` has no such rule. The overall score `<b className="warn|bad">` (`src/app.tsx` around line 2225) matches the same rule and moves 10px down when it is yellow or red.

## Affected areas
- `src/style.css`: the `.review .warn, .review .bad` rule and the `.bar` / `.bar i` meter styles.
- `src/app.tsx`: scorecard markup (read only; no change needed for the chosen fix).
- `tests/renderer.mjs`: the review section of the renderer test.

## Acceptance
- For scores 1 to 5, the filled and empty blocks in each row share the same top edge and height.
- Red, yellow and green blocks line up the same way.
- "The file changed since this review." and the review error message keep their current spacing (10px top margin).
- The large overall score number doesn't shift up or down depending on its colour.

## Open questions, as settled
1. *Fix the overall score number in the same change?* **Yes.** It matches the same selector, and the acceptance says it must not move with colour (settled by the assessment).
2. *Give the meter its own class name to avoid the generic `.bar` rule (`src/style.css` around line 303)?* **Not in this change.** That rule affects every row equally, so it isn't the misalignment, and removing it would change how every meter looks. It is listed as a possible follow-up in the spec.
