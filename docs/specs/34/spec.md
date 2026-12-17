---
issue: 34
type: Feature
risk: medium
files_touched:
  - src/evals.ts
  - src/editor.ts
  - src/raw.ts
  - src/rich.ts
  - src/assistant.ts
  - src/app.tsx
  - src/style.css
  - tests/evals.test.mjs
  - tests/assistant.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - README.md
---

# Spec for #34: Add guidance on eval cases

## Goal
Make eval cases readable and teachable. When the workspace's evals file is open (`evals/cases.yaml`, or `<prompt>.evals.yaml` for a prompt), every case and every trigger gets a plain-English note in the editor's right-hand margin. The note says what the test sends, how it is graded and what it mocks, and warns about obvious mistakes. Code writes the notes from the YAML without calling a model, and they update as you type. The assistant also learns the evals format and how to write good cases. Each note has an **Explain** button that hands the case to the assistant.

## Scope
- A pure explainer in `src/evals.ts` that turns the evals file's text into notes, each with its line range in the file.
- A position-based way for the editor to mark line ranges and report where they are on screen (`src/editor.ts`, `src/raw.ts`, and a stub in `src/rich.ts`).
- A **Test notes** margin in the editor for the evals file only. It reuses #22's margin layout (`stack`, the 280px margin, and the gutter of dots below 760px), with a **Notes (N)** toggle in the crumbs.
- An **Explain** button on each note that fills in the assistant's question box without sending it, as Discuss does.
- Evals knowledge and writing guidance in the assistant's `ROLE`.
- Docs: the Testing section of `docs/design.md`, and `README.md`.

## Non-goals
- Notes written by a model. The only model involvement is **Explain**, which the person sends themselves.
- A separate "readable view" or toggle for the YAML. The Tests page case cards stay as they are.
- Notes for the `tools:`, `mocks:`, `configs:` or `runs:` blocks themselves. Their effect appears in the case and trigger notes.
- A full linter or quality score for cases, including any judgment of whether a rubric is "vague". Only the certain, code-checkable warnings listed below are in scope.
- Notes in Rendered mode, or for any YAML file other than the workspace's evals file.
- Editing cases from the margin. Notes are read-only, apart from Explain.
- Keeping the Notes toggle across restarts. It lives in memory and starts on.

## Behaviour

### Explainer (`src/evals.ts`)
New exports:

```ts
export type Note = {
  id: string;            // "note:case:<i>" or "note:trigger:<i>"; i is the item's index in the YAML list
  kind: "case" | "trigger";
  title: string;         // case name ("Case 3" when unnamed, same as parseSuite), or "Trigger: use" / "Trigger: skip"
  text: string;          // the plain-English note
  warnings: string[];    // obvious problems, each one sentence
  line: number;          // 1-based first line of the list item
  endLine: number;       // 1-based last non-blank line of the list item
};
export type Explained = { notes: Note[]; head: string[]; warnings: string[]; error?: string };
export function explainSuite(text: string, o?: { kind?: "skill" | "prompt" | "folder"; skill?: { name: string; description: string }; model?: string }): Explained;
export function explainCase(c: Case, suite: Suite, kind?: "skill" | "prompt" | "folder"): { text: string; warnings: string[] };
export function explainTrigger(t: Trigger, suite: Suite, o?: { kind?: "skill" | "prompt" | "folder"; skill?: { name: string; description: string } }): { text: string; warnings: string[] };
```

- `explainSuite` first calls `parseSuite(text)`. If that throws, it returns `{ notes: [], head: [], warnings: [], error: <the message> }`.
- The **head** holds the sentences that would be the same in every note. They are shown once, at the top of the margin, so the bubbles stay short enough to sit level with their items:
  - `Each case runs R times on each of C setups.` When there are no configs, it reads `Each case runs R times on <model>.`, where `model` is the model the Tests page falls back to (`w.target ?? s.assistantModel`). Without `model`, it reads `on the default model`.
  - `Text checks ignore case and extra spaces.` This appears when any case has equals, includes or excludes, and matches `norm` in `grade`.
  - `Tools and mocks run on the Anthropic API only.` This appears when the suite declares tools or any mock exists. The message is exactly what `parseSuite` throws, so it starts with `cases.yaml:`.
