import { test } from "node:test";
import assert from "node:assert/strict";
import { officePlan, fitOffice, route, facingOf, drawOrder, seatOf, aisleOf, wallPlan, toScreen, walkPosition, LEFT, BACK } from "../mods/office/iso.js";

test("officePlan lays zones side by side with a gap, and fills desks row by row", () => {
  const p = officePlan([3, 1], 2);
  assert.deepEqual(p.zones.map((z) => [z.x, z.cols]), [[LEFT, 2], [LEFT + 4 + 1, 1]]);
  assert.equal(p.desks.length, 4 + 2);
  assert.deepEqual(p.desks.slice(0, 3).map((d) => [d.x, d.y]), [[2, BACK], [4, BACK], [2, BACK + 3]]);
  assert.equal(p.W, LEFT + 4 + 1 + 2 + 3);
  assert.equal(p.D, BACK + 6);
  assert.deepEqual(p.vLanes, [1, 6.5, 10]);
});

test("officePlan: a single space gets at least two desks across, an empty office still has one zone", () => {
  assert.equal(officePlan([1], 1).zones[0].cols, 2);
  assert.equal(officePlan([0], 2).desks.length, 4);
});

test("fitOffice keeps the room inside the box and centred", () => {
  for (const [w, h] of [[1200, 800], [700, 900], [1700, 500]]) {
    const g = fitOffice([5, 3, 2], w, h);
    const left = toScreen(g, 0, g.D)[0], right = toScreen(g, g.W, 0)[0], bottom = toScreen(g, g.W, g.D)[1], top = toScreen(g, 0, 0, 104)[1];
    assert.ok(left >= 0 && right <= w, `x inside at ${w}×${h}`);
    assert.ok(top >= 0 && bottom <= h, `y inside at ${w}×${h}`);
  }
});

test("route goes out to the aisle, along the lanes and in to the seat", () => {
  const p = officePlan([2, 2], 1);
  const a = p.desks[0], b = p.desks[3];
  const pts = route(p, { at: seatOf(a), lane: aisleOf(a), along: "h" }, { at: seatOf(b), lane: aisleOf(b), along: "h" });
  // same aisle: straight along it, no detour through a vertical lane
  assert.deepEqual(pts, [aisleOf(a), aisleOf(b), seatOf(b)]);
  const toWall = route(p, { at: seatOf(a), lane: aisleOf(a), along: "h" }, { at: { x: 5, y: 0.7 }, lane: { x: 5, y: 1 }, along: "h" });
  assert.deepEqual(toWall.at(-1), { x: 5, y: 0.7 });
  // every step moves along one axis only
  let prev = seatOf(a);
  for (const q of toWall) { assert.ok(prev.x === q.x || prev.y === q.y, JSON.stringify([prev, q])); prev = q; }
});

test("facingOf names the sprite for each direction", () => {
  assert.equal(facingOf({ x: 0, y: 0 }, { x: 1, y: 0 }), "front");
  assert.equal(facingOf({ x: 0, y: 0 }, { x: -1, y: 0 }), "back-l");
  assert.equal(facingOf({ x: 0, y: 0 }, { x: 0, y: 1 }), "front-l");
  assert.equal(facingOf({ x: 0, y: 0 }, { x: 0, y: -1 }), "back");
});

test("walkPosition animates through the turn and rests at the waypoint while yielding", () => {
  const mover = { from: { x: 3, y: 2 }, path: [{ x: 3, y: 4, ms: 1000, facing: "front-l" },
    { x: 5, y: 4, ms: 1000, facing: "front" }], i: 0, startedAt: 200 };
  assert.deepEqual([walkPosition(mover, 700).x, walkPosition(mover, 700).y], [3, 3]);
  assert.deepEqual(walkPosition(mover, 1300), { x: 3, y: 4, facing: "front-l", step: 0, moving: false });
  const next = walkPosition({ ...mover, i: 1, startedAt: 1500 }, 2000);
  assert.deepEqual([next.x, next.y, next.facing, next.moving], [4, 4, "front", true]);
});

test("drawOrder puts a walker in the aisle in front of a desk after it, one behind before it", () => {
  const desk = { id: "desk", x0: 2, y0: 2, x1: 4, y1: 4 };
  const front = { id: "front", x0: 2.3, y0: 4.3, x1: 2.7, y1: 4.7 };
  const back = { id: "back", x0: 3.3, y0: 0.8, x1: 3.7, y1: 1.2 };
  assert.deepEqual(drawOrder([front, desk, back]).map((x) => x.id), ["back", "desk", "front"]);
});

test("wallPlan never puts two things in one cell", () => {
  for (const W of [8, 12, 20, 30]) {
    const { right } = wallPlan(W, 8), cells = [];
    for (const [k, at] of Object.entries(right)) if (at != null) cells.push(...(k === "board" ? [at, at + 1] : [at]));
    assert.equal(new Set(cells).size, cells.length, `W=${W}`);
  }
});

