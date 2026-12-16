# Plan for #15

Build the steps in order. Each step should leave `npm test` green.

1. **Width model.** Changes `src/model.ts`.
   - Add `assistantWidth: number` to `Session`, with `assistantWidth: 360` in `empty`.
   - Add `ASSISTANT_MIN`, `ASSISTANT_DEFAULT` and `clampAssistantWidth(px, windowWidth)`.

   Check: add the `clampAssistantWidth` cases to `tests/assistant.test.mjs` and run `npm test`.

2. **Context block.** Changes `src/assistant.ts`.
   - Make the `Context` fields optional and add `page` and `screen`.
   - Extend `contextBlock(c, limit, screenLimit = 20_000)` with the `<app>` wrapper, `On screen:` block and `[screen truncated]`.
   - Add the "On screen" paragraph to `ROLE`.

   Check: the existing `messagesFor` test passes unchanged. Add the new `contextBlock`/`systemPrompt` tests from the spec to `tests/assistant.test.mjs` and run `npm test`.

3. **Ask from any page.** Changes `src/app.tsx`.
   - Add `APP_CHAT`, `screenText()` and `askContext()`.
   - Make `w` optional in `askModel` and give it the optional `ctx` argument. Have `ask()` use `askContext()`, key the chat by `w?.id ?? APP_CHAT`, and drop the `!d` guard.
   - Add `data-screen` to the roots of `ReviewView`, `TestsView`, `CostView`, `HistoryView`, `Placeholder` and `Welcome`.
   - Leave `suggest()` and `runReview()` on `contextFor(w, d)`.

   - `screenText()` picks its root by state: Settings `main` when `settings` is true, otherwise `section [data-screen]`. It serialises the page by walking the root: selected option only, non-password values, password inputs skipped.

   Check: `npm run build` passes (it runs `tsc`). In the renderer test, the existing assistant and Review assertions (lines 366–409) still pass.

4. **Panel on every page.** Changes `src/app.tsx`, `src/settings.tsx` and `src/style.css`.
   - In `App`, wrap `section`, `SettingsPage` and `Assistant` in `div.body`, and render `Assistant` once, outside `section`.
   - Make `Assistant` take `w?: Workspace`:
     - hide "Writing for" without a workspace;
     - hide the note's "Open settings" button on Settings;
     - enable the ask box with or without a file (`disabled` no longer depends on `d`);
     - make `Reply` show Copy only without a workspace;
     - use the per-page empty-state text.
   - In `src/settings.tsx`, add `data-screen` to `<main className="settings">`.
   - In `src/style.css`, add `.body { display: flex; flex: 1; min-height: 0; }`.

   Check by hand in `npm start`:
   - Welcome, Settings (with and without a workspace) and every workspace view show the panel;
   - the Switcher overlay and full screen still look right in Midnight and Paper.

5. **Title-bar toggle.** Changes `src/app.tsx` and `src/style.css`.
   - Add a `PanelRight` button with `aria-label="Assistant"`, `aria-pressed`, a Show/Hide title with the shortcut, and the `on` class, in both header branches.
   - Allow "Assistant" in `command()` while `settings` is open.
   - Style `header button.on` (the accent background tint used elsewhere for a selected state).

   Check: in `npm start`, the button toggles on every page, and Ctrl+Shift+A works on Settings.

6. **Resize handle.** Changes `src/app.tsx` and `src/style.css`.
   - Add `div.assistant-resize` (separator role, aria values, `tabIndex`). Add pointer drag with capture and `body.resizing`, ArrowLeft/ArrowRight ±20, and double-click to reset. Persist through `changed()` at the end of a drag and on each key press.
   - Set the inline `width` from `clampAssistantWidth`.
   - In `start()`, normalise `s.assistantWidth` and add one window `resize` listener that calls `draw()`.
   - Remove `width: 360px` from `.assistant` and give it `position: relative`.
   - Style the 6px handle: absolutely positioned at `left: -3px`, full height, with an accent line on hover or focus.

   Check: in `npm start`, drag between 280 and 60% of the window. Relaunch and the width is kept. Shrink the window and the panel shrinks with it.

7. **Renderer tests.** Changes `tests/renderer.mjs`. Add the toggle, resize (keyboard, double-click, one mouse drag to the clamp), Tests-view context, Settings context (typed key not sent), and Welcome assertions from the spec.

   Check: `npm run build && npm run test:renderer`.

8. **Smoke test.** Changes `tests/smoke.mjs`. Add the title-bar button, `mod+Shift+A` toggling `.assistant`, and the same shortcut with Settings open.

   Check: `npm run test:desktop`.

9. **User docs.** Changes `README.md` and `docs/design.md`, using the wording in `design.md` of this spec.

   Check: read both files through.
