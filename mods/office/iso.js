// The office's floor plan in grid cells, as plain functions, and the depth order the scene draws it
// in (tested in test/iso.test.mjs). createDepthBatcher is the one stateful piece: it keeps a screen-
// pixel tile grid between frames so batching allocates nothing.
//
// x runs along the back-right wall (down and to the right on screen), y along the back-left wall
// (down and to the left). Cell (0, 0) is the back corner. Left of the zones is a walkway by the
// door, behind them a walkway along the back wall, right of them the lounge (cooler, coffee, plant).
// Each space is a carpet zone of workstations: a desk two cells wide, its chair in the row in
// front, and an aisle in front of that. The last aisle is the front walkway.

export const LEFT = 2, BACK = 2, RIGHT = 3, GAP = 1, DESK_W = 2, ROW_D = 3;
export const TILE_W = 64, TILE_H = 32;

// counts: agents per space, in order. Returns the plan for `rows` rows of desks per zone.
export function officePlan(counts, rows) {
  const zones = [];
  let x = LEFT;
  counts.forEach((n, i) => {
    // One desk more than the space has agents: a free desk is where a new agent starts.
    const cols = Math.max(counts.length > 1 ? 1 : 2, Math.ceil((n + 1) / rows));
    zones.push({ i, x, y: BACK, cols, rows, w: cols * DESK_W, d: rows * ROW_D - 1 });
    x += cols * DESK_W + (i < counts.length - 1 ? GAP : 0);
  });
  const W = x + RIGHT, D = BACK + rows * ROW_D;
  // Desks fill a zone row by row from the back, left to right.
  const desks = zones.flatMap((z) => Array.from({ length: z.cols * z.rows }, (_, j) => ({
    zone: z.i, j, x: z.x + (j % z.cols) * DESK_W, y: z.y + Math.floor(j / z.cols) * ROW_D,
  })));
  // Walkways: horizontal lanes (constant y) and vertical lanes (constant x).
  const hLanes = [1, ...Array.from({ length: rows }, (_, j) => BACK + j * ROW_D + 2.5)];
  const vLanes = [1, ...zones.slice(0, -1).map((z) => z.x + z.w + GAP / 2), x + 1];
  return { W, D, rows, zones, desks, hLanes, vLanes };
}

// Pick the number of rows that lets the room be drawn largest in a w × h box, and the scale and
// origin that centre it. The scale is capped so a small office does not turn into a doll's house.
export function fitOffice(counts, w, h, { wallH = 104, pad = 12, maxK = 1.5 } = {}) {
  let best = null;
  for (let rows = 1; rows <= 6; rows++) {
    const plan = officePlan(counts, rows), span = plan.W + plan.D;
    const k = Math.min((w - 2 * pad) / (span * TILE_W / 2), (h - 2 * pad) / (span * TILE_H / 2 + wallH));
    if (!best || k > best.k + 0.04) best = { plan, k };
  }
  const k = Math.max(0.3, Math.min(maxK, Math.floor(best.k * 40) / 40));
  const { W, D } = best.plan, span = W + D;
  const ox = Math.round((w - span * k * TILE_W / 2) / 2 + D * k * TILE_W / 2);
  const oy = Math.round((h - (span * k * TILE_H / 2 + wallH * k)) / 2 + wallH * k);
  return { ...best.plan, k, ox, oy };
}

// A grid point to the screen, at scale k, from origin (ox, oy) at the back corner's floor.
export const toScreen = (g, x, y, z = 0) => [g.ox + (x - y) * g.k * TILE_W / 2, g.oy + (x + y) * g.k * TILE_H / 2 - z * g.k];

// Where a worker sits at desk d, and where they join the aisle in front of it.
export const seatOf = (d) => ({ x: d.x + 1, y: d.y + 1.16 });
export const aisleOf = (d) => ({ x: d.x + 1, y: d.y + 2.5 });

