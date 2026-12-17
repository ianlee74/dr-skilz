---
issue: 33
type: Feature
risk: medium
files_touched:
  - src/scores.ts
  - src/app.tsx
  - src/style.css
  - docs/design.md
  - tests/scores.test.mjs
  - tests/renderer.mjs
---

# Spec for #33: Review score history

## Goal
On the Review page, show every earlier review of the open file with its score and the change from the review before. Chart how the overall score and each area's score moved over time on a 1–5 scale. The history is kept across restarts.

## Scope
- A pure module, `src/scores.ts`, that builds history entries, appends them with dedupe and a cap, works out changes, and lays out chart points. Unit-tested with no DOM.
- Storage in localStorage under a new key, `dr-skilz.reviewHistory`, written by `runReview` in `src/app.tsx`.
- A **Score history** section on the Review page (`ReviewView`): one overall chart, a small chart per area and a list of reviews.
- Styles in `src/style.css`, the design doc and tests. A later pipeline step writes the decision record under `docs/decisions/`.

## Non-goals
- No full comments or checklist for past reviews. Entries hold scores only.
- No new dependency. The charts are inline SVG.
- Checkpoints, the History page, `evals/` and Commit/Discard don't change. The score history isn't in any of them, and they don't clear it.
- No reset or separate history per target, reviewer or checklist version. The setup is recorded and shown instead.
- No "Clear history" button, no export, and no history that follows a renamed or moved file. History is keyed by path.
- `dr-skilz.reviews` (the last full review per file) doesn't change format and still works as it does now.

## Behaviour

### Data (`src/scores.ts`)
The module uses erasable TypeScript only: no enums or namespaces, and `import type` from `./review.ts`. That way `node --test` can import it the way `tests/review.test.mjs` imports `src/review.ts`.

```ts
export type HistoryEntry = {
  at: number;                                  // Date.now() when the review finished
  overall: number | null;                      // overall(review), already rounded to 0.1
  scores: Partial<Record<Area, number>>;       // each Score.score (rounded), only the areas the review had
  target: string;                              // target model name, as in SavedReview.target
  model: string;                               // reviewer model name, as in SavedReview.model
  rubric: number;                              // review.rubric
  text: string;                                // hashText(reviewed text), for the dedupe fallback
};
export const HISTORY_CAP = 50;                 // entries kept per file
export const HISTORY_FILES = 40;               // files kept, same as dr-skilz.reviews
export function hashText(text: string): string;            // FNV-1a 32-bit, 8 hex chars
export function entryOf(review: Review, o: { at: number; target: string; model: string; text: string }): HistoryEntry;
export function sameSetup(a: HistoryEntry, b: HistoryEntry): boolean;     // target, model and rubric all equal
export function addEntry(list: HistoryEntry[], e: HistoryEntry, cap = HISTORY_CAP): HistoryEntry[];
export function changeOf(list: HistoryEntry[], i: number): number | null;
export function chart(list: HistoryEntry[], pick: (e: HistoryEntry) => number | null | undefined,
                      box: { width: number; height: number; pad: number }):
  { lines: string[]; dots: { x: number; y: number; i: number; v: number }[]; breaks: { x: number; i: number }[] };
```

- `addEntry` returns a new list, oldest first, with `e` appended and the oldest entries dropped past `cap`. If `e` repeats the last entry (same `text`, `sameSetup`, same `overall` and same `scores`), it returns the input list unchanged (the same array).
- `changeOf(list, i)` gives `list[i].overall − list[i−1].overall`, rounded to 0.1 (and never `-0`). It gives `null` for the first entry, when the setup changed between the two, or when either overall is `null`.
- `chart` spaces entries evenly by index, not by time, because reviews come in bursts. One entry goes in the middle. y maps 5 to the top and 1 to the bottom of the padded box, and values are clamped to 1–5. Each run of entries with the same setup and a value becomes one `lines` item, an SVG `points` string. A setup change or a missing value starts a new run. `breaks` holds the x of each entry whose setup differs from the entry before.

### Storage (`src/app.tsx`)
- `HISTORY_KEY = "dr-skilz.reviewHistory"` holds `Record<string, HistoryEntry[]>`, keyed by `reviewKey(w, d)` (workspace root + `|` + file path), the same key as `dr-skilz.reviews`.
- `scoreHistory()` reads it and falls back to `{}` on missing or bad JSON, like `savedReviews()`. `historyOf(w, d)` returns the file's list, or `[]`.
- `recordReview(w, d, e)` appends with `addEntry` and moves the file to the front, keeping the first `HISTORY_FILES` files, in the same most-recent-first way `saveReview` does. It writes in a `try`, and a quota error is ignored: the review still shows, it just isn't added to the history. It is a separate write from `saveReview`, so neither failing blocks the other.
- `runReview` calls `recordReview` after every successful review, right after `saveReview`. `addEntry`'s repeat check (same text hash, setup and scores as the last entry) is the **only** dedupe rule. A review of unchanged text that sends nothing gives the same text, setup and scores, so it adds no entry. Don't gate on `r.calls`: after you accept offered fixes and nothing else, `review()` can return a changed file's new scores with `calls === 0` (the `afterFixes` path in `src/review.ts`). That review must be recorded, since it's where the score goes up. The entry's `at` is `Date.now()` when the review finishes.
- A failed review (`reviewError`) adds nothing.

