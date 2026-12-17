# 0034: Guidance on eval cases

Issue #34. Teach Dr Skilz the evals format: a plain-English note beside each case and trigger in the tests file, and an assistant that can explain and improve cases. The owner left the intent's open questions unanswered, so the spec's defaults were used (as in 0022).

## What was built
- **Explainer** (`src/evals.ts`): `explainSuite`/`explainCase`/`explainTrigger` turn the YAML into notes with line ranges (what it sends, how it passes, how each tool is mocked), shared "head" sentences (runs and setups, text checks ignore case and spacing, tools only on the Anthropic API), and certain warnings: no checks, empty input, text both required and forbidden, unused mock, triggers all use or all skip. Invalid YAML returns `parseSuite`'s `cases.yaml:` error.
- **Editor spans** (`src/editor.ts`, `src/raw.ts`; no-ops in `src/rich.ts`): `spans()`/`spanAnchors()` mark a case's lines in their own `StateField` and follow edits.
- **Test notes margin** (`src/app.tsx`, `src/style.css`): evals file in Source mode only. Bubbles collapsed to 2 lines with a `⚠ N` badge; clicking one expands it, highlights its lines and offers **Explain**. **Notes (N)/(!)** toggle in the crumbs; dots plus a **Notes info** button below 760px; error and Rendered-mode heads.
- **Explain** prefills the assistant's box with the item's exact lines without sending, opening the assistant if hidden. `ROLE` (`src/assistant.ts`) gains a paragraph on the format and writing good cases.
- **Tests and docs**: unit tests for wording, warnings, CRLF/BOM lines and errors; renderer tests for the margin, live update, invalid YAML, Explain, Hide, narrow dots and SKILL.md. 140 unit, build and renderer pass. Not checked on screen in either theme.

## Decisions and why
- **Code writes the notes, no model call**: instant, free, can't disagree with the grader because they reuse `parseSuite`'s normalisation, `norm`, `toolNames`, `mockFor` order and `toolNotes` wording. Turned down: model-written notes; the only model use is Explain, sent by the person.
- **Margin beside the YAML, reusing #22's layout** (280px, `stack`, 760px dot gutter). Turned down: a separate readable view or changing the Tests page cards.
- **Suite-wide sentences shown once in the head**, bubbles collapsed to 2 lines: every item gets a note, so full bubbles would drift far below their items. Turned down: separate notes for `tools`/`mocks`/`configs`/`runs` blocks.
- **Only certain warnings**; no linter or rubric-vagueness judgement.
- **Notes derived on the review marks' 300ms debounce**, so an error mid-typing shows only after a pause, not on every keystroke.
- **Review comments win the margin** while showing; notes come back when hidden. Notes get their own ids, anchors and CSS so the review path is unchanged.
- **Assistant guidance always in `ROLE`** (~120 words): a small fixed cost instead of context-dependent prompts.
- **Change from the spec**: the tall head covered the first notes, so notes and dots stay below it and those for lines scrolled under it are hidden; early notes sit slightly below their case. Owner asked whether a shorter, folded head is preferred instead.
