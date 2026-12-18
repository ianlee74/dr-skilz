# Intent for #56: Run page UI

Source: the `sdlc:intent` comment on the issue. Nobody answered its open questions. The defaults under "Open questions" were **chosen by this spec, not agreed by the owner**. The owner can overrule any of them in review.

## Summary
Improve the Run page in five ways:
1. Align the Model, Effort and Tools controls.
2. Let the user attach files and images to the request.
3. Show a live log while a run is going, with elapsed time, tokens and estimated cost.
4. Add a Stop button.
5. Let the open skill run without permission failures.

## Type
Feature. Most of this is new capability (attachments, live log, Stop) plus UI polish. Item 5 behaves like a bug, but it belongs to the same Run page request.

## Problem
- **Alignment:** `.run-options` mixes three kinds of element: `label.field.inline` selects, a `div.field.inline` segmented group and the primary Run button. Their padding differs (select 5px, segmented 5px plus an outer border, primary 8px), so their heights and baselines don't match.
- **Attachments:** the input is a plain textarea, and `runCase` only takes `input: string`.
- **Live output:** `runOnce` (`src/app.tsx:5861`) waits on a single `call("runCase")` behind a spinner, and stats only appear at the end. `spawnCli` (`desktop/cli.ts:74`) holds all of stdout until the process exits.
- **Stop:** there is no way to cancel. `spawnCli` kills the child only when its 10-minute timeout runs out, and nothing can abort an API request.
- **Permissions:** on the Claude Code route, runs use a temporary copy of the skill with `--permission-mode dontAsk` and `--allowedTools Read,Glob,Grep`. `Bash` is added only after live-tool consent, and only when the skill has a `scripts/` folder. Every other tool is silently denied. Codex runs `read-only` unless the same two conditions hold.
- **Possible second cause for item 5:** `checkRoot` (`desktop/main.ts:120`) throws "Open this skill first." when the workspace root isn't registered. The screenshot couldn't be read, so we don't know which error the owner saw.

## Acceptance
- The Run page controls share one row height and one vertical centre line.
- Attached files and images reach the model. Images go as image content where the route supports it.
- While a run is going, a log updates live with elapsed time, tokens and estimated cost.
- Stop ends the run at once in the UI, and the work in the background ends within about a second: the CLI process tree is killed or the request is aborted. The run shows as stopped.
- Running the skill that's open in the editor, including unsaved edits, no longer fails with a permission error. When a tool is denied, the log says so.

## Open questions and the defaults this spec chose
1. **What does the item 5 screenshot show, and should consent grant broader Claude Code tools?** The screenshot couldn't be read. The first build step for item 5 reproduces the failure and records the exact error. Whatever the cause turns out to be, the spec makes these changes:
   - After consent, Claude Code may edit files in the temporary copy and use `Bash`, and Codex gets `workspace-write`. This applies whether or not the skill has `scripts/`.
   - Without consent, today's read-only tools stay.
   - Denied tools are reported instead of being dropped silently.
   - Workspace roots are compared after normalising the path, but only if the reproduction shows "Open this skill first."
   - The Tests page and the assistant chat keep today's exact CLI arguments.
2. **Attachments: copy into the workspace or send inline? What limits?**
   - Text files go inline in the request on every route.
   - Images go as image content on the API routes. On Claude Code and Codex they're written to `attachments/` in the run's temporary copy.
   - Limits: at most 10 attachments, 1 MB per text file, 5 MB per image (PNG, JPEG, GIF, WebP).
3. **CLI log: raw `stream-json` events, or progress and stats?** Progress lines and stats, parsed from the events. Raw events are not shown.
4. **Split into separate issues?** No. It stays one spec, built in four phases, each its own commit:
   1. alignment
   2. Stop and live log, which share the same run-handle plumbing
   3. permissions
   4. attachments

   If the owner prefers, phases 3 and 4 can move to their own issues without changing the plan.
