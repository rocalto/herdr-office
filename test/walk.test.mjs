// The walkers' steps (walk.js) and the seeded chance behind a worker's look (seeded.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedOf, seeded, oneOf, weighted, carpetColours } from "../mods/office/seeded.js";
import { LOOK_AGAIN_MS, PATIENCE, waypoint, spotTaken, othersAhead, stepAlong, stepTrip, stayMs, OUTINGS, chooseOuting, catPauseMs } from "../mods/office/walk.js";

// A stream that hands out the given numbers in turn, then repeats the last.
const stream = (...values) => { let i = 0; return () => values[Math.min(i++, values.length - 1)]; };
const path = (...xs) => xs.map((x) => ({ x, y: 2, ms: 500, facing: "front" }));
const free = () => false, taken = () => true;

test("seedOf is FNV-1a: the published 32-bit test values", () => {
  assert.equal(seedOf(""), 0x811c9dc5);
  assert.equal(seedOf("a"), 0xe40c292c);
  assert.equal(seedOf("foobar"), 0xbf9cf968);
});

test("seeded gives the same stream for the same seed, in [0, 1), and another for another seed", () => {
  const a = seeded(seedOf("w1")), b = seeded(seedOf("w1")), c = seeded(seedOf("w2"));
  const as = Array.from({ length: 200 }, a), bs = Array.from({ length: 200 }, b), cs = Array.from({ length: 200 }, c);
  assert.deepEqual(as, bs);
  assert.notDeepEqual(as, cs);
  assert.ok(as.every((v) => v >= 0 && v < 1));
  // Spread over the range, not stuck in a corner of it.
  assert.ok(Math.min(...as) < 0.05 && Math.max(...as) > 0.95);
});

test("oneOf picks by the next number, and never past the end", () => {
  assert.equal(oneOf(stream(0), ["a", "b", "c"]), "a");
  assert.equal(oneOf(stream(0.5), ["a", "b", "c"]), "b");
  assert.equal(oneOf(stream(0.999999), ["a", "b", "c"]), "c");
  assert.equal(oneOf(stream(1), ["a", "b", "c"]), "c");
});

test("weighted picks each key as often as its weight", () => {
  const weights = [["a", 1], ["b", 3]];
  assert.equal(weighted(stream(0), weights), "a");
  assert.equal(weighted(stream(0.24), weights), "a");
  assert.equal(weighted(stream(0.25), weights), "b");
  assert.equal(weighted(stream(0.99), weights), "b");
  assert.equal(weighted(stream(0.5), []), null);
  const random = seeded(7), counts = { a: 0, b: 0 };
  for (let i = 0; i < 4000; i++) counts[weighted(random, weights)]++;
  assert.ok(Math.abs(counts.b / counts.a - 3) < 0.4, JSON.stringify(counts));
});

test("carpetColours: a zone keeps its colour by its key, and two neighbours never share one", () => {
  const keys = Array.from({ length: 40 }, (_, i) => `s:space-${i}`);
  const colours = carpetColours(keys, 8);
  assert.ok(colours.every((c) => Number.isInteger(c) && c >= 0 && c < 8));
  colours.forEach((c, i) => { if (i) assert.notEqual(c, colours[i - 1]); });
  // The first zone's colour is its own, whoever follows it.
  assert.equal(carpetColours([keys[0]], 8)[0], colours[0]);
  assert.equal(colours[0], seedOf(keys[0]) % 8);
  // Two zones that would share a colour: the second moves one on.
  const twin = keys.find((k, i) => i && seedOf(k) % 8 === seedOf(keys[0]) % 8);
  assert.deepEqual(carpetColours([keys[0], twin], 8), [colours[0], (colours[0] + 1) % 8]);
  assert.deepEqual(carpetColours(["a", "b"], 1), [0, 0]);
  assert.deepEqual(carpetColours([], 8), []);
});

test("spotTaken: the same spot is within a third of a cell on both axes", () => {
  const p = { x: 4, y: 2 };
  assert.equal(spotTaken(p, [{ x: 4.3, y: 2.3 }]), true);
  assert.equal(spotTaken(p, [{ x: 4.4, y: 2 }]), false);
  assert.equal(spotTaken(p, [{ x: 4, y: 2.4 }]), false);
  assert.equal(spotTaken(p, [null, undefined]), false);
  assert.equal(spotTaken(p, []), false);
});

test("othersAhead: a worker minds the cat and the other workers, but not themselves or someone still at the door", () => {
  const trips = {
    me: { phase: "out", path: path(1, 2), i: 0 },
    you: { phase: "home", path: path(5, 6), i: 1 },
    newcomer: { phase: "arrive", path: path(9), i: 0 },
  };
  const cat = { path: path(7), i: 0 };
  assert.deepEqual(othersAhead("me", trips, cat).map((p) => p.x), [7, 6]);
  // The cat minds every worker past the door, and not itself.
  assert.deepEqual(othersAhead("cat", trips, cat).map((p) => p.x), [1, 6]);
  // A cat that has not set out yet is nowhere in particular.
  assert.deepEqual(othersAhead("me", {}, { path: null, i: 0 }), [null]);
  assert.equal(waypoint(null), null);
});

test("stepAlong walks on to the next waypoint, timed by its leg", () => {
  const m = { path: path(1, 2, 3), i: 0, until: 0 };
  assert.equal(stepAlong(m, 1000, free, 6), "moved");
  assert.deepEqual([m.i, m.startedAt, m.until, m.wait], [1, 1000, 1500, 0]);
  assert.equal(stepAlong(m, 1500, free, 6), "moved");
  assert.equal(stepAlong(m, 2000, free, 6), "arrived");
  assert.equal(m.i, 2);
  assert.equal(stepAlong({ path: null, i: 0 }, 0, free, 6), "arrived");
});

