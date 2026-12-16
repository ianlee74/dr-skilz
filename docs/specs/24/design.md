# Design for #24: Fix zoom

No new screens, controls or labels. This changes what zoom scales.

## Labels (unchanged)
| Where | Label | Shortcut |
|---|---|---|
| View menu | Zoom In | CmdOrCtrl+= (also CmdOrCtrl++) |
| View menu | Zoom Out | CmdOrCtrl+- |
| View menu | Reset Zoom | CmdOrCtrl+0 |
| Gesture | Ctrl+wheel (⌘+wheel on macOS) over the document | — |

## What scales
| Part of the window | Scales with zoom? |
|---|---|
| Edit view document, Rendered (`#write`) | Yes, ×1.2 per step, −3..+4 |
| Edit view document, Source (`#source`) | Yes |
| Images, tables, code and Mermaid fences in the document | Yes (they are inside `#write`) |
| Title bar, menu button, window controls | No |
| Sidebar (file tree) | No |
| Crumbs bar, "changed on disk" notice, find bar | No |
| Review margin bubbles, dots and popover (#22) | No, but they stay lined up with their marks |
| Assistant panel | No (default; the owner can override) |
| Settings, model catalog, profiles | No |
| Skill switcher, dialogs, confirmations | No |
| Review, Tests, Cost and History views | No |
| Print, Export PDF, Export HTML | No, always 100% |

## States
- **Level 0 (default):** document at 100%.
- **Levels +1..+4:** document text grows by ×1.2 per step. The column stays at least 640 visual px wide (capped at the article width) and at least 75% of it.
- **Levels −1..−3:** document text shrinks.
- **Outside the Edit view, or with Settings open:** the keys and menu still change the stored level. Nothing visible changes until the Edit view shows again. The wheel does nothing.
- **At a limit (+4 or −3):** a further Zoom In or Zoom Out does nothing.

## User docs
None. `README.md` and `docs/design.md` don't mention zoom today, and the labels and shortcuts are unchanged.
