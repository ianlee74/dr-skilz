# 0022: Put the review in line with the editor

Issue #22. Review comments appeared only as cards on the Review page; "Show in file" text-searched the quote's first 80 characters.

## What was built
- **Inline comments in both modes:** each open comment underlines its quote in its severity colour (frontmatter, math, code blocks and images are outlined as whole blocks in Rendered mode), with a bubble level with it in a 280px right-hand margin offering Accept, Reject and Discuss. A "Comments (N)" crumbs toggle and a Hide button show or hide them; unanchorable comments go in "Not shown here".
- **Controller API** (`src/editor.ts`): `marks`, `anchors`, `reveal`, `scroll` plus `pick`/`moved` callbacks, implemented in `src/raw.ts` (own `StateField`) and `src/rich.ts` (`$prose` decoration plugin).
- **Pure helpers** in `src/review.ts`: `commentStatus` (open, accepted, rejected, missing, repeated), `findOnce`/`findSource`/`plainText`/`findPlain` for matching, and `stack` for non-overlapping bubbles; unit-tested.
- **Actions:** Accept applies the rewrite, tracks "accepted review comment" as the assistant's and keeps scroll across the remount; Reject dismisses; Discuss opens the assistant and prefills, without sending, the question with the quote, comment and rewrite.
- **Review page** keeps scorecard, summary and rewrite diff; comment cards became a status list with "Show in editor" and Restore. Apply is gone.

## Decisions and why
- **Open questions unanswered, so the spec's defaults stand:** both modes, the Review page stays, suggestion cards stay in the assistant, Discuss uses the assistant panel (no per-bubble threads, no dependency on #18), states live in memory and "Review again" resets them, the full rewrite stays a diff.
- **Status recomputed from the text on every draw** with the same exactly-once rule as `applySuggestion`, so an open comment always applies; quotes are converted to the file's line endings and the BOM is skipped. "Repeated" is now told apart from "Already changed".
- **Rendered mode matches on normalised text** (markdown markers stripped, whitespace collapsed, index map back), since ProseMirror holds rendered text. Misses fall back to "Switch to Source to see this text".
- **Separate review marks from search highlights:** search no longer calls `CSS.highlights.clear()`, so neither clears the other.
- **760px threshold kept** even though the default 1280px window with sidebar and assistant leaves ~620px, so the default view shows the 28px dot gutter (dots open the bubble as a popover, never over the assistant). A 280px margin beside 620px leaves too little text room. The renderer test checks the wide margin at 1600x900.
- **Turned down:** showing suggestion cards inline, in-bubble threads, persisting states in the session, showing the full rewrite inline, mapping marks through edits instead of rebuilding them.
- **Not checked by hand:** `npm run dev` with Paper and dark themes; only dark-theme screenshots from a test run were inspected.
