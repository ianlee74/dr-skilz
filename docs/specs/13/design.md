# Design for #13: GPT models not listed

Everything is in Settings → AI providers. No other screen changes how it looks.

## Assistant model dropdown

Label: **Assistant model**. It's still the first field on the page.

- The options are grouped with `<optgroup>`, in this order: **Claude**, **OpenAI**, **Ollama**. A group with no rows is left out.
- Within each group, profiled models come first, in the profile order used today, and then the other models in catalog order (newest first for OpenAI, by priority for Codex).
- Option text:
  - a model with a profile: its name, for example `GPT-6 Sol`;
  - a model without one: its name from the provider, or its id, followed by ` (no profile)`, for example `gpt-7 (no profile)`.
- An option is disabled when no ready provider serves it. This is the same rule as today: `p.id === provider || p.serves === provider`, `configured`, and not `gated`.
- If the saved `assistantModel` isn't in the catalog, it's added at the top as `<id> (not available now)` and stays selected.
- The dropdown shows the cached catalog at once. When the background refresh finishes, the options update in place without changing the selection.

## Models section (replaces "Model profiles")

Heading: **Models**

Intro text:

> Every model your providers offer. Models with a profile come with prices, limits and writing guidance that update from the Dr Skilz project. Other models are listed so you can use them; their price shows once a profile or the vendor's price page has it.

The list is grouped under small subheadings **Claude**, **OpenAI** and **Ollama**. Each row has:

- **Line 1:** the model name. For a model without a profile, its id in the same font, followed by a muted `no profile` badge.
- **Line 2 (muted, small):** `<price> · <source>`, then ` · profile updated <date>` for profiled models.

Price text (`priceLabel`):

| Case | Text |
|---|---|
| input and output known | `$4 in · $20 out per million tokens` (the numbers follow `money()` rounding, without "price unknown") |
| local Ollama | `free · runs on this computer` |
| unknown | `price not verified` |

Source text (`priceSourceLabel`, after the price):

| `priceFrom` | Text |
|---|---|
| `vendor` | `from Anthropic's pricing page, <date>` |
| `earlier` | `from Anthropic's pricing page, <date> (last read)` |
| `profile` | `price checked <verified>`, or `from the profile` when `verified` is null |
| `built-in` | `from Dr Skilz's copy of Anthropic's prices, <date>` |
| `local` | nothing |
| unknown price | nothing |

Example rows:

- `Claude Opus 5.5` / `$4 in · $20 out per million tokens · from Anthropic's pricing page, 2026-12-16 · profile updated 2026-11-03`
- `GPT-6 Sol` / `price not verified · profile updated 2026-12-16`
- `gpt-7` `no profile` / `price not verified`
- `qwen3:8b` `no profile` / `free · runs on this computer`

### States

- **Loading the cached catalog:** the list shows the profiles only, as today, for the instant before `catalog` answers. No spinner.
- **Refreshing in the background:** a muted status line, `Checking providers for new models…`.
- **Refreshed:** the status line is cleared. If any source failed, it shows `Couldn't reach <source names>. Showing the last list from <date>.` Source names: `Anthropic API`, `OpenAI API`, `Codex`, `Claude Code`, `Ollama`. Ollama is left out of this message when it isn't running and has never answered, because most people don't use it.
- **No provider set up:** profiles only, plus the line `Set up a provider above to see all its models.`

### Button

The **Check for updated profiles** button becomes **Check for new models and profiles**. While busy it shows `Checking…`, as today.

It runs `refreshProfiles(true)` and then `refreshCatalog(true)`. The result in the status line is one of:

- `Updated profiles: <ids>. <n> models listed.`
- `All profiles are up to date. <n> models listed.`
- `Couldn't check for updates: <error>` (as today, for a profile download failure)
- `Couldn't reach <source names>. Showing the last list from <date>.` (a catalog source failure, added after the profile result)

## Provider cards

No visible change. "Test connection" for OpenAI now counts only the filtered chat models, so the number is smaller than before.

## User docs

In `README.md` → **Model profiles**, add after the first paragraph:

> Settings → AI providers also lists every chat model your connected providers offer, including new ones without a profile yet. Those can be used as the assistant model; they have no writing guidance and show "price not verified" until a profile adds a price. Claude prices are read from Anthropic's pricing page when Dr Skilz can reach it, and the last prices read are kept when it can't. GPT prices come from the profiles.

`docs/design.md` needs no change. Its "New models are added by adding a profile" still holds for guidance and GPT prices.
