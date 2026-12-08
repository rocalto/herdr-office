// The building round the office (mods/office/world.js): the rest of its storey, the storeys below
// through the atrium, the façades and the skyline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { worldPlan, inFront, cutAway, hazeAt, HAZE_STEPS, CUT, CORRIDOR, SIDE, FRONT, LEVELS, STOREY, FLOOR_NUMBER } from "../mods/office/world.js";
import { officePlan, wallPlan } from "../mods/office/iso.js";

// Offices as fitOffice makes them: one to twelve spaces, one to six rows.
const ROOMS = [[[1], 1], [[2], 2], [[3, 2], 2], [[4, 3, 1], 3], [[5, 3, 2, 4], 3], [[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 1], [[6, 6], 6]]
  .map(([counts, rows]) => officePlan(counts, rows));
const E = 1e-6;
const inside = (r, W, D) => r.x0 < W - E && r.x1 > E && r.y0 < D - E && r.y1 > D * 0 + E;
const area = (r) => (r.x1 - r.x0) * (r.y1 - r.y0);
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

test("nothing of the building stands, lies or hangs inside the office", () => {
  for (const { W, D } of ROOMS) {
    const wp = worldPlan(W, D);
    for (const r of [...wp.top.floors, ...wp.top.blocks, ...wp.top.decals, ...wp.outside.blocks])
      assert.ok(!inside(r, W, D), `${W}×${D}: ${JSON.stringify(r)}`);
  }
});

test("the storey's floor covers the plate round the office once, and leaves the atrium open", () => {
  for (const { W, D } of ROOMS) {
    const wp = worldPlan(W, D), { plate, hole } = wp;
    const floors = wp.top.floors.filter((f) => f.z === 0); // rugs lie a hair above
    for (const f of floors) {
      assert.ok(f.x0 >= plate.x0 - E && f.x1 <= plate.x1 + E && f.y0 >= plate.y0 - E && f.y1 <= plate.y1 + E, `${W}×${D}: off the plate ${JSON.stringify(f)}`);
      assert.ok(overlap(f, hole) < E, `${W}×${D}: floor over the atrium ${JSON.stringify(f)}`);
    }
    for (let i = 0; i < floors.length; i++) for (let j = i + 1; j < floors.length; j++)
      assert.ok(overlap(floors[i], floors[j]) < E, `${W}×${D}: two floors overlap ${JSON.stringify([floors[i], floors[j]])}`);
    const covered = floors.reduce((sum, f) => sum + area(f), 0);
    assert.ok(Math.abs(covered + W * D + area(hole) - area(plate)) < 1e-3, `${W}×${D}: ${covered} of ${area(plate) - W * D - area(hole)}`);
    assert.equal(plate.x0, -SIDE); assert.equal(plate.x1, W + SIDE); assert.equal(plate.y1, D + FRONT);
  }
});

test("the atrium goes down through every storey below, open but for the lobby at the bottom", () => {
  for (const { W, D } of ROOMS) {
    const { lower, hole } = worldPlan(W, D);
    assert.deepEqual(lower.map((l) => l.z), Array.from({ length: LEVELS }, (_, i) => -(i + 1) * STOREY));
    for (const l of lower) {
      const under = l.floors.filter((f) => overlap(f, hole) > E);
      if (l.level < LEVELS) assert.equal(under.length, 0, `${W}×${D}: storey ${l.level} is open under the atrium`);
      else assert.ok(Math.abs(under.reduce((s, f) => s + overlap(f, hole), 0) - (hole.x1 - hole.x0) * (hole.y1 - hole.y0)) < 1e-6, "the lobby closes it");
      for (const f of l.floors) assert.equal(f.z, l.z);
    }
    // The atrium sits in front of the office, past the corridor, and on the plate.
    assert.ok(hole.y0 >= D + CORRIDOR && hole.x0 >= -SIDE && hole.x1 <= W + SIDE && hole.y1 <= D + FRONT);
  }
});

test("the office's back-wall stubs leave its door open, where the wall hangs it", () => {
  for (const { W, D } of ROOMS) {
    const door = wallPlan(W, D).left.door + 0.08, stubs = worldPlan(W, D).top.blocks.filter((b) => b.edge === "x");
    assert.ok(stubs.length > 0);
    for (const b of stubs) {
      assert.ok(b.h <= CUT + E, "a stub, not a wall");
      assert.ok(b.y1 <= door + E || b.y0 >= door + 0.9 - E, `${W}×${D}: a stub across the door ${JSON.stringify(b)}`);
    }
    assert.ok(worldPlan(W, D).top.blocks.some((b) => b.edge === "y"));
  }
});

test("the lift core shows this storey's number, read left to right from the corridor", () => {
  const wp = worldPlan(23, 11), digits = wp.top.decals.filter((m) => m.glow && m.points[0][2] > 2.3);
  // Seen from +x, left to right runs towards -y: the first digit's segments lie at the larger y,
  // apart from the second's by the widest gap between segments.
  const ys = digits.map((m) => [m.y0, m.y1]).sort((a, b) => b[1] - a[1]);
  let cut = 1, widest = -Infinity;
  for (let i = 1; i < ys.length; i++) {
    const gap = Math.min(...ys.slice(0, i).map((y) => y[0])) - Math.max(...ys.slice(i).map((y) => y[1]));
    if (gap > widest) { widest = gap; cut = i; }
  }
  const left = cut, right = ys.length - cut;
  assert.equal(String(FLOOR_NUMBER), "12");
  assert.deepEqual([left, right], [2, 5], "a 1 (two segments), then a 2 (five)");
  for (const m of wp.top.decals) assert.deepEqual(m.normal, [1, 0, 0], "every mark faces the corridor");
});

test("a piece is in front of the office only with a wall of the office between it and the eye", () => {
  const W = 20, D = 10, fp = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
  // Default overview: the eye out past the office's front corner.
  const eye = [28, 22, 18];
  assert.ok(inFront(fp(4, 11, 6, 12), W, D, eye), "beyond the front edge");
  assert.ok(inFront(fp(21, 2, 22, 4), W, D, eye), "beyond the right edge");
  assert.ok(!inFront(fp(-5, 2, -3, 4), W, D, eye), "behind the back-left wall");
  assert.ok(!inFront(fp(4, -6, 6, -1), W, D, eye), "behind the back-right wall");
  // Turned round, the eye behind the back-right wall.
  const behind = [10, -14, 18];
  assert.ok(inFront(fp(4, -6, 6, -1), W, D, behind));
  assert.ok(!inFront(fp(4, 11, 6, 12), W, D, behind));
  // Straight above the office, nothing is between.
  assert.ok(!inFront(fp(4, 11, 6, 12), W, D, [10, 5, 30]));
});

test("walls between the eye and the office are cut to a stub; rails, furniture and far curtain walls are not", () => {
  const W = 20, D = 10, eye = [28, 22, 18];
  const wall = { x0: 4, y0: 12, x1: 7, y1: 12.1, wall: true };
  assert.ok(cutAway(wall, W, D, eye));
  assert.ok(!cutAway({ ...wall, rail: true }, W, D, eye), "a rail stays as tall as it is");
  assert.ok(!cutAway({ ...wall, wall: false }, W, D, eye), "furniture keeps its height");
  assert.ok(!cutAway({ x0: -6, y0: 2, x1: -5.9, y1: 5, wall: true }, W, D, eye), "behind the office");
  // A curtain wall is cut only with the eye outside the building on its side.
  const facade = { x0: 22, y0: 0.01, x1: 25, y1: 0.09, wall: true, facade: { axis: 1, at: 0, out: -1 } };
  assert.ok(!cutAway(facade, W, D, eye));
  assert.ok(cutAway(facade, W, D, [10, -14, 18]));
});

test("the haze is clear at the office, deepens with distance and depth, and comes in a few steps", () => {
  const W = 20, D = 10;
  assert.equal(hazeAt(10, 5, 0, W, D), 0);
  assert.equal(hazeAt(-0.5, 5, 0, W, D), 0, "the corridor by the door is as clear as the office");
  let last = 0;
  for (let d = 0; d <= 60; d += 2) {
    const h = hazeAt(W + d, 5, 0, W, D);
    assert.ok(h >= last && h <= 0.92 + E, `${d}: ${h}`);
    assert.ok(Math.abs(h * HAZE_STEPS - Math.round(h * HAZE_STEPS)) < 1e-9, `${h} is a step`);
    last = h;
  }
  assert.ok(last > 0.85, "far off, the building is nearly gone");
  assert.ok(hazeAt(W + 4, 5, -2 * STOREY, W, D) > hazeAt(W + 4, 5, 0, W, D), "a storey below is hazier");
});

test("the same office gets the same building, kept, and the skyline rings it well clear of the plate", () => {
  const a = worldPlan(23, 11);
  assert.equal(worldPlan(23, 11), a, "kept");
  const { plate, towers } = a;
  assert.ok(towers.length >= 12);
  for (const t of towers) {
    const gap = Math.max(plate.x0 - (t.x + t.w), t.x - plate.x1, plate.y0 - (t.y + t.d), t.y - plate.y1);
    assert.ok(gap > 8, `a tower ${gap.toFixed(1)} cells from the plate`);
    assert.ok(t.haze >= 0.6, "deep in the haze");
  }
  assert.deepEqual(JSON.stringify(worldPlan(24, 11).towers.map((t) => t.x)) === JSON.stringify(towers.map((t) => t.x)), false, "another office, another view");
});
