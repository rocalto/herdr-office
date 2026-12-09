// What a seated worker is doing at their desk from one moment to the next, as plain numbers scene.js
// draws (worker). Import-free apart from seeded.js, so Node can test it.
//
// A pose is { act, lift, yaw, wave, stretch, breath, z, scroll, moving, key }:
//   act      "type" or "think" (working), "wave" (needs you), "rest", "look", "phone" or "stretch"
//            (idle), "lounge" (done), "sleep" (idle or done long enough to nod off)
//   lift     [left, right]: how far each hand is up off the keys (0 to 1)
//   yaw      the head's turn, in radians (+ toward the worker's right)
//   wave     the raised hand's sway (-1 to 1); stretch: arms from rest (0) to overhead (1)
//   breath   a sleeper's chest (-1 to 1); z: how far the sleeper's Zs have risen (0 to 1)
//   scroll   which page of code the screen shows while they type
//   moving   whether the pose changes again within a frame or two, so the room needs frames for it
//   key      the pose in a word, for the desk's piece key: the desk is redrawn only when it changes
// Every number is stepped, so a pose holds still between the steps and the key repeats.

// How often a moving pose is looked at: five frames a second, enough to read as typing or a wave.
export const POSE_MS = 200;
// Poses move only with the camera zoomed in this far (camera.js: the overview is 1, a zone 1.3 to
// 2.2, a desk 2.6). Further out, everyone holds their status's resting pose, and the room repaints
// only for walkers.
export const POSE_ZOOM = 1.3;
// Idle this long and a worker nods off; done, twice as long. Each worker adds up to two minutes of
// their own, so a quiet room does not fall asleep all at once.
export const DOZE_MS = 5 * 60_000;

// A number in [0, 1) from two integers, the same every time (a small integer hash).
function noise(a, b) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}
const step = (v, by) => Math.round(v / by) * by;
const wave = (t, period) => Math.sin((t / period) * Math.PI * 2);

// How long this worker can sit before nodding off, by their seed.
export const dozeAfter = (seed) => DOZE_MS + (seed % 120) * 1000;

// Whether a worker with this status, held for sinceMs (null: unknown), is asleep at their desk.
export function asleep(status, sinceMs, seed = 0) {
  if (sinceMs == null) return false;
  if (status === "idle") return sinceMs >= dozeAfter(seed);
  if (status === "done") return sinceMs >= 2 * dozeAfter(seed);
  return false;
}

// Idle and done workers pick something to do for each stretch of SPELL_MS, by their seed.
const SPELL_MS = 6000;
const IDLE_ACTS = [["rest", 4], ["look", 3], ["phone", 3], ["stretch", 1]];
const DONE_ACTS = [["lounge", 7], ["look", 3]];
function pick(acts, r) {
  const total = acts.reduce((sum, [, w]) => sum + w, 0);
  let left = r * total;
  for (const [act, w] of acts) if ((left -= w) < 0) return act;
  return acts.at(-1)[0];
}

function finish(pose) {
  const out = { act: "rest", lift: [0, 0], yaw: 0, wave: 0, stretch: 0, breath: 0, z: 0, scroll: 0, moving: false, ...pose };
  out.key = [out.act, ...out.lift, out.yaw, out.wave, out.stretch, out.breath, out.z, out.scroll].map((v) => typeof v === "number" ? +v.toFixed(3) : v).join(":");
  return out;
}

// The pose of a seated worker with `status`, held for `sinceMs`, at `now`. `seed` keeps each worker
// on their own rhythm. `still` (reduced motion, or the room too far away to see hands) gives the
// status's resting pose, which never moves: a sleeper still sleeps, with their Zs held mid-air.
export function seatedPose({ status, sinceMs = null, now = 0, seed = 0, still = false }) {
  const sleeping = asleep(status, sinceMs, seed);
  if (still) {
    if (sleeping) return finish({ act: "sleep", z: 0.5 });
    return finish({ act: status === "working" ? "type" : status === "blocked" ? "wave" : status === "done" ? "lounge" : "rest" });
  }
  const t = now + (seed % 9973) * 37; // the worker's own clock, out of step with their neighbours'
  if (sleeping) {
    // Slow breaths, and a Z rising every 2.4 s.
    return finish({ act: "sleep", breath: step(wave(t, 4200), 0.25), z: step((t % 2400) / 2400, 0.05), moving: true });
  }
  if (status === "working") {
    // Bursts of typing, then a moment's thought with a hand to the chin.
    const cycle = t % 9000;
    if (cycle >= 6500) return finish({ act: "think", yaw: noise(Math.floor(t / 9000), seed) < 0.5 ? -0.2 : 0.2, scroll: Math.floor((t - cycle + 6500) / 700) % 5 });
    const f = Math.floor(t / POSE_MS), hand = f % 2;
    const tap = noise(f, seed) < 0.8 ? step(0.5 + noise(f, seed + 1) * 0.5, 0.25) : 0;
    const lift = hand ? [0, tap] : [tap, 0];
    return finish({ act: "type", lift, scroll: Math.floor(t / 700) % 5, moving: true });
  }
  if (status === "blocked") {
    // A hand up, waving for 2.4 s in every 4.
    const cycle = t % 4000;
    return cycle < 2400 ? finish({ act: "wave", wave: step(wave(cycle, 600), 0.25), moving: true }) : finish({ act: "wave" });
  }
  const spell = Math.floor(t / SPELL_MS), into = (t % SPELL_MS) / SPELL_MS;
  const act = pick(status === "done" ? DONE_ACTS : IDLE_ACTS, noise(spell, seed));
  if (act === "look") return finish({ act, yaw: step(wave(into * SPELL_MS, SPELL_MS) * 0.6, 0.1), moving: true });
  if (act === "stretch") return finish({ act, stretch: step(Math.sin(into * Math.PI), 0.1), moving: true });
  return finish({ act });
}