- Otherwise it walks the `parseDocument` nodes itself, using `LineCounter` for line numbers. It doesn't pair items with `parseSuite`'s arrays by index, because `parseSuite` drops triggers without a string prompt. Each item in `cases:` gets one note, and so does each item in `triggers:`. Each item is normalised the same way `parseSuite` normalises it, by a shared helper, so the note can't disagree with what runs. Lines come from the item node's range, so CRLF line endings and a BOM don't shift them.
- An empty file, or one without `cases:`/`triggers:`, gives no notes and no error.

**Case note** (`explainCase`). Its sentences, in order, appear only when they apply:
1. **Sends**: `Sends “<first line of input>”` (cut at 80 characters with "…"), followed by ` (N lines)` when the input has more than one line.
2. **Passes when**: a list joined with commas and "and":
   - `equals`: `the whole answer is “X”`
   - `includes`: `the answer contains “A” and “B”`
   - `excludes`: `it never says “C”`
   - `rubric`: `a judge model agrees with the rubric “R”` (R cut at 160 characters)

   Example: `Passes when the answer contains “refund” and “7 days”, it never says “guarantee” and a judge model agrees with the rubric “Apologises once and gives the next step”.`
3. **Tools**: one clause for each tool the run offers in mocked mode that needs a mock (`web_fetch` and declared tools, from `toolNames(suite, kind)` minus `read_file`/`run_script`), plus any tool that a case or suite mock names:
   - The case has a mock for the tool: `lookup_order: this case's mock (when id is "99") returns an error “Order not found”`. Case mocks come before suite mocks, and the first match wins, as in `mockFor`.
   - Only the suite has one: `web_fetch: the suite's default mock`.
   - Both have one: `lookup_order: this case's mock, then the suite's`.
   - Neither has one: `web_fetch has no mock, so a call gets a tool error`.

**Case warnings** (each shown under the note):
- No equals, includes, excludes or rubric: `No checks: this case always passes.` (`grade` returns no checks, and `runResult` passes an empty list.)
- An empty or blank input: `The input is empty: the model gets a blank request.`
- The same text, after normalising, in both includes and excludes: `“X” is both required and forbidden, so this case can never pass.`
- A case mock for a tool that isn't offered: `The mock for X is never used: no tool by that name is offered.` This uses the same wording as `toolNotes`.

**Trigger note** (`explainTrigger`):
- `use`: `Checks that a model choosing among this skill and 8 others picks this skill for “<prompt>”.`
- `skip`: `Checks that a model choosing among this skill and 8 others picks another skill, or none, for “<prompt>”.`
- Then: `Each run is one pick.` The run count is in the head.

The 8 is the length of `DECOYS`, minus 1 when a decoy has the skill's name. The number is computed, not hard-coded.

**Trigger warnings**:
- The item has no prompt string: `This trigger has no prompt, so it is skipped.` (`parseSuite` drops it.)
- `should` is present and isn't `use` or `skip`: `should: “X” isn't use or skip, so it counts as use.`
- The kind is `prompt`: `Prompts don't run trigger tests; only skills do.`
- A skill whose `skill.description` is empty: `Trigger tests need a description in SKILL.md's frontmatter to run.`

**Suite warnings** (`Explained.warnings`, shown in the margin head):
- There are two or more triggers and all are `use`: `All trigger tests say use: add some that should skip, so over-triggering is caught.`
- There are two or more triggers and all are `skip`: `All trigger tests say skip: add some that should use the skill.`
- Every line from `toolNotes(suite, kind)` for suite-level mocks. Case-level ones appear on their case.

### Editor controller (`src/editor.ts`, `src/raw.ts`, `src/rich.ts`)
- Add `export type Span = { id: string; line: number; endLine: number; active: boolean }`, and two methods on `Controller`:
  - `spans(list: Span[]): void` replaces every span, and `[]` clears them.
  - `spanAnchors(): Anchor[]` returns each span's top (from its first line) and bottom (from its last line) in client pixels. It uses the same viewport fallback as `anchors()`.
