// The interface's colours by role, one set for each of Herdr's appearances (Settings > Look >
// Appearance, or the theme picker). No host imports, so the tests read it. It does hold state: UI is
// one mutable object every module reads at draw time, and applyLook swaps its values for the appearance;
// boardSurface keeps a small cache of the Board surfaces it has fitted (BOARD_SURFACES).
//
// Text roles, each at least 4.5:1 on every surface it sits on (TEXT_PAIRS, checked by test/look.test.mjs;
// test/contrast.test.mjs adds the hovered surfaces). SETTINGS_TEXT_PAIRS names the settings dialog's
// pairs in Herdr's theme() roles, not these:
//   ink/soft/quiet: primary, secondary and low-key text on the HUD's cards, panel and tags
//   cream: text on an alert fill; alertText: secondary text there
//   alertInk: needs-you and errors set as text; info: in-flight work; ok: done
//   chromeInk/chromeText/chromeQuiet: primary, secondary and quietest text on the chrome
//   queueHead: the needs-you card's title while someone waits; toggleInk: a pressed toolbar button
// Surfaces:
//   paper: the HUD cards, the Board panel (in the light appearance, office.json's colors.board
//   through boardSurface), the hover note; panel: the panel header; tag: a desk's
//   name tag; hover: a row under the pointer and the segmented control's trough; segHover: an
//   unpressed segment under the pointer; edge: hairlines and card borders
//   backdrop: around the room; rail: the bar under the floor and the zone plaques; queue, queueEdge:
//   the needs-you card and the view toolbar; chromeHover: a chrome row under the pointer; divider: a
//   chrome hairline; toggleOn(Hover): a pressed toolbar button
// Marks (non-text, at least 3:1 on what they sit on, MARK_PAIRS): alert (the needs-you fill, the one
//   loud colour), queueAlert (the needs-you card's edge and dots), working, workingOnChrome, info, idle.
// The room is illustration and keeps its own colours whatever the appearance: leader (the line from
//   a name tag down to its desk), roomInk (text drawn on room art, like a chat bubble), shadow.
const DARK = {
  ink: "#f3ece2", soft: "#d3c9bb", quiet: "#aba194", cream: "#fffaf2",
  alert: "#d43b22", alertInk: "#ff8f78", alertText: "#fffaf2", info: "#8fb4ec", ok: "#86d1a0",
  paper: "#26211d", panel: "#2b2622", tag: "#2f2924", hover: "#3a332d", segHover: "#ffffff14", edge: "#4a433c",
  backdrop: "#2e2823", rail: "#2a2622", queue: "#2a2420", queueEdge: "#3d3630", chromeHover: "#ffffff17", divider: "#4a433c",
  chromeInk: "#fffaf2", chromeText: "#d9cfc2", chromeQuiet: "#b2a89b",
  toggleOn: "#ede6da", toggleOnHover: "#d8cfc0", toggleInk: "#24201b",
  queueAlert: "#ff6a4f", queueHead: "#ffd9cf",
  working: "#5fbf7f", workingOnChrome: "#5fbf7f", idle: "#9a9184",
  leader: "#b9ad9a", roomInk: "#24201b", shadow: "#1a120a",
};
const LIGHT = {
  ink: "#24201b", soft: "#574f45", quiet: "#6a6257", cream: "#fffaf2",
  alert: "#c2341e", alertInk: "#b0301b", alertText: "#ffe9e2", info: "#2b5797", ok: "#2f6e47",
  paper: "#fbf8f2", panel: "#f2ede4", tag: "#fffdf8", hover: "#ede6da", segHover: "#ffffff80", edge: "#d8cfc0",
  backdrop: "#e7dfd2", rail: "#efe9df", queue: "#fbf8f2", queueEdge: "#d8cfc0", chromeHover: "#0000000d", divider: "#d3c9b9",
  chromeInk: "#24201b", chromeText: "#4f483f", chromeQuiet: "#5e564c",
  toggleOn: "#e2d7c6", toggleOnHover: "#d6c8b2", toggleInk: "#24201b",
  queueAlert: "#c2341e", queueHead: "#a3271a",
  working: "#3f9a5a", workingOnChrome: "#278346", idle: "#8a8174",
  leader: "#b9ad9a", roomInk: "#24201b", shadow: "#1a120a",
};
export const PALETTES = { dark: DARK, light: LIGHT };

