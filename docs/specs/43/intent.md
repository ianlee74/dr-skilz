# Intent for #43: Format code files appropriately

From the issue's intent comment, updated with the owner's answers to its open questions (given after the first spec run) and the assessment's corrections.

## Summary
When a code file (`.json`, `.ts`, `.js`, `.py`, `.yaml`...) is open, the code view should colour it for its language. The formatted view should show the code neatly formatted, and it stays editable.

## Type and rationale
Feature. Opening non-Markdown files already works, but both views treat every file as Markdown. Language-aware display is new.

## Problem or goal
How it works today (checked against the code):
- `markdownFile()` (`src/model.ts:170`) only matches `.md/.markdown/.mdown/.mkd/.mdx`. Every other file opens with `raw: true`, in the CodeMirror code view (`src/app.tsx:551`, `568`, `1379`, `1399`).
- That editor (`src/raw.ts:111-112`) always loads `markdown()` and `markdownHighlight` (`src/highlight.ts`), whatever the extension. A `.ts` or `.json` file therefore gets Markdown colours: odd string or heading colours and no keyword colours.
- Toggle Markdown (`Ctrl+/`, the toolbar `CodeXml`/`BookOpen` button, `src/app.tsx:845`, `5956`) lets any file switch to the formatted view (`src/rich.ts`, Milkdown with commonmark and gfm). A code file shown there is parsed as Markdown and mangled: `#` comments become headings, `*` and `_` become emphasis, and indentation is lost.

Goal: pick the language from the file extension and colour it properly in the code view. The formatted view should show the code pretty-printed and coloured, and stay editable.

Correction from the assessment: `prettier` is in `package.json` but nothing imports it. Using it in the renderer means bundling `prettier/standalone` and its language plugins through Vite. The spec loads them lazily, only when a code file's formatted view opens, so the main bundle doesn't grow. The only CodeMirror language package today is `@codemirror/lang-markdown`.

## Owner's answers
| Question | Answer |
|---|---|
| Should formatting only change the display, or rewrite the file or offer to save it? | Formatting must **never change the file or ask the user to save** unless the user actually made a change. |
| Is the formatted view for code read-only, or editable? | **Editable.** |
| Which extensions count as "known code"? | The suggested list is good enough to start with: **JSON** (`.json`, `.jsonc`), **TypeScript** (`.ts`, `.mts`, `.cts`, `.tsx`), **JavaScript** (`.js`, `.mjs`, `.cjs`, `.jsx`), **Python** (`.py`), **YAML** (`.yaml`, `.yml`), **Shell** (`.sh`, `.bash`, `.zsh`), **HTML** (`.html`, `.htm`) and **CSS** (`.css`). |
| If formatting fails (for example invalid JSON or TS), show the raw text highlighted? | **Yes.** |
| Which view should code files open in? | **The code view, as today**, and the code view must colour keywords and other tokens for the file's language. |

## What follows from the answers (the spec's reading)
- Editing the formatted view edits the formatted text. The first real edit there makes the document the formatted text plus the edit, so saving writes the formatted version. A note in the view says so before and after the first edit. If the edits are undone back to the plain formatted text, the document returns to the original file text and isn't dirty.
- Prettier can't format Python or shell. Those files are coloured in the formatted view but not reformatted.
- `.txt`, extensionless and other unknown files behave exactly as today. They open in the code view and toggle into Milkdown, because prompts are often plain text with Markdown in it.

## Affected areas (file paths)
- `src/model.ts`: a new map from extension to language, next to `markdownFile`
- `src/languages.ts` (new): loads the CodeMirror language for an id
- `src/format.ts` (new): pretty-printing with Prettier, loaded lazily
- `src/raw.ts`: a language per file, and the formatted mode
- `src/highlight.ts`: a highlight style for code tokens (`--syntax-*` variables)
- `src/editor.ts`: `Options` gains the language and the formatted flag
- `src/app.tsx`: choosing the view, the toolbar label, and export
- `src/style.css`: syntax colours for each theme, and the note bar
- `package.json` and `package-lock.json`: the `@codemirror/lang-*` packages and `@codemirror/legacy-modes`
- `tests/code.test.mjs` (new) and `tests/renderer.mjs`
- `docs/design.md` and `docs/decisions/0043-code-files.md`

## Acceptance hints
- Opening `x.json` or `x.ts` shows the code view with keywords, strings, numbers and comments in distinct colours that follow the theme, not Markdown colours.
- Switching a code file to the formatted view shows pretty-printed, coloured code, not text parsed as Markdown, and it can be edited.
- Opening or switching views never marks the file as changed. Only a real edit does.
- Markdown files behave exactly as they do today.
- Unknown extensions behave as they do today.
- Edits in the code view still save, and review marks, search and line spans still work there.
- Renderer tests cover a `.json` file and a `.ts` file.
