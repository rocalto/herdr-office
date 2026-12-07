import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyGhError } from "../mods/office/sync.js";

test("classifyGhError: expired or missing auth asks for gh auth login", () => {
  assert.equal(classifyGhError({ stderr: "gh: Bad credentials (HTTP 401)" }).kind, "auth_required");
  assert.equal(classifyGhError({ stderr: "To get started with GitHub CLI, please run:  gh auth login" }).kind, "auth_required");
});

test("classifyGhError: GraphQL and REST rate limits, primary and secondary", () => {
  const gql = JSON.stringify({ errors: [{ type: "RATE_LIMITED", code: "graphql_rate_limit", message: "API rate limit already exceeded for user ID 1." }] });
  assert.equal(classifyGhError({ stdout: gql, stderr: "gh: API rate limit already exceeded for user ID 1." }).kind, "rate_limited");
  assert.equal(classifyGhError({ stderr: "gh: You have exceeded a secondary rate limit. (HTTP 403)" }).kind, "rate_limited");
  assert.equal(classifyGhError({ stderr: "gh: Too Many Requests (HTTP 429)" }).kind, "rate_limited");
});

test("classifyGhError: no network, a timeout or GitHub down is offline", () => {
  assert.equal(classifyGhError({ stderr: "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com" }).kind, "offline");
  assert.equal(classifyGhError({ thrown: "command timed out after 20000 ms" }).kind, "offline");
  assert.equal(classifyGhError({ stderr: "gh: HTTP 502: Bad Gateway" }).kind, "offline");
});

test("classifyGhError: anything else is failed, with gh's own first line", () => {
  assert.deepEqual(classifyGhError({ stderr: "gh: Something odd\nmore" }), { kind: "failed", message: "Something odd" });
  assert.deepEqual(classifyGhError({ thrown: "spawn gh ENOENT" }), { kind: "failed", message: "Install the gh CLI" });
  assert.deepEqual(classifyGhError({}), { kind: "failed", message: "no data from GitHub" });
});

import { failedSync, syncBlocked } from "../mods/office/sync.js";
const MIN = 60_000;

test("failedSync: repeated failures back off 1, 2, 4 … min, capped at 30", () => {
  let sync = null;
  const waits = [];
  for (let i = 0; i < 8; i++) {
    sync = failedSync(sync, { kind: "offline", message: "Can't reach GitHub" }, 0);
    waits.push(sync.retryAt / MIN);
  }
  assert.deepEqual(waits, [1, 2, 4, 8, 16, 30, 30, 30]);
  assert.equal(sync.failures, 8);
});

test("failedSync: a rate limit waits for GitHub's reset, or backs off when it's unknown", () => {
  const now = 1_000_000;
  assert.equal(failedSync(null, { kind: "rate_limited" }, now, now + 20 * MIN).retryAt, now + 20 * MIN + 5000);
  // A reset that has passed (clock skew) still waits a minute; a far one at most an hour.
  assert.equal(failedSync(null, { kind: "rate_limited" }, now, now - 5000).retryAt, now + MIN);
  assert.equal(failedSync(null, { kind: "rate_limited" }, now, now + 3 * 60 * MIN).retryAt, now + 60 * MIN);
  assert.equal(failedSync(null, { kind: "rate_limited" }, now).retryAt, now + MIN);
});

test("failedSync: expired auth waits 5 min before trying on its own", () => {
  assert.equal(failedSync(null, { kind: "auth_required" }, 0).retryAt, 5 * MIN);
});

test("syncBlocked: no fetch before retryAt; a manual refresh skips it except under a rate limit", () => {
  const offline = failedSync(null, { kind: "offline" }, 0);
  assert.equal(syncBlocked(offline, 30_000), true);
  assert.equal(syncBlocked(offline, MIN), false);
  assert.equal(syncBlocked(offline, 30_000, { manual: true }), false);
  // Even by hand, not twice within 10 s.
  assert.equal(syncBlocked(offline, 5000, { manual: true }), true);
  const limited = failedSync(null, { kind: "rate_limited" }, 0, 10 * MIN);
  assert.equal(syncBlocked(limited, 9 * MIN, { manual: true }), true);
  assert.equal(syncBlocked(null, 0), false);
  assert.equal(syncBlocked({ kind: "partial", failures: 0, retryAt: null }, 0), false);
});

import { settleBoard } from "../mods/office/sync.js";
const repoNode = (name, prs = []) => ({ nameWithOwner: name, pullRequests: { totalCount: prs.length, nodes: prs }, issues: { totalCount: 0, nodes: [] } });
const okData = (data, errors) => JSON.stringify({ data, ...(errors ? { errors } : {}) });
const cached = { at: 100, ok: true, error: null, sync: null, repos: { "a/one": { found: true, name: "a/one", prCount: 9, prs: [], issueCount: 0, issues: [] } } };

test("settleBoard: a clean answer is ok with no sync trouble", () => {
  const b = settleBoard({ stdout: okData({ r0: repoNode("a/one") }) }, ["a/one"], cached, 500);
  assert.equal(b.ok, true); assert.equal(b.at, 500); assert.equal(b.sync, null); assert.equal(b.repos["a/one"].prCount, 0);
});

