# Intent for #53: Review suggestions Fix button

Taken from the issue's intent comment. Nobody has answered its open questions yet, so each answer below is a **default the spec chose**, not the owner's. The owner can overrule any of them in the pull request review.

## Summary
Every review suggestion should come with a button that applies its recommended change to the document. Today some suggestions show only Reject and Discuss, with no Accept.

## Type and rationale
Feature. The missing button is intended behaviour, not a defect. A suggestion gets an Accept button only when the review has a fix (a quote and its rewrite) that passed checking. Fixes that fail checking are removed, and the comment is shown on its own. The design says "Fixes are checked twice before they're offered", and decision 0038 turned down having the model write unchecked fixes. The issue asks for new behaviour: every suggestion can be fixed.

## Problem or goal
To see it, review a file with several failing checks: some margin bubbles have Accept and some don't. A comment ends up with no rewrite (`rewrite` undefined) in any of these cases:
- The judge gave no rewrite and the repair request failed, or the fix's quote doesn't appear exactly once in the file (`candidates`, `src/review.ts` ~815-833).
- The verifiers vote that it doesn't fix the problem or that it breaks another check, it fails a code check, or it leaves a sentence unfinished (~839-849).
- The lookahead removes it. After three rounds without a clean set, every fix is cleared and at most one single fix is offered (~886-910).
- `fix()` / `assemble()` drop the rewrite from issues that aren't verified (~956-967, ~636-648).

The goal is that the user can always apply a suggested change, without losing the trust that checked fixes give.

## Affected areas
- `src/review.ts`: the `reviewText` fix pipeline, `assemble`, `Comment.rewrite`, `applyComment`
- `src/app.tsx`: `Bubble`, `acceptComment`, "Accept all N fixes", and the `fixable` counts that Optimize uses
- `src/optimize.ts`: the "no fixes" stop (its rule is unchanged; only the count it gets changes)
- `docs/design.md` (the review section) and a new decision record next to `docs/decisions/0038-optimize.md`
- tests for review and the renderer

## Acceptance
- Every open failing-check comment in the margin has a button that changes the document. Applying a fix is one History step and can be undone.
- Checked and unchecked fixes look different (a **Not checked** label, plus the reason), so the score guarantee stays clear.
- "Accept all" and Optimize keep using checked fixes only.
- Comments whose quote can't be found (empty quote, or text that appears more than once) are handled clearly: a fix is asked for when the user clicks.
- `docs/design.md` is updated.

## Open questions and the defaults chosen
1. **Show unchecked fixes, or make the review try harder?** *Default: show them, labelled.* A fix the checking dropped is kept and shown with a **Not checked** label and the reason it was dropped. The review does not send more repair or verify passes, so it costs the same and takes as long as today.
2. **A Fix button on a comment with no rewrite that asks the model on click?** *Default: yes.* **Write a fix** sends one repair request for that comment and shows the result as a Not checked fix. Code runs its free checks (unfinished sentence, code checks), and a failure only adds to the reason. Clicking Accept then applies it. The fix is never sent to verifiers, so it can't be labelled checked.
3. **Do unchecked fixes count toward "Accept all N fixes" and Optimize?** *Default: no.* Only checked fixes count, so decision 0038 ("comments without a rewrite are skipped") and the promise that accepting a fix never lowers the score both still hold for those paths.
4. **Comments with an empty quote (a check that fails with no place)?** *Default: Write a fix.* The repair prompt already asks the model to quote the line a missing thing belongs next to. Once the fix comes back, the comment takes the fix's quote (as checked fixes already do with `fixQuote`), so it moves into the margin beside that line.
5. **Is the screenshot from a skill file or another kind of document?** It doesn't matter: the change applies to every file the review runs on.
