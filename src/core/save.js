// Layer 1: Canonical hsg-sudoku:save:v1 persistence engine.
// Imports strictly from Layer 0 (core/config.js) and Layer 1 (core/daily.js). Zero upward/circular imports.
// Implements: getSafeStorage() SecurityError fallback, Owner Decision 1 forward schemaVersion > 1 read-only lock,
// two-tab pre-write revision check & storage-event monotonic union-merge + conflict signal,
// tiered QuotaExceededError compaction (undoStack 200->50->0, prune >30d attemptFlags & >400d daily logs),
// and wall-clock Date.now() elapsedMs flush on mutation / visibilitychange / blur / pagehide.

import { APP_META, BUDGETS, DEFAULT_PREFS } from './config.js';
import {
  MS_PER_DAY,
  computeDailyStreak,
  dateKeyToUtcDay,
  isValidDateKey,
} from './daily.js';

export const SAVE_KEY = APP_META.saveKey;
export const APP_SCHEMA_VERSION = APP_META.schemaVersion;
export const ATTEMPT_FLAGS_PRUNE_DAYS = 30;
export const DAILY_LOG_PRUNE_DAYS = 400;

export const STORAGE_UNAVAILABLE_BANNER =
  'Browser storage is unavailable in this session (private or restricted mode) — you can play freely, but progress will not be saved.';

export const CORRUPTED_SAVE_BANNER =
  'Your saved broadsheet data was damaged and has been safely repaired so you can keep playing.';

export const QUOTA_EXCEEDED_BANNER =
  'Browser storage is full — progress is kept for this session only.';

export const TAB_CONFLICT_MESSAGE = 'Updated in Another Tab';

export function formatForwardSchemaBanner(foreignVersion) {
  return `This browser holds a save from a newer edition (schema v${foreignVersion}). To protect your saved progress, this visit is read-only and will not overwrite storage.`;
}

const PREF_BOOLS = ['highContrast', 'largePrint', 'singleKeyShortcuts', 'sfxEnabled', 'musicEnabled', 'pureNewsprint', 'conflictFirst', 'relaxedDefault', 'openDirectToDesk', 'notesToggledEver'];
const PREF_ENUMS = {
  theme: ['daylight', 'night_lamp'],
  motionPref: ['system', 'reduced', 'full'],
  inputStyle: ['smart', 'digit_first', 'cell_first'],
  keyboardPreset: ['standard', 'wasd', 'arrows_numpad'],
  deskHandedness: ['right', 'left'],
};
const VALID_MODES = new Set(['classic', 'vein']);
const VALID_TIERS = new Set(['easy', 'medium', 'hard', 'expert']);
const posInt = (v) => Math.max(0, Number(v) | 0);
const finNum = (v, fb = 0) => (Number.isFinite(Number(v)) ? Number(v) : fb);
const validDk = (v) => (typeof v === 'string' && isValidDateKey(v) ? v : null);

let tabSeq = 0;
export function createTabId(nowFn = () => Date.now()) {
  tabSeq += 1;
  return `tab-${Number(nowFn()).toString(36)}-${tabSeq}`;
}

// Wrap all localStorage access in try/catch to survive SecurityError / private-mode / sandboxed file:// (R13, CD-WF6-10).
export function getSafeStorage(storageOverride = undefined) {
  try {
    const store = storageOverride !== undefined
      ? storageOverride
      : (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
    if (!store || typeof store.getItem !== 'function' || typeof store.setItem !== 'function') {
      return { available: false, storage: null, reason: 'unavailable', error: null };
    }
    // Probe read access (throws SecurityError in restricted iframes / blocked-cookie profiles)
    store.getItem(SAVE_KEY);
    return { available: true, storage: store, reason: 'ok', error: null };
  } catch (err) {
    return {
      available: false,
      storage: null,
      reason: isSecurityError(err) ? 'security_error' : 'access_error',
      error: err,
    };
  }
}

export function isQuotaExceededError(err) {
  if (!err) return false;
  return (
    err.name === 'QuotaExceededError'
    || err.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || err.code === 22
    || err.code === 1014
  );
}

function isSecurityError(err) {
  if (!err) return false;
  return err.name === 'SecurityError' || err.code === 18;
}

export function createEmptyLedger(isVein = false) {
  const base = {
    currentStreak: 0,
    bestStreak: 0,
    lastCompletedDateKey: null,
    totalSolves: 0,
    cleanInkSolves: 0,
    pureNewsprintSolves: 0,
    bestTimesMs: { easy: null, medium: null, hard: null, expert: null },
    solvedTiers: { easy: false, medium: false, hard: false, expert: false },
    dailyCompleted: {},
    dailyFirstFinishLock: {},
  };
  if (isVein) base.veinSolves = 0;
  return base;
}

export function createDefaultPrefs() {
  return {
    ...DEFAULT_PREFS,
    autoCheck: false,
    notesToggledEver: false,
  };
}

export function createEmptySave(tabId = createTabId(), nowMs = Date.now()) {
  return {
    schemaVersion: APP_SCHEMA_VERSION,
    revision: 0,
    tabId,
    updatedAt: nowMs,
    activeSlotIndex: 0,
    slots: [null, null, null],
    attemptFlags: {},
    freeWins: [],
    ledgers: {
      classic: createEmptyLedger(false),
      vein: createEmptyLedger(true),
    },
    clippings: {
      unlocked: [],
      read: [],
      claimedInstanceIds: [],
    },
    freeShuffleBags: {},
    freeIssueCounters: {},
    prefs: createDefaultPrefs(),
  };
}

function sanitizeIntArray(arr, len, maxVal) {
  const out = new Array(len).fill(0);
  if (!arr || typeof arr.length !== 'number') return out;
  const n = Math.min(len, arr.length);
  for (let i = 0; i < n; i++) {
    const v = Number(arr[i]) | 0;
    out[i] = v >= 0 && v <= maxVal ? v : 0;
  }
  return out;
}

function parseSparseMask(sp, arr) {
  const out = new Array(81).fill(0);
  if (Array.isArray(sp)) {
    for (let i = 0; i < sp.length; i++) {
      const p = sp[i];
      if (Array.isArray(p) && p.length >= 2) { const idx = p[0] | 0; if (idx >= 0 && idx < 81) out[idx] = p[1] & 0x1ff; }
    }
  } else if (Array.isArray(arr)) {
    for (let i = 0; i < Math.min(81, arr.length); i++) out[i] = arr[i] & 0x1ff;
  }
  return out;
}

function sanitizeCleanSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  // Supports compact string/sparse encoding (~250 B) or raw 81-element arrays
  let grid;
  if (typeof raw.g === 'string' && raw.g.length === 81) {
    grid = Array.from({ length: 81 }, (_, i) => { const d = raw.g.charCodeAt(i) - 48; return d >= 0 && d <= 9 ? d : 0; });
  } else if (Array.isArray(raw.grid)) grid = sanitizeIntArray(raw.grid, 81, 9);
  else return null;
  const smudges = (typeof raw.s === 'string' && raw.s.length === 81)
    ? Array.from({ length: 81 }, (_, i) => (raw.s.charCodeAt(i) === 49 ? 1 : 0))
    : sanitizeIntArray(raw.smudges, 81, 1);
  return encodeCleanSnapshot({
    grid, smudges,
    manualNotes: parseSparseMask(raw.n, raw.manualNotes),
    hintEliminatedMask: parseSparseMask(raw.e, raw.hintEliminatedMask),
    moveCount: posInt(raw.m ?? raw.moveCount),
  });
}

