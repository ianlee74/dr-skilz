# Design for #22: review comments in the editor

## Screens and states

### Edit view with a review (wide editor pane, ≥ 760 px)
```
┌ sidebar ┬──────────── editor pane ─────────────────────┬ assistant ┐
│         │ SKILL.md  Rendered            [Comments (2)] │           │
│         │┌──────────────────────────────┬─────────────┐│           │
│         ││ # Invoice extractor          │Review·2 open││           │
│         ││                              │      [Hide] ││           │
│         ││ Read the file, then          │┌───────────┐││           │
│         ││ ~~Return vendor, date and~~──┤│Important  │││           │
│         ││ ~~total as JSON.~~           ││Say what   │││           │
│         ││                              ││shape …    │││           │
│         ││                              ││[Accept]   │││           │
│         ││                              ││[Reject]   │││           │
│         ││                              ││[Discuss]  │││           │
│         ││                              │└───────────┘││           │
│         │└──────────────────────────────┴─────────────┘│           │
```
(`~~…~~` in the sketch stands for the severity-coloured underline.)

- **Highlight:** a 2 px underline in the severity colour: Important uses `--bad`, Worth fixing uses `--warn` and Minor uses a dotted `--muted` line. The active comment also gets a light background tint. Comments on frontmatter, math or a diagram outline the whole block instead.
- **Bubble:** reuses the `.card` look, with the left border in the severity colour. The active bubble is outlined and raised, and sits level with its text, while the other bubbles move out of its way.
- **Margin header:** "Review · N open" and a **Hide** button.
- **"Not shown here (K)":** a collapsible group under the header for comments that can't be pointed to. Each one shows one of these status lines:
  - "Already changed"
  - "Appears more than once: edit it by hand"
  - "Switch to Source to see this text." (Rendered mode only)

### Edit view, narrow pane (< 760 px, for example with a wide assistant)
- The margin shrinks to a 28 px gutter of coloured dots, each level with its text.
- Clicking a dot or a highlight opens that bubble as a popover at the editor's right edge.
- Escape or a click outside closes it.

### Crumbs toggle
- **Comments (N)** (`aria-pressed`) shows or hides the margin and the highlights.
- It only appears while the open file has a review with open comments.

### Bubble labels
| Element | Text |
| --- | --- |
| Severity | Important · Worth fixing · Minor |
| Primary action (only when there's a rewrite) | Accept |
| Dismiss | Reject |
| Talk it through | Discuss |
| Margin region label (screen readers) | Review comments |
| Gutter dot label | "<severity>: <start of comment>" |

### Discuss
- Opens the assistant panel if it's hidden.
- Fills "Ask the assistant…" with: `About this review comment on "<quote>": <comment> Suggested rewrite: "<rewrite>".`
- Places the caret at the end. Nothing is sent until the user presses Enter.

### Review page
- The scorecard, summary, stale warning and "Suggested rewrite" diff are unchanged.
- **Comments** now has a primary **Show in editor** button, then one compact row per comment:
  - the severity label;
  - the first line of the comment;
  - the status: Open · Accepted · Rejected · Already changed · Appears more than once;
  - a **Show in editor** button, enabled when the comment is Open;
  - **Restore** on rejected rows.
- The per-comment **Apply** button and the full comment cards are removed.

## User docs
- `README.md`, the "Review for a chosen model" bullet: say that comments appear beside the text in the editor and can be accepted, rejected or discussed with the assistant, and that the scorecard and full rewrite stay on the Review page.
- `docs/design.md`, §Review and screen table row 3: inline comments in a right-hand margin with Accept / Reject / Discuss, and the Review page keeps the scorecard, summary, comment status and rewrite diff.
