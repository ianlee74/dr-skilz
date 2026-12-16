# Design for #30: Tools access

## Sidebar
A new nav item, **Run** (`Play` icon), sits between **Edit** and **Review**. It's there for skills, folders and prompts.

## Run page

Header: **Run {skill or prompt name}**

Form, top to bottom:

| Control | Label | Notes |
|---|---|---|
| Textarea | **Input** | Placeholder: "Type a request for this skill" ("…for this prompt" for prompts). Ctrl/⌘+Enter runs. Kept per skill for the session. |
| Select | **Model** | Profiles whose provider is set up. Defaults to the skill's target model, or the Assistant's model. |
| Select | **Effort** | Shown when the model has effort levels. Default: the model's default. |
| Segmented | **Tools: Live / Mocked** | Defaults to Live. |
| Select (Mocked only) | **Mocks from** | "Suite defaults only" followed by each case name. Picking a case checks its mocks first. |
| Button | **Run** | While running: **Running…**, turned off. |

Under the form, one line, **Tools offered:**, lists the tool names in `code` style. For example: `read_file`, `run_script`, `web_fetch`, `lookup_order`. A link after it, **Edit tools**, opens the suite file in Edit.

Notes under the tools line, shown only when they apply:
- In Live mode, for each declared tool without a script: "lookup_order has no script, so it's only offered in mocked runs."
- From `toolNotes`: "A mock for send_mail is never used: no tool by that name is offered."
- When the suite doesn't parse: the parse error in the `warn` style. The tools line then lists only the built-in file tools.
- Route `claude-code`: "Claude Code runs with its own tools, so Dr Skilz can't show or mock its tool calls. Add an Anthropic API key in Settings to use Mocked runs." **Mocked** is turned off.
- Route `codex`: "Codex runs with its own tools, so Dr Skilz can't show or mock its tool calls. Mocked runs need a Claude model with an Anthropic API key." **Mocked** is turned off.
- Route `openai` or `ollama`: "{OpenAI|Ollama} runs without tools in Dr Skilz." **Mocked** is turned off.

### States
- **Empty (no run yet):** the form and the hint "The answer and every tool call show here."
- **Running:** the button reads **Running…**, and a spinner line shows "Running on {model}…".
- **Done:**
  - A header line: a tag **Live** or **Mocked**, then `{model} · {effort} · {s} s · {tokens} tokens · {cost}`.
  - **Answer**: the text in a `pre`, as on the Tests page.
  - Warnings, if any: one `⚠ No mock for web_fetch ({"url":"https://…"})` line each.
  - **Tool calls ({n})**: one `<details>` per call. The summary is the tool name, a short input (for example the path or URL, up to 60 characters), and a tag **mocked** or **live**, plus **error** in red when the call failed. Opened, it shows **Input** (pretty JSON) and **Output** (`pre`, up to 2,000 characters, then "…cut").
  - If there were no calls: "No tool calls."
  - On a CLI route: "Claude Code doesn't report its tool calls." (or Codex).
- **Error:** the error text in the `bad` style, for example the "Mocked tools need an Anthropic API key…" message or a provider error. The form stays filled.
- **Folder without SKILL.md:** the same placeholder as Edit.

### Live consent dialog
This appears before the first Live run of a skill in a session, when a risky tool is offered.
- Title: **Let this run use live tools?**
- Detail: "The model can {fetch web pages with web_fetch}{, and}{ run scripts from scripts/ (run_script, lookup_order)} on this computer. Scripts run in a temporary copy of the skill folder, with a 30-second limit and no API keys in their environment. Anything these tools do is real, and web pages can try to steer the model. This isn't a security sandbox: only allow skills you trust." The braces are filled with only the risky tools that are offered.
- Buttons: **Cancel** · **Run without live tools** · **Allow live tools** (primary, focused).
- Allow is remembered for that skill until the app closes. "Run without live tools" isn't remembered.

## Tests page changes
- In a failed case's details, the "Tools used: …" line becomes **Tool calls:**, a compact list. Each call is the name and short input, then **mocked** or **live**, then **error** if it failed.
- A new line under the case name: `⚠ {first warning}` plus " ({n} runs)" when more than one run has warnings. For example: `⚠ No mock for web_fetch ({"url":"https://status.example.com"}) (3 runs)`.
- A case that couldn't run on a CLI, OpenAI or Ollama route shows the "Mocked tools need an Anthropic API key…" error, counted with the other runs that couldn't complete.
- The scripts dialog doesn't change.

## User docs

### README.md
- Tests bullet, appended: "Tests can declare tools under `tools:` and give them fixed results under `mocks:`, so repeated runs never call real APIs or the web. Tools and mocks run on the Anthropic API."
- A new bullet after Tests: "**Run** a skill or prompt once on any input, with live tools (web fetch, the skill's scripts and tools you declare) or with the mocks from your tests, and see every tool call."

### docs/design.md
Testing section, new bullets:
- **Tools in tests are mocked.** `web_fetch` and declared tools get their results from `mocks:` (suite defaults, then per-case overrides, matched on tool name plus a subset of arguments). An unmatched call returns a tool error to the model and marks the run with a warning. It never falls through to a real call. `read_file` and allowed scripts still run for real, and a matching mock overrides them too.
- **Tools run only on the Anthropic API.** A case that needs mocks or declared tools on Claude Code, Codex, OpenAI or Ollama is reported as not run. Claude Code and Codex use their own tools, which Dr Skilz can't see or mock.
- **Declared tools** have a name, description and JSON input schema. They can name a script that implements them in live runs, which gets the input as JSON on stdin.

A new subsection, **Running**: the Run page runs the open skill or prompt once, Live or Mocked, and shows the answer and each tool call. Live runs ask once per skill per session before risky tools (`web_fetch`, scripts). `web_fetch` is GET-only, http/https, with a 15 s and 1 MB limit, and no cookies or credentials. MCP servers and `web_search` are later work.

Workspace model: the nav list becomes "Edit, Run, Review, Tests, Tokens & cost, History".
