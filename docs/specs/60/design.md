# Design for #60: Auto-verify test cases

Every change is on the **Tests** page.

## Screens and states

### Suggest more cases button
The button reads, in turn:
- **Suggest more cases**: idle.
- **Suggesting…**: the advisor request.
- **Checking…**: the check request. New rows appear only after it finishes.

The button is disabled while busy, as today.

### Suggested row, Diagnosis column
The status line stays first ("Not run yet", "Running…", "Catches a real gap" or "Passes everywhere: may not add much"). The new check line goes under it, then **Keep** and **Discard**.

| State | Check line | Title (tooltip) | Button |
|---|---|---|---|
| Checked, no problems | ✓ Checked (muted) | — | — |
| Fixed | Fixed by the check (good) | the problems, one per line | **Undo** (small) |
| Problem, no fix | Check found a problem (warn) | the problems | — |
| Fix undone | Original kept (muted) | the problems | — |
| Check failed | Not checked (warn) | the error | **Check again** (small) |
| Diagnosed early in a run | the `TEST` badge and summary, as a button that opens the Why tab | — | — |

```
Suggested  Two invoices  Nothing checks more than one invoice. · 4 runs
           Not run yet
           Fixed by the check  [Undo]
           [Keep] [Discard]
```

### Suggestion inspector, Why tab
Below "Why it was suggested" and "What the last run showed":

**What the check found**
- `ok`: "No problems found."
- `fixed`:
  - the problems as a bullet list;
  - "The check changed the case:" and a diff (`pre.diff`, `-` and `+` lines as on the Diagnosis tab);
  - **Undo the fix**.
- `flagged`: the problems, then "The check couldn't fix it. Edit it on the Case tab, or discard it."
- `undone`: the problems, then "You kept the advisor's original."
- `unchecked`: "Couldn't check this case: {error}", then **Check again**.

**What the run showed** appears only after an early diagnosis:
- the `TEST` badge and summary, and the per-setup groups, as on a kept case's Diagnosis tab;
- the suggested change as a diff;
- **Use the fixed case**, when there is a fix.

### Live panel
- Running: `Live · All cases · 7 of 14 runs`. Once something is skipped: `Live · All cases · 7 of 12 runs · 2 skipped`.
- Paused: `Live · All cases · Paused for your choice`. The progress bar holds its value. **Stop** stays in the panel, but the dialog covers it, so it can't be clicked: stopping is done from the dialog.

### The dialog during a run
```
“Blank” looks like a bad test

Answers without an invoice can't name a vendor, so the check is too strict.
3 of its runs haven't started yet.

[Stop the run]   [Run them all]   [Skip this case]
```
- **Skip this case** is the primary button and has focus.
- Esc or a click outside the dialog means **Stop the run**.
- The runs already started finish while the dialog is open.

### Result cell and Runs tab for a skipped case
- **Cell:** the pass rate over the runs that completed, or "—" if none did. Its title reads "2 runs skipped: the test looked wrong".
- **Runs tab:** under that setup, the muted line "2 runs were skipped because the test looked wrong."
- **Diagnosis column**, for a kept case: TEST and the summary, as today. **Apply & rerun this case** works.

### Cost hint (under the table)
"Judging rubrics, checking suggested cases and diagnosing failures (after a run, or early when a test looks wrong) use the assistant's model; that cost isn't counted in the cost per run."

## User docs (`docs/design.md`)
- **Scoped runs:** if a case fails twice early in a run, and a quick diagnosis says the test is wrong while runs of it are still waiting to start, the run pauses and asks: **Skip this case**, **Run them all** or **Stop the run**. A run that skipped a kept case doesn't update the skill's metrics.
- **Diagnosis:** a case can be diagnosed early, during the run. A skipped case keeps that diagnosis, and it isn't diagnosed again.
- **Test advisor:** suggestions are checked by the assistant's model before they appear. Fixes show as **Fixed by the check**, with a diff and **Undo**. A failed check shows **Not checked**, with **Check again**.
- **Cost:** checking and early diagnosis use the assistant's model and aren't counted in the cost per run.