- `raw.ts` keeps spans in their own `StateField`, separate from review marks and search highlights. Each spanned line gets a line decoration with the class `eval-span`, plus `active` on the active span. Line numbers are clamped to the document. Between `spans()` calls, positions follow edits through `map(tr.changes)`, and a set of spans fires `moved`.
- `rich.ts` implements both methods as no-ops: `spans` does nothing and `spanAnchors` returns `[]`.
- Span ids start with `note:`. They are never passed to `pick` and never go through `pickComment`'s `Number(id.slice(1))`.

### App (`src/app.tsx`, `src/style.css`)
- **Which files**: notes apply only when `relOf(w, d) === evalsRel(w)`.
- **When notes update**: notes come from `explainSuite(d.text, { kind: w.kind, skill: frontmatter(<SKILL.md text>), model: w.target ?? s.assistantModel })`. They are derived on the same 300ms debounce as review marks (`scheduleMarks`/`applyMarks`), and the result is memoised on the text. So notes, the error state and the spans all change together, at most 300ms after typing stops. Until then the previous result stays on screen. That's the only time a note can lag the text, which keeps the margin from flashing an error at every keystroke. `applyMarks` calls `ctl.spans(...)` while the notes margin is showing, and `ctl.spans([])` otherwise.
- **Crumbs**: for the evals file, a **Notes (N)** toggle appears next to the Source/Rendered label, where N is the number of notes. It is pressed (`aria-pressed`) while notes are shown, starts on, and lives in memory as `showNotes`.
- **Wide pane (760px or more)**: a margin with `role="complementary"` and `aria-label="Test notes"` and the classes `review-margin notes`.
  - **Head**: `Notes · N cases, M triggers`, with a **Hide** button. Under it are the `head` sentences in muted text, then the suite warnings.
  - **Bubbles**: one per note (`.bubble.note`), lined up with its item's first line using `stack`.
  - **Collapsed bubble**: every bubble is collapsed unless it is active, because every item gets a note and full bubbles would push each other far below their items. A collapsed bubble shows the title, the note text clamped to 2 lines with an ellipsis, and, when there are warnings, a `⚠ N` badge in the warning colour.
  - **Active bubble**: the full note text, each warning on its own line starting with "⚠", and an **Explain** button. `stack` keeps the active bubble level with its item, as in #22.
- **Narrow pane (under 760px)**: a gutter of dots (`.review-dot.note`, in the warning colour when the note has warnings). A dot opens its full bubble as a popover. The popover behaves exactly as it does for review comments.
  - **Head button**: a button at the top of the gutter (`.review-more.notes`, labelled `Notes info`) opens a popover with the head content, meaning the head sentences and suite warnings, or the error, or the Rendered-mode hint. It shows `!` when there's an error and the number of suite warnings when there are any. Otherwise it shows `i`.
- **Selecting a note**: clicking a bubble or dot makes it active. Its span gets the `active` line background, and the editor doesn't scroll. Clicking elsewhere clears it, as for popovers.
- **Invalid YAML**: no bubbles or dots. The margin shows only its head: `Notes`, then the error text (for example, `cases.yaml: the mock for lookup_order in case “Missing order” has both a result and an error; keep one.`), then `Notes come back when the file is valid YAML.` The crumbs read **Notes (!)**. In a narrow pane, the gutter has no dots, and the head button shows `!` and opens the same text. Once the debounce has run, notes from before the error are never shown.
- **Rendered mode** (the evals file switched with Toggle Markdown): no spans and no bubbles. The head reads `Switch to Source to see a note beside each case.`
- **Review comments on the same file**: while the review margin is showing (`marginFor(d).show`), it wins, and the notes margin and spans are hidden. Hiding comments brings the notes back.
- **Layout**: `layout()` handles whichever margin is showing. For notes, it uses `ctl.spanAnchors()`, `.review-margin.notes`, and its own `anchoredNotes` set for redraw detection. The review path is unchanged.
- **Explain**: modelled on `discussComment`. It opens the assistant if it's hidden and fills in the question box, then puts the cursor at the end without sending. The prefilled text is:
  ~~~text
  Explain this test case from <rel> and how I could make it better:

  ```yaml
  <the item's exact lines from the file>
  ```

  ~~~
  For a trigger, the first line reads `Explain this trigger test from <rel> and how I could make it better:`.

