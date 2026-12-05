// Layer 1: Deterministic Daily Edition scheduler, 64-seed Feistel/LCG permutation cycle,
// DST-safe UTC calendar/streak math, R11 cross-midnight dateKey helpers, and Free shuffle bags.
// Imports strictly from Layer 0 (core/config.js, core/prng.js, core/houses.js). Zero upward/circular imports.

import { APP_META } from './config.js';
import { createRng, fnv1a32, seedFromKey } from './prng.js';
import { isVeinMode } from './houses.js';

export const MS_PER_DAY = 86400000;
export const DEFAULT_BANK_SIZE = 64;

export const DAILY_TIERS = Object.freeze(['easy', 'medium', 'hard', 'expert']);
export const DAILY_MODES = Object.freeze(['classic', 'vein']);

// Mon-Sun Featured Daily headline schedule (OQ-WF1-02; UTC weekday 0=Sun..6=Sat):
// Mon Easy | Tue-Wed Medium | Thu-Sat Hard | Sun Expert (Sunday Extra).
export const FEATURED_TIER_BY_DOW = Object.freeze([
  'expert', // 0 = Sun
  'easy',   // 1 = Mon
  'medium', // 2 = Tue
  'medium', // 3 = Wed
  'hard',   // 4 = Thu
  'hard',   // 5 = Fri
  'hard',   // 6 = Sat
]);

export const EDITION_TITLES = Object.freeze({
  easy: 'Morning Edition',
  medium: 'Midday Edition',
  hard: 'Evening Edition',
  expert: 'Sunday Extra',
});

const MONTH_SHORT = Object.freeze([
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]);

const MONTH_LONG = Object.freeze([
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]);

const ROMAN_NUMERALS = Object.freeze([
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
]);

function toRomanNumeral(value) {
  let n = Math.max(1, Math.trunc(value));
  let out = '';
  for (let i = 0; i < ROMAN_NUMERALS.length; i++) {
    const [unit, sym] = ROMAN_NUMERALS[i];
    while (n >= unit) {
      out += sym;
      n -= unit;
    }
  }
  return out;
}

const TIER_SHORT = Object.freeze({
  easy: 'Easy',
  medium: 'Med',
  hard: 'Hard',
  expert: 'Exp',
});

const TIER_COMPACT = Object.freeze({
  easy: 'E',
  medium: 'M',
  hard: 'H',
  expert: 'X',
});

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function normalizeMode(mode) {
  return isVeinMode(mode) ? 'vein' : 'classic';
}

export function normalizeTier(tier) {
  return DAILY_TIERS.includes(tier) ? tier : 'easy';
}

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

// Local calendar dateKey bound at issue start (R11).
export function getLocalDateKey(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateKey(dateKey) {
  if (typeof dateKey !== 'string') return null;
  const m = DATE_KEY_RE.exec(dateKey);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (
    check.getUTCFullYear() !== y
    || check.getUTCMonth() !== mo - 1
    || check.getUTCDate() !== d
  ) {
    return null;
  }
  return { year: y, month: mo, day: d };
}

export function isValidDateKey(dateKey) {
  return parseDateKey(dateKey) !== null;
}

// DST-safe UTC day index: strictly Math.floor(Date.UTC(y, m - 1, d) / 86400000) (WF-6 Section 2.6).
export function dateKeyToUtcDay(dateKey) {
  const parts = parseDateKey(dateKey);
  if (!parts) throw new Error(`Invalid dateKey: ${dateKey}`);
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY);
}

