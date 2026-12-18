// Layer 1: Deterministic Daily Edition scheduler, 64-seed Feistel/LCG permutation cycle,
// DST-safe UTC calendar/streak math, R11 cross-midnight dateKey helpers, and Free shuffle bags.
import { APP_META } from './config.js';
import { createRng, fnv1a32, seedFromKey } from './prng.js';
import { isVeinMode } from './houses.js';

export const MS_PER_DAY = 86400000;
export const DEFAULT_BANK_SIZE = 64;
export const DAILY_TIERS = Object.freeze(['easy', 'medium', 'hard', 'expert']);
export const DAILY_MODES = Object.freeze(['classic', 'vein']);
export const FEATURED_TIER_BY_DOW = Object.freeze(['expert', 'easy', 'medium', 'medium', 'hard', 'hard', 'hard']);
export const EDITION_TITLES = Object.freeze({ easy: 'Morning Edition', medium: 'Midday Edition', hard: 'Evening Edition', expert: 'Sunday Extra' });

const MON_S = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const MON_L = 'January February March April May June July August September October November December'.split(' ');
const ROM = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const T_SH = { easy: 'Easy', medium: 'Med', hard: 'Hard', expert: 'Exp' };
const T_CP = { easy: 'E', medium: 'M', hard: 'H', expert: 'X' };
const DK_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const p2 = (n) => (n < 10 ? `0${n}` : `${n}`);

function toRoman(v) {
  let n = Math.max(1, Math.trunc(v)), out = '';
  for (const [u, s] of ROM) while (n >= u) { out += s; n -= u; }
  return out;
}

export const normalizeMode = (m) => (isVeinMode(m) ? 'vein' : 'classic');
export const normalizeTier = (t) => (DAILY_TIERS.includes(t) ? t : 'easy');

export function getLocalDateKey(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

export function parseDateKey(dk) {
  if (typeof dk !== 'string') return null;
  const m = DK_RE.exec(dk);
  if (!m) return null;
  const year = +m[1], month = +m[2], day = +m[3];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const c = new Date(Date.UTC(year, month - 1, day));
  return (c.getUTCFullYear() === year && c.getUTCMonth() === month - 1 && c.getUTCDate() === day) ? { year, month, day } : null;
}

export const isValidDateKey = (dk) => parseDateKey(dk) !== null;

export function dateKeyToUtcDay(dk) {
  const p = parseDateKey(dk);
  if (!p) throw new Error(`Invalid dateKey: ${dk}`);
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / MS_PER_DAY);
}

