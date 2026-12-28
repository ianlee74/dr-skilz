import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeStreamEvents, codexEvents, toolLine, ClaudeTotals, claudeDenials, oneLine } from "../src/runlog.ts";

// Sample Claude Code `--output-format stream-json --verbose` lines, in the documented shapes.
const J = (o) => JSON.stringify(o);
const claudeLines = [
  J({ type: "system", subtype: "init", model: "claude-opus-5-5", tools: ["Read", "Bash"], session_id: "s" }),
  J({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "C:\\Temp\\drskilz-run-abc123\\SKILL.md" } }], usage: { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0, output_tokens: 20 } } }),
  J({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "the skill" }] } }),
  J({ type: "assistant", message: { id: "m2", content: [{ type: "tool_use", id: "t2", name: "Bash", input: { command: "python scripts/build.py\necho done" } }], usage: { input_tokens: 5, cache_read_input_tokens: 1000, output_tokens: 30 } } }),
  J({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: [{ type: "text", text: "\npython: not found" }] }] } }),
  J({ type: "assistant", message: { id: "m3", content: [{ type: "text", text: "Here is the answer.\nSecond line." }], usage: { input_tokens: 2, output_tokens: 7 } } }),
  // The same message reported again (one event per content block): not counted twice.
  J({ type: "assistant", message: { id: "m3", content: [], usage: { input_tokens: 2, output_tokens: 7 } } }),
  J({
    type: "result", subtype: "success", is_error: false, result: "Here is the answer.", num_turns: 3,
    usage: { input_tokens: 17, cache_creation_input_tokens: 1000, cache_read_input_tokens: 1000, output_tokens: 57 },
    permission_denials: [{ tool_name: "Write", tool_use_id: "t9", tool_input: { file_path: "/tmp/drskilz-run-x/out.txt", content: "x" } }],
  }),
];

test("Claude Code stream lines become log events with running token totals", () => {
  const totals = new ClaudeTotals();
  const events = claudeLines.flatMap((l, i) => claudeStreamEvents(l, i * 1000, totals));
  const rows = events.filter((e) => e.kind !== "usage").map((e) => [e.kind, e.text]);
  assert.deepEqual(rows, [
    ["status", "Claude Code started (claude-opus-5-5)"],
    ["tool", "Read SKILL.md"],
    ["tool", "Bash: python scripts/build.py"],
    ["tool-error", "python: not found"],
    ["text", "Here is the answer."],
    ["denied", "Claude Code wasn't allowed to use Write (Write out.txt)"],
  ]);
  const usage = events.filter((e) => e.kind === "usage").map((e) => e.usage);
  assert.deepEqual(usage.slice(0, 4), [
    { input: 1010, output: 20, cacheRead: 0 },
    { input: 1015, output: 50, cacheRead: 1000 },
    { input: 1017, output: 57, cacheRead: 1000 },
    { input: 1017, output: 57, cacheRead: 1000 },
  ]);
  // The result's usage is the final word.
  assert.deepEqual(usage.at(-1), { input: 1017, output: 57, cacheRead: 1000 });
  assert.equal(events[1].t, 1000);
});
test("garbage and unknown Claude Code lines are ignored", () => {
  for (const l of ["", "not json", "{broken", "[1,2]", J({ type: "stream_event", event: {} }), J({ type: "assistant" })]) assert.deepEqual(claudeStreamEvents(l, 0), [], l);
});
test("permission denials are read from the result", () => {
  assert.deepEqual(claudeDenials({ permission_denials: [{ tool_name: "Bash", tool_input: { command: "rm -rf x" } }, null] }), [{ tool: "Bash", line: "Bash: rm -rf x" }]);
  assert.deepEqual(claudeDenials({}), []);
});
test("Codex --json lines become log events", () => {
  const lines = [
    J({ type: "thread.started", thread_id: "t" }),
    J({ type: "turn.started" }),
    J({ type: "item.started", item: { id: "0", type: "reasoning", text: "" } }),
    J({ type: "item.started", item: { id: "1", type: "command_execution", command: "ls", status: "in_progress" } }),
    J({ type: "item.completed", item: { id: "1", type: "command_execution", command: "ls", aggregated_output: "SKILL.md\n", exit_code: 0, status: "completed" } }),
    J({ type: "item.completed", item: { id: "2", type: "command_execution", command: "python x.py", aggregated_output: "boom", exit_code: 1, status: "failed" } }),
    J({ type: "item.completed", item: { id: "3", type: "command_execution", command: "touch out.txt", aggregated_output: "touch: out.txt: Operation not permitted", exit_code: 1, status: "failed" } }),
    J({ type: "item.completed", item: { id: "4", type: "file_change", changes: [{ path: "/tmp/drskilz-run-q/notes.md", kind: "add" }], status: "completed" } }),
    J({ type: "item.completed", item: { id: "5", type: "agent_message", text: "All done." } }),
    J({ type: "turn.completed", usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 50 } }),
    J({ type: "error", message: "stream disconnected" }),
    J({ type: "turn.failed", error: { message: "usage limit" } }),
    "garbage",
  ];
  const totals = new ClaudeTotals();
  const events = lines.flatMap((l) => codexEvents(l, 5, totals));
  assert.deepEqual(
    events.map((e) => [e.kind, e.text]),
    [
      ["status", "Codex started"],
      ["status", "Thinking…"],
      ["tool", "Ran: ls"],
      ["tool-error", "Failed (exit 1): python x.py"],
      ["denied", "Codex's sandbox blocked: touch out.txt"],
      ["tool", "Edited notes.md"],
      ["text", "All done."],
      ["usage", ""],
      ["tool-error", "stream disconnected"],
      ["tool-error", "usage limit"],
    ],
  );
  assert.deepEqual(events.find((e) => e.kind === "usage").usage, { input: 600, output: 50, cacheRead: 400 });
});
test("tool calls are one short line", () => {
  assert.equal(toolLine("Read", { file_path: "/tmp/drskilz-run-a1/references/x.md" }), "Read references/x.md");
  assert.equal(toolLine("Grep", { pattern: "TODO", path: "src" }), 'Grep "TODO" in src');
  assert.equal(toolLine("Glob", { pattern: "**/*.md" }), "Glob **/*.md");
  assert.equal(toolLine("read_file", { path: "references/fields.md" }), "read_file references/fields.md");
  assert.equal(toolLine("run_script", { path: "scripts/a.py", args: ["1", "2"] }), "run_script scripts/a.py 1 2");
  assert.equal(toolLine("web_fetch", { url: "https://x.test" }), "web_fetch https://x.test");
  assert.equal(toolLine("lookup", { id: 3 }), 'lookup {"id":3}');
  assert.equal(toolLine("ping", {}), "ping");
  const long = toolLine("Bash", { command: "echo " + "x".repeat(400) });
  assert.equal(long.length, 300);
  assert.ok(long.endsWith("…"));
  assert.equal(oneLine("\n\n  first \nsecond"), "first");
});
