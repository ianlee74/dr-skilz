# Plan for #13: GPT models not listed

Build the steps in this order. Each step should leave `npm test` passing.

1. **Check the Codex cache shape and filter it.** Files: `desktop/cli.ts`, `tests/cli.test.mjs`.
   - Open a real `~/.codex/models_cache.json`, or Codex's source or docs, and confirm whether entries have `visibility` and `priority`. Write down what you found in the commit message.
   - In `codexModels(home)`, skip `visibility === "hide"`, sort by `priority ?? 999`, and return `{ id, name }` pairs from a new `codexModelList(home)`. Keep `codexModels()` returning the ids, for `Providers.models`.
   - Check: the new `cli.test.mjs` cases pass (hidden entries skipped, sorted, and an old-shape file gives the same result as today).

2. **Filter OpenAI's list.** File: `desktop/providers.ts`.
   - Export `openaiChatModels(data)` with the include rule, the `NOT_TEXT` and image exclusion, snapshot de-duplication and the `created` sort from the spec. Use it in `models("openai")`.
   - Add an optional `timeoutMs` to `json()` and use 15 seconds for list reads and 3 seconds for the Ollama tags read when the catalog asks.
   - Check: a `providers.test.mjs` case feeds a fake `/v1/models` body and gets the expected ids. The existing provider tests still pass.

3. **Port the price page reader.** File: `desktop/price-pages.ts` (new).
   - Copy `tableAfter`, `dollarsPerMTok`, `claudeIdOf`, `parseAnthropicPrices` and `ANTHROPIC_PRICES_COPY` (keep its read date) from night-shift `src/providers/price-pages.ts`.
   - Add `readAnthropicPrices(fetcher)`, which returns `null` on any failure, and `toPricing(price, verified)`, which maps to `Pricing`.
   - No module-level fetch state: the fetcher is always passed in.
   - Check: `catalog.test.mjs` parses a small recorded Markdown excerpt (kept inline in the test) into the expected rows, and parses a page with no table into `null`.

4. **Extend the Profile type.** File: `src/profiles.ts`.
   - Add the optional `profiled`, `priceFrom` and `offeredBy` fields. Add a `priceLabel(p)` helper for the UI:
     - "$I in · $O out per million tokens", or
     - "free · runs on this computer", or
     - "price not verified";
   - and `priceSourceLabel(p)`, which gives the source strings in `design.md`.
   - `validProfile` is unchanged (profile files can't set these fields).
   - Check: `npx tsc --noEmit` passes, and the `profiles` and `tokens` tests pass unchanged.

5. **Build the catalog.** File: `desktop/catalog.ts` (new), `tests/catalog.test.mjs` (new).
   - `loadCatalog(profiles, cacheFile)` merges the profiles with the cache. It reads no network.
   - `refreshCatalog({ profiles, providers, cacheFile, fetcher, cli, env, now })` reads each set-up source with `Promise.allSettled`, applies the id-matching and price rules, writes the cache with `atomic()`, and returns `{ models, problems, at, codexOnly }`.
   - The id-matching rules include the Claude dated-id handling ported from night-shift's `withClaudePrices`.
   - Apply the network off-switch here: no reads at all under `DRSKILZ_TEST_HOME` or `DRSKILZ_NO_NETWORK_MODELS`.
   - Check: catalog tests 1–10 in the spec pass.

6. **Route Codex-only models.** File: `desktop/providers.ts`, `desktop/runner.ts`, `tests/providers.test.mjs`.
   - Add `setSubscriptionOnly(ids: { codex: string[]; "claude-code": string[] })` and the optional `model` argument to `route()`. Pass `req.model` from `chat()`, and `r.model` from `desktop/runner.ts:111`.
   - Check: the new routing test passes, and the existing routing tests pass unchanged.

7. **Add the IPC actions.** File: `desktop/main.ts`.
   - Add `catalog` → `loadCatalog(...)` and `refreshCatalog(force)`, with the once-an-hour rule unless forced, a single in-flight promise, and `providers.setSubscriptionOnly(...)` after each build.
   - Load the subscription-only set from the cache when the app starts.
   - After `setKey`, `setPrefer` and `refreshProfiles(true)` succeed, the renderer asks for `refreshCatalog(true)` (step 8). Don't chain it inside main.
   - Check: `npm run build` bundles. A manual run (`npm run dev`, if defined, or the packaged app) with an OpenAI key lists GPT models in the dev tools response to `window.drskilz.call("catalog")`.

8. **Settings UI.** File: `src/settings.tsx`, `src/style.css`, `tests/renderer.mjs`.
   - Replace `ProfilesSection` with `ModelsSection`, following `design.md`. Add styles for the `no profile` badge and the provider subheadings in `src/style.css`, reusing the existing `.badge` and `.profile-list` styles.
   - Feed the assistant dropdown from `catalog`, grouped with `<optgroup>`, keeping a missing selection.
   - After `setKey`, `setPrefer` or `setOllama`, call `refreshCatalog(true)`.
   - In `tests/renderer.mjs`, stub `catalog` and `refreshCatalog`, then add the Settings checks from the spec.
   - Check: `npm run test:renderer` passes.

9. **Resolve catalog rows in the app.** File: `src/app.tsx`.
   - In `start()`, load `catalog` into a `catalog` variable, falling back to `profiles` if the call fails. Set `profiles = catalog.filter((m) => m.profiled !== false)`. Then call `refreshCatalog(false)`, reassign both and redraw. Do the same after `refreshProfiles` updates.
   - Change `profileOf(id)` to look up `catalog`, preferring a profiled row when two rows share an id. The pickers keep mapping `profiles`, which now carry the merged prices.
   - Check: `npm run test:renderer` and `npm run test:desktop` pass. Manually, choose an unprofiled GPT model in Settings and ask the assistant a question: it runs and its cost shows "price unknown".

10. **Docs.** File: `README.md`.
    - Update the "Model profiles" section as in `design.md`.
    - Check: read it through once. Run the full suite: `npm test`, `npm run test:renderer`, `npm run test:desktop` and `npm run build`.
