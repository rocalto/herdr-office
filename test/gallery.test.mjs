// The repository is a Herdr gallery layout folder, laid out like ~/.config/herdr-app (#45): the gallery
// copies layouts/<name>.json and each mods/<name>/ it names, the themes, and merges the keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { firstRunOffice } from "../mods/office/officefile.js";
import { KEYS, parseOffice } from "../mods/office/rules.js";

const at = (path) => new URL(`../${path}`, import.meta.url);
const text = (path) => readFileSync(at(path), "utf8");
const json = (path) => JSON.parse(text(path));
const LAYOUT = json("layouts/office.json");

const modsNamed = (node, out = new Set()) => {
  if (Array.isArray(node)) for (const v of node) modsNamed(v, out);
  else if (node && typeof node === "object") {
    if (typeof node.mod === "string") out.add(node.mod);
    for (const v of Object.values(node)) modsNamed(v, out);
  }
  return out;
};

test("the layout's office mod is in mods/, and no copy of it is left at the root", () => {
  assert.ok(modsNamed(LAYOUT).has("office"));
  for (const f of ["mod.json", "main.js", "office.example.json", "jsconfig.json", "art.js"]) {
    assert.ok(existsSync(at(`mods/office/${f}`)), `mods/office/${f}`);
    assert.ok(!existsSync(at(f)), `${f} is still at the root`);
  }
  assert.ok(!existsSync(at("herdr")), "the old herdr/ folder is gone");
});

// The gallery copies the mod's folder as a fresh clone has it: office.example.json, never anyone's own
// office.json (git ignores it, test/officefile.test.mjs). The first office to start makes office.json
// from the example, so the new install shows the made-up company (#50).
test("a fresh copy of the mod makes its office.json from the shipped example on first run", async () => {
  const shipped = { "office.example.json": text("mods/office/office.example.json") };
  const folder = { ...shipped };
  const office = await firstRunOffice({
    read: async (name) => folder[name] ?? null,
    write: async (name, t, expected) => { assert.equal(folder[name] ?? null, expected); folder[name] = t; },
  });
  assert.equal(folder["office.json"], shipped["office.example.json"]);
  assert.equal(parseOffice(office.text).name, "Bramble & Co.");
});

test("neither the layout nor its mod claims to be cloned from another (#51)", () => {
  assert.ok(!("cloned_from" in LAYOUT), "layouts/office.json");
  assert.ok(!("cloned_from" in json("mods/office/mod.json")), "mods/office/mod.json");
});

