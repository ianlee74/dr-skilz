# Design for #38: Optimize

All changes are on the **Review** page, in the controls row under the lede and the status line below it. Nothing else on the page moves.

## Screens and states

### Idle (a file is open)
```
Written for [Claude Haiku 5.5 ▾]  [Review again]  [Optimize]
Stop at score [    ]  Max minutes [    ]  Max cost ($) [    ]
```
- **Optimize** is a normal button. Review stays the primary button.
- The limit fields are small number inputs (`.field inline`), on a second row under the buttons that wraps on narrow panes. Placeholders: `off`.
- Field titles (tooltips):
  - Stop at score: "Stop when the overall score reaches this (1–5)"
  - Max minutes: "Stop after this many minutes"
  - Max cost ($): "Stop after spending this much"
- If the reviewer model has no price, **Max cost ($)** is disabled and its title reads "The reviewer model has no price, so a cost limit can't be kept".
- **Invalid value**: the field gets a red outline (`aria-invalid="true"`) and Optimize is disabled, with the title "Fix the highlighted limit first".

### Running
```
Written for [disabled]  [Optimizing…](disabled)  [Stop]
Stop at score [4.5]  Max minutes [10]  Max cost ($) [2]   (disabled)
Optimizing · pass 3 · score 3.2 → 4.1 · 2m 14s · $0.84
```
- The Optimize button is replaced by **Stop**, styled as the primary button so it stands out.
- The Review button reads **Optimizing…** and is disabled. "Written for", the limit fields and **Accept all N fixes** are disabled.
- The status line (`.optimize-status`, muted text, `aria-live="polite"`) updates after each pass and each second. Before the first pass finishes: `Optimizing · pass 1 · score — · 12s · $0.05`.
- The scorecard, summary, Score history and comments below refresh after each pass, as they do after a manual review.

### Running, seen from another page
On another page of the same file (Edit, Run, History…), the run continues. The sidebar's **Review** nav button shows a small accent-coloured dot (`.optimizing`, title "Optimize is running"). Stop and the progress line are on the Review page only.

### Stopping (after Stop is pressed)
```
[Optimizing…](disabled)  [Stopping…](disabled)
Stopping after the requests in progress…
```

### Stopped
The status line becomes the end message and stays until the next Review or Optimize:
```
Optimize stopped: reached the target score of 4.5. 3 passes · 3.2 → 4.6 · 4m 02s · $1.20
```
Reason texts:

| Reason | Text after "Optimize stopped: " |
|---|---|
| target | reached the target score of {target} |
| no-fixes | no fixes left to apply |
| no-gain | the score stopped improving |
| max-passes | reached 20 passes |
| time | reached the {n}-minute limit |
| cost | reached the {money} cost limit |
| cost-unknown | a request's price is unknown, so the cost limit can't be kept |
| stopped | you stopped it |
| changed | the file changed during the run |
| switched | you switched to another file |
| setup | the target or reviewer model changed |

- **Error**: the existing red error paragraph shows the review error, and the status line reads `Optimize stopped after an error. 2 passes · 3.2 → 3.9 · 1m 40s · $0.61`.
- Use "1 pass" in the singular and "0 passes" when none finished. The score part is left out when no pass finished.
- Durations: `45s`, `2m 14s`, `1h 03m`.

## User docs
- `docs/design.md`, Review section: add an **Optimize** bullet after "Accept all N fixes". It should cover:
  - the loop and the order of its checks;
  - the stop reasons and the hard limit of 20 passes;
  - that Stop and the limits act before the next request and can be passed by one parallel batch;
  - one History step per pass;
  - stopping, rather than locking, when the file changes or the user switches files;
  - limits kept in local storage, and no CLI command.
- `docs/decisions/0038-optimize.md`: what was built, with each default chosen and the choices turned down. Those are: cancelling requests (no abort path), locking the editor, one checkpoint for the whole run, asking the model to fix comments that have none, and Settings-page limits.
- There's no separate user guide in the repo, so nothing else changes.
