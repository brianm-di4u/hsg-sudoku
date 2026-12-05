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

export const TAB_CONFLICT_MESSAGE = 'Updated in Another Tab';

export function formatForwardSchemaBanner(foreignVersion) {
  return `This browser holds a save from a newer edition (schema v${foreignVersion}). To protect your saved progress, this visit is read-only and will not overwrite storage.`;
}

const VALID_MODES = new Set(['classic', 'vein']);
const VALID_TIERS = new Set(['easy', 'medium', 'hard', 'expert']);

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

function sanitizeCleanSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  // Supports compact string/sparse encoding (~250 B) or raw 81-element arrays
  let grid;
  if (typeof raw.g === 'string' && raw.g.length === 81) {
    grid = new Array(81);
    for (let i = 0; i < 81; i++) {
      const d = raw.g.charCodeAt(i) - 48;
      grid[i] = d >= 0 && d <= 9 ? d : 0;
    }
  } else if (Array.isArray(raw.grid)) {
    grid = sanitizeIntArray(raw.grid, 81, 9);
  } else {
    return null;
  }

  let smudges;
  if (typeof raw.s === 'string' && raw.s.length === 81) {
    smudges = new Array(81);
    for (let i = 0; i < 81; i++) smudges[i] = raw.s.charCodeAt(i) === 49 ? 1 : 0;
  } else {
    smudges = sanitizeIntArray(raw.smudges, 81, 1);
  }

  const manualNotes = new Array(81).fill(0);
  if (Array.isArray(raw.n)) {
    for (let i = 0; i < raw.n.length; i++) {
      const pair = raw.n[i];
      if (Array.isArray(pair) && pair.length >= 2) {
        const idx = pair[0] | 0;
        if (idx >= 0 && idx < 81) manualNotes[idx] = pair[1] & 0x1ff;
      }
    }
  } else if (Array.isArray(raw.manualNotes)) {
    for (let i = 0; i < Math.min(81, raw.manualNotes.length); i++) {
      manualNotes[i] = raw.manualNotes[i] & 0x1ff;
    }
  }

  const hintEliminatedMask = new Array(81).fill(0);
  if (Array.isArray(raw.e)) {
    for (let i = 0; i < raw.e.length; i++) {
      const pair = raw.e[i];
      if (Array.isArray(pair) && pair.length >= 2) {
        const idx = pair[0] | 0;
        if (idx >= 0 && idx < 81) hintEliminatedMask[idx] = pair[1] & 0x1ff;
      }
    }
  } else if (Array.isArray(raw.hintEliminatedMask)) {
    for (let i = 0; i < Math.min(81, raw.hintEliminatedMask.length); i++) {
      hintEliminatedMask[i] = raw.hintEliminatedMask[i] & 0x1ff;
    }
  }

  return encodeCleanSnapshot({
    grid,
    manualNotes,
    hintEliminatedMask,
    smudges,
    moveCount: Math.max(0, Number(raw.m ?? raw.moveCount) | 0),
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

function sanitizeSlot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.puzzleInstanceId !== 'string' || !raw.puzzleInstanceId) return null;
  const mode = VALID_MODES.has(raw.mode) ? raw.mode : 'classic';
  const tier = VALID_TIERS.has(raw.tier) ? raw.tier : 'easy';
  const undoStack = Array.isArray(raw.undoStack)
    ? raw.undoStack.slice(-BUDGETS.undoStackLimit)
    : [];
  const redoStack = Array.isArray(raw.redoStack)
    ? raw.redoStack.slice(-BUDGETS.undoStackLimit)
    : [];
  const rawClip = raw.newlyUnlockedClippingId !== undefined
    ? raw.newlyUnlockedClippingId
    : (raw.newlyUnlockedClipping !== undefined ? raw.newlyUnlockedClipping : null);
  const newlyUnlockedClippingId = (typeof rawClip === 'number' && Number.isFinite(rawClip))
    ? (rawClip | 0)
    : (typeof rawClip === 'string' && rawClip ? rawClip : null);
  return {
    puzzleInstanceId: raw.puzzleInstanceId,
    seedIdx: Number.isInteger(raw.seedIdx) ? raw.seedIdx : 0,
    transformSeed: Number.isFinite(Number(raw.transformSeed)) ? (Number(raw.transformSeed) >>> 0) : 0,
    mode,
    tier,
    dateKey: typeof raw.dateKey === 'string' && isValidDateKey(raw.dateKey) ? raw.dateKey : null,
    isIntroSeed: Boolean(raw.isIntroSeed),
    grid: sanitizeIntArray(raw.grid, 81, 9),
    manualNotes: sanitizeIntArray(raw.manualNotes, 81, 0x1ff),
    hintEliminatedMask: sanitizeIntArray(raw.hintEliminatedMask, 81, 0x1ff),
    smudges: sanitizeIntArray(raw.smudges, 81, 1),
    undoStack,
    redoStack,
    lastCleanBoardSnapshot: sanitizeCleanSnapshot(raw.lastCleanBoardSnapshot),
    elapsedMs: Math.max(0, Number.isFinite(Number(raw.elapsedMs)) ? Math.floor(Number(raw.elapsedMs)) : 0),
    firstMoveArmed: Boolean(raw.firstMoveArmed),
    cleanInkEligible: raw.cleanInkEligible !== false,
    pureNewsprintEligible: Boolean(raw.pureNewsprintEligible),
    relaxedTouched: Boolean(raw.relaxedTouched),
    restarted: Boolean(raw.restarted),
    hintsUsed: Math.max(0, Number(raw.hintsUsed) | 0),
    nudgesUsed: Math.max(0, Number(raw.nudgesUsed) | 0),
    proofreadCount: Math.max(0, Number(raw.proofreadCount) | 0),
    boxEvents: sanitizeIntArray(raw.boxEvents, 9, 2),
    solved: Boolean(raw.solved),
    practiceReplay: Boolean(raw.practiceReplay),
    newlyUnlockedClippingId,
    moveCount: Math.max(0, Number(raw.moveCount) | 0),
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
  };
}