// Compact ~200-260 B representation of lastCleanBoardSnapshot (WF-6 Section 2.6).
export function encodeCleanSnapshot(snap) {
  if (!snap) return null;
  let g = '';
  let s = '';
  const n = [];
  const e = [];
  for (let i = 0; i < 81; i++) {
    const gv = (snap.grid[i] | 0);
    g += (gv >= 0 && gv <= 9) ? String(gv) : '0';
    s += snap.smudges && snap.smudges[i] ? '1' : '0';
    const nv = snap.manualNotes ? (snap.manualNotes[i] & 0x1ff) : 0;
    if (nv !== 0) n.push([i, nv]);
    const ev = snap.hintEliminatedMask ? (snap.hintEliminatedMask[i] & 0x1ff) : 0;
    if (ev !== 0) e.push([i, ev]);
  }
  const out = { g, s, m: Math.max(0, Number(snap.moveCount) | 0) };
  if (n.length > 0) out.n = n;
  if (e.length > 0) out.e = e;
  return out;
}

export function decodeCleanSnapshot(compact) {
  if (!compact || typeof compact !== 'object') return null;
  const norm = sanitizeCleanSnapshot(compact);
  if (!norm) return null;
  const grid = new Uint8Array(81);
  const smudges = new Uint8Array(81);
  const manualNotes = new Uint16Array(81);
  const hintEliminatedMask = new Uint16Array(81);
  for (let i = 0; i < 81; i++) {
    grid[i] = norm.g.charCodeAt(i) - 48;
    smudges[i] = norm.s.charCodeAt(i) === 49 ? 1 : 0;
  }
  if (norm.n) for (let i = 0; i < norm.n.length; i++) manualNotes[norm.n[i][0]] = norm.n[i][1];
  if (norm.e) for (let i = 0; i < norm.e.length; i++) hintEliminatedMask[norm.e[i][0]] = norm.e[i][1];
  return { grid, manualNotes, hintEliminatedMask, smudges, moveCount: norm.m };
}

function sanitizeSlot(raw, prefs = null) {
  if (!raw || typeof raw !== 'object' || typeof raw.puzzleInstanceId !== 'string' || !raw.puzzleInstanceId) return null;
  const lim = BUDGETS.undoStackLimit;
  const rc = raw.newlyUnlockedClippingId !== undefined ? raw.newlyUnlockedClippingId : (raw.newlyUnlockedClipping ?? null);
  const mc = posInt(raw.moveCount), autoCheckUsed = Boolean(raw.autoCheckUsed);
  const rr = raw.rules && typeof raw.rules === 'object' ? raw.rules : null;
  const pn = rr ? Boolean(rr.pureNewsprint) : Boolean(raw.pureNewsprintEligible && !autoCheckUsed && (mc > 0 ? true : prefs?.pureNewsprint));
  const rules = {
    autoCheck: !pn && (rr ? Boolean(rr.autoCheck) : Boolean(autoCheckUsed || (!raw.pureNewsprintEligible && mc === 0 && prefs?.autoCheck))),
    pureNewsprint: pn,
    relaxed: rr ? Boolean(rr.relaxed) : Boolean(raw.relaxedTouched || (mc === 0 && prefs?.relaxedDefault)),
  };
  return {
    puzzleInstanceId: raw.puzzleInstanceId,
    seedIdx: Number.isInteger(raw.seedIdx) ? raw.seedIdx : 0,
    transformSeed: finNum(raw.transformSeed) >>> 0,
    mode: VALID_MODES.has(raw.mode) ? raw.mode : 'classic',
    tier: VALID_TIERS.has(raw.tier) ? raw.tier : 'easy',
    dateKey: validDk(raw.dateKey),
    isIntroSeed: Boolean(raw.isIntroSeed),
    grid: sanitizeIntArray(raw.grid, 81, 9),
    manualNotes: sanitizeIntArray(raw.manualNotes, 81, 0x1ff),
    hintEliminatedMask: sanitizeIntArray(raw.hintEliminatedMask, 81, 0x1ff),
    smudges: sanitizeIntArray(raw.smudges, 81, 1),
    undoStack: Array.isArray(raw.undoStack) ? raw.undoStack.slice(-lim) : [],
    redoStack: Array.isArray(raw.redoStack) ? raw.redoStack.slice(-lim) : [],
    lastCleanBoardSnapshot: sanitizeCleanSnapshot(raw.lastCleanBoardSnapshot),
    elapsedMs: Math.max(0, Math.floor(finNum(raw.elapsedMs))),
    firstMoveArmed: Boolean(raw.firstMoveArmed),
    cleanInkEligible: raw.cleanInkEligible !== false,
    pureNewsprintEligible: Boolean(raw.pureNewsprintEligible),
    relaxedTouched: Boolean(raw.relaxedTouched),
    restarted: Boolean(raw.restarted),
    rules,
    autoCheckUsed,
    hintsUsed: posInt(raw.hintsUsed),
    nudgesUsed: posInt(raw.nudgesUsed),
    proofreadCount: posInt(raw.proofreadCount),
    boxEvents: sanitizeIntArray(raw.boxEvents, 9, 2),
    solved: Boolean(raw.solved),
    practiceReplay: Boolean(raw.practiceReplay),
    newlyUnlockedClippingId: (typeof rc === 'number' && Number.isFinite(rc)) ? (rc | 0) : (typeof rc === 'string' && rc ? rc : null),
    moveCount: mc,
    updatedAt: finNum(raw.updatedAt),
  };
}

