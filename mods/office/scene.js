import { Background, PathBuilder, div } from "gpui-kit";
import { deskLook, look } from "./art.js";
import { mixOklab as mix } from "./look.js";
import { project, eyeOf } from "./camera.js";
import { createDepthBatcher, depthSort, seatOf, wallPlan } from "./iso.js";
import { BOARD_LOOK } from "./usage.js";
import { worldPlan, cutAway, inFront, hazeAt, CUT, STOREY, FACADE_STOREYS, WORLD_COLOURS as WC } from "./world.js";

const WALL = 2.54;
// How close the camera must be for the room's small details (a worker's eyes, a desk's things), and
// how far away it is when even their hands are too small to see (main.js then holds poses still).
const DETAIL = 69, DISTANT = 27;
export const isDistant = (camera) => camera.focal / camera.distance < DISTANT;
const TAU = Math.PI * 2;
const UP = [0, 0, 1];
const LIGHT = [0.30, 0.48, 0.82];
const RECT = PathBuilder.fill().add_polygon([["0%", "0%"], ["100%", "0%"], ["100%", "100%"], ["0%", "100%"]]).build();
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, n) => a.map((v) => v * n);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const plane = (x, y, w, d, z = 0) => [[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]];
const CUBE = [[0, 4, 7, 3], [1, 2, 6, 5], [0, 1, 5, 4], [3, 7, 6, 2], [4, 5, 6, 7], [0, 3, 2, 1]];
const AXES = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]];

const DAY = {
  backdrop: ["#3f4b4d", "#1c2729"], ink: "#49322d", light: "#fff4d9", fade: 0.03,
  floor: ["#b8855d", "#bf8f66", "#c7976d", "#c29369", "#b5845d", "#c89a74"],
  wall: ["#e8dcc5", "#dacfba"], sky: ["#94b6c3", "#bacbd0", "#ebded0"],
};
const DUSK = {
  backdrop: ["#504850", "#25242e"], ink: "#523946", light: "#ffe1be", fade: 0.08,
  floor: ["#ad7858", "#b6825e", "#bc8969", "#b98560", "#a97857", "#bd8c6b"],
  wall: ["#ddc3ad", "#ceb2a2"], sky: ["#66638c", "#d48f93", "#f9c681"],
};
const NIGHT = {
  backdrop: ["#28313e", "#121b28"], ink: "#202b43", light: "#d1d5db", fade: 0.23,
  floor: ["#886b55", "#97745d", "#a07e64", "#957460", "#8e6b5b", "#9a765e"],
  wall: ["#b6a99e", "#a89c99"], sky: ["#1c2948", "#324669", "#6f6d85"],
};
// Around the room in a light appearance: warm paper whatever the hour (the room keeps its own light).
const LIGHT_BACKDROP = ["#efe8dc", "#ddd3c3"];
const MOODS = { day: DAY, dusk: DUSK, night: NIGHT };
const SHADE_CACHE = new Map([DAY, DUSK, NIGHT].map((mood) => [mood, new Map()]));

function nativePath(points) {
  const path = PathBuilder.fill();
  for (const poly of points) path.add_polygon(poly, true);
  return path.build();
}

// One tile grid for every piece: depthBatches keeps it between frames (iso.js).
const depthBatches = createDepthBatcher();

// Fixed layers use a common floor plane; raised objects are sorted by camera depth.
// Each output path can carry several consecutive opaque faces of the same color.
// haze: the colour far things fade into (world.js hazeAt says how far). flush() closes a stage: what
// was drawn before it is painted under everything drawn after, whatever their depths.
function painter(camera, mood, haze = null) {
  let layers = [[], [], [], []], surfaces = [];
  const done = [], shades = SHADE_CACHE.get(mood);
  const width = camera.width, height = camera.height;
  const visible = AXES.flatMap((normal, i) => dot(normal, camera.view) > 0.001 ? [i] : []);
  const projected = (verts, color, anchor, bias = 0) => {
    let depth = 0, left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const points = [];
    for (const v of verts) {
      const { x, y, depth: d } = project(camera, v[0], v[1], v[2]);
      if (d <= 0 || !Number.isFinite(x + y)) return null;
      depth += d;
      left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
      points.push([x, y]);
    }
    if (left > width || right < 0 || top > height || bottom < 0 || right - left < 0.2 || bottom - top < 0.2) return null;
    if (anchor) depth = project(camera, anchor[0], anchor[1], anchor[2]).depth * points.length;
    return { points, color, depth: depth / points.length - bias, left, top, right, bottom };
  };
  const shade = (color, normal) => {
    const bin = Math.round(Math.max(0, dot(normal, LIGHT)) * 5);
    const key = color + bin;
    let result = shades.get(key);
    if (!result) {
      const strength = bin / 5;
      const tint = mix(mix(color, mood.ink, 0.24 - strength * 0.24), mood.light, strength * 0.15);
      result = mix(tint, mood.ink, mood.fade);
      shades.set(key, result);
    }
    return result;
  };
  const hazed = (color, amount) => {
    if (!amount || !haze) return color;
    const key = `${color}~${amount}~${haze}`;
    let result = shades.get(key);
    if (!result) shades.set(key, result = mix(color, haze, amount));
    return result;
  };
  const collect = () => {
    const out = [];
    const runs = (faces) => {
      let run = [], color = "";
      for (const face of faces) {
        if (face.color !== color || color.length === 9) {
          if (run.length) out.push({ run, color });
          run = []; color = face.color;
        }
        run.push(face.points);
      }
      if (run.length) out.push({ run, color });
    };
    runs(layers[0]); runs(layers[1]);
    out.push(...depthBatches(layers[2], width, height, 24));
    runs(layers[3]);
    out.push(...depthBatches(depthSort(surfaces), width, height));
    return out;
  };
  return {
    visible,
    // A colour lit as a face with this normal is, then hazed by amount (0 to 1).
    tone: (color, amount = 0, normal = null) => hazed(normal ? shade(color, normal) : color, amount),
    flush() { done.push(...collect()); layers = [[], [], [], []]; surfaces = []; },
    detail: camera.focal / camera.distance >= DETAIL,
    distant: isDistant(camera),
    onScreen(x, y, z, radius) {
      const p = project(camera, x, y, z), pad = radius * p.scale;
      return p.x + pad >= 0 && p.x - pad <= width && p.y + pad >= 0 && p.y - pad <= height;
    },
    flat(points, color, level) {
      const face = projected(points, color);
      if (face) layers[level].push(face);
    },
    face(points, color, light = true, normal, anchor, bias, amount = 0) {
      if (!normal) {
        normal = unit(cross(sub(points[1], points[0]), sub(points[2], points[0])));
        if (dot(normal, camera.view) <= 0.001) return;
      }
      const face = projected(points, hazed(light ? shade(color, normal) : color, amount), anchor, bias);
      if (face) surfaces.push(face);
    },
    // Flat shapes that always face the eye, in its right/up plane round `center`: polys in world
    // units. `bias` pulls them in front of what is round them (a sleeper's Zs over their head).
    billboard(center, polys, color, bias = 0.4) {
      for (const poly of polys) {
        const points = poly.map(([u, v]) => add(center, add(mul(camera.right, u), mul(camera.up, v))));
        const face = projected(points, color, center, bias);
        if (face) surfaces.push(face);
      }
    },
    // What to paint, in order: [{ run, color }], each run a list of polygons in screen px.
    paints: () => done.length ? [...done, ...collect()] : collect(),
  };
}

// Each path in its colour. gpui-kit's built paths are immutable geometry (gpui-kit.d.ts: Path),
// so a kept piece paints the same ones every frame, as RECT does, and keeps no polygons.
function render(colors, paths, { width, height }, backdrop) {
  const out = backdrop ? [window.paint_path(RECT, Background.linear_gradient(155, ...backdrop)).absolute().left(0).top(0).size_full()] : [];
  for (let i = 0; i < paths.length; i++) out.push(window.paint_path(paths[i], colors[i]).absolute().left(0).top(0).size_full());
  return div().relative().w(width).h(height).overflow_hidden().children(out);
}

function box(draw, x, y, z, w, d, h, color, transform) {
  const p = [...plane(x, y, w, d, z), ...plane(x, y, w, d, z + h)];
  if (transform) {
    const verts = p.map(transform);
    for (const ids of CUBE) draw.face(ids.map((i) => verts[i]), color);
  } else {
    for (const i of draw.visible) draw.face(CUBE[i].map((j) => p[j]), color, true, AXES[i]);
  }
}

function disk(cx, cy, rx, ry, n = 12) {
  return Array.from({ length: n }, (_, i) => [cx + Math.cos(i * TAU / n) * rx, cy + Math.sin(i * TAU / n) * ry]);
}

function shadow(draw, x, y, rx, ry, strength = "17") {
  draw.flat(disk(x, y, rx, ry).map(([x, y]) => [x, y, 0.035]), `#221b20${strength}`, 3);
  draw.flat(disk(x, y, rx * 0.67, ry * 0.69).map(([x, y]) => [x, y, 0.036]), "#221b2011", 3);
}