### Review page (`ReviewView`)
- A **Score history** section shows whenever `historyOf(w, d)` has at least one entry. It sits after the summary and meta line and before **Comments**. When there's no current review (for example after a `RUBRIC` change, where `reviewOf` returns nothing), it sits under the button row. With no entries, nothing is shown.
- **Overall chart:** an SVG about 100% wide by 140px, with grid lines at 1–5 and labels for 1, 3 and 5. The dates of the first and last entry sit under it. It draws one polyline per same-setup run and a dot per entry, coloured like the scorecard (≥ 4 `good`, ≥ 3 `warn`, otherwise `bad`). Each dot has a `<title>` with its time and score. A dashed vertical line marks each setup change, with a `<title>` naming the new setup.
- **Area charts:** a small chart per area in `AREAS` order (same drawing, about 70px tall, no axis labels), headed by the area name and its latest score. An area gets a chart only if some entry has a score for it. Prompts have no Description score, so they get no Description chart.
- **With exactly one entry**, no charts are drawn. In their place: "One review so far. Review again after changing the file to see the trend."
- **List:** a table, newest first, with columns When, Score, Change, Written for, Reviewed by. Change shows `+0.3` (`good`), `−0.2` (`bad`, with a real minus sign), `0.0` (`muted`), or `—` when `changeOf` is `null`. A setup change gets the title "New setup, not compared". It shows the newest 10 rows. When there are more, a button **Show all N reviews** shows the rest, then reads **Show fewer**.
- Times are shown with `toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })`.
- Exact labels and states are in `design.md`.

## Edge cases
- **No entries:** the section is hidden. The page is as it is today.
- **One entry:** the list has one row with Change `—`, and the "One review so far…" text replaces the charts.
- **Unchanged text, Review again:** no entry, and the list and charts don't change.
- **Accepting fixes, then Review again:** a new entry, even when nothing is sent because the scores come from the lookahead. The design says the score doesn't drop, so the change is `0.0` or positive.
- **Text edited back to an earlier version:** a fresh review that sent requests is a new point, even if the scores repeat. Only an exact repeat of the *last* entry is skipped.
- **Target, reviewer or `RUBRIC` change:** the history is kept. The line breaks with a marker, and the list shows `—` for the change.
- **`RUBRIC` change with no current review:** the history still shows under the button row.
- **`overall` is `null`** (a review with no scores): the entry is kept, the overall chart leaves a gap and the change is `—`.
- **More than 50 reviews of a file:** the oldest are dropped. **More than 40 files:** the least recently reviewed file's history is dropped.
- **Corrupt or missing storage:** treated as empty, and the next review starts a new history.
- **Storage full:** the review still works, and the history just doesn't grow.
- **File renamed or workspace moved:** the history stays under the old key and the new path starts empty. Accepted (non-goal).
- **Two workspaces with the same relative path:** kept apart by the workspace root in the key.

## Tests that prove it

### `tests/scores.test.mjs` (new, `npm test`)
- `entryOf` copies overall, per-area scores, target, model and rubric. A prompt review has no `Description` key.
- `hashText` is stable and differs for different text.
- `addEntry`: appends, oldest first. An exact repeat of the last entry returns the same array. The same scores with different text, or a different setup, are appended. The cap drops the oldest. It doesn't change the input.
- `changeOf`: `null` for the first entry, after a setup change and with a `null` overall. Rounds to 0.1, so 4.7 − 4.4 gives `0.3` and not `0.30000000000000027`, and an equal score gives `0`, not `-0`.
- `chart`: one entry sits in the middle. 5 maps to the top pad and 1 to the bottom. Out-of-range values are clamped. A setup change splits `lines` and adds a `breaks` x. A missing value splits `lines` but adds no break.
- `npm test` stays green (all existing tests pass).

### `tests/renderer.mjs` (review section, about lines 740–910)
- After the first **Review SKILL.md**: `.score-history` shows one row with 4.7 and change `—`, and the "One review so far" text. There's no chart SVG.
- After **Review again** on unchanged text ("nothing was sent"): the row count doesn't change.
- After accepting a fix and reviewing again: one more row, the newest first, with a `+` or `0.0` change. The overall chart (`aria-label` "Overall score over N reviews") has as many dots as there are rows, and there are area charts for all five areas.
- After switching **Written for** and reviewing again: one more row, the newest with change `—`, and the overall chart has a `.setup-break` marker and one more polyline than before.
- The existing flow reviews several times and switches **Written for** to Opus, Haiku and `gpt-6-sol`. So the row checks are relative to the step before, not absolute totals.
- `localStorage["dr-skilz.reviewHistory"]` holds the entries under the workspace's `SKILL.md` key, each with `at`, `target`, `model` and `rubric`. After `p.reload()` (as the history test at about line 469 does), the section still lists them.
- A prompt-file review (if the suite reviews one) has no Description chart.

## Risks
- **localStorage size:** `dr-skilz.reviews` already stores full text and reviews for up to 40 files. The history adds up to about 40 × 50 × ~250 bytes, roughly 0.5 MB. Writes are guarded, and a quota error only stops the history growing. Moving storage to app data is a possible follow-up.
- **The renderer test is long and order-dependent.** New assertions go into the existing review flow, which already reviews again and changes target, so new steps don't break later ones. Assertions that depend on the locale avoid matching date text exactly.
- **Comparing across setups:** scores from a different target, reviewer or checklist don't compare directly. The breaks and `—` changes make that visible instead of hiding it. The owner can still choose to reset or filter by setup instead.
- **Scores only:** a past review's comments can't be reopened. That's the choice made in answer to the open question, and it can be revisited.
- **The Review page gets longer.** The history sits above Comments. If it's too tall, it can go in a `<details>`, an easy change in a follow-up.
