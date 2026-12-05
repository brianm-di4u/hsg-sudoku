import test from 'node:test';
import assert from 'node:assert/strict';

import { M_ALPHA_CENTER_CELL, M_ALPHA_CELLS_SORTED } from '../src/core/houses.js';
import {
  LIVE_REGION_THROTTLE_MS,
  createLiveAnnouncer,
  formatCellAriaLabel,
  resolveDeskKeyCommand,
} from '../src/ui/broadsheet-ui.js';

// ============================================================================
// W5-S5-01: Concise WAI-ARIA Gridcell Labels & >= 250 ms Debounced Live Regions
// ============================================================================

test('W5-S5-01: formatCellAriaLabel covers Given, Player, Notes, Empty, Thermal Vein Hub, Conflict pair, Proofread & Hint spotlight', () => {
  const baseState = {
    mode: 'vein',
    grid: new Uint8Array(81),
    givens: new Uint8Array(81),
    conflicts: new Uint8Array(81),
    conflictPairs: [],
    proofreadErrors: new Uint8Array(81),
    prefs: { conflictFirst: true },
  };

  // Empty regular cell
  assert.equal(formatCellAriaLabel(0, baseState, 0, null), 'Row 1 Col 1, Empty');

  // Thermal Vein Hub (4,4) -> index 40 with Given 7
  baseState.grid[M_ALPHA_CENTER_CELL] = 7;
  baseState.givens[M_ALPHA_CENTER_CELL] = 7;
  assert.equal(
    formatCellAriaLabel(M_ALPHA_CENTER_CELL, baseState, 0, null),
    'Row 5 Col 5, Thermal Vein Hub, Given 7',
  );

  // Non-hub Thermal Vein cell with 3x3 Notes (2, 5, 9)
  const nonHubVein = M_ALPHA_CELLS_SORTED.find((c) => c !== M_ALPHA_CENTER_CELL);
  const noteMask = (1 << 1) | (1 << 4) | (1 << 8);
  const veinNoteLabel = formatCellAriaLabel(nonHubVein, baseState, noteMask, null);
  assert.ok(veinNoteLabel.includes('Thermal Vein, Notes 2 5 9'), `Expected Thermal Vein notes label, got: ${veinNoteLabel}`);
  assert.ok(!veinNoteLabel.includes('Hub'), 'Non-hub Vein cell must not claim Hub');

  // Player digit with Conflict pair, Proofread error & Hint spotlight
  baseState.grid[1] = 4;
  baseState.conflicts[1] = 1;
  baseState.conflictPairs = [{ a: 1, b: 19 }];
  baseState.proofreadErrors[1] = 1;
  const fullLabel = formatCellAriaLabel(1, baseState, 0, new Set([1]));
  assert.equal(fullLabel, 'Row 1 Col 2, 4, Conflict with R3 C2, Proofread error, Hint spotlight');

  // Conflict-First OFF suppresses conflict phrase while keeping Proofread error
  const noCf = { ...baseState, prefs: { conflictFirst: false } };
  const noCfLabel = formatCellAriaLabel(1, noCf, 0, null);
  assert.equal(noCfLabel, 'Row 1 Col 2, 4, Proofread error');
});

