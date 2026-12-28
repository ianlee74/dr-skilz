# Knowledge refresh history

One section per run, newest first. Each run adds its section here before it opens its pull request; never edit an earlier section.

Each section records:

- **Sources**: changed, new, unchanged and unreachable counts from `check-sources.mjs`, and the URLs of any that changed or were unreachable.
- **Pages read**: every page read in full this run, pinned or not.
- **Profiles changed**: per model, what changed (old → new).
- **Searched for**: what was searched to find information beyond the pinned list.
- **Suggested sources**: new credible sources found, and why.
- **Pull request**: its link.

<!-- New runs go below this line. -->

## 2026-12-28

- **Sources**: 12 changed (every page pinned before this run), 5 new (pinned this run for the new profiles), 0 unchanged, 0 unreachable. The llama3.2 and qwen3 facts we use hadn't changed; those pages show download counts and ages, so they will probably show as changed on most runs.
- **Pages read**: every pinned page. Also the Claude Opus 5.6 and Sonnet 5.6 what's-new and prompting pages, the Haiku 5.5 and Fable 5.2 prompting pages, https://platform.claude.com/docs/en/build-with-claude/effort, https://platform.claude.com/docs/en/about-claude/model-deprecations, https://developers.openai.com/api/docs/guides/latest-model, https://developers.openai.com/api/docs/models/gpt-6-sol, and the Ollama pages for qwen4, qwen3.8, gemma4, muse-glimmer-1.5 and inkling-2-mini. Read in part: https://developers.openai.com/api/docs/guides/reasoning, https://developers.openai.com/api/docs/deprecations and https://developers.openai.com/api/docs/changelog.
- **Profiles changed**:
  - Added claude-opus-5-6 ($4 in / $20 out, cache read $0.20, default effort medium), claude-sonnet-5-6 ($2 / $10, cache read $0.10, default effort medium), qwen4 (1M context), qwen3.8 (256K) and gemma4 (128K on the default tag).
  - claude-opus-5-5 and claude-sonnet-5-5: marked superseded; both are still active.
  - gpt-6.3-astra: default effort not stated → medium.
  - gpt-6.2-sol: notes that effort none is rejected; its default is still not stated.
  - claude-haiku-5-5 and claude-fable-5-2: guidance now warns against asking for written-out reasoning.
  - Prices rechecked and unchanged for all Claude and GPT profiles except gpt-5, which is shut down and no longer priced.
  - Correction to the 2026-12-18 entry: gpt-6-sol is on OpenAI's pricing page, at the price in its profile.
- **Searched for**: new OpenAI, Anthropic and Ollama models in December 2026, and Ollama's popular and newest lists. A third-party report of an invite-only "GPT-Ada" has no page in OpenAI's model list, so it wasn't added. muse-glimmer-1.5 and inkling-2-mini are new and could be added if they become popular.
- **Suggested sources**: the Claude effort page, the Haiku 5.5 and Fable 5.2 prompting pages, and OpenAI's reasoning and latest-model guides. The two deprecation pages suggested on 2026-12-18 are still waiting; both were useful this run.
- **Pull request**: https://github.com/ianlee74/dr-skilz/pull/59

## 2026-12-18 (scheduled run)

- **Sources**: 0 changed, 0 new, 12 unchanged, 0 unreachable.
- **Pages read**: none; every pinned page was unchanged since the last fingerprint.
- **Profiles changed**: none.
- **Searched for**: no web search tool was available in this run, so nothing beyond the pinned list was checked.
- **Suggested sources**: none new; the two earlier suggestions are still open.
- **Pull request**: #59 (this branch).

## 2026-12-18

- **Sources**: 0 changed, 10 new (first fingerprint run), 0 unchanged, 0 unreachable. Two model pages were pinned for the new profiles.
- **Pages read**: all 10 pinned pages, plus the gpt-6.1-terra and gpt-6-luna model pages.
- **Profiles changed**: added gpt-6.1-terra (1M context, $1 in / $5 out, cache read $0.05, default effort medium) and gpt-6-luna ($0.10 / $0.50, cache read $0.01, default effort medium). No other profile changed: Claude, gpt-6.2-sol, gpt-6.3-astra, llama3.2 and qwen3 facts all match the pages. gpt-6-sol and gpt-5 no longer appear on OpenAI's pricing page; left as they are, with their notes.
- **Searched for**: the OpenAI and Anthropic model, pricing and deprecation pages for new models. No web search beyond those pages. The refresh/profiles-2026-12-11 branch named in the request has no branch or PR on origin, so this run started from main.
- **Suggested sources**: OpenAI deprecations page and Anthropic model deprecations page (seen in navigation, not read).
- **Follow-up (same day)**: re-ran the check; 10 unchanged, and the two model pages pinned that morning (gpt-6.1-terra, gpt-6-luna) had their fingerprints saved. No profile changes.
- **Pull request**: see the PR for this branch.
