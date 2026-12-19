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
