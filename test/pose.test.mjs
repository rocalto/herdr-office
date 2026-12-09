import { test } from "node:test";
import assert from "node:assert/strict";
import { seatedPose, asleep, dozeAfter, DOZE_MS, POSE_MS } from "../mods/office/pose.js";

const over = (from, ms, every = POSE_MS) => Array.from({ length: Math.ceil(ms / every) }, (_, i) => from + i * every);

test("an idle worker nods off after a few quiet minutes, one who is done after twice that", () => {
  const seed = 1234;
  assert.ok(dozeAfter(seed) >= DOZE_MS && dozeAfter(seed) < DOZE_MS + 120_000);
  assert.equal(asleep("idle", dozeAfter(seed) - 1, seed), false);
  assert.equal(asleep("idle", dozeAfter(seed), seed), true);
  assert.equal(asleep("done", dozeAfter(seed), seed), false);
  assert.equal(asleep("done", 2 * dozeAfter(seed), seed), true);
  for (const status of ["working", "blocked"]) assert.equal(asleep(status, 10 * DOZE_MS, seed), false);
  assert.equal(asleep("idle", null, seed), false, "unknown time held: awake");
});

test("a working worker types in bursts, hands taking turns, and stops now and then to think", () => {
  const acts = new Set(), hands = new Set(), pages = new Set();
  for (const now of over(0, 30_000)) {
    const pose = seatedPose({ status: "working", sinceMs: 0, now, seed: 7 });
    acts.add(pose.act);
    pages.add(pose.scroll);
    if (pose.act === "type") {
      assert.ok(pose.moving);
      assert.ok(pose.lift[0] === 0 || pose.lift[1] === 0, "one hand at a time");
      if (pose.lift[0]) hands.add("left");
      if (pose.lift[1]) hands.add("right");
    }
  }
  assert.deepEqual([...acts].sort(), ["think", "type"]);
  assert.deepEqual([...hands].sort(), ["left", "right"]);
  assert.ok(pages.size > 1, "the screen's code scrolls");
});

test("a worker who needs you waves, and a sleeper's Zs rise", () => {
  const waves = new Set(over(0, 4000).map((now) => seatedPose({ status: "blocked", now, seed: 3 }).wave));
  assert.ok(waves.size > 2);
  const sleeper = over(0, 3000).map((now) => seatedPose({ status: "idle", sinceMs: 60 * 60_000, now, seed: 3 }));
  assert.ok(sleeper.every((p) => p.act === "sleep" && p.moving));
  assert.ok(new Set(sleeper.map((p) => p.z)).size > 5);
});

test("idle and done workers find things to do, and rest between", () => {
  const idle = new Set(over(0, 10 * 60_000, 1000).map((now) => seatedPose({ status: "idle", sinceMs: 0, now, seed: 11 }).act));
  for (const act of ["rest", "look", "phone"]) assert.ok(idle.has(act), `idle: ${act}`);
  const done = new Set(over(0, 10 * 60_000, 1000).map((now) => seatedPose({ status: "done", sinceMs: 0, now, seed: 11 }).act));
  assert.deepEqual([...done].sort(), ["look", "lounge"]);
});

test("held still (reduced motion, or the room far off), a pose never moves and its key never changes", () => {
  for (const [status, sinceMs, act] of [["working", 0, "type"], ["blocked", 0, "wave"], ["done", 0, "lounge"], ["idle", 0, "rest"], ["idle", 60 * 60_000, "sleep"]]) {
    const keys = new Set(over(0, 20_000, 250).map((now) => {
      const pose = seatedPose({ status, sinceMs, now, seed: 5, still: true });
      assert.equal(pose.act, act);
      assert.equal(pose.moving, false);
      return pose.key;
    }));
    assert.equal(keys.size, 1, status);
  }
});

test("the key changes only when the pose does, so a desk is redrawn only then", () => {
  const a = seatedPose({ status: "done", sinceMs: 0, now: 0, seed: 2 });
  const b = seatedPose({ status: "done", sinceMs: 0, now: 0, seed: 2 });
  assert.equal(a.key, b.key);
  const resting = over(0, 60_000, 50).map((now) => seatedPose({ status: "idle", sinceMs: 0, now, seed: 2 })).filter((p) => !p.moving);
  assert.ok(resting.length > 0);
  for (const p of resting) assert.ok(["rest", "phone", "lounge"].includes(p.act), p.act);
});
