# 0045: Turn AI providers off

Issue #45. Each of the five providers (Anthropic API, OpenAI API, Ollama, Claude subscription, ChatGPT subscription) has an on/off switch in Settings → AI providers. The choice is saved as a `disabled` list in `providers.json`; a missing or empty list means every provider is on, so existing installs behave as before.

## What was built
- **`desktop/providers.ts`**: `enabled(id)`, `setEnabled(id, on)`, `enabled` in every `ProviderStatus`. One guard, `assertEnabled`, runs in `chat()` (on the routed provider), `viaCli()`, `agent()`, `modelList()`/`models()` and `countTokens()` before any fetch, SDK call or spawn, and throws "<name> is turned off. Turn it on in Settings → AI providers.".
- **`desktop/catalog.ts`**: a provider that's off isn't read. Like one no longer set up, it loses its cached list and isn't reported as failed. Ollama is no longer always asked.
- **Settings**: a switch in each card's header, an **Off** badge, a dimmed card with one line saying what off means, and the key/address/prefer/Test controls hidden while off.
- **Rest of the app**: `ready_providers` counts only providers that are on; the assistant note says when its model's provider is turned off.

## Decisions and why
The issue's open questions had no answers, so these defaults were used. The owner can overrule them.
1. **A saved assistant model, run configuration or suite model on a provider that's off is kept**, not cleared. The existing "needs setup" / "not available now" warnings show, the assistant note says the provider is turned off, and a request fails with the off message.
2. **A provider that's off ignores every key it has**: saved keys, `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`, and the Anthropic SDK's own login profile. The key stays where it is and is used again when the provider is turned back on.
3. **The prefer-subscription checkbox shows only when the subscription is set up and on, and the API provider it serves is on.** With the API off the subscription runs those models anyway, so there's nothing to decide; with the subscription off `route()` never uses it. The saved preference is kept.
4. **No change to `desktop/cli.ts`**, which runs the `claude` and `codex` tools. Every caller reaches it through `Providers.viaCli`, which has the guard. Dr Skilz has no other command line.

- **API on, subscription off, no API key**: `route()` now returns the API, and the request fails with the API's own "add a key" error. Today's quiet fallback to the subscription is skipped, because that's what turning the subscription off means.
- **API off, subscription on runs those models on the subscription** (even with a key saved). This is deliberate: the user turned off a transport, not a model family, the subscription is the only way left to run those models, and nothing ever routes *to* a provider that's off. If both are off, the request fails naming the API provider.
- **Turned down**: turning off single models, deleting a key on turn-off, rewriting saved choices, stopping requests already in flight, and environment variables or flags that turn providers off.
