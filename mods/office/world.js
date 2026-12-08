// The building round the office: the rest of its storey (corridors, the lift core, neighbouring rooms,
// another team's open-plan floor), the storeys below seen through an atrium, the façades and a hazy
// skyline. Pure and free of Herdr (test/world.test.mjs); scene.js draws it.
//
// Coordinates are the room's (iso.js): the office is [0, W] × [0, D] on the floor plane z = 0, and its
// back-right wall (y = 0) is the building's outside wall, so its windows look out on the city.
// Everything here lies outside the office, and fades into haze the further it is (hazeAt), so the
// office stays what the eye goes to. A wall between the camera and the office is cut down to a stub
// (inFront, CUT), the way a management sim cuts its walls away.
import { seeded, seedOf, oneOf } from "./seeded.js";
import { wallPlan } from "./iso.js";

export const STOREY = 3.4;      // floor to floor, in cells
export const WALL = 2.54;       // as tall as the office's own walls (scene.js)
export const CUT = 0.24;        // a cut-away wall's stub
export const CORRIDOR = 3;      // the corridor round the office
export const SIDE = 16, FRONT = 14; // how far the storey reaches past the office, to the sides and to the front
export const LEVELS = 3;        // storeys seen below, through the atrium
export const FLOOR_NUMBER = 12; // this storey, on the lift core
export const FACADE_STOREYS = 9; // how far down the façade is drawn: past it the haze has it
const T = 0.1;                  // a wall's thickness

const C = {
  corridor: "#a29b90", carpet: "#8f959b", warm: "#9d937f", meeting: "#7f8b87", tile: "#cdc5b6", service: "#a59f95",
  lobby: "#c4b9a6", core: "#a8a197", desk: "#ddd6c9", leg: "#5b6367", screen: "#2f363c", chair: "#4f5b5e",
  table: "#8a6b52", sofa: "#6d8189", rug: "#a58f78", pot: "#b9a58a", leaf: "#5f7d5c", leaf2: "#6f8d63",
  counter: "#d6cfc2", cabinet: "#8f877b", shelf: "#7d6a58", steel: "#8f969b", frame: "#555b60", panel: "#262a2e",
  digit: "#ffcf7a", glass: "#bdd4dc", mullion: "#4b545a", facade: "#4f606b", band: "#8e8a83", lit: "#f1cd8c", towerLit: "#e3bf7f",
  slab: "#77726b", trunk: "#6b5443", bench: "#9c8a74",
};
export const WORLD_COLOURS = C;
// The neighbours dress quieter than the office's own workers (art.js), so the eye stays on those.
const SHIRTS = ["#5d6f86", "#8a5a52", "#5f7a66", "#9a7d55", "#6d6283", "#4f7c80", "#7f6a73"];
const SKINS = ["#e8c4a4", "#d2a07c", "#b07c58", "#8a5b3c", "#f0d2ba"];
const HAIRS = ["#3b271a", "#2a2624", "#6e4a2c", "#8c8478", "#b08a58"];

// Whether a piece is cut down to a stub, seen from the eye: a wall in front of the office, or a
// curtain wall with the eye outside the building on its side. Rails and furniture never are.
export function cutAway(block, W, D, eye) {
  if (!block.wall || block.rail) return false;
  if (block.facade) { const f = block.facade; return f.out * (eye[f.axis] - f.at) > 0; }
  return inFront(block, W, D, eye);
}

// What faces the camera from the eye [x, y, z]: a footprint { x0, y0, x1, y1 } lies in front of the
// office when a wall of the office's box separates them with the eye on the footprint's side. Such a
// piece is drawn after the office (it can only hide it), and a wall there is cut down to a stub.
export function inFront(fp, W, D, eye) {
  const e = 1e-6;
  return (fp.x0 >= W - e && eye[0] > W) || (fp.x1 <= e && eye[0] < 0)
    || (fp.y0 >= D - e && eye[1] > D) || (fp.y1 <= e && eye[1] < 0);
}

