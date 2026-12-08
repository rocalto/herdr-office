// Right-handed room coordinates: x and y are floor tiles, z is height in tiles.
const radians = (degrees) => degrees * Math.PI / 180;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const dot = (v, x, y, z) => v[0] * x + v[1] * y + v[2] * z;
const verticalInsets = (height) => [Math.min(88, height * 0.19), Math.min(66, height * 0.18)];

export const PITCH = Object.freeze([18, 78]);
export const ZOOM = Object.freeze([0.45, 5]); // out far enough to take in the building round the office (world.js)
export const OVERVIEW = Object.freeze({ yaw: 40, pitch: 37, zoom: 1, panX: 0, panY: 0 });

const wrap = (degrees) => (degrees % 360 + 360) % 360;
// The signed turn from a to b the short way round, in (-180, 180].
const turn = (a, b) => { const d = wrap(b - a); return d > 180 ? d - 360 : d; };

export function orbit(state, yaw, pitch) {
  return { ...state, yaw: wrap(state.yaw + yaw), pitch: clamp(state.pitch + pitch, ...PITCH) };
}

export function pan(state, x, y, width, height) {
  return { ...state, panX: clamp(state.panX + x, -width * state.zoom, width * state.zoom),
    panY: clamp(state.panY + y, -height * state.zoom, height * state.zoom) };
}

export function magnify(state, factor, x, y, width, height) {
  const zoom = clamp(state.zoom * factor, ...ZOOM), ratio = zoom / state.zoom;
  const [topInset, bottomInset] = verticalInsets(height);
  const dx = x - width / 2, dy = y - (height + topInset - bottomInset) / 2;
  return pan({ ...state, zoom, panX: 0, panY: 0 }, dx - (dx - state.panX) * ratio, dy - (dy - state.panY) * ratio, width, height);
}

// Film coordinates are in pixels. All room corners are kept in front of the camera when orbiting.
export function project(camera, x, y, z = 0) {
  const dx = x - camera.target[0], dy = y - camera.target[1], dz = z - camera.target[2];
  const depth = camera.distance - dot(camera.view, dx, dy, dz);
  const scale = camera.focal / depth;
  return { x: camera.ox + dot(camera.right, dx, dy, dz) * scale,
    y: camera.oy - dot(camera.up, dx, dy, dz) * scale, depth, scale };
}

// Where the camera stands: project() measures depth back from here along the view.
export function eyeOf({ target, view, distance }) {
  return target.map((t, i) => t + view[i] * distance);
}

export function fitPerspective(plan, width, height, state, focus = null) {
  const theta = radians(state.yaw), phi = radians(state.pitch);
  const x = Math.sin(theta), y = Math.cos(theta), a = Math.cos(phi), b = Math.sin(phi);
  const target = [plan.W / 2, plan.D / 2, 1.2];
  const camera = { width, height, target, view: [x * a, y * a, b], right: [y, -x, 0], up: [-x * b, -y * b, a],
    distance: Math.hypot(plan.W, plan.D, 3) * 0.9 + 2, focal: 1, ox: 0, oy: 0 };
  const corners = [[-0.35, -0.35], [plan.W + 0.35, -0.35], [-0.35, plan.D + 0.35], [plan.W + 0.35, plan.D + 0.35]];
  // Front edges have no walls. Fit the floor slab and the walls on the two visible back edges.
  const bounds = corners.map(([x, y]) => project(camera, x, y, -0.45));
  for (const [x, y] of corners) {
    if ((x < 0 && camera.view[0] > 0) || (y < 0 && camera.view[1] > 0)) bounds.push(project(camera, x, y, 2.7));
    else bounds.push(project(camera, x, y, 1.55));
  }
  const left = Math.min(...bounds.map((p) => p.x)), right = Math.max(...bounds.map((p) => p.x));
  const top = Math.min(...bounds.map((p) => p.y)), bottom = Math.max(...bounds.map((p) => p.y));
  const margin = Math.min(34, width * 0.06);
  const [topInset, bottomInset] = verticalInsets(height);
  camera.focal = Math.min((width - 2 * margin) / (right - left), (height - topInset - bottomInset) / (bottom - top)) * state.zoom;
  const aim = focus ? project(camera, ...focus) : { x: (left + right) * camera.focal / 2, y: (top + bottom) * camera.focal / 2 };
  camera.ox = width / 2 - aim.x + state.panX;
  camera.oy = (height + topInset - bottomInset) / 2 - aim.y + state.panY;
  return camera;
}

