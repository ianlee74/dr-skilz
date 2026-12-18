---
issue: 51
type: Bug
risk: low
files_touched:
  - src/style.css
  - tests/renderer.mjs
---

# Spec for #51: Line numbering off

## Goal
In the CodeMirror source view (`#source`), each line number sits level with the line it labels: "1" beside the first line, the last number beside the last line, and no number without a line.

## Cause
`src/style.css:470-479`:

```css
.cm-editor .cm-content { padding: 22px 12px; ... }
.cm-editor .cm-gutters { padding-top: 22px; ... }
```

CodeMirror 6 positions gutter markers from the content's top padding (`documentPadding.top`) already. The gutter's own `padding-top: 22px` adds that offset a second time, pushing every number down 22px of a 27.2px line (16px × 1.7), so each number visually lands beside the next row.

## Scope
- Remove `padding-top: 22px` from `.cm-editor .cm-gutters` in `src/style.css`. Keep its `background`, `color` and `border`.
- Add a renderer regression test in `tests/renderer.mjs`.

## Non-goals
- No change to `src/raw.ts`, the `lineNumbers()` setup, the settings, the menu, or the content padding (`.cm-content` stays `22px 12px`).
- No restyling of the gutter (width, colours, font).
- No change to the Rendered (`#write`) view.

## Behaviour
- Line numbers on ("Show line numbers" in Settings, or View → "Line Numbers"): gutter element for line N has the same top as the Nth `.cm-line`, within 2px (CSS px, before zoom).
- The number of numbered gutter elements equals the number of `.cm-line` elements for a file that fits in the viewport.
- The gutter background still fills the editor's full height, including the 22px band above line 1 (the `.cm-gutters` element stretches to the editor height; it's not padding that paints that band).
- The active line's gutter highlight (`.cm-activeLineGutter`) is on the same row as `.cm-activeLine`.
- Line numbers off: nothing changes.

## Edge cases
- **Wrap on vs off:** with wrapping on, a wrapped line's number sits beside its first visual row; the next number sits beside the next logical line. Checked with a line long enough to wrap at the 1280px test viewport.
- **Zoom:** `article > #source` uses CSS `zoom: var(--zoom)`. Alignment holds at zoom level 2 (1.44) as well as at 0; compare bounding boxes in screen px with a tolerance of 2px × zoom.
- **Formatted code with the top note panel** (`showPanel`, `#source.formatted .code-note`): the panel sits above the scroller, so it moves gutter and content together; numbers stay aligned.
- **Empty file / single line:** one number "1" beside the one (empty) line.
- **Trailing newline:** a file ending in `\n` has a final empty line in CodeMirror; it gets its own number, and that number is beside that empty line (that's correct, not the "extra number" of the bug).
- **Scrolling:** gutter and content share the scroller, so alignment holds after scrolling; not separately tested.

## Tests that prove it
Add to `tests/renderer.mjs` (Playwright, same harness as the existing `.cm-content` tests), with line numbers on (the default, `lines: true`):

1. **Aligned at 100%, wrap on:** open `/skills/invoice-extractor/SKILL.md` in Source. Collect `#source .cm-lineNumbers .cm-gutterElement` elements whose text is a number, and `#source .cm-line`. Assert the element holding "1" has `|top - firstLine.top| <= 2`, the last numbered element is level with the last `.cm-line`, and the counts are equal.
2. **Wrap off:** toggle Word Wrap off via the menu command, repeat the checks, then restore.
3. **Wrapped line:** with wrap on, in a file containing a line longer than the viewport, the number after the long line is level with the next `.cm-line`, not with the long line's second visual row.
4. **Zoomed:** at zoom level 2, repeat check 1 with tolerance 2 × zoom.
5. **Formatted code with note panel:** open a formatted code file (as in the existing `#source.formatted` test around line 2107) and repeat check 1.
6. **Active line:** click into line 3 of the content; assert `.cm-activeLineGutter` top equals `.cm-activeLine` top within 2px and holds "3".

Before the CSS change, test 1 must fail (offset ≈ 22px) — confirms the test catches the bug. After the change, `npm test` (or the repo's renderer test script) passes.

## Risks
- **Low overall:** a one-line CSS removal.
- The diagnosis was written without the installed `@codemirror/view` (^6.44.3) at hand. If that version does not offset gutters by `documentPadding.top`, removing the padding would misalign the other way; test 1 (run before and after) catches this. Fallback: keep the gutter padding and match it exactly with the content padding, whichever the measurement shows aligns.
- Visual: the empty band above line 1 in the gutter must still show the `--panel` background; check by eye in a screenshot.
