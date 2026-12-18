# Design for #43: Format code files appropriately

These changes affect the Edit page when a known code file is open. Markdown, `.txt` and other files look exactly as they do today.

## Screens and states

### Code view (default when a code file opens)
```
[toolbar … (BookOpen) "Show formatted code" …]
 1  const total: number = 1; // sum
 2  export function add(a: number) { return a + total }
```
- This is the existing CodeMirror editor (`#source`), with the same font, line numbers, wrapping, review marks, search and test-note spans.
- Tokens are coloured for the language:
  - keywords (`const`, `export`, `function`, `return`) in `--syntax-keyword`;
  - strings in `--syntax-string`;
  - numbers, `true`/`false`/`null` in `--syntax-number`;
  - comments in `--syntax-comment`, in italics;
  - property names, JSON keys and HTML attributes in `--syntax-property`;
  - types, classes and HTML tags in `--syntax-type`;
  - function names in `--syntax-function`.
- There's no note bar.
- The toolbar button shows the `BookOpen` icon, with title and label **Show formatted code**.

### Formatted view
```
[toolbar … (CodeXml) "Show code as saved" …]
┌ JSON · Formatted for reading. The file changes only if you edit here. ┐
 1  {
 2    "name": "x",
 3    "count": 1.0,
 4    "tags": ["a"]
 5  }
```
- It's the same editor (`#source.formatted`), editable, with the same colours.
- A note bar (`.code-note`) sits at the top: muted text on `--panel`, with a bottom border in `--line`. It doesn't scroll with the text.
- The toolbar button shows the `CodeXml` icon, with title and label **Show code as saved**.

Note texts, where `{Language}` is the label from the language table:

| State | Note |
|---|---|
| formatted | `{Language} · Formatted for reading. The file changes only if you edit here.` |
| same | `{Language} · Already formatted.` |
| unsupported (Python, Shell) | `{Language} · Dr Skilz can't format {Language} yet, so it's shown as saved.` |
| large | `{Language} · This file is too large to format, so it's shown as saved.` |
| failed | `{Language} · Couldn't format this file, so it's shown as saved: {reason}` |
| edited (after the first real edit, from the formatted state) | `{Language} · Edited. Saving writes the formatted version with your changes.` |

When an edit is undone back to the formatted text, the note returns to the "formatted" text.

In the `same`, `unsupported`, `large` and `failed` states, the shown text is the file itself, so an edit there saves only that edit. The note stays as it is.

### Errors
- **Export PDF / Export HTML / Print** on a code file shows the usual error message, "Export works on Markdown files.", and nothing is exported.

## Labels (as shown)
- Toolbar button for code files: **Show formatted code** (code view) and **Show code as saved** (formatted view). The shortcut stays `Ctrl+/`.
- Toolbar button for every other file: **Toggle Markdown** (unchanged).

## User docs
- In `docs/design.md`, "What you edit", replace "Rich rendering applies to Markdown; other text files open in source view." with text that covers:
  - Rich rendering applies to Markdown.
  - Code files (JSON, TypeScript, JavaScript, Python, YAML, Shell, HTML, CSS) open in the code view, coloured for their language.
  - `Ctrl+/` shows them formatted with Prettier. That view is editable, but the file only changes when you edit, and an edit there saves the formatted version.
  - Python and shell are coloured but not reformatted.
  - Other text files open in source view, as before.
- Add `docs/decisions/0043-code-files.md`: the decisions and the choices turned down (see `plan.md` step 10).
- There's no separate user guide in the repo, so nothing else changes.