import { stackLabels } from "../mods/office/iso.js";
test("stackLabels lifts a label that would overlap one already placed, and leaves clear ones alone", () => {
  const lifts = stackLabels([
    { cx: 100, bottom: 200, w: 120, h: 20 },
    { cx: 140, bottom: 200, w: 120, h: 20 }, // on top of the first: moves up one row
    { cx: 400, bottom: 200, w: 120, h: 20 }, // far away: stays
    { cx: 120, bottom: 205, w: 120, h: 20 }, // 5 px lower than the first two: clears both rows, three steps up
  ], 3);
  assert.deepEqual(lifts, [0, 23, 0, 69]);
});

import { newSpaceSpot, RIGHT } from "../mods/office/iso.js";
test("newSpaceSpot sits in the lounge, just past the last zone", () => {
  const p = officePlan([3, 1], 2), last = p.zones.at(-1);
  assert.equal(newSpaceSpot(p), last.x + last.w + RIGHT / 2);
  assert.ok(newSpaceSpot(p) < p.W);
});

test("walkPosition eases into and out of each leg: exact ends, symmetric midpoint, slow start and stop", () => {
  const mover = { from: { x: 0, y: 2 }, path: [{ x: 10, y: 2, ms: 1000, facing: "front" }], i: 0, startedAt: 0 };
  const at = (t) => walkPosition(mover, t);
  assert.equal(at(0).x, 0);
  assert.equal(at(500).x, 5); // half the time, half the way
  assert.equal(at(250).x + at(750).x, 10); // stop mirrors start
  // Linear would be at 0.5 after 50 ms; easing starts slower and stops slower.
  assert.ok(at(50).x < 0.5 && at(50).x > 0, `start ${at(50).x}`);
  assert.ok(at(950).x > 9.5 && at(950).x < 10, `stop ${at(950).x}`);
  // In the middle of the leg the walker keeps a steady pace, faster than the average.
  assert.ok(at(550).x - at(450).x > 1, `cruise ${at(550).x - at(450).x}`);
  // Speed never jumps: from one 10 ms step to the next it changes by under a hundredth of a tile.
  for (let t = 20; t <= 1000; t += 10) {
    const a = at(t - 20).x, b = at(t - 10).x, c = at(t).x;
    assert.ok(c >= b && b >= a, `monotonic at ${t}`);
    assert.ok(Math.abs((c - b) - (b - a)) < 0.01, `smooth at ${t}`);
  }
  // Settles instantly at the waypoint, with no fraction left over.
  assert.deepEqual(at(1000), { x: 10, y: 2, facing: "front", step: 0, moving: false });
  assert.equal(at(999.999).moving, true);
  // Same now, same answer.
  assert.deepEqual(at(321), at(321));
});

import { createDepthBatcher, depthSort } from "../mods/office/iso.js";

// Random screen faces in back-to-front order, a few colours (one translucent) so batches merge.
function randomFaces(n, width, height, seed) {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const colors = ["#aa0000", "#00aa00", "#0000aa", "#22222233"];
  return Array.from({ length: n }, (_, i) => {
    const left = r() * width - 20, top = r() * height - 20, w = 2 + r() * 60, h = 2 + r() * 60;
    return { id: i, color: colors[Math.floor(r() * colors.length)], points: [[left, top]], left, top, right: left + w, bottom: top + h };
  });
}
// Whether two faces can cover one pixel of a width × height frame.
const overlaps = (a, b, width, height) => Math.max(a.left, b.left, 0) <= Math.min(a.right, b.right, width)
  && Math.max(a.top, b.top, 0) <= Math.min(a.bottom, b.bottom, height);

test("depthBatches never paints a face before one behind it that it overlaps", () => {
  const batch = createDepthBatcher();
  for (const [width, height, tile, seed] of [[800, 500, 6, 1], [1340, 750, 24, 7], [320, 240, 6, 99]]) {
    const faces = randomFaces(300, width, height, seed), at = new Map();
    batch(faces, width, height, tile).forEach((b, i) => b.run.forEach((p) => at.set(p, i)));
    assert.equal(at.size, faces.length, "every face is painted once");
    for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length; j++) {
      const a = faces[i], b = faces[j];
      if (!overlaps(a, b, width, height)) continue;
      const sameOpaque = a.color === b.color && a.color.length === 7;
      assert.ok(sameOpaque ? at.get(a.points) <= at.get(b.points) : at.get(a.points) < at.get(b.points), `${i} before ${j}`);
    }
  }
});

test("depthBatches reuses its grid across frames of any size without stale tiles", () => {
  const reused = createDepthBatcher();
  const frames = [[1340, 750, 6, 3], [200, 120, 6, 5], [900, 600, 24, 8], [1340, 750, 6, 3]];
  for (const [width, height, tile, seed] of frames) {
    const faces = randomFaces(200, width, height, seed);
    const shape = (batches) => batches.map((b) => [b.color, b.run.map((p) => faces.findIndex((f) => f.points === p))]);
    assert.deepEqual(shape(reused(faces, width, height, tile)), shape(createDepthBatcher()(faces, width, height, tile)));
  }
  assert.deepEqual(reused([], 100, 100), []);
});

test("depthSort draws far before near and keeps coplanar faces in the order they were made", () => {
  const faces = [{ id: "near", depth: 3 }, { id: "far", depth: 9 },
    // Two faces in one plane: their mean depths differ only by rounding, either way round.
    { id: "plane-a", depth: 5 + 1e-12 }, { id: "plane-b", depth: 5 - 1e-12 },
    { id: "plane-c", depth: 6 - 1e-12 }, { id: "plane-d", depth: 6 + 1e-12 }];
  assert.deepEqual(depthSort(faces).map((f) => f.id), ["far", "plane-c", "plane-d", "plane-a", "plane-b", "near"]);
});

