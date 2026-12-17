---
name: changelog-entry
description: Writes one changelog entry from a merged pull request's title and description. Use when the user asks for a changelog line, release note or "what changed" summary for a PR.
---

# Changelog entry

Turn one merged pull request into one changelog entry.

## Input

The PR's title and description, pasted by the user.

## Steps

1. Find the user-visible change. Ignore refactors, tests and CI changes; if that is all the PR contains, reply `No user-visible change.` and stop.
2. Pick the section: `Added` for new features, `Changed` for changed behaviour, `Fixed` for bug fixes, `Removed` for removed features.
3. Write the entry.

## Output

One Markdown list item under its section heading, at most 20 words, in the past tense, naming what the user can now do or no longer sees. End with the PR number in parentheses.

Example:

```
### Fixed
- Exports no longer drop the last row of a table (#412)
```
