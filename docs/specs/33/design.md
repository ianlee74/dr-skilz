# Design for #33: Review score history

The only screen that changes is the Review page (`ReviewView`). It gets one new section, **Score history**.

## Placement
```
Review
[lede]
Written for [select]   [Review again]
(error / stale warning)
┌ scorecard ┐
summary
meta line
── Score history ─────────────────────────  ← new
  overall chart
  area charts (small multiples)
  list of reviews
── Comments ──────────────────────────────
▸ The checklist
```
When there's no current review but the file has history (for example after a checklist update), the section goes straight under the button row.

## States

### No history
The section isn't rendered, so the page looks as it does today.

### One review
```
Score history
One review so far. Review again after changing the file to see the trend.
When                 Score  Change  Written for       Reviewed by
17 Dec 2026, 14:05   4.7    —       Claude Haiku 5.5  Claude Opus 5.5
```

### Two or more reviews
```
Score history
5 ┤            ●───●        ┆ ●
3 ┤   ●───●                 ┆
1 ┤
  17 Dec 2026, 14:05              17 Dec 2026, 16:40

Clarity 4.3        Consistency 5.0     Token efficiency 4.6
[mini line]        [mini line]         [mini line]
Description 5.0    Fit for target 4.0
[mini line]        [mini line]

When                 Score  Change  Written for       Reviewed by
17 Dec 2026, 16:40   4.9    —       Claude Opus 5.5   Claude Opus 5.5
17 Dec 2026, 15:10   4.9    +0.2    Claude Haiku 5.5  Claude Opus 5.5
…
[Show all 14 reviews]
```
- The overall chart is an `<svg class="history-chart" role="img" aria-label="Overall score over N reviews">`. Its grid lines are at 1–5, labelled 1, 3 and 5. The first and last entry's date and time sit under it.
- Dots are coloured `good` (≥ 4), `warn` (≥ 3) or `bad` (< 3), like the scorecard. Each has a `<title>` such as `17 Dec 2026, 15:10 · 4.9`.
- A setup change is a dashed vertical line, `<line class="setup-break">`, and the polyline breaks there. Its `<title>` reads: `New setup: written for Claude Opus 5.5, reviewed by Claude Opus 5.5, checklist 9`.
- Area charts sit in `.history-areas`, one `<figure>` per area. Each has a `<figcaption>` with the area name and latest score, like `Clarity 4.3`, and an `<svg role="img" aria-label="Clarity score over N reviews">`. They have no axis labels, the same 1–5 scale and the same breaks. There's no Description chart for prompts.
- The list is a `<table class="history-list">` with headers **When**, **Score**, **Change**, **Written for** and **Reviewed by**, newest first.
  - The Change cell shows `+0.2` (class `good`), `−0.3` (class `bad`, with a real minus sign), `0.0` (class `muted`), or `—`. On a setup change, `—` has the title `New setup, not compared`. The first entry's `—` has no title.
  - The table shows 10 rows. With more, a button reads **Show all N reviews**. Once expanded, it reads **Show fewer**.

### Reviewing
While **Reviewing…** runs, the section keeps showing the existing history. The new entry appears when the review finishes.

### Unchanged text, Review again
The meta line says "no changes since the last review, so nothing was sent". The history doesn't change.

## Labels (exact)
- Section heading: `Score history`
- One-entry text: `One review so far. Review again after changing the file to see the trend.`
- Table headers: `When`, `Score`, `Change`, `Written for`, `Reviewed by`
- Buttons: `Show all N reviews`, `Show fewer`
- Overall chart label: `Overall score over N reviews`
- Area chart label: `<Area> score over N reviews`
- Break title: `New setup: written for <target>, reviewed by <model>, checklist <rubric>`
- No-comparison title: `New setup, not compared`

## Styles
New rules go under `.review .score-history` in `src/style.css`. Lines use the theme accent, and the grid and break use the muted border colour. Area charts sit in a responsive grid (`minmax(160px, 1fr)`), and the table uses the page's small text size. The new rules don't touch `.scorecard` or the #27 rule `.review p.warn, .review p.bad`.

## User docs
`docs/design.md`, Review section:
- The "Verdicts carry over" bullet's last sentence changes from "The last review of each file is kept across restarts (in local storage)." to say the last full review of each file is kept across restarts, and beside it a score history: up to 50 reviews per file, scores only, in local storage.
- A new bullet after "The **Review page** keeps…" describes **Score history**:
  - an overall chart and per-area charts on a 1–5 scale
  - a list with time, score, change, target and reviewer
  - a break wherever the target, reviewer or checklist changed
  - reviews of unchanged text that send nothing aren't added
  - Commit and Discard don't touch it.
