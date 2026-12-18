# Plan for #18: Assistant chats

1. **Write the pure chat model.**
   - Create `src/chats.ts`, which imports only types. It holds:
     - `ChatEntry`, moved from `src/app.tsx`, plus `ChatSession`, `ChatStore` and `UNTITLED`;
     - `titleOf`, `openChat`, `addEntry`, `listChats`, `setArchived`, `reopen`, `removeChat`;
     - `toStored`, `parseStore`, `whenText` and `countText`.
   - Add `tests/chats.test.mjs` with the cases listed in `spec.md`.

   *Check:* `npm test` passes.

2. **Add the storage action.** In `desktop/main.ts`, add `chatsDir`, `chatsFile(root)` (the root's hash, or `app.json` for `""`) and `case "chats"`, next to `case "history"`:
   - `checkRoot` only for a non-empty root;
   - a read that catches bad JSON;
   - `null` removes the file;
   - writes are shape-checked and go through `atomic`.

   *Check:* `npx tsc` passes. By reading the handler, confirm that no path from the renderer reaches `path.join`.

3. **Move the state over without changing the UI.** In `src/app.tsx`:
   - import `ChatEntry` from `./chats` and make `chats` a `Map<string, ChatStore>`;
   - add `loadChats`/`chatLoads` (mirroring `loadHistory`) and `saveChats`/`chatSaves` (writes chained per scope);
   - call `loadChats` in `activate`, in `openWorkspace` and, for the app-wide scope, in `start()`;
   - in `ask` and `suggest`, set `asking`, await the load, then `openChat` and `addEntry`, then save after each entry;
   - make `Assistant` read the log from the open chat (`entries`, or `[]` when there is none).

   *Check:* `npx tsc` passes. The existing assistant steps in `npm run test:renderer` pass unchanged once the stub has its `chats` branch (step 6). Add that branch now if needed to run them.

4. **Add New chat and the Chats popover.** In `src/app.tsx` `Assistant`, add:
   - the `SquarePen` "New chat" and `MessagesSquare` "Chats" icon buttons in `.assistant-head`, after "Writing for";
   - module-level state `chatsOpen` and `showArchived`;
   - the `.chats-pop` dialog with rows, the Archive, Unarchive and Delete buttons and the Show archived toggle, with the labels in `design.md`;
   - the `confirm()` dialog for Delete;
   - the disabled states while `asking`;
   - closing the popover on Escape, on an outside click and when the scope changes;
   - clearing `cards` on New chat, on reopening a chat, and when the open chat is archived or deleted.

   *Check:* `npx tsc` passes. In `npm run dev`, against the stub, every action works and the saved file updates.

5. **Style it.** In `src/style.css`, under `.assistant`:
   - make the header select shrinkable (`min-width: 0`, ellipsis) and give the icon buttons a fixed size;
   - position `.chats-pop` absolutely under the header, at the panel's width minus padding, with a max height and its own scroll;
   - style the rows (title ellipsis, muted meta line, `aria-current` highlight), the Archived group heading and the footer toggle.

   *Check:* by eye in the dark and light themes, at 280px and at 60% of the window width. The header doesn't wrap or overflow, and the popover doesn't cover the resize handle.

6. **Add the renderer tests.**
   - In `tests/renderer.mjs`, add the `chats` branch to the `call` stub, backed by `sessionStorage.chats` and keyed by `b || "app"`.
   - Add the chats section after the assistant suggestion and snippet steps, with the steps listed in `spec.md`. The section covers new chat, the list, reopen, reload, archive, delete with the dialog, held-reply disabling, app-wide versus workspace chats, and the fit at 280px. The hold step uses the existing `window.holdChat` hook.

   *Check:* `npm run test:renderer` passes.

7. **Update the docs.**
   - `docs/design.md`: add the chats text from `design.md` to the assistant panel bullet under "Editing with the assistant".
   - `README.md`: add the chats sentence to the assistant line.
   - Create `docs/decisions/0018-assistant-chats.md`. Record:
     - what was built;
     - the defaults chosen for the open questions;
     - that this reverses 0015's "turned down: saving chats to disk";
     - the per-scope files and the `app.json` name;
     - that cards aren't saved;
     - unbounded growth as a known limit.

   *Check:* the docs read correctly, and the labels match the UI.

8. **Final check.** Run `npm test`, `npm run build` and `npm run test:renderer`.
