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

Prompts can be any UTF-8 text file. Rich rendering applies to Markdown; other text files open in source view.

### AI providers
- Bring-your-own API key, a subscription, or a local model.
- **Subscriptions** follow Night Shift's approach: Dr Skilz never handles the sign-in. It runs the user's own installed, signed-in Claude Code (`claude -p`) or Codex CLI (`codex exec`) as a child process. In subscription mode it strips API keys from the child's environment so billing can't switch, and it ignores the user's own config. Vendor terms for this are still unreviewed (see Night Shift's `docs/VENDOR-TERMS.md`) and must be checked before release.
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
- The **assistant panel** is available on every page from a title-bar button (and Ctrl+Shift+A). Drag its left edge to resize it (280px to 60% of the window; the width is remembered). It sees what's on the current page.

### Teaching
- Teaching aims at the best skill: consistent output, fewest tokens.
- Delivered in context: a **bubble on a sentence or paragraph** explaining why it should be reworded and offering the rewrite, or explaining why it should be removed (for example, because it causes confusion).

### Review
- Review the open file, optionally targeted at a selected model.
- Output scales with the issue: inline comments, a scorecard, or a full rewrite as a diff.
- **Comments appear in the editor**, in Rendered and Source modes. Each one underlines its quoted text in its severity colour and has a bubble lined up beside it in a right-hand margin, with **Accept** (apply the rewrite, recorded in History as the assistant's), **Reject** (dismiss it, text unchanged) and **Discuss** (fill in the assistant's question box with the comment and its quote; nothing is sent until you press Enter). When the editor is narrow, for example with a wide assistant, the margin shrinks to a gutter of dots that open the bubble as a popover. Comments whose text changed, appears more than once, or can't be found in Rendered mode are listed under "Not shown here". A **Comments (N)** button in the crumbs shows or hides them.
- The **Review page** keeps the scorecard, the summary, each comment's status (Open, Accepted, Rejected, Already changed, Appears more than once) with **Show in editor** and **Restore**, and the full rewrite as a diff.
- Comment states live with the review in memory: "Review again" resets them and they aren't kept across restarts.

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
- The **assistant writes tests** for you (drafts cases from the skill's description and examples). Guiding principle: the assistant does as much of the work as possible.
- **Tools in tests are mocked.** `web_fetch` and declared tools get their results from `mocks:` (suite defaults, then per-case overrides, matched on tool name plus a subset of arguments). An unmatched call returns a tool error to the model and marks the run with a warning. It never falls through to a real call. `read_file` and allowed scripts still run for real, and a matching mock overrides them too. Unmocked scripts can still reach the network, so mocked tests aren't fully offline unless the scripts are mocked too.
- **Tools run only on the Anthropic API.** A case that needs mocks or declared tools on Claude Code, Codex, OpenAI or Ollama is reported as not run. Claude Code and Codex use their own tools, which Dr Skilz can't see or mock.
- **Declared tools** have a name, description and JSON input schema. They can name a script that implements them in live runs, which gets the input as JSON on stdin. The format, in `evals/cases.yaml` (or `<prompt>.evals.yaml`):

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

### Running
- The **Run** page runs the open skill or prompt once, Live or Mocked, and shows the answer and each tool call. Live runs ask once per skill per session before risky tools (`web_fetch`, scripts). `web_fetch` is GET-only, http/https, with a 15 s and 1 MB limit, and no cookies or credentials. It can reach `localhost` and the local network, which is useful for testing local APIs and is why it needs consent. MCP servers and `web_search` are later work.
- Mocked runs use the suite's mocks, plus a chosen case's mocks first, and never run scripts or live tools. On Claude Code, Codex, OpenAI or Ollama the page turns Mocked off and says why. Run results stay in memory until the app closes.

### Version history (local, not in the source)
- **Undo history:** long, covers both user and assistant edits.
- **Checkpoints:** manual, labelled.
- Versions carry **test scores** so you can compare and roll back to the better one.
- For a skill, a version is a snapshot of **all files in the folder**.
- **Commit** writes the current version to the source file(s), then **deletes** the local history.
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
| 3 | Review | Comments inline in the editor's right-hand margin with Accept / Reject / Discuss; the Review page keeps the model-specific scorecard, summary, comment status and rewrite diff |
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
6. **Review.** Comments, scorecard per target model, full rewrite as a diff.
7. **Tokens and cost.** Per-stage token counts, cost per model setup, projection, savings.
8. **Tests.** `evals/` format, runner with N runs per setup, judge model, trigger tests, sandboxed scripts, the assistant writing tests.
9. **New skill interview.**
10. **Knowledge-refresh skill** that updates the model profiles and opens a PR.

## Open questions
Tracked in the planning conversation; answers get folded into Decisions above.
