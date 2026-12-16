# 0015: Show, hide and resize the assistant

Issue #15. The assistant panel had a fixed 360px width, was reachable only from the menu or Ctrl+Shift+A, appeared only inside a workspace and saw only the open file.

## What was built
- **Resize:** a `role="separator"` handle on the panel's left edge (mouse drag, ←/→ by 20px, double-click resets to 360). Width runs from 280px to 60% of the window via `clampAssistantWidth`, and is saved globally in the session as `assistantWidth`.
- **Title-bar toggle:** a `PanelRight` "Assistant" button with `aria-pressed` in both the normal and Settings headers. "Assistant" (menu and shortcut) now also works on Settings.
- **Every page:** `Assistant` renders once inside a new `div.body`, outside `section`, so it shows on Welcome and Settings too. Without a workspace it uses one in-memory app-wide chat (`APP_CHAT`), hides "Writing for", disables quick buttons and offers Copy only on code blocks.
- **Page context:** `ask()` uses a new `askContext()`. Pages other than Edit add `On screen: <page>` with the page's text, capped at 20,000 characters (`[screen truncated]`). Without a workspace the block is wrapped in `<app>`.

## Decisions and why
- **Defaults for open questions:** nobody answered them, so the spec's defaults stand: panel on every page, width saved globally, no drag-to-hide (hiding goes through the toggle only).
- **Page text by DOM walk, not `innerText`:** `innerText` lists every `<option>` and drops form values. The walk sends only the chosen option and skips password inputs, so API keys never leave the machine. The root is picked by state (`main.settings` vs `section [data-screen]`) because the hidden section still renders and would otherwise be read.
- **Edit context unchanged byte for byte; Suggest, Review and the interview keep `contextFor`:** this limits the change to free-form questions and keeps existing prompts and tests stable.
- **File text only on Edit and Review**, plus Explain and Make it shorter anywhere (a departure from the spec, which sent only the file name there and left those buttons nothing to work on).
- **Saved width not clamped on load:** only a missing or corrupt value resets to 360. Clamping happens at render, so a smaller window shrinks the panel without losing the saved width.
- **Turned down:** per-workspace widths, dragging the panel closed, docking it on the left, saving chats to disk, and sending the sidebar, header or images.
- **Not checked by hand:** the themes, the switcher overlay, full screen and a real relaunch. Automated tests cover the toggle, resizing and page context.