function pillar(draw, x, y, z, r0, r1, height, color, sides = 8) {
  const base = disk(x, y, r0, r0, sides).map(([x, y]) => [x, y, z]);
  const top = disk(x, y, r1, r1, sides).map(([x, y]) => [x, y, z + height]);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    draw.face([base[i], base[j], top[j], top[i]], color);
  }
  draw.face(top, color);
}

function chamfer(x, y, w, d, cut, z) {
  return [[x + cut, y, z], [x + w - cut, y, z], [x + w, y + cut, z], [x + w, y + d - cut, z],
    [x + w - cut, y + d, z], [x + cut, y + d, z], [x, y + d - cut, z], [x, y + cut, z]];
}

function floor(draw, camera, W, D, zones, mood) {
  const edge = (z, lift, color) => {
    const a = plane(0, 0, W, D, z), b = plane(0, 0, W, D, lift);
    const visible = [camera.view[1] < 0, camera.view[0] > 0, camera.view[1] > 0, camera.view[0] < 0];
    for (let i = 0; i < 4; i++) if (visible[i]) {
      const j = (i + 1) % 4;
      draw.flat([a[i], a[j], b[j], b[i]], i % 2 ? mix(color, mood.light, 0.11) : color, 0);
    }
  };
  // The storey's floor runs on round the office (world.js), so only a sliver of its boards shows.
  edge(-0.03, 0, mix(mood.floor[0], mood.ink, 0.2));
  draw.flat(plane(0, 0, W, D), mix(mood.floor[0], mood.ink, 0.34), 0);
  const slats = mood.floor.map(() => []);
  const plank = draw.detail ? 0.42 : 0.66;
  for (let j = 0; j < Math.ceil(D / plank); j++) {
    const y = j * plank, offset = j * 0.83 % 2.42;
    const step = draw.detail ? 2.42 : 3.60;
    for (let i = 0, x = -offset; x < W; i++, x += step) {
      const left = Math.max(0, x), width = Math.min(W, x + step) - left, depth = Math.min(D - y, plank);
      if (width > 0.024 && depth > 0.018) slats[(i * 13 + j * 7 + (i ^ j)) % slats.length].push(plane(left + 0.01, y + 0.008, width - 0.02, depth - 0.016));
    }
  }
  slats.forEach((planks, i) => planks.forEach((p) => draw.flat(p, mood.floor[i], 0)));

  for (const zone of zones) {
    const { x, y, w, d, color } = zone, c = mix(color, mood.ink, mood.fade + 0.1);
    draw.flat(chamfer(x + 0.02, y + 0.02, w - 0.04, d - 0.04, 0.08, 0.01), mix(c, mood.ink, 0.36), 1);
    draw.flat(chamfer(x + 0.08, y + 0.08, w - 0.16, d - 0.16, 0.06, 0.014), mix(c, mood.light, 0.19), 1);
    draw.flat(chamfer(x + 0.12, y + 0.12, w - 0.24, d - 0.24, 0.04, 0.016), c, 1);
    if (draw.detail) {
      const stripe = mix(c, mood.light, 0.12);
      for (let j = 0.21; j < d - 0.18; j += 0.19) draw.flat(plane(x + 0.15, y + j, w - 0.3, 0.012, 0.019), stripe, 1);
    }
  }
}

function roomWall(draw, axis, pos, length, mood, present, doorsOpen, hour, minute, quota = null, look = BOARD_LOOK.day) {
  const z = (u, h) => axis === "x" ? [pos, u, h] : [u, pos, h];
  const quad = (u, h, w, tall, color) => poly([[u, h], [u + w, h], [u + w, h + tall], [u, h + tall]], color);
  const poly = (points, color) => draw.flat(points.map(([u, h]) => z(u, h)), color, 2);
  const stroke = (u, h, x, y, weight, color) => {
    const len = Math.hypot(x - u, y - h), dx = (y - h) * weight / len, dy = (u - x) * weight / len;
    if (len) poly([[u - dx, h - dy], [x - dx, y - dy], [x + dx, y + dy], [u + dx, h + dy]], color);
  };
  quad(0, 0, length, WALL, mood.wall[axis === "x" ? 1 : 0]);
  quad(0, WALL - 0.075, length, 0.075, mix(mood.wall[0], mood.light, 0.51));
  quad(0, WALL - 0.106, length, 0.026, mix(mood.wall[1], mood.ink, 0.15));
  quad(0, 0, length, 0.15, mix(mood.floor[1], mood.ink, 0.32));
  quad(0, 0.144, length, 0.026, mix(mood.floor[2], mood.light, 0.24));
  if (pos !== 0) return;

  if (axis === "x") {
    const left = present.left, u = left.door + 0.08;
    const oak = mix(mood.floor[0], mood.ink, 0.29);
    quad(u - 0.055, 0, 0.96, 2.14, mix(mood.wall[1], mood.ink, 0.29));
    quad(u - 0.025, 0, 0.90, 2.18, oak);
    quad(u + 0.042, 0, 0.76, 2.095, doorsOpen ? "#332e33" : mix(mood.floor[3], oak, 0.48));
    if (doorsOpen) {
      quad(u + 0.07, 0, 0.70, 0.13, "#766254");
      poly([[u + 0.052, 0.02], [u + 0.285, 0.12], [u + 0.285, 1.96], [u + 0.052, 2.07]], oak);
    } else {
      quad(u + 0.105, 0.95, 0.63, 1.07, mix(oak, mood.ink, 0.14));
      quad(u + 0.125, 0.97, 0.58, 1.03, mix(mood.floor[3], oak, 0.54));
      quad(u + 0.103, 0.14, 0.63, 0.70, mix(oak, mood.ink, 0.14));
      quad(u + 0.125, 0.16, 0.58, 0.66, mix(mood.floor[3], oak, 0.54));
      quad(u + 0.666, 0.91, 0.093, 0.055, "#e7be77");
    }
    if (left.clock != null) {
      const cx = left.clock + 0.51, cy = 1.82;
      poly(disk(cx, cy, 0.24, 0.24, 22), "#574845");
      poly(disk(cx, cy, 0.213, 0.213, 22), "#f3e7d2");
      for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12, x = Math.sin(a), y = Math.cos(a);
        stroke(cx + x * 0.169, cy + y * 0.169, cx + x * 0.192, cy + y * 0.192, 0.008, "#766654");
      }
      const a = (hour % 12 + minute / 60) * TAU / 12, b = minute * TAU / 60;
      stroke(cx, cy, cx + Math.sin(a) * 0.106, cy + Math.cos(a) * 0.106, 0.014, "#413936");
      stroke(cx, cy, cx + Math.sin(b) * 0.153, cy + Math.cos(b) * 0.153, 0.009, "#895943");
    }
    if (left.cork != null) {
      const x = left.cork + 0.10;
      quad(x, 1.30, 0.82, 0.63, "#7c5b48");
      quad(x + 0.036, 1.335, 0.748, 0.56, "#ae8359");
      [[0.11, 0.13, "#f6e3bd"], [0.40, 0.22, "#cfb37d"], [0.52, 0.10, "#e7d2bd"]].forEach(([dx, dy, color]) => {
        quad(x + dx, 1.34 + dy, 0.19, 0.24, color);
        quad(x + dx + 0.08, 1.55 + dy, 0.029, 0.026, "#705a52");
      });
    }
    return;
  }

  for (const key of ["window1", "window2", "window3"]) {
    const slot = present.right[key];
    if (slot == null) continue;
    const x = slot + 0.10;
    quad(x - 0.045, 0.91, 0.89, 1.275, "#b9a994");
    quad(x, 0.97, 0.80, 1.17, "#f3e6d0");
    const sillX = x + 0.043, sillW = 0.714;
    const bands = draw.detail ? 8 : draw.distant ? 3 : 4;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1), first = t < 0.52;
      quad(sillX, 1.012 + i * (1.088 / bands), sillW, 1.09 / bands, mix(mood.sky[first ? 2 : 1], mood.sky[first ? 1 : 0], first ? t / 0.52 : (t - 0.52) / 0.48));
    }
    poly([[sillX, 1.012], [sillX + 0.14, 1.22], [sillX + 0.31, 1.17], [sillX + 0.50, 1.26], [sillX + sillW, 1.16], [sillX + sillW, 1.012]], mix(mood.sky[0], mood.ink, 0.13));
    if (mood === NIGHT) {
      for (let i = 0; i < 7; i++) quad(sillX + 0.055 + i * 0.089, 1.048 + (i % 3) * 0.045, 0.017, 0.025, "#eec185");
    } else if (mood === DUSK) poly(disk(x + 0.53, 1.43, 0.12, 0.12), "#fff0bb");
    quad(x + 0.379, 0.974, 0.042, 1.133, "#f4e7d4");
    quad(x + 0.017, 1.547, 0.766, 0.033, "#f4e7d4");
    quad(x - 0.062, 0.927, 0.924, 0.064, "#c6b49d");
  }
  const board = present.right.board;
  if (board != null) {
    const u = boardLeft(board);
    quad(u + 0.035, 1.09, BOARD_W, 0.95, "#b1a396");
    quad(u, 1.13, BOARD_W, 0.95, "#7b7568");
    quad(u + 0.045, 1.18, 1.76, 0.85, look.face);
    if (quota?.length) quotaBars(quad, u, quota, look);
    else {
      const colors = ["#738e86", "#d2a578", "#7b8fa5"];
      for (let i = 0; i < 3; i++) {
        const x = u + 0.16 + i * 0.54;
        quad(x, 1.80, 0.34, 0.045, colors[i]);
        stroke(x, 1.744, x + 0.42, 1.744, 0.008, "#b4b0a3");
        for (let j = 0; j < 3; j++) quad(x + 0.02, 1.31 + j * 0.115, 0.11 + 0.036 * ((i + j) % 4), 0.047, colors[(i + j) % 3]);
      }
    }
    quad(u + 0.05, 1.11, 1.76, 0.047, "#a19c8c");
  }
  const artwork = present.right.art;
  if (artwork != null) {
    const u = artwork + 0.19;
    quad(u, 1.24, 0.62, 0.77, "#765c4f");
    quad(u + 0.037, 1.28, 0.546, 0.69, "#e8d8bb");
    poly(disk(u + 0.33, 1.64, 0.15, 0.18), "#a96655");
    poly([[u + 0.075, 1.31], [u + 0.268, 1.64], [u + 0.55, 1.31]], "#577b74");
    poly([[u + 0.22, 1.31], [u + 0.40, 1.53], [u + 0.54, 1.31]], "#d0ad7e");
  }
}

