// main.js's Office.sceneParts, the pieces the 3D room is painted from, run outside Herdr: gpui-kit,
// gpui-base and herdr are stood in for by modules whose every export is an inert function.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readdirSync, readFileSync } from "node:fs";

// Each stub exports every name the mod's files import from it.
const ROOT = new URL("../mods/office/", import.meta.url), STUBS = { "gpui-kit": new Set(), "gpui-base": new Set(), herdr: new Set() };
for (const dir of ["", "art/"]) for (const f of readdirSync(new URL(dir, ROOT))) {
  if (!f.endsWith(".js")) continue;
  for (const [, names, spec] of readFileSync(new URL(dir + f, ROOT), "utf8").matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g))
    if (STUBS[spec]) for (const n of names.split(",")) if (n.trim()) STUBS[spec].add(n.trim().split(/\s+as\s+/)[0]);
}
const inert = `const inert = new Proxy(function () {}, { get: (t, k) => k === "prototype" ? {} : inert, apply: () => inert, construct: () => ({}) });`;
const stub = (names) => inert + [...names].map((n) => n === "View" ? "export class View {}" : `export const ${n} = inert;`).join("\n");
registerHooks({ resolve: (spec, ctx, next) => STUBS[spec]
  ? { url: "data:text/javascript," + encodeURIComponent(stub(STUBS[spec])), shortCircuit: true } : next(spec, ctx) });

const { default: Office } = await import("../mods/office/main.js");
const { officePlan, seatOf } = await import("../mods/office/iso.js");
const { fitPerspective, OVERVIEW } = await import("../mods/office/camera.js");
const { sceneFurniture } = await import("../mods/office/scene.js");

test("sceneParts: every piece of furniture, every desk, walker and the cat goes to viewOrder with a footprint", () => {
  for (const plan of [officePlan([2], 1), officePlan([4, 3], 3)]) {
    const room = { look: { mood: "day", dark: true }, zones: [], door: 0, seed: 1, calm: false, trips: {}, snap: () => ({ quota: null }) };
    const desks = plan.desks.map((d) => ({ ...d, a: null }));
    const walker = { a: { address: "w1", status: "idle" }, ...seatOf(plan.desks[0]), facing: "front", step: 0, phase: "out" };
    const cat = { x: 1, y: plan.hLanes.at(-1), facing: "front", step: 0, moving: false };
    const camera = fitPerspective(plan, 1200, 760, OVERVIEW);
    const parts = Office.prototype.sceneParts.call(room, camera, plan, desks, [walker], cat, new Date(2026, 11, 4, 10), 0);
    const furniture = parts.filter((p) => p.part.kind === "furniture");
    assert.deepEqual(furniture.map((p) => p.part.name).sort(), sceneFurniture(plan).map((f) => f.name).sort());
    // The building round the office comes first and last, outside viewOrder (scene.js worldPiece).
    assert.deepEqual([parts[0].id, parts.at(-1).id], ["world-back", "world-front"]);
    for (const p of parts) {
      if (["floor", "wall", "world"].includes(p.part.kind)) continue;
      assert.ok(p.x0 < p.x1 && p.y0 < p.y1, `${p.id} has a footprint: ${JSON.stringify([p.x0, p.y0, p.x1, p.y1])}`);
    }
  }
});

// GPUI's child() throws on null, so the 3D floor takes the quota caption as a list: empty when there
// is nothing to caption (no usage source outside demo mode, or the Whiteboard out of sight).
test("quotaCaption: an empty list, never null, when there is nothing to caption", () => {
  const plan = officePlan([2], 1), camera = fitPerspective(plan, 1200, 760, OVERVIEW);
  const room = { plan, size: { width: 1200, height: 760 }, snap: () => ({ quota: null, quotaNote: null }) };
  const out = Office.prototype.quotaCaption.call(room, camera, () => ({ x: 600, y: 300 }), () => true);
  assert.deepEqual(out, []);
  const hidden = Office.prototype.quotaCaption.call({ ...room, snap: () => ({ quota: [{ text: "Large", bars: [] }], quotaNote: null }) },
    camera, () => ({ x: 600, y: 300 }), () => false);
  assert.deepEqual(hidden, []);
});

// A seat (screen, chair and worker) is its own piece, so a worker typing or asleep redraws only that:
// the desk's key holds still while the pose changes, and from the front the seat is drawn after it.
test("sceneParts: every desk has a seat, drawn after it from the front; a pose changes only the seat's key", () => {
  const plan = officePlan([3], 1), camera = fitPerspective(plan, 1200, 760, OVERVIEW);
  const room = { look: { mood: "day", dark: true }, zones: [], door: 0, seed: 1, calm: false, trips: {}, since: {},
    view: { current: { zoom: 2.6 } }, snap: () => ({ quota: null }) };
  const desks = plan.desks.map((d, i) => ({ ...d, a: i === 0 ? { address: "w1", status: "working" } : null }));
  const cat = { x: 1, y: plan.hLanes.at(-1), facing: "front", step: 0, moving: false };
  const at = (now) => Office.prototype.sceneParts.call(room, camera, plan, desks, [], cat, new Date(2026, 11, 4, 10), now);
  const ids = at(0).map((p) => p.id);
  for (const i of plan.desks.keys()) {
    assert.ok(ids.includes(`seat-${i}`), `seat-${i}`);
    assert.ok(ids.indexOf(`desk-${i}`) < ids.indexOf(`seat-${i}`), `desk-${i} before seat-${i}`);
  }
  const keys = (parts, id) => parts.find((p) => p.id === id).key;
  const frames = [0, 200, 400, 600, 800, 1000].map(at);
  assert.equal(new Set(frames.map((f) => keys(f, "desk-0"))).size, 1, "the desk holds still");
  assert.ok(new Set(frames.map((f) => keys(f, "seat-0"))).size > 1, "the typist's seat moves");
  // At the overview nobody moves, so nothing asks for pose frames.
  room.view.current.zoom = 1;
  assert.equal(new Set([0, 200, 400, 600, 800, 1000].map((now) => keys(at(now), "seat-0"))).size, 1, "held still at the overview");
  assert.equal(room.posesMoving, false);
});
