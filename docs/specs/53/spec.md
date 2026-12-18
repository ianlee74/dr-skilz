---
issue: 53
type: Feature
risk: medium
files_touched:
  - src/review.ts
  - src/app.tsx
  - src/style.css
  - tests/review.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - docs/decisions/0053-unchecked-fixes.md
---

# Spec for #53: Review suggestions Fix button

## Goal
Every open review comment gets a button that changes the document:
- **Accept** for a fix the review checked, as today.
- **Accept** under a **Not checked** label, with the reason, for a fix the checking dropped.
- **Write a fix** when the review has no fix at all. It asks the model for one fix on click and shows the result as Not checked.

Checked fixes keep every guarantee they have today. "Accept all N fixes" and Optimize still apply checked fixes only.

Nobody has answered the intent's open questions, so this spec uses defaults (see `intent.md`). The owner can overrule them in review.

## Scope
- `src/review.ts`:
  - Keep the candidate edits that the checking drops, with the reason, on the verdict's issue as `draft`.
  - Show drafts in `assemble` as unchecked comments.
  - Add `checkedFix(c)` and `writeFix(...)`, the on-click repair.
- `src/app.tsx`:
  - `Bubble` shows the label, the reason and the right button.
  - `writeFixFor` runs the on-click repair.
  - `acceptAll` and both `fixable` counts skip unchecked fixes.
- `src/style.css`: the Not checked label, scoped under `.bubble`.
- Tests in `tests/review.test.mjs` and `tests/renderer.mjs`.
- Docs: the review section of `docs/design.md` and a new `docs/decisions/0053-unchecked-fixes.md`.

## Non-goals
- **More repair or verify passes during a review.** Review request counts stay exactly as they are (the tests assert 17, 10 and 24).
- **Checking on-click fixes with verifiers or a lookahead.** They stay Not checked.
- **Counting unchecked fixes** in "Accept all N fixes" or Optimize's `fixable`. Optimize's stop rules in `src/optimize.ts` are unchanged.
- **The assistant's suggestion cards** ("Use rewrite" / "Remove it", `acceptCard`, `src/app.tsx` ~2800-2815). They are a separate feature and already always have a button.
- **The rubric and stored data.** `RUBRIC` is not bumped, and there is no migration of saved reviews.
- **The Review page comment list.** Its rows keep Show in editor and Restore. The fix buttons stay in the editor bubbles.
- **"Already changed" comments.** These are comments whose quote is no longer in the file, so the problem may be gone. They get no fix button, as today. Their hint says so.

## Behaviour

### Data (`src/review.ts`)
- `Issue` gains `draft?: { quote: string; rewrite: string; why: string }`. This is a fix that wasn't checked, or wasn't checked successfully. `quote` is the exact text it replaces, which may differ from the issue's `quote`. `why` is the plain-English reason it isn't checked. Drafts live on the verdict's issue, not only on the comment, so that a review of unchanged text (`review.ts:786`, which rebuilds comments from `prev.verdicts`) keeps them.
- `Comment` gains `unchecked?: string`, the reason. A comment with `rewrite` and no `unchecked` is a checked fix. Saved reviews from before this change have no `unchecked` field, and every rewrite in them was checked, so they read correctly with no migration.
- New export `checkedFix(c: Comment): boolean`, defined as `c.rewrite !== undefined && !c.unchecked`. Every count or bulk action that means "offered fixes" uses it.
- `assemble`, for each issue:
  - checked (`i.verified`): as today. `quote` is `fixQuote || quote`, and `rewrite` is `i.rewrite`.
  - otherwise, with a `draft`: `quote` is `draft.quote`, `rewrite` is `draft.rewrite`, and `unchecked` is `draft.why`.
  - otherwise: no rewrite, as today.
- `offered()` is unchanged. It still lists `verified` fixes only. **Invariant:** if the user accepts an unchecked fix, its key isn't among the offered edits, so `afterFixes` returns null and the next review judges the file again (anchored to the last one) instead of deriving verdicts. Accepting an unchecked fix can therefore change the score in either direction. That is what the label warns about.
- Drafts are never carried into a new review's fix pipeline:
  - `unverify` (`review.ts:795`) strips `draft` along with `verified` and `fixQuote`.
  - `afterFixes` (`review.ts:767`) strips `draft` as well.
  - A changed text gets fresh candidates and fresh drafts.

### Keeping dropped fixes (`reviewText`)
A map `drafts: Map<key, { quote, rewrite, why }>` records the **first** reason each candidate edit was dropped. It does not add any requests. In `fix()`, an issue that isn't in `ok` but has an entry in `drafts` keeps `draft`. Every other issue loses its rewrite, as today. An edit that "doesn't apply" (`applyComment` returns null) gets no draft, because it can't be accepted. The reasons, as shown to the user:

