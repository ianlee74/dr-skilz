# Intent for #51: Line numbering off

## Summary
In the source/code editor, line numbers appear one row too low. The first line of the file has no number, and an extra number shows after the last real line. The numbers should line up with the lines they label.

## Type and rationale
Bug: the line-number feature (Settings → "Show line numbers", menu View → "Line Numbers") exists, but its output doesn't line up with the text.

## Problem (reproduction and likely cause)
**Reproduce:** Turn on "Show line numbers" (it is on by default) and open any Markdown or code file in the source view (CodeMirror, `src/raw.ts`). The "1" sits next to the second text line, and the last number has no line beside it.

**Likely cause:** In `src/style.css`, `.cm-editor .cm-content` has `padding: 22px 12px` and `.cm-editor .cm-gutters` has `padding-top: 22px`. CodeMirror 6's gutter already offsets its markers by the content's top padding (`documentPadding.top`), so the extra 22px on the gutter counts the padding twice and moves every number down about 22px. The line height is 16px × 1.7 = 27.2px, so that is most of a line, and each number appears beside the next row. The rule has been there since the first release (a73d625). Nothing in `raw.ts` shifts the numbering; it uses the stock `lineNumbers()`. Files that show the formatted-code note panel (`showPanel`, top) need checking too.

## Affected areas
- `src/style.css` (`.cm-editor .cm-gutters`, `.cm-editor .cm-content`)
- `src/raw.ts` (where `lineNumbers()` is set up, plus the top panel); expected to need no change
- `tests/renderer.mjs` (regression test)

## Acceptance
- With line numbers on, number 1 is level with the file's first line, and the last number is level with the last line. No number appears without a line.
- Numbers stay aligned with line wrapping on and off, at different zoom levels (`--zoom`), and in code files that show the format note panel.
- The active-line highlight in the gutter matches the highlighted text line.
- A renderer test compares the vertical position of the first gutter number with the first `.cm-line`.

## Open questions (unanswered; neither blocks the fix)
- Should the gutter keep top padding just for looks? Settled for the build: no. Numbers must be aligned; the gutter's background already fills the editor height, so the decorative padding is dropped unless a check shows it's needed.
- Which view did the (missing) screenshot show? Settled for the build: the cause is in CSS shared by every `#source` view, so the fix and test cover Markdown source and the formatted code view alike.
