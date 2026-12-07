import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOffice } from "../mods/office/rules.js";

const parse = (o) => parseOffice(JSON.stringify(o));

test("parseOffice: no usage key means no usage source", () => {
  const o = parse({ name: "Acme" });
  assert.equal(o.ok, true);
  assert.equal(o.usage, null);
});

test("parseOffice reads a usage command with its refresh interval and timeout", () => {
  const o = parse({ usage: { command: ["quota", "--json"], refreshMinutes: 2, timeoutSeconds: 5 } });
  assert.equal(o.ok, true);
  assert.deepEqual(o.usage, { command: "quota", args: ["--json"], file: null, refreshMs: 120_000, timeoutMs: 5_000 });
});

test("parseOffice reads a usage JSON file, with a refresh of 5 minutes and a 10 s timeout by default", () => {
  const o = parse({ usage: { file: "/tmp/quota.json" } });
  assert.equal(o.ok, true);
  assert.deepEqual(o.usage, { command: null, args: [], file: "/tmp/quota.json", refreshMs: 300_000, timeoutMs: 10_000 });
});

test("parseOffice: a bad usage key falls back like any other bad key, with the reason", () => {
  const bad = [
    [{ usage: "quota" }, /usage must be an object/],
    [{ usage: {} }, /usage needs a command or a file/],
    [{ usage: { command: ["a"], file: "/x" } }, /not both/],
    [{ usage: { command: "quota --json" } }, /usage.command must be a list/],
    [{ usage: { command: [] } }, /usage.command must be a list/],
    [{ usage: { command: ["quota", 3] } }, /usage.command must be a list/],
    [{ usage: { file: "" } }, /usage.file must be a path/],
    [{ usage: { file: "/x", refreshMinutes: 0 } }, /usage.refreshMinutes must be a number of at least 1/],
    [{ usage: { file: "/x", refreshMinutes: "2" } }, /usage.refreshMinutes/],
    [{ usage: { file: "/x", timeoutSeconds: 0 } }, /usage.timeoutSeconds must be a number from 1 to 60/],
    [{ usage: { file: "/x", timeoutSeconds: 120 } }, /usage.timeoutSeconds/],
  ];
  for (const [raw, why] of bad) {
    const o = parse(raw);
    assert.equal(o.ok, false, JSON.stringify(raw));
    assert.match(o.error, /^office\.json: /);
    assert.match(o.error, why);
    assert.equal(o.usage, null);
  }
});

import { settleUsage, usageView } from "../mods/office/usage.js";

const MIN = 60_000, REFRESH = 5 * MIN;
const full = JSON.stringify({ groups: [
  { id: "large", label: "Large", weekly: { remainingPct: 62, resetsInSec: 3600 }, fiveHour: { remainingPct: 8, resetsInSec: 600 } },
  { id: "small", label: "Small", weekly: { remainingPct: 90, resetsInSec: 7200 }, fiveHour: { remainingPct: 50, resetsInSec: 1200 } },
] });
const T0 = 1_000_000;
const good = settleUsage(null, { text: full }, T0);

test("settleUsage: a full answer is the new good snapshot, shown live with countdowns from when it came", () => {
  assert.equal(good.error, null);
  assert.equal(good.goodAt, T0);
  assert.equal(good.failures, 0);
  const v = usageView(good, T0 + 2 * MIN, REFRESH);
  assert.equal(v.state, "live");
  assert.equal(v.note, null);
  assert.deepEqual(v.rows.map((r) => r.label), ["Large", "Small"]);
  // 10 minutes to the refill, 2 gone.
  assert.equal(v.rows[0].bars[1].resets, "8m");
  assert.equal(v.rows[0].bars[1].severity, "critical");
});

test("settleUsage: a failed fetch keeps the last good data, marked stale with why and how old", () => {
  const failed = settleUsage(good, { error: "quota: command not found" }, T0 + 6 * MIN);
  assert.equal(failed.good, good.good);
  assert.equal(failed.goodAt, T0);
  assert.equal(failed.failures, 1);
  const v = usageView(failed, T0 + 7 * MIN, REFRESH);
  assert.equal(v.state, "stale");
  assert.deepEqual(v.rows.map((r) => r.label), ["Large", "Small"]);
  assert.match(v.note, /^Stale · from 7 min ago · quota: command not found$/);
  // A second failure still keeps it.
  const again = settleUsage(failed, { error: "timed out" }, T0 + 12 * MIN);
  assert.equal(again.good, good.good);
  assert.equal(again.failures, 2);
});

