# Markus

Markus is a frameless Markdown editor for Windows and macOS built with Electron, TypeScript, React and Vite. It opens a single file in a clean window with the sidebar hidden, and lists documents in a flat sidebar when you open several files or a folder, or open a file while others are already open. Press F11 for full screen.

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
| Zoom in | Ctrl+= or Ctrl+wheel up | ⌘= or ⌘+wheel up |
| Zoom out | Ctrl+- or Ctrl+wheel down | ⌘- or ⌘+wheel down |
| Reset zoom | Ctrl+0 | ⌘0 |

Markus remembers the zoom level between sessions.

Move the pointer to the top edge to reveal controls in full screen. Type a query and press Enter to search. Each pill counts occurrences in both the filename and the document source. The rendered editor highlights visible matches, so switch to source to find markup. Escape clears search.

To remove an entry from the sidebar, hover it and click ×, or focus it and press Delete. An open document closes as with Close Document, so unsaved changes still prompt you to save or discard. A file listed because a folder is open is hidden instead, and stays hidden (across restarts) until you reopen the folder or choose File → Show Hidden Files. Opening a hidden file directly shows it again.

The rendered editor uses Milkdown and ProseMirror for common Markdown and GitHub-style extensions. Mermaid, KaTeX and Shiki load as needed. Double-click a formula, diagram or code block to edit its Markdown in CodeMirror. YAML frontmatter at the top of a file appears as a Frontmatter card and is kept as written; double-click it to edit in source view. Editing in rendered view can normalize whitespace and Markdown delimiters. For exact source formatting or MDX, use source view. Markus does not execute JSX. Pasted images are saved in an adjacent assets directory after the document has a file location.

## Recovery and saving

A dot beside the filename means there are unsaved changes. Typing updates a recovery snapshot after one second of inactivity by default. Closing the window preserves the session, including unnamed drafts. Closing an individual edited document asks in the app whether to Save, Discard or Cancel. When the current document has unsaved changes, a save icon appears in the title bar; click it (or press Ctrl+S / ⌘S) to save; a new document asks where to save. In the sidebar, documents with unsaved changes show their own save icon. Use Save As to write a copy under a new name. If the original changes externally, clean documents reload and edited documents retain their local version with a conflict notice.

To throw away unsaved edits without closing, choose File → Discard Changes or click the discard icon in the title bar or beside the document in the sidebar. A saved file returns to its last saved version (or reloads from disk if it changed there), and an unsaved draft is removed. Discarding asks for confirmation in the app (Discard or Cancel) and can't be undone.

The recovery file is ordinary unencrypted JSON in the application data directory. It includes document paths, hidden sidebar paths, settings, unsaved text and its original baseline. Disabling typing recovery still allows session restoration on a normal close. Images pasted into a saved document are separate files and persist if you discard the draft.

## Appearance and integration

Choose Midnight, Sage, Paper, Graphite or Espresso in Settings. Paper pairs a warm ivory background with dark ink and rust accents. Midnight is the default. The folded M keeps its graphite colors across all themes.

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

## Release batching

Pull requests run desktop checks without scheduling a release. A push to `main` starts a 30-minute quiet period. Another push restarts the timer and cancels any superseded candidate build. The **Release now** workflow can also be run manually on `main` to skip the wait.

Markus considers all changes since the latest published stable release and takes the highest applicable bump once. It uses the merged PR title and description, falling back to the commit message for direct pushes.

| Change | Version bump |
| --- | --- |
| `feat!:`, another type with `!`, or a `BREAKING CHANGE:` footer | Major |
| `feat:` | Minor |
| `fix:`, `perf:` and unrecognized titles | Patch |
| `docs:`, `test:`, `ci:`, `build:` and `chore:` | None |

Use one of `release:major`, `release:minor`, `release:patch` or `release:none` to override an individual PR. Conflicting labels stop the batch. A batch with no release-worthy changes produces no release, even when started manually.

Both Windows and macOS must pass tests and package the same version. A separate publication workflow checks that the candidate still matches `main`, records the version in both package files and publishes the tagged installers, updater metadata and generated release notes. Once publication starts, new merges leave it running and form the next batch. The version commit is pushed with the write deploy key in the repository secret `RELEASE_DEPLOY_KEY` (the Actions token when it is unset), and the `main` ruleset lets deploy keys bypass it, so `main` can require pull requests and checks without blocking releases. The Actions token creates the tags and releases. Manual version tags still stage drafts and are unnecessary for routine updates.

Configure platform signing credentials and macOS notarization for distribution. Updates require a published release and a signed application on macOS. When an update has downloaded, an Update button appears in the title bar; click it to restart into the new version, or it installs the next time you quit. Installed builds check for updates shortly after launch and then every hour while Markus is open. After an update, Markus opens a "What's New" document with the release notes from GitHub; it isn't kept unless you edit it.

MIT licensed. See LICENSE.