function sanitizeLedger(raw, isVein) {
  const out = createEmptyLedger(isVein);
  if (!raw || typeof raw !== 'object') return out;
  out.currentStreak = Math.max(0, Number(raw.currentStreak) | 0);
  out.bestStreak = Math.max(0, Number(raw.bestStreak) | 0);
  out.lastCompletedDateKey = typeof raw.lastCompletedDateKey === 'string' && isValidDateKey(raw.lastCompletedDateKey)
    ? raw.lastCompletedDateKey
    : null;
  out.totalSolves = Math.max(0, Number(raw.totalSolves) | 0);
  out.cleanInkSolves = Math.max(0, Number(raw.cleanInkSolves) | 0);
  out.pureNewsprintSolves = Math.max(0, Number(raw.pureNewsprintSolves) | 0);
  if (isVein) {
    out.veinSolves = Math.max(out.totalSolves, Number(raw.veinSolves) | 0);
    out.totalSolves = out.veinSolves;
  }
  if (raw.bestTimesMs && typeof raw.bestTimesMs === 'object') {
    for (const t of VALID_TIERS) {
      const v = Number(raw.bestTimesMs[t]);
      out.bestTimesMs[t] = Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
    }
  }
  if (raw.dailyCompleted && typeof raw.dailyCompleted === 'object') {
    for (const [dk, tiersObj] of Object.entries(raw.dailyCompleted)) {
      if (!isValidDateKey(dk) || !tiersObj || typeof tiersObj !== 'object') continue;
      const cleanTiers = {};
      for (const [t, rec] of Object.entries(tiersObj)) {
        if (VALID_TIERS.has(t) && rec && typeof rec === 'object') cleanTiers[t] = { ...rec };
      }
      if (Object.keys(cleanTiers).length > 0) out.dailyCompleted[dk] = cleanTiers;
    }
  }
  if (raw.dailyFirstFinishLock && typeof raw.dailyFirstFinishLock === 'object') {
    for (const [lockKey, rec] of Object.entries(raw.dailyFirstFinishLock)) {
      if (typeof lockKey !== 'string' || !rec || typeof rec !== 'object') continue;
      out.dailyFirstFinishLock[lockKey] = { ...rec };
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
      everAssisted: Boolean(fl.everAssisted),
      everRestarted: Boolean(fl.everRestarted),
      everSolved: Boolean(fl.everSolved),
      clippingClaimed: Boolean(fl.clippingClaimed),
      updatedAt: Number.isFinite(Number(fl.updatedAt)) ? Number(fl.updatedAt) : 0,
    };
  }
  return out;
}

