import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DAILY_MODES,
  DAILY_TIERS,
  addDaysToDateKey,
  computeDailyStreak,
  dateKeyToUtcDay,
  diffDateKeysUtc,
  drawFromFreeShuffleBag,
  formatDatelineShort,
  getAlmanacIssueMeta,
  getDailySeedIndex,
  getFeaturedTierForDate,
  getLocalDateKey,
  isStaleDateKey,
  isValidDateKey,
  resolveDailyEdition,
  utcDayToDateKey,
} from '../src/core/daily.js';
import {
  APP_SCHEMA_VERSION,
  CORRUPTED_SAVE_BANNER,
  QUOTA_EXCEEDED_BANNER,
  SAVE_KEY,
  STORAGE_UNAVAILABLE_BANNER,
  TAB_CONFLICT_MESSAGE,
  createEmptySave,
  createSaveManager,
  decodeCleanSnapshot,
  encodeCleanSnapshot,
  getSafeStorage,
  normalizeSave,
  pruneOldEntries,
  unionMergeSaves, writeWithCompaction,
} from '../src/core/save.js';
import { rigContext } from '../src/core/rig-context.js';
import {
  SLOT_CLASSIC_DAILY,
  SLOT_FREE_OR_INTRO,
  SLOT_VEIN_DAILY,
  computeDigitPadState,
  computeDominoFlowActive,
  computeVeinProgress,
  createGameState,
  isHouseVisiblyComplete,
  pickNextClippingId,
} from '../src/core/state.js';
import { CELL_BOX, HOUSES, M_ALPHA_CELLS_SORTED, M_ALPHA_CENTER_CELL, PEERS_CLASSIC, VEIN_HOUSE_INDEX } from '../src/core/houses.js';
import { DIGIT_BIT, LOWEST_DIGIT, derivedValidMask, detectObservableContradictions, findNextStep } from '../src/core/human-solver.js';
import { solveMvr } from '../src/core/transforms.js';
import { INTRO_ALPHA_SEED_ID } from '../src/data/seeds-packed.js';
import { buildOfflineShareCard } from '../src/ui/broadsheet-ui.js';

function recoveryFixture() {
  const storage = createMemoryStorage(), dateKey = '2026-12-12';
  const open = () => createGameState({ storage, dateKey, nowFn: () => Date.UTC(2026, 11, 12, 12) });
  const game = open();
  game.openDaily({ mode: 'vein', tier: 'easy' });
  finishByPlacement(game);
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const { grid } = game.getState(), cell = grid.indexOf(0);
  assert.equal(grid[4], 1);
  game.placeDigit(cell, solveMvr(grid, 'classic')[cell]);
  const doc = JSON.parse(storage.getItem(SAVE_KEY));
  const reload = () => {
    const bytes = JSON.stringify(doc);
    storage.setItem(SAVE_KEY, bytes);
    const loaded = open();
    assert.equal(storage.getItem(SAVE_KEY), bytes, 'read only on boot');
    return loaded;
  };
  return { doc, slot: doc.slots[0], reload, cell, storage };
}

for (const [damage, corrupt] of Object.entries({
  omitted: s => delete s.grid,
  blank: s => delete s.grid[4],
  overwritten: s => s.grid[4] = 7,
  undo: s => s.undoStack.push(null),
  redo: s => s.redoStack.push({ k: 'd', c: 4, p: 1, n: 7 }),
  hint: s => s.undoStack.push({ k: 'h', g: [{ cell: 4, prev: 7, next: 1 }], n: [], e: [] }),
  clear: s => s.redoStack.push({ k: 'c', g: [], s: [null], e: [] }),
  notes: s => s.undoStack.push({ k: 'n', c: 0, p: 512, n: 1 }),
  erase: s => s.undoStack.push({ k: 'e', c: 0, p: 7, ps: 2 }),
  bake: s => s.undoStack.push({ k: 'b', ch: [null] }),
  rewind: s => s.undoStack.push({ k: 'w', n: s.lastCleanBoardSnapshot, p: {} }),
  snapshot: s => s.lastCleanBoardSnapshot.g = '0'.repeat(81),
  mask: s => s.lastCleanBoardSnapshot.e = [[81, 2]],
  negativeTimer: s => s.elapsedMs = -10,
  overflowHints: s => s.hintsUsed = 4294967296,
  falseWin: s => s.solved = true,
  wrongDigit: s => s.grid[0] = { toString: 5 },
})) test('damaged slot: ' + damage, () => {
  const { doc, slot, reload, cell, storage } = recoveryFixture();
  corrupt(slot);
  const game = reload(), state = game.getState();
  assert.equal(state.saveStatus.bannerMessage, CORRUPTED_SAVE_BANNER);
  assert.equal(state.cleanInkEligible, false);
  assert.equal(state.solved, false);
  assert.equal(state.ledgers.classic.solvedTiers.easy, false);
  assert.deepEqual(state.unlockedClippings, doc.clippings.unlocked);
  if (!['omitted', 'wrongDigit'].includes(damage)) assert.equal(state.grid[cell], slot.grid[cell]);
  for (const op of ['undo', 'redo', 'rewindToLastClean']) {
    game[op]();
    assert.equal(game.getState().grid[4], 1);
    assert.equal(game.getState().solved, false);
  }
  game.persistNow();
  const repaired = JSON.parse(storage.getItem(SAVE_KEY));
  assert.deepEqual(repaired.slots[1], doc.slots[1]);
  assert.deepEqual(repaired.ledgers.vein, doc.ledgers.vein);
  const result = finishByPlacement(game);
  assert.equal(result.cleanInk, false);
  assert.equal(game.getState().ledgers.classic.bestTimesMs.easy, null);
});

test('damaged slot: mismatched edition, bank, slot and transform never mount', () => {
  for (const patch of [{ seedIdx: 999 }, { transformSeed: 14 }, { mode: 'vein' }, { tier: 'foreign' },
    { dateKey: '2026-12-11' }, { isIntroSeed: true }, { puzzleInstanceId: 'bogus' }]) {
    const { slot, reload, doc } = recoveryFixture();
    Object.assign(slot, patch);
    const state = reload().getState();
    assert.equal(state.puzzleInstanceId, null);
    assert.ok(state.saveStatus.repaired);
    assert.equal(state.slots[1].puzzleInstanceId, doc.slots[1].puzzleInstanceId);
  }
});

test('damaged slot: remote conflict, newer schema and healthy raw snapshots', () => {
  const { doc, slot, reload, storage } = recoveryFixture();
  slot.lastCleanBoardSnapshot = JSON.parse(JSON.stringify(decodeCleanSnapshot(slot.lastCleanBoardSnapshot),
    (_, v) => ArrayBuffer.isView(v) ? Array.from(v) : v));
  const game = reload();
  assert.equal(game.getState().saveStatus.repaired, false);
  assert.equal(game.rewindToLastClean().ok, true);
  assert.equal(game.undo().ok, true);
  const fresh = createGameState({ storage });
  assert.equal(fresh.getState().saveStatus.repaired, false);
  assert.equal(fresh.redo().ok, true);
  doc.revision += 20;
  slot.undoStack.push(null);
  storage.setItem(SAVE_KEY, JSON.stringify(doc));
  fresh.handleStorageEvent({ key: SAVE_KEY, newValue: storage.getItem(SAVE_KEY) });
  assert.equal(fresh.resolveTabConflict('load_latest').ok, true);
  assert.ok(fresh.getState().saveStatus.repaired);
  fresh.undo();
  doc.schemaVersion++;
  const forward = reload();
  assert.equal(forward.persistNow().saved, false);
  assert.equal(forward.clearAllData().cleared, false);
  assert.equal(storage.getItem(SAVE_KEY), JSON.stringify(doc));
});

test('healthy imports: all Daily and Free banks and both rule switches', () => {
  for (const mode of DAILY_MODES) for (const tier of DAILY_TIERS) {
    const storage = createMemoryStorage(), config = { storage, dateKey: '2026-12-12' };
    const game = createGameState(config);
    game.setPrefs({ pureNewsprint: true, relaxedDefault: true });
    game.openDaily({ mode, tier });
    game.openFreeIssue({ mode, tier });
    const doc = JSON.parse(storage.getItem(SAVE_KEY));
    const imported = createGameState(config).saveManager.load();
    assert.equal(imported.status.repaired, false);
    assert.deepEqual(imported.doc.slots, doc.slots);
  }
});

const compactDate = '2026-12-12', compactNow = Date.UTC(2026, 11, 12, 12);
function writeTier(doc, tier, now = compactNow) {
  const storage = createMemoryStorage();
  let calls = 0;
  const result = writeWithCompaction({ setItem(key, bytes) {
    if (calls++ < tier) throw Object.assign(new Error(), { name: 'QuotaExceededError' });
    storage.setItem(key, bytes);
  } }, doc, now);
  assert.equal(result.saved, true);
  assert.equal(result.compactedTier, tier);
  return storage;
}

function finishByPlacement(game) {
  const { grid, mode } = game.getState();
  const answer = solveMvr(grid, mode);
  for (let cell = 0; cell < grid.length; cell++) if (!grid[cell]) {
    assert.equal(game.placeDigit(cell, answer[cell]).ok, true);
  }
  assert.equal(game.getState().solved, true);
  return game.getState().lastCompletion;
}

for (const mode of ['classic', 'vein']) test('W6-P-N02: compact and normal streak continuity in ' + mode, () => {
  const doc = createEmptySave('control', compactNow), other = mode === 'classic' ? 'vein' : 'classic';
  for (const [variant, n] of [[mode, 406], [other, 3]]) {
    const ledger = doc.ledgers[variant];
    ledger.bestStreak = ledger.currentStreak = ledger.cleanInkSolves = ledger.totalSolves = n;
    if (variant === 'vein') ledger.veinSolves = n;
    ledger.lastCompletedDateKey = compactDate;
    for (let i = 0; i < n; ++i) {
      const date = addDaysToDateKey(compactDate, -i), easy = { completedAt: compactNow - i * 86400000 };
      ledger.dailyCompleted[date] = { easy };
      ledger.dailyFirstFinishLock[date + '|easy'] = easy;
    }
  }
  const check = (ledgers, n, gap = false) => {
    const l = ledgers[mode];
    assert.deepEqual([l.currentStreak, l.bestStreak, l.totalSolves, l.cleanInkSolves], [gap ? 0 : n, n, n, n]);
    assert.equal(ledgers[other].totalSolves, 3);
    assert.equal(ledgers[other].bestStreak, 3);
    assert.equal(ledgers[other].currentStreak, gap ? 0 : 3);
    assert.deepEqual(l.dailyFirstFinishLock[compactDate + '|easy'], doc.ledgers[mode].dailyCompleted[compactDate].easy);
  };
  for (const tier of [0, 3]) {
    const storage = writeTier(doc, tier);
    const read = () => JSON.parse(storage.getItem(SAVE_KEY));
    const reload = dateKey => createGameState({ storage, dateKey, nowFn: () => compactNow });
    const disk = read(), ledger = disk.ledgers[mode];
    check(disk.ledgers, 406);
    for (const entries of [ledger.dailyCompleted, ledger.dailyFirstFinishLock]) assert.equal(Object.keys(entries).length, tier ? 401 : 406);
    const game = reload(compactDate);
    check(game.getState().ledgers, 406);
    for (const [left, right] of [[disk, doc], [doc, disk], [disk, disk]]) check(unionMergeSaves(left, right, compactDate).ledgers, 406);
    const next = addDaysToDateKey(compactDate, 1);
    game.setDateKey(next);
    game.openDaily({ mode, tier: 'easy' });
    assert.equal(finishByPlacement(game).practiceReplay, false);
    check(read().ledgers, 407);
    check(reload(next).getState().ledgers, 407);
    const again = JSON.parse(writeTier(read(), 3, compactNow + 86400000).getItem(SAVE_KEY));
    for (const [a, b] of [[again, disk], [disk, again]]) check(unionMergeSaves(a, b, next).ledgers, 407);
    check(reload(addDaysToDateKey(next, 3)).getState().ledgers, 407, true);
    console.log({ mode, tier, retained: Object.keys(ledger.dailyCompleted).length, next: again.ledgers[mode].currentStreak });
  }
});

for (const tier of [0, 3]) test('W6-P-N02: parked Primer after 31 days at tier ' + tier, () => {
  for (const finished of [true, false]) {
    const storage = createMemoryStorage();
    const game = createGameState({ storage, nowFn: () => compactNow, dateKey: compactDate });
    game.openIntroAlpha();
    if (finished) assert.equal(finishByPlacement(game).practiceReplay, false);
    game.openFreeIssue({ confirmed: true });
    const doc = JSON.parse(storage.getItem(SAVE_KEY));
    // Force the flag to be the only identity, as when all articles have already been awarded.
    doc.clippings.claimedInstanceIds = [];
    const copy = writeTier(doc, tier, compactNow + 31 * 86400000);
    const replay = createGameState({ storage: copy, dateKey: addDaysToDateKey(compactDate, 31), nowFn: () => compactNow + 31 * 86400000 });
    replay.openIntroAlpha({ confirmed: true });
    const result = finishByPlacement(replay), state = replay.getState(), ledger = state.ledgers.vein;
    console.log({ tier, finished, badges: result.badges, articles: state.unlockedClippings, solves: ledger.totalSolves });
    assert.equal(result.practiceReplay, finished);
    assert.equal(result.badges.includes('Practice Replay'), finished);
    assert.equal(result.cleanInk && !result.practiceReplay && !state.isIntroSeed, false);
    assert.deepEqual([ledger.totalSolves, ledger.veinSolves, ledger.cleanInkSolves, ledger.bestTimesMs.easy], [1, 1, 1, null]);
    if (finished) {
      assert.equal(result.newlyUnlockedClippingId, null);
      assert.deepEqual(state.unlockedClippings, doc.clippings.unlocked);
    }
  }
});

function createMemoryStorage(opts = {}) {
  const map = new Map();
  let maxBytes = opts.maxBytes ?? Infinity;
  let throwSecurityOnGet = Boolean(opts.throwSecurityOnGet);
  let throwSecurityOnSet = Boolean(opts.throwSecurityOnSet);
  const store = {
    _map: map,
    setMaxBytes(limit) { maxBytes = limit; },
    getItem(k) {
      if (throwSecurityOnGet) {
        const err = new Error('The operation is insecure.');
        err.name = 'SecurityError';
        throw err;
      }
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      if (throwSecurityOnSet) {
        const err = new Error('The operation is insecure.');
        err.name = 'SecurityError';
        throw err;
      }
      const str = String(v);
      if (str.length > maxBytes) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        err.code = 22;
        throw err;
      }
      map.set(k, str);
    },
    removeItem(k) { map.delete(k); },
  };
  return store;
}

