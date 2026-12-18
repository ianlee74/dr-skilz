# Design for #45: Disable AI providers

## Where
Settings → **AI providers**. There are five provider cards. Each one gets a switch, and nothing else on the page moves.

## Provider card

### Header
`<strong>{name}</strong>`, then the badge, then the switch at the right end of the header.

- The switch is a checkbox styled as a toggle (`label.switch > input[type=checkbox]`).
  - Accessible name: **Use {name}**, e.g. "Use Anthropic API", "Use Ollama (on this computer)", "Use ChatGPT subscription (Codex)".
  - Title: "Turn off to stop Dr Skilz using this provider".
  - It is disabled while the card's action is running (`busy`).
- Gated cards keep the "Not yet available" badge and get no switch.

### States

| State | Badge | Body |
|---|---|---|
| On, set up | **Ready** (green); Ollama: **Local** | As today: note, key or address field, prefer checkbox (see below), Test connection. |
| On, not set up | **Not set up** | As today. |
| Off | **Off** (muted) | The card is dimmed (`.provider.off`). It shows only the off line, plus the key hint if one is saved. Key field, address field, prefer checkbox and Test connection are hidden. |
| Switching | unchanged | The switch is disabled until the new status returns. An error shows in the card's status line in red. |

Off line, one per kind:
- API: "Turned off. Dr Skilz won't send requests to it or list its models, and ignores its key. Your saved key is kept."
- When the key comes from the environment: "Turned off. Dr Skilz won't send requests to it or list its models, and ignores {ENV_VAR} from the environment."
- Ollama: "Turned off. Dr Skilz won't contact Ollama at {url} or list its models."
- Subscription: "Turned off. Dr Skilz won't run {Claude Code|Codex}, even for {Claude|OpenAI} models without an API key."

### Prefer-subscription checkbox
It shows when the subscription is **on**, **set up**, and the API provider it serves is **on**. The text is unchanged.

When the served API is off, the checkbox is replaced by this note on the subscription card:

"{Claude|OpenAI} models run here because the {Anthropic|OpenAI} API is turned off."

## Assistant model list (top of the page)
- Options for a provider that's off are disabled, as options for a provider that isn't set up are today.
- A model counts as available if its API provider is usable, or if a subscription that serves it is usable. Usable means set up, on, and not gated.
- A selected model that is no longer available stays selected. It keeps the existing "(not available now)" suffix when it has dropped out of the catalog.

## Models section
- After the refresh that runs when the switch changes, unprofiled models of a provider that's off leave the list. Profiled models stay listed, with their prices.
- "Set up a provider above to see all its models." shows when no provider other than Ollama is usable.

## Assistant panel
When the assistant's model belongs to a provider that's off, and no subscription that's on serves it, the note reads:

"The assistant runs on {model name}, but its provider is turned off in Settings." [Open settings]

Otherwise the existing notes are unchanged.

## User docs
- `docs/design.md`, AI providers section, new bullet: "Each provider can be **turned off** in Settings → AI providers. A provider that's off gets no requests, isn't asked for models and isn't used as a fallback, and keys found in the environment are ignored. Its saved key and address are kept for when it's turned back on. All providers are on by default."
- `README.md`, in the Settings → AI providers paragraph, add: "Any provider can be turned off there. Dr Skilz then stops using it and stops listing its models, without forgetting its key."
