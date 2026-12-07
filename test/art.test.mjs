// The sprites as the room loads them: the SVGs and the anchor table that art/build.mjs writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SPRITES } from "../mods/office/art/sprites.js";

const ART = join(dirname(fileURLToPath(import.meta.url)), "..", "mods", "office", "art");
const files = readdirSync(ART).filter((f) => f.endsWith(".svg"));
const svg = Object.fromEntries(files.map((f) => [f.slice(0, -4), readFileSync(join(ART, f), "utf8")]));

test("every number in a sprite is written with at most two decimals", () => {
  for (const [name, s] of Object.entries(svg)) {
    const noisy = s.match(/-?\d+\.\d{3,}/g);
    assert.equal(noisy, null, `${name}: ${noisy?.slice(0, 3)}`);
  }
});

// Open strokes (rules, limbs, ticks) end and turn the same way everywhere: rounded.
test("every open stroke has round caps and joins", () => {
  for (const [name, s] of Object.entries(svg)) {
    const open = s.match(/<(line|polyline|path)\b[^>]*>/g)?.filter((el) => / stroke="(?!none)/.test(el) && (el.startsWith("<line") || el.includes('fill="none"'))) ?? [];
    for (const el of open) {
      assert.match(el, /stroke-linecap="round"/, `${name}: ${el}`);
      if (!el.startsWith("<line")) assert.match(el, /stroke-linejoin="round"/, `${name}: ${el}`);
    }
  }
});

// A filled shape with an outline (the badge, the thought bubble) keeps the whole outline outside
// its fill, so the shape reads at its drawn size and a thin outline never eats into a glyph.
test("every outlined shape paints its stroke under the fill", () => {
  let outlined = 0;
  for (const [name, s] of Object.entries(svg)) {
    for (const el of s.match(/<(path|ellipse|circle|rect|polygon)\b[^>]*>/g) ?? []) {
      if (!/ stroke="(?!none)/.test(el) || / fill="none"/.test(el)) continue;
      outlined++;
      assert.match(el, /paint-order="stroke"/, `${name}: ${el}`);
    }
  }
  assert.ok(outlined >= 4, "the badge and the bubble are outlined");
});

// Colour is not the only cue: every lit screen carries a mark (code, "!", a tick, a prompt) that
// shows in greyscale and with the room's motion off, and an empty desk's screen carries none.
const marks = (name) => (svg[name].match(/<(polygon|polyline|path|line|rect|ellipse)\b[^>]*>/g) ?? []).slice(1)
  .filter((el) => { const op = el.match(/ opacity="([\d.]+)"/); return !op || +op[1] >= 0.5; });
test("each worker state's screen has a mark of its own, and an empty desk's has none", () => {
  for (const state of ["working", "blocked", "done", "idle"]) assert.ok(marks(`screen-${state}`).length > 0, state);
  assert.equal(marks("screen-off").length, 0);
});

// With the motion off nothing bobs or pulses, so a seated worker's outline alone says their state:
// hands at the keyboard (working), a mug at the face (idle), hands behind the head (done), a hand
// up over the head (blocked). The highest hand of each pose sits well apart from the others'.
const highestHand = (pose) => Math.min(...svg[`${pose}-shirt`].match(/<path d="M[^"]*" fill="none"/g)
  .map((el) => +el.match(/(-?[\d.]+)" fill/)[1]));
test("the seated states' outlines differ: each raises its highest hand to its own height", () => {
  const h = ["sit-work", "sit-idle", "sit-done", "sit-ask"].map(highestHand);
  for (let i = 1; i < h.length; i++) assert.ok(h[i - 1] - h[i] >= 6, `${h}`);
  assert.ok(h[0] > -42, "a working worker's hands stay down at the keyboard");
  assert.ok(h[1] <= -52, "an idle worker lifts the mug to their face, above the shoulders");
  assert.ok(h[3] < -66, "a blocked worker's hand is up over their head");
});

// Shading on a worker is a translucent shadow over their tinted clothes, never a hard dark line.
test("every shading stroke on a worker is translucent", () => {
  for (const [name, s] of Object.entries(svg)) {
    if (!name.endsWith("-ink")) continue;
    for (const el of s.match(/<path\b[^>]*stroke="#1a1008"[^>]*>/g) ?? []) assert.match(el, / opacity="0\.\d+"/, `${name}: ${el}`);
  }
});

// The Classic view lights the room for dusk and night with lit copies of each full-colour sprite
// (art/dusk, art/night), so the room's own colours change rather than a film laid over it.
test("every full-colour sprite has a dusk and a night copy, lit by shadeRoom", async () => {
  const { shadeSvg, isMaskSprite, ROOM_LIGHT } = await import("../mods/office/roomlight.js");
  for (const mood of Object.keys(ROOM_LIGHT)) {
    const dir = join(ART, mood), lit = readdirSync(dir).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)).sort();
    assert.deepEqual(lit, Object.keys(svg).filter((n) => !isMaskSprite(n)).sort(), mood);
    for (const name of lit) assert.equal(readFileSync(join(dir, `${name}.svg`), "utf8"), shadeSvg(svg[name], mood), `${mood}/${name}`);
  }
  // A lit copy differs from the daylight one: the night floor is darker, not the same file.
  assert.notEqual(readFileSync(join(ART, "night", "floor-0.svg"), "utf8"), svg["floor-0"]);
});

test("every mask sprite is one flat colour, so the room can light the colour it is filled with", async () => {
  const { isMaskSprite } = await import("../mods/office/roomlight.js");
  for (const [name, s] of Object.entries(svg)) if (isMaskSprite(name))
    assert.deepEqual([...new Set(s.match(/(fill|stroke)="#[0-9a-f]+"/gi) ?? [])].map((m) => m.split('"')[1]).filter((c) => c !== "#000"), [], name);
});
