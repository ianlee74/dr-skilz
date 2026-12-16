---
issue: 20
type: Feature
risk: low
files_touched:
  - src/settings.tsx
  - src/profiles.ts
  - src/style.css
  - tests/renderer.mjs
  - tests/catalog.test.mjs
  - README.md
---

# Spec for #20: Reformat the models data

## Goal
Make the **Models** list in Settings → AI providers easy to scan. Today each model is a name over one long muted line (`$4 in · $20 out per million tokens · from Anthropic's pricing page, 2026-12-16 · profile updated 2026-11-03`). Nothing lines up, and unprofiled models blend in with profiled ones. Each provider group becomes a table-like grid with aligned columns (Model, In, Out, Details). Unprofiled models are visually separated and de-emphasised.

## Scope
- New row layout in `ModelsSection` (`src/settings.tsx`). Each row has a name cell, two right-aligned price cells and a details cell. The details cell holds the price source and the profile date as two short lines of secondary text.
- One column-header row per provider group: Model, In, Out, Details.
- One sentence added to the section's intro paragraph to say what the price columns mean (US dollars per million tokens).
- A small pure helper `priceCells()` in `src/profiles.ts` that splits a price into cells.
- CSS for the grid, header, row dividers, the unprofiled divider and a narrow-window fallback, using theme variables only (`src/style.css`).
- Updated renderer assertions, a unit test for `priceCells()`, and one wording tweak in `README.md`.

## Non-goals
- No new data columns (context window, max output, effort, tokenizer).
- No collapsing, hiding or moving of unprofiled models into another section or list.
- No change to the data, `grouped()`, the order of rows, `desktop/catalog.ts` or the Assistant model dropdown.
- No change to `priceLabel()` or `priceSourceLabel()` text. Both stay exported, and `tests/catalog.test.mjs` keeps asserting their current strings. Making the "Anthropic's pricing page" label provider-aware is left for when OpenAI vendor pricing exists. Today only Claude rows can have `priceFrom: "vendor" | "earlier" | "built-in"`. I checked this in `desktop/catalog.ts:158-186`: `vendor` needs `claude && page`, the `earlier` cache only stores `vendor`/`earlier` prices, and the built-in copy is looked up only when `claude`.
- No `<table>` element. The list stays a `<ul>` so its role and accessible name ("<Group> models") stay the same.

## Behaviour

### Helper (`src/profiles.ts`)
```ts
export type PriceCells = { input: string; output: string } | { note: "Free" | "Not verified" };
export function priceCells(p: Pick<Profile, "pricing">): PriceCells
```
- `input === 0 && output === 0` → `{ note: "Free" }` (local models).
- `input == null || output == null` → `{ note: "Not verified" }`.
- Otherwise → `{ input: perM(input), output: perM(output) }`, using the existing `perM` formatter (e.g. `$4`, `$0.25`, `$0.0040`).

### Group markup (`ModelsSection`)
For each group from `grouped(rows)` (unchanged):
```
<div className="model-group-block">
  <h4 className="model-group">Claude</h4>
  <div className="model-row model-head" aria-hidden="true">
    <span>Model</span><span>In</span><span>Out</span><span>Details</span>
  </div>
  <ul className="profile-list models" aria-label="Claude models">
    <li className="model-row [unprofiled]">
      <span className="model-name">{unprofiled ? r.id : r.name}{unprofiled && <span className="badge muted">no profile</span>}</span>
      — priced:   <span className="model-price">$4<span className="sr-only"> in</span></span>
                  <span className="model-price">$20<span className="sr-only"> out</span></span>
      — note:     <span className="model-price note">Free | Not verified</span>   (spans both price columns)
      <span className="model-details muted">
        {source && <span>{source}</span>}                         // priceSourceLabel(r), unchanged text
        {free && <span>Runs on this computer</span>}                // always for free rows, as today
        {!unprofiled && r.updated && <span>Profile updated {r.updated}</span>}
      </span>
    </li>
  </ul>
</div>
```
- The header row is `aria-hidden` because it is decoration. Screen readers get the meaning from the `sr-only` " in" / " out" suffixes and the intro sentence.
- The details cell is always rendered, even when empty, so the grid columns stay fixed.
- Intro paragraph gets one more sentence at its end: "Prices are in US dollars per million tokens of input (In) and output (Out)."
- Everything else in the section stays as it is: heading, intro, "Set up a provider above…" note, checking/status lines, the button and its result text.

