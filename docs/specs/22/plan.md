# Plan for #22

1. **Pure helpers.** In `src/review.ts`, add `CommentState`, `commentStatus`, `plainText` (returns the normalised text plus an index map), `findOnce` and `stack`.
   - Files: `src/review.ts`, `tests/review.test.mjs`.
   - Check: `node --test tests/review.test.mjs` passes the new cases listed under Tests in spec.md.

2. **Controller API.** In `src/editor.ts`, add the `Mark` and `Anchor` types, the Controller members `marks`, `anchors`, `reveal` and `scroll`, and the Options members `pick` and `moved`.
   - Files: `src/editor.ts`.
   - Check: `npx tsc --noEmit` reports only the two editors as not yet implementing the API.

3. **Source mode.** Add a separate review-mark `StateField` built from `findOnce` on LF text (with the BOM adjusted for), click handling that calls `pick`, `anchors` through `coordsAtPos`/`lineBlockAt`, `reveal`, `scroll` on `scrollDOM`, and `moved` from an update listener and from scroll events.
   - Files: `src/raw.ts`.
   - Check: typecheck passes. Search highlights and review marks coexist.

4. **Rendered mode.** Add a `$prose` plugin for review decorations, the flatten-and-map walk, inline decorations plus node decorations for atoms, `anchors`, `reveal`, `scroll` on the `article` ancestor, and `moved` from the plugin view, from scroll events and from a `ResizeObserver`. Change `search()` so it deletes only the `results`/`current` highlights.
   - Files: `src/rich.ts`.
   - Check: typecheck passes. Find in file still works (the existing renderer search steps).

5. **State and actions.**
   - Add `states` to `reviews` entries and fill it in `runReview`.
   - Add `acceptComment` (track as "accepted review comment", save and restore the scroll offset across the `version` remount), `rejectComment`, `restoreComment`, `discussComment` (show the panel, prefill `question`, focus) and `showComment(i)`, which replaces `showInFile` and reveals with the same retry loop.
   - In `Editor`, call `ctl.marks(...)` after mount, after `ready()`, on debounced text changes and when the active comment changes. Wire up `pick` and `moved`.
   - Files: `src/app.tsx`.
   - Check: typecheck passes.

6. **Edit view margin.**
   - Wrap `article` in `div.review-pane` and add `div.review-margin`, with the header ("Review · N open", Hide), the "Not shown here (K)" group, the bubbles positioned by `stack()` and the narrow dot gutter with its popover.
   - Watch the pane width with a `ResizeObserver` (760 px threshold).
   - Add the "Comments (N)" toggle to the crumbs.
   - Files: `src/app.tsx`, `src/style.css`. Styles:
     - `.review-mark` underline in each severity colour (`--bad`/`--warn`/`--muted`), with a background tint when `.active`;
     - `.review-block` outline;
     - bubble card styles that reuse `.card`;
     - the gutter dots and the popover.
   - Check: run `npm run dev`, review SKILL.md and switch to Edit. The bubble sits beside the highlight in both modes, the margin never overlaps the assistant panel at 360 px or 768 px, and Paper and the dark themes look right.

7. **Review page.** Replace the comment cards with the "Show in editor" button and the compact status list (Open / Accepted / Rejected / Already changed / Appears more than once, plus Restore). Remove Apply from this page.
   - Files: `src/app.tsx`, `src/style.css`.
   - Check: by hand, the statuses update after Accept and Reject.

8. **Renderer test.** Replace the review steps at lines 545–547 with the flow under Tests in spec.md: inline highlight and bubble, alignment, Discuss prefill, Accept with History, Source mode with "Review again" and a second mock reply, Reject and Restore, the narrow gutter, and then the existing "Use this rewrite" step.
   - Files: `tests/renderer.mjs`, where the mock `chat` handler returns a second review reply on the second call.
   - Check: the renderer test passes, and so does `tests/smoke.mjs` (run as the repo's scripts do today).

9. **User docs.**
   - `README.md` line 12: "Review for a chosen model: a scorecard, comments beside the text in the editor that you can accept, reject or discuss with the assistant, or a full rewrite as a diff."
   - `docs/design.md` §Review and the screen table row 3: comments appear inline in the editor margin, and the Review page keeps the scorecard, summary, comment status and rewrite diff.
   - Files: `README.md`, `docs/design.md`.
   - Check: read through both.
