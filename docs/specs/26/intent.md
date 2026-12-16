# Intent for #26: Copy to clipboard error

Agreed from the intent comment on ianlee74/dr-skilz#26. Nobody has answered its open questions. The answers below come from the code and the assessment, and they stand unless the owner overrides them.

## Summary
Clicking **Copy** on a snippet in the assistant panel shows an error instead of copying the text to the clipboard.

## Type and rationale
Bug. Copying to the clipboard is supposed to work today, and it fails.

## Problem (reproduction and likely cause)
**Reproduction:** in the desktop (Electron) app, ask the assistant for something that comes back as a fenced snippet, then click the Copy icon in the snippet's bar. An error appears and nothing is copied. The issue's two screenshots couldn't be viewed, so the exact error text is unconfirmed.

**Likely cause:**
- `desktop/main.ts:638` sets `session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))`, which refuses every permission request.
- In Electron, `navigator.clipboard.writeText` asks for the `clipboard-sanitized-write` permission. The handler refuses it, and the call rejects with `NotAllowedError`.
- The snippet Copy button (`src/app.tsx:1645`) calls `void navigator.clipboard.writeText(sg.body)` without handling errors. The rejection therefore reaches `window.onunhandledrejection = (e) => fail(e.reason)` (`src/app.tsx:284`), which shows it in the app's error notice.
- The Copy button on code blocks in the Rendered editor (`src/visuals.ts:87`) uses the same API and fails the same way.

## Affected areas
- `desktop/main.ts`: the permission handler (left as it is) and the `ipcMain.handle("action")` switch.
- `desktop/preload.ts`: the `drskilz` bridge. It needs no change, because `call(action, …)` is already generic.
- `src/app.tsx`: the snippet Copy button in `Reply`, and the global unhandled-rejection handler.
- `src/visuals.ts`: the code-block Copy button.

## Acceptance
- Copy on an assistant snippet puts exactly the snippet's text on the system clipboard, with no error message.
- The code-block Copy button in the editor works too.
- Every other permission request is still refused. Copying goes through a main-process IPC path, not through a new permission.
- If copying still fails, the user sees a short, clear message instead of a raw error.
- A successful copy shows brief "Copied" feedback.

## Open questions, settled
- **Is the error the `NotAllowedError` from the refused permission, or a focus error?** It doesn't matter for the fix. The main-process `clipboard.writeText` needs neither a permission nor document focus, so it removes both possible causes. The page loads from `file://`, which is a secure context, so `navigator.clipboard` exists and the permission refusal is the likely cause.
- **Which fix: allow only clipboard-write in the permission handler, or copy through Electron's `clipboard` over the bridge?** Copy through the bridge. It keeps the "refuse every permission" rule as it is, and it doesn't depend on focus. The alternative is to let the handler return `true` only for `clipboard-sanitized-write`.
- **Does the app also run in a plain browser?** No. `src/app.tsx:123` reads `window.drskilz.call` when the module loads, so the renderer can't start without the bridge. `tests/renderer.mjs` runs it in Chrome with a stubbed bridge. No `navigator.clipboard` fallback is needed.
