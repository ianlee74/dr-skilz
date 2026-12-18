# 0038: Optimize

Issue #38. An **Optimize** button on the Review page repeats *review, then accept all fixes* on the open file until a stop rule, a limit, Stop or an error ends it, with live progress and a reason when it stops.

## What was built
- **Rules** (new `src/optimize.ts`, pure, types only): `parseLimits` (empty is off; target 1–5 rounded to 0.1, minutes and cost above 0), `storedFields` (the stored `{ target, minutes, cost }`, corrupt values fall back to empty), `limitHit` (time, then unknown cost with a cost limit, then cost), `afterReview` (target, then no fixes, then no gain from pass 2, then 20 passes), `stopMessage`, `progressLine` and `duration`. It keeps its own copy of `money()`; a unit test checks they agree.
- **App** (`src/app.tsx`): `runReview`'s body is now `reviewFile(w, d, hooks)`, which throws and takes `before` (called before each request, may throw `Stopped`), `sent` (each request's promise), `onCost` (each request's cost as it finishes) and `discard` (checked after the review resolves, before anything is saved). `acceptAll` returns how many fixes it applied. `optimize()` keeps its state in a module-level `optimizing`, tied to the workspace, file, target and reviewer it started on, and runs a 1-second redraw timer cleared in a `finally`.
- **UI**: Optimize/Stop beside Review, the three limit fields under them (`aria-invalid` and a disabled Optimize on a bad value), the `.optimize-status` line (`aria-live="polite"`), disabled Review, "Written for" and Accept all during a run, and an accent dot on the sidebar's Review button. Limits are saved to `dr-skilz.optimize` when a run starts.
- **Tests**: `tests/optimize.test.mjs` (stop order, strict gain, null scores, pass 20, limits at and past, parsing, every message); a `tests/review.test.mjs` case that a review rejects when every request throws; renderer steps for an invalid limit, a held run's disabled controls and progress, Stop, a run that ends on its own (one History step and one history entry), a target already met, an edit mid-run and limits kept across a reload. The stub's `chat` handler waits on `window.holdChat` when set, and `window.optimizeStub` adds two fixable problems so "Accept all 2 fixes" shows.

## Decisions and why
- **The target is the overall score**, stopped at or above it. Turned down: per-area targets.
- **Stop acts before the next request.** There's no abort path through `askModel` → preload → main → providers, so cancelling requests in flight was turned down. Requests already sent finish and their cost counts; the run waits for them before writing its end message, so the total isn't short. Time and cost limits work the same way and can be passed by one parallel batch.
- **Once a stop is hit it stays set, and a review that resolves after that is thrown away.** The verifier votes and the repair request swallow errors, and after accepted fixes the next review can take the `afterFixes` path, so a stopped pass can resolve as a clean-looking review. `discard` keeps it from being saved, recorded or applied. A change to the file, the setup or the file on screen also discards a resolving review. Time and cost don't: a review that finishes past them is kept and its fixes applied, then the run stops before the next review.
- **A cost limit needs a price.** The field is disabled when the reviewer model has no price, and a value left in it is treated as off. If a price turns out unknown during a run with a cost limit, the run stops ("cost-unknown").
- **No lock.** Editing, switching files or workspaces, or changing the target or reviewer stops the run at its next check. Turned down: locking the editor during a run.
- **One History step per pass**, the same step "Accept all" records. Turned down: one checkpoint for the whole run, which would hide which pass helped.
- **Comments without a rewrite are skipped**, as "Accept all" skips them. Turned down: asking the model to write fixes for them, which would bypass verification.
- **Limits beside the button, empty by default, the last used kept in local storage.** Turned down: Settings-page limits and defaults. A hidden limit of 20 passes always applies.
- **The stop rules count fixable comments the way the page does** (a rewrite and status open), so they agree with what `acceptAll` applies. "Accept all" still only shows with two or more fixes; the run applies a single fix too.
- **No CLI command**, since the CLI has no review command.

## Findings
- `review()` rejects when every request throws (plan step 2 holds), but only on paths that send requests whose errors aren't swallowed, which is why the discard rule exists.
