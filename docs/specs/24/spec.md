---
issue: 24
type: Bug
risk: medium
files_touched:
  - src/model.ts
  - src/app.tsx
  - src/style.css
  - desktop/main.ts
  - src/rich.ts
  - src/raw.ts
  - tests/files.test.mjs
  - tests/renderer.mjs
  - tests/smoke.mjs
---

# Spec for #24: Fix zoom

`src/rich.ts` and `src/raw.ts` change only if the coordinate check in step 6 of the plan shows a mismatch (see Risks).

## Goal
Zoom In, Zoom Out, Reset Zoom and Ctrl/⌘+wheel scale only the open document (`#write` in Rendered mode, `#source` in Source mode). The rest of the window stays at 100%: the title bar, sidebar, Assistant panel, Settings, dialogs, notices, the review margin and the other views. Print, Export PDF and Export HTML always come out at 100%. This is the fix Markus made in ianlee74/markus#38.

## Scope
- `src/model.ts`: add `zoomScale(z) = 1.2 ** clampZoom(z)`. `clampZoom`, `ZOOM_MIN = -3`, `ZOOM_MAX = 4` and `Session.zoom` stay as they are.
- `src/app.tsx`:
  - `zoom()` (line 733) and `start()` (line 3379-3380) stop calling IPC `"zoom"`.
  - The `<article>` in `EditView` (line 2987) gets `style={{ "--zoom": zoomScale(s.zoom) }}`, set from the session on every draw.
  - The wheel handler (line 796) only steps zoom over the article while Settings is closed.
  - The export clone (line 593) carries no `--zoom` and no inline `zoom`.
- `src/style.css`:
  - `article > #write` and `article > #source` get `zoom: var(--zoom, 1)`.
  - The `#write` column floor (line 343) becomes `max(75%, min(100%, calc(640px / var(--zoom, 1))))`.
  - `@media print` (line 642) forces `zoom: 1` on `#write` and `#source`.
- `desktop/main.ts`:
  - Remove `case "zoom"` (line 559-563), and drop the `clampZoom` import if nothing else uses it.
  - Add a new `did-finish-load` handler on `win.webContents` that calls `setZoomLevel(0)`. There is none today.
- Tests: `tests/files.test.mjs`, `tests/renderer.mjs`, `tests/smoke.mjs`.

