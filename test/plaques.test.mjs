import { test } from "node:test";
import assert from "node:assert/strict";
import { placePlaques, plaqueWidth, plaqueItem, newSpaceItem, PLAQUE_H } from "../mods/office/plaques.js";
import { fitOffice, toScreen, newSpaceSpot } from "../mods/office/iso.js";
import { OVERVIEW, fitPerspective, project } from "../mods/office/camera.js";
import { WALL_H } from "../mods/office/art/sprites.js";
import { DEMO_OFFICE, DEMO_SPACES, DEMO_PANES, DEMO_REPO_OF, DEMO, DEMO_PLACES } from "../mods/office/demo.js";
import { officeSpaces, spaceZones } from "../mods/office/rules.js";

test("placePlaques leaves plaques with room where they were asked to be", () => {
  const out = placePlaques([{ cx: 100, y: 50, w: 80, h: 24 }, { cx: 300, y: 60, w: 80, h: 24 }]);
  assert.deepEqual(out, [{ y: 50, dx: 0, compact: false }, { y: 60, dx: 0, compact: false }]);
});

test("placePlaques moves a plaque that would run into its neighbour down, just clear of it", () => {
  const out = placePlaques([{ cx: 100, y: 50, w: 120, h: 24 }, { cx: 160, y: 60, w: 120, h: 24 }], { gap: 4 });
  assert.deepEqual(out, [{ y: 50, dx: 0, compact: false }, { y: 78, dx: 0, compact: false }]);
});

test("placePlaques would rather move a plaque down, off the floor, than a little less far up onto it", () => {
  const out = placePlaques([{ cx: 100, y: 105, w: 80, h: 20 }, { cx: 100, y: 100, w: 80, h: 20 }], { gap: 0 });
  assert.deepEqual(out, [{ y: 105, dx: 0, compact: false }, { y: 125, dx: 0, compact: false }]);
});

test("placePlaques keeps rows inside the window, pulling a spot past the bottom up to it", () => {
  const out = placePlaques([{ cx: 100, y: 500, w: 80, h: 24 }, { cx: 120, y: 500, w: 80, h: 24 }], { gap: 4, bottom: 400 });
  assert.deepEqual(out, [{ y: 376, dx: 0, compact: false }, { y: 348, dx: 0, compact: false }]);
});

test("placePlaques shows the compact form when no row has room for the full one", () => {
  const out = placePlaques([
    { cx: 100, y: 0, w: 200, h: 20 },
    { cx: 260, y: 0, w: 200, h: 20, compact: { y: 0, w: 40 } },
  ], { gap: 0, bottom: 20 });
  assert.deepEqual(out, [{ y: 0, dx: 0, compact: false }, { y: 0, dx: 0, compact: true }]);
});

test("placePlaques leaves a plaque out rather than overlap", () => {
  const out = placePlaques([{ cx: 100, y: 0, w: 200, h: 20 }, { cx: 110, y: 0, w: 200, h: 20, compact: { y: 0, w: 40 } }], { bottom: 20, left: 0, right: 200 });
  assert.deepEqual(out, [{ y: 0, dx: 0, compact: false }, null]);
});

test("placePlaques sets a compact plaque beside another when no row is clear", () => {
  const out = placePlaques([{ cx: 100, y: 0, w: 40, h: 20 }, { cx: 100, y: 0, w: 200, h: 20, compact: { y: 0, w: 40 } }], { gap: 0, bottom: 20 });
  assert.deepEqual(out, [{ y: 0, dx: 0, compact: false }, { y: 0, dx: 40, compact: true }]);
});

test("plaqueWidth: a longer name, a needs-you badge or the ⋯ button widen the plaque; compact is narrower", () => {
  const base = plaqueWidth({ name: "Fen", count: 1 });
  assert.ok(plaqueWidth({ name: "Lighthouse Row", count: 1 }).w > base.w);
  assert.ok(plaqueWidth({ name: "Fen", need: 1, count: 1 }).w > base.w);
  assert.ok(plaqueWidth({ name: "Fen", count: 1, menu: true }).w > base.w);
  assert.ok(plaqueWidth({ name: "Quill", need: 1 }).compact < plaqueWidth({ name: "Quill", need: 1 }).w);
});

// The room as main.js fits it (floorPlan), which both views draw.
const roomAt = (counts, w, h) => fitOffice(counts, w, h, { wallH: WALL_H, pad: 16, maxK: 2 });

// The office's window sizes, as the room and camera tests use them.
const SIZES = [[1200, 800], [700, 900], [1700, 500], [520, 680], [1340, 750], [960, 360]];
const NAMES = ["Harbor", "Quill", "Fen", "Lighthouse Row", "Copper Kettle", "Atlas", "Meadow site", "Night Shift", "Wren", "Storefront Web", "Docs", "Infrastructure"];
const sizeOf = (i) => plaqueWidth({ name: NAMES[i], need: i % 2 ? 1 : 0, work: i % 3 ? 0 : 1, count: 1, menu: true });

