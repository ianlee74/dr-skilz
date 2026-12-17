# Intent for #34: Add guidance on eval cases

Agreed intent, from the `sdlc:intent` comment on the issue. No one has answered its open questions yet, so the answers below are the **spec's defaults**, not the owner's. They follow the issue's acceptance hints and the precedent of #22 (decision 0022), where unanswered questions also fell back to the spec's defaults.

## Summary
Teach Dr Skilz about eval cases. The assistant should guide people as they write cases in `evals/cases.yaml` (or `<prompt>.evals.yaml`) and explain cases that already exist. When the cases file is open, each case should get a plain-language explanation beside it in a right-edge margin, because the raw YAML is hard to read.

## Type
Feature. The app already parses, runs, drafts and summarises cases. This adds the teaching layer: guidance, plus a readable view of each case.

## Problem
The evals format is described only in comments in `TEMPLATE` and in the assistant's `DRAFT` prompt (`src/evals.ts`). That format covers `runs`, `configs`, `cases` with `input`/`expect.equals|includes|excludes|rubric`, `mocks`, `tools`, and `triggers` with `should: use|skip`. The assistant's system prompt (`ROLE` in `src/assistant.ts`) covers skills and prompts but not evals. The Tests page shows a one-line summary per case, such as "2 must include · rubric". Opening `cases.yaml` tells you none of the following:
- what a case tests
- how it is graded: substring checks after normalising, a judge model scoring the rubric, and mocks where the first match wins
- how to improve it

## Acceptance hints
- With the evals file open, each case and each trigger shows a short plain-English note beside it. For example: "Sends X; passes if the answer includes A and B, avoids C, and a judge agrees it does Y; web_fetch is mocked."
- Notes update as the YAML is edited. Invalid YAML degrades gracefully, using the existing `cases.yaml:` error messages.
- The assistant can explain a selected case and advise on writing cases: realistic inputs, includes only when certain, rubric vs exact match, tricky inputs, and a balance of trigger tests.
- Explanations don't need a model call.
- Narrow windows behave as in #22: a gutter replaces the margin below 760px.

## Open questions and the defaults used (no owner answers yet)
1. **Who writes the notes?** Code writes them deterministically from the parsed file, with no model call. Each note also has an **Explain** button. It fills in the assistant's question box with the case without sending it, the same way Discuss works in #22.
2. **Where do they appear?** In a right-edge margin in the editor (Source mode), reusing #22's margin layout and its narrow gutter of dots. There is no separate "readable view", and the Tests page cards stay as they are.
3. **What do they cover?** Each case and each trigger gets a note. Suite-level `tools`, `mocks`, `configs` and `runs` appear only inside the notes they affect, e.g. "web_fetch is mocked (suite default)" or "Runs 3 times on each of 2 setups". There are no separate notes for the `tools`/`mocks`/`configs` blocks.
4. **Should there be a quality check?** Only the obvious problems that code can detect for certain, shown as warnings inside the note: no checks, an empty input, the same text in both includes and excludes, a mock for a tool that isn't offered, and trigger tests that are all "use" or all "skip". A full linter, or judging whether a rubric is vague, is out of scope.

The owner can override any of these defaults on the issue before the build starts.