test('W5-S5-01: createLiveAnnouncer enforces >= 250 ms throttle with burst coalescing on both #sr-polite & #sr-assertive', () => {
  let now = 1000;
  let nextId = 1;
  const timers = new Map();
  const politeEl = { textContent: '', writes: [] };
  const assertiveEl = { textContent: '', writes: [] };
  const wrapEl = (obj) => ({
    get textContent() { return obj.textContent; },
    set textContent(v) {
      obj.textContent = v;
      if (v) obj.writes.push({ time: now, text: v });
    },
  });

  const announcer = createLiveAnnouncer({
    getTarget: (ch) => (ch === 'assertive' ? wrapEl(assertiveEl) : wrapEl(politeEl)),
    throttleMs: LIVE_REGION_THROTTLE_MS,
    nowFn: () => now,
    setTimeoutFn: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeoutFn: (id) => { timers.delete(id); },
  });

  const advanceTo = (t) => {
    now = t;
    for (const [id, entry] of Array.from(timers.entries())) {
      if (entry.at <= now) { timers.delete(id); entry.fn(); }
    }
  };

  assert.equal(LIVE_REGION_THROTTLE_MS, 250);

  // Leading message emits immediately at t=1000
  const r1 = announcer.announce('polite', 'Placed 5 at Row 1 Col 2');
  assert.equal(r1.emitted, true);
  assert.equal(r1.throttled, false);
  assert.equal(politeEl.writes.length, 1);

  // Burst of 3 messages within 250 ms window -> zero immediate DOM spam, coalesces to last message
  now = 1040;
  assert.equal(announcer.announce('polite', 'Placed 6 at Row 1 Col 3').throttled, true);
  now = 1090;
  assert.equal(announcer.announce('polite', 'Placed 7 at Row 1 Col 4').throttled, true);
  now = 1150;
  assert.equal(announcer.announce('polite', 'Row 1 completed').throttled, true);
  assert.equal(politeEl.writes.length, 1, 'No extra DOM writes before 250 ms throttle window elapses');

  // Advance to t=1249 (still < 250 ms) -> still held
  advanceTo(1249);
  assert.equal(politeEl.writes.length, 1);

  // Advance to t=1250 (exact 250 ms) -> flushes final coalesced message once!
  advanceTo(1250);
  assert.equal(politeEl.writes.length, 2);
  assert.equal(politeEl.writes[1].text, 'Row 1 completed');

  // Assertive channel (#sr-assertive) is independent and also throttled >= 250 ms (Given refusal burst)
  now = 1260;
  assert.equal(announcer.announce('assertive', 'Printed given — locked').emitted, true);
  now = 1320;
  assert.equal(announcer.announce('assertive', 'Printed given — locked').throttled, true);
  assert.equal(assertiveEl.writes.length, 1);
  advanceTo(1510);
  assert.equal(assertiveEl.writes.length, 2);

  // reset() clears pending timers and opens fresh window for new edition
  now = 1520;
  announcer.announce('polite', 'Old puzzle message');
  announcer.reset();
  assert.equal(announcer.announce('polite', 'New edition whisper').emitted, true);
  assert.equal(announcer.getStats().polite.throttledCount, 3);
  announcer.dispose();
});

// ============================================================================
// W6-P-N03: Complete 'Arrows + Numpad' & 'WASD' Presets, Enter/Space Parity,
//           Global Modifier/Modal/IME/Repeat Guards & WCAG 2.1.4 Single-Key OFF
// ============================================================================

