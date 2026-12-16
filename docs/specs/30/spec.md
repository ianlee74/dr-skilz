---
issue: 30
type: Feature
risk: high
files_touched:
  - desktop/tools.ts
  - desktop/runner.ts
  - desktop/providers.ts
  - desktop/main.ts
  - src/evals.ts
  - src/model.ts
  - src/app.tsx
  - src/style.css
  - tests/runner.test.mjs
  - tests/evals.test.mjs
  - tests/providers.test.mjs
  - tests/renderer.mjs
  - docs/design.md
  - README.md
---

# Spec for #30: Tools access

`desktop/tools.ts` is a new file. `desktop/preload.ts` doesn't change: it already passes any `call(action, …)` through to main.

## Goal
Run a skill or prompt inside Dr Skilz with the tools it needs. There are two modes:
- **Live** runs call real tools. Users start them from a new **Run** page.
- **Mocked** runs, used by every test run and selectable on the Run page, answer `web_fetch` and declared tools from fixed values in the suite file. They never fall through to a real network call or script.

Each run records every tool call: its name, input, output and whether it was mocked.

## Scope

### Tool registry: `desktop/tools.ts` (new)
- `ToolDef = { name; description; input_schema; risky: boolean; live?: (input, ctx) => Promise<string> }`.
- `ToolCall = { name: string; input: Record<string, unknown>; output: string; error?: boolean; mocked: boolean }`. It's exported for the runner, and `src/evals.ts` mirrors it.
- Built-in tools:
  - `read_file`: moved from `runner.ts`, unchanged. Not risky. Offered for skills and folders.
  - `run_script`: moved from `runner.ts`, unchanged. Risky. Offered for skills and folders.
  - `web_fetch`: new. Input `{ url: string }`. Risky. Offered only when the suite lists `web_fetch` under `tools:`. In live runs:
    - Only `http:` and `https:` URLs; any other scheme is a tool error.
    - `GET` only, with `redirect: "manual"`. It follows up to 5 redirects and re-checks the scheme on each hop.
    - No cookies and no credentials. Sends the header `User-Agent: DrSkilz`.
    - 15 s timeout through an `AbortController`.
    - Reads at most 1 MB of the body, decodes it as text and returns the first 100,000 characters.
    - The result starts with `[HTTP <status>]` on its own line. A non-2xx status is returned as text, not thrown.
    - The fetch function is injected (`ctx.fetch`), so tests can stub it. This is separate from the `Providers` fetcher, which the Anthropic SDK uses.
- Declared tools come from the suite's `tools:` list (see the suite format below). Each one is risky if it has a `script`. Its live implementation runs that script with `runScript(dir, script, [], JSON.stringify(input))`, with the same clean environment and 30 s limit as today. A declared tool without a `script` has no live implementation, so live runs don't offer it.
- `toolsFor(kind, suiteTools, mode, allow)` returns the `ToolDef[]` offered to the model:
  - **mocked mode:** every tool in the list.
  - **live mode:** only tools with a live implementation. Risky tools also need `allow.live`. The existing `allow.scripts` flag still gates `run_script` in tests.
- `mockFor(name, input, caseMocks, suiteMocks)` returns the first matching mock, or `undefined`.

### Runner: `desktop/runner.ts`
- `CaseRequest` gains these fields, all optional so older callers keep working:
  - `mode?: "live" | "mocked"`. The default is `"mocked"`.
  - `tools?: SuiteTool[]`: from the suite's `tools:`.
  - `mocks?: { suite: Mock[]; case: Mock[] }`.
  - `live?: boolean`: consent for risky live tools.
- `runCase(providers, r, deps = { fetch: globalThis.fetch })`. It returns `ChatResult & { tools?: ToolCall[]; warnings?: string[] }`.
- **Prompts:** when the route is the Anthropic API and the suite lists tools, a prompt goes through `providers.agent` with only those tools (`web_fetch` and declared tools; no file tools). The system prompt is the prompt text. Otherwise prompts call `providers.chat` as they do today.
- **Skills and folders on the Anthropic API:** `providers.agent` runs with `toolsFor(...)`. The handler:
  1. If a mock matches the call, returns `{ output, mocked: true }`, or throws its `error`. A matching mock wins for every tool, including `read_file` and `run_script`.
  2. In mocked mode, with no match:
     - `read_file`: reads the file as today.
     - `run_script`: runs the script as today when `scripts` is true, and throws the existing "Running scripts is turned off…" error otherwise.
     - `web_fetch` and declared tools: throw `No mock for <name> matches <input JSON, up to 200 chars>. Add one under mocks: in <suite file>.` The runner also adds a warning (`No mock for <name> (<input JSON, up to 80 chars>)`), once per distinct name and input.
  3. In live mode: calls the tool's live implementation.
