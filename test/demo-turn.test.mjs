import { test } from "node:test";
import assert from "node:assert/strict";
import { demoTurn, toggleAsk } from "../mods/office/rules.js";

const crew = [
  { address: "demo0", status: "working", focused: true },
  { address: "demo1", status: "idle", focused: false },
];

test("demoTurn leaves the demo as it is with no turn", () => {
  assert.deepEqual(demoTurn(crew, {}), crew);
});

test("demoTurn sets a worker's status and moves the focus to the opened one", () => {
  assert.deepEqual(demoTurn(crew, { status: { demo1: "blocked" }, focus: "demo1" }), [
    { address: "demo0", status: "working", focused: false },
    { address: "demo1", status: "blocked", focused: true },
  ]);
});

test("demoTurn takes a reset (null) turn as no turn", () => {
  assert.deepEqual(demoTurn(crew, null), crew);
});

test("toggleAsk makes a worker ask for you, then sends them back to what they did", () => {
  const asked = toggleAsk(null, "demo0");
  assert.deepEqual(asked, { status: { demo0: "blocked" }, focus: null });
  assert.deepEqual(demoTurn(crew, asked)[0].status, "blocked");
  assert.deepEqual(toggleAsk({ ...asked, focus: "demo0" }, "demo0"), { status: {}, focus: "demo0" });
});
