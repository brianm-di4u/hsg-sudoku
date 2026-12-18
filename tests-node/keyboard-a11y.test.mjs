import test from 'node:test';
import assert from 'node:assert/strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { M_ALPHA_CENTER_CELL, M_ALPHA_CELLS_SORTED } from '../src/core/houses.js';
import {
  ALPHA_BRIDGES,
  COMPLETE_ARCHIVE_LABEL,
  LIVE_REGION_THROTTLE_MS,
  buildForcedColorsCanvasPalette,
  computeRelativeLuminance,
  computeWoodcutInvert,
  createLiveAnnouncer,
  formatCellAriaLabel,
  formatCompactHintSwapText,
  formatDeskGuideCopy,
  getKbdHintsForPrefs,
  getNotesKeyLabel,
  isTouchOrNoSingleKey,
  parseCssRgb,
  pickDailyTierForPlayer,
  resolveActionBarZoomTier,
  resolveCoverBypassActions,
  resolveCoverPrimaryAction,
  resolveDeskKeyCommand,
} from '../src/ui/broadsheet-ui.js';
import { BREAKPOINTS } from '../src/render/layout-metrics.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

  // NumLock-OFF Numpad1..9 (e.g. key='End', code='Numpad1', shiftKey=false) still resolves as digit 1 via event.code
  assert.deepEqual(resolveDeskKeyCommand({ key: 'End', code: 'Numpad1', shiftKey: false }, ctx), { type: 'digit', digit: 1, viaShift: false });
  assert.deepEqual(resolveDeskKeyCommand({ key: 'ArrowLeft', code: 'Numpad4', shiftKey: false }, ctx), { type: 'digit', digit: 4, viaShift: false });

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

// ============================================================================
// W5-S5-03: Live forced-colors Luminance/Woodcut Sync & 125-200% Zoom Tiers
// ============================================================================

test('W5-S5-03: parseCssRgb, computeRelativeLuminance, computeWoodcutInvert & buildForcedColorsCanvasPalette', () => {
  assert.deepEqual(parseCssRgb('rgb(0, 0, 0)'), { r: 0, g: 0, b: 0 });
  assert.deepEqual(parseCssRgb('rgba(255, 255, 255, 1)'), { r: 255, g: 255, b: 255 });
  assert.deepEqual(parseCssRgb('#1C1815'), { r: 28, g: 24, b: 21 });
  assert.deepEqual(parseCssRgb('#f3e'), { r: 255, g: 51, b: 238 });
  assert.equal(parseCssRgb('invalid'), null);

  assert.equal(computeRelativeLuminance({ r: 0, g: 0, b: 0 }), 0);
  assert.ok(Math.abs(computeRelativeLuminance({ r: 255, g: 255, b: 255 }) - 1) < 1e-6);
  assert.ok(computeRelativeLuminance('#1C1815') < 0.05);
  assert.ok(computeRelativeLuminance('#F3E9D2') > 0.75);

  // Dark HCM overrides even saved 'daylight' theme -> woodcut invert TRUE
  assert.equal(computeWoodcutInvert({ forcedColorsActive: true, osCanvasRgb: 'rgb(0, 0, 0)', theme: 'daylight' }), true);
  assert.equal(computeWoodcutInvert({ forcedColorsActive: true, osCanvasRgb: 'rgb(32, 32, 32)', theme: 'daylight' }), true);
  // Light HCM overrides even saved 'night_lamp' theme -> woodcut invert FALSE
  assert.equal(computeWoodcutInvert({ forcedColorsActive: true, osCanvasRgb: 'rgb(255, 255, 255)', theme: 'night_lamp' }), false);
  // Non-HCM follows theme polarity
  assert.equal(computeWoodcutInvert({ forcedColorsActive: false, osCanvasRgb: 'rgb(0, 0, 0)', theme: 'daylight' }), false);
  assert.equal(computeWoodcutInvert({ forcedColorsActive: false, osCanvasRgb: 'rgb(255, 255, 255)', theme: 'night_lamp' }), true);

  const fcPal = buildForcedColorsCanvasPalette({
    canvas: 'rgb(0, 0, 0)', canvasText: 'rgb(255, 255, 255)',
    highlight: 'rgb(26, 235, 255)', highlightText: 'rgb(0, 0, 0)',
    buttonBorder: 'rgb(255, 255, 255)', grayText: 'rgb(63, 242, 63)', linkText: 'rgb(255, 255, 0)',
  });
  assert.equal(fcPal.cell_bg, 'rgb(0, 0, 0)');
  assert.equal(fcPal.given_digit, 'rgb(255, 255, 255)');
  assert.equal(fcPal.player_digit, 'rgb(255, 255, 0)');
  assert.equal(fcPal.focus_ring, 'rgb(26, 235, 255)');
  assert.equal(fcPal.m_alpha_vein, 'rgb(255, 255, 255)');
  assert.equal(fcPal.grid_hairline, 'rgb(63, 242, 63)');
  assert.equal(buildForcedColorsCanvasPalette(null), null);
});