### Layout (`src/style.css`)
- `.model-row`: `display: grid; grid-template-columns: minmax(0, 1.3fr) 4.5rem 4.5rem minmax(0, 1.6fr); column-gap: 12px; align-items: baseline; padding: 5px 8px;`. Every row and the header use the same template in a same-width container, so the columns line up across rows and across groups. `.profile-list.models li.model-row` must override the existing `display: flex` / `flex-direction: column` rules for `.profile-list li` and `.profile-list.models li`. Those rules are replaced, not stacked.
- `.model-head`: 11px, uppercase, `letter-spacing: 0.04em`, `color: var(--muted)`, `border-bottom: 1px solid var(--line)`. The In and Out headers are right-aligned.
- `.model-price`: right-aligned, `font-variant-numeric: tabular-nums`, `color: var(--ink)`. `.model-price.note`: `grid-column: span 2`, 12px, `color: var(--muted)`.
- `.model-details`: 12px, `display: flex; flex-direction: column; gap: 1px; min-width: 0; overflow-wrap: anywhere`.
- Row dividers: `.profile-list.models li + li { border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }`.
- Unprofiled separation: `.profile-list.models li:not(.unprofiled) + li.unprofiled { border-top: 1px solid var(--line); margin-top: 6px; }`. `li.unprofiled .model-name { color: var(--muted); }`. The badge is unchanged.
- `.sr-only`: the standard visually-hidden rule (position absolute, 1px clip). Add it only if no such class exists. None does today.
- Narrow windows (`@media (max-width: 760px)`): the template becomes `minmax(0, 1fr) 4.5rem 4.5rem`, `.model-details` takes `grid-column: 1 / -1` (second line of the row), and the header's Details label is hidden.
- `.model-group` margin is unchanged. The old `.profile-list.models li > span` and `.profile-list.models small` rules are removed, because no `<small>` is left.
- Colours come only from `--ink`, `--muted` and `--line` (and `color-mix` of them). No hex values. This covers Sage, Paper, Graphite, Midnight (`:root`), Espresso and the imported/zip themes, which map onto the same variables.

### User docs
`README.md` line 22: change `show "price not verified"` to `show "Not verified" in the price columns`. No other doc mentions the row text. `docs/decisions/0013` is a historical record and is left as it is.

## Edge cases
- **Unprofiled rows** show the raw id, a muted name and the "no profile" badge, with price "Not verified" (or a price if one is ever attached) and an empty details cell. A heavier divider comes before the first unprofiled row of a group. If a group has only unprofiled rows, no divider appears, because the selector needs a profiled row before it.
- **Profiled model without a verified price** (e.g. GPT-6 Sol): "Not verified" spanning In/Out. Details show only "Profile updated <date>".
- **Ollama / free models**: "Free" spanning In/Out. Details show "Runs on this computer", plus "Profile updated <date>" if profiled.
- **Long names or ids**: the name cell is `minmax(0, …)` with `overflow-wrap: anywhere`, so it wraps instead of pushing the price columns.
- **Long source text** ("from Dr Skilz's copy of Anthropic's prices, 2026-12-16"): wraps inside the details cell.
- **Small prices** (`$0.0040`): fit in 4.5rem at 13px with tabular numbers. Check this when building.
- **No rows / no provider**: no groups render, as now, and the "Set up a provider above…" note shows.
- **Forced colours (Windows high contrast)**: borders and text fall back to system colours. The `color-mix` dividers become solid lines. That is acceptable.