test('W6-P-N03: Complete Arrows + Numpad preset & Windows Shift+Numpad NumLock guard', () => {
  const ctx = { keyboardPreset: 'arrows_numpad', singleKeyShortcuts: true, screen: 'desk' };

  assert.deepEqual(resolveDeskKeyCommand({ key: 'ArrowUp' }, ctx), { type: 'nav', dr: -1, dc: 0 });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'Home' }, ctx), { type: 'nav', home: true, toBoard: false });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'End', ctrlKey: true }, ctx), { type: 'nav', end: true, toBoard: true });
  assert.deepEqual(resolveDeskKeyCommand({ key: '5', code: 'Numpad5' }, ctx), { type: 'digit', digit: 5, viaShift: false });
  assert.deepEqual(resolveDeskKeyCommand({ key: '0', code: 'Numpad0' }, ctx), { type: 'erase' });
  assert.deepEqual(resolveDeskKeyCommand({ key: '.', code: 'NumpadDecimal' }, ctx), { type: 'erase' });
  assert.deepEqual(resolveDeskKeyCommand({ key: '+', code: 'NumpadAdd' }, ctx), { type: 'pencil' });
  assert.deepEqual(resolveDeskKeyCommand({ key: '*', code: 'NumpadMultiply' }, ctx), { type: 'pencil' });
  assert.deepEqual(resolveDeskKeyCommand({ key: '-', code: 'NumpadSubtract' }, ctx), { type: 'undo' });
  assert.deepEqual(resolveDeskKeyCommand({ key: '/', code: 'NumpadDivide' }, ctx), { type: 'hint' });

  // Repeat guard on Numpad toggle/action operators
  assert.equal(resolveDeskKeyCommand({ key: '+', code: 'NumpadAdd', repeat: true }, ctx), null);
  assert.equal(resolveDeskKeyCommand({ key: '/', code: 'NumpadDivide', repeat: true }, ctx), null);

  // Windows Shift+Numpad NumLock inversion guard (e.g. Shift+Numpad1 emitting key='End')
  assert.equal(resolveDeskKeyCommand({ key: 'End', code: 'Numpad1', shiftKey: true }, ctx), null);
  assert.equal(resolveDeskKeyCommand({ key: 'ArrowDown', code: 'Numpad2', shiftKey: true }, ctx), null);

  // N and Shift+Digit1-9 remain active via event.code even on shifted symbols
  assert.deepEqual(resolveDeskKeyCommand({ key: 'n', code: 'KeyN' }, ctx), { type: 'pencil' });
  assert.deepEqual(resolveDeskKeyCommand({ key: '!', code: 'Digit1', shiftKey: true }, ctx), { type: 'digit', digit: 1, viaShift: true });
  assert.deepEqual(resolveDeskKeyCommand({ key: '(', code: 'Digit9', shiftKey: true }, ctx), { type: 'digit', digit: 9, viaShift: true });
});

test('W6-P-N03: Complete Left-Handed WASD preset (WASD/Q/E/R/T/F/G/X/P/M/?)', () => {
  const ctx = { keyboardPreset: 'wasd', singleKeyShortcuts: true, screen: 'desk' };

  assert.deepEqual(resolveDeskKeyCommand({ key: 'w' }, ctx), { type: 'nav', dr: -1, dc: 0 });
  assert.deepEqual(resolveDeskKeyCommand({ key: 's' }, ctx), { type: 'nav', dr: 1, dc: 0 });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'a' }, ctx), { type: 'nav', dr: 0, dc: -1 });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'd' }, ctx), { type: 'nav', dr: 0, dc: 1 });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'q' }, ctx), { type: 'pencil' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'e' }, ctx), { type: 'erase' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'r' }, ctx), { type: 'undo' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 't' }, ctx), { type: 'redo' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'f' }, ctx), { type: 'hint' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'g' }, ctx), { type: 'proofread' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'x' }, ctx), { type: 'lock_digit' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'p' }, ctx), { type: 'pause' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'm' }, ctx), { type: 'mute' });
  assert.deepEqual(resolveDeskKeyCommand({ key: '?' }, ctx), { type: 'help' });

  // Repeat guard on WASD non-repeating actions
  for (const k of ['q', 'f', 'g', 'x', 'p', 'm', '?']) {
    assert.equal(resolveDeskKeyCommand({ key: k, repeat: true }, ctx), null, `WASD repeat blocked on ${k}`);
  }
});