function makeFakeSlot(overrides = {}) {
  return {
    puzzleInstanceId: 'daily:classic:2026-12-04:easy',
    seedIdx: 3,
    transformSeed: 123456,
    mode: 'classic',
    tier: 'easy',
    dateKey: '2026-12-04',
    isIntroSeed: false,
    grid: new Array(81).fill(0),
    manualNotes: new Array(81).fill(0),
    hintEliminatedMask: new Array(81).fill(0),
    smudges: new Array(81).fill(0),
    undoStack: [],
    redoStack: [],
    lastCleanBoardSnapshot: encodeCleanSnapshot({
      grid: new Array(81).fill(0),
      manualNotes: new Array(81).fill(0),
      hintEliminatedMask: new Array(81).fill(0),
      smudges: new Array(81).fill(0),
      moveCount: 0,
    }),
    elapsedMs: 12000,
    firstMoveArmed: true,
    cleanInkEligible: true,
    pureNewsprintEligible: false,
    relaxedTouched: false,
    restarted: false,
    hintsUsed: 0,
    nudgesUsed: 0,
    proofreadCount: 0,
    boxEvents: new Array(9).fill(0),
    solved: false,
    moveCount: 1,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

// ============================================================================
// W6-S6-01: Daily Determinism, DST-Safe UTC Streaks & Canonical hsg-sudoku:save:v1
// ============================================================================

test('W6-S6-01: Mon-Sun Featured Daily schedule, inclusive 4-tier access & R11 stale dates', () => {
  // 2026-11-30 is Monday .. 2026-12-06 is Sunday
  const expectedWeek = [
    ['2026-11-30', 'easy'],   // Mon
    ['2026-12-01', 'medium'], // Tue
    ['2026-12-02', 'medium'], // Wed
    ['2026-12-03', 'hard'],   // Thu
    ['2026-12-04', 'hard'],   // Fri
    ['2026-12-05', 'hard'],   // Sat
    ['2026-12-06', 'expert'], // Sun
  ];
  for (const [dk, expectedTier] of expectedWeek) {
    assert.equal(getFeaturedTierForDate(dk), expectedTier, `${dk} featured tier`);
    for (const mode of DAILY_MODES) {
      const feat = resolveDailyEdition(dk, mode);
      assert.equal(feat.tier, expectedTier);
      assert.equal(feat.isFeatured, true);
      // All 4 tiers remain deterministically accessible per mode on every date (OQ-WF1-02)
      for (const tier of DAILY_TIERS) {
        const ed = resolveDailyEdition(dk, mode, tier);
        assert.equal(ed.mode, mode);
        assert.equal(ed.tier, tier);
        assert.equal(ed.dateKey, dk);
        assert.equal(ed.isFeatured, tier === expectedTier);
        assert.equal(ed.puzzleInstanceId, `daily:${mode}:${dk}:${tier}`);
      }
    }
  }

  assert.equal(isValidDateKey('2028-02-29'), true, 'leap day valid');
  assert.equal(isValidDateKey('2026-02-29'), false, 'non-leap Feb 29 invalid');
  assert.equal(isStaleDateKey('2026-12-04', '2026-12-05'), true);
  assert.equal(isStaleDateKey('2026-12-05', '2026-12-05'), false);
  assert.equal(formatDatelineShort('2026-12-04', 'medium', false), 'Dec 4 · Med');
  assert.equal(formatDatelineShort('2026-12-04', 'medium', true), 'Dec 4·M');
  assert.equal(formatDatelineShort(null, 'hard', false), 'Free · Hard');
  assert.equal(formatDatelineShort(null, 'hard', true), 'Free·H');
  assert.match(getLocalDateKey(new Date(2026, 11, 4, 15, 30)), /^2026-12-04$/);
});

test('W6-S6-01: DST-safe UTC streaks (spring-forward, fall-back, leap-day, year-rollover)', () => {
  // US DST spring-forward 2026-03-08 & fall-back 2026-11-01
  assert.equal(diffDateKeysUtc('2026-03-07', '2026-03-08'), 1);
  assert.equal(diffDateKeysUtc('2026-03-08', '2026-03-09'), 1);
  assert.equal(diffDateKeysUtc('2026-10-31', '2026-11-01'), 1);
  assert.equal(diffDateKeysUtc('2026-11-01', '2026-11-02'), 1);
  // Leap day 2028-02-29
  assert.equal(diffDateKeysUtc('2028-02-28', '2028-02-29'), 1);
  assert.equal(diffDateKeysUtc('2028-02-29', '2028-03-01'), 1);
  // Year rollover 2026-12-31 -> 2027-01-01
  assert.equal(diffDateKeysUtc('2026-12-31', '2027-01-01'), 1);
  assert.equal(utcDayToDateKey(dateKeyToUtcDay('2028-02-29')), '2028-02-29');

  // Verify streak continuity across spring-forward, fall-back, leap-day, and year-rollover
  const springStreak = computeDailyStreak(['2026-03-07', '2026-03-08', '2026-03-09'], '2026-03-09');
  assert.deepEqual(springStreak, { currentStreak: 3, bestStreak: 3, lastCompletedDateKey: '2026-03-09' });

  const fallStreak = computeDailyStreak(['2026-10-31', '2026-11-01', '2026-11-02'], '2026-11-02');
  assert.deepEqual(fallStreak, { currentStreak: 3, bestStreak: 3, lastCompletedDateKey: '2026-11-02' });

  const leapStreak = computeDailyStreak(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-02');
  assert.deepEqual(leapStreak, { currentStreak: 3, bestStreak: 3, lastCompletedDateKey: '2028-03-01' });

  const yearStreak = computeDailyStreak(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'], '2027-01-02');
  assert.deepEqual(yearStreak, { currentStreak: 4, bestStreak: 4, lastCompletedDateKey: '2027-01-02' });

  // Gap of 2 days breaks currentStreak while preserving bestStreak
  const broken = computeDailyStreak(['2026-12-01', '2026-12-02', '2026-12-03'], '2026-12-05');
  assert.equal(broken.currentStreak, 0);
  assert.equal(broken.bestStreak, 3);
});

test('W6-S6-01: 64-seed non-repeating Feistel/LCG Daily cycle & Free shuffle bag', () => {
  // Check both Jan 1 start AND arbitrary mid-epoch start (crossing year & leap-day boundaries)
  for (const startDate of ['2026-01-01', '2026-11-20', '2028-02-01']) {
    for (const mode of DAILY_MODES) {
      for (const tier of DAILY_TIERS) {
        const seen = new Set();
        const transforms = new Set();
        for (let d = 0; d < 64; d++) {
          const dk = addDaysToDateKey(startDate, d);
          const ed = resolveDailyEdition(dk, mode, tier, 64);
          assert.ok(ed.seedIdx >= 0 && ed.seedIdx < 64);
          assert.equal(seen.has(ed.seedIdx), false, `Repeat seed ${ed.seedIdx} on ${dk} (${mode}/${tier})`);
          seen.add(ed.seedIdx);
          transforms.add(ed.transformSeed);
        }
        assert.equal(seen.size, 64, `All 64 seeds visited once for ${mode}/${tier} from ${startDate}`);
        assert.equal(transforms.size, 64);
        // Day 64 cycles cleanly with a DIFFERENT transformSeed so board looks completely fresh
        const d0 = resolveDailyEdition(startDate, mode, tier, 64);
        const d64 = resolveDailyEdition(addDaysToDateKey(startDate, 64), mode, tier, 64);
        assert.equal(d0.seedIdx, d64.seedIdx);
        assert.notEqual(d0.transformSeed, d64.transformSeed);
      }
    }
  }

  // Non-power-of-2 cycle-walking check (e.g., 48 seeds) remains strictly bijective
  const seen48 = new Set();
  for (let d = 0; d < 48; d++) {
    seen48.add(getDailySeedIndex(addDaysToDateKey('2026-06-01', d), 'vein', 'expert', 48));
  }
  assert.equal(seen48.size, 48);

  // Free Issue shuffle bag visits all 64 seeds without repeating before refilling
  const bags = {};
  const drawn = new Set();
  for (let i = 0; i < 64; i++) {
    const idx = drawFromFreeShuffleBag(bags, 'classic', 'medium', 64, i + 1);
    assert.equal(drawn.has(idx), false);
    drawn.add(idx);
  }
  assert.equal(drawn.size, 64);
  assert.equal(bags.classic_medium.length, 0);
  const nextRefill = drawFromFreeShuffleBag(bags, 'classic', 'medium', 64, 65);
  assert.ok(nextRefill >= 0 && nextRefill < 64);
  assert.equal(bags.classic_medium.length, 63);
});

test('W6-S6-01: getSafeStorage() SecurityError stateless fallback & corrupted-save repair', () => {
  const blockedStore = createMemoryStorage({ throwSecurityOnGet: true });
  const probe = getSafeStorage(blockedStore);
  assert.equal(probe.available, false);
  assert.equal(probe.reason, 'security_error');

  const mgrBlocked = createSaveManager({ storage: blockedStore });
  const loaded = mgrBlocked.load();
  assert.equal(loaded.status.saveReadOnly, true);
  assert.equal(loaded.status.storageAvailable, false);
  assert.match(loaded.status.bannerMessage, /storage|save|private|progress/i);
  assert.equal(STORAGE_UNAVAILABLE_BANNER, loaded.status.bannerMessage);
  const saveRes = mgrBlocked.saveNow(loaded.doc);
  assert.equal(saveRes.saved, false);
  assert.equal(saveRes.readOnly, true);

  // Corrupted JSON recovers cleanly
  const corruptStore = createMemoryStorage();
  corruptStore.setItem(SAVE_KEY, '{not valid json!!!');
  const mgrCorrupt = createSaveManager({ storage: corruptStore });
  const repaired = mgrCorrupt.load();
  assert.equal(repaired.status.repaired, true);
  assert.equal(repaired.status.saveReadOnly, false);
  assert.equal(repaired.status.bannerMessage, CORRUPTED_SAVE_BANNER);
  assert.equal(repaired.doc.schemaVersion, APP_SCHEMA_VERSION);
  const res = mgrCorrupt.saveNow(repaired.doc);
  assert.equal(res.saved, true);
});

test('W6-S6-01: Owner Decision 1 forward schemaVersion > 1 read-only guard (on load AND pre-write)', () => {
  const futurePayload = JSON.stringify({
    schemaVersion: 2,
    revision: 99,
    futureFeature: { keepMe: true },
  });

  // Case A: Future schema already on disk at boot -> read-only, never overwritten
  const storeA = createMemoryStorage();
  storeA.setItem(SAVE_KEY, futurePayload);
  const mgrA = createSaveManager({ storage: storeA });
  const bootA = mgrA.load();
  assert.equal(bootA.status.saveReadOnly, true);
  assert.equal(bootA.status.readOnlyReason, 'forward_schema');
  assert.equal(bootA.status.foreignSchemaVersion, 2);
  assert.match(bootA.status.bannerMessage, /schema v2/i);

  const writeA = mgrA.saveNow(bootA.doc);
  assert.equal(writeA.saved, false);
  assert.equal(writeA.readOnly, true);
  assert.equal(writeA.reason, 'forward_schema');
  assert.equal(storeA.getItem(SAVE_KEY), futurePayload, 'OD1: disk payload must remain untouched byte-for-byte');
  assert.equal(mgrA.clearAllData().cleared, false, 'OD1: clearAllData must never wipe a newer schema save');
  assert.equal(storeA.getItem(SAVE_KEY), futurePayload);

  // Case B: Upgraded to schemaVersion 2 mid-session by another tab -> pre-write guard aborts write!
  const storeB = createMemoryStorage();
  let forwardTriggered = 0;
  const mgrB = createSaveManager({
    storage: storeB,
    onForwardSchema: () => { forwardTriggered++; },
  });
  const bootB = mgrB.load();
  assert.equal(mgrB.saveNow(bootB.doc).saved, true);
  // Simulate newer build upgrading localStorage while this tab is still open
  storeB.setItem(SAVE_KEY, futurePayload);
  const blockedWrite = mgrB.saveNow(bootB.doc);
  assert.equal(blockedWrite.saved, false);
  assert.equal(blockedWrite.reason, 'forward_schema');
  assert.equal(forwardTriggered, 1);
  assert.equal(storeB.getItem(SAVE_KEY), futurePayload, 'OD1 pre-write guard must leave v2 save untouched');

  // Case C: Upgraded to schemaVersion 2 mid-session -> pre-delete clearAllData() MUST NOT wipe it!
  const storeC = createMemoryStorage();
  let forwardTriggeredC = 0;
  const mgrC = createSaveManager({
    storage: storeC,
    onForwardSchema: () => { forwardTriggeredC++; },
  });
  const bootC = mgrC.load();
  assert.equal(mgrC.saveNow(bootC.doc).saved, true);
  storeC.setItem(SAVE_KEY, futurePayload);
  const blockedClear = mgrC.clearAllData();
  assert.equal(blockedClear.cleared, false, 'OD1 pre-delete guard must abort clearAllData() on newer schema');
  assert.equal(blockedClear.reason, 'forward_schema');
  assert.equal(blockedClear.foreignSchemaVersion, 2);
  assert.equal(forwardTriggeredC, 1);
  assert.equal(mgrC.getStatus().saveReadOnly, true);
  assert.equal(mgrC.getStatus().readOnlyReason, 'forward_schema');
  assert.equal(mgrC.getStatus().foreignSchemaVersion, 2);
  assert.equal(storeC.getItem(SAVE_KEY), futurePayload, 'OD1 pre-delete guard must preserve v2 save byte-for-byte');
});

test('W6-S6-01: two-tab concurrency union-merge (ledgers, locks, clippings, attemptFlags) & conflict slip', () => {
  const sharedStorage = createMemoryStorage();
  let now = 1764860000000;
  const conflicts = [];

  const tabA = createSaveManager({
    storage: sharedStorage,
    tabId: 'tab-A',
    nowFn: () => now,
    onTabConflict: (c) => conflicts.push(c),
  });
  const tabB = createSaveManager({
    storage: sharedStorage,
    tabId: 'tab-B',
    nowFn: () => now,
  });

  const docA = tabA.load().doc;
  docA.slots[0] = makeFakeSlot({ moveCount: 2, grid: new Array(81).fill(0) });
  docA.slots[0].grid[0] = 4;
  tabA.saveNow(docA, { referenceDateKey: '2026-12-04' });

  // Tab B loads revision 1, completes Vein Daily + unlocks clipping #02 + sets attemptFlags + edits Slot 0
  const docB = tabB.load().doc;
  now += 5000;
  docB.ledgers.vein.dailyCompleted['2026-12-04'] = { hard: { completedAt: now, elapsedMs: 90000 } };
  docB.ledgers.vein.dailyFirstFinishLock['2026-12-04|hard'] = { completedAt: now, elapsedMs: 90000, cleanInk: true };
  docB.ledgers.vein.veinSolves = 1;
  docB.ledgers.vein.totalSolves = 1;
  docB.ledgers.vein.bestTimesMs.hard = 90000;
  docB.clippings.unlocked.push(2);
  docB.clippings.claimedInstanceIds.push('daily:vein:2026-12-04:hard');
  docB.attemptFlags['daily:classic:2026-12-04:easy'] = {
    everAssisted: true, everRestarted: false, clippingClaimed: false, updatedAt: now,
  };
  docB.slots[0] = makeFakeSlot({ moveCount: 9, grid: new Array(81).fill(0) });
  docB.slots[0].grid[1] = 7;
  tabB.saveNow(docB, { referenceDateKey: '2026-12-04' });

  // Meanwhile Tab A earned Classic Daily + clipping #01 + everRestarted=true on same instance, then writes
  now += 3000;
  docA.ledgers.classic.dailyCompleted['2026-12-04'] = { easy: { completedAt: now, elapsedMs: 45000 } };
  docA.ledgers.classic.dailyFirstFinishLock['2026-12-04|easy'] = { completedAt: now, elapsedMs: 45000, cleanInk: true };
  docA.ledgers.classic.totalSolves = 1;
  docA.clippings.unlocked.push(1);
  docA.clippings.claimedInstanceIds.push('daily:classic:2026-12-04:easy');
  docA.attemptFlags['daily:classic:2026-12-04:easy'] = {
    everAssisted: false, everRestarted: true, clippingClaimed: true, updatedAt: now,
  };
  docA.slots[0].moveCount = 3;
  docA.slots[0].grid[2] = 9;

  const beforeChoice = sharedStorage.getItem(SAVE_KEY);
  const resA = tabA.saveNow(docA, { referenceDateKey: '2026-12-04' });
  assert.equal(resA.saved, false, 'do not replace the other draft before a choice');
  assert.equal(resA.reason, 'tab_conflict');
  assert.equal(sharedStorage.getItem(SAVE_KEY), beforeChoice);
  assert.equal(resA.conflictDetected, true);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].message, TAB_CONFLICT_MESSAGE);

  // Verify monotonic union-merge preserved BOTH tabs' ledgers, clippings, and attemptFlags
  const m = resA.doc;
  assert.deepEqual(m.clippings.unlocked, [1, 2]);
  assert.ok(m.ledgers.classic.dailyFirstFinishLock['2026-12-04|easy']);
  assert.ok(m.ledgers.vein.dailyFirstFinishLock['2026-12-04|hard']);
  assert.equal(m.ledgers.vein.veinSolves, 1);
  assert.equal(m.ledgers.vein.bestTimesMs.hard, 90000);
  assert.equal(m.attemptFlags['daily:classic:2026-12-04:easy'].everAssisted, true);
  assert.equal(m.attemptFlags['daily:classic:2026-12-04:easy'].everRestarted, true);
  assert.equal(m.attemptFlags['daily:classic:2026-12-04:easy'].clippingClaimed, true);
  // Active board work in Tab A was NOT silently clobbered
  assert.equal(m.slots[0].grid[2], 9);

  // Choosing [Load Latest] pulls Tab B's slot board while keeping union-merged monotonic data
  const loadedLatest = tabA.resolveTabConflict('load_latest', m, '2026-12-04');
  assert.equal(loadedLatest.slots[0].grid[1], 7);
  assert.deepEqual(loadedLatest.clippings.unlocked, [1, 2]);
  const afterChoice = JSON.parse(sharedStorage.getItem(SAVE_KEY));
  assert.deepEqual(afterChoice.clippings.unlocked, [1, 2]);
  assert.equal(afterChoice.slots[0].grid[1], 7);
  assert.equal(afterChoice.slots[0].grid[2], 0);
  assert.ok(afterChoice.ledgers.classic.dailyFirstFinishLock['2026-12-04|easy']);
  assert.ok(afterChoice.ledgers.vein.dailyFirstFinishLock['2026-12-04|hard']);
  assert.equal(tabA.getStatus().tabConflict, null);

  // Verify storage event handling from another tab
  const rawAfter = sharedStorage.getItem(SAVE_KEY);
  const parsed = JSON.parse(rawAfter);
  parsed.tabId = 'tab-C';
  parsed.revision += 1;
  parsed.clippings.unlocked.push(3);
  parsed.slots[0].grid[3] = 6;
  const evRes = tabA.handleStorageEvent(
    { key: SAVE_KEY, newValue: JSON.stringify(parsed) },
    loadedLatest,
    '2026-12-04',
  );
  assert.equal(evRes.kind, 'tab_conflict');
  assert.deepEqual(evRes.doc.clippings.unlocked, [1, 2, 3]);
  assert.equal(evRes.doc.slots[0].grid[1], 7, 'storage event must not clobber active board');

  // Verify unionMergeSaves keeps earlier dailyFirstFinishLock record
  const earlyDoc = createEmptySave('t1', 1000);
  earlyDoc.ledgers.classic.dailyFirstFinishLock['2026-12-04|easy'] = { completedAt: 1000, elapsedMs: 50000 };
  const lateDoc = createEmptySave('t2', 2000);
  lateDoc.ledgers.classic.dailyFirstFinishLock['2026-12-04|easy'] = { completedAt: 2000, elapsedMs: 30000 };
  const mergedLock = unionMergeSaves(lateDoc, earlyDoc);
  assert.equal(mergedLock.ledgers.classic.dailyFirstFinishLock['2026-12-04|easy'].elapsedMs, 50000);
});

test('W6-S6-01: QuotaExceededError tiered compaction preserves active board, streaks & clippings', () => {
  const nowMs = Date.UTC(2026, 11, 4, 12, 0, 0);
  const store = createMemoryStorage();
  const mgr = createSaveManager({ storage: store, nowFn: () => nowMs });
  const doc = mgr.load().doc;

  const bigUndo = Array.from({ length: 200 }, (_, i) => ({
    k: 'd', c: i % 81, p: 0, n: (i % 9) + 1, pad: 'xxxxxxxxxxxxxxxxxxxx',
  }));
  doc.activeSlotIndex = 0;
  doc.slots[0] = makeFakeSlot({ undoStack: bigUndo.slice(0, 60) });
  doc.slots[0].grid[4] = 8;
  doc.slots[1] = makeFakeSlot({
    puzzleInstanceId: 'daily:vein:2026-12-04:hard',
    mode: 'vein',
    tier: 'hard',
    undoStack: bigUndo.slice(),
  });
  doc.ledgers.classic.bestStreak = 14;
  doc.ledgers.classic.currentStreak = 7;
  doc.ledgers.classic.bestTimesMs.easy = 42000;
  doc.clippings.unlocked = [1, 2, 3, 4];

  // Add 60 expired attemptFlags (> 30 days old) + 1 fresh attemptFlag
  const oldTs = nowMs - 45 * 86400000;
  for (let i = 0; i < 60; i++) {
    doc.attemptFlags[`free:classic:easy:old-${i}`] = {
      everAssisted: true, everRestarted: false, clippingClaimed: true, updatedAt: oldTs,
    };
  }
  doc.attemptFlags['daily:classic:2026-12-04:easy'] = {
    everAssisted: false, everRestarted: true, clippingClaimed: false, updatedAt: nowMs - 1000,
  };
  // Add >400d dailyCompleted entry
  doc.ledgers.classic.dailyCompleted['2024-01-01'] = { easy: { completedAt: 1, elapsedMs: 99000 } };
  doc.ledgers.classic.dailyCompleted['2026-12-04'] = { easy: { completedAt: nowMs, elapsedMs: 42000 } };

  const fullSize = JSON.stringify(doc).length;
  // Set quota tight enough to force Tier 3 compaction (inactive undo -> 0 AND >30d attemptFlags pruned)
  // while comfortably fitting active slot + streaks + clippings!
  const tier2Probe = JSON.parse(JSON.stringify(doc));
  tier2Probe.slots[1].undoStack = [];
  const tier2Size = JSON.stringify(tier2Probe).length;
  store.setMaxBytes(tier2Size - 500);
  assert.ok(fullSize > tier2Size - 500);

  const res = mgr.saveNow(doc);
  assert.equal(res.saved, true, 'Tiered compaction must recover from QuotaExceededError');
  assert.ok(res.compactedTier >= 3, `Expected compactedTier >= 3, got ${res.compactedTier}`);
  assert.equal(res.doc.slots[1].undoStack.length, 200, 'Live history survives');
  const disk = JSON.parse(store.getItem(SAVE_KEY));
  assert.equal(disk.slots[1].undoStack.length, 0, 'Inactive slot undoStack compacted');
  assert.equal(disk.attemptFlags['free:classic:easy:old-0'], undefined, '>30d attemptFlags pruned');
  assert.ok(disk.attemptFlags['daily:classic:2026-12-04:easy'], 'Active slot attemptFlag preserved');
  assert.equal(disk.ledgers.classic.dailyCompleted['2024-01-01'], undefined, '>400d daily log pruned');
  assert.ok(disk.ledgers.classic.dailyCompleted['2026-12-04'], 'Recent daily log preserved');
  // Core player progress NEVER dropped
  assert.equal(disk.slots[0].grid[4], 8);
  assert.equal(disk.ledgers.classic.bestStreak, 14);
  assert.equal(disk.ledgers.classic.bestTimesMs.easy, 42000);
  assert.deepEqual(disk.clippings.unlocked, [1, 2, 3, 4]);

  // Verify compact lastCleanBoardSnapshot serialization (~200-260 B)
  const snap = encodeCleanSnapshot({
    grid: doc.slots[0].grid,
    manualNotes: new Array(81).fill(0),
    hintEliminatedMask: new Array(81).fill(0),
    smudges: new Array(81).fill(0),
    moveCount: 12,
  });
  assert.ok(JSON.stringify(snap).length <= 260, `Compact snapshot should be <= 260 B (got ${JSON.stringify(snap).length})`);
  const decoded = decodeCleanSnapshot(snap);
  assert.equal(decoded.grid[4], 8);
  assert.equal(decoded.moveCount, 12);
});

test('W6-S6-01: lifecycle listeners flush & pause on visibilitychange(hidden), blur, and pagehide', () => {
  const store = createMemoryStorage();
  const mgr = createSaveManager({ storage: store });
  const winListeners = new Map();
  const docListeners = new Map();
  const fakeWin = {
    addEventListener(ev, fn) { winListeners.set(ev, fn); },
    removeEventListener(ev) { winListeners.delete(ev); },
  };
  const fakeDoc = {
    visibilityState: 'visible',
    addEventListener(ev, fn) { docListeners.set(ev, fn); },
    removeEventListener(ev) { docListeners.delete(ev); },
  };
  const events = [];
  const detach = mgr.attachLifecycle(fakeWin, fakeDoc, {
    onFlushAndPause: (reason) => events.push(reason),
    onStorageEvent: () => events.push('storage'),
  });

  docListeners.get('visibilitychange')();
  assert.deepEqual(events, [], 'visible state must not pause/flush');
  fakeDoc.visibilityState = 'hidden';
  docListeners.get('visibilitychange')();
  winListeners.get('blur')();
  winListeners.get('pagehide')();
  winListeners.get('storage')({ key: SAVE_KEY, newValue: null });
  assert.deepEqual(events, ['visibilitychange', 'blur', 'pagehide', 'storage']);

  detach();
  assert.equal(winListeners.size, 0);
  assert.equal(docListeners.size, 0);
});

// ============================================================================
// W6-P-N02: 3 Checkpoint Slots, Cross-Tier Overwrite Confirm & Anti-Laundering
// ============================================================================

function findFirstEmptyCell(state) {
  return state.givens.findIndex((v) => v === 0);
}

test('W6-P-N02: 3 checkpoint slots, lossless cross-slot switches & Slot-3 Intro #513 isolation', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 4, 15, 0, 0);
  const game = createGameState({ storage, dateKey: '2026-12-04', nowFn: () => now });

  // Open Classic Daily in Slot 0 and make a placement
  const r0 = game.openDaily({ mode: 'classic', tier: 'hard' });
  assert.equal(r0.ok, true);
  assert.equal(r0.slotIndex, SLOT_CLASSIC_DAILY);
  const c0 = findFirstEmptyCell(game.getState());
  game.placeDigit(c0, 5);
  now += 4000;

  // Cross-slot switch to Thermal Vein Daily (Slot 1) is zero-confirmation & lossless
  const r1 = game.openDaily({ mode: 'vein', tier: 'medium' });
  assert.equal(r1.ok, true);
  assert.equal(r1.slotIndex, SLOT_VEIN_DAILY);
  assert.equal(game.getState().pendingConfirmation, null);
  const c1 = findFirstEmptyCell(game.getState());
  game.placeDigit(c1, 3);
  now += 3000;

  // Opening Rung-4 Intro Seed #513 mounts strictly in Slot 2 (leaving Slot 1 Vein Daily untouched!)
  const r2 = game.openIntroAlpha();
  assert.equal(r2.ok, true);
  assert.equal(r2.slotIndex, SLOT_FREE_OR_INTRO);
  assert.equal(game.getState().puzzleInstanceId, INTRO_ALPHA_SEED_ID);
  assert.equal(game.getState().isIntroSeed, true);
  assert.equal(game.getState().selectedCell, M_ALPHA_CENTER_CELL);
  assert.equal(game.getState().slots[SLOT_VEIN_DAILY].puzzleInstanceId, 'daily:vein:2026-12-04:medium');

  // Switch back to Slot 0 and Slot 1 losslessly — placements & wall-clock elapsedMs preserved
  game.switchToSlot(SLOT_CLASSIC_DAILY);
  assert.equal(game.getState().grid[c0], 5);
  assert.equal(game.getState().elapsedMs, 4000);
  game.switchToSlot(SLOT_VEIN_DAILY);
  assert.equal(game.getState().grid[c1], 3);
  assert.equal(game.getState().elapsedMs, 3000);
});

test('W6-P-N02: same-day cross-tier & stale-date unfinished Daily overwrite requires confirmation', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 4, 15, 0, 0);
  const game = createGameState({ storage, dateKey: '2026-12-04', nowFn: () => now });

  // Case A: Same-day unfinished draft with placements > 0 inside Slot 0
  game.openDaily({ mode: 'classic', tier: 'hard' });
  const c0 = findFirstEmptyCell(game.getState());
  game.placeDigit(c0, 7);

  const blocked = game.openDaily({ mode: 'classic', tier: 'easy' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.needsConfirmation, true);
  assert.equal(blocked.confirmation.kind, 'overwrite_slot');
  assert.match(blocked.confirmation.message, /Hard.*Easy/i);
  assert.equal(game.getState().tier, 'hard', 'Unconfirmed switch must not overwrite draft');
  assert.equal(game.getState().grid[c0], 7);

  // Cancelling keeps draft clean & does not mark abandoned
  game.cancelPendingAction();
  assert.equal(game.getState().pendingConfirmation, null);
  assert.equal(game.getState().attemptFlags['daily:classic:2026-12-04:hard'], undefined);

  // Case B: Notes-only draft (placements === 0, notesCount > 0) inside Slot 1 ALSO requires confirmation
  game.openDaily({ mode: 'vein', tier: 'hard' });
  const vState = game.getState();
  const cV = findFirstEmptyCell(vState);
  const legalDigitV = LOWEST_DIGIT[derivedValidMask(vState.grid, cV, 'vein')];
  assert.equal(game.toggleNote(cV, legalDigitV).ok, true);
  const blockedNotes = game.openDaily({ mode: 'vein', tier: 'easy' });
  assert.equal(blockedNotes.ok, false);
  assert.equal(blockedNotes.needsConfirmation, true);
  assert.equal(blockedNotes.confirmation.existing.notesCount, 1);

  // Case C: Cross-midnight stale-date prior-day Daily (R11, CD-WF5-12)
  game.cancelPendingAction();
  game.switchToSlot(SLOT_CLASSIC_DAILY);
  game.setDateKey('2026-12-05');
  const staleSummary = game.getState().slots[SLOT_CLASSIC_DAILY];
  assert.equal(staleSummary.isStaleDate, true);
  assert.match(staleSummary.label, /Dec 4/, 'Stale prior-day draft must show explicit calendar date');
  assert.doesNotMatch(staleSummary.label, /Today's/, 'Stale prior-day draft must never say Today');

  const staleBlocked = game.openDaily({ mode: 'classic', tier: 'hard', dateKey: '2026-12-05' });
  assert.equal(staleBlocked.ok, false);
  assert.equal(staleBlocked.needsConfirmation, true);
  assert.match(staleBlocked.confirmation.message, /Dec 5.*Dec 4/);

  // Confirming switches cleanly to Dec 5
  const confirmed = game.confirmPendingAction();
  assert.equal(confirmed.ok, true);
  assert.equal(game.getState().dateKey, '2026-12-05');
});