// ---- Transitions ----
// A camera state is { yaw, pitch, zoom, panX, panY } plus an optional focus [x, y, z] that
// fitPerspective aims at. Each frame closes a fixed share of the gap per millisecond (first-order
// exponential damping): no overshoot, frame-rate independent, and fast at the start of a move.
// Zoom eases in log space so 1→4 feels as even as 4→1. Yaw takes the short way round.

const TAU_MS = 85; // time constant: about 63% of the way in 85ms, settled in well under a second
const EPS = Object.freeze({ yaw: 0.02, pitch: 0.02, zoom: 0.0005, pan: 0.1, focus: 0.002 });

// Clamp a target into the camera's bounds and wrap its yaw.
function normalise(state) {
  return { ...state, yaw: wrap(state.yaw), pitch: clamp(state.pitch, ...PITCH), zoom: clamp(state.zoom, ...ZOOM) };
}

const inBounds = (s) => s.yaw >= 0 && s.yaw < 360 && s.pitch >= PITCH[0] && s.pitch <= PITCH[1] && s.zoom >= ZOOM[0] && s.zoom <= ZOOM[1];
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const nearFocus = (a, b) => (a == null || b == null) ? a == b : a.every((v, i) => near(v, b[i], EPS.focus));

// True when the camera is close enough to rest on the target: the render loop can stop ticking.
export function isSettled(current, target) {
  return Math.abs(turn(current.yaw, target.yaw)) <= EPS.yaw && near(current.pitch, target.pitch, EPS.pitch)
    && Math.abs(Math.log(current.zoom / target.zoom)) <= EPS.zoom
    && near(current.panX, target.panX, EPS.pan) && near(current.panY, target.panY, EPS.pan)
    && nearFocus(current.focus, target.focus);
}

// One frame of dtMs towards target (clamped into the bounds). Returns the target itself once
// within epsilon (or under reduced motion), and current itself when there is no time to move, so
// callers can compare by identity. One focus point eases to another; a focus that appears or
// disappears switches at once, so give both ends one with anchorFocus.
export function stepCamera(current, target, dtMs, { reduced = false } = {}) {
  target = inBounds(target) ? target : normalise(target);
  if (reduced || isSettled(current, target)) return target;
  if (!(dtMs > 0)) return current;
  const k = 1 - Math.exp(-dtMs / TAU_MS), lerp = (a, b) => a + (b - a) * k;
  const next = { ...current, yaw: wrap(current.yaw + turn(current.yaw, target.yaw) * k), pitch: lerp(current.pitch, target.pitch),
    zoom: Math.exp(lerp(Math.log(current.zoom), Math.log(target.zoom))), panX: lerp(current.panX, target.panX), panY: lerp(current.panY, target.panY) };
  if (current.focus && target.focus) next.focus = current.focus.map((v, i) => lerp(v, target.focus[i]));
  else if (target.focus) next.focus = target.focus;
  else delete next.focus;
  return isSettled(next, target) ? target : next;
}

// The state with a focus that frames the picture exactly as fitPerspective does without one: the
// point on the plane through the room's centre, square to the view, that sits at the aim.
// Pin both ends of a move with it and the aim eases instead of jumping. Kept as is if it has a focus.
export function anchorFocus(plan, width, height, state) {
  if (state.focus) return state;
  const c = fitPerspective(plan, width, height, { ...state, panX: 0, panY: 0 }), [topInset, bottomInset] = verticalInsets(height);
  const sx = (width / 2 - c.ox) * c.distance / c.focal, sy = ((height + topInset - bottomInset) / 2 - c.oy) * c.distance / c.focal;
  return { ...state, focus: c.target.map((t, i) => t + c.right[i] * sx - c.up[i] * sy) };
}

