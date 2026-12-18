# Intent for #38: Add an "Optimize" button

From the issue's intent comment. Nobody has answered its open questions yet, so each answer below is a **default the spec chose**, not the owner's. The owner can overrule any of them in the pull request review.

## Summary
Add an **Optimize** action to the Review page. It repeats two steps: review the current file, then apply the review's fixes. The user can watch the scores change each pass and stop it at any time. It also stops on its own at a target score, a time limit or a cost limit.

## Type and rationale
Feature. Review (`runReview`) and "Accept all N fixes" (`acceptAll`) already exist, but each runs once per click. Running them in an automatic loop with stop conditions is new.

## Problem or goal
Today, raising a file's score means clicking Review, then Accept all, then Review again, by hand. The goal is one button that runs this loop and keeps the user informed:
- The scorecard and Score history (#33) update after each pass, along with the pass count, time and money spent.
- A Stop control works at any point.
- Optional limits: a target score, a maximum run time and a maximum cost. The run stops at whichever it reaches first.

## Affected areas (file paths)
- `src/app.tsx`: `runReview` (~1995), `acceptAll` (~2615), `askModel` (~1605), the Review page buttons and scorecard (~2800), `recordReview` / `ScoreHistory`, `track()` checkpoints
- `src/review.ts` (`applyComment`, `Comment.rewrite`), `src/scores.ts` (`addEntry` skips exact repeats and keeps at most 50 entries)
- `src/profiles.ts` (`money`, cost)
- Stop and cancel plumbing, if needed: `desktop/preload.ts`, `desktop/main.ts`, `desktop/providers.ts`. The spec doesn't need it, since Stop doesn't cancel requests in flight.
- `src/style.css`, `docs/design.md`, `tests/renderer.mjs`, `tests/review.test.mjs`, `tests/scores.test.mjs`

## Acceptance hints
- An Optimize button sits next to Review. While it runs, a visible Stop button and live progress show the pass, the current overall score, time and cost.
- Each pass is a normal review followed by accepting the fixable open comments. It records a score-history entry and an undoable History step.
- The run stops at the target score, the time limit or the cost limit, whichever comes first. It also stops when a pass has no fixes to apply or the score stops improving. It says why it stopped.
- Stop ends the run cleanly and leaves the file in a consistent state.
- An error stops the run and shows the same way review errors do.

## Open questions and the defaults chosen
| Question | Default in the spec |
|---|---|
| Is the target the overall score or a per-area score? | The **overall** score (1–5). The run stops when it is at or above the target. |
| What does a cost cap do when the cost is unknown? | If the reviewer model has no price, the cost field is **disabled** with a note before the run can start. If a price still turns out unknown during a run that has a cost limit, the run stops and says why. |
| Does Stop cancel the request in progress, or wait for it? | Requests can't be cancelled, so Stop takes effect **before the next model request**. Requests already sent finish and their cost counts. The unfinished pass is thrown away and the file stays as the last finished pass left it. The UI shows "Stopping…" until then. Time and cost limits work the same way. |
| What if the user edits or switches files during a run? | **No lock.** The run is tied to the file it started on. Switching files or workspaces stops it, and so does changing "Written for" or the reviewer model. If the file's text changes (the user, the assistant, a reload from disk, undo), the pass's fixes are not applied and the run stops with "The file changed during the run". |
| Undo: one checkpoint per pass, or one for the whole run? | **One History step per pass**, the same step "Accept all" records today. |
| Skip comments without a rewrite, or ask the model to fix them? | **Skip** them, the same as "Accept all". |
| Should the limits have defaults or be kept in Settings? A CLI `optimize`? | All limits start **empty (off)**. The last values used are kept in local storage and shown beside the button, not in Settings. **No CLI** command, since the CLI has no review command. A hidden safety limit of 20 passes always applies. |
