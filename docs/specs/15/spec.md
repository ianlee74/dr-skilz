---
issue: 15
type: Feature
risk: medium
files_touched:
  - src/app.tsx
  - src/assistant.ts
  - src/model.ts
  - src/settings.tsx
  - src/style.css
  - tests/assistant.test.mjs
  - tests/renderer.mjs
  - tests/smoke.mjs
  - README.md
  - docs/design.md
---

# Spec for #15: Show, hide, and resize the assistant

## Goal
The assistant is one click away on every page, can be made wider or narrower by dragging its edge, and answers questions about whatever the current page shows.

## Scope
- A resize handle on the panel's left edge. It works with the mouse and the keyboard, and the width is saved in the session.
- A toggle button in the title bar, in both the normal header and the Settings header.
- The panel renders on every page: a workspace's views, Welcome and Settings.
- Context for each page: the visible page text on views other than Edit, plus the existing file context where it applies.
- The ask box is enabled whenever a model can be asked, even with no file open.
- The "Assistant" command (menu and Ctrl+Shift+A) also works while Settings is open.

## Non-goals
- Dragging the panel closed, or docking it on the other side.
- Saving chats to disk. Chats stay in memory as they do today.
- Changing how Review, Suggest improvements, the new-skill interview or test drafting build their prompts.
- Sending the sidebar's text, the header's text, or images/diagrams as images.
- Changes to `desktop/main.ts`. The menu item and accelerator already exist and send "Assistant".

## Behaviour

### 1. Width
- `Session` gains `assistantWidth: number`, which defaults to `360` in `empty`.
- `src/model.ts` gains `ASSISTANT_MIN = 280`, `ASSISTANT_DEFAULT = 360`, and `clampAssistantWidth(px: unknown, windowWidth: number): number`, modelled on `clampZoom`:
  - a value that isn't a finite number becomes 360;
  - the result is rounded, then clamped to `[280, max(280, floor(windowWidth * 0.6))]`.
- `start()` normalises the loaded value like `s.zoom`. The panel's inline style is `width: clampAssistantWidth(s.assistantWidth, window.innerWidth)` px. A `resize` listener on the window calls `draw()`, so a smaller window shrinks the panel without losing the saved width.
- The handle is a `div.assistant-resize` placed on the panel's left border. It has:
  - `role="separator"`, `aria-orientation="vertical"` and `aria-label="Resize assistant"`;
  - `aria-valuemin`, `aria-valuemax` and `aria-valuenow` set to pixels;
  - `tabIndex={0}`;
  - the `col-resize` cursor.
- **Mouse.** `pointerdown` captures the pointer and records the start x and width. On `pointermove`, width = start width + (start x − x), clamped, then `draw()` runs. During the drag, `document.body` gets the `resizing` class (no text selection, `col-resize` cursor everywhere). `pointerup` and `pointercancel` remove the class and call `changed()` once to persist the width.
- **Keyboard.** ArrowLeft widens by 20px and ArrowRight narrows by 20px; each press calls `changed()`.
- **Double-click** resets the width to 360 and persists it.
- Main content reflows through the existing flex layout (`section` is `flex: 1`). Dragging never hides the panel: it stops at 280px.

### 2. Title-bar toggle
- A new button sits in the normal header just before the Full Screen button, and in the Settings header just after the update button. It shows on every page, with or without a workspace.
- Icon: `PanelRight` from lucide-react, mirroring the Sidebar's `PanelLeft`.
- Attributes:
  - `aria-label="Assistant"`;
  - `aria-pressed={s.assistant}`;
  - `title`: "Hide assistant (Ctrl+Shift+A)" when open, "Show assistant (Ctrl+Shift+A)" when closed, with `Cmd` instead of `Ctrl` on a Mac (`window.drskilz.mac`).
  - The button gets the class `on` while the panel is open.
- Clicking it runs `command("Assistant")`.
- `command()`: while `settings` is open, "Assistant" is allowed through (add it to the list next to "Settings…", "Quit" and "update-ready"). The menu item and shortcut therefore work on the Settings page too.
- In full-screen mode the header already slides in on hover or focus (`.full header:hover`), so the button stays reachable there.