## Tests that prove it
`tests/renderer.mjs` (around lines 373–389). Replace the two exact-text regexes and add:
1. Text order and content: the region's `innerText` matches
   - `/Claude Opus 5\.5\s+\$4\s*in\s+\$20\s*out\s+from Anthropic's pricing page, 2026-12-16\s+Profile updated 2026-11-03/`
   - `/Claude Haiku 5\.5\s+\$0\.10\s*in\s+\$0\.50\s*out\s+from the profile\s+Profile updated 2026-11-03/`
   - `/OpenAI[\s\S]*GPT-6 Sol\s+Not verified\s+Profile updated 2026-12-16[\s\S]*gpt-7\s*no profile\s+Not verified/i`

   The `/i` is needed because `innerText` returns the uppercase-transformed group heading (`OPENAI`). This proves the order is unchanged: profiled first, then unprofiled.
2. Accessible names unchanged: `getByRole("region", { name: "Models" })` and `getByRole("list", { name: "OpenAI models" })` still resolve, and `getByText("no profile")` is still found in the OpenAI list.
3. Alignment, using the fixture: Claude Opus 5.5 and Claude Haiku 5.5 are priced, and both OpenAI rows are unpriced.
   - The right edges of the *last* `.model-price` in every row (Opus, Haiku, GPT-6 Sol, gpt-7), and of the Claude and OpenAI headers' "Out" cells, are equal (±1px). This covers both priced cells and spanning note cells, across groups.
   - The right edges of the *first* `.model-price` in the two priced Claude rows and of the Claude header's "In" cell are equal (±1px).
   - The left edges of the `.model-details` cells of Opus, Haiku and GPT-6 Sol are equal (±1px).
4. Unprofiled marking: the `li` holding `gpt-7` has class `unprofiled`. Its computed `margin-top` is `6px`, while the GPT-6 Sol `li` has `0px`. This proves the divider rule specific to unprofiled rows, not just the generic row divider.
5. Themes: for each of `Sage`, `Paper`, `Graphite`, `Midnight`, `Espresso`, set `document.documentElement.dataset.theme`, then assert that the computed `color` of a `.model-details` cell equals the computed `color` of a probe element styled `color: var(--muted)`, and that a priced `.model-price` equals a probe styled `color: var(--ink)`. Use probes because `getPropertyValue('--muted')` returns the raw hex, while `color` resolves to `rgb()`. This proves the colours come from theme variables. Restore the original theme afterwards.
6. The existing dropdown checks (optgroups, `gpt-7 (no profile)` selectable) and the "Check for new models and profiles" button and status text assertion stay as they are and pass.

`tests/catalog.test.mjs`: new test `priceCells` covering a priced profile (`{ input: "$3", output: "$15" }`), a fractional price (`$0.25`), unverified (`{ note: "Not verified" }`) and free (`{ note: "Free" }`). The existing `priceLabel` / `priceSourceLabel` assertions stay unchanged and pass.

Commands: `npm test`, `npm run build && npm run test:renderer`, and `npx tsc --noEmit` (or the `tsc` step of the build).

Manual check: open Settings → AI providers in each of the five themes at full width and at a narrow width (~700px). Columns line up, the unprofiled divider is visible, and text contrast is readable.

## Risks
- **CSS specificity collision** with the generic `.profile-list li` flex rule, which other profile lists use. Scope every new rule to `.profile-list.models` / `.model-row` so the other lists don't change. Low risk.
- **Renderer test brittleness**: `innerText` of grid cells depends on Chromium's block-ification of grid items. The regexes use `\s*` / `\s+` between cells to tolerate newline-versus-space differences.
- **Narrow widths**: the fixed 4.5rem price columns could crowd the name at small window sizes. The media-query fallback moves details to their own line. The 760px breakpoint is on the viewport, but the list sits in `.settings-content` (beside the sidebar, max 850px), so tune the value while building. A container query on `.settings-content` is an acceptable alternative. Check it by hand.
- **Header row is `aria-hidden`**: screen-reader users rely on the `sr-only` suffixes. If those are left out, prices read as bare numbers. Test 1 covers this, because the suffixes appear in `innerText`.
- **Taste**: the owner may prefer a different look (cards, a real table, collapsed unprofiled models). The defaults are recorded in `intent.md` and can be changed in review without touching data or logic.
