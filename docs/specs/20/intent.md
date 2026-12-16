# Intent for #20: Reformat the models data

Agreed from the intent comment on #20. Nobody answered its open questions, so the answers below are the defaults chosen for the spec. The owner can overturn any of them in review.

## Summary
Clean up the **Models** list under Settings → AI providers so it is easier to scan and looks more polished. This is a visual and layout change. The list shows the same data and behaves the same way.

## Type
Feature. The list works but looks messy. Nothing is broken.

## Problem
`ModelsSection` (`src/settings.tsx`) renders one `<li>` per model, grouped by provider (Claude, OpenAI, Ollama). Each row has a name line, plus a "no profile" badge where needed. Under it is one long muted line that joins the price, the price source and "profile updated <date>" with ` · `, for example:

`$4 in · $20 out per million tokens · from Anthropic's pricing page, 2026-12-16 · profile updated 2026-11-03`

Nothing lines up between rows, so prices are hard to compare. Profiled and unprofiled models share one dense list. Issue #13 added the full catalog, which made the list much longer.

## Answers to the open questions (defaults, recorded as assumptions)
1. **What is "messy"?** All of it: the dense ` · `-joined line, the lack of alignment, and the length and visual weight of the list.
2. **Show more data (context window, max output, effort)?** No. Rows show what they show now: name, price, price source, profile date. New columns are a non-goal.
3. **Collapse or move unprofiled models?** No. They stay in their provider's group, after the profiled models as now, and stay visible. They are visually de-emphasised: a divider before the first one, a muted name and the existing "no profile" badge. They stay selectable in the Assistant model dropdown.
4. **Fix the "Anthropic's pricing page" label for OpenAI models?** Not needed. `desktop/catalog.ts` sets `priceFrom: "vendor"` only for Claude prices read from Anthropic's page, so OpenAI models never get that label today (checked in `desktop/catalog.ts:158-186`). The label text stays as it is. Making it provider-aware is left for whenever OpenAI vendor pricing is added.
5. **Table, cards or rows?** A table-like grid of rows with aligned columns: model, input price, output price, details (price source and profile date as secondary text). It stays a list (`<ul>`) so the accessible names don't change.

## Acceptance
- Name, input price, output price and details are separate, and they line up across the rows of a group.
- Provider groups and order stay the same (profiled models first, by name; then unprofiled in catalog order). Unprofiled models stay clearly marked and selectable.
- The "Check for new models and profiles" button, the status messages and the accessible names (region "Models", list "<Group> models") still work.
- It looks right in every built-in theme (Sage, Paper, Graphite, Midnight, Espresso). Only theme CSS variables are used, never hard-coded colours.
- The renderer tests are updated for the new layout and pass.
