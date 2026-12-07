// Chance the office can repeat: a worker's look comes from their address and a desk's things from its
// number, so both stay the same from one render to the next. Import-free, so Node can test it.

// FNV-1a, 32 bits (Fowler, Noll and Vo; public domain): a piece of text as a number to seed from.
const FNV_OFFSET = 0x811c9dc5, FNV_PRIME = 0x01000193;
export function seedOf(text) {
  let seed = FNV_OFFSET;
  for (const unit of Array.from(String(text), (ch) => ch.charCodeAt(0))) seed = Math.imul(seed ^ unit, FNV_PRIME);
  return seed >>> 0;
}

// mulberry32 (Tommy Ettinger; public domain): a stream of numbers in [0, 1) that is the same every
// time for the same seed.
export function seeded(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0; // kept to 32 bits, so a long-lived stream never loses precision
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

// One of `items`, by the next number from `random` (a seeded stream, or Math.random).
export const oneOf = (random, items) => items[Math.min(items.length - 1, Math.trunc(random() * items.length))];

// One key of `weights` ([[key, weight], …]), each as likely as its weight; null when there are none.
export function weighted(random, weights) {
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  let left = random() * total;
  for (const [key, weight] of weights) {
    left -= weight;
    if (left < 0) return key;
  }
  return weights.at(-1)?.[0] ?? null;
}

// A carpet for each zone in turn, as an index into `count` colours: fixed by the zone's key, so a
// space keeps its colour as others come and go, and moved one on when the zone before has the same,
// so two neighbours never share a carpet.
export function carpetColours(keys, count) {
  const colours = [];
  for (const key of keys) {
    const own = seedOf(key) % count;
    colours.push(count > 1 && own === colours.at(-1) ? (own + 1) % count : own);
  }
  return colours;
}