test('W6-P-N03: Global modifier/modal/editable/IME guards (Ctrl+C safe), Enter/Space gridcell & WCAG 2.1.4 Single-Key OFF', () => {
  const std = { keyboardPreset: 'standard', singleKeyShortcuts: true, screen: 'desk' };

  // Global modifier guard blocks Ctrl/Cmd+C -> Proofread and all browser chords except Undo/Redo & Ctrl+Home/End
  assert.equal(resolveDeskKeyCommand({ key: 'c', code: 'KeyC', ctrlKey: true }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: 'c', code: 'KeyC', metaKey: true }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: 'h', code: 'KeyH', ctrlKey: true }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: 'p', code: 'KeyP', ctrlKey: true }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: 'n', code: 'KeyN', ctrlKey: true }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: 'ArrowLeft', altKey: true }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: '1', code: 'Digit1', ctrlKey: true }, std), null);

  assert.deepEqual(resolveDeskKeyCommand({ key: 'z', code: 'KeyZ', ctrlKey: true }, std), { type: 'undo' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true }, std), { type: 'redo' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'y', code: 'KeyY', ctrlKey: true }, std), { type: 'redo' });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'Home', ctrlKey: true }, std), { type: 'nav', home: true, toBoard: true });

  // IME composition, editable fields, open drawers & Pause Curtain guards
  assert.equal(resolveDeskKeyCommand({ key: 'c', isComposing: true }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: '5', keyCode: 229 }, std), null);
  assert.equal(resolveDeskKeyCommand({ key: 'c' }, { ...std, isEditable: true }), null);
  assert.deepEqual(resolveDeskKeyCommand({ key: 'Escape' }, { ...std, isEditable: true }), { type: 'escape' });
  assert.equal(resolveDeskKeyCommand({ key: '5', code: 'Digit5' }, { ...std, activeDrawer: 'pressroom' }), null);
  assert.deepEqual(resolveDeskKeyCommand({ key: 'Escape' }, { ...std, activeDrawer: 'pressroom' }), { type: 'escape' });
  assert.equal(resolveDeskKeyCommand({ key: '5', code: 'Digit5' }, { ...std, paused: true }), null);
  assert.deepEqual(resolveDeskKeyCommand({ key: 'p' }, { ...std, paused: true }), { type: 'resume' });
  assert.equal(resolveDeskKeyCommand({ key: 'p', repeat: true }, { ...std, paused: true }), null);

  // Enter/Space strictly activates gridcells when focused on role="gridcell"
  assert.deepEqual(resolveDeskKeyCommand({ key: 'Enter' }, { ...std, onGridCell: true }), { type: 'grid_activate', key: 'Enter' });
  assert.deepEqual(resolveDeskKeyCommand({ key: ' ' }, { ...std, onGridCell: true }), { type: 'grid_activate', key: ' ' });
  assert.equal(resolveDeskKeyCommand({ key: 'Enter' }, { ...std, onGridCell: false }), null);

  // WCAG 2.1.4 Single-Key Shortcuts: OFF disables ALL single-letter triggers while preserving Arrows/Digits/Erase/Enter/Space/Esc/Ctrl+Z/Y
  for (const preset of ['standard', 'wasd', 'arrows_numpad']) {
    const off = { keyboardPreset: preset, singleKeyShortcuts: false, screen: 'desk', onGridCell: true };
    for (const ch of ['n', 'h', 'c', 'l', 'p', 'm', 'u', 'z', 'y', 'w', 'a', 's', 'd', 'q', 'e', 'r', 't', 'f', 'g', 'x', '?']) {
      assert.equal(resolveDeskKeyCommand({ key: ch }, off), null, `Single-Key OFF must disable "${ch}" in ${preset}`);
    }
    assert.deepEqual(resolveDeskKeyCommand({ key: 'ArrowRight' }, off), { type: 'nav', dr: 0, dc: 1 });
    assert.deepEqual(resolveDeskKeyCommand({ key: 'Home' }, off), { type: 'nav', home: true, toBoard: false });
    assert.deepEqual(resolveDeskKeyCommand({ key: '7', code: 'Digit7' }, off), { type: 'digit', digit: 7, viaShift: false });
    assert.deepEqual(resolveDeskKeyCommand({ key: 'Backspace' }, off), { type: 'erase' });
    assert.deepEqual(resolveDeskKeyCommand({ key: 'Enter' }, off), { type: 'grid_activate', key: 'Enter' });
    assert.deepEqual(resolveDeskKeyCommand({ key: ' ' }, off), { type: 'grid_activate', key: ' ' });
    assert.deepEqual(resolveDeskKeyCommand({ key: 'Escape' }, off), { type: 'escape' });
    assert.deepEqual(resolveDeskKeyCommand({ key: 'z', code: 'KeyZ', ctrlKey: true }, off), { type: 'undo' });
    assert.deepEqual(resolveDeskKeyCommand({ key: 'y', code: 'KeyY', ctrlKey: true }, off), { type: 'redo' });
  }
});
