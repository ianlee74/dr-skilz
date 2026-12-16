# 0027: Review meter misalignment

Issue #27. On the Review page, filled meter blocks sat lower than the grey empty blocks when they were yellow or red; green rows lined up. Cause: `.review .warn, .review .bad { margin: 10px 0 0; }` in `src/style.css`, meant for the review's warning and error paragraphs, also matched the filled `<i class="on warn|bad">` meter blocks and the overall score `<b class="warn|bad">`.

## What was built
- **Selector scoped to paragraphs:** the rule is now `.review p.warn, .review p.bad`. The two messages it was written for (review error and "The file changed since this review.") are both `<p>` and keep their 10px gap. No change to `src/app.tsx`.
- **Overall score fixed too:** the big number no longer moves down when it is yellow, red or "—".
- **Tests** in `tests/renderer.mjs`, review section (mock data: Clarity 4 green, Consistency 2 red, overall 3 yellow): every block in each meter has the same top and height; filled blocks have 0px top margin; the overall `<b>` has 0px top margin while `warn`; the stale warning has 10px top margin. The alignment check failed before the fix (red blocks 5px low) and passes after; all 96 unit tests pass.

## Decisions and why
- **Scope the cause, not patch the symptoms:** one selector change fixes it in one place. Turned down: `margin: 0` overrides on `.bar i` / `.overall b` as a guard, not needed while the rule only hits `<p>`.
- **Overall number in the same change:** it matched the same selector and acceptance says it mustn't move with colour. It now sits 10px higher than before for yellow/red.
- **No new meter class:** `span.bar` also picks up the generic `.bar` rule (padding, border, background), but that hits every row equally so it isn't this bug. Renaming would restyle all meters; left as a possible follow-up.
- **Turned down:** changes to colours, block size, score thresholds or meter markup.
- **Not checked:** the plan's by-eye check in the running app was skipped (unattended run); the renderer checks measure the same geometry.
