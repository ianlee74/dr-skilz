---
issue: 18
type: Feature
risk: medium
files_touched:
  - src/chats.ts
  - src/app.tsx
  - desktop/main.ts
  - src/style.css
  - tests/chats.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - README.md
  - docs/decisions/0018-assistant-chats.md
---

# Spec for #18: Assistant updates

## Goal
Give the assistant panel separate conversations, called **chats** in the UI. The user can start a **New chat**, open the **Chats** list to reopen an earlier one, and archive, unarchive or delete chats. Chats are saved to disk, per workspace plus one app-wide set, so they survive a restart.

Nobody has answered the intent's open questions, so this spec uses defaults (see `intent.md`). The owner can overrule them in review.

## Scope
- A pure module, `src/chats.ts`, for the chat model: types, titles, sorting, archive and delete, parsing stored data and the "when" text. It imports only types, like `src/optimize.ts`, so `node --test` can load it.
- A new IPC action, `chats`, in `desktop/main.ts`. It reads, writes and removes one JSON file per scope under `userData/chats`. `desktop/preload.ts` needs no change, because `call` is generic.
- In `src/app.tsx`:
  - the `chats` state becomes a store of chats per scope;
  - `ask` and `suggest` write into the open chat;
  - loading and saving per scope;
  - the **New chat** and **Chats** controls and the Chats popover in the `Assistant` header;
  - a delete confirmation through `confirm()`.
- Styles in `src/style.css`, scoped under `.assistant`.
- Tests: a new `tests/chats.test.mjs`, a `chats` branch in the `call` stub in `tests/renderer.mjs`, and a renderer section.
- Docs:
  - the assistant bullet in `docs/design.md` ("Editing with the assistant");
  - the assistant line in `README.md`;
  - a new decision record, `docs/decisions/0018-assistant-chats.md`. It reverses 0015's "turned down: saving chats to disk".

## Non-goals
- Renaming chats.
- Automatic archiving or deletion by age or count.
- Searching chats, or exporting them.
- One global list across workspaces. Each workspace has its own chats, and the app-wide chats are separate.
- Saving suggestion cards. They live only in memory, with the open chat.
- Deleting a workspace's chats when it is removed from recent (`forget`). Its chats file stays, as its edit history does, and comes back if the folder is opened again.
- Changing what is sent to the model. History is the open chat's entries, without error entries, as `askModel` does today.
- Syncing between two windows on the same workspace. The last write wins, as with edit history.

## Behaviour