// How far along a leg a walker is after a fraction p of its time: a gentle start and stop (a
// constant pull over the first and last `ramp` of the leg) around a steady pace, so the leg still
// takes its time, ends exactly at 1 and passes half way at half time.
export function easeLeg(p, ramp = 0.2) { // ramp: the share of the leg spent speeding up, and again slowing down
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const v = 1 / (1 - ramp);
  if (p < ramp) return v * p * p / (2 * ramp);
  if (p > 1 - ramp) return 1 - v * (1 - p) * (1 - p) / (2 * ramp);
  return v * (p - ramp / 2);
}

// Sample the current leg in world coordinates for the perspective view. The same `now` always gives
// the same place; at the waypoint the walker stands exactly on it. The gait follows the distance
// walked, so feet slow with the body.
export function walkPosition(mover, now) {
  const point = mover.path[mover.i], from = mover.path[mover.i - 1] ?? mover.from;
  const elapsed = Math.max(0, now - mover.startedAt);
  if (!from || mover.startedAt == null || elapsed >= point.ms) {
    return { x: point.x, y: point.y, facing: point.facing, step: 0, moving: false };
  }
  const progress = easeLeg(elapsed / point.ms);
  return { x: from.x + (point.x - from.x) * progress, y: from.y + (point.y - from.y) * progress,
    facing: point.facing, step: (progress * point.ms % 440) / 440, moving: true };
}

// A walk between two places, each { at: {x, y}, lane: {x, y}, along: "h" | "v" }: from `at` out to
// its lane, along the lanes (changing at the vertical lane that costs least), then in to `to.at`.
// Returns grid points after the start, each a turn.
export function route(plan, from, to) {
  const pts = [];
  const add = (x, y) => { const last = pts.at(-1) ?? from.at; if (Math.abs(last.x - x) > 1e-6 || Math.abs(last.y - y) > 1e-6) pts.push({ x, y }); };
  add(from.lane.x, from.lane.y);
  const sameH = from.along === "h" && to.along === "h" && Math.abs(from.lane.y - to.lane.y) < 1e-6;
  const sameV = from.along === "v" && to.along === "v" && Math.abs(from.lane.x - to.lane.x) < 1e-6;
  if (!sameH && !sameV) {
    // Change lanes at a vertical lane: the one we are on, else the cheapest.
    const xv = from.along === "v" ? from.lane.x : to.along === "v" ? to.lane.x
      : [...plan.vLanes].sort((a, b) => Math.abs(from.lane.x - a) + Math.abs(to.lane.x - a) - Math.abs(from.lane.x - b) - Math.abs(to.lane.x - b))[0];
    add(xv, from.lane.y);
    add(xv, to.lane.y);
  }
  add(to.lane.x, to.lane.y);
  add(to.at.x, to.at.y);
  return pts;
}

// The way a walker faces when moving from a to b: four directions, named for the sprite drawn.
export function facingOf(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "front" : "back-l"; // +x: towards you, right; -x: away, left
  return dy >= 0 ? "front-l" : "back"; // +y: towards you, left; -y: away, right
}

// Where a walker goes for an outing, as a place for route: the cooler, coffee, a window or the
// whiteboard along the back wall, the bookcase or the door along the left one, the plant, a chat
// beside a colleague's desk (spot.desk) or a free spot on the floor. spot.jx (-1..1) shifts along a
// window or the board, spot.fx and fy (0..1) pick the books' shelf and the floor spot, spot.pick
// (0..1) the window. Null when the room has no such place.
export function placeOf(plan, spot) {
  const wp = wallPlan(plan.W, plan.D), lastV = plan.vLanes.at(-1), front = plan.hLanes.at(-1), jx = spot.jx ?? 0;
  const share = (list, f = 0) => list[Math.min(list.length - 1, Math.floor(f * list.length))];
  const back = (x, y = 0.78) => ({ at: { x, y }, lane: { x, y: 1 }, along: "h" });
  switch (spot.key) {
    case "cooler": return back(plan.W - 0.5, 1.05);
    case "coffee": return back(plan.W - 1.5, 1.08);
    case "window": {
      const ws = ["window1", "window2", "window3"].map((k) => wp.right[k]).filter((x) => x != null);
      return ws.length ? back(share(ws, spot.pick) + 0.5 + jx * 0.2) : null;
    }
    case "board": return wp.right.board != null ? back(wp.right.board + 1 + jx * 0.3) : null;
    case "books": { const y = 1.1 + (spot.fy ?? 0) * 0.6; return { at: { x: 0.72, y }, lane: { x: 1, y }, along: "v" }; }
    case "door": return { at: { x: 0.45, y: wp.left.door + 0.5 }, lane: { x: 1, y: wp.left.door + 0.5 }, along: "v" };
    case "plant": return { at: { x: plan.W - 1.7, y: front }, lane: { x: plan.W - 1.7, y: front }, along: "h" };
    case "chat": { const d = spot.desk; if (!d) return null; const a = aisleOf(d); return { at: { x: a.x + 0.45, y: a.y - 0.15 }, lane: { x: a.x + 0.45, y: a.y }, along: "h" }; }
    default: {
      const y = share(plan.hLanes, spot.fy), x = 1 + (spot.fx ?? 0) * (lastV - 1);
      return { at: { x, y }, lane: { x, y }, along: "h" };
    }
  }
}

