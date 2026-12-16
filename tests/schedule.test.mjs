import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleChecks } from "../desktop/schedule.ts";

test("checks at 15s then hourly", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  let n = 0;
  scheduleChecks(async () => void n++);
  t.mock.timers.tick(14_999);
  assert.equal(n, 0);
  t.mock.timers.tick(1);
  assert.equal(n, 1);
  t.mock.timers.tick(3_600_000 - 15_000);
  assert.equal(n, 2);
  t.mock.timers.tick(3_600_000);
  assert.equal(n, 3);
});

test("rejections are caught and checks continue", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const err = t.mock.method(console, "error", () => {});
  let n = 0;
  scheduleChecks(async () => {
    n++;
    throw new Error("offline");
  });
  t.mock.timers.tick(15_000);
  t.mock.timers.tick(3_600_000);
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 2);
  assert.equal(err.mock.callCount(), 2);
});

test("cancel stops further checks", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  let n = 0;
  const cancel = scheduleChecks(async () => void n++);
  cancel();
  t.mock.timers.tick(10_000_000);
  assert.equal(n, 0);
});
