import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PALETTES, TEXT_PAIRS, MARK_PAIRS, SETTINGS_TEXT_PAIRS, contrast, mixOklab, toOklab } from "../mods/office/look.js";
import { shadeRoom, isMaskSprite } from "../mods/office/roomlight.js";

// a mixed toward b by t, channel by channel in sRGB: the naive blend mixOklab is measured against, and
// how a translucent colour lands on what is under it.
const mixSrgb = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
  .toString(16).padStart(2, "0")).join("");

const chroma = (hex) => { const [, a, b] = toOklab(hex); return Math.hypot(a, b); };

test("toOklab matches the reference values", () => {
  // Björn Ottosson's OKLab: white is L 1, sRGB red is L 0.628 a 0.225 b 0.126.
  const [L, a, b] = toOklab("#ff0000");
  assert.ok(Math.abs(L - 0.6280) < 1e-3 && Math.abs(a - 0.2249) < 1e-3 && Math.abs(b - 0.1258) < 1e-3, `${L} ${a} ${b}`);
  assert.ok(Math.abs(toOklab("#ffffff")[0] - 1) < 1e-4);
});

test("mixOklab keeps the ends and round-trips", () => {
  assert.equal(mixOklab("#c99a64", "#202b43", 0), "#c99a64");
  assert.equal(mixOklab("#c99a64", "#202b43", 1), "#202b43");
  assert.equal(mixOklab("#ffffff", "#000000", 0.5), "#636363"); // OKLab L 0.5 midway, not sRGB #808080
});

test("mixing toward the night and dusk inks keeps more colour than an sRGB mix", () => {
  // Oak floor, carpets and plaster pulled toward each mood's ink (scene.js DUSK/NIGHT) at the strengths the room uses.
  for (const ink of ["#202b43", "#523946"]) for (const c of ["#c99a64", "#b8855d", "#93a57f", "#b88a7a", "#e8dcc5"]) for (const k of [0.24, 0.34, 0.5]) {
    const ok = mixOklab(c, ink, k), plain = mixSrgb(c, ink, k);
    assert.ok(chroma(ok) >= chroma(plain) - 1e-3, `${c} -> ${ink} at ${k}: ${ok} (${chroma(ok).toFixed(3)}) < ${plain} (${chroma(plain).toFixed(3)})`);
  }
});

test("a blend through the grey between two opposite hues does not blow up its colour", () => {
  // Warm and cool of equal chroma cancel near the middle; the blend must stay no more colourful than its ends.
  for (const [a, b] of [["#c99a64", "#6f8fc0"], ["#b8855d", "#7f93b9"], ["#93a57f", "#a98fa9"]]) for (let t = 0.3; t <= 0.7; t += 0.0005) {
    const out = mixOklab(a, b, t);
    assert.ok(chroma(out) <= Math.max(chroma(a), chroma(b)) + 0.01, `${a} ${b} ${t.toFixed(4)}: ${out} ${chroma(out).toFixed(3)}`);
  }
});

