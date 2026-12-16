# Design for #27: Review meter misalignment

## Screen
Review page → scorecard. No new screens, controls or labels.

## States
| State | Before | After |
|---|---|---|
| Area score 4–5 (green) | Filled and empty blocks aligned | Unchanged |
| Area score 3 (yellow) | Filled blocks 10px below the grey blocks | Aligned with the grey blocks |
| Area score 1–2 (red) | Filled blocks 10px below the grey blocks | Aligned with the grey blocks |
| Overall score green | Number at the top of its column | Unchanged |
| Overall score yellow / red / "—" | Number pushed 10px down | Same position as green |
| "The file changed since this review." | 10px gap above, yellow text | Unchanged |
| Review error message | 10px gap above, red text | Unchanged |

## Labels
Unchanged: area names, notes, "out of 5 for {model}", the meter's `aria-label` "{n} out of 5".

## User docs
No change. `README.md` and `docs/design.md` describe the scorecard without its layout.
