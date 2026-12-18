---
issue: 38
type: Feature
risk: medium
files_touched:
  - src/optimize.ts
  - src/app.tsx
  - src/style.css
  - tests/optimize.test.mjs
  - tests/review.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - docs/decisions/0038-optimize.md
---

# Spec for #38: Add an "Optimize" button

## Goal
One button on the Review page that repeats **review, then accept all fixes** on the open file until a stop condition is met. The scorecard and Score history update after every pass, and a progress line shows the pass, score, time and cost. The user can stop the run at any time and can set an optional target score, time limit and cost limit.

Nobody has answered the intent's open questions, so this spec uses defaults (see `intent.md`). The owner can overrule them in review.

## Scope
- A pure module, `src/optimize.ts`, for the stop rules, limit parsing and messages. It imports only types (like `src/scores.ts`) so `node --test` can load it.
- In `src/app.tsx`:
  - split `runReview` into a reusable review of a given file;
  - make `acceptAll` return how many fixes it applied;
  - add the Optimize loop and its state;
  - add the Optimize, Stop and limit controls, the progress line and the end message.
- Styles in `src/style.css`, scoped under `.review`.
- Tests: a new `tests/optimize.test.mjs`, one case in `tests/review.test.mjs` and a renderer section in `tests/renderer.mjs`.
- Docs: the Review section of `docs/design.md` and a new decision record, `docs/decisions/0038-optimize.md`.

## Non-goals
- Cancelling a model request already sent. There's no abort path through `askModel` → preload → main → providers, and none is added.
- A CLI `optimize` command. The CLI has no review command.
- A per-area target. Only the overall score is a target.
- Asking the model to write fixes for comments that have none. They are skipped, as "Accept all" skips them.
- Locking the editor or file switching during a run.
- Changing how a review scores, carries verdicts over, or verifies fixes.
- Settings-page controls. The limits sit beside the button.
- Running in the background on a file other than the one on screen.

## Behaviour

### Controls (Review page, in the row with "Written for" and Review)
- **Optimize** button next to the Review button. It is disabled while a review or a run is going, and while a limit field holds an invalid value.
- Three optional limit fields after it, all empty (off) by default:
  - **Stop at score**: a number from 1.0 to 5.0, in steps of 0.1.
  - **Max minutes**: a positive number.
  - **Max cost ($)**: a positive number. The field is disabled when the reviewer model (`profileOf(s.assistantModel)`) has no price (`pricing.input` or `pricing.output` missing), with the title "The reviewer model has no price, so a cost limit can't be kept". A free model (price 0) is allowed.
- An invalid value marks its field `aria-invalid` and disables Optimize. Empty means off.
- The last values used are saved when a run starts, in localStorage under `dr-skilz.optimize` as `{ target, minutes, cost }` (numbers or null), and restored on load. A corrupt or missing entry falls back to all empty.

### A run
State lives at module level in `src/app.tsx`, like `reviewing`: `optimizing = { w, d, target, model, began, spent, passes: {overall, applied}[], start, stopping, reason } | null`. The run is tied to the workspace and file it starts on (`w`, `d`), and to the target and reviewer model names at the start. It does not read `ws()`/`current()` again.

Each pass:
1. **Review** the file with the same code path as the Review button: carried-over verdicts and accepted keys, saving the review and recording a score-history entry. The first pass may send nothing if the file is unchanged since its last review, and still counts as a pass.
2. **Decide** in this order, using `afterReview` in `src/optimize.ts`:
   1. The overall score is at or above the target: stop, reason **target**. The fixes are not applied, so the file and scorecard match.
   2. No open comments have a rewrite: stop, reason **no-fixes**.
   3. From pass 2 on, the overall score is not strictly higher than the previous pass of this run (rounded to 0.1): stop, reason **no-gain**. A `null` overall never meets the target and counts as no gain.
   4. This was the 20th review (`MAX_PASSES = 20`): stop, reason **max-passes**.
