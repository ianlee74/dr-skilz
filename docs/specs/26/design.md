# Design for #26: Copy to clipboard error

There are no new screens or controls. The two existing Copy buttons now work and show their state.

## Assistant panel: snippet bar
The bar reads, from left to right: file or language label, then **Replace {file}** or **Insert**, then the Copy icon button.

| State | Icon | `title` / `aria-label` | How long |
|---|---|---|---|
| Normal | Copy (lucide `Copy`, 14px) | Copy | — |
| Copied | Check (lucide `Check`, 14px) | Copied | 1.5s, then Normal |
| Failed | Copy (unchanged) | Copy | — (the banner below shows) |

Only the snippet you clicked changes. The other snippets in the reply stay Normal.

## Rendered editor: code-block header
The header shows the language name on the left and a text button on the right. Mermaid blocks have no header and no button, as today.

| State | Button text | How long |
|---|---|---|
| Normal | Copy | — |
| Copied | Copied | 1.5s, then Normal |
| Failed | Copy (unchanged) | — (the banner below shows) |

Clicking the button doesn't select the block and doesn't switch to Source. Double-clicking the rest of the fence still opens its source, as today.

## Failure banner
The existing `.notice` banner below the title bar, with its **Dismiss** button:

> Couldn't copy to the clipboard. Select the text and press Ctrl+C.

On macOS the message ends "…press ⌘C." instead. No raw error text (such as `NotAllowedError…`) is shown.

## User docs
- `README.md` line 11: change "writes snippets you can insert or apply" to "writes snippets you can insert, apply or copy".
- `docs/design.md` line 36: change "**Snippets in the assistant panel** you can insert or apply." to "**Snippets in the assistant panel** you can insert, apply or copy."

The build step makes these two wording changes (plan step 7).