test('W6-P-N02: persisted attemptFlags block Restart & slot-bounce Clean Ink / Best Time laundering & dedup Clippings', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 4, 16, 0, 0);
  const game = createGameState({ storage, dateKey: '2026-12-04', nowFn: () => now });

  // Start Classic Hard, make a move, then Restart Issue
  game.openDaily({ mode: 'classic', tier: 'hard' });
  const c0 = findFirstEmptyCell(game.getState());
  game.placeDigit(c0, 4);
  now += 5000;

  const rst = game.restartIssue({ confirmed: true });
  assert.equal(rst.ok, true);
  assert.equal(rst.attemptFlag.everRestarted, true);
  assert.equal(game.getState().cleanInkEligible, false);
  assert.equal(game.getState().pureNewsprintEligible, false);
  assert.equal(game.getState().restarted, true);

  // Simulate full reload from localStorage — attemptFlags.everRestarted MUST persist!
  const reloaded = createGameState({ storage, dateKey: '2026-12-04', nowFn: () => now });
  assert.equal(reloaded.getState().attemptFlags['daily:classic:2026-12-04:hard'].everRestarted, true);
  assert.equal(reloaded.getState().cleanInkEligible, false);

  // Solve after Restart: forfeits Clean Ink, Pure Newsprint, and Best Time ('Restarted Edition'),
  // while STILL granting 1 honest Press Clipping on first-time completion (!clippingClaimed)
  now += 8000;
  const comp1 = reloaded.solveActiveDirectlyForTest();
  assert.equal(comp1.cleanInk, false);
  assert.equal(comp1.pureNewsprint, false);
  assert.equal(comp1.restarted, true);
  assert.ok(comp1.badges.includes('Restarted Edition'));
  assert.equal(reloaded.getState().ledgers.classic.bestTimesMs.hard, null, 'Restarted solve must not record Best Time');
  assert.equal(comp1.newlyUnlockedClipping, 1, 'First completion awards Clipping #01 even after early restart');
  assert.equal(reloaded.getState().attemptFlags['daily:classic:2026-12-04:hard'].clippingClaimed, true);

  // Restart & re-solve the SAME completed puzzle: Practice Replay, 0 new clippings, official lock unchanged!
  reloaded.restartIssue({ confirmed: true });
  now += 2000;
  const comp2 = reloaded.solveActiveDirectlyForTest();
  assert.equal(comp2.practiceReplay, true);
  assert.ok(comp2.badges.includes('Practice Replay'));
  assert.equal(comp2.newlyUnlockedClipping, null, 'Replay of already-claimed puzzle awards 0 clippings');
  assert.equal(reloaded.getState().unlockedClippings.length, 1);

  // Anti-laundering via slot bounce: start Vein Hard, make 1 move, switch to Vein Easy (confirm),
  // then bounce BACK to Vein Hard -> everRestarted MUST persist!
  reloaded.openDaily({ mode: 'vein', tier: 'hard' });
  const cV = findFirstEmptyCell(reloaded.getState());
  reloaded.placeDigit(cV, 6);
  const reqEasy = reloaded.openDaily({ mode: 'vein', tier: 'easy' });
  assert.equal(reqEasy.needsConfirmation, true);
  reloaded.confirmPendingAction();
  assert.equal(reloaded.getState().attemptFlags['daily:vein:2026-12-04:hard'].everRestarted, true);

  // Bounce back to Vein Hard -> cannot launder Clean Ink or Best Time!
  reloaded.openDaily({ mode: 'vein', tier: 'hard', confirmed: true });
  assert.equal(reloaded.getState().cleanInkEligible, false);
  assert.equal(reloaded.getState().restarted, true);
  const compBounce = reloaded.solveActiveDirectlyForTest();
  assert.equal(compBounce.cleanInk, false);
  assert.ok(compBounce.badges.includes('Restarted Edition'));
  assert.equal(reloaded.getState().ledgers.vein.bestTimesMs.hard, null);
  // First Vein solve unlocks Clipping #02 (Display Spring) per WF-6 Section 4.7 cadence!
  assert.equal(compBounce.newlyUnlockedClipping, 2);

  // Verify deterministic clipping Beat rotation across 28 solves (0 repeats, stops at 28)
  const unlocked = [];
  for (let i = 0; i < 28; i++) {
    const next = pickNextClippingId(unlocked, {
      mode: i === 1 ? 'vein' : 'classic',
      totalSolvesBefore: i,
      veinSolvesBefore: i <= 1 ? 0 : 1,
    });
    assert.ok(next >= 1 && next <= 28);
    assert.equal(unlocked.includes(next), false);
    unlocked.push(next);
  }
  assert.equal(unlocked[0], 1);
  assert.equal(unlocked[1], 2);
  assert.equal(unlocked.length, 28);
  assert.equal(pickNextClippingId(unlocked, { mode: 'classic', totalSolvesBefore: 28, veinSolvesBefore: 5 }), null);
});

// ============================================================================
// W6-S3-02: Strict Clean Ink Boundary, R7/R8 Notes, Pure Newsprint Bake & Rewind
// ============================================================================

test('W6-S3-02: CD-WF6-01 zero-oracle free Stage 0, Stage-1 Nudge Clean-Ink latch & Move-0 Proofread guard', () => {
  const storage = createMemoryStorage();
  const solutionReads = [];
  const game = createGameState({
    storage,
    dateKey: '2026-12-04',
    onSolutionRead: (reason) => solutionReads.push(reason),
  });

  // Enable Pure Newsprint before opening at Move 0 (keeping Conflict-First independently ON per OQ-WF1-03)
  game.setPrefs({ pureNewsprint: true });
  assert.equal(game.getState().prefs.pureNewsprint, true);
  assert.equal(game.getState().prefs.conflictFirst, true, 'OQ-WF1-03: Conflict-First defaults ON inside Pure Newsprint');
  game.openDaily({ mode: 'classic', tier: 'easy' });
  assert.equal(game.getState().cleanInkEligible, true);
  assert.equal(game.getState().pureNewsprintEligible, true);

  // Move-0 Pure Newsprint Proofread confirmation guard: ZERO solution[] reads & seals stay intact until confirmed!
  solutionReads.length = 0;
  const guarded = game.proofreadBoard();
  assert.equal(guarded.ok, false);
  assert.equal(guarded.needsConfirmation, true);
  assert.equal(guarded.confirmation.kind, 'proofread_pure_newsprint');
  assert.equal(solutionReads.filter((r) => r === 'proofread').length, 0, 'Unconfirmed Proofread must not read solution[]');
  assert.equal(game.getState().cleanInkEligible, true);
  assert.equal(game.getState().pureNewsprintEligible, true);
  game.cancelPendingAction();

  // Conflict-First can be independently toggled OFF and back ON inside Pure Newsprint without breaking Pure Newsprint
  game.setPrefs({ conflictFirst: false });
  assert.equal(game.getState().prefs.conflictFirst, false);
  assert.equal(game.getState().prefs.pureNewsprint, true);
  assert.equal(game.getState().pureNewsprintEligible, true);
  game.setPrefs({ conflictFirst: true });

  // Free Stage-0 observable contradiction check: place a visible duplicate, call requestHint()
  const st0 = game.getState();
  const empty0 = findFirstEmptyCell(st0);
  const blockingPeer = PEERS_CLASSIC[empty0].find((p) => st0.givens[p] !== 0);
  const dupDigit = st0.givens[blockingPeer];
  game.placeDigit(empty0, dupDigit);

  solutionReads.length = 0;
  const stage0Hint = game.requestHint();
  assert.equal(stage0Hint.ok, true);
  assert.equal(stage0Hint.stage, 0);
  assert.equal(stage0Hint.cleanInkSafe, true);
  assert.equal(stage0Hint.hint.stage0Kind, 'contradiction_duplicate');
  assert.equal(solutionReads.length, 0, 'CD-WF6-01: Free Stage-0 must NEVER touch hidden solution[]');
  assert.equal(game.getState().cleanInkEligible, true, 'Free Stage-0 keeps Clean Ink intact');
  assert.equal(game.getState().pureNewsprintEligible, true, 'Free Stage-0 keeps Pure Newsprint intact');
  assert.equal(game.getState().nudgesUsed, 0);
  assert.equal(game.getState().hintsUsed, 0);

  // Remove the duplicate, then place a HIDDEN wrong digit (zero observable contradiction!) -> Free Stage-0 MUST NOT peek solution[]!
  game.eraseCell(empty0);
  const st1 = game.getState();
  const sol = solveMvr(st1.givens, 'classic');
  let hiddenCell = -1;
  let hiddenWrong = 0;
  for (let c = 0; c < 81 && hiddenWrong === 0; c++) {
    if (st1.givens[c] !== 0) continue;
    const validMask = derivedValidMask(st1.grid, c, 'classic');
    for (let d = 1; d <= 9; d++) {
      if ((validMask & DIGIT_BIT[d]) && d !== sol[c]) {
        const probeGrid = Uint8Array.from(st1.grid);
        probeGrid[c] = d;
        if (detectObservableContradictions(probeGrid, 'classic') === null) {
          hiddenCell = c;
          hiddenWrong = d;
          break;
        }
      }
    }
  }
  assert.ok(hiddenCell >= 0 && hiddenWrong >= 1, 'Found a locally legal, non-contradicting but globally wrong digit');
  game.placeDigit(hiddenCell, hiddenWrong);

  solutionReads.length = 0;
  // W6-S3-03: Pure Newsprint Stage-1 Hint prompts 1-step confirmation before forfeiting honor seals
  const gatedHint = game.requestHint();
  assert.equal(gatedHint.ok, false);
  assert.equal(gatedHint.needsConfirmation, true);
  assert.equal(gatedHint.confirmation.kind, 'hint_pure_newsprint');
  assert.equal(solutionReads.length, 0, 'Unconfirmed Pure Newsprint Hint must never read hidden solution[]');
  assert.equal(game.getState().cleanInkEligible, true, 'Unconfirmed Pure Newsprint Hint keeps Clean Ink intact');
  assert.equal(game.getState().pureNewsprintEligible, true, 'Unconfirmed Pure Newsprint Hint keeps Pure Newsprint intact');

  const stage1Hint = game.confirmPendingAction();
  assert.equal(stage1Hint.ok, true);
  assert.equal(solutionReads.length, 0, 'Smart Hint Stage 1 must never read hidden solution[]');
  assert.equal(stage1Hint.stage, 1, 'With no visible contradiction, Hint proceeds to Stage-1 Nudge (zero hidden-solution oracle)');
  assert.equal(stage1Hint.cleanInkSafe, false, 'CD-WF6-01: Stage-1 Nudge immediately forfeits Clean Ink');
  assert.equal(game.getState().cleanInkEligible, false);
  assert.equal(game.getState().pureNewsprintEligible, false);
  assert.equal(game.getState().nudgesUsed, 1, 'nudgesUsed tracked separately from hintsUsed');
  assert.equal(game.getState().hintsUsed, 0);

  // Escalating to Stage 2 Explain increments hintsUsed separately from nudgesUsed
  const stage2 = game.advanceHintToExplain();
  assert.equal(stage2.ok, true);
  assert.equal(stage2.stage, 2);
  assert.equal(game.getState().nudgesUsed, 1);
  assert.equal(game.getState().hintsUsed, 1);

  // Confirmed Proofread reads solution[] explicitly and identifies the hidden wrong digit without auto-filling
  const pr = game.proofreadBoard({ confirmed: true });
  assert.equal(pr.ok, true);
  assert.equal(pr.clean, false);
  assert.deepEqual(pr.wrongCells, [hiddenCell]);
  assert.equal(game.getState().grid[hiddenCell], hiddenWrong, 'Proofread never auto-fills answers');
  assert.equal(game.getState().proofreadCount, 1);
});

test('W6-S3-02: R7/R8 hidden own-cell note preservation, Clear Marked Errors resurfacing & peer-blocked pulse', () => {
  const storage = createMemoryStorage();
  const game = createGameState({ storage, dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st = game.getState();
  const sol = solveMvr(st.givens, 'classic');

  // Find an empty cell c0 with >= 2 legal candidates and an empty peer q sharing a candidate wrongD
  let c0 = -1;
  let wrongD = 0;
  let altD = 0;
  let peerQ = -1;
  let peerOtherD = 0;
  for (let i = 0; i < 81 && peerQ < 0; i++) {
    if (st.givens[i] !== 0) continue;
    const m = derivedValidMask(st.grid, i, 'classic');
    const cands = [];
    for (let d = 1; d <= 9; d++) if (m & DIGIT_BIT[d]) cands.push(d);
    if (cands.length < 2) continue;
    const wd = cands.find((d) => d !== sol[i]);
    const ad = cands.find((d) => d !== wd);
    if (!wd || !ad) continue;
    for (const p of PEERS_CLASSIC[i]) {
      if (st.givens[p] !== 0) continue;
      const mp = derivedValidMask(st.grid, p, 'classic');
      if (!(mp & DIGIT_BIT[wd])) continue;
      const other = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((d) => d !== wd && (mp & DIGIT_BIT[d]));
      if (other) {
        c0 = i; wrongD = wd; altD = ad; peerQ = p; peerOtherD = other;
        break;
      }
    }
  }
  assert.ok(c0 >= 0 && peerQ >= 0);

  // Pencil own-cell notes {wrongD, altD} into c0 and {wrongD, peerOtherD} into peerQ
  assert.equal(game.toggleNote(c0, wrongD).ok, true);
  assert.equal(game.toggleNote(c0, altD).ok, true);
  assert.equal(game.toggleNote(peerQ, wrongD).ok, true);
  assert.equal(game.toggleNote(peerQ, peerOtherD).ok, true);

  // Place wrongD into c0 -> own notes hidden underneath grid[c0], peerQ note wrongD hidden via R7 derived mask
  game.placeDigit(c0, wrongD);
  assert.equal(game.getVisibleNotes(c0), 0, 'Notes hidden while cell is occupied');
  assert.equal(game.getState().manualNotes[c0], DIGIT_BIT[wrongD] | DIGIT_BIT[altD], 'Own-cell manualNotes preserved underneath');
  assert.equal(game.getVisibleNotes(peerQ), DIGIT_BIT[peerOtherD], 'Derived mask hides wrongD on peerQ');

  // Tapping peer-blocked wrongD in Standard Notes mode on peerQ fires 220 ms pulse (zero silent no-op)
  const blockedPulse = game.toggleNote(peerQ, wrongD);
  assert.equal(blockedPulse.ok, false);
  assert.equal(blockedPulse.reason, 'peer_blocked');
  assert.equal(blockedPulse.pulseMs, 220);
  assert.ok(blockedPulse.blockingPeers.includes(c0));

  // Erase on occupied c0 clears grid[c0] ONLY -> own-cell notes AND peerQ's derived note resurface!
  const er1 = game.eraseCell(c0);
  assert.equal(er1.cleared, 'digit');
  assert.equal(game.getState().grid[c0], 0);
  assert.equal(game.getState().smudges[c0], 1);
  assert.equal(game.getVisibleNotes(c0), DIGIT_BIT[wrongD] | DIGIT_BIT[altD], 'Own-cell notes resurfaced on erase');
  assert.equal(game.getVisibleNotes(peerQ), DIGIT_BIT[wrongD] | DIGIT_BIT[peerOtherD], 'Peer note resurfaced on erase');

  // Place wrongD again, Proofread, and Clear Marked Errors -> own-cell & peer notes resurface cleanly!
  game.placeDigit(c0, wrongD);
  game.proofreadBoard({ confirmed: true });
  const clr = game.clearMarkedErrors();
  assert.equal(clr.ok, true);
  assert.deepEqual(clr.clearedCells, [c0]);
  assert.equal(game.getVisibleNotes(c0), DIGIT_BIT[wrongD] | DIGIT_BIT[altD], 'Own-cell notes resurfaced on Clear Marked Errors');
  assert.equal(game.getVisibleNotes(peerQ), DIGIT_BIT[wrongD] | DIGIT_BIT[peerOtherD], 'Peer notes resurfaced on Clear Marked Errors');

  // Erase on already-empty cell clears notes without setting smudge (test on fresh peerQ)
  assert.equal(game.getState().smudges[peerQ], 0);
  const erNotes = game.eraseCell(peerQ);
  assert.equal(erNotes.cleared, 'notes');
  assert.equal(game.getState().manualNotes[peerQ], 0);
  assert.equal(game.getState().smudges[peerQ], 0, 'CD-WF4-05: clearing notes never triggers eraser smudge');
});

test('W6-S3-02: Standard -> Pure Newsprint atomic note-bake (1 undo step) & zero Pure Newsprint peer pruning', () => {
  const storage = createMemoryStorage();
  const game = createGameState({ storage, dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'medium' });
  const st = game.getState();

  // Find empty c0 and empty peer p1 sharing a legal digit d1, with another legal digit d2 in p1
  let c0 = -1; let p1 = -1; let d1 = 0; let d2 = 0;
  for (let i = 0; i < 81 && p1 < 0; i++) {
    if (st.givens[i] !== 0) continue;
    const mi = derivedValidMask(st.grid, i, 'classic');
    for (const p of PEERS_CLASSIC[i]) {
      if (st.givens[p] !== 0) continue;
      const mp = derivedValidMask(st.grid, p, 'classic');
      const shared = mi & mp;
      if (shared === 0) continue;
      const cand1 = LOWEST_DIGIT[shared];
      const rem = mp & ~DIGIT_BIT[cand1];
      if (rem !== 0) {
        c0 = i; p1 = p; d1 = cand1; d2 = LOWEST_DIGIT[rem];
        break;
      }
    }
  }
  assert.ok(c0 >= 0 && p1 >= 0);

  // Pencil {d1, d2} into p1, then place d1 in c0 -> in Standard mode d1 is hidden on p1
  game.toggleNote(p1, d1);
  game.toggleNote(p1, d2);
  game.placeDigit(c0, d1);
  assert.equal(game.getVisibleNotes(p1), DIGIT_BIT[d2]);
  assert.equal(game.getState().manualNotes[p1], DIGIT_BIT[d1] | DIGIT_BIT[d2]);

  // Switch Standard -> Pure Newsprint mid-solve: atomically bakes visible notes so zombie d1 NEVER resurrects!
  const undoBefore = game.getState().undoDepth;
  const switched = game.setPrefs({ pureNewsprint: true });
  assert.equal(switched.bakedNoteCells, 1);
  assert.equal(game.getState().undoDepth, undoBefore + 1, 'Note-bake pushes exactly 1 atomic undo step');
  assert.equal(game.getState().manualNotes[p1], DIGIT_BIT[d2], 'Zombie peer-blocked note d1 baked out');
  assert.equal(game.getVisibleNotes(p1), DIGIT_BIT[d2]);

  // 1 Undo restores pre-bake manualNotes atomically!
  game.undo();
  assert.equal(game.getState().manualNotes[p1], DIGIT_BIT[d1] | DIGIT_BIT[d2]);
  // Redo re-applies bake cleanly
  game.redo();
  assert.equal(game.getState().manualNotes[p1], DIGIT_BIT[d2]);

  // Inside Pure Newsprint, placing a digit NEVER auto-prunes peer notes & Stage-3 Hint Apply NEVER mutates peer notes!
  game.toggleNote(p1, d1); // allowed in Pure Newsprint even though peer-blocked
  assert.equal(game.getVisibleNotes(p1), DIGIT_BIT[d1] | DIGIT_BIT[d2]);
  const noteSnapBefore = game.getState().manualNotes.slice();
  const h = game.requestHint();
  if (h.stage === 1) {
    game.advanceHintToExplain();
    game.applyActiveHint();
    assert.deepEqual(game.getState().manualNotes, noteSnapBefore, 'Pure Newsprint Stage-3 Hint Apply must never prune or seed manualNotes');
  }
});

test('W6-S3-02: dedicated ~250 B lastCleanBoardSnapshot survives >200 undo moves & reloads', () => {
  const storage = createMemoryStorage();
  const game = createGameState({ storage, dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');

  const empties = [];
  for (let i = 0; i < 81; i++) if (st0.givens[i] === 0) empties.push(i);
  const [cGood1, cGood2, cWrong, cToggle] = empties;

  // 2 clean placements -> lastCleanBoardSnapshot records Move 2!
  game.placeDigit(cGood1, sol[cGood1]);
  game.placeDigit(cGood2, sol[cGood2]);
  const cleanGridAtMove2 = game.getState().grid.slice();
  const snapBytes = JSON.stringify(game.getState().lastCleanBoardSnapshot).length;
  assert.ok(snapBytes <= 260, `lastCleanBoardSnapshot must stay compact (~250 B, got ${snapBytes} B)`);

  // Introduce 1 mistake at Move 3 -> lastCleanBoardSnapshot freezes at Move 2!
  const badDigit = (sol[cWrong] % 9) + 1;
  game.placeDigit(cWrong, badDigit);

  // Perform 215 subsequent moves (> 200 undoStack cap!) toggling digits in cToggle
  for (let k = 0; k < 215; k++) {
    const d = (k % 9) + 1;
    game.placeDigit(cToggle, d);
  }
  assert.equal(game.getState().undoDepth, 200, 'undoStack ring buffer capped at 200 (Move 2 evicted!)');

  // Reload from storage to prove lastCleanBoardSnapshot persisted cleanly
  const reloaded = createGameState({ storage, dateKey: '2026-12-04' });
  assert.ok(reloaded.getState().moveCount > 200, 'moveCount exceeds 200-step undo ring buffer');
  const rw = reloaded.rewindToLastClean({ confirmed: true });
  assert.equal(rw.ok, true);
  assert.equal(rw.restoredMoveCount, 2);
  assert.equal(rw.movesDelta, 2, 'W6-S3-06: movesDelta reports exact changed cell count (cWrong + cToggle)');
  assert.deepEqual(reloaded.getState().grid, cleanGridAtMove2, 'Rewind Clean restored exact pre-mistake board beyond 200 moves');

  // Rewind Clean itself is 1 atomic undo frame!
  reloaded.undo();
  assert.equal(reloaded.getState().grid[cWrong], badDigit, '1 Undo reverses Rewind Clean atomically');
});

test('W6-S3-02: manual eraseCell() and placeDigit() overwrite undoably clear poisoned hintEliminatedMask', () => {
  // Dynamically locate a (tier, dateKey, cell, wrongDigit) tuple where stepping Stage-3 Hints after a wrong digit
  // populates hintEliminatedMask eliminating a true solution digit on an empty cell (independent of seed bank).
  let scenario = null;
  for (const tier of ['medium', 'hard', 'expert']) {
    for (let dayOffset = 0; dayOffset < 8 && !scenario; dayOffset++) {
      const dk = addDaysToDateKey('2026-12-04', dayOffset);
      const probe = createGameState({ storage: createMemoryStorage(), dateKey: dk });
      probe.openDaily({ mode: 'classic', tier });
      const st0 = probe.getState();
      const sol = solveMvr(st0.givens, 'classic');

      for (let c = 0; c < 81 && !scenario; c++) {
        if (st0.givens[c] !== 0) continue;
        const vm = derivedValidMask(st0.grid, c, 'classic');
        for (let d = 1; d <= 9 && !scenario; d++) {
          if (d === sol[c] || !(vm & DIGIT_BIT[d])) continue;
          const g = createGameState({ storage: createMemoryStorage(), dateKey: dk });
          g.openDaily({ mode: 'classic', tier });
          g.placeDigit(c, d);
          for (let step = 0; step < 50; step++) {
            const h = g.requestHint();
            if (!h.ok || h.stage !== 1) break;
            g.advanceHintToExplain();
            const ap = g.applyActiveHint();
            if (!ap.ok) break;
            const cur = g.getState();
            let poisonedCell = -1;
            for (let i = 0; i < 81; i++) {
              if (cur.grid[i] === 0 && (cur.hintEliminatedMask[i] & DIGIT_BIT[sol[i]]) !== 0) {
                poisonedCell = i;
                break;
              }
            }
            if (poisonedCell >= 0) {
              scenario = { tier, dk, wrongCell: c, wrongDigit: d, steps: step + 1, poisonedCell, sol };
              break;
            }
          }
        }
      }
    }
    if (scenario) break;
  }
  assert.ok(scenario !== null, 'Located a deterministic wrong-digit -> poisoned hintEliminatedMask scenario');

  // Case A: Reconstruct scenario & manually erase wrong placement(s) via eraseCell()
  const game = createGameState({ storage: createMemoryStorage(), dateKey: scenario.dk });
  game.openDaily({ mode: 'classic', tier: scenario.tier });
  const { wrongCell, wrongDigit, steps, poisonedCell, sol } = scenario;
  game.placeDigit(wrongCell, wrongDigit);
  for (let s = 0; s < steps; s++) {
    const h = game.requestHint();
    assert.equal(h.stage, 1);
    game.advanceHintToExplain();
    assert.equal(game.applyActiveHint().ok, true);
  }

  const poisonedBefore = game.getState();
  assert.notEqual(
    poisonedBefore.hintEliminatedMask[poisonedCell] & DIGIT_BIT[sol[poisonedCell]],
    0,
    'Precondition: hintEliminatedMask[poisonedCell] eliminates true solution digit',
  );

  // Placing into an EMPTY cell (prev === 0) must NOT wipe active hintEliminatedMask
  const otherEmpty = poisonedBefore.grid.findIndex((v, i) => v === 0 && i !== poisonedCell);
  assert.ok(otherEmpty >= 0);
  game.placeDigit(otherEmpty, sol[otherEmpty]);
  assert.deepEqual(
    game.getState().hintEliminatedMask,
    poisonedBefore.hintEliminatedMask,
    'Placing into an empty cell (prev === 0) must preserve active hintEliminatedMask',
  );
  game.undo();

  const wrongCells = [];
  for (let i = 0; i < 81; i++) {
    if (poisonedBefore.givens[i] === 0 && poisonedBefore.grid[i] !== 0 && poisonedBefore.grid[i] !== sol[i]) {
      wrongCells.push(i);
    }
  }
  assert.ok(wrongCells.includes(wrongCell));
  const maskBeforeErase = game.getState().hintEliminatedMask.slice();

  const erFirst = game.eraseCell(wrongCells[0]);
  assert.equal(erFirst.ok, true);
  assert.equal(erFirst.cleared, 'digit');
  assert.ok(
    game.getState().hintEliminatedMask.every((m) => m === 0),
    'W6-S3-02: eraseCell() clearing a placed digit must clear hintEliminatedMask',
  );

  // Undo restores cleared hintEliminatedMask; Redo clears it again
  assert.equal(game.undo().ok, true);
  assert.deepEqual(
    game.getState().hintEliminatedMask,
    maskBeforeErase,
    'Undo after eraseCell() must restore cleared hintEliminatedMask entries',
  );
  assert.equal(game.redo().ok, true);
  assert.ok(game.getState().hintEliminatedMask.every((m) => m === 0), 'Redo re-clears hintEliminatedMask');

  // Erase any remaining wrong placements so the entire grid is 100% clean
  for (let k = 1; k < wrongCells.length; k++) {
    game.eraseCell(wrongCells[k]);
  }
  const cleanAfterErase = game.getState();
  assert.equal(game.proofreadBoard({ confirmed: true }).clean, true, 'Board is 100% error-free after manual erase');
  assert.equal(game.clearMarkedErrors().reason, 'no_marked_errors');
  const snapAfterErase = decodeCleanSnapshot(cleanAfterErase.lastCleanBoardSnapshot);
  assert.ok(snapAfterErase !== null && snapAfterErase.moveCount > 0, 'lastCleanBoardSnapshot must refresh once board & mask are clean');
  assert.ok(snapAfterErase.hintEliminatedMask.every((m) => m === 0));
  const healthyHint = game.requestHint();
  assert.equal(healthyHint.ok, true);
  assert.equal(healthyHint.stage, 1, 'Clean board after manual erase must yield healthy Stage-1 Hint');

  // Case B: Overwriting a wrong placed digit via placeDigit(cell, newDigit) (prev !== 0 && prev !== digit)
  const gameB = createGameState({ storage: createMemoryStorage(), dateKey: scenario.dk });
  gameB.openDaily({ mode: 'classic', tier: scenario.tier });
  gameB.placeDigit(wrongCell, wrongDigit);
  for (let s = 0; s < steps; s++) {
    gameB.requestHint();
    gameB.advanceHintToExplain();
    gameB.applyActiveHint();
  }
  const maskBeforeOverwrite = gameB.getState().hintEliminatedMask.slice();
  assert.ok(maskBeforeOverwrite.some((m) => m !== 0));

  const ovRes = gameB.placeDigit(wrongCell, sol[wrongCell]);
  assert.equal(ovRes.ok, true);
  assert.equal(ovRes.prev, wrongDigit);
  assert.equal(ovRes.next, sol[wrongCell]);
  assert.ok(
    gameB.getState().hintEliminatedMask.every((m) => m === 0),
    'W6-S3-02: placeDigit() overwriting a different digit must clear hintEliminatedMask',
  );

  // Undo restores BOTH overwritten digit AND cleared hintEliminatedMask
  assert.equal(gameB.undo().ok, true);
  assert.equal(gameB.getState().grid[wrongCell], wrongDigit);
  assert.deepEqual(
    gameB.getState().hintEliminatedMask,
    maskBeforeOverwrite,
    'Undo after digit overwrite must restore cleared hintEliminatedMask entries',
  );
  assert.equal(gameB.redo().ok, true);
  assert.equal(gameB.getState().grid[wrongCell], sol[wrongCell]);
  assert.ok(gameB.getState().hintEliminatedMask.every((m) => m === 0));
});

test('W6-S3-02: Move-0 Stage-1 Hint and confirmed Proofread arm firstMoveArmed and advance elapsedMs', () => {
  // Case A: Move-0 Stage-1 Hint arms clock per wf-2/CONTRACT.md:153
  let nowA = Date.UTC(2026, 11, 4, 17, 0, 0);
  const gameA = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => nowA });
  gameA.openDaily({ mode: 'classic', tier: 'easy' });
  nowA += 4000;
  assert.equal(gameA.getState().firstMoveArmed, false);
  assert.equal(gameA.getState().elapsedMs, 0, 'Clock rests at 0:00 before firstMoveArm');

  const h1 = gameA.requestHint();
  assert.equal(h1.ok, true);
  assert.equal(h1.stage, 1);
  assert.equal(gameA.getState().firstMoveArmed, true, 'Move-0 Stage-1 Hint must arm firstMoveArmed');
  nowA += 3500;
  assert.equal(gameA.getState().elapsedMs, 3500, 'Move-0 Stage-1 Hint must start wall-clock elapsedMs');

  // Case B: Pure Newsprint Move-0 Proofread leaves clock resting until confirmed, then arms on confirmation
  let nowB = Date.UTC(2026, 11, 4, 17, 10, 0);
  const gameB = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => nowB });
  gameB.setPrefs({ pureNewsprint: true });
  gameB.openDaily({ mode: 'classic', tier: 'easy' });
  const unconfirmed = gameB.proofreadBoard();
  assert.equal(unconfirmed.ok, false);
  assert.equal(unconfirmed.needsConfirmation, true);
  nowB += 5000;
  assert.equal(gameB.getState().firstMoveArmed, false, 'Unconfirmed Pure Newsprint Proofread must not arm clock');
  assert.equal(gameB.getState().elapsedMs, 0);

  const confirmed = gameB.confirmPendingAction();
  assert.equal(confirmed.ok, true);
  assert.equal(gameB.getState().firstMoveArmed, true, 'Confirmed Move-0 Proofread must arm firstMoveArmed');
  nowB += 2750;
  assert.equal(gameB.getState().elapsedMs, 2750, 'Confirmed Move-0 Proofread must advance wall-clock elapsedMs');

  // Case C: Standard mode Move-0 Proofread arms clock immediately; Relaxed mode stays untimed
  let nowC = Date.UTC(2026, 11, 4, 17, 20, 0);
  const gameC = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => nowC });
  gameC.openDaily({ mode: 'classic', tier: 'medium' });
  const stdPr = gameC.proofreadBoard();
  assert.equal(stdPr.ok, true);
  assert.equal(gameC.getState().firstMoveArmed, true);
  nowC += 1500;
  assert.equal(gameC.getState().elapsedMs, 1500);

  let nowR = Date.UTC(2026, 11, 4, 17, 30, 0);
  const gameR = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => nowR });
  gameR.setPrefs({ relaxedDefault: true });
  gameR.openDaily({ mode: 'classic', tier: 'easy' });
  gameR.requestHint();
  nowR += 4000;
  assert.equal(gameR.getState().firstMoveArmed, true);
  assert.equal(gameR.getState().elapsedMs, 0, 'Relaxed mode remains untimed after Move-0 Hint');
});