### 3. Panel on every page (layout)
- `App` wraps the page area in a new `div.body` (flex row, `flex: 1`, `min-height: 0`) that holds:
  - `<section hidden={settings}>` (Sidebar + MainView, or Welcome, plus the Switcher);
  - `{settings && <SettingsPage …/>}`;
  - `{s.assistant && <Assistant w={w} />}`, moved out of the section and rendered once for all pages.
- `Assistant` takes `w?: Workspace`. Without a workspace:
  - the "Writing for" select is hidden;
  - the quick buttons are disabled;
  - the chat uses the app-wide log.
- On the Settings page, the "Open settings" button in `.assistant-note` is hidden, because the user is already there.

### 4. Chat keys
- The constant `APP_CHAT = "app"` keys the app-wide chat and card lists.
- The chat key is `w?.id ?? APP_CHAT`. On Settings with a workspace open, the workspace's chat is used.

### 5. Context for each page (`src/assistant.ts`)
`Context` becomes:

```ts
export type Context = {
  kind?: "skill" | "prompt" | "folder";
  name?: string;
  files?: string[];
  rel?: string;        // open file, when there is one
  text?: string;       // open file text, only when it is sent
  selection?: string;
  page?: string;       // "Review" | "Tests" | "Tokens & cost" | "History" | "Welcome" | "Settings"; absent on Edit
  screen?: string;     // visible text of that page
};
```

`contextBlock(c, limit = 60_000, screenLimit = 20_000)`:
- **Workspace block.** When `kind` and `name` are set, it wraps everything in `<${kind} name="${name}">…</${kind}>`, as today. Otherwise it wraps in `<app>…</app>` and starts with the line `No skill or prompt is open.`
- **Files.** `Files:` plus the list, as today, when `files` is non-empty.
- **Open file.** When `rel` is set, it adds `Open file: ${rel}`. When `text !== undefined` (an empty file still emits the empty fence), the fenced text follows, cut at `limit` with `[file truncated]` as today.
- **Selection.** The `Selected text` block, as today.
- **Page.** When `page` is set, it adds `On screen: ${page}`, then `"""`, then the screen text, then `"""`. Screen text over `screenLimit` is cut and followed by `[screen truncated]`.
- An edit-view context (no `page`, `screen`, or optional fields that are undefined) produces **exactly** today's output. The existing test and `renderer.mjs:388` keep passing.

`ROLE` gains one paragraph:

> The context may include the page the person is looking at ("On screen"). Answer questions about that page from its text. If no file is open, don't propose file replacements.

`messagesFor` is unchanged.

### 6. Building the context (`src/app.tsx`)
- `contextFor(w, d)` stays as it is and is used by `suggest()` and `runReview()`, so the Suggest and Review prompts don't change.
- A new `askContext(): Context` is used by `ask()` only. It sets the fields by page:

| Page | `kind/name/files` | `rel` | `text` | `selection` | `page` / `screen` |
|---|---|---|---|---|---|
| Edit (workspace, file open) | yes | yes | yes | editor selection | none |
| Edit (workspace, no file) | yes | — | — | — | none |
| Review | yes | if a file is open | if a file is open | — | `Review` / page text |
| Tests | yes | if a file is open | — | — | `Tests` / page text |
| Tokens & cost | yes | if a file is open | — | — | `Tokens & cost` / page text |
| History | yes | if a file is open | — | — | `History` / page text |
| Settings, workspace open | yes | if a file is open | — | — | `Settings` / page text |
| Settings, no workspace | — | — | — | — | `Settings` / page text |
| Welcome | — | — | — | — | `Welcome` / page text |

