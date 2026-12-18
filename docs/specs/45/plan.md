# Plan for #45: Disable AI providers

1. **Stored setting and status**, in `desktop/providers.ts`:
   - Add `disabled?: ProviderId[]` to `Stored`.
   - Make `load()` copy `disabled` through, keeping only valid ids.
   - Add `enabled(id)` and `setEnabled(id, on)`.
   - Add `enabled: boolean` to `ProviderStatus`, with a doc comment: "usable = configured && !gated && enabled". Set it in `status()` and `subscription()`.

   Add the defaults, field-survives-other-setters, corrupt-value and re-enable tests to `tests/providers.test.mjs`.
   *Check:* `npm test` passes.

2. **Guard and routing**, in `desktop/providers.ts`:
   - Add `assertEnabled(id)`, with the message "<name> is turned off. Turn it on in Settings → AI providers.". Call it in `chat()` (after `route`), `viaCli()`, `agent()`, `modelList()` and `countTokens()`, before any client, fetch or spawn.
   - Make `hasKey(p)` false when `p` is off.
   - Apply the `route()` rules from `spec.md`: a subscription that's off is never chosen, and an API that's off yields to a subscription that's on.

   Add the guard, environment-key, routing and `viaCli` tests, with fetch and spawn spies that throw if called.
   *Check:* `npm test` passes. Check by hand that `desktop/runner.ts` needs no change, since every path it uses is guarded.

3. **Catalog**, in `desktop/catalog.ts`:
   - `ready()` also requires `enabled`.
   - Ollama is read only when it's on.

   In `tests/catalog.test.mjs`, add `enabled: true` to the existing fake statuses, then add the Ollama-off, Anthropic-off and Codex-off tests.
   *Check:* `npm test` passes, including the existing catalog tests unchanged apart from the added field.

4. **IPC**, in `desktop/main.ts`: add `case "setEnabled": providers.setEnabled(a as ProviderId, !!b); return providers.status();` next to `setPrefer`.
   *Check:* `npx tsc` passes.

5. **Settings UI**, in `src/settings.tsx` and `src/style.css`:
   - Add `enabled` to the renderer's `ProviderStatus` type.
   - `ProviderCard`:
     - add the header switch (`aria-label="Use <name>"`), which calls `setEnabled` through `run`;
     - show the **Off** badge, the `.provider.off` class and the off line;
     - hide the body while off;
     - apply the new condition for the prefer checkbox, using a `servedOn` prop passed from `ProvidersPanel`.
   - `ProvidersPanel`: `ready` and `noProvider` require `enabled`, and a subscription counts only when it's on.
   - Styles: `.provider-head .switch`, and `.provider.off` dimmed like `.gated`.

   *Check:* `npm run build` passes. `npm start` shows the switch, and the states look as in `design.md`.

6. **Rest of the renderer**, in `src/app.tsx`:
   - `loadProviders` filters on `enabled` and builds `off_providers`.
   - The assistant note (around `app.tsx:2183`) uses the "turned off" text when `off_providers` includes the model's provider.
   - No new trigger is needed:
     - `loadProviders` already reruns when Settings closes (`backToEditor`);
     - the `routes` cache already clears when the Run page opens (`app.tsx:790`).

   *Check:* `npx tsc` passes.

7. **Renderer tests**, in `tests/renderer.mjs`:
   - Extend the provider stub with `enabled` (from `sessionStorage.disabled`) and `setEnabled`.
   - Add the Settings and assistant steps listed in `spec.md`. Turn every provider back on before the following steps.

   *Check:* `npm run test:renderer` passes.

8. **Docs**:
   - In `docs/design.md` (AI providers), add a bullet on turning providers off.
   - In `README.md`, add one sentence to the Settings → AI providers paragraph.
   - Add `docs/decisions/0045-disable-providers.md`, recording three things:
     - the four defaults from `intent.md`;
     - the "API on, subscription off, no key" change;
     - one sentence on why rule 2 is deliberate: an API that's off yields to a subscription that's on, and nothing ever routes to a provider that's off.

   *Check:* read them through, and run `npm test && npm run build && npm run test:renderer` once more.
