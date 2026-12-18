---
issue: 45
type: Feature
risk: medium
files_touched:
  - desktop/providers.ts
  - desktop/catalog.ts
  - desktop/main.ts
  - src/settings.tsx
  - src/app.tsx
  - src/style.css
  - tests/providers.test.mjs
  - tests/catalog.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - README.md
  - docs/decisions/0045-disable-providers.md
---

# Spec for #45: Disable AI providers

## Goal
Each of the five providers gets an on/off switch on Settings → AI providers. The five are Anthropic API, OpenAI API, Ollama, the Claude subscription and the ChatGPT subscription.

A provider that's off is not used. That means:
- no requests go to it;
- `route()` never picks it;
- it isn't listed as ready;
- its models can't be picked;
- the catalog refresh doesn't ask it for models.

The setting is saved in `providers.json`. Every provider is on by default, so existing installs behave exactly as today. Turning a provider back on keeps its saved key, Ollama address and prefer-subscription choice.

The intent's open questions have no answers on the issue. This spec uses the defaults in `intent.md`, and the owner can overrule them in review.

## Scope
- **`desktop/providers.ts`**:
  - a `disabled` list in the stored settings;
  - `setEnabled(id, on)`;
  - `enabled` in each `ProviderStatus`;
  - `route()` skips providers that are off;
  - one guard, used by every request path, that throws a clear error for a provider that's off.
- **`desktop/catalog.ts`**: `refreshCatalog` asks only for providers that are on. That includes Ollama, which is no longer always asked.
- **`desktop/main.ts`**: a new `setEnabled` IPC action that returns `providers.status()`, like `setPrefer`. Preload passes any action through, so it needs no change.
- **`src/settings.tsx`**:
  - `ProviderCard`: the switch, an "Off" badge, the card body folded away while off, and when the prefer checkbox shows;
  - `ProvidersPanel`: `ready` and `noProvider` count only providers that are on.
- **`src/app.tsx`**:
  - `loadProviders` leaves providers that are off out of `ready_providers`;
  - the assistant note says when the assistant's provider is turned off.
- **`src/style.css`**: styles for the switch and for a card that's off.
- **Tests**: `tests/providers.test.mjs`, `tests/catalog.test.mjs`, and the provider stub and Settings steps in `tests/renderer.mjs`.
- **Docs**: the AI providers section of `docs/design.md`, one sentence in `README.md`, and a decision record, `docs/decisions/0045-disable-providers.md`, that records the defaults chosen for the open questions.

## Non-goals
- Turning off single models. The switch covers a whole provider.
- Deleting a key or address when a provider is turned off. Use **Remove** for that, as today.
- Rewriting saved choices that name a provider that's off: the assistant model, run configurations or suite models. They stay, and they show the existing "needs setup" / "not available" warnings.
- New wording on the Run page. Its "needs setup" label and "Set up a provider for … in Settings first." error cover a provider that's off.
- Stopping requests already in flight when a provider is turned off.
- Changes to `desktop/cli.ts`, the module that runs the `claude` and `codex` tools. Every caller reaches it through `Providers.viaCli`, which gets the guard.
- Environment variables or command-line flags that turn providers off.

## Behaviour

### Stored setting
- `Stored` gains `disabled?: ProviderId[]`.
  - A missing field or an empty list means every provider is on.
  - Unknown ids in the list are ignored.
- `load()` copies `disabled` through, keeping only valid `ProviderId`s. `load()` rebuilds the object field by field, so without this a later `setKey`, `setOllama` or `setPrefer` would drop the field when it saves.
- `setEnabled(id: ProviderId, on: boolean)`:
  - adds `id` to the list or removes it, with no duplicates;
  - saves the file atomically;
  - leaves `keys`, `ollamaUrl` and `prefer` alone;
  - an unknown id throws "Unknown provider <id>.".
- `enabled(id)` (public) returns `!disabled.includes(id)`.

### Status
- Every `ProviderStatus` gains `enabled: boolean`.
- `configured` keeps its meaning: is the provider set up (key present, CLI found; Ollama always true). Consumers must check `configured && !gated && enabled`. The status reports both values separately so the card can show "Off" and still know whether a key is saved.
- `keyHint`, `url`, `note` and `preferred` are still reported while off, so turning a provider back on looks exactly as it did before.

### Routing (`route(p, model)`)
For `anthropic` and `openai` (other ids are returned unchanged), with `sub` the matching subscription:
1. If `sub` is off or its CLI isn't found, return `p`.
2. If `p` is off, return `sub`. With the API off, the subscription is the only way to run these models, as if there were no key.
3. Otherwise, today's rule applies:
   - return `sub` for a subscription-only model, or when the subscription is preferred, or when `p` has no key;
   - else return `p`.

`hasKey(p)` returns false when `p` is off. That includes a key found in the environment.

If both `p` and `sub` are off, `route()` returns `p`, and the request then fails with `p`'s off message. That message names the API provider, not the subscription.