// ============================================================================
// W6-S5-09: R5b Visible-State Sensory Firewall, 1500ms Cooldown, >9 Badge & Full Conflict
// ============================================================================

test('W6-S5-09: R5b zero-solution-peek house/Vein sweeps, 9/9 retirement, Vein k/9 & >=1500ms cooldown', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 4, 18, 0, 0);
  const playerFacingSolReads = [];
  const game = createGameState({
    storage,
    dateKey: '2026-12-04',
    nowFn: () => now,
    onSolutionRead: (reason) => {
      if (reason !== 'internal_clean_snapshot' && reason !== 'test_solve') {
        playerFacingSolReads.push(reason);
      }
    },
  });

  // Open Thermal Vein Easy so both Classic houses & M_alpha Vein house are active
  game.openDaily({ mode: 'vein', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'vein');

  // Fill all empty cells in M_alpha EXCEPT the last one
  const veinEmpties = M_ALPHA_CELLS_SORTED.filter((c) => st0.givens[c] === 0);
  assert.ok(veinEmpties.length >= 2);
  for (let i = 0; i < veinEmpties.length - 1; i++) {
    const c = veinEmpties[i];
    game.placeDigit(c, sol[c]);
  }
  assert.equal(game.getState().veinProgress, 8);
  assert.equal(game.getState().veinProgressDetail.complete, false);

  // Complete the 9th M_alpha cell -> fires vein_sweep with ZERO player-facing solution[] reads!
  const lastVeinCell = veinEmpties[veinEmpties.length - 1];
  const rSweep1 = game.placeDigit(lastVeinCell, sol[lastVeinCell]);
  assert.equal(rSweep1.events.some((e) => e.type === 'vein_sweep' && e.houseIndex === VEIN_HOUSE_INDEX), true);
  assert.equal(game.getState().veinProgress, 9);
  assert.equal(game.getState().veinProgressDetail.complete, true);
  assert.equal(playerFacingSolReads.length, 0, 'R5b: Vein sweep must never read hidden solution[]');

  // Erase & retype within < 1500 ms (1499 ms) -> per-house sweep cooldown suppresses duplicate sweep!
  game.eraseCell(lastVeinCell);
  now += 1499;
  const rSuppressed = game.placeDigit(lastVeinCell, sol[lastVeinCell]);
  assert.equal(
    rSuppressed.events.some((e) => e.type === 'vein_sweep'),
    false,
    'W6-S5-09: house/Vein sweep within < 1500 ms must be suppressed by cooldown',
  );

  // Erase & retype after >= 1500 ms total elapsed since last sweep -> fires cleanly again!
  game.eraseCell(lastVeinCell);
  now += 1; // 1500 ms since rSweep1
  const rSweep2 = game.placeDigit(lastVeinCell, sol[lastVeinCell]);
  assert.equal(
    rSweep2.events.some((e) => e.type === 'vein_sweep'),
    true,
    'W6-S5-09: house/Vein sweep fires again at >= 1500 ms cooldown',
  );

  // Prove R5b Zero-Solution-Peek directly on a locally legal WRONG house permutation:
  // Construct a board where Row 0 holds 1..9 (0 observable conflicts) even though it differs from any hidden solution
  const legalWrongRow = new Uint8Array(81);
  for (let c = 0; c < 9; c++) legalWrongRow[c] = c + 1;
  const zeroConflicts = new Uint8Array(81);
  assert.equal(isHouseVisiblyComplete(legalWrongRow, 0, zeroConflicts), true, 'R5b judges visible legality only');
  const conflictMask = new Uint8Array(81);
  conflictMask[4] = 1;
  assert.equal(isHouseVisiblyComplete(legalWrongRow, 0, conflictMask), false, 'Visible conflict blocks house sweep');

  // Verify Vein k/9 excludes visibly conflicted Vein cells
  const vGrid = new Uint8Array(81);
  vGrid[M_ALPHA_CELLS_SORTED[0]] = 5;
  vGrid[M_ALPHA_CELLS_SORTED[1]] = 5;
  const vConf = new Uint8Array(81);
  vConf[M_ALPHA_CELLS_SORTED[0]] = 1;
  vConf[M_ALPHA_CELLS_SORTED[1]] = 1;
  const vProg = computeVeinProgress(vGrid, vConf);
  assert.equal(vProg.filledCount, 2);
  assert.equal(vProg.validFilledCount, 0);
  assert.equal(vProg.pips[0].state, 'conflict');
  assert.equal(playerFacingSolReads.length, 0);
});

test('W6-S5-09: >9 digit over-count badge (+N), 9/9 retirement, and Pure Newsprint suppression', () => {
  const storage = createMemoryStorage();
  const game = createGameState({ storage, dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');

  // Place all remaining instances of digit 1 legally -> 9/9 retirement fires digit_retire!
  const digit1Cells = [];
  for (let i = 0; i < 81; i++) if (sol[i] === 1 && st0.givens[i] === 0) digit1Cells.push(i);
  let sawRetire = false;
  for (const c of digit1Cells) {
    const r = game.placeDigit(c, 1);
    if (r.events.some((e) => e.type === 'digit_retire' && e.digit === 1)) sawRetire = true;
  }
  assert.equal(sawRetire, true, 'Standard mode emits digit_retire at 9/9 conflict-free');
  const padAt9 = game.getState().digitPad[0];
  assert.equal(padAt9.placedCount, 9);
  assert.equal(padAt9.retired, true);
  assert.equal(padAt9.overCountBadge, null);

  // Place a 10th copy of digit 1 in another empty cell -> stays ACTIVE with '+1' over-count badge!
  const extraCell = st0.givens.findIndex((v, i) => v === 0 && sol[i] !== 1);
  game.placeDigit(extraCell, 1);
  const padAt10 = game.getState().digitPad[0];
  assert.equal(padAt10.placedCount, 10);
  assert.equal(padAt10.overCount, 1);
  assert.equal(padAt10.overCountBadge, '+1', 'W6-S5-09: >9 digit must show +N over-count badge');
  assert.equal(padAt10.retired, false, 'W6-S5-09: >9 digit must stay active, never retired');
  assert.equal(padAt10.active, true);
  assert.equal(padAt10.conflictUnderline, true);

  // Pure Newsprint suppresses 9/9 retirement, counts, domino-flow, and house sweeps regardless of Conflict-First (W6-S3-07 / CD-WF6-32)!
  for (const cfFlag of [true, false]) {
    const gamePN = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
    gamePN.setPrefs({ pureNewsprint: true, conflictFirst: cfFlag });
    gamePN.openDaily({ mode: 'classic', tier: 'easy' });
    const pn0 = gamePN.getState();
    const pnSol = solveMvr(pn0.givens, 'classic');
    // Fill everything except 2 cells (entering <= 18 domino zone, completing multiple houses & 9/9 digits)
    const pnEmpties = [];
    for (let i = 0; i < 81; i++) if (pn0.givens[i] === 0) pnEmpties.push(i);
    for (let i = 0; i < pnEmpties.length - 2; i++) {
      const c = pnEmpties[i];
      const r = gamePN.placeDigit(c, pnSol[c]);
      assert.equal(r.events.some((e) => e.type === 'digit_retire'), false, 'Pure Newsprint suppresses digit_retire');
      assert.equal(r.events.some((e) => e.type === 'domino_flow_enter'), false, 'Pure Newsprint suppresses domino_flow');
      assert.equal(r.events.some((e) => e.type === 'house_sweep'), false, `Pure Newsprint (conflictFirst=${cfFlag}) suppresses sweeps`);
    }
    assert.equal(gamePN.getState().dominoFlowActive, false);
    for (const key of gamePN.getState().digitPad) {
      assert.equal(key.retired, false);
      assert.equal(key.showCount, false);
    }
  }

  // Relaxed mode also suppresses domino-flow (CD-WF4-12)
  assert.equal(computeDominoFlowActive(10, 0, false, false), true);
  assert.equal(computeDominoFlowActive(10, 0, false, true), false);
  assert.equal(computeDominoFlowActive(10, 1, false, false), false);
  assert.equal(computeDigitPadState(new Uint8Array(81).fill(5, 0, 11), new Uint8Array(81).fill(1, 0, 11), false)[4].overCountBadge, '+2');
});

test('W6-S5-09: calm BOARD_FULL_CONFLICT when emptyCells === 0 and board is conflicted, clears on erase/fix', () => {
  const storage = createMemoryStorage();
  const playerFacingSolReads = [];
  const game = createGameState({
    storage,
    dateKey: '2026-12-04',
    onSolutionRead: (reason) => {
      if (reason !== 'internal_clean_snapshot' && reason !== 'test_solve') {
        playerFacingSolReads.push(reason);
      }
    },
  });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');

  const empties = [];
  for (let i = 0; i < 81; i++) if (st0.givens[i] === 0) empties.push(i);
  const lastCell = empties[empties.length - 1];

  // Fill 80/81 cells accurately, then place a CONFLICTING wrong digit into the 81st cell
  for (let i = 0; i < empties.length - 1; i++) {
    game.placeDigit(empties[i], sol[empties[i]]);
  }
  assert.equal(game.getState().dominoFlowActive, true, 'Standard Timed <=18 empty cells enters domino flow');
  const wrongLast = (sol[lastCell] % 9) + 1;
  const fullRes = game.placeDigit(lastCell, wrongLast);

  assert.equal(game.getState().solved, false, 'Conflicted full board must NOT trigger victory');
  assert.equal(fullRes.consultDock.kind, 'BOARD_FULL_CONFLICT');
  assert.equal(game.getState().consultDock.kind, 'BOARD_FULL_CONFLICT');
  assert.ok(fullRes.consultDock.conflictCount >= 1);
  assert.match(fullRes.consultDock.message, /All 81 squares filled/);
  assert.deepEqual(fullRes.consultDock.actions, ['jump_to_clash', 'proofread_board']);
  assert.equal(fullRes.events.some((e) => e.type === 'board_full_conflict'), true);
  assert.equal(playerFacingSolReads.length, 0, 'BOARD_FULL_CONFLICT relies strictly on visible conflicts, zero solution[] reads');

  // [Jump to Clash] focuses the first colliding cell
  const jump = game.jumpToFirstClash();
  assert.equal(jump.ok, true);
  assert.equal(game.getState().selectedCell, jump.cell);
  assert.equal(game.getState().conflicts[jump.cell], 1);

  // Erasing the conflicting 81st cell clears BOARD_FULL_CONFLICT cleanly
  game.eraseCell(lastCell);
  assert.equal(game.getState().consultDock.kind, 'IDLE');

  // Placing the true 81st digit finishes cleanly with victory!
  const winRes = game.placeDigit(lastCell, sol[lastCell]);
  assert.equal(game.getState().solved, true);
  assert.ok(winRes.completion !== null);
  assert.equal(winRes.events.some((e) => e.type === 'victory'), true);
});

test('OD-W3-04: enterDesk() immediately resumes wall-clock timer on reloaded active firstMoveArmed draft with 0 storage writes', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 4, 15, 0, 0);
  const g1 = createGameState({ storage, dateKey: '2026-12-04', nowFn: () => now });
  g1.openDaily({ mode: 'classic', tier: 'easy' });
  const cell = findFirstEmptyCell(g1.getState());
  g1.placeDigit(cell, 1);
  now += 5000;
  g1.persistNow();
  assert.equal(g1.getState().elapsedMs, 5000);

  // Simulate full browser reload with write counter
  let writes = 0;
  const spyStorage = {
    getItem: (k) => storage.getItem(k),
    setItem: (k, v) => { writes += 1; storage.setItem(k, v); },
    removeItem: (k) => storage.removeItem(k),
  };
  const g2 = createGameState({ storage: spyStorage, dateKey: '2026-12-04', nowFn: () => now });
  assert.equal(g2.getState().firstMoveArmed, true, 'Reloaded active draft preserves firstMoveArmed=true');
  assert.equal(g2.getState().timerRunning, false, 'Timer remains stopped while on Cover');

  // Opening & closing drawer on Cover MUST NOT start timer
  g2.setDrawerAutoPaused(true);
  g2.setDrawerAutoPaused(false);
  assert.equal(g2.getState().timerRunning, false, 'Closing drawer on Cover keeps timer stopped');

  // enterDesk() resumes wall-clock timer immediately with 0 storage writes
  const ent = g2.enterDesk();
  assert.equal(ent.timerRunning, true, 'enterDesk() sets timerRunning=true on active firstMoveArmed draft');
  assert.equal(writes, 0, 'enterDesk() performs 0 localStorage writes');
  now += 3000;
  assert.equal(g2.getState().elapsedMs, 8000, 'Wall-clock elapsedMs advances immediately after reload enterDesk()');

  // Drawer auto-pause pauses & resumes timer on Desk cleanly
  g2.setDrawerAutoPaused(true);
  assert.equal(g2.getState().timerRunning, false);
  now += 4000;
  assert.equal(g2.getState().elapsedMs, 8000, 'Drawer open freezes wall-clock timer');
  g2.setDrawerAutoPaused(false);
  assert.equal(g2.getState().timerRunning, true);
  now += 2000;
  assert.equal(g2.getState().elapsedMs, 10000, 'Drawer close resumes wall-clock timer');

  // leaveDesk() stops timer when returning to Front Page Cover
  g2.leaveDesk();
  assert.equal(g2.getState().timerRunning, false);
  now += 6000;
  assert.equal(g2.getState().elapsedMs, 10000, 'Returning to Cover stops wall-clock timer');
});

// ============================================================================
// Wave-6 Regression Tests (W6-S3-02, W6-S3-03, W6-P-N04, W6-S3-04, W6-S3-05,
//                          W6-P-N05, W6-S2-03, W6-S6-04)
// ============================================================================