// scene.js paints through gpui-kit, which only Herdr provides: a stand-in records each path's
// polygons and colour, so a piece's picture can be compared as data.
import { registerHooks } from "node:module";
const GPUI_STUB = `
const chain = (node) => new Proxy(node, { get: (t, k) => k in t ? t[k] : (...args) => {
  if (k === "children") t.kids = args[0]; if (k === "child") (t.kids ??= []).push(args[0]); return chain(t); } });
export const div = () => chain({ kind: "div" });
export const image = () => chain({ kind: "image" });
export const svg = () => chain({ kind: "svg" });
export const Background = { linear_gradient: (...stops) => ({ gradient: stops }) };
export const PathBuilder = { fill: () => { const polys = []; const b = { add_polygon: (p) => { polys.push(p); return b; }, build: () => { globalThis.pathsBuilt++; return { polys }; } }; return b; } };
globalThis.pathsBuilt = 0;
globalThis.window = { paint_path: (path, color) => chain({ kind: "path", path, polys: path.polys, color }) };`;
registerHooks({ resolve: (spec, ctx, next) => spec === "gpui-kit"
  ? { url: "data:text/javascript," + encodeURIComponent(GPUI_STUB), shortCircuit: true } : next(spec, ctx) });
const { drawScenePiece, sceneFurniture } = await import("../mods/office/scene.js");
const { fitPerspective, OVERVIEW, stepCamera, deskFocus } = await import("../mods/office/camera.js");
const picture = (el) => JSON.stringify(el.kids.map((p) => [p.color, p.polys ?? p.gradient]));

function sceneFor(over = {}) {
  const plan = officePlan([3, 2], 2);
  const camera = fitPerspective(plan, 1200, 760, { ...OVERVIEW, zoom: 2.4 }, [5, 5, 0.6]);
  const zones = plan.zones.map((z) => ({ x: z.x, y: z.y, w: z.w, d: z.d, color: "#7a8f86", name: `z${z.i}` }));
  return { camera, plan, zones, cat: null, hour: 10, minute: 15, door: false, seed: 7, calm: false, mood: "day", dark: true, ...over };
}

test("calm: a walker and the cat strike one pose at every point of the gait", () => {
  const a = { address: "a1", status: "idle", app: "claude" };
  const walker = (step, phase = "out") => ({ kind: "walker", walker: { a, x: 5, y: 4.5, facing: "front", phase, step } });
  const cat = (step) => ({ x: 6, y: 4.5, facing: "back", step, walking: true, coat: "#ad7d62" });
  for (const calm of [true, false]) {
    const walkers = new Set([0.1, 0.25, 0.6, 0.85].map((step) => picture(drawScenePiece(sceneFor({ calm }), walker(step)))));
    const cats = new Set([0.1, 0.25, 0.6, 0.85].map((step) => picture(drawScenePiece(sceneFor({ calm, cat: cat(step) }), { kind: "cat" }))));
    // Moving, each phase of the step is a new pose; calm, there is only one.
    assert.equal(walkers.size, calm ? 1 : 4, `walker calm=${calm}`);
    assert.equal(cats.size, calm ? 1 : 4, `cat calm=${calm}`);
  }
});

test("the kept floor, walls and furniture follow every change of camera, room, light and clock", () => {
  const base = sceneFor(), floor = { kind: "floor" }, wall = { kind: "wall", axis: "x" }, shelf = { kind: "furniture", name: "shelf" };
  const first = picture(drawScenePiece(base, floor));
  assert.equal(picture(drawScenePiece(sceneFor(), floor)), first, "same view, same floor");
  const moved = { ...base, camera: fitPerspective(base.plan, 1200, 760, { ...OVERVIEW, yaw: 60 }) };
  assert.notEqual(picture(drawScenePiece(moved, floor)), first, "camera");
  assert.notEqual(picture(drawScenePiece({ ...base, zones: base.zones.map((z) => ({ ...z, color: "#aa5544" })) }, floor)), first, "zones");
  assert.notEqual(picture(drawScenePiece({ ...base, mood: "night" }, floor)), first, "light");
  assert.notEqual(picture(drawScenePiece({ ...base, dark: false }, floor)), first, "appearance");
  const wall0 = picture(drawScenePiece(base, wall));
  assert.notEqual(picture(drawScenePiece({ ...base, minute: 16 }, wall)), wall0, "clock");
  assert.notEqual(picture(drawScenePiece({ ...base, door: true }, wall)), wall0, "door");
  assert.notEqual(picture(drawScenePiece(moved, shelf)), picture(drawScenePiece(base, shelf)), "furniture follows the camera");
  // A piece drawn again after others is the picture it was the first time.
  assert.equal(picture(drawScenePiece(base, floor)), first);
});

// Paths a drawing built: gpui-kit's built paths are immutable, so a kept piece paints the ones it built.
function built(draw) {
  const before = globalThis.pathsBuilt;
  const el = draw();
  return { el, built: globalThis.pathsBuilt - before };
}

