# Intent for #15: Show, hide, and resize the assistant

Source: the intent comment on ianlee74/dr-skilz#15 (`<!-- sdlc:intent -->`). Nobody has answered its open questions yet. The answers below are **spec defaults** picked by the spec writer, not the owner's answers. The owner can override any of them on the pull request.

## Summary
Make the assistant panel easy to reach and resize, and make it aware of whatever is on screen. There are three parts:

1. Drag the panel's edge to make it wider or narrower.
2. A button in the title bar shows or hides the assistant from any page.
3. The assistant can answer questions about whatever the current page shows, not just the open file.

## Type and rationale
Feature. Today the assistant works as built:
- the panel has a fixed width;
- it can be toggled only from the menu or with Ctrl+Shift+A;
- it only knows about the open file.

Each part of this request is new behaviour.

## Problem
- **Width:** `.assistant` is fixed at `width: 360px` (`src/style.css`). Long replies and code blocks are cramped, and there is no way to widen the panel.
- **Reach:** the header has buttons for Sidebar, Commit, Markdown, Full Screen and Settings, but none for the assistant. The panel only renders inside a workspace (`{s.assistant && <Assistant w={w} />}`), so it is missing on the Welcome and Settings pages. `command()` also ignores "Assistant" while Settings is open.
- **Context:** `contextFor(w, d)` sends only the workspace's file list, the open file's text and the selected text. On the Review, Tests, Tokens & cost and History views, the assistant can't see what the user is looking at. The ask box and quick buttons stay disabled until a file is open (`disabled={!d}`).

## Affected areas
`src/app.tsx`, `src/assistant.ts`, `src/model.ts`, `src/style.css`, `tests/assistant.test.mjs`, `tests/renderer.mjs`, `tests/smoke.mjs`, `README.md`, `docs/design.md`. `desktop/main.ts` keeps its "Assistant" menu item and Ctrl+Shift+A shortcut unchanged.

## Acceptance
- Dragging the assistant's left edge resizes it between a minimum and a maximum width, and the editor reflows. The width is kept across relaunches.
- A title-bar button toggles the assistant, shows whether it is open, and is visible on every page.
- On every page (Edit, Review, Tests, Tokens & cost, History, Welcome and Settings), a question about what's on screen gets an answer grounded in that page's content.
- The menu item and Ctrl+Shift+A still work, now on every page. Existing chat, suggestion cards and replace-file actions are unchanged.

## Open questions and the defaults this spec takes
1. **Available outside a workspace (Welcome, Settings)?** Yes. The panel shows on every page.
   - On Welcome, and on Settings when no workspace is open, it uses one app-wide chat that is kept in memory only, like today's chats. The context there is that page's visible text.
   - On Settings with a workspace open, it keeps that workspace's chat and adds the Settings page text.
   - File actions (Replace, Insert, quick buttons, "Writing for") are hidden or disabled when they don't apply.
2. **How much of each view goes into the context?**
   - On views other than Edit, the visible text of the page goes in, capped at 20,000 characters and marked `[screen truncated]` when cut.
   - The open file's text keeps its existing 60,000-character cap. It is sent on Edit and Review only. Tests, Tokens & cost and History send the file name, not its text.
   - Password fields (API keys) never go in. A select sends only its chosen option.
3. **Width saved per session or globally? Minimum and maximum?** Globally, in session state next to the `assistant` flag. The default is 360px, the minimum is 280px, and the maximum is 60% of the window width.
4. **Drag to fully hidden?** No. Hiding happens only through the toggle (title-bar button, menu, Ctrl+Shift+A). Dragging stops at the minimum width.
