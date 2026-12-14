# Markus

Markus is a frameless Markdown editor for Windows and macOS built with Electron, TypeScript, React and Vite. It opens a single file in full screen, or lists documents in a flat sidebar when you open several files or a folder.

## Working with documents

Use the menu in the upper left to open a file or folder. The sidebar shows the containing folder, last edit date, filename and excerpt. A folder includes nested Markdown files, ordered by most recent edit. You can also open UTF-8 text files directly.

| Action | Windows | macOS |
| --- | --- | --- |
| Open file | Ctrl+O | ⌘O |
| Open folder | Ctrl+Shift+O | ⇧⌘O |
| Save | Ctrl+S | ⌘S |
| Save as | Ctrl+Shift+S | ⇧⌘S |
| Toggle Markdown source | Ctrl+/ | ⌘/ |
| Toggle sidebar | Ctrl+Shift+B | ⇧⌘B |
| Search | Ctrl+F | ⌘F |
| Full screen | F11 | F11 |
| Settings | Ctrl+, | ⌘, |

Move the pointer to the top edge to reveal controls in full screen. Type a query and press Enter to search. Each pill counts occurrences in both the filename and the document source. The rendered editor highlights visible matches, so switch to source to find markup. Escape clears search.

The rendered editor uses Milkdown and ProseMirror for common Markdown and GitHub-style extensions. Mermaid, KaTeX and Shiki load as needed. Double-click a formula, diagram or code block to edit its Markdown in CodeMirror. Editing in rendered view can normalize whitespace and Markdown delimiters. For exact source formatting or MDX, use source view. Markus does not execute JSX. Pasted images are saved in an adjacent assets directory after the document has a file location.

## Recovery and saving

A dot beside the filename means there are unsaved changes. Typing updates a recovery snapshot after one second of inactivity by default. Closing the window preserves the session, including unnamed drafts. Closing an individual edited document offers Save, Discard or Cancel. Use Save or Save As to write a document. If the original changes externally, clean documents reload and edited documents retain their local version with a conflict notice.

The recovery file is ordinary unencrypted JSON in the application data directory. It includes document paths, settings, unsaved text and its original baseline. Disabling typing recovery still allows session restoration on a normal close. Images pasted into a saved document are separate files and persist if you discard the draft.

## Appearance and integration

Choose Midnight, Sage, Graphite or Espresso in Settings. Midnight is the default. The folded M keeps its graphite colors across all themes.

Use **Settings → Import theme ZIP** to install a trusted package without extracting it. The importer is compatible with Typora templates that use standard document elements and `#write`. For a package containing `young-dark.css`, `young-light.css` and a shared `young-fonts/` folder, both Young Dark and Young Light appear in the Theme selector. A wrapping repository folder is fine. Settings also accepts individual CSS files.

Markus stores packages under `themes/<archive hash>/` in its application data directory. The shallowest CSS files become theme choices. Nested stylesheets, fonts, images and license notices retain their relative paths. Reimporting an identical archive reuses the installed copy. The ZIP and expanded files are each limited to 128 MiB, with at most 2,000 entries. App-specific selectors and remote assets may require adjustments.

File associations are registered by the installers. Use Settings to reach Windows default apps or see the macOS Finder instructions. Help opens GitHub issue forms for bugs and requests. File includes print, HTML and PDF export. Local images should be within the document directory. Remote resources are restricted.

## Development

Use Node.js 24 or newer and npm with Electron's install script enabled.

```sh
npm ci
npm start
```

- `npm run build` type-checks and builds the renderer, main process and preload.
- `npm test` runs tests with temporary files.
- `npm run test:renderer` tests the built UI in installed Chrome with a simulated desktop bridge.
- `npm run test:desktop` launches Electron against a temporary profile and checks recovery across relaunches.
- `npm run package` builds distribution files for the host operating system.

Run the build before the two UI tests. The desktop test reports editor readiness, including process launch. The startup target is two seconds. Measure cold starts on each target system before release.

The Desktop workflow builds Windows NSIS and macOS DMG/ZIP packages. A v-prefixed version tag stages a draft GitHub release with updater metadata. Configure platform signing credentials and macOS notarization for distribution. Updates require a published release and a signed application on macOS.

MIT licensed. See LICENSE.