### Assistant (`src/assistant.ts`)
`ROLE` gains one short paragraph, about 120 words, that is always on. Keeping it always on avoids context-dependent prompts, and the token cost is small and fixed. The paragraph covers:
- The format: an input, plus expect checks:
  - `equals`: the whole answer
  - `includes`/`excludes`: substrings
  - all three ignore case and extra spaces
  - `rubric`: judged pass/fail by a model
- Each case runs `runs` times per config.
- Mocks give fixed tool results. Case mocks are checked before suite mocks, the first match wins, and `match` is a subset of the input.
- Triggers check that the description makes a model use (`use`) or skip (`skip`) the skill.
- Writing advice:
  - Use realistic inputs a user would send.
  - Add `includes` only for strings a correct answer must contain word for word.
  - Prefer a rubric to `equals` unless there is exactly one right answer.
  - Cover tricky and edge inputs, not just typical ones.
  - Balance use and skip triggers, with skip prompts close to the skill's topic.
- When explaining a case: say what it sends, how it is graded and how to make it stronger.

## Edge cases
- **CRLF files and a BOM**: notes' lines match the editor's lines (the tests cover both).
- **Two cases with the same name**: they get distinct ids, because ids use the list index rather than the name.
- **A case item that isn't a map, or has no `expect`**: `parseSuite` treats it as having no checks. The note says so and shows the "No checks" warning.
- **A trigger without a prompt**: it still gets a note, with a warning and the `should` from the item.
- **`cases:` that isn't a list**: no case notes and no error, which matches `parseSuite`. A structural error that `parseSuite` throws, in tools or mocks, takes the invalid-YAML path.
- **Very long inputs or rubrics**: they are cut as described. The full text is available through Explain.
- **A note on a line scrolled out of view**: its bubble is placed from `lineBlockAt`, as for review marks, and `stack` keeps bubbles from overlapping.
- **The evals file isn't open, or another file is open**: no Notes button, no spans and no margin.
- **A prompt workspace**: the file is `<prompt>.evals.yaml`, and the notes cover cases. Triggers get the "Prompts don't run trigger tests" warning.
- **An external change to the file on disk**, through `reconcile` and a version bump: the editor remounts, and notes are derived again from the new text.
- **Typing fast**: notes are derived at most once per 300ms, after typing stops.

## Tests that prove it
`tests/evals.test.mjs` (unit tests, `npm test`):
- **Template**: `explainSuite(TEMPLATE)` gives one case note and two trigger notes. The ids are `note:case:0`, `note:trigger:0` and `note:trigger:1`, and the `line`/`endLine` values match the template's lines.
- **Case wording**: equals, includes, excludes and rubric each produce their clause. The head has "Text checks ignore case and extra spaces." only when some case has text checks, and "Tools and mocks run on the Anthropic API only." only when there are tools or mocks.
- **Multi-line input**: it shows the first line plus `(N lines)`, and the 80-character cut ends with "…".
- **Warnings**: "No checks: this case always passes." appears for a case with no expect. The empty-input warning and the "both required and forbidden" warning appear for their cases, and the latter matches after normalising (`"Refund "` vs `"refund"`).
- **Mocks**: a case mock and a suite mock for the same tool give "this case's mock, then the suite's". A suite-only mock gives "the suite's default mock". An offered `web_fetch` without a mock gives "has no mock, so a call gets a tool error". A case mock for a tool that isn't offered gives the toolNotes wording.
- **Runs**: the head reads `Each case runs 3 times on each of 2 setups.` with two configs. With no configs it reads `Each case runs 3 times on claude-haiku-5-5.` when `model` is given, and `on the default model` when it isn't.
- **Triggers**: use and skip wording. The decoy count is 8, and 7 when the skill shares a decoy's name. Warnings cover `should: maybe` ("counts as use"), a trigger without a prompt ("skipped") and kind `prompt`, as does the empty-description warning.
- **Suite warnings**: there is one for all-use triggers, one for all-skip triggers, and none for a single trigger.
- **Errors**: invalid YAML (an unclosed quote) gives `error` equal to `parseSuite`'s message, starting with `cases.yaml:`, and `notes` equal to `[]`. A mock with both result and error takes the same path.
- **Line endings**: CRLF and BOM versions of a suite give the same `line`/`endLine` as the LF version.
- **Duplicates**: two cases with the same name get distinct ids.
- **Empty**: an empty string gives no notes and no error.

