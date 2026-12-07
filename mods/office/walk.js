// How the office's walkers get about, as plain steps over plain records: main.js owns the trips, the
// cat and the clock, and asks here what happens next. Import-free apart from seeded.js, so Node can
// test it.
//
// A mover is a worker's trip or the cat: { path, i, startedAt, until, wait }. `path` is a list of
// waypoints { x, y, ms, facing } in grid cells (iso.js route), `i` the waypoint it is walking to or
// standing on, and `until` when it is next looked at.
//
// A trip also has a phase:
//   "arrive"  a new worker at the door, about to walk to their desk
//   "out"     walking to a spot (the cooler, the coffee, a window, a colleague…)
//   "stay"    standing at the spot
//   "home"    walking back to their desk
import { oneOf, weighted } from "./seeded.js";

export const LOOK_AGAIN_MS = 250; // a mover whose way is taken looks again this much later
export const PATIENCE = { worker: 6, cat: 8 }; // looks in a row a mover holds for, before walking on anyway
const SAME_SPOT = 0.35; // cells: two waypoints closer than this on both axes are the same spot

// The waypoint a mover is at or heading for (null before its first walk).
export const waypoint = (mover) => mover?.path?.[mover.i] ?? null;

// Whether `point` is where one of `others` (waypoints, nulls skipped) already is.
export function spotTaken(point, others) {
  return others.some((o) => o != null && Math.abs(o.x - point.x) < SAME_SPOT && Math.abs(o.y - point.y) < SAME_SPOT);
}

// Everyone else's waypoint, for `self` ("cat" or a worker's address): the cat's, and each other
// trip's once its worker is through the door. Two workers arriving together share the doorway.
export function othersAhead(self, trips, cat) {
  const points = self === "cat" ? [] : [waypoint(cat)];
  for (const [address, trip] of Object.entries(trips)) {
    if (address !== self && trip.phase !== "arrive") points.push(waypoint(trip));
  }
  return points;
}

// One look at a mover whose wait is over: it walks on to its next waypoint, or holds where it is
// while that waypoint is taken, for at most `patience` looks in a row.
//   "held"     waiting for the way to clear
//   "moved"    on its next leg (i, startedAt and until are set for it)
//   "arrived"  no waypoint left: it stands on its last one, or has no path at all
export function stepAlong(mover, now, isTaken, patience) {
  const next = mover.path?.[mover.i + 1];
  if (!next) return "arrived";
  const held = mover.wait ?? 0;
  if (held < patience && isTaken(next)) {
    mover.wait = held + 1;
    mover.until = now + LOOK_AGAIN_MS;
    return "held";
  }
  mover.wait = 0;
  mover.i += 1;
  mover.startedAt = now;
  mover.until = now + next.ms;
  return "moved";
}

// How long a worker stays at a spot: 4 to 10 s.
export const stayMs = (random) => 4000 + random() * 6000;

// One look at a trip whose wait is over. "held" and "moved" are stepAlong's. At the end of a path:
//   "stay"  it reached its spot and stays (trip.stay ms when the trip fixes it, else stayMs)
//   "turn"  its stay is over: the caller plans the way back to the desk
//   "done"  it is back at the desk: the caller drops the trip
export function stepTrip(trip, now, isTaken, random = Math.random) {
  const step = stepAlong(trip, now, isTaken, PATIENCE.worker);
  if (step === "moved" && trip.phase === "arrive") trip.phase = "home";
  if (step !== "arrived") return step;
  if (trip.phase === "stay") return "turn";
  if (trip.phase !== "out") return "done";
  trip.phase = "stay";
  trip.until = now + (trip.stay ?? stayMs(random));
  return "stay";
}

// Where an outing can go, and how likely each is beside the others.
export const OUTINGS = [["cooler", 2], ["coffee", 2], ["floor", 2], ["chat", 2], ["window", 1], ["board", 1], ["books", 1], ["door", 1], ["plant", 1]];
// The chance, each second, that a seated worker feels like a walk. One who has finished sits tighter.
const RESTLESS = { idle: 0.03, done: 0.015 };

// Who gets up this second, and for where: { who, spot }, or null when nobody does. `seated` are the
// workers free to walk and at their desks; `eager` multiplies everyone's chance (the demo is livelier).
// A chat needs a colleague at their desk, so alone in the room it is never drawn.
export function chooseOuting(seated, random = Math.random, { eager = 1 } = {}) {
  const keen = seated.filter((a) => random() < (RESTLESS[a.status] ?? 0) * eager);
  if (!keen.length) return null;
  const who = oneOf(random, keen), colleagues = seated.filter((a) => a.address !== who.address);
  const key = weighted(random, OUTINGS.filter(([spot]) => spot !== "chat" || colleagues.length > 0));
  const other = key === "chat" ? oneOf(random, colleagues).address : null;
  return { who, spot: { key, other, jx: random() * 2 - 1, fx: random(), fy: random() } };
}

// How long the cat sits once it gets somewhere: one time in three a proper sit of 10 to 25 s, else a
// pause of 1.5 to 4 s before it is off again.
export const catPauseMs = (random) => (random() < 1 / 3 ? 10000 + random() * 15000 : 1500 + random() * 2500);
