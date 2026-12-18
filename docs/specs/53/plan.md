# Plan for #53: Review suggestions Fix button

1. **Data and assembly.** In `src/review.ts`:
   - add `draft` to `Issue`, `unchecked` to `Comment`, and the exported `checkedFix`;
   - make `assemble` use a draft's quote, rewrite and reason for an issue that isn't verified;
   - strip `draft` in `unverify` and in `afterFixes`.

   Leave `offered()` as it is. Add the `assemble` and `offered`/`afterFixes` cases to `tests/review.test.mjs`.
   *Check:* `npm test` passes and `npx tsc` passes.

2. **Keep dropped candidates.** In `reviewText`:
   - Add the `drafts` map, which keeps the first reason per key.
   - Record a draft wherever `candidates` or `lookahead` drops an edit: unfinished, code check, verifier "doesn't fix", verifier "breaks", the three lookahead cases, edits that `applyAll` skips for overlapping (lost at `ok = r.applied`), the round-3 clear, the single-fix fallback, and the "more places" pass.
   - Have `fix()` keep a `draft` for issues not in `ok`.

   Add a small helper that cuts a check's text for the reason strings. Don't add any requests.
   Update the cases at `tests/review.test.mjs` ~181 and ~201, and add the `unfinished`, overlap and unchanged-text cases.
   *Check:* `npm test` passes with the call counts unchanged (17, 10, 24, and the rest).

3. **`writeFix`.** Add the export to `src/review.ts`. It sends one `repairPrompt` request, then checks the reply's placement, `unfinished` and the code checks in code, and returns `{ quote, rewrite, why } | null`. It throws on an `ask` error or a reply that doesn't parse. Add its cases to `tests/review.test.mjs`.
   *Check:* `npm test` passes.

4. **Checked-only bulk paths.** In `src/app.tsx`:
   - `acceptAll` skips comments where `checkedFix` is false;
   - the `fixable` counts at ~3121 (Optimize) and ~3890 ("Accept all N fixes") use `checkedFix`;
   - "Accept all" gets the title "Applies the checked fixes only" when any open comment has an unchecked fix;
   - `acceptComment` labels an unchecked fix's History step "accepted review comment (not checked)".

   *Check:* `npx tsc` passes, and the Optimize and Accept all renderer steps (~1419-1493) pass unchanged.

5. **On-click fix.** In `src/app.tsx`:
   - Add the module-level `fixing` map, cleared for a doc in `reviewFile` when a review is kept.
   - Add `writeFixFor(w, d, i)`. It has the guards, uses the same `ask` as `reviewFile` with one request, discards its result if the review object changed, updates the comment and its verdict's issue `draft` immutably (creating `issues: [{ comment: "", draft }]` for a verdict with none), and discards the result if `reviewing` or `optimizing` is set when it resolves. It then calls `saveReview`, and redraws.

   *Check:* `npx tsc` passes.

6. **Bubble.** In `src/app.tsx` `Bubble`:
   - Show the **Not checked** label (`<small className="unchecked">`) and the reason hint for unchecked fixes.
   - Show **Accept** for any fix when the status is open: primary for checked, plain for unchecked.
   - Show **Write a fix** / **Writing a fix…** / **Try again** for open, general and repeated comments with no fix, with the error or "No fix that fits" hint.
   - Disable it during a Review or an Optimize run, with the title "Wait for the review to finish".
   - Change the "Appears more than once" margin hint (`ReviewMargin`, ~3388) to "Appears more than once: write a fix or edit it by hand".

   Add `.bubble .unchecked` to `src/style.css`: a small outlined tag in the muted warn colour, using the theme variables already used by severities, so it works in every theme.
   *Check:* `npm run build` passes. Look at the bubble in light and dark themes in `npm run dev`.

7. **Renderer tests.** In `tests/renderer.mjs`:
   - Add `window.fixStub` to the stub's repair branch.
   - Change the assertion at ~1350 to `["Write a fix", "Reject", "Discuss"]`.
   - Add these steps: Write a fix → Not checked → Accept → one History step → Undo; "No fix that fits" → Try again; Accept all leaves the unchecked fix open.

   *Check:* `npm run test:renderer` passes, then `npm run test:desktop`.

8. **Docs.** In `docs/design.md`:
   - Line 47: "accepting a suggested fix never lowers it" becomes "accepting a checked fix never lowers it".
   - Line 53 ("Fixes are checked twice"): add that a fix the checking drops is still shown, labelled **Not checked** with the reason, and is never applied by Accept all or Optimize.
   - Line 55: "Accept all N fixes" applies every *checked* fix.
   - Line 56: Optimize's "no open comment has a fix" becomes "has a checked fix".
   - Line 59: describe Accept on unchecked fixes and **Write a fix**.
   - Line 173: "Comments with verified fixes" becomes "Comments with checked fixes, and unchecked ones labelled".

   Write `docs/decisions/0053-unchecked-fixes.md`. It records the defaults taken, that the rule in 0038 stands for Accept all and Optimize, that on-click fixes are never verified, and the `offered()` re-judge invariant.
   *Check:* every place the docs promise "never lowers" or "checked twice" names checked fixes only.

9. **Final run.** Run `npm test`, `npx tsc`, `npm run build`, `npm run test:renderer` and `npm run test:desktop`.