test("a kept piece paints the native paths it built the first time and builds none", () => {
  const floor = { kind: "floor" }, wall = { kind: "wall", axis: "x" };
  for (const part of [floor, wall]) {
    const first = built(() => drawScenePiece(sceneFor({ mood: "dusk" }), part));
    assert.ok(first.built > 1, `${part.kind}: built on a miss`);
    const again = built(() => drawScenePiece(sceneFor({ mood: "dusk" }), part));
    assert.equal(again.built, 0, `${part.kind}: nothing built on a hit`);
    assert.deepEqual(again.el.kids.map((p) => p.path), first.el.kids.map((p) => p.path));
  }
});

// The kept pieces of a room, drawn the way main.js draws a frame: each frame a new camera object.
function staticFrame(scene) {
  const parts = [{ kind: "floor" }, { kind: "wall", axis: "x" }, { kind: "wall", axis: "y" },
    ...sceneFurniture(scene.plan).map(({ name }) => ({ kind: "furniture", name }))];
  return built(() => parts.forEach((part) => drawScenePiece(scene, part))).built;
}

// Frames at 60 Hz on a clock the test holds: scene.js tells a camera at rest from one in motion by time.
function withClock(run) {
  const realNow = Date.now;
  let t = 1e12;
  Date.now = () => t;
  try { return run((ms) => { t += ms; }); } finally { Date.now = realNow; }
}

test("an eased camera move keeps the view it left: coming back builds nothing", () => withClock((tick) => {
  const plan = officePlan([3, 2], 2), zones = sceneFor().zones;
  const at = (state) => sceneFor({ camera: fitPerspective(plan, 1340, 750, state, state.focus), zones, mood: "night", minute: 7 });
  const home = { ...OVERVIEW, yaw: 130 };
  assert.ok(staticFrame(at(home)) > 0, "the first frame builds the room");
  tick(16);
  assert.equal(staticFrame(at(home)), 0, "the next still frame builds nothing");
  // To a desk and back, one frame each 16 ms: dozens of views, each drawn once.
  let state = home, frames = 0;
  for (const target of [deskFocus(home, [5, 4, 0.6]), home]) {
    while (state !== target) {
      tick(16);
      state = stepCamera(state, target, 16);
      if (state !== target) { staticFrame(at(state)); frames++; }
    }
  }
  assert.ok(frames > 30, `a real move: ${frames} frames`);
  assert.equal(staticFrame(at(home)), 0, "home was kept through the move");
}));

test("a view the camera rested on is kept after a jump away, even with nothing drawn in between", () => withClock((tick) => {
  const plan = officePlan([3, 2], 2), zones = sceneFor().zones;
  const at = (yaw) => sceneFor({ camera: fitPerspective(plan, 1340, 750, { ...OVERVIEW, yaw }), zones, mood: "dusk", minute: 9 });
  // Orbit key presses, a second apart: each view is drawn once, then the camera jumps on.
  for (const yaw of [10, 46, 82]) { assert.ok(staticFrame(at(yaw)) > 0, `${yaw}: new view`); tick(1000); }
  assert.equal(staticFrame(at(10)), 0, "back to the first view");
  assert.equal(staticFrame(at(46)), 0, "and the second");
  // Passed through in 16 ms, a view is not kept.
  staticFrame(at(200)); tick(16); staticFrame(at(236)); tick(16);
  assert.ok(staticFrame(at(200)) > 0, "a view passed through is drawn again");
}));

test("a view the camera keeps coming back to outlasts the views it rests on once", () => withClock((tick) => {
  const plan = officePlan([3, 2], 2), zones = sceneFor().zones;
  const at = (yaw) => sceneFor({ camera: fitPerspective(plan, 1340, 750, { ...OVERVIEW, yaw }), zones, mood: "day", minute: 33 });
  staticFrame(at(5)); tick(1000);
  // Between each visit to yaw 5, the camera rests somewhere new: more views than are kept.
  for (const yaw of [50, 95, 140, 185, 230, 275]) {
    staticFrame(at(yaw)); tick(1000);
    assert.equal(staticFrame(at(5)), 0, `yaw 5 still kept after a rest at ${yaw}`);
    tick(1000);
  }
}));

// A walker's or the cat's place relative to each desk, as it moves along a route in small steps.
// Footprints are the 2D room's (main.js): desks 2 × 2 from their corner, a walker 0.4 across, the cat 0.3.
function crossings(plan, route, r) {
  const desks = plan.desks.map((d, i) => ({ id: `d${i}`, x0: d.x, y0: d.y, x1: d.x + 2, y1: d.y + 2 }));
  const seen = desks.map(() => []);
  for (let s = 0; s < route.length - 1; s++) {
    const a = route[s], b = route[s + 1], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02);
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n;
      const mover = { id: "m", x0: x - r, y0: y - r, x1: x + r, y1: y + r };
      const order = drawOrder([mover, ...desks]).map((t) => t.id);
      const other = drawOrder([...desks].reverse().concat(mover)).map((t) => t.id);
      desks.forEach((d, i) => {
        const after = order.indexOf("m") > order.indexOf(d.id);
        // Wholly behind on either axis (main.js's rule); a pair behind each other never overlaps on screen.
        const behind = (a, b) => a.x1 <= b.x0 || a.y1 <= b.y0, ahead = behind(d, mover), back = behind(mover, d);
        if (ahead && back) return;
        // The same scene given in another order is drawn the same way.
        assert.equal(other.indexOf("m") > other.indexOf(d.id), after, `input order at ${x},${y}`);
        if (ahead) assert.ok(after, `in front of ${d.id} at ${x},${y}`);
        if (back) assert.ok(!after, `behind ${d.id} at ${x},${y}`);
        if (seen[i].at(-1) !== after) seen[i].push(after);
      });
    }
  }
  return seen;
}