// How far into the haze a point is, 0 (clear) to 0.92, in eight steps so faces share colours and
// batch: by its distance from the office, and how far below this storey it is.
export const HAZE_STEPS = 8;
export function hazeAt(x, y, z, W, D) {
  const dx = Math.max(0, -x, x - W), dy = Math.max(0, -y, y - D);
  const far = Math.hypot(dx, dy) + Math.max(0, -z) * 0.8;
  const t = Math.max(0, Math.min(1, (far - 1) / 19));
  return Math.round(Math.pow(t, 0.75) * 0.92 * HAZE_STEPS) / HAZE_STEPS;
}

// The skyline sits deep in the haze, the nearer towers a little less.
function towerHaze(distance) {
  const t = Math.max(0, Math.min(1, (distance - 70) / 80));
  return Math.round((0.62 + t * 0.22) * HAZE_STEPS) / HAZE_STEPS;
}

function builder(W, D) {
  const out = { floors: [], blocks: [], decals: [] };
  const fp = (x, y, w, d) => ({ x0: Math.min(x, x + w), y0: Math.min(y, y + d), x1: Math.max(x, x + w), y1: Math.max(y, y + d) });
  return {
    ...out,
    // A floor, in pieces no bigger than 4 × 4 cells: each takes its own haze, and one behind the
    // camera drops alone.
    floor(x0, y0, x1, y1, color, z = 0) {
      if (!(x1 - x0 > 1e-6 && y1 - y0 > 1e-6)) return;
      const nx = Math.ceil((x1 - x0) / 4 - 1e-9), ny = Math.ceil((y1 - y0) / 4 - 1e-9), sx = (x1 - x0) / nx, sy = (y1 - y0) / ny;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const a = x0 + i * sx, c = y0 + j * sy;
        out.floors.push({ x0: a, y0: c, x1: a + sx, y1: c + sy, z, color, haze: hazeAt(a + sx / 2, c + sy / 2, z, W, D) });
      }
    },
    // A box from (x, y, z), w × d × h. wall: cut to a stub in front of the office. glass: see-through.
    // edge: one of the office's own walls, drawn only while that wall itself is not (scene.js).
    box(x, y, z, w, d, h, color, extra = {}) {
      out.blocks.push({ x, y, z, w, d, h, color, ...fp(x, y, w, d), haze: hazeAt(x + w / 2, y + d / 2, z + h / 2, W, D), ...extra });
    },
    // A flat mark on a vertical face (lift doors, the floor number): four corners and the way it faces.
    decal(points, color, normal, extra = {}) {
      const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), c = points.reduce((s, p) => s.map((v, i) => v + p[i] / points.length), [0, 0, 0]);
      out.decals.push({ points, color, normal, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys),
        haze: hazeAt(c[0], c[1], c[2], W, D), ...extra });
    },
  };
}

// A straight wall from (x0, y0) to (x1, y1) (one of them the same), split round its door `gaps`
// ([[from, to], …] along it) into pieces no longer than `span` cells, so each piece is cut or kept,
// and hazed, on its own. A glass wall is posts, a pane and a head rail.
function wall(b, x0, y0, x1, y1, { gaps = [], glass = false, z = 0, h = WALL, span = 3, extra = {} } = {}) {
  const alongX = y0 === y1, from = alongX ? Math.min(x0, x1) : Math.min(y0, y1), to = alongX ? Math.max(x0, x1) : Math.max(y0, y1);
  const fixed = alongX ? y0 : x0, spans = [];
  let at = from;
  for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { if (g0 > at) spans.push([at, Math.min(g0, to)]); at = Math.max(at, g1); }
  if (at < to) spans.push([at, to]);
  const piece = (u, len, v, thick, z0, tall, color, more) => alongX
    ? b.box(u, v, z0, len, thick, tall, color, { wall: true, ...extra, ...more })
    : b.box(v, u, z0, thick, len, tall, color, { wall: true, ...extra, ...more });
  for (const [s0, s1] of spans) {
    const n = Math.max(1, Math.ceil((s1 - s0) / span - 1e-9)), len = (s1 - s0) / n;
    for (let i = 0; i < n; i++) {
      const u = s0 + i * len;
      if (!glass) { piece(u, len, fixed - T / 2, T, z, h, "wall"); continue; }
      piece(u, 0.07, fixed - 0.035, 0.07, z, h, C.mullion, { post: true });
      piece(u + 0.07, len - 0.07, fixed - 0.012, 0.024, z + 0.06, h - 0.16, C.glass, { glass: true });
      piece(u, len, fixed - 0.035, 0.07, z + h - 0.1, 0.1, C.mullion);
      if (i === n - 1) piece(u + len - 0.07, 0.07, fixed - 0.035, 0.07, z, h, C.mullion, { post: true });
    }
  }
}

