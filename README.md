# Dr Skilz

Dr Skilz, "the doctor of AI skills", is a desktop editor for writing AI skills and prompts on Windows and macOS. It helps anyone, technical or not, write a skill or prompt that gets the result they want **consistently**, at the **lowest cost and time**, and it teaches why as it goes.

Dr Skilz is a fork of [Markus](https://github.com/ianlee74/markus), a frameless Markdown editor. See [docs/design.md](docs/design.md) for the design and the mockups.

## What it does

- **One skill at a time.** Open a skill folder (`SKILL.md` with `scripts/`, `references/` and `evals/`) or a single prompt file. Switch between recent skills with Ctrl+P and flip back with Ctrl+Tab.
- **Build a new skill by answering a few questions.** Describe what you want; the assistant asks what it needs to know, then writes the skill and its tests.
- **An expert assistant** that knows each model's preferences. It suggests rewrites with a reason for each, writes snippets you can insert, apply or copy, and answers questions about the open file, the selection, or whatever page you're on (run, review, tests, costs, history or settings). Show or hide it from the title bar (Ctrl+Shift+A) and drag its edge to make it wider. Start a new chat at any time, reopen earlier chats, and archive or delete old ones; chats are saved on your computer.
- **Review for a chosen model:** a scorecard, comments beside the text in the editor that you can accept, reject or discuss with the assistant, or a full rewrite as a diff. **Optimize** repeats review and accept all fixes, showing the score, time and cost of each pass, until you stop it or it reaches a target score, a time limit or a cost limit.
- **Tokens and cost:** what the model reads and when, and the cost per run on every model.
- **Tests** in the skill's `evals/` folder, a folder per case in the layout `claude plugin eval` reads, so the official runner can run them too. Fixture files let a test bring its own data, tests can copy in other skills a skill relies on, and each case also runs without the skill to show how much it helps. Each case runs several times on each model and effort level you pick, with must-include and must-avoid checks, rubrics scored by a judge model, and trigger tests. Claude runs can run the skill's scripts in a temporary copy of the folder. Tests can declare tools under `tools:` and give them fixed results under `mocks:`, so repeated runs never call real APIs or the web. Tools and mocks run on the Anthropic API. Open the tests file to see a plain-English note beside each case and trigger, and ask the assistant to explain or improve one. Cases the test advisor suggests are checked for bad tests before they appear, and a run pauses to ask when a case's first failures show the test itself is wrong.
- **Run** a skill or prompt once on any input, with attached files or images, with live tools (web fetch, the skill's scripts and tools you declare) or with the mocks from your tests. A live log shows each step with the time, tokens and estimated cost, Stop ends the run at once, and you see every tool call.
- **Local history** with undo, checkpoints and versions saved at every commit, review and test run. History mode compares any two versions across every file, the review scores and the test results. All kept outside your source folder.
- **Your choice of AI:** your own Anthropic or OpenAI API key, your Claude or ChatGPT subscription (through Claude Code or Codex, signed in on this computer), or a local model through Ollama. Keys stay in your system's secure storage. Without an API key, Claude and OpenAI models run on the subscription automatically; Settings can prefer the subscription even when a key is saved.

## Model profiles

Each model Dr Skilz knows about has a profile in [profiles/](profiles/): prices, limits, effort levels and prompting guidance. Installed copies download newer profiles from `main` once a day (or from Settings → AI providers), so profile updates don't need a release.

Settings → AI providers also lists every chat model your connected providers offer, including new ones without a profile yet. Those can be used as the assistant model; they have no writing guidance and show "Not verified" in the price columns until a profile adds a price. Claude prices are read from Anthropic's pricing page when Dr Skilz can reach it, and the last prices read are kept when it can't. GPT prices come from the profiles. Any provider can be turned off there. Dr Skilz then stops using it and stops listing its models, without forgetting its key.

The [knowledge-refresh skill](plugins/dr-skilz/skills/knowledge-refresh/SKILL.md) checks each model against its vendor's documentation, updates the profiles and opens a pull request. It ships in the `dr-skilz` Claude Code plugin from this repository:

```
/plugin marketplace add ianlee74/dr-skilz
/plugin install dr-skilz@dr-skilz
```

Then run `/dr-skilz:knowledge-refresh` in a checkout of this repository, or on a schedule, for example as a weekly cloud scheduled task. It rereads only the [pinned sources](plugins/dr-skilz/skills/knowledge-refresh/references/sources.json) that changed since the last run, searches for anything they miss, logs each run in [history.md](plugins/dr-skilz/skills/knowledge-refresh/references/history.md), and suggests credible new sources in its pull request. To pin a suggested source, move it from `suggested` to `sources`; to turn one down, move it to `rejected` with a reason.

After editing profiles by hand, run `node scripts/profiles-index.mjs`.

## Development

Use Node.js 24 or newer and npm with Electron's install script enabled.

```sh
npm ci
npm start
```

- `npm run build` type-checks and builds the renderer, main process and preload.
- `npm test` runs tests with temporary files.
- `npm run test:renderer` tests the built UI in installed Chrome with a simulated desktop bridge.
- `npm run test:desktop` launches Electron against a temporary profile and checks recovery across relaunches.
- `npm run package` builds distribution files for the host operating system.

Run the build before the two UI tests.

## Release batching

Pull requests run desktop checks without scheduling a release. A push to `main` starts a 30-minute quiet period. Another push restarts the timer and cancels any superseded candidate build. The **Release now** workflow can also be run manually on `main` to skip the wait.

Dr Skilz considers all changes since the latest published stable release and takes the highest applicable bump once. It uses the merged PR title and description, falling back to the commit message for direct pushes.

| Change | Version bump |
| --- | --- |
| `feat!:`, another type with `!`, or a `BREAKING CHANGE:` footer | Major |
| `feat:` | Minor |
| `fix:`, `perf:` and unrecognized titles | Patch |
| `docs:`, `test:`, `ci:`, `build:` and `chore:` | None |

Use one of `release:major`, `release:minor`, `release:patch` or `release:none` to override an individual PR. Conflicting labels stop the batch. A batch with no release-worthy changes produces no release, even when started manually.

Both Windows and macOS must pass tests and package the same version. A separate publication workflow checks that the candidate still matches `main`, records the version in both package files and publishes the tagged installers, updater metadata and generated release notes. The version commit is pushed with the write deploy key in the repository secret `RELEASE_DEPLOY_KEY` (the Actions token when it is unset), and the `main` ruleset lets deploy keys bypass it. Manual version tags stage draft releases; the first release (`v0.1.0`) is made this way, because automatic releases count from the latest published one.

Configure platform signing credentials (`CSC_LINK`, `CSC_KEY_PASSWORD`) and macOS notarization for distribution. Installed builds check for updates shortly after launch and then every hour.

MIT licensed. See LICENSE. Based on Markus, also MIT licensed.
