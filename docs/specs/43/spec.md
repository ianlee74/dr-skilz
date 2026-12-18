---
issue: 43
type: Feature
risk: medium
files_touched:
  - src/model.ts
  - src/languages.ts
  - src/format.ts
  - src/raw.ts
  - src/highlight.ts
  - src/editor.ts
  - src/app.tsx
  - src/style.css
  - package.json
  - package-lock.json
  - tests/code.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - docs/decisions/0043-code-files.md
---

# Spec for #43: Format code files appropriately

## Goal
Known code files get language-aware display in both views:
- **Code view** (the default for code files): the CodeMirror editor colours keywords, strings, numbers, comments, property names, types and functions for the file's language, with colours that follow the theme.
- **Formatted view** (`Ctrl+/` or the toolbar button): the same editor shows the code pretty-printed by Prettier and coloured the same way. It stays editable.

Opening a file or switching views never changes the file or marks it unsaved. Only a real edit does (owner's answer).

## Scope
- A pure map from extension to language in `src/model.ts` (`codeLanguage`), with no runtime imports so `node --test` can load it.
- `src/languages.ts`: `loadLanguage(id)`, which dynamically imports the CodeMirror language support.
- `src/format.ts`: `formatCode(text, lang)`, which dynamically imports `prettier/standalone` and only the plugins that language needs.
- `src/raw.ts`: uses the file's language instead of Markdown for code files, and gains a formatted mode.
- `src/highlight.ts`: a new `codeHighlight` style. `markdownHighlight` is unchanged.
- `src/style.css`: new `--syntax-*` variables for every theme, and styles for the note bar.
- `src/app.tsx`: chooses `raw.ts` for code files in both views, labels the toolbar button, and guards export.
- New devDependencies: `@codemirror/lang-javascript`, `@codemirror/lang-json`, `@codemirror/lang-python`, `@codemirror/lang-yaml`, `@codemirror/lang-css`, `@codemirror/lang-html` and `@codemirror/legacy-modes` (for shell).
- Tests: `tests/code.test.mjs` (new) and a new section in `tests/renderer.mjs`.
- Docs: `docs/design.md` ("What you edit") and `docs/decisions/0043-code-files.md`.

## Non-goals
- Format on save, a "Format document" command, or any rewrite of a file the user didn't edit.
- Formatting Python or shell. Prettier has no built-in formatter for them, so they are coloured but not reformatted.
- Keeping the user's own layout when they edit in the formatted view. An edit there saves the formatted text (see Behaviour).
- Languages beyond the list below, and user-configurable Prettier options. There's no `.prettierrc` lookup; Prettier's defaults are used, except for line endings.
- Any change for Markdown files, `.txt`, extensionless files or unknown extensions.
- Exporting code files to HTML or PDF.
- OS file associations (`package.json` `build.fileAssociations`).
- Colouring fenced code blocks inside Markdown. They keep using shiki (`src/visuals.ts`).

## Behaviour

### Known languages (`codeLanguage(path)` in `src/model.ts`)
The extension is matched case-insensitively on the last dot of the file name. `codeLanguage` returns `{ id, label, parser? }` or `undefined`:

| Extensions | id | label | Prettier parser |
|---|---|---|---|
| `.json` | `json` | JSON | `json` |
| `.jsonc` | `jsonc` | JSON | `jsonc` |
| `.ts`, `.mts`, `.cts` | `typescript` | TypeScript | `typescript` |
| `.tsx` | `tsx` | TypeScript | `typescript` |
| `.js`, `.mjs`, `.cjs` | `javascript` | JavaScript | `babel` |
| `.jsx` | `jsx` | JavaScript | `babel` |
| `.py` | `python` | Python | none |
| `.yaml`, `.yml` | `yaml` | YAML | `yaml` |
| `.sh`, `.bash`, `.zsh` | `shell` | Shell | none |
| `.html`, `.htm` | `html` | HTML | `html` |
| `.css` | `css` | CSS | `css` |

Anything else, including `.md`, `.txt` and files with no extension, returns `undefined` and keeps today's behaviour.

### Choosing the view (`Editor` in `src/app.tsx`)
- `const lang = codeLanguage(doc.path)`.
- Module: `doc.raw || lang ? import("./raw") : import("./rich")`. A code file never reaches Milkdown, even from a restored session with `raw: false`.
- New `Options` fields (in `src/editor.ts`): `language?: string` (the id) and `formatted?: boolean` (`!doc.raw && !!lang`).
- Host element: `id = doc.raw || lang ? "source" : "write"`, with `className="formatted"` when `formatted`. The `article > #write, article > #source` selectors keep working.
- Code files still open with `raw: true` (the code view). Nothing at `src/app.tsx:551/568/1379/1399` changes.
- Toolbar button (`src/app.tsx:5956`): for code files, the label and title read **Show formatted code** in the code view and **Show code as saved** in the formatted view. The icons stay `BookOpen`/`CodeXml`, and the command is still `Toggle Markdown` (`Ctrl+/`). Markdown and other files keep the label "Toggle Markdown".

### Code view (`raw.ts`, `formatted` false)
- Files that aren't code: exactly as today (`markdown()` + `markdownHighlight`).
- Code files: a `language` compartment starts empty and `codeHighlight` replaces `markdownHighlight`. `loadLanguage(id)` resolves and the compartment is reconfigured. If the import fails, the file stays plain text with no error shown.
- `loadLanguage` (`src/languages.ts`):
  - `json`/`jsonc` → `json()`;
  - `typescript` → `javascript({ typescript: true })`;
  - `tsx` → `javascript({ typescript: true, jsx: true })`;
  - `javascript` → `javascript()`;
  - `jsx` → `javascript({ jsx: true })`;
  - `python` → `python()`;
  - `yaml` → `yaml()`;
  - `html` → `html()`;
  - `css` → `css()`;
  - `shell` → `StreamLanguage.define(shell)` from `@codemirror/legacy-modes/mode/shell`.
- Editing, saving, review marks, search, line spans, line numbers and wrapping work exactly as they do today.

### Formatted view (`raw.ts`, `formatted` true)
`mount` awaits `formatCode(o.text, lang)` before it creates the view. This is fine because `Editor` already `await`s `mod.mount`.

`formatCode` (`src/format.ts`) returns `{ text, note }`:
- **BOM:** a leading BOM is removed before formatting and put back on any text passed to `change`.
- **No parser** (Python, shell): `{ text: o.text, note: "unsupported" }`.
- **Too large:** `o.text.length > 1_000_000` gives `{ text: o.text, note: "large" }`.
- **Otherwise:**
  - Prettier runs with that language's parser and plugins: `babel`+`estree` for `json`/`jsonc`/`babel`; `typescript`+`estree` for `typescript`; `yaml`; `postcss` for `css`; `html`, which also needs `postcss`+`babel`+`estree` for embedded code. Only those plugins are imported.
  - `endOfLine` is `"crlf"` when the file contains `\r\n`, else `"lf"`. Other options are Prettier's defaults.
  - Success gives `{ text: formatted, note: formatted === input ? "same" : "formatted" }`.
- **Any thrown error** gives `{ text: o.text, note: "failed", reason }`. `reason` is the first line of the error message, cut to 120 characters.

The view:
- It shows `text` with the same language and `codeHighlight` as the code view.
- A note bar sits above the text (a CodeMirror top panel, `.code-note`, `aria-live="polite"`). Its texts are in `design.md`.
- **No change until the user edits.** The `updateListener` calls `o.change` only for transactions that carry a user event (`tr.isUserEvent("input")`, `"delete"`, `"move"`, `"undo"`, `"redo"`, or a paste/drop). The initial document and any other internal dispatch never call `change`, so `doc.text` stays as it is and the file isn't dirty.
- **First edit:** `o.change(edited)` sends the edited text, with the BOM restored and newlines in the file's style. `doc.text` becomes the formatted text plus the edit, so saving writes the formatted version. The note switches to the "edited" text.
- **Undoing back:** if the editor text again equals the formatted `text`, `o.change(original)` is called with the text the view was mounted with. The document is clean again if it was clean before.
- Review marks work as in the code view: `findSource` finds each quote in the shown text, and quotes it can't find aren't marked, as today.
- **Line spans** (test notes) refer to the file's lines, so they are only placed while the shown text equals `doc.text`: when the note is `same`, `unsupported`, `large` or `failed`, or after an edit. Otherwise `spans()` stores the list but places nothing, and `spanAnchors()` returns `[]`.
- Search, insert, selection, scroll, line numbers and wrapping behave as in the code view. The Markdown toolbar's insert actions insert their literal text, as they already do for code files today.

### Switching views
- Toggling recreates the editor (the existing `key` includes `d.raw`).
- From the formatted view back to the code view, the code view shows `doc.text`: the original when nothing was edited, or the formatted-and-edited text after an edit.
- An outside change (reload from disk, an assistant edit, discard) bumps `version`, which remounts the view and formats again.

### Colours (`codeHighlight` in `src/highlight.ts`, variables in `src/style.css`)
| Tags | Variable |
|---|---|
| `keyword`, `controlKeyword`, `operatorKeyword`, `modifier`, `definitionKeyword`, `moduleKeyword` | `--syntax-keyword` |
| `string`, `special(string)`, `regexp`, `character` | `--syntax-string` |
| `number`, `bool`, `null`, `atom` | `--syntax-number` |
| `comment`, `lineComment`, `blockComment` | `--syntax-comment` (italic) |
| `propertyName`, `attributeName` | `--syntax-property` |
| `typeName`, `className`, `namespace`, `tagName` | `--syntax-type` |
| `function(variableName)`, `function(propertyName)` | `--syntax-function` |
| `meta`, `processingInstruction`, `escape` | `--syntax-mark` |
| `invalid` | `--bad` |

New variables: `--syntax-keyword`, `--syntax-string`, `--syntax-number`, `--syntax-property`, `--syntax-type` and `--syntax-function`.
- `:root` (dark default), Graphite and Espresso get dark-palette values.
- Sage and Paper get light-palette values.
- The `zip-`/`Imported` block derives them from the theme with `color-mix` on `--accent` and `--ink`, so imported themes stay readable.
- Every value is at least 4.5:1 contrast against that theme's `--paper`.
- Existing variables (`--syntax-mark`, `--syntax-rule`, `--syntax-link`, `--syntax-comment`) keep their values.

### Export
`exportDoc` (`src/app.tsx:728`, used by Export PDF, Export HTML and Print) starts with: if `codeLanguage(d.path)`, `fail("Export works on Markdown files.")` and return, before touching `d.raw`. Today it would flip the file into Milkdown and export mangled text.

## Edge cases
- **Session restored with `raw: false` on a code file** opens the formatted view, not Milkdown.
- **New code file** (`created`, empty text): Prettier formats `""` to `""` and the note is `same`. Typing works as normal.
- **Invalid JSON/TS:** the "failed" note shows with the text as saved and coloured. The `load().catch` fallback in `Editor` isn't triggered.
- **Prettier import fails** (chunk missing): treated as `failed`, with reason "Formatter unavailable".
- **Language import fails:** plain text, no colours, no error.
- **Upper-case extension** (`CONFIG.JSON`) is detected.
- **`.json` with comments** (e.g. `tsconfig.json`): Prettier's `json` parser accepts comments and keeps them, and keeps number literals such as `1.0` and duplicate keys as written. `JSON.parse`/`stringify` isn't used.
- **CRLF file:** the formatted text uses CRLF, and an edit saves CRLF.
- **BOM:** kept on save after an edit, and never added or removed by just viewing.
- **Large file** (over 1 MB): shown as saved with the "large" note, so the UI doesn't freeze.
- **Theme switch:** colours come from CSS variables, so nothing needs reconfiguring.
- **Assistant edit while in the formatted view:** remount and format again; there's no change event from the remount.
- **Discard Changes after an edit in the formatted view** restores the original text, which is then shown formatted again.
- **Review with a code file open in the formatted view:** reviews read `doc.text`, which isn't changed unless the user edited.

## Tests

### `tests/code.test.mjs` (new, `node --test`)
- `codeLanguage` returns the right `id`, `label` and `parser` for every extension in the table, including upper case.
- It returns `undefined` for `.md`, `.txt`, `README` (no extension), `.json.bak` and `.tsbuildinfo`.
- `markdownFile` results are unchanged for the existing cases.

### `tests/renderer.mjs` (a new section at the end of the file, so earlier steps' workspace counts don't move)
Seed `/prompts/settings.json` (`{"name":"x","count":1.0, "tags":["a"]}` on one line), `/prompts/total.ts` (`const  total:number=1 // sum\n`) and `/prompts/bad.json` (`{ oops`), then open each with `pickResult` as a prompt.

**`.json`**
- It opens in `#source` without `.formatted`, and `.cm-content` text equals the file.
- The computed colour of the `"name"` token differs from the colour of the `"x"` token, and both differ from `--ink`.
- `Ctrl+/` gives `#source.formatted`. The text is multi-line, contains `"count": 1.0`, and the note reads "Formatted for reading".
- `window.disk` is unchanged, there's no Discard button and the switcher shows no "unsaved".
- Typing in the formatted view makes the file dirty, and the note shows the "edited" text. After saving, `window.disk` holds the formatted text plus the typed text.

**Undo back**
- Undo after one typed character returns the file to clean.

**`.ts`**
- In the code view, the computed colour of `const` equals the resolved `--syntax-keyword`, and the colour of `// sum` equals `--syntax-comment`.
- The formatted view shows `const total: number = 1; // sum`.

**Invalid JSON**
- The formatted view shows `{ oops` and the note starts "Couldn't format this file".

**Unchanged files**
- `support-reply.txt`: `Ctrl+/` still shows `.ProseMirror`.
- `SKILL.md`: the existing steps pass unchanged.

**Export**
- With `total.ts` open, `window.command("Export HTML")` shows the "Export works on Markdown files." error, and `window.exported` stays unset.

### Commands
`npm test`, `npx tsc`, `npm run build` and `npm run test:renderer` all pass.

## Risks
- **Bundle and install size:** Prettier and its plugins add several MB, as lazy chunks. The main renderer chunk mustn't grow by more than the size of `codeLanguage`. Check the `vite build` output.
- **Editing in the formatted view reformats the whole file on save.** This follows from the owner's "editable" answer. The note warns before and after the first edit, and undoing back restores the original. A user who wants their own layout should edit in the code view.
- **User-event filtering:** if a non-user transaction slips through, opening the formatted view would dirty the file. The renderer test asserts it doesn't.
- **Line spans in the formatted view** aren't shown when formatting changed the text. That's accepted; they show in the code view.
- **Theme colour choices** need checking by eye in all five built-in themes and one imported theme.
- **Prettier 3 standalone plugin paths** (`prettier/plugins/*`) must resolve under Vite. The plan checks this first.
