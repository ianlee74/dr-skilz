# Plan for #30: Tools access

Build in this order. Run `npm test` after each step that touches `desktop/` or `src/evals.ts`. Run `npm run build && npm run test:renderer` after the UI steps.

1. **Suite format.** In `src/evals.ts`:
   - Add the `Mock`, `SuiteTool` and `ToolCall` types, `Case.mocks`, `Suite.tools` and `Suite.mocks`.
   - In `parseSuite`, parse them and add the validation errors.
   - Add `matches`, `mockFor`, `toolNotes` and `toolCalls`.
   - Add `warnings` to `RunResult` and to `runResult`.
   - Make `mergeDraft` keep existing case `mocks`, and add the commented-out example to `TEMPLATE`.

   Check: the new cases in `tests/evals.test.mjs` pass, and so do the existing ones.

2. **Tool loop records.** In `desktop/providers.ts`, `agent()`:
   - accepts handler results of `string | { output, mocked }`;
   - records `ToolCall`s with the output capped at 2,000 characters and `error` set when the handler throws;
   - returns `tools: ToolCall[]`.

   Check: the existing turn-limit test and the new records test in `tests/providers.test.mjs` pass. The records test swaps the global `fetch` for one that throws.

3. **Tool registry.** In the new `desktop/tools.ts`:
   - move `read_file`/`run_script` here from `runner.ts`;
   - add `web_fetch` with an injected fetch and its limits: http/https only, manual redirects (at most 5), 15 s, 1 MB, 100k characters;
   - add declared tools backed by `runScript` with the input as JSON on stdin;
   - add `toolsFor`.

   Check: the `web_fetch` live tests and the declared-script tests in `tests/runner.test.mjs` pass.

4. **Runner.** In `desktop/runner.ts`:
   - extend `CaseRequest` with `mode`, `tools`, `mocks` and `live`;
   - add `deps.fetch`;
   - write the handler order: mock, then the mocked-mode fallback, then the live implementation;
   - add warnings for unmatched calls;
   - add the prompt tool path;
   - make `skillSystem` name the tools offered;
   - add the "Mocked tools need an Anthropic API key" error for other routes, and keep today's paths when a request needs no tools.

   Check: the mocked and live runner tests pass, and the throwing fetch is never called in mocked mode. The test that `viaCli`/`chat` are unchanged passes.

5. **IPC.** In `desktop/main.ts`, pass `{ fetch }` to `runCase` and add `case "route"`.

   Check: `npm run build` type-checks, and `npm run test:desktop` still passes.

6. **Tests page.** In `src/app.tsx`:
   - `runTests` sends `mode: "mocked"`, `tools`, and `mocks: { suite, case }`, and stores `tools`/`warnings`;
   - the failed-run block lists the tool calls with `mocked`/`live` tags (through `toolCalls()`);
   - each case gets a `⚠` warning line.

   Style the list in `src/style.css`. Update the `runCase` stub in `tests/renderer.mjs` to return records and a warning, and assert on them.

   Check: `npm run test:renderer`.

7. **Run page.** Make these changes:
   - `src/model.ts`: add `View` `"run"`.
   - `src/app.tsx`:
     - add the `NAV` entry (`Play` icon) and the `RunView` component in `MainView`;
     - keep run state in a `runState` map per workspace (input, model, effort, mode, mocks-from, last result, busy);
     - add the `liveOk` set, the consent dialog and the `route` lookup;
     - add the Assistant context in `contextFor`.
   - `src/style.css`: the Run page layout, the Live/Mocked tags, the tool-call details.

   Mocked runs send `scripts: false` and `live: false`. Live runs send `scripts` and `live` from the consent choice. Labels and states are in design.md.

   Check: the Run page steps in `tests/renderer.mjs` (consent once, Run without live tools, Mocked payload, CLI note) pass.

8. **Docs.** Update the Testing section and the Workspace model nav in `docs/design.md`, add a "Running" bullet, and update the Tests bullet in `README.md` and add a Run bullet. Use the text in design.md under "User docs".

   Check: read them back against the shipped labels.

9. **Full check.** Run `npm test`, `npm run build`, `npm run test:renderer` and `npm run test:desktop`. Then try it by hand on an Anthropic key:
   - a skill with `tools: [web_fetch]` and one mock;
   - a Tests run (mocked, with the network off, to confirm nothing breaks);
   - a Run page live fetch of a public page.
