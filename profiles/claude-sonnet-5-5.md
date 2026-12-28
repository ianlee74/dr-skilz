# Writing for Claude Sonnet 5.5

> **Superseded.** Claude Sonnet 5.6 costs the same and defaults to medium effort. Sonnet 5.5 is still available, and can still skip up-front thinking.

- **Fast and capable for everyday work.** A good first choice for skills that run often.
- **Effort defaults to high.** Try medium for multi-step tool use and low for chat-like skills; check the pass rate before you lower it.
- **Be specific about the output.** State the format, length and what to leave out. Sonnet follows clear instructions closely.
- **Skip up-front thinking without turning it off.** Use the between_tools thinking setting (high effort or below) for fast, simple skills.
- **Ask for a real check.** At low effort it may say a change works without testing it; require an actual test or build in the skill.
- **No prefill.** Describe the format instead, or use structured output for JSON.
- **Keep instructions short and unique.** Contradictory or repeated rules are the most common cause of inconsistent answers.
