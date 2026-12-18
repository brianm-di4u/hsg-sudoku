import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { solveMvr } from '../src/core/transforms.js';
import { SAVE_KEY, normalizeSave, unionMergeSaves, writeWithCompaction } from '../src/core/save.js';

const dateKey = '2026-12-12', next = '2026-12-13', key = dateKey + '|easy';
function fixture() {
  let bytes = null, now = Date.UTC(2026, 11, 12, 23, 59, 40);
  const storage = {
    getItem: () => bytes,
    setItem: (_, value) => { bytes = value; },
    removeItem: () => { bytes = null; },
  };
  const open = (tabId, options) => {
    const game = createGameState({ storage, nowFn: () => now, dateKey, tabId, ...options });
    game.enterDesk();
    return game;
  };
  function prepare(game, kind, issueId = 1, mode = 'classic') {
    const params = { mode, tier: 'easy', confirmed: true, issueId };
    if (kind === 'daily') game.openDaily(params);
    else game.openFreeIssue(params);
    const { grid } = game.getState(), solution = solveMvr(grid, mode);
    const cells = grid.flatMap((v, i) => v ? [] : [i]);
    cells.pop();
    for (const i of cells) assert.ok(game.placeDigit(i, solution[i]).ok);
  }
  return { open, prepare, read: () => JSON.parse(bytes), storage, tick: n => { now += n; },
    event: () => ({ key: SAVE_KEY, newValue: bytes }) };
}
function finish(game) {
  const { grid, mode } = game.getState(), i = grid.indexOf(0);
  assert.equal(grid.lastIndexOf(0), i);
  return game.placeDigit(i, solveMvr(grid, mode)[i]).completion;
}
const record = d => d.ledgers.classic.dailyFirstFinishLock[key];
function report(first, second, disk) {
  const { totalSolves, cleanInkSolves, bestTimesMs } = disk.ledgers.classic;
  console.log(JSON.stringify({ first, second, revision: disk.revision, slots: disk.slots.map(s => s && [s.puzzleInstanceId,
    s.elapsedMs, s.practiceReplay, s.newlyUnlockedClippingId]), lock: record(disk), totalSolves, cleanInkSolves,
    best: bestTimesMs.easy, clippings: disk.clippings }));
}
for (const [one, two] of [[19000, 11000], [11000, 19000], [6000, 4000], [4000, 6000]]) {
  for (const delivery of ['held', 'before', 'after']) {
    test('Daily pause across midnight ' + [one, two, delivery], () => {
      const { open, prepare, tick, read, event } = fixture();
      const a = open('a');
      prepare(a, 'free', 7);
      prepare(a, 'daily');
      const parked = read().slots[2], b = open('b');
      b.pause();
      tick(one);
      const first = finish(a), notice = event(), saved = read();
      if (delivery === 'before') b.handleStorageEvent(notice);
      tick(30000);
      b.setDateKey(next);
      b.resume();
      tick(two);
      const second = finish(b);
      if (delivery === 'after') b.handleStorageEvent(notice);
      const disk = read();
      report(first, second, disk);
      assert.deepEqual([first.elapsedMs, second.elapsedMs], [one, two]);
      assert.deepEqual([first.dateKey, second.dateKey], [dateKey, dateKey]);
      assert.deepEqual([first.practiceReplay, second.practiceReplay], [false, true]);
      assert.deepEqual([first.newlyUnlockedClippingId, second.newlyUnlockedClippingId], [1, null]);
      assert.equal(b.getState().practiceReplay, true);
      assert.equal(b.getEarnedTime?.() ?? null, null);
      assert.deepEqual(disk.slots[2], parked);
      assert.deepEqual(record(disk), record(saved));
      assert.equal(record(disk).elapsedMs, one);
      assert.equal(disk.ledgers.classic.bestTimesMs.easy, one);
      assert.equal(disk.ledgers.classic.dailyCompleted[next], undefined);
      assert.equal(disk.ledgers.classic.totalSolves, 1);
      assert.equal(disk.clippings.claimedInstanceIds.length, 1);
      for (const id of ['a', 'b']) {
        const state = open(id).getState();
        assert.equal(state.elapsedMs, one);
        assert.equal(state.practiceReplay, false);
        assert.deepEqual(state.unlockedClippings, [1]);
      }
    });
  }
}

