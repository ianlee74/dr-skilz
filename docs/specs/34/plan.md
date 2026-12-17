# Plan for #34: Add guidance on eval cases

Build the steps in this order. Each step should leave `npm test` passing.

1. **Explainer core** (`src/evals.ts`, `tests/evals.test.mjs`)
   - Pull the case and trigger normalisation out of `parseSuite` into shared helpers, so `parseSuite` and the explainer read items the same way. `parseSuite`'s behaviour must not change.
   - Add the `Note` and `Explained` types, `explainCase` and `explainTrigger`, with the wording and warnings in spec.md.
   - Reuse `norm` for the same-text check between includes and excludes, `toolNames` for offered tools, `matches`/`mockFor` order for mock precedence, the `toolNotes` wording, and `DECOYS.length` for the decoy count.
   - Check: unit tests for every case and trigger sentence and warning in spec.md pass. The existing `parseSuite` tests still pass.

2. **explainSuite with line ranges** (`src/evals.ts`, `tests/evals.test.mjs`)
   - Call `parseSuite` and return `{ error }` if it throws.
   - Otherwise, walk `parseDocument(text, { lineCounter })` over `cases.items` and `triggers.items` to set `line`/`endLine`, `id` (`note:case:<i>`, `note:trigger:<i>`) and `title`.
   - Add the `head` sentences: runs and setups (taking the `model` option), the text-check rule, and the Anthropic-only note.
   - Add the suite warnings: triggers all use, triggers all skip, and suite-level `toolNotes`.
   - Check: the unit tests for the template lines, the head, CRLF, BOM, duplicate names, an empty file, invalid YAML and a structural mocks error pass.

3. **Editor spans** (`src/editor.ts`, `src/raw.ts`, `src/rich.ts`)
   - Add the `Span` type and `spans`/`spanAnchors` to `Controller`.
   - In `raw.ts`, add a separate `StateField` of line decorations (`eval-span`, `active`). Positions come from line numbers clamped to the document, follow edits through `map(tr.changes)`, and a set of spans fires `moved`. `spanAnchors` uses the same viewport fallback as `anchors()`.
   - In `rich.ts`, add no-op stubs.
   - Check: `npm run build` type-checks. The review renderer tests still pass.

4. **Notes margin in the app** (`src/app.tsx`, `src/style.css`)
   - Add `isEvalsDoc(w, d)`, a memoised `notesFor(w, d)` (which passes SKILL.md's `frontmatter`), the `showNotes` and `activeNote` state, and `anchoredNotes`.
   - Extend `applyMarks`/`scheduleMarks` to push spans.
   - Add the **Notes (N)** / **Notes (!)** crumbs toggle.
   - Add a `NotesMargin` component inside `ReviewPane`, with:
     - wide bubbles, collapsed to 2 lines plus a `⚠ N` badge unless active
     - a narrow gutter of dots with the `Notes info` head button and popovers
     - the head with Hide, the head sentences and the suite warnings
     - the invalid-YAML head and the Rendered-mode head
   - Make the review margin take precedence while it shows.
   - Extend `layout()` to place note bubbles and dots from `spanAnchors()`. Leave the review branch as it is.
   - Add the outside-click handling for `.bubble.note` / `.review-dot.note`.
   - Style `.review-margin.notes`, `.bubble.note`, `.review-dot.note` (warning colour when it has warnings) and `.cm-line.eval-span` / `.eval-span.active`, using the theme variables for Paper and dark.
   - Check: `npm run dev`. Open the tests from the Tests page, and with a wide window see bubbles beside each case and trigger. Narrow the window and see dots. Break the YAML and see the error. Repeat in both themes.

5. **Explain button** (`src/app.tsx`)
   - Add `explainNote(w, d, note)`, modelled on `discussComment`. It prefills the question with the item's exact lines, which come from `d.text` split on `\r?\n` and sliced by `line..endLine`. It opens the assistant if it is hidden and focuses the box without sending.
   - Check: by hand, clicking Explain fills in the question and sends nothing.

6. **Assistant guidance** (`src/assistant.ts`, `tests/assistant.test.mjs`)
   - Add the evals paragraph to `ROLE` (about 120 words, as listed in spec.md).
   - Check: the assistant tests assert the format terms and the guidance phrases with and without a target profile.

7. **Renderer tests** (`tests/renderer.mjs`)
   - Add a test with an evals file to the simulated workspace (a few cases, a mocked tool and both trigger kinds). Cover:
     - the wide margin at 1600x900, with alignment and clearance from the assistant
     - a live update after an edit
     - invalid YAML, then the fix
     - Explain prefilling without sending
     - Hide and the toggle
     - narrow dots and the popover at the default size, plus the head button's `!` popover for invalid YAML
     - no notes on SKILL.md
   - Check: `npm run build && npm run test:renderer` passes, with the existing review margin tests unchanged.

8. **Docs** (`docs/design.md`, `README.md`)
   - In the Testing section of `docs/design.md`, describe the notes margin: what each note says, the warnings, Explain, the narrow gutter, and that code writes the notes with no model call. Also mention that the assistant knows the evals format.
   - Extend the Tests bullet in `README.md` with a short clause about the notes beside each case and trigger.
   - Check: read both through. The wording matches the UI labels in design.md (spec).
