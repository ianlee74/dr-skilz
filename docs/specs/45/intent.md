# Intent for #45: Disable AI providers

The owner posted this intent on the issue. Nobody has answered its open questions yet, so the answers below are the defaults this spec uses. The owner can overrule any of them in review.

## Summary
Add a per-provider on/off setting on the **AI providers** settings page, so the user can stop Dr Skilz from using any provider: Anthropic API, OpenAI API, Ollama, the Claude subscription (Claude Code) and the ChatGPT subscription (Codex).

## Type
Feature. No provider can be turned off today. That was a design choice, not a defect, and the issue asks for a new option users can see.

## Problem
Every provider counts as available whenever it can be reached:
- `Providers.status()` always returns all five providers.
- Ollama is always `configured: true`, and every catalog refresh asks it for models (`SOURCES.filter((s) => s === "ollama" || ready(s))`). On machines without Ollama, each refresh wastes a request.
- `route()` quietly sends Claude or OpenAI requests to the Claude Code or Codex subscription in two cases: the CLI is installed and there's no API key, or the model exists only on the subscription.
- An API key set in the environment always counts as configured.

The user wants to opt out of a provider even when it can be reached. Examples: don't use the Codex subscription, ignore `OPENAI_API_KEY`, skip Ollama. A disabled provider is not used for requests, not listed as ready, and not asked for models.

## Acceptance
- Every provider card has an on/off control, and the choice survives a restart.
- All providers are on by default, so nothing changes for current users.
- A provider that's off:
  - shows as off on its card;
  - can't have its models picked in the assistant-model list;
  - isn't asked for models when the catalog refreshes;
  - is never picked by `route()`. A subscription that's off is never used as a fallback.
- A request to a provider that's off fails with a clear message. It doesn't fall back silently to another provider.
- Turning a provider back on restores it without re-entering its key or URL.

## Open questions and the answers used
1. **The current default model, or a run configuration, belongs to a provider that's off.** It is kept, not cleared. The app shows the warnings it already shows for a provider that isn't ready. The assistant note says the provider is turned off. A request to it fails with "… is turned off in Settings → AI providers."
2. **An API key that comes from an environment variable.** A provider that's off ignores every key it has: saved keys, environment variables (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) and the Anthropic SDK's own login profile. The key itself stays where it is, and turning the provider back on uses it again.
3. **The "prefer subscription" checkbox.**
   - The checkbox shows only when the subscription is on, set up, and its API provider is also on.
   - With the API provider off, the subscription runs those models anyway, so the checkbox has nothing to decide.
   - With the subscription off, `route()` never uses it.
   - The saved preference is kept, so it comes back when both are on again.
4. **The CLI (`desktop/cli.ts`).** `desktop/cli.ts` is not a Dr Skilz command line. It is the module that runs the `claude` and `codex` tools for the subscriptions. Dr Skilz has no other command line. Every subscription request goes through `Providers.viaCli`, which checks the setting, so nothing else needs it.
