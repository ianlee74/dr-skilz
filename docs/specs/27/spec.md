---
issue: 27
type: Bug
risk: low
files_touched:
  - src/style.css
  - tests/renderer.mjs
---

# Spec for #27: Review meter misalignment

## Goal
On the Review page, every block of every score meter sits on the same line, whatever the score and colour, and the large overall score stays in the same place whether it is green, yellow or red. The review screen's warning and error paragraphs keep their spacing.

## Scope
- `src/style.css`: change the selector of the review message rule (around line 1706) from
  ```css
  .review .warn,
  .review .bad { margin: 10px 0 0; }
  ```
  to
  ```css
  .review p.warn,
  .review p.bad { margin: 10px 0 0; }
  ```
  The two messages it was written for are both `<p>`: the review error (`<p className="bad">`, `src/app.tsx` around line 2219) and the stale warning (`<p className="warn">The file changed since this review.</p>`, around line 2222). Nothing else in the review view uses `warn` / `bad` on a `<p>`.
- `tests/renderer.mjs`: add geometry and spacing checks to the existing review section (around line 678).

No change to `src/app.tsx`.

## Non-goals (each with its alternative)
- **No new class name for the meter.** `span.bar` also matches the generic `.bar, .notice, footer` rule (`src/style.css` around line 303: padding 9px 14px, bottom border, `--bar` background). It applies to every row the same way, so it doesn't cause this bug. Renaming it (for example to `meter`) would change how all meters look. *Alternative:* rename in a follow-up issue if the owner wants the meter to lose that padding, border and background.
- **No `margin: 0` overrides on `.bar i` / `.overall b`.** Scoping the rule fixes the cause in one place. *Alternative:* add the overrides too as a belt-and-braces guard; not needed while the rule is scoped to `<p>`.
- **No change to colours, block size, scoring thresholds or the meter markup.**

## Behaviour
- Meter rows scoring 1–3 (red/yellow filled blocks) render with filled and empty blocks on the same top edge, exactly as rows scoring 4–5 already do.
- The overall score `<b>` has no top margin in any colour; its vertical position is the same for good, warn and bad.
- The stale warning and the review error still have a 10px top margin and the warn/bad text colour from the global `.warn` / `.bad` rules (`src/style.css` around line 953).

## Edge cases
- **Score 5:** no empty blocks; all five green blocks aligned (unchanged).
- **Score 0 or a score with no filled blocks:** all blocks are empty grey; unchanged.
- **Overall score "—"** (no score): `<b>` has class `bad` (the ternary falls through for `undefined`); it no longer gets the 10px margin either.
- **Other `.warn` / `.bad` elements elsewhere** (Tests view, assistant panel, Settings): not inside `.review`, so unaffected.
- **Themes:** only margin changes; colours come from theme variables and are untouched.

## Tests that prove it
In `tests/renderer.mjs`, review section, after `.scorecard` appears (the mocked review already returns Clarity 4 = green, Consistency 2 = red, overall 3 = yellow):
1. For each `.scorecard .bar`, read `getBoundingClientRect()` of every `<i>`; assert all have the same `top` and `height` (rounded). Covers a green row and a red row with both filled and empty blocks.
2. Assert `getComputedStyle(".scorecard .overall b").marginTop === "0px"` while it has class `warn` (overall 3).
3. Where the stale warning is shown (around line 751, "The file changed since this review."), assert its computed `marginTop` is `"10px"`.
4. Assert every filled `<i>` in the meters has computed `marginTop` `"0px"`.

Run `npm run test:renderer` and `npm test`. The first test fails before the fix (the red row's filled blocks are 10px lower) and passes after.

## Risks
- **Low.** One selector change. The only risk is a `warn`/`bad` element inside `.review` that isn't a `<p>` and relied on the margin; a search of the review view found none (`<small className="warn">` and `<span className="warn">` usages are in other views).
- The overall score's position no longer depends on its colour. That is the intended change, but for yellow/red scores the number will sit 10px higher than users are used to.
