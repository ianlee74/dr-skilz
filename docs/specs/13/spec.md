---
issue: 13
type: Feature
risk: medium
files_touched:
  - desktop/catalog.ts
  - desktop/price-pages.ts
  - desktop/providers.ts
  - desktop/cli.ts
  - desktop/main.ts
  - desktop/runner.ts
  - src/profiles.ts
  - src/settings.tsx
  - src/app.tsx
  - src/style.css
  - tests/catalog.test.mjs
  - tests/providers.test.mjs
  - tests/cli.test.mjs
  - tests/renderer.mjs
  - README.md
---

# Spec for #13: GPT models not listed

## Goal

Settings → AI providers lists every current chat model that a connected provider offers, not only the models Dr Skilz has a profile for. Each model shows a price when a trustworthy source has one and "price not verified" when none does. Any listed model can be chosen as the assistant model.

## Scope

- A **model catalog** built in the main process (new `desktop/catalog.ts`). It merges:
  - the profiles (`loadProfiles`, as today),
  - the live model lists from each set-up provider (`Providers.models`, tightened below),
  - prices from Anthropic's pricing page (new `desktop/price-pages.ts`, ported from night-shift),
  - the last catalog it built, cached in `userData/models-cache.json`.
- Two new IPC actions in `desktop/main.ts`:
  - `catalog` returns the cached and merged catalog immediately, with no network reads.
  - `refreshCatalog(force)` reads the providers and the price page, then saves and returns the new catalog.