// Every [text, surface] the HUD sets, by role.
export const TEXT_PAIRS = [
  ...["ink", "soft", "quiet", "alertInk", "info", "ok"].map((t) => [t, "paper"]),
  ...["ink", "soft", "quiet", "alertInk", "info"].map((t) => [t, "hover"]),
  ...["ink", "soft"].map((t) => [t, "panel"]),
  ...["ink", "quiet", "alertInk"].map((t) => [t, "tag"]),
  ["cream", "alert"], ["alertText", "alert"], ["alert", "cream"],
  ...["chromeInk", "chromeText", "chromeQuiet"].flatMap((t) => [[t, "rail"], [t, "queue"], [t, "backdrop"]]),
  ...["chromeInk", "chromeText", "chromeQuiet"].map((t) => [t, "queueEdge"]), ["queueHead", "queue"], ["alertInk", "panel"],
  ["toggleInk", "toggleOn"], ["toggleInk", "toggleOnHover"],
];
// Every [text, surface] the settings dialog (settings.js) sets, by Herdr theme() role. The dialog sits
// on popover; "a/b" is the translucent a laid over b (hover and selected are translucent in Herdr's
// themes). test/contrast.test.mjs checks each pair in Herdr's shipped themes, and that settings.js
// sets no text role missing here.
export const SETTINGS_TEXT_PAIRS = [
  // Title, labels, owner suggestions; hints, section headings, "Esc", the footer note and "Reading
  // office.json…" (dim, under 4.5:1 on popover in every shipped theme, is not used); errors.
  ["foreground", "popover"], ["muted", "popover"], ["blocked", "popover"],
  // Esc and an owner suggestion under the pointer.
  ["foreground", "hover/popover"],
  // Inputs, and the motion control's unpressed and pressed segments.
  ["foreground", "background"], ["muted", "background"], ["foreground", "selected/background"],
  // An owner row, its Remove (and Remove under the pointer), the Cancel button, the broken-file notice.
  ["foreground", "raised"], ["muted", "raised"], ["foreground", "hover/raised"], ["blocked", "raised"],
  // The Save button. Disabled, it fades to 40%: an inactive control, which WCAG 1.4.3 exempts. Input
  // placeholders are drawn by Herdr's Input in a colour the dialog cannot set, so they are not listed.
  ["solid_foreground", "solid"],
];
// Every [mark, surface] for status dots, pills and edges.
export const MARK_PAIRS = [
  ...["working", "info", "idle", "alert"].map((m) => [m, "tag"]),
  ...["working", "info", "idle", "alert"].map((m) => [m, "paper"]),
  ["workingOnChrome", "rail"], ["workingOnChrome", "queue"], ["queueAlert", "queue"], ["alert", "rail"],
];

// ---- colour math --------------------------------------------------------------------------------
// Plain functions on "#rrggbb" strings, no dependencies.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toHex = (rgb) => "#" + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("");

// WCAG 2 contrast ratio of two #rrggbb colours (1 to 21).
const lum = (hex) => {
  const [r, g, b] = channels(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// "#rrggbb" to OKLab [L, a, b] (Björn Ottosson, 2020) and back; out-of-gamut results clip to sRGB.
export function toOklab(hex) {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return toHex([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map(toGamma));
}

// Colour a mixed toward b by t (0..1) in OKLab, with chroma carried straight from a's to b's. An sRGB
// blend of warm oak toward the cool night ink dips through grey, and so does a plain OKLab one (the
// two hues cancel); this keeps the OKLab blend's hue and even lightness steps but not its loss of
// colour, so dusk and night stay rich. The 3D room's Day/Dusk/Night shading (scene.js) mixes every face
// toward its mood's ink and light with this, and the Classic room's light (roomlight.js) every colour.
// Results are memoised: most of the room's mixes repeat between frames.
const MIXED = new Map();
export function mixOklab(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const key = a + b + t;
  let out = MIXED.get(key);
  if (!out) {
    const p = toOklab(a), q = toOklab(b);
    const [L, x, y] = p.map((v, i) => v + (q[i] - v) * t);
    const c = Math.hypot(x, y), want = Math.hypot(p[1], p[2]) * (1 - t) + Math.hypot(q[1], q[2]) * t;
    const k = c > 1e-4 ? want / c : 1;
    out = fromOklab([L, x * k, y * k]);
    if (MIXED.size > 4096) MIXED.clear();
    MIXED.set(key, out);
  }
  return out;
}

// The Board's surface in the light appearance from office.json's colors.board, which can be any hex.
// Every text role set on paper must stay 4.5:1 on it, so a colour too dark or too saturated for
// that is mixed toward paper in OKLab, keeping its hue, by the least step that passes; paper itself
// passes. Anything but "#rrggbb" is paper.
const BOARD_SURFACES = new Map();
const PAPER_TEXT = TEXT_PAIRS.filter(([, s]) => s === "paper").map(([t]) => LIGHT[t]);
const boardTextReads = (bg) => PAPER_TEXT.every((t) => contrast(t, bg) >= 4.5);
export function boardSurface(color) {
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return LIGHT.paper;
  const key = color.toLowerCase();
  let out = BOARD_SURFACES.get(key);
  if (!out) {
    out = LIGHT.paper;
    for (let i = 0; i < 100; i++) {
      const c = mixOklab(key, LIGHT.paper, i / 100);
      if (boardTextReads(c)) { out = c; break; }
    }
    if (BOARD_SURFACES.size > 64) BOARD_SURFACES.clear();
    BOARD_SURFACES.set(key, out);
  }
  return out;
}

// UI is one object every module reads at draw time; applyLook swaps its values in place.
export const UI = { ...DARK };
let dark = true;
export const isDark = () => dark;
export function applyLook(next) {
  dark = next !== false;
  const set = dark ? DARK : LIGHT;
  if (UI.paper !== set.paper) Object.assign(UI, set);
}

// One copy's view of the appearance: applies it, and says whether it flipped since this copy's last
// look (never on the first). Copies share UI, so each keeps its own last look to know it must redraw
// what it retains (the room copy's scene pieces); Herdr re-renders every copy on a theme change.
export function appearanceWatcher() {
  let last;
  return (next) => {
    applyLook(next);
    const flipped = last !== undefined && last !== dark;
    last = dark;
    return flipped;
  };
}
