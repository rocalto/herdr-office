// The keep-last-good, backoff and stale-age helper (#31): the quota source keeps its last good data
// with it, and the Board sync uses its backoff.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backoffMs, keepLastGood, freshGood, ageWords } from "../mods/office/lastgood.js";
import { syncStatus } from "../mods/office/sync.js";
import { settleUsage, usageView } from "../mods/office/usage.js";

const MIN = 60_000;

test("backoffMs: no wait before a failure, then 1, 2, 4 … min, held to the cap", () => {
  assert.equal(backoffMs(0), 0);
  assert.deepEqual([1, 2, 3, 4].map((n) => backoffMs(n)), [MIN, 2 * MIN, 4 * MIN, 8 * MIN]);
  assert.equal(backoffMs(9, 30 * MIN), 30 * MIN);
  assert.equal(backoffMs(3, 3 * MIN), 3 * MIN);
});

test("keepLastGood: a failed fetch keeps the last good data and its time, and counts one more failure", () => {
  const good = freshGood({ n: 1 }, 1000);
  assert.deepEqual(good, { good: { n: 1 }, goodAt: 1000, tried: 1000, failures: 0, error: null });
  const once = keepLastGood(good, 5000, "offline");
  assert.deepEqual(once, { good: { n: 1 }, goodAt: 1000, tried: 5000, failures: 1, error: "offline" });
  assert.deepEqual(keepLastGood(once, 9000, "again"), { good: { n: 1 }, goodAt: 1000, tried: 9000, failures: 2, error: "again" });
  assert.deepEqual(keepLastGood(null, 0, "never"), { good: null, goodAt: null, tried: 0, failures: 1, error: "never" });
});

test("ageWords: one wording for how old data is, on the Board and the Whiteboard", () => {
  assert.equal(ageWords(30_000), "just now");
  assert.equal(ageWords(-5000), "just now");
  assert.equal(ageWords(12 * MIN), "12 min ago");
  assert.equal(ageWords(59 * MIN), "59 min ago");
  assert.equal(ageWords(60 * MIN), "1 h ago");
  assert.equal(ageWords(3 * 60 * MIN), "3 h ago");
  assert.equal(ageWords(47 * 60 * MIN), "47 h ago");
  assert.equal(ageWords(3 * 24 * 60 * MIN), "3 d ago");
});

test("the Board header and the Whiteboard say the same age for data 12 min, 3 h and 3 d old", () => {
  const usage = JSON.stringify({ groups: [{ id: "l", label: "Large", weekly: { remainingPct: 50, resetsInSec: 9e5 }, fiveHour: null }] });
  const good = settleUsage(null, { text: usage }, 0), failed = settleUsage(good, { error: "x" }, MIN);
  for (const [age, words] of [[12 * MIN, "12 min ago"], [3 * 60 * MIN, "3 h ago"], [3 * 1440 * MIN, "3 d ago"]]) {
    assert.equal(syncStatus({ at: 0, ok: true, sync: null }, age).label, `updated ${words}`);
    assert.equal(usageView(failed, age, 5 * MIN).note, `Stale · from ${words} · x`);
  }
});
