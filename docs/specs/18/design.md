# Design for #18: Assistant chats

All changes are in the assistant panel: two icon buttons in its header, and a popover under the header. The quick buttons, the log and the question box don't move. The panel looks the same on every page (Edit, Review, Welcome, Settings…).

## Screens and states

### Header
```
✦ Assistant   Writing for [Claude Opus 5.5 ▾]   [✎] [💬]
```
- **✎ New chat** (`SquarePen`): an icon-only button with aria-label and title "New chat".
- **💬 Chats** (`MessagesSquare`): an icon-only button with aria-label and title "Chats", plus `aria-haspopup="dialog"` and `aria-expanded`. It looks pressed while the popover is open.
- Without a workspace (Welcome, Settings with nothing open), "Writing for" is hidden as today. The two buttons sit at the right of the header.
- **At 280px**, the "Writing for" select shrinks and its model name ends with "…". The buttons keep their size, and the header stays on one line.
- **New chat disabled:**
  - while a reply is pending, with the title "Wait for the reply first";
  - when the chat is already empty, with the title "This chat is already empty".

### After New chat
The log shows the existing empty text for the page, for example "Ask anything about this skill, or select text first to ask about just that part." Suggestion cards are gone. Anything typed in the question box stays.

### Chats popover, loading
"Loading chats…" shows until the scope's saved chats have been read. New chat and the list actions are disabled.

### Chats popover, default
```
┌ Chats ───────────────────────────────┐
│ ▌Explain this file          [🗄] [🗑]│  ← open chat (highlighted, aria-current)
│  4 messages · 5 min ago              │
│  Suggest improvements to SKILL.md [🗄] [🗑]│
│  2 messages · Yesterday              │
│  How do I write a rubric?   [🗄] [🗑]│
│  6 messages · 14 Dec                 │
│──────────────────────────────────────│
│ [ ] Show archived (2)                │
└──────────────────────────────────────┘
```
- The popover sits inside the panel, directly under the header. It's as wide as the panel minus padding, scrolls when it's taller than about 60% of the panel, and has `role="dialog"` and `aria-label="Chats"`.
- The heading text is **Chats**.
- Each row has:
  - the title on one line, with "…" when it's cut and the full title in the row's `title` attribute;
  - a muted line: `N messages · <when>`. `<when>` is one of "Just now", "5 min ago", "3 h ago", "Yesterday", "14 Dec" or "14 Dec 2025".
- Clicking a row opens that chat and closes the popover.
- **🗄 Archive** (`Archive`): aria-label and title `Archive "<title>"`.
- **🗑 Delete** (`Trash2`): aria-label and title `Delete "<title>"`.
- The footer checkbox reads **Show archived (N)**. It's hidden when nothing is archived.

### Chats popover, show archived
```
│ … active rows …                      │
│ Archived                             │
│  Old experiment             [↩] [🗑]│
│  3 messages · 2 Nov                  │
│──────────────────────────────────────│
│ [x] Show archived (1)                │
```
- **Archived** is a small muted group heading.
- **↩ Unarchive** (`ArchiveRestore`): aria-label and title `Unarchive "<title>"`.
- Clicking an archived row opens it and moves it back to the main list.

### Chats popover, empty
"No chats yet. They're listed here once you ask something."

### While a reply is pending
The popover can still be opened and read. Row clicks, Archive, Unarchive and Delete are disabled, with the title "Wait for the reply first".

### Delete confirmation (the app's existing dialog)
- Title: **Delete "Explain this file"?**
- Detail: "Its messages are removed for good. This can't be undone."
- Buttons: **Cancel** (focused), **Delete chat** (danger).

### Closing the popover
- Escape closes it, and the focus returns to the Chats button.
- A click outside closes it.
- Switching workspace, closing the workspace or opening Settings with no workspace closes it.
- "Show archived" turns off each time it closes.

## User docs

### `docs/design.md`
Add to the assistant panel bullet under "Editing with the assistant":

> Conversations are **chats**, kept per skill or prompt, plus one set for when nothing is open. **New chat** (header) starts an empty one, so earlier turns aren't sent again. **Chats** lists earlier chats, newest first, with their message count and when they were last used. Click one to reopen it. Archive hides a chat (**Show archived** lists them, and opening one unarchives it), and Delete removes it for good after asking. Chats are titled from their first message and saved locally under the app's data folder, so they survive a restart, and the open chat reopens. Suggestion cards aren't saved, and they clear when you change chats. Nothing is archived or deleted automatically.

### `README.md`
Add to the "expert assistant" line:

> Start a new chat at any time, reopen earlier chats, and archive or delete old ones; chats are saved on your computer.

### `docs/decisions/0018-assistant-chats.md`
A new decision record (see `plan.md` step 7).