test("the mod ships no font: nothing draws the old pixel-art one (#51)", () => {
  assert.ok(!existsSync(at("mods/office/fonts")), "mods/office/fonts");
  assert.doesNotMatch(text("RECIPE.md"), /PxPlus|fonts\//);
});

const docs = (dir) => readdirSync(at(dir)).filter((f) => f.endsWith(".md")).map((f) => `${dir}${f}`);

test("the design tool's .impeccable/ state stays out of git, and no doc mentions the tool (#51)", () => {
  assert.ok(text(".gitignore").split("\n").includes(".impeccable/"), ".gitignore");
  for (const f of [...docs(""), ...docs("docs/adr/")]) assert.doesNotMatch(text(f), /impeccable/i, f);
});

test("the preview SVG and both themes are where the layout names them", () => {
  assert.equal(LAYOUT.preview, "layouts/office.svg");
  assert.ok(existsSync(at(LAYOUT.preview)));
  assert.deepEqual(LAYOUT.theme, { light: "office-light", dark: "office" });
  for (const name of Object.values(LAYOUT.theme)) assert.ok(json(`themes/${name}.json`).ansi, `themes/${name}.json`);
});

test("keys.json and keys.macos.json hold only the layout's own section, as Herdr's defaults pair them", () => {
  for (const f of ["keys.json", "keys.macos.json"]) assert.deepEqual(Object.keys(json(f)), ["layout:office"], f);
});

test("the recipe and the gallery picture sit at the folder's root", () => {
  for (const f of ["RECIPE.md", "preview.png"]) assert.ok(existsSync(at(f)), f);
});

const pngSize = (path) => {
  const buf = readFileSync(at(path));
  assert.ok(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `${path} is not a PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
};

test("preview.png is a valid PNG matching the demo capture dimensions", () => {
  assert.deepEqual(pngSize("preview.png"), pngSize("docs/office-loop.png"));
});

// The gallery brief (#46): AGENTS.md's five sections in order, naming only what the repository has.
const RECIPE = readFileSync(at("RECIPE.md"), "utf8");

test("RECIPE.md has the gallery brief's five sections in order after the header, and no placeholder", () => {
  assert.match(RECIPE, /^# Herdr Office\n\n[^\n]+\n\n!\[Herdr Office\]\(preview\.png\)/);
  const heads = [...RECIPE.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(heads, ["What you see", "How it behaves", "Built from", "Watch out", "Done when"]);
  assert.doesNotMatch(RECIPE, /<!--/);
});

test("every repository path RECIPE.md names exists", () => {
  const paths = [...RECIPE.matchAll(/`((?:mods|layouts|themes|scripts|test)\/[^`\s<>]+|keys(?:\.macos)?\.json)`/g)].map((m) => m[1]);
  assert.ok(paths.length > 10, `only ${paths.length} paths found`);
  for (const p of paths) assert.ok(existsSync(at(p)), p);
});

// main.js answers each office.<c> command in its nextCommand loop as `c === "<c>"`. `office.json` is the
// settings file, not a command.
const MAIN = readFileSync(at("mods/office/main.js"), "utf8");
const bare = (command) => command.replace(/^office\./, "");
const answers = (command) => MAIN.includes(`c === "${bare(command)}"`);

test("every office command RECIPE.md names is one the mod answers, as is every palette entry and bound key", () => {
  const named = new Set([...RECIPE.matchAll(/`office\.(?!json`)([a-z-]+)`/g)].map((m) => m[1]));
  assert.ok(named.size >= 8, `only ${named.size} commands found`);
  for (const c of named) assert.ok(answers(c), `office.${c}`);
  for (const { command } of json("mods/office/mod.json").palette) assert.ok(named.has(bare(command)), `palette entry ${command} is missing from RECIPE.md`);
  for (const f of ["keys.json", "keys.macos.json"])
    for (const command of Object.values(json(f)["layout:office"])) assert.ok(answers(command), `${f}: ${command}`);
});

// The GitHub owner the office is published under, read from the README's install line rather than
// spelled here. The gallery names an entry by its repository, not by its layout:
// herdr.dev/layouts/<owner>/herdr-office.
const INSTALL_LINE = /^Read ~\/\.config\/herdr-app\/AGENTS\.md, then add this layout: herdr\.dev\/layouts\/([a-z0-9-]+)\/herdr-office$/m;
const OWNER = INSTALL_LINE.exec(text("README.md"))?.[1];

test("README's agent install prompt points at the gallery, under the owner RECIPE.md's pictures come from", () => {
  assert.ok(OWNER, "README.md has no install line for herdr.dev/layouts/<owner>/herdr-office");
  const hosts = [...RECIPE.matchAll(/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\//g)];
  assert.ok(hosts.length > 0, "RECIPE.md links no picture from the repository");
  for (const [, owner, repo] of hosts) assert.deepEqual([owner, repo], [OWNER, "herdr-office"]);
});

// A README `## <heading>` section, up to the next `## `.
const readmeSection = (heading) => {
  const [, after] = text("README.md").split(new RegExp(`^## ${heading}$`, "m"));
  assert.ok(after !== undefined, `README has no "## ${heading}"`);
  return after.split(/^## /m)[0];
};

test("README's contributor notes say the live-files test runs only where ~/.config/herdr-app holds the office (#51)", () => {
  const notes = readmeSection("For contributors").split(/^### /m)[0];
  assert.match(notes, /only runs where `~\/\.config\/herdr-app` holds the office\b.*\bis skipped elsewhere/);
});

// `node --test test/` only works from Node 26; a bare `node --test` finds test/ on every supported Node.
test("the README, RECIPE.md and CI all run the tests the same way, with a bare `node --test`", () => {
  assert.match(readmeSection("For contributors"), /^node --test$/m);
  assert.match(text(".github/workflows/test.yml"), /^\s*- run: node --test$/m);
  for (const f of ["README.md", "RECIPE.md", "PRODUCT.md", "docs/adr/0002-pure-rules-control-plane.md", ".github/workflows/test.yml"])
    assert.doesNotMatch(text(f), /node --test test\//, f);
});

// The repository is MIT-licensed (#2, #52).
test("LICENSE at the root holds the MIT licence with a copyright year and holder (#52)", () => {
  const licence = text("LICENSE");
  assert.match(licence, /^MIT License\n\nCopyright \(c\) 20\d\d \S[^\n]*\n/);
  assert.match(licence, /Permission is hereby granted, free of charge, to any person obtaining a copy/);
  assert.match(licence, /THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND/);
});

test("README's Licence section names MIT and links LICENSE (#52)", () => {
  assert.match(readmeSection("Licence"), /\bMIT\b.*\]\(LICENSE\)/);
});

const trackedFiles = () => execFileSync("git", ["ls-files"], { cwd: at("."), encoding: "utf8" }).split("\n").filter(Boolean);

test("the repository bundles no font or sound file (#52)", () => {
  assert.deepEqual(trackedFiles().filter((f) => /\.(ttf|otf|woff2?|eot|mp3|wav|ogg|flac|m4a|aac)$/i.test(f)), []);
});

// The family each `.font_family(NAME)` in the mod draws with, read from its `const NAME = "<family>"`.
const fontFamiliesIn = (source) => [...new Set([...source.matchAll(/font_family\((\w+)\)/g)].map(([, name]) => {
  const declared = source.match(new RegExp(`const ${name} = "([^"]+)"`));
  assert.ok(declared, `no const ${name} = "<family>" in the mod`);
  return declared[1];
}))].sort();

test("README's Licence section lists what the office bundles from elsewhere, with its licence, and the fonts it only names (#52)", () => {
  const section = readmeSection("Licence");
  for (const file of ["test/herdr-themes.json", "mods/office/jsconfig.json"])
    assert.match(section, new RegExp(`\`${file.replace(/[./]/g, "\\$&")}\`[^\\n]*Herdr, Apache License 2\\.0 \\(\\[copy\\]\\(licenses/Apache-2\\.0\\.txt\\)\\)`), file);
  assert.match(text("licenses/Apache-2.0.txt"), /^\s*Apache License\n\s*Version 2\.0, January 2004\n/);
  // Nothing ships under an unstated licence: the layout the office began as is credited, its code rewritten (#2).
  assert.doesNotMatch(section, /None stated/);
  assert.match(section, /^### Credit\n\n[^\n]*`zuccs`[^\n]*none of that layout's files ship here\.$/m);
  assert.match(section, /`mods\/office\/seeded\.js`[^\n]*public-domain[^\n]*FNV-1a[^\n]*mulberry32/);
  const mod = trackedFiles().filter((f) => f.startsWith("mods/office/") && f.endsWith(".js")).map(text).join("\n");
  assert.deepEqual(fontFamiliesIn(mod), ["Geist", "Geist Mono"]);
  for (const family of fontFamiliesIn(mod)) assert.ok(section.includes(family), family);
  assert.match(section, /Fonts are not bundled/);
});

// The mod and layout go by their public name, `office` (#2, #53). The old one ended in the owner's
// name, so it is built from the README's install line and this file does not spell it.
const OLD_NAME = `office-${OWNER}`;

test("no tracked file is named for, or names, the mod's old name (#53)", () => {
  assert.deepEqual(trackedFiles().filter((f) => f.includes(OLD_NAME)), []);
  const naming = trackedFiles().filter((f) => !/\.(png|webp|mp4|gif|jpe?g)$/i.test(f) && existsSync(at(f)) && text(f).includes(OLD_NAME));
  assert.deepEqual(naming, []);
});

// The tests above pin the folder, layout, preview, themes and keys section; this one pins the prefixes.
test("every bound key, palette entry and shared value is an office.* name (#53)", () => {
  const prefixed = (name, where) => assert.match(name, /^office\.[A-Za-z-]+$/, where);
  for (const f of ["keys.json", "keys.macos.json"]) for (const c of Object.values(json(f)["layout:office"])) prefixed(c, f);
  for (const { command } of json("mods/office/mod.json").palette) prefixed(command, "mod.json");
  for (const [k, v] of Object.entries(KEYS)) prefixed(v, `KEYS.${k}`);
});