function sanitizeClippings(raw) {
  const toUniqueInts = (arr) => {
    if (!Array.isArray(arr)) return [];
    const s = new Set();
    for (const v of arr) {
      const n = Number(v) | 0;
      if (n >= 1 && n <= 28) s.add(n);
    }
    return Array.from(s).sort((a, b) => a - b);
  };
  const toUniqueStrings = (arr) => {
    if (!Array.isArray(arr)) return [];
    const s = new Set();
    for (const v of arr) if (typeof v === 'string' && v) s.add(v);
    return Array.from(s);
  };
  return {
    unlocked: toUniqueInts(raw && raw.unlocked),
    read: toUniqueInts(raw && raw.read),
    claimedInstanceIds: toUniqueStrings(raw && raw.claimedInstanceIds),
  };
}

function sanitizePrefs(raw) {
  const out = createDefaultPrefs();
  if (!raw || typeof raw !== 'object') return out;
  if (raw.theme === 'daylight' || raw.theme === 'night_lamp') out.theme = raw.theme;
  if ('highContrast' in raw) out.highContrast = Boolean(raw.highContrast);
  if ('largePrint' in raw) out.largePrint = Boolean(raw.largePrint);
  if (raw.motionPref === 'system' || raw.motionPref === 'reduced' || raw.motionPref === 'full') {
    out.motionPref = raw.motionPref;
  }
  if (raw.inputStyle === 'smart' || raw.inputStyle === 'digit_first' || raw.inputStyle === 'cell_first') {
    out.inputStyle = raw.inputStyle;
  }
  if (raw.keyboardPreset === 'standard' || raw.keyboardPreset === 'wasd' || raw.keyboardPreset === 'arrows_numpad') {
    out.keyboardPreset = raw.keyboardPreset;
  }
  if ('singleKeyShortcuts' in raw) out.singleKeyShortcuts = Boolean(raw.singleKeyShortcuts);
  if ('sfxEnabled' in raw) out.sfxEnabled = Boolean(raw.sfxEnabled);
  if (Number.isFinite(Number(raw.sfxVolume))) out.sfxVolume = Math.min(1, Math.max(0, Number(raw.sfxVolume)));
  if ('musicEnabled' in raw) out.musicEnabled = Boolean(raw.musicEnabled);
  if (Number.isFinite(Number(raw.musicVolume))) out.musicVolume = Math.min(1, Math.max(0, Number(raw.musicVolume)));
  if ('pureNewsprint' in raw) out.pureNewsprint = Boolean(raw.pureNewsprint);
  if ('conflictFirst' in raw) out.conflictFirst = Boolean(raw.conflictFirst);
  if ('relaxedDefault' in raw) out.relaxedDefault = Boolean(raw.relaxedDefault);
  if ('openDirectToDesk' in raw) out.openDirectToDesk = Boolean(raw.openDirectToDesk);
  if (raw.deskHandedness === 'right' || raw.deskHandedness === 'left') out.deskHandedness = raw.deskHandedness;
  if ('autoCheck' in raw) out.autoCheck = out.pureNewsprint ? false : Boolean(raw.autoCheck);
  if ('notesToggledEver' in raw) out.notesToggledEver = Boolean(raw.notesToggledEver);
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
  if (Array.isArray(raw.slots)) {
    base.slots = [0, 1, 2].map((i) => sanitizeSlot(raw.slots[i]));
  }
  base.attemptFlags = sanitizeAttemptFlags(raw.attemptFlags);
  base.ledgers = {
    classic: sanitizeLedger(raw.ledgers && raw.ledgers.classic, false),
    vein: sanitizeLedger(raw.ledgers && raw.ledgers.vein, true),
  };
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
  base.prefs = sanitizePrefs(raw.prefs);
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
  }
  return out;
}

