import { test } from "node:test";
import assert from "node:assert/strict";
import { parseUsage, quotaCard } from "../mods/office/usage.js";

const snap = parseUsage({ groups: [
  { id: "large", label: "Large", models: ["bramble-large-3", "bramble-large-2"],
    weekly: { remainingPct: 95.65, resetsInSec: 162 * 3600 + 27 * 60 }, fiveHour: { remainingPct: 100, resetsInSec: 0 } },
] });

test("quotaCard: an uppercase title, the models, a bracketed bar with the % to two decimals and a status per window", () => {
  assert.deepEqual(quotaCard(snap), { empty: null, note: null, groups: [{
    id: "large", title: "LARGE", models: "bramble-large-3, bramble-large-2",
    lines: [
      { key: "weekly", name: "Weekly", bar: "[███████████░] 95.65%", status: "Refreshes in 162h 27m" },
      { key: "fiveHour", name: "Five-Hour", bar: "[████████████] 100.00%", status: "Quota available" },
    ],
  }] });
});

test("bracketBar: rounds to the nearest cell, but a sliver shows and a bar short of full leaves a gap", async () => {
  const { bracketBar } = await import("../mods/office/usage.js");
  assert.equal(bracketBar(0), "[░░░░░░░░░░░░] 0.00%");
  assert.equal(bracketBar(0.4), "[█░░░░░░░░░░░] 0.40%");
  assert.equal(bracketBar(50), "[██████░░░░░░] 50.00%");
  assert.equal(bracketBar(99.99), "[███████████░] 99.99%");
  assert.equal(bracketBar(8.125), "[█░░░░░░░░░░░] 8.13%");
  assert.equal(bracketBar(null), "[░░░░░░░░░░░░] no data");
});

test("quotaCard: a window with no known refresh never claims quota is available unless it is full", () => {
  const [g] = quotaCard(parseUsage({ groups: [{ id: "g", weekly: { remainingPct: 40 }, fiveHour: null }] })).groups;
  assert.deepEqual(g.lines.map((l) => l.status), ["Refresh time unknown", "No quota data"]);
  assert.equal(g.title, "G");
  assert.equal(g.models, "");
});

test("quotaCard: no groups gives the snapshot's error, or says there is no quota yet", () => {
  assert.deepEqual(quotaCard(null), { empty: "No model quota yet", note: null, groups: [] });
  assert.deepEqual(quotaCard(parseUsage("nope")), { empty: "usage is not valid JSON", note: null, groups: [] });
});

// The card renders through gpui-kit, which only Herdr provides. This stand-in records every call on
// every element, so the card can be read as a tree: its text, colours, roles and any animation.
const { registerHooks } = await import("node:module");
const GPUI_STUB = `
const el = (kind) => { const t = { kind, calls: [], kids: [] };
  const p = new Proxy(t, { get: (o, k) => k in o ? o[k] : (...args) => {
    o.calls.push([k, ...args]);
    if (k === "child") o.kids.push(args[0]);
    if (k === "children") o.kids.push(...args[0]);
    if (k === "when" && args[0]) args[1](p);
    return p; } });
  return p; };
export const div = () => el("div");
export const image = () => el("image");
export const svg = () => el("svg");`;
registerHooks({ resolve: (spec, ctx, next) => spec === "gpui-kit"
  ? { url: "data:text/javascript," + encodeURIComponent(GPUI_STUB), shortCircuit: true } : next(spec, ctx) });
const { renderQuotaCard, closesCard } = await import("../mods/office/quotacard.js");
const { KEYS } = await import("../mods/office/rules.js");
const { applyLook, contrast } = await import("../mods/office/look.js");
const { DEMO_USAGE } = await import("../mods/office/demo.js");

const flat = (node) => [node, ...(node?.kids ?? []).filter((k) => k && typeof k === "object").flatMap(flat)];
const call = (node, name) => node.calls.find((c) => c[0] === name)?.slice(1);
// Each text: its string, its colour, and the nearest background behind it.
function texts(root) {
  const out = [];
  const walk = (node, bg) => {
    if (!node || typeof node !== "object") return;
    const here = call(node, "bg")?.[0] ?? bg;
    for (const k of node.kids) {
      if (typeof k === "string") out.push({ text: k, color: call(node, "text_color")?.[0], bg: here });
      else walk(k, here);
    }
  };
  walk(root, null);
  return out;
}
// With a stale note, so its line is checked too.
const render = (over = {}) => renderQuotaCard({ card: quotaCard(DEMO_USAGE, "Stale · from 7 min ago · exited with 1"), width: 1200, onClose: () => {}, ...over });