// The Classic view's dusk and night used to be translucent overlays over the whole room: #0c143044
// (night) and #f2a65a14 (dusk), blended in sRGB. shadeRoom lights each colour the room draws instead.
const OVERLAYS = { night: ["#0c1430", 0x44 / 255], dusk: ["#f2a65a", 0x14 / 255] };
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const spriteColours = () => {
  const dir = new URL("../mods/office/art/", import.meta.url), out = new Set();
  for (const f of readdirSync(dir)) if (f.endsWith(".svg") && !isMaskSprite(f.slice(0, -4)))
    for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/#[0-9a-f]{6}(?![0-9a-z])/gi)) out.add(m[0].toLowerCase());
  // And the colours the room fills its masks with (art.js: people, carpets, the cat), and the backdrop.
  for (const m of read("mods/office/art.js").matchAll(/^(?:export )?const (?:HAIR|SKIN|SHIRT|LEGS|KIND|ZONES|CATS) = [^\n]*$/gm))
    for (const c of m[0].matchAll(/#[0-9a-f]{6}/gi)) out.add(c[0].toLowerCase());
  for (const ui of Object.values(PALETTES)) out.add(ui.backdrop).add(ui.roomInk);
  return [...out];
};

test("the Classic room at night keeps the plaster's colour that the old overlay greyed out", () => {
  // Wall plaster: the overlay left it at OKLab chroma 0.016, under half its daylight 0.033.
  assert.ok(chroma(mixSrgb("#e8dcc5", ...OVERLAYS.night)) < 0.02);
  assert.ok(chroma(shadeRoom("#e8dcc5", "night")) > 0.03, shadeRoom("#e8dcc5", "night"));
  assert.equal(shadeRoom("#e8dcc5", "day"), "#e8dcc5");
});

for (const mood of ["dusk", "night"]) test(`every Classic sprite colour keeps its colour at ${mood} and darkens as much as before`, () => {
  const colours = spriteColours();
  assert.ok(colours.length > 50, `${colours.length} colours`);
  for (const c of ["#7d93ad", "#f3cfae", "#d97757", "#d98a3d"]) assert.ok(colours.includes(c), `${c}: a carpet, skin, shirt or coat is not checked`);
  for (const c of colours) {
    const lit = shadeRoom(c, mood), old = mixSrgb(c, ...OVERLAYS[mood]);
    assert.ok(chroma(lit) >= chroma(old) - 0.005, `${c} at ${mood}: ${lit} (${chroma(lit).toFixed(3)}) < overlay ${old} (${chroma(old).toFixed(3)})`);
    assert.ok(Math.abs(toOklab(lit)[0] - toOklab(old)[0]) < 0.03, `${c} at ${mood}: ${lit} L ${toOklab(lit)[0].toFixed(3)} vs overlay ${old} L ${toOklab(old)[0].toFixed(3)}`);
  }
});

// ---- the audit ------------------------------------------------------------------------------------
// Every text colour is at least 4.5:1 on each surface it is set on (WCAG 2.1 SC 1.4.3), and every status
// mark at least 3:1 (SC 1.4.11), in Herdr's dark and light appearances. A translucent hover is laid over
// its surface before measuring.
const over = (top, under) => (top.length < 9 ? top : mixSrgb(under, top.slice(0, 7), parseInt(top.slice(7, 9), 16) / 255));
const failures = (pairs, min) => pairs.map(([fg, bg, what]) => [contrast(fg, bg), what ?? `${fg} on ${bg}`])
  .filter(([ratio]) => ratio < min).map(([ratio, what]) => `${what}: ${ratio.toFixed(2)}:1`);

for (const [name, U] of Object.entries(PALETTES)) {
  test(`HUD text is 4.5:1 and status marks 3:1 in the ${name} appearance, hovered surfaces included`, () => {
    const ui = { ...U };
    // A translucent hover is laid over what it sits on: chromeHover over the chrome (rail rows, the
    // queue card, the toolbar), segHover over the segmented control's trough.
    for (const b of ["rail", "queue", "backdrop"]) ui[`${b}+chromeHover`] = over(U.chromeHover, U[b]);
    ui["hover+segHover"] = over(U.segHover, U.hover);
    // In the light appearance the board list takes the shipped office.example.json's colors.board in place of paper.
    const board = name === "light" ? JSON.parse(read("mods/office/office.example.json")).colors?.board : undefined;
    if (board) ui.board = board;
    const hovered = (pairs) => pairs.flatMap(([f, b]) => [[f, b], ...(ui[`${b}+chromeHover`] ? [[f, `${b}+chromeHover`]] : [])]);
    const text = [
      ...hovered(TEXT_PAIRS),
      // A zone plaque under the pointer fills with queueEdge; the unpressed segment's label under the pointer.
      ["chromeInk", "queueEdge"], ["chromeText", "queueEdge"], ["chromeQuiet", "queueEdge"], ["soft", "hover+segHover"],
      ["queueHead", "queueEdge"],
      ...(board ? TEXT_PAIRS.filter(([, b]) => b === "paper").map(([f]) => [f, "board"]) : []),
    ];
    // A hovered zone plaque fills with queueEdge, under its working dot and its alert pill. The pill
    // carries its count in cream (4.5:1 on alert, checked above), so in the dark appearance it is read
    // by its words: no red there can be 3:1 on #3d3630 (luminance >= 0.215) and still carry cream at
    // 4.5:1 (<= 0.175). The alert pill never sits on a hovered rail row, so only the other marks are
    // laid over chromeHover.
    const marks = [...MARK_PAIRS, ...hovered(MARK_PAIRS.filter(([m]) => m !== "alert")).filter(([, b]) => b.includes("+")),
      ["workingOnChrome", "queueEdge"], ...(name === "light" ? [["alert", "queueEdge"]] : [])];
    const named = (pairs) => pairs.map(([f, b]) => [ui[f], ui[b], `${f} ${ui[f]} on ${b} ${ui[b]}`]);
    assert.deepEqual(failures(named(text), 4.5), []);
    assert.deepEqual(failures(named(marks), 3), []);
  });
}

for (const file of ["office", "office-light"]) {
  test(`the ${file} terminal theme meets 4.5:1`, () => {
    const t = JSON.parse(read(`themes/${file}.json`)), c = t.colors;
    const dark = contrast(t.background, "#000000") < contrast(t.background, "#ffffff");
    // ANSI 0 (black) on a dark terminal is a background colour; every other slot is text (the light
    // theme's ANSI 0 and 7 are dark greys, so they are held to 4.5:1 too). Selected text keeps 3:1 against the selection.
    const ansi = t.ansi.map((a, i) => [a, i]).filter(([, i]) => !(dark && i === 0));
    const text = [
      [t.foreground, t.background, "foreground"], [t.foreground, c.input, "foreground on input"], [t.foreground, t.selection, "foreground on selection"], [t.cursor, t.background, "cursor"],
      [c.accent_foreground, c.accent, "accent_foreground on accent"],
      ...["surface", "canvas", "chrome", "popover", "raised"].map((s) => [t.foreground, c[s], `foreground on ${s}`]),
      ...ansi.map(([a, i]) => [a, t.background, `ansi ${i}`]),
    ];
    assert.deepEqual(failures(text, 4.5), []);
    assert.deepEqual(failures(ansi.map(([a, i]) => [a, t.selection, `ansi ${i} on selection`]), 3), []);
  });
}

// ---- the settings dialog ----------------------------------------------------------------------------
// settings.js colours its text with Herdr's theme() roles, not look.js's. test/herdr-themes.json holds
// those roles as Herdr 0.1.20 resolves them (its themes(), read from a running mod): the shipped presets
// graphite, ink, moss and paper, and the office layout's own two themes with the roles Herdr fills in.
const HERDR_THEMES = JSON.parse(read("test/herdr-themes.json"));
const settingsSrc = read("mods/office/settings.js");
const BUTTON_HOVER_OPACITY = Number(settingsSrc.match(/hover\(\(h\) => h\.opacity\(([\d.]+)\)\)/)[1]);

test("the Herdr theme snapshot still matches the office's theme files", () => {
  const drift = [];
  for (const file of ["office", "office-light"]) {
    const t = JSON.parse(read(`themes/${file}.json`)), got = HERDR_THEMES[file].colors;
    for (const [k, v] of Object.entries({ background: t.background, ...t.colors })) if (got[k] !== v) drift.push(`${file} ${k} ${v} != ${got[k]}`);
  }
  assert.deepEqual(drift, []);
  assert.ok(["graphite", "ink", "moss"].every((n) => !HERDR_THEMES[n].light) && HERDR_THEMES.paper.light && HERDR_THEMES["office-light"].light);
});

for (const [name, { colors: c }] of Object.entries(HERDR_THEMES)) {
  test(`settings dialog text is 4.5:1 in Herdr's ${name} theme`, () => {
    const at = (surface) => surface.split("/").reduceRight((under, top) => over(c[top], under), "#000000");
    const pairs = SETTINGS_TEXT_PAIRS.map(([fg, bg]) => [c[fg], at(bg), `${fg} ${c[fg]} on ${bg} ${at(bg)}`]);
    // A button under the pointer is drawn at settings.js's hover opacity over the dialog: text and fill both fade toward popover.
    const fade = (x) => mixSrgb(c.popover, x, BUTTON_HOVER_OPACITY);
    pairs.push([fade(c.foreground), fade(c.raised), "hovered Cancel"], [fade(c.solid_foreground), fade(c.solid), "hovered Save"]);
    assert.deepEqual(failures(pairs, 4.5), []);
  });
}

test("every text role and surface settings.js sets is one the dialog audit checks", () => {
  const roles = (call) => [...settingsSrc.matchAll(new RegExp(`\\.${call}\\(([^()]*)\\)`, "g"))]
    .flatMap(([, arg]) => [...arg.matchAll(/\bt\.(\w+)/g)].map((m) => m[1]));
  const text = roles("text_color"), surfaces = roles("bg");
  assert.ok(text.length >= 8 && surfaces.length >= 6, `only ${text.length} text colours and ${surfaces.length} fills read`);
  const fg = new Set(SETTINGS_TEXT_PAIRS.map(([f]) => f)), bg = new Set(SETTINGS_TEXT_PAIRS.flatMap(([, b]) => b.split("/")));
  assert.deepEqual([...new Set(text)].filter((r) => !fg.has(r)), []);
  assert.deepEqual([...new Set(surfaces)].filter((r) => !bg.has(r)), []);
  assert.ok(BUTTON_HOVER_OPACITY > 0 && BUTTON_HOVER_OPACITY < 1, `hover opacity ${BUTTON_HOVER_OPACITY}`);
});

test("DESIGN.md's palette is look.js's, and its components pass", () => {
  const md = read("DESIGN.md"), front = md.split("---")[1];
  const colors = Object.fromEntries([...front.split("typography:")[0].matchAll(/^ {2}([\w-]+): "(#[0-9a-f]+)"/gm)].map((m) => [m[1], m[2]]));
  // The front matter names the light appearance's HUD roles and the dark appearance's chrome roles.
  const ROLE = { ink: "light.ink", "ink-soft": "light.soft", "ink-quiet": "light.quiet", cream: "light.cream", alert: "light.alert",
    info: "light.info", ok: "light.ok", paper: "light.paper", panel: "light.panel", edge: "light.edge", hover: "light.hover",
    "name-tag": "light.tag", "alert-text": "light.alertText", "working-green": "light.working", "idle-grey": "light.idle",
    rail: "dark.rail", "queue-card": "dark.queue", "queue-edge": "dark.queueEdge", "queue-alert": "dark.queueAlert", "queue-text": "dark.chromeText",
    "queue-head": "dark.queueHead", "dark-quiet": "dark.chromeQuiet", "dark-hover": "dark.chromeHover", divider: "dark.divider",
    "working-on-dark": "dark.workingOnChrome", leader: "light.leader" };
  const at = (path) => { const [mode, role] = path.split("."); return PALETTES[mode][role]; };
  const drift = Object.entries(ROLE).filter(([k, path]) => colors[k] !== at(path)).map(([k, path]) => `${k} ${colors[k]} != ${path} ${at(path)}`);
  // And the role table under Light and Dark Appearances.
  const rows = [...md.matchAll(/^\| (\w+) \| `(#[0-9a-f]+)` \| `(#[0-9a-f]+)` \|$/gm)];
  assert.ok(rows.length >= 30, `only ${rows.length} table rows read`);
  for (const [, role, light, dark] of rows) {
    if (PALETTES.light[role] !== light) drift.push(`table ${role} light ${light} != ${PALETTES.light[role]}`);
    if (PALETTES.dark[role] !== dark) drift.push(`table ${role} dark ${dark} != ${PALETTES.dark[role]}`);
  }
  assert.deepEqual(drift, []);
  const pairs = [...front.split("components:")[1].matchAll(/^ {2}([\w-]+):\n((?: {4}.*\n)+)/gm)].flatMap(([, name, body]) => {
    const bg = body.match(/backgroundColor: "\{colors\.([\w-]+)\}"/)?.[1], fg = body.match(/textColor: "\{colors\.([\w-]+)\}"/)?.[1];
    return bg && fg ? [[colors[fg], colors[bg], name]] : [];
  });
  assert.ok(pairs.length >= 8, `only ${pairs.length} components read`);
  assert.deepEqual(failures(pairs, 4.5), []);
});

// ---- status without colour ------------------------------------------------------------------------
// Each state has its own word on the name tag, and its own mark shape on the spaces card, so it reads in
// greyscale or with a colour-vision deficiency.
test("working, blocked, done and idle each have their own word and their own mark", () => {
  const words = Function(`return ${read("mods/office/main.js").match(/const STATUS_WORD = (\{[^}]*\})/)[1]}`)();
  const states = ["working", "blocked", "done", "idle"];
  assert.equal(new Set(states.map((s) => words[s])).size, 4, JSON.stringify(words));
  // Run board.js's own mark builder against a recorder in place of gpui's div().
  const src = read("mods/office/board.js").match(/const dot = \(status\) => \{[\s\S]*?\n\};/)[0];
  const record = () => { const calls = []; const el = new Proxy({}, { get: (_t, k) => k === "calls" ? calls : (...a) => (calls.push(`${String(k)}(${a})`), el) }); return el; };
  const U = PALETTES.dark, DOT = { working: () => U.working, blocked: () => U.alert, done: () => U.info, idle: () => U.idle };
  const dot = Function("div", "DOT", `${src} return dot;`)(record, DOT);
  // The shape is everything but the colour.
  const shapes = states.map((s) => dot(s).calls.map((c) => c.replace(/#[0-9a-f]{6}/g, "C")).join("."));
  assert.equal(new Set(shapes).size, 4, shapes.join(" | "));
});

test("the Classic view lights its room colour by colour, with no translucent overlay over it", () => {
  const main = read("mods/office/main.js");
  assert.doesNotMatch(main, /r\(0, 0, w, h, "#[0-9a-f]{8}"\)/, "a full-room overlay is back");
  // Every sprite, mask and person main.js draws in the room takes the room's mood.
  const calls = [...main.matchAll(/\b(spr|tint|person)\((?:[^()]|\([^()]*\))*\)/g)].map((m) => m[0]);
  assert.ok(calls.length > 20, `${calls.length} calls`);
  for (const call of calls) assert.match(call, /, mood\)$/, call);
});

// office.json's colors.board can be any hex (#36): boardSurface lightens one Board text can't be read
// on toward paper, keeping its hue, and leaves one that already passes alone.
test("Board text stays 4.5:1 on any colors.board, dark and saturated included", async () => {
  const { boardSurface } = await import("../mods/office/look.js");
  const L = PALETTES.light, texts = TEXT_PAIRS.filter(([, b]) => b === "paper").map(([f]) => f);
  for (const given of ["#000000", "#1e1e2e", "#3d3630", "#ff0000", "#0000ff", "#00ff00", "#ff00ff", "#c2341e", "#ffffff", "#f6efe3"]) {
    const bg = boardSurface(given);
    assert.match(bg, /^#[0-9a-f]{6}$/);
    assert.deepEqual(failures(texts.map((t) => [L[t], bg, `${t} ${L[t]} on ${bg} (from ${given})`]), 4.5), []);
  }
  // A colour Board text already reads on is kept; a saturated one keeps its hue.
  const kept = JSON.parse(read("mods/office/office.example.json")).colors.board;
  assert.equal(boardSurface(kept), kept);
  const [, a, b] = toOklab(boardSurface("#0000ff"));
  assert.ok(b < -0.02 && Math.abs(a) < Math.abs(b), `blue went ${boardSurface("#0000ff")}`);
  // Anything that isn't #rrggbb falls back to paper.
  for (const bad of [undefined, null, "", "#abc", "blue", 12]) assert.equal(boardSurface(bad), L.paper);
});
