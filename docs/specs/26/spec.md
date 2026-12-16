---
issue: 26
type: Bug
risk: low
files_touched:
  - desktop/main.ts
  - src/copy.ts
  - src/app.tsx
  - src/visuals.ts
  - tests/renderer.mjs
  - tests/smoke.mjs
  - README.md
  - docs/design.md
---

# Spec for #26: Copy to clipboard error

## Goal
Both Copy buttons put the exact text on the system clipboard, without an error:
- the Copy icon in an assistant snippet's bar;
- the "Copy" button in a code block's header in the Rendered editor.

A successful copy shows brief "Copied" feedback. If a copy still fails, the user sees one short, plain message instead of a raw `NotAllowedError`. Every permission request stays refused.

## Scope
- **`desktop/main.ts`:**
  - Add `clipboard` to the `electron` import (lines 2-14).
  - Add `case "copy"` to the `ipcMain.handle("action")` switch (line 300). The existing sender check, `ev.sender !== win.webContents`, already guards it.
  - The case throws `Error("Nothing to copy")` unless `typeof a === "string"`. Otherwise it calls `clipboard.writeText(a)` and returns `true`.
  - The permission handler at line 638 stays `cb(false)` for everything.
- **`src/copy.ts` (new):** a small module, so `src/visuals.ts` doesn't have to import `src/app.tsx`. It contains:
  - `COPY_FAILED`: `"Couldn't copy to the clipboard. Select the text and press Ctrl+C."` On macOS (`window.drskilz.mac`) it ends `"…press ⌘C."` instead.
  - `onCopyFail(fn: (message: string) => void)`: sets the function that reports a failure. Before anything sets it, failures are silent.
  - `copyText(text: string): Promise<boolean>`: awaits `window.drskilz.call("copy", text)` and returns `true`. On any error it calls the reporter with `COPY_FAILED` and returns `false`. It never rejects.
  - `COPIED_MS = 1500`: how long the "Copied" state lasts.
- **`src/app.tsx`:**
  - Call `onCopyFail(fail)` once at module level, next to `window.onunhandledrejection` (line 284). Failures then show in the existing `.notice` banner (line 3330), which has a Dismiss button.
  - The snippet Copy button (line 1645) calls `copyText(sg.body)`. On `true`, that snippet's button shows the Copied state for `COPIED_MS` (see design.md). Keep the state per snippet: a key of message index + snippet index, cleared by a timer that calls `draw()`.
- **`src/visuals.ts`:** the code-block button (line 87) gets `copy.onclick = async (e) => { e.stopPropagation(); if (await copyText(code)) flash(copy) }`. Here `flash` sets `textContent = "Copied"` and then puts back `"Copy"` after `COPIED_MS`, unless the node view has gone.
- **Tests:** `tests/renderer.mjs` and `tests/smoke.mjs`.
- **Docs:** a one-word change in `README.md` and `docs/design.md`. Both now say snippets can be copied (see design.md).

## Non-goals (assumptions, each with its alternative)
- **No new permission.** The handler keeps refusing everything. Alternative: `cb(permission === "clipboard-sanitized-write")`. That still depends on document focus, and it widens the permission policy.
- **No `navigator.clipboard` fallback.** The renderer can't run without `window.drskilz` (`src/app.tsx:123`). Alternative: if the IPC call throws, try `navigator.clipboard?.writeText`. It would hit the same refusal.
- **No change to `desktop/preload.ts`.** The generic `call(action, …)` already carries the new action. Alternative: a dedicated `drskilz.copy(text)` on the bridge.
- **No change to the global `onunhandledrejection` handler.** It still reports other unexpected rejections.
- **Plain text only.** No HTML or rich-text clipboard formats.
- **No other copy paths change.** Ctrl+C in the editors, the context menu's Copy, and Milkdown's clipboard plugin (`src/rich.ts:296`) already work through Chromium's native copy.
- **The `.notice` banner is the failure surface.** Alternative: show "Couldn't copy" on the button itself for a few seconds, with no banner. The banner was chosen because the icon-only snippet button has no room for text.

