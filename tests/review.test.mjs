import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReview, reviewPrompt, overall } from "../src/review.ts";
test("review prompt names the target and adds the description check for skills", () => {
  assert.match(reviewPrompt("skill", "Claude Haiku 5.5"), /for Claude Haiku 5\.5[\s\S]*Description \(when to use it\)/);
  assert.doesNotMatch(reviewPrompt("prompt", "GPT-5"), /Description/);
});
test("reviews parse leniently", () => {
  const r = parseReview(
    'Sure!\n{"summary":"Good.","scores":[{"area":"Clarity","score":7,"note":"x"},{"area":"Consistency","score":"2"}],"comments":[{"quote":"a","severity":"urgent","comment":"b"},{"quote":1}],"rewrite":"  "}',
  );
  assert.deepEqual(r.scores.map((s) => s.score), [5, 2]);
  assert.equal(r.comments.length, 1);
  assert.equal(r.comments[0].severity, "medium");
  assert.equal(r.rewrite, undefined);
  assert.equal(overall(r), 3.5);
  assert.throws(() => parseReview("nope"));
});