// Where the Whiteboard hangs on the back wall (wallPlan's slot, in cells): its left edge and width.
const boardLeft = (slot) => slot + 0.1, BOARD_W = 1.85;

// The point above the Whiteboard's middle that its caption (main.js) stands on, or null with no board.
export function boardCaptionPoint(plan) {
  const slot = wallPlan(plan.W, plan.D).right.board;
  return slot == null ? null : [boardLeft(slot) + BOARD_W / 2, 0, 2.1];
}

// The Whiteboard's frame on the back wall, as four [x, y, z] corners, or null with no board.
export function whiteboardCorners(plan) {
  const slot = wallPlan(plan.W, plan.D).right.board;
  if (slot == null) return null;
  const u = boardLeft(slot);
  return [[u, 0, 1.09], [u + BOARD_W + 0.035, 0, 1.09], [u + BOARD_W + 0.035, 0, 2.08], [u, 0, 2.08]];
}

// Where a click on the Whiteboard lands, in screen pixels ({ left, top, width, height }): the box
// around its projected corners. null with no board, or with the back wall out of sight.
export function whiteboardHitBox(camera, plan) {
  const corners = whiteboardCorners(plan);
  if (!corners || camera.view[1] <= 0.001) return null;
  const ps = corners.map(([x, y, z]) => project(camera, x, y, z));
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const left = Math.floor(Math.min(...xs)), top = Math.floor(Math.min(...ys));
  return { left, top, width: Math.ceil(Math.max(...xs)) - left, height: Math.ceil(Math.max(...ys)) - top };
}

// The Whiteboard's quota (usage.js wallBars): a column per model group, each under a heading stripe
// with its Weekly bar above its Five-Hour bar. A bar is as long as what is left of it, in an empty
// track as long as a full one, and coloured by severity in the room's light. Nothing on it moves, so
// it never blinks.
function quotaBars(quad, u, rows, look) {
  const col = 1.76 / rows.length, track = Math.min(0.5, col - Math.min(0.16, col * 0.25));
  rows.forEach((row, i) => {
    const x = u + 0.045 + i * col + (col - track) / 2;
    quad(x, 1.86, Math.min(track, 0.34), 0.05, look.bar.unknown);
    row.bars.forEach((bar, j) => {
      const h = 1.58 - j * 0.24, tall = j ? 0.10 : 0.13;
      quad(x, h, track, tall, look.track);
      if (bar.fill > 0) quad(x, h, Math.max(0.015, track * bar.fill), tall, look.bar[bar.severity] ?? look.bar.unknown);
    });
  });
}

function beam(draw, from, to, width, depth, color) {
  const axis = unit(sub(to, from)), ref = Math.abs(axis[2]) > 0.88 ? [0, 1, 0] : UP;
  const right = unit(cross(ref, axis)), front = cross(axis, right);
  const span = Math.hypot(...sub(to, from));
  if (span < 0.001) return;
  box(draw, -width / 2, -depth / 2, 0, width, depth, span, color,
    ([x, y, z]) => add(from, add(mul(right, x), add(mul(front, y), mul(axis, z)))));
}

function shell(draw, center, radius, color, transform, start = 0, end = Math.PI, sides = 8, bands = 3) {
  const ring = (a) => Array.from({ length: sides }, (_, i) => {
    const b = i * TAU / sides;
    return transform([center[0] + radius[0] * Math.sin(a) * Math.cos(b),
      center[1] + radius[1] * Math.sin(a) * Math.sin(b), center[2] + radius[2] * Math.cos(a)]);
  });
  let hi = ring(start);
  for (let i = 1; i <= bands; i++) {
    const lo = ring(start + (end - start) * i / bands);
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      draw.face(end === Math.PI && i === bands ? [hi[j], lo[j], hi[k]]
        : start === 0 && i === 1 ? [lo[j], lo[k], hi[j]] : [hi[j], lo[j], lo[k], hi[k]], color);
    }
    hi = lo;
  }
}

const LOUNGE = { wood: "#997155", edge: "#7e5c48", metal: "#535753", cream: "#e5dbbf", fabric: "#648783" };

// The lounge and wall furniture of a W × D room: each piece's name, the point it is ranked by and
// its footprint { x0, y0, x1, y1 }, the floor its body covers (shadow aside) at either level of
// detail, for viewOrder. Footprints are traced from the drawing, so they follow any change to it.
export function sceneFurniture(plan) {
  const { W, D } = plan;
  const things = [{ name: "shelf", x: 0.28, y: 1 }, { name: "coffee", x: W - 1.55, y: 0.42 },
    { name: "cooler", x: W - 0.48, y: 0.40 }, { name: "plant", x: W - 0.57, y: D - 0.56 }];
  if (D >= 8) things.push({ name: "sofa", x: 0.55, y: D - 1.05 });
  return things.map((t) => ({ ...t, footprint: footprintOf(plan, t.name) }));
}

// Kept by room size and piece: furniture() reads nothing of the plan but W and D.
const FOOTPRINTS = new Map();
function footprintOf(plan, name) {
  const key = `${plan.W}|${plan.D}|${name}`;
  let fp = FOOTPRINTS.get(key);
  if (!fp) {
    fp = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const face = (points) => {
      for (const [x, y] of points) {
        fp.x0 = Math.min(fp.x0, x); fp.y0 = Math.min(fp.y0, y); fp.x1 = Math.max(fp.x1, x); fp.y1 = Math.max(fp.y1, y);
      }
    };
    for (const detail of [false, true]) furniture({ visible: AXES.map((_, i) => i), detail, face, flat() {} }, plan, name);
    FOOTPRINTS.set(key, fp);
  }
  return fp;
}