test("drawOrder: a worker crossing the desk rows goes behind or in front of each desk once, never flickering", () => {
  const p = officePlan([4, 3], 3), lane = p.vLanes[1];
  // From the back walkway, down the lane between the zones to the front, then along the front aisle.
  const seen = crossings(p, [{ x: lane, y: 1 }, { x: lane, y: p.hLanes.at(-1) }, { x: 1, y: p.hLanes.at(-1) }], 0.2);
  // Each desk is passed at most once: the walker's side of it changes no more than once.
  seen.forEach((s, i) => assert.ok(s.length <= 2, `desk ${i}: ${s}`));
});

test("drawOrder: the cat wandering the aisles past the desks never pops behind one it is in front of", () => {
  const p = officePlan([3, 2], 2);
  for (const y of p.hLanes) {
    const seen = crossings(p, [{ x: 1, y }, { x: p.vLanes.at(-1), y }, { x: 1, y }], 0.15);
    // Along an aisle the cat stays on one side of every desk, going and coming back.
    seen.forEach((s, i) => assert.equal(s.length, 1, `aisle ${y}, desk ${i}: ${s}`));
  }
});

// ---- The 3D room's pieces (main.js sceneParts) ----
import { viewOrder, nearerOf, BODY_REACH } from "../mods/office/iso.js";
const { project, eyeOf } = await import("../mods/office/camera.js");

// Like crossings, for the 3D view: the pieces main.js gives viewOrder (desks two cells square, ranked
// at (x + 1, y + 0.88) as main.js does; the mover BODY_REACH round its feet, ranked by them; a piece of furniture with no
// footprint; someone standing still in the back corner), at one camera. Returns each leg's sides of
// each desk, counted where the two can overlap.
function crossings3d(plan, legs, r, camera) {
  const eye = eyeOf(camera), depth = (x, y) => project(camera, x, y, 0).depth;
  const desks = plan.desks.map((d, i) => ({ id: `desk-${i}`, x0: d.x, y0: d.y, x1: d.x + 2, y1: d.y + 2, depth: depth(d.x + 1, d.y + 0.88) }));
  const others = [{ id: "floor", depth: Infinity }, { id: "furniture-shelf", depth: depth(0.28, 1) },
    { id: "still", x0: 0.7, y0: 0.7, x1: 1.3, y1: 1.3, depth: depth(1, 1) }];
  return legs.map((route) => {
    const seen = desks.map(() => []);
    for (let s = 0; s < route.length - 1; s++) {
      const a = route[s], b = route[s + 1], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02);
      for (let k = 0; k <= n; k++) {
        const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n;
        const mover = { id: "m", x0: x - r, y0: y - r, x1: x + r, y1: y + r, depth: depth(x, y) };
        const order = viewOrder([mover, ...others, ...desks], eye).map((t) => t.id);
        const other = viewOrder([...desks].reverse().concat(others.reverse(), mover), eye).map((t) => t.id);
        assert.deepEqual(other, order, `input order at ${x},${y}`);
        assert.equal(order[0], "floor");
        desks.forEach((d, i) => {
          const after = order.indexOf("m") > order.indexOf(d.id), side = nearerOf(d, mover, eye);
          if (!side) return;
          assert.equal(after, side > 0, `${side > 0 ? "in front of" : "behind"} ${d.id} at ${x},${y}`);
          if (seen[i].at(-1) !== after) seen[i].push(after);
        });
      }
    }
    return seen;
  });
}

const YAWS = [0, 25, 45, 90, 135, 180, 200, 235, 270, 315, 350], PITCHES = [18, 37, 78];

test("viewOrder: a walker crossing the desk rows in 3D is on the right side of each desk, and changes side at most once, at any view", () => {
  const p = officePlan([4, 3], 3), front = p.hLanes.at(-1), right = p.vLanes.at(-1);
  // The 2D test's route (down the lane between the zones, then along the front aisle), and a straight
  // pass down every lane and along every aisle.
  const legs = [[{ x: p.vLanes[1], y: 1 }, { x: p.vLanes[1], y: front }, { x: 1, y: front }],
    ...p.vLanes.map((x) => [{ x, y: 1 }, { x, y: front }]), ...p.hLanes.map((y) => [{ x: right, y }, { x: 1, y }])];
  for (const yaw of YAWS) for (const pitch of PITCHES) {
    const camera = fitPerspective(p, 1200, 760, { ...OVERVIEW, yaw, pitch });
    crossings3d(p, legs, BODY_REACH, camera).forEach((seen, leg) =>
      seen.forEach((s, i) => assert.ok(s.length <= 2, `yaw ${yaw} pitch ${pitch}, leg ${leg}, desk ${i}: ${s}`)));
  }
});

