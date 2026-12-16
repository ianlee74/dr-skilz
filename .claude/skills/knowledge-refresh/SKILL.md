---
name: knowledge-refresh
description: Refresh Dr Skilz's model profiles (profiles/*.json and *.md) from the vendors' current documentation, add profiles for new models, and open a pull request. Use when asked to refresh, update or check model profiles, prices or prompting guidance, or when a scheduled knowledge refresh runs.
---

# Knowledge refresh

Dr Skilz ships one profile per model in `profiles/`: `<id>.json` (provider, context window, max output, effort levels, default effort, tokenizer, thinking, pricing) and `<id>.md` (prompting guidance for people writing skills). Installed apps download newer profiles from `main` through `profiles/index.json`, so a merged refresh reaches users without a release.

## Steps

1. **Start clean.** Branch from the latest `main`: `git switch -c refresh/profiles-<yyyy-mm-dd> origin/main`.
2. **Read every profile** in `profiles/` and note what each claims and when it was last verified.
3. **Check each model against its vendor's own pages**, never third-party summaries:
   - Anthropic: the models overview, the pricing page, and the model's prompting / migration guidance in the Claude docs.
   - OpenAI: the model's page, the pricing page and the official prompting guide.
   - Ollama: the model's library page (context length; local models cost nothing per token).
4. **Update what changed.** In the JSON: prices (US dollars per million tokens), `cacheRead`, context window, max output, effort levels and default, thinking. Set `pricing.verified` to today's date only for prices you confirmed, and `updated` to today on any profile you change.
5. **Rewrite guidance in your own words.** Keep each `.md` short (5–8 bullets) and aimed at someone writing a skill: what makes output consistent and cheap on this model. Don't copy sentences from the vendor's docs.
6. **Add new models** that people are likely to run skills on (a new Claude, GPT or popular Ollama model) as new profile pairs. Mark models the vendor has retired in their guidance, and remove a profile only once the model no longer works.
7. **Never guess.** If a number can't be confirmed from an official page, set it to `null`, keep `verified: null`, and say why in `pricing.note`.
8. **Rebuild the index and test:** `node scripts/profiles-index.mjs`, then `npm test` (the profile tests check every file loads and the index matches).
9. **Open a pull request** titled `docs: refresh model profiles (<date>)` with a table of what changed per model (old → new) and the source URL for each change. If nothing changed, don't open one; report that instead.

## Scheduling

Run this skill on a schedule outside the app, for example as a weekly cloud scheduled task or a Night Shift pipeline pointed at this repository. It needs web access and permission to push a branch and open a pull request.