test("the card shows each demo group's title, models, both bars with exact percentages and their status", () => {
  applyLook(true);
  const shown = texts(render()).map((t) => t.text);
  for (const s of ["LARGE", "MEDIUM", "SMALL", "bramble-large-3, bramble-large-2", "bramble-medium-3",
    "Weekly", "Five-Hour", "[███████░░░░░] 62.00%", "[█░░░░░░░░░░░] 8.00%", "[███░░░░░░░░░] 21.00%",
    "Refreshes in 162h 27m", "Refreshes in 4h 27m", "Quota available", "Stale · from 7 min ago · exited with 1"]) assert.ok(shown.includes(s), `shows ${s}`);
});

test("every text in the card is at least 4.5:1 on what it sits on, in the dark and warm-paper light themes", () => {
  for (const dark of [true, false]) {
    applyLook(dark);
    const all = texts(render());
    assert.ok(all.length > 20);
    for (const t of all) {
      assert.ok(t.color && t.bg, `${t.text}: colour and background set`);
      const ratio = contrast(t.color, t.bg);
      assert.ok(ratio >= 4.5, `${dark ? "dark" : "light"}: ${t.text} ${t.color} on ${t.bg} is ${ratio.toFixed(2)}:1`);
    }
  }
  applyLook(true);
});

test("nothing in the card moves or blinks under reduced motion (nor otherwise)", () => {
  for (const calm of [true, false]) {
    const used = new Set(flat(render({ calm })).flatMap((n) => n.calls.map((c) => c[0])));
    for (const anim of ["loop", "with_animation", "animate", "transition"]) assert.ok(!used.has(anim), `calm=${calm}: no ${anim}`);
  }
  assert.equal(JSON.stringify(texts(render({ calm: true }))), JSON.stringify(texts(render({ calm: false }))));
});

test("the card closes by keyboard as well as by its close button, and says so", () => {
  let closed = 0;
  const root = render({ onClose: () => closed++, hint: { label: "⌘⇧M", spoken: "Command Shift M" } });
  assert.equal(call(root, "role")?.[0], "dialog");
  const close = flat(root).find((n) => call(n, "role")?.[0] === "button");
  assert.ok(close, "a close button");
  assert.match(call(close, "accessibility_label")[0], /Escape|Command Shift M/);
  call(close, "on_click")[0]({}, { stop_propagation() {} });
  assert.equal(closed, 1);
  // Escape closes it from the room's key handler (main.js onKey), plain Escape only.
  assert.equal(closesCard({ key: "escape", modifiers: {} }), true);
  assert.equal(closesCard({ key: "escape", modifiers: { platform: true } }), false);
  assert.equal(closesCard({ key: "x", modifiers: {} }), false);
  assert.equal(typeof KEYS.quotaCard, "string");
});

test("with no quota the card says why instead of showing empty", () => {
  applyLook(true);
  const shown = texts(renderQuotaCard({ card: quotaCard(null), width: 800, onClose: () => {} })).map((t) => t.text);
  assert.ok(shown.includes("No model quota yet"));
});

test("a click on the Whiteboard's button opens the card, and another closes it; it names the key that does the same", async () => {
  const { whiteboardButton } = await import("../mods/office/quotacard.js");
  let open = false;
  const box = { left: 590, top: 160, width: 80, height: 50 };
  const button = () => whiteboardButton({ box, open, hint: { label: "⌘⇧M", spoken: "cmd-shift-m" }, onToggle: () => { open = !open; } });
  const b = button();
  assert.deepEqual(["left", "top", "w", "h"].map((k) => call(b, k)[0]), [590, 160, 80, 50]);
  assert.equal(call(b, "role")[0], "button");
  assert.match(call(b, "accessibility_label")[0], /open the details \(cmd-shift-m\)/);
  const cx = { stop_propagation() {}, notify() {} };
  call(b, "on_click")[0]({}, cx);
  assert.equal(open, true);
  const again = button();
  assert.match(call(again, "accessibility_label")[0], /close the details/);
  call(again, "on_click")[0]({}, cx);
  assert.equal(open, false);
});