export function utcDayToDateKey(day) {
  const d = new Date(Math.trunc(day) * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

export const addDaysToDateKey = (dk, delta) => utcDayToDateKey(dateKeyToUtcDay(dk) + Math.trunc(delta));
export const diffDateKeysUtc = (a, b) => dateKeyToUtcDay(b) - dateKeyToUtcDay(a);
export const isStaleDateKey = (slotDk, todayDk) => isValidDateKey(slotDk) && isValidDateKey(todayDk) && diffDateKeysUtc(slotDk, todayDk) > 0;

export function getDayOfWeekUtc(dk) {
  const p = parseDateKey(dk);
  if (!p) throw new Error(`Invalid dateKey: ${dk}`);
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}

export const getFeaturedTierForDate = (dk) => FEATURED_TIER_BY_DOW[getDayOfWeekUtc(dk)];

export function formatDatelineShort(dk, tier, compact = false) {
  const p = parseDateKey(dk), t = normalizeTier(tier);
  if (!p) return compact ? `Free·${T_CP[t]}` : `Free · ${T_SH[t]}`;
  const mon = MON_S[p.month - 1];
  return compact ? `${mon} ${p.day}·${T_CP[t]}` : `${mon} ${p.day} · ${T_SH[t]}`;
}

export function formatDateShort(dk) {
  const p = parseDateKey(dk);
  return p ? `${MON_S[p.month - 1]} ${p.day}` : String(dk || '');
}

export function getAlmanacIssueMeta(dk) {
  const safeKey = isValidDateKey(dk) ? dk : getLocalDateKey(), p = parseDateKey(safeKey);
  const volumeNumber = Math.max(1, (p.year - APP_META.established) + 1), volume = `VOL. ${toRoman(volumeNumber)}`;
  const number = (dateKeyToUtcDay(safeKey) - dateKeyToUtcDay(`${p.year}-01-01`)) + 1;
  const shortDate = `${MON_S[p.month - 1]} ${p.day}`, featuredTier = getFeaturedTierForDate(safeKey);
  return {
    dateKey: safeKey, volume, volumeNumber, number, issueLabel: `NO. ${number}`, shortDate,
    fullDate: `${MON_L[p.month - 1]} ${p.day}, ${p.year}`, featuredTier, editionTitle: EDITION_TITLES[featuredTier],
    earLine: `Est. ${APP_META.established} · ${volume} · NO. ${number} · ${shortDate}`,
  };
}

function feistel(idx, size, seed) {
  if (size <= 1) return 0;
  let hb = 1;
  while ((1 << (hb * 2)) < size) hb++;
  const hm = (1 << hb) - 1;
  const k0 = (seed >>> 0) ^ 0x9e3779b9;
  const k1 = Math.imul(k0 ^ (k0 >>> 16), 0x85ebca6b) >>> 0;
  const k2 = Math.imul(k1 ^ (k1 >>> 13), 0xc2b2ae35) >>> 0;
  const keys = [k0, k1, k2, (k2 ^ (k2 >>> 16)) >>> 0];
  let x = idx;
  do {
    let l = (x >>> hb) & hm, r = x & hm;
    for (let i = 0; i < 4; i++) {
      let h = Math.imul((r ^ keys[i]) >>> 0, 0x27d4eb2d) >>> 0;
      h ^= h >>> 15;
      const nr = (l ^ (h & hm)) & hm;
      l = r; r = nr;
    }
    x = (l << hb) | r;
  } while (x >= size);
  return x;
}

export function getDailySeedIndex(dk, mode, tier, bankSize = DEFAULT_BANK_SIZE) {
  const n = Math.max(1, Math.trunc(bankSize)), m = normalizeMode(mode), t = normalizeTier(tier);
  const kh = fnv1a32(`${APP_META.seedDomain}|daily-cycle|${m}|${t}`);
  const stride = (n & (n - 1)) === 0 ? (((kh & 0x3f) | 1) % n || 1) : 1;
  return feistel(((((dateKeyToUtcDay(dk) % n) + n) % n) * stride + ((kh >>> 8) % n)) % n, n, kh ^ 0xa5a55a5a);
}

export const makeDailyInstanceId = (m, dk, t) => `daily:${normalizeMode(m)}:${dk}:${normalizeTier(t)}`;
export const makeFreeInstanceId = (m, t, id) => `free:${normalizeMode(m)}:${normalizeTier(t)}:${id}`;
export const getDailyTransformSeed = (m, dk, t) => seedFromKey(APP_META.seedDomain, normalizeMode(m), dk, normalizeTier(t));
export const getFreeTransformSeed = (m, t, id) => seedFromKey(APP_META.seedDomain, normalizeMode(m), `free-${id}`, normalizeTier(t));

export function resolveDailyEdition(dk, mode, tier = null, bankSize = DEFAULT_BANK_SIZE) {
  if (!isValidDateKey(dk)) throw new Error(`Invalid dateKey: ${dk}`);
  const m = normalizeMode(mode), featuredTier = getFeaturedTierForDate(dk), t = tier ? normalizeTier(tier) : featuredTier;
  const utcDay = dateKeyToUtcDay(dk), n = Math.max(1, Math.trunc(bankSize));
  return {
    puzzleInstanceId: makeDailyInstanceId(m, dk, t), mode: m, tier: t, dateKey: dk, utcDay, featuredTier,
    isFeatured: t === featuredTier, editionTitle: EDITION_TITLES[t],
    seedIdx: getDailySeedIndex(dk, m, t, n), transformSeed: getDailyTransformSeed(m, dk, t),
    cycleEpoch: Math.floor(utcDay / n), cyclePosition: ((utcDay % n) + n) % n,
  };
}

// A compact ledger contributes one closed interval. Merge dates and intervals
// in order so even two differently pruned copies count each day exactly once.
export function computeDailyStreak(completedKeys, refDk = null, prefixes = [], cutoff = -Infinity) {
  const ranges = prefixes.filter(Boolean).map(pair => pair.map(dateKeyToUtcDay));
  const ref = isValidDateKey(refDk) ? dateKeyToUtcDay(refDk) : Infinity;
  for (const key of Array.isArray(completedKeys) ? completedKeys : Object.keys(completedKeys || {})) {
    if (!isValidDateKey(key)) continue;
    const day = dateKeyToUtcDay(key);
    ranges.push([day, day]);
  }
  const result = { currentStreak: 0, bestStreak: 0, lastCompletedDateKey: null };
  let start, end = -Infinity;
  for (const [first, last] of ranges.sort((a, b) => a[0] - b[0])) {
    if (first > end + 1) start = first;
    end = Math.max(end, last);
    result.bestStreak = Math.max(result.bestStreak, end - start + 1);
    if (start <= ref && (ref === Infinity || end >= ref - 1)) result.currentStreak = Math.min(ref, end) - start + 1;
    if (first < cutoff) result.streakPrefix = [utcDayToDateKey(start), utcDayToDateKey(Math.min(end, cutoff - 1))];
  }
  if (ranges.length) result.lastCompletedDateKey = utcDayToDateKey(end);
  return result;
}

export function drawFromFreeShuffleBag(bags, mode, tier, bankSize = DEFAULT_BANK_SIZE, rngSeed = 1) {
  const m = normalizeMode(mode), t = normalizeTier(tier), n = Math.max(1, Math.trunc(bankSize)), bk = `${m}_${t}`;
  const bag = Array.isArray(bags[bk]) ? bags[bk].filter((x) => Number.isInteger(x) && x >= 0 && x < n) : [];
  if (!bag.length) {
    const fresh = Array.from({ length: n }, (_, i) => i);
    createRng(seedFromKey(APP_META.seedDomain, 'free-bag', m, t, rngSeed)).shuffleInPlace(fresh);
    bags[bk] = fresh;
  } else bags[bk] = bag;
  return bags[bk].pop();
}
