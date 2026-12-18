# 0043: Format code files appropriately

Issue #43. Known code files are coloured for their language in the code view, and the formatted view (Ctrl+/) shows them laid out by Prettier instead of parsing them as Markdown. The owner's answers: viewing never changes the file or asks to save unless the user edits; the formatted view stays editable; the suggested language list is enough; a file that can't be formatted is shown as saved, coloured; code files open in the code view by default.

## What was built
- **Languages** (`codeLanguage` in `src/model.ts`, plain data): JSON (`.json`, `.jsonc`), TypeScript (`.ts`, `.mts`, `.cts`, `.tsx`), JavaScript (`.js`, `.mjs`, `.cjs`, `.jsx`), Python, YAML, Shell (`.sh`, `.bash`, `.zsh`), HTML and CSS, matched case-insensitively. Everything else (Markdown, `.txt`, unknown) is unchanged.
- **Colours**: `codeHighlight` (`src/highlight.ts`) with six new `--syntax-*` variables per theme, each at least 4.5:1 against `--paper` in the built-in themes (unit-tested); imported themes mix them from `--ink` and `--accent`. TS/JS, HTML and CSS use the CodeMirror language packages; JSON, YAML, Python and shell use stream tokenizers in `src/modes.ts`.
- **Formatter** (`src/format.ts`): lazy `prettier/standalone` plus only the plugins each language needs. BOM removed and restored on edit, CRLF kept, files over 1,000,000 characters and Python/shell shown as saved, errors shown as saved with the error's first line in the note.
- **Formatted view** (`src/raw.ts`): the same CodeMirror editor under a `.code-note` bar. Only user transactions call `change`, so opening or toggling never dirties the file; undoing back to the formatted text restores the original and makes the file clean. Line spans are placed only while the shown text is the file's own.
- **App** (`src/app.tsx`): code files never reach Milkdown, even from a session restored with `raw: false`; the toolbar button reads **Show formatted code** / **Show code as saved**; the crumbs say "Formatted"; Export PDF/HTML/Print say "Export works on Markdown files."
- **Tests**: `tests/code.test.mjs` (16 tests) and a code-file section at the end of `tests/renderer.mjs` (JSON, TS, invalid JSON, `.txt` toggle, export guard, no dirtying, undo back, save).

## Decisions and why
- **CodeMirror for both views, Prettier for layout.** Turned down: a read-only shiki preview (the owner wants it editable) and Milkdown (mangles code).
- **An edit in the formatted view saves the formatted text**, with a note before and after the first edit, and undo back to the original. Turned down: mapping edits onto the original layout, which is unreliable.
- **No format on save, "Format document" command or `.prettierrc` lookup**: viewing must never change a file, and Prettier defaults keep it predictable.
- **One-line JSON gets a line break after each `{`** (whitespace only) before Prettier runs, since Prettier keeps one-line objects on one line; files with lines get Prettier's defaults. Turned down: `JSON.parse`/`stringify`, which drops comments and rewrites `1.0` as `1`.
- **Hand-written tokenizers** instead of `@codemirror/lang-json`, `lang-python`, `lang-yaml` and `legacy-modes`, which couldn't be installed in the build. They only colour (no folding or indent); swapping in the packages later only touches `src/languages.ts`. `lang-javascript`, `lang-html` and `lang-css` were already installed via `lang-markdown` and are now declared at their locked versions.
- **Python and shell aren't reformatted**: Prettier has no built-in formatter for them.
- **Not checked**: hand checks in `npm start` and colours by eye per theme; imported-theme contrast can't be guaranteed.
