// Zone plaques along the front of the room, placed so that none overlaps another (tested in
// test/plaques.test.mjs).

export const PLAQUE_H = 24;

// Two plaques { cx, y, w, h } (y the top) overlap when they share any area, nearer than `gap` px
// counted as touching.
const overlaps = (a, b, gap) => Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

// Plaques in screen px, each { cx, y, w, h } with y the top it would like, and optionally
// `compact: { y, w }`, its smaller form (swatch and count) for when it has no room. Placed in the
// given order, each one takes the clear spot nearest to where it would like to be, a move up
// (onto the floor) counting double, and below before above, then right before left, on a tie:
//   1. in full, moved only up or down, at most `reach` px;
//   2. failing that, compact, anywhere in the window, beside another plaque if it must be;
//   3. failing that, it is left out (null).
// Nothing reaches above `top`, past `bottom`, or past `left` and `right`. Returns each plaque's
// { y, dx, compact }, dx how far it moved sideways, or null.
export function placePlaques(items, { gap = 4, top = 0, bottom = Infinity, left = -Infinity, right = Infinity, reach = 3 * (PLAQUE_H + 4) } = {}) {
  const placed = [];
  return items.map((it) => {
    const forms = [{ y: it.y, w: it.w, compact: false, reach, side: false }];
    if (it.compact) forms.push({ y: it.compact.y, w: it.compact.w, compact: true, reach: Infinity, side: true });
    for (const form of forms) {
      const want = Math.max(top, Math.min(bottom - it.h, form.y)), half = form.w / 2;
      const cost = (q) => (q.y < want ? 2 : 1) * Math.abs(q.y - want) + Math.abs(q.x - it.cx);
      // The nearest clear spot is where it wants to be or flush against a plaque already placed.
      const ys = [want, ...placed.flatMap((p) => [p.y + p.h + gap, p.y - gap - it.h])]
        .filter((y) => y >= top && y + it.h <= bottom && Math.abs(y - want) <= form.reach);
      const xs = [it.cx, ...(form.side ? placed.flatMap((p) => [p.cx + p.w / 2 + gap + half, p.cx - p.w / 2 - gap - half]) : [])]
        .filter((x) => x - half >= left && x + half <= right);
      const spots = ys.flatMap((y) => xs.map((x) => ({ x, y })))
        .sort((a, b) => cost(a) - cost(b) || b.y - a.y || b.x - a.x);
      for (const { x, y } of spots) {
        const box = { cx: x, y, w: form.w, h: it.h };
        if (placed.some((p) => overlaps(p, box, gap))) continue;
        placed.push(box);
        return { y, dx: x - it.cx, compact: form.compact };
      }
    }
    return null;
  });
}

// The px a character of a plaque's 12px text is given, and the ⋯ button beside it with its gap.
// The name truncates to fit, so a plaque never takes more than plaqueWidth gives it.
const CH = 7, MENU = 3 + 26;

// A plaque's padding (8 px a side), border and 9 px swatch; "+ Space" has its text in the swatch's place.
const SHELL = 8 * 2 + 2 + 9;
export const NEW_SPACE_W = SHELL + "+ Space".length * CH;

// The words in a plaque's needs-you badge, for `need` blocked agents.
export const needWords = (need) => `${need} need${need > 1 ? "" : "s"} you`;

// How wide a zone's plaque is in full (swatch, name, counts) and compact (swatch and the count that
// matters most), in px, with `menu` its ⋯ button beside it.
export function plaqueWidth({ name, need = 0, work = 0, count = 0, menu = false }) {
  const extra = menu ? MENU : 0, working = work ? 7 + 10 + String(work).length * CH : 0;
  const tail = need ? 7 + 12 + needWords(need).length * CH + working : working || 7 + String(count).length * CH;
  const short = need ? 7 + 12 + String(need).length * CH : 7 + String(work || count).length * CH;
  return { w: SHELL + 7 + name.length * CH + tail + extra, compact: SHELL + short + extra };
}

// A zone plaque for placePlaques, centred on screen point (x, y) just outside the floor's front edge.
// The classic view drops it by a quarter of its width, which clears the 2:1 slope of that edge; the
// perspective view stands it just below the point.
export function plaqueItem(x, y, size, perspective) {
  const drop = (w) => y + (perspective ? 8 : w / 4 + 4);
  return { cx: x, y: drop(size.w), w: size.w, h: PLAQUE_H, compact: { y: drop(size.compact), w: size.compact } };
}

// The room's "+ Space" plaque for placePlaques, at screen point (x, y) in the lounge. Its compact
// form is a bare "+".
export function newSpaceItem(x, y, perspective) {
  const at = y + (perspective ? 8 : 18);
  return { cx: x, y: at, w: NEW_SPACE_W, h: PLAQUE_H, compact: { y: at, w: 8 * 2 + 2 + CH } };
}