test("settleBoard: a repo GitHub can't find is reported not found, not partial", () => {
  const b = settleBoard({ stdout: okData({ r0: repoNode("a/one"), r1: null }, [{ type: "NOT_FOUND", path: ["r1"], message: "Could not resolve" }]),
    stderr: "gh: Could not resolve to a Repository" }, ["a/one", "a/gone"], null, 500);
  assert.equal(b.ok, true); assert.equal(b.sync, null); assert.equal(b.repos["a/gone"].found, false);
});

test("settleBoard: repos that errored otherwise keep their last data, and the answer is partial", () => {
  const b = settleBoard({ stdout: okData({ r0: null, r1: repoNode("b/two") }, [{ type: "FORBIDDEN", path: ["r0"], message: "SAML enforcement" }]) },
    ["a/one", "b/two"], cached, 500);
  assert.equal(b.ok, true);
  assert.equal(b.sync.kind, "partial");
  assert.deepEqual(b.sync.repos, ["a/one"]);
  assert.equal(b.sync.message, "1 repo didn't load: a/one");
  assert.equal(b.repos["a/one"].prCount, 9);        // last good data
  assert.equal(b.repos["b/two"].found, true);
});

test("settleBoard: a failure keeps the last good data and its time, classified, with backoff", () => {
  const b = settleBoard({ stderr: "gh: Bad credentials (HTTP 401)" }, ["a/one"], cached, 500);
  assert.equal(b.ok, false); assert.equal(b.at, 100); assert.equal(b.repos, cached.repos);
  assert.equal(b.sync.kind, "auth_required"); assert.equal(b.error, "Sign in again: run gh auth login");
  const again = settleBoard({ thrown: "i/o timeout" }, ["a/one"], b, 600);
  assert.equal(again.sync.kind, "offline"); assert.equal(again.sync.failures, 2); assert.equal(again.repos, cached.repos);
  const limited = settleBoard({ stdout: JSON.stringify({ errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }) }, ["a/one"], cached, 0, 20 * MIN);
  assert.equal(limited.sync.kind, "rate_limited"); assert.equal(limited.sync.retryAt, 20 * MIN + 5000);
  // A success clears the record.
  assert.equal(settleBoard({ stdout: okData({ r0: repoNode("a/one") }) }, ["a/one"], again, 700).sync, null);
});

import { syncStatus } from "../mods/office/sync.js";
test("syncStatus: each kind says what happened and when the next try is", () => {
  const t = 10 * MIN;
  assert.deepEqual(syncStatus(null, t), { label: "loading", detail: "", alert: false });
  assert.deepEqual(syncStatus({ at: t - 3 * MIN, ok: true, sync: null }, t), { label: "updated 3 min ago", detail: "", alert: false });
  assert.deepEqual(syncStatus({ at: t, ok: true, sync: { kind: "partial", message: "1 repo didn't load: a/one" } }, t),
    { label: "updated just now", detail: "1 repo didn't load: a/one", alert: true });
  const fail = (kind, message, retryAt) => ({ at: null, ok: false, error: message, sync: { kind, message, failures: 1, retryAt } });
  assert.deepEqual(syncStatus(fail("rate_limited", "GitHub rate limit reached", t + 12 * MIN), t),
    { label: "rate limited", detail: "GitHub rate limit reached · retry in 12 min", alert: true });
  assert.deepEqual(syncStatus(fail("auth_required", "Sign in again: run gh auth login", t + 30_000), t),
    { label: "signed out", detail: "Sign in again: run gh auth login · retry in 1 min", alert: true });
  assert.equal(syncStatus(fail("offline", "Can't reach GitHub", t - 1), t).detail, "Can't reach GitHub · retrying");
  assert.equal(syncStatus(fail("failed", "boom", t + MIN), t).label, "sync failed");
  // A record from before this change (no sync) still reads as offline.
  assert.deepEqual(syncStatus({ at: null, ok: false, error: "x" }, t), { label: "offline", detail: "x", alert: true });
});

test("settleBoard: a broken repo with nothing cached still counts as fetched, so it waits for the next refresh", () => {
  const b = settleBoard({ stdout: okData({ r0: null }, [{ type: "FORBIDDEN", path: ["r0"] }]) }, ["a/one"], null, 500);
  assert.equal(Object.hasOwn(b.repos, "a/one"), true);
  assert.equal(b.repos["a/one"].found, true);
  assert.equal(b.repos["a/one"].prs.length, 0);
});

test("a secondary rate limit backs off from a minute, not to the hourly reset", () => {
  const c = classifyGhError({ stderr: "gh: You have exceeded a secondary rate limit. (HTTP 403)" });
  assert.equal(c.secondary, true);
  const b = settleBoard({ stderr: "gh: You have exceeded a secondary rate limit. (HTTP 403)" }, ["a/one"], null, 0, 50 * MIN);
  assert.equal(b.sync.retryAt, MIN);
});

import { failedBoard } from "../mods/office/sync.js";
test("failedBoard: a failed topic search sets the same backoff on the board, keeping its data", () => {
  const b = failedBoard(cached, { stderr: "gh: Bad credentials (HTTP 401)" }, 500);
  assert.equal(b.sync.kind, "auth_required"); assert.equal(b.repos, cached.repos); assert.equal(b.at, 100);
  assert.equal(failedBoard(null, { thrown: "i/o timeout" }, 0).sync.kind, "offline");
});
