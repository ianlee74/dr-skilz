# Design for #53: Review suggestions Fix button

All the changes are in the review comment **bubble**. The bubble appears in the editor's right-hand margin, in the narrow-margin popover and in the "Not shown here" list. The Review page changes in one place only: a title on "Accept all N fixes".

## Screens and states

### Checked fix (unchanged)
```
Important
Say what shape the JSON has.
┌──────────────────────────────────────────┐
│ Return vendor, date and total as one     │
│ JSON object.                             │
└──────────────────────────────────────────┘
[Accept]  [Reject]  [Discuss]
```
**Accept** is the primary button.

### Unchecked fix (new)
```
Worth fixing
Name what it extracts in the title.
Not checked
┌──────────────────────────────────────────┐
│ # Invoice field extractor                │
└──────────────────────────────────────────┘
Checking didn't confirm it fixes this problem.
[Accept]  [Reject]  [Discuss]
```
- **Not checked** is a small outlined tag (`.unchecked`) in the warn colour, just above the rewrite. Its title (tooltip) reads "This fix wasn't checked against the checklist. Accepting it may lower the score."
- The reason is shown as the hint line (`.hint`) under the rewrite. The reasons are listed in the table in `spec.md`.
- **Accept** is a plain (non-primary) button, so the checked and unchecked kinds look different at a glance.

### No fix yet (new)
```
Minor
Say when not to use it.
[Write a fix]  [Reject]  [Discuss]
```
- **Write a fix** is the primary button. It is shown for open comments, for "About the whole file" comments and for "Appears more than once" comments.
- **Busy:** the button reads **Writing a fix…** and is disabled. Reject and Discuss stay enabled.
- **Done:** the bubble turns into the *Unchecked fix* state, with the reason "Written on request; not checked by the reviewers." (or the unfinished or code-check reason).
  - A general or repeated comment now has a quote that appears once, so it moves out of "Not shown here" into the margin beside its line.
- **Failed:** the hint reads "Couldn't write a fix: {error}" and the button reads **Try again**.
- **Nothing usable:** the hint reads "No fix that fits the file came back. Try again, or edit it by hand." and the button reads **Try again**.
- **During a Review or Optimize run:** the button is disabled, with the title "Wait for the review to finish".

### Already changed (unchanged)
Reject and Discuss only, with the hint "Already changed".

### Hints in "Not shown here"
- "Appears more than once: edit it by hand" becomes **"Appears more than once: write a fix or edit it by hand"**.
- "About the whole file" and "Switch to Source to see this text." are unchanged.

### Review page
- **Accept all N fixes** counts checked fixes only. When any open comment has an unchecked fix, the button's title reads **"Applies the checked fixes only"**. The button still shows only when N > 1.
- The comment list, its statuses and the scorecard are unchanged.

### History
- Accepting a checked fix: "accepted review comment" (unchanged).
- Accepting an unchecked fix: **"accepted review comment (not checked)"**.
- Each is one step, by the assistant, and can be undone.

## User docs (`docs/design.md`)
- **Line 47, the score guarantee:** "accepting a suggested fix never lowers it" becomes "accepting a **checked** fix never lowers it".
- **Line 53, "Fixes are checked twice before they're offered":** add a sentence. "A fix the checking drops is still shown, labelled **Not checked** with the reason, so every comment can be fixed. Accept all and Optimize never apply it, and accepting it means the next review judges the file again."
- **Line 55:** "Accept all N fixes" applies every checked fix at once.
- **Line 56, Optimize:** "when no open comment has a fix" becomes "when no open comment has a checked fix".
- **Line 59, comments in the editor:** Accept applies the rewrite, whether checked or labelled **Not checked**. **Write a fix** appears on a comment with no rewrite. It sends one request for a fix, which is shown as Not checked before anything changes.
- **Line 173, milestone 6:** "Comments with checked fixes, and unchecked ones labelled".
- **README:** no change. It already says comments can be accepted, rejected or discussed.
