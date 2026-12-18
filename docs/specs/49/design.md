# Design for #49: Suite history: follow-ups to History mode

History mode keeps its layout from #44: the sidebar with the A/B card and Timeline | Files tabs, and the Edit, Review and Tests views. This change adds controls inside those screens, plus two entry points: the score history and the metrics card. The labels below are as the UI will show them.

## Timeline: drag the markers (sidebar, Timeline tab)
```
 ┌ Now                     Matches disk     [A][B] ┐
 │(B) Review of SKILL.md   10:42 · Review   [A][B] │  ← B marker, draggable
 │ ┆  Checkpoint 2         10:30 · Checkpoint[A][B]│  ← shaded: between A and B
 │(A) Commit               09:58 · Commit   [A][B] │  ← A marker, draggable
 └ …                                               ┘
```
- The **A** and **B** markers in the rail show a grab cursor on hover, and a focus ring when focused with Tab.
- **Dragging:**
  - A ghost marker follows the pointer.
  - The row under it gets a dashed outline in the marker's colour (`drop-a` blue, `drop-b` orange, the existing marker colours).
  - Releasing sets the marker. Releasing on the other marker's row swaps A and B.
  - Releasing outside the list, or pressing Escape, cancels.
- **Keyboard:** ↑/↓ move a focused marker one row, and Home/End move it to Now or to the oldest version.
- **Screen readers** hear "Version A, slider, {label}".
- The **A**/**B** buttons on each row, and **Swap**, are unchanged.

## Edit view: editable B (B is now)
```
 A → B  Commit → Now          2 files changed · +5 −2
 SKILL.md  +3 −1                          [✎ Edit this file]
 ┌ A · Commit (read-only)    ┬ B · Now (editable)       ┐
 │ 1  # Invoice extractor    │ 1  # Invoice extractor   │
 │ 2 −Return vendor… as JSON.│ 2 +Return vendor… object.│
 └───────────────────────────┴──────────────────────────┘
```
- **When B is now** and the file exists now, the B column is a live editor with the cursor, typing, selection and undo (Ctrl/Cmd+Z in the editor).
  - The changed lines stay highlighted on both sides, and the alignment spacers keep the lines side by side as you type.
  - The column headings read **A · {label} (read-only)** and **B · Now (editable)**.
  - The counts in the heading line update as you type.
  - The file shows as unsaved, the same as editing on the Edit page. Undo steps appear in History as "edited".
- **When B is a saved version**, the read-only grid stays exactly as today, with headings **A · {label}** and **B · {label}**.
- **Edit this file** stays, and opens the normal editor.

## Review view
```
 Review                                        [SKILL.md ▾]
 ┌ (A) Commit ─────────┐ ┌ (B) Now ────────────┐ ┌ Change ┐
 │ Not reviewed at     │ │ 4.2                 │ │   —    │
 │ this version.       │ │ for Claude Opus 5.5 │ │        │
 │ [Review this version]│ │ · 3 comments        │ │        │
 └─────────────────────┘ │ [Comments (3)]      │ └────────┘
                         └─────────────────────┘
```
States of a side card:
| State | What shows |
|---|---|
| Not reviewed, file in the version | *Not reviewed at this version.* and the **Review this version** button |
| Reviewing | **Reviewing…** (disabled), and a **Stop** link |
| Error | The error text in the card, and the button again |
| Can't start (a review, Optimize or test run is going) | The button is disabled, with the title *Wait for the review to finish* (or *the test run* / *Optimize*) |
| Version gone meanwhile | *That version is no longer in the history.* |
| File not in the version | *{rel} isn't in this version.* (no button) |
| Reviewed, detail saved | The score, *for {target} · N comments* and **Comments (N)** |
| Reviewed, no detail (old or score-history fallback) | The score, *for {target}*, and *Comments weren't saved for this version.* when the list is opened |

**Comments (N)** opens a read-only list under the cards. Each item shows:
- the severity (*Important*, *Worth fixing* or *Minor*);
- the quoted text;
- the comment;
- *Rewrite:* followed by the suggested text, if there is one.

There are no Accept or Reject buttons. The list shows for one side at a time, and clicking the other side's button switches it.

### What moved the score (under the area table)
```
 What moved the score
 Clarity       Say what shape the output has      Failed → Passed   Line 2
 Fit for target Positive instructions             Passed → Failed   Line 1
 Description   Says when to use it                Partly passed 50% → 100%   No single edit: this check looks at the whole file.
```
- There's one row per check that changed, the largest change first.
- **Line N** is a link. It opens the Edit view on that file, scrolls to the row and outlines it for 2 seconds.
- **Empty states:**
  - *Check details weren't saved for A.* (or *for B.* or *for either version.*) followed by *Review it again to see them.*
  - *A and B were reviewed with different setups ({what differs}), so their checks can't be compared.*
  - *No check changed.*

## Tests view
```
 Tests                                   Case folder [All cases ▾]
 Pass rate 60% → 80% ▲20   Cost …   Time …   Flipped 2 better · 0 worse
 A has no test results, so only the other version's are shown.  [Run tests at A]
```
- **Run tests at A** / **Run tests at B** show for each side with no results. In the "Neither version has test results…" state, both show, under the message.
- **Confirm** before a run at a saved version:
  - title: *Run the tests at “{label}”?*
  - detail: *This sends {N} requests to the models in your setups and uses the test cases as they are now. Your files don't change.*
  - buttons: **Cancel** / **Run tests**
  - The scripts confirm follows if the version has `scripts/`, as in a normal run.
- **Running:** the side's area shows *Running tests at A… 3/12* with **Stop**. The Tests page's progress reads *Tests at {label}*. Stopping stores nothing.
- **Case folder:**
  - The select lists **All cases**, then every folder, with parent folders too (`edge`, `edge/long-input`).
  - It's hidden with fewer than two rows.
  - When filtered:
    - The table shows only those cases, and no Trigger tests row.
    - **Flipped** counts only those rows.
    - The hint *Pass rate, cost and time are for all cases.* shows under the figures.
    - With nothing left: *No cases in this folder at A or B.*

## Entry points
- **Review page → Score history:**
  - In the list, each row's **Score** cell is a button. Hovering shows the title *Compare this version with now* and an underline.
  - The dots on the overall chart are buttons too, with a focus ring when tabbed to.
  - Clicking one opens History mode in the Review view, with A set to that version, B set to Now, and that file chosen.
  - A row with no saved version is plain text, titled *No saved version has the text of this review.*
- **Metrics card:**
  - The pass figure (**80%** over *pass*) is a button titled *Compare the tested version with now*.
  - It opens History mode in the Tests view, with A set to the newest version that has test results.
  - It's plain text when no version has results.
- **Already in History mode:** a chip only moves A and switches the view.

## User docs to change
- `docs/design.md`, the History mode bullet. Add:
  - dragging the markers;
  - **Review this version** and **Run tests at A/B** (temporary copy, confirm, the current test cases);
  - **Comments (N)** and **What moved the score**;
  - the editable B side when B is now;
  - the **Case folder** filter;
  - opening from Score history and the metrics card.

  Link to 0049.
- `README.md`, the "Local history" line. Add: "Review or test any old version without touching your files, see which checks moved the score, and edit now beside an old version."
- `docs/decisions/0049-suite-history-follow-ups.md`: new. It records what was built, the owner's answers to Q1 to Q5, and what's not done.
