// Seeded pseudo-randomness. Pure: same seed in, same sequence out, forever.
// Never call Math.random() anywhere in this project.

/** FNV-1a-ish string hash → 32-bit unsigned int. */
export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Final avalanche, so seeds differing by one character diverge immediately.
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  return (h ^= h >>> 16) >>> 0;
}

/** mulberry32. Returns a function producing floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Convenience: a generator seeded from a string. */
export function rngFrom(seedString) {
  return mulberry32(hashSeed(seedString));
}

/** Integer in [0, n). */
export function randInt(rng, n) {
  return Math.floor(rng() * n);
}

/** Fisher-Yates on a copy. Does not mutate the input. */
export function shuffled(rng, items) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** `count` distinct items, chosen deterministically. */
export function sample(rng, items, count) {
  if (count > items.length) throw new Error(`sample: need ${count}, have ${items.length}`);
  return shuffled(rng, items).slice(0, count);
}
