import { test } from "node:test";
import assert from "node:assert/strict";
import { frameClock, sceneBusy } from "../mods/office/frames.js";

// A stand-in for cx.timer: advance(ms) fires every live task whose interval has come round.
function fakeTimer() {
  let now = 0;
  const tasks = new Set();
  return {
    tasks,
    every(ms, handler) {
      const task = { ms, handler, next: now + ms, done: false, cancel() { this.done = true; tasks.delete(this); }, is_done() { return this.done; } };
      tasks.add(task);
      return task;
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...tasks].filter((t) => t.next <= end).sort((a, b) => a.next - b.next)[0];
        if (!due) break;
        now = due.next;
        due.handler({});
        due.next = now + due.ms;
      }
      now = end;
    },
  };
}

test("the frame clock does not run until something wakes it", () => {
  const timer = fakeTimer();
  let steps = 0;
  frameClock(timer, 42, () => { steps++; return true; });
  timer.advance(10_000);
  assert.equal(steps, 0);
  assert.equal(timer.tasks.size, 0);
});

test("once woken it ticks every interval while there is something to draw", () => {
  const timer = fakeTimer();
  let steps = 0;
  const clock = frameClock(timer, 42, () => { steps++; return true; });
  clock.wake();
  timer.advance(420);
  assert.equal(steps, 10);
  assert.equal(clock.running, true);
});

test("it cancels its timer on the first tick with nothing left to draw", () => {
  const timer = fakeTimer();
  let left = 3, steps = 0;
  const clock = frameClock(timer, 42, () => { steps++; return --left > 0; });
  clock.wake();
  timer.advance(10_000);
  assert.equal(steps, 3);
  assert.equal(clock.running, false);
  assert.equal(timer.tasks.size, 0, "no timer stays registered while idle");
});

test("waking a running clock starts no second timer; waking a stopped one starts it again", () => {
  const timer = fakeTimer();
  let busy = true, steps = 0;
  const clock = frameClock(timer, 42, () => { steps++; return busy; });
  clock.wake(); clock.wake();
  timer.advance(42);
  assert.equal(steps, 1, "one tick per interval, not two");
  busy = false;
  timer.advance(42);
  assert.equal(clock.running, false);
  steps = 0; busy = true;
  clock.wake();
  assert.equal(timer.tasks.size, 1);
  timer.advance(42);
  assert.equal(steps, 1, "the first frame after a wake comes one interval later, as before");
});

// A walker 500 ms into a 1000 ms leg, and one who finished their leg long ago.
const walking = { path: [{ x: 1, y: 1, ms: 400 }, { x: 3, y: 1, ms: 1000 }], i: 1, startedAt: 9_500 };
const arrived = { path: [{ x: 1, y: 1, ms: 400 }, { x: 3, y: 1, ms: 1000 }], i: 1, startedAt: 1_000 };
const seated = { path: null, i: 0 };
const room = { mode: "3d", leftover: 0, displayed: true, visible: true, calm: false, movers: [seated, arrived] };
const NOW = 10_000;

test("a resting 3D office, with nobody mid-leg, wants no frames", () => {
  assert.equal(sceneBusy(room, NOW), false);
});

test("a walker or the cat mid-leg wants frames, until just after the leg ends", () => {
  assert.equal(sceneBusy({ ...room, movers: [seated, walking] }, NOW), true);
  assert.equal(sceneBusy({ ...room, movers: [walking] }, 10_542), true, "one interval of slack draws the last step");
  assert.equal(sceneBusy({ ...room, movers: [walking] }, 10_543), false);
});

test("a mover waiting on a crowded spot, not yet started on its leg, is still", () => {
  assert.equal(sceneBusy({ ...room, movers: [{ path: [{ x: 1, y: 1, ms: 400 }], i: 0 }] }, NOW), false);
});

test("a scene not yet drawn wants a frame even before anyone moves", () => {
  assert.equal(sceneBusy({ ...room, displayed: false }, NOW), true);
  assert.equal(sceneBusy({ ...room, displayed: false, visible: false, calm: true }, NOW), true);
});

test("reduced motion or a hidden window stops frames even with walkers about", () => {
  assert.equal(sceneBusy({ ...room, calm: true, movers: [walking] }, NOW), false);
  assert.equal(sceneBusy({ ...room, visible: false, movers: [walking] }, NOW), false);
});

test("a camera easing to a Fit, a desk or a plaque wants frames until it rests, while the room is seen", () => {
  assert.equal(sceneBusy({ ...room, easing: true }, NOW), true);
  assert.equal(sceneBusy({ ...room, easing: false }, NOW), false);
  assert.equal(sceneBusy({ ...room, easing: true, visible: false }, NOW), false, "hidden, the move waits for the window");
});

test("the classic view wants frames only to release the 3D pieces it left behind", () => {
  assert.equal(sceneBusy({ ...room, mode: "classic", leftover: 12, movers: [walking] }, NOW), true);
  assert.equal(sceneBusy({ ...room, mode: "classic", leftover: 0, movers: [walking] }, NOW), false);
});

test("an office that goes idle stops ticking for good, and the next walk restarts it at once", () => {
  const timer = fakeTimer();
  let clock = 0, steps = 0;
  const cat = { path: null, i: 0 }, office = { mode: "3d", leftover: 0, displayed: true, visible: true, calm: false, movers: [cat] };
  const frames = frameClock(timer, 42, () => { steps++; return sceneBusy(office, clock); });
  const run = (ms) => { for (let t = 0; t < ms; t++) { clock++; timer.advance(1); } };
  const wake = () => { if (!frames.running && sceneBusy(office, clock)) frames.wake(); };
  // The cat sets off on a 500 ms leg: about 12 frames, then the timer stops.
  Object.assign(cat, { path: [{ x: 1, y: 1, ms: 500 }], i: 0, startedAt: clock });
  wake();
  run(1000);
  assert.ok(steps >= 12 && steps <= 14, `${steps} frames for a 500 ms walk`);
  assert.equal(frames.running, false);
  // Ten idle seconds: no timer registered, no tick, not even a check.
  steps = 0;
  run(10_000);
  assert.equal(steps, 0);
  assert.equal(timer.tasks.size, 0);
  // A wake while still idle starts nothing.
  wake();
  assert.equal(frames.running, false);
  // The next leg wakes it, and its first frame comes one 42 ms interval later, as it always did.
  Object.assign(cat, { i: 0, startedAt: clock });
  wake();
  run(42);
  assert.equal(steps, 1);
});
