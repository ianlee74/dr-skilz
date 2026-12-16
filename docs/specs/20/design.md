# Design for #20: Models list in Settings → AI providers

## Screen
Settings → **AI providers** tab → **Models** section (region "Models"). Only the per-group model rows change. The heading, intro text, status lines and the "Check for new models and profiles" button keep their place.

### Before
```
CLAUDE
Claude Opus 5.5
$4 in · $20 out per million tokens · from Anthropic's pricing page, 2026-12-16 · profile updated 2026-11-03
OPENAI
GPT-6 Sol
price not verified · profile updated 2026-12-16
gpt-7 [no profile]
price not verified
```

### After (full width)
```
CLAUDE
MODEL                         IN      OUT   DETAILS
─────────────────────────────────────────────────────────────────────────
Claude Opus 5.5               $4      $20   from Anthropic's pricing page, 2026-12-16
                                            Profile updated 2026-11-03
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
Claude Sonnet 5.5             $3      $15   from Anthropic's pricing page, 2026-12-16
                                            Profile updated 2026-11-03

OPENAI
MODEL                         IN      OUT   DETAILS
─────────────────────────────────────────────────────────────────────────
GPT-6 Sol                       Not verified Profile updated 2026-12-16
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  ← divider before unprofiled
gpt-7  (no profile)             Not verified
o4-mini  (no profile)           Not verified

OLLAMA
MODEL                         IN      OUT   DETAILS
─────────────────────────────────────────────────────────────────────────
llama4                                Free  Runs on this computer
```
- Columns: **Model** (left), **In** and **Out** (right-aligned, tabular numbers), **Details** (muted, 12px, up to two lines).
- Unprofiled rows: muted name (raw id), the existing "no profile" pill badge, and a solid `--line` divider with 6px of space above the first one in a group.
- Light dividers (`--line` at about 55%) separate the other rows.

### After (narrow window, under 760px)
```
MODEL                         IN      OUT
Claude Opus 5.5               $4      $20
from Anthropic's pricing page, 2026-12-16
Profile updated 2026-11-03
```
Details drop to their own line under the row, and the header's "Details" label is hidden.

## States
| State | Price cells | Details |
|---|---|---|
| Profiled, priced | `$4` · `$20` | price source (existing text) + `Profile updated <date>` |
| Profiled, price unknown | `Not verified` (spans In+Out, muted) | `Profile updated <date>` |
| Unprofiled | `Not verified` (spans, muted) | empty |
| Local / free | `Free` (spans, muted) | `Runs on this computer` (+ `Profile updated <date>` if profiled) |
| No provider set up | no groups; existing "Set up a provider above to see all its models." | |
| Checking / status / refresh result | unchanged | |

## Labels as shown
- Column headers: `Model`, `In`, `Out`, `Details` (shown in uppercase by CSS, like the group headings).
- Price notes: `Free`, `Not verified`.
- Details lines: the existing `priceSourceLabel` text (e.g. `from Anthropic's pricing page, 2026-12-16`, `price checked 2026-11-03`), `Profile updated <date>`, `Runs on this computer`.
- Badge: `no profile` (unchanged).
- Screen-reader-only suffixes on prices: ` in`, ` out`.
- New sentence at the end of the intro paragraph: "Prices are in US dollars per million tokens of input (In) and output (Out)."

## Themes
Only `--ink`, `--muted` and `--line` are used, so the look follows Sage, Paper, Graphite, Midnight, Espresso and imported themes. There are no new colours.

## User docs
`README.md`: "show "price not verified"" becomes "show "Not verified" in the price columns". There are no screenshots in the docs to update.
