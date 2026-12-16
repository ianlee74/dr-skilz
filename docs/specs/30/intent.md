# Intent for #30: Tools access

From the intent comment on the issue. Nobody answered its open questions, and the issue says "Figure out how to do this and implement it", so the answers below are the defaults this spec picks. The owner can overrule any of them in review.

## Summary
Let users run a skill or prompt inside Dr Skilz with real tools, so they don't have to test it in another app. There are two modes. **Live** runs call the real tools, for example to do a real review. **Mocked** runs, for tests, return set values to the model instead of calling real APIs, so repeated tests don't touch real data, use up API limits or reach the internet. The AI call itself still goes out.

## Type and rationale
Feature. Today a skill only runs inside a test case (`runCase`), and the only tools are `read_file` and `run_script` on the skill's own folder. A run can't be given outside tools such as web or HTTP access or MCP servers, and tools can't be mocked.

## Problem or goal
- Add a way to run a skill or prompt once, on any input, from the app, not only through `evals/cases.yaml`.
- Let those runs use the tools a skill needs in real use, beyond the skill's own folder.
- In tests, let tool calls get mocked results, set per case or per suite. Mocked results stay the same across the N runs and across configurations.
- Make it clear whether a run is live or mocked, and limit live side effects to runs the user chose.

## Acceptance hints
- A user can run the open skill or prompt on an input they type and see the answer and every tool call.
- Live runs can use real tools, and the user is asked before risky tools run, like the existing confirmation for scripts.
- `evals/` can declare mocked tool results. During tests, mocked tools return those values and never make real network or API calls. Tests prove this with a fetch that fails if it's called.
- The results record each run's tool calls and whether each one was mocked.
- The existing `read_file`/`run_script` behaviour and the subscription (CLI) paths keep working.

## Open questions and the defaults chosen
1. **Which tools?** Three built-in tools: `read_file`, `run_script` and a new `web_fetch` (GET a web page). A suite can also declare its own tools by name, description and JSON input schema. A declared tool can name a script in the skill folder that implements it in live runs; without a script it can only be mocked. The tool list lives under `tools:` in the suite file (`evals/cases.yaml`, or `<prompt>.evals.yaml` for a prompt). `web_fetch` is opt-in: it's offered only when the suite lists it. Later: MCP servers, behind the same registry. Not planned: `web_search`, because the app has no search provider.
2. **Which providers?** Tools and mocks run only when the request reaches the Anthropic API with a key, because that's the only tool loop in Dr Skilz. In a test, a case that needs mocks or declared tools on another route (Claude Code, Codex, OpenAI or Ollama) doesn't run: it's reported as an error that explains why. Cases without mocks or declared tools run as they do today. The Run page explains the same limit and turns off Mocked mode on those routes. Claude Code and Codex use their own tools, which Dr Skilz can't see or mock.
3. **A mocked call with no matching entry:** the model gets a tool error ("No mock for web_fetch matches …"), and the run is marked with a warning. The call never falls through to a real one, and the warning alone doesn't fail the run.
4. **How mocks are written:** by hand in YAML. Per-suite defaults and per-case overrides match on the tool name and, optionally, a subset of the arguments. Each mock returns a fixed text or JSON result, or an error. Recording mocks from a live run, and having the assistant draft them, can come later.
5. **Where a single live run goes:** a new **Run** page in the sidebar, between Edit and Review. It shows the answer and every tool call, each marked Live or Mocked. Before its first live run with risky tools (`web_fetch`, scripts), a skill asks once per session, like the scripts dialog on the Tests page.
