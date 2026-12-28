# Dr Skilz design

Status: **built** (milestones 1–10), subscriptions included.

Dr Skilz (repo: `dr-skilz`) is a desktop editor for writing AI skills and prompts with an expert assistant. Its goal is to help anyone, technical or not, write a skill or prompt that gets the desired output **consistently**, at the **lowest cost and time**, and to teach them why as it goes.

## Decisions

### Foundation
- **Fork of Markus** (Electron, TypeScript, React, Vite; Milkdown rich editor + CodeMirror source view). Inherited: frontmatter formatting, folder sidebar, recovery snapshots, themes, export, release pipeline.
- **Platforms:** Windows and macOS. **License:** MIT, open source.

### What you edit
Two document kinds:
1. **Skill**: a folder (`SKILL.md` with YAML frontmatter, plus optional `scripts/`, `references/`, assets). Follows the Agent Skills layout used by Claude and OpenAI Codex.
2. **Prompt**: a single file.

Out of scope for now: installing, packaging or publishing skills. The user opens a skill folder that's already where it belongs, or in a Git repo they commit themselves.

Prompts can be any UTF-8 text file. Rich rendering applies to Markdown. Code files (JSON, TypeScript, JavaScript, Python, YAML, Shell, HTML, CSS) open in the code view, coloured for their language. Ctrl+/ (**Show formatted code**) shows them formatted with Prettier; that view is editable, but the file only changes when you edit, and an edit there saves the formatted version. **Show code as saved** goes back. Python and shell are coloured but not reformatted. Other text files open in source view, as before.

### AI providers
- Bring-your-own API key, a subscription, or a local model.
- **Subscriptions** follow Night Shift's approach: Dr Skilz never handles the sign-in. It runs the user's own installed, signed-in Claude Code (`claude -p`) or Codex CLI (`codex exec`) as a child process. In subscription mode it strips API keys from the child's environment so billing can't switch, and it ignores the user's own config. Vendor terms for this are still unreviewed (see Night Shift's `docs/VENDOR-TERMS.md`) and must be checked before release.
- Each provider can be **turned off** in Settings → AI providers. A provider that's off gets no requests, isn't asked for models and isn't used as a fallback, and keys found in the environment are ignored. Its saved key and address are kept for when it's turned back on. All providers are on by default.
- The **assistant's** model is configurable; default **Claude Opus 5.5**.
- The **test** model is picked per run (see Testing).