function sanitizeLedger(raw, isVein) {
  const out = createEmptyLedger(isVein);
  if (!raw || typeof raw !== 'object') return out;
  out.currentStreak = posInt(raw.currentStreak);
  out.bestStreak = posInt(raw.bestStreak);
  out.lastCompletedDateKey = validDk(raw.lastCompletedDateKey);
  out.totalSolves = posInt(raw.totalSolves);
  out.cleanInkSolves = posInt(raw.cleanInkSolves);
  out.pureNewsprintSolves = posInt(raw.pureNewsprintSolves);
  if (isVein) { out.veinSolves = Math.max(out.totalSolves, posInt(raw.veinSolves)); out.totalSolves = out.veinSolves; }
  if (raw.bestTimesMs && typeof raw.bestTimesMs === 'object') {
    for (const t of VALID_TIERS) {
      const v = Number(raw.bestTimesMs[t]);
      out.bestTimesMs[t] = Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
      if (out.bestTimesMs[t] !== null) out.solvedTiers[t] = true;
    }
  }
  if (raw.solvedTiers && typeof raw.solvedTiers === 'object') {
    for (const t of VALID_TIERS) if (raw.solvedTiers[t]) out.solvedTiers[t] = true;
  }
  if (raw.dailyCompleted && typeof raw.dailyCompleted === 'object') {
    for (const [dk, to] of Object.entries(raw.dailyCompleted)) {
      if (!isValidDateKey(dk) || !to || typeof to !== 'object') continue;
      const ct = {};
      for (const [t, rec] of Object.entries(to)) {
        if (VALID_TIERS.has(t) && rec && typeof rec === 'object') { ct[t] = { ...rec }; out.solvedTiers[t] = true; }
      }
      if (Object.keys(ct).length) out.dailyCompleted[dk] = ct;
    }
  }
  if (raw.dailyFirstFinishLock && typeof raw.dailyFirstFinishLock === 'object') {
    for (const [lk, rec] of Object.entries(raw.dailyFirstFinishLock)) {
      if (typeof lk !== 'string' || !rec || typeof rec !== 'object') continue;
      out.dailyFirstFinishLock[lk] = { ...rec };
      const lt = lk.split('|')[1];
      if (VALID_TIERS.has(lt)) out.solvedTiers[lt] = true;
    }
  }
  return out;
}

function sanitizeAttemptFlags(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, fl] of Object.entries(raw)) {
    if (typeof id !== 'string' || !id || !fl || typeof fl !== 'object') continue;
    out[id] = {
      everAssisted: Boolean(fl.everAssisted), everRestarted: Boolean(fl.everRestarted),
      everSolved: Boolean(fl.everSolved), clippingClaimed: Boolean(fl.clippingClaimed), updatedAt: finNum(fl.updatedAt),
    };
  }
  return out;
}

function sanitizeClippings(raw) {
  const uInt = (a) => (Array.isArray(a) ? Array.from(new Set(a.map((v) => Number(v) | 0).filter((n) => n >= 1 && n <= 28))).sort((x, y) => x - y) : []);
  const uStr = (a) => (Array.isArray(a) ? Array.from(new Set(a.filter((v) => typeof v === 'string' && v))).slice(0, 28) : []);
  return { unlocked: uInt(raw?.unlocked), read: uInt(raw?.read), claimedInstanceIds: uStr(raw?.claimedInstanceIds) };
}

function sanitizePrefs(raw) {
  const out = createDefaultPrefs();
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, vals] of Object.entries(PREF_ENUMS)) if (vals.includes(raw[k])) out[k] = raw[k];
  for (const k of PREF_BOOLS) if (k in raw) out[k] = Boolean(raw[k]);
  for (const k of ['sfxVolume', 'musicVolume']) if (Number.isFinite(Number(raw[k]))) out[k] = Math.min(1, Math.max(0, Number(raw[k])));
  if ('autoCheck' in raw) out.autoCheck = out.pureNewsprint ? false : Boolean(raw.autoCheck);
  return out;
}

