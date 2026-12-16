# 0020: Reformat the models data

Issue #20. The Models list under Settings → AI providers showed each model as a name over one long ` · `-joined line (price, source, profile date). Nothing lined up, and unprofiled models blended in.

## What was built
- **Aligned columns:** each provider group is a `div.model-group-block` with an `aria-hidden` Model / In / Out / Details header. Each `li.model-row` is a CSS grid with the same template, so the columns line up across rows and groups. Prices are right-aligned with tabular numbers. "Free" or "Not verified" spans both price columns. Details (price source, "Runs on this computer", "Profile updated <date>") are muted 12px lines, and the cell is always rendered.
- **`priceCells()`** in `src/profiles.ts` splits a price into cells using `perM`. `priceLabel` and `priceSourceLabel` are unchanged.
- **Unprofiled rows:** same place (after profiled, catalog order), muted name, the existing "no profile" badge, and a solid `--line` divider with 6px above the first one.
- **Accessibility:** the list stays a `<ul>` named "<Group> models". Prices carry `sr-only` " in" / " out" suffixes, and the intro gains one sentence on price units.
- **Docs and tests:** README wording changed to "Not verified". A `priceCells` unit test, plus renderer checks for text order, column alignment (±1px), the unprofiled divider, theme colours in all five built-in themes, and a narrow layout.

## Decisions and why
- **Defaults for open questions:** nobody answered them, so the spec's defaults stand: no new data columns, unprofiled models stay visible in their group, label text unchanged.
- **Grid of `<li>`s, not a `<table>`:** keeps the list role and accessible names the tests and screen readers rely on.
- **Container queries, not the spec's 760px media query:** with the assistant panel open, Settings is narrow even in a 900px window, and screenshots showed names wrapping one letter per line. The list's own width now decides: under 500px details drop under the name, and under 300px the name gets its own line. The spec allowed this alternative.
- **`row-gap: 2px`:** the generic `.profile-list li` 10px gap leaked into the two-line narrow layout.
- **Theme variables only** (`--ink`, `--muted`, `--line`, `color-mix`), so every theme, including imported ones, follows without new colours.
- **Turned down:** cards, a real table, collapsing or moving unprofiled models, extra columns (context, max output, effort), and a provider-aware "Anthropic's pricing page" label (only Claude rows can get it today).
- **Not checked by hand:** the light themes (the computed-colour test covers them) and `npm run test:desktop`.
