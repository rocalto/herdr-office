import { test } from "node:test";
import assert from "node:assert/strict";
import { PALETTES, TEXT_PAIRS, MARK_PAIRS, contrast, UI, applyLook, isDark, appearanceWatcher } from "../mods/office/look.js";

test("contrast matches the WCAG worked examples", () => {
  assert.equal(contrast("#000000", "#ffffff").toFixed(1), "21.0");
  assert.equal(contrast("#777777", "#ffffff").toFixed(2), "4.48");
  assert.equal(contrast("#ffffff", "#ffffff"), 1);
});

for (const [mode, ui] of Object.entries(PALETTES)) {
  test(`${mode}: every text pair is at least 4.5:1`, () => {
    for (const [fg, bg] of TEXT_PAIRS) {
      const ratio = contrast(ui[fg], ui[bg]);
      assert.ok(ratio >= 4.5, `${mode} ${fg} ${ui[fg]} on ${bg} ${ui[bg]}: ${ratio.toFixed(2)}:1`);
    }
  });
  test(`${mode}: every status mark is at least 3:1 on what it sits on`, () => {
    for (const [fg, bg] of MARK_PAIRS) {
      const ratio = contrast(ui[fg], ui[bg]);
      assert.ok(ratio >= 3, `${mode} ${fg} ${ui[fg]} on ${bg} ${ui[bg]}: ${ratio.toFixed(2)}:1`);
    }
  });
}

test("the HUD's cards, panel and tags turn dark in the dark appearance", () => {
  for (const role of ["paper", "panel", "tag", "hover", "rail", "queue", "backdrop"])
    assert.ok(contrast(PALETTES.dark[role], "#000000") < 2, `dark ${role} ${PALETTES.dark[role]} is not dark`);
  for (const role of ["paper", "panel", "tag", "hover", "rail", "queue", "backdrop"])
    assert.ok(contrast(PALETTES.light[role], "#ffffff") < 1.5, `light ${role} ${PALETTES.light[role]} is not light`);
});

// Hue (degrees), saturation and lightness of #rrggbb, for the one-alarm rule.
const hsl = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
};

test("red belongs to needs-you: no other role is a saturated red in either appearance", () => {
  const NEEDS_YOU = new Set(["alert", "alertInk", "queueAlert", "queueHead"]);
  for (const [mode, ui] of Object.entries(PALETTES)) for (const [role, c] of Object.entries(ui)) {
    const { h, s, l } = hsl(c.slice(0, 7));
    const red = (h >= 345 || h <= 15) && s >= 0.45 && l >= 0.25 && l <= 0.85;
    if (red) assert.ok(NEEDS_YOU.has(role), `${mode} ${role} ${c} is red`);
  }
  assert.ok(hsl(PALETTES.dark.alert).s > 0.6 && hsl(PALETTES.light.alert).s > 0.6, "alert is still the loud red");
});

test("both appearances name the same roles", () => {
  assert.deepEqual(Object.keys(PALETTES.dark).sort(), Object.keys(PALETTES.light).sort());
});

test("applyLook swaps every role of the shared UI in place", () => {
  const ref = UI;
  applyLook(false);
  assert.equal(UI, ref);
  assert.deepEqual({ ...UI }, PALETTES.light);
  assert.equal(isDark(), false);
  applyLook(true);
  assert.deepEqual({ ...UI }, PALETTES.dark);
  assert.equal(isDark(), true);
});

test("a copy's watcher reports an appearance flip once, and not the first look", () => {
  const seen = appearanceWatcher();
  assert.equal(seen(true), false);
  assert.equal(seen(true), false);
  assert.equal(seen(false), true);
  assert.deepEqual({ ...UI }, PALETTES.light);
  assert.equal(seen(false), false);
  // Another copy sees the same flip even though the shared palette already moved.
  const other = appearanceWatcher();
  other(true);
  assert.equal(seen(true), true);
  assert.equal(other(false), true);
});
