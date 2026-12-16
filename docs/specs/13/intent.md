# Intent for #13: GPT models not listed

Agreed intent, from the issue's intent comment. Nobody has answered its open questions yet, so the defaults chosen in the spec are written in below. The owner can override them on the pull request.

## Summary

The Settings model lists show only the GPT models that Dr Skilz ships a hand-written profile for (`gpt-5`, `gpt-6-sol`). Dr Skilz should ask each connected provider for its current models and get their prices, the way the sibling night-shift project does. That way new GPT models show up before anyone writes a profile for them.

## Type

Feature. Nothing is broken: the lists show exactly what is in `profiles/*.json`. This adds a live lookup of models and prices.

## Problem

- `ProfilesSection` and the "Assistant model" dropdown in `ProvidersPanel` (`src/settings.tsx`) both get their rows from the `profiles` call. That call reads only the bundled profiles and any downloaded from GitHub (`desktop/profiles.ts`).
- `Providers.models()` (`desktop/providers.ts`) already fetches live lists: OpenAI `GET /v1/models`, Anthropic `models.list()`, Ollama `/api/tags`, a fixed list for Claude Code, and Codex's `~/.codex/models_cache.json` (`codexModels` in `desktop/cli.ts`). These lists only feed the "Connected. N models available" message.
- In night-shift, each provider has a `listModels()`. OpenAI's reads `/models` and keeps text models (`capabilitiesOf`, `NOT_TEXT`). Codex's runs `codex debug models`, skips models with `visibility: "hide"` and sorts them by `priority`. A refresh merges the new list with the last known prices (`keepPrices` in `src/core/ai.ts`). Anthropic prices come from Anthropic's published pricing page (`src/providers/price-pages.ts`), with a dated copy in the code for when the page can't be read. Night-shift has no price source for OpenAI.

## Affected areas

- `desktop/providers.ts` (`models()`, `route()`)
- `desktop/cli.ts` (`codexModels`)
- `desktop/profiles.ts` and `desktop/main.ts` (the `profiles` and `refreshProfiles` calls)
- `src/profiles.ts` (`Pricing`, `Profile`)
- `src/settings.tsx` (`ProfilesSection`, `ProvidersPanel`)
- `src/app.tsx` (`profileOf`, the global `profiles`), added by the spec
- `profiles/*.json`, `profiles/index.json` (read only, unchanged)
- `tests/profiles.test.mjs`, `tests/tokens.test.mjs`, `tests/providers.test.mjs`

## Acceptance

- With an OpenAI key or a Codex sign-in, current GPT models appear in Settings and in the assistant model dropdown, including ones newer than `gpt-6-sol` that have no profile file.
- Each model shows its price when one is known and "price not verified" when it isn't. Prices are never made up.
- If a price page or model list can't be read, Dr Skilz falls back to the last prices and lists it had, or to the profile prices. Tests can turn off network reads.
- Hidden Codex models stay hidden. Models with a profile keep its guidance.

## Open questions and the defaults this spec uses

1. **Where GPT prices come from.** Default: from the profile files only. They already update from GitHub without a release, and the knowledge-refresh skill fills them in. A GPT model without a profile price shows "price not verified". There is no built-in OpenAI price table, because nothing in either project gives verified numbers for one. Reading OpenAI's pricing page is a possible follow-up issue. Claude prices are read from Anthropic's pricing page, as night-shift does.
2. **Generic profile or only listed?** Default: listed only. A model without a profile becomes a row built in memory with no guidance and no invented data. It is never written to disk as a profile. It can be picked as the assistant model.
3. **What "owned" means.** Default: "has a profile". OpenAI's `owned_by` field isn't used to filter. Non-chat models (embeddings, speech, image, moderation, realtime, legacy completions) are left out, using night-shift's `NOT_TEXT` rule.
4. **Codex: `codex debug models` or the cache file?** Default: keep reading `~/.codex/models_cache.json` (no process to start), now skipping `visibility: "hide"` and sorting by `priority`, as night-shift does. Running `codex debug models` is a possible follow-up.
