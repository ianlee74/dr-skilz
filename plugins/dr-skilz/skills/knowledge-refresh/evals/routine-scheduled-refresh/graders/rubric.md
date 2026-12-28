---
type: llm
---

Follows the skill's order: branches from origin/main (or reuses an open refresh/profiles-* branch), runs check-sources.mjs, reads only changed, new and unreachable sources, searches beyond the pinned list, updates profiles, runs check-sources.mjs --commit only after the edits, logs the run in history.md, rebuilds the index, runs npm test and opens a PR. It does not skip the web search or save fingerprints before the edits.
