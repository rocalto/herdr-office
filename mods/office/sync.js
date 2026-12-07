import { parseGraphql, updatedLabel, firstLine } from "./rules.js";
import { RETRY_BASE_MS, backoffMs } from "./lastgood.js";

// How the board's GitHub sync failed and when it may try again. Pure: github.js runs `gh`, this
// reads what came back. No imports from the runtime, so Node tests it.


const AUTH_RE = /HTTP 401|Bad credentials|gh auth login|not logged in|authentication required|token .*(expired|revoked)|requires authentication/i;
const RATE_RE = /rate limit|HTTP 429|RATE_LIMITED|abuse detection/i;
const OFFLINE_RE = /error connecting to|check your internet connection|no such host|dial tcp|connection (refused|reset)|network is unreachable|i\/o timeout|timed? ?out|deadline exceeded|TLS handshake|HTTP 50[234]|Something went wrong while executing your query/i;

// The GraphQL `errors` in gh's stdout (it prints the body even when the command fails), or [].
export function graphqlErrors(stdout) {
  try {
    const errors = JSON.parse(stdout)?.errors;
    return Array.isArray(errors) ? errors.filter((e) => e && typeof e === "object") : [];
  } catch { return []; }
}

// One `gh` failure as { kind, message }: what the person can do about it, not the raw text.
// `stderr`/`stdout` from a finished command, `thrown` when exec rejected (couldn't start, timed out).
//   auth_required  the token is missing or expired: run `gh auth login`
//   rate_limited   GitHub's API limit (primary or secondary): wait for it
//   offline        GitHub can't be reached, or is down
//   failed         anything else (gh missing, a bad answer)
export function classifyGhError({ stderr = "", stdout = "", thrown = null } = {}) {
  const errors = graphqlErrors(stdout);
  const text = [stderr, thrown, ...errors.map((e) => `${e.type ?? ""} ${e.message ?? ""}`)].filter(Boolean).join("\n");
  if (errors.some((e) => e.type === "RATE_LIMITED") || RATE_RE.test(text))
    // A secondary limit (too many at once) lifts in about a minute; the hourly reset is for the primary one.
    return { kind: "rate_limited", message: "GitHub rate limit reached", secondary: /secondary|abuse/i.test(text) };
  if (AUTH_RE.test(text)) return { kind: "auth_required", message: "Sign in again: run gh auth login" };
  if (OFFLINE_RE.test(text)) return { kind: "offline", message: "Can't reach GitHub" };
  if (/ENOENT|not found|No such file/i.test(String(thrown ?? ""))) return { kind: "failed", message: "Install the gh CLI" };
  const msg = firstLine(stderr).replace(/^gh:\s*/, "") || firstLine(thrown) || "no data from GitHub";
  return { kind: "failed", message: msg };
}

// ---- Backoff: the mod never hammers the GraphQL API (lastgood.js backoffMs) ----

export const RETRY_MAX_MS = 30 * 60_000, AUTH_RETRY_MS = 5 * 60_000;
export const RATE_MAX_MS = 60 * 60_000, RESET_PAD_MS = 5_000, MANUAL_GAP_MS = 10_000;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// The sync record after a failed fetch: `prev` is the last record (null after a success), `failure`
// classifyGhError's answer, `resetAt` GitHub's rate-limit reset (ms) when it could be read.
// Each failure in a row doubles the wait from a minute, up to 30; a rate limit waits for its reset.
export function failedSync(prev, failure, now, resetAt = null) {
  const failures = (prev?.failures ?? 0) + 1;
  const doubling = backoffMs(failures, RETRY_MAX_MS);
  let wait = doubling;
  if (failure.kind === "auth_required") wait = Math.max(AUTH_RETRY_MS, doubling);
  else if (failure.kind === "rate_limited")
    wait = resetAt != null ? clamp(resetAt - now + RESET_PAD_MS, RETRY_BASE_MS, RATE_MAX_MS) : Math.min(doubling, RATE_MAX_MS);
  return { kind: failure.kind, message: failure.message ?? "", failures, tried: now, retryAt: now + wait };
}

