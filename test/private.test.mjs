// Nothing personal or internal ships (#2, #55): no real product, private repo, customer or person.
//
// The names to keep out are private themselves, so the repository holds no list of them. Keep your
// own in `.private-names` at the repository's root, which git ignores: one regular expression a
// line, matched without regard to case; blank lines and lines starting with # are skipped. Where
// that file exists, every tracked text file is checked against it; elsewhere, CI included, the
// check is skipped.
//
// What is public on purpose is taken out before matching: the GitHub path the office is published
// under (<owner>/herdr-office, which the gallery's herdr.dev/layouts/<owner>/herdr-office ends in too,
// the owner read from the README's install line) and the copyright line in LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const ROOT = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const LIST = new URL(".private-names", ROOT);
const BINARY = /\.(png|webp|mp4|gif|jpe?g|ico|ttf|woff2?)$/i;

// The list's lines as patterns. A line that is not a valid regular expression fails the test by name.
export const privatePatterns = (list) => list.split("\n").map((line) => line.trim())
  .filter((line) => line && !line.startsWith("#")).map((line) => new RegExp(line, "i"));

// `text` with what is public on purpose removed: the published GitHub path, in plain text and as
// a regular expression spells it (\/), and LICENSE's copyright line.
export function withoutPublic(text, file, owner) {
  let out = text;
  if (owner) {
    const path = `${owner}/herdr-office`;
    out = out.replaceAll(path, "").replaceAll(path.replaceAll("/", "\\/"), "");
  }
  return file === "LICENSE" ? out.replace(/^Copyright \(c\) .*$/m, "") : out;
}

test("privatePatterns and withoutPublic: the list's lines match without case, and the published path is let through", () => {
  const patterns = privatePatterns("# products\nsecret ?sauce\n\n  \\bkiwi\\b  \n");
  assert.equal(patterns.length, 2);
  assert.ok(patterns[0].test("our Secret Sauce") && patterns[0].test("secretsauce") && !patterns[0].test("sauce"));
  assert.ok(patterns[1].test("a kiwi") && !patterns[1].test("kiwis"));
  assert.equal(withoutPublic("see github.com/acme/herdr-office and herdr.dev/layouts/acme/herdr-office", "README.md", "acme"), "see github.com/ and herdr.dev/layouts/");
  assert.equal(withoutPublic("layouts\\/acme\\/herdr-office$", "test/x.mjs", "acme"), "layouts\\/$");
  assert.equal(withoutPublic("acme/other-repo", "README.md", "acme"), "acme/other-repo");
  assert.equal(withoutPublic("MIT License\n\nCopyright (c) 2026 Acme\n\nPermission", "LICENSE", "acme"), "MIT License\n\n\n\nPermission");
  assert.equal(withoutPublic("Copyright (c) 2026 Acme", "README.md", "acme"), "Copyright (c) 2026 Acme");
});

test("no tracked file names anything on the private list (.private-names)", { skip: !existsSync(LIST) && "no .private-names here: see the top of this file" }, () => {
  const patterns = privatePatterns(read(".private-names"));
  assert.ok(patterns.length > 0, ".private-names lists nothing");
  const owner = /herdr\.dev\/layouts\/([a-z0-9-]+)\/herdr-office/.exec(read("README.md"))?.[1];
  const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => f && !BINARY.test(f));
  const found = [];
  for (const file of files) {
    if (!existsSync(new URL(file, ROOT))) continue;
    const text = withoutPublic(read(file), file, owner);
    for (const [n, line] of text.split("\n").entries())
      for (const pattern of patterns) if (pattern.test(line) || pattern.test(file)) found.push(`${file}:${n + 1}: ${pattern}`);
  }
  assert.deepEqual(found, []);
});