for (const order of ['daily', 'free']) for (const change of ['clean', 'assisted', 'restarted']) {
  test(order + ' then independent issue, older tab ' + change, () => {
    const { open, prepare, tick, read, event } = fixture();
    const a = open('a');
    prepare(a, 'daily');
    prepare(a, 'free');
    const b = open('b');
    const firstIndex = order === 'daily' ? 0 : 2;
    b.switchToSlot(2 - firstIndex);
    a.switchToSlot(firstIndex);
    if (change === 'assisted') b.proofreadBoard({ confirmed: true });
    if (change === 'restarted') {
      b.restartIssue();
      const { grid } = b.getState(), solution = solveMvr(grid, 'classic');
      for (let i = 0; i < grid.lastIndexOf(0); i++) if (!grid[i]) b.placeDigit(i, solution[i]);
    }
    b.pause();
    tick(6000);
    const first = finish(a), notice = event();
    b.setDateKey(next);
    b.resume();
    tick(4000);
    const second = finish(b), disk = read();
    b.handleStorageEvent(notice);
    a.handleStorageEvent(event());
    report(first, second, disk);
    assert.deepEqual([first.practiceReplay, second.practiceReplay], [false, false]);
    assert.deepEqual([first.newlyUnlockedClippingId, second.newlyUnlockedClippingId], [1, 8]);
    assert.equal(new Set(disk.clippings.claimedInstanceIds).size, 2);
    assert.equal(disk.ledgers.classic.totalSolves, 2);
    assert.equal(disk.ledgers.classic.cleanInkSolves, change === 'clean' ? 2 : 1);
    assert.equal(disk.ledgers.classic.bestTimesMs.easy, change === 'clean' ? 4000 : 6000);
    assert.equal(disk.ledgers.vein.totalSolves, 0);
    assert.deepEqual(Object.keys(disk.ledgers.classic.dailyFirstFinishLock), [key]);
    const loaded = open('reload');
    for (const [i, result] of [[firstIndex, first], [2 - firstIndex, second]]) {
      loaded.switchToSlot(i);
      const st = loaded.getState();
      assert.deepEqual([st.solved, st.elapsedMs, st.cleanInkEligible, st.newlyUnlockedClippingId],
        [true, result.elapsedMs, result.cleanInk, result.newlyUnlockedClippingId]);
    }
  });
}

for (const change of ['assisted', 'restart', 'relaxed']) {
  test('same issue before completion inherits ' + change + ' restrictions even with identical writer IDs', () => {
    const { open, prepare, read, tick } = fixture(), a = open('same');
    prepare(a, 'daily');
    const b = open('same');
    tick(3000);
    if (change === 'restart') a.restartIssue();
    if (change === 'relaxed') a.setActiveSlotRule('relaxed', true);
    if (change === 'assisted') a.proofreadBoard({ confirmed: true });
    const draft = read().slots[0];
    if (change === 'restart') {
      const proof = finish(b);
      assert.ok(proof.restarted && !proof.cleanInk);
      assert.equal(read().ledgers.classic.bestTimesMs.easy, null);
      assert.deepEqual(read().slots[0], draft);
      assert.ok(b.getState().saveStatus.tabConflict);
      return;
    }
    const first = finish(a), replay = finish(b);
    report(first, replay, read());
    assert.equal(first.cleanInk, change !== 'assisted');
    assert.equal(first.relaxed, change === 'relaxed');
    assert.equal(replay.practiceReplay, true);
    assert.equal(replay.newlyUnlockedClippingId, null);
    assert.equal(read().ledgers.classic.bestTimesMs.easy, null);
    assert.equal(read().ledgers.classic.totalSolves, 1);
    assert.deepEqual(read().clippings.unlocked, [1]);
  });
}

test('an independent faster best survives a slower solve, then improves, with legacy articles retained', () => {
  const { open, prepare, read, tick } = fixture(), a = open('a');
  prepare(a, 'free');
  tick(5000); finish(a);
  prepare(a, 'daily');
  const b = open('b');
  tick(6000); finish(a);
  assert.equal(read().ledgers.classic.bestTimesMs.easy, 5000);
  tick(1);
  assert.equal(finish(b).practiceReplay, true);
  prepare(a, 'free', 2);
  tick(4000); finish(a);
  const loaded = open('reload').getState();
  assert.equal(loaded.ledgers.classic.bestTimesMs.easy, 4000);
  assert.deepEqual(loaded.unlockedClippings, [1, 8, 15]);
  assert.equal(loaded.ledgers.classic.totalSolves, 3);
});

test('distinct Free issues share one slot, duplicate after replacement cannot win even with no articles left', () => {
  const { open, prepare, read, tick, storage } = fixture(), setup = open('setup');
  prepare(setup, 'free');
  const full = read();
  full.clippings.unlocked = Array.from({ length: 28 }, (_, i) => i + 1);
  storage.setItem(SAVE_KEY, JSON.stringify(full));
  const a = open('a'), duplicate = open('b');
  tick(4000); finish(a);
  prepare(a, 'free', 2);
  tick(2000); finish(a);
  assert.ok(finish(duplicate).practiceReplay);
  assert.equal(read().ledgers.classic.totalSolves, 2);
  assert.equal(read().ledgers.classic.bestTimesMs.easy, 2000);
  assert.equal(read().slots[2].puzzleInstanceId, 'free:classic:easy:2');
  assert.equal(read().clippings.unlocked.length, 28);
});