function furniture(draw, plan, name) {
  const { W, D } = plan, wood = LOUNGE.wood, dark = LOUNGE.edge;
  if (name === "plant") { plant(draw, W - 0.57, D - 0.56, 0, 1.05, false); return; }
  const coffee = W - 1.55, cooler = W - 0.48;
  if (!draw.detail) {
    if (name === "shelf") {
      box(draw, 0.055, 0.07, 0, 0.40, 1.86, 1.87, dark);
      box(draw, 0.075, 0.050, 1.865, 0.433, 1.91, 0.084, wood);
      for (let i = 0; i < 4; i++) {
        box(draw, 0.43, 0.075, 0.13 + i * 0.41, 0.09, 1.85, 0.071, wood);
        box(draw, 0.425, 0.21 + (i % 2) * 0.35, 0.20 + i * 0.41, 0.074, 0.58, 0.22, i % 2 ? "#789081" : "#b3a17b");
      }
    } else if (name === "coffee") {
      box(draw, coffee - 0.49, 0.07, 0, 0.95, 0.64, 0.81, "#a6866d");
      box(draw, coffee - 0.51, 0.06, 0.79, 0.98, 0.66, 0.069, "#ddd3bf");
      box(draw, coffee - 0.26, 0.14, 0.86, 0.47, 0.36, 0.41, "#414947");
      box(draw, coffee - 0.21, 0.497, 0.96, 0.33, 0.048, 0.16, "#273336");
    } else if (name === "cooler") {
      box(draw, cooler - 0.23, 0.17, 0, 0.46, 0.44, 0.69, "#c5ccc8");
      box(draw, cooler - 0.14, 0.61, 0.37, 0.28, 0.04, 0.18, "#60767d");
      pillar(draw, cooler, 0.39, 0.69, 0.145, 0.169, 0.52, "#83a8b9", 5);
    } else if (name === "sofa") {
      box(draw, 0.12, D - 1.98, 0.12, 0.85, 1.82, 0.33, LOUNGE.fabric);
      box(draw, 0.065, D - 1.98, 0.20, 0.29, 1.82, 0.65, "#5e827b");
      for (const y of [D - 1.97, D - 0.31]) box(draw, 0.29, y, 0.41, 0.69, 0.14, 0.21, "#749487");
    }
    return;
  }
  if (name === "shelf") {
    shadow(draw, 0.29, 1, 0.53, 1.04);
    box(draw, 0.046, 0.07, 0.02, 0.40, 1.87, 0.12, dark);
    box(draw, 0.055, 0.1, 0.11, 0.08, 1.80, 1.62, dark);
    for (const y of [0.073, 1.862]) box(draw, 0.055, y, 0.12, 0.43, 0.071, 1.75, wood);
    const books = ["#667d83", "#a76349", "#d2ae67", "#67745d", "#8c6f84", "#c7b79e"];
    for (let row = 0; row < 4; row++) {
      const z = 0.15 + row * 0.423;
      box(draw, 0.055, 0.07, z, 0.43, 1.866, 0.059, wood);
      for (let i = 0, y = 0.164; y < 1.68; i++) {
        const width = i % 3 === 0 ? 0.105 : i % 2 ? 0.124 : 0.083;
        const height = 0.20 + ((i + row * 3) % 5) * 0.031;
        if ((i + row) % 5 !== 3) {
          const x = 0.17 + ((i * 3 + row) % 5) * 0.011;
          const color = books[(i + row * 2) % books.length];
          box(draw, x, y, z + 0.059, 0.23, width, height, color);
        }
        y += width + 0.024;
      }
    }
    box(draw, 0.037, 0.045, 1.85, 0.468, 1.915, 0.099, wood);
  } else if (name === "coffee") {
    shadow(draw, coffee, 0.51, 0.64, 0.52);
    box(draw, coffee - 0.48, 0.08, 0.04, 0.92, 0.64, 0.77, "#9d7b63");
    box(draw, coffee - 0.50, 0.066, 0.81, 0.96, 0.68, 0.082, "#ddd3bf");
    for (let i = 0; i < 2; i++) {
      box(draw, coffee - 0.43, 0.722, 0.36 + i * 0.222, 0.81, 0.018, 0.174, "#a6866d");
      box(draw, coffee - 0.14, 0.746, 0.47 + i * 0.222, 0.25, 0.032, 0.028, LOUNGE.metal);
    }
    box(draw, coffee - 0.29, 0.16, 0.90, 0.45, 0.34, 0.36, "#414947");
    box(draw, coffee - 0.33, 0.13, 1.19, 0.53, 0.41, 0.092, "#586060");
    box(draw, coffee - 0.21, 0.423, 0.988, 0.28, 0.085, 0.18, "#2a3536");
    pillar(draw, coffee - 0.066, 0.51, 0.926, 0.061, 0.071, 0.101, LOUNGE.cream, 7);
    box(draw, coffee - 0.29, 0.535, 1.225, 0.072, 0.014, 0.026, "#a9c0ac");
  } else if (name === "cooler") {
    shadow(draw, cooler, 0.48, 0.38, 0.40);
    box(draw, cooler - 0.23, 0.17, 0.03, 0.46, 0.44, 0.63, "#c5ccc8");
    box(draw, cooler - 0.25, 0.16, 0.66, 0.50, 0.48, 0.075, "#dbe4dc");
    box(draw, cooler - 0.15, 0.615, 0.36, 0.30, 0.022, 0.23, "#64777d");
    box(draw, cooler - 0.11, 0.653, 0.465, 0.072, 0.038, 0.036, "#79a3b1");
    box(draw, cooler + 0.049, 0.653, 0.465, 0.072, 0.038, 0.036, "#996858");
    pillar(draw, cooler, 0.39, 0.731, 0.094, 0.11, 0.07, "#6da5b4");
    pillar(draw, cooler, 0.39, 0.796, 0.11, 0.19, 0.09, "#719cae");
    pillar(draw, cooler, 0.39, 0.885, 0.19, 0.192, 0.34, "#83a8b9");
    pillar(draw, cooler, 0.39, 1.224, 0.19, 0.125, 0.074, "#9bbcca");
  } else if (name === "sofa") {
    const sy = D - 2.02;
    shadow(draw, 0.57, sy + 0.95, 0.66, 1.12);
    for (const y of [sy + 0.14, sy + 1.68]) box(draw, 0.16, y, 0.03, 0.66, 0.09, 0.19, dark);
    box(draw, 0.12, sy + 0.04, 0.17, 0.84, 1.83, 0.23, "#4d6a65");
    box(draw, 0.06, sy + 0.04, 0.22, 0.25, 1.83, 0.62, "#5e827b");
    for (let i = 0; i < 3; i++) {
      box(draw, 0.29, sy + 0.16 + i * 0.54, 0.38, 0.59, 0.505, 0.126, "#6b8e86");
      box(draw, 0.29, sy + 0.16 + i * 0.54, 0.51, 0.14, 0.505, 0.265, "#739289");
    }
    for (const y of [sy + 0.024, sy + 1.757]) box(draw, 0.30, y, 0.38, 0.68, 0.15, 0.23, LOUNGE.fabric);
    box(draw, 0.42, sy + 0.32, 0.51, 0.23, 0.30, 0.11, "#b48661");
  }
}

function plant(draw, x, y, z, size, small) {
  const R = size * 0.22, height = size * 0.23;
  if (!small) shadow(draw, x + 0.04, y + 0.04, R * 2.0, R * 1.55);
  pillar(draw, x, y, z, R * 0.78, R, height, small ? "#c89174" : "#ccb79a");
  pillar(draw, x, y, z + height, R * 0.94, R * 0.94, size * 0.022, "#554a37");
  const mid = [x, y, z + height + size * 0.24];
  beam(draw, [x, y, z + height], [x + size * 0.045, y - size * 0.07, z + size * 0.91], size * 0.055, size * 0.051, "#696951");
  const colors = ["#5b745b", "#73916a", "#839772", "#527c62", "#668568"];
  for (let i = 0, count = draw.detail ? 7 : 4; i < count; i++) {
    const angle = i * 2.4, length = size * (0.34 + i % 3 * 0.067), dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
    const from = [mid[0], mid[1], mid[2] + i * size * 0.073];
    const tip = [x + dx, y + dy, from[2] + size * (i % 2 ? 0.13 : -0.02)];
    const rib = [(from[0] + tip[0]) / 2, (from[1] + tip[1]) / 2, (from[2] + tip[2]) / 2 + size * 0.036];
    const side = [rib[0] + dy * 0.27, rib[1] - dx * 0.27, rib[2] - size * 0.049];
    const other = [rib[0] - dy * 0.27, rib[1] + dx * 0.27, rib[2] - size * 0.049];
    const p = [from, side, tip, rib], q = [from, rib, tip, other];
    for (const a of [p, q]) {
      draw.face(a, colors[i % colors.length]);
      draw.face([...a].reverse(), colors[i % colors.length]);
    }
  }
}

const SCREEN = {
  working: "#223745", blocked: "#b93830", done: "#236047", idle: "#29343b", off: "#23282f",
};

// A desk's monitor: its stand and case, and the power light under the screen (desk piece).
function monitor(draw, x, y, z, status, size = 1) {
  const w = 0.66 * size, h = 0.435 * size;
  const top = z + 0.166 * size;
  box(draw, x - 0.167 * size, y - 0.08, z, 0.334 * size, 0.21, 0.025, "#454b50");
  box(draw, x - 0.038, y + 0.014, z + 0.025, 0.076, 0.072, 0.175 * size, "#48535a");
  box(draw, x - w / 2, y - 0.017, top, w, 0.10, h, "#343c42");
  if (draw.detail && draw.visible.includes(3)) {
    const d = y + 0.086, u = w / 2 - 0.064, v = 0.015;
    draw.face([[x + u, d, top + v], [x + u, d, top + v + 0.014], [x + u + 0.028, d, top + v + 0.014], [x + u + 0.028, d, top + v]],
      status === "off" ? "#545757" : "#879382", false, AXES[3], [x, y + 0.083, top + h / 2], 0.005);
  }
}

