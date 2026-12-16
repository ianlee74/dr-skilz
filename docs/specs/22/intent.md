# Intent for #22: Put the review more in line with the editor

Agreed from the intent comment on the issue. Nobody answered its open questions, so the defaults from the assessment apply. Each one is listed as an assumption below, and in the spec next to its alternative.

## Summary
Show skill-review findings inside the editor document instead of only on the separate Review page. Each finding highlights or underlines the text it refers to and has a comment bubble in a right-hand margin. From the bubble, the user can discuss the finding with the assistant, accept the suggested change or reject it.

## Type
Feature. Reviews already work: `runReview` produces comments and the Review view lists them as cards with "Show in file" and "Apply". This issue asks for a new way to present them and act on them.

## Problem
A review's comments (`quote`, `severity`, `comment`, optional `rewrite`) appear only on the Review screen. To see one in context, the user clicks "Show in file", which switches to Edit and text-searches the first 80 characters of the quote. The feedback sits apart from the text it's about. The goal is a review experience like Google Docs or Word:
- Highlights anchored to the quoted text in the editor, styled by severity.
- Comment bubbles in a right margin, lined up with their text.
- Actions on each comment: **Discuss** (talk to the assistant about this finding), **Accept** (apply the `rewrite` and record it in History, as `acceptCard` does) and **Reject** (dismiss it).

## Acceptance
- After a review, every comment whose quote is found in the file is highlighted in the editor, with a bubble beside it in a right margin.
- Accept applies the rewrite, records a History entry and resolves the bubble. Reject dismisses it and leaves the text alone.
- Discuss opens the assistant with the comment and the quoted text as context.
- Comments whose quote no longer matches are handled gracefully, like today's "Already changed" state.
- Works alongside the resizable assistant panel (#15) without overlapping it.

## Open questions and the defaults that apply
1. **Rich and raw modes, or rich only at first?** Both modes, because the editor `Controller` is shared between them.
2. **Does the Review page stay?** Yes, for the scorecard, the summary and the full-file rewrite diff. Only the comments move inline. The page keeps a compact list of comments with their status and a "Show in editor" link.
3. **Should the assistant's suggestion cards (`cards`) also show inline?** No, they're out of scope.
4. **Is Discuss a thread in the bubble or in the assistant panel? How does it relate to sessions (#18)?** It uses the existing assistant panel, opening it if hidden and prefilling the question box with the comment and quote. It doesn't depend on #18 and won't block it.
5. **Do accepted and rejected states persist?** They're kept per review in the in-memory `reviews` map. "Review again" resets them, and they don't survive a reload, just like reviews today.
6. **How is the full-file `rewrite` shown inline?** It isn't. It stays on the Review page as a diff.