- **OpenAI list filter:** keep text models only and drop dated snapshots whose base id is also listed. Sort newest first by `created`.
- **Codex list:** skip hidden models and sort by `priority`.
- **Settings:** the "Model profiles" section becomes "Models" and shows the catalog. The "Assistant model" dropdown shows the catalog.
- **`src/app.tsx`:** the catalog becomes the single source of model rows and prices.
  - `profileOf()` looks up catalog rows, so a chosen model without a profile works everywhere the assistant model is used (assistant, review, interview, judge, the tests' provider check).
  - The global `profiles` becomes the catalog rows with `profiled !== false`. The pickers, `perRun` and `cost()` therefore use the same merged price that Settings shows, and never a second one.
- **Routing:** a model that only the ChatGPT subscription offers runs through Codex even when an OpenAI key is saved.
- **README:** the "Model profiles" section says that models without a profile are listed too.

## Non-goals

- No built-in OpenAI price table and no reading of OpenAI's pricing page. GPT prices come only from profile files (see intent, question 1). Reading OpenAI's page is a possible follow-up.
- No generated profile files. Catalog rows without a profile live only in memory and in the cache file.
- The model pickers for review targets, interviews and test configurations (`src/app.tsx` lines ~1516, ~1661, ~2154, ~2561) and the per-model table in Tokens & cost (`src/tokens.ts` `perRun`) still list profiles only. A long list of unpriced GPT snapshots there adds noise and no information. `profileOf` still resolves any catalog model that is already set.
- Not running `codex debug models`. No change to `refreshProfiles` or the profile file format.
- No per-model hide or show setting (night-shift has one; it isn't needed here).

## Behaviour

### Catalog row

`src/profiles.ts` gains these optional fields on `Profile`:

```ts
/** false for a model a provider lists that has no profile file. Missing means true. */
profiled?: boolean;
/** Where `pricing` came from. */
priceFrom?: "profile" | "vendor" | "earlier" | "built-in" | "local";
/** Live sources that offer this model now, e.g. ["openai", "codex"]. Empty or missing: profile only. */
offeredBy?: ProviderId[];
```

A row without a profile is built like this:

- `{ id, name: id, family: "", provider, contextWindow: null, maxOutput: null, effort: [], defaultEffort: null, tokenizer: "", thinking: "", source: "Listed by <provider name>", updated: "", guide: "", profiled: false }`.
- Its `pricing` comes from the price rules below. Otherwise it is `{ input: null, output: null, verified: null }`.
- `provider` is the API provider the model belongs to:
  - `codex` lists → `openai`, the same as the `gpt-6-sol` profile, so the dropdown's existing `serves` check works.
  - `claude-code` lists → `anthropic`.
  - `ollama` lists → `ollama`.
- For Ollama models without a profile, `pricing` is `{ input: 0, output: 0, verified: null, note: "Runs on this computer." }` and `priceFrom` is `"local"`. Running on your own computer has no per-token price, so this isn't invented. `money()` shows "free".

### Matching live ids to profiles

- The match is exact on `id`.
- **Anthropic and Claude Code** follow night-shift's `withClaudePrices`:
  - a dated id (`claude-x-y-z-YYYYMMDD`) matches the profile and the price row of its base id (`-\d{8}$` stripped);
  - the price row can also match on `display_name`, compared without case, against the page's model name;
  - a dated id is dropped when its base id is in the same list, so there are no duplicate rows;
  - a dated id whose base isn't listed shows under its base id's profile if there is one, and otherwise as its own row.
- For Ollama, a tag ending in `:latest` also matches the profile without the suffix (`llama3.2:latest` → `llama3.2`). Other tags (`llama3.2:1b`) are separate rows.
- A matched profile keeps all its fields, including the guide. The live source only adds `offeredBy`, and may replace the price under the price rules.

### Which lists are read

| Source | Read when | How |
|---|---|---|
| `anthropic` | Anthropic API is set up (`status().configured`) | `models.list()` (as today) |
| `openai` | OpenAI API is set up | `GET /v1/models`, filtered (below) |
| `codex` | Codex is installed | `codexModels()`, filtered (below) |
| `claude-code` | Claude Code is installed | the fixed list (as today) |
| `ollama` | always, with a 3-second timeout for this read | `/api/tags` |

- Each source is read separately, with `Promise.allSettled`. A source that fails keeps its last cached list and its error is recorded in `problems`.
- A source that is no longer set up (key removed, tool uninstalled) has its cached list dropped.
- Live reads for the catalog use a 15-second timeout, not the 120-second chat timeout.

### OpenAI filter (`Providers.models("openai")`)

- Keep an id when all of these hold:
  - it matches `/^(gpt-|chatgpt-|codex-|o\d)/i`;
  - it doesn't match night-shift's `NOT_TEXT` (`/embedding|tts|whisper|transcribe|moderation|audio|realtime|search-preview|davinci|babbage/i`);
  - it doesn't match `/image|dall-e/i`.
- Drop a dated snapshot (`<base>-YYYY-MM-DD` or `<base>-MMDD`) when `<base>` is in the same list.
- Sort by `created` (newest first), then by id. The "Test connection" message counts the filtered list.

### Codex filter (`codexModels`)

- Read entries from `models_cache.json` as today.
- Skip entries whose `visibility` is `"hide"`. Sort by `priority` ascending (a missing priority counts as 999), then keep the `slug ?? id` strings.
- If the file has neither field, the order and contents stay as today (plan step 1 checks the real file).
- The `display_name` of entries without a profile becomes the row's `name`.

### Prices

Prices are in US dollars per million tokens, as in `Pricing`. For each row, the first of these rules that gives both `input` and `output` wins:

1. **Vendor page, read now** (Anthropic and Claude Code rows only): a row from Anthropic's pricing page whose id matches. Sets `verified` to today's date (`YYYY-MM-DD`), `note: "From Anthropic's pricing page."` and `priceFrom: "vendor"`. It also replaces a profile's price, because the vendor's page is newer.
2. **Earlier vendor read, or profile, whichever is newer.** The two candidates are:
   - the price this row had in the cache with `priceFrom` `"vendor"` or `"earlier"`, kept with its original `verified` date and marked `priceFrom: "earlier"` (night-shift's `keepPrices`);
   - the profile's own pricing when `input` and `output` are not null, marked `priceFrom: "profile"`.

   When both exist, the one with the later `verified` date wins, and a profile with a null `verified` loses. This way a newer profile price isn't hidden for ever by an old page read.
3. **Built-in copy** (Anthropic only): night-shift's `ANTHROPIC_PRICES_COPY`, copied with its read date, which becomes `verified`. Marked `priceFrom: "built-in"`.
4. **Ollama local:** as above.
5. Otherwise the price is unknown: `{ input: null, output: null, verified: null }`. A profile's own `note` is kept.

GPT rows therefore get a price only from a profile file. Both GPT profiles shipped today (`gpt-5`, `gpt-6-sol`) have null prices, so **every GPT model will show "price not verified"** until the knowledge-refresh skill or a person fills in a profile price. This spec deliberately leaves out the assessment's suggested built-in OpenAI table, because no verified source for its numbers exists in either project. No number is written anywhere unless it comes from a vendor page, night-shift's dated copy or a profile.

### Price page reader (`desktop/price-pages.ts`)

Port these from night-shift's `src/providers/price-pages.ts`:

- `ANTHROPIC_PRICES_URL`, `tableAfter`, `dollarsPerMTok`, `claudeIdOf` and `parseAnthropicPrices`;
- the matching logic of `withClaudePrices`;
- `readAnthropicPrices(fetcher)`, which takes the injected fetcher and an 8-second timeout;
- `ANTHROPIC_PRICES_COPY`, with its read date.

Map each night-shift `Price` to Dr Skilz's `Pricing` as `{ input, output, cacheRead }`. Cache-write and long-context prices are dropped, because `cost()` doesn't use them. A page that can't be read, or has no table the parser recognises, gives `null` and never a partial guess.

### Network off-switch

- `refreshCatalog` reads nothing from the network, even when forced, and returns the cached and merged catalog, when `DRSKILZ_TEST_HOME` or `DRSKILZ_NO_NETWORK_MODELS=1` is set.
- This keeps `tests/smoke.mjs` offline, even though `setKey` and `setPrefer` now trigger a forced refresh.
- The catalog functions take the fetcher and CLI tools as arguments, so unit tests never reach the web.

### When it refreshes

- **At start**, `src/app.tsx` loads `catalog` (from the cache, fast) next to `profiles`. It then calls `refreshCatalog(false)`. Unless forced, this reads the network at most once an hour, using the timestamp in the cache file.
- **Opening Settings → AI providers** shows the cached catalog at once and then calls `refreshCatalog(false)`.
- **The button** in the Models section calls `refreshProfiles(true)` and then `refreshCatalog(true)`.
- **Saving or removing a key, or changing the Codex/Claude Code preference,** calls `refreshCatalog(true)` for that provider's lists.

### Routing

- After each catalog build, `main.ts` gives `Providers` the set of model ids that only `codex` offers (`offeredBy` is `["codex"]`).
- `Providers.route(p, model?)`: for `openai` with a model in that set, it returns `codex` whenever Codex is installed, whatever the key and preference.
- `chat()` and `desktop/runner.ts` (line ~111) pass the model. The same rule applies to `claude-code`-only ids for completeness. Today the Claude Code list is a subset of the API's, so this never happens in practice.

### Settings

`design.md` has the labels and states. In short:

- The Models list groups rows by provider and shows each row's price.
- The assistant dropdown lists catalog rows grouped by provider. Rows without a profile are marked "(no profile)".
- A selected model that isn't in the catalog stays in the dropdown, marked "(not available now)".

## Edge cases

- **No provider set up:** the catalog is the profiles, as today, plus Ollama models if Ollama answers.
- **Offline at start:** the cached lists and prices are shown, and `problems` notes which sources failed. Nothing is cleared.
- **First run offline (no cache):** profiles only. The Claude rows use profile prices, or the built-in copy where a profile has none.
- **A provider returns an empty list successfully:** that's a valid answer, and the cache for that source is replaced with the empty list.
- **The same id from two sources** (OpenAI API and Codex): one row, with `offeredBy: ["openai", "codex"]`.
- **The same id with different providers** (an Ollama tag named like a GPT id): the row key is `provider + "/" + id`. `profileOf(id)` prefers the profiled row, then the first match in provider order: anthropic, openai, ollama.
- **The cache file is corrupt or from an older shape:** ignore it and rebuild, as `loadProfiles` does with bad files. Never crash.
- **The Ollama tag list is huge:** no cap. Ollama lists only what is installed locally.
- **A Codex-only model with an OpenAI key saved and "prefer" off:** it routes to Codex (see Routing). If Codex is later uninstalled, the model is no longer listed, and the dropdown keeps the selection marked "(not available now)".
- **A selected assistant model that disappears:** it stays selected. The assistant panel's existing "Set up a provider…" message (`app.tsx` ~2599) shows only when `profileOf` finds nothing or the provider isn't ready.
- **Two refreshes at once** (start plus Settings): `main.ts` keeps one refresh promise in flight and returns it to both callers.

## Tests that prove it

New `tests/catalog.test.mjs`, using an injected fetcher, fake CLI tools and a temporary cache file:

1. An OpenAI list with `gpt-7`, `gpt-7-2027-01-15`, `text-embedding-3-large`, `tts-1`, `whisper-1`, `dall-e-3`, `gpt-image-1`, `omni-moderation-latest` and `gpt-5` gives exactly `gpt-7` and `gpt-5`, newest first. `gpt-5` keeps its profile guide. `gpt-7` has `profiled: false`, `provider: "openai"` and a null price.
2. A Codex cache with `{slug: "gpt-6-sol", priority: 2}`, `{slug: "gpt-6-luna", priority: 1}` and `{slug: "secret", visibility: "hide"}` lists `gpt-6-luna` then `gpt-6-sol`, not `secret`, both with provider `openai`. `gpt-6-luna` is in the Codex-only set.
3. A recorded excerpt of Anthropic's pricing page sets the Claude rows' prices with `priceFrom: "vendor"` and today's date. When the page fetch then fails, a second refresh keeps those prices with `priceFrom: "earlier"`.
4. When the page fails and there is no cache, a profile price wins over the built-in copy, and a Claude row with no profile price gets the built-in copy.
5. When the OpenAI read fails after a successful one, the last OpenAI list is kept and `problems` names OpenAI. Removing the OpenAI key and refreshing drops that list.
6. `llama3.2:latest` from Ollama matches the `llama3.2` profile. `qwen3:8b` becomes a free, unprofiled row.
7. With `DRSKILZ_NO_NETWORK_MODELS=1`, `refreshCatalog` makes no fetcher calls.
8. A corrupt cache file is ignored.
9. With the shipped profiles and a live OpenAI list, every GPT row (`gpt-5`, `gpt-6-sol`, `gpt-7`) has `input` and `output` null. A profile price dated later than a cached page read wins over it.
10. Anthropic `models.list()` returning `claude-opus-5-5` and `claude-opus-5-5-20261101` gives one row, `claude-opus-5-5`. A list with only `claude-opus-5-5-20261101` puts that model under the `claude-opus-5-5` profile and price.

`tests/providers.test.mjs`:

- `route("openai", "gpt-6-luna")` returns `codex` when that id is in the Codex-only set, Codex is installed and a key is saved. `route("openai", "gpt-5")` still returns `openai`.

`tests/cli.test.mjs`:

- `codexModels(home)` on a temporary home: hidden entries are skipped, the list is sorted by priority, and a file without these fields gives the same result as today.

`tests/renderer.mjs` (Settings UI):

- Stub `catalog` and `refreshCatalog` with one profiled Claude row, one profiled GPT row and one unprofiled `gpt-7` row.
- Check that the Models section shows "GPT-7" under OpenAI with "no profile" and "price not verified".
- Check that the assistant dropdown has a "gpt-7 (no profile)" option, enabled because Codex is ready, and that choosing it saves `assistantModel: "gpt-7"`.
- Check that a stale `assistantModel` shows "(not available now)".

Existing tests (`profiles`, `tokens`, `smoke`) must pass unchanged: `npm test`, `npm run test:renderer`, `npm run test:desktop`, and `npx tsc --noEmit` (or `npm run build`) for types.

## Risks

- **Pricing-page format drift.** If Anthropic changes its page, the parser returns `null` and the fallback chain covers it. The risk is silent staleness, not wrong numbers. Show `verified` dates so staleness is visible.
- **Wrong-looking GPT list.** OpenAI's `/v1/models` includes many snapshots and odd ids. The filter is a heuristic and may let some odd ones through or drop a new family name (for example a model not starting with `gpt-` or `o<digit>`). This is low impact, because the list is informational and the profile path still works.
- **Codex cache shape is unverified.** `visibility` and `priority` come from night-shift's `codex debug models` output. The cache file may differ, and plan step 1 checks it. If the fields are missing, the behaviour is the same as today.
- **Routing change.** The new `route(p, model)` rule could send a request to Codex that used to go to the API. It applies only to ids that only Codex lists, and those fail on the API today.
- **Unprofiled models in the assistant** have no guidance, so suggestions are generic. This is expected (intent, question 2).
- **`app.tsx` size.** `profileOf` is used in many places. Keep the change to the lookup and the start-up load, and leave the other pickers alone.
- **Claude prices change source.** Review, Tokens and Tests now use the catalog's merged Claude price, which comes from the pricing page. Costs shown there may change slightly from the profile numbers. That is intended: it is the vendor's current price.