## Behaviour
1. **Snippet Copy, success:** clicking the Copy icon sends `call("copy", sg.body)`. Main writes `sg.body` to the clipboard exactly as it is: no trimming, no added newline. The icon changes from Copy to Check, and the button's `title` and `aria-label` become "Copied". After 1.5s they go back to Copy. No notice appears.
2. **Code-block Copy, success:** clicking "Copy" in a code block's header (any language except `mermaid`, which has no header) sends `call("copy", code)`. `code` is the block's `node.textContent`. The button reads "Copied" for 1.5s, then "Copy". The click doesn't reach the fence's double-click-to-edit handler or move the editor's selection.
3. **Failure (either button):** if the IPC call rejects for any reason, the `.notice` banner shows `Couldn't copy to the clipboard. Select the text and press Ctrl+C.` (`⌘C` on macOS) with its Dismiss button. The button stays in its normal state. Nothing reaches `onunhandledrejection`, and no raw error text appears.
4. **Permissions:** every other permission request, such as notifications, media or geolocation, is still refused.
5. **Clicking again:** a click during the Copied state copies again and restarts the 1.5s timer.

## Edge cases
- **Empty snippet or code block (`""`):** it is copied as an empty string. `clipboard.writeText("")` clears the clipboard, and the Copied state shows.
- **Large snippets (hundreds of KB):** they pass through IPC unchanged.
- **Unicode, CRLF and tabs:** they are copied byte for byte.
- **Non-string argument to `"copy"`** (only reachable from devtools): main throws, and `copyText` shows the banner.
- **Re-rendered code block:** a code block whose node view is recreated (after an edit or theme change) during the Copied state gets a fresh "Copy" button. The old timer touches only the detached button, which is harmless.
- **Several snippets in one reply:** only the clicked snippet shows Copied.
- **Copy while the window isn't focused** (for example, clicked through a devtools window): it works, because main's clipboard doesn't need focus.

## Tests that prove it
- **`tests/renderer.mjs`** (Chrome, stubbed bridge):
  - The stub's `call` records `a === "copy"` as `window.copied = b`. When `window.failCopy` is set, it throws `new Error("NotAllowedError: Write permission denied.")`.
  - After the existing snippet step (line 663), click the snippet's Copy button. Assert that `window.copied` equals the snippet body exactly, that the button's accessible name becomes "Copied" and then returns to "Copy" within about 2s, and that no `.notice` is visible.
  - Set `window.failCopy = true` and click again. Assert that the `.notice` text is `Couldn't copy to the clipboard. Select the text and press Ctrl+C.` (or `⌘C` on macOS), that it doesn't contain "NotAllowedError", and that Dismiss clears it. Then unset `failCopy`.
  - In Rendered mode, click the "Copy" button in the fixture's ```` ```js ```` fence header. Assert that `window.copied === "const total = 1"`, that the button reads "Copied", that the editor is still in Rendered mode (no switch to Source), and that no `.notice` appears.
- **`tests/smoke.mjs`** (real Electron):
  - In the first `launch([dir], …)` block, after `.shiki` is ready, click the code fence's "Copy" button. Assert that `await app.evaluate(({ clipboard }) => clipboard.readText())` equals the fence's code, and that no `.notice` appears.
  - Call `window.drskilz.call("copy", "dr-skilz copy ✓\n")` and read it back through `clipboard.readText()`.
  - Assert that `await p.evaluate(() => Notification.requestPermission())` is `"denied"`, so other permissions are still refused.
- **Run:** `npm test`, `npm run test:renderer`, `npm run test:desktop` and `npm run build` (tsc) all pass.

## Risks
- **The smoke test overwrites the system clipboard** on the machine running it. That is acceptable for CI, but a developer running `test:desktop` locally loses what they had copied. On Linux CI, `clipboard.readText` needs the display the Electron tests already use.
- **Unconfirmed error text.** The screenshots couldn't be read. If the real failure isn't from the clipboard API (for example, something thrown before `writeText`), this fix may not cover it. The IPC path and the new catch remove both of the known causes (refused permission and missing focus). The owner should confirm with the reproduction.
- **Changed accessible names.** The snippet button's name switches between "Copy" and "Copied". Any test locator that uses `name: "Copy"` must run outside the 1.5s window.
- **Event handling inside the node view.** The code-block button sits inside a ProseMirror node view with `ignoreMutation: () => true` and a fence-level `ondblclick`. Changing the button's text must not trigger a re-render. The click must not open Source mode or move the selection, and the renderer test checks this.
