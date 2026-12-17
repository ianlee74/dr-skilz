# 0030: Tools access

Issue #30. Run a skill or prompt inside Dr Skilz with real tools (Live), and give tests fixed tool results (Mocked) so repeated runs never touch real APIs, data or the web. The model call itself still goes out.

## What was built
- **Suite format** (`src/evals.ts`): `tools:` (declared tools: name, description, JSON input schema, optional `script`) and `mocks:` at suite and case level, matched on tool name plus a subset of the input; case mocks first, then file order. Bad names, built-in clashes, duplicates, `result`+`error` and a missing `tool` are parse errors. Redraft/append keep hand-written mocks.
- **Tool registry** (new `desktop/tools.ts`): `read_file` and `run_script` moved here, plus opt-in `web_fetch` (GET, http/https, ≤5 redirects re-checked by hand, 15 s, 1 MB, no cookies). Declared tools can run a skill script with the input as JSON on stdin.
- **Runner**: Live and Mocked modes. A matching mock wins for any tool. In Mocked mode an unmatched `web_fetch`/declared call gets a tool error and a warning, never a real call. `agent()` returns `ToolCall` records (stored output cut at 2,000 chars).
- **UI**: Tests page lists tool calls tagged mocked/live/error with a `⚠` warning line. New **Run** page (between Edit and Review): input, model, effort, Live/Mocked, "Mocks from", answer and every tool call; asks once per skill per session before risky live tools.
- **Tests**: evals, runner (with a fetch that throws if called; a marker file proves mocked scripts never run), providers and renderer. 113 unit tests, build and renderer pass; desktop smoke stops at the existing clipboard failure; by-hand check with a real key not done.

## Decisions and why
- **Tools and mocks only on the Anthropic API**, the app's only tool loop. On Claude Code, Codex, OpenAI or Ollama a case needing tools is reported as not run, with the fix. Turned down: function calling on OpenAI/Ollama and mocking CLI tools, which Dr Skilz can't see.
- **Unmatched mock = tool error + warning**, never a fall-through to a real call; the warning alone doesn't fail the run.
- **Tests are always mocked**; no live mode for tests. Mocks are hand-written YAML; recording from live runs or assistant drafting left for later.
- **Consent once per skill per session**, like the scripts dialog, and only when something can actually run (`web_fetch` offered, or `scripts/` has files). Turned down: per-call approval (needs a mid-run main→renderer channel).
- **`web_fetch` is opt-in and GET-only**, no auth or saved secrets; authenticated or writing APIs go through declared tools backed by scripts. LAN/localhost reach allowed for local API testing, behind consent.
- **Run page off the Anthropic API sends no tools or mocks** and Live never sends mocks, so plain CLI/chat Live runs still work while the runner refuses tool requests there.
- **Layout**: script helpers moved into `tools.ts` and re-exported from `runner.ts` to avoid a circular import; mock matching lives in `src/evals.ts`, shared with main.
- **Not done**: MCP servers (the registry is the seam), `web_search` (no provider; can be declared and mocked), saving Run results, a Stop button or new turn limit.
