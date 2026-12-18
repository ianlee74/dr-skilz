# 0051: Line numbering off

Issue #51. In the CodeMirror source view, every line number sat one row too low: the first line had no number and an extra number showed after the last line. Cause: `.cm-editor .cm-gutters { padding-top: 22px; }` in `src/style.css`. CodeMirror already offsets gutter markers by the content's top padding (`documentPadding.top`, confirmed in the installed `@codemirror/view`), so the 22px from `.cm-content` was added twice. That is most of a 27.2px line, so each number looked like it belonged to the next row.

## What was built
- **One CSS line removed:** `padding-top: 22px` is gone from `.cm-editor .cm-gutters`. Its background, colour and border stay, and `.cm-content` keeps `padding: 22px 12px`. The gutter still stretches to the editor height, so its background still fills the band above line 1.
- **Tests** in `tests/renderer.mjs`: helpers `numbersAligned` / `assertNumbersAligned` check one visible number per `.cm-line`, numbered 1 upward, each within 2px × zoom of its line, and that the gutter starts no lower than the content. They run on Markdown source with wrap on, wrap off and zoom level 2; with line 3 clicked (the number level with `.cm-activeLine` is 3); on formatted JSON with the note panel; and on a text file with a wrapped long line. The first check failed before the fix (128 vs 106, 22px) and passes after; `npm run build`, `npm test` (257/257) and `npm run test:renderer` pass.

## Decisions and why
- **Remove the gutter padding, don't match it:** the measurement confirmed CodeMirror's own offset, so the extra padding was simply wrong. Turned down: keeping the padding and adjusting the content padding to compensate (the spec's fallback if the diagnosis had been wrong).
- **No decorative gutter padding:** the gutter's background already covers the top band, so nothing visual is lost.
- **Active-line test checks the text highlight, not the gutter:** the spec expected `.cm-activeLineGutter`, but the app doesn't use `highlightActiveLineGutter` and changing `src/raw.ts` was out of scope. Adding a gutter highlight is a possible follow-up.
- **Long-line file kept short (~900 chars, 4 lines):** CodeMirror only draws visible lines, so a longer line pushed later lines off screen and broke the count check.
- **Checks placed where SKILL.md has no unsaved edits**, in the existing step that switches to source view.
- **Turned down:** changes to `src/raw.ts`, the `lineNumbers()` setup, settings, menus, gutter styling or the Rendered view.
- **Not checked:** the plan's by-eye screenshot was skipped; the test checks the gutter background's position instead.