test('W6-S3-02 (CD-WF6-20): Standard Snyder leftover skips Stage-0B & Pure Newsprint Stage-0B never grants free auto-candidates', () => {
  // Part A: Standard Snyder notation — jot legal digit d in cell A, place d in peer B -> visibleNotes(A) === 0
  // Requesting Hint must proceed to deductive Stage 1 (NOT Stage-0B stale_notes ambush)
  const gameStd = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gameStd.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = gameStd.getState();
  const sol = solveMvr(st0.givens, 'classic');
  let cellA = -1;
  let cellB = -1;
  let snyderD = 0;
  for (let b = 0; b < 81 && cellA < 0; b++) {
    if (st0.givens[b] !== 0) continue;
    const d = sol[b];
    for (const p of PEERS_CLASSIC[b]) {
      if (st0.givens[p] === 0 && (derivedValidMask(st0.grid, p, 'classic') & DIGIT_BIT[d])) {
        cellA = p;
        cellB = b;
        snyderD = d;
        break;
      }
    }
  }
  assert.ok(cellA >= 0 && cellB >= 0);
  assert.equal(gameStd.toggleNote(cellA, snyderD).ok, true);
  assert.equal(gameStd.placeDigit(cellB, snyderD).ok, true);
  assert.equal(gameStd.getVisibleNotes(cellA), 0, 'Snyder leftover is visibly blank under R7');
  const hStd = gameStd.requestHint();
  assert.equal(hStd.ok, true);
  assert.equal(hStd.stage, 1, 'Standard Snyder visible===0 cell must NOT ambush Hint with Stage-0B stale_notes');
  assert.equal(hStd.hint.stage0Kind, 'ok');

  // Part B: Pure Newsprint proof-scoped Stage-0B stale_notes (W6-S3-02 / CD-WF6-27 / CD-WF6-32)
  // Unrelated stale notes outside s.proofCells U targetCells MUST NOT block Stage-1 Smart Hints;
  // stale notes inside s.proofCells U targetCells trigger Stage-0B listing every affected cell without truncation
  // and scoping seal-waiving repair strictly to those cells (zero 81-cell auto-prune!).
  const gamePN = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gamePN.setPrefs({ pureNewsprint: true });
  gamePN.openDaily({ mode: 'classic', tier: 'easy' });
  const stPN = gamePN.getState();
  const nextStepPN = findNextStep(stPN.grid, 'classic');
  assert.ok(nextStepPN !== null);
  const scopeSetPN = new Set([
    ...(nextStepPN.proofCells || []),
    ...(nextStepPN.placements || []).map((p) => p.cell),
    ...(nextStepPN.eliminations || []).map((e) => e.cell),
  ]);
  const emptyX = Array.from(scopeSetPN).find((c) => stPN.grid[c] === 0);
  const outsideCell = stPN.grid.findIndex((v, i) => v === 0 && !scopeSetPN.has(i));
  assert.ok(emptyX >= 0 && outsideCell >= 0);
  const peerGivenX = PEERS_CLASSIC[emptyX].find((p) => stPN.givens[p] !== 0);
  const blockedD = stPN.givens[peerGivenX];
  const peerGivenOut = PEERS_CLASSIC[outsideCell].find((p) => stPN.givens[p] !== 0);
  const blockedOutD = stPN.givens[peerGivenOut];

  // Subcase B1: Unrelated stale note strictly OUTSIDE proofCells U targetCells does NOT block Stage-1 Smart Hints!
  const gamePNUnrelated = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gamePNUnrelated.setPrefs({ pureNewsprint: true });
  gamePNUnrelated.openDaily({ mode: 'classic', tier: 'easy' });
  assert.equal(gamePNUnrelated.toggleNote(outsideCell, blockedOutD).ok, true);
  const hUnrelated = gamePNUnrelated.requestHint({ confirmed: true });
  assert.equal(hUnrelated.ok, true);
  assert.equal(hUnrelated.stage, 1, 'W6-S3-02: unrelated stale note outside proof/target scope must NOT block Stage-1 Hint');
  assert.equal(hUnrelated.hint.stage0Kind, 'ok');

  // Subcase B2: Seed BOTH outsideCell AND proof-scope emptyX -> W6-S3-01 gates behind hint_pure_newsprint first,
  // then on confirm exposes & prunes ONLY emptyX (leaving outsideCell untouched)!
  assert.equal(gamePN.toggleNote(outsideCell, blockedOutD).ok, true);
  assert.equal(gamePN.toggleNote(emptyX, blockedD).ok, true);
  const hGate = gamePN.requestHint();
  assert.equal(hGate.ok, false);
  assert.equal(hGate.needsConfirmation, true);
  assert.equal(hGate.confirmation.kind, 'hint_pure_newsprint');
  assert.equal(hGate.confirmation.cells, undefined, 'W6-S3-01: pre-confirmation gate must not leak stale cell coordinates');
  assert.equal(gamePN.getState().cleanInkEligible, true, 'Seals stay intact before confirming stale-note inspection');
  assert.equal(gamePN.getState().pureNewsprintEligible, true);
  assert.equal(gamePN.getState().nudgesUsed, 0);

  const hPN = gamePN.confirmPendingAction();
  assert.equal(hPN.ok, true);
  assert.equal(hPN.stage, 0);
  assert.equal(hPN.cleanInkSafe, false, 'W6-S3-01: confirmed Pure Newsprint stale_notes reveal waives Clean Ink');
  assert.equal(hPN.hint.stage0Kind, 'stale_notes');
  assert.equal(hPN.hint.cleanInkSafe, false);
  assert.deepEqual(hPN.hint.cells, [emptyX], 'Stage-0B must scope repairs strictly to proof/target cells');
  assert.doesNotMatch(hPN.hint.summary, /\(\+\d+ more\)/, 'Stage-0B summary must never truncate affected cells');
  assert.equal(hPN.hint.applyWaivesSeals, true);
  assert.match(hPN.hint.applyLabel, /Waives Seals/i);
  assert.match(hPN.hint.detail, /forfeits Clean Ink and Pure Newsprint/i);
  assert.equal(gamePN.getState().cleanInkEligible, false);
  assert.equal(gamePN.getState().pureNewsprintEligible, false);
  assert.equal(gamePN.getState().nudgesUsed, 1);
  assert.equal(gamePN.getState().boxEvents[CELL_BOX[emptyX]], 2);

  const ap = gamePN.applyActiveHint();
  assert.equal(ap.ok, true);
  assert.equal(ap.assisted, true);
  assert.equal(gamePN.getState().manualNotes[emptyX], 0, 'Stage-0B must prune to 0, NEVER auto-fill legal candidates');
  assert.equal(gamePN.getState().manualNotes[outsideCell], DIGIT_BIT[blockedOutD], 'CD-WF6-27: scoped repair must NOT wipe unrelated board notes');
  assert.equal(gamePN.getState().cleanInkEligible, false, 'W6-S3-02: Pure Newsprint auto-prune forfeits Clean Ink');
  assert.equal(gamePN.getState().pureNewsprintEligible, false, 'W6-S3-02: Pure Newsprint auto-prune forfeits Pure Newsprint');
  assert.equal(gamePN.getState().attemptFlags[stPN.puzzleInstanceId].everAssisted, true);

  // Cancelling the Pure Newsprint confirmation gate and clearing the stale note manually keeps both seals intact
  const gamePNManual = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gamePNManual.setPrefs({ pureNewsprint: true });
  gamePNManual.openDaily({ mode: 'classic', tier: 'easy' });
  assert.equal(gamePNManual.toggleNote(emptyX, blockedD).ok, true);
  assert.equal(gamePNManual.requestHint().confirmation?.kind, 'hint_pure_newsprint');
  gamePNManual.cancelPendingAction();
  assert.equal(gamePNManual.toggleNote(emptyX, blockedD).ok, true);
  assert.equal(gamePNManual.getState().cleanInkEligible, true, 'Manual resolution after cancelling gate keeps Clean Ink');
  assert.equal(gamePNManual.getState().pureNewsprintEligible, true, 'Manual resolution after cancelling gate keeps Pure Newsprint');
});

test('W6-S3-03 (CD-WF6-20): Pure Newsprint Stage-3 elimination via state.applyActiveHint prunes notes & reports targetNotesWereEmpty', () => {
  // Find an elimination step on a Classic Hard puzzle in Pure Newsprint
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.setPrefs({ pureNewsprint: true });
  game.openDaily({ mode: 'classic', tier: 'hard' });
  let elimHint = null;
  for (let i = 0; i < 60; i++) {
    const h = game.requestHint({ confirmed: i === 0 });
    if (!h.ok || h.stage !== 1) break;
    if (h.hint.kind === 'elimination') {
      elimHint = h.hint;
      game.dismissConsultDock();
      break;
    }
    game.advanceHintToExplain();
    game.applyActiveHint();
  }
  assert.ok(elimHint !== null, 'Reached a Tier-2+ elimination step in Pure Newsprint');

  // Subcase 1: Target cell has empty manualNotes -> targetNotesWereEmpty === true, zero stale_notes loop
  const targetCell = elimHint.eliminations[0].cell;
  const elimDigit = elimHint.eliminations[0].digits[0];
  assert.equal(game.getState().manualNotes[targetCell], 0);
  const hEmpty = game.requestHint();
  assert.equal(hEmpty.stage, 1);
  game.advanceHintToExplain();
  const apEmpty = game.applyActiveHint();
  assert.equal(apEmpty.ok, true);
  assert.equal(apEmpty.targetNotesWereEmpty, true, 'Empty target manualNotes must report targetNotesWereEmpty=true');
  assert.equal(apEmpty.delta.targetNotesWereEmpty, true);
  const hAfterEmpty = game.requestHint();
  assert.notEqual(hAfterEmpty.hint?.stage0Kind, 'stale_notes', 'No stale_notes trap after Pure Newsprint Stage-3 empty apply');

  // Undo back before the elimination, jot {elimDigit, legalOther} on targetCell, and re-apply Stage-3 elimination!
  game.dismissConsultDock();
  assert.equal(game.undo().ok, true);
  const legalMask = derivedValidMask(game.getState().grid, targetCell, 'classic') & ~game.getState().hintEliminatedMask[targetCell];
  const otherD = LOWEST_DIGIT[legalMask & ~DIGIT_BIT[elimDigit]];
  assert.ok(otherD >= 1 && otherD <= 9);
  assert.equal(game.toggleNote(targetCell, elimDigit).ok, true);
  assert.equal(game.toggleNote(targetCell, otherD).ok, true);

  const hNoted = game.requestHint();
  assert.equal(hNoted.stage, 1);
  assert.equal(hNoted.hint.kind, 'elimination');
  game.advanceHintToExplain();
  const apNoted = game.applyActiveHint();
  assert.equal(apNoted.ok, true);
  assert.equal(apNoted.targetNotesWereEmpty, false);
  assert.equal(
    game.getState().manualNotes[targetCell] & DIGIT_BIT[elimDigit],
    0,
    'Pure Newsprint Stage-3 elimination must prune targeted eliminated digit from manualNotes',
  );
  assert.notEqual(
    game.getState().manualNotes[targetCell] & DIGIT_BIT[otherD],
    0,
    'Pure Newsprint Stage-3 elimination must preserve unrelated jotted candidates',
  );
  const hAfterNoted = game.requestHint();
  assert.notEqual(hAfterNoted.hint?.stage0Kind, 'stale_notes', 'Next Hint must never hit stale_notes after Pure Newsprint Stage-3 prune');
});

test('W6-P-N04 (CD-WF6-20): Disabling Auto-Check or enabling Pure Newsprint clears stale ui.proofreadErrors while keeping assist telemetry', () => {
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');
  const c = findFirstEmptyCell(st0);
  const wrongD = (sol[c] % 9) + 1;

  game.setPrefs({ autoCheck: true });
  game.placeDigit(c, wrongD);
  assert.equal(game.getState().proofreadErrors[c], 1, 'Wrong digit under Auto-Check marks proofreadErrors[c]=1');
  assert.equal(game.getState().cleanInkEligible, false);

  // Disabling Auto-Check immediately clears proofreadErrors while keeping cleanInkEligible=false
  game.setPrefs({ autoCheck: false });
  assert.ok(game.getState().proofreadErrors.every((v) => v === 0), 'Disabling Auto-Check must clear proofreadErrors');
  assert.equal(game.getState().cleanInkEligible, false);

  // Re-enabling Auto-Check re-marks the wrong cell; enabling Pure Newsprint immediately clears proofreadErrors
  game.setPrefs({ autoCheck: true });
  assert.equal(game.getState().proofreadErrors[c], 1);
  game.setPrefs({ pureNewsprint: true });
  assert.equal(game.getState().prefs.autoCheck, false);
  assert.ok(game.getState().proofreadErrors.every((v) => v === 0), 'Enabling Pure Newsprint must clear proofreadErrors');
  assert.equal(game.getState().cleanInkEligible, false);

  // Confirmed Editorial Proofread error carets also clear when Pure Newsprint is turned ON (preserving proofreadCount)
  game.setPrefs({ pureNewsprint: false });
  game.proofreadBoard({ confirmed: true });
  assert.equal(game.getState().proofreadErrors[c], 1);
  assert.equal(game.getState().proofreadCount, 1);
  game.setPrefs({ pureNewsprint: true });
  assert.ok(game.getState().proofreadErrors.every((v) => v === 0));
  assert.equal(game.getState().proofreadCount, 1, 'Clearing carets must preserve proofreadCount telemetry');
});

test('W6-S3-04: Restarting solved Free Issue or Alpha Fault Primer (#513) logs Practice Replay without inflating totalSolves/veinSolves', () => {
  const storage = createMemoryStorage();
  const game = createGameState({ storage, dateKey: '2026-12-04' });

  // Free Classic Issue: first solve increments totalSolves (0 -> 1) and latches everSolved=true
  game.openFreeIssue({ mode: 'classic', tier: 'easy' });
  const freeId = game.getState().puzzleInstanceId;
  const c1 = game.solveActiveDirectlyForTest();
  assert.equal(c1.practiceReplay, false);
  assert.equal(game.getState().ledgers.classic.totalSolves, 1);
  assert.equal(game.getState().attemptFlags[freeId].everSolved, true);

  // Restart & re-solve same Free Classic Issue -> Practice Replay, totalSolves stays 1!
  game.restartIssue({ confirmed: true });
  const c2 = game.solveActiveDirectlyForTest();
  assert.equal(c2.practiceReplay, true);
  assert.ok(c2.badges.includes('Practice Replay'));
  assert.equal(game.getState().ledgers.classic.totalSolves, 1, 'Replaying solved Free Issue must not inflate totalSolves');

  // Alpha Fault Primer (#513): first solve increments veinSolves (0 -> 1) and latches everSolved=true
  game.openIntroAlpha({ confirmed: true });
  const p1 = game.solveActiveDirectlyForTest();
  assert.equal(p1.practiceReplay, false);
  assert.equal(game.getState().ledgers.vein.veinSolves, 1);
  assert.equal(game.getState().ledgers.vein.totalSolves, 1);
  assert.equal(game.getState().attemptFlags[INTRO_ALPHA_SEED_ID].everSolved, true);

  // Restart & re-solve Alpha Fault Primer -> Practice Replay, veinSolves stays 1!
  game.restartIssue({ confirmed: true });
  const p2 = game.solveActiveDirectlyForTest();
  assert.equal(p2.practiceReplay, true);
  assert.ok(p2.badges.includes('Practice Replay'));
  assert.equal(game.getState().ledgers.vein.veinSolves, 1, 'Replaying solved Primer #513 must not inflate veinSolves');

  // Verify unionMergeSaves OR-merges everSolved cleanly across tabs
  const docA = createEmptySave('tab-a', 1000);
  docA.attemptFlags['free:classic:easy:1'] = { everAssisted: false, everRestarted: false, everSolved: true, clippingClaimed: true, updatedAt: 1000 };
  const docB = createEmptySave('tab-b', 2000);
  docB.attemptFlags['free:classic:easy:1'] = { everAssisted: true, everRestarted: false, everSolved: false, clippingClaimed: false, updatedAt: 2000 };
  const merged = unionMergeSaves(docB, docA);
  assert.equal(merged.attemptFlags['free:classic:easy:1'].everSolved, true);
  assert.equal(merged.attemptFlags['free:classic:easy:1'].everAssisted, true);
});

test('W6-S3-05: Toggling Auto-Check ON at Move 0 defers readSolution and Clean-Ink forfeiture until a player digit exists', () => {
  const autoReads = [];
  const game = createGameState({
    storage: createMemoryStorage(),
    dateKey: '2026-12-04',
    onSolutionRead: (reason) => { if (reason === 'auto_check') autoReads.push(reason); },
  });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');
  const c = findFirstEmptyCell(st0);

  // Move 0: enabling Auto-Check reads 0 solutions & preserves Clean Ink!
  game.setPrefs({ autoCheck: true });
  assert.equal(autoReads.length, 0, 'Move-0 Auto-Check toggle must not read solution[]');
  assert.equal(game.getState().cleanInkEligible, true, 'Move-0 Auto-Check toggle must leave cleanInkEligible intact');

  // Toggling Auto-Check back OFF before Move 1 keeps Clean Ink 100% intact
  game.setPrefs({ autoCheck: false });
  assert.equal(game.getState().cleanInkEligible, true);

  // Re-enabling Auto-Check at Move 0 and actually placing a digit NOW reads solution & forfeits Clean Ink
  game.setPrefs({ autoCheck: true });
  assert.equal(game.getState().cleanInkEligible, true);
  game.placeDigit(c, sol[c]);
  assert.equal(autoReads.length, 1, 'Placing digit while autoCheck=true must check solution[]');
  assert.equal(game.getState().cleanInkEligible, false, 'Placing digit while autoCheck=true forfeits Clean Ink');

  // If a player digit ALREADY exists on the board, enabling Auto-Check immediately checks & forfeits Clean Ink
  const autoReadsB = [];
  const gameB = createGameState({
    storage: createMemoryStorage(),
    dateKey: '2026-12-04',
    onSolutionRead: (reason) => { if (reason === 'auto_check') autoReadsB.push(reason); },
  });
  gameB.openDaily({ mode: 'classic', tier: 'easy' });
  const stB = gameB.getState();
  const solB = solveMvr(stB.givens, 'classic');
  const cB = findFirstEmptyCell(stB);
  const wrongB = (solB[cB] % 9) + 1;
  gameB.placeDigit(cB, wrongB);
  assert.equal(gameB.getState().cleanInkEligible, true);
  gameB.setPrefs({ autoCheck: true });
  assert.equal(autoReadsB.length, 1);
  assert.equal(gameB.getState().cleanInkEligible, false);
  assert.equal(gameB.getState().proofreadErrors[cB], 1);
});

test('W6-P-N05 & W6-S2-03 (CD-WF6-19): Persisted solved practiceReplay/newlyUnlockedClippingId, moveCount, notesToggledEver & undo/redo cells', () => {
  const storage = createMemoryStorage();
  const game = createGameState({ storage, dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });

  // moveCount and notesToggledEver exported cleanly at Move 0
  assert.equal(game.getState().moveCount, 0);
  assert.equal(game.getState().notesToggledEver, false);
  assert.equal(game.getState().practiceReplay, false);
  assert.equal(game.getState().newlyUnlockedClippingId, null);

  // Place digit -> moveCount increments; undo/redo return changed cells array
  const c0 = findFirstEmptyCell(game.getState());
  const legalD = LOWEST_DIGIT[derivedValidMask(game.getState().grid, c0, 'classic')];
  game.placeDigit(c0, legalD);
  assert.equal(game.getState().moveCount, 1);
  const u1 = game.undo();
  assert.equal(u1.ok, true);
  assert.deepEqual(u1.cells, [c0], 'undo() must expose distinct changed cells array');
  const r1 = game.redo();
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.cells, [c0], 'redo() must expose distinct changed cells array');

  // Toggling a note latches notesToggledEver=true and persists across reloads
  game.eraseCell(c0);
  assert.equal(game.toggleNote(c0, legalD).ok, true);
  assert.equal(game.getState().notesToggledEver, true);
  assert.equal(game.getState().prefs.notesToggledEver, true);

  // Solve first time -> persists practiceReplay=false and newlyUnlockedClippingId=1 across reload
  const comp1 = game.solveActiveDirectlyForTest();
  assert.equal(comp1.newlyUnlockedClipping, 1);
  assert.equal(comp1.newlyUnlockedClippingId, 1);
  assert.equal(game.getState().practiceReplay, false);
  assert.equal(game.getState().newlyUnlockedClippingId, 1);

  const reloaded1 = createGameState({ storage, dateKey: '2026-12-04' });
  assert.equal(reloaded1.getState().solved, true);
  assert.equal(reloaded1.getState().practiceReplay, false);
  assert.equal(reloaded1.getState().newlyUnlockedClippingId, 1, 'newlyUnlockedClippingId must survive reload');
  assert.equal(reloaded1.getState().notesToggledEver, true, 'notesToggledEver must survive reload');

  // Restart & re-solve -> persists practiceReplay=true and newlyUnlockedClippingId=null across reload!
  reloaded1.restartIssue({ confirmed: true });
  reloaded1.solveActiveDirectlyForTest();
  assert.equal(reloaded1.getState().practiceReplay, true);
  assert.equal(reloaded1.getState().newlyUnlockedClippingId, null);

  const reloaded2 = createGameState({ storage, dateKey: '2026-12-04' });
  assert.equal(reloaded2.getState().practiceReplay, true, 'practiceReplay must survive reload (W6-P-N05)');
  assert.equal(reloaded2.getState().newlyUnlockedClippingId, null);

  // setPencilMode(true) also latches notesToggledEver on a fresh save
  const storageP = createMemoryStorage();
  const gameP = createGameState({ storage: storageP, dateKey: '2026-12-04' });
  assert.equal(gameP.getState().notesToggledEver, false);
  gameP.setPencilMode(true);
  assert.equal(gameP.getState().notesToggledEver, true);
  assert.equal(createGameState({ storage: storageP, dateKey: '2026-12-04' }).getState().notesToggledEver, true);

  // Backwards-compatible migration: pre-Wave-6 save missing new fields loads cleanly with safe defaults
  const legacyStorage = createMemoryStorage();
  const legacySave = createEmptySave('legacy-tab', 1700000000000);
  delete legacySave.prefs.notesToggledEver;
  const legacySlot = makeFakeSlot({ solved: true });
  delete legacySlot.practiceReplay;
  delete legacySlot.newlyUnlockedClippingId;
  legacySave.slots[0] = legacySlot;
  legacyStorage.setItem(SAVE_KEY, JSON.stringify(legacySave));
  const migrated = createGameState({ storage: legacyStorage, dateKey: '2026-12-04' });
  assert.equal(migrated.getState().practiceReplay, false);
  assert.equal(migrated.getState().newlyUnlockedClippingId, null);
  assert.equal(migrated.getState().notesToggledEver, false);
});