### The guard
`private assertEnabled(id)` throws:

`<name> is turned off. Turn it on in Settings → AI providers.`

`<name>` is the status name, e.g. "OpenAI API" or "ChatGPT subscription (Codex)". The guard runs:
- in `chat()` on the provider chosen by `route()`, before any network call or spawn;
- in `viaCli()`, so `runner.ts`, which calls `viaCli` directly, is covered;
- in `agent()` on `anthropic`;
- in `modelList()` (and so `models()`) on the id asked for;
- in `countTokens()` on `anthropic`.

A provider that's off is never contacted. No fetch, SDK client call or CLI spawn happens for it, and that includes the Anthropic SDK falling back to `ANTHROPIC_API_KEY` or an `ant auth login` profile.

### Catalog
- In `refreshCatalog`:
  - `ready(id)` also requires `enabled`;
  - the source filter becomes `s === "ollama" ? ollamaOn : ready(s)`, where `ollamaOn` is Ollama's `enabled`.
- A source that's off is not read. Like a source that's no longer set up, it loses its cached list, and it is not reported as failed.
  - Its **unprofiled** models (rows only that list added) leave the catalog.
  - Its **profiled** models stay, because `buildCatalog` keeps every profile as a row. They are just no longer `offeredBy` that source.
  - The `codexOnly` / `claudeCodeOnly` ids drop, since they come from the lists.
  - `buildCatalog` doesn't change. The renderer's `ready` check is what makes models of a provider that's off unpickable.
- When `refreshCatalog` reads nothing (offline, `DRSKILZ_TEST_HOME`, or within the hour without `force`), it returns `loadCatalog` from the cache, so a provider's last list stays until the next real refresh. That's accepted. Settings forces a refresh on every switch, and the renderer still disables the models. Requests are blocked by the guard either way.
- Turning a provider on or off in Settings calls `refresh(true)` through `setList`, so the list updates at once.

### Settings page
`design.md` covers the details. In short:
- Each card's header has a switch labelled "Use <name>", checked when on.
- While a provider is off:
  - its badge reads **Off**;
  - the card is dimmed;
  - its key field, Ollama address, prefer checkbox and Test connection are hidden;
  - one line says what turning it off does.
- The prefer checkbox shows only when the subscription is configured and on, and the API provider it serves is on.
- In the assistant-model list, models are enabled only for providers that are configured, not gated, and on. A subscription counts for the models of the provider it serves only while the subscription is on.
- `noProvider` ("Set up a provider above to see all its models.") ignores providers that are off.
- Switching sends `setEnabled` and redraws from the returned status. A failure shows in the card's status line, as the other actions do.

### Rest of the app
- `loadProviders` builds `ready_providers` from providers that are configured, not gated, and on. A subscription adds its served provider only when the subscription is on.
- All the places that already check `ready_providers` then treat a provider that's off as not ready, with no other changes:
  - the assistant,
  - the welcome page warning,
  - the Run page model list and "needs setup",
  - the token-count button.
- Assistant note: if the assistant's model belongs to a provider that is off, along with any subscription that serves it, the note reads:

  "The assistant runs on <model name>, but its provider is turned off in Settings."

  It replaces "Add a key for it to start.", and the existing Open settings button stays. `loadProviders` keeps a second list, `off_providers`, holding each API provider id (`anthropic`, `openai`, `ollama`) that is off whose subscription, if it has one, is off or not set up.

