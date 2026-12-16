import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { workspaceCopy, inside, cleanEnv, runScript, skillSystem } from "../desktop/runner.ts";
function skill(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "drskilz-skill-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.mkdirSync(path.join(root, ".git"));
  fs.writeFileSync(path.join(root, "SKILL.md"), "on disk");
  fs.writeFileSync(path.join(root, "scripts", "hi.js"), "process.stdin.on('data',d=>console.log('got '+d+' '+process.argv[2]+' '+(process.env.ANTHROPIC_API_KEY?'key':'nokey')))");
  fs.writeFileSync(path.join(root, "scripts", "slow.js"), "setTimeout(()=>{}, 60000)");
  return root;
}
test("each run gets a fresh copy with the current edits, without Git", (t) => {
  const root = skill(t);
  const dir = workspaceCopy(root, { "SKILL.md": "edited", "references/new.md": "x" });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8"), "edited");
  assert.equal(fs.readFileSync(path.join(root, "SKILL.md"), "utf8"), "on disk");
  assert.ok(fs.existsSync(path.join(dir, "references", "new.md")));
  assert.ok(!fs.existsSync(path.join(dir, ".git")));
  assert.throws(() => inside(dir, "../escape.txt"), /outside/);
  assert.throws(() => workspaceCopy(root, { "../../evil": "x" }), /outside/);
});
test("scripts run with a clean environment, arguments, stdin and a timeout", async (t) => {
  const root = skill(t);
  const env = cleanEnv({ PATH: "/bin", ANTHROPIC_API_KEY: "sk", OPENAI_API_KEY: "sk" });
  assert.deepEqual(Object.keys(env), ["PATH"]);
  process.env.ANTHROPIC_API_KEY ??= "set-for-test";
  const out = await runScript(root, "scripts/hi.js", ["arg"], "input");
  assert.match(out, /\[exit code 0\]\ngot input arg nokey/);
  assert.match(await runScript(root, "scripts/slow.js", [], "", 300), /stopped after 0\.3s/);
  await assert.rejects(runScript(root, "scripts/missing.js"), /doesn't exist/);
  await assert.rejects(runScript(root, "SKILL.md"), /doesn't know how to run/);
});
test("the skill system prompt lists the other files", () => {
  const s = skillSystem({ "SKILL.md": "Do X", "scripts/a.py": "", "evals/cases.yaml": "" }, true);
  assert.match(s, /<skill>\nDo X\n<\/skill>/);
  assert.match(s, /scripts\/a\.py\. Use read_file/);
  assert.doesNotMatch(s, /evals/);
});
