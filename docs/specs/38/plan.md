# Plan for #38: Optimize

1. **Pure stop rules.** Create `src/optimize.ts`, which imports only types:
   - `Limits`, `MAX_PASSES = 20` and `StopReason`;
   - `parseLimits(raw)`, for field strings and the stored JSON;
   - `limitHit(limits, { elapsedMs, spent, unknownCost })`;
   - `afterReview(limits, { pass, overall, previous, fixable })`;
   - `stopMessage(reason, limits, summary)` and `duration(ms)`.

   Add `tests/optimize.test.mjs` with the cases listed in `spec.md`.
   *Check:* `npm test` passes.

2. **Prove the abort path.** Add a case to `tests/review.test.mjs`: `reviewText` rejects when every `ask` call throws.
   *Check:* `npm test` passes. If the case fails, keep the "discard after flag" rule and record the finding in the decision record.

3. **Make the existing pieces reusable**, in `src/app.tsx`:
   - Pull the body of `runReview` out into `reviewFile(w, d, o?)`, which throws. It takes three options:
     - `o.before()`, called before each request, which may throw `Stopped`;
     - `o.onCost(cost)`, called after each request with its cost;
     - `o.discard()`, checked after `reviewText` resolves and before `reviews.set` / `saveReview` / `recordReview`; when it returns true, `reviewFile` throws `Stopped`.

     It returns `{ review, spent, calls, text }` after saving the review and recording history.
   - `runReview` keeps its guard, the `reviewing` flag, `reviewError` and the redraw, and calls `reviewFile(ws(), current())`.
   - `acceptAll` returns the number of fixes it applied (0 on the early returns).

   *Check:* `npx tsc` passes, and the existing review steps in `npm run test:renderer` pass unchanged.

4. **The loop**, in `src/app.tsx`:
   - Add the `optimizing` state, `optimize()` and `stopOptimize()`.
   - Pass `before`, `onCost` and `discard` to `reviewFile`:
     - `before` checks Stop, the limits, the file on screen, the setup and the text, and throws the `Stopped` sentinel. The flag stays set once thrown.
     - `onCost` adds each request's cost to `optimizing.spent`, keeping `null` once any cost is unknown.
     - `discard` returns the flag.
   - After each review that is kept: run `afterReview`, check the text, then `acceptAll`.
   - Show a running dot on the sidebar's Review nav button while a run is going.
   - Keep `reviewing` true during reviews, set `reviewError` on errors, and run a 1-second redraw timer while running that is cleared on stop.
   - Save and restore the limits in localStorage under `dr-skilz.optimize`.

   *Check:* `npx tsc` passes, and a manual run against the stub in `npm run dev` stops with a message.

5. **The UI**, in `src/app.tsx` `ReviewView` and `src/style.css`:
   - Add the Optimize/Stop button, the limit fields with validation, the price-less cost field and the disabled states (Review, "Written for", Accept all).
   - Add the `.optimize-status` progress line and end message, using the labels in `design.md`.
   - Scope styles under `.review`.

   *Check:* by eye in the dark and light themes and at a narrow width. The fields wrap and nothing overlaps.

6. **Renderer tests.** In the stub's `chat` handler in `tests/renderer.mjs` (where `window.lastChat` is set), first add `if (window.holdChat) await window.holdChat;`. A test sets it to a promise it resolves later, to keep a run mid-pass. Then add the Optimize section after the score-history steps:
   - a run that ends on its own;
   - Stop;
   - a target already met;
   - the disabled controls;
   - an edit during a run;
   - an invalid limit;
   - limits kept after a reload.

   Count rows relative to the step before, as the #33 steps do.
   *Check:* `npm run test:renderer` passes.

7. **Docs.** Add the Optimize bullet to the Review section of `docs/design.md`, and add `docs/decisions/0038-optimize.md` (format of `0033-review-score-history.md`).
   *Check:* the text matches the built labels and behaviour.

8. **Full check.** `npm test`, `npm run build` and `npm run test:renderer` all pass.
