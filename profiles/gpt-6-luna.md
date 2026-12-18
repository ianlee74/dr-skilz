# Writing for GPT-6 Luna

- **The cheapest GPT-6 model.** At $0.10 in and $0.50 out per million tokens, it fits high-volume skills with a narrow, well-defined job.
- **Effort defaults to medium, and none turns reasoning off.** For classification or extraction, start at none and check the pass rate.
- **Keep the task small.** One clear job per skill, with the exact output format spelled out and one example.
- **Keep prompts under 272K tokens** to stay on the short-context price.
- **Use the Responses API for tools.** Chat Completions supports function calling only with effort set to none.
- **Cut repeated or conflicting rules;** they make short-model answers less consistent.
