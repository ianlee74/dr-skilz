# 0045: Turn AI providers off

Issue #45. Each of the five providers (Anthropic API, OpenAI API, Ollama, Claude subscription, ChatGPT subscription) has an on/off switch in Settings → AI providers. The choice is saved as a `disabled` list in `providers.json`. A missing, empty or corrupt list means every provider is on, so existing installs behave as before; unknown ids are dropped.

## What was built
- **`desktop/providers.ts`**: `enabled(id)`, `setEnabled(id, on)` (IPC action `setEnabled` in `main.ts`) and `enabled` in every `ProviderStatus`. One guard, `assertEnabled`, runs in `chat()` (on the routed provider), `viaCli()`, `agent()`, `modelList()`/`models()` and `countTokens()` before any fetch, SDK call or spawn. It throws "<name> is turned off. Turn it on in Settings → AI providers."
- **`desktop/catalog.ts`**: only providers that are on are asked for models; Ollama is no longer always asked. A provider that's off loses its cached list, like one no longer set up, and isn't reported as failed. Profiled models stay listed.
- **Settings**: a switch in each card header ("Use <name>"), an **Off** badge, a dimmed card with one line per kind saying what off means, and the key/address/prefer/Test controls hidden while off. Models of a provider that's off can't be picked.
- **Rest of the app**: `ready_providers` counts only providers that are on; the assistant note says when its model's provider is turned off.

## Decisions and why
The issue's open questions had no answers, so the spec's defaults were used. The owner can overrule them.
1. **Saved choices on a provider that's off are kept** (assistant model, run configuration, suite model), not cleared. Existing "needs setup" / "not available now" warnings show, and a request fails with the off message rather than falling back silently.
2. **A provider that's off ignores every key**: saved keys, `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` and the SDK's login profile. Keys, the Ollama address and the prefer choice are kept for when it's turned back on.
3. **Prefer-subscription shows only when the subscription is set up and on and its API is on.** Otherwise there's nothing to decide; a note explains when the subscription runs those models.
4. **API on, subscription off, no key**: `route()` returns the API and the request fails with its "add a key" error. The old quiet fallback to the subscription is what turning it off means to stop.
5. **API off, subscription on**: those models run on the subscription, even with a key saved. The user turned off a transport, not a model family, and nothing ever routes *to* a provider that's off. Both off: the request fails naming the API.
6. **No change to `desktop/cli.ts`** or `runner.ts`: every caller reaches the tools and providers through guarded methods.

**Turned down**: turning off single models, deleting a key on turn-off, rewriting saved choices, stopping requests already in flight, and environment variables or flags that turn providers off.
