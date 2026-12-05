// Layer 6: 16-Surface Folded Broadsheet UI Controller.
// Drives Cover, Active Desk, 48/44/56px Post-Solve Ribbons, Single-Mount M-09 Controls,
// 81 Flush Voronoi Cells, Unified Consult Dock, Pause Curtain, Edition Switcher & Pressroom.
// Strictly imports Layers 0..5 only (downward-only acyclic DAG, inline.mjs safe).

import { PALETTES } from '../core/config.js';
import { BOARD_SIZE, CELL_COL, CELL_COUNT, CELL_ROW, IS_VEIN_CELL, M_ALPHA_CENTER_CELL, isVeinMode } from '../core/houses.js';
import { DAILY_TIERS, EDITION_TITLES, formatDateShort, formatDatelineShort, getDayOfWeekUtc, getFeaturedTierForDate } from '../core/daily.js';
import { CLIPPING_BEATS, PRESS_CLIPPINGS, getBeatMeta, getClippingById } from '../data/clippings.js';
import { BREAKPOINTS } from '../render/layout-metrics.js';
import { DESK_PHASES } from '../render/motion-fsm.js';

const TIER_LABELS = Object.freeze({ easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' });
const TIER_COMPACT = Object.freeze({ easy: 'Easy', medium: 'Med', hard: 'Hard', expert: 'Exp' });

export const ALPHA_BRIDGES = Object.freeze({
  r1: { label: 'R2 Bridge', cells: [10, 14], lineKind: 'row', lineIdx: 1, caption: 'Row 2 shares two Thermal Vein squares (R2C2 & R2C6). A digit confined to both clears Row 2 or the remaining 7 Vein squares.' },
  r7: { label: 'R8 Bridge', cells: [66, 70], lineKind: 'row', lineIdx: 7, caption: 'Row 8 shares two Thermal Vein squares (R8C4 & R8C8). Candidates locked to this bridge clear Row 8 or the Thermal Vein.' },
  c1: { label: 'C2 Bridge', cells: [10, 46], lineKind: 'col', lineIdx: 1, caption: 'Column 2 intersects the Alpha Fault at R2C2 & R6C2, forming a vertical Vein-to-Column pointing bridge.' },
  c7: { label: 'C8 Bridge', cells: [34, 70], lineKind: 'col', lineIdx: 7, caption: 'Column 8 intersects the Alpha Fault at R4C8 & R8C8, mirroring Column 2 across the 180-degree symmetric fault line.' },
});

export const CONTROLS_ORDER = Object.freeze({
  desktop_landscape: Object.freeze(['digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'undo', 'redo', 'erase', 'pencil', 'hint', 'proofread']),
  mobile_portrait: Object.freeze(['undo', 'redo', 'pencil', 'hint', 'proofread', 'digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'erase']),
  tablet_portrait: Object.freeze(['digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'erase', 'undo', 'redo', 'pencil', 'hint', 'proofread']),
});

const ACTION_BUTTON_DEFS = Object.freeze([
  ['undo', 'ic-undo', 'Undo', '', 'Z', 'Undo', ''],
  ['redo', 'ic-redo', 'Redo', '', 'Y', 'Redo', ''],
  ['erase', 'ic-erase', 'Erase', '', 'Del', 'Erase', 'keycap-erase'],
  ['pencil', 'ic-pencil', 'Notes', '', 'N', 'Pencil notes', ''],
  ['hint', 'ic-hint', 'Hint', '', 'H', 'Smart Hint', ''],
  ['proofread', 'ic-proofread', 'Proofread', 'Check', 'C', 'Editorial Proofread', ''],
]);

export function getControlsOrderForBreakpoint(breakpoint) {
  if (breakpoint === BREAKPOINTS.MOBILE_PORTRAIT) return CONTROLS_ORDER.mobile_portrait;
  if (breakpoint === BREAKPOINTS.TABLET_PORTRAIT) return CONTROLS_ORDER.tablet_portrait;
  return CONTROLS_ORDER.desktop_landscape;
}

export function formatTimerClock(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(sec / 3600), mins = Math.floor((sec % 3600) / 60), s = sec % 60;
  const s2 = s < 10 ? `0${s}` : String(s);
  return hrs > 0 ? `${hrs}:${mins < 10 ? `0${mins}` : mins}:${s2}` : `${mins}:${s2}`;
}

export function getSealSummaryLabel(state) {
  if (state.lastCompletion?.practiceReplay) return 'Practice Replay';
  if (state.relaxedTouched) return 'Relaxed Edition';
  if (state.restarted) return 'Restarted Edition';
  if (state.pureNewsprintEligible) return 'Pure Newsprint';
  if (state.cleanInkEligible) return 'Clean Ink';
  return 'Press Edition';
}

export function encodePressProofGrid(boxEvents = null, mode = 'classic') {
  const vein = isVeinMode(mode);
  const evs = Array.isArray(boxEvents) || ArrayBuffer.isView(boxEvents) ? boxEvents : null;
  const rows = [];
  for (let r = 0; r < 3; r++) {
    const cells = [];
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const ev = evs ? (Number(evs[idx]) | 0) : 0;
      if (ev >= 2) cells.push('◪');
      else if (ev === 1) cells.push('◩');
      else if (vein) cells.push(idx === 4 ? '◈' : '◆');
      else cells.push('■');
    }
    rows.push(cells.join(' '));
  }
  return rows;
}

export function formatLockedMorgueStub(clip, beatMeta = null) {
  const beat = beatMeta || getBeatMeta(clip?.beat || 1);
  return `${clip?.eraStamp || beat.shortTitle} · ${beat.title} — Complete any fresh edition to clip this story.`;
}

export function getCompletedBeatSeals(unlockedIds = []) {
  const set = new Set(unlockedIds || []);
  const seals = [];
  for (const beat of CLIPPING_BEATS) {
    let all = true;
    for (let id = beat.rangeStart; id <= beat.rangeEnd; id++) {
      if (!set.has(id)) { all = false; break; }
    }
    if (all) seals.push({ id: beat.id, sealName: beat.sealName, shortTitle: beat.shortTitle });
  }
  return seals;
}

export function buildOfflineShareCard(state) {
  const vein = isVeinMode(state.mode);
  const modeTitle = vein ? 'Thermal Vein' : 'Classic';
  const tierTitle = TIER_LABELS[state.tier] || state.tier;
  const dateLabel = state.isIntroSeed ? 'Alpha Fault Primer' : (state.dateKey ? formatDateShort(state.dateKey) : 'Free Issue');
  const timeLabel = state.relaxedTouched ? 'Relaxed' : formatTimerClock(state.elapsedMs);
  const boxEvents = state.lastCompletion?.boxEvents || state.boxEvents || null;
  const gridRows = encodePressProofGrid(boxEvents, state.mode);
  const assistParts = [];
  if ((state.nudgesUsed | 0) > 0) assistParts.push(`Nudges: ${state.nudgesUsed | 0}`);
  if ((state.hintsUsed | 0) > 0) assistParts.push(`Hints: ${state.hintsUsed | 0}`);
  if ((state.proofreadCount | 0) > 0) assistParts.push(`Proofread: ${state.proofreadCount | 0}`);
  const metaLine = `${modeTitle} (${tierTitle}) · ${timeLabel} · ${getSealSummaryLabel(state)}${assistParts.length ? ` · ${assistParts.join(' · ')}` : ''}`;
  const legend = vein
    ? 'Key: ◆ Vein Clean · ◈ Hub · ◩ Rubbed · ◪ Assisted'
    : 'Key: ■ Clean · ◩ Rubbed · ◪ Assisted';
  return [
    `The Central Avenue Press · ${dateLabel}`,
    metaLine,
    ...gridRows,
    legend,
    'Central Avenue Sudoku · Hot Springs, Ark.',
  ].join('\n');
}

export const LIVE_REGION_THROTTLE_MS = 250;

export function parseCssRgb(str) {
  if (!str || typeof str !== 'string') return null;
  const s = str.trim();
  const m = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(s);
  if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
  const h6 = /^#([0-9a-f]{6})$/i.exec(s);
  if (h6) { const v = parseInt(h6[1], 16); return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 }; }
  const h3 = /^#([0-9a-f]{3})$/i.exec(s);
  if (h3) return { r: parseInt(h3[1][0] + h3[1][0], 16), g: parseInt(h3[1][1] + h3[1][1], 16), b: parseInt(h3[1][2] + h3[1][2], 16) };
  return null;
}

export function computeRelativeLuminance(rgb) {
  const c = typeof rgb === 'string' ? parseCssRgb(rgb) : rgb;
  if (!c) return 0;
  const lin = (v) => { const s = Math.max(0, Math.min(255, Number(v) || 0)) / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function computeWoodcutInvert({ forcedColorsActive = false, osCanvasRgb = null, theme = 'daylight' } = {}) {
  if (forcedColorsActive) {
    const rgb = typeof osCanvasRgb === 'string' ? parseCssRgb(osCanvasRgb) : osCanvasRgb;
    if (rgb) return computeRelativeLuminance(rgb) < 0.5;
  }
  return theme === 'night_lamp';
}

export function buildForcedColorsCanvasPalette(sys) {
  if (!sys || !sys.canvas || !sys.canvasText) return null;
  const border = sys.buttonBorder || sys.canvasText;
  const hl = sys.highlight || sys.canvasText;
  const gray = sys.grayText || border;
  const player = sys.linkText || sys.canvasText;
  return {
    cell_bg: sys.canvas, cell_hint_spot: sys.canvas, cell_vein: sys.canvas,
    cell_peer: sys.canvas, cell_vein_peer: sys.canvas, cell_match: sys.canvas,
    cell_vein_match: sys.canvas, cell_hint_dim: sys.canvas, sheet_bg: sys.canvas,
    given_digit: sys.canvasText, player_digit: player, notes_3x3: sys.canvasText,
    focus_ring: hl, conflict_first: hl, proofread_check: hl,
    m_alpha_vein: border, m_alpha_vein_focus: hl, smart_hint_proof: hl,
    grid_hairline: gray, grid_box_rule: border, crumb_fill: gray,
    house_sweep_ink: hl, rm_refusal_fill: sys.canvas, rm_refusal_bar: hl,
  };
}

export function resolveActionBarZoomTier(rootFontPx = 16) {
  const px = Number(rootFontPx) || 16;
  if (px >= 22) return 'text_only';
  if (px >= 19) return 'compact_icon';
  return 'standard';
}

export function resolveDeskKeyCommand(ev, ctx = {}) {
  if (!ev || ev.isComposing || ev.keyCode === 229) return null;
  const key = String(ev.key || ''), code = String(ev.code || ''), lower = key.toLowerCase();
  const ctrl = Boolean(ev.ctrlKey), meta = Boolean(ev.metaKey), alt = Boolean(ev.altKey), shift = Boolean(ev.shiftKey);
  const repeat = Boolean(ev.repeat), hasMod = ctrl || meta || alt;
  const preset = ctx.keyboardPreset || 'standard';
  const singleKey = ctx.singleKeyShortcuts !== false;
  const screen = ctx.screen || 'desk';

  if (key === 'Escape' && !hasMod) return { type: 'escape' };
  if (ctx.isEditable || ctx.activeDrawer) return null;
  if (ctx.paused) return (!hasMod && !repeat && singleKey && !shift && lower === 'p') ? { type: 'resume' } : null;
  if (screen === 'solved') {
    return (ctx.canSkipVictory && !hasMod && !repeat && (key === 'Enter' || key === ' ')) ? { type: 'skip_victory' } : null;
  }
  if (screen !== 'desk') return null;

  // CD-WF5-11 Global modifier guard: Ctrl/Meta/Alt allows ONLY Undo/Redo & Ctrl+Home/End (blocks Ctrl+C -> Proofread)
  if (hasMod) {
    if ((ctrl || meta) && !alt) {
      if (lower === 'z' || code === 'KeyZ') return { type: shift ? 'redo' : 'undo' };
      if ((lower === 'y' || code === 'KeyY') && !shift) return { type: 'redo' };
      if (ctrl && !meta && !shift && key === 'Home') return { type: 'nav', home: true, toBoard: true };
      if (ctrl && !meta && !shift && key === 'End') return { type: 'nav', end: true, toBoard: true };
    }
    return null;
  }

  // W6-P-N03: Avoid Windows Shift+Numpad NumLock inversion (e.g. Shift+Numpad1 emitting key='End')
  if (shift && code.startsWith('Numpad')) return null;

  // W6-P-N03: Enter/Space on focused gridcell
  if (ctx.onGridCell && (key === 'Enter' || key === ' ')) return repeat ? null : { type: 'grid_activate', key };

  // Numpad1..9 checked before Arrow/Home/End so NumLock-OFF Numpad keys still inscribe cleanly via event.code
  const nCode = /^Numpad([1-9])$/.exec(code);
  if (nCode) return { type: 'digit', digit: Number(nCode[1]), viaShift: false };

  // Arrows / Home / End always active across all presets & WCAG 2.1.4 Single-Key OFF
  if (key === 'ArrowUp') return { type: 'nav', dr: -1, dc: 0 };
  if (key === 'ArrowDown') return { type: 'nav', dr: 1, dc: 0 };
  if (key === 'ArrowLeft') return { type: 'nav', dr: 0, dc: -1 };
  if (key === 'ArrowRight') return { type: 'nav', dr: 0, dc: 1 };
  if (key === 'Home') return { type: 'nav', home: true, toBoard: false };
  if (key === 'End') return { type: 'nav', end: true, toBoard: false };

  // Digit1..9 strictly via event.code (Shift+Digit1..9 works on all layouts)
  const dCode = /^Digit([1-9])$/.exec(code);
  if (dCode) return { type: 'digit', digit: Number(dCode[1]), viaShift: shift };
  if (!code && /^[1-9]$/.test(key)) return { type: 'digit', digit: Number(key), viaShift: shift };

  // Erase keys (always active even with Single-Key OFF)
  if (key === 'Backspace' || key === 'Delete' || code === 'Numpad0' || code === 'NumpadDecimal' || (!shift && (code === 'Digit0' || (!code && key === '0')))) {
    return { type: 'erase' };
  }

  // 'Arrows + Numpad' non-letter operator keys
  if (preset === 'arrows_numpad') {
    if (code === 'NumpadAdd' || code === 'NumpadMultiply') return repeat ? null : { type: 'pencil' };
    if (code === 'NumpadSubtract') return { type: 'undo' };
    if (code === 'NumpadDivide') return repeat ? null : { type: 'hint' };
  }

  // WCAG 2.1.4: Single-Key Shortcuts OFF disables all single-letter triggers
  if (!singleKey) return null;

  if (preset === 'wasd') {
    if (!shift && lower === 'w') return { type: 'nav', dr: -1, dc: 0 };
    if (!shift && lower === 's') return { type: 'nav', dr: 1, dc: 0 };
    if (!shift && lower === 'a') return { type: 'nav', dr: 0, dc: -1 };
    if (!shift && lower === 'd') return { type: 'nav', dr: 0, dc: 1 };
    if (!shift && lower === 'q') return repeat ? null : { type: 'pencil' };
    if (!shift && lower === 'e') return { type: 'erase' };
    if (!shift && lower === 'r') return { type: 'undo' };
    if (!shift && lower === 't') return { type: 'redo' };
    if (!shift && lower === 'f') return repeat ? null : { type: 'hint' };
    if (!shift && lower === 'g') return repeat ? null : { type: 'proofread' };
    if (!shift && lower === 'x') return repeat ? null : { type: 'lock_digit' };
    if (!shift && lower === 'p') return repeat ? null : { type: 'pause' };
    if (!shift && lower === 'm') return repeat ? null : { type: 'mute' };
    if (key === '?') return repeat ? null : { type: 'help' };
    return null;
  }

  if (!shift && lower === 'n') return repeat ? null : { type: 'pencil' };
  if (!shift && (lower === 'z' || lower === 'u')) return { type: 'undo' };
  if (!shift && lower === 'y') return { type: 'redo' };
  if (!shift && lower === 'h') return repeat ? null : { type: 'hint' };
  if (!shift && lower === 'c') return repeat ? null : { type: 'proofread' };
  if (!shift && lower === 'l') return repeat ? null : { type: 'lock_digit' };
  if (!shift && lower === 'p') return repeat ? null : { type: 'pause' };
  if (!shift && lower === 'm') return repeat ? null : { type: 'mute' };
  if (key === '?') return repeat ? null : { type: 'help' };
  return null;
}

export function formatCellAriaLabel(cellIdx, state, visibleNotesMask = 0, hintSpotlightSet = null) {
  const parts = [`Row ${CELL_ROW[cellIdx] + 1} Col ${CELL_COL[cellIdx] + 1}`];
  if (isVeinMode(state.mode) && IS_VEIN_CELL[cellIdx]) {
    parts.push(cellIdx === M_ALPHA_CENTER_CELL ? 'Thermal Vein Hub' : 'Thermal Vein');
  }
  const val = (state.grid?.[cellIdx] | 0);
  if (val > 0) parts.push((state.givens?.[cellIdx] | 0) ? `Given ${val}` : String(val));
  else if (visibleNotesMask) {
    const ns = [];
    for (let d = 1; d <= 9; d++) if (visibleNotesMask & (1 << (d - 1))) ns.push(d);
    parts.push(`Notes ${ns.join(' ')}`);
  } else parts.push('Empty');
  if (state.conflicts?.[cellIdx] && state.prefs?.conflictFirst !== false) {
    const pair = state.conflictPairs?.find((p) => p.a === cellIdx || p.b === cellIdx);
    if (pair) {
      const other = pair.a === cellIdx ? pair.b : pair.a;
      parts.push(`Conflict with R${CELL_ROW[other] + 1} C${CELL_COL[other] + 1}`);
    } else parts.push('Conflict');
  }
  if (state.proofreadErrors?.[cellIdx]) parts.push('Proofread error');
  if (hintSpotlightSet?.has(cellIdx)) parts.push('Hint spotlight');
  return parts.join(', ');
}

export function createLiveAnnouncer({
  getTarget,
  throttleMs = LIVE_REGION_THROTTLE_MS,
  nowFn = () => Date.now(),
  setTimeoutFn = (fn, ms) => setTimeout(fn, ms),
  clearTimeoutFn = (id) => clearTimeout(id),
} = {}) {
  const mk = () => ({ lastEmitMs: -Infinity, pending: null, timer: null, emitCount: 0, throttledCount: 0, lastText: '' });
  const ch = { polite: mk(), assertive: mk() };

  function emitNow(key, text) {
    const st = ch[key], el = getTarget?.(key);
    if (el) { el.textContent = ''; el.textContent = text; }
    st.lastEmitMs = nowFn();
    st.lastText = text;
    st.emitCount += 1;
  }

  function announce(politeness, text) {
    const key = politeness === 'assertive' ? 'assertive' : 'polite';
    const msg = String(text ?? '').trim();
    if (!msg) return { emitted: false, throttled: false, channel: key };
    const st = ch[key], elapsed = nowFn() - st.lastEmitMs;
    if (elapsed >= throttleMs) {
      if (st.timer) { clearTimeoutFn(st.timer); st.timer = null; }
      st.pending = null;
      emitNow(key, msg);
      return { emitted: true, throttled: false, channel: key, text: msg };
    }
    st.pending = msg;
    st.throttledCount += 1;
    const waitMs = Math.max(1, throttleMs - elapsed);
    if (!st.timer) {
      st.timer = setTimeoutFn(() => {
        st.timer = null;
        const queued = st.pending;
        st.pending = null;
        if (queued) emitNow(key, queued);
      }, waitMs);
      st.timer?.unref?.();
    }
    return { emitted: false, throttled: true, channel: key, text: msg, waitMs };
  }

  function reset() {
    for (const k of ['polite', 'assertive']) {
      if (ch[k].timer) { clearTimeoutFn(ch[k].timer); ch[k].timer = null; }
      ch[k].lastEmitMs = -Infinity;
      ch[k].pending = null;
    }
  }

  function getStats() {
    return {
      polite: { emitCount: ch.polite.emitCount, throttledCount: ch.polite.throttledCount, lastText: ch.polite.lastText, hasPending: ch.polite.pending !== null },
      assertive: { emitCount: ch.assertive.emitCount, throttledCount: ch.assertive.throttledCount, lastText: ch.assertive.lastText, hasPending: ch.assertive.pending !== null },
    };
  }

  return { announce, reset, getStats, dispose: reset };
}

const getFocusableIn = (root) => (root
  ? Array.from(root.querySelectorAll('button:not([disabled]):not([hidden]),input:not([disabled]):not([hidden]),textarea:not([hidden]),[tabindex="0"]'))
    .filter((node) => !node.closest('[hidden]') && !node.closest('[inert]'))
  : []);

export function createBroadsheetUi(deps = {}) {
  const doc = deps.document || (typeof document !== 'undefined' ? document : null);
  const win = deps.window || (typeof window !== 'undefined' ? window : null);
  const { gameState: gs, motionFsm: fsm, uiMotion: uim, audio: au, canvas: cv, artLoader, actions = {} } = deps;

  if (!doc) {
    return {
      render() {}, syncLayout() {}, applyThemeAttrs() {}, probeForcedColors() { return null; }, syncZoomTier() { return 'standard'; }, getZoomTier() { return 'standard'; },
      announce() {}, resetAnnouncer() {}, getAnnouncerStats() { return null; },
      showToast() {}, openDrawerUi() {}, closeDrawerUi() {}, syncVictoryCeremony() {}, focusActiveCell() {},
      setOnboardingWhisper() {}, getOnboardingWhisper() { return null; },
      setRung2Pulse() {}, getCellButtons() { return []; }, getControlButtonsOrder() { return []; }, dispose() {},
    };
  }

  const root = doc.documentElement;
  const themeMeta = doc.querySelector('meta[name="theme-color"]');
  const idCache = new Map();
  const byId = (id) => (idCache.has(id) ? idCache.get(id) : (idCache.set(id, doc.getElementById(id)), idCache.get(id)));
  const setText = (id, text) => { const n = byId(id); if (n) n.textContent = text; };
  const setHidden = (id, hidden) => { const n = byId(id); if (n) n.hidden = Boolean(hidden); };
  const setPressed = (node, on) => { if (node) node.setAttribute('aria-pressed', on ? 'true' : 'false'); };
  const setSwitch = (node, on) => {
    if (!node) return;
    node.setAttribute('aria-checked', on ? 'true' : 'false');
    const st = node.querySelector('.sw-state');
    if (st) st.textContent = on ? 'ON' : 'OFF';
    else if (node.classList.contains('press-switch')) node.textContent = on ? 'ON' : 'OFF';
  };
  const makeEl = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  let currentMetrics = null, currentOrderKey = '', activeEditionMode = 'classic';
  let activePressroomTab = 'settings', activeScrapbookBeat = 'all', selectedClippingId = null;
  let activeBridge = 'r1', drawerOpenerEl = null, pauseOpenerEl = null, wasExplicitPaused = false, coverWireDismissed = false, pendingPureTarget = null;
  let toastTimer = null, onboardingWhisper = null, rung2PulseActive = false, lastScreenRendered = 'cover', rovingCell = 0, lastWireAnnounced = '', currentZoomTier = 'standard', fcProbeRoot = null;

  // 1. Mount 9 WAI-ARIA rows x 9 flush Voronoi gridcells (1 Tab stop total)
  const cellButtons = new Array(CELL_COUNT);
  const gridOverlay = byId('grid-overlay');
  if (gridOverlay) {
    const frag = doc.createDocumentFragment();
    for (let r = 0; r < BOARD_SIZE; r++) {
      const rowEl = makeEl('div', 'grid-row');
      rowEl.setAttribute('role', 'row');
      rowEl.setAttribute('aria-rowindex', String(r + 1));
      for (let c = 0; c < BOARD_SIZE; c++) {
        const i = r * BOARD_SIZE + c;
        const btn = makeEl('button', 'grid-cell');
        btn.type = 'button'; btn.setAttribute('role', 'gridcell'); btn.dataset.cell = String(i);
        btn.setAttribute('aria-colindex', String(c + 1));
        btn.tabIndex = i === 0 ? 0 : -1;
        cellButtons[i] = btn; rowEl.appendChild(btn);
      }
      frag.appendChild(rowEl);
    }
    gridOverlay.textContent = ''; gridOverlay.appendChild(frag);
  }

  // 2. Mount single-instance 15 M-09 controls once
  const ctrlButtons = new Map();
  const deskControls = byId('desk-controls');
  if (deskControls) {
    const parts = [];
    for (let d = 1; d <= 9; d++) {
      parts.push(`<button type="button" class="keycap keycap-digit" data-ctrl="digit" data-digit="${d}" aria-label="Digit ${d}"><span class="digit-num tabular">${d}</span><span class="digit-rem tabular">9</span><span class="digit-lock-pin" aria-hidden="true"></span><span class="digit-charge" aria-hidden="true"></span></button>`);
    }
    for (const [id, icon, label, compact, kbd, aria, extra] of ACTION_BUTTON_DEFS) {
      const lbl = compact ? `<span class="act-label act-label-full">${label}</span><span class="act-label act-label-compact" aria-hidden="true">${compact}</span>` : `<span class="act-label">${label}</span>`;
      const pr = id === 'pencil' ? ' aria-pressed="false"' : '';
      parts.push(`<button type="button" class="keycap keycap-action ${extra}" data-ctrl="${id}" aria-label="${aria}"${pr}><svg class="icon" aria-hidden="true"><use href="#${icon}"/></svg>${lbl}<span class="kbd-hint" aria-hidden="true">${kbd}</span></button>`);
    }
    deskControls.innerHTML = parts.join('');
    for (const btn of deskControls.querySelectorAll('[data-ctrl]')) {
      ctrlButtons.set(btn.dataset.ctrl === 'digit' ? `digit:${btn.dataset.digit}` : btn.dataset.ctrl, btn);
    }
  }

  // 3. Mount Pressroom Tab 1 (3 Scotch-ruled sections) declaratively once
  const rowHtml = (id, label, desc, act, arg = '') => `<div class="setting-row"><div class="setting-meta"><span class="setting-label">${label}</span><span class="setting-desc">${desc}</span></div><button id="${id}" type="button" class="press-switch" role="switch" aria-checked="false" aria-label="${label}" data-act="${act}"${arg ? ` data-arg="${arg}"` : ''}>OFF</button></div>`;
  const segHtml = (label, key, opts) => `<div class="setting-block"><span class="setting-label">${label}</span><div class="segmented-group" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button type="button" class="keycap seg-btn" data-pref="${key}" data-val="${v}" aria-pressed="false">${t}</button>`).join('')}</div></div>`;
  const slipHtml = (id, cls, text, cLbl, cAct, cArg, okLbl, okAct, okCls = '', okId = '') => `<div id="${id}" class="inline-slip ${cls}" hidden><p${id === 'preview-pure-slip' ? ' id="preview-pure-text"' : ''} class="slip-text">${text}</p><div class="slip-actions"><button type="button" class="keycap keycap-sm" data-act="${cAct}"${cArg ? ` data-arg="${cArg}"` : ''}>${cLbl}</button><button${okId ? ` id="${okId}"` : ''} type="button" class="keycap keycap-sm ${okCls}" data-act="${okAct}">${okLbl}</button></div></div>`;

  const settingsPanel = byId('panel-settings');
  if (settingsPanel) {
    settingsPanel.innerHTML = [
      '<section class="scotch-section" data-section="edition-solving"><h3 class="section-heading">Edition &amp; Solving</h3>',
      rowHtml('set-relaxed', 'Relaxed (Untimed)', 'Hides clock and urgency. Mid-solve marks Relaxed Edition.', 'togglePref', 'relaxedDefault'),
      rowHtml('set-pure', 'Pure Newsprint', 'No peer highlights, digit counts, or auto-note cleanup.', 'requestPure'),
      slipHtml('preview-pure-slip', 'slip-proofread', '', 'Cancel', 'cancelPure', '', 'Confirm', 'confirmPure'),
      rowHtml('set-conflict', 'Conflict-First Marks', 'Circles visible duplicates without checking the solution.', 'togglePref', 'conflictFirst'),
      rowHtml('set-autocheck', 'Auto-Check (Spoiler)', 'Compares entries to the key; forfeits Clean Ink.', 'requestAutoCheck'),
      slipHtml('preview-autocheck-slip', 'slip-proofread', 'Auto-Check checks entries against the solution key and forfeits Clean Ink & Pure Newsprint.', 'Keep OFF', 'hideEl', 'preview-autocheck-slip', 'Enable Auto-Check', 'confirmAutoCheck'),
      segHtml('Input Style', 'inputStyle', [['smart', 'Smart'], ['digit_first', 'Digit-First'], ['cell_first', 'Cell-First']]),
      rowHtml('set-direct-desk', 'Open Directly to Desk', 'Skip the Front-Page Cover on future visits.', 'togglePref', 'openDirectToDesk'),
      '</section><section class="scotch-section" data-section="comfort-accessibility"><h3 class="section-heading">Comfort &amp; Accessibility</h3>',
      rowHtml('set-hc', 'High-Contrast Ink', 'Boosts digit contrast to AAA and clears board grain.', 'togglePref', 'highContrast'),
      rowHtml('set-largeprint', 'Large Print (1.25×)', 'Enlarges copy, hints, drawers, and clippings.', 'togglePref', 'largePrint'),
      segHtml('Motion', 'motionPref', [['system', 'System'], ['reduced', 'Reduced'], ['full', 'Full']]),
      segHtml('Desk Handedness (Wide / Landscape)', 'deskHandedness', [['right', 'Right Rail'], ['left', 'Left Rail']]),
      '<div class="kbd-disclosure-block"><button id="btn-kbd-disclosure" type="button" class="keycap disclosure-btn" aria-expanded="true" aria-controls="kbd-settings-body" data-act="toggleKbd"><span>Keyboard Controls</span><svg class="icon disclosure-chevron" aria-hidden="true"><use href="#ic-chevron"/></svg></button><div id="kbd-settings-body" class="kbd-settings-body">',
      segHtml('Keyboard Preset', 'keyboardPreset', [['standard', 'Standard'], ['wasd', 'WASD'], ['arrows_numpad', 'Arrows + Numpad']]),
      rowHtml('set-singlekey', 'Single-Key Shortcuts', 'Disable single-letter keys (N, H, C, P, M) for speech safety.', 'togglePref', 'singleKeyShortcuts'),
      '</div></div></section><section class="scotch-section" data-section="issue-device"><h3 class="section-heading">Issue &amp; Device</h3><div class="device-actions">',
      '<button id="set-btn-restart" type="button" class="keycap full-width-btn" data-act="showEl" data-arg="set-restart-confirm">Restart Active Issue</button>',
      slipHtml('set-restart-confirm', 'slip-danger', 'Restarting clears placed digits and forfeits Clean Ink, Pure Newsprint, and Best Time.', 'Keep Progress', 'hideEl', 'set-restart-confirm', 'Restart Issue', 'confirmRestart', 'keycap-danger'),
      '<button id="set-btn-clear-all" type="button" class="keycap keycap-danger-outline full-width-btn" data-act="clearStep1">Clear All Device Data</button>',
      slipHtml('set-clear-step1', 'slip-danger', 'Erase all saved puzzles, streaks, ledgers, and clippings on this device?', 'Cancel', 'hideEl', 'set-clear-step1', 'Continue to Final Confirm', 'clearStep2', 'keycap-danger'),
      slipHtml('set-clear-step2', 'slip-danger', 'Final confirmation: permanently removes local progress and cannot be undone.', 'Keep My Data', 'hideEl', 'set-clear-step2', 'Erase Everything', 'confirmClearAll', 'keycap-danger', 'set-clear-confirm'),
      '</div></section>',
    ].join('');
    idCache.clear();
  }

  uim?.bindElements?.({
    cover: byId('front-cover'), pauseCurtain: byId('pause-curtain'), flipStamp: byId('victory-flip-stamp'),
    ribbonStamp: byId('solved-ribbon-stamp'), solvedRibbon: byId('solved-ribbon'),
    keepsakeTray: byId('keepsake-tray'), beat2Card: byId('keepsake-clipping-btn'), beat3Row: byId('keepsake-beat3-row'),
    lampIcons: Array.from(doc.querySelectorAll('.lamp-icon')),
  });

  const liveAnnouncer = createLiveAnnouncer({
    getTarget: (k) => byId(k === 'assertive' ? 'sr-assertive' : 'sr-polite'),
  });
  const announce = (politeness, text) => liveAnnouncer.announce(politeness, text);

  function setInert(el, on) {
    if (!el) return;
    if (on) { el.inert = true; el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); }
    else { el.inert = false; el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); }
  }

  function tryFocus(el) {
    if (!el || !doc.contains(el) || el.disabled || el.closest?.('[hidden]') || el.closest?.('[inert]')) return false;
    try { el.focus({ preventScroll: true }); return doc.activeElement === el; } catch { return false; }
  }

  function focusActiveCell(cell) {
    const target = Number.isInteger(cell) && cell >= 0 && cell < CELL_COUNT ? cell : rovingCell;
    rovingCell = target;
    return tryFocus(cellButtons[target]);
  }

  function syncFocusContainment(screen, snap) {
    const skip = doc.querySelector('.skip-link');
    const cover = byId('front-cover'), desk = byId('broadsheet-desk');
    const topBar = byId('desk-top-bar'), rail = byId('desk-rail');
    const hasDrawer = Boolean(snap.activeDrawer);
    const isPaused = screen !== 'cover' && (screen === 'paused' || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN);

    if (hasDrawer) {
      setInert(desk, true); setInert(cover, true); setInert(skip, true);
      setInert(topBar, false); setInert(gridOverlay, false); setInert(rail, false);
    } else if (isPaused) {
      setInert(desk, false); setInert(cover, true); setInert(skip, true);
      setInert(topBar, true); setInert(gridOverlay, true); setInert(rail, true);
      if (!wasExplicitPaused) {
        const ae = doc.activeElement;
        if (ae && ae !== doc.body && !byId('pause-curtain')?.contains(ae)) pauseOpenerEl = ae;
        wasExplicitPaused = true;
        tryFocus(byId('btn-resume'));
      }
    } else {
      setInert(desk, false); setInert(cover, false); setInert(skip, false);
      setInert(topBar, false); setInert(gridOverlay, false); setInert(rail, false);
      if (wasExplicitPaused) {
        wasExplicitPaused = false;
        const opener = pauseOpenerEl; pauseOpenerEl = null;
        if (!tryFocus(opener) && screen !== 'cover') focusActiveCell();
      }
    }
  }

  function showToast(message) {
    const toast = byId('ui-toast');
    if (!toast || !message) return;
    toast.textContent = String(message); toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; toastTimer = null; }, 2200);
    toastTimer?.unref?.();
  }

  function probeForcedColors() {
    if (!win?.getComputedStyle || !doc.body) return null;
    if (!fcProbeRoot || !doc.contains(fcProbeRoot)) {
      fcProbeRoot = makeEl('div');
      fcProbeRoot.id = 'hsg-fc-probe';
      fcProbeRoot.setAttribute('aria-hidden', 'true');
      fcProbeRoot.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;forced-color-adjust:auto';
      const mk = (css) => { const s = makeEl('span'); s.style.cssText = css; fcProbeRoot.appendChild(s); return s; };
      fcProbeRoot._c = mk('background-color:Canvas;color:CanvasText');
      fcProbeRoot._h = mk('background-color:Highlight;color:HighlightText');
      fcProbeRoot._b = mk('border:1px solid ButtonBorder;color:GrayText');
      fcProbeRoot._l = mk('color:LinkText');
      doc.body.appendChild(fcProbeRoot);
    }
    const csC = win.getComputedStyle(fcProbeRoot._c), csH = win.getComputedStyle(fcProbeRoot._h);
    const csB = win.getComputedStyle(fcProbeRoot._b), csL = win.getComputedStyle(fcProbeRoot._l);
    return {
      canvas: csC.backgroundColor, canvasText: csC.color,
      highlight: csH.backgroundColor, highlightText: csH.color,
      buttonBorder: csB.borderTopColor, grayText: csB.color, linkText: csL.color,
    };
  }

  function syncZoomTier() {
    const rootPx = win?.getComputedStyle ? (parseFloat(win.getComputedStyle(root).fontSize) || 16) : 16;
    currentZoomTier = resolveActionBarZoomTier(rootPx);
    root.dataset.zoomTier = currentZoomTier;
    return currentZoomTier;
  }

  function applyThemeAttrs(prefs, { reducedMotion = false, motionPref = 'system', tugLamp = false, forcedColors = false, woodcutInvert } = {}) {
    const theme = prefs?.theme === 'night_lamp' ? 'night_lamp' : 'daylight';
    const pal = PALETTES[theme];
    const invert = woodcutInvert !== undefined ? Boolean(woodcutInvert) : theme === 'night_lamp';
    Object.assign(root.dataset, {
      theme, highContrast: String(Boolean(prefs?.highContrast)), largePrint: String(Boolean(prefs?.largePrint)),
      pureNewsprint: String(Boolean(prefs?.pureNewsprint)), handedness: prefs?.deskHandedness === 'left' ? 'left' : 'right',
      motion: reducedMotion ? 'reduced' : 'full', motionPref: motionPref || prefs?.motionPref || 'system',
      forcedColors: String(Boolean(forcedColors)), woodcutInvert: String(invert),
    });
    root.style.colorScheme = pal.colorScheme;
    themeMeta?.setAttribute('content', pal.themeColor);
    syncZoomTier();
    if (tugLamp) { uim?.triggerPullChainTug?.(); au?.playCue?.('sfx_lamp_pullchain', { theme }); }
  }

  function syncControlsOrder(breakpoint) {
    if (!deskControls) return;
    const key = breakpoint === BREAKPOINTS.MOBILE_PORTRAIT ? 'p' : (breakpoint === BREAKPOINTS.TABLET_PORTRAIT ? 't' : 'd');
    if (key === currentOrderKey) return;
    currentOrderKey = key;
    const focused = doc.activeElement, inside = Boolean(focused && deskControls.contains(focused));
    for (const id of getControlsOrderForBreakpoint(breakpoint)) {
      const btn = ctrlButtons.get(id); if (btn) deskControls.appendChild(btn);
    }
    if (inside) try { focused.focus({ preventScroll: true }); } catch {}
  }

  function bindActiveRibbonTarget() {
    const isLand = currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
    uim?.bindElements?.({ ribbonStamp: byId(isLand ? 'land-solved-stamp' : 'solved-ribbon-stamp'), solvedRibbon: byId(isLand ? 'landscape-solved-ribbon' : 'solved-ribbon') });
  }

  function isCompactLandscapeStrip(metrics, prefs) {
    if (!metrics || metrics.breakpoint !== BREAKPOINTS.MOBILE_LANDSCAPE) return false;
    const zoomScale = win?.visualViewport?.scale || 1;
    const rootPx = win?.getComputedStyle ? (parseFloat(win.getComputedStyle(root).fontSize) || 16) : 16;
    return metrics.rightPaneWidthPx < 285 || zoomScale >= 1.25 || rootPx >= 20 || Boolean(prefs?.largePrint);
  }

  function syncLayout(metrics) {
    if (!metrics) return;
    currentMetrics = metrics;
    const bp = metrics.breakpoint, isWide = bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL;
    const prefs = gs?.getState?.().prefs;
    Object.assign(root.dataset, {
      bp, wide: String(isWide), tabletop: String(Boolean(metrics.showTabletop)),
      narrowHeader: String(Boolean(metrics.emergencyNarrowHeader)), emergencyCompact: String(Boolean(metrics.emergencyCompact)),
      compactDesktop: String(isWide && metrics.usableH < 620), midDesktop: String(isWide && metrics.usableH >= 620 && metrics.usableH < 760),
      compactVeranda: String(bp === BREAKPOINTS.TABLET_PORTRAIT && metrics.usableH <= 620),
      compactLandCover: String(bp === BREAKPOINTS.MOBILE_LANDSCAPE && metrics.viewportWidth < 720),
      compactLandStrip: String(isCompactLandscapeStrip(metrics, prefs)),
      shortCover: String(bp !== BREAKPOINTS.MOBILE_LANDSCAPE && (metrics.viewportHeight <= 600 || metrics.viewportWidth <= 355)),
      scrollFallback: String(bp === BREAKPOINTS.MOBILE_PORTRAIT && metrics.usableH < 500),
    });
    root.style.setProperty('--board-px', `${metrics.boardPx}px`);
    root.style.setProperty('--canvas-top-offset', `${-metrics.topBleedPx}px`);
    root.style.setProperty('--right-pane-w', `${metrics.rightPaneWidthPx || 242}px`);
    root.style.setProperty('--header-h', `${metrics.headerHeightPx}px`);
    const well = byId('board-well');
    if (well) { well.style.width = `${metrics.boardPx}px`; well.style.height = `${metrics.boardPx}px`; }
    for (let i = 0; i < CELL_COUNT; i++) {
      const btn = cellButtons[i], vr = metrics.voronoiRect[i];
      if (btn && vr) Object.assign(btn.style, { left: `${vr.x}px`, top: `${vr.y}px`, width: `${vr.width}px`, height: `${vr.height}px` });
    }
    syncControlsOrder(bp); bindActiveRibbonTarget(); syncZoomTier();
  }

  function syncVictoryCeremony({ startMs, hasNewClipping = false } = {}) {
    bindActiveRibbonTarget();
    const isLand = currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
    const stampEl = byId(isLand ? 'land-solved-stamp' : 'solved-ribbon-stamp');
    const localRect = cv?.getVictoryStampRect?.() || null, well = byId('board-well');
    let srcRect = null, dstRect = null;
    if (localRect && well) { const wr = well.getBoundingClientRect(); srcRect = { left: wr.left + localRect.x, top: wr.top + localRect.y, width: localRect.width, height: localRect.height }; }
    if (stampEl) { const dr = stampEl.getBoundingClientRect(); if (dr.width > 0 && dr.height > 0) dstRect = { left: dr.left, top: dr.top, width: dr.width, height: dr.height }; }
    return uim?.startVictoryCeremony?.({ startMs, hasNewClipping, sourceRect: srcRect, targetRect: dstRect });
  }

  const totalSolvesOf = (st) => (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
  const veinSolvesOf = (st) => st.ledgers?.vein?.veinSolves || st.ledgers?.vein?.totalSolves || 0;
  const isProofreadPending = (st) => st.pendingConfirmation?.kind === 'proofread_pure_newsprint';

  function renderCover(state) {
    const totalSolves = totalSolvesOf(state), slot = state.slots?.[state.activeSlotIndex];
    const hasDraft = Boolean(slot && !slot.solved && (slot.placedCount > 0 || slot.notesCount > 0));
    const featured = getFeaturedTierForDate(state.todayDateKey), dow = getDayOfWeekUtc(state.todayDateKey);
    const isVeinDay = dow === 0 || dow >= 4;
    setText('cover-cta-label', hasDraft ? `Continue · ${slot.label} (${slot.filledCount}/81)`
      : (totalSolves === 0 ? "Start Here · Today's Easy Classic" : `Today's ${TIER_LABELS[featured]} ${isVeinDay ? 'Thermal Vein' : 'Classic'}`));
    setText('cover-bypass-featured', `${EDITION_TITLES[featured]} (${TIER_LABELS[featured]})`);
    setText('cover-bypass-vein-label', veinSolvesOf(state) === 0 ? 'Alpha Fault Primer' : 'Thermal Vein');
    setPressed(byId('chip-relaxed'), Boolean(state.prefs.relaxedDefault));
    setPressed(byId('chip-pure'), Boolean(state.prefs.pureNewsprint));
    setPressed(byId('chip-night'), state.prefs.theme === 'night_lamp');
    const showPure = totalSolves >= 1 || Boolean(state.prefs.pureNewsprint);
    setHidden('chip-pure', !showPure);
    setHidden('cover-pure-caption', !(showPure && state.prefs.pureNewsprint));
    setText('cover-clippings-label', `Press Clippings ${state.activeClipCount}/28`);
    const wireMsg = state.saveStatus?.bannerMessage || null, showWire = Boolean(wireMsg && !coverWireDismissed);
    setHidden('cover-wire-banner', !showWire); setHidden('cover-engraving-slot', showWire);
    if (showWire) {
      setText('cover-wire-text', wireMsg);
      if (wireMsg !== lastWireAnnounced) { lastWireAnnounced = wireMsg; announce('assertive', wireMsg); }
    }
  }

  function renderHeaders(state, snap, screen) {
    const isVein = isVeinMode(state.mode), isSolved = screen === 'solved' || Boolean(state.solved);
    const isLand = currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
    const isNarrow = Boolean(currentMetrics?.emergencyNarrowHeader);
    const isCompactLand = isCompactLandscapeStrip(currentMetrics, state.prefs);
    root.dataset.compactLandStrip = String(isCompactLand);
    const modeBadge = isVein ? 'VEIN ▾' : 'CLASSIC ▾', dateline = formatDatelineShort(state.dateKey, state.tier, isNarrow);
    const filled = state.grid.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
    const timer = state.relaxedTouched ? 'Relaxed' : formatTimerClock(state.elapsedMs);
    const fullAria = `Switch edition: ${isVein ? 'Thermal Vein' : 'Classic'} ${formatDatelineShort(state.dateKey, state.tier, false)}`;
    const landVeinWrap = byId('land-vein-wrap');
    if (landVeinWrap) landVeinWrap.setAttribute('aria-label', `Thermal Vein ${state.veinProgress} of 9`);

    for (const id of ['btn-edition', 'btn-land-edition']) {
      const b = byId(id); if (b) { b.dataset.mode = isVein ? 'vein' : 'classic'; b.setAttribute('aria-label', fullAria); }
    }
    for (const p of ['hdr', 'land']) {
      setText(`${p}-solved-count`, `${filled}/81`); setHidden(`${p}-vein-wrap`, !isVein);
      setText(`${p}-vein-count`, `${state.veinProgress}/9`); setText(`${p}-timer`, timer);
    }
    setText('hdr-edition-l1', modeBadge); setText('hdr-edition-l2', state.isIntroSeed ? 'Alpha Primer' : dateline);
    setHidden('hdr-pure-badge', !state.prefs.pureNewsprint || isNarrow);
    setHidden('landscape-strip', !isLand);
    const landIcon = byId('land-mode-icon');
    if (landIcon) { landIcon.querySelector('use')?.setAttribute('href', isVein ? '#ic-vein-9dot' : '#ic-classic-grid'); landIcon.classList.toggle('icon-vein', isVein); }
    setText('land-ed-l1', isCompactLand ? `${TIER_COMPACT[state.tier] || 'Easy'} ▾` : modeBadge);
    setText('land-ed-l2', state.isIntroSeed ? 'Primer' : dateline);
    setHidden('land-ed-l2', isCompactLand); setHidden('land-vein-count', isCompactLand);

    const isHintB = snap.deskPhase === DESK_PHASES.HINT_INSPECT_B && state.consultDock?.kind === 'HINT_A';
    const useSwapForWhisper = currentMetrics?.hintDockMode === 'two_state';
    const isWhisperSwap = !isSolved && !isHintB && Boolean(onboardingWhisper) && state.consultDock?.kind === 'IDLE' && useSwapForWhisper;
    const showSwap = !isSolved && (isHintB || isWhisperSwap), swapKind = isHintB ? 'hint' : 'whisper';
    const swapText = isHintB ? (state.consultDock.hint?.stage1?.nudgeText || state.consultDock.hint?.summary || 'Smart Hint active — tap to reopen') : (onboardingWhisper?.text || '');

    setHidden('active-header-bar', isSolved || showSwap); setHidden('header-swap-ribbon', !showSwap); setHidden('solved-ribbon', !isSolved);
    setHidden('landscape-active-bar', !isLand || isSolved || showSwap); setHidden('landscape-swap-ribbon', !isLand || !showSwap); setHidden('landscape-solved-ribbon', !isLand || !isSolved);
    if (byId('header-swap-ribbon')) byId('header-swap-ribbon').dataset.swapKind = swapKind;
    if (byId('landscape-swap-ribbon')) byId('landscape-swap-ribbon').dataset.swapKind = swapKind;
    if (showSwap) { setText('header-swap-text', swapText); setText('land-swap-text', swapText); }
    setText('solved-ribbon-time', timer); setText('land-solved-time', timer); setText('solved-ribbon-seal', getSealSummaryLabel(state));
  }

  function renderGridAccessibility(state, snap) {
    const sel = snap.selectedCell;
    if (sel >= 0 && sel < CELL_COUNT) rovingCell = sel;
    const tabCell = sel >= 0 ? sel : rovingCell;
    const s2 = state.consultDock?.kind === 'HINT_A' ? state.consultDock.hint?.stage2 : null;
    const hintSet = s2 ? new Set([...(s2.targetCells || []), ...(s2.proofCells || [])]) : null;
    for (let i = 0; i < CELL_COUNT; i++) {
      const btn = cellButtons[i]; if (!btn) continue;
      const val = state.grid[i] | 0, isGiven = (state.givens[i] | 0) !== 0;
      const isInvalid = Boolean((state.conflicts[i] && state.prefs.conflictFirst) || state.proofreadErrors[i]);
      btn.tabIndex = i === tabCell ? 0 : -1;
      btn.setAttribute('aria-selected', i === sel ? 'true' : 'false');
      if (isGiven) btn.setAttribute('aria-readonly', 'true'); else btn.removeAttribute('aria-readonly');
      if (isInvalid) btn.setAttribute('aria-invalid', 'true'); else btn.removeAttribute('aria-invalid');
      btn.setAttribute('aria-label', formatCellAriaLabel(i, state, val > 0 ? 0 : gs.getVisibleNotes(i), hintSet));
    }
  }

  function renderConsultDock(state, snap, screen) {
    const dockEl = byId('consult-dock'), actsEl = byId('consult-actions');
    if (!dockEl || !actsEl) return;
    const isSolved = screen === 'solved' || Boolean(state.solved), dk = state.consultDock || { kind: 'IDLE' };
    const isCompact = currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_PORTRAIT || currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
    if (isSolved || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN) { dockEl.hidden = true; dockEl.dataset.dockState = 'IDLE'; return; }
    if (dk.kind === 'HINT_A' && snap.deskPhase === DESK_PHASES.HINT_INSPECT_B) { dockEl.hidden = true; dockEl.dataset.dockState = 'HINT_B'; return; }

    const mountDock = (dockState, kicker, body, sub, buttons) => {
      dockEl.hidden = false; dockEl.dataset.dockState = dockState;
      setText('consult-kicker', kicker); setText('consult-body', body);
      setHidden('consult-sub', !sub); if (sub) setText('consult-sub', sub);
      actsEl.textContent = '';
      for (const [label, cls, fn] of buttons) {
        const b = makeEl('button', `keycap keycap-sm ${cls}`.trim(), label); b.type = 'button'; b.addEventListener('click', fn); actsEl.appendChild(b);
      }
    };

    if (isProofreadPending(state)) {
      const conf = state.pendingConfirmation;
      mountDock('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', conf.message, '', [
        [conf.confirmLabel || 'Check Board Now', 'btn-primary-sm', () => actions.confirmProofread?.()],
        [conf.cancelLabel || 'Keep Solving', '', () => actions.cancelProofread?.()],
      ]);
      return;
    }

    if (dk.kind === 'IDLE') {
      if (onboardingWhisper && currentMetrics?.hintDockMode !== 'two_state') {
        mountDock('ONBOARDING_WHISPER', onboardingWhisper.kicker || 'PRESS NOTE', onboardingWhisper.text, '', [['Got It', '', () => { onboardingWhisper = null; render(); }]]);
      } else { dockEl.hidden = true; dockEl.dataset.dockState = 'IDLE'; }
      return;
    }
    if (dk.kind === 'HINT_A' && dk.hint) {
      const h = dk.hint;
      if (h.kind === 'stage0') {
        const btns = h.stage0Kind === 'stale_notes'
          ? [[h.applyLabel || 'Repair Notes', 'btn-primary-sm', () => actions.applyHint?.()], ['Dismiss', '', () => actions.dismissConsult?.()]]
          : (h.isContradiction
            ? [['Jump to Clash', 'btn-primary-sm', () => actions.jumpToFirstClash?.()], ['Proofread Board', '', () => actions.proofread?.()]]
            : [['Continue', '', () => actions.dismissConsult?.()]]);
        mountDock('HINT_A', 'COPY-EDITOR DIAGNOSTIC', h.summary || '', h.detail || '', btns);
        return;
      }
      const s2 = (dk.stage || 1) >= 2;
      mountDock('HINT_A', `SMART HINT · ${h.techniqueLabel || 'DEDUCTION'}`,
        s2 ? (h.stage2?.explainText || h.stage1?.nudgeText || '') : (h.stage1?.nudgeText || ''),
        s2 ? 'Applying this step inscribes the deduction on your sheet.' : '',
        [s2 ? [h.stage3?.applyLabel || 'Apply Step', 'btn-primary-sm', () => actions.applyHint?.()] : ['Explain Why', 'btn-primary-sm', () => actions.advanceHint?.()], ['Let Me Try', '', () => actions.collapseHintToPad?.()]]);
    } else if (dk.kind === 'PROOFREAD_ERRORS') {
      const n = dk.wrongCells?.length || 0;
      mountDock('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', `${n} ${n === 1 ? 'square does' : 'squares do'} not match the press proof. Marked with copper proofread carets.`, '',
        [['Clear Marked Errors', 'btn-primary-sm', () => actions.clearMarkedErrors?.()], ['Rewind to Last Clean', '', () => actions.rewindToLastClean?.()], ['Keep Working', '', () => actions.dismissConsult?.()]]);
    } else if (dk.kind === 'PROOFREAD_CLEAN') {
      mountDock('PROOFREAD_CLEAN', 'EDITORIAL PROOFREAD', 'Proofread Clean — every entered digit matches the edition key so far.', '', [['Continue', '', () => actions.dismissConsult?.()]]);
    } else if (dk.kind === 'BOARD_FULL_CONFLICT') {
      mountDock('BOARD_FULL_CONFLICT', 'DUPLICATE ON SHEET', 'All 81 squares are filled, but duplicate digits remain in at least one house.', '',
        [['Jump to Clash', 'btn-primary-sm', () => actions.jumpToFirstClash?.()], ['Proofread Board', '', () => actions.proofread?.()]]);
    }
  }

  function renderControlsAndTray(state, snap, screen) {
    const isSolved = screen === 'solved' || Boolean(state.solved), bp = currentMetrics?.breakpoint;
    const allowStrip = !isSolved && (bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL || ((currentMetrics?.spareH ?? 0) >= 24 && bp !== BREAKPOINTS.MOBILE_LANDSCAPE));
    const whisper = !allowStrip ? '' : (snap.digitFirstLocked > 0 ? `Digit ${snap.digitFirstLocked} Locked · Tap cells to inscribe (Esc to release)` : (snap.pencilMode ? 'Pencil Notes Active · Digits jot 3×3 candidates' : (state.prefs.pureNewsprint ? 'Pure Newsprint · Manual highlights & counts' : '')));
    setHidden('whisper-strip', !whisper); if (whisper) setText('whisper-strip-text', whisper);

    if (deskControls) {
      const dkKind = state.consultDock?.kind || 'IDLE';
      const activeConsultCard = (dkKind === 'HINT_A' && snap.deskPhase === DESK_PHASES.HINT_INSPECT_A)
        || dkKind === 'PROOFREAD_ERRORS' || dkKind === 'PROOFREAD_CLEAN' || dkKind === 'BOARD_FULL_CONFLICT'
        || isProofreadPending(state);
      deskControls.hidden = isSolved || (activeConsultCard && currentMetrics?.hintDockMode === 'two_state');
      const lp = fsm.getLongPressState(), dep = snap.depressedControl;
      for (let d = 1; d <= 9; d++) {
        const btn = ctrlButtons.get(`digit:${d}`); if (!btn) continue;
        const info = state.digitPad?.[d - 1] || { remaining: 9, overCount: 0, overCountBadge: '', conflictUnderline: false, retired: false, showCount: true };
        const locked = snap.digitFirstLocked === d;
        btn.removeAttribute('disabled');
        btn.classList.toggle('keycap--retired', Boolean(info.retired));
        btn.classList.toggle('keycap--over', info.overCount > 0);
        btn.classList.toggle('keycap--conflict', Boolean(info.conflictUnderline));
        btn.classList.toggle('is-depressed', Boolean(dep && dep.controlId === 'digit' && dep.digit === d));
        btn.dataset.retired = String(Boolean(info.retired)); btn.dataset.locked = String(locked); setPressed(btn, locked);
        const rem = btn.querySelector('.digit-rem');
        if (rem) rem.textContent = !info.showCount ? '' : (info.overCountBadge || (info.retired ? '✓' : String(info.remaining)));
        const ch = btn.querySelector('.digit-charge');
        if (ch) ch.style.transform = `scaleX(${((lp.active && lp.digit === d && lp.activeBar) ? lp.charge : 0).toFixed(3)})`;
        btn.setAttribute('aria-label', `Digit ${d}${locked ? ', locked' : ''}${info.retired ? ', all 9 placed' : (info.overCount > 0 ? `, ${info.overCount} over` : (info.showCount ? `, ${info.remaining} remaining` : ''))}`);
      }
      for (const [k, dis] of [['undo', state.undoDepth <= 0], ['redo', state.redoDepth <= 0]]) {
        const b = ctrlButtons.get(k); if (b) { b.disabled = dis; b.classList.toggle('is-disabled', dis); }
      }
      const pen = ctrlButtons.get('pencil');
      if (pen) { setPressed(pen, Boolean(snap.pencilMode)); pen.dataset.rung2Pulse = String(rung2PulseActive && !snap.pencilMode); }
      setPressed(ctrlButtons.get('hint'), snap.hintStage >= 1);
    }

    setHidden('keepsake-tray', !isSolved);
    if (!isSolved) setHidden('keepsake-share-slip', true);
    else {
      const seals = byId('keepsake-seals-row');
      if (seals) {
        seals.textContent = ''; seals.appendChild(makeEl('span', 'seal-pill', getSealSummaryLabel(state)));
        if (isVeinMode(state.mode)) seals.appendChild(makeEl('span', 'seal-pill is-vein', 'Alpha Fault 9/9'));
        if (state.activeClipCount >= PRESS_CLIPPINGS.length) seals.appendChild(makeEl('span', 'seal-pill', 'Complete Press Morgue · 28/28'));
        const ledger = isVeinMode(state.mode) ? state.ledgers?.vein : state.ledgers?.classic;
        if (ledger?.currentStreak > 0) seals.appendChild(makeEl('span', 'seal-pill', `${ledger.currentStreak}-Day Streak`));
      }
      const clip = state.lastCompletion?.newlyUnlockedClipping ?? null;
      const clipRec = clip !== null ? getClippingById(clip) : null;
      const isPracticeReplay = Boolean(state.lastCompletion?.practiceReplay);
      if (isPracticeReplay) {
        setText('keepsake-clip-kicker', 'PRACTICE REPLAY · RECORD PRESERVED');
        setText('keepsake-clip-title', 'Practice Replay · Official Record Preserved — View Edition Ledger');
      } else if (clipRec) {
        setText('keepsake-clip-kicker', `NEW PRESS CLIPPING #${String(clip).padStart(2, '0')} · ${clipRec.eraStamp}`);
        setText('keepsake-clip-title', clipRec.headline);
      } else if (state.activeClipCount >= PRESS_CLIPPINGS.length) {
        setText('keepsake-clip-kicker', 'COMPLETE PRESS MORGUE · 28/28');
        setText('keepsake-clip-title', 'Complete Press Morgue · 28/28 — Master Archivist');
      } else {
        setText('keepsake-clip-kicker', `PRESS CLIPPINGS · ${state.activeClipCount}/${PRESS_CLIPPINGS.length} COLLECTED`);
        setText('keepsake-clip-title', 'Open Press Clippings Morgue & Edition Ledger');
      }
      const nextIsVein = !isVeinMode(state.mode);
      setText('keepsake-next-label', nextIsVein ? (veinSolvesOf(state) === 0 ? 'Try Alpha Primer' : 'Try Thermal Vein') : "Today's Classic");
      const nextIcon = byId('keepsake-next-btn')?.querySelector('svg');
      if (nextIcon) {
        nextIcon.querySelector('use')?.setAttribute('href', nextIsVein ? '#ic-vein-9dot' : '#ic-classic-grid');
        nextIcon.classList.toggle('icon-vein', nextIsVein);
      }
      if (!byId('keepsake-share-slip')?.hidden && byId('keepsake-share-text')) byId('keepsake-share-text').value = buildOfflineShareCard(state);
    }

    const isPaused = screen === 'paused' || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN;
    setHidden('pause-curtain', !isPaused || screen === 'cover');
    setText('pause-subtitle', snap.drawerAutoPaused ? 'Desk folded while drawer is open' : 'Clock paused · board concealed');
    setPressed(byId('pause-sfx-toggle'), Boolean(state.prefs.sfxEnabled));
    setPressed(byId('pause-music-toggle'), Boolean(state.prefs.musicEnabled));
    setPressed(byId('pause-lamp-toggle'), state.prefs.theme === 'night_lamp');
  }

  function renderEditionSwitcher(state) {
    if (byId('drawer-editions')?.hidden) return;
    setPressed(byId('ed-mode-classic'), activeEditionMode === 'classic');
    setPressed(byId('ed-mode-vein'), activeEditionMode === 'vein');
    const pending = isProofreadPending(state) ? null : state.pendingConfirmation;
    setHidden('editions-confirm-slip', !pending);
    if (pending) { setText('editions-confirm-text', pending.message); setText('editions-confirm-keep', pending.keepLabel || 'Keep Draft'); setText('editions-confirm-go', pending.confirmLabel || 'Replace Draft'); }
    const slotsEl = byId('editions-slots');
    if (slotsEl) {
      slotsEl.textContent = '';
      ['Slot 1 · Classic Daily', 'Slot 2 · Thermal Vein Daily', 'Slot 3 · Free / Primer'].forEach((fallback, i) => {
        const s = state.slots?.[i], btn = makeEl('button', 'keycap slot-btn'), meta = makeEl('span', 'slot-meta');
        btn.type = 'button'; btn.disabled = !s; setPressed(btn, state.activeSlotIndex === i);
        meta.append(makeEl('span', 'slot-title', s ? s.label : fallback), makeEl('span', 'slot-sub tabular', s ? (s.solved ? 'Solved · 81/81' : `${s.filledCount}/81${s.isStaleDate ? ' · Prior day' : ''}`) : 'Empty slot'));
        btn.appendChild(meta); btn.addEventListener('click', () => { if (s) actions.switchSlot?.(i); }); slotsEl.appendChild(btn);
      });
    }
    setText('ed-daily-heading', `Today's ${formatDateShort(state.todayDateKey)} ${activeEditionMode === 'vein' ? 'Thermal Vein' : 'Classic'} Daily`);
    const featured = getFeaturedTierForDate(state.todayDateKey);
    const fillTiers = (id, isDaily) => {
      const box = byId(id); if (!box) return;
      box.textContent = '';
      for (const tier of DAILY_TIERS) {
        const b = makeEl('button', 'keycap', isDaily ? `${TIER_LABELS[tier]}${tier === featured ? ' ★' : ''}` : `Free ${TIER_LABELS[tier]}`);
        b.type = 'button';
        if (isDaily) setPressed(b, state.dateKey === state.todayDateKey && state.mode === activeEditionMode && state.tier === tier);
        b.addEventListener('click', () => (isDaily ? actions.openDailyEdition : actions.openFreeEdition)?.(activeEditionMode, tier));
        box.appendChild(b);
      }
    };
    fillTiers('ed-daily-tiers', true); fillTiers('ed-free-tiers', false);
  }

  function renderFieldNote() {
    const diagram = byId('field-note-diagram'); if (!diagram) return;
    const bridge = ALPHA_BRIDGES[activeBridge] || ALPHA_BRIDGES.r1, bSet = new Set(bridge.cells);
    diagram.textContent = '';
    for (let i = 0; i < CELL_COUNT; i++) {
      const sq = makeEl('div', 'fn-cell'), inLine = bridge.lineKind === 'row' ? CELL_ROW[i] === bridge.lineIdx : CELL_COL[i] === bridge.lineIdx;
      if (bSet.has(i)) { sq.classList.add('is-bridge'); sq.textContent = '×'; }
      else if (IS_VEIN_CELL[i]) { sq.classList.add('is-vein'); sq.textContent = '•'; }
      else if (inLine) sq.classList.add('is-line');
      diagram.appendChild(sq);
    }
    setText('field-note-caption', bridge.caption);
    for (const b of doc.querySelectorAll('.bridge-btn')) setPressed(b, b.dataset.bridge === activeBridge);
  }

  function renderScrapbookReader(state) {
    const reader = byId('scrapbook-reader'); if (!reader) return;
    if (!selectedClippingId) { reader.hidden = true; return; }
    const unlocked = (state.unlockedClippings || []).includes(selectedClippingId);
    const clipRec = getClippingById(selectedClippingId);
    const beatMeta = getBeatMeta(clipRec ? clipRec.beat : 1);
    reader.hidden = false; reader.textContent = '';
    if (unlocked && clipRec) {
      artLoader?.mountBeatWoodcut?.(reader, clipRec.beat, {
        label: '', cropPos: clipRec.cropPos, cropScale: clipRec.cropScale, floatSide: clipRec.floatSide,
      });
      const head = makeEl('div', 'clip-reader-head');
      head.appendChild(makeEl('span', 'clip-era', `#${String(clipRec.id).padStart(2, '0')} · ${clipRec.eraStamp}`));
      if (clipRec.isLegend) head.appendChild(makeEl('span', 'legend-stamp', '[LOCAL LEGEND]'));
      reader.append(
        head,
        makeEl('h4', 'clip-reader-title', clipRec.headline),
        makeEl('p', 'clip-reader-body', clipRec.body),
        makeEl('p', 'clip-reader-source', `Source: ${clipRec.sourceLabel}`),
      );
    } else if (clipRec) {
      const head = makeEl('div', 'clip-reader-head');
      head.appendChild(makeEl('span', 'clip-era', `Morgue #${String(clipRec.id).padStart(2, '0')} · ${clipRec.eraStamp}`));
      if (clipRec.isLegend) head.appendChild(makeEl('span', 'legend-stamp', '[LOCAL LEGEND]'));
      const actionsRow = makeEl('div', 'slip-actions');
      const backBtn = makeEl('button', 'keycap keycap-sm', 'Return to Desk');
      backBtn.type = 'button';
      backBtn.dataset.act = 'closeDrawer';
      actionsRow.appendChild(backBtn);
      reader.append(
        head,
        makeEl('p', 'clip-morgue-stub', formatLockedMorgueStub(clipRec, beatMeta)),
        actionsRow,
      );
    }
  }

  function renderPressroom(state, screen) {
    if (byId('drawer-pressroom')?.hidden) return;
    const p = state.prefs;
    for (const [id, val] of [
      ['qs-sfx-toggle', p.sfxEnabled], ['qs-music-toggle', p.musicEnabled], ['qs-lamp-toggle', p.theme === 'night_lamp'],
      ['set-relaxed', state.relaxedTouched || p.relaxedDefault], ['set-pure', p.pureNewsprint],
      ['set-conflict', p.conflictFirst], ['set-autocheck', p.autoCheck], ['set-direct-desk', p.openDirectToDesk],
      ['set-hc', p.highContrast], ['set-largeprint', p.largePrint], ['set-singlekey', p.singleKeyShortcuts],
    ]) setSwitch(byId(id), Boolean(val));

    for (const [slId, valId, raw] of [['qs-sfx-slider', 'qs-sfx-val', p.sfxVolume ?? 0.75], ['qs-music-slider', 'qs-music-val', p.musicVolume ?? 0.4]]) {
      const pct = Math.round(raw * 100), sl = byId(slId);
      if (sl && doc.activeElement !== sl) sl.value = String(pct);
      setText(valId, `${pct}%`);
    }

    const tabConflict = state.saveStatus?.tabConflict, wireMsg = tabConflict ? tabConflict.message : state.saveStatus?.bannerMessage;
    setHidden('pressroom-wire-banner', !wireMsg);
    if (wireMsg) {
      setText('pressroom-wire-text', tabConflict ? 'This edition was updated in another browser tab. Choose which draft to keep.' : wireMsg);
      const wrap = byId('pressroom-wire-actions');
      if (wrap) {
        wrap.textContent = '';
        if (tabConflict) for (const [ch, lbl, cls] of [['load_latest', 'Load Latest', 'btn-primary-sm'], ['keep_local', 'Keep Local', '']]) {
          const b = makeEl('button', `keycap keycap-sm ${cls}`.trim(), lbl); b.type = 'button';
          b.addEventListener('click', () => actions.resolveTabConflict?.(ch)); wrap.appendChild(b);
        }
      }
    }

    for (const id of ['settings', 'scrapbook', 'colophon']) {
      byId(`tab-${id}`)?.setAttribute('aria-selected', String(activePressroomTab === id));
      setHidden(`panel-${id}`, activePressroomTab !== id);
    }
    for (const seg of byId('panel-settings')?.querySelectorAll('.seg-btn[data-pref]') || []) setPressed(seg, p[seg.dataset.pref] === seg.dataset.val);

    if (activePressroomTab === 'scrapbook') {
      setHidden('scrapbook-back-row', !(screen === 'solved' || state.solved));
      setText('scrapbook-count-badge', `${state.activeClipCount} / ${PRESS_CLIPPINGS.length}`);
      for (const fBtn of byId('scrapbook-filters')?.querySelectorAll('.chip-filter') || []) {
        const isSel = fBtn.dataset.beat === activeScrapbookBeat;
        fBtn.setAttribute('aria-selected', String(isSel));
        fBtn.tabIndex = isSel ? 0 : -1;
      }
      const sbPanel = byId('scrapbook-panel');
      if (sbPanel) sbPanel.setAttribute('aria-labelledby', `sb-tab-${activeScrapbookBeat}`);
      const sealsEl = byId('scrapbook-beat-seals');
      if (sealsEl) {
        const beatSeals = getCompletedBeatSeals(state.unlockedClippings);
        const allComplete = state.activeClipCount >= PRESS_CLIPPINGS.length;
        sealsEl.textContent = '';
        sealsEl.hidden = !beatSeals.length && !allComplete;
        for (const s of beatSeals) sealsEl.appendChild(makeEl('span', 'beat-seal-chip', s.sealName));
        if (allComplete) sealsEl.appendChild(makeEl('span', 'beat-seal-chip is-complete', 'Complete Press Morgue · 28/28'));
      }
      const gridEl = byId('scrapbook-grid');
      if (gridEl) {
        const unlockedSet = new Set(state.unlockedClippings || []);
        const readSet = new Set(state.readClippings || []);
        gridEl.textContent = '';
        for (const clipRec of PRESS_CLIPPINGS) {
          const id = clipRec.id;
          const beatMeta = CLIPPING_BEATS[clipRec.beat - 1];
          if (activeScrapbookBeat !== 'all' && String(clipRec.beat) !== activeScrapbookBeat) continue;
          const ok = unlockedSet.has(id);
          const unread = ok && !readSet.has(id);
          const card = makeEl('button', `keycap clip-card ${ok ? 'is-unlocked' : 'is-locked'}${selectedClippingId === id ? ' is-selected' : ''}`);
          card.type = 'button';
          card.dataset.clipId = String(id);
          card.dataset.deckle = String(clipRec.deckleIdx);
          card.dataset.cant = String(clipRec.cantDeg);
          card.style.setProperty('--clip-cant', `${clipRec.cantDeg}deg`);
          const paper = makeEl('span', `clip-card-paper clip-deckle-${clipRec.deckleIdx}${clipRec.deckleMirror ? ' is-mirrored' : ''}`);
          const eraRow = makeEl('span', 'clip-era-row');
          eraRow.appendChild(makeEl('span', 'clip-era', ok ? `#${String(id).padStart(2, '0')} · ${clipRec.eraStamp}` : clipRec.eraStamp));
          if (unread) eraRow.appendChild(makeEl('span', 'clip-unread-tag', 'NEW'));
          paper.appendChild(eraRow);
          paper.appendChild(makeEl('span', 'clip-headline', ok ? clipRec.headline : `${beatMeta.shortTitle} · #${String(id).padStart(2, '0')}`));
          if (ok && clipRec.isLegend) paper.appendChild(makeEl('span', 'legend-stamp', '[LOCAL LEGEND]'));
          card.appendChild(paper);
          card.addEventListener('click', () => {
            selectedClippingId = id;
            for (const other of gridEl.querySelectorAll('.clip-card.is-selected')) other.classList.remove('is-selected');
            card.classList.add('is-selected');
            if (ok && !readSet.has(id)) {
              readSet.add(id);
              card.querySelector('.clip-unread-tag')?.remove();
              actions.markClippingRead?.(id);
            }
            renderScrapbookReader(gs.getState());
          });
          gridEl.appendChild(card);
        }
      }
      renderScrapbookReader(state);
      for (const [dlId, ledger] of [['ledger-classic-stats', state.ledgers?.classic], ['ledger-vein-stats', state.ledgers?.vein]]) {
        const dl = byId(dlId); if (!dl || !ledger) continue;
        dl.textContent = '';
        for (const [k, v] of [
          ['Editions Solved', String(ledger.totalSolves || 0)], ['Current Streak', `${ledger.currentStreak || 0} d`],
          ['Best Streak', `${ledger.bestStreak || 0} d`], ['Clean Ink Seals', String(ledger.cleanInkSolves || 0)],
          ['Pure Newsprint', String(ledger.pureNewsprintSolves || 0)],
          ...DAILY_TIERS.map((t) => [`Best ${TIER_LABELS[t]}`, ledger.bestTimesMs?.[t] ? formatTimerClock(ledger.bestTimesMs[t]) : '—']),
        ]) dl.append(makeEl('dt', '', k), makeEl('dd', 'tabular', v));
      }
    } else if (activePressroomTab === 'colophon') {
      renderFieldNote();
      setHidden('colophon-archivist-seal', state.activeClipCount < PRESS_CLIPPINGS.length);
    }
  }

  function openDrawerUi(name, opener = null) {
    drawerOpenerEl = opener || (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
    const isEd = name === 'editions';
    if (name === 'scrapbook' || name === 'ledgers') activePressroomTab = 'scrapbook';
    else if (name === 'colophon') activePressroomTab = 'colophon';
    else if (name === 'settings' || name === 'pressroom') activePressroomTab = 'settings';
    setHidden('drawer-backdrop', false); setHidden('drawer-editions', !isEd); setHidden('drawer-pressroom', isEd);
    uim?.trackMicroTransition?.(`drawer_open_${name}`, 160); render();
    const first = getFocusableIn(byId(isEd ? 'drawer-editions' : 'drawer-pressroom'))[0];
    tryFocus(first);
  }

  function closeDrawerUi() {
    for (const id of ['drawer-backdrop', 'drawer-editions', 'drawer-pressroom', 'preview-pure-slip', 'preview-autocheck-slip', 'set-restart-confirm', 'set-clear-step1', 'set-clear-step2']) setHidden(id, true);
    const snap = fsm.getSnapshot();
    syncFocusContainment(lastScreenRendered, snap);
    const opener = drawerOpenerEl; drawerOpenerEl = null;
    if (!tryFocus(opener)) {
      if (snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN && lastScreenRendered !== 'cover') tryFocus(byId('btn-resume'));
      else if (lastScreenRendered === 'cover') tryFocus(byId('cover-primary-cta'));
      else focusActiveCell();
    }
  }

  function render(explicitScreen) {
    const state = gs.getState(), snap = fsm.getSnapshot();
    const screen = explicitScreen || lastScreenRendered || state.screen || 'cover';
    lastScreenRendered = screen;
    const isCover = screen === 'cover';
    setHidden('front-cover', !isCover); setHidden('broadsheet-desk', isCover);
    applyThemeAttrs(state.prefs, {
      reducedMotion: snap.reducedMotion, motionPref: snap.motionPref,
      forcedColors: root.dataset.forcedColors === 'true',
      woodcutInvert: root.dataset.forcedColors === 'true' ? (root.dataset.woodcutInvert === 'true') : (state.prefs.theme === 'night_lamp'),
    });
    if (isCover) renderCover(state);
    else { renderHeaders(state, snap, screen); renderGridAccessibility(state, snap); renderConsultDock(state, snap, screen); renderControlsAndTray(state, snap, screen); }
    if (!snap.activeDrawer) { if (!byId('drawer-backdrop')?.hidden) closeDrawerUi(); }
    else {
      const isEd = snap.activeDrawer === 'editions';
      setHidden('drawer-backdrop', false); setHidden('drawer-editions', !isEd); setHidden('drawer-pressroom', isEd);
      if (isEd) renderEditionSwitcher(state); else renderPressroom(state, screen);
    }
    syncFocusContainment(screen, snap);
  }

  const kbdDiscBtn = byId('btn-kbd-disclosure');
  if (kbdDiscBtn && byId('kbd-settings-body')) {
    const isCoarse = Boolean(win?.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);
    kbdDiscBtn.setAttribute('aria-expanded', String(!isCoarse)); setHidden('kbd-settings-body', isCoarse);
  }

  const cleanups = [];
  const on = (t, ev, fn) => { if (t?.addEventListener) { t.addEventListener(ev, fn); cleanups.push(() => t.removeEventListener(ev, fn)); } };
  const guardKeepsake = (fn) => { if (fsm.isKeepsakeCtaArmed()) fn(); };

  const skipLink = doc.querySelector('.skip-link');
  on(skipLink, 'click', (ev) => {
    ev.preventDefault();
    if (lastScreenRendered === 'cover') tryFocus(byId('cover-primary-cta'));
    else focusActiveCell();
  });

  on(byId('app-shell'), 'click', (ev) => {
    const seg = ev.target.closest?.('.seg-btn[data-pref]');
    if (seg) { actions.setPrefs?.({ [seg.dataset.pref]: seg.dataset.val }); return; }
    const filter = ev.target.closest?.('.chip-filter[data-beat]');
    if (filter) { activeScrapbookBeat = filter.dataset.beat || 'all'; render(); return; }
    const bridge = ev.target.closest?.('.bridge-btn[data-bridge]');
    if (bridge) { activeBridge = bridge.dataset.bridge || 'r1'; renderFieldNote(); return; }
    const target = ev.target.closest?.('[data-act]');
    if (!target || target.disabled) return;
    const act = target.dataset.act, arg = target.dataset.arg;
    const map = {
      ackCoverWire: () => { coverWireDismissed = true; render(); },
      startPrimary: () => actions.startPrimaryFromCover?.(), startFeatured: () => actions.startFeaturedFromCover?.(), startVein: () => actions.startVeinFromCover?.(),
      togglePref: () => actions.togglePref?.(arg), toggleTheme: () => actions.toggleTheme?.({ tugLamp: true }),
      openDrawer: () => actions.openDrawer?.(arg, target), closeDrawer: () => actions.closeDrawer?.(),
      pause: () => actions.pause?.(), resume: () => actions.resume?.(), goToCover: () => { actions.closeDrawer?.(); actions.goToCover?.(); },
      reopenHint: () => actions.reopenHintFromSwap?.(),
      dismissSwap: () => { if (onboardingWhisper && gs.getState().consultDock?.kind === 'IDLE') { onboardingWhisper = null; render(); } else actions.dismissConsult?.(); },
      showEl: () => setHidden(arg, false), hideEl: () => setHidden(arg, true),
      confirmRestart: () => { setHidden('pause-restart-confirm', true); setHidden('set-restart-confirm', true); actions.closeDrawer?.(); actions.restart?.(); },
      keepsakeClip: () => guardKeepsake(() => {
        const clip = gs.getState().lastCompletion?.newlyUnlockedClipping ?? null;
        if (clip !== null) {
          selectedClippingId = clip;
          activeScrapbookBeat = 'all';
          actions.markClippingRead?.(clip);
        }
        actions.openDrawer?.('scrapbook', target);
      }),
      keepsakeNext: () => guardKeepsake(() => actions.startNextFromKeepsake?.()),
      keepsakeNew: () => guardKeepsake(() => actions.openDrawer?.('editions', target)),
      keepsakeShare: () => guardKeepsake(() => { const s = byId('keepsake-share-slip'), tx = byId('keepsake-share-text'); if (tx) tx.value = buildOfflineShareCard(gs.getState()); if (s) s.hidden = !s.hidden; }),
      selectShare: () => { byId('keepsake-share-text')?.focus(); byId('keepsake-share-text')?.select(); },
      copyShare: () => {
        const text = byId('keepsake-share-text')?.value || buildOfflineShareCard(gs.getState());
        if (win?.navigator?.clipboard?.writeText) win.navigator.clipboard.writeText(text).then(() => showToast('Proof card copied')).catch(() => { byId('keepsake-share-text')?.select(); showToast('Press Ctrl+C to copy'); });
        else { byId('keepsake-share-text')?.select(); showToast('Select and copy proof card text'); }
      },
      setEdMode: () => { activeEditionMode = arg === 'vein' ? 'vein' : 'classic'; render(); },
      cancelPending: () => actions.cancelPendingEdition?.(), confirmPending: () => actions.confirmPendingEdition?.(), openIntroAlpha: () => actions.openIntroAlpha?.(),
      setTab: () => { activePressroomTab = arg; if (arg === 'scrapbook') au?.enterScrapbookReprise?.(); render(); },
      requestPure: () => {
        const st = gs.getState(), nv = !st.prefs.pureNewsprint;
        if (st.firstMoveArmed && !st.solved) { pendingPureTarget = nv; setText('preview-pure-text', nv ? 'Turning Pure Newsprint ON mid-solve bakes current notes; Pure seal requires Move-0.' : 'Turning Pure Newsprint OFF restores highlights & counts and forfeits Pure seal.'); setHidden('preview-pure-slip', false); }
        else actions.setPrefs?.({ pureNewsprint: nv });
      },
      cancelPure: () => { pendingPureTarget = null; setHidden('preview-pure-slip', true); },
      confirmPure: () => { const t = pendingPureTarget; pendingPureTarget = null; setHidden('preview-pure-slip', true); if (t !== null) actions.setPrefs?.({ pureNewsprint: t }); },
      requestAutoCheck: () => { if (!gs.getState().prefs.autoCheck) setHidden('preview-autocheck-slip', false); else actions.setPrefs?.({ autoCheck: false }); },
      confirmAutoCheck: () => { setHidden('preview-autocheck-slip', true); actions.setPrefs?.({ autoCheck: true }); },
      toggleKbd: () => { const open = target.getAttribute('aria-expanded') === 'true'; target.setAttribute('aria-expanded', String(!open)); setHidden('kbd-settings-body', open); },
      clearStep1: () => { setHidden('set-clear-step1', false); setHidden('set-clear-step2', true); },
      clearStep2: () => { setHidden('set-clear-step1', true); setHidden('set-clear-step2', false); },
      confirmClearAll: () => { selectedClippingId = null; activeScrapbookBeat = 'all'; setHidden('set-clear-step2', true); actions.clearAllData?.(); },
    };
    map[act]?.();
  });

  on(byId('scrapbook-filters'), 'keydown', (ev) => {
    const tabs = Array.from(byId('scrapbook-filters')?.querySelectorAll('[role="tab"]') || []);
    const idx = tabs.indexOf(doc.activeElement);
    if (idx < 0 || !tabs.length) return;
    let nextIdx = -1;
    if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx >= 0) {
      ev.preventDefault();
      activeScrapbookBeat = tabs[nextIdx].dataset.beat || 'all';
      render();
      tryFocus(tabs[nextIdx]);
    }
  });

  on(byId('qs-sfx-slider'), 'input', () => {
    const val = Number(byId('qs-sfx-slider').value) / 100; setText('qs-sfx-val', `${Math.round(val * 100)}%`);
    actions.setPrefs?.({ sfxVolume: val });
  });
  on(byId('qs-music-slider'), 'input', () => {
    const val = Number(byId('qs-music-slider').value) / 100; setText('qs-music-val', `${Math.round(val * 100)}%`);
    actions.setPrefs?.({ musicVolume: val });
  });

  const boardPos = (ev) => { const r = gridOverlay.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  on(gridOverlay, 'pointerdown', (ev) => {
    if (ev.button > 0) return;
    if (fsm.getSnapshot().deskPhase === DESK_PHASES.VICTORY_RIBBON_SETTLE) { actions.skipVictory?.(); return; }
    const cBtn = ev.target.closest?.('.grid-cell');
    const res = fsm.boardPointerDown({ pointerId: ev.pointerId, ...boardPos(ev), cell: cBtn ? Number(cBtn.dataset.cell) : undefined, pointerType: ev.pointerType || 'touch', metrics: currentMetrics });
    if (res?.ok) { try { gridOverlay.setPointerCapture(ev.pointerId); } catch {} actions.onBoardInteraction?.(res); }
  });
  on(gridOverlay, 'pointermove', (ev) => { const res = fsm.boardPointerMove({ pointerId: ev.pointerId, ...boardPos(ev), metrics: currentMetrics }); if (res?.gliding) actions.onBoardInteraction?.(res); });
  on(gridOverlay, 'pointerup', (ev) => { const res = fsm.boardPointerUp({ pointerId: ev.pointerId, ...boardPos(ev), metrics: currentMetrics }); if (res?.ok) actions.onBoardInteraction?.(res); });
  on(gridOverlay, 'pointercancel', (ev) => fsm.boardPointerCancel({ pointerId: ev.pointerId }));
  function activateGridCellKeyboard(cell) {
    const snap = fsm.getSnapshot(), state = gs.getState();
    if (snap.digitFirstLocked > 0) {
      fsm.selectCell(cell, { source: 'user', toggleDeselect: false });
      const res = fsm.executeDigitOnCell(cell, snap.digitFirstLocked);
      actions.onBoardInteraction?.(res);
      tryFocus(cellButtons[cell]);
      return;
    }
    fsm.selectCell(cell, { source: 'user', toggleDeselect: false });
    const s2 = state.consultDock?.kind === 'HINT_A' ? state.consultDock.hint?.stage2 : null;
    const hintSet = s2 ? new Set([...(s2.targetCells || []), ...(s2.proofCells || [])]) : null;
    const label = formatCellAriaLabel(cell, state, (state.grid[cell] | 0) > 0 ? 0 : gs.getVisibleNotes(cell), hintSet);
    announce('polite', label);
    actions.onBoardInteraction?.({ selectedCell: cell });
    tryFocus(cellButtons[cell]);
  }

  on(gridOverlay, 'click', (ev) => {
    if (ev.detail !== 0 || fsm.shouldIgnoreSyntheticClick()) return;
    const cBtn = ev.target.closest?.('.grid-cell'); if (!cBtn) return;
    activateGridCellKeyboard(Number(cBtn.dataset.cell));
  });

  on(deskControls, 'pointerdown', (ev) => {
    if (ev.button > 0) return;
    const btn = ev.target.closest?.('[data-ctrl]'); if (!btn || btn.disabled) return;
    const controlId = btn.dataset.ctrl, digit = controlId === 'digit' ? Number(btn.dataset.digit) : 0;
    const res = fsm.controlsPointerDown({ pointerId: ev.pointerId, controlId, digit, x: ev.clientX, y: ev.clientY, pointerType: ev.pointerType || 'touch' });
    if (res?.ok) { try { btn.setPointerCapture(ev.pointerId); } catch {} render(); }
  });
  on(deskControls, 'pointermove', (ev) => fsm.controlsPointerMove({ pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY }));
  on(deskControls, 'pointerup', (ev) => {
    const res = fsm.controlsPointerUp({ pointerId: ev.pointerId });
    if (!res?.ok || res.cancelledBySlop) { render(); return; }
    if (res.action === 'control_tap') actions.dispatchControl?.(res.controlId); else actions.onBoardInteraction?.(res);
  });
  on(deskControls, 'pointercancel', (ev) => { fsm.controlsPointerCancel({ pointerId: ev.pointerId }); render(); });
  on(deskControls, 'click', (ev) => {
    if (ev.detail !== 0 || fsm.shouldIgnoreSyntheticClick()) return;
    const btn = ev.target.closest?.('[data-ctrl]'); if (!btn || btn.disabled) return;
    if (btn.dataset.ctrl === 'digit') actions.onBoardInteraction?.(fsm.tapDigitPad(Number(btn.dataset.digit)));
    else actions.dispatchControl?.(btn.dataset.ctrl);
  });

  const isEditableTarget = (el) => Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || el.closest?.('[contenteditable="true"]')));
  const modMap = { Shift: 'shift', Control: 'ctrl', Meta: 'meta', Alt: 'alt' };
  on(doc, 'keydown', (ev) => {
    if (modMap[ev.key]) fsm.setModifier(modMap[ev.key], true);
    const snap = fsm.getSnapshot(), state = gs.getState();
    const modal = snap.activeDrawer === 'editions' ? byId('drawer-editions') : (snap.activeDrawer ? byId('drawer-pressroom') : (!byId('pause-curtain')?.hidden ? byId('pause-curtain') : null));
    if (modal && ev.key === 'Tab') {
      const items = getFocusableIn(modal);
      if (items.length) {
        if (ev.shiftKey && doc.activeElement === items[0]) { ev.preventDefault(); items[items.length - 1].focus(); return; }
        if (!ev.shiftKey && doc.activeElement === items[items.length - 1]) { ev.preventDefault(); items[0].focus(); return; }
      }
    }

    const cBtn = ev.target?.closest?.('.grid-cell') || null;
    const cmd = resolveDeskKeyCommand(ev, {
      keyboardPreset: state.prefs.keyboardPreset || 'standard',
      singleKeyShortcuts: state.prefs.singleKeyShortcuts !== false,
      screen: lastScreenRendered,
      activeDrawer: snap.activeDrawer,
      paused: snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN,
      canSkipVictory: snap.deskPhase === DESK_PHASES.VICTORY_RIBBON_SETTLE,
      isEditable: isEditableTarget(ev.target),
      onGridCell: Boolean(cBtn),
    });
    if (!cmd) return;
    ev.preventDefault();

    if (cmd.type === 'escape') {
      if (!byId('pause-restart-confirm')?.hidden) { setHidden('pause-restart-confirm', true); tryFocus(byId('pause-btn-restart')); return; }
      if (snap.activeDrawer === 'editions' && !byId('editions-confirm-slip')?.hidden) { actions.cancelPendingEdition?.(); return; }
      if (snap.activeDrawer && snap.activeDrawer !== 'editions') {
        for (const sid of ['preview-pure-slip', 'preview-autocheck-slip', 'set-restart-confirm', 'set-clear-step1', 'set-clear-step2']) {
          if (!byId(sid)?.hidden) { setHidden(sid, true); return; }
        }
      }
      if (snap.activeDrawer) { actions.closeDrawer?.(); return; }
      if (snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN && snap.explicitPaused) { actions.resume?.(); return; }
      if (!byId('keepsake-share-slip')?.hidden) { setHidden('keepsake-share-slip', true); tryFocus(byId('keepsake-share-btn')); return; }
      if (onboardingWhisper && state.consultDock?.kind === 'IDLE') { onboardingWhisper = null; render(); focusActiveCell(); return; }
      if (isProofreadPending(state)) { actions.cancelProofread?.(); focusActiveCell(); return; }
      if (state.consultDock?.kind === 'PROOFREAD_ERRORS' || state.consultDock?.kind === 'PROOFREAD_CLEAN' || state.consultDock?.kind === 'BOARD_FULL_CONFLICT') {
        actions.dismissConsult?.(); focusActiveCell(); return;
      }
      const esc = fsm.handleEscape(); if (esc?.ok) actions.onEscapeHandled?.(esc); return;
    }
    if (cmd.type === 'resume') { actions.resume?.(); return; }
    if (cmd.type === 'skip_victory') { actions.skipVictory?.(); return; }
    if (cmd.type === 'grid_activate') { activateGridCellKeyboard(Number(cBtn.dataset.cell)); return; }
    if (cmd.type === 'nav') {
      const cur = snap.selectedCell >= 0 ? snap.selectedCell : rovingCell;
      let r = CELL_ROW[cur], c = CELL_COL[cur];
      if (cmd.home) { c = 0; if (cmd.toBoard) r = 0; }
      else if (cmd.end) { c = BOARD_SIZE - 1; if (cmd.toBoard) r = BOARD_SIZE - 1; }
      else { r = (r + cmd.dr + BOARD_SIZE) % BOARD_SIZE; c = (c + cmd.dc + BOARD_SIZE) % BOARD_SIZE; }
      const next = r * BOARD_SIZE + c;
      fsm.selectCell(next, { source: 'user', toggleDeselect: false }); cellButtons[next]?.focus({ preventScroll: true }); actions.onBoardInteraction?.({ selectedCell: next }); return;
    }
    if (cmd.type === 'digit') {
      const res = (cmd.viaShift && snap.selectedCell >= 0)
        ? fsm.executeDigitOnCell(snap.selectedCell, cmd.digit, { viaShift: true })
        : fsm.tapDigitPad(cmd.digit, { viaShift: cmd.viaShift });
      actions.onBoardInteraction?.(res); return;
    }
    if (cmd.type === 'erase' || cmd.type === 'undo' || cmd.type === 'redo' || cmd.type === 'pencil' || cmd.type === 'hint' || cmd.type === 'proofread') {
      actions.dispatchControl?.(cmd.type); return;
    }
    if (cmd.type === 'lock_digit') { fsm.toggleDigitLock(); render(); return; }
    if (cmd.type === 'pause') { actions.pause?.(); return; }
    if (cmd.type === 'mute') { actions.togglePref?.('sfxEnabled'); return; }
    if (cmd.type === 'help') { actions.openDrawer?.('colophon', doc.activeElement); return; }
  });
  on(doc, 'keyup', (ev) => { if (modMap[ev.key]) fsm.setModifier(modMap[ev.key], false); });

  return {
    render, syncLayout, applyThemeAttrs, probeForcedColors, syncZoomTier, getZoomTier: () => currentZoomTier,
    announce, resetAnnouncer: () => liveAnnouncer.reset(),
    getAnnouncerStats: () => liveAnnouncer.getStats(), showToast, openDrawerUi, closeDrawerUi,
    syncVictoryCeremony, focusActiveCell,
    setOnboardingWhisper(w) { onboardingWhisper = w ? { ...w } : null; render(); },
    getOnboardingWhisper: () => (onboardingWhisper ? { ...onboardingWhisper } : null),
    setRung2Pulse(active) { rung2PulseActive = Boolean(active); render(); },
    getCellButtons: () => cellButtons,
    getControlButtonsOrder: () => (deskControls ? Array.from(deskControls.querySelectorAll('[data-ctrl]')).map((b) => (b.dataset.ctrl === 'digit' ? `digit:${b.dataset.digit}` : b.dataset.ctrl)) : []),
    dispose() { liveAnnouncer.dispose(); fcProbeRoot?.remove?.(); fcProbeRoot = null; if (toastTimer) clearTimeout(toastTimer); for (const fn of cleanups) fn(); cleanups.length = 0; },
  };
}