// A seated figure, a body and a head, leaning `toward` (+1 or -1 along y). Small: the haze takes it first.
function sitter(b, x, y, z, random, toward = 1) {
  const shirt = oneOf(random, SHIRTS), skin = oneOf(random, SKINS), hair = oneOf(random, HAIRS);
  b.box(x - 0.16, y - 0.11 + toward * 0.05, z + 0.45, 0.32, 0.22, 0.5, shirt, { small: true });
  b.box(x - 0.1, y - 0.1 + toward * 0.06, z + 0.98, 0.2, 0.2, 0.14, skin, { small: true });
  b.box(x - 0.11, y - 0.11 + toward * 0.03, z + 1.12, 0.22, 0.2, 0.08, hair, { small: true });
}

function plant(b, x, y, z = 0, size = 1, extra = {}) {
  b.box(x - 0.2 * size, y - 0.2 * size, z, 0.4 * size, 0.4 * size, 0.42 * size, C.pot, extra);
  b.box(x - 0.3 * size, y - 0.3 * size, z + 0.42 * size, 0.6 * size, 0.6 * size, 0.55 * size, C.leaf, extra);
  b.box(x - 0.18 * size, y - 0.2 * size, z + 0.97 * size, 0.36 * size, 0.38 * size, 0.3 * size, C.leaf2, extra);
}

// Two desks face to face, 3.2 × 2.6 cells from (x, y), with someone at some of them.
function deskPair(b, x, y, z, random) {
  b.box(x, y + 0.55, z + 0.7, 3.2, 1.5, 0.06, C.desk);
  b.box(x + 0.1, y + 1.25, z + 0.04, 3.0, 0.1, 0.66, C.leg);
  for (const side of [0, 1]) for (const i of [0, 1]) {
    const cx = x + 0.8 + i * 1.6, sy = side ? y + 2.35 : y + 0.25, toward = side ? -1 : 1;
    b.box(cx - 0.25, side ? y + 1.33 : y + 1.11, z + 0.76, 0.5, 0.06, 0.32, C.screen, { small: true });
    b.box(cx - 0.22, sy - 0.22, z + 0.38, 0.44, 0.44, 0.08, C.chair, { small: true });
    if (random() < 0.45) sitter(b, cx, sy, z, random, toward);
    else b.box(cx - 0.22, side ? sy + 0.14 : sy - 0.22, z + 0.46, 0.44, 0.08, 0.45, C.chair, { small: true });
  }
}

// Seven segments, as quads on the plane x = px facing +x: the floor's number. Seen from +x, the
// reader's right is -y, so the text starts at y and runs towards -y.
const SEGMENTS = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg" };
function digits(b, text, px, y, z, size, color) {
  const w = size * 0.55, s = size * 0.12, at = (u0, v0, u1, v1) => [[px, y - u1, v0], [px, y - u0, v0], [px, y - u0, v1], [px, y - u1, v1]];
  [...String(text)].forEach((ch, i) => {
    const u = i * (w + size * 0.25), top = z + size, mid = z + size / 2;
    const seg = { a: at(u, top - s, u + w, top), d: at(u, z, u + w, z + s), g: at(u, mid - s / 2, u + w, mid + s / 2),
      f: at(u, mid, u + s, top), b: at(u + w - s, mid, u + w, top), e: at(u, z, u + s, mid), c: at(u + w - s, z, u + w, mid) };
    for (const k of SEGMENTS[ch] ?? "") b.decal(seg[k], color, [1, 0, 0], { glow: true });
  });
}

// The plan of everything round a W × D office. The same W and D give the same building.
const PLANS = new Map();
export function worldPlan(W, D) {
  const key = `${W}|${D}`;
  let plan = PLANS.get(key);
  if (!plan) { plan = buildWorld(W, D); PLANS.set(key, plan); if (PLANS.size > 8) PLANS.delete(PLANS.keys().next().value); }
  return plan;
}