`tests/assistant.test.mjs`:
- `systemPrompt()` and `systemPrompt(profile)` both contain `cases.yaml`, `rubric`, `includes` and `skip`, and the guidance phrases "realistic" and "word for word".

`tests/renderer.mjs` (`npm run build && npm run test:renderer`):
- **Wide pane, at 1600x900**: open the tests from the Tests page (Edit tests). The Test notes margin has one bubble per case and trigger. The first bubble is level with its item's first line (within 4px), no two bubbles overlap, and the margin stays clear of the assistant. Clicking a later case's bubble expands it to show its warnings and the Explain button, and it is then level with its item (within 4px). This uses the existing `lineUp` helper.
- **Live updates**: change a case's `includes` in the editor. Within a second the note shows the new text.
- **Invalid YAML**: break the YAML. The margin shows the `cases.yaml:` error and no bubbles, and the crumbs show **Notes (!)**. Fix the YAML and the bubbles come back.
- **Explain**: it opens the assistant with the prefilled question, and nothing is sent (no new assistant message).
- **Toggle**: Hide and the **Notes (N)** toggle hide and show the margin.
- **Narrow pane**: narrow the editor below 760px the same way the existing review test does, at the default 1280px window with the assistant open. Dots appear instead of bubbles. A dot opens a popover with the full note, and clicking outside closes it. With invalid YAML, there are no dots, and the head button shows `!` and opens a popover with the `cases.yaml:` error.
- **Other files**: opening `SKILL.md` shows no Notes button and no notes margin.
- **Regression**: the existing review margin tests still pass unchanged.

## Risks
- **Shared margin code (medium)**: the review margin and the notes margin share `layout()`, `stack`, popover handling and the 760px threshold, so a slip could misplace review bubbles. To contain it, give notes their own ids, anchors set, CSS modifier and controller methods, and keep the existing review renderer tests unchanged.
- **The default window shows dots, not notes**: at 1280px with the sidebar and assistant open, the editor is under 760px (decision 0022). Most people see notes behind a click until they widen the window or hide the assistant. This is accepted for consistency with #22, and the docs say so.
- **Wording drifting from the grader**: notes describe `grade`, `mockFor`, `toolNames` and `parseSuite`. To prevent drift, the explainer calls those helpers, or a shared normaliser, rather than re-implementing them, and the unit tests pin the sentences to their behaviour.
- **Density**: unlike review comments, every item gets a note. Short items such as triggers (2 YAML lines) can still push collapsed bubbles below their items in long suites. To contain it, show the suite-wide sentences once in the head, collapse bubbles to 2 lines, and have `stack` keep the active bubble level. If it is still too crowded in practice, a follow-up could merge consecutive trigger notes.
- **The error state while typing**: an unclosed `[` or quote is invalid YAML. A pause of 300ms or more mid-edit flips the margin to the error state until the text is valid again. This is accepted, because it is honest and it uses the existing messages, and the debounce stops it flickering on every keystroke.
- **Prompt cost**: `ROLE` grows by about 120 words on every assistant request. This is accepted. Keep it to one paragraph.
- **Performance**: each change, debounced to 300ms, parses the YAML twice: once for `parseSuite` and once for the node walk. This is fine for typical suites of tens of cases.