## Edge cases
- **An existing `providers.json` without `disabled`**: every provider is on, and the behaviour is unchanged.
- **A corrupt `disabled` value** (not an array, or holding unknown ids): treated as missing, or the unknown ids are dropped.
- **Turning off a provider whose key is only in the environment**: the provider is not used. Its card still says "Using … from the environment." when it's turned back on.
- **API on, subscription off, no API key**: `route()` returns the API, and the request fails with the existing "Add an OpenAI API key in Settings first." (or the Anthropic SDK's auth error). Today's subscription fallback is skipped.
- **A subscription-only model (for example `gpt-7` from Codex) with Codex off**: Codex's list is dropped. An unprofiled model like `gpt-7` leaves the catalog, and a saved choice of it shows "not available now". A profiled one stays as a disabled option. A direct request routes to the OpenAI API, and the API's own error is returned.
- **API off, subscription on**: Claude or OpenAI models run on the subscription even when a key is saved. The prefer checkbox is hidden because it has nothing to decide.
- **Everything off**:
  - every model option is disabled, though profiled models stay listed;
  - "Set up a provider above…" shows;
  - the catalog refresh reads only Anthropic's pricing page, which isn't a provider;
  - the assistant shows its note.
- **Ollama off**: no request goes to `localhost:11434` on refresh. Unprofiled Ollama models leave the list, and profiled ones stay, disabled.
- **Turning a provider off while one of its requests runs**: that request finishes. The next one fails with the off message.
- **Re-enabling**: the saved key hint, Ollama address and prefer choice come back unchanged. The catalog refetches that provider.

## Tests that prove it
- `tests/providers.test.mjs` (new tests):
  - Defaults: a fresh store and a file without `disabled` both report `enabled: true` for all five providers.
  - `setEnabled(id, false)` stores `disabled: [id]`. Then a `setKey`, `setOllama` and `setPrefer` don't remove it. Turning the provider back on keeps the saved key hint, the Ollama URL and `preferred`.
  - A corrupt `disabled` (string, unknown ids) is ignored.
  - `chat`, `models` and `countTokens` on a provider that's off reject with `/is turned off/`. The injected fetcher and `spawn` are never called. A spy that throws if called proves it.
  - Environment key ignored: with `OPENAI_API_KEY` set in `process.env` (restored after the test) `openai` off and no Codex found (`find: () => null`), `chat({provider: "openai"})` rejects with the off message and doesn't fetch. With Codex found and on, rule 2 would route the request to Codex instead, which the routing tests cover.
  - Routing, with a fake `find` that finds both CLIs:
    - Codex off: `route("openai")` returns `"openai"` even without a key, with prefer set, and for a subscription-only model.
    - OpenAI off, Codex on: `route("openai")` returns `"codex"` even with a key.
    - Both off: `route("openai")` returns `"openai"`, and `chat` rejects naming "OpenAI API".
    - The same three cases hold for `anthropic` / `claude-code`.
  - `viaCli("codex", …)` with Codex off rejects with the off message, and `spawn` isn't called.
- `tests/catalog.test.mjs` (new tests, using the existing fake `ModelSource`):
  - Ollama with `enabled: false` is not asked for models (`modelList` is never called with `"ollama"`), and it isn't in `problems`.
  - Anthropic configured but off: not asked, its cached list is dropped, and it isn't reported as failed. An unprofiled model from its list leaves the result. A profiled model stays, with no `"anthropic"` in `offeredBy`.
  - Codex off: its list and `codexOnly` are empty.
  - Every provider on gives the same result as today: the existing tests pass with `enabled: true` added to their fake statuses.
- `tests/renderer.mjs`:
  - The stub's `providers` handler adds `enabled`, kept in `sessionStorage.disabled`, and answers `setEnabled`.
  - In the Settings provider steps:
    - The Codex card has a checked "Use ChatGPT subscription (Codex)" switch.
    - Unchecking it shows the **Off** badge and the off line, and hides Test connection and the prefer checkbox.
    - `gpt-7` (offered only by Codex) becomes disabled in the Assistant model list.
    - Checking the switch again shows Ready, and the prefer checkbox comes back with its earlier state.
    - With the Anthropic key saved, turning Anthropic API off disables the Claude models in the list. Turning it back on shows the placeholder "Saved key …9876" again.
    - Ollama off hides the Ollama address field. Turning it back on shows the same address.
  - In the assistant steps: with the assistant model's provider and its subscription off, the assistant note reads "…but its provider is turned off in Settings." Then turn them back on so later steps are unaffected.
- `npm test`, `npx tsc`, `npm run build` and `npm run test:renderer` all pass.

## Risks
- **A missed request path** would still use a provider that's off. Two things reduce this risk:
  - the guard sits inside `Providers`, the only class that talks to providers;
  - tests use fetch and spawn spies that throw if called.
  `runner.ts` calls `route`, `viaCli`, `chat` and `agent`, and all of them are guarded.
- **Losing the field on save**: `load()` lists fields one by one. A test covers `setKey`, `setOllama` and `setPrefer` after `setEnabled`.
- **Renderer consumers that check `configured` without `enabled`**: there are four, `catalog.ts` `ready`, `app.tsx` `loadProviders`, and `settings.tsx` `ready` / `noProvider`. They are all listed in the plan and covered by the renderer steps. A new consumer added later could miss it. The `ProviderStatus` doc comment says to check all three fields.
- **Behaviour change for "API on, subscription off, no key"**: the subscription fallback is skipped on purpose, which is what turning the subscription off means. The decision record notes it.
- **The catalog drops a provider's unprofiled models when it's turned off.** A saved unprofiled assistant model from that provider shows "not available now" until the provider is back on. A profiled one stays selected, and the assistant note explains it. This is intended.
- **Stale renderer state after a switch**: `ready_providers` and `off_providers` are rebuilt by `loadProviders`, which runs when Settings closes (`backToEditor`). The Run page's route cache (`routes`) is cleared each time the Run page opens (`app.tsx:790`). Both already happen when a key changes, so a switch needs no new trigger.
- **Rule 2 (API off, subscription on) looks like a fallback.** The acceptance asks that a request to a provider that's off fails rather than falling back. Rule 2 is deliberate:
  - The user turned off a *transport*, the API, not a model family.
  - The subscription is on, and it is the only way left to run those models, exactly as when no key is set today.
  - It never routes *to* anything that's off.
  The decision record says this in one sentence. The owner can ask for "API off means its models fail" instead in review.