export function normalizeSave(raw, tabId = createTabId(), nowMs = Date.now()) {
  const base = createEmptySave(tabId, nowMs);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  base.schemaVersion = APP_SCHEMA_VERSION;
  base.revision = Math.max(0, Number(raw.revision) | 0);
  base.tabId = typeof raw.tabId === 'string' && raw.tabId ? raw.tabId : tabId;
  base.updatedAt = Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : nowMs;
  base.activeSlotIndex = [0, 1, 2].includes(raw.activeSlotIndex) ? raw.activeSlotIndex : 0;
  base.prefs = sanitizePrefs(raw.prefs);
  if (Array.isArray(raw.slots)) {
    base.slots = [0, 1, 2].map((i) => sanitizeSlot(raw.slots[i], base.prefs));
  }
  base.attemptFlags = sanitizeAttemptFlags(raw.attemptFlags);
  if (Array.isArray(raw.freeWins)) base.freeWins = raw.freeWins.filter(id => typeof id === 'string' && id.startsWith('free:')).slice(-48);
  base.ledgers = {
    classic: sanitizeLedger(raw.ledgers && raw.ledgers.classic, false),
    vein: sanitizeLedger(raw.ledgers && raw.ledgers.vein, true),
  };
  for (const s of base.slots) {
    if (s && s.solved && VALID_TIERS.has(s.tier)) base.ledgers[s.mode].solvedTiers[s.tier] = true;
  }
  base.clippings = sanitizeClippings(raw.clippings);
  if (raw.freeShuffleBags && typeof raw.freeShuffleBags === 'object') {
    for (const [k, v] of Object.entries(raw.freeShuffleBags)) {
      if (Array.isArray(v)) base.freeShuffleBags[k] = v.filter((x) => Number.isInteger(x) && x >= 0);
    }
  }
  if (raw.freeIssueCounters && typeof raw.freeIssueCounters === 'object') {
    for (const [k, v] of Object.entries(raw.freeIssueCounters)) {
      base.freeIssueCounters[k] = Math.max(0, Number(v) | 0);
    }
  }
  return base;
}

function minNonNullPositive(a, b) {
  const va = Number.isFinite(a) && a > 0 ? a : null;
  const vb = Number.isFinite(b) && b > 0 ? b : null;
  if (va === null) return vb;
  if (vb === null) return va;
  return Math.min(va, vb);
}

function unionLedger(localL, diskL, isVein, referenceDateKey = null) {
  const out = createEmptyLedger(isVein);
  const locks = {};
  for (const src of [diskL.dailyFirstFinishLock, localL.dailyFirstFinishLock]) {
    for (const [k, rec] of Object.entries(src || {})) {
      if (!locks[k]) {
        locks[k] = { ...rec };
      } else {
        // Strictly preserve earliest first-finish record
        const aTs = Number(locks[k].completedAt) || Infinity;
        const bTs = Number(rec.completedAt) || Infinity;
        if (bTs < aTs) locks[k] = { ...rec };
      }
    }
  }
  out.dailyFirstFinishLock = locks;

  const dailyCompleted = {};
  for (const src of [diskL.dailyCompleted, localL.dailyCompleted]) {
    for (const [dk, tiersObj] of Object.entries(src || {})) {
      if (!dailyCompleted[dk]) dailyCompleted[dk] = {};
      for (const [t, rec] of Object.entries(tiersObj || {})) {
        if (!dailyCompleted[dk][t]) {
          dailyCompleted[dk][t] = { ...rec };
        } else {
          const aTs = Number(dailyCompleted[dk][t].completedAt) || Infinity;
          const bTs = Number(rec.completedAt) || Infinity;
          if (bTs < aTs) dailyCompleted[dk][t] = { ...rec };
        }
      }
    }
  }
  out.dailyCompleted = dailyCompleted;

  // Also ensure any dateKey present in dailyFirstFinishLock contributes to streak union
  const streakDates = new Set(Object.keys(dailyCompleted));
  for (const lockKey of Object.keys(locks)) {
    const dk = lockKey.split('|')[0];
    if (isValidDateKey(dk)) streakDates.add(dk);
  }
  const streak = computeDailyStreak(Array.from(streakDates), referenceDateKey);
  out.currentStreak = Math.max(streak.currentStreak, 0);
  out.bestStreak = Math.max(streak.bestStreak, localL.bestStreak || 0, diskL.bestStreak || 0);
  out.lastCompletedDateKey = streak.lastCompletedDateKey || localL.lastCompletedDateKey || diskL.lastCompletedDateKey;

  const uniqueLockCount = Object.keys(locks).length;
  out.totalSolves = Math.max(localL.totalSolves || 0, diskL.totalSolves || 0, uniqueLockCount);
  out.cleanInkSolves = Math.max(localL.cleanInkSolves || 0, diskL.cleanInkSolves || 0);
  out.pureNewsprintSolves = Math.max(localL.pureNewsprintSolves || 0, diskL.pureNewsprintSolves || 0);
  if (isVein) {
    out.veinSolves = Math.max(out.totalSolves, localL.veinSolves || 0, diskL.veinSolves || 0);
    out.totalSolves = out.veinSolves;
  }

  for (const t of VALID_TIERS) {
    out.bestTimesMs[t] = minNonNullPositive(
      localL.bestTimesMs && localL.bestTimesMs[t],
      diskL.bestTimesMs && diskL.bestTimesMs[t],
    );
    out.solvedTiers[t] = Boolean(
      (localL.solvedTiers && localL.solvedTiers[t])
      || (diskL.solvedTiers && diskL.solvedTiers[t])
      || out.bestTimesMs[t] !== null,
    );
  }
  for (const tiersObj of Object.values(dailyCompleted)) {
    for (const t of VALID_TIERS) if (tiersObj[t]) out.solvedTiers[t] = true;
  }
  for (const lockKey of Object.keys(locks)) {
    const t = lockKey.split('|')[1];
    if (VALID_TIERS.has(t)) out.solvedTiers[t] = true;
  }
  return out;
}