test("viewOrder: the cat along each aisle in 3D stays on one side of each desk each way, at any view", () => {
  const p = officePlan([3, 2], 2), right = p.vLanes.at(-1);
  for (const yaw of YAWS) for (const pitch of PITCHES) {
    const camera = fitPerspective(p, 1200, 760, { ...OVERVIEW, yaw, pitch });
    for (const y of p.hLanes) {
      const legs = crossings3d(p, [[{ x: 1, y }, { x: right, y }], [{ x: right, y }, { x: 1, y }]], BODY_REACH, camera);
      legs.forEach((seen, leg) => seen.forEach((s, i) => assert.ok(s.length <= 1, `yaw ${yaw} pitch ${pitch}, aisle ${y} leg ${leg}, desk ${i}: ${s}`)));
    }
  }
});

// ---- The 3D room's furniture (scene.js sceneFurniture, ordered with the rest by main.js sceneParts) ----
import { placeOf } from "../mods/office/iso.js";

const furnitureOf = (plan) => sceneFurniture(plan).map((f) => ({ id: `furniture-${f.name}`, ...f.footprint }));
const SHADOW = "#221b20";

test("every piece of 3D furniture stands on a footprint that holds all of its drawing", () => {
  // Small and large rooms: the sofa comes in at 8 cells deep.
  for (const plan of [officePlan([2], 1), officePlan([4, 3], 3)]) {
    const pieces = sceneFurniture(plan);
    assert.ok(pieces.length >= 4);
    for (const { name, footprint } of pieces) {
      const { x0, y0, x1, y1 } = footprint ?? {};
      assert.ok(x0 < x1 && y0 < y1 && x0 >= 0 && y0 >= 0 && x1 <= plan.W && y1 <= plan.D, `${name}: ${JSON.stringify(footprint)}`);
      // Seen from all round, near and far (both levels of detail), every painted point but the
      // shadow's falls inside the picture of the footprint's box standing up to the ceiling.
      for (const yaw of [0, 45, 100, 200, 300]) for (const zoom of [1, 3.5]) {
        const camera = fitPerspective(plan, 1200, 760, { ...OVERVIEW, yaw, zoom }, [(x0 + x1) / 2, (y0 + y1) / 2, 0.6]);
        const corners = [];
        for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [0, 2.6]) { const p = project(camera, x, y, z); corners.push([p.x, p.y]); }
        const hull = convexHull(corners);
        const el = drawScenePiece(sceneFor({ plan, camera }), { kind: "furniture", name });
        for (const path of el.kids) {
          if (path.color.startsWith(SHADOW)) continue;
          for (const poly of path.polys) for (const p of poly) assert.ok(inside(hull, p, 0.75), `${name} at yaw ${yaw} zoom ${zoom}: ${p} outside its footprint`);
        }
      }
    }
  }
});

function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => list.reduce((h, p) => { while (h.length >= 2 && turn(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); return h; }, []);
  const lower = half(pts), upper = half([...pts].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
// Within `pad` px of a counter-clockwise hull (screen y down: the turn's sign is flipped, so test both).
function inside(hull, p, pad) {
  const edges = hull.map((a, i) => [a, hull[(i + 1) % hull.length]]);
  const dist = (a, b) => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
  return edges.every(([a, b]) => dist(a, b) >= -pad) || edges.every(([a, b]) => dist(a, b) <= pad);
}

// Like crossings3d, with the room's furniture as well as its desks: each step of each leg, the mover
// is drawn on the side of every piece a plane between them puts it, whatever order the pieces come in.
function passes(plan, legs, camera) {
  const eye = eyeOf(camera), depth = (x, y) => project(camera, x, y, 0).depth;
  const furniture = sceneFurniture(plan).map((f) => ({ id: `furniture-${f.name}`, ...f.footprint, depth: depth(f.x, f.y) }));
  const desks = plan.desks.map((d, i) => ({ id: `desk-${i}`, x0: d.x, y0: d.y, x1: d.x + 2, y1: d.y + 2, depth: depth(d.x + 1, d.y + 0.88) }));
  const pieces = [{ id: "floor", depth: Infinity }, ...furniture, ...desks];
  let decided = 0;
  for (const route of legs) for (let s = 0; s < route.length - 1; s++) {
    const a = route[s], b = route[s + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05));
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n;
      const r = BODY_REACH, mover = { id: "m", x0: x - r, y0: y - r, x1: x + r, y1: y + r, depth: depth(x, y) };
      const order = viewOrder([mover, ...pieces], eye).map((t) => t.id);
      const shuffled = viewOrder([...pieces].reverse().concat(mover), eye).map((t) => t.id);
      const furnitureFirst = viewOrder([...desks, mover, ...furniture.reverse(), pieces[0]], eye).map((t) => t.id);
      assert.deepEqual(shuffled, order, `input order at ${x},${y}`);
      assert.deepEqual(furnitureFirst, order, `input order at ${x},${y}`);
      for (const f of furniture) {
        const side = nearerOf(f, mover, eye);
        // A body brushing a piece (an arm over the coffee counter's lip) still has a side to be on.
        const overlaps = mover.x0 < f.x1 && f.x0 < mover.x1 && mover.y0 < f.y1 && f.y0 < mover.y1;
        assert.ok(side || !overlaps, `${f.id} undecided at ${x},${y}`);
        if (!side) continue;
        decided++;
        assert.equal(order.indexOf("m") > order.indexOf(f.id), side > 0, `${side > 0 ? "in front of" : "behind"} ${f.id} at ${x},${y}`);
      }
    }
  }
  return decided;
}

