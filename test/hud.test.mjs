import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Stub gpui-kit, gpui-base and herdr so board.js can be rendered and audited in Node.
const GPUI_STUB = `
const el = (kind) => { const t = { kind, calls: [], kids: [] };
  const p = new Proxy(t, { get: (o, k) => k in o ? o[k] : (...args) => {
    o.calls.push([k, ...args]);
    if (k === "child") o.kids.push(args[0]);
    if (k === "children") o.kids.push(...args[0]);
    if (k === "when" && args[0]) args[1](p);
    return p; } });
  return p; };
export class View {}
export const div = () => el("div");
export const image = () => el("image");
export const svg = () => el("svg");`;
const BASE_STUB = `
import { div } from "gpui-kit";
export const h_flex = () => div();
export const v_flex = () => div();
export const ScrollHandle = { new: () => ({ scroll_to_item(i) { globalThis.__scrolledTo = i; } }) };`;
const HERDR_STUB = `
let store = {};
export const agents = () => [{ address: "t1", space_name: "Rowan" }];
export const panes = () => [];
export const run = () => {};
export const exec = async () => ({ code: 0, stdout: "", stderr: "" });
export const window = () => ({ platform: "macos" });
export const shared = (k) => store[k];
export const setShared = (k, v) => { store[k] = v; };`;

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "gpui-kit") return { url: "data:text/javascript," + encodeURIComponent(GPUI_STUB), shortCircuit: true };
    if (spec === "gpui-base") return { url: "data:text/javascript," + encodeURIComponent(BASE_STUB), shortCircuit: true };
    if (spec === "herdr") return { url: "data:text/javascript," + encodeURIComponent(HERDR_STUB), shortCircuit: true };
    return next(spec, ctx);
  },
});

const { WallBoard, floorHud, setBoardFilter } = await import("../mods/office/board.js");
const { applyLook, contrast, UI } = await import("../mods/office/look.js");

const flat = (node) => [node, ...(node?.kids ?? []).filter((k) => k && typeof k === "object").flatMap(flat)];
const call = (node, name) => node.calls.find((c) => c[0] === name)?.slice(1);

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

const PR12 = { kind: "pr", repo: "bramble/web", number: 12, title: "Add tests", url: "https://github.com/bramble/web/pull/12", age: "1h", reason: "checks failing" };
const PR14 = { kind: "pr", repo: "bramble/web", number: 14, title: "Refactor", url: "https://github.com/bramble/web/pull/14", age: "10m", reason: "draft" };
const ISSUE7 = { kind: "issue", repo: "bramble/web", number: 7, title: "Fix dark border", url: "https://github.com/bramble/web/issues/7", age: "2d", reason: null };
const sampleProps = (over = {}) => ({
  sign: "Bramble & Co.",
  count: 4,
  fleet: { working: 1, blocked: 1, done: 0, idle: 2 },
  rows: [
    { name: "Rowan", short: "Rowan", other: false, dim: false, needs: 2, inflight: 1, backlog: 5, dots: [{ status: "blocked" }, { status: "working" }] },
    { name: "Nook", short: "Nook", other: false, dim: true, needs: 0, inflight: 0, backlog: 0, dots: [] },
  ],
  needs: [{ kind: "agent", address: "t1", space: "Rowan", title: "fix login", age: "4m", reason: "waiting on you" }, PR12],
  spaces: [{ pi: 0, name: "Rowan", needs: 2, inflightCount: 1, issueCount: 5, notFound: [], inflight: [PR14], inflightMore: 0,
    moreUrl: "https://github.com/pulls", issues: [ISSUE7], issuesMore: 4, issuesMoreUrl: "https://github.com/issues", bots: [], botsMore: 0 }],
  counts: { all: null, needs: 2, prs: 2 },
  selected: null,
  keys: false,
  refreshHint: { label: "⌘⇧R", spoken: "cmd-shift-r" },
  boardHint: { label: "⌘⇧2", spoken: "cmd-shift-2" },
  label: "updated 2 min ago",
  error: null,
  compact: false,
  colors: {},
  width: 1200,
  height: 800,
  demo: true,
  calm: false,
  dark: true,
  ...over,
});

const byId = (tree, id) => flat(tree).find((n) => call(n, "id")?.[0] === id);
const audit = (tree, what) => {
  for (const t of texts(tree)) {
    assert.ok(t.color && t.bg, `${what}: ${t.text}: colour and bg set`);
    const ratio = contrast(t.color, t.bg);
    assert.ok(ratio >= 4.5, `${what}: ${t.text} ${t.color} on ${t.bg} is ${ratio.toFixed(2)}:1`);
  }
};

test("floorHud keeps the unified dock clear of macOS window buttons and clamped at every width", () => {
  assert.deepEqual(floorHud(1400, false), { left: 84, top: 12, boardWidth: 320, queueWidth: 320 });
  assert.deepEqual(floorHud(800, true), { left: 84, top: 12, boardWidth: 264, queueWidth: 264 });
  const narrow = floorHud(420, true);
  assert.equal(narrow.top, 42, "drops below traffic lights on very narrow floors");
  assert.ok(narrow.boardWidth <= 420 - 24);
});