test("settleUsage: answers that are not usage JSON count as failed", () => {
  for (const text of ["not json", "{}", '{"groups": [3, null]}', ""]) {
    const r = settleUsage(good, { text }, T0 + MIN);
    assert.equal(r.good, good.good, text);
    assert.ok(r.error, text);
    assert.equal(usageView(r, T0 + MIN, REFRESH).state, "stale");
  }
});

test("settleUsage: a partial answer (a group or a window missing, or an error beside the groups) keeps the last good data, stale", () => {
  const lostGroup = JSON.stringify({ groups: [JSON.parse(full).groups[0]] });
  const lostWindow = JSON.stringify({ groups: [JSON.parse(full).groups[0], { id: "small", label: "Small", weekly: { remainingPct: 80 } }] });
  const withError = JSON.stringify({ ...JSON.parse(full), error: "small: upstream timeout" });
  for (const text of [lostGroup, lostWindow, withError]) {
    const r = settleUsage(good, { text }, T0 + MIN);
    assert.equal(r.good, good.good, text);
    assert.equal(r.goodAt, T0);
    assert.match(r.error, /partial/i);
    const v = usageView(r, T0 + MIN, REFRESH);
    assert.equal(v.state, "stale");
    assert.equal(v.rows.length, 2);
  }
});

test("settleUsage: a partial first answer shows what came, marked stale", () => {
  const r = settleUsage(null, { text: JSON.stringify({ groups: JSON.parse(full).groups, error: "small: upstream timeout" }) }, T0);
  const v = usageView(r, T0, REFRESH);
  assert.equal(v.state, "stale");
  assert.equal(v.rows.length, 2);
  assert.match(v.note, /partial/i);
});

test("usageView: offline when no good data ever came, loading before the first answer", () => {
  const r = settleUsage(null, { error: "timed out after 10s" }, T0);
  const v = usageView(r, T0, REFRESH);
  assert.equal(v.state, "offline");
  assert.deepEqual(v.rows, []);
  assert.equal(v.note, "Model quota offline · timed out after 10s");
  assert.equal(usageView(null, T0, REFRESH).state, "loading");
  assert.equal(settleUsage(r, { error: "again" }, T0 + MIN).failures, 2);
});

test("usageView: good data older than three refreshes is stale even with no failure on record", () => {
  assert.equal(usageView(good, T0 + 3 * REFRESH, REFRESH).state, "live");
  const v = usageView(good, T0 + 3 * REFRESH + MIN, REFRESH);
  assert.equal(v.state, "stale");
  assert.match(v.note, /^Stale · from 16 min ago$/);
});

test("settleUsage: a good answer after failures is live again", () => {
  const failed = settleUsage(good, { error: "x" }, T0 + MIN);
  const back = settleUsage(failed, { text: full }, T0 + 2 * MIN);
  assert.equal(back.error, null);
  assert.equal(back.failures, 0);
  assert.equal(usageView(back, T0 + 2 * MIN, REFRESH).state, "live");
});

import { readUsage, usageDue } from "../mods/office/usage.js";

