import { test } from "node:test";
import assert from "node:assert/strict";
import { OVERVIEW, anchorFocus, deskFocus, fitPerspective, moveTo, nudge, grab, aimAt, advance, orbit, magnify, seatAim } from "../mods/office/camera.js";
import { officePlan, seatOf } from "../mods/office/iso.js";

const plan = officePlan([4, 2, 1], 2), [W, H] = [1200, 800], FRAME = 42;
const anchor = (s) => anchorFocus(plan, W, H, s);
const resting = (v) => v.current === v.target;
// Ticks the 42 ms render loop until the view rests; returns how many frames it drew.
function play(view, { reduced = false, max = 200 } = {}) {
  const frames = [];
  for (let i = 0; i < max; i++) {
    const next = advance(view, FRAME, { reduced });
    if (next === view) return { view, frames };
    frames.push(next.current);
    view = next;
  }
  throw new Error("never rested");
}
const picture = (s) => { const c = fitPerspective(plan, W, H, s, s.focus ?? null); return [c.ox, c.oy, c.focal]; };
const samePicture = (a, b) => picture(a).every((v, i) => Math.abs(v - picture(b)[i]) < 1e-6);

test("a resting view is returned as is, so the render loop stops ticking", () => {
  const view = { current: OVERVIEW, target: OVERVIEW };
  assert.equal(advance(view, FRAME), view);
  const { view: end, frames } = play(moveTo(view, orbit(OVERVIEW, 36, 0)));
  assert.ok(frames.length > 3 && frames.length < 30, `${frames.length} frames`);
  assert.ok(resting(end));
  assert.equal(advance(end, FRAME), end);
});

test("Focus desk from the overview eases the aim, and Fit eases back then drops the anchor", () => {
  const seat = seatAim(seatOf(plan.desks[3]));
  const start = { current: OVERVIEW, target: OVERVIEW };
  const toDesk = moveTo(start, deskFocus(OVERVIEW, seat), { anchor });
  assert.ok(toDesk.current.focus, "the overview end is pinned");
  assert.ok(samePicture(toDesk.current, OVERVIEW), "pinning doesn't move the picture");
  const { view: atDesk, frames } = play(toDesk);
  assert.ok(frames.length > 3);
  // No frame jumps: the aim moves at most a fraction of the way per frame.
  let prev = toDesk.current;
  for (const f of frames) { assert.ok(Math.abs(picture(f)[0] - picture(prev)[0]) < W / 3); prev = f; }
  assert.deepEqual(atDesk.current.focus, seat);
  const { view: back } = play(moveTo(atDesk, OVERVIEW, { anchor }));
  assert.equal(back.current, OVERVIEW, "at rest the fitted room has no focus again");
});

test("under reduced motion every move snaps in one step", () => {
  const seat = seatAim(seatOf(plan.desks[0]));
  const v = moveTo({ current: OVERVIEW, target: OVERVIEW }, deskFocus(OVERVIEW, seat), { anchor, reduced: true });
  assert.ok(resting(v));
  assert.deepEqual(v.current.focus, seat);
  const fit = moveTo(v, OVERVIEW, { anchor, reduced: true });
  assert.equal(fit.current, OVERVIEW);
  const keyed = nudge(fit, (s) => orbit(s, 12, 0), { anchor, reduced: true });
  assert.ok(resting(keyed));
  assert.equal(keyed.current.yaw, OVERVIEW.yaw + 12);
});

test("keys add up on the target, also mid-Fit, without a jump when the move ends", () => {
  const seat = seatAim(seatOf(plan.desks[3]));
  let v = play(moveTo({ current: OVERVIEW, target: OVERVIEW }, deskFocus(OVERVIEW, seat), { anchor })).view;
  v = moveTo(v, OVERVIEW, { anchor });
  v = advance(v, FRAME);
  v = nudge(v, (s) => orbit(s, 12, 0), { anchor });
  v = nudge(v, (s) => orbit(s, 12, 0), { anchor });
  const { view: end, frames } = play(v);
  assert.deepEqual(end.current, orbit(OVERVIEW, 24, 0));
  assert.ok(frames.length > 3);
  assert.ok(samePicture(v.target, end.current), "the eased-to picture is the rested one");
  // Key zoom from the rested room eases too.
  const z = nudge(end, (s) => magnify(s, 1.2, W / 2, H / 2, W, H), { anchor });
  assert.ok(!resting(z));
  assert.ok(Math.abs(play(z).view.current.zoom - 1.2) < 1e-9);
});

test("a drag moves the camera at once; during a Fit the room still lands unpinned", () => {
  const atRest = { current: OVERVIEW, target: OVERVIEW };
  const dragged = grab(atRest, (s) => orbit(s, 30, 0), { anchor });
  assert.ok(resting(dragged));
  assert.equal(dragged.current.yaw, OVERVIEW.yaw + 30);
  const seat = seatAim(seatOf(plan.desks[3]));
  let v = play(moveTo(atRest, deskFocus(OVERVIEW, seat), { anchor })).view;
  v = advance(moveTo(v, OVERVIEW, { anchor }), FRAME);
  v = grab(v, (s) => orbit(s, 30, 0), { anchor });
  assert.equal(play(v).view.current.focus, undefined, "the Fit's pin is dropped once it lands");
  assert.equal(play(v).view.current.yaw, OVERVIEW.yaw + 30);
});

test("a followed desk that moves draws the aim after it, keeping the user's zoom", () => {
  const seat = seatAim(seatOf(plan.desks[3])), moved = seatAim(seatOf(plan.desks[5]));
  let v = play(moveTo({ current: OVERVIEW, target: OVERVIEW }, deskFocus(OVERVIEW, seat), { anchor })).view;
  v = grab(v, (s) => magnify(s, 1.5, W / 2, H / 2, W, H), { anchor });
  const zoom = v.current.zoom;
  v = aimAt(v, moved);
  assert.ok(!resting(v));
  const end = play(v).view;
  assert.deepEqual(end.current.focus, moved);
  assert.ok(Math.abs(end.current.zoom - zoom) < 1e-9);
  assert.equal(aimAt(end, moved), end, "the same aim changes nothing");
});