// What the monitor shows (seat piece): it changes with the worker's status and pose, so it is drawn
// with them, after the desk whenever the screen faces the eye, and the desk itself stays put.
function monitorScreen(draw, x, y, z, status, size = 1, scroll = 0) {
  const w = 0.66 * size, h = 0.435 * size;
  const top = z + 0.166 * size;
  const anchor = [x, y + 0.083, top + h / 2];
  const front = draw.visible.includes(3);
  const screen = (u, v, w, h, color, layer = 0) => {
    if (!front) return;
    const d = y + 0.084 + layer * 0.002;
    draw.face([[x + u, d, top + v], [x + u, d, top + v + h], [x + u + w, d, top + v + h], [x + u + w, d, top + v]], color, false, AXES[3], anchor, 0.003 + layer * 0.002);
  };
  const line = (u, v, a, b, color, width) => {
    if (!front) return;
    const length = Math.hypot(a - u, b - v), dx = (b - v) * width / length, dy = (u - a) * width / length;
    const d = y + 0.087;
    draw.face([[x + u + dx, d, top + v + dy], [x + a + dx, d, top + b + dy], [x + a - dx, d, top + b - dy], [x + u - dx, d, top + v - dy]], color, false, AXES[3], anchor, 0.005);
  };
  screen(-w / 2 + 0.028, 0.052, w - 0.056, h - 0.079, SCREEN[status] ?? SCREEN.idle);
  if (status === "working") {
    const ink = ["#9bc4b1", "#86a9c1", "#d7ac76"];
    for (let i = 0, steps = draw.detail ? 1 : draw.distant ? 3 : 2; i < 5; i += steps) {
      // The code scrolls up a line at a time while its worker types (pose.js scroll).
      const k = i + scroll, l = (k % 3 - 1) * 0.028;
      screen(-0.247 * size + l, (0.09 + i * 0.048) * size, (0.17 + (k * 3 % 5) * 0.028) * size, 0.013, ink[k % 3], 1);
    }
  } else if (status === "blocked") {
    screen(-0.021 * size, 0.177 * size, 0.042 * size, 0.141 * size, "#fff4de", 1);
    screen(-0.021 * size, 0.108 * size, 0.042 * size, 0.032 * size, "#fff4de", 1);
  } else if (status === "done") {
    line(-0.108 * size, 0.194 * size, -0.034 * size, 0.139 * size, "#edffed", 0.018 * size);
    line(-0.034 * size, 0.139 * size, 0.114 * size, 0.269 * size, "#edffed", 0.018 * size);
  }
}

function workstation(draw, d, i, seed) {
  const { x, y, a } = d;
  if (!draw.onScreen(x + 1, y + 0.91, 0.70, 1.9)) return;
  const status = a?.status ?? "off", wood = i % 4 === 1 ? "#b59776" : "#e3d8c7";
  if (!draw.detail) {
    shadow(draw, x + 1, y + 0.70, 0.95, 0.70);
    for (const u of [x + 0.12, x + 1.78]) box(draw, u, y + 0.145, 0.019, 0.076, 0.55, 0.74, "#526063");
    box(draw, x + 0.07, y + 0.084, 0.746, 1.86, 0.767, 0.086, wood);
    monitor(draw, x + 0.93, y + 0.30, 0.833, status);
    if (!draw.distant) draw.face(plane(x + 0.644, y + 0.59, 0.57, 0.15, 0.843), "#797f7e");
    return;
  }
  const look = deskLook(i, seed);
  shadow(draw, x + 1, y + 0.55, 1.055, 0.56);
  for (const u of [x + 0.133, x + 1.795]) {
    for (const v of [y + 0.17, y + 0.762]) box(draw, u, v, 0.018, 0.056, 0.060, 0.70, "#414b50");
    box(draw, u - 0.007, y + 0.179, 0.63, 0.068, 0.599, 0.064, "#505b5d");
  }
  box(draw, x + 0.105, y + 0.116, 0.69, 1.79, 0.719, 0.127, "#9a8a79");
  box(draw, x + 0.072, y + 0.090, 0.764, 1.856, 0.771, 0.068, wood);
  monitor(draw, x + 0.946, y + 0.299, 0.833, status);
  box(draw, x + 0.647, y + 0.584, 0.835, 0.57, 0.148, 0.030, "#687377");
  for (let row = 0; row < 3; row++) box(draw, x + 0.67, y + 0.604 + row * 0.034, 0.868, 0.52, 0.018, 0.008, "#959e9a");
  box(draw, x + 1.289, y + 0.600, 0.835, 0.096, 0.119, 0.038, "#5e6a6b");

  if (look.tower) {
    box(draw, x + 1.565, y + 0.302, 0.052, 0.254, 0.400, 0.57, "#51595e");
    box(draw, x + 1.588, y + 0.702, 0.095, 0.202, 0.017, 0.457, "#333d43");
    box(draw, x + 1.731, y + 0.722, 0.494, 0.036, 0.015, 0.022, a ? "#96ac99" : "#626461");
  }
  const left = x + 0.30;
  switch (look.thing) {
    case "desk-plant": plant(draw, left, y + 0.385, 0.835, 0.37, true); break;
    case "desk-lamp":
      pillar(draw, left, y + 0.365, 0.835, 0.105, 0.092, 0.042, "#657272");
      beam(draw, [left, y + 0.365, 0.859], [left + 0.075, y + 0.349, 1.222], 0.03, 0.031, "#657272");
      pillar(draw, left + 0.098, y + 0.392, 1.177, 0.135, 0.056, 0.147, "#ae875b");
      break;
    case "desk-papers":
      box(draw, left - 0.13, y + 0.530, 0.836, 0.253, 0.196, 0.016, "#b9a797");
      box(draw, left - 0.08, y + 0.510, 0.854, 0.231, 0.185, 0.015, "#efe8d3");
      box(draw, left - 0.064, y + 0.53, 0.871, 0.152, 0.014, 0.005, "#a69e8c");
      break;
    case "desk-photo":
      box(draw, left - 0.105, y + 0.284, 0.834, 0.21, 0.054, 0.224, "#8d6f5a");
      box(draw, left - 0.08, y + 0.338, 0.86, 0.16, 0.012, 0.174, "#9aa9a0");
      break;
    default:
      pillar(draw, left, y + 0.568, 0.835, 0.067, 0.080, 0.13, "#a98468");
      pillar(draw, left, y + 0.568, 0.967, 0.061, 0.067, 0.004, "#665547");
      box(draw, left + 0.064, y + 0.547, 0.881, 0.054, 0.029, 0.055, "#a98468");
  }
}

// A desk's seat: what its screen shows, the chair, and the worker in it unless they are out
// (main.js gives it its own piece, ordered against the desk as a walker in that chair would be). A
// typist, a waving hand or a sleeper's Zs redraw only this, never the desk.
function seatPiece(draw, d) {
  const { x, y, a } = d;
  if (!draw.onScreen(x + 1, y + 0.91, 0.70, 1.9)) return;
  // A sleeper's screen has gone dark; a typist's code scrolls (pose.js).
  const pose = a && !d.away ? d.pose : null, status = a?.status ?? "off";
  const screen = pose?.act === "sleep" ? "off" : status, scroll = pose?.scroll ?? 0;
  const { x: sx, y: sy } = seatOf(d), blocked = status === "blocked";
  const facing = blocked ? [0.30, 0.954] : [0, -1];
  if (!draw.detail) {
    monitorScreen(draw, x + 0.93, y + 0.30, 0.833, screen, 1, scroll);
    box(draw, sx - 0.197, sy - 0.174, 0.42, 0.39, 0.36, 0.101, "#566667");
    if (!draw.distant) box(draw, sx - 0.046, sy - 0.044, 0.05, 0.096, 0.091, 0.38, "#626b64");
    box(draw, sx - 0.22, sy + (blocked ? -0.22 : 0.17), 0.51, 0.44, 0.065, blocked ? 0.24 : 0.465, "#566768");
  } else {
    monitorScreen(draw, x + 0.946, y + 0.299, 0.833, screen, 1, scroll);
    const arm = blocked ? -0.18 : 0.18;
    shadow(draw, sx, sy, 0.42, 0.34);
    pillar(draw, sx, sy, 0.045, 0.23, 0.26, 0.056, "#434e55", 6);
    pillar(draw, sx, sy, 0.077, 0.048, 0.047, 0.44, "#60686a", 7);
    box(draw, sx - 0.247, sy - 0.215, 0.435, 0.494, 0.427, 0.116, "#526363");
    box(draw, sx - 0.233, sy + arm - 0.037, 0.51, 0.466, 0.09, blocked ? 0.24 : 0.515, "#586a6c");
  }
  if (a && !d.away) worker(draw, a, sx, sy, facing, true, 0, pose);
}

// A seated worker's act when no pose is given; how far each act leans them toward the desk.
const RESTING = { working: "type", blocked: "wave", done: "lounge" };
const LEAN = { type: 0.105, think: 0.07, phone: 0.06, lounge: -0.09, sleep: 0.30 };
const lerp3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
// A Z of half-size s and stroke w, as three quads in the billboard's plane.
const zee = (s, w) => [[[-s, s], [s, s], [s, s - w], [-s, s - w]],
  [[s - w * 1.4, s - w], [s, s - w], [-s + w * 1.4, -s + w], [-s, -s + w]], [[-s, -s + w], [s, -s + w], [s, -s], [-s, -s]]];

