# Design for #34: Test notes beside eval cases

These screens appear only on the Edit page, while the workspace's evals file (`evals/cases.yaml`, or `<prompt>.evals.yaml`) is open in Source mode. Other files look exactly as they do today.

## Crumbs
- After the `Source` / `Rendered` label is a toggle button labelled **Notes (N)**, where N is the number of notes (cases plus triggers). It starts pressed. Pressing it hides or shows the notes.
- When the YAML is invalid, the label reads **Notes (!)**.
- When the file also has open review comments, the existing **Comments (N)** button appears too. While comments are shown, the review margin replaces the notes margin.

## Wide editor (760px or wider)
A 280px right-hand margin, the same as the review margin from #22, labelled for assistive tech as "Test notes".

```
┌───────────────────────────────────────────┬──────────────────────────────┐
│ cases:                                    │ Notes · 3 cases, 4 triggers  │
│   - name: Refund request                  │                       [Hide] │
│     input: |                              │ Each case runs 3 times on    │
│       I bought it 3 days ago, can I get…  │ each of 2 setups. Text checks│
│     expect:                               │ ignore case and extra spaces.│
│       includes: [refund, 7 days]          │ ┌──────────────────────────┐ │
│       excludes: [guarantee]               │ │ REFUND REQUEST  (active) │ │
│       rubric: Apologises once and gives…  │ │ Sends “I bought it 3 days│ │
│                                           │ │ ago, can I get my money  │ │
│                                           │ │ back?” Passes when the   │ │
│                                           │ │ answer contains “refund” │ │
│                                           │ │ and “7 days”, it never   │ │
│                                           │ │ says “guarantee” and a   │ │
│                                           │ │ judge model agrees with  │ │
│                                           │ │ the rubric “Apologises…”.│ │
│                                           │ │ [Explain]                │ │
│   - name: Empty                           │ └──────────────────────────┘ │
│     input: ""                             │ ┌──────────────────────────┐ │
│                                           │ │ EMPTY               ⚠ 2  │ │
│                                           │ │ Sends “”.                │ │
│ triggers:                                 │ └──────────────────────────┘ │
│   - prompt: Can I return my shoes?        │ ┌──────────────────────────┐ │
│     should: use                           │ │ TRIGGER: USE             │ │
│                                           │ │ Checks that a model      │ │
│                                           │ │ choosing among this ski… │ │
│                                           │ └──────────────────────────┘ │
└───────────────────────────────────────────┴──────────────────────────────┘
```

**Head**, which stays at the top of the margin:
- `Notes · N cases, M triggers` and a **Hide** button.
- The shared sentences, in muted text:
  - `Each case runs R times on each of C setups.` (or `… on <model>.` when there are no configs)
  - `Text checks ignore case and extra spaces.`
  - `Tools and mocks run on the Anthropic API only.`
- Suite warnings, each starting with "⚠". For example: `⚠ All trigger tests say use: add some that should skip, so over-triggering is caught.`

**Bubble** (one per case or trigger, lined up with the item's first line, never overlapping):
- **Collapsed** (the default):
  - the title: the case name, or `Trigger: use` / `Trigger: skip`
  - the note clamped to 2 lines
  - a `⚠ N` badge in the warning colour when there are warnings
- **Active** (after a click):
  - the full note: Sends…, Passes when…, then the tools clause
  - each warning on its own line in the warning colour, starting with "⚠", for example `⚠ No checks: this case always passes.`
  - **Explain**

  The active bubble has the active outline and sits level with its item. The item's lines in the editor get a soft background (`eval-span active`). Clicking anywhere else collapses it again.

**Margin states:**
- **Invalid YAML**: no bubbles. The head shows `Notes`, the error in the warning colour (for example, `cases.yaml: Missing closing "quote`), and then `Notes come back when the file is valid YAML.` This appears once typing has paused for 300ms.
- **No cases or triggers**: the head reads `Notes · 0 cases, 0 triggers`, with no bubbles.
- **Rendered mode**: the head shows only `Switch to Source to see a note beside each case.`
- **Hidden**: no margin. The **Notes (N)** toggle is unpressed.

## Narrow editor (under 760px, including the default 1280px window with the assistant open)
- A 28px gutter of dots replaces the margin, one dot per note, level with its item. A dot is in the accent colour, or the warning colour when its note has warnings.
- Each dot's tooltip and accessible name is `<title>: <first 60 characters of the note>`.
- Clicking a dot opens its full (active) bubble as a popover beside the gutter, never over the assistant. Clicking outside closes it.
- At the top of the gutter is a small **head button**, labelled for assistive tech as `Notes info`. It shows:
  - `!` when the YAML is invalid
  - the number of suite warnings when there are any
  - `i` otherwise

  Clicking it opens a popover with the head content: the shared sentences and suite warnings, or the error and `Notes come back when the file is valid YAML.`, or the Rendered-mode hint.
- With invalid YAML, the gutter shows no dots, only the `!` head button.

## Explain
- Clicking **Explain** opens the assistant panel if it is hidden. It fills in the question box with the following text, and puts the cursor at the end:

  ~~~text
  Explain this test case from evals/cases.yaml and how I could make it better:

  ```yaml
    - name: Refund request
      input: |
        …
  ```

  ~~~
- Nothing is sent until the person presses Enter. For a trigger, the first line reads `Explain this trigger test from evals/cases.yaml and how I could make it better:`.

## User docs
- **`docs/design.md`, Testing section**: add a bullet. It should say:
  - With the tests file open, each case and trigger has a **note** beside it in plain words: what it sends, how it passes (a judge model scores the rubric), and which tools are mocked.
  - Rules shared by every case (runs and setups, text checks ignoring case and spacing, tools only on the Anthropic API) are shown once at the top.
  - Notes warn about certain mistakes: no checks, an empty input, text that is both required and forbidden, unused mocks, and trigger tests that are all use or all skip.
  - Code writes the notes, with no model call, and they update as you type.
  - Click a note to see it in full and to use **Explain**, which hands the case to the assistant.
  - Narrow editors show a gutter of dots instead.
  - The assistant knows the format and how to write good cases.
- **`README.md`, the Tests bullet**: add "Open the tests file to see a plain-English note beside each case and trigger, and ask the assistant to explain or improve one."
