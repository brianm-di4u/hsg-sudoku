import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { createSaveManager, SAVE_KEY } from '../src/core/save.js';

function fixture() {
  let raw, time = 1800000000000;
  const storage = {
    getItem: () => raw ?? null,
    setItem: (_, value) => { raw = value; },
    removeItem: () => { raw = null; },
  };
  const options = { storage, dateKey: '2026-12-12', nowFn: () => time };
  const open = tabId => createGameState({ ...options, tabId });
  const a = open('a');
  a.openDaily({ mode: 'vein', tier: 'easy' });
  a.openFreeIssue({ mode: 'classic', tier: 'easy', issueId: 7 });
  a.openDaily({ mode: 'classic', tier: 'easy' });
  return { a, open, storage, options, read: () => JSON.parse(raw), event: () => ({ key: SAVE_KEY, newValue: raw }), tick: () => { time += 1234; } };
}

const marks = game => game.getState().manualNotes.slice(0, 2);
const choices = ['load_latest', 'keep_local'];
for (const choice of choices) {
  test(choice + ' preserves the selected one-note draft and matching Undo', () => {
    const { a, open, read, storage, event } = fixture();
    const b = open('b');
    const parked = read().slots.slice(1);
    assert.ok(a.toggleNote(0, 9).ok);
    const incoming = event();
    assert.ok(b.toggleNote(1, 5).ok);
    assert.equal(storage.getItem(), incoming.newValue, 'pre-write guard before either storage event');
    assert.deepEqual(marks(b), [0, 16]);
    assert.deepEqual(marks(a), [256, 0]);
    assert.equal(b.handleStorageEvent(incoming).kind, 'tab_conflict');
    b.pause();
    assert.equal(b.persistNow().reason, 'tab_conflict');
    assert.equal(storage.getItem(), incoming.newValue, 'pause and lifecycle flush cannot settle a conflict');
    const result = b.resolveTabConflict(choice);
    assert.equal(result.adopted, choice === 'load_latest');
    assert.equal(b.getState().saveStatus.tabConflict, null);
    assert.deepEqual(read().slots.slice(1), parked);
    const after = open('after');
    const expected = choice === 'load_latest' ? [256, 0] : [0, 16];
    assert.deepEqual(marks(after), expected);
    console.log(choice, JSON.stringify({ from: JSON.parse(incoming.newValue).revision, to: read().revision, notes: marks(after), undo: read().slots[0].undoStack }));
    after.undo();
    assert.deepEqual(marks(after), [0, 0]);
    after.redo();
    assert.deepEqual(marks(after), expected);
  });

  test(choice + ' refuses a stale decision until the changed revision is seen', () => {
    const { a, open, storage, event } = fixture();
    const b = open('b');
    a.toggleNote(0, 9);
    const first = event();
    b.toggleNote(1, 5);
    b.handleStorageEvent(first);
    a.toggleNote(1, 5);
    const latest = event();
    assert.equal(b.resolveTabConflict(choice).ok, false);
    assert.equal(storage.getItem(), latest.newValue);
    b.handleStorageEvent(first);
    assert.equal(b.getState().saveStatus.tabConflict.diskRevision, JSON.parse(latest.newValue).revision);
    assert.ok(b.resolveTabConflict(choice).ok);
    assert.deepEqual(marks(open('c')), choice === 'load_latest' ? [256, 16] : [0, 16]);
  });

  test(choice + ' selects the matching Redo even with the same blank grid and notes', () => {
    const { a, open, event } = fixture();
    const b = open('b');
    a.toggleNote(0, 9); a.undo();
    const incoming = event();
    b.toggleNote(1, 5); b.undo();
    assert.deepEqual(marks(a), marks(b));
    assert.equal(b.handleStorageEvent(incoming).kind, 'tab_conflict');
    assert.ok(b.resolveTabConflict(choice).ok);
    const after = open('after');
    assert.equal(after.getState().redoDepth, 1);
    after.redo();
    assert.deepEqual(marks(after), choice === 'load_latest' ? [256, 0] : [0, 16]);
  });
}

test('elapsed time and display preferences do not manufacture a conflict', () => {
  const { a, open, event, tick } = fixture();
  a.toggleNote(0, 9);
  const b = open('b');
  tick();
  a.setPrefs({ theme: 'night_lamp' });
  a.pause();
  const update = b.handleStorageEvent(event());
  assert.equal(update.kind, 'monotonic_sync');
  assert.equal(b.getState().saveStatus.tabConflict, null);
  assert.equal(b.getState().theme, 'daylight');
  assert.deepEqual(marks(b), [256, 0]);
  b.undo();
  assert.deepEqual(marks(b), [0, 0]);
});

for (const field of ['hintEliminatedMask', 'rules', 'undoStack', 'redoStack', 'manualNotes']) {
  test('a difference in ' + field + ' alone requires an explicit decision', () => {
    const { read, options, storage } = fixture();
    const b = createSaveManager({ ...options, tabId: 'b' });
    const doc = b.load().doc, remote = read();
    const s = remote.slots[0];
    if (field === 'rules') s.rules.relaxed = true;
    else if (field.endsWith('Stack')) s[field].push({ k: 'n', c: 0, p: 0, n: 256 });
    else s[field][0] = 256;
    remote.revision++;
    const raw = JSON.stringify(remote);
    storage.setItem(SAVE_KEY, raw);
    assert.equal(b.saveNow(doc).reason, 'tab_conflict');
    assert.equal(storage.getItem(), raw);
    const chosen = b.resolveTabConflict('load_latest', doc);
    assert.deepEqual(chosen.slots[0][field], s[field]);
  });
}

test('an independently changed parked issue survives either active choice even with equal timestamps', () => {
  for (const choice of choices) for (const notify of [true, false]) {
    const { a, open, read, event } = fixture();
    const b = open('b');
    a.switchToSlot(1);
    const cell = a.getState().grid.indexOf(0);
    a.placeDigit(cell, 4);
    const other = read().slots[1];
    if (notify) assert.equal(b.handleStorageEvent(event()).kind, 'monotonic_sync');
    a.switchToSlot(0);
    a.toggleNote(0, 9); b.toggleNote(1, 5);
    assert.ok(b.resolveTabConflict(choice).ok);
    assert.deepEqual(read().slots[1], other);
  }
});

test('newer schema between notification and either decision freezes writes for the visit', () => {
  for (const choice of choices) {
    const { a, open, event, storage } = fixture();
    const b = open('b');
    a.toggleNote(0, 9); b.toggleNote(1, 5);
    b.handleStorageEvent(event());
    const protectedSave = '{"schemaVersion":2}';
    storage.setItem(SAVE_KEY, protectedSave);
    assert.equal(b.resolveTabConflict(choice).ok, false);
    assert.match(b.getState().saveStatus.bannerMessage, /read-only/);
    assert.equal(b.persistNow().saved, false);
    assert.equal(storage.getItem(), protectedSave);
    assert.deepEqual(marks(b), [0, 16]);
  }
});