| Where it was dropped | `why` |
|---|---|
| `unfinished` | It may leave a sentence unfinished. |
| A code check fails | It makes another check fail: “{check text}”. |
| The verifiers don't say it fixes the problem | Checking didn't confirm it fixes this problem. |
| The verifiers say it breaks a check | It may make another check fail: “{check text}”. |
| Lookahead: its own check still fails | With all the fixes in, this problem was still found. |
| Lookahead: a check fails or loses credit on its lines | With all the fixes in, it may make another check fail: “{check text}”. |
| Lookahead: a check newly fails and can't be placed | With all the fixes in, another check failed. |
| Lookahead: `applyAll` skips it because its quote overlaps an earlier fix (`review.ts:519`, lost at `ok = r.applied`) | It overlaps another fix, so the two weren't checked together. |
| Cleared after 3 rounds, or not picked as the single fix | No set of fixes passed checking together. |
| The "more places" pass drops it | With all the fixes in, it may make another check fail: “{check text}”. Uses the lookahead rows above. |

`{check text}` is the check's `text` from `CHECKS`, cut to 80 characters with "…". With several broken checks, only the first is named.

### Writing a fix on click (`writeFix` in `src/review.ts`)
`writeFix({ skillFile, target, text, ask, verdicts, comment })` returns `Promise<{ quote, rewrite, why } | null>`:
- **The request.** It sends exactly one request: `repairPrompt(skillFile, target, passing, [{ n: 1, id: comment.check, comment: comment.comment, quote: comment.quote || undefined }])`. Here `passing` is the ids of the passing checks in `verdicts`.
- **The reply.** It parses the reply with `parseRepair`. It returns null if:
  - no fix comes back;
  - the fix's quote isn't in `text` exactly once (`findSource`);
  - the rewrite equals the quote;
  - `applyComment` returns null.
- **Free checks.** It runs these in code, with no requests:
  - `unfinished(text, edited)`;
  - the code checks on the edited text against the ones passing now.

  The first failure gives the matching reason from the table. Otherwise `why` is "Written on request; not checked by the reviewers."
- **Errors.** It throws if `ask` throws or the reply doesn't parse, so the caller can show the error.
- It never sets `verified`.

### The bubble (`Bubble` in `src/app.tsx`)
The labels are in `design.md`. Buttons, left to right:
- **Checked fix**, status open: **Accept** (primary), Reject, Discuss. Unchanged.
- **Unchecked fix**, status open: a small **Not checked** label above the rewrite, the reason as a hint line under it, then **Accept** (not primary), Reject, Discuss.
- **No fix**, status open, "About the whole file" or "Appears more than once": **Write a fix** (primary), Reject, Discuss.
  - While the request runs, the button reads **Writing a fix…** and is disabled.
  - On an error, the hint reads "Couldn't write a fix: {error}" and the button reads **Try again**.
  - When nothing usable comes back, the hint reads "No fix that fits the file came back. Try again, or edit it by hand." and the button reads **Try again**.
- **Already changed**: Reject and Discuss only, as today.
- Write a fix is disabled, with the title "Wait for the review to finish", while a Review or an Optimize run is going.

### `writeFixFor(w, d, i)` (`src/app.tsx`)
- **State.** A module-level `fixing: Map<string, "busy" | { error: string } | "none">` is keyed by `d.id + "#" + i`. It is cleared for a doc when a new review of it is kept.
- **Guards.** It returns at once if `reviewing`, `optimizing` or the key is busy.
- **The request.** It calls `writeFix` with `d.text` as it is on click, the review's verdicts, and an `ask` built as in `reviewFile` (the same `askModel` call and file-only context). It sends one request. The cost isn't added to the review's meta line.
- **Discarding.** When it resolves, the result is discarded if `reviews.get(d.id)` is no longer the same review object (a new review replaced it), or if `reviewing` or `optimizing` is set at that moment.
- **Keeping the result.** Otherwise:
  - Set `comments[i]` to `{ ...c, quote, rewrite, unchecked: why }`.
  - Set the same `draft` on the verdict's issue (found by `c.check` and the index in `c.key`).
    - A failing verdict with no issues (`assemble` makes up `{ comment: "" }` for it) has nothing to hang the draft on. In that case set the verdict's `issues` to `[{ comment: "", draft }]`.
    - Make every update immutably (new arrays and objects), never in place. An in-flight review may hold the old `verdicts` as `prev`.
  - Save the review with `saveReview`, keeping its text, target, model and meta.
  - Redraw.

  The comment now has a quote that appears once in the file. A general or repeated comment therefore becomes open and moves into the margin beside its line.
- **Edits meanwhile.** If the file was edited during the request, the result is still kept. Accept already does nothing (and redraws) when the quote isn't there once.