// A transition from where the camera is to a clamped target. Step it with
// t.current = stepCamera(t.current, t.target, dt, { reduced }) until isSettled(t.current, t.target).
export function createTransition(from, to, { reduced = false } = {}) {
  const target = normalise(to);
  return { current: reduced ? target : { ...from }, target };
}

// ---- Presets ----
// They keep the user's yaw (the room shouldn't swing round under a click), drop any pan, and aim
// at a point. The pitch ranges keep a close view from skimming the floor or looking straight down.
const preset = (state, [low, high], zoom, focus) =>
  normalise({ yaw: state.yaw, pitch: clamp(state.pitch, low, high), zoom, panX: 0, panY: 0, focus });

export function deskFocus(state, seat) {
  return preset(state, [32, 64], 2.6, [...seat]);
}

// Frame one zone: zoom by the share of the room it fills (its depth plus the aisle in front),
// with some air (0.85), never as tight as a desk and always closer than the overview.
export function zoneOverview(state, zone, plan) {
  const share = Math.max(zone.w / plan.W, (zone.d + 1) / plan.D);
  return preset(state, [26, 70], clamp(0.85 / share, 1.3, 2.2), zoneAim(zone));
}

// The middle of a zone's carpet, at desk height.
export const zoneAim = (zone) => [zone.x + zone.w / 2, zone.y + zone.d / 2, 0.6];

// A desk preset aims at the worker's head above the seat (iso.js seatOf).
export const seatAim = (seat) => [seat.x, seat.y, 0.8];

// ---- Driving the view ----
// The 3D room draws view.current and eases it towards view.target, one advance per frame.
// view.release, when set, is a focus-free state framed like target: it is taken once the move
// ends, so a fitted room goes back to framing its whole floor as it turns.

// Where the view is going: release when it has one, else target.
export const destination = (view) => view.release ?? view.target;

// True when the view is not moving: a caller can stop ticking.
export const resting = (view) => view.current === view.target;

// A view whose move has just ended rests on its target, or on release when it has one.
const landed = (view) => view.current !== view.target ? view
  : view.release ? { current: view.release, target: view.release } : { current: view.target, target: view.target };

// Start a move to `to`. When either end aims at a point, both are pinned with anchor
// (s => anchorFocus(plan, width, height, s)) so the aim eases instead of jumping.
export function moveTo(view, to, { anchor = (s) => s, reduced = false } = {}) {
  let from = view.current, release = null;
  if (from.focus || to.focus) {
    from = anchor(from);
    if (!to.focus) { release = to; to = anchor(to); }
  }
  return landed({ ...createTransition(from, to, { reduced }), release });
}

// A key press: change where the camera is going (so presses add up), not where it is.
export function nudge(view, change, options) {
  return moveTo(view, change(destination(view)), options);
}

// A drag, the wheel or a pinch: change where the camera is at once, so the hand never waits on an
// ease. A Fit in flight carries on with the change applied to where it lands.
export function grab(view, change, options) {
  const current = change(view.current);
  return view.release ? moveTo({ current }, change(view.release), options) : { current, target: current };
}

// The desk or zone being followed moved (the floor plan was refitted): aim the move at its new
// place. The same aim hands the view back as is.
export function aimAt(view, focus) {
  if (view.target.focus && nearFocus(view.target.focus, focus)) return view;
  return landed({ current: view.current, target: { ...view.target, focus }, release: null });
}

// One frame. A resting view comes back as is, so a caller can stop ticking on identity.
export function advance(view, dtMs, { reduced = false } = {}) {
  if (resting(view)) return view;
  return landed({ ...view, current: stepCamera(view.current, view.target, dtMs, { reduced }) });
}