const VIEWS = [0, 45, 90, 135, 180, 225, 270, 315].flatMap((yaw) => [18, 37, 78].map((pitch) => ({ yaw, pitch })));

test("viewOrder: a worker walking to each idle spot and back passes every piece of furniture on the right side, at any view", () => {
  const plan = officePlan([4, 3], 3), seat = (d) => ({ at: seatOf(d), lane: aisleOf(d), along: "h" });
  const from = plan.desks[0], friend = plan.desks.at(-1), windows = [0, 0.5, 0.99];
  const spots = [{ key: "cooler" }, { key: "coffee" }, ...windows.map((w) => ({ key: "window", jx: w * 2 - 1, pick: w })),
    { key: "chat", desk: friend }];
  const legs = [];
  for (const spot of spots) {
    const to = placeOf(plan, spot);
    assert.ok(to, spot.key);
    for (const d of [from, friend]) {
      legs.push([seat(d).at, ...route(plan, seat(d), to)], [to.at, ...route(plan, to, seat(d))]);
    }
    // Standing at the spot, the worker is clear of every piece: a plane puts them on one side.
    for (const f of furnitureOf(plan)) {
      const r = BODY_REACH, me = { x0: to.at.x - r, y0: to.at.y - r, x1: to.at.x + r, y1: to.at.y + r };
      assert.ok(me.x0 >= f.x1 || me.x1 <= f.x0 || me.y0 >= f.y1 || me.y1 <= f.y0, `${spot.key} spot overlaps ${f.id}`);
    }
  }
  for (const { yaw, pitch } of VIEWS) {
    const camera = fitPerspective(plan, 1200, 760, { ...OVERVIEW, yaw, pitch });
    assert.ok(passes(plan, legs, camera) > 0, `yaw ${yaw} pitch ${pitch}: some step is decided by a plane`);
  }
});

test("viewOrder: the cat wandering every aisle and lane passes every piece of furniture on the right side, at any view", () => {
  for (const plan of [officePlan([3, 2], 2), officePlan([4, 3], 3)]) {
    const right = plan.vLanes.at(-1), front = plan.hLanes.at(-1);
    const legs = [...plan.hLanes.flatMap((y) => [[{ x: 1, y }, { x: right, y }], [{ x: right, y }, { x: 1, y }]]),
      ...plan.vLanes.map((x) => [{ x, y: 1 }, { x, y: front }])];
    for (const { yaw, pitch } of VIEWS) {
      const camera = fitPerspective(plan, 1200, 760, { ...OVERVIEW, yaw, pitch });
      assert.ok(passes(plan, legs, camera) > 0, `yaw ${yaw} pitch ${pitch}`);
    }
  }
});

test("viewOrder: a walker on the back walkway brushing the coffee counter is drawn in front of it, seen from the room", () => {
  const plan = officePlan([4, 3], 2), coffee = furnitureOf(plan).find((f) => f.id === "furniture-coffee");
  for (const pitch of [18, 37, 78]) for (const yaw of [0, 45, 90]) {
    const camera = fitPerspective(plan, 1200, 760, { ...OVERVIEW, yaw, pitch }), eye = eyeOf(camera);
    // Before the counter, at its middle and past it: the body overlaps its lip each time.
    for (const x of [coffee.x0 - 0.2, (coffee.x0 + coffee.x1) / 2, coffee.x1 + 0.2]) {
      const r = BODY_REACH, walker = { id: "m", x0: x - r, y0: 1 - r, x1: x + r, y1: 1 + r, depth: project(camera, x, 1, 0).depth };
      const order = viewOrder([walker, { ...coffee, depth: project(camera, plan.W - 1.55, 0.42, 0).depth }], eye).map((t) => t.id);
      assert.deepEqual(order, ["furniture-coffee", "m"], `x ${x}, yaw ${yaw}, pitch ${pitch}`);
    }
  }
});

// ---- A walker at its own desk (#25) ----
import { deskFootprint, bodyFootprint } from "../mods/office/iso.js";
const { seatAim } = await import("../mods/office/camera.js");