- Page names come from `NAV` labels, so they match what the crumb shows.
- **Page text** comes from `screenText()`.
  - **Root.** The attribute `data-screen` goes on the root elements of `ReviewView`, `TestsView`, `CostView`, `HistoryView`, `Placeholder`, `Welcome` and `SettingsPage`'s `<main className="settings">`. The root is picked by state, not by DOM order:
    - when `settings` is true: `document.querySelector("main.settings[data-screen]")`;
    - otherwise: `document.querySelector("section [data-screen]")`.

    `<section hidden={settings}>` still renders its children. A plain `[data-screen]` query would hit the hidden view first, and a hidden element's `innerText` falls back to all its text.
  - **Serialisation.** The text is built by a walk of the root, not by raw `innerText`, because `innerText` lists every `<option>` of a `<select>` and drops form values. The walk does this:
    - text nodes add their text;
    - block elements (`div`, `p`, `li`, `tr`, `h1`–`h3`, `section`, `ul`, `table`) start a new line, and table cells are separated by ` | `;
    - a `<select>` adds `${label}: ${selected option text}`, where the label is `aria-label` or the text of its `<label>`, and only the selected option;
    - an `<input type="password">` adds nothing, ever;
    - a checkbox adds `[x]` or `[ ]`;
    - other `<input>`s and `<textarea>`s add `${label}: ${value}` when the value is non-empty;
    - elements that aren't rendered (`!el.checkVisibility()`, `hidden`, `aria-hidden="true"`) and `svg` and `canvas` are skipped;
    - the result is trimmed, with runs of 3+ newlines collapsed to 2.
  - **What is sent.** API keys typed into provider fields are never sent. The provider's "Saved key …" hint is a `placeholder` attribute, so it is not sent either. Visible non-secret values are sent as the user sees them, for example:
    - the Tests "Run on" models and run count;
    - the Tokens & cost typical input and answer tokens;
    - the Welcome describe box and interview answers;
    - a checkpoint name being typed.

    Settings page text includes provider names, their status badges ("Ready", "Not set up") and test-connection results such as "Signed in and working (model, 1.2s)". It contains no account names or e-mails (checked in `src/settings.tsx`).
- `ask()` changes:
  - it no longer bails on `!d`; it bails only when asking or when the prompt is empty;
  - the chat log key is `w?.id ?? APP_CHAT`;
  - it passes `askContext()` to `askModel` as a new optional fifth argument: `askModel(w, d, prompt, history, ctx?)`.
- `askModel` itself: `w` becomes optional. `target = profileOf(w?.target) ?? model`. `messagesFor(turns, prompt, ctx ?? contextFor(w!, d!))`.

### 7. Panel controls
- **Ask box and Send.** They are enabled whenever a model is available, with or without a file. The Send button keeps `disabled={!question.trim() || asking}`.
- **Quick buttons** ("Suggest improvements", "Explain", "Make it shorter") keep `disabled={!d || asking}`, and `d` is `undefined` when there is no workspace.
- **`Reply` with no workspace.** File fences show Copy only: no "Replace …" button and no Insert. With a workspace, Replace works as today. Insert stays enabled only on Edit with a file open (unchanged).
- **Empty-state text** in `.chat-log` (no messages, no cards):
  - Workspace, Edit: unchanged ("Ask anything about this skill, or select text first to ask about just that part." / "prompt").
  - Workspace, any other view: `Ask anything about what's on this page.`
  - Welcome: `Ask how to get started, or anything about what you see here.`
  - Settings: `Ask about any of these settings.`

## Edge cases
- **Narrow window.** At a window width under about 467px, 60% falls below 280, so the maximum is held at 280. The panel can then crowd the main view; this is accepted.
- **Saved width bigger than the current window allows.** The panel is shown clamped, and the saved value is left alone until the user drags or uses the arrow keys.
- **Corrupt or missing `assistantWidth`** in the session file: it becomes 360.
- **A drag that ends outside the window.** Pointer capture still delivers `pointerup`, and `pointercancel` also ends the drag and persists.
- **Toggling while a reply is pending.** `asking` stays global. Hiding the panel doesn't cancel the request, and the reply appears in the log when the panel is reopened.
- **Moving between Welcome and a workspace mid-chat.** Each has its own log, and the app log isn't merged into a workspace.
- **Settings opened from the assistant note.** The note's button is hidden on Settings, so it can't toggle Settings closed.
- **The Interview on Welcome.** Its questions, the chosen model and the typed answers are in the page text.
- **Settings open over a workspace view.** The hidden view's text is never sent, because the root is picked by state (see §6).
- **Selects.** Only the chosen option is sent, never the whole model list.
- **Edit view with the editor in raw or rich mode.** The file text is used, not the DOM, so hidden or virtualised lines are still included.
- **Very large test results or history lists.** They are cut at 20,000 characters with `[screen truncated]`.
- **`isAsking()` (a confirm dialog open).** `command()` still blocks "Assistant", as it blocks other commands today.