// A worker, walking (swing: their stride, -1 to 1) or seated in `pose` (pose.js seatedPose).
function worker(draw, a, x, y, facing, sit, swing, pose = null) {
  const style = look(a), act = sit ? pose?.act ?? RESTING[a.status] ?? "rest" : null, sleep = act === "sleep";
  const t = ([u, v, z]) => [x + facing[1] * u + facing[0] * v, y - facing[0] * u + facing[1] * v, z];
  const b = (p, q, w, d, c) => beam(draw, t(p), t(q), w, d, c);
  const ellipsoid = (at, r, c, start, end, sides = 8, bands = 3) => shell(draw, at, r, c, t, start, end, sides, bands);
  const lean = sit ? (LEAN[act] ?? 0) - (act === "stretch" ? (pose?.stretch ?? 0) * 0.06 : 0) : swing * 0.016;
  const torsoZ = sit ? 0.57 : 0.79, shoulders = (sit ? 0.975 - (sleep ? 0.07 : 0) : 1.23) + (sleep ? (pose?.breath ?? 0) * 0.012 : 0);
  const bob = sit ? 0 : Math.abs(swing) * 0.036;
  const skin = style.skin, pants = style.legs, shirt = style.shirt;
  // The head: dropped onto folded arms asleep, bowed over a phone, turned by the pose's yaw.
  // at(du, dv, dz): a point on the head, in its own turned frame.
  const head = [0, lean + 0.014 + (sleep ? 0.22 : act === "phone" ? 0.03 : 0), shoulders + 0.179 + (sleep ? -0.03 : act === "phone" ? -0.035 : 0) + bob];
  const yaw = pose?.yaw ?? 0, cos = Math.cos(yaw), sin = Math.sin(yaw);
  const at = (du, dv, dz) => [head[0] + du * cos + dv * sin, head[1] - du * sin + dv * cos, head[2] + dz];

  // Each arm's elbow and wrist.
  const arm = (s) => {
    const u = s * 0.205, rest = [[u + s * 0.025, lean + 0.051, 0.749], [s * 0.145, 0.253, 0.702]];
    if (!sit) {
      const v = -s * swing * 0.20;
      return [[u + s * 0.034, v * 0.54, 1.014 + bob], [u + s * 0.031, v, 0.802 + bob]];
    }
    const keys = (lift = 0) => [[u + s * 0.014, lean + 0.137, 0.823 + lift * 0.02], [s * 0.126, lean + 0.417 - lift * 0.015, 0.883 + lift * 0.045]];
    switch (act) {
      case "type": return keys(pose?.lift?.[s < 0 ? 0 : 1] ?? 0);
      case "think": return s === 1 ? [[0.21, lean + 0.25, 0.80], at(0.035, 0.11, -0.17)] : keys();
      case "wave": {
        if (s !== 1) return rest;
        const w = (pose?.wave ?? 0) * 0.07;
        return [[0.342, lean + 0.076, shoulders + 0.079], [0.335 + w, lean + 0.142, shoulders + 0.379 - Math.abs(w) * 0.3]];
      }
      case "lounge": return [[u + s * 0.126, lean - 0.098, 0.875], [u + s * 0.081, lean + 0.095, 0.864]];
      case "phone": return [[u + s * 0.02, lean + 0.12, 0.79], [s * 0.045, lean + 0.30, 0.97]];
      case "stretch": {
        const k = pose?.stretch ?? 0;
        return [lerp3(rest[0], [u + s * 0.07, lean - 0.02, shoulders + 0.26], k), lerp3(rest[1], [s * 0.08, lean - 0.04, shoulders + 0.53], k)];
      }
      case "sleep": return [[u + s * 0.07, lean + 0.20, 0.87], [-s * 0.10, lean + 0.34, 0.89]];
      default: return rest;
    }
  };

  // A sleeper's Zs, rising from their head and fading as they go.
  if (sleep) for (let i = 0; i < 3; i++) {
    const k = ((pose?.z ?? 0.5) + i / 3) % 1, size = 0.06 + 0.05 * k;
    const alpha = Math.round(255 * Math.min(1, (1 - k) * 1.6)).toString(16).padStart(2, "0");
    draw.billboard(t([0.22 + 0.34 * k, head[1] - 0.05, head[2] + 0.22 + 0.5 * k]), zee(size, size * 0.38), "#f6f1e7" + alpha);
  }
  if (act === "phone") box(draw, -0.045, lean + 0.29, 0.95, 0.09, 0.018, 0.15, "#2a2d33", t);

  if (!draw.detail) {
    b([0, -0.01, torsoZ + bob - 0.045], [0, lean, shoulders + bob], 0.37, 0.23, shirt);
    ellipsoid(head, [0.143, 0.14, 0.176], skin, 0, Math.PI, 6, 2);
    if (style.style !== "bald") ellipsoid(at(0, -0.021, 0.023), [0.153, 0.148, 0.170], style.hair, 0, Math.PI * 0.56, 6, 1);
    if (sit && draw.distant) b([0, 0.03, torsoZ], [0, 0.264, 0.08], 0.302, 0.139, pants);
    for (const s of [-1, 1]) {
      const offset = s * swing * 0.22, u = s * 0.107;
      const foot = [u, sit ? 0.264 : offset, 0.07 + (!sit && s * swing > 0 ? bob : 0)];
      if (!sit || !draw.distant) b([u, sit ? 0.04 : 0, torsoZ + bob], foot, 0.144, 0.135, pants);
      if (!sit) b([s * 0.20, lean, shoulders + bob - 0.03], [s * 0.23, -offset, 0.82 + bob], 0.094, 0.092, skin);
      // Seated, the arms show only when they reach out from the body.
      else if (act !== "rest" && act !== "lounge" && (act !== "wave" || s === 1)) {
        const [elbow, wrist] = arm(s);
        b([s * 0.19, lean, shoulders - 0.035], elbow, 0.126, 0.12, shirt);
        b(elbow, wrist, 0.10, 0.094, skin);
      }
    }
    return;
  }

  for (const s of [-1, 1]) {
    const u = s * 0.105, offset = s * swing * 0.26;
    const knee = [u, sit ? 0.254 : offset * 0.57, sit ? 0.446 : 0.41 + bob];
    const ankle = [u, sit ? 0.264 : offset, 0.095 + (!sit && s * swing > 0 ? bob : 0)];
    b([u, -0.017, torsoZ + bob], knee, 0.160, 0.158, pants);
    b(knee, ankle, 0.126, 0.121, pants);
    box(draw, u - 0.075, ankle[1] - 0.04, ankle[2] - 0.064, 0.15, 0.184, 0.079, "#3b3838", t);
  }

  b([0, -0.01, torsoZ + bob - 0.045], [0, lean, shoulders + bob + 0.017], 0.368, 0.231, shirt);
  const neck = [0, lean, shoulders + bob - 0.006];
  b(neck, lerp3(neck, head, 0.65), 0.118, 0.116, skin);
  for (const s of [-1, 1]) {
    const [elbow, wrist] = arm(s);
    b([s * 0.205, lean, shoulders + bob - 0.036], elbow, 0.131, 0.133, shirt);
    b(elbow, wrist, 0.098, 0.097, skin);
    ellipsoid(wrist, [0.055, 0.050, 0.069], skin, 0, Math.PI, 6, 2);
  }

  ellipsoid(head, [0.141, 0.138, 0.173], skin, 0, Math.PI, 9, 4);
  if (style.style !== "bald") {
    ellipsoid(at(0, -0.018, 0.025), [0.153, 0.147, 0.172], style.hair, 0, Math.PI * 0.56, 9, 3);
    if (style.style === "long" || style.style === "bun") ellipsoid(at(0, -0.119, -0.044), [0.134, 0.071, 0.146], style.hair);
    if (style.style === "bun") ellipsoid(at(0, -0.151, 0.113), [0.086, 0.075, 0.076], style.hair);
  }
  // The pupils and nose face the way the head turns, in every camera view; a sleeper's eyes are shut.
  for (const s of [-1, 1]) {
    const eye = at(s * 0.048, 0.130, sleep ? -0.012 : -0.003);
    box(draw, eye[0] - 0.011, eye[1], eye[2] + (sleep ? 0.009 : 0), 0.022, 0.016, sleep ? 0.007 : 0.025, "#463b37", t);
  }
  ellipsoid(at(0, 0.133, -0.041), [0.022, 0.024, 0.026], skin, 0, Math.PI, 6, 2);
}

const FORWARD = { front: [1, 0], "front-l": [0, 1], back: [0, -1], "back-l": [-1, 0] };

