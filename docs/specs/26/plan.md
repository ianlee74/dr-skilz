# Plan for #26: Copy to clipboard error

1. **Add the main-process copy action.**
   - Files: `desktop/main.ts`.
   - Add `clipboard` to the `electron` import.
   - In the `ipcMain.handle("action")` switch, add:
     `case "copy": if (typeof a !== "string") throw Error("Nothing to copy"); clipboard.writeText(a); return true;`
   - Leave `setPermissionRequestHandler` (line 638) as it is.
   - Check: `npm run build` (tsc passes).

2. **Add the shared copy helper.**
   - Files: `src/copy.ts` (new).
   - Export `COPIED_MS = 1500`, `COPY_FAILED` (Ctrl+C, or ⌘C when `window.drskilz.mac`), `onCopyFail(fn)` and `copyText(text): Promise<boolean>`.
   - `copyText` never rejects. On error it calls the reporter with `COPY_FAILED` and returns `false`.
   - Check: `npm run build`.

3. **Use it for the snippet Copy button.**
   - Files: `src/app.tsx`.
   - Import from `./copy`. Call `onCopyFail(fail)` next to `window.onunhandledrejection` (line 284).
   - At line 1645, replace `void navigator.clipboard.writeText(sg.body)` with a handler that awaits `copyText(sg.body)`. On success it sets a module-level `copied = key` (message index + snippet index), calls `draw()`, and clears the key after `COPIED_MS` with another `draw()`.
   - While `copied === key`, render `<Check size={14} />` with `title` and `aria-label` set to "Copied". Otherwise render `<Copy size={14} />` with "Copy".
   - Check: `npm run build`. Then `npm start`, ask the assistant for a snippet, click Copy and paste it somewhere. The icon flips to a check for 1.5s and no notice appears.

4. **Use it for the code-block Copy button.**
   - Files: `src/visuals.ts`.
   - Import `copyText` and `COPIED_MS` from `./copy`.
   - Set `copy.onmousedown = (e) => e.preventDefault()`, so the click doesn't move the ProseMirror selection.
   - Set `copy.onclick = async (e) => { e.stopPropagation(); if (await copyText(code)) { copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), COPIED_MS); } }`.
   - Set `copy.ondblclick = (e) => e.stopPropagation()`, so a quick double click doesn't open Source mode.
   - Check: `npm run build`. Then `npm start`, open a skill with a ```` ```js ```` fence, click Copy and paste. It shows "Copied", then "Copy", and stays in Rendered mode.

5. **Renderer tests.**
   - Files: `tests/renderer.mjs`.
   - In the stub's `call`, record `copy` into `window.copied`, and throw when `window.failCopy` is set.
   - Add the snippet success and failure checks after line 663, and the code-fence check in Rendered mode (spec, "Tests that prove it").
   - Check: `npm run test:renderer`.

6. **Desktop smoke tests.**
   - Files: `tests/smoke.mjs`.
   - In the first `launch([dir], …)`, after `.shiki`: click the fence's Copy and compare `clipboard.readText()` from main. Call `drskilz.call("copy", "dr-skilz copy ✓\n")` and read it back. Assert that `Notification.requestPermission()` resolves to `"denied"`.
   - Check: `npm run test:desktop`.

7. **User docs.**
   - Files: `README.md`, `docs/design.md`.
   - Make the wording changes listed in design.md under "User docs".
   - Check: read the diff. Only those two lines change.

8. **Full check.**
   - Run `npm test`, `npm run test:renderer`, `npm run test:desktop` and `npm run build`. All of them pass.
   - Run `git diff --stat` and confirm it touches only the files listed in the spec.
