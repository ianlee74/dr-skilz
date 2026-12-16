---
issue: 22
type: Feature
risk: high
files_touched:
  - src/review.ts
  - src/editor.ts
  - src/rich.ts
  - src/raw.ts
  - src/app.tsx
  - src/style.css
  - tests/review.test.mjs
  - tests/renderer.mjs
  - README.md
  - docs/design.md
---

# Spec for #22: Review comments in the editor

## Goal
Once a review has run, its comments show up in the Edit view itself. Each comment highlights its quoted text and has a bubble lined up beside it in a right-hand margin. From the bubble the user can **Accept** the rewrite, **Reject** the comment or **Discuss** it with the assistant. This works in both Rendered (Milkdown) and Source (CodeMirror) modes.

## Scope
- A small, mode-independent API on the editor `Controller` for review marks, their screen positions, revealing a mark and the scroll offset. Implemented in `src/rich.ts` and `src/raw.ts`.
- Pure helpers in `src/review.ts`: the status of each comment, how a quote is matched, and how bubbles stack. These need no DOM, so `tests/review.test.mjs` can cover them.
- Per-comment state (`open | accepted | rejected`) on each entry of the in-memory `reviews` map.
- A review margin in `EditView`, plus a collapsed gutter for narrow editors.
- On the Review page, the per-comment cards become a compact status list linking to the editor.
- Discuss prefills the assistant panel.
- Styles in `src/style.css`. User docs in `README.md` and `docs/design.md`.

