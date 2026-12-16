# Dr Skilz

Dr Skilz, "the doctor of AI skills", is a desktop editor for writing AI skills and prompts on Windows and macOS. It helps anyone, technical or not, write a skill or prompt that gets the result they want **consistently**, at the **lowest cost and time**, and it teaches why as it goes.

> **Status: early.** Dr Skilz is a fork of [Markus](https://github.com/ianlee74/markus), a frameless Markdown editor. Today it is that editor under its new name; the skill features are being built milestone by milestone. See [docs/design.md](docs/design.md) for the design, the mockups and the build plan.

## What it will do

- **One skill at a time.** Open a skill folder (`SKILL.md` with `scripts/`, `references/` and `evals/`) or a single prompt file. Switch between recent skills with Ctrl+P.
- **An expert assistant** that knows each Claude and OpenAI model's preferences. It suggests edits inline, writes snippets you can apply, and explains why a sentence should be reworded or removed.
- **Review for a chosen model**, with inline comments, a scorecard, or a full rewrite as a diff.
- **Tokens and cost** for every loading stage and model setup, with a monthly projection.
- **Tests** that live in the skill's `evals/` folder. Each test runs several times against each model setup (model, version, effort level), with a judge model for rubric scoring and trigger tests for when a skill should load.
- **Local history** with labelled checkpoints and test scores, kept out of your source folder until you commit.
- **Your choice of AI:** your own API key, your Claude or ChatGPT subscription, or a local model through Ollama.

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