3. **Check the file** before applying: if `d.text` is no longer the text just reviewed, stop with reason **changed** and apply nothing.
4. **Apply** with `acceptAll(w, d)`. This records one History step ("accepted N review comments", by the assistant). Comments without a rewrite are skipped. If it applies 0 fixes (every fix failed to apply), stop, reason **no-fixes**.
5. Go back to step 1.

The loop always ends on a review, unless the user stops it, a limit is reached mid-pass, the file changes or an error occurs.

### Stop and the limits mid-pass
- Each model request in a pass goes through a wrapper around `ask`. Before each request it calls `limitHit` in `src/optimize.ts` and checks the run's own conditions. It throws a private `Stopped` sentinel when any of these hold:
  - the user pressed Stop (**stopped**);
  - the elapsed time is at or past Max minutes (**time**);
  - money spent is at or past Max cost (**cost**);
  - a cost limit is set and a request's cost came back `null` (**cost-unknown**);
  - the workspace or file on screen is no longer `w`/`d` (**switched**);
  - the target model of `w` or the reviewer model changed (**setup**);
  - the file's text no longer matches what this pass is reviewing (**changed**).
- The flag stays set: every later request in that pass throws too. Some paths in `reviewText` swallow errors from `ask` (verifier votes, the repair request and the one-retry in `sample`). So **any review that resolves after the flag was set is discarded**. The check sits inside `reviewFile`, between `reviewText` resolving and `reviews.set` / `saveReview` / `recordReview`: `reviewFile` takes a `discard?: () => boolean` and throws `Stopped` when it returns true. An unfinished pass is never saved, recorded or applied.
- **Cost is counted per request, as each one finishes.** `reviewFile` takes an `onCost?: (cost: number | null) => void`, which the `ask` callback calls with each `askModel` result's `cost`. The run adds it to `optimizing.spent` (once `null`, it stays `null`). The run total and the mid-pass cost limit use this live total, not `reviewFile`'s return value, so the cost of a pass thrown away still counts.
- Requests already sent finish, since they can't be cancelled, and their cost is added to the run's total. A judge round sends 7–19 requests in parallel, so a time or cost limit can be passed by up to one batch of requests. The design doc and the decision record say so.
- The same conditions are also checked between passes, so a limit reached while applying fixes stops the run before the next review.
- After Stop is pressed, the Stop button reads **Stopping…** and is disabled, and the progress line says "Stopping after the requests in progress…".

### Errors
An error from a review stops the run with reason **error**. It is shown in the existing `reviewError` paragraph, and the end message reads "Optimize stopped after an error." The file stays as the last finished pass left it.

### Progress and end message
- While running, a line under the controls (class `optimize-status`, `aria-live="polite"`) reads:
  `Optimizing · pass 3 · score 3.2 → 4.1 · 2m 14s · $0.84`
  - The score shows the start (the file's review score before the run, or the first pass's) → the latest pass. Before the first pass finishes it reads `score —`.
  - The time is wall time since the start, redrawn once a second.
  - The cost is the run's total from `money()`. It reads "price unknown" when any request's cost was unknown.
- The scorecard, comments and Score history update after each pass through the existing rendering, because each pass saves its review and records an entry.
- When the run ends, the line is replaced by an end message that stays until the next Review or Optimize:
  `Optimize stopped: <reason>. 3 passes · 3.2 → 4.6 · 4m 02s · $1.20`
  The reason texts are in `design.md`.

### Other controls during a run
- Review button: disabled; it reads "Optimizing…".
- "Written for" select: disabled.
- "Accept all N fixes": disabled.
- Accept and Reject in the editor margin stay usable. A change to the text stops the run (reason **changed**) before the next request or before applying.
- Switching files or workspaces, or changing the reviewer model in Settings, stops the run at its next check.
- Stop and the progress line are only on the Review page, which is intended. Leaving Review for another page of the same file (Edit, Run, History…) doesn't stop the run, and going back to Review shows its progress and Stop. To keep a run visible elsewhere, the **Review** nav button in the sidebar shows a small running dot (`.optimizing`, title "Optimize is running") while a run is going.