const cloneSlot = (s) => (s ? { ...s, rules: s.rules ? { ...s.rules } : undefined } : null);

// Monotonic union-merge of two v1 save documents (WF-6 Section 2.7 two-tab concurrency).
// Preserves local active board work (slots) while merging all monotonic ledgers, locks, clippings, and attemptFlags.
export function unionMergeSaves(localDoc, diskDoc, referenceDateKey = null) {
  const local = normalizeSave(localDoc);
  const disk = normalizeSave(diskDoc);
  const merged = {
    ...local,
    revision: Math.max(local.revision, disk.revision),
    updatedAt: Math.max(local.updatedAt, disk.updatedAt),
    slots: local.slots.map(cloneSlot),
    ledgers: {
      classic: unionLedger(local.ledgers.classic, disk.ledgers.classic, false, referenceDateKey),
      vein: unionLedger(local.ledgers.vein, disk.ledgers.vein, true, referenceDateKey),
    },
    clippings: {
      unlocked: Array.from(new Set([...disk.clippings.unlocked, ...local.clippings.unlocked])).sort((a, b) => a - b),
      read: Array.from(new Set([...disk.clippings.read, ...local.clippings.read])).sort((a, b) => a - b),
      claimedInstanceIds: Array.from(new Set([
        ...disk.clippings.claimedInstanceIds,
        ...local.clippings.claimedInstanceIds,
      ])).slice(0, 28),
    },
    attemptFlags: {},
    freeWins: [...new Set([...local.freeWins, ...disk.freeWins])].slice(-48),
    freeShuffleBags: { ...disk.freeShuffleBags, ...local.freeShuffleBags },
    freeIssueCounters: { ...local.freeIssueCounters },
    prefs: {
      ...local.prefs,
      notesToggledEver: Boolean(local.prefs.notesToggledEver || disk.prefs.notesToggledEver),
    },
  };

  for (const [k, v] of Object.entries(disk.freeIssueCounters || {})) {
    merged.freeIssueCounters[k] = Math.max(merged.freeIssueCounters[k] || 0, v || 0);
  }

  const allFlagIds = new Set([
    ...Object.keys(disk.attemptFlags || {}),
    ...Object.keys(local.attemptFlags || {}),
  ]);
  for (const id of allFlagIds) {
    const a = disk.attemptFlags[id];
    const b = local.attemptFlags[id];
    if (a && b) {
      merged.attemptFlags[id] = {
        everAssisted: Boolean(a.everAssisted || b.everAssisted),
        everRestarted: Boolean(a.everRestarted || b.everRestarted),
        everSolved: Boolean(a.everSolved || b.everSolved),
        clippingClaimed: Boolean(a.clippingClaimed || b.clippingClaimed),
        updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0),
      };
    } else {
      merged.attemptFlags[id] = { ...(a || b) };
    }
  }

  // Keep local active slot untouched; for inactive slots, preserve whichever non-null slot is newer
  for (let i = 0; i < 3; i++) {
    if (i === local.activeSlotIndex) continue;
    const ls = local.slots[i];
    const ds = disk.slots[i];
    if (!ls && ds) merged.slots[i] = cloneSlot(ds);
    else if (ls && ds && (ds.updatedAt || 0) > (ls.updatedAt || 0)) merged.slots[i] = cloneSlot(ds);
  }

  return merged;
}

// Compare editable state, including pencil and elimination masks, rules, clean
// snapshot and both histories. An elapsed second alone is not an edit.
const draftKey = slot => slot && JSON.stringify({ ...sanitizeSlot(slot), elapsedMs: 0, updatedAt: 0 });

export function pruneOldEntries(doc, nowMs = Date.now()) {
  const activeIds = new Set(), activeLocks = new Set();
  for (let i = 0; i < 3; i++) {
    const sl = doc.slots?.[i];
    if (!sl) continue;
    if (sl.puzzleInstanceId) activeIds.add(sl.puzzleInstanceId);
    if (sl.dateKey && sl.tier) activeLocks.add(`${sl.mode}|${sl.dateKey}|${sl.tier}`);
  }
  const flagCutoff = nowMs - ATTEMPT_FLAGS_PRUNE_DAYS * MS_PER_DAY;
  for (const [id, fl] of Object.entries(doc.attemptFlags || {})) {
    if (!activeIds.has(id) && (fl.updatedAt || 0) > 0 && fl.updatedAt < flagCutoff) delete doc.attemptFlags[id];
  }
  const logCutoffDay = Math.floor(nowMs / MS_PER_DAY) - DAILY_LOG_PRUNE_DAYS;
  for (const mk of ['classic', 'vein']) {
    const l = doc.ledgers?.[mk];
    if (!l) continue;
    for (const dk of Object.keys(l.dailyCompleted || {})) if (isValidDateKey(dk) && dateKeyToUtcDay(dk) < logCutoffDay) delete l.dailyCompleted[dk];
    for (const lk of Object.keys(l.dailyFirstFinishLock || {})) {
      const [dk, t] = lk.split('|');
      if (!activeLocks.has(`${mk}|${dk}|${t}`) && isValidDateKey(dk) && dateKeyToUtcDay(dk) < logCutoffDay) delete l.dailyFirstFinishLock[lk];
    }
  }
  if (Array.isArray(doc.clippings?.claimedInstanceIds)) {
    doc.clippings.claimedInstanceIds = Array.from(new Set(doc.clippings.claimedInstanceIds.filter((v) => typeof v === 'string' && v))).slice(0, 28);
  }
}

