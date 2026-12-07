import { test } from "node:test";
import assert from "node:assert/strict";
import { severity, formatCountdown, clampPct, parseUsage, wallBars, usageAt, BOARD_LOOK } from "../mods/office/usage.js";
import { contrast } from "../mods/office/look.js";

test("severity: healthy above 25%, low from 25% down to 11%, critical at 10% and below", () => {
  assert.equal(severity(100), "ok");
  assert.equal(severity(26), "ok");
  assert.equal(severity(25), "low");
  assert.equal(severity(11), "low");
  assert.equal(severity(10), "critical");
  assert.equal(severity(0), "critical");
});

test("formatCountdown: whole hours and minutes, or Quota available when nothing is left to wait", () => {
  assert.equal(formatCountdown(162 * 3600 + 27 * 60), "162h 27m");
  assert.equal(formatCountdown(4 * 3600 + 27 * 60 + 59), "4h 27m");
  assert.equal(formatCountdown(27 * 60), "27m");
  assert.equal(formatCountdown(30), "1m");
  assert.equal(formatCountdown(0), "Quota available");
  assert.equal(formatCountdown(-5), "Quota available");
  for (const bad of [null, undefined, NaN, Infinity, "soon", {}]) assert.equal(formatCountdown(bad), "Quota available");
});

test("clampPct: keeps 0 to 100, null for anything that is not a number", () => {
  assert.equal(clampPct(42.5), 42.5);
  assert.equal(clampPct(-3), 0);
  assert.equal(clampPct(140), 100);
  assert.equal(clampPct("37"), 37);
  for (const bad of [null, undefined, NaN, "lots", {}, [], Infinity]) assert.equal(clampPct(bad), null);
});

test("severity: a missing percentage is unknown, not healthy; out of range is clamped first", () => {
  assert.equal(severity(null), "unknown");
  assert.equal(severity(NaN), "unknown");
  assert.equal(severity(Infinity), "unknown");
  assert.equal(severity(-5), "critical");
  assert.equal(severity(250), "ok");
});

test("parseUsage: reads groups with weekly and five-hour windows, clamped", () => {
  const snap = parseUsage({
    updatedAt: "2026-12-02T12:00:00Z", error: null,
    groups: [{ id: "large", label: "Large", models: ["a-1", "a-2"],
      weekly: { remainingPct: 120, resetsInSec: 3600 }, fiveHour: { remainingPct: -4, resetsInSec: 0 } }],
  });
  assert.deepEqual(snap, {
    updatedAt: "2026-12-02T12:00:00Z", error: null,
    groups: [{ id: "large", label: "Large", models: ["a-1", "a-2"],
      weekly: { remainingPct: 100, resetsInSec: 3600 }, fiveHour: { remainingPct: 0, resetsInSec: 0 } }],
  });
});

test("parseUsage: accepts JSON text", () => {
  const snap = parseUsage('{"groups":[{"id":"g","weekly":{"remainingPct":50,"resetsInSec":10}}]}');
  assert.equal(snap.groups[0].weekly.remainingPct, 50);
  assert.equal(snap.groups[0].label, "g");
  assert.equal(snap.groups[0].fiveHour, null);
});

test("parseUsage: never throws; bad input gives an empty snapshot with an error", () => {
  for (const bad of [undefined, null, 42, "not json", "[]", [], { groups: "x" }, { groups: [null, 3, "x"] }]) {
    const snap = parseUsage(bad);
    assert.deepEqual(snap.groups, []);
    assert.equal(typeof snap.error, "string");
  }
});

test("parseUsage: drops what it cannot read inside a group and keeps the rest", () => {
  const snap = parseUsage({ updatedAt: 7, error: 3, groups: [
    { id: 5, label: ["no"], models: "x", weekly: { remainingPct: "half", resetsInSec: "soon" }, fiveHour: { remainingPct: 30, resetsInSec: -9 } },
    { label: "No id", weekly: { remainingPct: 10 } },
  ] });
  assert.deepEqual(snap.groups, [
    { id: "group-1", label: "group-1", models: [], weekly: { remainingPct: null, resetsInSec: null }, fiveHour: { remainingPct: 30, resetsInSec: 0 } },
    { id: "group-2", label: "No id", models: [], weekly: { remainingPct: 10, resetsInSec: null }, fiveHour: null },
  ]);
  assert.equal(snap.updatedAt, null);
  assert.equal(snap.error, null);
});