## Non-goals (assumptions, each with its alternative)
- **The Assistant panel stays at 100%.** This follows Markus's rule that only `#write`/`#source` scale. The intent asked this as an open question and nobody answered it. Alternative: give the assistant's chat log its own `zoom: var(--zoom)`, which means hoisting `--zoom` to a shared ancestor.
- **The dr-skilz-only views stay at 100%:** model catalog, profiles, skill switcher, and the Review, Tests, Cost and History pages. Alternative: scale the Review page's body as well.
- **The review margin (#22 bubbles, dots, popover) stays at 100%.** Only its positions follow the zoomed text.
- **No new zoom range, step or UI.** There's no zoom indicator and no per-file zoom. The menu labels stay "Zoom In", "Zoom Out" and "Reset Zoom", with the shortcuts CmdOrCtrl+=, CmdOrCtrl+- and CmdOrCtrl+0.
- **No session migration.** Levels −3..+4 keep the same meaning: each step is ×1.2, the same factor as Chromium's page zoom.
- **No user-doc change.** Neither `README.md` nor `docs/design.md` mentions zoom today.

## Behaviour
1. **Changing the level:** "Zoom In", "Zoom Out" and "Reset Zoom" (View menu, the CmdOrCtrl+= / + / - / 0 keys, and the wheel) set `s.zoom = clampZoom(level)` and call `changed()`. That persists the session and redraws, so `<article>` gets `--zoom: 1.2**s.zoom` (for example 1.44 at +2, ≈0.5787 at −3, ≈2.0736 at +4). No IPC is sent.
2. **What scales:** only `article > #write` and `article > #source` take `zoom: var(--zoom, 1)`. The `<article>` scroll container itself is unscaled, so its scrollbar and box stay put.
3. **Outside the Edit view:** `<article>` exists only in `EditView`. In the Review, Tests, Cost or History view, or with Settings open, the zoom keys and menu still change and persist the level, but nothing visible changes until the Edit view is shown again, where the stored level applies.
4. **Wheel:** Ctrl+wheel (⌘+wheel on macOS) is always swallowed (`preventDefault` and `stopPropagation`), so Chromium never zooms the page. It steps the level only when Settings is closed and the event target is inside `article`. Over the sidebar, title bar, Assistant panel, review margin, dialogs or Settings, it does nothing. The existing 100px accumulator and 250ms reset stay.
5. **Startup:** `start()` clamps `s.zoom` and the first draw applies `--zoom`. Main resets page zoom to 0 on every `did-finish-load`. A level that older builds left in Chromium's per-origin zoom store is therefore cleared, while the session's `zoom` value is kept and applied through CSS.
6. **Column width:** at any level, `#write` stays at least 640 *visual* px wide, or the article width if that is narrower, and at least 75% of the article.
7. **Exports:**
   - Print and Export PDF print the live window (`webContents.print` / `printToPDF`). The `@media print` rule `zoom: 1` makes them come out at 100%.
   - Export HTML serializes a clone of `#write` placed directly in `<body>`. `article > #write` never matches it, and the clone has no `--zoom`, so it renders at 100% too.
8. **Caret and hit testing:** clicks, selection, the task-checkbox hit area (`rich.ts:253`), link clicks and the CodeMirror caret land where the pointer is at every level, in both modes. This holds straight after a level change, with no window resize.
9. **Review margin (#22):** bubbles, dots and the popover stay at 100% but keep lining up with their highlighted marks at every level, in both modes and in the narrow (dot gutter) layout. "Reveal" still centres the mark.

## Edge cases
- Pressing Zoom In at +4 or Zoom Out at −3 leaves the level unchanged. The session still persists.
- A corrupt `zoom` in the session (string, NaN, 9) is clamped by `clampZoom`, which is unchanged.
- Switching between Rendered and Source re-mounts the editor inside the same `<article>`, so the level carries over.
- A narrow window (minimum 680px wide) at +4: the floor `640/2.07 ≈ 309px` is capped by `min(100%, …)`, so the column never overflows the article.
- Ctrl+wheel with Settings open, even when Settings is drawn over the edit area, does nothing and is swallowed.
- The find bar, the "changed on disk" notice and the crumbs above the article stay at 100%.
- Mermaid/SVG fences and images inside `#write` scale with the text, and `max-width: 100%` still holds.

## Tests that prove it
- **`tests/files.test.mjs`:** `zoomScale(0) === 1`, `zoomScale(2) ≈ 1.44`, `zoomScale(4) ≈ 2.0736`, `zoomScale(-3) ≈ 0.5787`, `zoomScale(9) === zoomScale(4)`, and `zoomScale("2") === 1`. The existing `clampZoom` and snapshot tests stay.
- **`tests/renderer.mjs`:**
  - Drop the `zooms` IPC capture (line 54-57), and assert `"zoom"` never appears in `window.log` after zooming.
  - After CmdOrCtrl+= twice: `article` has `--zoom` `1.44` and the computed `zoom` of `#write` is 1.44, while the `header` and sidebar bounding rects are unchanged. CmdOrCtrl+0 brings it back to 1.
  - The session keeps the level (the existing check at line 238-242).
  - Ctrl+wheel over `article` steps the level. Ctrl+wheel over the sidebar and with Settings open leaves it unchanged.
  - At +4 in a wide window, `#write`'s rendered width is ≥ 640px.
  - At +4 and −3, clicking a known word in Rendered mode and in Source mode puts the selection inside that word.
  - With review comments shown at +2, each bubble's top is within a few px of its mark's top. Assistant panel rects are unchanged by zoom.
  - The Export HTML payload sent to IPC `"export"` contains no `--zoom`.
- **`tests/smoke.mjs`:**
  - Both `getZoomLevel()` assertions (line 82-87 and 96-103) become `0`.
  - Add checks that `article`'s `--zoom` reads `1.44` after the reload (with session zoom 2) and `1` after CmdOrCtrl+0.
  - Add a reset check: call `setZoomLevel(2)` from main, reload, and expect `getZoomLevel() === 0`.
- **Run:** `npm test`, `npm run test:renderer`, `npm run test:desktop` and `npm run build` (tsc) all pass.

## Risks
- **Mixed coordinates in the review margin (main risk).** `moved()` (line 1900-1930) subtracts the margin's `getBoundingClientRect()`, taken outside the zoomed subtree, from anchors taken inside it (`coordsAtPos` and `nodeDOM` rects in `rich.ts`). `raw.ts:125-133` also uses `lineBlockAt().top + documentTop` for anchors outside the viewport, which comes from CodeMirror's own height map. Whether Electron 40's Chromium and CodeMirror/ProseMirror report these in the same (visual) scale under CSS `zoom` must be measured, not assumed. If they don't match, convert in `rich.ts`/`raw.ts` so anchors are in viewport px.
- **Editor hit testing under CSS zoom.** ProseMirror's `posAtCoords` and CodeMirror's measurement must agree with pointer coordinates. Markus shipped this, but dr-skilz pins its own versions (CodeMirror view 6.44, Milkdown 7.25). The caret tests at +4/−3 guard this. CodeMirror may also need `requestMeasure()` after a level change.
- **The task-checkbox hit area** (`rich.ts:253`, `left + 20`) is in unscaled px. It might need multiplying by the zoom so it covers the scaled checkbox.
- **Print regressions:** `@media print` already overrides `max-width` and `padding`. Adding `zoom: 1` there must not fight the screen `zoom` through specificity. Use the same `article > #write` selector, or `!important`.
- **Old saved page zoom:** without the `did-finish-load` reset, users upgrading from a build where they zoomed would see the page zoom and CSS zoom stack.