### Accepting
- Accept on either kind runs `acceptComment` unchanged: one History step, author assistant, undoable. The label is "accepted review comment" for a checked fix and "accepted review comment (not checked)" for an unchecked one.
- `acceptAll` skips comments where `checkedFix(c)` is false. The counts at `app.tsx` ~3121 (Optimize's `fixable`) and ~3890 ("Accept all N fixes") use `checkedFix` too.
- **Accept all N fixes** gets the title "Applies the checked fixes only" when any open comment has an unchecked fix.

## Edge cases
- **A review of unchanged text** (no requests) shows the same drafts and reasons as before, because they are on the verdicts.
- **A review of changed text** never reuses an old draft. It may produce a new one.
- **Reviews saved before this change** have no drafts. Comments without a fix show **Write a fix**.
- **Accepting an unchecked fix and then a checked one, then reviewing**: `afterFixes` returns null and the file is judged again. That's correct, if slower.
- **A drafted fix whose quote overlaps a checked fix's quote**: whichever the user accepts first wins. The other's status becomes Already changed if its quote is gone.
- **Write a fix on a comment whose check is a code check** (for example frontmatter): the same repair path. Its reason comes from re-running code checks.
- **Narrow margin (popover)** and the **Not shown here** list both render `Bubble`, so they get the same buttons.
- **Rendered mode**, for a comment that can't be anchored: the bubble is under Not shown here, with Write a fix or Accept as above. Accept edits the source text either way.
- **Discuss** still includes "Suggested rewrite" for unchecked fixes.
- **Reject** on an unchecked or written fix works as today. Restore brings back the comment with its draft.

## Tests

### `tests/review.test.mjs`
- **181** (verify:false): the comment now has `rewrite: "x"` and `unchecked: "Checking didn't confirm it fixes this problem."`, and `checkedFix` is false. `calls` is still 10.
- **201** (fails another check once it's in): the comment has the rewrite and an `unchecked` reason starting "No set of fixes passed checking together." or "With all the fixes in". `calls` is still 24.
- **17-call test**: the comment has no `unchecked`, and `checkedFix` is true.
- **New, `unfinished`**: a candidate dropped by `unfinished` is kept with that reason. A candidate that doesn't apply has no rewrite.
- **New, `offered()`**: it lists no drafts. `afterFixes` returns null when `accepted` holds an unchecked comment's key, and the next `review` sends requests (`calls > 0`).
- **New, unchanged text**: a review of unchanged text keeps drafts and reasons with `calls === 0`.
- **New, changed text**: the next candidate round doesn't see the old draft. A changed text whose judge gives no rewrite produces a repair request, not the old draft.
- **New, `writeFix`**:
  - exactly one request, and the prompt holds the comment;
  - returns quote, rewrite and the default reason;
  - null for an unplaceable quote, an empty `fixes`, or rewrite equal to quote;
  - the unfinished reason for a rewrite ending in "and";
  - the code-check reason when frontmatter breaks;
  - throws when `ask` throws;
  - an empty-quote comment sends no `At:` line.
- **New, overlap**: an edit that `applyAll` skips because it overlaps an earlier fix is kept as a draft with the overlap reason.
- **New, issue-less verdict**: a failing verdict with no issues that gets `issues: [{ comment: "", draft }]` keeps its draft on a review of unchanged text. On changed text it behaves as today (the draft is stripped).
- **New, `assemble`**: an issue with a draft gives a comment with the draft's quote. A verified issue ignores any draft.

### `tests/renderer.mjs`
The stub's repair branch (`has these problems`) returns a fix when `window.fixStub` is set.
- **1350**: the buttons are `["Write a fix", "Reject", "Discuss"]`.
- **Write a fix**: with `fixStub`, clicking it shows a `.bubble .unchecked` "Not checked" label, the reason hint and `["Accept", "Reject", "Discuss"]`.
- **Accepting it**: the text changes and History gains one "accepted review comment (not checked)" step. Undo restores the text.
- **Accept all**: the button only shows from 2 fixes, so use a review with two checked fixes and one unchecked one. Assert that it reads "Accept all 2 fixes" and has the title "Applies the checked fixes only". After clicking it, the unchecked comment is still open.
- **Failed repair**: with `fixStub` off (an empty `fixes`), clicking shows the "No fix that fits" hint and **Try again**.
- **Lines 1192** ("Accept", "Reject", "Discuss" for a checked fix) and **1421** ("Accept all 2 fixes") pass unchanged.

### Commands
`npm test`, `npx tsc`, `npm run build`, `npm run test:renderer` and `npm run test:desktop` pass.

## Risks
- **Score trust.** Unchecked fixes can lower the score. This is handled by the label and the reason, by keeping them out of Accept all and Optimize, and by the `offered()` invariant that makes the next review judge the file again. The decision record says so, and `design.md` line 47 changes from "accepting a suggested fix never lowers it" to "accepting a checked fix".
- **Quote mix-ups.** A draft's quote can differ from the issue's quote. Keeping it in its own `draft` field, and stripping it in `unverify` and `afterFixes`, stops a rewrite being reused against the wrong text.
- **Saved review size.** Drafts add a little to each saved review in localStorage, which is capped at 40 files. If storage is full, `saveReview` already swallows the error.
- **Cost.** Write a fix is one paid request per click, with no limit. It runs only when the user clicks.
- **Confusion between the two Accepts.** The label, the reason and the non-primary button style tell them apart. A renderer test checks the label.