test('claim rechecks a changed disk at commit and respects read-only sessions', () => {
  for (const type of ['other', 'newer', 'blocked']) {
    const { open, prepare, read, storage, tick } = fixture(), a = open('a');
    prepare(a, 'daily');
    const b = open('b'), readRaw = storage.getItem;
    tick(6000);
    let reads = 0;
    storage.getItem = () => {
      if (++reads === 2) {
        if (type === 'other') finish(a);
        if (type === 'newer') storage.setItem(SAVE_KEY, '{"schemaVersion":99}');
        if (type === 'blocked') throw new Error('unavailable');
      }
      return readRaw();
    };
    const result = finish(b);
    if (type === 'other') {
      assert.equal(result.practiceReplay, true);
      assert.equal(read().ledgers.classic.totalSolves, 1);
    } else {
      assert.ok(b.getState().solved);
      if (type === 'newer') assert.deepEqual(read(), { schemaVersion: 99 });
      else assert.ok(b.getState().saveReadOnly && !read().slots[0].solved);
    }
  }
});

test('queued simultaneous credits publish only inside the exclusive section and remote clear cancels a pending claim', async () => {
  const { open, prepare, read, tick } = fixture(), a = open('a');
  prepare(a, 'daily');
  const queue = [], locks = { request: (key, fn) => new Promise(resolve => queue.push(() => resolve(fn()))) };
  const b = open('b', { locks }), c = open('c', { locks }), d = open('d', { locks });
  tick(3000);
  const held = [finish(b), finish(c), finish(d)];
  assert.equal(read().ledgers.classic.totalSolves, 0);
  assert.equal(b.getState().lastCompletion, null);
  assert.equal(b.persistNow().saved, false);
  queue.shift()(); queue.shift()();
  assert.equal((await held[0]).practiceReplay, false);
  assert.equal((await held[1]).practiceReplay, true);
  assert.equal(read().ledgers.classic.totalSolves, 1);
  d.handleStorageEvent({ key: SAVE_KEY, newValue: null });
  queue.shift()();
  assert.equal(await held[2], null);
});

test('Free wins survive a full archive, 48 newer credits and a faster stale duplicate without closing a real hole', () => {
  const { open, prepare, read, tick, storage } = fixture();
  prepare(open('setup'), 'free');
  const doc = read();
  doc.clippings.unlocked = Array.from({ length: 28 }, (_, i) => i + 1);
  storage.setItem(SAVE_KEY, JSON.stringify(doc));
  const a = open('a'), duplicate = open('b');
  duplicate.pause();
  tick(4000);
  finish(a);
  for (let id = 3; id <= 50; id++) {
    prepare(a, 'free', id);
    tick(5000);
    assert.equal(finish(a).practiceReplay, false);
  }
  const before = read();
  assert.equal(before.ledgers.classic.totalSolves, 49);
  duplicate.resume();
  tick(1100);
  const replay = finish(duplicate);
  report(null, replay, read());
  assert.equal(replay.elapsedMs, 1100);
  assert.equal(replay.practiceReplay, true);
  assert.equal(replay.newlyUnlockedClippingId, null);
  assert.deepEqual(read().ledgers, before.ledgers);
  assert.deepEqual(read().clippings, before.clippings);
  const later = open('reload');
  prepare(later, 'free', 2);
  tick(2000);
  assert.equal(finish(later).practiceReplay, false);
  assert.equal(read().ledgers.classic.totalSolves, 50);
  assert.equal(read().ledgers.classic.bestTimesMs.easy, 2000);
  assert.equal(read().freeWins.length, 1);
  assert.ok(Object.keys(read().attemptFlags).length <= 1);
});

test('Free receipts import isolated legacy wins, merge both ways by variant and tier, and survive tier-five compaction', () => {
  const { open, prepare, read } = fixture();
  prepare(open('a'), 'free');
  const ids = Array.from({ length: 200 }, (_, i) => 'free:classic:easy:' + (i + 1));
  const left = normalizeSave({ ...read(), freeWins: ids.filter((_, i) => i % 2) });
  const right = normalizeSave({ ...read(), freeWins: [...ids.filter((_, i) => !(i % 2)),
    'free:vein:easy:1', 'free:classic:hard:1'] });
  assert.equal(left.freeWins.length, 100);
  assert.deepEqual(normalizeSave({ freeWins: [null, 'free:classic:easy:', ['free:classic:easy', 3, 1],
    ['free:classic:hard', 1, Number.MAX_SAFE_INTEGER + 1], ['free:vein:bogus', 1, 2]] }).freeWins, []);
  for (const [a, b] of [[left, right], [right, left]]) {
    const merged = unionMergeSaves(a, b);
    let tries = 0, saved;
    const result = writeWithCompaction({ setItem(_, json) {
      if (tries++ < 5) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
      saved = normalizeSave(JSON.parse(json));
    } }, merged);
    assert.equal(result.compactedTier, 5);
    assert.deepEqual(saved.freeWins, [['free:classic:easy', 1, 200], ['free:classic:hard', 1, 1], ['free:vein:easy', 1, 1]]);
    assert.deepEqual(unionMergeSaves(saved, a).freeWins, saved.freeWins);
  }
});