// Monotonic union-merge of two v1 save documents (WF-6 Section 2.7 two-tab concurrency).
// Preserves local active board work (slots) while merging all monotonic ledgers, locks, clippings, and attemptFlags.
export function unionMergeSaves(localDoc, diskDoc, referenceDateKey = null) {
  const local = normalizeSave(localDoc);
  const disk = normalizeSave(diskDoc);
  const merged = {
    ...local,
    revision: Math.max(local.revision, disk.revision),
    updatedAt: Math.max(local.updatedAt, disk.updatedAt),
    slots: local.slots.map((s) => (s ? { ...s } : null)),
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
      ])),
    },
    attemptFlags: {},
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
    if (!ls && ds) merged.slots[i] = { ...ds };
    else if (ls && ds && (ds.updatedAt || 0) > (ls.updatedAt || 0)) merged.slots[i] = { ...ds };
  }

  return merged;
}

function slotsDiffer(aSlots, bSlots) {
  for (let i = 0; i < 3; i++) {
    const a = aSlots && aSlots[i];
    const b = bSlots && bSlots[i];
    if (Boolean(a) !== Boolean(b)) return true;
    if (!a || !b) continue;
    if (
      a.puzzleInstanceId !== b.puzzleInstanceId
      || a.moveCount !== b.moveCount
      || a.solved !== b.solved
      || JSON.stringify(a.grid) !== JSON.stringify(b.grid)
    ) {
      return true;
    }
  }
  return false;
}

function cloneForCompaction(doc) {
  return JSON.parse(JSON.stringify(doc));
}

function pruneOldEntries(doc, nowMs) {
  const activeIds = new Set();
  for (let i = 0; i < 3; i++) {
    if (doc.slots[i] && doc.slots[i].puzzleInstanceId) activeIds.add(doc.slots[i].puzzleInstanceId);
  }
  const flagCutoff = nowMs - ATTEMPT_FLAGS_PRUNE_DAYS * MS_PER_DAY;
  for (const [id, fl] of Object.entries(doc.attemptFlags || {})) {
    if (activeIds.has(id)) continue;
    if ((fl.updatedAt || 0) > 0 && fl.updatedAt < flagCutoff) {
      delete doc.attemptFlags[id];
    }
  }

  const todayUtcDay = Math.floor(nowMs / MS_PER_DAY);
  const logCutoffDay = todayUtcDay - DAILY_LOG_PRUNE_DAYS;
  for (const modeKey of ['classic', 'vein']) {
    const ledger = doc.ledgers && doc.ledgers[modeKey];
    if (!ledger || !ledger.dailyCompleted) continue;
    for (const dk of Object.keys(ledger.dailyCompleted)) {
      if (isValidDateKey(dk) && dateKeyToUtcDay(dk) < logCutoffDay) {
        delete ledger.dailyCompleted[dk];
      }
    }
  }
}

