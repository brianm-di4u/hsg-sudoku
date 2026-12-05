import test from 'node:test';
import assert from 'node:assert/strict';

import { M_ALPHA_CENTER_CELL, M_ALPHA_CELLS_SORTED } from '../src/core/houses.js';
import {
  LIVE_REGION_THROTTLE_MS,
  createLiveAnnouncer,
  formatCellAriaLabel,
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
