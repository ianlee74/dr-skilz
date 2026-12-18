# Intent for #18: Assistant updates

From the issue's intent comment, rewritten for the assistant panel that #15 rebuilt (decision 0015). Nobody has answered the intent's open questions, so each answer below is a **default the spec chose**, not the owner's. The owner can overrule any of them in the pull request review.

## Summary
Add chat management to the assistant panel. The user can start a new chat, browse earlier chats and reopen one, and archive or delete old ones. Chats are saved to disk, so they survive a restart.

## Type and rationale
Feature. Today the assistant has no idea of separate conversations. Each workspace, plus the app-wide chat used when no workspace is open (`APP_CHAT`), has one in-memory log. That log can't be reset, listed or kept across restarts. Nothing is broken; this is new capability.

## Problem or goal
In `src/app.tsx`, the conversation lives in `chats = new Map<string, ChatEntry[]>()` and the suggestion cards in `cards`. Both are keyed by workspace id, or by `APP_CHAT` when no workspace is open. `ask()` and `suggest()` only add to the log. Nothing clears it, so a long conversation keeps sending every earlier turn to the model (`askModel` sends `history`). Nothing is saved either, so the conversation is lost on restart.

The user should be able to:
1. Start a new, empty chat, which gives the model a fresh context.
2. See a list of earlier chats and reopen one.
3. Archive a chat, which hides it from the main list but keeps it, and delete a chat for good.

This means saving chats to disk, per workspace, the way local edit history is saved under `userData/history`. It reverses decision 0015's "turned down: saving chats to disk", so it needs a new decision record.

## Naming
`Session` already names the persisted app state (`src/model.ts`), and "History" names the file-edit history view. So the code calls a conversation a `ChatSession`, and the UI calls it a **chat**: **New chat** and **Chats**.

## Affected areas
- `src/chats.ts` (new): a pure model for chats (titles, sorting, archive, delete, parsing stored data).
- `src/app.tsx`: the `chats`/`cards` state, `ask`, `suggest`, loading and saving, and the `Assistant` header and chat list.
- `desktop/main.ts`: a new `chats` IPC action, next to `history`.
- `src/style.css`: styles for the header and the list.
- `tests/chats.test.mjs` (new) and `tests/renderer.mjs`.
- `docs/design.md`, `README.md`, and a new decision record, `docs/decisions/0018-assistant-chats.md`.

## Answers to the open questions (defaults)
- **Scope:** per workspace, plus one app-wide set for when no workspace is open. This matches the current keying.
- **Suggestion cards:** they belong to the chat that is open, in memory only. They clear on New chat and when another chat is opened. They aren't saved, because they point at a `docId` and a text that may have changed.
- **Titles:** set automatically from the first message as shown (for example, "Explain this file"). Renaming is not part of this issue.
- **Archive and delete:** by hand only, with no automatic clean-up by age or count.
- **Where the list lives:** a popover from a **Chats** button in the assistant header, not a separate page.

## Acceptance hints
- **New chat** in the assistant header clears the log and the cards. The next question sends no earlier turns.
- **Chats** lists earlier chats, each with its title, when it was last used and how many messages it has. Clicking one reopens it and restores its messages.
- Chats survive an app restart, and the chat that was open is open again.
- **Archive** hides a chat from the default list. **Show archived** lists archived chats, which can be unarchived.
- **Delete** asks for confirmation through `confirm.tsx`, then removes the chat for good.
- Error entries and suggestion cards behave sensibly when switching chats.