// Painter's order for things on the floor, each with a footprint { x0, y0, x1, y1 }: a thing is drawn
// before another it is wholly behind on either axis, else by the sum of its centre.
export function drawOrder(items) {
  const behind = (a, b) => a.x1 <= b.x0 + 1e-6 || a.y1 <= b.y0 + 1e-6;
  return [...items].sort((a, b) => {
    if (behind(a, b) && !behind(b, a)) return -1;
    if (behind(b, a) && !behind(a, b)) return 1;
    return (a.x0 + a.x1 + a.y0 + a.y1) - (b.x0 + b.x1 + b.y0 + b.y1);
  });
}

// How far a walker's or the cat's body reaches sideways from its feet in the 3D room (arms, shadow):
// its footprint for viewOrder. The stride and the cat's tail reach further, but only along the lane.
export const BODY_REACH = 0.3;

// The footprints main.js gives viewOrder: a desk's two cells with its chair, a body's reach round its
// feet. Each has a core for when two footprints share ground, which only a walker stepping into or out
// of its own chair does: the desk's table and the body's feet, which stay in front of the table's edge
// all the way. TABLE_FRONT: past the table's front edge (scene.js workstation draws it to 0.861 cells
// from the desk's back), nothing of the table is drawn.
export const TABLE_FRONT = 0.87;
export const deskFootprint = (d) => ({ x0: d.x, y0: d.y, x1: d.x + DESK_W, y1: d.y + 2,
  core: { x0: d.x, y0: d.y, x1: d.x + DESK_W, y1: d.y + TABLE_FRONT } });
export const bodyFootprint = (x, y) => ({ x0: x - BODY_REACH, y0: y - BODY_REACH, x1: x + BODY_REACH, y1: y + BODY_REACH,
  core: { x0: x, y0: y, x1: x, y1: y } });

// Painter's order for the 3D room's pieces, seen from the camera's eye [x, y, z]. Each piece has an
// id and a depth (bigger is farther); a piece on the floor also has a footprint { x0, y0, x1, y1 }.
// Two footprints with a gap on an axis lie either side of a vertical plane, and the one on the eye's
// side can only hide the other: it is drawn after, whatever their depths. Two that overlap a little
// are decided as if pulled apart (nearerOf). A pair no plane decides
// (the eye in a gap, or two planes that disagree) shares no ray from the eye, so never overlaps on
// screen. Two footprints that share ground (a walker in its own chair) are ordered by their cores
// instead, with sharedOrder. Everything else goes farthest first, ties by id, so the order never
// depends on the order the pieces come in.
export function viewOrder(items, eye) {
  const n = items.length, after = items.map(() => []), waits = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (items[i].x0 == null) continue;
    for (let j = i + 1; j < n; j++) {
      if (items[j].x0 == null) continue;
      const a = items[i], b = items[j];
      const near = shareGround(a, b) ? sharedOrder(a, b, eye) : nearerOf(a, b, eye);
      if (near > 0) { after[i].push(j); waits[j]++; }
      if (near < 0) { after[j].push(i); waits[i]++; }
    }
  }
  const drawsFirst = (a, b) => a.depth !== b.depth ? a.depth > b.depth : a.id < b.id;
  const done = new Array(n).fill(false), out = [];
  for (let k = 0; k < n; k++) {
    // The farthest piece nothing must come before; else (never, for boxes on a floor) the farthest.
    let pick = -1, stuck = -1;
    for (let i = 0; i < n; i++) {
      if (done[i]) continue;
      if (stuck < 0 || drawsFirst(items[i], items[stuck])) stuck = i;
      if (!waits[i] && (pick < 0 || drawsFirst(items[i], items[pick]))) pick = i;
    }
    if (pick < 0) pick = stuck;
    done[pick] = true;
    out.push(items[pick]);
    for (const j of after[pick]) waits[j]--;
  }
  return out;
}

