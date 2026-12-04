// Layer 0: Deterministic FNV-1a 32-bit hashing and Mulberry32 PRNG.
// Public-domain Mulberry32 algorithm (attributed in SAMPLES.md). Zero external deps.

export const FNV1A_32_OFFSET = 0x811c9dc5;
export const FNV1A_32_PRIME = 0x01000193;

// Standard UTF-8 / ASCII byte-accurate FNV-1a 32-bit hash.
// Returns unsigned 32-bit integer in [0, 0xFFFFFFFF].
export function fnv1a32(input, seed = FNV1A_32_OFFSET) {
  let hash = seed >>> 0;
  const str = String(input);
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      hash ^= code;
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
    } else if (code < 0x800) {
      hash ^= 0xc0 | (code >> 6);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
      hash ^= 0x80 | (code & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(++i);
      const cp = 0x10000 + (((code & 0x3ff) << 10) | (low & 0x3ff));
      hash ^= 0xf0 | (cp >> 18);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
      hash ^= 0x80 | ((cp >> 12) & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
      hash ^= 0x80 | ((cp >> 6) & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
      hash ^= 0x80 | (cp & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
    } else {
      hash ^= 0xe0 | (code >> 12);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
      hash ^= 0x80 | ((code >> 6) & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
      hash ^= 0x80 | (code & 0x3f);
      hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
    }
  }
  return hash >>> 0;
}

// Hash a sequence of key parts joined with '|' into a deterministic 32-bit seed.
export function seedFromKey(...parts) {
  return fnv1a32(parts.map((p) => String(p)).join('|'));
}

// Public-domain Mulberry32 generator returning a function yielding floats in [0, 1).
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Seedable deterministic RNG helper accepting either a uint32 seed or string key.
export function createRng(seedOrKey) {
  const initialSeed = typeof seedOrKey === 'string'
    ? fnv1a32(seedOrKey)
    : (Number(seedOrKey) >>> 0);
  let state = initialSeed;

  function nextUint32() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  function next() {
    return nextUint32() / 4294967296;
  }

  function nextInt(maxExclusive) {
    const n = Math.floor(maxExclusive);
    if (n <= 1) return 0;
    return Math.floor(next() * n);
  }

  function nextRange(min, max) {
    return min + next() * (max - min);
  }

  function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = nextInt(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function shuffled(arr) {
    return shuffleInPlace(arr.slice());
  }

  function pick(arr) {
    if (!arr || arr.length === 0) return undefined;
    return arr[nextInt(arr.length)];
  }

  return {
    seed: initialSeed,
    nextUint32,
    next,
    nextInt,
    nextRange,
    shuffleInPlace,
    shuffled,
    pick,
  };
}