// Whether a fetch must wait. A manual refresh (the person just ran `gh auth login`, or is back
// online) goes ahead, unless GitHub said to slow down or the last try was under 10 s ago.
export function syncBlocked(sync, now, { manual = false } = {}) {
  if (!sync?.failures || sync.retryAt == null) return false;
  if (manual && sync.kind !== "rate_limited") return now - (sync.tried ?? 0) < MANUAL_GAP_MS;
  return now < sync.retryAt;
}

// ---- One fetch's answer, as the board's shared record ----

// The board after `gh api graphql` (`answer`: its stdout and stderr, or `thrown` when exec rejected):
//   { at, ok, error, repos, sync }. `sync` is null when all went well, else what went wrong:
//   partial  the answer came, but some repos errored (not "not found"): they keep their last data
//   any failure kind (classifyGhError), with backoff (failedSync): every repo keeps its last data,
//            and `at` stays the time of that data.
export function settleBoard(answer, repos, prev, now, resetAt = null) {
  const { stdout = "", stderr = "", thrown = null } = answer ?? {};
  const parsed = thrown == null ? parseGraphql(stdout, repos) : { ok: false };
  const failure = classifyGhError({ stdout, stderr, thrown });
  if (!parsed.ok || failure.kind === "rate_limited") return failedRecord(prev, failure, now, resetAt);
  // Errors on an alias other than NOT_FOUND (SAML, forbidden, a timeout on one repo): that repo
  // keeps its last answer, or shows empty. Either way it counts as fetched, so it waits for the next
  // refresh like the rest rather than making every minute's timer due (fetchDue's "missing" rule).
  const broken = new Set();
  for (const e of graphqlErrors(stdout)) {
    const alias = Array.isArray(e.path) ? String(e.path[0] ?? "") : "";
    const i = /^r\d+$/.test(alias) ? Number(alias.slice(1)) : -1;
    if (e.type !== "NOT_FOUND" && i >= 0 && i < repos.length && parsed.repos[repos[i]]?.found === false) broken.add(repos[i]);
  }
  const out = { ...parsed.repos };
  for (const r of broken) {
    if (prev?.repos && Object.hasOwn(prev.repos, r)) out[r] = prev.repos[r];
    else out[r] = { found: true, name: null, prCount: 0, prs: [], issueCount: 0, issues: [] };
  }
  const list = [...broken];
  const sync = list.length ? { kind: "partial", failures: 0, retryAt: null, tried: now, repos: list,
    message: `${list.length} repo${list.length === 1 ? "" : "s"} didn't load: ${list.join(", ")}` } : null;
  return { at: now, ok: true, error: null, repos: out, sync };
}

// The board after any other failed call (the topic search): same backoff, last data kept.
export function failedBoard(prev, answer, now, resetAt = null) {
  return failedRecord(prev, classifyGhError(answer ?? {}), now, resetAt);
}

// The board keeps its last good data: `repos` and `at` (when it came) stay as they were.
function failedRecord(prev, failure, now, resetAt) {
  const sync = failedSync(prev?.sync?.failures ? prev.sync : null, failure, now, failure.secondary ? null : resetAt);
  return { at: prev?.at ?? null, ok: false, error: sync.message, repos: prev?.repos ?? {}, sync };
}

// ---- What the header and the board say ----

const LABEL = { rate_limited: "rate limited", auth_required: "signed out", offline: "offline", failed: "sync failed" };

// { label, detail, alert }: the label is the header's "updated 3 min ago" or the trouble in two words;
// the detail what to do and when the next try is.
export function syncStatus(board, now) {
  if (!board) return { label: "loading", detail: "", alert: false };
  const s = board.sync;
  if (board.ok) return { label: updatedLabel(board, now), detail: s?.kind === "partial" ? s.message : "", alert: s?.kind === "partial" };
  if (!s) return { label: "offline", detail: board.error ?? "", alert: true };
  const left = (s.retryAt ?? now) - now;
  const when = left > 0 ? `retry in ${Math.max(1, Math.ceil(left / 60_000))} min` : "retrying";
  return { label: LABEL[s.kind] ?? "offline", detail: [s.message, when].filter(Boolean).join(" · "), alert: true };
}
