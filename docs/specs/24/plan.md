# Plan for #24: Fix zoom

1. **Add `zoomScale` to the model.**
   - Files: `src/model.ts`, `tests/files.test.mjs`.
   - Add `export function zoomScale(z: unknown) { return 1.2 ** clampZoom(z); }`, plus its unit tests next to the `clampZoom` test.
   - Check: `npm test`.

2. **Stop using Electron page zoom.**
   - Files: `desktop/main.ts`.
   - Remove `case "zoom"`, and the `clampZoom` import if nothing else uses it.
   - After `new BrowserWindow`, add `win.webContents.on("did-finish-load", () => win.webContents.setZoomLevel(0))`.
   - Check: `npm run build` (tsc passes, no unused import).

3. **Apply CSS zoom in the renderer.**
   - Files: `src/app.tsx`.
   - In `zoom()` and `start()`, remove `void call("zoom", …)`.
   - Import `zoomScale` and set `style={{ "--zoom": zoomScale(s.zoom) } as React.CSSProperties}` on `<article>` in `EditView`.
   - Check: `npm run build`, then `npm start` and Ctrl+= scales only the document.

4. **Add the CSS.**
   - Files: `src/style.css`.
   - Add the `article > #write, article > #source { zoom: var(--zoom, 1); }` rule.
   - Change the `#write` `max-width` to `max(75%, min(100%, calc(640px / var(--zoom, 1))))`.
   - In `@media print`, add `article > #write, article > #source { zoom: 1 !important; }`.
   - Check: manual zoom at +4 in a wide window keeps the column ≥ 640px. Print preview is at 100%.

5. **Scope the wheel.**
   - Files: `src/app.tsx`.
   - In the wheel handler, keep swallowing every Ctrl/⌘+wheel. Accumulate and step only when `!settings` and `(e.target as Element).closest?.("article")`. Otherwise, reset `wheelAcc` and return.
   - Check: manual. The wheel over the sidebar, Assistant panel and Settings does nothing.

6. **Verify coordinates (review margin, caret, checkboxes).**
   - Files: `src/rich.ts`, `src/raw.ts`, only if needed.
   - At +4 and −3, in Rendered and Source mode, with review comments shown (wide and narrow layouts): check bubble/dot alignment, Reveal, caret clicks and the task-checkbox toggle.
   - If anchors or hit areas are off by the zoom factor, convert them to viewport px in the controller (`anchors()`/`rect()` and the `left + 20` check). After a level change, if CodeMirror's caret is off, trigger `view.requestMeasure()` from the controller.
   - Check: the renderer tests in step 8.

7. **Keep the export clone unzoomed.**
   - Files: `src/app.tsx` (`exportDoc`).
   - Make sure the clone has no `--zoom`/`zoom` inline style. Strip `style.zoom` and the `--zoom` property from the clone if they're ever present.
   - Check: Export HTML opens at 100%.

8. **Update the renderer tests.**
   - Files: `tests/renderer.mjs`.
   - Remove the `zooms` capture and assert no `"zoom"` call in `window.log`.
   - Add the `--zoom` / computed-zoom checks, checks that the header, sidebar and Assistant rects are unchanged, and the wheel scoping, 640px floor, caret-at-+4/−3, bubble-alignment and export-payload tests listed in the spec.
   - Check: `npm run test:renderer`.

9. **Update the desktop smoke test.**
   - Files: `tests/smoke.mjs`.
   - `getZoomLevel()` expectations become 0.
   - Assert `article`'s `--zoom` is `1.44` on relaunch and `1` after CmdOrCtrl+0.
   - Add the page-zoom-reset-on-reload check.
   - Check: `npm run test:desktop`.

10. **Run the full suite.** Run `npm test && npm run test:renderer && npm run test:desktop && npm run build`.