## Edge cases
- **Already at the target**: pass 1 reviews (often sending nothing) and stops with **target**. The text is unchanged and no History step is added.
- **No file open**: the Review page placeholder shows and there is no Optimize button.
- **Stale review at the start**: pass 1 reviews the current text, as Review again does.
- **Stop pressed during the first request batch**: no pass finishes, the text is unchanged, the end message says 0 passes, and the money spent still shows.
- **Stop pressed while fixes are being applied**: applying is synchronous, so that pass completes, and the run stops before the next review.
- **Unknown cost with no cost limit**: the run continues, and the cost reads "price unknown".
- **Score history cap**: a run adds up to 20 entries. Repeats are skipped by `addEntry`, so older entries can drop past the 50-entry cap. This is expected.
- **Window closed or reloaded mid-run**: the run is lost. The text holds whatever the last applied pass left, which was persisted by `acceptAll`. An unfinished pass saved nothing.
- **Workspace or file closed mid-run**: treated as **switched**.
- **Undo**: each pass is its own History step, so the user can step back one pass at a time.

## Tests that prove it
- `tests/optimize.test.mjs` (new; the `node --test tests/*.test.mjs` glob picks it up) covers:
  - `afterReview` order: target before no-fixes before no-gain before max-passes;
  - no no-gain on pass 1;
  - strictly greater, so equal is no gain;
  - `null` overall;
  - pass 20 stops;
  - `limitHit`: time at and past the limit, cost at and past the limit, null cost with and without a limit, no limits;
  - `parseLimits`: empty, `"0"`, negative, a target above 5 or below 1, non-numbers, a target rounded to 0.1, a corrupt stored value;
  - `stopMessage` for every reason, and duration formatting (`45s`, `2m 14s`, `1h 03m`).
- `tests/review.test.mjs` adds one case: `reviewText` rejects when every `ask` call throws. The sticky sentinel relies on this.
- `tests/renderer.mjs` adds a section after the existing score-history steps, with the stub model. The stub's `chat` handler gets a hold hook: when `window.holdChat` is a promise, it awaits it before replying. That keeps a run mid-pass for the Stop, disabled-controls and edit steps. The steps:
  - Optimize runs, the progress line appears, and the run ends with a no-fixes, no-gain or target message.
  - Score history gains one row per pass that changed the text.
  - History lists an "accepted … review comment(s)" step per applied pass.
  - Stop pressed at once shows "Stopping…", then "you stopped it", and the text is unchanged.
  - A target at or below the current score stops after one pass with the target message, and the text is unchanged.
  - Review, "Written for" and Accept all are disabled during a run.
  - Editing the file during a run stops it with the changed message.
  - The Review nav button shows the running dot during a run and not after it.
  - The limit values survive a reload.
  - An invalid limit disables Optimize.
- `npm test`, the type check and build (`npm run build`) and `npm run test:renderer` all pass.

## Risks
- **Money**: a loop that spends unattended. The safeguards are the hard pass limit, the optional limits, stop-on-no-gain and a visible running cost. Limits can be passed by up to one parallel batch of requests, as documented.
- **The sentinel relies on how `reviewText` handles errors**: swallowed errors could let a review "finish" on fake empty answers. That's why any review that resolves after the flag was set is discarded, not trusted.
- **Refactoring `runReview`**: the Review button must behave exactly as before. The existing renderer review steps guard this.
- **Shared module-level state** (`reviewing`, `reviewError`, `reviews`): a run and a manual action must not overlap. The disabled controls and the run's checks enforce this.
- **The score can't drop**: the design says accepting verified fixes never lowers the score. If it does, the no-gain rule stops the run after one pass, so a drift can't compound.