test('W6-S6-04: attachLifecycle forwards exact visibilitychange (incl. doc.hidden), blur, and pagehide reasons', () => {
  const mgr = createSaveManager({ storage: createMemoryStorage() });
  const winListeners = new Map();
  const docListeners = new Map();
  const fakeWin = {
    addEventListener(ev, fn) { winListeners.set(ev, fn); },
    removeEventListener(ev) { winListeners.delete(ev); },
  };
  const fakeDoc = {
    visibilityState: 'visible',
    hidden: false,
    addEventListener(ev, fn) { docListeners.set(ev, fn); },
    removeEventListener(ev) { docListeners.delete(ev); },
  };
  const reasons = [];
  const detach = mgr.attachLifecycle(fakeWin, fakeDoc, {
    onFlushAndPause: (reason) => reasons.push(reason),
  });
  fakeDoc.hidden = true;
  docListeners.get('visibilitychange')();
  winListeners.get('blur')();
  winListeners.get('pagehide')();
  assert.deepEqual(reasons, ['visibilitychange', 'blur', 'pagehide']);
  detach();
});

// ============================================================================
// Wave-7 Regression Tests (W6-P-N02, W6-S3-01, W6-S3-02, W6-S3-03)
// ============================================================================

test('W6-S3-01 (CD-WF6-27): Assisted solves (Hint-Apply, Auto-Check, Proofread, Pure Auto-Prune) and Primer #513 never overwrite bestTimesMs', () => {
  let now = Date.UTC(2026, 11, 4, 19, 0, 0);
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => now });

  // 1. Clean unassisted Classic Easy Daily at 60s sets official bestTimesMs.easy = 60000
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const c0 = findFirstEmptyCell(game.getState());
  const sol0 = solveMvr(game.getState().givens, 'classic');
  game.placeDigit(c0, sol0[c0]);
  now += 60000;
  const cleanComp = game.solveActiveDirectlyForTest();
  assert.equal(cleanComp.cleanInk, true);
  assert.equal(game.getState().ledgers.classic.bestTimesMs.easy, 60000);

  // 2. Faster Free Classic Easy solved with Stage-3 Hint-Apply (5s) must NOT overwrite 60s Best Time
  game.openFreeIssue({ mode: 'classic', tier: 'easy', confirmed: true });
  game.requestHint();
  game.advanceHintToExplain();
  game.applyActiveHint();
  now += 5000;
  const hintComp = game.solveActiveDirectlyForTest();
  assert.equal(hintComp.cleanInk, false);
  assert.equal(game.getState().ledgers.classic.totalSolves, 2);
  assert.equal(game.getState().ledgers.classic.bestTimesMs.easy, 60000, 'Hint-assisted solve must not overwrite bestTimesMs');

  // 3. Free Classic Hard solved with Auto-Check (8s) must NOT write bestTimesMs.hard
  game.openFreeIssue({ mode: 'classic', tier: 'hard', confirmed: true });
  game.setPrefs({ autoCheck: true });
  const cH = findFirstEmptyCell(game.getState());
  const solH = solveMvr(game.getState().givens, 'classic');
  game.placeDigit(cH, solH[cH]);
  now += 8000;
  game.solveActiveDirectlyForTest();
  assert.equal(game.getState().ledgers.classic.bestTimesMs.hard, null, 'Auto-Check solve must not set bestTimesMs');
  game.setPrefs({ autoCheck: false });

  // 4. Free Classic Medium solved with Editorial Proofread (10s) must NOT write bestTimesMs.medium
  game.openFreeIssue({ mode: 'classic', tier: 'medium', confirmed: true });
  game.proofreadBoard({ confirmed: true });
  now += 10000;
  game.solveActiveDirectlyForTest();
  assert.equal(game.getState().ledgers.classic.bestTimesMs.medium, null, 'Proofread solve must not set bestTimesMs');

  // 5. Pure Newsprint Stage-0B Auto-Prune (W6-S3-02) must NOT write bestTimesMs.expert
  game.setPrefs({ pureNewsprint: true });
  game.openFreeIssue({ mode: 'classic', tier: 'expert', confirmed: true });
  const stExp = game.getState();
  const nextExp = findNextStep(stExp.grid, 'classic');
  assert.ok(nextExp !== null);
  const cExp = [
    ...(nextExp.proofCells || []),
    ...(nextExp.placements || []).map((p) => p.cell),
    ...(nextExp.eliminations || []).map((e) => e.cell),
  ].find((c) => stExp.grid[c] === 0);
  assert.ok(cExp >= 0);
  const blkD = stExp.givens[PEERS_CLASSIC[cExp].find((p) => stExp.givens[p] !== 0)];
  game.toggleNote(cExp, blkD);
  assert.equal(game.requestHint().confirmation?.kind, 'hint_pure_newsprint');
  assert.equal(game.confirmPendingAction().hint.stage0Kind, 'stale_notes');
  game.applyActiveHint();
  now += 6000;
  game.solveActiveDirectlyForTest();
  assert.equal(game.getState().ledgers.classic.bestTimesMs.expert, null, 'Pure Newsprint Auto-Prune solve must not set bestTimesMs');
  game.setPrefs({ pureNewsprint: false });

  // 6. Clean Alpha Fault Primer (#513) in 4s credits veinSolves + Clipping, NEVER sets vein.bestTimesMs.easy
  game.openIntroAlpha({ confirmed: true });
  const solIntro = solveMvr(game.getState().givens, 'vein');
  game.placeDigit(M_ALPHA_CENTER_CELL, solIntro[M_ALPHA_CENTER_CELL]);
  now += 4000;
  const introComp = game.solveActiveDirectlyForTest();
  assert.equal(introComp.cleanInk, true);
  assert.equal(game.getState().ledgers.vein.veinSolves, 1);
  assert.equal(game.getState().ledgers.vein.bestTimesMs.easy, null, 'Primer #513 must never record vein.bestTimesMs.easy');

  // 7. Clean unassisted Thermal Vein Easy Daily in 45s DOES record vein.bestTimesMs.easy = 45000
  game.openDaily({ mode: 'vein', tier: 'easy' });
  const cV = findFirstEmptyCell(game.getState());
  const solV = solveMvr(game.getState().givens, 'vein');
  game.placeDigit(cV, solV[cV]);
  now += 45000;
  game.solveActiveDirectlyForTest();
  assert.equal(game.getState().ledgers.vein.bestTimesMs.easy, 45000);
});

test('W6-S3-03 (CD-WF6-27): restartIssue() resets per-attempt assist counters and re-syncs relaxedTouched while preserving anti-laundering flags', () => {
  // Case A: Relaxed -> disable Relaxed -> restartIssue() unlocks timer on restarted board
  let now = Date.UTC(2026, 11, 4, 20, 0, 0);
  const gA = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => now });
  gA.setPrefs({ relaxedDefault: true });
  gA.openDaily({ mode: 'classic', tier: 'easy' });
  const cA = findFirstEmptyCell(gA.getState());
  const solA = solveMvr(gA.getState().givens, 'classic');
  gA.placeDigit(cA, solA[cA]);
  now += 5000;
  assert.equal(gA.getState().relaxedTouched, true);
  assert.equal(gA.getState().elapsedMs, 0);

  gA.setPrefs({ relaxedDefault: false });
  assert.equal(gA.getState().relaxedTouched, true, 'Mid-run untoggling Relaxed keeps current attempt relaxed');
  gA.restartIssue({ confirmed: true });
  assert.equal(gA.getState().relaxedTouched, false, 'restartIssue() must re-sync relaxedTouched to current prefs.relaxedDefault');
  assert.equal(gA.getState().restarted, true);
  assert.equal(gA.getState().cleanInkEligible, false);
  gA.placeDigit(cA, solA[cA]);
  assert.equal(gA.getState().timerRunning, true, 'Restarted Timed board must start wall-clock timer on Move 1');
  now += 3200;
  assert.equal(gA.getState().elapsedMs, 3200);

  // Case B: Restarting an assisted solved issue clears hintsUsed/nudgesUsed/proofreadCount for clean Practice Replay
  const gB = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => now });
  gB.openDaily({ mode: 'classic', tier: 'medium' });
  const idB = gB.getState().puzzleInstanceId;
  gB.requestHint();
  gB.advanceHintToExplain();
  gB.applyActiveHint();
  gB.proofreadBoard({ confirmed: true });
  assert.ok(gB.getState().nudgesUsed >= 1 && gB.getState().hintsUsed >= 1 && gB.getState().proofreadCount >= 1);
  gB.solveActiveDirectlyForTest();

  gB.restartIssue({ confirmed: true });
  assert.equal(gB.getState().hintsUsed, 0, 'restartIssue() must reset hintsUsed');
  assert.equal(gB.getState().nudgesUsed, 0, 'restartIssue() must reset nudgesUsed');
  assert.equal(gB.getState().proofreadCount, 0, 'restartIssue() must reset proofreadCount');
  assert.equal(gB.getState().attemptFlags[idB].everRestarted, true, 'attemptFlags.everRestarted must stay latched');
  assert.equal(gB.getState().attemptFlags[idB].everAssisted, true, 'attemptFlags.everAssisted must stay latched');

  const replayComp = gB.solveActiveDirectlyForTest();
  assert.equal(replayComp.practiceReplay, true);
  assert.equal(replayComp.cleanInk, false, 'Anti-laundering keeps cleanInk=false on restarted replay');
  assert.equal(replayComp.restarted, true);
  assert.equal(replayComp.hintsUsed, 0, 'Clean Practice Replay Share Card reports 0 hintsUsed');
  assert.equal(replayComp.nudgesUsed, 0, 'Clean Practice Replay Share Card reports 0 nudgesUsed');
  assert.equal(replayComp.proofreadCount, 0, 'Clean Practice Replay Share Card reports 0 proofreadCount');
});

test('W6-P-N02 (CD-WF6-26): syncAutoCheckErrors() maintains proofreadErrors across Undo/Redo, Erase+Undo, Slot Switch, Cold Reload, StorageEvent & Tab Conflict', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 4, 21, 0, 0);
  const game = createGameState({ storage, dateKey: '2026-12-04', tabId: 'tab-1', nowFn: () => now });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');
  const c0 = findFirstEmptyCell(st0);
  const wrongD = (sol[c0] % 9) + 1;

  // Enable Auto-Check and place a wrong digit -> caret = 1
  game.setPrefs({ autoCheck: true });
  game.placeDigit(c0, wrongD);
  assert.equal(game.getState().proofreadErrors[c0], 1);

  // 1. Undo then Redo restores caret = 1
  game.undo();
  assert.equal(game.getState().grid[c0], 0);
  assert.equal(game.getState().proofreadErrors[c0], 0);
  game.redo();
  assert.equal(game.getState().grid[c0], wrongD);
  assert.equal(game.getState().proofreadErrors[c0], 1, 'Redo under Auto-Check must restore error caret');

  // 2. Erase then Undo restores caret = 1
  game.eraseCell(c0);
  assert.equal(game.getState().grid[c0], 0);
  assert.equal(game.getState().proofreadErrors[c0], 0);
  game.undo();
  assert.equal(game.getState().grid[c0], wrongD);
  assert.equal(game.getState().proofreadErrors[c0], 1, 'Undo after Erase under Auto-Check must restore error caret');

  // 3. Switch to Slot 1 (Vein Daily) and return to Slot 0 -> caret = 1 restored cleanly
  game.openDaily({ mode: 'vein', tier: 'easy' });
  assert.ok(game.getState().proofreadErrors.every((v) => v === 0));
  game.switchToSlot(SLOT_CLASSIC_DAILY);
  assert.equal(game.getState().grid[c0], wrongD);
  assert.equal(game.getState().proofreadErrors[c0], 1, 'Switching back to draft slot under Auto-Check must hydrate error caret');

  // 4. Cold reload from localStorage hydrates error caret immediately & on enterDesk() with 0 storage writes
  let reloadWrites = 0;
  const spyStorage = {
    getItem: (k) => storage.getItem(k),
    setItem: (k, v) => { reloadWrites += 1; storage.setItem(k, v); },
    removeItem: (k) => storage.removeItem(k),
  };
  const reloaded = createGameState({ storage: spyStorage, dateKey: '2026-12-04', tabId: 'tab-2', nowFn: () => now });
  assert.equal(reloaded.getState().grid[c0], wrongD);
  assert.equal(reloaded.getState().proofreadErrors[c0], 1, 'Cold reload with Auto-Check ON must hydrate error caret');
  reloaded.enterDesk();
  assert.equal(reloaded.getState().proofreadErrors[c0], 1, 'enterDesk() keeps Auto-Check error caret hydrated');
  assert.equal(reloadWrites, 0, 'Cold reload + enterDesk() must perform 0 localStorage writes');

  // 5. Cross-tab storage event & resolveTabConflict hydrate Auto-Check carets cleanly
  const otherTab = createGameState({ storage, dateKey: '2026-12-04', tabId: 'tab-other', nowFn: () => (now += 1000) });
  let c1 = -1;
  for (let i = c0 + 1; i < 81; i++) {
    if (st0.givens[i] === 0) { c1 = i; break; }
  }
  const wrongD1 = (sol[c1] % 9) + 1;
  otherTab.placeDigit(c1, wrongD1);
  const rawFromOther = storage.getItem(SAVE_KEY);
  const evRes = game.handleStorageEvent({ key: SAVE_KEY, newValue: rawFromOther });
  assert.equal(evRes.kind, 'tab_conflict');
  assert.equal(game.getState().proofreadErrors[c0], 1, 'StorageEvent keeps local wrong caret hydrated before conflict resolution');
  game.resolveTabConflict('load_latest');
  assert.equal(game.getState().proofreadErrors[c0], 1, 'resolveTabConflict(load_latest) preserves first wrong caret');
  assert.equal(game.getState().proofreadErrors[c1], 1, 'resolveTabConflict(load_latest) hydrates remote wrong caret');
});

// ============================================================================
// Wave-8 Regression Tests (W6-P-N01, W6-P-N03, W6-S3-03, W6-S3-07)
// ============================================================================

test('W6-P-N01 (CD-WF6-32): Expired Daily currentStreak resets live to 0 on reload, date rollover & Free/Primer solves without altering bestStreak', () => {
  const storage = createMemoryStorage();
  const g1 = createGameState({ storage, dateKey: '2026-12-01' });

  // Solve both Classic Daily & Vein Daily on 2026-12-01 -> 1-day streak on both ledgers
  g1.openDaily({ mode: 'classic', tier: 'easy' });
  g1.solveActiveDirectlyForTest();
  g1.openDaily({ mode: 'vein', tier: 'easy' });
  g1.solveActiveDirectlyForTest();
  assert.equal(g1.getState().ledgers.classic.currentStreak, 1);
  assert.equal(g1.getState().ledgers.classic.bestStreak, 1);
  assert.equal(g1.getState().ledgers.vein.currentStreak, 1);
  assert.equal(g1.getState().ledgers.vein.bestStreak, 1);

  // Next day (1-day gap: 2026-12-02) -> streak stays alive at 1
  const gNextDay = createGameState({ storage, dateKey: '2026-12-02' });
  assert.equal(gNextDay.getState().ledgers.classic.currentStreak, 1);
  assert.equal(gNextDay.getState().ledgers.vein.currentStreak, 1);

  // Skip >= 2 calendar days (reload on 2026-12-05) -> live currentStreak === 0 with 0 storage writes & preserved bestStreak
  let reloadWrites = 0;
  const spyStorage = {
    getItem: (k) => storage.getItem(k),
    setItem: (k, v) => { reloadWrites += 1; storage.setItem(k, v); },
    removeItem: (k) => storage.removeItem(k),
  };
  const gSkipped = createGameState({ storage: spyStorage, dateKey: '2026-12-05' });
  assert.equal(gSkipped.getState().ledgers.classic.currentStreak, 0, 'Expired Classic streak must report 0 on reload');
  assert.equal(gSkipped.getState().ledgers.classic.bestStreak, 1, 'bestStreak must stay preserved');
  assert.equal(gSkipped.getState().ledgers.vein.currentStreak, 0, 'Expired Vein streak must report 0 on reload');
  assert.equal(gSkipped.getState().ledgers.vein.bestStreak, 1, 'Vein bestStreak must stay preserved');
  assert.equal(reloadWrites, 0, 'Live streak sync on reload must perform 0 localStorage writes');

  // Solving a Free Classic issue and Alpha Fault Primer (#513) after skip keeps currentStreak === 0 on both ledgers
  const gFree = createGameState({ storage, dateKey: '2026-12-05' });
  gFree.openFreeIssue({ mode: 'classic', tier: 'easy', confirmed: true });
  gFree.solveActiveDirectlyForTest();
  assert.equal(gFree.getState().ledgers.classic.currentStreak, 0, 'Free Classic solve must not revive expired Daily streak');
  assert.equal(gFree.getState().ledgers.classic.bestStreak, 1);

  gFree.openIntroAlpha({ confirmed: true });
  gFree.solveActiveDirectlyForTest();
  assert.equal(gFree.getState().ledgers.vein.currentStreak, 0, 'Primer #513 solve must not revive expired Daily streak');
  assert.equal(gFree.getState().ledgers.vein.bestStreak, 1);

  // Mid-session date rollover via setDateKey() immediately resets expired streak while keeping bestStreak
  const gRoll = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-01' });
  gRoll.openDaily({ mode: 'classic', tier: 'easy' });
  gRoll.solveActiveDirectlyForTest();
  assert.equal(gRoll.getState().ledgers.classic.currentStreak, 1);
  gRoll.setDateKey('2026-12-03');
  assert.equal(gRoll.getState().ledgers.classic.currentStreak, 0, 'Date rollover >=2d must reset live currentStreak');
  assert.equal(gRoll.getState().ledgers.classic.bestStreak, 1, 'Date rollover must never alter bestStreak');
});

test('W6-P-N03 (CD-WF6-32): Toggling Pure Newsprint ON or Auto-Check OFF dismisses stale PROOFREAD_ERRORS dock and clearMarkedErrors recovers defensively', () => {
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');
  const c = findFirstEmptyCell(st0);
  const wrongD = (sol[c] % 9) + 1;

  // Subcase A: PROOFREAD_ERRORS open -> enable Pure Newsprint -> clears carets AND dismisses consultDock to IDLE
  game.placeDigit(c, wrongD);
  const pr1 = game.proofreadBoard({ confirmed: true });
  assert.equal(pr1.ok, true);
  assert.equal(game.getState().consultDock.kind, 'PROOFREAD_ERRORS');
  assert.equal(game.getState().proofreadErrors[c], 1);

  game.setPrefs({ pureNewsprint: true });
  assert.ok(game.getState().proofreadErrors.every((v) => v === 0));
  assert.equal(game.getState().consultDock.kind, 'IDLE', 'Enabling Pure Newsprint must dismiss stale PROOFREAD_ERRORS dock');

  // Subcase B: PROOFREAD_ERRORS open -> disable Auto-Check -> clears carets AND dismisses consultDock to IDLE
  game.setPrefs({ pureNewsprint: false, autoCheck: true });
  game.proofreadBoard({ confirmed: true });
  assert.equal(game.getState().consultDock.kind, 'PROOFREAD_ERRORS');
  assert.equal(game.getState().proofreadErrors[c], 1);

  game.setPrefs({ autoCheck: false });
  assert.ok(game.getState().proofreadErrors.every((v) => v === 0));
  assert.equal(game.getState().consultDock.kind, 'IDLE', 'Disabling Auto-Check must dismiss stale PROOFREAD_ERRORS dock');

  // Subcase C: Defensive clearMarkedErrors() when PROOFREAD_ERRORS has 0 marked errors
  game.proofreadBoard({ confirmed: true });
  assert.equal(game.getState().consultDock.kind, 'PROOFREAD_ERRORS');
  const cleared = game.clearMarkedErrors();
  assert.equal(cleared.ok, true);
  assert.equal(game.getState().consultDock.kind, 'IDLE');
  const again = game.clearMarkedErrors();
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'no_marked_errors');
  assert.equal(game.getState().consultDock.kind, 'IDLE');
});

test('W6-S3-03 (CD-WF6-32): Move-0 Pure Newsprint requestHint requires inline confirmation before waiving seals or arming timer', () => {
  let now = Date.UTC(2026, 11, 4, 22, 0, 0);
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => now });
  game.setPrefs({ pureNewsprint: true });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const id = game.getState().puzzleInstanceId;

  // Move-0 requestHint() pauses for inline confirmation without waiving seals or arming clock
  const req = game.requestHint();
  assert.equal(req.ok, false);
  assert.equal(req.needsConfirmation, true);
  assert.equal(req.confirmation.kind, 'hint_pure_newsprint');
  assert.equal(req.confirmation.keepLabel, 'Keep Pure');
  assert.equal(req.confirmation.confirmLabel, 'Show Hint');
  assert.match(req.confirmation.message, /Smart Hint.*Pure Newsprint.*Clean Ink/i);

  now += 5000;
  assert.equal(game.getState().cleanInkEligible, true, 'Unconfirmed Hint must preserve Clean Ink');
  assert.equal(game.getState().pureNewsprintEligible, true, 'Unconfirmed Hint must preserve Pure Newsprint');
  assert.equal(game.getState().firstMoveArmed, false, 'Unconfirmed Move-0 Hint must not arm clock');
  assert.equal(game.getState().elapsedMs, 0);
  assert.equal(game.getState().nudgesUsed, 0);
  assert.equal(game.getState().attemptFlags[id], undefined);

  // Cancelling preserves all seals and clock
  assert.equal(game.cancelPendingAction().cancelled, true);
  assert.equal(game.getState().pendingConfirmation, null);
  assert.equal(game.getState().cleanInkEligible, true);
  assert.equal(game.getState().pureNewsprintEligible, true);

  // Confirming opens Stage-1, arms clock, forfeits seals & latches everAssisted
  assert.equal(game.requestHint().needsConfirmation, true);
  const confirmed = game.confirmPendingAction();
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.stage, 1);
  assert.equal(confirmed.cleanInkSafe, false);
  assert.equal(game.getState().cleanInkEligible, false);
  assert.equal(game.getState().pureNewsprintEligible, false);
  assert.equal(game.getState().firstMoveArmed, true);
  assert.equal(game.getState().nudgesUsed, 1);
  assert.equal(game.getState().attemptFlags[id].everAssisted, true);
  now += 2500;
  assert.equal(game.getState().elapsedMs, 2500);

  // Subsequent hints after already assisted do NOT re-prompt confirmation
  game.dismissConsultDock();
  const second = game.requestHint();
  assert.equal(second.ok, true);
  assert.equal(second.stage, 1);
});