function assertApart(boxes, where) {
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
    assert.ok(apart, `${where}: plaques ${i} and ${j} overlap ${JSON.stringify([a, b])}`);
  }
}

function placed(items, w, h) {
  const out = placePlaques(items, { bottom: h - 18, left: 0, right: w });
  return out.map((p, i) => {
    if (!p) return null;
    const cx = items[i].cx + p.dx, half = (p.compact ? items[i].compact.w : items[i].w) / 2;
    return { left: cx - half, right: cx + half, top: p.y, bottom: p.y + PLAQUE_H, compact: p.compact };
  });
}

test("zone plaques never overlap in the classic view, 1 to 12 zones of one agent, at every window size, with the + Space plaque", () => {
  for (const [w, h] of SIZES) for (let n = 1; n <= 12; n++) {
    const g = roomAt(Array(n).fill(1), w, h);
    const items = g.zones.map((z, i) => plaqueItem(...toScreen(g, z.x + z.w / 2, g.D), sizeOf(i), false));
    items.push(newSpaceItem(...toScreen(g, newSpaceSpot(g), g.D), false));
    const boxes = placed(items, w, h);
    assert.ok(boxes.every(Boolean), `classic ${w}×${h}, ${n} zones: every plaque shows`);
    assertApart(boxes, `classic ${w}×${h}, ${n} zones`);
  }
});

test("zone plaques never overlap in the 3D overview, 1 to 12 zones of one agent, at every window size, with the + Space plaque", () => {
  for (const [w, h] of SIZES) for (let n = 1; n <= 12; n++) for (const yaw of [0, 40, 90, 320]) {
    const plan = roomAt(Array(n).fill(1), w, h), camera = fitPerspective(plan, w, h, { ...OVERVIEW, yaw });
    const items = plan.zones.map((z, i) => {
      const p = project(camera, z.x + z.w / 2, camera.view[1] < -0.15 ? z.y - 0.25 : z.y + z.d + 0.48, 0.02);
      return plaqueItem(p.x, p.y, sizeOf(i), true);
    });
    const last = plan.zones.at(-1), add = project(camera, newSpaceSpot(plan), camera.view[1] < -0.15 ? last.y - 0.25 : last.y + last.d + 0.48, 0.02);
    items.push(newSpaceItem(add.x, add.y, true));
    const boxes = placed(items, w, h);
    assert.ok(boxes.every(Boolean), `3D ${w}×${h} yaw ${yaw}, ${n} zones: every plaque shows`);
    assertApart(boxes, `3D ${w}×${h} yaw ${yaw}, ${n} zones`);
  }
});


// Demo mode (props.demo): its ten zones as the office builds them, with their real head, working
// and needs-you counts. No ⋯ menus in the demo.
test("zone plaques never overlap with demo mode's zones, in both views, at every window size", () => {
  const office = { ...DEMO_OFFICE, spaces: officeSpaces({ spaces: DEMO_SPACES, panes: DEMO_PANES, repoOf: DEMO_REPO_OF }) };
  const zones = spaceZones({ office, places: DEMO_PLACES }), status = new Map(DEMO.map((a) => [a.address, a.status]));
  assert.equal(zones.length, 10);
  const counts = zones.map((z) => z.addresses.length);
  const size = (i) => {
    const s = zones[i].addresses.map((a) => status.get(a));
    return plaqueWidth({ name: zones[i].name, need: s.filter((x) => x === "blocked").length, work: s.filter((x) => x === "working").length, count: s.length });
  };
  for (const [w, h] of SIZES) {
    const g = roomAt(counts, w, h);
    const classic = placed(g.zones.map((z, i) => plaqueItem(...toScreen(g, z.x + z.w / 2, g.D), size(i), false)), w, h);
    assert.ok(classic.every(Boolean), `classic ${w}×${h}: every plaque shows`);
    assertApart(classic, `classic ${w}×${h}`);
    for (const yaw of [0, 40, 90, 320]) {
      const plan = g, camera = fitPerspective(plan, w, h, { ...OVERVIEW, yaw });
      const persp = placed(plan.zones.map((z, i) => {
        const p = project(camera, z.x + z.w / 2, camera.view[1] < -0.15 ? z.y - 0.25 : z.y + z.d + 0.48, 0.02);
        return plaqueItem(p.x, p.y, size(i), true);
      }), w, h);
      assert.ok(persp.every(Boolean), `3D ${w}×${h} yaw ${yaw}: every plaque shows`);
      assertApart(persp, `3D ${w}×${h} yaw ${yaw}`);
    }
  }
});