// A walker getting up (seat to aisle) or sitting down (aisle to seat) at desk `at`, among every desk
// of the room, the floor and a still walker, at one camera. Its footprint shares ground with its own
// desk's from the chair until it is nearly in the aisle, so no plane between the two footprints
// decides. The table's front edge (0.861 cells from the desk's back; scene.js draws nothing of the
// table past it) does: the walker, always in front of it, is drawn after the desk exactly when the
// eye is on its side. Returns the sides the walker took, in order.
function atOwnDesk(plan, at, camera, sitting) {
  const eye = eyeOf(camera), depth = (x, y) => project(camera, x, y, 0).depth;
  const desks = plan.desks.map((d, i) => ({ id: `desk-${i}`, depth: depth(d.x + 1, d.y + 0.88), ...deskFootprint(d) }));
  const others = [{ id: "floor", depth: Infinity }, { id: "still", depth: depth(1, 1), ...bodyFootprint(1, 1) }];
  const d = plan.desks[at], seat = seatOf(d), aisle = aisleOf(d), sides = [];
  const n = Math.round((aisle.y - seat.y) / 0.01);
  for (let k = 0; k <= n; k++) {
    const y = sitting ? aisle.y - (aisle.y - seat.y) * k / n : seat.y + (aisle.y - seat.y) * k / n;
    const mover = { id: "m", depth: depth(seat.x, y), ...bodyFootprint(seat.x, y) };
    const order = viewOrder([mover, ...others, ...desks], eye).map((t) => t.id);
    assert.deepEqual(viewOrder([...desks].reverse().concat(others, mover), eye).map((t) => t.id), order, `input order at y ${y}`);
    const after = order.indexOf("m") > order.indexOf(`desk-${at}`), where = `desk ${at} at y ${y.toFixed(2)}, eye ${eye.map((v) => v.toFixed(2))}`;
    if (eye[1] >= y) assert.ok(after, `walker hidden by its own desk: ${where}`);
    else if (eye[1] <= d.y + 0.861) assert.ok(!after, `walker drawn over its own desk's table: ${where}`);
    // The eye above the gap, behind the chair's back (scene.js draws it to 0.233 in front of the seat):
    // only the chair, between the eye and a walker past it, can hide the walker. With the walker inside
    // the chair either order is as wrong as the other, and with the eye past the chair's back the two
    // share no ray.
    else if (eye[1] <= seat.y + 0.233 && y >= seat.y + 0.24) assert.ok(!after, `walker drawn over the chair it has left: ${where}`);
    if (sides.at(-1) !== after) sides.push(after);
  }
  return sides;
}

test("viewOrder: a walker getting up from its own desk and sitting down at it is on the right side of the desk, at any view", () => {
  const p = officePlan([4, 3], 3);
  for (const yaw of [...YAWS, 10, 160, 300]) for (const pitch of [...PITCHES, 50, 65]) {
    const overview = fitPerspective(p, 1200, 760, { ...OVERVIEW, yaw, pitch });
    p.desks.forEach((d, i) => {
      const focus = deskFocus({ ...OVERVIEW, yaw, pitch }, seatAim(seatOf(d)));
      for (const camera of [overview, fitPerspective(p, 1200, 760, focus, focus.focus)]) {
        for (const sitting of [false, true]) {
          const sides = atOwnDesk(p, i, camera, sitting);
          assert.ok(sides.length <= 2, `yaw ${yaw} pitch ${pitch}, desk ${i}, ${sitting ? "sitting down" : "getting up"}: ${sides}`);
        }
      }
    });
  }
});

test("viewOrder footprints: only a walker at its own desk shares ground with a desk: no route along the lanes, no spot a walker goes to, and no one at a seat, overlaps another", () => {
  const shares = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  for (const [counts, rows] of [[[4, 3, 1], 3], [[1], 1], [[2, 2], 2], [[6], 2]]) {
    const p = officePlan(counts, rows), desks = p.desks.map(deskFootprint), right = p.vLanes.at(-1), front = p.hLanes.at(-1);
    const check = (x, y, own, what) => desks.forEach((d, i) => {
      if (i !== own) assert.ok(!shares(bodyFootprint(x, y), d), `${counts}×${rows}: ${what} at ${x},${y} overlaps desk ${i}`);
    });
    for (const y of p.hLanes) for (let x = 1; x <= right; x += 0.05) check(x, y, -1, "lane");
    for (const x of p.vLanes) for (let y = 1; y <= front; y += 0.05) check(x, y, -1, "lane");
    // The spots main.js spotPlace sends walkers to, at their widest, and where the cat rests.
    const { right: wall, left } = wallPlan(p.W, p.D);
    const spots = [[p.W - 0.5, 1.05], [p.W - 1.5, 1.08], [p.W - 1.7, front], [1, front], [0.45, left.door + 0.5],
      ...[1.1, 1.7].map((y) => [0.72, y]), ...["window1", "window2", "window3"].flatMap((k) => wall[k] == null ? [] : [[wall[k] + 0.3, 0.78], [wall[k] + 0.7, 0.78]]),
      ...(wall.board == null ? [] : [[wall.board + 0.7, 0.78], [wall.board + 1.3, 0.78]])];
    for (const [x, y] of spots) check(x, y, -1, "spot");
    p.desks.forEach((d, i) => {
      const seat = seatOf(d), aisle = aisleOf(d);
      check(aisle.x + 0.45, aisle.y - 0.15, -1, `chat at desk ${i}`);
      for (let y = seat.y; y <= aisle.y; y += 0.01) check(seat.x, y, i, "seat to aisle");
      assert.ok(!shares(bodyFootprint(aisle.x, aisle.y), desks[i]), `desk ${i}: clear of it in the aisle`);
      assert.ok(shares(bodyFootprint(seat.x, seat.y), desks[i]), `desk ${i}: shares ground at the seat`);
    });
  }
});