- **The skill system prompt:** `skillSystem` names the tools actually offered, not the fixed "Use read_file … run_script" sentence.
- **Other routes:** when the request needs tools (`r.tools?.length` or any mocks) and the route isn't `anthropic`, the run throws `Mocked tools need an Anthropic API key. This run would go through <Claude Code|Codex|OpenAI|Ollama>, <which uses its own tools|which has no tool support in Dr Skilz>.` without calling the model. The Tests page counts that as an error, apart from failures. Requests that need no tools keep today's CLI and chat paths exactly as they are.

### Tool loop: `desktop/providers.ts`
- `agent()`:
  - Its handler returns `string | { output: string; mocked?: boolean }`.
  - It records a `ToolCall` per call, with the output capped at 2,000 characters and `error: true` when the handler threw.
  - It returns `tools: ToolCall[]` instead of `"name path"` strings.
  - `maxTurns` stays at 8.

### IPC: `desktop/main.ts`
- `runCase` gives `deps.fetch` the global `fetch`.
- A new `case "route"` returns `providers.route(a, b)`. The Run page uses it to show the provider note and turn off Mocked mode.

### Suite format: `src/evals.ts`
- New types:
  - `Mock = { tool: string; match?: Record<string, unknown>; result?: string; error?: string }`.
  - `SuiteTool = "web_fetch" | { name; description; input; script? }`.
  - `ToolCall` (mirrors the main-process type).
- `Case` gains `mocks: Mock[]`. `Suite` gains `tools: SuiteTool[]` and `mocks: Mock[]`.
- `parseSuite`:
  - Reads top-level `tools:` and `mocks:`, and `mocks:` on each case.
  - A `result` that isn't a string is stored as `JSON.stringify(value, null, 2)`.
  - Throws `cases.yaml: …` errors in these cases:
    - a declared name that isn't `^[A-Za-z0-9_-]{1,64}$`;
    - a declared name that clashes with a built-in;
    - a declared name that's duplicated;
    - a declared tool whose `input` isn't an object;
    - a mock with no `tool`;
    - a mock with both `result` and `error`.
  - A mock for a tool that isn't offered is kept but never matches. `toolNotes(suite)` lists those mocks as notes for the UI.
- `matches(mock, input)`: each key in `mock.match` must deep-equal `input[key]` (strict JSON equality). Keys that aren't listed are ignored, and with no `match` the mock matches any call to its tool. `mockFor` checks the case's mocks before the suite's, in file order, and the first match wins. A given call therefore always gets the same result, across runs and configurations.
- `RunResult`:
  - `tools?: ToolCall[]`.
  - New `warnings?: string[]`.
  - `runResult(..., tools?, warnings?)` passes both through.
- `toolCalls(v: unknown): ToolCall[]` normalizes old and new shapes:
  - A string `"read_file references/x.md"` becomes `{ name: "read_file", input: { path: "references/x.md" }, output: "", mocked: false }`.
  - Records pass through.
  - Anything else is dropped.

  Test results live only in memory (`testResults` in `app.tsx`), and `evals/results.json` holds no tool data, so there's no file migration. The normalizer covers older stubs and callers.
- `appendCase` edits the document in place, so existing `mocks:` survive. `mergeDraft` keeps the `mocks:` of an existing case with the same name and never touches top-level `tools:` or `mocks:`.
- `TEMPLATE` gains a commented-out example of `tools:` and `mocks:`. `DRAFT` doesn't change: the assistant doesn't draft mocks yet.

Example suite:

```yaml
tools:
  - web_fetch
  - name: lookup_order
    description: Look up an order by id in the shop's API.
    input:
      type: object
      properties: { id: { type: string } }
      required: [id]
    script: scripts/lookup_order.py   # optional; used by live runs only
mocks:                                 # defaults for every case
  - tool: web_fetch
    match: { url: https://status.example.com }
    result: All systems normal.
  - tool: lookup_order
    result: { id: "42", status: shipped }
cases:
  - name: Missing order
    input: Where is order 99?
    mocks:                             # checked before the defaults
      - tool: lookup_order
        match: { id: "99" }
        error: Order not found
    expect:
      includes: [not found]
```

