# Writing for Claude Opus 5.5

> **Superseded.** Claude Opus 5.6 costs the same and is Anthropic's suggested starting point. Opus 5.5 is still available, and is the alternative for organizations that can't accept Opus 5.6's 30-day data retention.

- **Say what you want, not how to think.** Opus 5.5 always reasons before it answers. Step-by-step "think carefully" instructions written for older models add tokens and can make answers worse. Describe the goal, the audience and what a good answer looks like.
- **Effort is the main dial.** The default is medium. Raise it for hard multi-step work, lower it for simple lookups. A skill that passes at low effort costs much less to run.
- **Give the whole task up front.** It does its best work when the inputs, constraints and the shape of the output are all in the first message.
- **Ask for a format, don't fake one.** Starting the answer for the model (prefill) isn't supported. Describe the format, or use structured output when you need JSON.
- **Cut repetition.** Saying the same rule three ways doesn't make it stick better; it makes the skill longer and can cause over-cautious answers.
- **Examples beat adjectives.** One short example of the output you want is clearer than "concise, professional, thorough".
