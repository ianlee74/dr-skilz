# Plan for #51: Line numbering off

1. **Install and reproduce.** Run `npm ci` and `npm run build`. Start the app (or the renderer test page) with line numbers on and open `SKILL.md` in Source. Measure the top of the first `.cm-lineNumbers .cm-gutterElement` holding "1" and the first `.cm-line`. Expect them to be about 22px apart. Check: the offset is reproduced. Also confirm in `node_modules/@codemirror/view/dist/index.js` that gutter markers are offset by `documentPadding.top`.

2. **Write the failing test** in `tests/renderer.mjs`: a helper `numbersAligned()` that returns the gutter number elements and `.cm-line` tops (via `getBoundingClientRect`) and the current `--zoom`. Add the "aligned at 100%, wrap on" check (spec test 1). Check: run the renderer tests and see this check fail with an offset of about 22px.

3. **Fix the CSS** in `src/style.css`: remove `padding-top: 22px;` from `.cm-editor .cm-gutters`. Check: test 1 passes. Take a screenshot and confirm the gutter background still fills the band above line 1.

4. **Add the remaining checks** to `tests/renderer.mjs`: wrap off, a wrapped long line, zoom level 2, a formatted code file with the note panel, and the active-line gutter (spec tests 2 to 6). Restore wrap and zoom afterwards so later tests aren't affected. Check: all renderer tests pass.

5. **Full test run.** Run `npm test` (unit and renderer) and `npm run build`. Check: everything is green, and `git diff` touches only `src/style.css` and `tests/renderer.mjs`.