### Model knowledge
- One **model profile** per model: prompting guidance (from Anthropic's per-model guidance and the best available OpenAI guidance), pricing, context limits, effort levels, tokenizer. Stored as Markdown + JSON, shipped with the app, updated independently of app releases.
- New models are added by adding a profile.
- A **knowledge-refresh skill** (shipped in this repo as the `dr-skilz` Claude Code plugin, under `plugins/dr-skilz/`) finds the latest information for each model and updates the profiles. It's meant to be scheduled externally (for example as a cloud scheduled task or Night Shift pipeline) and to open a PR with its changes. It keeps a list of pinned sources with a fingerprint of each, so it rereads only the pages that changed, logs every run, and suggests credible new sources for a maintainer to pin.

### Editing with the assistant
Three ways to change text, all available:
- **Inline suggestions** in the document (accept or reject).
- **Snippets in the assistant panel** you can insert, apply or copy.
- **Direct editing** by the user.
- The **assistant panel** is available on every page from a title-bar button (and Ctrl+Shift+A). Drag its left edge to resize it (280px to 60% of the window; the width is remembered). It sees what's on the current page. Conversations are **chats**, kept per skill or prompt, plus one set for when nothing is open. **New chat** (header) starts an empty one, so earlier turns aren't sent again. **Chats** lists earlier chats, newest first, with their message count and when they were last used. Click one to reopen it. Archive hides a chat (**Show archived** lists them, and opening one unarchives it), and Delete removes it for good after asking. Chats are titled from their first message and saved locally under the app's data folder, so they survive a restart, and the open chat reopens. Suggestion cards aren't saved, and they clear when you change chats. Nothing is archived or deleted automatically.

### Teaching
- Teaching aims at the best skill: consistent output, fewest tokens.
- Delivered in context: a **bubble on a sentence or paragraph** explaining why it should be reworded and offering the rewrite, or explaining why it should be removed (for example, because it causes confusion).

### Review
- Review the open file, optionally targeted at a selected model.
- **The score must be trustworthy**: the same text always gets the same score (within 0.1), and accepting a checked fix never lowers it. Reviewing unchanged text again is exact, since the last review stands; a fresh review (another reviewer model or target, or a new checklist version) is repeatable within 0.1 on most files but not guaranteed. So:
  - The review is a **fixed checklist** (`CHECKS` in `src/review.ts`, versioned by `RUBRIC`) in five areas: Clarity, Consistency, Token efficiency, Description (SKILL.md only) and Fit for target. **The score is computed in code** from the votes: each check earns the share of samples that pass it (a code check earns all or nothing), each area is 1 + 4 × the mean credit of its checks, and the overall is the mean of the areas, rounded to 0.1 once. Partial credit is what makes fresh reviews repeat: a check the samples split on would otherwise flip between all and nothing, and one check is worth 0.2–0.5 of the overall score, so no voting threshold could keep two fresh reviews within 0.1 (measured by replaying 24-sample pools: about a quarter of files flipped under every threshold tried).
  - **What can be checked without judgment is checked in code**: frontmatter, name and description limits, SKILL.md length, vague words ("appropriate", "etc."), hedges ("try to", "if possible"), shouting ("MUST", "!!"), "think step by step" instructions and a first- or second-person description. Each flagged line is its own issue. Words in code, inline code and double-quoted literals (a trigger phrase like "interview me", a marker like "!!!") don't count. The model judges only what needs reading: the output is stated, ordered steps are numbered, contradictions, repeats, filler, examples that break the file's own rules, prohibitions with no alternative, and the description's what and when.
  - Checks that were too subjective to judge the same way twice (consistent names, defined terms, unneeded background, "goes against the target model's advice") were dropped after measuring them.
  - **Samples vote.** Seven samples judge every check, and four more are added (up to nineteen) while they disagree on any check. A check fails (and gets comments) when most samples fail it. A check that can fail in several places fails only at places most samples point to; when they fail it in different places, nothing is certain enough to fix, and it passes, though it still loses the credit those samples took. The checklist on the Review page shows how many reads passed a split check and the place the others pointed to.
  - **Every comment is one place a check fails**, and every failing place is a comment. A file that passes everything gets no comments, so the reviewer can't keep inventing nitpicks.
  - **Fixes are checked twice before they're offered.** Each fix alone: three verifiers vote on whether it removes its problem without failing a check that passes now (code checks are simply re-run on the edited text, and a fix that leaves a sentence unfinished, ending a paragraph on a comma or "and", is dropped in code). Then all fixes together (the lookahead): the file is reviewed as it would be with every fix accepted, and any fix whose lines hold a new failure, or the place the dissenting samples point to when a passing check loses credit, is dropped and the rest are tried again, up to three times. When no combination survives, the most important fix that's clean on its own is offered instead. If the lookahead still finds a check failing in text that was already there (places the first vote didn't agree on), those places are listed as comments too and get fixes in one more pass, so accepting every fix doesn't leave the check failing. A fix the checking drops is still shown, labelled **Not checked** with the reason (it may leave a sentence unfinished, checking didn't confirm it fixes the problem, it may make another check fail, it overlaps another fix, or no set of fixes passed checking together), so every comment can be fixed. Keeping these costs no extra requests. Accept all and Optimize never apply it, and accepting it means the next review judges the file again instead of carrying verdicts from the lookahead. See [decision 0053](decisions/0053-unchecked-fixes.md).
  - **Verdicts carry over** from the file's last review (same checklist, target and reviewer model). A problem whose text is still there word for word is the same problem. For a check that passed, a new problem counts only if it involves text that wasn't there before, so unchanged text can't start failing it and the score can't drop over text nobody touched. For a check that already failed, every place found now counts, old text included: otherwise the carried score drifts above what a fresh review gives (measured: up to 0.5 before this rule). A check's credit carries with it: one judged again takes the fresh credit only when its problem (or, for a check most samples still pass, the place the others point to) is in new text, otherwise the higher of the old and the fresh. Reviewing unchanged text sends nothing. After accepting offered fixes and nothing else, the next review starts from what the lookahead already found. The last full review of each file is kept across restarts, and beside it a score history: up to 50 reviews per file, scores only, for up to 40 files (both in local storage).
  - "Accept all N fixes" applies every checked fix at once (its title says so when an unchecked one is open). There's no model-written full-file rewrite any more: it changed everything at once, couldn't be verified, and was the main cause of scores drifting down.
  - **Optimize** (beside Review) repeats *review, then accept all fixes* on the open file. After each review it stops, in this order, when the overall score is at or above **Stop at score** (the fixes aren't applied, so the file matches the scorecard), when no open comment has a checked fix, when the score isn't strictly higher than the run's previous pass, or after 20 reviews (a hard limit). Otherwise it applies the fixes as one History step ("accepted N review comments", by the assistant), so each pass can be undone on its own, and reviews again. It also stops when a pass applies nothing. **Max minutes** and **Max cost ($)** are checked before every request, along with Stop: requests already sent can't be cancelled, so they finish and their cost counts, and a limit can be passed by up to one parallel batch (7–19 requests). An unfinished pass is thrown away; nothing from it is saved or applied, and the file stays as the last finished pass left it. The cost limit is disabled when the reviewer model has no price, and a run with a cost limit stops if a request's price turns out unknown. Nothing is locked during a run: editing the file, switching files or workspaces, or changing "Written for" or the reviewer model stops it, with the reason. A line under the buttons shows the pass, the score from start to latest, the time and the cost, then why it stopped; the scorecard and Score history update after each pass, and the Review nav button shows a dot while a run goes on another page. The limits start empty (off) and the last ones used are kept in local storage. There's no CLI command, since the CLI has no review command.
  - A review sends 7–19 requests to judge, 3 to verify, one to write missing fixes and 7–19 per lookahead round, so a first review of a file with problems is typically 20–60 requests. A file every sample agrees on takes 7. That is the price of a repeatable score.
  - `scripts/review-bench.mjs` measures all this against real models: repeatability over fresh reviews, and scores over rounds of accepting fixes, compared with a fresh review at every round. It costs money, so it isn't part of `npm test`. Fixtures are in `tests/fixtures/review/`.
- **Comments appear in the editor**, in Rendered and Source modes. Each one underlines its quoted text in its severity colour and has a bubble lined up beside it in a right-hand margin, with **Accept** (apply the rewrite, recorded in History as the assistant's, whether it was checked or is labelled **Not checked**; an unchecked one is a plain button and its History step says "(not checked)"), **Write a fix** on a comment with no rewrite (one request for a fix, shown as Not checked before anything changes; a general or repeated comment then moves beside the line the fix quotes), **Reject** (dismiss it, text unchanged) and **Discuss** (fill in the assistant's question box with the comment and its quote; nothing is sent until you press Enter). When the editor is narrow, for example with a wide assistant, the margin shrinks to a gutter of dots that open the bubble as a popover. Comments whose text changed, appears more than once, or can't be found in Rendered mode are listed under "Not shown here". A **Comments (N)** button in the crumbs shows or hides them.
- The **Review page** keeps the scorecard, the summary, each comment's status (Open, Accepted, Rejected, Already changed, Appears more than once, About the whole file) with **Show in editor** and **Restore**, and the full checklist with each check's result.
- **Score history** on the Review page, above the comments, shows every earlier review of the open file: a chart of the overall score and a small chart per area on a 1–5 scale (spaced by review, not by time), and a list, newest first, with each review's time, score, change from the one before, target and reviewer (10 rows, then **Show all N reviews**). Wherever the target, reviewer or checklist changed, the line breaks at a dashed marker and the list shows no change, since those scores don't compare directly. Each finished review adds an entry, including one after accepting fixes that sent nothing; a review of unchanged text that repeats the last entry isn't added. Entries hold scores only, not comments or the checklist. The history is keyed by workspace and file path, and Commit and Discard don't touch it.
- Comment states live with the review in memory: "Review again" resets them and they aren't kept across restarts (the review's verdicts are).

### Cost, tokens and performance
- Show token counts and **cost** (cost matters most).
- "Performance" means getting the desired answer **consistently** and **efficiently** (time and cost).

### Testing
- A **test case** is a sample input plus what a good answer looks like: an exact answer, must-include / must-avoid items, or a rubric scored by a judge model.
- A **run configuration** is a core part of every test: **model + model version + effort level** (plus provider). The same tests can run against several configurations side by side to find the cheapest, fastest one that still passes consistently.
- Each case runs **N times**; results report pass rate (consistency), latency, tokens and cost.
- **Trigger tests** check whether the skill's `description` makes a model use it when it should and skip it when it shouldn't. In v1.
- **Full script execution:** skills' `scripts/` really run, each run in its **own sandbox**.
- Tests live **in the skill folder** under `evals/`, so they're committed and shared.
- **A skill's tests are case folders**, the layout the official `claude plugin eval` runner reads, so the same tests run in both. Each case is `evals/<case>/prompt.md` (frontmatter such as `runs`; the body is the request) plus `evals/<case>/graders/*.md`. Must-include and must-avoid checks are case-insensitive `regex` graders that allow any spacing; a rubric is an `llm` grader. Trigger tests are cases with one `tool_used: Skill` grader (`max: 0` for should-skip). Dr Skilz also runs `tool_used`, `tool_order` and custom `regex` graders; `file_exists` and `baseline` graders show as not run.
- **What only Dr Skilz runs** goes in `evals/drskilz.yaml` (every case) and `evals/<case>/drskilz.yaml` (one case), which the official runner ignores; `prompt.md` rejects unknown keys, so they never go there. Setups and runs, declared tools and mocks, `baseline: false`, and:
  - **`files:`** fixture files written over the skill's own for a run (`references/answers.md: files/sample.md`, sources below `evals/`, or inline `{ content: ... }`), so a test brings its own data instead of relying on reference files that change over time.
  - **`skills:`** other skills the skill relies on, copied into each run as `skills/<name>/`. A fixture file that replaces `skills/<name>/SKILL.md` stubs one out. Only folders with a `SKILL.md` are read, text files only.
  - The Tests page tags cases that use these, since the official runner will run them differently.
- **Runs without the skill.** Each case also runs with no skill at all (no system prompt, no skill files; declared tools and mocks still apply), like the official runner's without-plugin arm. Cells show the pass rate with the skill, without it, and the gain; the summary row gives the average gain. Graders marked `arm: with-only`, and skill-fired checks, count only with the skill. A switch below the table turns this off.
- **Old `evals/cases.yaml`** suites still work; the Tests page offers to convert them, and conversion removes `cases.yaml` at commit. New skills start with case folders. Prompts keep `<prompt>.evals.yaml`.
- The **assistant writes tests** for you (drafts cases from the skill's description and examples). Guiding principle: the assistant does as much of the work as possible.
- **Tools in tests are mocked.** `web_fetch` and declared tools get their results from `mocks:` (suite defaults, then per-case overrides, matched on tool name plus a subset of arguments). An unmatched call returns a tool error to the model and marks the run with a warning. It never falls through to a real call. `read_file` and allowed scripts still run for real, and a matching mock overrides them too. Unmocked scripts can still reach the network, so mocked tests aren't fully offline unless the scripts are mocked too.
- **Tools run only on the Anthropic API.** A case that needs mocks or declared tools on Claude Code, Codex, OpenAI or Ollama is reported as not run. Claude Code and Codex use their own tools, which Dr Skilz can't see or mock.
- **Declared tools** have a name, description and JSON input schema. They can name a script that implements them in live runs, which gets the input as JSON on stdin. The format, in `evals/drskilz.yaml` (or an old `evals/cases.yaml`, or `<prompt>.evals.yaml`):

  ```yaml
  tools:
    - web_fetch                          # built-in, offered only when listed
    - name: lookup_order
      description: Look up an order by id in the shop's API.
      input: { type: object, properties: { id: { type: string } }, required: [id] }
      script: scripts/lookup_order.py    # optional; live runs only
  mocks:                                 # defaults for every case
    - tool: lookup_order
      result: { id: "42", status: shipped }   # text, or JSON for anything else
  cases:
    - name: Missing order
      input: Where is order 99?
      mocks:                             # checked before the defaults
        - tool: lookup_order
          match: { id: "99" }
          error: Order not found
  ```
- **Test notes.** With the tests file open in Source mode, each case and trigger has a **note** beside it in plain words: what it sends, how it passes (a judge model scores the rubric), and which tools are mocked. Rules shared by every case (runs and setups, text checks ignoring case and spacing, tools only on the Anthropic API) are shown once at the top of the margin. Notes warn about certain mistakes: no checks, an empty input, text that is both required and forbidden, unused mocks, and trigger tests that are all use or all skip. Code writes the notes, with no model call, and they update as you type; invalid YAML shows the error instead. Click a note to see it in full and to use **Explain**, which fills in the assistant's question with the case's lines without sending it. The **Notes (N)** button in the crumbs hides or shows them. Narrow editors (including the default window with the assistant open) show a gutter of dots instead, with a **Notes info** button for the shared rules. Review comments on the same file take the margin while they're shown.
- **The Tests page is one table**: a row per case (plus one row for the trigger tests), a column per setup, and a Diagnosis column. Each cell shows the share of runs that passed; cells that can't run on a setup (mocked tools off the Anthropic API) show **n/a**. A summary row gives pass rate, average cost and time and **best value** per setup, for kept cases only.
- **Setups** sit behind a gear in the table's corner: model, effort, route, cost per pass, on/off (`off: true` keeps a setup in the file without running it) and runs per case.
- **Scoped runs.** Tick rows and **Run selected**, or use the split button's **Run all**, which ticks every row first. Rows that aren't run keep their last results. While tests run, a **live panel** with progress and Stop takes the run bar's place, and cells fill in (running, queued, then a percentage) as runs finish. If a case fails twice early in a run, and a quick diagnosis says the test is wrong while runs of it are still waiting to start, the run pauses and asks: **Skip this case**, **Run them all** or **Stop the run** (Esc means Stop). Runs already started finish either way. A skipped case's cell shows its pass rate over the runs that completed, and a run that skipped a kept case doesn't update the skill's metrics. With few runs per case, every run has often started before the second failure, so there is nothing to pause; the diagnosis after the run covers those.
- **Diagnosis.** After a run, each failing case is diagnosed by the assistant's model: is the **test** wrong, the **skill**, or both, per setup, with a suggested change to the case or an addition to the skill. **Apply & rerun** applies it and reruns just that case. A case can also be diagnosed early, during the run (see Scoped runs). A skipped case keeps that diagnosis, and it isn't diagnosed again.
- **Test advisor.** **Suggest more cases** adds suggested cases to the end of the table, marked as suggested and not saved until **Kept**; they can be run alone. Suggestions are checked by the assistant's model before they appear (the button reads **Suggesting…**, then **Checking…**): checks a good answer could fail, such as words that are too literal or a rubric the input can't satisfy. Fixes are applied and show as **Fixed by the check**, with a diff on the Why tab and **Undo**. A problem it couldn't fix shows as **Check found a problem**. A failed check shows **Not checked**, with **Check again**. Cases and trigger tests the advisor thinks add little show **Low value** in the Diagnosis column, with Remove.
- **Cost.** Judging rubrics, checking suggestions and diagnosing failures (after a run or early) use the assistant's model and aren't counted in the cost per run.
- Clicking a case opens an **inspector** beside the table: Diagnosis (or Why, for a suggestion), **Case** (its fields, edited in place and written back to the tests file) and **Runs** (each run's checks, warnings, tool calls and answer).
- The **assistant knows the tests format** and how to write good cases: realistic inputs, `includes` only for words a correct answer must contain, a rubric over `equals` unless there's one right answer, tricky and edge inputs, and a balance of use and skip triggers.

### Running
- The **Run** page runs the open skill or prompt once, Live or Mocked, with the editor's current text (unsaved edits included). Attach text files or images with **Attach**, by dropping them on the input, or by pasting an image: up to 10 files, text up to 1 MB and PNG, JPEG, GIF or WebP images up to 5 MB. Images go to the model as images on the API routes, and into an `attachments/` folder in the run's temporary copy on Claude Code and Codex. While it runs, a live log shows each step with the elapsed time, tokens and estimated cost. **Stop** (or Esc) ends the run at once. On Claude Code and Codex the model can read the skill's files. Once you allow live tools (asked once per skill per session), it can also edit files in the run's temporary copy, which are thrown away afterwards, and run commands, which aren't confined to that copy. Tools it wasn't allowed to use are listed as warnings. Live runs ask once per skill per session before risky tools (`web_fetch`, scripts). `web_fetch` is GET-only, http/https, with a 15 s and 1 MB limit, and no cookies or credentials. It can reach `localhost` and the local network, which is useful for testing local APIs and is why it needs consent. MCP servers and `web_search` are later work.
- Mocked runs use the suite's mocks, plus a chosen case's mocks first, and never run scripts or live tools. On Claude Code, Codex, OpenAI or Ollama the page turns Mocked off and says why. Run results stay in memory until the app closes.

### Version history (local, not in the source)
- **Undo history:** long, covers both user and assistant edits. Commit clears it.
- **Versions** (#44): a snapshot of **all files in the folder**, saved at each checkpoint (manual, labelled), commit, finished review and finished test run. A version carries the review scores and per-case test results of that moment, so any two can be compared and the better one restored. Each file text is stored once; up to 100 versions, dropping the oldest non-commit versions first. Versions survive commit.
- **History mode** (Ctrl/Cmd+Shift+H, or Compare with now on a version) compares version A with version B (or now) across the whole skill: the sidebar has an A/B card and Timeline | Files tabs (files marked M/A/D, with a Changed only filter); Edit shows a read-only side-by-side diff, Review the scores at A and B with a chart, Tests the pass rate, cost, time and each case per setup. See [0044](decisions/0044-suite-history.md).
- **Commit** writes the current version to the source file(s), clears the undo list and saves a commit version.
- Stored in app data, never in the source folder.
- **External changes** (for example a `git pull`) while local history exists: keep the history, show the conflict, and ask whether to commit or discard.

### Look and feel
- Keep Markus's themes and frameless style. Dr Skilz's own identity grows from the testing, skill-folder and assistant features.
- **Name:** the repo is `dr-skilz`; in the app it is always shown as **Dr Skilz**, "the doctor of AI skills". Logo direction: **Pulse** (a heartbeat line across a page, ending in an AI sparkle), chosen from 10 concepts because it reads at small sizes. Colour: **Sunrise** (orange-to-red line and star, page in the theme accent). The heartbeat ends inside the page and the star sits on the paper, clear of every edge, so it stays readable at 16 px (option 3 on the "Pulse E · star fixes" board). It is in the title bar on every screen.
- The **sidebar is redesigned** for skill folders, tests and history (see mockups).

### Workspace model
- **One skill (or prompt) per workspace.** Each workspace keeps its own local history, so switching away loses nothing.
- **Quick switching:** a skill switcher at the top of the sidebar (Ctrl+P) opens a recent list with path, uncommitted state, pass rate and last opened. A title-bar button (Ctrl+Tab) flips to the previous skill.
- **Sidebar (direction C2):** skill switcher, a metrics card (pass rate, cost per run, time, tokens), navigation (Edit, Run, Review, Tests, Tokens & cost, History), the skill's file tree, and Commit / Discard.

## Mockups
Canvas: https://claude.ai/artifact/MNJX35rGDhV69faMQqArVZ (private)

| # | Screen | Shows |
|---|---|---|
| — | Sidebar options A, B, C, C2 | C2 chosen direction |
| 1 | Welcome | Describe-it box, open actions, recent skills and prompts |
| 2 | New skill | Assistant-led interview with steps beside a live draft |
| 3 | Review | Comments inline in the editor's right-hand margin with Accept / Reject / Discuss; the Review page keeps the model-specific scorecard, summary, comment status and checklist |
| 4 | Tokens & cost | Token cost per loading stage, cost per model setup, monthly projection, savings |
| 5 | Tests | Tests × model-setup matrix, per-test runs, judge reasoning |
| 6 | History | Checkpoints, compare two with metric changes and a diff, undo history |
| 7 | Commit | Commit dialog with an on-disk conflict; history-clearing warning |
| 8 | Settings | Providers (subscriptions, API keys, local), assistant, model profiles |

Assumptions shown in mockups that still need a decision:
- Latest test results are written into `evals/` on commit, so scores outlive the local history.
- "Let the assistant merge both" as a conflict option.
- API keys stored in the system keychain.

### Mockups
- Clickable HTML mockups, published as private artifacts for review.

## Build plan
Each milestone is one or more PRs with conventional titles (`feat:`, `fix:`, `chore:`), which drive the release version.

1. **Fork and release pipeline.**
   - Bring in Markus's history from `ianlee74/markus` `main`, without its `v1.x` tags.
   - Rename everywhere: name, `appId`, `productName`, installer names (`DrSkilz-Setup-…`), the updater's GitHub repo, workflow names, artifact prefixes, release titles.
   - Use the Pulse logo as the app icon.
   - Copy the four workflows (`build`, `draft`, `batch` "Release now", `publish`) and the release scripts and tests.
   - Repo setup: copy Markus's labels (`needs-triage`, `confirm-intent`, `triaged`, `ai-ready`, `release:none|patch|minor|major`) and the "Protect main" ruleset (no deletion, no force-push, deploy-key bypass). The owner adds `RELEASE_DEPLOY_KEY` (optional) and signing secrets.
   - Bootstrap release: set the version to 0.1.0, push `v0.1.0` so a draft is built, and the owner publishes it. After that, merges release automatically.
2. **Shell.** Title bar, C2 sidebar, the one-skill workspace, opening a skill folder or prompt file, the recent list and switcher, the file tree, and the Edit view on Markus's editor. Welcome screen.
3. **Local history.** Undo across files, checkpoints, compare, Commit/Discard, detecting changes on disk and the conflict dialog.
4. **Providers and settings.** API keys (keychain), Ollama, then subscriptions. Subscriptions ship only after the vendor-terms review.
5. **Model profiles and assistant.** Profile format and shipped profiles, the assistant panel, snippets, inline suggestions, teaching bubbles.
6. **Review.** Comments with checked fixes, and unchecked ones labelled, scorecard per target model, the checklist.
7. **Tokens and cost.** Per-stage token counts, cost per model setup, projection, savings.
8. **Tests.** `evals/` format, runner with N runs per setup, judge model, trigger tests, sandboxed scripts, the assistant writing tests.
9. **New skill interview.**
10. **Knowledge-refresh skill** that updates the model profiles and opens a PR.

## Open questions
Tracked in the planning conversation; answers get folded into Decisions above.