test('W6-S3-07 (CD-WF6-32): Pure Newsprint with Conflict-First ON suppresses house_sweep and vein_sweep while keeping Conflict-First detection active', () => {
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.setPrefs({ pureNewsprint: true, conflictFirst: true });
  assert.equal(game.getState().prefs.pureNewsprint, true);
  assert.equal(game.getState().prefs.conflictFirst, true);

  game.openDaily({ mode: 'vein', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'vein');

  // Complete all empty M_alpha cells -> zero vein_sweep or house_sweep events!
  const veinEmpties = M_ALPHA_CELLS_SORTED.filter((c) => st0.givens[c] === 0);
  for (const c of veinEmpties) {
    const r = game.placeDigit(c, sol[c]);
    assert.equal(r.events.some((e) => e.type === 'vein_sweep' || e.type === 'house_sweep'), false, 'Pure Newsprint + Conflict-First ON must suppress house/vein sweeps');
  }
  assert.equal(game.getState().veinProgress, 9);

  // Complete an entire Classic Row as well -> zero house_sweep events!
  const row0Empties = Array.from(HOUSES[0].cells).filter((c) => game.getState().grid[c] === 0);
  for (const c of row0Empties) {
    const r = game.placeDigit(c, sol[c]);
    assert.equal(r.events.some((e) => e.type === 'house_sweep' || e.type === 'vein_sweep'), false, 'Pure Newsprint + Conflict-First ON must suppress Classic house_sweep');
  }

  // Conflict-First duplicate detection stays active independently (OQ-WF1-03)
  const dupTarget = game.getState().grid.findIndex((v) => v === 0);
  assert.ok(dupTarget >= 0);
  const peerWithDigit = PEERS_CLASSIC[dupTarget].find((p) => game.getState().grid[p] !== 0);
  const dupD = game.getState().grid[peerWithDigit];
  game.placeDigit(dupTarget, dupD);
  assert.equal(game.getState().conflicts[dupTarget], 1, 'Conflict-First duplicate detection remains active inside Pure Newsprint');
  assert.ok(game.getState().conflictPairs.length >= 1);
});

// ============================================================================
// Wave-9 Regression Tests (W6-S3-01, W6-S3-03, W6-S3-06, W6-S3-02, W6-S2-06,
//                          W6-S1-06, W6-S6-04)
// ============================================================================

test('W6-S3-01 (CD-WF6-37): Atomic ui.pendingConfirmation cleanup across gameplay, Hint/Proofread, Pure toggle, selective cancel & solve', () => {
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');
  const empties = [];
  for (let i = 0; i < 81; i++) if (st0.givens[i] === 0) empties.push(i);
  const [c0, c1] = empties;

  // Case 1: rewindToLastClean({ confirmed: false }) -> placeDigit -> requestHint must NOT stay wedged on rewind_clean
  game.placeDigit(c0, (sol[c0] % 9) + 1);
  const rwReq = game.rewindToLastClean({ confirmed: false });
  assert.equal(rwReq.needsConfirmation, true);
  assert.equal(game.getState().pendingConfirmation?.kind, 'rewind_clean');

  // Selective cancelPendingAction(['overwrite_slot', 'restart_issue']) must NOT clear desk-scoped rewind_clean
  assert.equal(game.cancelPendingAction(['overwrite_slot', 'restart_issue']).cancelled, false);
  assert.equal(game.getState().pendingConfirmation?.kind, 'rewind_clean');

  // Continuing to play clears rewind_clean via clearConsult(), and requestHint opens live HINT_A unmasked
  game.placeDigit(c1, sol[c1]);
  assert.equal(game.getState().pendingConfirmation, null, 'placeDigit must clear desk-scoped rewind_clean');
  const hRes = game.requestHint();
  assert.equal(hRes.ok, true);
  assert.equal(game.getState().consultDock.kind, 'HINT_A');
  assert.equal(game.getState().pendingConfirmation, null);

  // Direct requestHint() / proofreadBoard() / dismissConsultDock() also clear stale rewind_clean without prior placeDigit
  game.rewindToLastClean({ confirmed: false });
  assert.equal(game.getState().pendingConfirmation?.kind, 'rewind_clean');
  assert.equal(game.requestHint().ok, true);
  assert.equal(game.getState().pendingConfirmation, null, 'non-pending requestHint must clear rewind_clean');

  game.rewindToLastClean({ confirmed: false });
  assert.equal(game.getState().pendingConfirmation?.kind, 'rewind_clean');
  assert.equal(game.proofreadBoard({ confirmed: true }).ok, true);
  assert.equal(game.getState().pendingConfirmation, null, 'non-pending proofreadBoard must clear rewind_clean');

  game.rewindToLastClean({ confirmed: false });
  assert.equal(game.getState().pendingConfirmation?.kind, 'rewind_clean');
  game.dismissConsultDock();
  assert.equal(game.getState().pendingConfirmation, null, 'dismissConsultDock must clear rewind_clean');

  // Case 2: openDaily overwrite confirm -> solveActiveDirectlyForTest clears overwrite_slot on solved Keepsake
  const ov = game.openDaily({ mode: 'classic', tier: 'medium' });
  assert.equal(ov.needsConfirmation, true);
  assert.equal(game.getState().pendingConfirmation?.kind, 'overwrite_slot');
  assert.equal(game.cancelPendingAction(['overwrite_slot', 'restart_issue']).cancelled, true);
  assert.equal(game.getState().pendingConfirmation, null);

  // Trigger overwrite_slot again and solve directly -> finalizeCompletion clears ALL pendingConfirmation
  assert.equal(game.openDaily({ mode: 'classic', tier: 'medium' }).needsConfirmation, true);
  assert.equal(game.getState().pendingConfirmation?.kind, 'overwrite_slot');
  const comp = game.solveActiveDirectlyForTest();
  assert.ok(comp !== null);
  assert.equal(game.getState().solved, true);
  assert.equal(game.getState().pendingConfirmation, null, 'finalizeCompletion must clear stale overwrite_slot on solved Keepsake');

  // Case 3: setPrefs({ pureNewsprint: false }) clears hint_pure_newsprint & proofread_pure_newsprint
  const gPure = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gPure.setPrefs({ pureNewsprint: true });
  gPure.openDaily({ mode: 'classic', tier: 'easy' });
  assert.equal(gPure.requestHint().confirmation?.kind, 'hint_pure_newsprint');
  gPure.setPrefs({ pureNewsprint: false });
  assert.equal(gPure.getState().pendingConfirmation, null, 'Disabling Pure Newsprint clears hint_pure_newsprint');

  gPure.openFreeIssue({ mode: 'classic', tier: 'easy', confirmed: true });
  gPure.setPrefs({ pureNewsprint: true });
  assert.equal(gPure.proofreadBoard().confirmation?.kind, 'proofread_pure_newsprint');
  gPure.setPrefs({ pureNewsprint: false });
  assert.equal(gPure.getState().pendingConfirmation, null, 'Disabling Pure Newsprint clears proofread_pure_newsprint');
});

test('W6-S3-03: Pure Newsprint Stage-0B Auto-Prune marks affected boxEvents=2, increments hintsUsed, and matches Share Card', () => {
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.setPrefs({ pureNewsprint: true });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st = game.getState();
  const nextStep = findNextStep(st.grid, 'classic');
  assert.ok(nextStep !== null);
  const scopeCell = [
    ...(nextStep.proofCells || []),
    ...(nextStep.placements || []).map((p) => p.cell),
    ...(nextStep.eliminations || []).map((e) => e.cell),
  ].find((c) => st.grid[c] === 0);
  assert.ok(scopeCell >= 0);
  const peerGiven = PEERS_CLASSIC[scopeCell].find((p) => st.givens[p] !== 0);
  const blockedD = st.givens[peerGiven];

  assert.equal(game.toggleNote(scopeCell, blockedD).ok, true);
  const gate = game.requestHint();
  assert.equal(gate.needsConfirmation, true);
  assert.equal(gate.confirmation.kind, 'hint_pure_newsprint');
  const h = game.confirmPendingAction();
  assert.equal(h.stage, 0);
  assert.equal(h.cleanInkSafe, false);
  assert.equal(h.hint.stage0Kind, 'stale_notes');
  assert.equal(game.getState().nudgesUsed, 1);
  assert.equal(game.getState().boxEvents[CELL_BOX[scopeCell]], 2, 'Confirmed stale-note coordinate reveal marks affected box Assisted (2)');

  const ap = game.applyActiveHint();
  assert.equal(ap.ok, true);
  assert.equal(ap.assisted, true);
  assert.equal(game.getState().hintsUsed, 1, 'Pure Newsprint Auto-Prune must record hintsUsed >= 1');
  assert.equal(game.getState().boxEvents[CELL_BOX[scopeCell]], 2, 'Affected box stays marked Assisted (2)');

  // Undo restores pruned manual note while preserving Assisted (2) from the confirmed coordinate reveal; Redo re-prunes
  game.undo();
  assert.equal(game.getState().manualNotes[scopeCell], DIGIT_BIT[blockedD]);
  assert.equal(game.getState().boxEvents[CELL_BOX[scopeCell]], 2);
  game.redo();
  assert.equal(game.getState().manualNotes[scopeCell], 0);
  assert.equal(game.getState().boxEvents[CELL_BOX[scopeCell]], 2);

  // Completing the puzzle produces a truthful Share Card: 'Assisted · Nudges: 1 · Hints: 1' with >=1 '◪' box (never 9/9 Clean)
  game.solveActiveDirectlyForTest();
  const card = buildOfflineShareCard(game.getState());
  assert.match(card, /Assisted/);
  assert.match(card, /Nudges: 1/);
  assert.match(card, /Hints: 1/);
  assert.ok(card.includes('◪'), `Share card must mark pruned box with ◪ Assisted square:\n${card}`);
});

test('W6-S3-06: rewindToLastClean() computes actual changed cell count (1 clean + 1 wrong + 5 edit/undo cycles -> movesDelta === 1)', () => {
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol = solveMvr(st0.givens, 'classic');
  const empties = [];
  for (let i = 0; i < 81; i++) if (st0.givens[i] === 0) empties.push(i);
  const [cClean, cWrong, cExplore] = empties;

  // 1 clean move -> clean snapshot at moveCount 1
  game.placeDigit(cClean, sol[cClean]);
  // 1 wrong move -> clean snapshot freezes at moveCount 1
  game.placeDigit(cWrong, (sol[cWrong] % 9) + 1);
  // 5 exploratory edit + Undo cycles on cExplore (inflates monotonic moveCount by +5 while leaving cExplore unchanged!)
  for (let k = 0; k < 5; k++) {
    game.placeDigit(cExplore, ((k % 9) + 1));
    assert.equal(game.undo().ok, true);
  }
  assert.equal(game.getState().moveCount, 7, 'Monotonic moveCount advanced across exploratory edits');

  const pr = game.proofreadBoard({ confirmed: true });
  assert.equal(pr.rewindDeltaMoves, 1, 'proofreadBoard rewindDeltaMoves reports 1 changed cell (not 6)');

  const req = game.rewindToLastClean({ confirmed: false });
  assert.equal(req.needsConfirmation, true);
  assert.equal(req.confirmation.movesDelta, 1, 'W6-S3-06: movesDelta must be 1, not 6');
  assert.match(req.confirmation.message, /^Rewind 1 move back to your last error-free board state\?$/);

  const done = game.confirmPendingAction();
  assert.equal(done.ok, true);
  assert.equal(done.movesDelta, 1);
  assert.equal(game.getState().grid[cClean], sol[cClean]);
  assert.equal(game.getState().grid[cWrong], 0);
});

test('W6-S3-02: Alpha Fault Primer #513 Move-0 state.requestHint() surfaces (4,4) full_house_vein immediately', () => {
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.openIntroAlpha();
  assert.equal(game.getState().isIntroSeed, true);
  assert.equal(game.getState().selectedCell, M_ALPHA_CENTER_CELL);
  const h = game.requestHint();
  assert.equal(h.ok, true);
  assert.equal(h.stage, 1);
  assert.equal(h.hint.technique, 'full_house_vein');
  assert.equal(h.hint.placements[0].cell, M_ALPHA_CENTER_CELL);
});

test('W6-S2-06: Monotonic ledger.solvedTiers persists Relaxed/Assisted Free Medium+ solves across Slot-3 rotation, reload, legacy migration & two-tab union', () => {
  const storage = createMemoryStorage();
  const game = createGameState({ storage, dateKey: '2026-12-04' });

  // 1. Relaxed Free Classic Medium solve -> solvedTiers.medium=true while bestTimesMs.medium stays null (CD-WF6-27)
  game.setPrefs({ relaxedDefault: true });
  game.openFreeIssue({ mode: 'classic', tier: 'medium' });
  const cMed = game.solveActiveDirectlyForTest();
  assert.equal(cMed.relaxed, true);
  assert.equal(game.getState().ledgers.classic.solvedTiers.medium, true);
  assert.equal(game.getState().ledgers.classic.bestTimesMs.medium, null, 'CD-WF6-27: Relaxed solve must not record bestTimesMs');

  // 2. Rotate Slot 3 to Assisted Free Vein Hard solve -> solvedTiers.hard=true while Classic Medium stays remembered!
  game.setPrefs({ relaxedDefault: false });
  game.openFreeIssue({ mode: 'vein', tier: 'hard', confirmed: true });
  game.requestHint();
  game.solveActiveDirectlyForTest();
  assert.equal(game.getState().ledgers.vein.solvedTiers.hard, true);
  assert.equal(game.getState().ledgers.vein.bestTimesMs.hard, null, 'CD-WF6-27: Assisted solve must not record bestTimesMs');

  // 3. Rotate Slot 3 again to Alpha Fault Primer (#513) & reload from storage -> both solvedTiers survive!
  game.openIntroAlpha({ confirmed: true });
  const reloaded = createGameState({ storage, dateKey: '2026-12-04' });
  assert.equal(reloaded.getState().ledgers.classic.solvedTiers.medium, true, 'Classic Medium solvedTier survives Slot-3 rotation & reload');
  assert.equal(reloaded.getState().ledgers.vein.solvedTiers.hard, true, 'Vein Hard solvedTier survives Slot-3 rotation & reload');
  assert.equal(reloaded.getState().ledgers.classic.solvedTiers.hard, false);

  // 4. Two-tab union merge ORs solvedTiers monotonically across tabs
  const docA = createEmptySave('tab-a', 1000);
  docA.ledgers.classic.solvedTiers.medium = true;
  const docB = createEmptySave('tab-b', 2000);
  docB.ledgers.vein.solvedTiers.expert = true;
  const merged = unionMergeSaves(docA, docB);
  assert.equal(merged.ledgers.classic.solvedTiers.medium, true);
  assert.equal(merged.ledgers.vein.solvedTiers.expert, true);

  // 5. Legacy save missing solvedTiers back-derives from bestTimesMs, dailyCompleted & solved Slot-3
  const legacyStore = createMemoryStorage();
  const legacy = createEmptySave('legacy-tab', 1700000000000);
  delete legacy.ledgers.classic.solvedTiers;
  delete legacy.ledgers.vein.solvedTiers;
  legacy.ledgers.classic.bestTimesMs.hard = 180000;
  legacy.ledgers.vein.dailyCompleted['2026-12-04'] = { expert: { completedAt: 1700000000000, elapsedMs: null } };
  legacy.slots[SLOT_FREE_OR_INTRO] = makeFakeSlot({
    puzzleInstanceId: 'free:classic:medium:1', mode: 'classic', tier: 'medium', dateKey: null, solved: true,
  });
  legacyStore.setItem(SAVE_KEY, JSON.stringify(legacy));
  const migrated = createGameState({ storage: legacyStore, dateKey: '2026-12-04' });
  assert.equal(migrated.getState().ledgers.classic.solvedTiers.hard, true);
  assert.equal(migrated.getState().ledgers.classic.solvedTiers.medium, true);
  assert.equal(migrated.getState().ledgers.vein.solvedTiers.expert, true);
});

test('W6-S1-06: Founding-year Almanac Volume uses inclusive offset (1924 = VOL. I, 2026 = VOL. CIII)', () => {
  const vol1 = getAlmanacIssueMeta('1924-01-01');
  assert.equal(vol1.volumeNumber, 1);
  assert.equal(vol1.volume, 'VOL. I');
  const vol2026 = getAlmanacIssueMeta('2026-12-04');
  assert.equal(vol2026.volumeNumber, 103);
  assert.equal(vol2026.volume, 'VOL. CIII');
  assert.match(vol2026.earLine, /Est\. 1924 · VOL\. CIII · NO\. 338 · Dec 4/);
});

test('W6-S6-04 (CD-WF6-40): QuotaExceededError surfaces persistent banner & cross-tab Clear All Data (newValue === null) clears without resurrection', () => {
  // Part A1: QuotaExceededError exhausted on active slot -> sets quotaExceeded & persistent bannerMessage
  const quotaStore = createMemoryStorage({ maxBytes: 10 });
  const gQuota = createGameState({ storage: quotaStore, dateKey: '2026-12-04' });
  gQuota.openDaily({ mode: 'classic', tier: 'easy' });
  assert.equal(gQuota.getState().saveStatus.quotaExceeded, true);
  assert.equal(gQuota.getState().saveStatus.bannerMessage, QUOTA_EXCEEDED_BANNER);

  // Freeing storage & saving again clears quotaExceeded & bannerMessage
  quotaStore.setMaxBytes(Infinity);
  const cQ = findFirstEmptyCell(gQuota.getState());
  gQuota.placeDigit(cQ, 1);
  assert.equal(gQuota.getState().saveStatus.quotaExceeded, false);
  assert.equal(gQuota.getState().saveStatus.bannerMessage, null);

  // Part A2: 0-byte QuotaExceededError on Cover (no active slot -> Tier 3 exhausted) still reports quota_exceeded & banner
  const coverQuotaStore = createMemoryStorage({ maxBytes: 0 });
  const mgrCoverQuota = createSaveManager({ storage: coverQuotaStore });
  const bootCover = mgrCoverQuota.load();
  const qRes = mgrCoverQuota.saveNow(bootCover.doc);
  assert.equal(qRes.saved, false);
  assert.equal(qRes.reason, 'quota_exceeded');
  assert.equal(mgrCoverQuota.getStatus().quotaExceeded, true);
  assert.equal(mgrCoverQuota.getStatus().bannerMessage, QUOTA_EXCEEDED_BANNER);

  // Part A3: Write-only SecurityError (getItem succeeds, setItem throws SecurityError) sets read-only & banner
  const secWriteStore = createMemoryStorage({ throwSecurityOnSet: true });
  const gSec = createGameState({ storage: secWriteStore, dateKey: '2026-12-04' });
  gSec.setPrefs({ theme: 'night_lamp' });
  assert.equal(gSec.getState().saveReadOnly, true);
  assert.equal(gSec.getState().saveStatus.bannerMessage, STORAGE_UNAVAILABLE_BANNER);

  // Part B: Cross-tab Clear All Data (newValue === null) clears Tab A cleanly with ZERO storage resurrection
  const shared = createMemoryStorage();
  const tabA = createGameState({ storage: shared, tabId: 'tab-A', dateKey: '2026-12-04' });
  tabA.openDaily({ mode: 'classic', tier: 'easy' });
  const cA = findFirstEmptyCell(tabA.getState());
  tabA.placeDigit(cA, 4);
  tabA.openDaily({ mode: 'vein', tier: 'easy' });
  tabA.solveActiveDirectlyForTest();
  tabA.switchToSlot(SLOT_CLASSIC_DAILY);
  assert.ok(shared.getItem(SAVE_KEY) !== null);
  assert.equal(tabA.getState().unlockedClippings.length, 1);
  assert.equal(tabA.getState().grid[cA], 4);

  // Tab B clears all device data -> removes SAVE_KEY from shared storage
  const tabB = createGameState({ storage: shared, tabId: 'tab-B', dateKey: '2026-12-04' });
  assert.equal(tabB.clearAllData().cleared, true);
  assert.equal(shared.getItem(SAVE_KEY), null);

  // Tab A receives browser StorageEvent { key: SAVE_KEY, newValue: null }
  const evRes = tabA.handleStorageEvent({ key: SAVE_KEY, newValue: null });
  assert.equal(evRes.action, 'cleared_remotely');
  assert.equal(evRes.kind, 'cleared_remotely');
  assert.equal(tabA.getState().puzzleInstanceId, null);
  assert.equal(tabA.getState().screen, 'cover');
  assert.equal(tabA.getState().timerRunning, false);
  assert.equal(tabA.getState().unlockedClippings.length, 0);
  assert.equal(tabA.getState().ledgers.vein.totalSolves, 0);
  assert.deepEqual(tabA.getState().slots, [null, null, null]);
  assert.equal(shared.getItem(SAVE_KEY), null, 'handleStorageEvent(newValue:null) must NOT write back to localStorage');

  // Simulating pagehide pause() in Tab A must NEVER resurrect cleared user data
  tabA.pause();
  assert.equal(shared.getItem(SAVE_KEY), null, 'pagehide/pause after remote clear must NOT resurrect cleared data');

  // Also verify localStorage.clear() broadcast { key: null, newValue: null } clears remotely
  tabA.openDaily({ mode: 'classic', tier: 'easy' });
  shared.removeItem(SAVE_KEY);
  const clearAllEv = tabA.handleStorageEvent({ key: null, newValue: null });
  assert.equal(clearAllEv.action, 'cleared_remotely');
  assert.equal(tabA.getState().puzzleInstanceId, null);
  assert.equal(shared.getItem(SAVE_KEY), null);
});

// ============================================================================
// Wave-10 Regression Tests (W6-S3-01, W6-S3-02, W6-S3-03, W6-S3-05)
// ============================================================================

test('W6-S3-01 (CD-WF6-41): Pure Newsprint Stage-0B stale_notes gates behind hint_pure_newsprint with zero coordinate leak & records Nudge on confirm', () => {
  for (const [mode, tier] of [['classic', 'hard'], ['vein', 'expert']]) {
    const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
    game.setPrefs({ pureNewsprint: true });
    game.openDaily({ mode, tier });
    const st0 = game.getState();
    const nextStep = findNextStep(st0.grid, mode);
    assert.ok(nextStep !== null, `${mode}/${tier} has a deductive next step`);
    const scopeCells = Array.from(new Set([
      ...(nextStep.proofCells || []),
      ...(nextStep.placements || []).map((p) => p.cell),
      ...(nextStep.eliminations || []).map((e) => e.cell),
    ])).filter((c) => st0.grid[c] === 0);
    assert.ok(scopeCells.length >= 1);

    // Seed peer-blocked stale marks across ALL empty cells (both in-scope and unrelated out-of-scope!)
    for (let i = 0; i < 81; i++) {
      if (st0.grid[i] !== 0) continue;
      const peer = PEERS_CLASSIC[i].find((p) => st0.givens[p] !== 0);
      if (peer !== undefined) game.toggleNote(i, st0.givens[peer]);
    }

    // Unconfirmed requestHint() MUST fire hint_pure_newsprint confirmation FIRST with ZERO coordinate leak!
    const gate = game.requestHint();
    assert.equal(gate.ok, false);
    assert.equal(gate.needsConfirmation, true);
    assert.equal(gate.confirmation.kind, 'hint_pure_newsprint');
    assert.equal(gate.confirmation.cells, undefined, 'No cells[] exposed before confirmation');
    assert.doesNotMatch(gate.confirmation.message, /Row\s+\d|Col(umn)?\s+\d|R\dC\d/i, 'Message must stay non-positional');
    assert.equal(game.getState().consultDock.kind, 'IDLE', 'Zero HINT_A dock or Canvas [ ] brackets before confirmation');
    assert.equal(game.getState().pureNewsprintEligible, true, 'Pure Newsprint seal intact before confirm');
    assert.equal(game.getState().cleanInkEligible, true, 'Clean Ink seal intact before confirm');
    assert.equal(game.getState().nudgesUsed, 0);
    assert.equal(game.getState().hintsUsed, 0);
    assert.ok(game.getState().boxEvents.every((b) => b === 0));

    // Confirming reveals scoped stale_notes as an assisted Nudge (waives both seals & marks boxEvents=2)
    const revealed = game.confirmPendingAction();
    assert.equal(revealed.ok, true);
    assert.equal(revealed.stage, 0);
    assert.equal(revealed.cleanInkSafe, false);
    assert.equal(revealed.hint.stage0Kind, 'stale_notes');
    assert.equal(revealed.hint.cleanInkSafe, false);
    assert.deepEqual(revealed.hint.cells, scopeCells.slice().sort((a, b) => a - b), 'Revealed stale_notes stays proof-scoped');
    assert.equal(game.getState().nudgesUsed, 1);
    assert.equal(game.getState().cleanInkEligible, false);
    assert.equal(game.getState().pureNewsprintEligible, false);
    for (const c of revealed.hint.cells) {
      assert.equal(game.getState().boxEvents[CELL_BOX[c]], 2, `Revealed stale cell ${c} box must be marked Assisted (2)`);
    }
  }

  // Standard-mode Stage-0 stale_notes & Pure-Newsprint Stage-0 contradiction remain FREE & cleanInkSafe:true (CD-WF6-01)
  const gPureContra = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gPureContra.setPrefs({ pureNewsprint: true });
  gPureContra.openDaily({ mode: 'classic', tier: 'easy' });
  const cDup = findFirstEmptyCell(gPureContra.getState());
  const dDup = gPureContra.getState().givens[PEERS_CLASSIC[cDup].find((p) => gPureContra.getState().givens[p] !== 0)];
  gPureContra.placeDigit(cDup, dDup);
  const hContra = gPureContra.requestHint();
  assert.equal(hContra.ok, true);
  assert.equal(hContra.stage, 0);
  assert.equal(hContra.cleanInkSafe, true);
  assert.equal(hContra.hint.stage0Kind, 'contradiction_duplicate');
  assert.equal(gPureContra.getState().pureNewsprintEligible, true);
  assert.equal(gPureContra.getState().cleanInkEligible, true);
});

test('W6-S3-02 + W6-P-N02 (CD-WF6-41): Explicit per-slot rulesets isolate Auto-Check, Pure Newsprint & Relaxed across slots and block seal laundering', () => {
  // 1. Cross-slot Auto-Check on Slot 2 must NOT strip Slot 0 Clean Ink / Best Time on switchToSlot(0)
  let now = Date.UTC(2026, 11, 4, 14, 0, 0);
  const storage1 = createMemoryStorage();
  const g1 = createGameState({ storage: storage1, dateKey: '2026-12-04', nowFn: () => now });
  g1.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = g1.getState();
  const sol0 = solveMvr(st0.givens, 'classic');
  const c0 = findFirstEmptyCell(st0);
  const wrong0 = (sol0[c0] % 9) + 1;
  g1.placeDigit(c0, wrong0);
  assert.equal(g1.getState().cleanInkEligible, true);
  assert.equal(g1.getState().activeRules.autoCheck, false);

  // Switch to Slot 2 and turn Auto-Check ON there
  g1.openFreeIssue({ mode: 'classic', tier: 'easy' });
  g1.setPrefs({ autoCheck: true });
  assert.equal(g1.getState().prefs.autoCheck, true);
  assert.equal(g1.getState().activeRules.autoCheck, true);

  // Return to Slot 0: Slot 0's ruleset STILL has autoCheck=false -> zero error flags, zero Clean Ink loss!
  g1.switchToSlot(SLOT_CLASSIC_DAILY);
  assert.equal(g1.getState().activeRules.autoCheck, false, 'Slot 0 retains autoCheck=false');
  assert.equal(g1.getState().prefs.autoCheck, true, 'Global default remains autoCheck=true');
  assert.equal(g1.getState().cleanInkEligible, true, 'Switching back to Slot 0 must NOT strip Clean Ink');
  assert.equal(g1.getState().autoCheckUsed, false);
  assert.ok(g1.getState().proofreadErrors.every((v) => v === 0));
  assert.equal(g1.getState().attemptFlags[st0.puzzleInstanceId], undefined);

  // Fix wrong0 and solve Slot 0 -> earns Clean Ink AND official Best Time!
  g1.placeDigit(c0, sol0[c0]);
  now += 25000;
  const comp0 = g1.solveActiveDirectlyForTest();
  assert.equal(comp0.cleanInk, true);
  assert.equal(g1.getState().ledgers.classic.bestTimesMs.easy, 25000);

  // 2. Pure Newsprint isolation + zero Standard-mode seal laundering
  const g2 = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => now });
  g2.setPrefs({ pureNewsprint: true });
  g2.openDaily({ mode: 'classic', tier: 'expert' }); // Slot 0 Pure
  assert.equal(g2.getState().activeRules.pureNewsprint, true);
  assert.equal(g2.getState().pureNewsprintEligible, true);

  // Open Slot 2 and switch global prefs.pureNewsprint = false -> Slot 0 remains Pure!
  g2.openFreeIssue({ mode: 'classic', tier: 'easy' });
  g2.setPrefs({ pureNewsprint: false });
  assert.equal(g2.getState().prefs.pureNewsprint, false);
  assert.equal(g2.getState().activeRules.pureNewsprint, false);

  g2.switchToSlot(SLOT_CLASSIC_DAILY);
  assert.equal(g2.getState().activeRules.pureNewsprint, true, 'Slot 0 stays Pure after Slot 2 toggled Standard');
  assert.equal(g2.getState().pureNewsprintEligible, true);
  assert.equal(rigContext.pureNewsprint, true, 'rigContext tracks active slot rules.pureNewsprint');
  assert.equal(g2.getState().digitPad.every((d) => !d.showCount && !d.retired), true);
  const pureComp = g2.solveActiveDirectlyForTest();
  assert.equal(pureComp.pureNewsprint, true, 'Solving genuinely Pure Slot 0 awards Pure Newsprint');
  assert.equal(g2.getState().ledgers.classic.pureNewsprintSolves, 1);

  // Open Slot 1 (Vein Daily) Pure, then toggle Slot 1 itself to Standard via setActiveSlotRule -> CANNOT launder Pure seal!
  g2.setPrefs({ pureNewsprint: true });
  g2.openDaily({ mode: 'vein', tier: 'easy' });
  assert.equal(g2.getState().activeRules.pureNewsprint, true);
  assert.equal(g2.getState().pureNewsprintEligible, true);
  const flipRes = g2.setActiveSlotRule('pureNewsprint', false);
  assert.equal(flipRes.ok, true);
  assert.equal(g2.getState().activeRules.pureNewsprint, false);
  assert.equal(g2.getState().pureNewsprintEligible, false);
  assert.equal(g2.getState().prefs.pureNewsprint, true, 'setActiveSlotRule must NOT mutate global prefs.pureNewsprint');
  assert.equal(rigContext.pureNewsprint, false);
  const stdComp = g2.solveActiveDirectlyForTest();
  assert.equal(stdComp.pureNewsprint, false, 'Standard-mode solve must NEVER launder Pure Newsprint seal');
  assert.equal(g2.getState().ledgers.vein.pureNewsprintSolves, 0);

  // 3. Cross-slot Relaxed isolation & bidirectional Pressroom visibility + setActiveSlotRule
  const g3 = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04', nowFn: () => now });
  g3.openDaily({ mode: 'classic', tier: 'easy' });
  const c3 = findFirstEmptyCell(g3.getState());
  const sol3 = solveMvr(g3.getState().givens, 'classic');
  g3.placeDigit(c3, sol3[c3]);
  assert.equal(g3.getState().timerRunning, true);
  assert.equal(g3.getState().activeRules.relaxed, false);

  g3.openDaily({ mode: 'vein', tier: 'easy' });
  g3.setPrefs({ relaxedDefault: true });
  assert.equal(g3.getState().activeRules.relaxed, true);
  assert.equal(g3.getState().relaxedTouched, true);

  g3.switchToSlot(SLOT_CLASSIC_DAILY);
  assert.equal(g3.getState().activeRules.relaxed, false, 'Slot 0 stays Timed when Slot 1 enabled Relaxed');
  assert.equal(g3.getState().relaxedTouched, false);
  assert.equal(g3.getState().prefs.relaxedDefault, true, 'Global relaxedDefault differs visibly from activeRules.relaxed');
  assert.equal(g3.getState().timerRunning, true);

  // 1-tap setActiveSlotRule('relaxed', true) converts ONLY active slot without altering global default
  g3.setPrefs({ relaxedDefault: false, applyToActiveSlot: false });
  assert.equal(g3.getState().prefs.relaxedDefault, false);
  assert.equal(g3.getState().activeRules.relaxed, false);
  g3.setActiveSlotRule('relaxed', true);
  assert.equal(g3.getState().activeRules.relaxed, true);
  assert.equal(g3.getState().relaxedTouched, true);
  assert.equal(g3.getState().timerRunning, false);
  assert.equal(g3.getState().prefs.relaxedDefault, false, 'setActiveSlotRule leaves global relaxedDefault untouched');
  const lockCheck = g3.setActiveSlotRule('relaxed', false);
  assert.equal(lockCheck.locked, true, 'Mid-run Relaxed cannot revert to Timed');
  assert.equal(g3.getState().activeRules.relaxed, true);

  // 4. Backward-compatible legacy slot migration (missing slot.rules) preserves Clean Ink on active mid-solve draft
  const legacyDoc = createEmptySave('legacy', now);
  legacyDoc.prefs.autoCheck = true;
  legacyDoc.slots[0] = makeFakeSlot({ moveCount: 5, cleanInkEligible: true, pureNewsprintEligible: false, relaxedTouched: false });
  delete legacyDoc.slots[0].rules;
  delete legacyDoc.slots[0].autoCheckUsed;
  const norm = normalizeSave(legacyDoc, 'legacy', now);
  assert.deepEqual(norm.slots[0].rules, { autoCheck: false, pureNewsprint: false, relaxed: false });
  assert.equal(norm.slots[0].autoCheckUsed, false);
});