test("the dock answers who needs you, who is working and what is open per space, at >= 4.5:1", () => {
  for (const dark of [true, false]) {
    applyLook(dark);
    setBoardFilter("all");
    const v = new WallBoard();
    v.init(sampleProps({ dark }));
    const tree = v.render();
    assert.equal(call(tree, "id")?.[0], "wall-board");
    assert.equal(call(tree, "border_color")?.[0], UI.alert, "border alerts while someone waits");
    const labels = texts(tree).map((t) => t.text);
    for (const expected of ["Bramble & Co.", "4 agents", "1 needs you", "1 working", "2 idle", "All", "Needs you", "PRs",
      "Rowan / fix login", "4m", "web#12", "checks failing", "Rowan", "1 PR", "5 issues", "Quiet: Nook", "Refresh"]) {
      assert.ok(labels.includes(expected), `${dark ? "dark" : "light"} shows ${expected}`);
    }
    for (const absent of ["0 done", "You", "Issues", "–", "Board"]) {
      assert.ok(!labels.includes(absent), `${dark ? "dark" : "light"} leaves out ${absent}`);
    }
    audit(tree, `dock ${dark ? "dark" : "light"}`);
  }
  applyLook(true);
});

test("the dock keeps a calm edge when nobody waits and collapses to its fleet line", () => {
  applyLook(true);
  const v = new WallBoard();
  v.init(sampleProps({ fleet: { working: 1, blocked: 0, done: 0, idle: 0 }, needs: [PR12] }));
  const openTree = v.render();
  assert.equal(call(openTree, "border_color")?.[0], UI.edge);
  assert.ok(texts(openTree).some((t) => t.text === "Nobody waiting"));
  const toggle = byId(openTree, "wall-board-toggle");
  let notified = 0;
  call(toggle, "on_click")[0]({}, { notify() { notified++; } });
  assert.equal(notified, 1);
  const labels = texts(v.render()).map((t) => t.text);
  assert.ok(labels.includes("Nobody waiting") && labels.includes("1 working"), "keeps the fleet line when collapsed");
  assert.ok(!labels.includes("Quiet: Nook") && !labels.includes("Refresh") && !labels.includes("All"), "hides the rest when collapsed");
});

test("the dock's tabs show All, only what needs you, or only PRs", () => {
  for (const dark of [true, false]) {
    applyLook(dark);
    setBoardFilter("all");
    const v = new WallBoard();
    v.init(sampleProps({ dark }));
    const all = v.render();
    call(byId(all, "dock-tab-needs"), "on_click")[0]({}, { notify() {} });
    const needs = texts(v.render()).map((t) => t.text);
    assert.ok(needs.includes("Rowan / fix login") && needs.includes("web#12") && !needs.includes("Quiet: Nook"));
    audit(v.render(), `needs ${dark ? "dark" : "light"}`);
    call(byId(all, "dock-tab-prs"), "on_click")[0]({}, { notify() {} });
    v.update(sampleProps({ dark, needs: [PR12], spaces: [{ ...sampleProps().spaces[0], issues: [], issuesMore: 0 }] }));
    const prs = texts(v.render()).map((t) => t.text);
    assert.ok(prs.includes("web#12") && prs.includes("web#14") && prs.includes("draft") && !prs.includes("web#7"));
    audit(v.render(), `prs ${dark ? "dark" : "light"}`);
    setBoardFilter("all");
  }
  applyLook(true);
});

test("a space opens to its PRs and issues under its name, at >= 4.5:1", () => {
  for (const dark of [true, false]) {
    applyLook(dark);
    setBoardFilter("all");
    const v = new WallBoard();
    v.init(sampleProps({ dark }));
    call(byId(v.render(), "dock-space-0"), "on_click")[0]({}, { notify() {} });
    const open = v.render();
    const labels = texts(open).map((t) => t.text);
    assert.ok(labels.includes("web#14") && labels.includes("Refactor") && labels.includes("draft") && labels.includes("web#7") && labels.includes("+4 more on GitHub"));
    audit(open, `space ${dark ? "dark" : "light"}`);
  }
  applyLook(true);
});

test("with the keys, the selected row is outlined, its space opens and the list scrolls to it", () => {
  for (const dark of [true, false]) {
    applyLook(dark);
    setBoardFilter("all");
    globalThis.__scrolledTo = null;
    const v = new WallBoard();
    v.init(sampleProps({ dark, keys: true, selected: "issue-0-0" }));
    const tree = v.render();
    assert.equal(call(tree, "border_color")?.[0], UI.alert, "someone waiting still owns the edge");
    const row = byId(tree, "issue-0-0");
    assert.ok(row, "the space holding the selection opens by itself");
    assert.equal(call(row, "border_color")?.[0], UI.ink);
    assert.equal(call(byId(tree, "pr-0-0"), "border_color")?.[0], "#00000000");
    assert.equal(globalThis.__scrolledTo, 5, "needs (2) + divider + space row + pr row, then the issue");
    assert.ok(texts(tree).some((t) => t.text.startsWith("↑↓ move")), "the footer says which keys work");
    audit(tree, `keys ${dark ? "dark" : "light"}`);
  }
  applyLook(true);
});