const cmd = { command: "quota", args: ["--json"], file: null, refreshMs: REFRESH, timeoutMs: 50 };
const fileSrc = { command: null, args: [], file: "~/q.json", refreshMs: REFRESH, timeoutMs: 50 };
const never = () => new Promise(() => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("readUsage runs the command with the source's timeout and gives its stdout", async () => {
  let seen;
  const out = await readUsage(cmd, { sleep, exec: async (c, a, o) => { seen = [c, a, o]; return { code: 0, stdout: full, stderr: "" }; } });
  assert.deepEqual(seen, ["quota", ["--json"], { timeout: 50 }]);
  assert.deepEqual(out, { text: full });
});

test("readUsage: a command that fails, can't start or hangs is an error, never a throw or a wait past the timeout", async () => {
  assert.deepEqual(await readUsage(cmd, { sleep, exec: async () => ({ code: 2, stdout: "", stderr: "quota: not signed in\nmore" }) }),
    { error: "quota: not signed in" });
  assert.deepEqual(await readUsage(cmd, { sleep, exec: async () => ({ code: 1, stdout: "", stderr: "" }) }), { error: "quota exited with 1" });
  assert.deepEqual(await readUsage(cmd, { sleep, exec: async () => { throw new Error("spawn quota ENOENT"); } }), { error: "spawn quota ENOENT" });
  const t = Date.now();
  assert.deepEqual(await readUsage(cmd, { sleep, exec: never }), { error: "timed out after 0.05s" });
  assert.ok(Date.now() - t < 1000);
});

test("readUsage reads the file (~ is the home folder), with the same timeout", async () => {
  let path;
  const read = async (p) => { path = p; return full; };
  assert.deepEqual(await readUsage(fileSrc, { sleep, readTextFile: read, home: () => "/Users/me" }), { text: full });
  assert.equal(path, "/Users/me/q.json");
  assert.deepEqual(await readUsage(fileSrc, { sleep, readTextFile: async () => null, home: () => "/Users/me" }), { error: "no file at ~/q.json" });
  assert.deepEqual(await readUsage(fileSrc, { sleep, readTextFile: never, home: () => "/h" }), { error: "timed out after 0.05s" });
  assert.deepEqual(await readUsage(fileSrc, { sleep, readTextFile: async () => { throw new Error("EACCES"); }, home: () => "/h" }), { error: "EACCES" });
});

test("readUsage hands back a promise at once: the caller never waits on the source", () => {
  const p = readUsage(cmd, { sleep, exec: never });
  assert.ok(p instanceof Promise);
});

test("usageDue: first fetch at once, then every refresh; never two at once; after a failure, retry sooner", () => {
  assert.equal(usageDue({ record: null, now: T0, running: false, refreshMs: REFRESH }), true);
  assert.equal(usageDue({ record: null, now: T0, running: true, refreshMs: REFRESH }), false);
  const ok = { ...good, tried: T0 };
  assert.equal(usageDue({ record: ok, now: T0 + REFRESH - 1, running: false, refreshMs: REFRESH }), false);
  assert.equal(usageDue({ record: ok, now: T0 + REFRESH, running: false, refreshMs: REFRESH }), true);
  const failed = { ...ok, failures: 1 };
  assert.equal(usageDue({ record: failed, now: T0 + MIN, running: false, refreshMs: REFRESH }), true);
  const failedTwice = { ...ok, failures: 2 };
  assert.equal(usageDue({ record: failedTwice, now: T0 + MIN, running: false, refreshMs: REFRESH }), false);
  assert.equal(usageDue({ record: failedTwice, now: T0 + 2 * MIN, running: false, refreshMs: REFRESH }), true);
  // Never longer than the refresh itself.
  assert.equal(usageDue({ record: { ...ok, failures: 9 }, now: T0 + REFRESH, running: false, refreshMs: REFRESH }), true);
});

test("readUsage times out on the sleep it is handed (Herdr's cx.sleep), with no timer of its own", async () => {
  let asked;
  const out = await readUsage(cmd, { exec: never, sleep: (ms) => { asked = ms; return Promise.resolve(); } });
  assert.deepEqual(out, { error: "timed out after 0.05s" });
  assert.equal(asked, 50);
  assert.deepEqual(await readUsage(cmd, { exec: async () => ({ code: 0, stdout: full, stderr: "" }), sleep: never }), { text: full });
});

test("settleUsage: the same partial answer twice in a row is the source's new shape, shown live", () => {
  const lostGroup = JSON.stringify({ groups: [JSON.parse(full).groups[0]] });
  const once = settleUsage(good, { text: lostGroup }, T0 + MIN);
  assert.equal(usageView(once, T0 + MIN, REFRESH).state, "stale");
  const twice = settleUsage(once, { text: lostGroup }, T0 + 2 * MIN);
  assert.equal(twice.error, null);
  assert.deepEqual(twice.good.groups.map((g) => g.id), ["large"]);
  assert.equal(usageView(twice, T0 + 2 * MIN, REFRESH).state, "live");
  // An error the source itself reports is never taken as the new shape.
  const withError = JSON.stringify({ ...JSON.parse(full), error: "small: upstream timeout" });
  const e2 = settleUsage(settleUsage(good, { text: withError }, T0 + MIN), { text: withError }, T0 + 2 * MIN);
  assert.equal(e2.good, good.good);
  assert.equal(usageView(e2, T0 + 2 * MIN, REFRESH).state, "stale");
});

import { usageSourceKey } from "../mods/office/usage.js";
test("usageSourceKey: what is read, not how often or how long it may take", () => {
  assert.equal(usageSourceKey(cmd), usageSourceKey({ ...cmd, refreshMs: 1, timeoutMs: 9 }));
  assert.notEqual(usageSourceKey(cmd), usageSourceKey({ ...cmd, args: [] }));
  assert.notEqual(usageSourceKey(cmd), usageSourceKey(fileSrc));
});
