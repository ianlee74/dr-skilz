# Design for #56: Run page UI

## Layout (top to bottom)
```
Run <skill name>
Input                                                  [📎 Attach]
┌──────────────────────────────────────────────────────────────┐
│ Type a request for this skill                                │
└──────────────────────────────────────────────────────────────┘
[🖼 diagram.png 240 KB ×] [📄 notes.txt 3 KB ×]
⚠ report.pdf isn't a text file or a PNG, JPEG, GIF or WebP image.

Model [Claude Opus 5.5 ▾]  Effort [default effort (high) ▾]  Tools [Live|Mocked]        [ Run ]
Tools offered: read_file, run_script  Edit tools
(route note / hints, unchanged)

──── run panel / result ────
```
Every control on the Model / Effort / Tools / Mocks from row is 30 px tall and centred on one line. Labels sit to the left of their control in muted 12.5 px text. Run sits at the right end of the row.

## States

### Idle, no run yet
- Button: **Run** (primary). It's disabled while the input is empty.
- Below the form: hint "The answer, a live log and every tool call show here."

### Running
- Button: **Stop** (danger style, same size and position). Tooltip "Stop this run (Esc)".
- Run panel:
  - Stats line: `Running on Claude Opus 5.5 · 12.4 s · 3.2K tokens · ~$0.04`. It shows `—` for tokens and cost before the first usage arrives, and `cost unknown` when the model has no pricing.
  - Log, a scrolling list of up to 500 rows, monospace 12.5 px: `+00:03  Read SKILL.md`, `+00:05  Bash: python scripts/build.py`, `+00:09  ⚠ Claude Code wasn't allowed to use Write (Write out.txt)`, `+00:12  Turn 2`.
  - Rows for `tool-error` and `denied` use the warning colour.
  - The list auto-scrolls unless the user has scrolled up.
- The input, attachments and options stay editable. Changes apply to the next run.

### Stopped
- Button: **Run** again.
- Panel: `Stopped after 12.4 s · 3.2K tokens · ~$0.04`, with the log left open underneath. The last row reads "Stopped by you."

### Finished
- Today's result (meta line, Answer, warnings, Tool calls), with a collapsed **Log (n events)** `<details>` above Answer.
- For CLI routes, the hint reads "Claude Code doesn't report its tool calls in detail; see the log." (or Codex).

### Error
- Today's red error line, with the log (if any) collapsed above it.

### Consent dialog (Claude Code / Codex routes, any skill or folder)
- Title: **Let this run use live tools?**
- Text: "Claude Code can edit files and run commands on this computer. It starts in a temporary copy of the skill folder and its file changes there are thrown away, but commands aren't confined to that folder. This isn't a security sandbox: only allow skills you trust." (The text says "Codex" on that route.)
- Buttons: **Cancel** · **Run without live tools** · **Allow live tools** (primary, focused).
- The Anthropic API dialog is unchanged.

## Attachments
- **Attach** button: a Paperclip icon with the label "Attach", on the right of the Input label row.
- Files can also be dropped on the input, and images pasted into it.
- Chip: an image or file icon, the name (truncated in the middle past 28 characters), the size (`240 KB`) and a × with the accessible name "Remove diagram.png".
- Warnings, one line each:
  - "<name> isn't a text file or a PNG, JPEG, GIF or WebP image."
  - "<name> is larger than 5 MB." (images) or "<name> is larger than 1 MB." (text)
  - "You can attach up to 10 files."
- While the user drags over the input, it gets an accent outline and the placeholder "Drop files to attach".

## Accessibility
- The Tools group keeps the accessible name "Tools" (now through `aria-labelledby`).
- The log is `role="log"` with `aria-live="polite"`. The Stop button is reachable by keyboard and responds to Esc while a run is busy.

## User docs (`docs/design.md` § Running)
Replace the first sentence of the Running bullet with:

> The **Run** page runs the open skill or prompt once, Live or Mocked, with the editor's current text (unsaved edits included). Attach text files or images with **Attach**, by dropping them on the input, or by pasting an image: up to 10 files, text up to 1 MB and PNG, JPEG, GIF or WebP images up to 5 MB. Images go to the model as images on the API routes, and into an `attachments/` folder in the run's temporary copy on Claude Code and Codex. While it runs, a live log shows each step with the elapsed time, tokens and estimated cost. **Stop** (or Esc) ends the run at once. On Claude Code and Codex the model can read the skill's files. Once you allow live tools (asked once per skill per session), it can also edit files in the run's temporary copy, which are thrown away afterwards, and run commands, which aren't confined to that copy. Tools it wasn't allowed to use are listed as warnings.

The rest of the bullet (`web_fetch` limits, MCP and `web_search` later) stays.
