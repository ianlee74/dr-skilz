# Writing for GPT-6.3 Astra

- **OpenAI's flagship and its most expensive GPT.** Use it when cheaper models can't pass your tests.
- **Trim older prompts.** Broad style and formatting rules carried over from earlier models often aren't needed. Remove them one at a time and compare on the same test cases.
- **Say how to check the work.** For unattended skills, describe what "done" looks like and how to verify it, and ask it to report anything it couldn't finish.
- **Name the reader.** When the output is for other people, give the audience and purpose so internal reasoning stays out of the answer.
- **Be specific about progress updates** in long tasks: how often and what to include.
- **Keep prompts under 272K tokens.** Above that the long-context rate applies to the whole request.
- **Effort defaults to medium** and runs from low to max. Reasoning can't be turned off, so try low for simple skills.