const shareGround = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

// The order of two pieces whose footprints share ground, as nearerOf gives it: a plane between their
// cores decides (the table in front of a walker's chair can be ordered, the chair it stands in can't).
// With the eye in the gap between the cores, only what lies past a core can hide the other piece, and
// the piece that reaches further into the gap (the desk, by its chair) is the nearer.
function sharedOrder(a, b, eye) {
  const ca = a.core ?? a, cb = b.core ?? b, near = nearerOf(ca, cb, eye);
  if (near) return near;
  for (const [lo, hi, e] of [["x0", "x1", eye[0]], ["y0", "y1", eye[1]]]) {
    // The gap's two sides: p's core ends where q's begins.
    const gap = (p, cp, q, cq) => cp[hi] <= cq[lo] && e > cp[hi] && e < cq[lo] ? Math.sign((p[hi] - cp[hi]) - (cq[lo] - q[lo])) : 0;
    const s = gap(a, ca, b, cb) || -gap(b, cb, a, ca);
    if (s) return -s;
  }
  return 0;
}

// Which of two footprints is nearer the eye, by a vertical plane between them that the eye is
// outside of: 1 for b, -1 for a, 0 when no plane decides. Two that overlap (a walker's arm over the
// coffee counter's lip) are pulled apart along the axis they overlap least on, and the plane goes
// through the middle of that overlap.
export function nearerOf(a, b, eye) {
  // NaN with the eye in the gap: no ray from it meets both.
  const side = (lo0, hi0, lo1, hi1, e) => hi0 <= lo1 ? (e >= lo1 ? 1 : e <= hi0 ? -1 : NaN)
    : hi1 <= lo0 ? (e >= lo0 ? -1 : e <= hi1 ? 1 : NaN) : 0;
  const sx = side(a.x0, a.x1, b.x0, b.x1, eye[0]), sy = side(a.y0, a.y1, b.y0, b.y1, eye[1]);
  if (sx === 0 && sy === 0) {
    const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    const [lo0, hi0, lo1, hi1, e] = ox < oy ? [a.x0, a.x1, b.x0, b.x1, eye[0]] : [a.y0, a.y1, b.y0, b.y1, eye[1]];
    // Centred alike (one standing on the other), neither is beyond: left to their depths.
    if (lo0 + hi0 === lo1 + hi1) return 0;
    const plane = (Math.max(lo0, lo1) + Math.min(hi0, hi1)) / 2, bBeyond = lo1 + hi1 > lo0 + hi0;
    return (e >= plane) === bBeyond ? 1 : -1;
  }
  if (Number.isNaN(sx) || Number.isNaN(sy) || (sx && sy && sx !== sy)) return 0;
  return sx || sy;
}

// Where the wall things go: window bays, the whiteboard and a print along the back-right wall (x),
// the door, cork board, clock and bookcase along the back-left wall (y). Each takes cells and never
// two the same; returns { key: cell index or null }.
export function wallPlan(W, D) {
  const right = {}, used = new Set();
  const take = (key, at, n = 1) => {
    if (at < 0 || at + n > W || [...Array(n).keys()].some((i) => used.has(at + i))) { right[key] = null; return; }
    for (let i = 0; i < n; i++) used.add(at + i);
    right[key] = at;
  };
  take("board", Math.max(LEFT, Math.floor(W / 2) - 2), 2);
  take("window1", LEFT + 1); take("window2", LEFT + 3);
  take("window3", W - RIGHT - 2); take("art", W - RIGHT + 1);
  const left = { door: Math.min(D - 2, BACK + 1), clock: D > 6 ? D - 2 : null, cork: D > 8 ? BACK + 3 : null };
  if (left.clock === left.door) left.clock = null;
  return { right, left };
}