test("live usage: the card reads the Whiteboard's snapshot, countdowns run down, and says when it is stale or offline", async () => {
  const { usageView, settleUsage } = await import("../mods/office/usage.js");
  const MIN = 60_000, T0 = 1_000_000_000_000, REFRESH = 5 * MIN;
  const text = JSON.stringify({ groups: [{ id: "g", label: "Large", models: ["m-1"],
    weekly: { remainingPct: 95.65, resetsInSec: 3 * 3600 }, fiveHour: { remainingPct: 100, resetsInSec: 0 } }] });
  const good = settleUsage(null, { text }, T0);
  const live = usageView(good, T0 + 2 * MIN, REFRESH);
  const card = quotaCard(live.usage, live.note);
  assert.equal(card.note, null);
  assert.deepEqual(card.groups[0].lines.map((l) => [l.bar, l.status]),
    [["[███████████░] 95.65%", "Refreshes in 2h 58m"], ["[████████████] 100.00%", "Quota available"]]);
  const failed = settleUsage(good, { error: "exited with 1" }, T0 + 6 * MIN);
  const stale = usageView(failed, T0 + 7 * MIN, REFRESH);
  assert.equal(quotaCard(stale.usage, stale.note).note, stale.note);
  assert.match(stale.note, /^Stale/);
  const offline = usageView(settleUsage(null, { error: "no file at ~/q.json" }, T0), T0, REFRESH);
  assert.deepEqual(quotaCard(offline.usage, offline.note), { empty: "Model quota offline · no file at ~/q.json", note: null, groups: [] });
});

test("Tab reaches the Whiteboard's button and the card's Close button, and Return or Space presses them (#37)", async () => {
  const { whiteboardButton } = await import("../mods/office/quotacard.js");
  let toggled = 0, closed = 0;
  const whiteboard = whiteboardButton({ box: { left: 0, top: 0, width: 80, height: 50 }, open: false, onToggle: () => toggled++ });
  const close = flat(render({ onClose: () => closed++ })).find((n) => call(n, "id")?.[0] === "quota-card-close");
  for (const [b, count] of [[whiteboard, () => toggled], [close, () => closed]]) {
    assert.equal(call(b, "tab_index")?.[0], 0, `${call(b, "id")[0]} is a tab stop`);
    const press = call(b, "on_key_down")?.[0];
    assert.equal(typeof press, "function", `${call(b, "id")[0]} has a key handler`);
    let stopped = 0;
    const cx = { stop_propagation() { stopped++; }, notify() {} };
    for (const k of ["enter", "space"]) {
      const before = stopped;
      press({ key: k, keystroke: k, modifiers: {} }, cx);
      assert.ok(stopped > before, `${k} stops there, so the room's key handler does not also see it`);
    }
    assert.equal(count(), 2, "Return and Space each press it once");
    const held = stopped;
    press({ key: "escape", keystroke: "escape", modifiers: {} }, cx);
    press({ key: "x", keystroke: "x", modifiers: {} }, cx);
    assert.equal(count(), 2, "other keys do not press it");
    assert.equal(stopped, held, "other keys (Escape among them) reach the room");
  }
});

test("the room keeps the keyboard while Tab is on either control, and gets it back when the card closes from Close (#37)", async () => {
  const { quotaFocus, whiteboardButton } = await import("../mods/office/quotacard.js");
  let focusedNow = null;
  const handle = (name) => ({ name, focus() { focusedNow = name; }, is_focused: () => focusedNow === name, release() {} });
  const room = handle("room");
  const names = ["board", "close"];
  const keys = quotaFocus(room, () => handle(names.shift()));
  // Each control tracks its own handle, so the room can tell where the keyboard is.
  const whiteboard = whiteboardButton({ box: { left: 0, top: 0, width: 1, height: 1 }, open: false, onToggle() {}, focus: keys.board });
  assert.equal(call(whiteboard, "track_focus")?.[0], keys.board);
  const close = flat(render({ focus: keys.close })).find((n) => call(n, "id")?.[0] === "quota-card-close");
  assert.equal(call(close, "track_focus")?.[0], keys.close);
  for (const at of ["room", "board", "close"]) { focusedNow = at; assert.equal(keys.holds(), true, `${at} counts as the room`); }
  focusedNow = "terminal";
  assert.equal(keys.holds(), false);
  // Closing the card while its Close button has the keyboard hands it to the room; otherwise nothing moves.
  focusedNow = "close"; keys.cardClosed(); assert.equal(focusedNow, "room");
  focusedNow = "terminal"; keys.cardClosed(); assert.equal(focusedNow, "terminal");
});