function buildWorld(W, D) {
  const random = seeded(seedOf(`world/${W}x${D}`)), b = builder(W, D), Cr = CORRIDOR;
  const X0 = -SIDE, X1 = W + SIDE, Y1 = D + FRONT, YW = D + Cr; // the plate, and where the wings meet the front floor
  const plate = { x0: X0, y0: 0, x1: X1, y1: Y1 };

  // ---- The corridor round the office, and the office's own edges ----
  b.floor(-Cr, 0, 0, YW, C.corridor);
  b.floor(0, D, W + Cr, YW, C.corridor);
  b.floor(W, 0, W + Cr, D, C.corridor);
  // Glass on the office's open sides (cut away while the camera looks in through them), and stubs
  // for its two back walls while the camera stands behind them (scene.js draws the walls themselves).
  wall(b, 0, D + T / 2, W, D + T / 2, { glass: true, gaps: [[0.3, 1.7]] });
  wall(b, W + T / 2, 0, W + T / 2, D, { glass: true, gaps: [[2.2, 3.6]] });
  const door = wallPlan(W, D).left.door + 0.08; // where scene.js hangs the office's door
  wall(b, -T / 2, 0, -T / 2, D, { h: CUT, gaps: [[door, door + 0.9]], extra: { edge: "x" } });
  wall(b, 0, -T / 2, W, -T / 2, { h: CUT, extra: { edge: "y" } });
  // The corridor's plants stand right by the office: cut down like a wall when in front of it.
  for (const [x, y] of [[-Cr + 0.5, D + 2.3], [W + Cr - 0.5, 0.6], [W + 2.4, YW - 0.5]]) plant(b, x, y, 0, 1, { wall: true });

  // ---- Left wing: the lift core and a kitchenette by the corridor, a service corridor, rooms ----
  const core = { x0: -Cr - 4, x1: -Cr, y0: 0.6, y1: Math.min(5.6, YW - 2) };
  b.floor(core.x0, 0, core.x1, YW, C.tile);
  b.box(core.x0, core.y0, 0, core.x1 - core.x0, core.y1 - core.y0, WALL, C.core, { wall: true });
  const lifts = Math.max(1, Math.min(2, Math.floor((core.y1 - core.y0 - 0.4) / 2)));
  for (let i = 0; i < lifts; i++) {
    const y = core.y0 + 0.45 + i * 2.05, px = core.x1 + 0.012, quad = (y0, z0, y1, z1) => [[px, y0, z0], [px, y1, z0], [px, y1, z1], [px, y0, z1]];
    b.decal(quad(y - 0.08, 0, y + 1.28, 2.22), C.frame, [1, 0, 0]);
    b.decal(quad(y, 0, y + 0.59, 2.12), C.steel, [1, 0, 0], { over: 1 });
    b.decal(quad(y + 0.61, 0, y + 1.2, 2.12), C.steel, [1, 0, 0], { over: 1 });
    b.decal(quad(y + 1.38, 1.02, y + 1.5, 1.2), C.digit, [1, 0, 0], { glow: true });
  }
  const sign = core.y0 + 0.5;
  const px = core.x1 + 0.012;
  b.decal([[px, sign - 0.12, 2.28], [px, sign + 0.82, 2.28], [px, sign + 0.82, 2.52], [px, sign - 0.12, 2.52]], C.panel, [1, 0, 0]);
  digits(b, FLOOR_NUMBER, core.x1 + 0.02, sign + 0.62, 2.32, 0.16, C.digit);
  if (YW - core.y1 > 2.2) {
    b.box(core.x0, core.y1 + 0.6, 0, 0.62, YW - core.y1 - 1.2, 0.9, C.counter);
    b.box(core.x0, core.y1 + 0.6, 1.45, 0.4, YW - core.y1 - 1.2, 0.7, C.cabinet, { wall: true });
    b.box(core.x0 + 0.05, YW - 0.55, 0, 0.7, 0.5, 1.9, C.steel, { wall: true });
  }
  b.floor(-Cr - 6, 0, core.x0, YW, C.service);
  const roomsX0 = X0, roomsX1 = -Cr - 6, rooms = Math.max(1, Math.round(YW / 5)), depth = YW / rooms;
  for (let i = 0; i < rooms; i++) {
    const y0 = i * depth, y1 = y0 + depth, kind = (i + (W % 2)) % 3;
    b.floor(roomsX0, y0, roomsX1, y1, kind === 0 ? C.meeting : kind === 1 ? C.warm : C.carpet);
    wall(b, roomsX1, y0, roomsX1, y1, { gaps: [[y0 + 0.5, y0 + 1.5]] });
    if (i < rooms - 1) wall(b, roomsX0, y1, roomsX1, y1);
    const mx = (roomsX0 + roomsX1) / 2, my = (y0 + y1) / 2;
    if (kind === 0) {
      b.box(mx - 1.4, my - 0.6, 0.7, 2.8, 1.2, 0.07, C.table);
      b.box(mx - 0.2, my - 0.2, 0, 0.4, 0.4, 0.7, C.leg);
      for (const u of [-0.9, 0, 0.9]) for (const s of [-1, 1]) {
        const cy = my + s * 1.0;
        if (random() < 0.4) sitter(b, mx + u, cy, 0, random, -s);
        else b.box(mx + u - 0.2, cy - 0.2, 0.4, 0.4, 0.4, 0.08, C.chair, { small: true });
      }
    } else if (kind === 1) {
      for (const u of [-1.6, 1.0]) {
        b.box(mx + u - 0.2, y0 + 0.4, 0.7, 1.6, 0.8, 0.06, C.desk);
        b.box(mx + u + 0.35, y0 + 0.5, 0.76, 0.5, 0.06, 0.32, C.screen);
        if (random() < 0.6) sitter(b, mx + u + 0.6, y0 + 1.6, 0, random, -1);
      }
      plant(b, roomsX0 + 0.6, y1 - 0.6);
    } else {
      for (let j = 0; j < 3; j++) b.box(roomsX0 + 0.3, y0 + 0.4 + j * (depth - 0.8) / 3, 0, 0.5, (depth - 0.8) / 3 - 0.1, 1.9, C.shelf, { wall: true });
      b.box(mx, my - 0.5, 0, 1.0, 1.0, 0.8, C.cabinet);
    }
  }

  // ---- Right wing: glass meeting rooms on the corridor, a lounge by the windows ----
  const mx0 = W + Cr, mx1 = W + Cr + 6, meetings = Math.max(1, Math.floor(YW / 4.5)), md = YW / meetings;
  for (let i = 0; i < meetings; i++) {
    const y0 = i * md, y1 = y0 + md, cx = (mx0 + mx1) / 2, cy = (y0 + y1) / 2;
    b.floor(mx0, y0, mx1, y1, i % 2 ? C.meeting : C.carpet);
    wall(b, mx0, y0, mx0, y1, { glass: true, gaps: [[y0 + 0.4, y0 + 1.3]] });
    if (i < meetings - 1) wall(b, mx0, y1, mx1, y1, { glass: true });
    wall(b, mx1, y0, mx1, y1);
    b.box(cx - 1.3, cy - 0.65, 0.7, 2.6, 1.3, 0.07, C.table);
    b.box(cx - 0.2, cy - 0.2, 0, 0.4, 0.4, 0.7, C.leg);
    for (const u of [-0.8, 0.8]) for (const s of [-1, 1]) {
      const sy = cy + s * 1.05;
      if (random() < 0.5) sitter(b, cx + u, sy, 0, random, -s);
      else b.box(cx + u - 0.2, sy - 0.2, 0.4, 0.4, 0.4, 0.08, C.chair, { small: true });
    }
  }
  b.floor(mx1, 0, X1, YW, C.tile);
  const lx = (mx1 + X1) / 2;
  b.floor(lx - 2.2, 1.6, lx + 2.2, Math.min(YW - 1, 6.2), C.rug, 0.01);
  b.box(lx - 2.0, 1.8, 0.1, 0.9, 3.4, 0.35, C.sofa); b.box(lx - 2.0, 1.8, 0.1, 0.3, 3.4, 0.8, C.sofa);
  b.box(lx + 1.1, 1.8, 0.1, 0.9, 3.4, 0.35, C.sofa); b.box(lx + 1.7, 1.8, 0.1, 0.3, 3.4, 0.8, C.sofa);
  b.box(lx - 0.6, 2.8, 0.3, 1.2, 1.4, 0.08, C.table);
  if (random() < 0.8) sitter(b, lx - 1.5, 3.5, -0.05, random, 1);
  plant(b, X1 - 1, 0.8, 0, 1.3); plant(b, X1 - 1, YW - 1, 0, 1.1); plant(b, mx1 + 0.8, YW - 0.8);

  // ---- The front: another team's open floor, round an atrium down through the storeys below ----
  const hx0 = Math.max(1, Math.min(W - 7, Math.round(W * 0.3))), hole = { x0: hx0, x1: hx0 + 6, y0: YW + 2.5, y1: YW + 7.5 };
  b.floor(X0, YW, X1, hole.y0, C.carpet);
  b.floor(X0, hole.y1, X1, Y1, C.carpet);
  b.floor(X0, hole.y0, hole.x0, hole.y1, C.carpet);
  b.floor(hole.x1, hole.y0, X1, hole.y1, C.carpet);
  const nearHole = (x, y, w, d, m = 1.2) => x < hole.x1 + m && x + w > hole.x0 - m && y < hole.y1 + m && y + d > hole.y0 - m;
  const lounge = { x0: W + 2, x1: X1 - 1, y0: YW + 1.2, y1: Y1 - 1.5 };
  for (let y = YW + 1.4; y + 2.6 <= Y1 - 1; y += 5) for (let x = X0 + 2; x + 3.2 <= X1 - 1.5; x += 5) {
    if (nearHole(x, y, 3.2, 2.6) || (x + 3.2 > lounge.x0 && lounge.x1 - lounge.x0 > 6)) continue;
    deskPair(b, x, y, 0, random);
  }
  if (lounge.x1 - lounge.x0 > 6) {
    const cx = (lounge.x0 + lounge.x1) / 2, cy = (lounge.y0 + lounge.y1) / 2;
    b.floor(cx - 3, cy - 2.2, cx + 3, cy + 2.2, C.rug, 0.01);
    b.box(cx - 2.6, cy - 1.8, 0.1, 5.2, 0.9, 0.35, C.sofa); b.box(cx - 2.6, cy - 1.8, 0.1, 5.2, 0.3, 0.8, C.sofa);
    b.box(cx - 2.6, cy - 0.9, 0.1, 0.9, 2.6, 0.35, C.sofa);
    b.box(cx - 0.8, cy - 0.5, 0.3, 1.8, 1.1, 0.08, C.table);
    for (let i = 0; i < 2; i++) if (random() < 0.7) sitter(b, cx - 1.4 + i * 1.6, cy - 1.35, -0.05, random, 1);
    plant(b, lounge.x1 - 0.8, lounge.y0 + 0.8, 0, 1.3); plant(b, lounge.x1 - 0.8, lounge.y1 - 0.8, 0, 1.3);
  }
  for (const [x, y] of [[hole.x0 - 0.7, hole.y0 - 0.7], [hole.x1 + 0.7, hole.y1 + 0.7], [X0 + 1, Y1 - 1], [X0 + 1, YW + 1]]) plant(b, x, y, 0, 1.2);

  // The atrium's rail on each storey round the hole, and each storey below: its floor round the hole
  // (the lowest, a lobby, under it too), desks and plants there, and the slab's edge over it.
  const rail = (z) => {
    for (const [x0, y0, x1, y1] of [[hole.x0, hole.y0, hole.x1, hole.y0], [hole.x0, hole.y1, hole.x1, hole.y1],
      [hole.x0, hole.y0, hole.x0, hole.y1], [hole.x1, hole.y0, hole.x1, hole.y1]]) wall(b, x0, y0, x1, y1, { glass: true, z, h: 1.0, span: 6, extra: { rail: true } });
  };
  rail(0);
  const top = { floors: b.floors.splice(0), blocks: b.blocks.splice(0), decals: b.decals.splice(0) };
  const lower = [];
  const reach = { x0: hole.x0 - 4, x1: hole.x1 + 4, y0: hole.y0 - 4, y1: hole.y1 + 4 };
  for (let level = 1; level <= LEVELS; level++) {
    const z = -level * STOREY, last = level === LEVELS;
    const color = last ? C.lobby : level % 2 ? C.warm : C.carpet;
    if (last) b.floor(reach.x0, reach.y0, reach.x1, reach.y1, color, z);
    else {
      b.floor(reach.x0, reach.y0, reach.x1, hole.y0, color, z); b.floor(reach.x0, hole.y1, reach.x1, reach.y1, color, z);
      b.floor(reach.x0, hole.y0, hole.x0, hole.y1, color, z); b.floor(hole.x1, hole.y0, reach.x1, hole.y1, color, z);
      rail(z);
      deskPair(b, hole.x0 - 0.2, hole.y0 - 3.6, z, random);
      deskPair(b, hole.x1 - 3.0, hole.y1 + 1.0, z, random);
      plant(b, hole.x1 + 1.2, hole.y0 + 0.8, z, 1.1);
    }
    if (last) {
      const cx = (hole.x0 + hole.x1) / 2, cy = (hole.y0 + hole.y1) / 2;
      b.box(cx - 1.4, cy - 1.4, z, 2.8, 2.8, 0.45, C.pot);
      b.box(cx - 0.15, cy - 0.15, z + 0.45, 0.3, 0.3, 2.2, C.trunk);
      b.box(cx - 1.3, cy - 1.3, z + 2.2, 2.6, 2.6, 1.3, C.leaf);
      b.box(cx - 0.8, cy - 0.9, z + 3.0, 1.6, 1.7, 0.9, C.leaf2);
      for (const [x, y] of [[hole.x0 + 0.4, hole.y0 + 0.4], [hole.x1 - 2.4, hole.y1 - 0.9]]) b.box(x, y, z, 2, 0.5, 0.45, C.bench);
    }
    lower.push({ level, z, floors: b.floors.splice(0), blocks: b.blocks.splice(0), decals: b.decals.splice(0) });
  }

  // ---- Outside: the façades round the plate (the office's back wall is one), and the skyline ----
  const edges = [
    { axis: "y", at: 0, from: X0, to: X1, out: -1 }, { axis: "y", at: Y1, from: X0, to: X1, out: 1 },
    { axis: "x", at: X0, from: 0, to: Y1, out: -1 }, { axis: "x", at: X1, from: 0, to: Y1, out: 1 },
  ];
  // This storey's curtain wall: glass between posts, under the edge of the slab above. Beside the
  // office on its back wall's line; the office's own wall stands between.
  for (const e of edges) {
    const spans = e.axis === "y" && e.at === 0 ? [[X0, 0], [W, X1]] : [[e.from, e.to]];
    for (const [s0, s1] of spans) {
      const f = e.at - e.out * T / 2;
      const extra = { facade: { axis: e.axis === "x" ? 0 : 1, at: e.at, out: e.out } };
      if (e.axis === "y") wall(b, s0, f, s1, f, { glass: true, h: WALL + 0.3, span: 6, extra });
      else wall(b, f, s0, f, s1, { glass: true, h: WALL + 0.3, span: 6, extra });
    }
  }
  const outside = { floors: b.floors.splice(0), blocks: b.blocks.splice(0), decals: b.decals.splice(0) };
  // Lit windows on the storeys below, the same ones every time: [edge, along, storey].
  const lights = edges.map((e) => Array.from({ length: Math.round((e.to - e.from) / 2.2) }, () => random() < 0.3 ? [random(), Math.floor(random() * 6)] : null).filter(Boolean)
    .map(([u, k]) => ({ u: e.from + 0.6 + u * (e.to - e.from - 1.8), k })));

  // The ring starts past where the camera stands even zoomed right out (camera.js keeps it about
  // hypot(W, D) out from the office), so no tower comes between the eye and the office.
  const cx = W / 2, cy = D / 2 + FRONT / 2, R0 = Math.max(X1 - X0, Y1) / 2 + 52, towers = [];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + (random() - 0.5) * 0.22, r = R0 + random() * 46;
    const w = 6 + random() * 9, d = 6 + random() * 9, x = cx + Math.cos(a) * r - w / 2, y = cy + Math.sin(a) * r - d / 2;
    const tall = random() < 0.3 ? 4 + random() * 18 : -18 + random() * 18;
    towers.push({ x, y, w, d, z0: -60, z1: tall, color: oneOf(random, ["#6c7780", "#7d858c", "#5f6870", "#8a8f93", "#727a7a"]),
      haze: towerHaze(r), bands: 1 + Math.floor(random() * 2), seed: random() });
  }

  return { W, D, plate, hole, core, top, lower, outside, edges, lights, towers };
}
