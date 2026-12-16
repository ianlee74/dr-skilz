import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReview, reviewPrompt, overall, commentStatus, plainText, findOnce, findPlain, stack } from "../src/review.ts";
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
test("a comment's status: the user's choice first, then whether its quote is there once", () => {
  const text = "# Title\n\nSay hello.\nSay hello.\nReturn JSON.\n";
  assert.equal(commentStatus(text, { quote: "Return JSON." }, "open"), "open");
  assert.equal(commentStatus(text, { quote: "Return YAML." }, "open"), "missing");
  assert.equal(commentStatus(text, { quote: "Say hello." }, "open"), "repeated");
  assert.equal(commentStatus(text, { quote: "" }), "missing");
  for (const quote of ["Return JSON.", "Return YAML.", "Say hello."]) {
    assert.equal(commentStatus(text, { quote }, "accepted"), "accepted");
    assert.equal(commentStatus(text, { quote }, "rejected"), "rejected");
  }
  // CRLF files match LF quotes (models reply with LF), and a BOM doesn't get in the way.
  assert.equal(commentStatus("﻿One\r\nTwo\r\nThree\r\n", { quote: "One\nTwo" }), "open");
});
test("quotes are found in rendered text despite markdown and whitespace", () => {
  const rendered = "Intro\nTitle with bold and a link here\nNext";
  const quote = "## Title with **bold** and a [link](https://example.com) here";
  const at = findPlain(rendered, quote);
  assert.deepEqual(at, { from: 6, to: 6 + "Title with bold and a link here".length });
  assert.equal(rendered.slice(at.from, at.to), "Title with bold and a link here");
  // Whitespace and line breaks only need to agree loosely.
  const loose = findPlain("Read the file,\nthen   return JSON.", "Read the file, then return JSON.");
  assert.deepEqual(loose, { from: 0, to: 34 });
  assert.equal(findPlain("a b a b", "a b"), "repeated");
  assert.equal(findPlain("a b", "c"), "missing");
  // The map points back into the original string.
  const p = plainText("- **x**  `y`");
  assert.equal(p.text, "x y");
  assert.deepEqual(p.map, [4, 7, 10]);
  assert.deepEqual(findOnce("abcabc", "bc"), "repeated");
  assert.deepEqual(findOnce("abc", "bc"), { from: 1, to: 3 });
});
test("bubbles stack without overlapping, around the active one", () => {
  // Apart: they stay where they want to be.
  assert.deepEqual(stack([0, 100, 300], [50, 50, 50]), [0, 100, 300]);
  // Overlapping: pushed down with an 8px gap.
  assert.deepEqual(stack([0, 20, 40], [50, 50, 50]), [0, 58, 116]);
  // The active bubble keeps its place; those above move up and those below move down.
  assert.deepEqual(stack([0, 20, 40], [50, 50, 50], 1), [-38, 20, 78]);
  assert.deepEqual(stack([0, 20, 40], [50, 50, 50], 2), [-76, -18, 40]);
});