### UI: `src/model.ts`, `src/app.tsx`, `src/style.css`
- `View` gains `"run"`, and `NAV` gets `["run", "Run", Play]` between Edit and Review. See design.md for the page, its states and its labels.
- `runTests`:
  - Passes `mode: "mocked"`, `tools: suite.tools`, `mocks: { suite: suite.mocks, case: c.mocks }` and `scripts` as today.
  - Stores `r.tools` and `r.warnings` through `runResult`.
  - The scripts dialog doesn't change. Tests never ask about live tools, because tests are never live.
- Tests page:
  - The failed-run block lists that run's tool calls, each tagged `mocked` or `live`, in place of the joined "Tools used:" line.
  - A case shows a `⚠` line with the first warning from any of its runs, plus the number of runs with warnings.
- The Assistant's context on the Run page (`contextFor`, about line 1526) is the last run's input, answer and tool calls.

### Docs
- `docs/design.md`:
  - The Testing section covers mocked tools, the `tools:`/`mocks:` format, the no-mock rule and which providers support tools.
  - A new "Running" bullet covers the Run page and live consent.
  - The Workspace model nav list adds Run.
- `README.md`: the Tests bullet mentions mocked tools, and a new bullet covers the Run page.

## Non-goals (assumptions, each with its alternative)
- **No MCP servers.** The registry (`ToolDef` with an optional `live`) is the seam they'd plug into later.
- **No `web_search`.** The app has no search provider. A suite can declare a `web_search` tool and mock it.
- **No recording of mocks from live runs, and no mocks drafted by the assistant.** Both are good follow-ups.
- **No function calling on OpenAI or Ollama, and no mocking on Claude Code or Codex.** Those routes report a clear error when a case needs tools.
- **No approval for each tool call.** Live consent is asked once per skill per session, before the run, like `scriptsOk`. Per-call approval would need a new main→renderer channel mid-run.
- **No HTTP methods other than GET, and no auth headers or saved secrets for `web_fetch`.** Authenticated or writing APIs go through a declared tool backed by a skill script.
- **No live mode for test runs.** Tests are always mocked for `web_fetch` and declared tools.
- **Run results aren't saved** to disk or to history. They stay in memory per skill until the app closes.
- **No new limit on the tool loop:** `maxTurns` stays at 8, and there's no Stop button for a single run.

## Behaviour
1. **A suite without `tools:` or `mocks:`:** tests behave exactly as today, on every route. `run_script` still needs the scripts dialog.
2. **A test case on the Anthropic API whose suite lists `web_fetch`:** a matching mock returns its value to the model, and the call is recorded with `mocked: true`. An unmatched call returns a tool error to the model, adds a warning, and makes no network request.
3. **The same case run N times on M configurations:** every matching call gets the identical result.
4. **The Run page in Live mode:** the first run that offers a risky tool shows the consent dialog.
   - **Allow live tools:** the run calls real tools, and later runs of this skill don't ask again this session.
   - **Run without live tools:** the run gets only the non-risky tools (`read_file`).
   - **Cancel:** nothing runs.
5. **The Run page in Mocked mode:** uses the suite's mocks plus, when **Mocks from** names a case, that case's mocks first. It sends `scripts: false` and `live: false` and never asks for consent, because no risky tool runs for real. An unmocked `run_script` gets the "Running scripts is turned off" tool error.
6. **The Run page on Claude Code or Codex:** Mocked is turned off with a note, and Live runs go through the CLI with its own tools, as tests do today (files read, scripts only if allowed). The page shows the answer, but no tool calls, because the CLI doesn't report them.
7. **The Run page on OpenAI or Ollama:** Mocked is turned off, and Live runs as a plain chat, with a note saying there are no tools.

## Edge cases
- A mock whose `match` names a key the input lacks doesn't match. `match: {}` matches everything.
- A `result` that's YAML `null`, a number or a list becomes JSON text. An empty `result: ""` returns an empty string, which is still mocked.
- A mock with both `result` and `error` is a parse error, shown in the Tests page's error line as today.
- A declared tool named `read_file`, `run_script` or `web_fetch` is a parse error.
- A declared `script` outside the skill folder fails through `inside()` when it's called, and the model gets that as a tool error.
- A suite file with YAML errors: the Run page still works with the built-in file tools and shows the parse error in place of the tool list.
- `web_fetch` cases:
  - A redirect to a `file:` URL, or more than 5 redirects, is a tool error.
  - A timeout returns `web_fetch stopped after 15 s`.
  - A body over 1 MB is cut, with a note.
  - Binary content is decoded as text; this is lossy but safe.
