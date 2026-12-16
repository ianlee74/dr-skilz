---
name: knowledge-refresh
description: Refresh Dr Skilz's model profiles (profiles/*.json and *.md) from the vendors' current documentation, add profiles for new models, suggest new credible sources, and open a pull request. Use when asked to refresh, update or check model profiles, prices or prompting guidance, or when a scheduled knowledge refresh runs.
---

# Knowledge refresh

Dr Skilz ships one profile per model in `profiles/`: `<id>.json` (provider, context window, max output, effort levels, default effort, tokenizer, thinking, pricing) and `<id>.md` (prompting guidance for people writing skills). Installed apps download newer profiles from `main` through `profiles/index.json`, so a merged refresh reaches users without a release.

This skill works in a checkout of the dr-skilz repository. Its run state lives there too, beside this file, and is committed with each refresh:

- `plugins/dr-skilz/skills/knowledge-refresh/references/sources.json`: the **pinned sources**, checked on every run, each with the fingerprint from the last run; `suggested`, sources waiting for a maintainer's decision; and `rejected`, sources a maintainer turned down.
- `plugins/dr-skilz/skills/knowledge-refresh/references/history.md`: one section per run.

Always read and write these paths in the checkout, never in the installed copy of this plugin, which isn't committed anywhere. Below, `KR` means `plugins/dr-skilz/skills/knowledge-refresh` in the checkout.

## Steps

1. **Start clean.** If an open pull request from an earlier refresh (branch `refresh/profiles-*`) hasn't merged, check out its branch and add to it, so its history isn't lost. Otherwise branch from the latest `main`: `git switch -c refresh/profiles-<yyyy-mm-dd> origin/main`.
2. **Read every profile** in `profiles/` and note what each claims and when it was last verified. Read `KR/references/sources.json` and the newest few sections of `KR/references/history.md`.
3. **Check the pinned sources:** `node KR/scripts/check-sources.mjs`. It fetches each pinned URL and reports it as `changed`, `new` (never fingerprinted), `unchanged` or `unreachable`. A source that moved prints its new address: update its `url` in `sources.json`.
4. **Read every `changed` and `new` source in full**, and every `unreachable` one with your own fetch tool. Skip `unchanged` sources: nothing on them is new since the last run. If a profile's facts are all on unchanged sources, that profile needs no recheck.
5. **Always look beyond the pinned list.** Search the web for anything the pinned sources might miss: new models from Anthropic, OpenAI and popular Ollama models, price changes, deprecations and new prompting guidance. Use vendors' own pages for facts; never put a third-party summary's numbers into a profile.
6. **Update what changed.** In the JSON: prices (US dollars per million tokens), `cacheRead`, context window, max output, effort levels and default, thinking. Set `pricing.verified` to today's date only for prices you confirmed, and `updated` to today on any profile you change.
7. **Rewrite guidance in your own words.** Keep each `.md` short (5–8 bullets) and aimed at someone writing a skill: what makes output consistent and cheap on this model. Don't copy sentences from the vendor's docs.
8. **Add new models** that people are likely to run skills on (a new Claude, GPT or popular Ollama model) as new profile pairs, and pin the vendor page each new profile relies on (step 10). Mark models the vendor has retired in their guidance, and remove a profile only once the model no longer works.
9. **Never guess.** If a number can't be confirmed from an official page, set it to `null`, keep `verified: null`, and say why in `pricing.note`.
10. **Suggest new sources; never pin them yourself.** A page found in step 5 is worth suggesting when it is credible (published by the vendor, on its own domain, or an official changelog or announcement) and useful (it holds facts or guidance the profiles depend on that no pinned source covers). Add it to `suggested` in `sources.json` as `{ "url", "provider", "covers", "why", "found": "<date>" }`, unless it is already pinned, suggested or rejected. The exception is a vendor page a new profile from step 8 relies on: pin that directly. Maintainers accept a suggestion by moving it into `sources` (with null fingerprint fields), or decline it by moving it into `rejected` with a reason.
11. **Save the fingerprints:** `node KR/scripts/check-sources.mjs --commit`. Do this only after steps 4–9 are done, so an unfinished run rereads the same pages next time.
12. **Log the run.** Add a section at the top of the runs in `KR/references/history.md`, headed `## <yyyy-mm-dd>`, with the fields listed at the top of that file.
13. **Rebuild the index and test:** `node scripts/profiles-index.mjs`, then `npm test` (the profile tests check every file loads and the index matches).
14. **Open a pull request**, or push to the open one from step 1:
    - If profiles changed, title it `docs: refresh model profiles (<date>)`, with a table of what changed per model (old → new) and the source URL for each change.
    - If no profiles changed, title it `chore: knowledge refresh log (<date>)`. It still carries the new fingerprints and history.
    - Either way, list every suggested source in a **Suggested sources** section, with its URL and why it's worth pinning, so a maintainer can accept or decline it.

## Scheduling

Run this skill on a schedule, for example as a weekly cloud scheduled task or a Night Shift pipeline pointed at this repository. The run needs the `dr-skilz` plugin enabled from this repository's marketplace (`/plugin marketplace add ianlee74/dr-skilz`, then `/plugin install dr-skilz@dr-skilz`), web access, and permission to push a branch and open a pull request.