// Tiered QuotaExceededError compaction preserving active boards, streaks, bestTimes, and unlocked clippings.
export function writeWithCompaction(storage, doc, nowMs = Date.now()) {
  const attemptWrite = (candidate) => {
    const json = JSON.stringify(candidate);
    storage.setItem(SAVE_KEY, json);
    return json.length;
  };

  try {
    const bytes = attemptWrite(doc);
    return { saved: true, compactedTier: 0, doc, bytes, error: null };
  } catch (err) {
    if (!isQuotaExceededError(err)) {
      return { saved: false, compactedTier: 0, doc, bytes: 0, error: err };
    }
  }

  const work = cloneForCompaction(doc);
  const activeIdx = work.activeSlotIndex;

  // Tier 1: trim inactive slots' undoStack/redoStack 200 -> 50
  for (let i = 0; i < 3; i++) {
    if (i === activeIdx || !work.slots[i]) continue;
    work.slots[i].undoStack = (work.slots[i].undoStack || []).slice(-50);
    work.slots[i].redoStack = (work.slots[i].redoStack || []).slice(-50);
  }
  try {
    const bytes = attemptWrite(work);
    return { saved: true, compactedTier: 1, doc: work, bytes, error: null };
  } catch (err) {
    if (!isQuotaExceededError(err)) return { saved: false, compactedTier: 1, doc: work, bytes: 0, error: err };
  }

  // Tier 2: trim inactive slots' undoStack/redoStack 50 -> 0
  for (let i = 0; i < 3; i++) {
    if (i === activeIdx || !work.slots[i]) continue;
    work.slots[i].undoStack = [];
    work.slots[i].redoStack = [];
  }
  try {
    const bytes = attemptWrite(work);
    return { saved: true, compactedTier: 2, doc: work, bytes, error: null };
  } catch (err) {
    if (!isQuotaExceededError(err)) return { saved: false, compactedTier: 2, doc: work, bytes: 0, error: err };
  }

  // Tier 3: prune attemptFlags > 30d (outside active slots) and dailyCompleted logs > 400d
  pruneOldEntries(work, nowMs);
  try {
    const bytes = attemptWrite(work);
    return { saved: true, compactedTier: 3, doc: work, bytes, error: null };
  } catch (err) {
    if (!isQuotaExceededError(err)) return { saved: false, compactedTier: 3, doc: work, bytes: 0, error: err };
  }

  // Tier 4: trim active slot undoStack/redoStack 200 -> 50 -> 0 (NEVER drops active grid, lastCleanBoardSnapshot, streaks, or clippings)
  if (work.slots[activeIdx]) {
    work.slots[activeIdx].undoStack = (work.slots[activeIdx].undoStack || []).slice(-50);
    work.slots[activeIdx].redoStack = (work.slots[activeIdx].redoStack || []).slice(-50);
    try {
      const bytes = attemptWrite(work);
      return { saved: true, compactedTier: 4, doc: work, bytes, error: null };
    } catch (err) {
      if (!isQuotaExceededError(err)) return { saved: false, compactedTier: 4, doc: work, bytes: 0, error: err };
    }
    work.slots[activeIdx].undoStack = [];
    work.slots[activeIdx].redoStack = [];
    try {
      const bytes = attemptWrite(work);
      return { saved: true, compactedTier: 5, doc: work, bytes, error: null };
    } catch (err) {
      return { saved: false, compactedTier: 5, doc: work, bytes: 0, error: err };
    }
  }

  return { saved: false, compactedTier: 3, doc: work, bytes: 0, error: new Error('QuotaExceededError') };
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
    storageAvailable: storageProbe.available,
    saveReadOnly: !storageProbe.available,
    readOnlyReason: storageProbe.available ? null : 'storage_unavailable',
    foreignSchemaVersion: null,
    repaired: false,
    bannerMessage: storageProbe.available ? null : STORAGE_UNAVAILABLE_BANNER,
    lastSyncedRevision: 0,
    tabConflict: null,
    lastCompactedTier: 0,
  };

  function enterForwardSchemaLock(foreignVersion) {
    status.saveReadOnly = true;
    status.readOnlyReason = 'forward_schema';
    status.foreignSchemaVersion = foreignVersion;
    status.bannerMessage = formatForwardSchemaBanner(foreignVersion);
    if (typeof options.onForwardSchema === 'function') {
      options.onForwardSchema(foreignVersion, status.bannerMessage);
    }
  }

  function load() {
    if (!storage) {
      return {
        doc: createEmptySave(tabId, nowFn()),
        status: { ...status },
      };
    }
    const rec = readDiskRecord(storage);
    if (rec.kind === 'access_error') {
      status.storageAvailable = false;
      status.saveReadOnly = true;
      status.readOnlyReason = 'storage_unavailable';
      status.bannerMessage = STORAGE_UNAVAILABLE_BANNER;
      return { doc: createEmptySave(tabId, nowFn()), status: { ...status } };
    }
    if (rec.kind === 'forward_schema') {
      enterForwardSchemaLock(rec.schemaVersion);
      return { doc: createEmptySave(tabId, nowFn()), status: { ...status } };
    }
    if (rec.kind === 'corrupt') {
      status.repaired = true;
      status.bannerMessage = CORRUPTED_SAVE_BANNER;
      status.lastSyncedRevision = 0;
      return { doc: createEmptySave(tabId, nowFn()), status: { ...status } };
    }
    if (rec.kind === 'empty') {
      status.lastSyncedRevision = 0;
      return { doc: createEmptySave(tabId, nowFn()), status: { ...status } };
    }
    const normalized = normalizeSave(rec.raw, tabId, nowFn());
    status.lastSyncedRevision = normalized.revision;
    return { doc: normalized, status: { ...status } };
  }

  function saveNow(doc, opts = {}) {
    const nowMs = nowFn();
    if (!storage || status.saveReadOnly) {
      return {
        saved: false,
        readOnly: true,
        reason: status.readOnlyReason || 'storage_unavailable',
        foreignSchemaVersion: status.foreignSchemaVersion,
        conflictDetected: false,
        compactedTier: 0,
        doc,
      };
    }

    // Pre-write disk read: enforces OD1 forward-schema lock AND detects concurrent tab writes (WF-6 Section 2.7).
    const diskRec = readDiskRecord(storage);
    if (diskRec.kind === 'access_error') {
      status.storageAvailable = false;
      status.saveReadOnly = true;
      status.readOnlyReason = 'storage_unavailable';
      status.bannerMessage = STORAGE_UNAVAILABLE_BANNER;
      return { saved: false, readOnly: true, reason: 'storage_unavailable', conflictDetected: false, compactedTier: 0, doc };
    }
    if (diskRec.kind === 'forward_schema') {
      enterForwardSchemaLock(diskRec.schemaVersion);
      return {
        saved: false,
        readOnly: true,
        reason: 'forward_schema',
        foreignSchemaVersion: diskRec.schemaVersion,
        conflictDetected: false,
        compactedTier: 0,
        doc,
      };
    }

    let toWrite = doc;
    let conflictDetected = false;
    if (diskRec.kind === 'ok') {
      const diskDoc = normalizeSave(diskRec.raw, diskRec.raw.tabId || 'remote', nowMs);
      if (diskDoc.revision > status.lastSyncedRevision && diskDoc.tabId !== tabId) {
        // Concurrent write from another tab: union-merge monotonic fields and surface non-blocking slip
        toWrite = unionMergeSaves(doc, diskDoc, opts.referenceDateKey || null);
        conflictDetected = true;
        if (slotsDiffer(doc.slots, diskDoc.slots)) {
          status.tabConflict = {
            detectedAt: nowMs,
            message: TAB_CONFLICT_MESSAGE,
            diskRevision: diskDoc.revision,
            diskTabId: diskDoc.tabId,
            diskDoc,
            actions: ['load_latest', 'keep_local'],
          };
          if (typeof options.onTabConflict === 'function') {
            options.onTabConflict(status.tabConflict, toWrite);
          }
        }
      }
    }

    const nextRev = Math.max(toWrite.revision || 0, status.lastSyncedRevision) + 1;
    toWrite.schemaVersion = APP_SCHEMA_VERSION;
    toWrite.revision = nextRev;
    toWrite.tabId = tabId;
    toWrite.updatedAt = nowMs;

    const writeRes = writeWithCompaction(storage, toWrite, nowMs);
    if (!writeRes.saved) {
      if (isSecurityError(writeRes.error)) {
        status.storageAvailable = false;
        status.saveReadOnly = true;
        status.readOnlyReason = 'storage_unavailable';
        status.bannerMessage = STORAGE_UNAVAILABLE_BANNER;
      }
      return {
        saved: false,
        readOnly: status.saveReadOnly,
        reason: isQuotaExceededError(writeRes.error) ? 'quota_exceeded' : 'write_error',
        conflictDetected,
        compactedTier: writeRes.compactedTier,
        doc: writeRes.doc,
        error: writeRes.error,
      };
    }

    status.lastSyncedRevision = nextRev;
    status.lastCompactedTier = writeRes.compactedTier;
    return {
      saved: true,
      readOnly: false,
      reason: 'ok',
      conflictDetected,
      compactedTier: writeRes.compactedTier,
      bytes: writeRes.bytes,
      doc: writeRes.doc,
      tabConflict: status.tabConflict,
    };
  }

  // Handle cross-tab window 'storage' event without clobbering active board work.
  function handleStorageEvent(event, currentDoc, referenceDateKey = null) {
    if (!event || (event.key !== null && event.key !== SAVE_KEY)) return null;
    if (!event.newValue) return null;
    let parsed;
    try {
      parsed = JSON.parse(event.newValue);
    } catch {
      return null;
    }
    if (!parsed || typeof parsed !== 'object') return null;
    const ver = Number(parsed.schemaVersion);
    if (Number.isFinite(ver) && ver > APP_SCHEMA_VERSION) {
      enterForwardSchemaLock(ver);
      return { kind: 'forward_schema', foreignSchemaVersion: ver, doc: currentDoc };
    }
    const diskDoc = normalizeSave(parsed, parsed.tabId || 'remote', nowFn());
    if (diskDoc.tabId === tabId) return null;
    const merged = unionMergeSaves(currentDoc, diskDoc, referenceDateKey);
    status.lastSyncedRevision = Math.max(status.lastSyncedRevision, diskDoc.revision);
    const hasBoardDiff = slotsDiffer(currentDoc.slots, diskDoc.slots);
    if (hasBoardDiff) {
      status.tabConflict = {
        detectedAt: nowFn(),
        message: TAB_CONFLICT_MESSAGE,
        diskRevision: diskDoc.revision,
        diskTabId: diskDoc.tabId,
        diskDoc,
        actions: ['load_latest', 'keep_local'],
      };
      if (typeof options.onTabConflict === 'function') {
        options.onTabConflict(status.tabConflict, merged);
      }
    }
    return {
      kind: hasBoardDiff ? 'tab_conflict' : 'monotonic_sync',
      doc: merged,
      tabConflict: status.tabConflict,
    };
  }

  function resolveTabConflict(choice, currentDoc, referenceDateKey = null) {
    const conflict = status.tabConflict;
    status.tabConflict = null;
    if (!conflict) return currentDoc;
    if (choice === 'load_latest') {
      const merged = unionMergeSaves(conflict.diskDoc, currentDoc, referenceDateKey);
      merged.slots = conflict.diskDoc.slots.map((s) => (s ? { ...s } : null));
      merged.activeSlotIndex = conflict.diskDoc.activeSlotIndex;
      status.lastSyncedRevision = Math.max(status.lastSyncedRevision, conflict.diskDoc.revision);
      saveNow(merged, { referenceDateKey });
      return merged;
    }
    // 'keep_local': keep local board work with already-merged monotonic ledgers/clippings/attemptFlags
    const kept = unionMergeSaves(currentDoc, conflict.diskDoc, referenceDateKey);
    saveNow(kept, { referenceDateKey });
    return kept;
  }

  function clearAllData() {
    if (status.saveReadOnly && status.readOnlyReason === 'forward_schema') {
      return {
        cleared: false,
        reason: 'forward_schema',
        foreignSchemaVersion: status.foreignSchemaVersion,
      };
    }
    if (storage) {
      // Pre-delete disk read: enforces OD1 forward-schema lock even if another tab upgraded after load().
      const diskRec = readDiskRecord(storage);
      if (diskRec.kind === 'access_error') {
        status.storageAvailable = false;
        status.saveReadOnly = true;
        status.readOnlyReason = 'storage_unavailable';
        status.bannerMessage = STORAGE_UNAVAILABLE_BANNER;
        return { cleared: false, reason: 'storage_unavailable' };
      }
      if (diskRec.kind === 'forward_schema') {
        enterForwardSchemaLock(diskRec.schemaVersion);
        return {
          cleared: false,
          reason: 'forward_schema',
          foreignSchemaVersion: diskRec.schemaVersion,
        };
      }
      try {
        storage.removeItem(SAVE_KEY);
      } catch {
        // Ignore storage errors in restricted environments
      }
    }
    status.lastSyncedRevision = 0;
    status.tabConflict = null;
    return { cleared: true, doc: createEmptySave(tabId, nowFn()) };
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