function roomCat(draw, cat, calm) {
  const { x, y } = cat, fur = cat.coat ?? "#ad7d62";
  const f = FORWARD[cat.facing] ?? [0, 1], w = cat.walking && !calm ? Math.sin((cat.step ?? 0) * TAU) : 0;
  const transform = ([u, v, z]) => [x + f[1] * u + f[0] * v, y - f[0] * u + f[1] * v, z];
  const ellipsoid = (pos, radius, color) => shell(draw, pos, radius, color, transform, 0, Math.PI, 7, 3);
  shadow(draw, x, y, 0.29, 0.30, "1d");
  const seated = !cat.walking || calm;
  if (!draw.detail) {
    ellipsoid([0, seated ? -0.08 : -0.025, seated ? 0.17 : 0.19], seated ? [0.124, 0.151, 0.153] : [0.115, 0.224, 0.124], fur);
    const head = [0, 0.143, seated ? 0.316 : 0.298];
    box(draw, -0.089, 0.076, head[2] - 0.085, 0.178, 0.18, 0.143, fur, transform);
    for (const s of [-1, 1]) {
      const ear = [[s * 0.085, 0.208, head[2] + 0.041], [s * 0.073, 0.19, head[2] + 0.148], [s * 0.018, 0.199, head[2] + 0.061]];
      draw.face(ear.map(transform), fur);
      draw.face(ear.reverse().map(transform), fur);
    }
    beam(draw, transform([0, -0.132, 0.148]), transform([0.043, -0.315, seated ? 0.07 : 0.302]), 0.067, 0.064, fur);
    return;
  }
  ellipsoid([0, seated ? -0.041 : 0, seated ? 0.175 : 0.225], seated ? [0.132, 0.169, 0.155] : [0.115, 0.244, 0.110], fur);
  const head = [0, 0.151, seated ? 0.332 : 0.289];
  ellipsoid(head, [0.107, 0.098, 0.107], fur);
  for (const s of [-1, 1]) {
    const ear = [[s * 0.091, head[1] + 0.04, head[2] + 0.049], [s * 0.082, head[1] + 0.019, head[2] + 0.173], [s * 0.016, head[1] + 0.039, head[2] + 0.077]];
    draw.face(ear.map(transform), mix(fur, "#e59984", 0.34));
    draw.face(ear.reverse().map(transform), fur);
    const z = seated ? 0.06 : 0.16;
    for (const end of [-1, 1]) {
      const step = w * s * end * 0.064;
      beam(draw, transform([s * 0.079, end * 0.114, z + 0.032]), transform([s * 0.080, end * 0.114 + step, 0.031]), 0.065, 0.064, fur);
    }
    box(draw, s * 0.043 - 0.009, 0.236, head[2] - 0.005, 0.018, 0.017, 0.018, "#424340", transform);
  }
  const tail = seated ? [[0, -0.138, 0.10], [0.12, -0.235, 0.075], [0.234, -0.198, 0.063]]
    : [[0, -0.175, 0.222], [0.018, -0.316, 0.32], [0.028, -0.405, 0.414]];
  for (let i = 1; i < tail.length; i++) beam(draw, transform(tail[i - 1]), transform(tail[i]), 0.055 - i * 0.006, 0.055 - i * 0.006, fur);
}

function walkerGeometry(draw, { a, x, y, facing, phase, step }, calm) {
  if (!draw.onScreen(x, y, 0.8, 1.15)) return;
  const motion = !calm && phase !== "stay" && phase !== "arrive" ? Math.sin((step ?? 0) * TAU) : 0;
  shadow(draw, x, y, 0.32, 0.24);
  worker(draw, a, x, y, FORWARD[facing] ?? [0, 1], false, motion);
}

// ---- The building round the office (world.js) ----
// Drawn as two pieces. "back" holds everything the office can hide: the skyline, the storeys below
// seen through the atrium, the storey's floor, and what stands behind the office from this eye; it
// is painted first, over the backdrop. "front" holds what can only hide the office (the façade under
// the slab's near edges, and what stands between the eye and the office, its walls cut to stubs);
// it is painted last. Each stage is closed with flush(), so a storey below never paints over the floor.
const NIGHT_LIT = { day: 0, dusk: 0.5, night: 1 };

function worldPiece(draw, camera, plan, mood, moodName, side) {
  const { W, D } = plan, wp = worldPlan(W, D), eye = eyeOf(camera), lit = NIGHT_LIT[moodName] ?? 0;
  const colorOf = (c) => c === "wall" ? mood.wall[0] : c;
  const glassTone = (amount) => draw.tone(mix(WC.glass, mood.light, 0.12), amount) + "4d";
  // A box's faces that look towards the eye. cut: down to a stub (nothing of it above CUT survives).
  const box = (b, cut = false) => {
    let { x, y, z, w, d, h } = b;
    if (cut) { if (z >= CUT || b.post) return; h = Math.min(h, CUT - z); }
    // Small things go first in the haze, and anything but a wall once it is nearly gone.
    if (h <= 0 || (b.small && (draw.distant || b.haze >= 0.4)) || (!b.wall && b.haze >= 0.85)) return;
    if (!draw.onScreen(x + w / 2, y + d / 2, z + h / 2, Math.hypot(w, d, h) / 2 + 0.2)) return;
    const p = [...plane(x, y, w, d, z), ...plane(x, y, w, d, z + h)];
    const sees = [eye[0] < x, eye[0] > x + w, eye[1] < y, eye[1] > y + d, eye[2] > z + h, eye[2] < z];
    const color = colorOf(b.color);
    for (let i = 0; i < 6; i++) if (sees[i]) {
      const quad = CUBE[i].map((j) => p[j]);
      // Glass cut to a stub reads as its sill, so the room's edge still shows.
      if (b.glass && cut) draw.face(quad, WC.mullion, true, AXES[i], undefined, 0, b.haze);
      else if (b.glass) { if (i < 4) draw.face(quad, glassTone(b.haze), false, AXES[i]); }
      else draw.face(quad, color, true, AXES[i], undefined, 0, b.haze);
    }
  };
  // A flat mark on a face, drawn just in front of it; a lit one (glow) keeps more of its colour.
  const decal = (m, host) => {
    const [px, py, pz] = m.points[0];
    if (m.normal[0] * (eye[0] - px) + m.normal[1] * (eye[1] - py) + m.normal[2] * (eye[2] - pz) <= 0) return;
    draw.face(m.points, m.glow ? draw.tone(m.color, m.haze * 0.5) : m.color, !m.glow, m.normal, host, 0.004 + (m.over ?? 0) * 0.002, m.glow ? 0 : m.haze);
  };
  const floors = (list) => {
    for (const f of list) draw.flat(plane(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0, f.z), draw.tone(colorOf(f.color), f.haze, UP), 0);
  };
  const quad = (axis, at, u0, u1, z0, z1, color, normal, amount, light = true) => {
    const pts = axis === "x" ? [[at, u0, z0], [at, u1, z0], [at, u1, z1], [at, u0, z1]] : [[u0, at, z0], [u1, at, z0], [u1, at, z1], [u0, at, z1]];
    draw.face(pts, color, light, normal, undefined, 0, amount);
  };
  const { core } = wp, coreFace = [core.x1, (core.y0 + core.y1) / 2, 1.27];

  if (side === "back") {
    // The skyline: towers deep in the haze, their floors banded, lit after dark.
    for (const t of wp.towers) {
      if (!draw.onScreen(t.x + t.w / 2, t.y + t.d / 2, (t.z0 + t.z1) / 2, Math.hypot(t.w, t.d, t.z1 - t.z0) / 2)) continue;
      box({ ...t, z: t.z0, h: t.z1 - t.z0 });
      const sides = [[eye[0] < t.x, "x", t.x, t.y, t.y + t.d, AXES[0], -0.02], [eye[0] > t.x + t.w, "x", t.x + t.w, t.y, t.y + t.d, AXES[1], 0.02],
        [eye[1] < t.y, "y", t.y, t.x, t.x + t.w, AXES[2], -0.02], [eye[1] > t.y + t.d, "y", t.y + t.d, t.x, t.x + t.w, AXES[3], 0.02]];
      for (const [sees, axis, at, u0, u1, normal, out] of sides) if (sees && t.haze < 0.8) for (let k = 0; k < t.bands; k++) {
        const z1 = t.z1 - 1.2 - k * 2.6, z0 = z1 - 1.1, on = lit && (k + Math.floor(t.seed * 7)) % 3 === 0;
        if (z0 < t.z0) break;
        quad(axis, at + out, u0 + 0.4, u1 - 0.4, z0, z1, on ? mix(WC.towerLit, WC.facade, 0.35) : WC.facade, normal, t.haze, !on);
      }
    }
    draw.flush();
    // The storeys below, the lowest first: its floor round the hole, what stands there, then the edge
    // of the slab above it, as the hole shows them.
    const hole = wp.hole;
    for (const level of [...wp.lower].reverse()) {
      floors(level.floors);
      for (const b of level.blocks) box(b);
      draw.flush();
      const top = level.z + STOREY, z0 = top - 0.45, amount = hazeAt((hole.x0 + hole.x1) / 2, (hole.y0 + hole.y1) / 2, top, W, D);
      const band = draw.tone(WC.slab, 0);
      if (eye[0] > hole.x0) quad("x", hole.x0, hole.y0, hole.y1, z0, top, band, AXES[1], amount);
      if (eye[0] < hole.x1) quad("x", hole.x1, hole.y0, hole.y1, z0, top, band, AXES[0], amount);
      if (eye[1] > hole.y0) quad("y", hole.y0, hole.x0, hole.x1, z0, top, band, AXES[3], amount);
      if (eye[1] < hole.y1) quad("y", hole.y1, hole.x0, hole.x1, z0, top, band, AXES[2], amount);
      draw.flush();
    }
    floors(wp.top.floors);
    draw.flush();
  } else {
    // The façade under the slab's edges the eye is outside of: a band at each floor, glass between,
    // lit windows after dark.
    wp.edges.forEach((e, i) => {
      if (e.out * (eye[e.axis === "x" ? 0 : 1] - e.at) <= 0) return;
      const normal = e.axis === "x" ? AXES[e.out > 0 ? 1 : 0] : AXES[e.out > 0 ? 3 : 2];
      const n = Math.ceil((e.to - e.from) / 6), step = (e.to - e.from) / n;
      for (let s = 0; s < n; s++) for (let k = 0; k < FACADE_STOREYS; k++) {
        const u0 = e.from + s * step, u1 = u0 + step, mid = (u0 + u1) / 2, top = -k * STOREY;
        const at = (z) => e.axis === "x" ? hazeAt(e.at, mid, z, W, D) : hazeAt(mid, e.at, z, W, D);
        quad(e.axis, e.at, u0, u1, top - 0.5, top, WC.band, normal, at(top));
        quad(e.axis, e.at, u0, u1, top - STOREY, top - 0.5, WC.facade, normal, at(top - STOREY / 2));
      }
      if (lit) for (const { u, k } of wp.lights[i]) {
        const top = -k * STOREY - 0.9, at = e.axis === "x" ? hazeAt(e.at, u, top, W, D) : hazeAt(u, e.at, top, W, D);
        quad(e.axis, e.at + e.out * 0.02, u, u + 1.2, top - 1.6, top, WC.lit, normal, at * 0.6, false);
      }
    });
    draw.flush();
  }
  // What stands on this storey, on the side of the office it belongs to; the office's own edge stubs
  // only while its wall there is not drawn (sceneParts).
  const front = side === "front", wallX = camera.view[0] > 0.001, wallY = camera.view[1] > 0.001;
  for (const b of [...wp.top.blocks, ...wp.outside.blocks]) {
    if ((b.edge === "x" && wallX) || (b.edge === "y" && wallY)) continue;
    if (inFront(b, W, D, eye) !== front) continue;
    box(b, cutAway(b, W, D, eye));
  }
  for (const m of wp.top.decals) {
    if (inFront(m, W, D, eye) !== front) continue;
    if (cutAway({ ...core, wall: true }, W, D, eye)) continue;
    decal(m, coreFace);
  }
}