// Tiered QuotaExceededError compaction preserving active boards, streaks, bestTimes, and unlocked clippings.
export function writeWithCompaction(storage, doc, nowMs = Date.now()) {
  let lastErr = null;
  const tryTier = (cand, tier) => {
    try {
      const json = JSON.stringify(cand);
      storage.setItem(SAVE_KEY, json);
      return { saved: true, compactedTier: tier, doc: cand, bytes: json.length, error: null };
    } catch (err) {
      lastErr = err;
      return isQuotaExceededError(err) ? null : { saved: false, compactedTier: tier, doc: cand, bytes: 0, error: err };
    }
  };
  let res = tryTier(doc, 0);
  if (res) return res;
  const work = JSON.parse(JSON.stringify(doc)), ai = work.activeSlotIndex;
  const trim = (s, n) => { s.undoStack = n ? (s.undoStack || []).slice(-n) : []; s.redoStack = n ? (s.redoStack || []).slice(-n) : []; };
  // Tier 1 & 2: trim inactive slots' undo/redo 200 -> 50 -> 0
  for (const [tier, n] of [[1, 50], [2, 0]]) {
    for (let i = 0; i < 3; i++) if (i !== ai && work.slots[i]) trim(work.slots[i], n);
    if ((res = tryTier(work, tier))) return res;
  }
  // Tier 3: prune >30d attemptFlags & >400d daily logs
  pruneOldEntries(work, nowMs);
  if ((res = tryTier(work, 3))) return res;
  // Tier 4 & 5: trim active slot undo/redo 200 -> 50 -> 0
  if (work.slots[ai]) {
    for (const [tier, n] of [[4, 50], [5, 0]]) {
      trim(work.slots[ai], n);
      if ((res = tryTier(work, tier))) return res;
    }
    return { saved: false, compactedTier: 5, doc: work, bytes: 0, error: lastErr };
  }
  return { saved: false, compactedTier: 3, doc: work, bytes: 0, error: lastErr || Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError', code: 22 }) };
}

function readDiskRecord(storage) {
  let rawText = null;
  try {
    rawText = storage.getItem(SAVE_KEY);
  } catch (err) {
    return { kind: 'access_error', error: err, raw: null };
  }
  if (rawText === null || rawText === undefined || rawText === '') {
    return { kind: 'empty', error: null, raw: null };
  }
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { kind: 'corrupt', error: new Error('Root save is not a JSON object'), raw: null };
    }
    const ver = Number(parsed.schemaVersion);
    if (Number.isFinite(ver) && ver > APP_SCHEMA_VERSION) {
      return { kind: 'forward_schema', schemaVersion: ver, error: null, raw: parsed };
    }
    return { kind: 'ok', error: null, raw: parsed };
  } catch (err) {
    return { kind: 'corrupt', error: err, raw: null };
  }
}

