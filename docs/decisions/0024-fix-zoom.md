# 0024: Fix zoom

Issue #24. Zoom used Electron `setZoomLevel`, so it scaled the whole window (title bar, sidebar, Assistant, Settings, dialogs) and print/PDF came out zoomed. This ports Markus's fix (ianlee74/markus#38), worked from the spec's summary because that repo wasn't reachable.

## What was built
- **CSS zoom on the document only:** `zoomScale(z) = 1.2 ** clampZoom(z)` in `src/model.ts`; the Edit view's `<article>` gets `--zoom`, and `article > #write, article > #source { zoom: var(--zoom, 1) }`. Levels −3..+4 and `Session.zoom` are unchanged, so there's no migration.
- **No page zoom:** the `zoom` IPC is gone; main resets page zoom to 0 on every `did-finish-load`, clearing levels older builds left in Chromium's store so the two never stack.
- **Wheel:** Ctrl/⌘+wheel is always swallowed, but steps only over `article` with Settings closed.
- **Column:** the floor is `max(75%, min(100%, calc(640px / var(--zoom, 1))))`, so it stays 640 visual px.
- **Exports at 100%:** `@media print` forces `zoom: 1 !important`; the Export HTML clone is stripped of `--zoom`/`zoom` (and `article > #write` never matches it).
- **Task checkbox:** the `left + 20` hit area in `rich.ts` is multiplied by the inherited `--zoom`; without it, clicking the enlarged checkbox at +4 didn't toggle.
- **Tests:** unit tests for `zoomScale`; renderer tests for no IPC, unscaled chrome, wheel scoping, the column at +4, caret clicks at +4/−3 in both modes, review bubble/dot alignment at +2, checkbox hit area and export payload; smoke tests that page zoom stays 0 and the level returns on relaunch.

## Decisions and why
- **Open questions unanswered, so the defaults stand:** the Assistant panel, review margin, Settings and the Review/Tests/Cost/History views stay at 100%, following Markus's rule that only `#write`/`#source` scale. Turned down: hoisting `--zoom` so the Assistant scales too.
- **Zoom keys allowed while Settings is open** (they were blocked): they change the stored level, which shows when the Edit view returns.
- **No CodeMirror scale correction in `raw.ts`:** a `view.scaleY` fix for off-screen anchors was tried and removed; a measurement showed the height map already matches viewport px under CSS zoom (277 vs 279, 348 with the fix). The off-screen path itself wasn't exercised.
- **Turned down:** keeping page zoom, a new range/step or zoom indicator, per-file zoom.
- **Not checked:** print preview, Reveal, the narrow margin layout in Rendered mode, and margin alignment at +4/−3.
