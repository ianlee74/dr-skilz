# Plan for #20: Reformat the models data

1. **Add `priceCells()`**: `src/profiles.ts`.
   Add the `PriceCells` type and `priceCells(p)` next to `priceLabel`, reusing `perM`. Leave `priceLabel` and `priceSourceLabel` unchanged.
   Check: add the `priceCells` test to `tests/catalog.test.mjs` (priced, fractional, unverified, free). Run `npm test`: all tests pass, including the existing `priceLabel`/`priceSourceLabel` assertions.

2. **Restructure the rows**: `src/settings.tsx` (`ModelsSection`, around lines 390–419).
   Change the import at `src/settings.tsx:15` to `priceCells, priceSourceLabel` and drop `priceLabel`, which is no longer used there. Wrap each group in `div.model-group-block` and add the `aria-hidden` header row (Model / In / Out / Details). Render each `li.model-row` (plus `unprofiled` when `r.profiled === false`) with name, price cells (or one `note` cell spanning both) and the details cell, as in spec.md. Add the sentence about price units to the end of the intro paragraph. Don't touch `grouped()`, the status lines or the button.
   Check: `npx tsc --noEmit` (or `npm run build`) passes.

3. **Style the grid**: `src/style.css` (around lines 2069–2104).
   Replace the `.profile-list.models li`, `.profile-list.models li > span` and `.profile-list.models small` rules with the `.model-row`, `.model-head`, `.model-price`, `.model-price.note`, `.model-details`, divider, `li.unprofiled` and `.sr-only` rules, plus the `@media (max-width: 760px)` fallback. Use only `var(--ink)`, `var(--muted)`, `var(--line)` and `color-mix` of them. Leave the generic `.profile-list` / `.profile-list li` rules alone for other lists.
   Check: `npm run build`. Run `npm start`, open Settings → AI providers and switch through Sage, Paper, Graphite, Midnight and Espresso at full width and at ~700px. Columns line up, the unprofiled divider shows, and no other profile list changed.

4. **Update the renderer tests**: `tests/renderer.mjs` (around lines 373–389).
   Replace the two old regexes with the new text-order regexes (keep `/i` on the OpenAI one). Add the alignment (last price cell for the Out column, first price cell only for priced rows), unprofiled class/`margin-top`, and five-theme colour assertions from spec.md "Tests that prove it" 1–5. Keep the dropdown and refresh-button assertions.
   Check: `npm run build && npm run test:renderer` passes.

5. **User docs**: `README.md` line 22.
   Change `show "price not verified"` to `show "Not verified" in the price columns`.
   Check: `git diff README.md` shows only that wording change.

6. **Final check**.
   Run `npm test` and `npm run build && npm run test:renderer`. Confirm `git diff --stat` touches only the files listed in spec.md `files_touched`.