export function utcDayToDateKey(utcDay) {
  const d = new Date(Math.trunc(utcDay) * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function addDaysToDateKey(dateKey, deltaDays) {
  return utcDayToDateKey(dateKeyToUtcDay(dateKey) + Math.trunc(deltaDays));
}

export function diffDateKeysUtc(fromDateKey, toDateKey) {
  return dateKeyToUtcDay(toDateKey) - dateKeyToUtcDay(fromDateKey);
}

export function isStaleDateKey(slotDateKey, todayDateKey) {
  if (!isValidDateKey(slotDateKey) || !isValidDateKey(todayDateKey)) return false;
  return diffDateKeysUtc(slotDateKey, todayDateKey) > 0;
}

export function getDayOfWeekUtc(dateKey) {
  const parts = parseDateKey(dateKey);
  if (!parts) throw new Error(`Invalid dateKey: ${dateKey}`);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

export function getFeaturedTierForDate(dateKey) {
  return FEATURED_TIER_BY_DOW[getDayOfWeekUtc(dateKey)];
}

export function formatDatelineShort(dateKey, tier, compact = false) {
  const parts = parseDateKey(dateKey);
  const t = normalizeTier(tier);
  if (!parts) return compact ? `Free·${TIER_COMPACT[t]}` : `Free · ${TIER_SHORT[t]}`;
  const mon = MONTH_SHORT[parts.month - 1];
  return compact ? `${mon} ${parts.day}·${TIER_COMPACT[t]}` : `${mon} ${parts.day} · ${TIER_SHORT[t]}`;
}

export function formatDateShort(dateKey) {
  const parts = parseDateKey(dateKey);
  if (!parts) return String(dateKey || '');
  return `${MONTH_SHORT[parts.month - 1]} ${parts.day}`;
}

// Pure almanac masthead metadata for living daily masthead ears (W6-S1-02 / W6-S2-06).
export function getAlmanacIssueMeta(dateKey) {
  const safeKey = isValidDateKey(dateKey) ? dateKey : getLocalDateKey();
  const parts = parseDateKey(safeKey);
  const volumeNumber = Math.max(1, parts.year - APP_META.established);
  const volume = `VOL. ${toRomanNumeral(volumeNumber)}`;
  const jan1Day = dateKeyToUtcDay(`${parts.year}-01-01`);
  const number = (dateKeyToUtcDay(safeKey) - jan1Day) + 1;
  const shortDate = `${MONTH_SHORT[parts.month - 1]} ${parts.day}`;
  const fullDate = `${MONTH_LONG[parts.month - 1]} ${parts.day}, ${parts.year}`;
  const featuredTier = getFeaturedTierForDate(safeKey);
  return {
    dateKey: safeKey,
    volume,
    volumeNumber,
    number,
    issueLabel: `NO. ${number}`,
    shortDate,
    fullDate,
    featuredTier,
    editionTitle: EDITION_TITLES[featuredTier],
    earLine: `Est. ${APP_META.established} · ${volume} · NO. ${number} · ${shortDate}`,
  };
}

// 4-round balanced Feistel bijection over 2^(2*halfBits) domain with cycle-walking for arbitrary N >= 1.
// For N = 64, halfBits = 3 (domain = 64), so zero cycle-walk retries and guaranteed exact bijection on [0..63].
function feistelPermute(index, size, keySeed) {
  if (size <= 1) return 0;
  let halfBits = 1;
  while ((1 << (halfBits * 2)) < size) halfBits++;
  const halfMask = (1 << halfBits) - 1;
  const k0 = (keySeed >>> 0) ^ 0x9e3779b9;
  const k1 = Math.imul(k0 ^ (k0 >>> 16), 0x85ebca6b) >>> 0;
  const k2 = Math.imul(k1 ^ (k1 >>> 13), 0xc2b2ae35) >>> 0;
  const k3 = (k2 ^ (k2 >>> 16)) >>> 0;
  const keys = [k0, k1, k2, k3];

  let x = index;
  do {
    let left = (x >>> halfBits) & halfMask;
    let right = x & halfMask;
    for (let r = 0; r < 4; r++) {
      let h = Math.imul((right ^ keys[r]) >>> 0, 0x27d4eb2d) >>> 0;
      h ^= h >>> 15;
      const nextRight = (left ^ (h & halfMask)) & halfMask;
      left = right;
      right = nextRight;
    }
    x = (left << halfBits) | right;
  } while (x >= size);
  return x;
}

// Deterministic non-repeating N-seed Feistel/LCG permutation cycle per (mode, tier).
// Any N consecutive calendar days (including across year/epoch/leap/DST boundaries) visit all N seeds
// strictly once with zero structural repeats; each calendar date gets a unique transformSeed.
export function getDailySeedIndex(dateKey, mode, tier, bankSize = DEFAULT_BANK_SIZE) {
  const n = Math.max(1, Math.trunc(bankSize));
  const m = normalizeMode(mode);
  const t = normalizeTier(tier);
  const utcDay = dateKeyToUtcDay(dateKey);
  const keyHash = fnv1a32(`${APP_META.seedDomain}|daily-cycle|${m}|${t}`);
  // Coprime odd LCG stride when n is a power of 2 (64), else stride 1 to preserve exact bijection mod n.
  const isPow2 = (n & (n - 1)) === 0;
  const stride = isPow2 ? (((keyHash & 0x3f) | 1) % n || 1) : 1;
  const offset = (keyHash >>> 8) % n;
  const pos = (((utcDay % n) + n) % n);
  const mixed = (pos * stride + offset) % n;
  return feistelPermute(mixed, n, keyHash ^ 0xa5a55a5a);
}

export function makeDailyInstanceId(mode, dateKey, tier) {
  return `daily:${normalizeMode(mode)}:${dateKey}:${normalizeTier(tier)}`;
}

export function makeFreeInstanceId(mode, tier, issueId) {
  return `free:${normalizeMode(mode)}:${normalizeTier(tier)}:${issueId}`;
}

export function getDailyTransformSeed(mode, dateKey, tier) {
  return seedFromKey(APP_META.seedDomain, normalizeMode(mode), dateKey, normalizeTier(tier));
}

export function getFreeTransformSeed(mode, tier, issueId) {
  return seedFromKey(APP_META.seedDomain, normalizeMode(mode), `free-${issueId}`, normalizeTier(tier));
}

// Resolve full deterministic metadata for any (dateKey, mode, tier) Daily Edition.
export function resolveDailyEdition(dateKey, mode, tier = null, bankSize = DEFAULT_BANK_SIZE) {
  if (!isValidDateKey(dateKey)) throw new Error(`Invalid dateKey: ${dateKey}`);
  const normMode = normalizeMode(mode);
  const featuredTier = getFeaturedTierForDate(dateKey);
  const normTier = tier ? normalizeTier(tier) : featuredTier;
  const utcDay = dateKeyToUtcDay(dateKey);
  const n = Math.max(1, Math.trunc(bankSize));
  const seedIdx = getDailySeedIndex(dateKey, normMode, normTier, n);
  const transformSeed = getDailyTransformSeed(normMode, dateKey, normTier);
  return {
    puzzleInstanceId: makeDailyInstanceId(normMode, dateKey, normTier),
    mode: normMode,
    tier: normTier,
    dateKey,
    utcDay,
    featuredTier,
    isFeatured: normTier === featuredTier,
    editionTitle: EDITION_TITLES[normTier],
    seedIdx,
    transformSeed,
    cycleEpoch: Math.floor(utcDay / n),
    cyclePosition: ((utcDay % n) + n) % n,
  };
}

// Compute independent Daily Streak strictly via DST-safe UTC day numbers (WF-6 Section 2.6).
// Any completed tier on a calendar date credits that mode's Daily Streak (OQ-WF1-02).
export function computeDailyStreak(completedDateKeys, referenceDateKey = null) {
  const daySet = new Set();
  const list = Array.isArray(completedDateKeys) ? completedDateKeys : Object.keys(completedDateKeys || {});
  for (let i = 0; i < list.length; i++) {
    const dk = list[i];
    if (isValidDateKey(dk)) daySet.add(dateKeyToUtcDay(dk));
  }
  if (daySet.size === 0) {
    return { currentStreak: 0, bestStreak: 0, lastCompletedDateKey: null };
  }
  const days = Array.from(daySet).sort((a, b) => a - b);
  let best = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    if (days[i] - days[i - 1] === 1) {
      run++;
      if (run > best) best = run;
    } else {
      run = 1;
    }
  }
  const latestDay = days[days.length - 1];
  const lastCompletedDateKey = utcDayToDateKey(latestDay);
  let currentStreak = run;
  if (referenceDateKey && isValidDateKey(referenceDateKey)) {
    const refDay = dateKeyToUtcDay(referenceDateKey);
    if (refDay - latestDay > 1) {
      currentStreak = 0;
    } else if (refDay < latestDay) {
      // Reference date precedes latest recorded day (e.g., clock drift); measure run ending at <= refDay
      let idx = days.length - 1;
      while (idx >= 0 && days[idx] > refDay) idx--;
      if (idx < 0 || refDay - days[idx] > 1) {
        currentStreak = 0;
      } else {
        let r = 1;
        while (idx > 0 && days[idx] - days[idx - 1] === 1) {
          r++;
          idx--;
        }
        currentStreak = r;
      }
    }
  }
  return { currentStreak, bestStreak: best, lastCompletedDateKey };
}

// Per-(mode, tier) Free Issue shuffle bag avoiding structural repeats until all N seeds are dealt.
export function drawFromFreeShuffleBag(bags, mode, tier, bankSize = DEFAULT_BANK_SIZE, rngSeed = 1) {
  const m = normalizeMode(mode);
  const t = normalizeTier(tier);
  const n = Math.max(1, Math.trunc(bankSize));
  const bucketKey = `${m}_${t}`;
  const bag = Array.isArray(bags[bucketKey]) ? bags[bucketKey].filter((x) => Number.isInteger(x) && x >= 0 && x < n) : [];
  if (bag.length === 0) {
    const fresh = new Array(n);
    for (let i = 0; i < n; i++) fresh[i] = i;
    const rng = createRng(seedFromKey(APP_META.seedDomain, 'free-bag', m, t, rngSeed));
    rng.shuffleInPlace(fresh);
    bags[bucketKey] = fresh;
  } else {
    bags[bucketKey] = bag;
  }
  return bags[bucketKey].pop();
}
