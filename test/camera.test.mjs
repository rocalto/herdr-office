import { test } from "node:test";
import assert from "node:assert/strict";
import { OVERVIEW, fitPerspective, magnify, orbit, pan, project } from "../mods/office/camera.js";
import { officePlan } from "../mods/office/iso.js";

const plan = officePlan([4, 2, 1], 2);

test("the overview fits the office at every azimuth without clipping the camera plane", () => {
  for (const [width, height] of [[520, 680], [1340, 750], [960, 360]]) {
    for (const yaw of [0, 40, 90, 135, 180, 235, 270, 320]) {
      for (const pitch of [18, 37, 78]) {
        const camera = fitPerspective(plan, width, height, { ...OVERVIEW, yaw, pitch });
        for (const x of [0, plan.W]) for (const y of [0, plan.D]) {
          const wall = (x === 0 && camera.view[0] > 0) || (y === 0 && camera.view[1] > 0);
          for (const z of [-0.42, wall ? 2.54 : 1.5]) {
            const p = project(camera, x, y, z);
            assert.ok(p.depth > 0 && p.scale > 0);
            assert.ok(p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height, JSON.stringify({ width, height, yaw, pitch, p }));
          }
        }
      }
    }
  }
});

test("orbit reverses the view and perspective makes nearer desks larger", () => {
  const front = fitPerspective(plan, 1200, 800, OVERVIEW);
  const rear = fitPerspective(plan, 1200, 800, orbit(OVERVIEW, 180, 0));
  assert.ok(project(front, plan.W, plan.D).scale > project(front, 0, 0).scale);
  assert.ok(project(rear, plan.W, plan.D).scale < project(rear, 0, 0).scale);
  assert.equal(orbit(OVERVIEW, -400, 200).yaw, 0);
  assert.equal(orbit(OVERVIEW, 0, 200).pitch, 78);
});

test("zoom keeps the scene point under the pointer, including with a focused desk and pan", () => {
  const width = 960, height = 560, seat = [8, 6, 0.8], subject = [5, 4, 1.1];
  const state = pan(OVERVIEW, 18, -14, width, height);
  const before = project(fitPerspective(plan, width, height, state, seat), ...subject);
  const zoomed = magnify(state, 2, before.x, before.y, width, height);
  const after = project(fitPerspective(plan, width, height, zoomed, seat), ...subject);
  assert.ok(Math.abs(before.x - after.x) < 1e-8);
  assert.ok(Math.abs(before.y - after.y) < 1e-8);
  assert.equal(zoomed.zoom, 2);
  assert.equal(magnify(zoomed, 100, before.x, before.y, width, height).zoom, 5);
});

// ---- Transitions ----
import { createTransition, stepCamera, isSettled, deskFocus, zoneOverview, anchorFocus, PITCH, ZOOM } from "../mods/office/camera.js";

const FRAME = 1000 / 60;
const run = (from, to, opts = {}, limit = 600) => {
  let s = from, frames = 0;
  while (!isSettled(s, to) && frames < limit) { s = stepCamera(s, to, FRAME, opts); frames++; }
  return { s, frames };
};

test("stepCamera takes the short way round in yaw: 359° to 1° never passes through 180°", () => {
  const from = { ...OVERVIEW, yaw: 359 }, to = { ...OVERVIEW, yaw: 1 };
  let s = from;
  for (let i = 0; i < 120; i++) {
    s = stepCamera(s, to, FRAME);
    assert.ok(s.yaw >= 0 && s.yaw < 360);
    assert.ok(s.yaw > 358.9 || s.yaw < 1.1, `yaw ${s.yaw} left the 2° arc`);
  }
  assert.equal(s.yaw, 1);
  // And the other way, across zero.
  const back = run(to, from).s;
  assert.equal(back.yaw, 359);
});