const snapshot = parseUsage({ groups: [
  { id: "large", label: "Large", weekly: { remainingPct: 62, resetsInSec: 584820 }, fiveHour: { remainingPct: 8, resetsInSec: 16020 } },
  { id: "small", label: "Small", weekly: { remainingPct: 21, resetsInSec: 3600 }, fiveHour: { remainingPct: 100, resetsInSec: 0 } },
] });

test("wallBars: a Weekly and a Five-Hour bar per group, as long as what is left", () => {
  const rows = wallBars(snapshot);
  assert.deepEqual(rows.map((r) => r.label), ["Large", "Small"]);
  assert.deepEqual(rows[0].bars.map((b) => [b.name, b.fill, b.severity]), [["Weekly", 0.62, "ok"], ["Five-Hour", 0.08, "critical"]]);
  assert.deepEqual(rows[1].bars.map((b) => [b.name, b.fill, b.severity]), [["Weekly", 0.21, "low"], ["Five-Hour", 1, "ok"]]);
});

test("wallBars: the wall's text says low and critical in words, with when the bar refills", () => {
  const [large, small] = wallBars(snapshot);
  assert.equal(large.text, "Large · Weekly 62% · 5h 8% critical, 4h 27m");
  assert.deepEqual(large.bars.map((b) => b.warn), [false, true]);
  assert.deepEqual(small.bars.map((b) => b.warn), [true, false]);
  assert.equal(small.text, "Small · Weekly 21% low, 1h 0m · 5h 100%");
});

test("wallBars: an unknown window draws an empty bar and says so", () => {
  const [row] = wallBars(parseUsage({ groups: [{ id: "g", label: "G", weekly: { remainingPct: "?" } }] }));
  assert.deepEqual(row.bars.map((b) => [b.fill, b.severity]), [[0, "unknown"], [0, "unknown"]]);
  assert.equal(row.text, "G · Weekly – · 5h –");
});

test("wallBars: no snapshot, no rows", () => {
  for (const bad of [undefined, null, {}, parseUsage("nope")]) assert.deepEqual(wallBars(bad), []);
});

test("the board's bars follow the lighting and stay readable on its face", () => {
  const moods = Object.keys(BOARD_LOOK);
  assert.deepEqual(moods.sort(), ["day", "dusk", "night"]);
  const faces = new Set(moods.map((m) => BOARD_LOOK[m].face));
  assert.equal(faces.size, 3, "each light has its own board face");
  for (const m of moods) {
    const look = BOARD_LOOK[m], { ok, low, critical } = look.bar;
    assert.equal(new Set([ok, low, critical, look.bar.unknown]).size, 4, `${m}: severities differ`);
    for (const [sev, c] of Object.entries(look.bar))
      if (sev !== "unknown") assert.ok(contrast(c, look.track) >= 3, `${m} ${sev} ${c} on track ${look.track}: ${contrast(c, look.track).toFixed(2)}`);
  }
});

test("wallBars: a low bar with no known reset time leaves the countdown out", () => {
  const [row] = wallBars(parseUsage({ groups: [{ id: "g", label: "G", weekly: { remainingPct: 4 }, fiveHour: { remainingPct: 20, resetsInSec: 0 } }] }));
  assert.equal(row.text, "G · Weekly 4% critical · 5h 20% low, Quota available");
});

test("usageAt: countdowns run down with the time since the snapshot, and stop at zero", () => {
  const later = usageAt(snapshot, 3600);
  assert.equal(later.groups[0].weekly.resetsInSec, 584820 - 3600);
  assert.equal(later.groups[0].fiveHour.resetsInSec, 16020 - 3600);
  assert.equal(usageAt(snapshot, 10 ** 7).groups[0].fiveHour.resetsInSec, 0);
  assert.equal(later.groups[0].fiveHour.remainingPct, 8, "the percentages stay");
  assert.equal(usageAt(parseUsage({ groups: [{ id: "g", weekly: { remainingPct: 1 } }] }), 60).groups[0].weekly.resetsInSec, null);
  assert.deepEqual(usageAt(snapshot, -50), snapshot);
  for (const bad of [undefined, null, {}, "x"]) assert.doesNotThrow(() => usageAt(bad, 60));
});
