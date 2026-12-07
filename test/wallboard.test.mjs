import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { fitOffice, wallPlan } from "../mods/office/iso.js";
import { DEMO_USAGE } from "../mods/office/demo.js";
import { wallBars, BOARD_LOOK } from "../mods/office/usage.js";

// scene.js paints through gpui-kit, which only Herdr provides: the same stand-in as iso.test.mjs
// records each path's polygons and colour, so the wall board can be read as data.
const GPUI_STUB = `
const chain = (node) => new Proxy(node, { get: (t, k) => k in t ? t[k] : (...args) => {
  if (k === "children") t.kids = args[0]; if (k === "child") (t.kids ??= []).push(args[0]); return chain(t); } });
export const div = () => chain({ kind: "div" });
export const image = () => chain({ kind: "image" });
export const svg = () => chain({ kind: "svg" });
export const Background = { linear_gradient: (...stops) => ({ gradient: stops }) };
export const PathBuilder = { fill: () => { const polys = []; const b = { add_polygon: (p) => { polys.push(p); return b; }, build: () => ({ polys }) }; return b; } };
globalThis.window = { paint_path: (path, color) => chain({ kind: "path", polys: path.polys, color }) };`;
registerHooks({ resolve: (spec, ctx, next) => spec === "gpui-kit"
  ? { url: "data:text/javascript," + encodeURIComponent(GPUI_STUB), shortCircuit: true } : next(spec, ctx) });
const { drawScenePiece, whiteboardCorners, whiteboardHitBox } = await import("../mods/office/scene.js");
const { fitPerspective, OVERVIEW } = await import("../mods/office/camera.js");

const QUOTA = wallBars(DEMO_USAGE);
const WALL = { kind: "wall", axis: "y" };
const plan = fitOffice([3, 2, 4], 1200, 760, { wallH: 120, pad: 16, maxK: 2 });
const slot = wallPlan(plan.W, plan.D).right.board;
// Facing the back wall straight on, close to the board.
const camera = fitPerspective(plan, 1200, 760, { ...OVERVIEW, yaw: 0, pitch: 20, zoom: 2.6 }, [slot + 1, 0, 1.6]);
const scene = (over = {}) => ({ camera, plan, zones: [], cat: null, hour: 10, minute: 15, door: false, seed: 7, calm: false,
  mood: "day", dark: true, quota: QUOTA, ...over });
const paths = (el) => el.kids.filter((p) => p.kind === "path");
const picture = (el) => JSON.stringify(paths(el).map((p) => [p.color, p.polys]));
const colors = (el) => new Set(paths(el).map((p) => p.color));
const span = (poly) => Math.max(...poly.map((p) => p[0])) - Math.min(...poly.map((p) => p[0]));

test("the board draws the quota in place of its decorative bars", () => {
  const withQuota = drawScenePiece(scene(), WALL), decor = drawScenePiece(scene({ quota: null }), WALL);
  assert.notEqual(picture(withQuota), picture(decor));
  for (const c of ["#738e86", "#d2a578", "#7b8fa5"]) {
    assert.ok(colors(decor).has(c), `decor ${c}`);
    assert.ok(!colors(withQuota).has(c), `no decor ${c} with quota`);
  }
});

test("each bar is coloured by its severity, in the colours of the room's light", () => {
  for (const mood of ["day", "dusk", "night"]) {
    const look = BOARD_LOOK[mood], seen = colors(drawScenePiece(scene({ mood }), WALL));
    for (const sev of ["ok", "low", "critical"]) assert.ok(seen.has(look.bar[sev]), `${mood} ${sev}`);
    assert.ok(seen.has(look.face) && seen.has(look.track), `${mood} face and track`);
    for (const other of ["day", "dusk", "night"]) if (other !== mood)
      assert.ok(!seen.has(BOARD_LOOK[other].bar.critical), `${mood} does not use ${other}'s red`);
  }
});

test("a bar is as long as what is left of it, against a full-length track", () => {
  const ps = paths(drawScenePiece(scene(), WALL));
  const tracks = ps.filter((p) => p.color === BOARD_LOOK.day.track).flatMap((p) => p.polys);
  const fills = ps.filter((p) => Object.entries(BOARD_LOOK.day.bar).some(([k, c]) => k !== "unknown" && c === p.color)).flatMap((p) => p.polys);
  assert.equal(tracks.length, 6, "a track per bar: three groups, two bars each");
  assert.equal(fills.length, 6, "every demo bar has some quota left");
  // Screen order follows the drawing order: each fill comes after its track, group by group.
  const expected = QUOTA.flatMap((r) => r.bars.map((b) => b.fill));
  const measured = fills.map((f, i) => span(f) / span(tracks[i]));
  measured.forEach((m, i) => assert.ok(Math.abs(m - expected[i]) < 0.04, `bar ${i}: ${m.toFixed(3)} vs ${expected[i]}`));
});

test("nothing on the board moves: under reduced motion and over time it draws the same", () => {
  const still = picture(drawScenePiece(scene({ calm: true }), WALL));
  assert.equal(picture(drawScenePiece(scene({ calm: false }), WALL)), still);
  assert.equal(picture(drawScenePiece(scene({ calm: true, minute: 16, hour: 11 }), WALL)), still);
});

test("the kept wall is drawn again when the quota changes", () => {
  const before = picture(drawScenePiece(scene(), WALL));
  const lower = wallBars({ groups: DEMO_USAGE.groups.map((g) => ({ ...g, weekly: { ...g.weekly, remainingPct: 5 } })) });
  assert.notEqual(picture(drawScenePiece(scene({ quota: lower }), WALL)), before);
});

test("every group gets its bars, however many there are", () => {
  const five = wallBars({ groups: Array.from({ length: 5 }, (_, i) => ({ id: `g${i}`, label: `G${i}`,
    weekly: { remainingPct: 50 }, fiveHour: { remainingPct: 50 } })) });
  const tracks = paths(drawScenePiece(scene({ quota: five }), WALL)).filter((p) => p.color === BOARD_LOOK.day.track).flatMap((p) => p.polys);
  assert.equal(tracks.length, 10);
});

test("critical is not the needs-you red-orange: that colour stays the one alarm", () => {
  for (const look of Object.values(BOARD_LOOK)) for (const c of Object.values(look.bar)) assert.notEqual(c.toLowerCase(), "#c2341e");
});

test("the Whiteboard's click target covers it as the camera sees it (#30)", () => {
  const corners = whiteboardCorners(plan);
  assert.equal(corners.length, 4);
  for (const c of corners) assert.equal(c[1], 0, "on the back wall");
  const box = whiteboardHitBox(camera, plan);
  // Every point of the drawn board (the quota bars among them) falls inside the box.
  const polys = paths(drawScenePiece(scene(), WALL)).filter((p) => p.color === BOARD_LOOK.day.track).flatMap((p) => p.polys);
  assert.ok(polys.length);
  for (const poly of polys) for (const [x, y] of poly)
    assert.ok(x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height, `${x},${y} in ${JSON.stringify(box)}`);
  assert.ok(box.width < 1200 && box.height < 760, "smaller than the room");
  assert.equal(whiteboardHitBox(camera, { ...plan, W: 1, D: 1 }), null, "no board on a wall too short for one");
});