## Non-goals (assumptions, each with its alternative)
- **Assistant suggestion cards (`cards`) stay in the assistant panel.** Alternative: show them inline the same way, which is a follow-up.
- **No threads inside bubbles.** Discuss uses the existing assistant panel and chat log. Alternative: a per-comment thread, which would wait on sessions (#18).
- **No persistence.** Comment states live in the in-memory `reviews` map, are reset by "Review again" and are lost on reload, just like reviews today. Alternative: save them in the session.
- **The full-file `rewrite` stays a diff on the Review page.** Nothing about it shows inline.
- **The review still runs from the Review page.** Nothing changes in `reviewPrompt`/`parseReview` or the model call.
- No changes to the assistant panel's resizing (#15) or to the search bar.

## Behaviour

### Comment status (pure, `src/review.ts`)
`commentStatus(text, comment, state)` returns one of the following:
- `accepted` or `rejected`: the user's choice, which takes precedence.
- `open`: the quote appears exactly once in `text`. This is the rule `applySuggestion` uses, so Accept is sure to work.
- `missing`: the quote isn't in `text`. Labelled **"Already changed"**.
- `repeated`: the quote appears more than once. Labelled **"Appears more than once"**. Today this case is wrongly shown as "Already changed".

The status is worked out again from `d.text` on every draw. Nothing is cached, so it is always current after edits.

### Comment state
`reviews` entries gain `states: ("open" | "accepted" | "rejected")[]`, indexed like `review.comments`. `runReview` fills it with `"open"`, so "Review again" resets it. The mark id for comment `i` is `"c" + i`.

### Controller API (`src/editor.ts`)
```ts
export type Mark = { id: string; quote: string; severity: "high" | "medium" | "low"; active: boolean };
export type Anchor = { id: string; top: number; bottom: number }; // viewport px (client coordinates)
// Controller gains:
marks: (list: Mark[]) => void;   // replaces every review mark; [] clears them
anchors: () => Anchor[];         // marks that are located and currently laid out; unlocated ones are left out
reveal: (id: string) => void;    // scrolls the mark to the centre, without moving focus or the selection
scroll: (top?: number) => number; // reads, or with an argument sets, the scroll offset of the editor's own scroll container
// Options gains:
pick?: (id: string) => void;     // the user clicked a marked range
moved?: () => void;              // scroll, resize, document or layout change: the margin re-measures
```
The app only passes marks for `open` comments.

### Source mode (`src/raw.ts`)
- The document is `d.text` split on `\r?\n`, so it is LF-only. Matching normalises CRLF to LF in the quote as well, then finds the exact substring once (`findOnce`). The offsets map straight onto CodeMirror positions.
- Review marks get their own `StateField`, separate from the search field `marks`, so search and review marks never clear each other. The class is `review-mark <severity>`, plus `active`, and the mark carries `data-mark-id`.
- `anchors()` uses `view.coordsAtPos(from)` / `coordsAtPos(to)`. Ranges outside the viewport CodeMirror has rendered come from `lineBlockAt` + `view.documentTop`, so off-screen bubbles still stack correctly.
- `moved` fires from an `updateListener` (doc, viewport or geometry change) and from a `scroll` listener on `.cm-scroller`.
- `scroll()` reads and sets `view.scrollDOM.scrollTop`.

### Rendered mode (`src/rich.ts`, main risk)
Quotes are markdown source, but ProseMirror holds rendered text, and today's `search` only matches inside one DOM text node. Matching works like this:
1. **Flatten the doc.** Walk the doc into a flat string with a position map. Each textblock contributes its text, with blocks separated by `\n`. Atom nodes (`frontmatter`, `math`, `inlineMath`) contribute their `attrs.value` and map to the whole node.
2. **Normalise both sides** with the same pure `plainText` from `src/review.ts`:
   - Drop emphasis and code markers (`**`, `__`, `*`, `_`, `` ` ``, `~~`).
   - Drop leading `#`, `>`, `-`/`*`/`+` and `1.` line markers.
   - Turn `[text](url)` and `![text](url)` into `text`.
   - Collapse whitespace to one space.

   The normalised haystack keeps an index map back to flat offsets.
3. **Find exactly once** (`findOnce`). If it isn't found once, the mark is unlocated in this mode.
4. **Decorate the match.** For each textblock it touches, add a `Decoration.inline` with the same class and `data-mark-id`. If the match touches an atom node (frontmatter, math), that node gets a `Decoration.node` with class `review-block <severity>`. This means comments on the skill's `description` in frontmatter are shown as a highlighted frontmatter block.
5. **Store decorations in a plugin.** A `$prose` plugin holds the decorations, set through transaction meta and mapped through changes. Rich `search()` and `destroy()` keep using `CSS.highlights` and don't touch these decorations. `search()` deletes only its own `results`/`current` highlights instead of calling `CSS.highlights.clear()`.
6. **Report anchors** with `view.coordsAtPos`, or from the node DOM's `getBoundingClientRect()` for node decorations. `moved` fires from the plugin view's `update`, from a `scroll` listener on the `article` scroll parent and from a `ResizeObserver` on the editor root (images and mermaid render late).
7. **Scroll.** `scroll()` reads and sets the scrollTop of the nearest scrolling ancestor (`article`).

A comment that is `open` (found once in the source) but **unlocated** in Rendered mode is listed in the margin's "Not shown here" group, with the hint **"Switch to Source to see this text."** Accept still works, because it acts on `d.text`.

### Applying marks
- In `Editor`'s `load()`, right after `ctl = instance` and again after `await instance.ready()`, the app calls `ctl.marks(openMarks())`. It does the same whenever `d.text` changes (debounced 300 ms) and when the active comment changes.
- Marks are rebuilt from scratch rather than mapped, so they always agree with `commentStatus`.

### Edit view layout
- `EditView` wraps `article` in `div.review-pane`, a flex row holding `article` and `div.review-margin` (`role="complementary"`, `aria-label="Review comments"`). It deliberately isn't an `aside`, because `aside` is styled globally.
- The margin shows only when the open doc has a review with at least one comment that isn't `accepted`/`rejected`, and the user hasn't hidden it.
- **Wide (pane ≥ 760 px):** the margin is 280 px wide, `overflow: hidden` and `position: relative`. The editor column shrinks, and `#write`'s existing max-width rules handle the text width.
- **Narrow (pane < 760 px, for example with the assistant widened):** the margin collapses to a 28 px gutter of severity dots, each placed at its anchor.
  - A dot is a `button` with `aria-label` "<severity label>: <first 60 characters of comment>".
  - Clicking a dot or a highlight opens that comment's bubble as a popover at the editor's right edge, over the text, never over the assistant panel.
  - Escape or a click outside closes it.

  The pane width comes from a `ResizeObserver`, so the layout reacts to assistant resizing (#15) and window size.
- **Positioning.** On `moved`, the app reads `ctl.anchors()`, takes each anchor's `top` minus the margin's client top as the wanted top, measures bubble heights and runs `stack()`:
  - The active bubble sits at its anchor.
  - Bubbles above it are pushed up, and bubbles below it are pushed down, with an 8 px gap.
  - With no active bubble, bubbles are laid out top-down.

  Bubbles positioned outside the margin's box are clipped, which is what scrolling looks like. Re-layout runs at most once per animation frame.
- **Active comment.** Clicking a highlight (`pick`) or a bubble makes that comment active: its highlight is emphasised and its bubble is raised and outlined. Escape clears the active comment.

### Bubble contents
- A severity label: **Important** (high), **Worth fixing** (medium), **Minor** (low). These labels exist today.
- The comment text, then the rewrite in a `pre` if there is one.
- Buttons:
  - **Accept**: primary, and only shown when `rewrite` is set and the status is `open`.
  - **Reject**.
  - **Discuss**.
- Statuses in the "Not shown here" group:
  - `missing`: "Already changed". Discuss and Reject only.
  - `repeated`: "Appears more than once: edit it by hand". Discuss and Reject only.
  - `open` but unlocated in Rendered mode: "Switch to Source to see this text."

  All of these keep Accept when it applies.

### Margin header
A sticky strip at the top of the margin reads **"Review · N open"**, with a **Hide** button. Below it, when there are any, sits a collapsible **"Not shown here (K)"** group listing the bubbles that can't be anchored.

### Toggle in the crumbs
- When the doc has a review with open comments, the crumbs row in `EditView` gains a button **"Comments (N)"** with `aria-pressed`. It shows or hides the margin and the highlights.
- The choice is in-memory and app-wide (`showComments`, default on), and it resets to on when a review completes.

### Accept
`acceptComment(w, d, i)` does the following:
1. Builds the same `Suggestion` used today and runs `applySuggestion`.
2. On `null`, it does nothing (the status already shows why).
3. Otherwise it records `track(w, d, d.text, next, "accepted review comment", "assistant")` and sets `d.text = next` and `states[i] = "accepted"`.
4. It saves the editor scroll offset (`ctl.scroll()`), bumps `version` (the editor remounts, as `acceptCard` does today), and restores the offset after the remount, right after the first `marks()`. It also calls `persist()` and `changed()`.

The bubble disappears and the next open bubble moves up. History shows the entry as made by the Assistant.

### Reject
Sets `states[i] = "rejected"` and redraws. The text is unchanged. The bubble and its highlight disappear.

### Discuss
1. Sets `s.assistant = true` if the panel is hidden.
2. Sets the panel's `question` to `About this review comment on "<quote, at most 300 characters>": <comment>`, followed by ` Suggested rewrite: "<rewrite>".` when there is one, then a blank line.
3. Focuses the "Ask the assistant" textarea with the caret at the end, and redraws.

It does **not** send. The user adds their question and presses Enter, and `ask()` then sends it with today's Edit context (file text included). Because nothing is sent, it works even while `asking` is true. It doesn't touch `chats`, so it stays compatible with #18.

### Review page
The scorecard, summary, meta, stale warning, "Suggested rewrite" diff and "Use this rewrite" stay as they are. The "Comments" cards change:
- Under the heading **Comments**, there's a primary button **"Show in editor"** (switches to Edit, turns `showComments` on and reveals the first open comment).
- Below it, a compact list `ul.comments` with one `li.card.<severity>` per comment:
  - the severity label;
  - the first line of the comment;
  - the status text: "Open", "Accepted", "Rejected", "Already changed" or "Appears more than once".
- Each row has a **Show in editor** button, enabled when the comment is `open`. It switches to Edit, makes that comment active and calls `ctl.reveal(id)` once the editor is ready, using the same retry loop `showInFile` uses today, which it replaces.
- A rejected row has **Restore**, which sets its state back to `open`.
- There's no **Apply** button on this page any more.

### Other views and modes
- Toggle Markdown remounts the editor, and marks are applied again in the new mode.
- Other views (Tests, Tokens & cost, History) show no margin.
- Prompt and folder workspaces behave the same, because reviews are per doc.

## Edge cases
- **No comments, or all resolved:** no margin and no crumbs toggle.
- **The file changed since the review:** each comment's status is worked out again. An edit inside a quote makes it `missing` ("Already changed"), and the comment moves to "Not shown here".
- **Quote appears more than once:** shown as `repeated`. No highlight and no Accept.
- **Frontmatter, math or mermaid in Rendered mode:** the whole block is highlighted, and Accept edits the source.
- **A quote that spans markdown that renders differently** (tables, HTML, reference links) in Rendered mode: unlocated, with the hint to switch to Source.
- **Adjacent or overlapping quotes:** the highlights may overlap, and both classes apply. `stack()` keeps the bubbles from overlapping.
- **CRLF files and a leading BOM:** in Source mode, matching uses LF text. A BOM before the first line only shifts offsets when the quote is on line 1, so it is stripped from the haystack for matching and the offset is adjusted.
- **Late-loading content** (images, mermaid, KaTeX) moves the text, and the `ResizeObserver` re-lays out the bubbles.
- **Accept while the search bar is open:** search highlights are kept, because they are separate from review marks.
- **Switching docs:** marks belong to each doc's review. The `Editor` remount clears the old ones.
- **Very long comment lists (up to 12):** the stacking pushes bubbles below the last anchor, and they scroll into view as the user scrolls.

## Tests
`tests/review.test.mjs` (pure, no DOM):
- `commentStatus`: open, missing, repeated, accepted and rejected each take precedence correctly. A CRLF text with an LF quote is `open`.
- `plainText` + `findOnce`:
  - A quote with `**bold**`, a `[link](url)` and a leading `## ` is found in flattened rendered text, and the returned range maps back to the right offsets.
  - Whitespace differences are tolerated.
  - Two hits return `repeated`, and none returns `missing`.
- `stack`:
  - Non-overlapping tops stay put, and overlapping ones are pushed down with an 8 px gap.
  - With an active index, the active bubble stays at its anchor and the ones above it move up.

`tests/renderer.mjs` replaces lines 545–547. The mock comment quotes "Return vendor, date and total as JSON.", which is in the file at that point.
- On the Review page, the comment row shows "Open". Clicking "Show in editor" switches to Edit.
- The `.review-mark.high` text is "Return vendor, date and total as JSON.", and `.review-margin` has one bubble reading "Important", containing the comment and buttons Accept, Reject and Discuss.
- The bubble sits beside the highlight: its top is within 40 px of the mark's top, and the margin's right edge is ≤ the assistant panel's left edge.
- Discuss leaves the panel visible, with "Ask the assistant" containing `About this review comment on "Return vendor, date and total as JSON."`, and it hasn't sent anything (`window.lastChat` is unchanged).
- Accept: the doc text contains "one JSON object", the History top entry reads Assistant "accepted review comment", and the margin is gone.
- On the Review page, the row reads "Accepted", and "The file changed since this review." is shown.
- Toggle Markdown, then run "Review again" with a second mock reply holding one comment, and check that `.cm-content .review-mark` exists. Reject removes it and the text is unchanged. On the Review page, the row reads "Rejected", and Restore brings it back.
- The existing "Use this rewrite" step stays at the end, unchanged.
- Narrow layout: widen the assistant to 768 px (60% of 1280) and check that `.review-margin` collapses to the dot gutter. Clicking the dot opens the bubble as a popover.

`npm test` (unit), the renderer test and `tests/smoke.mjs` all still pass. Smoke has no review steps, so it only guards against regressions in editor mounting.

## Risks
- **Rendered-mode anchoring.** Mapping markdown quotes onto ProseMirror text is heuristic. Some quotes won't be located and fall back to "Switch to Source to see this text". This is the biggest risk to how the feature feels.
- **Layout drift.** Bubble positions depend on two different scroll containers (`article` vs `.cm-scroller`), late-rendering content and the assistant's width. A missed `moved` event means misaligned bubbles until the next scroll.
- **Remount on Accept.** The editor is rebuilt on every Accept, so restoring the scroll position could flicker. Undo in the editor doesn't cover the Accept. History does, as it does for `acceptCard` today.
- **Wide change surface.** The change touches both editors, the shared `Controller`, `EditView`/`ReviewView` and a long renderer test, so there's regression risk for search, Toggle Markdown and the assistant panel.
- **Assumptions the owner hasn't confirmed:** both modes, the Review page kept, Discuss prefilling the panel and no persistence. See the non-goals.