// Labels over the room that must not overlap: each { cx, bottom, w, h } (screen px), placed in the
// given order; one that overlaps a label already placed moves up until it is clear. Returns each
// label's lift in px (0 when it stays where it was asked to be).
export function stackLabels(items, gap = 3) {
  const placed = [];
  return items.map((it) => {
    let lift = 0;
    const hits = (b) => placed.some((p) => Math.abs(p.cx - it.cx) < (p.w + it.w) / 2 + gap && b > p.bottom - p.h - gap && b - it.h < p.bottom + gap);
    for (let n = 0; n < 12 && hits(it.bottom - lift); n++) lift += it.h + gap;
    placed.push({ ...it, bottom: it.bottom - lift });
    return lift;
  });
}

// Where the room's "+ Space" plaque stands along x: the middle of the lounge, past the last zone.
export function newSpaceSpot(plan) {
  const last = plan.zones.at(-1);
  return last ? last.x + last.w + RIGHT / 2 : plan.W / 2;
}

// Faces of the perspective view, far to near, sorted in place. Mean depths are compared to a
// millionth of a tile, so faces in one plane (equal but for rounding, which flips as the camera
// moves) tie and keep the order they were made in instead of fighting.
export function depthSort(faces) {
  return faces.sort((a, b) => Math.round(b.depth * 1e6) - Math.round(a.depth * 1e6));
}

// Paint batching for faces given back to front, each { color, points, left, top, right, bottom }
// in screen px. Faces of one colour share a path when nothing painted since overlaps them: the
// screen is cut into tiles, each remembering the last batch that touched it. A translucent colour
// (#rrggbbaa) never merges over itself. The tile grid is kept between calls and grows only when a
// bigger frame needs it, so a frame allocates nothing but its batches.
export function createDepthBatcher() {
  let grid = new Int32Array(0);
  const colors = new Map();
  return function depthBatches(faces, width, height, tile = 6) {
    if (!faces.length) return [];
    let left = width, top = height, right = 0, bottom = 0;
    for (const face of faces) {
      if (face.left < left) left = face.left;
      if (face.top < top) top = face.top;
      if (face.right > right) right = face.right;
      if (face.bottom > bottom) bottom = face.bottom;
    }
    const ox = Math.floor(Math.max(0, left) / tile), oy = Math.floor(Math.max(0, top) / tile);
    const nx = Math.floor(Math.min(width, right) / tile) - ox + 1;
    const ny = Math.floor(Math.min(height, bottom) / tile) - oy + 1;
    if (grid.length < nx * ny) grid = new Int32Array(nx * ny);
    grid.fill(-1, 0, nx * ny);
    colors.clear();
    const batches = [];
    for (const f of faces) {
      const x0 = Math.max(0, Math.floor(f.left / tile) - ox), x1 = Math.min(nx - 1, Math.floor(f.right / tile) - ox);
      const y0 = Math.max(0, Math.floor(f.top / tile) - oy), y1 = Math.min(ny - 1, Math.floor(f.bottom / tile) - oy);
      let after = -1;
      for (let y = y0; y <= y1; y++) for (let x = x0, k = x0 + y * nx; x <= x1; x++, k++) if (grid[k] > after) after = grid[k];
      let i = colors.get(f.color) ?? -1;
      if (i < after || i < 0 || (i === after && f.color.length === 9)) {
        i = batches.length;
        colors.set(f.color, i);
        batches.push({ color: f.color, run: [] });
      }
      batches[i].run.push(f.points);
      for (let y = y0; y <= y1; y++) grid.fill(i, x0 + y * nx, x1 + 1 + y * nx);
    }
    return batches;
  };
}