test('W5-S5-03: resolveActionBarZoomTier (16px icons >=19px rem, hidden >=22px rem) & CSS a11y rules', () => {
  assert.equal(resolveActionBarZoomTier(16), 'standard');
  assert.equal(resolveActionBarZoomTier(18.9), 'standard');
  assert.equal(resolveActionBarZoomTier(19), 'compact_icon');
  assert.equal(resolveActionBarZoomTier(20), 'compact_icon'); // 125% zoom
  assert.equal(resolveActionBarZoomTier(21.9), 'compact_icon');
  assert.equal(resolveActionBarZoomTier(22), 'text_only');
  assert.equal(resolveActionBarZoomTier(24), 'text_only'); // 150% zoom
  assert.equal(resolveActionBarZoomTier(32), 'text_only'); // 200% zoom

  const css = fs.readFileSync(path.join(ROOT, 'src/styles/broadsheet.css'), 'utf8');
  assert.match(css, /html\[data-woodcut-invert="true"\] \.woodcut-img\{filter:url\(#hsg-night-woodcut\)\}/);
  assert.match(css, /\.act-label\{font-size:\.6875rem/);
  assert.match(css, /html\[data-zoom-tier="compact_icon"\] \.keycap-action \.icon\{width:16px;height:16px\}/);
  assert.match(css, /html\[data-zoom-tier="text_only"\] \.keycap-action \.icon[^{]*\{display:none\}/);
  assert.match(css, /@media \(forced-colors:active\)\{[\s\S]*ButtonBorder[\s\S]*3px solid Highlight/);
  assert.equal(/Numpad-Only/i.test(fs.readFileSync(path.join(ROOT, 'src/ui/broadsheet-ui.js'), 'utf8')), false);
});

// ============================================================================
// W8-B07 / W8-B08: Cover CTA Deduplication, Touch-Safe Whispers & Tablist A11y
// ============================================================================

test('W6-S2-01 / W6-S2-02: Cover primary + bypass actions never duplicate, emit zero "All Editions", and lead fresh Day-2+ mornings with Classic', () => {
  const mkState = (over = {}) => ({
    todayDateKey: '2026-12-03', // Thursday -> featured Hard
    slots: [null, null, null],
    activeSlotIndex: 0,
    ledgers: {
      classic: { totalSolves: 0, dailyCompleted: {}, bestTimesMs: {} },
      vein: { totalSolves: 0, veinSolves: 0, dailyCompleted: {}, bestTimesMs: {} },
    },
    ...over,
  });
  const sig = (a) => (!a ? null : (a.kind === 'intro' ? 'intro' : (a.kind === 'editions' ? 'editions' : `${a.kind}:${a.mode}:${a.tier}`)));
  const assertNoEditionsOrDupes = (label, p, b) => {
    const items = [p, b.slot1, b.slot2].filter(Boolean);
    for (const it of [b.slot1, b.slot2].filter(Boolean)) {
      assert.notEqual(it.kind, 'editions', `${label}: bypass must never emit duplicate "All Editions"`);
      assert.equal(/All Editions/i.test(it.label), false, `${label}: bypass label must never duplicate "All Editions"`);
    }
    const sigs = items.map(sig);
    assert.equal(new Set(sigs).size, sigs.length, `${label}: zero duplicate Cover CTAs (${sigs.join(', ')})`);
  };

  // 1. Visit-1 Monday (2026-11-30 -> featured Easy): Primary Easy Classic, Slot1 Medium Classic, Slot2 Alpha Fault Primer
  const mon1 = mkState({ todayDateKey: '2026-11-30' });
  const monP = resolveCoverPrimaryAction(mon1), monB = resolveCoverBypassActions(mon1);
  assert.equal(sig(monP), 'daily:classic:easy');
  assert.equal(sig(monB.slot1), 'daily:classic:medium');
  assert.equal(sig(monB.slot2), 'intro');
  assertNoEditionsOrDupes('Visit-1 Monday', monP, monB);

  // 2. Visit-1 Thursday (featured Hard): Slot1 qualified as Today's Featured: Hard, Slot2 Alpha Fault Primer
  const thu1 = mkState();
  const thuP = resolveCoverPrimaryAction(thu1), thuB = resolveCoverBypassActions(thu1);
  assert.equal(sig(thuP), 'daily:classic:easy');
  assert.equal(thuB.slot1.label, "Today's Featured: Hard");
  assert.equal(sig(thuB.slot2), 'intro');
  assertNoEditionsOrDupes('Visit-1 Thu', thuP, thuB);

  // 3. Same-day Post-Solve #1 (veinSolves === 0, today Classic completed >= 1): Primary Alpha Fault Primer, Slot1 Today's Medium Classic, Slot2 Featured Hard (zero All Editions)
  const post1 = mkState({ ledgers: { classic: { totalSolves: 1, dailyCompleted: { '2026-12-03': ['easy'] }, bestTimesMs: { easy: 60000 } }, vein: { totalSolves: 0, veinSolves: 0, dailyCompleted: {}, bestTimesMs: {} } } });
  const p1P = resolveCoverPrimaryAction(post1), p1B = resolveCoverBypassActions(post1);
  assert.equal(sig(p1P), 'intro');
  assert.equal(sig(p1B.slot1), 'daily:classic:medium');
  assert.equal(sig(p1B.slot2), 'daily:classic:hard');
  assertNoEditionsOrDupes('Post-Solve-1 same day', p1P, p1B);

  // 4. W6-S2-02: Day-2+ Fresh Morning (totalSolves >= 1, veinSolves === 0, today Classic completed === 0):
  //    Primary leads with Today's [Tier] Classic, while Alpha Fault Primer sits in bypass slot2!
  const day2Fresh = mkState({
    todayDateKey: '2026-12-04', // Friday -> featured Hard
    ledgers: {
      classic: { totalSolves: 2, dailyCompleted: { '2026-12-03': ['easy'] }, bestTimesMs: { easy: 60000 } },
      vein: { totalSolves: 0, veinSolves: 0, dailyCompleted: {}, bestTimesMs: {} },
    },
  });
  const d2P = resolveCoverPrimaryAction(day2Fresh), d2B = resolveCoverBypassActions(day2Fresh);
  assert.equal(sig(d2P), 'daily:classic:medium', 'Day-2+ fresh morning leads Primary CTA with Today\'s Classic (stepped to Medium)');
  assert.match(d2P.label, /^Today's Medium Classic$/);
  assert.equal(sig(d2B.slot2), 'intro', 'Day-2+ fresh morning offers Alpha Fault Primer in bypass slot2');
  assertNoEditionsOrDupes('Day-2+ Fresh Morning', d2P, d2B);

  // 5. Returning Easy-only player on Thu (veinSolves > 0, no Medium+ solves): Thu Vein steps through Medium, zero All Editions
  const retEasy = mkState({
    ledgers: {
      classic: { totalSolves: 1, dailyCompleted: { '2026-12-03': ['easy'] }, bestTimesMs: { easy: 60000 } },
      vein: { totalSolves: 1, veinSolves: 1, dailyCompleted: {}, bestTimesMs: { easy: 70000 } },
    },
  });
  assert.equal(pickDailyTierForPlayer(retEasy, 'vein').tier, 'medium');
  const rP = resolveCoverPrimaryAction(retEasy), rB = resolveCoverBypassActions(retEasy);
  assert.equal(sig(rP), 'daily:classic:medium');
  assert.equal(sig(rB.slot1), 'daily:classic:hard');
  assert.equal(sig(rB.slot2), 'daily:vein:medium');
  assert.equal(rB.slot2.label, 'Thermal Vein (Medium)');
  assertNoEditionsOrDupes('Returning Easy Thu', rP, rB);

  // 6. Returning player after Classic Medium solved -> Primary Classic Hard, distinct Classic slot1, Vein Hard slot2
  const retVein = mkState({
    ledgers: {
      classic: { totalSolves: 2, dailyCompleted: { '2026-12-03': ['easy', 'medium'] }, bestTimesMs: { easy: 60000, medium: 90000 } },
      vein: { totalSolves: 1, veinSolves: 1, dailyCompleted: {}, bestTimesMs: { easy: 70000 } },
    },
  });
  const rvP = resolveCoverPrimaryAction(retVein), rvB = resolveCoverBypassActions(retVein);
  assert.equal(sig(rvP), 'daily:classic:hard'); // now hasMediumPlusSolve is true -> featured Hard Classic
  assert.equal(sig(rvB.slot2), 'daily:vein:hard');
  assertNoEditionsOrDupes('Returning Experienced Thu', rvP, rvB);

  // 7. Unfinished draft covers collapse unused slot to null cleanly with zero 'All Editions'
  const draftClassic = mkState({
    slots: [{ mode: 'classic', tier: 'hard', dateKey: '2026-12-03', label: "Today's Classic Daily · Hard", placedCount: 3, notesCount: 0, filledCount: 33, solved: false, hasDraft: true, rules: { relaxed: false, pureNewsprint: false } }, null, null],
    ledgers: {
      classic: { totalSolves: 2, dailyCompleted: {}, bestTimesMs: { medium: 90000 } },
      vein: { totalSolves: 1, veinSolves: 1, dailyCompleted: {}, bestTimesMs: { easy: 70000 } },
    },
  });
  const dcP = resolveCoverPrimaryAction(draftClassic), dcB = resolveCoverBypassActions(draftClassic);
  assert.equal(dcP.kind, 'continue_slot');
  assert.equal(dcB.slot1, null, 'Continuing Classic draft collapses unused bypass slot1 to null');
  assert.equal(sig(dcB.slot2), 'daily:vein:hard');
  assertNoEditionsOrDupes('Unfinished Classic Draft', dcP, dcB);
});

test('W6-S1-04 / W6-S2-03 / W6-S5-06: Modality-safe touch whispers, zero dangling Tap suffixes, Ledger jump & Pressroom roving tablist', () => {
  const fineWin = { matchMedia: () => ({ matches: false }) };
  const coarseWin = { matchMedia: (q) => ({ matches: q.includes('coarse') }) };
  const deskMetrics = { breakpoint: BREAKPOINTS.DESKTOP_WIDE };
  const landMetrics = { breakpoint: BREAKPOINTS.MOBILE_LANDSCAPE };
  const portMetrics = { breakpoint: BREAKPOINTS.MOBILE_PORTRAIT };

  assert.equal(isTouchOrNoSingleKey({ prefs: { singleKeyShortcuts: true } }, deskMetrics, fineWin), false);
  assert.equal(isTouchOrNoSingleKey({ prefs: { singleKeyShortcuts: false } }, deskMetrics, fineWin), true);
  assert.equal(isTouchOrNoSingleKey({ prefs: { singleKeyShortcuts: true } }, landMetrics, fineWin), true);
  assert.equal(isTouchOrNoSingleKey({ prefs: { singleKeyShortcuts: true } }, portMetrics, fineWin), true);
  assert.equal(isTouchOrNoSingleKey({ prefs: { singleKeyShortcuts: true } }, deskMetrics, coarseWin), true);

  // Zero dangling '· Tap' suffixes in main.js or broadsheet-ui.js
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/broadsheet-ui.js'), 'utf8');
  assert.equal(/·\s*Tap['"`]/.test(mainSrc), false, 'Zero dangling "· Tap" suffixes in src/main.js');
  assert.equal(/·\s*Tap['"`]/.test(uiSrc), false, 'Zero dangling "· Tap" suffixes in src/ui/broadsheet-ui.js');

  // HTML structure for Pressroom roving tablist & 1-tap Jump to Edition Ledgers
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
  assert.match(html, /id="pressroom-tabs"[^>]*role="tablist"/, 'W6-S5-06: #pressroom-tabs has role="tablist"');
  assert.match(html, /id="tab-settings"[^>]*tabindex="0"/, 'W6-S5-06: #tab-settings starts with tabindex="0"');
  assert.match(html, /id="tab-scrapbook"[^>]*tabindex="-1"/, 'W6-S5-06: #tab-scrapbook starts with tabindex="-1"');
  assert.match(html, /id="tab-colophon"[^>]*tabindex="-1"/, 'W6-S5-06: #tab-colophon starts with tabindex="-1"');
  assert.match(html, /id="btn-jump-ledgers"[^>]*data-act="jumpLedgers">Jump to Edition Ledgers</, 'W6-S2-03: Jump to Edition Ledgers button mounted');
  assert.match(html, /id="scrapbook-ledgers-section"/, 'W6-S2-03: Separated Edition Ledgers target section present');
});

// ============================================================================
// Wave-9 Track C: Dynamic Preset Badges/Guide, Modality Verbs, solvedTiers,
//                 Modal Slip Focus Return & Consult Dock / Editorial Guards
// ============================================================================

test('W6-S2-01 & W6-S5-04: Dynamic .kbd-hint maps, Rung-2 Notes key & Compositor Desk Guide across presets, Single-Key OFF & touch', () => {
  // 1. Dynamic .kbd-hint mappings per preset & singleKeyShortcuts
  assert.deepEqual(getKbdHintsForPrefs({ keyboardPreset: 'standard', singleKeyShortcuts: true }), { undo: 'Z', redo: 'Y', erase: '⌫', pencil: 'N', hint: 'H', proofread: 'C' });
  assert.deepEqual(getKbdHintsForPrefs({ keyboardPreset: 'wasd', singleKeyShortcuts: true }), { undo: 'R', redo: 'T', erase: 'E', pencil: 'Q', hint: 'F', proofread: 'G' });
  assert.deepEqual(getKbdHintsForPrefs({ keyboardPreset: 'arrows_numpad', singleKeyShortcuts: true }), { undo: '−', redo: '', erase: '⌫', pencil: '+', hint: '/', proofread: '' });
  assert.deepEqual(getKbdHintsForPrefs({ keyboardPreset: 'standard', singleKeyShortcuts: false }), { undo: '', redo: '', erase: '⌫', pencil: '', hint: '', proofread: '' });
  assert.deepEqual(getKbdHintsForPrefs({ keyboardPreset: 'wasd', singleKeyShortcuts: false }), { undo: '', redo: '', erase: '⌫', pencil: '', hint: '', proofread: '' });
  assert.deepEqual(getKbdHintsForPrefs({ keyboardPreset: 'arrows_numpad', singleKeyShortcuts: false }), { undo: '−', redo: '', erase: '⌫', pencil: '+', hint: '/', proofread: '' });

  // 2. Dynamic Notes key label
  assert.equal(getNotesKeyLabel({ keyboardPreset: 'standard', singleKeyShortcuts: true }), 'N');
  assert.equal(getNotesKeyLabel({ keyboardPreset: 'wasd', singleKeyShortcuts: true }), 'Q');
  assert.equal(getNotesKeyLabel({ keyboardPreset: 'arrows_numpad', singleKeyShortcuts: true }), '+');
  assert.equal(getNotesKeyLabel({ keyboardPreset: 'standard', singleKeyShortcuts: false }), '');
  assert.equal(getNotesKeyLabel({ keyboardPreset: 'wasd', singleKeyShortcuts: false }), '');
  assert.equal(getNotesKeyLabel({ keyboardPreset: 'arrows_numpad', singleKeyShortcuts: false }), '+');

  // 3. Truthful Compositor's Desk Guide across presets, singleKeyShortcuts, inputStyle & touch
  const stdSmart = formatDeskGuideCopy({ keyboardPreset: 'standard', singleKeyShortcuts: true, inputStyle: 'smart' }, false);
  assert.ok(stdSmart.includes('Click any square') && stdSmart.includes('press L') && stdSmart.includes('Press N') && !/\bTap\b/i.test(stdSmart));

  const wasdSmart = formatDeskGuideCopy({ keyboardPreset: 'wasd', singleKeyShortcuts: true, inputStyle: 'smart' }, false);
  assert.ok(wasdSmart.includes('WASD') && wasdSmart.includes('press X') && wasdSmart.includes('Press Q'));
  assert.equal(wasdSmart.includes('press L') || wasdSmart.includes('Press N') || /\bTap\b/i.test(wasdSmart), false, 'WASD guide must not leak Standard L/N or Tap');

  const numSmart = formatDeskGuideCopy({ keyboardPreset: 'arrows_numpad', singleKeyShortcuts: true, inputStyle: 'smart' }, false);
  assert.ok(numSmart.includes('Arrows') && numSmart.includes('Numpad 1–9') && numSmart.includes('Press +'));
  assert.equal(numSmart.includes('press L') || numSmart.includes('Press N') || numSmart.includes('press X') || /\bTap\b/i.test(numSmart), false);

  const noSingle = formatDeskGuideCopy({ keyboardPreset: 'standard', singleKeyShortcuts: false, inputStyle: 'smart' }, false);
  assert.ok(noSingle.includes('Click any square') && noSingle.includes('Shift+1–9'));
  assert.equal(noSingle.includes('press L') || noSingle.includes('Press N') || /\bTap\b/i.test(noSingle), false);

  const cellFirst = formatDeskGuideCopy({ keyboardPreset: 'standard', singleKeyShortcuts: true, inputStyle: 'cell_first' }, false);
  assert.equal(cellFirst.includes('lock & stamp') || cellFirst.includes('press L'), false, 'Cell-First guide omits lock-and-stamp');

  const digitFirstWasd = formatDeskGuideCopy({ keyboardPreset: 'wasd', singleKeyShortcuts: true, inputStyle: 'digit_first' }, false);
  assert.ok(digitFirstWasd.includes('Click a digit to pin') && digitFirstWasd.includes('filled square and press X') && digitFirstWasd.includes('Press Q'));

  for (const style of ['smart', 'cell_first', 'digit_first']) {
    const touchCopy = formatDeskGuideCopy({ keyboardPreset: 'wasd', singleKeyShortcuts: true, inputStyle: style }, true);
    assert.ok(/\bTap\b/i.test(touchCopy), `Touch ${style} guide uses Tap`);
    assert.equal(/\bClick\b|WASD|Numpad|press L|press X|Press N|Press Q/.test(touchCopy), false, `Touch ${style} guide leaks zero mouse/hotkey copy: ${touchCopy}`);
  }
});

for (const keyboardPreset of ['standard', 'wasd', 'arrows_numpad']) {
  for (const inputStyle of ['smart', 'digit_first', 'cell_first']) {
    test(`Guide distinguishes tray and keyboard • ${keyboardPreset} • ${inputStyle}`, () => {
      for (const singleKeyShortcuts of [true, false]) for (const touch of [false, true]) {
        const guide = formatDeskGuideCopy({ keyboardPreset, inputStyle, singleKeyShortcuts }, touch);
        const offered = singleKeyShortcuts && !touch && keyboardPreset !== 'arrows_numpad' && inputStyle !== 'cell_first';
        assert.equal(/press [LX]\b/i.test(guide), offered, guide);
        if (offered) assert.ok(guide.includes('filled square and press ' + (keyboardPreset === 'wasd' ? 'X' : 'L')), guide);
        assert.equal(guide.includes('Hold a tray digit'), inputStyle === 'smart', guide);
        if (inputStyle === 'cell_first') assert.doesNotMatch(guide, /pin|lock/i);
        if (inputStyle === 'digit_first') assert.match(guide, /a digit to pin.*release/i);
      }
    });
  }
}

test('W6-S2-06: Persisted ledger.solvedTiers preserves Thu–Sun progression for Relaxed/Assisted Free Medium+ solves after Slot-3 rotation', () => {
  const mkThu = (solvedTiers) => ({
    todayDateKey: '2026-12-03', // Thursday -> featured Hard
    slots: [null, null, null], // Slot 3 rotated out
    activeSlotIndex: 0,
    ledgers: {
      classic: { totalSolves: 2, dailyCompleted: {}, bestTimesMs: {}, solvedTiers },
      vein: { totalSolves: 1, veinSolves: 1, dailyCompleted: {}, bestTimesMs: {}, solvedTiers: { easy: true, medium: false, hard: false, expert: false } },
    },
  });

  const relaxedMed = mkThu({ easy: true, medium: true, hard: false, expert: false });
  assert.equal(pickDailyTierForPlayer(relaxedMed, 'classic').tier, 'hard', 'Persisted Medium solvedTier unlocks Thu featured Hard');
  assert.equal(pickDailyTierForPlayer(relaxedMed, 'vein').tier, 'hard', 'Persisted Medium solvedTier unlocks Thu Vein Hard');
  assert.equal(resolveCoverPrimaryAction(relaxedMed).tier, 'hard');

  const easyOnly = mkThu({ easy: true, medium: false, hard: false, expert: false });
  assert.equal(pickDailyTierForPlayer(easyOnly, 'classic').tier, 'medium', 'Easy-only player still steps through Medium on Thu');
});

test('W6-P-N04, W6-S2-02/03/07/08 & W6-S1-06: Inline slip focus return, Consult focus/speech, Bridges opener, Visit-1 gating & editorial copy', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/broadsheet-ui.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');

  // W6-P-N04 (CD-WF6-39) & W6-S3-01 (CD-WF6-47): Shared SLIP_RETURN_FOCUS + closeSlip covering all 8 inline slips & pendingPureTarget reset
  for (const [slip, ret] of [
    ['preview-relaxed-slip', 'set-relaxed'],
    ['preview-pure-slip', 'set-pure'],
    ['preview-autocheck-slip', 'set-autocheck'],
    ['set-restart-confirm', 'set-btn-restart'],
    ['set-clear-step1', 'set-btn-clear-all'],
    ['set-clear-step2', 'set-btn-clear-all'],
    ['pause-restart-confirm', 'pause-btn-restart'],
    ['keepsake-share-slip', 'keepsake-share-btn'],
  ]) {
    assert.ok(uiSrc.includes(`'${slip}': '${ret}'`), `SLIP_RETURN_FOCUS maps ${slip} -> ${ret}`);
  }
  assert.match(uiSrc, /const closeSlip = \(id\) => \{[\s\S]*if \(id === 'preview-pure-slip'\) pPt = null;[\s\S]*const ret = SLIP_RETURN_FOCUS\[id\]; if \(ret\) tryFocus\(G\(ret\)\);/);

  // W6-S2-03: Consult Dock preserves focus across action rebuild & announces Stage-2 / Confirm Rewind
  // W5-S5-01: first-button restoration could turn Explain into Apply.
  assert.ok(uiSrc.includes('if (previous === dockStep)') && uiSrc.includes('if (interactive && action === safe) dockFocus = b;'));
  assert.ok(uiSrc.includes('else tryFocus(dockFocus);') && uiSrc.includes('if (!tryFocus(cb.get(dockCaller))) fAC(sn.selectedCell);'));
  assert.ok(!uiSrc.includes("tryFocus(Q(aE, 'button'))"));
  assert.match(mainSrc, /advanceHint: \(\) => \{[\s\S]*if \(r\.hint\?\.stage2\?\.explainText\) ui\.announce\('polite', r\.hint\.stage2\.explainText\);/);
  assert.match(mainSrc, /rewindToLastClean\(pl\) \{[\s\S]*if \(r\.confirmation\?\.message\) ui\.announce\('polite', r\.confirmation\.message\);/);

  // W6-S2-02: Visit-1 whisper stays mounted with general fallback until Move 1
  assert.match(mainSrc, /shortText: 'Find a one-digit square', cta: 'Tip ▸'/);
  assert.match(mainSrc, /if \(ui\.getOnboardingWhisper\(\)\?\.kind === 'visit1'\) \{[\s\S]*descV1\(st, SN\(\)\.selectedCell\) \|\| v1Fb\(st\)/);

  // W6-S2-07 & W6-S2-08 & W6-P-N01: Cross-drawer opener preserved, Daily aria-pressed & Restart gated on puzzleInstanceId
  assert.match(uiSrc, /if \(!cd\?\.closest\?\.\('\.broadsheet-drawer'\) \|\| !dOpen\) dOpen = cd;/, 'W6-S2-07: preserves original non-drawer opener');
  assert.match(uiSrc, /openBridges: \(\) => \{ act\.openDrawer\?\.\('colophon', tg\); scrollInto\(G\('field-note-diagram'\)\?\.closest\?\.\('section'\)/, 'W6-S2-07: scrolls Field Note parent section respecting reducedMotion');
  assert.match(uiSrc, /if \(iD\) P\(b, !!st\.puzzleInstanceId && st\.dateKey === st\.todayDateKey && st\.mode === aEdM && st\.tier === tr\);/, 'W6-S2-08: gates Daily aria-pressed on active puzzleInstanceId');
  assert.match(uiSrc, /const hI = !!st\.puzzleInstanceId, rB = G\('set-btn-restart'\);\s*if \(rB\) \{ rB\.disabled = !hI; rB\.hidden = !hI; \}/, 'W6-P-N01: hides/disables #set-btn-restart on Cold Cover');

  // W6-S1-06: VOL. CIII fallback, Night Lamp evening dispatch, gouache Colophon & Archivist Archive gloss
  assert.match(html, /VOL\. CIII/);
  assert.match(html, /Original woodcut, gouache, and desk illustrations were created with AI image tools\./);
  assert.match(html, /Master Archivist · Complete Press Morgue \(Archive\) · 28\/28/);
  assert.match(uiSrc, /tonight's proof sheets settle dry/);
  assert.match(uiSrc, /the Alpha Fault primer sheet leaves the pressroom dry\./);
});

test('W10-TrackC (W6-S1-01/04, W6-S2-03/04/05, W6-S3-02, W6-S6-01): Plain-English BCAP & Hint swap ribbon, unified (Archive) gloss, Cover almanac, Scrapbook framing, activeRules & Desk alerts', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/broadsheet-ui.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');

  // 1. W6-S1-04 (CD-WF6-45): Plain-English BCAP captions (zero R#C# shorthand), while formatCellAriaLabel() stays verbatim
  assert.equal(Object.keys(ALPHA_BRIDGES).length, 4);
  for (const [id, br] of Object.entries(ALPHA_BRIDGES)) {
    assert.equal(/\bR\dC\d\b/i.test(br.caption), false, `W6-S1-04: ALPHA_BRIDGES.${id} caption must not contain algebraic R#C#: ${br.caption}`);
    assert.ok(/(?:Row|Column) \d/.test(br.caption), `W6-S1-04: ALPHA_BRIDGES.${id} uses plain spoken coordinates`);
  }
  assert.match(ALPHA_BRIDGES.r1.caption, /Row 2, Columns 2 & 6/);
  assert.match(ALPHA_BRIDGES.r7.caption, /Row 8, Columns 4 & 8/);
  assert.match(ALPHA_BRIDGES.c1.caption, /Column 2, Rows 2 & 7/);
  assert.match(ALPHA_BRIDGES.c7.caption, /Column 8, Rows 3 & 8/);

  // 2. W6-S1-01 (CD-WF6-45): Unified COMPLETE_ARCHIVE_LABEL with '(Archive)' gloss & zero un-glossed 'Press Morgue'
  assert.equal(COMPLETE_ARCHIVE_LABEL, 'Complete Press Morgue (Archive) · 28/28');
  assert.equal(/press\s+morgue(?!\s*\(archive\))/i.test(uiSrc), false, 'W6-S1-01: zero un-glossed "Press Morgue" in src/ui/broadsheet-ui.js');
  assert.equal(/press\s+morgue(?!\s*\(archive\))/i.test(html), false, 'W6-S1-01: zero un-glossed "Press Morgue" in src/index.html');

  // 3. W6-S2-03 (CD-WF6-17/45): Concise plain-English location-first compact Hint State-B swap ribbons (zero R#C#)
  const s1Swap = formatCompactHintSwapText({
    kind: 'HINT_A', stage: 1,
    hint: { techniqueLabel: 'Hidden Single', stage1: { houseLabels: ['Row 4'], nudgeText: 'Look for a Hidden Single in Row 4.' } },
  });
  assert.equal(s1Swap, 'Row 4 · Hidden Single');
  const s2Place = formatCompactHintSwapText({
    kind: 'HINT_A', stage: 2,
    hint: { techniqueLabel: 'Hidden Single', placements: [{ cell: 28, digit: 9 }], stage1: { houseLabels: ['Row 4'] }, stage2: { targetCells: [28] } },
  });
  assert.equal(s2Place, 'Row 4, Col 2 = 9');
  const s2Elim = formatCompactHintSwapText({
    kind: 'HINT_A', stage: 2,
    hint: { techniqueLabel: 'Locked Candidates', stage1: { houseLabels: ['Row 4'] }, stage2: { targetCells: [30], eliminatedDigits: [7] } },
  });
  assert.equal(s2Elim, 'Row 4 · Remove 7');
  for (const s of [s1Swap, s2Place, s2Elim]) {
    assert.equal(/\bR\dC\d\b/i.test(s), false, `Compact Hint swap must contain zero R#C# tokens: ${s}`);
  }

  // 4. W6-S2-04: Scrapbook open resets scrollTop=0, lower cards scroll with -2px offset, Cover stub says 'Return to Front Page'
  assert.match(uiSrc, /else if \(name === 'scrapbook'\) \{ const bd = Q\(G\('drawer-pressroom'\), '\.drawer-body'\); if \(bd\) bd\.scrollTop = 0; \}/);
  assert.match(uiSrc, /bd\.getBoundingClientRect\(\)\.top\) - 2\)/);
  assert.match(uiSrc, /lScr === 'cover' \? 'Return to Front Page' : 'Return to Desk'/);

  // 5. W6-S2-05: 390px Cover almanac threshold <480 + non-breaking spaces & <430px 'Clippings k/28' with full aria-label
  assert.match(uiSrc, /vw < 480 \|\| iLC\)/);
  assert.match(uiSrc, /143°F · 47\\u00A0VENTS/);
  assert.match(uiSrc, /vw < 430 \? `Clippings \$\{st\.activeClipCount\}\/28` : `Press Clippings \$\{st\.activeClipCount\}\/28`/);
  assert.match(uiSrc, /SA\(G\('cover-link-scrapbook'\), 'aria-label', `Press Clippings \$\{st\.activeClipCount\} of 28`\)/);

  // 6. W6-S3-02 & W6-S6-01: Bidirectional active-slot notes + ackedBannerText + desk-visible data-alert
  assert.match(uiSrc, /set-relaxed-active-note|aN\('relaxed', 'relaxed'\)/);
  assert.match(uiSrc, /aN\('pure', 'pureNewsprint'\)/);
  assert.match(uiSrc, /aN\('autocheck', 'autoCheck'\)/);
  assert.match(uiSrc, /ackedBannerText/);
  assert.equal(/\bcWd\b/.test(uiSrc), false, 'W6-S6-01: sticky boolean cWd removed in favor of ackedBannerText');
  assert.match(uiSrc, /btn\.dataset\.alert = 'true'/);
});