## Tests that prove it
- **`tests/assistant.test.mjs`**
  - Existing test unchanged: the edit-view context still matches `Open file: SKILL.md … Selected text … Shorten it$`.
  - New: `contextBlock({ kind: "skill", name: "inv", files: ["SKILL.md"], rel: "SKILL.md", page: "Tests", screen: "3 of 4 passed" })` contains `Open file: SKILL.md`, `On screen: Tests` and `3 of 4 passed`, and contains no fence with file text.
  - New: `contextBlock({ page: "Welcome", screen: "What do you want an AI to do?" })` starts with `<app>`, contains `No skill or prompt is open.` and ends with `</app>`.
  - New: screen text over the cap is cut and ends with `[screen truncated]` (use a small `screenLimit`).
  - New: `systemPrompt()` mentions "On screen".
- **New unit test in `tests/assistant.test.mjs`** for `clampAssistantWidth`:
  - `(undefined, 1280) → 360`;
  - `(100, 1280) → 280`;
  - `(2000, 1280) → 768`;
  - `(500.4, 1280) → 500`;
  - `(500, 300) → 280`.

  It imports from `../src/model.ts`, as other tests do.
- **`tests/renderer.mjs`**
  - The title-bar button `header [aria-label="Assistant"]` is visible with `aria-pressed="true"`.
    - Clicking it removes the `Assistant` complementary region and sets `aria-pressed="false"`, and `window.session.assistant === false`.
    - Clicking it again brings the panel back.
  - Resize: focus `[aria-label="Resize assistant"]` and press ArrowLeft twice. The panel's bounding box width is 400 and `window.session.assistantWidth === 400`. Double-click the handle and the width is back to 360.
    - Drag with `p.mouse` from the handle 2000px to the left. The width is `Math.floor(1280 * 0.6) = 768`.
  - Context on another view: open the Tests view, ask "How many cases are there?", and `window.lastChat.messages.at(-1).content` matches `/On screen: Tests[\s\S]*How many cases are there\?$/`.
  - Tests view selects: the same message contains `Model 1: Claude` followed by the selected model's name, and does not contain the name of a model that is only in the list (pick one the fixture's suite doesn't use).
  - Settings: open Settings from the Tests view. The panel is still visible and the toggle is still in the header. Type `sk-test-secret` into a provider key field, then ask a question. The last message:
    - matches `/On screen: Settings/`;
    - contains a known Settings string (for example the "AI providers" heading text);
    - does not contain `sk-test-secret`;
    - does not contain the Tests view's lede ("Each case is a sample request").
  - Welcome: right after `window.command("Close Skill")` and `.welcome` (`renderer.mjs:459–460`), before the describe step:
    - the ask box is enabled and the quick buttons are disabled;
    - asking a question sends a message that starts with `<app>` and contains `On screen: Welcome` and `What do you want an AI to do?`.

    The later interview assertion reads `lastChat` after the build call, so it is unaffected.
  - Existing assertions at lines 366–409 keep passing unchanged. The Review prompt still matches line 404.
- **`tests/smoke.mjs`**
  - In the Electron app, the `header [aria-label="Assistant"]` button exists.
  - Pressing `mod+Shift+A` toggles `.assistant` off and on (exercising the real menu accelerator).
  - With Settings open (`mod+,`), `mod+Shift+A` still toggles the panel.
- **Run:**
  - `npm test` (unit);
  - `npm run build`, then `npm run test:renderer` (`tests/renderer.mjs` uses `vite preview` of the build);
  - `npm run test:desktop` (`tests/smoke.mjs`).

## Risks
- **Token cost and privacy.** Page text is now sent to the assistant's provider on every question asked outside Edit, up to 20k characters, and the Settings page text (provider names, which ones are set up, theme names) goes too. Mitigated by:
  - the cap;
  - the page walk never reading password inputs, and sending only the chosen option of each select;
  - only `ask()` sending it: Review, Suggest and the interview are unchanged.
- **Layout regressions.** Moving the panel out of `<section>` into a new `.body` wrapper could disturb the Settings page and the Switcher overlay (which is positioned against `section`). Check both, plus full-screen mode, in both themes.
- **Context-shape regression.** Making `Context` fields optional could change today's edit-view block. The unchanged unit test and the `renderer.mjs:388`/`:404` assertions guard it.
- **The window `resize` listener** causes a `draw()` per resize event. This is cheap at the app's size, but it must be registered once, in `start()`.
- **Pointer-drag flakiness in Playwright.** The keyboard path is the main resize test, with one mouse drag to the clamp.