// Stateful persistence manager coordinating OD1 read-only guard, two-tab sync, QuotaExceeded compaction,
// and wall-clock Date.now() flush on visibilitychange / blur / pagehide.
export function createSaveManager(options = {}) {
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
  const tabId = options.tabId || createTabId(nowFn);
  const storageProbe = getSafeStorage(options.storage);
  const storage = storageProbe.available ? storageProbe.storage : null;

  const status = {
    tabId,
    storageAvailable: storageProbe.available, sessionOnly: !storage,
    saveReadOnly: !storageProbe.available,
    readOnlyReason: storageProbe.available ? null : 'storage_unavailable',
    foreignSchemaVersion: null,
    repaired: false,
    quotaExceeded: false,
    bannerMessage: storageProbe.available ? null : STORAGE_UNAVAILABLE_BANNER,
    lastSyncedRevision: 0,
    tabConflict: null,
    lastCompactedTier: 0,
  };

  function markUnavailable() {
    status.storageAvailable = false; status.saveReadOnly = true;
    status.readOnlyReason = 'storage_unavailable'; status.bannerMessage = STORAGE_UNAVAILABLE_BANNER;
  }

  function clearQuotaFlag() {
    status.quotaExceeded = false;
    if (status.bannerMessage === QUOTA_EXCEEDED_BANNER) status.bannerMessage = null;
  }

  function enterForwardSchemaLock(foreignVersion) {
    status.tabConflict = null;
    status.saveReadOnly = true; status.readOnlyReason = 'forward_schema';
    status.foreignSchemaVersion = foreignVersion; status.bannerMessage = formatForwardSchemaBanner(foreignVersion);
    if (typeof options.onForwardSchema === 'function') options.onForwardSchema(foreignVersion, status.bannerMessage);
  }

  let accepted = [null, null, null], writer;
  function accept(doc) {
    accepted = doc.slots.map(draftKey);
    writer = doc.tabId;
    status.lastSyncedRevision = doc.revision;
    status.tabConflict = null;
  }

  function reconcile(local, disk, dateKey, choice) {
    const latest = choice === 'load_latest';
    const merged = latest ? unionMergeSaves(disk, local, dateKey) : unionMergeSaves(local, disk, dateKey);
    const disputed = [];
    merged.slots = local.slots.map((slot, i) => {
      const mine = draftKey(slot), other = draftKey(disk.slots[i]);
      if (mine === other || other === accepted[i]) return slot;
      // A remote-only edit to a parked issue can be kept independently.
      // Never replace the mounted draft while it is under the player's hand.
      if (latest || (i !== local.activeSlotIndex && mine === accepted[i] && !status.tabConflict?.disputed.includes(i))) return sanitizeSlot(disk.slots[i]);
      disputed.push(i);
      return slot;
    });
    if (!choice && disputed.length) {
      status.tabConflict = { detectedAt: nowFn(), message: TAB_CONFLICT_MESSAGE, diskRevision: disk.revision, diskTabId: disk.tabId, diskDoc: disk, disputed, actions: ['load_latest', 'keep_local'] };
      options.onTabConflict?.(status.tabConflict, merged);
    } else if (!choice) status.tabConflict = null;
    return merged;
  }

  function load() {
    const empty = () => ({ doc: createEmptySave(tabId, nowFn()), status: { ...status } });
    if (!storage) return empty();
    const rec = readDiskRecord(storage);
    if (rec.kind === 'access_error') { markUnavailable(); return empty(); }
    if (rec.kind === 'forward_schema') { enterForwardSchemaLock(rec.schemaVersion); return empty(); }
    if (rec.kind === 'corrupt') { status.repaired = true; status.bannerMessage = CORRUPTED_SAVE_BANNER; status.lastSyncedRevision = 0; return empty(); }
    if (rec.kind === 'empty') { status.lastSyncedRevision = 0; return empty(); }
    const normalized = normalizeSave(rec.raw, tabId, nowFn());
    accept(normalized);
    return { doc: normalized, status: { ...status } };
  }

  function saveNow(doc, opts = {}, choice = null) {
    const nowMs = nowFn();
    if (!storage || status.saveReadOnly) {
      return { saved: false, readOnly: true, reason: status.readOnlyReason || 'storage_unavailable', foreignSchemaVersion: status.foreignSchemaVersion, conflictDetected: false, compactedTier: 0, doc };
    }
    const diskRec = readDiskRecord(storage);
    if (diskRec.kind === 'access_error') {
      markUnavailable();
      return { saved: false, readOnly: true, reason: 'storage_unavailable', conflictDetected: false, compactedTier: 0, doc };
    }
    if (diskRec.kind === 'forward_schema') {
      enterForwardSchemaLock(diskRec.schemaVersion);
      return { saved: false, readOnly: true, reason: 'forward_schema', foreignSchemaVersion: diskRec.schemaVersion, conflictDetected: false, compactedTier: 0, doc };
    }

    const pending = status.tabConflict;
    let toWrite = doc;
    // Finish against the actual document, even after a tab-id/revision collision.
    const conflictDetected = !!pending || (diskRec.kind === 'ok' &&
      (!!opts.finish || diskRec.raw.revision !== status.lastSyncedRevision || diskRec.raw.tabId !== writer));
    if (conflictDetected) {
      const disk = diskRec.kind === 'ok' && normalizeSave(diskRec.raw, 'remote', nowMs);
      // A click only authorizes the revision the player was offered.
      const decision = choice && pending && disk && JSON.stringify(disk) === JSON.stringify(pending.diskDoc) ? choice : null;
      if (disk) toWrite = reconcile(doc, disk, opts.referenceDateKey, decision);
      if (!decision && (choice || (status.tabConflict && !opts.finish))) return { saved: false, reason: 'tab_conflict', conflictDetected, doc: toWrite, tabConflict: status.tabConflict };
      if (decision === 'load_latest') {
        // No write on ordinary adoption. A local award or independent draft
        // still has to survive the subsequent reload.
        const progress = s => JSON.stringify([s.slots.map(draftKey), s.ledgers, s.attemptFlags, s.clippings, s.freeIssueCounters]);
        if (progress(toWrite) === progress(disk)) {
          accept(disk);
          return { saved: true, doc: toWrite };
        }
      }
    }

    // The lock orders competing finishes. Check once more after reconciliation
    // for edits by ordinary writers, before mutating any totals or slot flags.
    const disputed = status.tabConflict;
    if (opts.finish) {
      if (disputed && diskRec.kind !== 'ok') return { saved: false, reason: 'tab_conflict', doc };
      const current = readDiskRecord(storage);
      if (current.kind === 'access_error') {
        markUnavailable();
        return { saved: false, readOnly: true, reason: status.readOnlyReason, doc };
      }
      if (current.kind !== diskRec.kind || JSON.stringify(current.raw) !== JSON.stringify(diskRec.raw)) {
        if (opts.retry) return { saved: false, reason: 'changed', doc };
        return saveNow(doc, { ...opts, retry: true });
      }
      if (opts.finish(toWrite).practiceReplay && disputed) return { saved: false, reason: 'tab_conflict', doc: toWrite };
    }
    const nextRev = Math.max(toWrite.revision || 0, status.lastSyncedRevision) + 1;
    toWrite.schemaVersion = APP_SCHEMA_VERSION; toWrite.revision = nextRev; toWrite.tabId = tabId; toWrite.updatedAt = nowMs;

    // Credit a distinct proof even during a conflict. Never elect a draft on
    // behalf of the player. Leave the disputed boards exactly as stored.
    const candidate = disputed && !choice ? { ...toWrite, activeSlotIndex: disputed.diskDoc.activeSlotIndex,
      slots: toWrite.slots.map((slot, i) => disputed.disputed.includes(i) ? disputed.diskDoc.slots[i] : slot),
    } : toWrite;
    const writeRes = writeWithCompaction(storage, candidate, nowMs);
    if (!writeRes.saved) {
      const isQuota = isQuotaExceededError(writeRes.error);
      if (isSecurityError(writeRes.error)) markUnavailable();
      else if (isQuota) { status.quotaExceeded = true; status.bannerMessage = QUOTA_EXCEEDED_BANNER; }
      return { saved: false, readOnly: status.saveReadOnly, reason: isQuota ? 'quota_exceeded' : 'write_error', conflictDetected, compactedTier: writeRes.compactedTier, doc: toWrite, error: writeRes.error };
    }
    // Compare remote changes against the actual disk copy. Never install its trimmed history in play.
    if (candidate === toWrite) accept(writeRes.doc);
    else status.tabConflict = { ...disputed, diskDoc: normalizeSave(writeRes.doc), diskRevision: nextRev, diskTabId: tabId };
    status.lastCompactedTier = writeRes.compactedTier;
    if (status.quotaExceeded) clearQuotaFlag();
    return { saved: true, readOnly: false, reason: 'ok', conflictDetected, compactedTier: writeRes.compactedTier, bytes: writeRes.bytes, doc: toWrite, tabConflict: status.tabConflict };
  }

  // Handle cross-tab window 'storage' event without clobbering active board work.
  function handleStorageEvent(event, currentDoc, referenceDateKey = null) {
    if (!event || (event.key !== null && event.key !== SAVE_KEY)) return null;
    if (event.newValue === null || event.newValue === undefined || event.newValue === '') {
      const fresh = createEmptySave(tabId, nowFn());
      accept(fresh); clearQuotaFlag();
      return { kind: 'cleared_remotely', action: 'cleared_remotely', doc: fresh, save: fresh };
    }
    let parsed;
    try { parsed = JSON.parse(event.newValue); } catch { return null; }
    if (!parsed || typeof parsed !== 'object') return null;
    const ver = Number(parsed.schemaVersion);
    if (Number.isFinite(ver) && ver > APP_SCHEMA_VERSION) {
      enterForwardSchemaLock(ver);
      return { kind: 'forward_schema', foreignSchemaVersion: ver, doc: currentDoc };
    }
    const diskDoc = normalizeSave(parsed, parsed.tabId || 'remote', nowFn());
    if (diskDoc.revision < (status.tabConflict?.diskRevision ?? status.lastSyncedRevision)) return null;
    const merged = reconcile(currentDoc, diskDoc, referenceDateKey);
    if (!status.tabConflict) accept(diskDoc);
    return { kind: status.tabConflict ? 'tab_conflict' : 'monotonic_sync', doc: merged, tabConflict: status.tabConflict };
  }

  function resolveTabConflict(choice, currentDoc, referenceDateKey = null) {
    if (!status.tabConflict?.actions.includes(choice)) return currentDoc;
    const result = saveNow(currentDoc, { referenceDateKey }, choice);
    return result.saved ? result.doc : currentDoc;
  }

  function clearAllData() {
    if (status.saveReadOnly && status.readOnlyReason === 'forward_schema') {
      return { cleared: false, reason: 'forward_schema', foreignSchemaVersion: status.foreignSchemaVersion };
    }
    if (storage) {
      const diskRec = readDiskRecord(storage);
      if (diskRec.kind === 'access_error') { markUnavailable(); return { cleared: false, reason: 'storage_unavailable' }; }
      if (diskRec.kind === 'forward_schema') {
        enterForwardSchemaLock(diskRec.schemaVersion);
        return { cleared: false, reason: 'forward_schema', foreignSchemaVersion: diskRec.schemaVersion };
      }
      try { storage.removeItem(SAVE_KEY); }
      catch { return { cleared: false, reason: 'remove_failed' }; }
    }
    const doc = createEmptySave(tabId, nowFn());
    accept(doc); clearQuotaFlag();
    return { cleared: true, sessionOnly: !storage, doc };
  }

  function getStatus() {
    return { ...status };
  }

  // Bind wall-clock pause & synchronous save flush on visibilitychange, blur, pagehide, and storage events.
  function attachLifecycle(win, docTarget, handlers = {}) {
    const targetWin = win || (typeof globalThis !== 'undefined' ? globalThis.window : null);
    const targetDoc = docTarget || (typeof globalThis !== 'undefined' ? globalThis.document : null);
    if (!targetWin || typeof targetWin.addEventListener !== 'function') return () => {};

    const onVisibility = () => {
      if (targetDoc && (targetDoc.visibilityState === 'hidden' || targetDoc.hidden === true)) {
        if (typeof handlers.onFlushAndPause === 'function') handlers.onFlushAndPause('visibilitychange');
      } else if (targetDoc && targetDoc.visibilityState === 'visible' && targetDoc.hidden !== true) {
        if (typeof handlers.onVisible === 'function') handlers.onVisible('visibilitychange');
      }
    };
    const onBlur = () => {
      if (typeof handlers.onFlushAndPause === 'function') handlers.onFlushAndPause('blur');
    };
    const onPageHide = () => {
      if (typeof handlers.onFlushAndPause === 'function') handlers.onFlushAndPause('pagehide');
    };
    const onStorage = (ev) => {
      if (typeof handlers.onStorageEvent === 'function') handlers.onStorageEvent(ev);
    };

    if (targetDoc && typeof targetDoc.addEventListener === 'function') {
      targetDoc.addEventListener('visibilitychange', onVisibility);
    }
    targetWin.addEventListener('blur', onBlur);
    targetWin.addEventListener('pagehide', onPageHide);
    targetWin.addEventListener('storage', onStorage);

    return () => {
      if (targetDoc && typeof targetDoc.removeEventListener === 'function') {
        targetDoc.removeEventListener('visibilitychange', onVisibility);
      }
      targetWin.removeEventListener('blur', onBlur);
      targetWin.removeEventListener('pagehide', onPageHide);
      targetWin.removeEventListener('storage', onStorage);
    };
  }

  return {
    tabId,
    load,
    saveNow,
    handleStorageEvent,
    resolveTabConflict,
    clearAllData,
    getStatus,
    attachLifecycle,
  };
}