test("stepAlong holds while the way is taken, looks again a moment later, and walks on once patience runs out", () => {
  const m = { path: path(1, 2), i: 0, until: 0 };
  let now = 0;
  for (let look = 1; look <= 3; look++) {
    assert.equal(stepAlong(m, now, taken, 3), "held");
    assert.deepEqual([m.i, m.wait, m.until], [0, look, now + LOOK_AGAIN_MS]);
    now = m.until;
  }
  assert.equal(stepAlong(m, now, taken, 3), "moved");
  assert.deepEqual([m.i, m.wait], [1, 0]);
  // The way clearing lets it through at once, and the count starts over.
  const n = { path: path(1, 2, 3), i: 0, wait: 2 };
  assert.equal(stepAlong(n, 0, free, 3), "moved");
  assert.equal(n.wait, 0);
  assert.ok(PATIENCE.cat > PATIENCE.worker, "the cat gives way for longer than a worker does");
});

test("stepAlong asks about the waypoint ahead, not the one the mover is on", () => {
  const m = { path: path(1, 2, 3), i: 0 }, asked = [];
  stepAlong(m, 0, (p) => { asked.push(p.x); return false; }, 6);
  assert.deepEqual(asked, [2]);
});

test("a trip goes out, stays, turns for home and is done", () => {
  const trip = { phase: "out", path: path(1, 2), i: 0, until: 0 };
  assert.equal(stepTrip(trip, 0, free), "moved");
  assert.equal(stepTrip(trip, 500, free, stream(0.5)), "stay");
  assert.equal(trip.phase, "stay");
  assert.equal(trip.until, 500 + stayMs(stream(0.5)));
  assert.equal(stepTrip(trip, trip.until, free), "turn");
  // The caller plans the way back; at its end the trip is done.
  Object.assign(trip, { phase: "home", path: path(2, 1), i: 0 });
  assert.equal(stepTrip(trip, 9000, free), "moved");
  assert.equal(stepTrip(trip, 9500, free), "done");
});

test("a trip that fixes its stay stays exactly that long, and a stay is 4 to 10 s otherwise", () => {
  const trip = { phase: "out", path: path(1), i: 0, stay: 2000 };
  assert.equal(stepTrip(trip, 100, free), "stay");
  assert.equal(trip.until, 2100);
  assert.equal(stayMs(stream(0)), 4000);
  assert.ok(stayMs(stream(0.999999)) < 10000);
});

test("a newcomer leaves the door for their desk, and is then walking home", () => {
  const trip = { phase: "arrive", path: path(0, 1, 2), i: 0, until: 0 };
  assert.equal(stepTrip(trip, 700, free), "moved");
  assert.equal(trip.phase, "home");
  assert.equal(stepTrip(trip, 1200, free), "moved");
  assert.equal(stepTrip(trip, 1700, free), "done");
  // Held at the door, they are still arriving.
  const held = { phase: "arrive", path: path(0, 1), i: 0 };
  assert.equal(stepTrip(held, 0, taken), "held");
  assert.equal(held.phase, "arrive");
});

const idle = (address) => ({ address, status: "idle" }), done = (address) => ({ address, status: "done" });

test("chooseOuting: most seconds nobody gets up", () => {
  assert.equal(chooseOuting([idle("a"), idle("b")], stream(0.5)), null);
  assert.equal(chooseOuting([], stream(0)), null);
  // A worker in any other state never feels like a walk.
  assert.equal(chooseOuting([{ address: "w", status: "working" }], stream(0)), null);
});

test("chooseOuting: an idle worker is twice as restless as a finished one, and the demo is livelier", () => {
  assert.ok(chooseOuting([idle("a")], stream(0.02, 0)));
  assert.equal(chooseOuting([done("a")], stream(0.02, 0)), null);
  assert.ok(chooseOuting([done("a")], stream(0.01, 0)));
  assert.ok(chooseOuting([done("a")], stream(0.02, 0), { eager: 4 }));
});

test("chooseOuting: a chat is with a colleague at their desk, and alone in the room there is none", () => {
  const spots = new Set();
  const random = seeded(11);
  for (let i = 0; i < 3000; i++) {
    const outing = chooseOuting([idle("solo")], random, { eager: 40 });
    if (outing) spots.add(outing.spot.key);
  }
  assert.ok(!spots.has("chat"));
  assert.deepEqual([...spots].sort(), OUTINGS.map(([k]) => k).filter((k) => k !== "chat").sort());

  const pair = [idle("a"), idle("b")];
  let chats = 0;
  for (let i = 0; i < 3000; i++) {
    const outing = chooseOuting(pair, random, { eager: 40 });
    if (!outing) continue;
    const { who, spot } = outing;
    assert.ok(spot.jx >= -1 && spot.jx < 1 && spot.fx >= 0 && spot.fx < 1 && spot.fy >= 0 && spot.fy < 1);
    if (spot.key !== "chat") { assert.equal(spot.other, null); continue; }
    chats++;
    assert.notEqual(spot.other, who.address);
    assert.ok(pair.some((a) => a.address === spot.other));
  }
  assert.ok(chats > 0);
});

test("the cat sits a while one time in three, and otherwise only pauses", () => {
  assert.equal(catPauseMs(stream(0, 0)), 10000);
  assert.ok(catPauseMs(stream(0.2, 0.999999)) < 25000);
  assert.equal(catPauseMs(stream(0.5, 0)), 1500);
  assert.ok(catPauseMs(stream(0.9, 0.999999)) < 4000);
});
