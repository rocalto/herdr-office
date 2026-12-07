// Builds the office's isometric sprites: every SVG in art/ and the anchor table art/sprites.js.
// Run with `node mods/office/art/build.mjs` from the repository root after changing a drawing;
// the outputs are committed.
//
// World: x and y count floor cells, z counts pixels up. A cell is a 2:1 diamond 64 px wide.
// P(x, y, z) is where a world point lands on screen, relative to the anchor cell's top corner.
// Light comes from the upper left: tops are lightest, faces towards +y (lower left) mid, faces
// towards +x (lower right) darkest. Every sprite records the box it covers, so the room can
// place it by its anchor alone.

import { writeFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { shadeSvg, isMaskSprite, ROOM_LIGHT } from "../roomlight.js";

const OUT = dirname(fileURLToPath(import.meta.url));
const TW = 32, TH = 16;
const P = (x, y, z = 0) => [(x - y) * TW, (x + y) * TH - z];

// ---- colour ---------------------------------------------------------------------------------
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const toHex = (a) => "#" + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => toHex(hex(a).map((v, i) => v + (hex(b)[i] - v) * t));
const dark = (c, t) => mix(c, "#1a1410", t);
const light = (c, t) => mix(c, "#fffaf0", t);

// ---- strokes --------------------------------------------------------------------------------
// Every open stroke ends and turns round, so ticks, limbs and rules all meet the same way.
const ROUND = (extra = "") => extra +
  (extra.includes("stroke-linecap") ? "" : ' stroke-linecap="round"') + (extra.includes("stroke-linejoin") ? "" : ' stroke-linejoin="round"');

// An outline on a filled shape sits wholly outside the fill: painted first at twice the width, so
// the fill covers its inner half and `w` is what shows. Round joins keep the badge's tail from spiking.
const OUTLINE = (color, w) => ` stroke="${color}" stroke-width="${w * 2}" stroke-linejoin="round" paint-order="stroke"`;

// ---- a sprite: SVG elements plus the points they cover ----------------------------------------
class Sprite {
  constructor(name, opts = {}) { this.name = name; this.els = []; this.pts = []; this.pad = opts.pad ?? 2; this.defs = []; }
  cover(...pts) { this.pts.push(...pts); return this; }
  raw(s, pts = []) { this.els.push(s); this.cover(...pts); return this; }
  poly(pts, fill, extra = "") {
    return this.raw(`<polygon points="${pts.map((p) => p.map((v) => +v.toFixed(2)).join(",")).join(" ")}" fill="${fill}"${extra}/>`, pts);
  }
  // A path in screen space: `d` plus the points that bound it (corners and control points).
  // An open path (fill "none") is a stroke, and gets the round ends and turns every stroke has.
  path(d, fill, pts, extra = "") { return this.raw(`<path d="${d}" fill="${fill}"${fill === "none" ? ROUND(extra) : extra}/>`, pts); }
  ell(cx, cy, rx, ry, fill, extra = "") {
    return this.raw(`<ellipse cx="${+cx.toFixed(2)}" cy="${+cy.toFixed(2)}" rx="${rx}" ry="${ry}" fill="${fill}"${extra}/>`, [[cx - rx, cy - ry], [cx + rx, cy + ry]]);
  }
  line(a, b, stroke, w = 1, extra = "") {
    return this.raw(`<line x1="${+a[0].toFixed(2)}" y1="${+a[1].toFixed(2)}" x2="${+b[0].toFixed(2)}" y2="${+b[1].toFixed(2)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${extra}/>`, [a, b]);
  }
  // A thick rounded stroke between screen points (limbs).
  limb(pts, color, w, op = 1) {
    const d = pts.map((p, i) => `${i ? "L" : "M"}${+p[0].toFixed(2)} ${+p[1].toFixed(2)}`).join(" ");
    return this.raw(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${op < 1 ? ` opacity="${op}"` : ""}/>`,
      pts.flatMap((p) => [[p[0] - w / 2, p[1] - w / 2], [p[0] + w / 2, p[1] + w / 2]]));
  }
  // A box in world space: three visible faces.
  box(x, y, z, dx, dy, dz, c, { top, left, right, edge } = {}) {
    const T = top ?? light(c, 0.12), L = left ?? c, R = right ?? dark(c, 0.22);
    this.poly([P(x, y + dy, z), P(x + dx, y + dy, z), P(x + dx, y + dy, z + dz), P(x, y + dy, z + dz)], L);
    this.poly([P(x + dx, y, z), P(x + dx, y + dy, z), P(x + dx, y + dy, z + dz), P(x + dx, y, z + dz)], R);
    this.poly([P(x, y, z + dz), P(x + dx, y, z + dz), P(x + dx, y + dy, z + dz), P(x, y + dy, z + dz)], T);
    if (edge) this.raw(`<polyline points="${[P(x, y + dy, z + dz), P(x + dx, y + dy, z + dz), P(x + dx, y, z + dz)].map((p) => p.join(",")).join(" ")}" fill="none" stroke="${edge}" stroke-width="0.8"${ROUND()}/>`);
    return this;
  }
  // A soft contact shadow on the floor under a footprint.
  shadow(x, y, dx, dy, a = 0.22, z = 0) {
    const [cx, cy] = P(x + dx / 2, y + dy / 2, z);
    const rx = (dx + dy) * TW * 0.5 + 3, ry = (dx + dy) * TH * 0.5 + 2;
    return this.ell(cx, cy, rx, ry, "#2a1a0c", ` opacity="${a}" filter="url(#soft)"`);
  }
  svg() {
    const xs = this.pts.map((p) => p[0]), ys = this.pts.map((p) => p[1]);
    const x0 = Math.floor(Math.min(...xs) - this.pad), y0 = Math.floor(Math.min(...ys) - this.pad);
    const w = Math.ceil(Math.max(...xs) + this.pad) - x0, h = Math.ceil(Math.max(...ys) + this.pad) - y0;
    this.box_ = { x: x0, y: y0, w, h };
    const defs = `<defs><filter id="soft" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="2.2"/></filter>${this.defs.join("")}</defs>`;
    // Paths are written from template strings, so their arithmetic can leave float noise
    // (7.720000000000001): round every number to the hundredth the polygons already use.
    const body = this.els.join("").replace(/-?\d+\.\d{3,}/g, (m) => String(+(+m).toFixed(2)));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}">${defs}${body}</svg>\n`;
  }
}

// Each full-colour sprite also gets a dusk and a night copy (art/dusk, art/night): the same drawing
// with every colour lit by roomlight.js shadeRoom, the mixOklab shading the 3D view uses. Masks get none:
// the room lights the colour it fills them with.
const MOODS = Object.keys(ROOM_LIGHT);
for (const mood of MOODS) mkdirSync(join(OUT, mood), { recursive: true });
const SPRITES = {};
function save(sp) {
  const s = sp.svg();
  writeFileSync(join(OUT, `${sp.name}.svg`), s);
  if (!isMaskSprite(sp.name)) for (const mood of MOODS) writeFileSync(join(OUT, mood, `${sp.name}.svg`), shadeSvg(s, mood));
  SPRITES[sp.name] = sp.box_;
}

// A mirrored copy (a walker facing the other way): flips x about the anchor.
function mirror(sp, name) {
  const m = new Sprite(name, { pad: sp.pad });
  m.defs = sp.defs;
  m.els = [`<g transform="scale(-1,1)">${sp.els.join("")}</g>`];
  m.pts = sp.pts.map(([x, y]) => [-x, y]);
  return m;
}

// =====================================================================================================
// Floor
// =====================================================================================================

function rnd(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

// Oak boards along x, four to a cell, with staggered end joints. Four variants break the repeat.
const OAK = ["#c99a64", "#c4935c", "#cfa26c", "#c08d57"];
for (let v = 0; v < 4; v++) {
  const s = new Sprite(`floor-${v}`, { pad: 0 }), R = rnd(17 + v * 31);
  for (let b = 0; b < 4; b++) {
    const y0 = b / 4, y1 = (b + 1) / 4, cut = 0.15 + R() * 0.7, c1 = OAK[Math.floor(R() * 4)], c2 = OAK[Math.floor(R() * 4)];
    s.poly([P(0, y0), P(cut, y0), P(cut, y1), P(0, y1)], c1);
    s.poly([P(cut, y0), P(1, y0), P(1, y1), P(cut, y1)], c2);
    s.line(P(cut, y0 + 0.01), P(cut, y1 - 0.01), "#9a6c3c", 0.6, ' opacity="0.55"');
    if (b < 3) s.line(P(0, y1), P(1, y1), "#9a6c3c", 0.6, ' opacity="0.45"');
    // a little grain
    for (let g = 0; g < 2; g++) { const gx = R(), gy = y0 + 0.06 + R() * 0.13; s.line(P(gx, gy), P(Math.min(1, gx + 0.2 + R() * 0.2), gy), "#a87644", 0.5, ' opacity="0.35"'); }
  }
  s.cover(P(0, 0), P(1, 0), P(1, 1), P(0, 1));
  save(s);
}

// Carpet: a tintable mask (svg(), the zone's colour) plus a weave overlay and edge bands (image()).
{
  const m = new Sprite("carpet-mask", { pad: 0 });
  m.poly([P(-0.02, -0.02), P(1.02, -0.02), P(1.02, 1.02), P(-0.02, 1.02)], "#000");
  save(m);
  const t = new Sprite("carpet-weave", { pad: 0 }), R = rnd(99);
  for (let i = 0; i < 26; i++) {
    const x = 0.06 + R() * 0.88, y = 0.06 + R() * 0.88, [sx, sy] = P(x, y);
    t.ell(sx, sy, 1.1, 0.6, R() < 0.5 ? "#000" : "#fff", ` opacity="${R() < 0.5 ? 0.06 : 0.08}"`);
  }
  t.cover(P(0, 0), P(1, 0), P(1, 1), P(0, 1));
  save(t);
  // Edge bands: a darker binding along the side of a cell that is the zone's edge.
  const band = 0.1;
  const edges = {
    n: [P(0, 0), P(1, 0), P(1, band), P(0, band)],
    s: [P(0, 1 - band), P(1, 1 - band), P(1, 1), P(0, 1)],
    w: [P(0, 0), P(band, 0), P(band, 1), P(0, 1)],
    e: [P(1 - band, 0), P(1, 0), P(1, 1), P(1 - band, 1)],
  };
  for (const [k, pts] of Object.entries(edges)) {
    const e = new Sprite(`carpet-edge-${k}`, { pad: 0 });
    e.poly(pts, "#1a1410", ' opacity="0.28"');
    e.cover(P(0, 0), P(1, 0), P(1, 1), P(0, 1));
    save(e);
  }
}

// =====================================================================================================
// Walls: the back-right wall runs along x at y = 0 (its face looks towards +y), the back-left wall
// along y at x = 0 (its face looks towards +x). One segment per cell, drawn to height H.
// =====================================================================================================

const H = 104, THICK = 0.16;
const PLASTER_R = "#efe6d6", PLASTER_L = "#ddd1bd", CAP = "#f8f3ea", SKIRT = "#8c6a48";

function wallR(name, fn) { // along x, cell 0..1
  const s = new Sprite(name, { pad: 0 });
  s.poly([P(-0.02, 0, 0), P(1.02, 0, 0), P(1.02, 0, H), P(-0.02, 0, H)], PLASTER_R);
  // a whisper of light falling down the wall
  s.defs.push(`<linearGradient id="wr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.18"/><stop offset="1" stop-color="#000" stop-opacity="0.06"/></linearGradient>`);
  s.poly([P(-0.02, 0, 0), P(1.02, 0, 0), P(1.02, 0, H), P(-0.02, 0, H)], "url(#wr)");
  s.poly([P(0, 0, 0), P(1, 0, 0), P(1, 0, 7), P(0, 0, 7)], SKIRT);
  s.poly([P(0, 0, 7), P(1, 0, 7), P(1, 0, 8), P(0, 0, 8)], dark(SKIRT, 0.25));
  fn?.(s);
  s.poly([P(0, -THICK, H), P(1, -THICK, H), P(1, 0, H), P(0, 0, H)], CAP);
  s.line(P(0, 0, H), P(1, 0, H), "#b9ab94", 0.8);
  save(s);
}
function wallL(name, fn) { // along y, cell 0..1
  const s = new Sprite(name, { pad: 0 });
  s.poly([P(0, -0.02, 0), P(0, 1.02, 0), P(0, 1.02, H), P(0, -0.02, H)], PLASTER_L);
  s.defs.push(`<linearGradient id="wl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.12"/><stop offset="1" stop-color="#000" stop-opacity="0.08"/></linearGradient>`);
  s.poly([P(0, -0.02, 0), P(0, 1.02, 0), P(0, 1.02, H), P(0, -0.02, H)], "url(#wl)");
  s.poly([P(0, 0, 0), P(0, 1, 0), P(0, 1, 7), P(0, 0, 7)], dark(SKIRT, 0.12));
  s.poly([P(0, 0, 7), P(0, 1, 7), P(0, 1, 8), P(0, 0, 8)], dark(SKIRT, 0.35));
  fn?.(s);
  s.poly([P(-THICK, 0, H), P(0, 0, H), P(0, 1, H), P(-THICK, 1, H)], CAP);
  s.line(P(0, 0, H), P(0, 1, H), "#b9ab94", 0.8);
  save(s);
}
wallR("wall-r");
wallL("wall-l");
// The corner post where the two walls meet.
{
  const s = new Sprite("wall-corner", { pad: 0 });
  s.poly([P(-THICK, -THICK, H), P(0, -THICK, H), P(0, 0, H), P(-THICK, 0, H)], CAP);
  s.cover(P(-THICK, -THICK, H), P(0, 0, 0));
  save(s);
}

// Windows on the right wall: day, dusk and night skies.
const SKIES = {
  day: ["#9fd3f0", "#d9eef8", "#ffffff"],
  dusk: ["#f3a46b", "#f7cf8e", "#ffe6b8"],
  night: ["#17224a", "#2b3a6e", "#dfe6ff"],
};
for (const [k, [top, bot, sparkle]] of Object.entries(SKIES)) {
  wallR(`wall-r-window-${k}`, (s) => {
    const a = 0.14, b = 0.86, z0 = 34, z1 = 90;
    s.defs.push(`<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bot}"/></linearGradient>`);
    s.poly([P(a - 0.04, 0, z0 - 5), P(b + 0.04, 0, z0 - 5), P(b + 0.04, 0, z0 - 2), P(a - 0.04, 0, z0 - 2)], "#f7f4ee"); // sill
    s.poly([P(a - 0.04, 0, z0 - 2), P(b + 0.04, 0, z0 - 2), P(b + 0.04, 0, z1 + 3), P(a - 0.04, 0, z1 + 3)], "#fbfaf7"); // frame
    s.poly([P(a, 0, z0), P(b, 0, z0), P(b, 0, z1), P(a, 0, z1)], "url(#sky)");
    if (k === "day") {
      const [cx, cy] = P(0.36, 0, 76); s.ell(cx, cy, 7, 3, "#fff", ' opacity="0.9"'); s.ell(cx + 5, cy - 2, 5, 3, "#fff", ' opacity="0.9"');
    } else if (k === "dusk") {
      const [sx, sy] = P(0.62, 0, 50); s.ell(sx, sy, 6, 6, "#ffd36a");
    } else {
      const [mx, my] = P(0.7, 0, 80); s.ell(mx, my, 4, 4, "#f4f0d0");
      for (const [x, z] of [[0.25, 84], [0.4, 70], [0.55, 86], [0.3, 56], [0.8, 62]]) { const [px, py] = P(x, 0, z); s.ell(px, py, 0.8, 0.8, sparkle); }
    }
    s.poly([P(0.495, 0, z0), P(0.505, 0, z0), P(0.505, 0, z1), P(0.495, 0, z1)], "#fbfaf7"); // mullion
    s.poly([P(a, 0, 61), P(b, 0, 61), P(b, 0, 63), P(a, 0, 63)], "#fbfaf7");
    // a glint
    s.poly([P(a + 0.06, 0, z1 - 4), P(a + 0.14, 0, z1 - 4), P(a + 0.04, 0, z0 + 6), P(a - 0.0, 0, z0 + 6)], "#ffffff", ' opacity="0.18"');
  });
}
// A framed print on the right wall.
wallR("wall-r-art", (s) => {
  const a = 0.2, b = 0.8, z0 = 46, z1 = 86;
  s.poly([P(a, 0, z0), P(b, 0, z0), P(b, 0, z1), P(a, 0, z1)], "#2d2a26");
  s.poly([P(a + 0.03, 0, z0 + 2), P(b - 0.03, 0, z0 + 2), P(b - 0.03, 0, z1 - 2), P(a + 0.03, 0, z1 - 2)], "#f6f1e7");
  s.poly([P(a + 0.1, 0, z0 + 8), P(0.5, 0, z0 + 8), P(0.5, 0, z1 - 8), P(a + 0.1, 0, z1 - 8)], "#d9774f");
  s.poly([P(0.5, 0, z0 + 8), P(b - 0.1, 0, z0 + 8), P(b - 0.1, 0, z0 + 22), P(0.5, 0, z0 + 22)], "#2f5e8a");
  s.poly([P(0.5, 0, z0 + 22), P(b - 0.1, 0, z0 + 22), P(b - 0.1, 0, z1 - 8), P(0.5, 0, z1 - 8)], "#e7c25a");
});
// The whiteboard on the right wall, two cells wide: drawn as the left and right halves.
for (const half of [0, 1]) {
  wallR(`wall-r-board-${half}`, (s) => {
    const a = half ? -0.02 : 0.12, b = half ? 0.88 : 1.02, z0 = 36, z1 = 92;
    s.poly([P(a, 0, z0), P(b, 0, z0), P(b, 0, z1), P(a, 0, z1)], "#a9adb3");
    s.poly([P(a + (half ? 0 : 0.03), 0, z0 + 2), P(b - (half ? 0.03 : 0), 0, z0 + 2), P(b - (half ? 0.03 : 0), 0, z1 - 2), P(a + (half ? 0 : 0.03), 0, z1 - 2)], "#fbfcfd");
    s.poly([P(a, 0, z0 - 4), P(b, 0, z0 - 4), P(b, 0, z0), P(a, 0, z0)], "#c6cace"); // tray
    const ink = ["#2b5fb4", "#2a2a2a", "#c8432f"];
    const R = rnd(5 + half);
    for (let i = 0; i < 5; i++) {
      const z = z1 - 10 - i * 9, x0 = a + 0.08, x1 = Math.min(b - 0.08, x0 + 0.2 + R() * 0.5);
      s.line(P(x0, 0, z), P(x1, 0, z), ink[i % 3], 1.1, ' opacity="0.8"');
    }
    if (half) { const [cx, cy] = P(0.6, 0, 62); s.raw(`<circle cx="${cx}" cy="${cy}" r="7" fill="none" stroke="#c8432f" stroke-width="1.1" opacity="0.8"/>`); }
  });
}

// The door on the left wall: closed and open.
for (const open of [false, true]) {
  wallL(`wall-l-door${open ? "-open" : ""}`, (s) => {
    const a = 0.16, b = 0.84, z1 = 86;
    s.poly([P(0, a - 0.05, 0), P(0, b + 0.05, 0), P(0, b + 0.05, z1 + 4), P(0, a - 0.05, z1 + 4)], "#f4efe6"); // casing
    if (!open) {
      s.poly([P(0, a, 0), P(0, b, 0), P(0, b, z1), P(0, a, z1)], "#9a6a42");
      s.poly([P(0, a + 0.08, 46), P(0, b - 0.08, 46), P(0, b - 0.08, z1 - 8), P(0, a + 0.08, z1 - 8)], "#a8774c");
      s.poly([P(0, a + 0.08, 8), P(0, b - 0.08, 8), P(0, b - 0.08, 38), P(0, a + 0.08, 38)], "#a8774c");
      const [hx, hy] = P(0, b - 0.1, 42); s.ell(hx, hy, 1.8, 1.8, "#d9c27a");
    } else {
      s.poly([P(0, a, 0), P(0, b, 0), P(0, b, z1), P(0, a, z1)], "#3a2c22");
      s.poly([P(0, a, 0), P(0.5, a, 0), P(0.5, a, z1), P(0, a, z1)], "#a8774c"); // the door swung in
      s.poly([P(0, a, 0), P(0.5, a, 0), P(0.5, a, 1), P(0, a, 1)], "#7a5434");
    }
  });
}
// A clock on the left wall (the hands are drawn by the room).
wallL("wall-l-clock", (s) => {
  const [cx, cy] = P(0, 0.5, 72);
  s.ell(cx, cy, 9, 11, "#3a3632");
  s.ell(cx, cy, 7.6, 9.4, "#fbfaf6");
});
// A cork board on the left wall.
wallL("wall-l-cork", (s) => {
  const a = 0.15, b = 0.85, z0 = 44, z1 = 84;
  s.poly([P(0, a, z0), P(0, b, z0), P(0, b, z1), P(0, a, z1)], "#7c5a3a");
  s.poly([P(0, a + 0.03, z0 + 2), P(0, b - 0.03, z0 + 2), P(0, b - 0.03, z1 - 2), P(0, a + 0.03, z1 - 2)], "#c99d6a");
  const notes = [[0.25, 70, "#fff3a8"], [0.45, 74, "#ffffff"], [0.62, 66, "#bfe3ff"], [0.32, 56, "#ffd0c4"], [0.58, 52, "#ffffff"]];
  for (const [y, z, c] of notes) s.poly([P(0, y, z), P(0, y + 0.13, z), P(0, y + 0.13, z - 10), P(0, y, z - 10)], c);
});

// =====================================================================================================
// Workstation: a desk two cells wide (x 0..2) on the anchor row, the chair in the row in front.
// =====================================================================================================

const DESK_TOP = "#f2efe9", DESK_EDGE = "#d8d2c7", FRAME = "#3b3e44";
{
  const s = new Sprite("desk");
  s.shadow(0.1, 0.1, 1.8, 0.75, 0.2);
  const z = 30, x0 = 0.12, x1 = 1.88, y0 = 0.12, y1 = 0.84;
  // legs: a frame at each end
  for (const lx of [x0 + 0.03, x1 - 0.09]) {
    s.box(lx, y0 + 0.05, 0, 0.06, 0.05, z - 2, FRAME);
    s.box(lx, y1 - 0.1, 0, 0.06, 0.05, z - 2, FRAME);
    s.box(lx, y0 + 0.05, 1, 0.06, y1 - y0 - 0.1, 2, FRAME);
  }
  s.box(x0 + 0.06, y0 + 0.3, z - 12, x1 - x0 - 0.12, 0.04, 10, "#cfc8bb"); // modesty panel
  s.box(x0, y0, z - 2, x1 - x0, y1 - y0, 2.5, DESK_TOP, { left: DESK_EDGE, right: dark(DESK_EDGE, 0.15), edge: "#ffffff" });
  save(s);
}
// The monitor stands at the back of the desk, a little left of centre so the worker does not hide it.
const MON = { x: 0.48, y: 0.26, w: 0.82, z: 44, h: 30 };
{
  const s = new Sprite("monitor");
  const { x, y, w, z, h } = MON;
  s.box(x + w / 2 - 0.08, y + 0.04, 32.5, 0.16, 0.12, 1.5, "#2a2c31"); // foot
  s.box(x + w / 2 - 0.03, y + 0.06, 33, 0.06, 0.04, z - 33, "#2f3238"); // neck
  s.box(x, y, z, w, 0.05, h, "#24262b", { left: "#1d1f23", top: "#3a3d44" }); // body; the screen is the +y face
  save(s);
}
// Screen states, drawn on the monitor's front face.
function screen(name, fn) {
  const s = new Sprite(name, { pad: 0 });
  const { x, y, w, z, h } = MON, fy = y + 0.05, m = 0.035;
  const pt = (u, v) => P(x + m + u * (w - 2 * m), fy, z + 2 + v * (h - 4)); // u across, v up (0..1)
  s.cover(pt(0, 0), pt(1, 1));
  fn(s, pt);
  save(s);
}
const quad = (pt, u0, v0, u1, v1) => [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)];
screen("screen-working", (s, pt) => {
  s.poly(quad(pt, 0, 0, 1, 1), "#14202c");
  const lines = [[0.06, 0.4, "#7fd6a0"], [0.12, 0.62, "#8ab8ff"], [0.12, 0.5, "#e6e1d6"], [0.18, 0.72, "#7fd6a0"], [0.06, 0.3, "#f0b86a"], [0.12, 0.55, "#e6e1d6"]];
  lines.forEach(([u0, len, c], i) => { const v = 0.86 - i * 0.14; s.poly(quad(pt, u0, v - 0.05, Math.min(0.94, u0 + len), v), c, ' opacity="0.9"'); });
  s.poly(quad(pt, 0, 0, 1, 1), "#ffffff", ' opacity="0.04"');
});
screen("screen-blocked", (s, pt) => {
  s.poly(quad(pt, 0, 0, 1, 1), "#d8432f");
  s.poly(quad(pt, 0, 0.82, 1, 1), "#b8301f");
  // a white "!" in the middle
  s.poly(quad(pt, 0.47, 0.34, 0.53, 0.74), "#fff7f0");
  s.poly(quad(pt, 0.47, 0.16, 0.53, 0.26), "#fff7f0");
});
screen("screen-done", (s, pt) => {
  s.poly(quad(pt, 0, 0, 1, 1), "#1f5a3d");
  const a = pt(0.34, 0.5), b = pt(0.46, 0.3), c = pt(0.68, 0.74);
  s.raw(`<polyline points="${[a, b, c].map((p) => p.join(",")).join(" ")}" fill="none" stroke="#e8fff0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`, [a, b, c]);
});
screen("screen-idle", (s, pt) => {
  s.poly(quad(pt, 0, 0, 1, 1), "#1b2027");
  s.poly(quad(pt, 0.08, 0.6, 0.3, 0.92), "#ffffff", ' opacity="0.06"');
  // A quiet prompt waiting for input: "›" and a cursor, so idle reads apart from off without colour.
  const p = [pt(0.1, 0.62), pt(0.17, 0.5), pt(0.1, 0.38)];
  s.path(p.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" "), "none", p, ' stroke="#9aa3ae" stroke-width="1.2"');
  s.poly(quad(pt, 0.23, 0.38, 0.3, 0.6), "#9aa3ae");
});
screen("screen-off", (s, pt) => { s.poly(quad(pt, 0, 0, 1, 1), "#101215"); s.poly(quad(pt, 0.06, 0.55, 0.25, 0.94), "#ffffff", ' opacity="0.05"'); });
// The screen's glow on the desk top for a lit monitor.
for (const [k, c] of [["working", "#7fb0ff"], ["blocked", "#ff6a4f"], ["done", "#6fe0a0"]]) {
  const s = new Sprite(`glow-${k}`, { pad: 4 });
  const [gx, gy] = P(MON.x + MON.w / 2, MON.y + 0.45, 30);
  s.ell(gx, gy, 26, 9, c, ' opacity="0.22" filter="url(#soft)"');
  save(s);
}
// Keyboard and mouse.
{
  const s = new Sprite("keyboard");
  s.box(0.62, 0.5, 30.5, 0.62, 0.17, 1.2, "#e3e1dc", { top: "#f6f5f2" });
  for (let r = 0; r < 3; r++) s.line(P(0.66, 0.54 + r * 0.04, 31.8), P(1.2, 0.54 + r * 0.04, 31.8), "#c9c6bf", 0.6);
  s.box(1.34, 0.55, 30.5, 0.08, 0.12, 1.5, "#e3e1dc", { top: "#f6f5f2" });
  save(s);
}
// Desk things, one per desk at most.
{
  let s = new Sprite("desk-mug");
  s.box(1.55, 0.35, 30.5, 0.09, 0.09, 6, "#f4f2ee"); s.ell(...P(1.595, 0.395, 36.6), 2.4, 1.2, "#5b3a22");
  save(s);
  s = new Sprite("desk-plant");
  s.box(1.55, 0.25, 30.5, 0.14, 0.14, 7, "#c86f4b");
  const [px, py] = P(1.62, 0.32, 38);
  for (const [dx, dy, rx, ry, c] of [[-4, -2, 5, 3, "#4f8a4a"], [3, -3, 5, 3, "#3f7a3c"], [0, -7, 4, 4, "#5e9c55"], [-2, -10, 3, 3, "#6fae63"]]) s.ell(px + dx, py + dy, rx, ry, c);
  save(s);
  s = new Sprite("desk-papers");
  s.poly([P(1.45, 0.3, 30.6), P(1.75, 0.3, 30.6), P(1.75, 0.62, 30.6), P(1.45, 0.62, 30.6)], "#fbfbf8");
  s.poly([P(1.5, 0.26, 31.4), P(1.8, 0.26, 31.4), P(1.8, 0.58, 31.4), P(1.5, 0.58, 31.4)], "#ffffff");
  for (let i = 0; i < 4; i++) s.line(P(1.55, 0.32 + i * 0.06, 31.6), P(1.74, 0.32 + i * 0.06, 31.6), "#b9c0c8", 0.6);
  save(s);
  s = new Sprite("desk-lamp");
  s.box(1.62, 0.22, 30.5, 0.14, 0.14, 1.5, "#2f3136");
  s.limb([P(1.69, 0.29, 32), P(1.6, 0.3, 46), P(1.45, 0.34, 50)], "#2f3136", 1.6);
  s.ell(...P(1.43, 0.35, 48), 4.5, 2.6, "#e2b13c");
  save(s);
  s = new Sprite("desk-photo");
  s.box(1.6, 0.3, 30.5, 0.16, 0.03, 10, "#3b2f27", { left: "#8fc1e3" });
  save(s);
}
// The desk's PC tower on the floor at the right end.
{
  const s = new Sprite("tower");
  s.shadow(1.6, 0.25, 0.22, 0.45, 0.2);
  s.box(1.62, 0.22, 0, 0.18, 0.46, 22, "#2c2f35", { left: "#33373e" });
  s.line(P(1.68, 0.68, 18), P(1.76, 0.68, 18), "#5c6068", 0.8);
  save(s);
}
// The office chair, seen from behind (the worker faces the desk): its seat under the worker,
// its back in front of them. Chair centre: x 1.0, y 1.38.
const CH = { x: 1.0, y: 1.16 };
{
  const s = new Sprite("chair-seat");
  s.shadow(CH.x - 0.3, CH.y - 0.25, 0.6, 0.5, 0.25);
  const [bx, by] = P(CH.x, CH.y, 1);
  for (const a of [0, 72, 144, 216, 288]) {
    const r = (a * Math.PI) / 180;
    s.limb([[bx, by], [bx + Math.cos(r) * 11, by + Math.sin(r) * 5.5]], "#2a2c30", 2.2);
    s.ell(bx + Math.cos(r) * 11, by + Math.sin(r) * 5.5 + 1, 1.6, 1.2, "#1c1d20");
  }
  s.box(CH.x - 0.03, CH.y - 0.03, 2, 0.06, 0.06, 18, "#7d8189");
  s.box(CH.x - 0.24, CH.y - 0.24, 20, 0.48, 0.46, 4, "#34373e", { top: "#42464e" });
  save(s);
  const b = new Sprite("chair-back");
  b.box(CH.x - 0.02, CH.y + 0.16, 22, 0.04, 0.04, 12, "#2a2c30");
  b.box(CH.x - 0.2, CH.y + 0.18, 30, 0.4, 0.06, 15, "#2f3238", { left: "#383b42", top: "#4a4e57" });
  b.poly([P(CH.x - 0.16, CH.y + 0.24, 32), P(CH.x + 0.16, CH.y + 0.24, 32), P(CH.x + 0.16, CH.y + 0.24, 43), P(CH.x - 0.16, CH.y + 0.24, 43)], "#454953", ' opacity="0.6"');
  save(b);
  // Turned round (the worker faces you): the back is now behind them.
  const t = new Sprite("chair-turned");
  t.shadow(CH.x - 0.3, CH.y - 0.25, 0.6, 0.5, 0.25);
  for (const a of [0, 72, 144, 216, 288]) {
    const r = (a * Math.PI) / 180, [bx2, by2] = P(CH.x, CH.y, 1);
    t.limb([[bx2, by2], [bx2 + Math.cos(r) * 11, by2 + Math.sin(r) * 5.5]], "#2a2c30", 2.2);
  }
  t.box(CH.x - 0.03, CH.y - 0.03, 2, 0.06, 0.06, 18, "#7d8189");
  t.box(CH.x - 0.24, CH.y - 0.3, 32, 0.48, 0.07, 26, "#2f3238", { left: "#383b42", top: "#4a4e57" });
  t.box(CH.x - 0.24, CH.y - 0.24, 20, 0.48, 0.46, 4, "#34373e", { top: "#42464e" });
  save(t);
}
// An empty desk's chair, pushed in a little and turned.
{
  const s = new Sprite("chair-empty");
  s.shadow(CH.x - 0.3, CH.y - 0.4, 0.6, 0.5, 0.22);
  const [bx, by] = P(CH.x + 0.1, CH.y - 0.15, 1);
  for (const a of [20, 92, 164, 236, 308]) { const r = (a * Math.PI) / 180; s.limb([[bx, by], [bx + Math.cos(r) * 11, by + Math.sin(r) * 5.5]], "#2a2c30", 2.2); }
  s.box(CH.x + 0.07, CH.y - 0.18, 2, 0.06, 0.06, 18, "#7d8189");
  s.box(CH.x - 0.14, CH.y - 0.39, 20, 0.48, 0.46, 4, "#34373e", { top: "#42464e" });
  s.box(CH.x - 0.14, CH.y + 0.03, 22, 0.48, 0.07, 26, "#2f3238", { left: "#383b42", top: "#4a4e57" });
  save(s);
}

// =====================================================================================================
// People. Each pose is a stack of layers so one drawing serves every worker:
//   *-skin, *-shirt, *-legs and *-hair-<style> are masks the room tints (svg() with a text colour);
//   *-ink is full colour on top: shading, faces, shoes, collars.
// Coordinates are screen pixels from the person's anchor: the floor point under them.
// =====================================================================================================

const STYLES = ["short", "long", "bun", "bald", "curly"];
const SHADE = "#1a1008";

// Head geometry for a pose: centre, radius, facing ("back" or "front") and a small turn (-1..1).
function hair(sp, style, h, view) {
  const { x, y, r } = h, t = h.turn ?? 0;
  const K = "#000";
  if (view === "back") {
    if (style === "bald") { sp.path(`M${x - r} ${y + 1} Q${x} ${y + r + 2} ${x + r} ${y + 1} L${x + r} ${y + 3} Q${x} ${y + r + 4} ${x - r} ${y + 3}Z`, K, [[x - r, y], [x + r, y + r + 4]]); return; }
    const bottom = style === "long" ? y + r + 9 : y + r - 1;
    sp.path(`M${x - r - 0.6} ${y + 1} Q${x - r - 1} ${y - r - 1.5} ${x + t} ${y - r - 1.2} Q${x + r + 1} ${y - r - 1} ${x + r + 0.6} ${y + 1} L${x + r + (style === "long" ? 1.5 : 0)} ${bottom} Q${x} ${bottom + 2} ${x - r - (style === "long" ? 1.5 : 0)} ${bottom}Z`, K,
      [[x - r - 2, y - r - 2], [x + r + 2, bottom + 2]]);
    if (style === "bun") sp.ell(x + t, y - r - 2.5, 3.4, 3, K);
    if (style === "curly") for (let i = -2; i <= 2; i++) sp.ell(x + i * 2.6, y - r + Math.abs(i) * 1.3 - 0.5, 2.6, 2.6, K);
  } else {
    if (style === "bald") { sp.path(`M${x - r} ${y} Q${x - r} ${y + 3} ${x - r + 1} ${y + 4} L${x - r - 0.5} ${y + 1}Z M${x + r} ${y} Q${x + r} ${y + 3} ${x + r - 1} ${y + 4} L${x + r + 0.5} ${y + 1}Z`, K, [[x - r - 1, y], [x + r + 1, y + 4]]); return; }
    const fringe = y - r * 0.35;
    sp.path(`M${x - r - 0.8} ${y + 1.5} Q${x - r - 1.2} ${y - r - 1.5} ${x + t} ${y - r - 1.4} Q${x + r + 1.2} ${y - r - 1.5} ${x + r + 0.8} ${y + 1.5} L${x + r - 0.4} ${fringe} Q${x + t} ${fringe - 3} ${x - r + 0.4} ${fringe}Z`, K,
      [[x - r - 2, y - r - 2], [x + r + 2, y + 2]]);
    if (style === "long") { sp.path(`M${x - r - 0.8} ${y} L${x - r - 1.8} ${y + r + 8} L${x - r + 1.8} ${y + r + 7} L${x - r + 0.6} ${y}Z M${x + r + 0.8} ${y} L${x + r + 1.8} ${y + r + 8} L${x + r - 1.8} ${y + r + 7} L${x + r - 0.6} ${y}Z`, K, [[x - r - 2, y], [x + r + 2, y + r + 8]]); }
    if (style === "bun") sp.ell(x + t, y - r - 2.5, 3.4, 3, K);
    if (style === "curly") for (let i = -2; i <= 2; i++) sp.ell(x + i * 2.6, y - r + Math.abs(i) * 1.3 - 0.5, 2.6, 2.6, K);
  }
}

// A pose: functions that draw each layer. `parts` returns { skin, shirt, legs, ink, head, view }.
function pose(name, parts) {
  const layers = ["skin", "shirt", "legs"];
  const box = []; // every layer shares one viewBox so they stack exactly
  const made = {};
  for (const l of [...layers, "ink"]) { const s = new Sprite(`${name}-${l}`, { pad: 3 }); parts[l](s); made[l] = s; box.push(...s.pts); }
  for (const st of STYLES) { const s = new Sprite(`${name}-hair-${st}`, { pad: 3 }); hair(s, st, parts.head, parts.view); made[`hair-${st}`] = s; box.push(...s.pts); }
  return { name, made, box };
}
function savePose(p, mirrorName) {
  const out = [p];
  if (mirrorName) {
    const m = { name: mirrorName, made: {}, box: p.box.map(([x, y]) => [-x, y]) };
    for (const [k, s] of Object.entries(p.made)) m.made[k] = mirror(s, `${mirrorName}-${k}`);
    out.push(m);
  }
  for (const q of out) for (const s of Object.values(q.made)) { s.pts = q.box; save(s); }
  // record the shared box under the pose name too
  for (const q of out) SPRITES[q.name] = SPRITES[`${q.name}-skin`];
}

// Seated, seen from behind, facing the desk (towards -y, up and to the right on screen).
// Hips on the seat at 24 px; shoulders at 50; head centre at 59.
function seatedBack(name, arms) {
  const head = { x: 1.5, y: -60, r: 6.2, turn: 0.6 };
  return pose(name, {
    view: "back", head,
    legs: (s) => { s.limb([[-4.5, -24], [-6, -22]], "#000", 6); s.limb([[4.5, -24], [6, -22]], "#000", 6); },
    shirt: (s) => {
      s.path("M-10 -48 Q-11 -52 -6 -53 L7 -53 Q12 -52 11 -48 L10 -27 Q0 -24 -9 -27Z", "#000", [[-11, -54], [12, -24]]);
      arms.shirt(s);
    },
    skin: (s) => {
      s.path("M-1.8 -55 L3.8 -55 L3.6 -51 L-1.6 -51Z", "#000", [[-2, -55], [4, -51]]);
      s.ell(head.x, head.y, head.r, head.r + 0.8, "#000");
      s.ell(head.x - head.r + 0.2, head.y + 0.6, 1.4, 2, "#000");
      s.ell(head.x + head.r - 0.2, head.y + 0.6, 1.4, 2, "#000");
      arms.skin?.(s);
    },
    ink: (s) => {
      // shading on the shirt: the side away from the light, a crease at the waist, a collar
      s.path("M4 -52 Q11 -51 11 -47 L10 -28 Q6 -26 3 -26Z", SHADE, [[3, -52], [11, -26]], ' opacity="0.22"');
      s.path("M-9 -30 Q0 -27 10 -30 L10 -27 Q0 -24 -9 -27Z", SHADE, [[-9, -30], [10, -24]], ' opacity="0.18"');
      s.path("M-2.5 -53.5 Q1 -51.5 4.5 -53.5", "none", [[-3, -54], [5, -51]], ' stroke="#ffffff" stroke-opacity="0.35" stroke-width="0.8"');
      s.path(`M${head.x + 1} ${head.y - 5} Q${head.x + 5} ${head.y - 4} ${head.x + 5.5} ${head.y + 1}`, "none", [[head.x, head.y - 6], [head.x + 6, head.y + 2]], ' stroke="#000" stroke-opacity="0.12" stroke-width="2"');
      arms.ink?.(s);
    },
  });
}
// Typing: elbows out, forearms reaching for the keyboard.
savePose(seatedBack("sit-work", {
  shirt: (s) => { s.limb([[-9.5, -48], [-12.5, -38], [-8, -37]], "#000", 4.6); s.limb([[10, -48], [13, -39], [10, -40]], "#000", 4.6); },
  ink: (s) => { s.limb([[10.5, -47], [13, -39]], SHADE, 2.6, 0.22); },
}));
// Idle: leaning, sipping from a mug held up at the face, so the outline is never the typist's.
savePose(seatedBack("sit-idle", {
  shirt: (s) => { s.limb([[-9.5, -48], [-11.5, -36], [-6, -33]], "#000", 4.6); s.limb([[10, -48], [15, -42], [13, -53]], "#000", 4.6); },
  skin: (s) => { s.ell(13, -55, 2, 2, "#000"); },
  ink: (s) => { s.raw(`<rect x="11.2" y="-61.5" width="5" height="6" rx="1" fill="#f4f2ee"/><rect x="11.2" y="-61.5" width="5" height="1.3" fill="#d9d4cb"/>`, [[11, -62], [17, -55]]); },
}));
// Done: leaning back, hands behind the head.
savePose(seatedBack("sit-done", {
  shirt: (s) => { s.limb([[-9.5, -49], [-15, -58], [-5, -62]], "#000", 4.6); s.limb([[10, -49], [16, -58], [7, -62]], "#000", 4.6); },
  ink: (s) => { s.limb([[10.5, -49], [15.5, -57]], SHADE, 2.6, 0.22); },
}));

// Seated, turned round to face you, one hand up: the blocked worker asking for you.
{
  const head = { x: 0, y: -60, r: 6.2, turn: 0 };
  savePose(pose("sit-ask", {
    view: "front", head,
    legs: (s) => { s.limb([[-4.5, -25], [-5.5, -14], [-5, -2]], "#000", 5.4); s.limb([[4.5, -25], [5.5, -14], [5, -2]], "#000", 5.4); },
    shirt: (s) => {
      s.path("M-10 -48 Q-11 -52 -6 -53 L6 -53 Q11 -52 10 -48 L9.5 -27 Q0 -24 -9.5 -27Z", "#000", [[-11, -54], [11, -24]]);
      s.limb([[-9.5, -48], [-12, -37], [-6, -30]], "#000", 4.6);
      s.limb([[9.5, -49], [15, -60], [15.5, -71]], "#000", 4.6);
    },
    skin: (s) => {
      s.path("M-2.6 -55 L2.6 -55 L2.4 -51 L-2.4 -51Z", "#000", [[-3, -55], [3, -51]]);
      s.ell(head.x, head.y, head.r, head.r + 0.8, "#000");
      s.ell(-6.2, -59.4, 1.3, 1.9, "#000"); s.ell(6.2, -59.4, 1.3, 1.9, "#000");
      s.ell(15.6, -74, 2.3, 2.6, "#000"); s.ell(-5.5, -29.5, 2, 2, "#000");
    },
    ink: (s) => {
      s.path("M3 -52 Q10 -51 10 -47 L9.5 -28 Q5 -26 2 -26Z", SHADE, [[2, -52], [10, -26]], ' opacity="0.2"');
      s.path("M-3 -53.5 L0 -50 L3 -53.5", "none", [[-3, -54], [3, -50]], ' stroke="#ffffff" stroke-opacity="0.45" stroke-width="0.9"');
      s.ell(-2.2, -59.6, 0.8, 1, "#1c1410"); s.ell(2.2, -59.6, 0.8, 1, "#1c1410");
      s.path("M-1.6 -56.2 Q0 -55.4 1.6 -56.2", "none", [[-2, -57], [2, -55]], ' stroke="#7a3b2a" stroke-width="0.8" stroke-linecap="round"');
      s.ell(-3.6, -57.6, 1.2, 0.7, "#e27a6a", ' opacity="0.35"'); s.ell(3.6, -57.6, 1.2, 0.7, "#e27a6a", ' opacity="0.35"');
      s.limb([[-5.5, -1.5], [-4.5, -1]], "#1e1e22", 3.4); s.limb([[5.5, -1.5], [4.5, -1]], "#1e1e22", 3.4);
      s.limb([[10, -50], [15, -60]], SHADE, 2.6, 0.22);
    },
  }));
}

// Standing, facing you and to the right (towards +x), and from behind (towards -y); each mirrored.
function standing(name, view, mirrorName) {
  const head = { x: 0, y: -77, r: 6.4, turn: view === "back" ? 0.4 : 0 };
  savePose(pose(name, {
    view, head,
    legs: (s) => {
      s.path("M-7.5 -42 L7.5 -42 L7 -24 L5.5 -3 L1.2 -3 L0.6 -24 L-0.6 -24 L-1.2 -3 L-5.5 -3 L-7 -24Z", "#000", [[-8, -42], [8, -3]]);
    },
    shirt: (s) => {
      s.path("M-10.5 -66 Q-11.5 -70 -6 -71 L6 -71 Q11.5 -70 10.5 -66 L9 -41 Q0 -39 -9 -41Z", "#000", [[-12, -72], [12, -39]]);
      s.limb([[-10, -66], [-12, -54], [-11.5, -45]], "#000", 4.8);
      s.limb([[10, -66], [12, -54], [11.5, -45]], "#000", 4.8);
    },
    skin: (s) => {
      s.path("M-2.6 -73 L2.6 -73 L2.4 -69 L-2.4 -69Z", "#000", [[-3, -73], [3, -69]]);
      s.ell(head.x, head.y, head.r, head.r + 0.8, "#000");
      s.ell(-6.4, -76.4, 1.3, 1.9, "#000"); s.ell(6.4, -76.4, 1.3, 1.9, "#000");
      s.ell(-11.6, -43, 2.1, 2.4, "#000"); s.ell(11.6, -43, 2.1, 2.4, "#000");
    },
    ink: (s) => {
      s.path("M3 -70 Q10.5 -69 10.5 -65 L9 -42 Q5 -40.5 2 -40.5Z", SHADE, [[2, -70], [11, -40]], ' opacity="0.2"');
      s.path("M0.8 -24 L5.5 -24 L5.5 -3 L1.2 -3Z", SHADE, [[0, -24], [6, -3]], ' opacity="0.16"');
      s.raw(`<rect x="-9.4" y="-43" width="18.8" height="1.8" fill="#2b2620" opacity="0.7"/>`, [[-10, -43], [10, -41]]); // belt
      s.limb([[-3.6, -1.6], [-6.5, -1.2]], "#1e1e22", 3.2); s.limb([[3.6, -1.6], [6.5, -1.2]], "#1e1e22", 3.2); // shoes
      if (view === "front") {
        s.ell(-2.2, -77.2, 0.8, 1, "#1c1410"); s.ell(2.2, -77.2, 0.8, 1, "#1c1410");
        s.path("M-1.4 -73.8 Q0 -73.2 1.4 -73.8", "none", [[-2, -74], [2, -73]], ' stroke="#7a3b2a" stroke-width="0.8" stroke-linecap="round"');
        s.path("M-3 -71.5 L0 -68 L3 -71.5", "none", [[-3, -72], [3, -68]], ' stroke="#ffffff" stroke-opacity="0.45" stroke-width="0.9"');
      } else {
        s.path("M-3 -71 Q0 -69 3 -71", "none", [[-3, -71], [3, -69]], ' stroke="#ffffff" stroke-opacity="0.35" stroke-width="0.8"');
      }
    },
  }), mirrorName);
}
standing("stand-front", "front", "stand-front-l");
standing("stand-back", "back", "stand-back-l");

// A shadow under a standing person (drawn first).
{
  const s = new Sprite("person-shadow", { pad: 4 });
  s.ell(0, 0, 11, 4.5, "#2a1a0c", ' opacity="0.25" filter="url(#soft)"');
  save(s);
}

// =====================================================================================================
// The office's things
// =====================================================================================================

// Water cooler (one cell, against the right wall).
{
  const s = new Sprite("cooler");
  s.shadow(0.3, 0.25, 0.42, 0.42, 0.22);
  s.box(0.32, 0.28, 0, 0.36, 0.36, 40, "#e8eaee", { left: "#dcdfe5", right: "#c3c7cf" });
  s.box(0.38, 0.42, 22, 0.12, 0.04, 6, "#3d6fb0");
  const [cx, cy] = P(0.5, 0.46, 40);
  s.path(`M${cx - 9} ${cy} L${cx - 9} ${cy - 22} Q${cx - 9} ${cy - 30} ${cx} ${cy - 30} Q${cx + 9} ${cy - 30} ${cx + 9} ${cy - 22} L${cx + 9} ${cy}Z`, "#8cc6ee", [[cx - 9, cy - 31], [cx + 9, cy]], ' opacity="0.9"');
  s.path(`M${cx - 6} ${cy - 3} L${cx - 6} ${cy - 22} Q${cx - 5} ${cy - 27} ${cx - 1} ${cy - 27}`, "none", [[cx - 6, cy - 27], [cx, cy]], ' stroke="#ffffff" stroke-opacity="0.6" stroke-width="1.6"');
  s.ell(cx, cy, 9, 4, "#6fa9d6");
  save(s);
}
// A tall plant in a pot (one cell).
{
  const s = new Sprite("plant");
  s.shadow(0.25, 0.25, 0.5, 0.5, 0.24);
  s.box(0.3, 0.3, 0, 0.4, 0.4, 18, "#d9d4cc", { left: "#cfc8bd", right: "#b3ab9f" });
  s.box(0.3, 0.3, 17, 0.4, 0.4, 1.5, "#6a4a30");
  const [px, py] = P(0.5, 0.5, 18);
  const leaves = [[-14, -18, 9, 4, -30], [12, -22, 9, 4, 25], [-6, -34, 8, 4, -55], [8, -38, 8, 4, 45], [0, -50, 6, 4, -80], [-12, -30, 7, 3.4, -15], [13, -12, 8, 3.6, 10], [-2, -22, 7, 3.4, 70]];
  const cs = ["#3e7a3f", "#4f8f4a", "#5fa356", "#356b36"];
  s.limb([[px, py], [px - 1, py - 44]], "#5a7a3a", 1.4);
  leaves.forEach(([dx, dy, rx, ry, rot], i) => s.raw(`<ellipse cx="${px + dx}" cy="${py + dy}" rx="${rx}" ry="${ry}" fill="${cs[i % 4]}" transform="rotate(${rot} ${px + dx} ${py + dy})"/>`, [[px + dx - rx, py + dy - rx], [px + dx + rx, py + dy + rx]]));
  save(s);
}
// A low bookcase against the left wall: one cell deep along y, two long.
{
  const s = new Sprite("bookcase");
  s.shadow(0.05, 0.05, 0.4, 1.9, 0.2);
  s.box(0.04, 0.06, 0, 0.36, 1.88, 52, "#b88a5a", { left: "#a87b4c", right: "#8f6a40", top: "#caa070" });
  // the open face looks towards +x: shelves and books on it
  const R = rnd(7), books = ["#a6463a", "#2f5e8a", "#e0b84a", "#3f7a52", "#6c4a7a", "#2d2d2d", "#d98a4a", "#f0ece4"];
  for (const z0 of [5, 22, 39]) {
    s.poly([P(0.4, 0.12, z0), P(0.4, 1.88, z0), P(0.4, 1.88, z0 + 14), P(0.4, 0.12, z0 + 14)], "#5c4128");
    let y = 0.14;
    while (y < 1.8) {
      const w = 0.05 + R() * 0.05, hgt = 9 + R() * 4.5;
      if (R() < 0.85) s.poly([P(0.4, y, z0), P(0.4, y + w, z0), P(0.4, y + w, z0 + hgt), P(0.4, y, z0 + hgt)], books[Math.floor(R() * books.length)]);
      y += w + 0.008;
    }
  }
  save(s);
}
// A two-seat sofa facing +x, for the lounge corner (2 cells along y).
{
  const s = new Sprite("sofa");
  const c = "#6f8fa8";
  s.shadow(0.05, 0.05, 0.85, 1.9, 0.22);
  s.box(0.1, 0.1, 0, 0.8, 1.8, 6, "#3a3632");
  s.box(0.1, 0.1, 6, 0.25, 1.8, 30, c, { top: light(c, 0.2) }); // back
  s.box(0.1, 0.1, 6, 0.8, 0.2, 20, c, { top: light(c, 0.2) }); // arm
  s.box(0.35, 0.3, 6, 0.55, 0.7, 12, c, { top: light(c, 0.28) });
  s.box(0.35, 1.0, 6, 0.55, 0.7, 12, c, { top: light(c, 0.28) });
  s.box(0.1, 1.7, 6, 0.8, 0.2, 20, c, { top: light(c, 0.2) }); // arm
  save(s);
}
// The coffee corner: a counter with a machine (one cell).
{
  const s = new Sprite("coffee");
  s.shadow(0.1, 0.1, 0.8, 0.8, 0.2);
  s.box(0.1, 0.12, 0, 0.8, 0.76, 34, "#5d4a3a", { top: "#e9e4dc" });
  s.box(0.3, 0.25, 34, 0.32, 0.3, 22, "#2e3035", { top: "#4a4d54" });
  s.box(0.4, 0.55, 36, 0.12, 0.03, 8, "#1c1d20");
  s.box(0.7, 0.3, 34, 0.1, 0.1, 5, "#f4f2ee");
  s.box(0.7, 0.48, 34, 0.1, 0.1, 5, "#c8432f");
  save(s);
}

// The blocked worker's badge: a red speech bubble with a "!" (floats over their head).
{
  const s = new Sprite("badge-ask", { pad: 4 });
  s.raw(`<g transform="translate(0 -62)"><path d="M-10 -26 Q-10 -36 0 -36 Q10 -36 10 -26 Q10 -16 2 -16 L0 -10 L-2 -16 Q-10 -16 -10 -26Z" fill="#e0412c"${OUTLINE("#ffffff", 1.6)}/><rect x="-1.4" y="-32" width="2.8" height="9.5" rx="1.4" fill="#fff"/><circle cx="0" cy="-19.8" r="1.6" fill="#fff"/></g>`, [[-11, -99], [11, -71]]);
  save(s);
}
// A thought bubble (idle workers): small, quiet.
{
  const s = new Sprite("bubble", { pad: 3 });
  s.raw(`<g transform="translate(8 -70)"><ellipse cx="0" cy="-22" rx="11" ry="8" fill="#fff"${OUTLINE("#3a3632", 1)}/><ellipse cx="-6" cy="-11" rx="2.4" ry="2" fill="#fff"${OUTLINE("#3a3632", 1)}/><ellipse cx="-8.5" cy="-6" rx="1.4" ry="1.2" fill="#fff"${OUTLINE("#3a3632", 1)}/></g>`, [[-4, -101], [20, -74]]);
  save(s);
}
// The cat: sitting and walking, tinted by its coat (mask) with full-colour eyes and shading.
{
  const sit = (name) => {
    const m = new Sprite(`${name}-mask`, { pad: 3 }), k = new Sprite(`${name}-ink`, { pad: 3 });
    m.path("M-7 0 Q-9 -8 -5 -12 Q-3 -14 0 -13 Q5 -12 6 -6 Q7 -1 5 0Z", "#000", [[-9, -14], [7, 0]]);
    m.ell(-3, -15, 4.2, 3.8, "#000");
    m.path("M-6.5 -17 L-6 -21.5 L-4 -18Z M-0.5 -18 L0.5 -21.5 L1.2 -17Z", "#000", [[-7, -22], [2, -17]]);
    m.path("M5 -1 Q11 -1 10 -7", "none", [[5, -8], [11, 0]], ' stroke="#000" stroke-width="2.2" stroke-linecap="round"');
    k.ell(0, 0.5, 9, 2.8, "#2a1a0c", ' opacity="0.22" filter="url(#soft)"');
    k.ell(-4.4, -15.3, 0.8, 0.9, "#3a8a3a"); k.ell(-1.6, -15.3, 0.8, 0.9, "#3a8a3a");
    k.path("M2 -11 Q5 -9 5.5 -3", "none", [[2, -11], [6, -3]], ' stroke="#000" stroke-opacity="0.18" stroke-width="2"');
    const box = [...m.pts, ...k.pts]; m.pts = box; k.pts = box;
    return [m, k];
  };
  const walk = (name) => {
    const m = new Sprite(`${name}-mask`, { pad: 3 }), k = new Sprite(`${name}-ink`, { pad: 3 });
    m.path("M-9 -9 Q-9 -13 -4 -13 L6 -13 Q9 -12 9 -8 L8 -6 L-8 -6Z", "#000", [[-9, -13], [9, -6]]);
    for (const x of [-7, -4, 4, 7]) m.limb([[x, -7], [x + (x % 2 ? 0.6 : -0.6), -0.5]], "#000", 1.9);
    m.ell(10, -14, 3.8, 3.4, "#000");
    m.path("M8.2 -16.5 L8.6 -20.5 L10.3 -17Z M11.4 -17 L12.8 -20.5 L13.2 -16Z", "#000", [[8, -21], [14, -16]]);
    m.path("M-9 -11 Q-14 -13 -14 -19", "none", [[-14, -20], [-9, -10]], ' stroke="#000" stroke-width="2.2" stroke-linecap="round"');
    k.ell(0, 0.5, 11, 2.6, "#2a1a0c", ' opacity="0.22" filter="url(#soft)"');
    k.ell(11.6, -14.4, 0.8, 0.9, "#3a8a3a");
    k.path("M-8 -7 Q0 -5 8 -7", "none", [[-8, -8], [8, -5]], ' stroke="#000" stroke-opacity="0.16" stroke-width="2"');
    const box = [...m.pts, ...k.pts]; m.pts = box; k.pts = box;
    return [m, k];
  };
  for (const s of sit("cat-sit")) save(s);
  const [wm, wk] = walk("cat-walk");
  save(wm); save(wk);
  save(mirror(wm, "cat-walk-l-mask")); save(mirror(wk, "cat-walk-l-ink"));
}

// =====================================================================================================
// HUD icons: flat one-colour masks the interface tints, on a 12 px square from its top-left corner.
// =====================================================================================================

{
  const close = new Sprite("icon-close", { pad: 0 });
  close.raw(`<path d="M3 3 L9 9 M9 3 L3 9" fill="none" stroke="#000" stroke-width="1.5"${ROUND()}/>`, [[0, 0], [12, 12]]);
  save(close);
}

// =====================================================================================================
// The anchor table.
// =====================================================================================================

// Drop every SVG the build no longer writes: a removed sprite, or a lit copy of a mask.
for (const dir of [OUT, ...MOODS.map((m) => join(OUT, m))]) for (const f of readdirSync(dir)) {
  const name = f.slice(0, -4), lit = dir !== OUT;
  if (f.endsWith(".svg") && (!(name in SPRITES) || (lit && isMaskSprite(name)))) unlinkSync(join(dir, f));
}
const table = Object.fromEntries(Object.entries(SPRITES).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(join(OUT, "sprites.js"), `// Generated by art/build.mjs: each sprite's box, in pixels from its anchor at scale 1.\n` +
  `export const TILE_W = ${TW * 2}, TILE_H = ${TH * 2}, WALL_H = ${H};\n` +
  `export const HAIR_STYLES = ${JSON.stringify(STYLES)};\n` +
  `export const MONITOR = ${JSON.stringify(MON)};\n` +
  `export const CHAIR = ${JSON.stringify(CH)};\n` +
  `export const SPRITES = {\n${Object.entries(table).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n};\n`);
console.log(`${Object.keys(table).length} sprites`);
