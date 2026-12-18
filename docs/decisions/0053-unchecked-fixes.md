# 0053: Unchecked fixes and Write a fix

Issue #53 (Review suggestions Fix button). Every open review comment now has a button that changes the document. Before, a comment got **Accept** only when its fix passed checking; the rest showed only Reject and Discuss. Nobody answered the spec's open questions, so the spec's defaults were used; the owner can overrule them.

## What was built
- **Data** (`src/review.ts`): `Issue.draft` (`{ quote, rewrite, why }`) is a fix that wasn't checked or didn't pass. It lives on the verdict's issue, so a review of unchanged text keeps it. `Comment.unchecked` is the reason. `checkedFix(c)` (a rewrite and no `unchecked`) drives every count and bulk action. Old saved reviews have no `unchecked` and every rewrite in them was checked, so no migration and no `RUBRIC` bump.
- **Keeping dropped fixes** (`reviewText`): a `drafts` map keeps the first reason each candidate edit was dropped (unfinished sentence, code check, verifiers' "doesn't fix"/"breaks", the lookahead's three cases, overlap skipped by `applyAll`, the round-3 clear), plus a catch-all "No set of fixes passed checking together." for edits checked alone but not kept. Edits that don't apply get no draft. No requests added: the tests still count 17, 10 and 24.
- **Write a fix** (`writeFix`): one `repairPrompt` request for one comment, then placement, `unfinished` and the code checks in code. Null when nothing usable returns; throws when the request fails.
- **App** (`src/app.tsx`): `Bubble` shows a primary Accept (checked), a **Not checked** tag, reason and plain Accept (unchecked), or **Write a fix** / **Writing a fix…** / **Try again** (no fix, including "About the whole file" and "Appears more than once"). `writeFixFor` stores the result on the comment and the verdict's issue immutably and saves the review; it discards the result if a new review replaced it or a Review/Optimize run is going.
- **Also:** `scripts/review-bench.mjs` accepts checked fixes only so its never-lowers measurement stays valid; the Review page intro no longer says every fix is checked; `docs/design.md` updated.

## Decisions and why
- **Show dropped fixes, labelled, rather than make the review try harder.** Costs nothing and takes no longer. Turned down: more repair or verify passes in every review.
- **Write a fix asks on click and is never verified.** Only code's free checks run; a failure changes the reason. Turned down: verifiers or a lookahead per click (10-20 requests each); the label already says where the user stands.
- **0038 stands for Accept all and Optimize:** both apply checked fixes only, so there accepting still never lowers the score. Accept all's title says "Applies the checked fixes only" when an unchecked fix is open.
- **`offered()` stays verified-only**, so accepting an unchecked fix makes `afterFixes` return null and the next review judges the file again. The score can move either way; `design.md` now promises "never lowers" for checked fixes only.
- **Drafts never carry into a new review's fixes:** `unverify` and `afterFixes` strip them, so a rewrite can't hit changed text.
- **An empty-quote comment takes the fix's quote** (like `fixQuote`) and moves into the margin. A failing verdict with no issues gets `issues: [{ comment: "", draft }]`.
- **No fix button on "Already changed" comments**, whose text (and maybe problem) is gone. Turned down: fix buttons on the Review page list and on assistant suggestion cards (separate features).
- **Known gap:** a comment with a fix whose quote later appears twice shows the "write a fix" hint but no button, per the spec's no-fix-only rule. Not done: a visual check in light and dark themes.
