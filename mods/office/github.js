import { exec, window as appWindow } from "herdr";
import { openUrlCommand, isGithubUrl, buildQuery, remoteResult, buildTopicQuery, parseTopics } from "./rules.js";
import { settleBoard, failedBoard, syncBlocked, classifyGhError } from "./sync.js";

// GitHub through the `gh` CLI: one GraphQL call per refresh. Never throws.
// A failure is classified (sync.js: auth_required, rate_limited, offline, failed) and keeps the last
// good data; while its backoff runs (syncBlocked), no call is made at all, so a rate limit, an
// expired token or no network never turns into a stream of requests.

// Opens a GitHub link in the person's browser, on any platform; anything else is ignored.
export function openGithub(url) {
  if (!isGithubUrl(url)) return;
  const [cmd, args] = openUrlCommand(url, appWindow()?.platform);
  exec(cmd, args).catch(() => {});
}

export async function fetchBoard(repos, prev, { manual = false } = {}) {
  const now = Date.now();
  if (syncBlocked(prev?.sync, now, { manual })) return prev;
  let answer;
  try {
    // A repo GitHub can't find fails the command, but the others' data is in stdout: settleBoard reads it.
    const res = await exec("gh", ["api", "graphql", "-f", "query=" + buildQuery(repos)], { timeout: 20000 });
    answer = { stdout: res.stdout, stderr: res.stderr };
  } catch (e) {
    answer = { thrown: String(e?.message ?? e) };
  }
  const board = settleBoard(answer, repos, prev, now);
  if (board.sync?.kind !== "rate_limited" || classifyGhError(answer).secondary) return board;
  // Rate limited: wait for GitHub's own reset. Reading it is free (the rate_limit endpoint doesn't count).
  return settleBoard(answer, repos, prev, now, await graphqlReset());
}

// When the GraphQL rate limit resets (ms), or null.
async function graphqlReset() {
  try {
    const res = await exec("gh", ["api", "rate_limit", "--jq", ".resources.graphql.reset"], { timeout: 10000 });
    const s = Number(res.stdout.trim());
    return res.code === 0 && s > 0 ? s * 1000 : null;
  } catch {
    return null;
  }
}

// Per topic slug, its owners' repos tagged with it: { bySlug }, a slug whose search failed left out.
// When the call failed, { failed }: the board record with that failure's backoff (failedBoard), so
// a setup with only topic spaces backs off too; the caller keeps the last answer.
export async function fetchTopics(searches, prevBoard = null) {
  if (!searches.length) return { bySlug: {} };
  const now = Date.now();
  let answer;
  try {
    const res = await exec("gh", ["api", "graphql", "-f", "query=" + buildTopicQuery(searches)], { timeout: 20000 });
    const bySlug = parseTopics(res.stdout, searches.map((x) => x.slug));
    if (bySlug) return { bySlug };
    answer = { stdout: res.stdout, stderr: res.stderr };
  } catch (e) {
    answer = { thrown: String(e?.message ?? e) };
  }
  const failure = classifyGhError(answer);
  const reset = failure.kind === "rate_limited" && !failure.secondary ? await graphqlReset() : null;
  return { failed: failedBoard(prevBoard, answer, now, reset) };
}

// A folder's GitHub repo, null when it has no GitHub origin, undefined when the lookup failed.
export async function remoteOf(cwd, machine) {
  try {
    return remoteResult(await exec("git", ["-C", cwd, "remote", "get-url", "origin"], { timeout: 5000, ...(machine ? { on: machine } : {}) }));
  } catch {
    return undefined;
  }
}