### Model (`src/chats.ts`)
```ts
export type ChatEntry = { role: "user" | "assistant"; content: string; meta?: string; error?: boolean };
export type ChatSession = { id: string; title: string; created: number; updated: number; archived?: boolean; entries: ChatEntry[] };
export type ChatStore = { open: string | null; chats: ChatSession[] };
```
- `ChatEntry` moves here from `src/app.tsx`, unchanged, and `app.tsx` imports it.
- `UNTITLED = "New chat"`.
- `titleOf(text)`: takes the first non-empty line, collapses whitespace and trims it. If it's longer than 60 characters, it's cut at the last space at or before 60 (or at 60 if there's none) and "…" is added. An empty result gives `UNTITLED`.
- `openChat(store, now, id)`: returns the open chat. If `store.open` is null or names no chat, it first creates `{ id, title: UNTITLED, created: now, updated: now, entries: [] }`, puts it first and opens it.
- `addEntry(chat, entry, now)`: pushes the entry and sets `updated = now`. When the title is still `UNTITLED` and the entry is a user entry, the title becomes `titleOf(entry.content)`.
- `listChats(store, archived)`: chats with at least one entry whose `!!archived` equals the argument, newest `updated` first. Ties go to the newer `created`.
- `setArchived(store, id, on)`: sets or clears `archived`. Archiving the open chat sets `open = null`.
- `reopen(store, id)`: sets `open = id` and clears `archived`. Opening an archived chat brings it back to the main list.
- `removeChat(store, id)`: removes the chat. Removing the open chat sets `open = null`.
- `toStored(store)`: returns the store without empty chats, with `open` set to null if it named one. It returns `null` when no chats remain, which means the file is removed.
- `parseStore(raw)`: never throws. Anything that isn't `{ open, chats: [] }` gives an empty store. It drops:
  - chats without a string `id`, finite `created`/`updated` numbers or an `entries` array;
  - entries whose `role` isn't user or assistant, or whose `content` isn't a string;
  - duplicate chat ids, keeping the first.

  A missing title gives `UNTITLED`. An `open` that names no chat becomes `null`.
- `whenText(ts, now)`, in English and with no locale dependence:
  - "Just now" under 1 minute;
  - "N min ago" under 1 hour;
  - "N h ago" under 24 hours, if the same calendar day;
  - "Yesterday";
  - "14 Dec" in the same year;
  - "14 Dec 2025" otherwise.
- `countText(n)`: "1 message" or "N messages".

### Storage (`desktop/main.ts`)
- `chatsDir = path.join(app.getPath("userData"), "chats")`.
- `chatsFile(root)`: for a workspace root, the sha256 of the root (32 hex characters) plus `.json`, as `historyFile` does. For `""` (the app-wide chats), the fixed name `app.json`. The renderer never sends a path, only a root or `""`.
- `case "chats"`, called as `call("chats", root, value?)`:
  - A non-empty `root` goes through `checkRoot(root)`. `""` skips it.
  - Read (`value === undefined`): `null` if there's no file. If the file holds bad JSON or a different `root`, it's also `null` (the parse error is caught). Otherwise its `chats` field. Other read errors (permissions, IO) are thrown, so the renderer can tell them apart from a missing file.
  - Remove (`value === null`): `fs.rmSync(file, { force: true })`.
  - Write: if `value` isn't an object with a `chats` array, it throws "Bad chats data". Otherwise it runs `mkdirSync(chatsDir, { recursive: true })`, then `atomic(file, JSON.stringify({ root, chats: value }))`.

### Renderer state and saving (`src/app.tsx`)
- `chats` becomes `Map<string, ChatStore>`, keyed as today by `w.id` or `APP_CHAT`. The disk key is `w.root` or `""`.
- `loadChats(w?)` mirrors `loadHistory`. There's one load per scope (`chatLoads`). A `null` result (no file, or a corrupt or foreign one) gives an empty store via `parseStore`. A store already in the map is never overwritten by a late load.
  - It's called next to `loadHistory` in `activate` and `openWorkspace`, and for the app-wide scope in `start()`. `start()` already calls `activate` for the restored workspace, or `openWorkspace` for launched files, so the open chat is back after a restart without a question being asked.
  - A **rejected** read (an IO error other than a missing file, which main throws) is not the same as a missing file. The scope gets an empty in-memory store marked `unsaved`, and `fail()` shows "Couldn't read the saved chats. New messages won't be saved until Dr Skilz restarts." `saveChats` skips that scope, so the real file is never overwritten.
- **Before a scope has loaded:** the log shows nothing new. The Chats popover shows "Loading chats…", and New chat and the list actions are disabled. No save runs for that scope until its load settles.
- `ask` and `suggest`:
  - `ask` still reads `askContext()` first, before setting `asking`, before any redraw and before any `await`. Its existing comment explains why: the page is read before the panel redraws with the new message.
  - Then they set `asking = true` and `await loadChats(w)`, then add entries. A question asked while the load is in flight is added after the stored chats, never lost.
  - `const chat = openChat(store, Date.now(), crypto.randomUUID())`. The history sent is `chat.entries` before the new user entry (`suggest` still sends `[]`).
  - The user entry, then the reply or error entry, go through `addEntry(chat, …)`. The reply is added to the captured `chat`, which can't be deleted or switched away from while `asking` (see below).
  - What is saved is what the log shows: the shown prompt ("Explain this file", not the hidden instruction), the reply, its meta line and the error flag. The context block and screen text are never saved.
- `saveChats(key, root)` runs right after every change: an entry added, New chat, a chat reopened, archived, unarchived or deleted. It isn't debounced, so the last reply isn't lost on quit.
  - It writes `toStored(store)`, or removes the file when that is `null`.
  - Writes for one scope are chained on a promise (`chatSaves`), so an older write never lands after a newer one.
  - A failed write is shown through `fail(e)`.
- Error entries are saved and shown on reopen as they are now. `askModel` already leaves them out of the history sent.

### New chat
- An icon button in the header, `SquarePen`, with aria-label and title "New chat".
- Clicking it sets `store.open = null`, deletes `cards` for the scope, saves and redraws. The typed question is kept, so a draft (for example, one filled in by Discuss) can start the new chat. The log shows `emptyText(w)`, and the next question sends no earlier turns.
- It's disabled while `asking`. It's also disabled when nothing would change (no open chat with entries and no cards showing), with the title "This chat is already empty".

### Chats list
- An icon button in the header, `MessagesSquare`, with aria-label and title "Chats". It has `aria-haspopup="dialog"` and `aria-expanded`, and toggles a popover (`.chats-pop`, `role="dialog"`, `aria-label="Chats"`) anchored under the header, inside the panel.
- The popover lists `listChats(store, false)`. Each row has:
  - a main button with the title (one line, ellipsis) and a muted line, `3 messages · 5 min ago`. The open chat's row has `aria-current="true"` and a highlighted background;
  - an **Archive** icon button (`Archive`), with aria-label `Archive "<title>"`;
  - a **Delete** icon button (`Trash2`), with aria-label `Delete "<title>"`.
- With no chats, it shows "No chats yet. They're listed here once you ask something."
- At the bottom, a checkbox **Show archived (N)**, where N counts the archived chats. It's hidden when N is 0. When it's checked, an **Archived** group lists `listChats(store, true)`. Those rows have **Unarchive** (`ArchiveRestore`, aria-label `Unarchive "<title>"`) instead of Archive. Clicking an archived row's main button reopens it, which also unarchives it.
- Clicking a row's main button runs `reopen`, deletes the scope's cards, saves, closes the popover and scrolls the log to the bottom.
- Archive and Unarchive save and keep the popover open. Archiving the open chat leaves the panel on an empty new chat and deletes the cards.
- Delete asks first, through `confirm()`:
  - title: `Delete "<title>"?`
  - detail: "Its messages are removed for good. This can't be undone."
  - buttons: `[{ label: "Cancel" }, { label: "Delete chat", kind: "danger" }]`, with the focus on Cancel.

  On 1, it runs `removeChat`, deletes the cards if the chat was open, and saves. The popover stays open.
- While `asking`, row buttons, Archive, Unarchive and Delete are disabled, with the title "Wait for the reply first". The list can still be opened and read.
- The popover closes on Escape (focus returns to the Chats button), on a click outside it, and when the scope changes (another workspace, closing it, or Settings with no workspace). "Show archived" is reset to off when it closes.

### Restart
- Each scope's file keeps `open`. After a restart, the chat that was open in that scope is open again, with its messages. Cards aren't restored.
- If the open chat was empty, the panel starts empty, because empty chats aren't saved.

### Scope switching
- Each workspace and the app-wide scope keep their own open chat, as the in-memory logs do today. Switching workspace shows that workspace's open chat.
- Going from a workspace to Welcome shows the app-wide chats.

## Edge cases
- **New chat on an empty chat**: the button is disabled, and no empty chat is created or listed.
- **Request in flight**: New chat and every list action are disabled, so the reply always lands in the chat it was asked in, and a deleted chat can't be recreated.
- **Scope switched mid-request**: the reply still lands in the captured chat of the original scope, and that scope is saved. This is today's behaviour, per scope.
- **Deleting the last chat**: the file is removed (`toStored` returns `null`).
- **Corrupt or foreign file**: main returns `null`, so the scope starts empty, and the next save overwrites the file.
- **A file written for another root** (a hash collision or a copied file): the `root` check returns `null`.
- **Same title twice** (for example, two "Explain this file" chats): both are listed, told apart by the time and message count.
- **Very long first message**: the title is cut to 60 characters with "…". The row shows it on one line with an ellipsis, and the full title is in the row's `title` attribute.
- **Workspace removed from recent**: its chats stay on disk and come back when the folder is opened again.
- **Prompt workspaces**: the root is the prompt file's path, so chats follow the file, and moving or renaming it starts a fresh set.
- **Suggest in a new chat**: it creates the chat titled "Suggest improvements to SKILL.md", and its cards show under it as today.

## Tests that prove it
- `tests/chats.test.mjs` (new; the `node --test tests/*.test.mjs` glob picks it up):
  - `titleOf`: a short line; whitespace collapsed; first non-empty line; the cut at 60 on a word boundary with "…"; a 70-character word cut at 60; empty gives "New chat".
  - `openChat` creates once and then returns the same chat; it creates a new one when `open` names a missing chat.
  - `addEntry` sets the title from the first user entry only, and updates `updated`.
  - `listChats`: empty chats hidden; archived split; sorted by `updated` with the `created` tie-break.
  - `setArchived`, `reopen` and `removeChat`, including their effect on `open`.
  - `toStored` drops empty chats, clears an `open` that names an empty chat, and returns `null` when none remain.
  - `parseStore`: `null`, a string, a missing `chats`, bad entries, bad roles, duplicate ids, a missing title and an unknown `open`. It never throws.
  - `whenText` at each boundary, with timestamps built by local `new Date(y, m, d, h, min)` so the "same calendar day" and "Yesterday" cases pass in any time zone; and `countText`.
- `tests/renderer.mjs`:
  - The `call` stub gains a `chats` branch backed by `sessionStorage.chats`, keyed by `b || "app"`, like the `history` branch.
  - A new section after the existing assistant steps (suggestions and snippets), using the stub model:
    - **New chat** clears the log and cards and shows the empty text. The next question's request (`window.lastChat`) holds a single user message.
    - **Chats** lists two rows, newest first, with titles and "N messages". The open one has `aria-current`.
    - Reopening the older chat restores its messages and shows no cards.
    - After `p.reload()`, the same chat is open and both rows are listed. The reload drops in-memory state (reviews, cards, the Run page's results). So this step goes where no later step depends on that state, or the section reopens the workspace, file and page it started on before handing over. The builder checks which later steps read in-memory state and picks one of the two.
    - Archive hides a row. **Show archived (1)** shows it under Archived. Unarchive brings it back.
    - Delete shows the dialog with the title and detail above. Cancel keeps the chat. **Delete chat** removes it from the list and from `sessionStorage.chats`.
    - With `window.holdChat` holding a reply, New chat and the row actions are disabled. After release, the reply is in the chat it was asked in.
    - On Welcome (no workspace), the Chats list holds only app-wide chats, and a question asked there doesn't appear in the workspace's list.
    - At the 280px minimum width, the header's New chat and Chats buttons are inside the panel's box and nothing overflows.
- `npm test`, the type check and build (`npm run build`) and `npm run test:renderer` all pass.

## Risks
- **Writing to disk on every message**: each write is atomic and small, and writes are chained per scope. A failed write shows an error but doesn't lose the in-memory chat.
- **Unbounded growth**: with manual-only clean-up, a scope's file grows with use and is read whole when the scope loads. This is acceptable at the expected sizes (text only). The decision record notes it, and a cap is a possible follow-up.
- **Privacy**: conversations, including quoted file text in replies, now persist under `userData/chats` in plain JSON, as edit history already does. Screen text and context aren't saved. The README and design doc say chats are saved locally.
- **Refactoring `ask`/`suggest`**: the existing renderer assistant steps (suggestions, snippets, page context) must pass unchanged.
- **Header crowding at 280px**: two icon buttons are added beside "Writing for". The select shrinks with an ellipsis, and a renderer step checks the fit.
- **Load race**: a question asked before a scope's chats load must not be overwritten. `ask` and `suggest` await the load first, and `loadChats` never replaces a store already in the map.