test("stepCamera eases exponentially: each frame closes the same share of the gap, frame-rate independent", () => {
  const from = { ...OVERVIEW, pitch: 20 }, to = { ...OVERVIEW, pitch: 70 };
  const a = stepCamera(from, to, FRAME), b = stepCamera(a, to, FRAME);
  const r1 = (to.pitch - a.pitch) / (to.pitch - from.pitch), r2 = (to.pitch - b.pitch) / (to.pitch - a.pitch);
  assert.ok(r1 > 0 && r1 < 1);
  assert.ok(Math.abs(r1 - r2) < 1e-9, "same ratio every frame");
  // Two 16ms frames land where one 33ms frame does.
  const one = stepCamera(from, to, 2 * FRAME);
  assert.ok(Math.abs(one.pitch - b.pitch) < 1e-9);
  // Never overshoots.
  let s = from;
  for (let i = 0; i < 200; i++) { s = stepCamera(s, to, FRAME); assert.ok(s.pitch <= to.pitch); }
});

test("zoom eases in log space and pan and focus ease with it", () => {
  const from = { ...OVERVIEW, zoom: 1, focus: [0, 0, 0] }, to = { ...OVERVIEW, zoom: 4, panX: 40, focus: [8, 6, 0.8] };
  const s = stepCamera(from, to, FRAME);
  const k = 1 - (Math.log(4) - Math.log(s.zoom)) / Math.log(4);
  assert.ok(Math.abs(s.panX / 40 - k) < 1e-9 && Math.abs(s.focus[0] / 8 - k) < 1e-9);
  assert.deepEqual(run(from, to).s, to);
});

test("isSettled: a transition rests on the exact target within a second, then stepping is a no-op", () => {
  const cases = [
    [OVERVIEW, deskFocus(OVERVIEW, [8, 6, 0.8])],
    [{ ...OVERVIEW, yaw: 300, pitch: 18, zoom: 0.45, panX: -200, panY: 90 }, { ...OVERVIEW, yaw: 10, pitch: 78, zoom: 5 }],
    [OVERVIEW, orbit(OVERVIEW, 36, 0)],
  ];
  for (const [from, to] of cases) {
    const { s, frames } = run(from, to);
    assert.ok(frames > 3 && frames <= 60, `settled in ${frames} frames`);
    assert.deepEqual(s, to);
    assert.equal(stepCamera(s, to, FRAME), s, "a rested camera returns itself, so the loop can stop");
    assert.ok(isSettled(s, to));
  }
  assert.ok(!isSettled(OVERVIEW, { ...OVERVIEW, yaw: OVERVIEW.yaw + 0.5 }));
  assert.ok(isSettled({ ...OVERVIEW, yaw: 359.9999 }, { ...OVERVIEW, yaw: 0 }), "wraps at 360");
});

test("a long or zero frame does not break the step", () => {
  const to = deskFocus(OVERVIEW, [3, 4, 0.8]);
  assert.equal(stepCamera(OVERVIEW, to, 0), OVERVIEW);
  assert.equal(stepCamera(OVERVIEW, to, -5), OVERVIEW);
  assert.deepEqual(stepCamera(OVERVIEW, to, 10_000), to);
});

test("reduced motion snaps to the target in one step", () => {
  const to = { ...OVERVIEW, yaw: 200, pitch: 60, zoom: 3, panX: 5, panY: -5 };
  const s = stepCamera(OVERVIEW, to, FRAME, { reduced: true });
  assert.deepEqual(s, to);
  assert.ok(isSettled(s, to));
  const t = createTransition(OVERVIEW, to, { reduced: true });
  assert.deepEqual(t.current, to);
  assert.ok(isSettled(t.current, t.target));
});

test("createTransition normalises the target and starts from the current state", () => {
  const t = createTransition({ ...OVERVIEW, yaw: 10 }, { ...OVERVIEW, yaw: -20, pitch: 99, zoom: 9 });
  assert.deepEqual(t.target, { ...OVERVIEW, yaw: 340, pitch: PITCH[1], zoom: ZOOM[1] });
  assert.deepEqual(t.current, { ...OVERVIEW, yaw: 10 });
  assert.equal(isSettled(t.current, t.target), false);
  const same = createTransition(OVERVIEW, OVERVIEW);
  assert.ok(isSettled(same.current, same.target));
});