test('W6-S3-03 (CD-WF6-41): Auto-Check toggle catch & Stage-1-only Nudge mark boxEvents=2 and track autoCheckUsed for honest Assisted Share Cards', () => {
  // Subcase A: Wrong digit placed with Auto-Check OFF, then Auto-Check toggled ON -> boxEvents[BC[c]]=2 & autoCheckUsed=true
  const gA = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gA.openDaily({ mode: 'classic', tier: 'easy' });
  const stA = gA.getState();
  const solA = solveMvr(stA.givens, 'classic');
  const cA = findFirstEmptyCell(stA);
  const wrongA = (solA[cA] % 9) + 1;
  gA.placeDigit(cA, wrongA);
  assert.equal(gA.getState().boxEvents[CELL_BOX[cA]], 0);
  assert.equal(gA.getState().autoCheckUsed, false);

  gA.setPrefs({ autoCheck: true });
  assert.equal(gA.getState().proofreadErrors[cA], 1);
  assert.equal(gA.getState().boxEvents[CELL_BOX[cA]], 2, 'Auto-Check toggle catch must mark boxEvents[BC[c]] = 2');
  assert.equal(gA.getState().autoCheckUsed, true, 'Auto-Check toggle catch must latch autoCheckUsed = true');
  assert.equal(gA.getState().cleanInkEligible, false);

  gA.placeDigit(cA, solA[cA]);
  const compA = gA.solveActiveDirectlyForTest();
  assert.equal(compA.autoCheckUsed, true);
  assert.equal(compA.boxEvents[CELL_BOX[cA]], 2);
  const cardA = buildOfflineShareCard(gA.getState());
  assert.match(cardA, /Assisted/);
  assert.ok(cardA.includes('◪'), `Auto-Check toggle catch Share Card must include ◪ Assisted square:\n${cardA}`);

  // Subcase B: Stage-1-only Nudge (nudgesUsed=1, hintsUsed=0) marks target cell boxEvents=2
  const gB = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  gB.openDaily({ mode: 'classic', tier: 'medium' });
  const h1 = gB.requestHint();
  assert.equal(h1.ok, true);
  assert.equal(h1.stage, 1);
  const targetCell = h1.hint.stage2?.targetCells?.[0] ?? h1.hint.placements?.[0]?.cell ?? h1.hint.eliminations?.[0]?.cell;
  assert.ok(Number.isInteger(targetCell) && targetCell >= 0 && targetCell < 81);
  assert.equal(gB.getState().nudgesUsed, 1);
  assert.equal(gB.getState().hintsUsed, 0);
  assert.equal(gB.getState().boxEvents[CELL_BOX[targetCell]], 2, 'Stage-1 Nudge must mark hinted box Assisted (2)');

  gB.dismissConsultDock();
  gB.solveActiveDirectlyForTest();
  const cardB = buildOfflineShareCard(gB.getState());
  assert.match(cardB, /Assisted · Nudges: 1/);
  assert.ok(cardB.includes('◪'), `Stage-1-only Nudge Share Card must include ◪ Assisted square:\n${cardB}`);
});

test('W6-S3-05 (CD-WF6-44): 220-Free-Issue stress test keeps claimedInstanceIds<=28, attemptFlags bounded, save<10KB & prunes >400d dailyFirstFinishLock', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 5, 12, 0, 0);
  const game = createGameState({ storage, dateKey: '2026-12-05', nowFn: () => now });

  for (let i = 0; i < 220; i++) {
    now += 1000;
    const mode = i % 2 === 0 ? 'classic' : 'vein';
    const tier = DAILY_TIERS[i % 4];
    const op = game.openFreeIssue({ mode, tier, confirmed: true });
    assert.equal(op.ok, true);
    game.solveActiveDirectlyForTest();
  }

  const rawJson = storage.getItem(SAVE_KEY);
  assert.ok(rawJson && rawJson.length < 10240, `Expected serialized save < 10 KB after 220 Free Issues (got ${rawJson?.length} B)`);
  const parsed = JSON.parse(rawJson);
  assert.equal(parsed.clippings.unlocked.length, 28);
  assert.ok(parsed.clippings.claimedInstanceIds.length <= 28, `claimedInstanceIds must stay <= 28 (got ${parsed.clippings.claimedInstanceIds.length})`);
  assert.equal(new Set(parsed.clippings.claimedInstanceIds).size, parsed.clippings.claimedInstanceIds.length);
  const freeFlagKeys = Object.keys(parsed.attemptFlags).filter((k) => k.startsWith('free:'));
  assert.ok(freeFlagKeys.length <= 1, `Superseded free:* attemptFlags must be pruned on Slot 2 mount (got ${freeFlagKeys.length})`);

  // Verify pruneOldEntries() prunes >400d dailyFirstFinishLock keys (keeping active slot lock) & deduplicates claimedInstanceIds
  const doc = createEmptySave('prune-tab', now);
  doc.slots[0] = makeFakeSlot({
    puzzleInstanceId: 'daily:classic:2024-01-01:hard',
    mode: 'classic',
    tier: 'hard',
    dateKey: '2024-01-01',
  });
  doc.ledgers.classic.dailyFirstFinishLock['2024-01-01|easy'] = { completedAt: 1, elapsedMs: 50000 };
  doc.ledgers.classic.dailyFirstFinishLock['2024-01-01|hard'] = { completedAt: 2, elapsedMs: 60000 }; // mounted in slots[0]!
  doc.ledgers.classic.dailyFirstFinishLock['2026-12-01|easy'] = { completedAt: now - 4 * 86400000, elapsedMs: 40000 };
  doc.ledgers.vein.dailyFirstFinishLock['2024-02-01|expert'] = { completedAt: 3, elapsedMs: 90000 };
  doc.clippings.claimedInstanceIds = Array.from({ length: 60 }, (_, idx) => `free:classic:easy:${idx % 40}`);

  pruneOldEntries(doc, now);
  assert.equal(doc.ledgers.classic.dailyFirstFinishLock['2024-01-01|easy'], undefined, '>400d inactive dailyFirstFinishLock must be pruned');
  assert.ok(doc.ledgers.classic.dailyFirstFinishLock['2024-01-01|hard'], '>400d dailyFirstFinishLock mounted in slots[0] must be preserved');
  assert.ok(doc.ledgers.classic.dailyFirstFinishLock['2026-12-01|easy'], 'Recent dailyFirstFinishLock must be preserved');
  assert.equal(doc.ledgers.vein.dailyFirstFinishLock['2024-02-01|expert'], undefined, '>400d inactive vein dailyFirstFinishLock must be pruned');
  assert.equal(doc.clippings.claimedInstanceIds.length, 28, 'claimedInstanceIds deduplicated & bounded <= 28');
  assert.equal(new Set(doc.clippings.claimedInstanceIds).size, 28);
});

test('W6-S3-01 & W6-P-N02 (CD-WF6-47): Armed-Cover slot isolation, applyToActiveSlot:false UI guard & decoupled autoCheck global pref', () => {
  const storage = createMemoryStorage();
  let now = Date.UTC(2026, 11, 5, 14, 0, 0);
  const game = createGameState({ storage, dateKey: '2026-12-05', nowFn: () => now });

  // 1. Armed Timed Classic draft parked on Cover must NEVER be mutated by setPrefs({ relaxedDefault: true }) or setPrefs({ pureNewsprint: true })
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();
  const sol0 = solveMvr(st0.givens, 'classic');
  const c0 = findFirstEmptyCell(st0);
  game.placeDigit(c0, sol0[c0]);
  now += 30000;
  assert.equal(game.getState().firstMoveArmed, true);
  assert.equal(game.getState().activeRules.relaxed, false);

  game.leaveDesk(); // ui.screen === 'cover'
  assert.equal(game.getState().screen, 'cover');
  game.setPrefs({ relaxedDefault: true });
  game.setPrefs({ pureNewsprint: true });

  // Parked Slot 0 must remain Timed + Standard (neither relaxedTouched nor pureNewsprint mutated)
  const parked = game.getState();
  assert.equal(parked.prefs.relaxedDefault, true);
  assert.equal(parked.prefs.pureNewsprint, true);
  assert.equal(parked.activeRules.relaxed, false, 'Armed Slot 0 on Cover must stay Timed');
  assert.equal(parked.relaxedTouched, false, 'Armed Slot 0 on Cover must keep relaxedTouched=false');
  assert.equal(parked.activeRules.pureNewsprint, false, 'Armed Slot 0 on Cover must stay Standard');

  // Launching Slot 1 Vein inherits the new global defaults while Slot 0 remains intact on return
  game.openDaily({ mode: 'vein', tier: 'easy' });
  assert.equal(game.getState().activeRules.relaxed, true, 'New Slot 1 inherits relaxedDefault=true');
  assert.equal(game.getState().activeRules.pureNewsprint, true, 'New Slot 1 inherits pureNewsprint=true');
  game.switchToSlot(SLOT_CLASSIC_DAILY);
  assert.equal(game.getState().activeRules.relaxed, false, 'Returning to Slot 0 preserves Timed mode');
  assert.equal(game.getState().relaxedTouched, false, 'Returning to Slot 0 preserves Best Time eligibility');
  assert.equal(game.getState().activeRules.pureNewsprint, false, 'Returning to Slot 0 preserves Standard mode');

  // 2. W6-P-N02: setPrefs({ pureNewsprint: true, applyToActiveSlot: false }) must NOT wipe active Standard proofreadErrors or PROOFREAD_ERRORS dock
  const wrongCell = findFirstEmptyCell(game.getState());
  const wrongDigit = (sol0[wrongCell] % 9) + 1;
  game.placeDigit(wrongCell, wrongDigit);
  game.proofreadBoard({ confirmed: true });
  assert.equal(game.getState().proofreadErrors[wrongCell], 1);
  assert.equal(game.getState().consultDock.kind, 'PROOFREAD_ERRORS');

  game.setPrefs({ pureNewsprint: true, applyToActiveSlot: false });
  assert.equal(game.getState().activeRules.pureNewsprint, false, 'Active Standard slot remains Standard');
  assert.equal(game.getState().proofreadErrors[wrongCell], 1, 'W6-P-N02: proofreadErrors must stay intact on active Standard slot');
  assert.equal(game.getState().consultDock.kind, 'PROOFREAD_ERRORS', 'W6-P-N02: PROOFREAD_ERRORS dock must stay open on active Standard slot');

  // 3. Decoupled autoCheck (state.js:1131): enabling global autoCheck while global pureNewsprint=true must NOT silently discard autoCheck
  game.setPrefs({ autoCheck: true, applyToActiveSlot: false });
  assert.equal(game.getState().prefs.autoCheck, true, 'Global autoCheck=true must not be silently discarded when global pureNewsprint was true');
  assert.equal(game.getState().prefs.pureNewsprint, false, 'Global pureNewsprint clears cleanly when global autoCheck=true');
  assert.equal(game.getState().activeRules.autoCheck, false, 'Active slot remains isolated when applyToActiveSlot=false');

  // 4. W6-P-N02 reverse: setPrefs({ pureNewsprint: false, applyToActiveSlot: false }) on active Pure slot must NOT cancel hint_pure_newsprint confirmation
  game.switchToSlot(SLOT_VEIN_DAILY);
  assert.equal(game.getState().activeRules.pureNewsprint, true);
  assert.equal(game.requestHint().confirmation?.kind, 'hint_pure_newsprint');
  game.setPrefs({ pureNewsprint: false, applyToActiveSlot: false });
  assert.equal(game.getState().activeRules.pureNewsprint, true, 'Active Pure slot stays Pure');
  assert.equal(game.getState().pendingConfirmation?.kind, 'hint_pure_newsprint', 'W6-P-N02: pending hint_pure_newsprint must stay intact');
});

test('Pressroom and Pause settle unsampled intervals once across midnight', () => {
  for (const [a, gap, b] of [[750,32000,500],[750,5000,100],[765,5000,1000],[753,50000,1099],[1300,9000,1300]]) {
    for (const route of ['drawer','sampled','pause','both','relaxed','unarmed']) {
      let now = new Date(2026,11,12,23,59,59).getTime();
      const g = createGameState({ storage:createMemoryStorage(), dateKey:'2026-12-12', nowFn:()=>now });
      if (route === 'relaxed') g.setPrefs({relaxedDefault:true});
      g.openDaily({mode:'classic',tier:'easy'});
      if (route !== 'unarmed') g.placeDigit(findFirstEmptyCell(g.getState()),1);
      const timed = !['unarmed','relaxed'].includes(route);
      now += a;
      if (route === 'sampled') g.getState();
      if (['pause','both'].includes(route)) g.pause();
      if (route !== 'pause') g.setDrawerAutoPaused(true);
      now += gap;
      g.setDateKey('2026-12-13');
      if (route !== 'pause') {
        g.setDrawerAutoPaused(true);
        g.setDrawerAutoPaused(false);
      }
      assert.equal(g.getState().elapsedMs,timed ? a : 0,route);
      if (route === 'both') {
        assert.equal(g.getState().timerRunning,false);
        now += gap;
      }
      if (['pause','both'].includes(route)) g.resume();
      now += b;
      const st = g.getState();
      assert.equal(st.dateKey,'2026-12-12');
      assert.equal(st.elapsedMs,timed ? a+b : 0,route);
      assert.equal(st.timerRunning,timed);
      console.log(route,a,gap,b,st.elapsedMs);
    }
  }
});
