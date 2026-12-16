# 0026: Copy to clipboard error

Issue #26. Both Copy buttons (assistant snippet bar, Rendered code-block header) used `navigator.clipboard.writeText`, which in Electron needs `clipboard-sanitized-write`; the deny-all permission handler refused it and the unhandled rejection showed as a raw error in the banner. The screenshots couldn't be viewed, so the cause comes from reading the code.

## What was built
- **Main-process copy:** `case "copy"` in the `action` IPC switch (`desktop/main.ts`) calls Electron's `clipboard.writeText`, throwing "Nothing to copy" for non-strings. The permission handler still refuses everything.
- **`src/copy.ts`:** `copyText(text)` never rejects; on failure it reports `COPY_FAILED` ("Couldn't copy to the clipboard. Select the text and press Ctrl+C.", ⌘C on macOS) via `onCopyFail` (wired to `fail`, the `.notice` banner) and returns `false`. `COPIED_MS = 1500`. A separate module so `visuals.ts` needn't import `app.tsx`.
- **Snippet button:** shows Check and "Copied" (title/aria-label) for 1.5s, only on the clicked snippet; keyed by workspace id + message index + snippet index.
- **Code-block button:** reads "Copied" for 1.5s. Mousedown is prevented, click/dblclick don't propagate, and the node view's `stopEvent` claims button events, so it doesn't move the selection or open Source.
- **Docs:** README and `docs/design.md` say snippets can be inserted, applied or copied.
- **Tests:** renderer tests for both buttons (exact text, Copied then Copy, no Source switch, no banner) and a forced failure (plain message, no `NotAllowedError`, Dismiss clears it); smoke tests that the code block's Copy reaches the real clipboard, a Unicode/newline string round-trips, and `Notification.requestPermission()` is still `"denied"`.

## Decisions and why
- **Copy over IPC, not a new permission.** Turned down: allowing `clipboard-sanitized-write` in the handler; it widens the policy and still needs document focus. Main's clipboard needs neither.
- **No `navigator.clipboard` fallback:** the renderer can't run without the `drskilz` bridge, and the fallback would hit the same refusal. No preload change; the generic `call` carries the action.
- **Failure goes to the existing banner**, not the button: the icon-only snippet button has no room for text. `onunhandledrejection` is unchanged for other errors.
- **Plain text only;** Ctrl+C, the context menu and Milkdown's clipboard already work natively and weren't touched.
- **Departures from the plan:** `stopEvent` added because the mousedown/dblclick guards alone might not stop ProseMirror handling the click; workspace id added to the Copied key so chats in different workspaces can't clash.
- **Known cost:** `npm run test:desktop` overwrites the system clipboard of whoever runs it.
