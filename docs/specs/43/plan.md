# Plan for #43: Format code files appropriately

1. **Dependencies.** Add these devDependencies with `npm install -D`:
   - `@codemirror/lang-javascript`, `@codemirror/lang-json`, `@codemirror/lang-python`, `@codemirror/lang-yaml`, `@codemirror/lang-css`, `@codemirror/lang-html`;
   - `@codemirror/legacy-modes`.

   Files: `package.json`, `package-lock.json`. *Check:* `npm ls @codemirror/state` shows a single deduped version, and `npm run build` passes.

2. **Language map.** In `src/model.ts`, add the `CodeLang` type and `codeLanguage(path)` from the table in `spec.md`, as plain data with no imports. Add `tests/code.test.mjs`.
   *Check:* `npm test` passes.

3. **Highlight style and colours.**
   - Add `codeHighlight` to `src/highlight.ts`, mapped as in the spec's colour table.
   - Add the six new `--syntax-*` variables in `src/style.css`: in `:root`, in Sage, Paper, Graphite and Espresso, and with `color-mix` in the `zip-`/`Imported` block.

   *Check:* `npx tsc` passes. Contrast is at least 4.5:1 against `--paper` for each value (check with a contrast tool).

4. **Language loader.** Create `src/languages.ts` with `loadLanguage(id): Promise<Extension>`, using a dynamic import per language. Shell uses `StreamLanguage.define(shell)`.
   *Check:* `npx tsc` passes, and `vite build` puts each language in its own chunk.

5. **Code view.**
   - Add `language?` and `formatted?` to `Options` in `src/editor.ts`.
   - In `src/raw.ts`, use a `language` compartment and `codeHighlight` when `o.language` is set. Keep `markdown()` + `markdownHighlight` otherwise.
   - In `src/app.tsx` `Editor`, pass `language` and `formatted`, pick `./raw` for code files in both views, and set the host id and class.

   *Check:* by hand with `npm start`, a `.ts` and a `.json` file are coloured, and `SKILL.md` and a `.txt` file look exactly as before.

6. **Formatter.** Create `src/format.ts` with `formatCode(text, lang)`, covering the BOM, size limit, parser and plugin choice, `endOfLine`, and turning errors into notes.
   - First confirm that `import("prettier/standalone")` and `import("prettier/plugins/babel")` (and the others) resolve under Vite, and that the chunks load in Electron under its CSP.
   - If the `jsonc` parser is missing from the installed Prettier, use `json` for `.jsonc` and note it in the decision record.

   *Check:* `npm run build` passes. The Prettier chunks are separate from the main chunk, which grows by less than 5 KB.

7. **Formatted mode.** In `src/raw.ts`, when `o.formatted`:
   - await `formatCode`;
   - add the `.code-note` top panel (texts in `design.md`);
   - filter `change` to user transactions and map the undo-back case to the original text;
   - restore the BOM;
   - place line spans only while the shown text equals the document.

   Add the `.code-note` styles to `src/style.css`.
   *Check:* by hand, opening the formatted view never shows Discard. One keystroke shows it, and undo hides it again.

8. **Toolbar label and export guard.** In `src/app.tsx`:
   - give the toolbar button its code-file labels ("Show formatted code" / "Show code as saved");
   - add the `codeLanguage` guard at the top of `exportDoc`.

   *Check:* `npx tsc` passes, and the labels show on hover.

9. **Renderer tests.** Add the code-file section at the end of `tests/renderer.mjs`, as listed in `spec.md`: seeded `/prompts/*.json` and `/prompts/total.ts` files, colour checks through `getComputedStyle`, no dirtying on view, edit and save, undo back, invalid JSON, the `.txt` toggle and export.
   *Check:* `npm run test:renderer` passes, including all existing steps.

10. **Docs.**
    - In `docs/design.md` "What you edit", replace "Rich rendering applies to Markdown; other text files open in source view." with the code-file behaviour from `design.md`.
    - Add `docs/decisions/0043-code-files.md`, in the format of `0038-optimize.md`. It records the owner's answers, the language list, Prettier loaded lazily, CodeMirror used for both views (not shiki), the formatted-edit rule and the choices turned down (read-only preview, format on save, `JSON.stringify`).

    *Check:* the text matches the built labels.

11. **Full check.** `npm test`, `npx tsc`, `npm run build` and `npm run test:renderer` pass. Check the colours by eye in Sage, Paper, Graphite, Espresso, the default theme and one imported theme.