// The floor, the walls and the lounge furniture only change with the camera, the room and its
// light (and the door and clock on one wall), so their projected faces and built paths are kept
// for the last few views the camera rested on: a walker stepping or a desk changing repaints them
// without projecting them again, and coming back to a view paints it without building a path.
// KEPT: [{ camera, pieces }], least recently shown first. pieces: piece → { room, colors, paths }, each piece as
// it was last drawn from that camera.
const KEPT = [], KEPT_VIEWS = 4;
// A view the camera passes through on a move is drawn once and never again, so its pieces wait
// beside the cache (shown.fresh, flat: scene, part, colors, paths) and join it only when the
// camera turns out to rest there: drawn again unchanged, or held REST_MS before the next view.
// A move then never evicts a resting view, and a frame of a move builds no key: it compares its
// camera with the kept ones, number by number.
const REST_MS = 120;
let shown = null;

// What the Whiteboard draws of the quota: enough to tell when its bars must be drawn again.
export const quotaKey = (rows) => (rows ?? []).map((r) => r.bars.map((b) => `${b.fill}:${b.severity}`).join(",")).join("|");

const sameVec = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
// What fixes the picture: right and up follow from view, and the rest of the camera is these.
const sameView = (a, b) => a.ox === b.ox && a.oy === b.oy && a.focal === b.focal && a.distance === b.distance
  && a.width === b.width && a.height === b.height && sameVec(a.view, b.view) && sameVec(a.target, b.target);

const keepable = ({ kind }) => kind === "world" || kind === "floor" || kind === "wall" || kind === "furniture";
const pieceOf = ({ kind, axis, name, side }) => `${kind}|${axis ?? name ?? side}`;

// What a kept piece's picture depends on besides the camera.
function roomOf({ plan, zones, hour, minute, door, mood, quota, dark }, { kind, axis }) {
  const room = `${plan.W}|${plan.D}|${mood}`;
  if (kind === "world") return `${room}|${dark}`;
  if (kind === "floor") return `${room}|${JSON.stringify(zones)}`;
  if (kind === "wall") return axis === "x" ? `${room}|${door}|${hour}|${minute}` : `${room}|${quotaKey(quota)}`;
  return room;
}

function keep(view, scene, part, colors, paths) {
  if (!view.pieces) {
    if (KEPT.length >= KEPT_VIEWS) KEPT.shift();
    KEPT.push({ camera: view.camera, pieces: view.pieces = new Map() });
  }
  view.pieces.set(pieceOf(part), { room: roomOf(scene, part), colors, paths });
}

function settle(view) {
  view.resting = true;
  const { fresh } = view;
  for (let i = 0; i < fresh.length; i += 4) keep(view, fresh[i], fresh[i + 1], fresh[i + 2], fresh[i + 3]);
  view.fresh = [];
}

// Moves to the view a frame's camera shows, and settles the one it leaves if the camera rested
// there. A frame's pieces share one camera object, so a frame looks for its view among the kept ones once.
function enterView(camera) {
  if (shown?.camera === camera) return shown;
  if (shown && sameView(shown.camera, camera)) {
    shown.camera = camera;
    if (!shown.resting) settle(shown);
    return shown;
  }
  const now = Date.now();
  if (shown && !shown.resting && now - shown.since >= REST_MS) settle(shown);
  const i = KEPT.findIndex((kept) => sameView(kept.camera, camera));
  let pieces = null;
  if (i >= 0) {
    // Shown again, a kept view goes to the back of the line: the views come back to outlast the rest.
    const [kept] = KEPT.splice(i, 1);
    KEPT.push(kept);
    pieces = kept.pieces;
  }
  return shown = { camera, pieces, since: now, resting: false, fresh: [] };
}

// mood is the room's light (day, dusk or night: rules.js officeLook); dark is Herdr's appearance.
export function drawScenePiece(scene, part) {
  const { camera, plan, zones, cat, hour, minute, door, seed, calm, mood: moodName = "day", dark = true } = scene;
  const mood = MOODS[moodName] ?? DAY;
  // Around the room: the appearance's backdrop, which the building's haze fades into.
  const around = dark ? mood.backdrop : LIGHT_BACKDROP;
  const backdrop = part.kind === "world" && part.side === "back" ? around : null;
  const view = enterView(camera), kept = keepable(part) && view.pieces?.get(pieceOf(part));
  const hit = kept && kept.room === roomOf(scene, part);
  let colors = hit ? kept.colors : null, paths = hit ? kept.paths : null;
  if (!hit) {
    const draw = painter(camera, mood, mix(around[0], around[1], 0.55));
    switch (part.kind) {
      case "world": worldPiece(draw, camera, plan, mood, moodName, part.side); break;
      case "floor": floor(draw, camera, plan.W, plan.D, zones, mood); break;
      case "wall": {
        const { W, D } = plan;
        roomWall(draw, part.axis, 0, part.axis === "x" ? D : W, mood, wallPlan(W, D), door, hour, minute, scene.quota, BOARD_LOOK[moodName] ?? BOARD_LOOK.day);
        break;
      }
      case "furniture": furniture(draw, plan, part.name); break;
      case "desk": workstation(draw, part.desk, part.index, seed); break;
      case "seat": seatPiece(draw, part.desk); break;
      case "walker": walkerGeometry(draw, part.walker, calm); break;
      case "cat": if (cat) roomCat(draw, cat, calm); break;
    }
    const paints = draw.paints();
    colors = paints.map((paint) => paint.color);
    paths = paints.map((paint) => nativePath(paint.run));
    if (keepable(part)) {
      if (view.resting) keep(view, scene, part, colors, paths);
      else view.fresh.push(scene, part, colors, paths);
    }
  }
  return render(colors, paths, camera, backdrop);
}
