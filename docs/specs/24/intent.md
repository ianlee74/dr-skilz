# Intent for #24: Fix zoom

Agreed from the intent comment on ianlee74/dr-skilz#24. Nobody answered its open questions, so the defaults below (from Markus's rule and the assessment) stand unless the owner overrides them.

## Summary
Bring over Markus's zoom fix (ianlee74/markus#38) so that Zoom In/Out/Reset and Ctrl/⌘+wheel scale only the document, not the whole dr-skilz window.

## Type and rationale
Bug. Zoom exists, but it scales more than it should. dr-skilz zooms the way Markus did before #38: Electron `webContents.setZoomLevel` scales the whole renderer. That includes the title bar, sidebar, Assistant panel, Settings, dialogs, notices, and exports/print.

## Problem (reproduction and cause)
Reproduction: open a skill and press Ctrl+= (or Ctrl+wheel) a few times. The whole window grows, not just the editor. Print and Export PDF also come out at the zoomed size.

Cause: in `src/app.tsx`, `zoom()` (line 733) and `start()` (line 3380) call IPC `zoom`. The handler in `desktop/main.ts` (line 559) runs `win.webContents.setZoomLevel(z)`.

## The Markus fix to apply
Taken from its decision record `docs/decisions/0038-fix-zoom.md`, as the intent comment summarizes it. That repo isn't reachable from this project, so this summary is the reference.
- Use CSS `zoom` instead of page zoom. `<article>` gets `--zoom` from a new `zoomScale(z) = 1.2 ** clampZoom(z)` in `src/model.ts`. CSS applies `zoom: var(--zoom, 1)` to `article > #write` and `article > #source`.
- Remove the `zoom` IPC handler. Reset page zoom to 0 on `did-finish-load` to clear levels saved by older builds.
- Keep the integer steps −3..+4 and `Session.zoom` as they are, so no migration is needed.
- Ctrl/⌘+wheel zooms only over `article` and only while Settings is closed. Elsewhere the gesture is swallowed.
- Settings stays unscaled.
- Exports render at 100%: `@media print` forces `zoom: 1`, and the cloned `#write` carries no `--zoom`.
- Divide the 640px column floor by the zoom: `max(75%, min(100%, calc(640px / var(--zoom, 1))))`.

## Acceptance
- Zoom keys, the View menu items and Ctrl/⌘+wheel over the document scale only `#write`/`#source`. The title bar, sidebar, Settings and dialogs stay at 100%.
- Wheel zoom outside the document zooms nothing.
- The zoom level persists in the session (−3..+4) and is applied on startup.
- Page zoom stays 0 after launch, even with an old saved level.
- Print, PDF and HTML exports come out at 100%.
- The column keeps its 640px minimum width when zoomed in.
- Clicking places the caret correctly at +4 and −3 in both views.
- Tests that asserted Electron zoom levels are updated.

## Open questions, resolved by default
- **Does the Assistant panel scale with the document?** No, it stays at 100%, following Markus's rule that only `#write`/`#source` scale. The owner can override this.
- **Are the dr-skilz-only views (model catalog, profiles, skill switcher, Review/Tests/Cost/History pages) excluded?** Yes, they stay at 100%. Only the Edit view's document scales. The owner can override this.
