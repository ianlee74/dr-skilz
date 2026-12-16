# Design for #15: Show, hide, and resize the assistant

## Title bar
The normal header, left to right:

```
[☰] [⫷ Sidebar] ◆ Dr Skilz  invoice-extractor / SKILL.md   [⇄ prev] [Update] [Commit] [Discard] [Markdown] [⫸ Assistant] [⤢ Full Screen] [⚙ Settings] | [–] [□] [✕]
```

The Settings header:

```
[← Back] | ◆ Dr Skilz  Settings   [Update] [⫸ Assistant] | [–] [□] [✕]
```

The Assistant button:
- Icon: `PanelRight`.
- Accessible name: **Assistant**.
- Tooltip when open: **Hide assistant (Ctrl+Shift+A)**. When closed: **Show assistant (Ctrl+Shift+A)**. On a Mac, `Cmd` replaces `Ctrl`.
- When the panel is open: `aria-pressed="true"` and a tinted accent background (class `on`). When closed: the plain icon button.
- It shows on every page: Welcome, every workspace view, and Settings.

## Assistant panel states

| Page | Header | Quick buttons | Ask box | Empty-state text |
|---|---|---|---|---|
| Edit, file open | ✦ Assistant · Writing for [model] | enabled | enabled | Ask anything about this skill, or select text first to ask about just that part. (or "prompt") |
| Edit, no file | ✦ Assistant · Writing for [model] | disabled | enabled | same as above |
| Review / Tests / Tokens & cost / History | ✦ Assistant · Writing for [model] | enabled if a file is open | enabled | Ask anything about what's on this page. |
| Welcome | ✦ Assistant (no "Writing for") | disabled | enabled | Ask how to get started, or anything about what you see here. |
| Settings, no workspace | ✦ Assistant (no "Writing for") | disabled | enabled | Ask about any of these settings. |
| Settings, workspace open | ✦ Assistant · Writing for [model] | enabled if a file is open | enabled | Ask about any of these settings. |

- **Ask box.** Placeholder: **Ask the assistant…**, unchanged.
- **Provider note.** "The assistant runs on {model}. Add a key for it to start." keeps its **Open settings** button everywhere except on the Settings page, where the button is hidden.
- **Code blocks in replies.**
  - In a workspace, unchanged: **Replace {file}**, **Insert**, **Copy**.
  - On Welcome, or on Settings with no workspace: **Copy** only.

## Resize handle
- A 6px-wide strip over the panel's left border, with the `col-resize` cursor.
- On hover or keyboard focus, it shows a 2px accent line.
- Accessible name: **Resize assistant** (`role="separator"`, vertical, with values in pixels).
- **Mouse.** Drag left to widen and right to narrow, from 280px up to 60% of the window. Double-click resets it to 360px.
- **Keyboard** (when focused): ← widens by 20px, → narrows by 20px.
- While dragging, the cursor stays `col-resize` across the window and no text gets selected.
- The width is remembered after relaunch.

## Changes to the user docs
- **`README.md`**, the "An expert assistant" bullet, becomes:
  > **An expert assistant** that knows each model's preferences. It suggests rewrites with a reason for each, writes snippets you can insert or apply, and answers questions about the open file, the selection, or whatever page you're on (review, tests, costs, history or settings). Show or hide it from the title bar (Ctrl+Shift+A) and drag its edge to make it wider.
- **`docs/design.md`**, the "Editing with the assistant" section, gets one bullet:
  > - The **assistant panel** is available on every page from a title-bar button (and Ctrl+Shift+A). Drag its left edge to resize it (280px to 60% of the window; the width is remembered). It sees what's on the current page.