test("presets stay inside the pitch and zoom bounds and never clip the near plane", () => {
  assert.deepEqual(PITCH, [18, 78]);
  assert.deepEqual(ZOOM, [0.45, 5]);
  const desks = [[0.5, 0.5, 0.8], [plan.W / 2, plan.D / 2, 0.8], [plan.W - 0.5, plan.D - 0.5, 0.8]];
  for (const yaw of [0, 45, 135, 225, 315]) for (const pitch of [18, 37, 78]) {
    const from = { ...OVERVIEW, yaw, pitch, zoom: 3.3, panX: 50, panY: -20 };
    const presets = [OVERVIEW, ...desks.map((d) => deskFocus(from, d)), ...plan.zones.map((z) => zoneOverview(from, z, plan))];
    for (const p of presets) {
      assert.ok(p.pitch >= PITCH[0] && p.pitch <= PITCH[1], `pitch ${p.pitch}`);
      assert.ok(p.zoom >= ZOOM[0] && p.zoom <= ZOOM[1], `zoom ${p.zoom}`);
      for (const [w, h] of [[520, 680], [1340, 750], [960, 360]]) {
        const cam = fitPerspective(plan, w, h, p, p.focus ?? null);
        for (const x of [0, plan.W]) for (const y of [0, plan.D]) for (const z of [-0.45, 2.7]) {
          const q = project(cam, x, y, z);
          assert.ok(q.depth > 0.5 && q.scale > 0, JSON.stringify({ yaw, pitch, x, y, z, q }));
        }
      }
    }
  }
  // Presets keep the user's yaw and drop pan; a desk is tighter than a zone, a zone tighter than the room.
  const d = deskFocus({ ...OVERVIEW, yaw: 123, panX: 9 }, [2, 3, 0.8]);
  assert.equal(d.yaw, 123);
  assert.equal(d.panX, 0);
  assert.deepEqual(d.focus, [2, 3, 0.8]);
  const z = zoneOverview({ ...OVERVIEW, yaw: 123 }, plan.zones[0], plan);
  assert.ok(d.zoom > z.zoom && z.zoom > OVERVIEW.zoom);
});

test("stepCamera clamps a target outside the bounds, reduced or not", () => {
  const wild = { ...OVERVIEW, pitch: 99, zoom: 0.1 };
  assert.deepEqual(stepCamera(OVERVIEW, wild, FRAME, { reduced: true }), { ...OVERVIEW, pitch: 78, zoom: 0.45 });
  let s = OVERVIEW;
  for (let i = 0; i < 300; i++) { s = stepCamera(s, wild, FRAME); assert.ok(s.pitch <= 78 && s.zoom >= 0.45); }
});

test("anchorFocus pins the framing to a point, so Fit ↔ Focus desk eases the aim instead of jumping", () => {
  const [w, h] = [1200, 800];
  for (const state of [OVERVIEW, { ...OVERVIEW, yaw: 250, pitch: 70, zoom: 2.2, panX: 30 }]) {
    const free = fitPerspective(plan, w, h, state), pinned = anchorFocus(plan, w, h, state);
    const cam = fitPerspective(plan, w, h, pinned, pinned.focus);
    assert.ok(Math.abs(cam.ox - free.ox) < 1e-6 && Math.abs(cam.oy - free.oy) < 1e-6, "same picture");
    assert.equal(anchorFocus(plan, w, h, pinned), pinned, "a state with a focus is kept");
  }
  // Overview → desk: the first frame moves the aim only part of the way.
  const seat = [plan.W - 1, plan.D - 1, 0.8], to = deskFocus(OVERVIEW, seat);
  const from = anchorFocus(plan, w, h, OVERVIEW), s = stepCamera(from, to, FRAME);
  const part = Math.hypot(...s.focus.map((v, i) => v - from.focus[i])) / Math.hypot(...seat.map((v, i) => v - from.focus[i]));
  assert.ok(part > 0.05 && part < 0.4, `moved ${part} of the way`);
  // Desk → Fit lands on the same picture as the free overview.
  const back = run(s, anchorFocus(plan, w, h, OVERVIEW)).s;
  assert.ok(Math.abs(fitPerspective(plan, w, h, back, back.focus).ox - fitPerspective(plan, w, h, OVERVIEW).ox) < 1e-6);
});

test("keyboard zoom feeds a transition: magnify gives the target, stepCamera eases to it", () => {
  const to = magnify(OVERVIEW, 1.25, 480, 300, 960, 600);
  const first = stepCamera(OVERVIEW, to, FRAME);
  assert.ok(first.zoom > 1 && first.zoom < to.zoom);
  assert.deepEqual(run(OVERVIEW, to).s, to);
});