- An old-style `tools: string[]` from a stub or older caller renders through `toolCalls()`.
- Prompts have no `scripts/` and no file tools. A prompt suite with `tools: [web_fetch]` works on the Anthropic API.
- A folder workspace with no `SKILL.md`: the Run page shows the same placeholder as Edit.

## Tests that prove it
- `tests/evals.test.mjs`:
  - `parseSuite` reads `tools:`, suite `mocks:` and case `mocks:`, and turns a non-string `result` into JSON.
  - Each parse error has a test: a bad name, a clash with a built-in, a duplicate, both `result` and `error`, a missing `tool`.
  - `matches`: subset, deep equality, a missing key, no `match`.
  - `mockFor` precedence: case before suite, then file order.
  - `toolCalls` on old strings, records and junk.
  - `mergeDraft` keeps an existing case's `mocks` and the top-level `tools`/`mocks`. `appendCase` keeps other cases' `mocks`.
  - `TEMPLATE` still parses.
- `tests/runner.test.mjs`: a fake `Providers` whose `agent` calls the handler with scripted tool uses, and a `deps.fetch` that **throws if called**.
  - In mocked mode:
    - a matched `web_fetch` returns the mock with `mocked: true`;
    - an unmatched one returns a tool error, adds one warning, and never calls fetch;
    - a declared tool with a `script` is mocked and its script never runs (the script writes a marker file; the test checks it's absent);
    - `read_file` stays real.
  - In live mode, with a stub fetch:
    - redirects to `file:` are refused;
    - the timeout path works (with a short injected timeout);
    - the size cap works;
    - a non-2xx status is returned as text.
  - A declared tool without a `script` isn't offered in live mode.
  - A request with mocks on a `claude-code` or `openai` route throws the "Mocked tools need an Anthropic API key" error without calling `chat`/`viaCli`.
  - A request with no tools or mocks still calls `viaCli`/`chat` with today's arguments.
  - `skillSystem` names only the offered tools.
- `tests/providers.test.mjs`: the existing turn-limit test still passes.
  - A new test shows `agent()` returns `ToolCall` records: input, output capped at 2,000 characters, `mocked` from the handler, and `error: true` when the handler throws.
  - The SDK fetcher is stubbed. The global `fetch` is replaced with one that throws for the duration, which proves the mocked loop makes no other request.
- `tests/renderer.mjs`:
  - The `runCase` stub returns `ToolCall` records and a warning, and a `route` stub returns `anthropic` (and `claude-code` in one step).
  - The Tests page shows the tool calls with `mocked` tags and the `⚠` warning line.
  - The Run page:
    - the nav item opens it;
    - typing an input and pressing Run sends `mode: "live"`;
    - the consent dialog appears once when the suite lists `web_fetch`;
    - Run without live tools sends `live: false`;
    - the answer and the tool-call list render with Live/Mocked tags;
    - Mocked sends the suite mocks, plus the chosen case's mocks;
    - with route `claude-code`, Mocked is turned off and the note shows.

## Risks
- **Prompt injection into live tools (high).** Text that `web_fetch` returns can steer the model into calling `run_script` or a declared script with harmful input. Mitigations:
  - consent before risky live tools;
  - the clean script environment and the temporary copy of the folder;
  - the dialog text says it isn't a sandbox.

  It's still real execution on the user's machine.
- **SSRF-style reach.** Live `web_fetch` can reach `localhost` and the LAN. That's allowed, because testing local APIs is useful. It's documented, and it needs consent.
- **Changing `agent()`'s return shape** affects every caller. `toolCalls()` and the renderer stub cover the UI, and `runCase` is the only caller in main.
- **Behaviour drift for existing suites.** It's avoided by making `web_fetch` opt-in and by keeping today's paths whenever a request needs no tools. The runner tests pin this down.
- **Users may assume mocked tests are fully offline.** Unmocked `run_script` still runs real scripts in tests, as today, and those scripts may use the network. design.md and the scripts dialog say so.
- **Routing confusion.** An Anthropic model without an API key routes to Claude Code, so mocks error there. The error text and the Run page note name the cause and the fix (add a key in Settings).
