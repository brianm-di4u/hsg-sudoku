// Layer 6: 16-Surface Folded Broadsheet UI Controller.
// Drives Cover, Active Desk, 48/44/56px Post-Solve Ribbons, Single-Mount M-09 Controls,
// 81 Flush Voronoi Cells, Unified Consult Dock, Pause Curtain, Edition Switcher & Pressroom.
// Strictly imports Layers 0..5 only (downward-only acyclic DAG, inline.mjs safe).

import { PALETTES } from '../core/config.js';
import { BOARD_SIZE, CELL_COL, CELL_COUNT, CELL_ROW, IS_VEIN_CELL, M_ALPHA_BRIDGES, M_ALPHA_CENTER_CELL, isVeinMode } from '../core/houses.js';
import { DAILY_TIERS, EDITION_TITLES, formatDateShort, formatDatelineShort, getAlmanacIssueMeta, getFeaturedTierForDate } from '../core/daily.js';
import { CLIPPING_BEATS, PRESS_CLIPPINGS, getBeatMeta, getClippingById } from '../data/clippings.js';
import { BREAKPOINTS } from '../render/layout-metrics.js';
import { DESK_PHASES } from '../render/motion-fsm.js';

const TIER_LABELS = Object.freeze({ easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' });
const TIER_COMPACT = Object.freeze({ easy: 'Easy', medium: 'Med', hard: 'Hard', expert: 'Exp' });

const BRIDGE_CAPTIONS = Object.freeze({
  r1: 'Row 2 shares two Thermal Vein squares (R2C2 & R2C6). A digit confined to both clears Row 2 or the remaining 7 Vein squares.',
  r7: 'Row 8 shares two Thermal Vein squares (R8C4 & R8C8). Candidates locked to this bridge clear Row 8 or the Thermal Vein.',
  c1: 'Column 2 intersects the Alpha Fault at R2C2 & R7C2, forming a vertical Vein-to-Column pointing bridge.',
  c7: 'Column 8 intersects the Alpha Fault at R3C8 & R8C8, mirroring Column 2 across the 180-degree symmetric fault line.',
});

const alphaBridgesMap = {};
for (const b of M_ALPHA_BRIDGES) {
  alphaBridgesMap[b.id] = Object.freeze({
    label: `${b.label} Bridge`,
    cells: b.cells,
    lineKind: b.kind,
    lineIdx: b.unitIndex,
    caption: BRIDGE_CAPTIONS[b.id] || '',
  });
}
export const ALPHA_BRIDGES = Object.freeze(alphaBridgesMap);

export function findUnfinishedDraftSlot(state) {
  const slots = state?.slots;
  if (!Array.isArray(slots)) return null;
  const order = [];
  const active = Number.isInteger(state.activeSlotIndex) ? state.activeSlotIndex : -1;
  if (active >= 0 && active < slots.length) order.push(active);
  for (let i = 0; i < slots.length; i++) if (i !== active) order.push(i);
  for (const idx of order) {
    const s = slots[idx];
    if (s && !s.solved && (s.placedCount > 0 || s.notesCount > 0)) return { index: idx, slot: s };
  }
  return null;
}

export function getTodayCompletedTiers(state, mode = 'classic') {
  const m = isVeinMode(mode) ? 'vein' : 'classic';
  const map = state?.ledgers?.[m]?.dailyCompleted?.[state?.todayDateKey];
  if (Array.isArray(map)) return map.filter((t) => DAILY_TIERS.includes(t));
  if (map && typeof map === 'object') return DAILY_TIERS.filter((t) => Boolean(map[t]));
  return [];
}

export function resolveNextUnsolvedDailyTier(state, mode = 'classic') {
  const featured = getFeaturedTierForDate(state.todayDateKey);
  const done = new Set(getTodayCompletedTiers(state, mode));
  if (!done.has(featured)) return { tier: featured, allSolvedToday: false };
  for (const tier of DAILY_TIERS) {
    if (!done.has(tier)) return { tier, allSolvedToday: false };
  }
  return { tier: featured, allSolvedToday: true };
}

function resolveLastPlayedMode(state) {
  if (state?.puzzleInstanceId) return isVeinMode(state.mode) ? 'vein' : 'classic';
  const classicSolves = state?.ledgers?.classic?.totalSolves || 0;
  const veinSolves = state?.ledgers?.vein?.veinSolves || state?.ledgers?.vein?.totalSolves || 0;
  if (veinSolves > 0 && classicSolves === 0) return 'vein';
  const cDate = state?.ledgers?.classic?.lastCompletedDateKey || '';
  const vDate = state?.ledgers?.vein?.lastCompletedDateKey || '';
  if (veinSolves > 0 && vDate && (!cDate || vDate > cDate)) return 'vein';
  return 'classic';
}

export function resolveCoverPrimaryAction(state) {
  const draft = findUnfinishedDraftSlot(state);
  if (draft) {
    return {
      kind: 'continue_slot',
      slotIndex: draft.index,
      mode: draft.slot.mode,
      tier: draft.slot.tier,
      label: `Continue · ${draft.slot.label} (${draft.slot.filledCount}/81)`,
    };
  }
  const totalSolves = (state.ledgers?.classic?.totalSolves || 0) + (state.ledgers?.vein?.totalSolves || 0);
  const veinSolves = state.ledgers?.vein?.veinSolves || state.ledgers?.vein?.totalSolves || 0;
  if (totalSolves === 0) {
    return { kind: 'daily', mode: 'classic', tier: 'easy', label: "Start Here · Today's Easy Classic" };
  }
  const primaryMode = resolveLastPlayedMode(state);
  const primaryPick = resolveNextUnsolvedDailyTier(state, primaryMode);
  if (!primaryPick.allSolvedToday) {
    return {
      kind: 'daily',
      mode: primaryMode,
      tier: primaryPick.tier,
      label: `Today's ${TIER_LABELS[primaryPick.tier]} ${primaryMode === 'vein' ? 'Thermal Vein' : 'Classic'}`,
    };
  }
  const altMode = primaryMode === 'vein' ? 'classic' : 'vein';
  if (altMode === 'vein' && veinSolves === 0) {
    return { kind: 'intro', mode: 'vein', tier: 'easy', label: 'Start Alpha Fault Primer (Intro Vein)' };
  }
  const altPick = resolveNextUnsolvedDailyTier(state, altMode);
  if (!altPick.allSolvedToday) {
    return {
      kind: 'daily',
      mode: altMode,
      tier: altPick.tier,
      label: `Today's ${TIER_LABELS[altPick.tier]} ${altMode === 'vein' ? 'Thermal Vein' : 'Classic'}`,
    };
  }
  const featured = getFeaturedTierForDate(state.todayDateKey);
  return {
    kind: 'free',
    mode: primaryMode,
    tier: featured,
    label: `Fresh Free ${TIER_LABELS[featured]} ${primaryMode === 'vein' ? 'Thermal Vein' : 'Classic'}`,
  };
}

export function resolveKeepsakeNextAction(state) {
  const currentMode = isVeinMode(state?.mode) ? 'vein' : 'classic';
  const solvedPriorDay = Boolean(state?.dateKey && state?.todayDateKey && state.dateKey < state.todayDateKey);
  if (solvedPriorDay) {
    const samePick = resolveNextUnsolvedDailyTier(state, currentMode);
    if (!samePick.allSolvedToday) {
      const isVein = currentMode === 'vein';
      return {
        kind: 'daily',
        mode: currentMode,
        tier: samePick.tier,
        isVein,
        label: `Today's ${TIER_LABELS[samePick.tier]} ${isVein ? 'Vein' : 'Classic'}`,
      };
    }
  }
  const nextIsVein = currentMode !== 'vein';
  const nextMode = nextIsVein ? 'vein' : 'classic';
  const veinSolves = state?.ledgers?.vein?.veinSolves || state?.ledgers?.vein?.totalSolves || 0;
  if (nextIsVein && veinSolves === 0) {
    return { kind: 'intro', mode: 'vein', tier: 'easy', isVein: true, label: 'Try Alpha Primer' };
  }
  const nextPick = resolveNextUnsolvedDailyTier(state, nextMode);
  if (!nextPick.allSolvedToday) {
    return {
      kind: 'daily',
      mode: nextMode,
      tier: nextPick.tier,
      isVein: nextIsVein,
      label: `Today's ${TIER_LABELS[nextPick.tier]} ${nextIsVein ? 'Vein' : 'Classic'}`,
    };
  }
  return {
    kind: 'free',
    mode: nextMode,
    tier: nextPick.tier,
    isVein: nextIsVein,
    label: nextIsVein ? 'Fresh Free Vein' : 'Fresh Free Classic',
  };
}

export const CONTROLS_ORDER = Object.freeze({
  desktop_landscape: Object.freeze(['digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'undo', 'redo', 'erase', 'pencil', 'hint', 'proofread']),
  mobile_portrait: Object.freeze(['undo', 'redo', 'pencil', 'hint', 'proofread', 'digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'erase']),
  tablet_portrait: Object.freeze(['digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'erase', 'undo', 'redo', 'pencil', 'hint', 'proofread']),
});

const ACTION_BUTTON_DEFS = Object.freeze([
  ['undo', 'ic-undo', 'Undo', '', 'Z', 'Undo', ''],
  ['redo', 'ic-redo', 'Redo', '', 'Y', 'Redo', ''],
  ['erase', 'ic-erase', 'Erase', '', '⌫', 'Erase', 'keycap-erase'],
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

const isPracticeReplayState = (state) => Boolean(state?.practiceReplay || state?.lastCompletion?.practiceReplay);
const getNewlyUnlockedClippingId = (state) => (state?.lastCompletion?.newlyUnlockedClipping ?? state?.newlyUnlockedClippingId ?? null);

export function getCraftSealLabel(state) {
  if (isPracticeReplayState(state)) return 'Practice Replay';
  if (state?.restarted) return 'Restarted Edition';
  if (state?.pureNewsprintEligible) return 'Pure Newsprint';
  if (state?.cleanInkEligible) return 'Clean Ink';
  return 'Assisted';
}

export function getSealSummaryLabel(state) {
  if (isPracticeReplayState(state)) return 'Practice Replay';
  const relaxed = Boolean(state?.relaxedTouched);
  if (state?.restarted) return relaxed ? 'Restarted · Relaxed' : 'Restarted Edition';
  if (state?.pureNewsprintEligible) return relaxed ? 'Pure Newsprint · Relaxed' : 'Pure Newsprint';
  if (state?.cleanInkEligible) return relaxed ? 'Clean Ink · Relaxed' : 'Clean Ink';
  return relaxed ? 'Relaxed · Assisted' : 'Assisted';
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
  const metaLine = `${modeTitle} (${tierTitle}) · ${timeLabel} · ${getCraftSealLabel(state)}${assistParts.length ? ` · ${assistParts.join(' · ')}` : ''}`;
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
      showToast() {}, clearToast() {}, openDrawerUi() {}, closeDrawerUi() {}, syncVictoryCeremony() {}, focusActiveCell() {},
      setOnboardingWhisper() {}, getOnboardingWhisper() { return null; },
      setRung2Pulse() {}, getCellButtons() { return []; }, getControlButtonsOrder() { return []; }, dispose() {},
    };
  }

  const root = doc.documentElement;
  const themeMeta = doc.querySelector('meta[name="theme-color"]');
  const idCache = new Map();
  const byId = (id) => {
    const cached = idCache.get(id);
    if (cached) return cached;
    const el = doc.getElementById(id);
    if (el) idCache.set(id, el);
    return el;
  };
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
  let toastTimer = null, holdRafId = null, activeCtrlRect = null, onboardingWhisper = null, rung2PulseActive = false, lastScreenRendered = 'cover', rovingCell = 0, lastWireAnnounced = '', currentZoomTier = 'standard', fcProbeRoot = null;
  let lastRequestedPropKey = '', lastUiKeycapMs = -Infinity, dirtySfxVal = null, dirtyMusicVal = null;

  const emitUiKeycap = (source = 'ui') => {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - lastUiKeycapMs < 45) return;
    lastUiKeycapMs = nowMs;
    if (actions.playUiKeycap) actions.playUiKeycap(source);
    else au?.playCue?.('sfx_ui_keycap', { source });
  };

  const getManifest = () => {
    try {
      // eslint-disable-next-line no-undef
      if (typeof ART_MANIFEST === 'object' && ART_MANIFEST) return ART_MANIFEST;
    } catch {}
    return typeof win?.ART_MANIFEST === 'object' && win.ART_MANIFEST ? win.ART_MANIFEST : {};
  };
  const resolveDecorAsset = (key) => {
    const file = getManifest()?.[key]?.file;
    return typeof file === 'string' && /^[a-z0-9_-]+\.(?:webp|png|jpg|jpeg|svg)$/i.test(file) ? `assets/${file}` : null;
  };
  const setDecorImg = (id, key, show) => {
    const img = byId(id); if (!img) return false;
    if (!show) { img.hidden = true; return false; }
    const src = resolveDecorAsset(key);
    if (!src) { img.hidden = true; return false; }
    if (!img.getAttribute('src')) img.src = src;
    img.hidden = false;
    return true;
  };
  function syncDecorativeArt(screen, state) {
    const artDisabled = Boolean(artLoader?.getStatus?.().artDisabled);
    const forced = root.dataset.forcedColors === 'true';
    const artOk = !artDisabled && !forced;
    root.dataset.art = artDisabled ? '0' : '1';
    const isCover = screen === 'cover';
    const vw = currentMetrics?.viewportWidth || win?.innerWidth || 0;
    const vh = currentMetrics?.viewportHeight || win?.innerHeight || 0;
    const isNight = state?.prefs?.theme === 'night_lamp';
    const showHero = setDecorImg('cover-hero-layer', 'cover-hero', artOk && isCover);
    setHidden('cover-hero-scrim', !showHero);
    const covEng = byId('cover-engraving-img');
    if (covEng && artOk && isCover) {
      const engSrc = resolveDecorAsset(isNight ? 'masthead-engraving-night' : 'masthead-engraving') || resolveDecorAsset('masthead-engraving');
      if (engSrc && covEng.getAttribute('src') !== engSrc) covEng.src = engSrc;
    }
    setDecorImg('night-table-layer', 'table-walnut-night', artOk && !isCover && isNight && vw >= 768);
    const showCoverClasp = artOk && isCover && vw >= 768 && vh >= 680;
    setDecorImg('cover-clasp-img', 'broadsheet-clasp', showCoverClasp);
    const isSpaciousTablet = currentMetrics?.breakpoint === BREAKPOINTS.TABLET_PORTRAIT && (currentMetrics?.usableH || 0) >= 860;
    const showDeskClasp = artOk && !isCover && (Boolean(currentMetrics?.showLeftGhostCol) || isSpaciousTablet);
    setDecorImg('desk-clasp-img', 'broadsheet-clasp', showDeskClasp);
    const showProps = artOk && !isCover && Boolean(currentMetrics?.showPassivePencil) && root.dataset.compactDesktop !== 'true';
    const hasCedar = setDecorImg('prop-cedar-pencil-img', 'prop-cedar-pencil', showProps);
    setDecorImg('prop-bevel-eraser-img', 'prop-bevel-eraser', showProps);
    setDecorImg('prop-brass-loupe-img', 'prop-brass-loupe', showProps);
    setHidden('desk-cedar-pencil-svg', hasCedar || !currentMetrics?.showPassivePencil || root.dataset.compactDesktop === 'true');

    const visiblePropIds = [];
    if (artOk) {
      if (showCoverClasp) visiblePropIds.push('cover-clasp-img');
      if (showDeskClasp) visiblePropIds.push('desk-clasp-img');
      if (showProps) visiblePropIds.push('prop-cedar-pencil-img', 'prop-bevel-eraser-img', 'prop-brass-loupe-img');
      const isSolvedNow = screen === 'solved' || Boolean(state?.solved);
      const isWideKeepsakeNow = currentMetrics?.breakpoint === BREAKPOINTS.DESKTOP_WIDE || currentMetrics?.breakpoint === BREAKPOINTS.DESKTOP_TWO_COL;
      if (isSolvedNow && isWideKeepsakeNow) visiblePropIds.push('keepsake-seal-img');
      const snap = fsm?.getSnapshot?.();
      if (!isCover && Boolean(snap?.drawerAutoPaused && !snap?.explicitPaused)) visiblePropIds.push('pause-seal-img');
      if (activePressroomTab === 'colophon' && !byId('drawer-pressroom')?.hidden && (state?.activeClipCount || 0) >= PRESS_CLIPPINGS.length) {
        visiblePropIds.push('archivist-seal-img');
      }
    }
    const propKey = visiblePropIds.join(',');
    if (visiblePropIds.length > 0 && propKey !== lastRequestedPropKey) {
      lastRequestedPropKey = propKey;
      artLoader?.loadDeskProps?.(doc, visiblePropIds);
    } else if (visiblePropIds.length === 0) {
      lastRequestedPropKey = '';
    }
  }

  function stopHoldChargeLoop() {
    if (holdRafId !== null && typeof win?.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(holdRafId);
    }
    holdRafId = null;
  }

  function syncHoldChargeBars() {
    const lp = fsm.getLongPressState();
    for (let d = 1; d <= 9; d++) {
      const ch = ctrlButtons.get(`digit:${d}`)?.querySelector('.digit-charge');
      if (ch) ch.style.transform = `scaleX(${((lp.active && lp.digit === d && lp.activeBar) ? lp.charge : 0).toFixed(3)})`;
    }
    return lp;
  }

  function startHoldChargeLoop() {
    if (typeof win?.requestAnimationFrame !== 'function') return;
    stopHoldChargeLoop();
    const tick = () => {
      holdRafId = null;
      const lp = syncHoldChargeBars();
      if (lp.active && !lp.locked) holdRafId = win.requestAnimationFrame(tick);
      else if (lp.locked) render();
    };
    holdRafId = win.requestAnimationFrame(tick);
  }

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
      '<p id="set-relaxed-active-note" class="setting-active-note" hidden>Active issue marked Relaxed (Untimed); default for new issues is OFF.</p>',
      rowHtml('set-pure', 'Pure Newsprint', 'No peer highlights, digit counts, or auto-note cleanup. Hint and Check waive honor seals.', 'requestPure'),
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
    activeHeader: byId('active-header-bar'), deskControls: byId('desk-controls'),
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

  function clearToast() {
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    const toast = byId('ui-toast');
    if (toast) toast.hidden = true;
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
    uim?.bindElements?.({
      ribbonStamp: byId(isLand ? 'land-solved-stamp' : 'solved-ribbon-stamp'),
      solvedRibbon: byId(isLand ? 'landscape-solved-ribbon' : 'solved-ribbon'),
      activeHeader: byId(isLand ? 'landscape-active-bar' : 'active-header-bar'),
      deskControls: byId('desk-controls'),
    });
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
      hintDock: metrics.hintDockMode || 'right_rail',
      passivePencil: String(Boolean(metrics.showPassivePencil)),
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
    root.style.setProperty('--spare-h', `${Math.max(0, metrics.spareH || 0)}px`);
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
  const isRewindPending = (st) => st.pendingConfirmation?.kind === 'rewind_clean';
  const isOverwritePending = (st) => st.pendingConfirmation?.kind === 'overwrite_slot';

  function renderCover(state) {
    const totalSolves = totalSolvesOf(state);
    const primary = resolveCoverPrimaryAction(state);
    const featured = getFeaturedTierForDate(state.todayDateKey);
    const almanac = getAlmanacIssueMeta(state.todayDateKey);
    const narrow = Boolean(currentMetrics?.emergencyNarrowHeader) || (currentMetrics?.viewportWidth || 1280) < 356;
    setText('cover-vol-line', narrow ? `${almanac.volume} · ${almanac.issueLabel} · ${almanac.shortDate}` : `${almanac.volume} · ${almanac.issueLabel} · ${almanac.shortDate} · HOT SPRINGS, ARK.`);
    setText('cover-spring-ear', narrow ? '143°F · 47 VENTS' : '143°F · 47 VENTS · TWO CENTS');
    setText('cover-cta-label', primary.label);
    setText('cover-bypass-featured', `${EDITION_TITLES[featured]} (${TIER_LABELS[featured]})`);
    setText('cover-bypass-vein-label', veinSolvesOf(state) === 0 ? 'Alpha Fault Primer · 10th-House Variant' : 'Thermal Vein');
    setText('cover-hook', state.prefs.theme === 'night_lamp'
      ? "Bathhouse Row's evening study — banker's lamp lit, pure forward logic, #2 pencil ready."
      : "Bathhouse Row's morning broadsheet — pure forward logic, ink dry, #2 pencil ready.");
    setPressed(byId('chip-relaxed'), Boolean(state.prefs.relaxedDefault));
    setPressed(byId('chip-pure'), Boolean(state.prefs.pureNewsprint));
    setPressed(byId('chip-night'), state.prefs.theme === 'night_lamp');
    const showPure = totalSolves >= 1 || Boolean(state.prefs.pureNewsprint);
    setHidden('chip-pure', !showPure);
    setHidden('cover-pure-caption', !(showPure && state.prefs.pureNewsprint));
    setText('cover-clippings-label', `Press Clippings ${state.activeClipCount}/28`);
    const pendingCover = isOverwritePending(state) && byId('drawer-editions')?.hidden !== false ? state.pendingConfirmation : null;
    setHidden('cover-confirm-slip', !pendingCover);
    if (pendingCover) {
      setText('cover-confirm-text', pendingCover.message);
      setText('cover-confirm-keep', pendingCover.keepLabel || 'Keep Draft');
      setText('cover-confirm-go', pendingCover.confirmLabel || 'Replace Draft');
    }
    const wireMsg = state.saveStatus?.bannerMessage || null, showWire = Boolean(wireMsg && !coverWireDismissed);
    setHidden('cover-wire-banner', !showWire); setHidden('cover-engraving-slot', showWire);
    if (showWire) {
      setText('cover-wire-text', wireMsg);
      if (wireMsg !== lastWireAnnounced) { lastWireAnnounced = wireMsg; announce('assertive', wireMsg); }
    }
  }

  function renderHeaders(state, snap, screen) {
    const isVein = isVeinMode(state.mode), isSolved = screen === 'solved' || Boolean(state.solved);
    const isBeat1 = Boolean(isSolved && uim?.getState?.().victoryPose?.beat1Active);
    const showSolvedChrome = isSolved && !isBeat1;
    const isLand = currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
    const isNarrow = Boolean(currentMetrics?.emergencyNarrowHeader);
    const isCompactLand = isCompactLandscapeStrip(currentMetrics, state.prefs);
    root.dataset.compactLandStrip = String(isCompactLand);
    const almanac = getAlmanacIssueMeta(state.dateKey || state.todayDateKey);
    setText('desk-vol-ear', almanac.earLine);
    setText('desk-spring-ear', '143°F · 47 Vents · Two Cents');
    const edTitleCopy = state.isIntroSeed ? 'Alpha Fault Primer' : (EDITION_TITLES[state.tier] || 'Morning Edition');
    if (state.prefs.theme === 'night_lamp') {
      setText('ghost-dropcap', 'B');
      setText('ghost-dispatch-rest', `ankers' lamps glow along Bathhouse Row as evening mist lifts over Magnolia Promenade and the ${edTitleCopy.toLowerCase()} proof sheets settle dry.`);
    } else {
      setText('ghost-dropcap', 'T');
      setText('ghost-dispatch-rest', `he Arlington veranda opens bright at seven as steam lifts over Magnolia Promenade and the ${edTitleCopy.toLowerCase()} proof sheets leave the pressroom dry.`);
    }
    setText('ghost-almanac-copy', `Spring Flow: 143°F · 47 Vents. ${edTitleCopy} printed on cotton rag along Central Avenue, Hot Springs, Ark.`);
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
    const hdrIcon = byId('hdr-mode-icon');
    if (hdrIcon) { hdrIcon.querySelector('use')?.setAttribute('href', isVein ? '#ic-vein-9dot' : '#ic-classic-grid'); hdrIcon.classList.toggle('icon-vein', isVein); }
    setHidden('hdr-pure-badge', !state.prefs.pureNewsprint || isNarrow);
    setHidden('landscape-strip', !isLand);
    const landIcon = byId('land-mode-icon');
    if (landIcon) { landIcon.querySelector('use')?.setAttribute('href', isVein ? '#ic-vein-9dot' : '#ic-classic-grid'); landIcon.classList.toggle('icon-vein', isVein); }
    setText('land-ed-l1', isCompactLand ? `${TIER_COMPACT[state.tier] || 'Easy'} ▾` : modeBadge);
    setText('land-ed-l2', state.isIntroSeed ? 'Primer' : dateline);
    setHidden('land-ed-l2', isCompactLand); setHidden('land-vein-count', isCompactLand);

    // W6-S1-10 / CD-WF6-16: Strictly gate header-swap ribbon to two_state layouts
    const isTwoState = currentMetrics?.hintDockMode === 'two_state';
    const isHintB = snap.deskPhase === DESK_PHASES.HINT_INSPECT_B && state.consultDock?.kind === 'HINT_A';
    const isHintBSwap = isHintB && isTwoState;
    const isWhisperSwap = !isSolved && !isHintB && Boolean(onboardingWhisper) && state.consultDock?.kind === 'IDLE' && isTwoState;
    const showSwap = !isSolved && (isHintBSwap || isWhisperSwap), swapKind = isHintBSwap ? 'hint' : 'whisper';
    const baseHintText = state.consultDock.hint?.stage1?.nudgeText || state.consultDock.hint?.summary || 'Smart Hint active';
    const swapText = isHintBSwap
      ? (baseHintText.toLowerCase().includes('reopen') ? baseHintText : `${baseHintText} · Tap to reopen`)
      : (onboardingWhisper?.text || '');

    setHidden('active-header-bar', showSolvedChrome || showSwap); setHidden('header-swap-ribbon', !showSwap); setHidden('solved-ribbon', !showSolvedChrome);
    setHidden('landscape-active-bar', !isLand || showSolvedChrome || showSwap); setHidden('landscape-swap-ribbon', !isLand || !showSwap); setHidden('landscape-solved-ribbon', !isLand || !showSolvedChrome);
    if (byId('header-swap-ribbon')) byId('header-swap-ribbon').dataset.swapKind = swapKind;
    if (byId('landscape-swap-ribbon')) byId('landscape-swap-ribbon').dataset.swapKind = swapKind;
    if (showSwap) { setText('header-swap-text', swapText); setText('land-swap-text', swapText); }
    setText('solved-ribbon-time', timer); setText('land-solved-time', timer); setText('solved-ribbon-seal', getSealSummaryLabel(state));
  }

  const getActiveHintSpotlightSet = (state) => {
    const dk = state?.consultDock;
    if (dk?.kind !== 'HINT_A' || (dk.stage || 1) < 2) return null;
    const s2 = dk.hint?.stage2;
    return s2 ? new Set([...(s2.targetCells || []), ...(s2.proofCells || [])]) : null;
  };

  function renderGridAccessibility(state, snap) {
    const sel = snap.selectedCell;
    if (sel >= 0 && sel < CELL_COUNT) rovingCell = sel;
    const tabCell = sel >= 0 ? sel : rovingCell;
    const hintSet = getActiveHintSpotlightSet(state);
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
    if (isSolved || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN) { dockEl.hidden = true; dockEl.dataset.dockState = 'IDLE'; return; }

    const mountDock = (dockState, kicker, body, sub, buttons) => {
      dockEl.hidden = false; dockEl.dataset.dockState = dockState;
      setText('consult-kicker', kicker); setText('consult-body', body);
      setHidden('consult-sub', !sub); if (sub) setText('consult-sub', sub);
      actsEl.textContent = '';
      for (const [label, cls, fn] of buttons) {
        const b = makeEl('button', `keycap keycap-sm ${cls}`.trim(), label); b.type = 'button';
        b.addEventListener('click', () => { emitUiKeycap('consult'); fn(); });
        actsEl.appendChild(b);
      }
    };

    if (dk.kind === 'HINT_A' && snap.deskPhase === DESK_PHASES.HINT_INSPECT_B) {
      if (currentMetrics?.hintDockMode === 'two_state') {
        dockEl.hidden = true; dockEl.dataset.dockState = 'HINT_B'; return;
      }
      const h = dk.hint;
      mountDock('HINT_B', 'SMART HINT · TRY ON BOARD', h?.stage1?.nudgeText || h?.summary || 'Try placing your deduction on the board.', '', [
        ['Return to Hint', 'btn-primary-sm', () => actions.reopenHintFromSwap?.()],
        ['Dismiss', '', () => actions.dismissConsult?.()],
      ]);
      return;
    }

    if (isProofreadPending(state)) {
      const conf = state.pendingConfirmation;
      mountDock('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', conf.message, '', [
        [conf.confirmLabel || 'Check Board Now', 'btn-primary-sm', () => actions.confirmProofread?.()],
        [conf.cancelLabel || 'Keep Solving', '', () => actions.cancelProofread?.()],
      ]);
      return;
    }

    if (isRewindPending(state)) {
      const conf = state.pendingConfirmation;
      mountDock('PROOFREAD_ERRORS', 'CONFIRM REWIND', conf.message || 'Rewind to the last clean snapshot? Newer entries can still be restored with Undo.', '', [
        [conf.confirmLabel || 'Rewind to Last Clean', 'keycap-danger', () => actions.confirmRewind?.()],
        [conf.cancelLabel || 'Keep Solving', '', () => actions.cancelRewind?.()],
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
          ? [[h.applyLabel || 'Repair Notes', 'btn-primary-sm', () => actions.applyHint?.({ stage0Repair: true })], ['Dismiss', '', () => actions.dismissConsult?.()]]
          : (h.isContradiction
            ? [['Jump to Clash', 'btn-primary-sm', () => actions.jumpToFirstClash?.()], ['Proofread Board', '', () => actions.proofread?.()]]
            : (h.stage0Kind === 'no_logical_step'
              ? [
                  ['Proofread Board', 'btn-primary-sm', () => actions.proofread?.()],
                  ...(state.undoDepth > 0 ? [['Undo Last Move', '', () => actions.dispatchControl?.('undo')]] : []),
                  ['Continue', '', () => actions.dismissConsult?.()],
                ]
              : [['Continue', '', () => actions.dismissConsult?.()]]));
        const s0SealNote = 'Diagnostic only — Clean Ink stays intact if resolved manually or via Undo.';
        const s0Sub = h.detail ? `${h.detail} ${s0SealNote}` : s0SealNote;
        mountDock('HINT_A', 'COPY-EDITOR DIAGNOSTIC', h.summary || '', s0Sub, btns);
        return;
      }
      const s2 = (dk.stage || 1) >= 2;
      const pnSuffix = state.prefs?.pureNewsprint ? ' and Pure Newsprint' : '';
      const sealSub = s2
        ? `Applying this step inscribes the deduction on your sheet. Clean Ink${pnSuffix} seal waived for this edition.`
        : `Nudge recorded — Clean Ink${pnSuffix} seal waived for this edition.`;
      mountDock('HINT_A', `SMART HINT · ${h.techniqueLabel || 'DEDUCTION'}`,
        s2 ? (h.stage2?.explainText || h.stage1?.nudgeText || '') : (h.stage1?.nudgeText || ''),
        sealSub,
        [s2 ? [h.stage3?.applyLabel || 'Apply Step', 'btn-primary-sm', () => actions.applyHint?.({ fromUi: true })] : ['Explain Why', 'btn-primary-sm', () => actions.advanceHint?.()], ['Let Me Try', '', () => actions.collapseHintToPad?.()]]);
    } else if (dk.kind === 'PROOFREAD_ERRORS') {
      const n = dk.wrongCells?.length || 0;
      mountDock('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', `${n} ${n === 1 ? 'square does' : 'squares do'} not match the press proof. Marked with copper proofread carets.`, '',
        [['Clear Marked Errors', 'btn-primary-sm', () => actions.clearMarkedErrors?.()], ['Rewind to Last Clean', '', () => actions.rewindToLastClean?.({ confirmed: false })], ['Keep Working', '', () => actions.dismissConsult?.()]]);
    } else if (dk.kind === 'PROOFREAD_CLEAN') {
      mountDock('PROOFREAD_CLEAN', 'EDITORIAL PROOFREAD', 'Proofread Clean — every entered digit matches the edition key so far.', '', [['Continue', '', () => actions.dismissConsult?.()]]);
    } else if (dk.kind === 'BOARD_FULL_CONFLICT') {
      mountDock('BOARD_FULL_CONFLICT', 'DUPLICATE ON SHEET', 'All 81 squares are filled, but duplicate digits remain in at least one house.', '',
        [['Jump to Clash', 'btn-primary-sm', () => actions.jumpToFirstClash?.()], ['Proofread Board', '', () => actions.proofread?.()]]);
    }
  }

  function renderControlsAndTray(state, snap, screen) {
    const isSolved = screen === 'solved' || Boolean(state.solved), bp = currentMetrics?.breakpoint;
    const isBeat1 = Boolean(isSolved && uim?.getState?.().victoryPose?.beat1Active);
    const showSolvedTray = isSolved && !isBeat1;
    const penOn = Boolean(snap.pencilMode);
    root.dataset.pencilMode = String(penOn);
    if (deskControls) deskControls.dataset.pencilMode = String(penOn);
    const allowStrip = !isSolved && (bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL || ((currentMetrics?.spareH ?? 0) >= 24 && bp !== BREAKPOINTS.MOBILE_LANDSCAPE));
    const whisper = !allowStrip ? '' : (snap.digitFirstLocked > 0
      ? (penOn ? `Notes · Digit ${snap.digitFirstLocked} Locked · Tap squares to toggle note (Esc to release)` : `Digit ${snap.digitFirstLocked} Locked · Tap squares to inscribe (Esc to release)`)
      : (penOn ? 'Pencil Notes Active · Digits jot 3×3 candidates' : (state.prefs.pureNewsprint ? 'Pure Newsprint · Manual highlights & counts' : '')));
    setHidden('whisper-strip', !whisper); if (whisper) setText('whisper-strip-text', whisper);

    const dkKind = state.consultDock?.kind || 'IDLE';
    const dockOpen = !byId('consult-dock')?.hidden;
    const showGuide = !isSolved && !dockOpen && bp === BREAKPOINTS.DESKTOP_WIDE;
    setHidden('desk-colophon-note', !showGuide);
    if (showGuide) {
      const sdl = byId('desk-status-dl');
      if (sdl) {
        const edTitle = state.isIntroSeed ? 'Alpha Primer' : (EDITION_TITLES[state.tier] || TIER_LABELS[state.tier] || 'Morning Edition');
        const sealTxt = state.restarted
          ? 'Restarted'
          : (state.pureNewsprintEligible ? 'Pure Newsprint' : (state.cleanInkEligible ? 'Clean Ink' : 'Assisted'));
        const rulesTxt = state.prefs.pureNewsprint ? 'Pure Manual' : (state.prefs.conflictFirst ? 'Conflict-First' : 'Quiet');
        const rows = [['Edition', edTitle], ['Seal', sealTxt], ['Checks', rulesTxt]];
        if (state.relaxedTouched) rows.push(['Pacing', 'Relaxed']);
        if (isVeinMode(state.mode)) rows.push(['Alpha Fault', `${state.veinProgress}/9`]);
        sdl.textContent = '';
        for (const [k, v] of rows) {
          sdl.append(makeEl('dt', '', k), makeEl('dd', 'tabular', v));
        }
      }
    }

    if (deskControls) {
      const activeConsultCard = (dkKind === 'HINT_A' && snap.deskPhase === DESK_PHASES.HINT_INSPECT_A)
        || dkKind === 'PROOFREAD_ERRORS' || dkKind === 'PROOFREAD_CLEAN' || dkKind === 'BOARD_FULL_CONFLICT'
        || isProofreadPending(state) || isRewindPending(state);
      deskControls.hidden = showSolvedTray || (!isSolved && activeConsultCard && currentMetrics?.hintDockMode === 'two_state');
      const lp = fsm.getLongPressState(), dep = snap.depressedControl;
      const selDigit = (snap.selectedCell >= 0 && snap.selectedCell < CELL_COUNT) ? (state.grid?.[snap.selectedCell] | 0) : 0;
      for (let d = 1; d <= 9; d++) {
        const btn = ctrlButtons.get(`digit:${d}`); if (!btn) continue;
        const info = state.digitPad?.[d - 1] || { remaining: 9, overCount: 0, overCountBadge: '', conflictUnderline: false, retired: false, showCount: true };
        const locked = snap.digitFirstLocked === d;
        btn.removeAttribute('disabled');
        btn.classList.toggle('keycap--retired', Boolean(info.retired));
        btn.classList.toggle('keycap--over', info.overCount > 0);
        btn.classList.toggle('keycap--conflict', Boolean(info.conflictUnderline));
        btn.classList.toggle('is-depressed', Boolean(dep && dep.controlId === 'digit' && dep.digit === d));
        btn.dataset.retired = String(Boolean(info.retired)); btn.dataset.locked = String(locked);
        btn.dataset.activeMatch = String(!locked && !isSolved && !state.prefs.pureNewsprint && selDigit === d);
        setPressed(btn, locked);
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
      if (pen) { setPressed(pen, penOn); pen.dataset.rung2Pulse = String(rung2PulseActive && !penOn); }
      setPressed(ctrlButtons.get('hint'), snap.hintStage >= 1);
    }

    setHidden('keepsake-tray', !showSolvedTray);
    if (!showSolvedTray) { setHidden('keepsake-share-slip', true); setHidden('keepsake-confirm-slip', true); }
    else {
      const isLand = bp === BREAKPOINTS.MOBILE_LANDSCAPE;
      const isWideKeepsake = bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL;
      const artOkKs = !artLoader?.getStatus?.().artDisabled && root.dataset.forcedColors !== 'true';
      setHidden('keepsake-certificate', !isWideKeepsake);
      if (isWideKeepsake) {
        setDecorImg('keepsake-seal-img', 'seal-wax-brass', artOkKs);
        const dl = byId('keepsake-ledger-dl');
        if (dl) {
          const ledgerKs = isVeinMode(state.mode) ? state.ledgers?.vein : state.ledgers?.classic;
          const timeVal = state.relaxedTouched ? 'Relaxed' : formatTimerClock(state.elapsedMs);
          const edVal = `${isVeinMode(state.mode) ? 'Vein' : 'Classic'} · ${TIER_LABELS[state.tier] || 'Easy'}`;
          const streakVal = ledgerKs?.currentStreak > 0 ? `${ledgerKs.currentStreak}-Day Streak` : `${ledgerKs?.totalSolves || 1} Solved`;
          const rows = [['Time', timeVal], ['Seal', getSealSummaryLabel(state)], ['Edition', edVal]];
          if (isVeinMode(state.mode)) rows.push(['Alpha Fault', '9/9 Complete']);
          rows.push(['Record', streakVal]);
          dl.textContent = '';
          for (const [k, v] of rows) {
            dl.append(makeEl('dt', '', k), makeEl('dd', 'tabular', v));
          }
        }
      }
      const seals = byId('keepsake-seals-row');
      if (seals) {
        seals.textContent = '';
        // W6-S1-03: Avoid duplicating primary seal pill already displayed in #solved-ribbon-seal or Proof Certificate
        if (isLand) seals.appendChild(makeEl('span', 'seal-pill', getSealSummaryLabel(state)));
        if (isVeinMode(state.mode) && !isWideKeepsake) seals.appendChild(makeEl('span', 'seal-pill is-vein', 'Alpha Fault 9/9'));
        if (state.activeClipCount >= PRESS_CLIPPINGS.length) seals.appendChild(makeEl('span', 'seal-pill', 'Complete Press Morgue · 28/28'));
        const ledger = isVeinMode(state.mode) ? state.ledgers?.vein : state.ledgers?.classic;
        if (ledger?.currentStreak > 0 && !isWideKeepsake) seals.appendChild(makeEl('span', 'seal-pill', `${ledger.currentStreak}-Day Streak`));
        seals.hidden = !seals.childNodes.length;
      }
      const clip = getNewlyUnlockedClippingId(state);
      const clipRec = clip !== null ? getClippingById(clip) : null;
      const isPracticeReplay = isPracticeReplayState(state);
      const beatKeyMap = { 1: 'clip-geology', 2: 'clip-landmarks', 3: 'clip-civic', 4: 'clip-legends' };
      const showThumb = isWideKeepsake && artOkKs && Boolean(clipRec) && !isPracticeReplay;
      setDecorImg('keepsake-clip-thumb', clipRec ? (beatKeyMap[clipRec.beat] || 'clip-geology') : 'clip-geology', showThumb);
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
        setText('keepsake-clip-title', 'Open Press Clippings & Edition Ledger');
      }
      const nextAct = resolveKeepsakeNextAction(state);
      setText('keepsake-next-label', nextAct.label);
      const nextIcon = byId('keepsake-next-btn')?.querySelector('svg');
      if (nextIcon) {
        nextIcon.querySelector('use')?.setAttribute('href', nextAct.isVein ? '#ic-vein-9dot' : '#ic-classic-grid');
        nextIcon.classList.toggle('icon-vein', nextAct.isVein);
      }
      const pendingKs = isOverwritePending(state) && byId('drawer-editions')?.hidden !== false ? state.pendingConfirmation : null;
      setHidden('keepsake-confirm-slip', !pendingKs);
      if (pendingKs) {
        setText('keepsake-confirm-text', pendingKs.message);
        setText('keepsake-confirm-keep', pendingKs.keepLabel || 'Keep Draft');
        setText('keepsake-confirm-go', pendingKs.confirmLabel || 'Replace Draft');
      }
      if (!byId('keepsake-share-slip')?.hidden && byId('keepsake-share-text')) byId('keepsake-share-text').value = buildOfflineShareCard(state);
    }

    const isPaused = screen === 'paused' || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN;
    const isDrawerFold = Boolean(snap.drawerAutoPaused && !snap.explicitPaused);
    const curtainEl = byId('pause-curtain');
    if (curtainEl) curtainEl.dataset.foldReason = isDrawerFold ? 'drawer' : 'pause';
    setHidden('pause-curtain', !isPaused || screen === 'cover');
    const artOkPause = !artLoader?.getStatus?.().artDisabled && root.dataset.forcedColors !== 'true';
    setDecorImg('pause-seal-img', 'seal-wax-brass', isPaused && isDrawerFold && artOkPause);
    setText('pause-subtitle', isDrawerFold ? 'Close panel to return to your sheet' : 'Clock paused · board concealed');
    setPressed(byId('pause-sfx-toggle'), Boolean(state.prefs.sfxEnabled));
    setPressed(byId('pause-music-toggle'), Boolean(state.prefs.musicEnabled));
    setPressed(byId('pause-lamp-toggle'), state.prefs.theme === 'night_lamp');
  }

  function renderEditionSwitcher(state) {
    if (byId('drawer-editions')?.hidden) return;
    setPressed(byId('ed-mode-classic'), activeEditionMode === 'classic');
    setPressed(byId('ed-mode-vein'), activeEditionMode === 'vein');
    setText('ed-vein-summary', activeEditionMode === 'vein'
      ? '9 shaded squares form one extra 1–9 group'
      : 'Pure 9×9 logic — every row, column, and 3×3 box holds 1–9');
    const pending = isOverwritePending(state) ? state.pendingConfirmation : null;
    setHidden('editions-confirm-slip', !pending);
    if (pending) { setText('editions-confirm-text', pending.message); setText('editions-confirm-keep', pending.keepLabel || 'Keep Draft'); setText('editions-confirm-go', pending.confirmLabel || 'Replace Draft'); }
    const slotsEl = byId('editions-slots');
    if (slotsEl) {
      slotsEl.textContent = '';
      ['Desk Edition 1 · Classic', 'Desk Edition 2 · Thermal Vein', 'Desk Edition 3 · Free / Primer'].forEach((fallback, i) => {
        const s = state.slots?.[i], btn = makeEl('button', 'keycap slot-btn'), meta = makeEl('span', 'slot-meta');
        btn.type = 'button'; btn.disabled = !s; setPressed(btn, state.activeSlotIndex === i);
        meta.append(makeEl('span', 'slot-title', s ? s.label : fallback), makeEl('span', 'slot-sub tabular', s ? (s.solved ? 'Solved · 81/81' : `${s.filledCount}/81${s.isStaleDate ? ' · Prior day' : ''}`) : 'Available'));
        btn.appendChild(meta); btn.addEventListener('click', () => { if (s) { emitUiKeycap('editions_slot'); actions.switchSlot?.(i); } }); slotsEl.appendChild(btn);
      });
    }
    const doneToday = new Set(getTodayCompletedTiers(state, activeEditionMode));
    setText('ed-daily-heading', `${formatDateShort(state.todayDateKey)} ${activeEditionMode === 'vein' ? 'Thermal Vein' : 'Classic'} · ${doneToday.size}/4 Sweep`);
    const featured = getFeaturedTierForDate(state.todayDateKey);
    const fillTiers = (id, isDaily) => {
      const box = byId(id); if (!box) return;
      box.textContent = '';
      for (const tier of DAILY_TIERS) {
        const solvedTier = isDaily && doneToday.has(tier);
        const b = makeEl('button', 'keycap');
        b.type = 'button';
        b.appendChild(doc.createTextNode(isDaily ? `${TIER_LABELS[tier]}${tier === featured ? ' ★' : ''}` : `Free ${TIER_LABELS[tier]}`));
        if (solvedTier) {
          b.dataset.solved = 'true';
          const chk = makeEl('span', 'tier-solved-badge', '✓');
          chk.setAttribute('aria-label', 'Solved');
          b.appendChild(chk);
        }
        if (isDaily) setPressed(b, state.dateKey === state.todayDateKey && state.mode === activeEditionMode && state.tier === tier);
        b.addEventListener('click', () => { emitUiKeycap('editions_tier'); (isDaily ? actions.openDailyEdition : actions.openFreeEdition)?.(activeEditionMode, tier); });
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
      head.appendChild(makeEl('span', 'clip-era', `Press Clipping #${String(clipRec.id).padStart(2, '0')} · ${clipRec.eraStamp}`));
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
      ['set-relaxed', p.relaxedDefault], ['set-pure', p.pureNewsprint],
      ['set-conflict', p.conflictFirst], ['set-autocheck', p.autoCheck], ['set-direct-desk', p.openDirectToDesk],
      ['set-hc', p.highContrast], ['set-largeprint', p.largePrint], ['set-singlekey', p.singleKeyShortcuts],
    ]) setSwitch(byId(id), Boolean(val));
    setHidden('set-relaxed-active-note', !(state.relaxedTouched && !p.relaxedDefault && !state.solved && state.puzzleInstanceId));

    for (const [slId, valId, raw, enabled, dirty] of [
      ['qs-sfx-slider', 'qs-sfx-val', p.sfxVolume ?? 0.75, p.sfxEnabled, dirtySfxVal],
      ['qs-music-slider', 'qs-music-val', p.musicVolume ?? 0.4, p.musicEnabled, dirtyMusicVal],
    ]) {
      const effectiveRaw = dirty !== null ? dirty : raw;
      const pct = Math.round(effectiveRaw * 100), sl = byId(slId);
      if (sl && doc.activeElement !== sl) sl.value = String(pct);
      if (sl?.parentElement) sl.parentElement.dataset.muted = String(!enabled);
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
          b.addEventListener('click', () => { emitUiKeycap('pressroom_conflict'); actions.resolveTabConflict?.(ch); }); wrap.appendChild(b);
        }
      }
    }

    const prDrawer = byId('drawer-pressroom');
    if (prDrawer) prDrawer.dataset.activeTab = activePressroomTab;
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
            emitUiKeycap('scrapbook_card');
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
      for (const [dlId, ledger, modeKey] of [['ledger-classic-stats', state.ledgers?.classic, 'classic'], ['ledger-vein-stats', state.ledgers?.vein, 'vein']]) {
        const dl = byId(dlId); if (!dl || !ledger) continue;
        dl.textContent = '';
        const sweepCount = getTodayCompletedTiers(state, modeKey).length;
        for (const [k, v] of [
          ["Today's Sweep", `${sweepCount}/4`],
          ['Editions Solved', String(ledger.totalSolves || 0)], ['Current Streak', `${ledger.currentStreak || 0} d`],
          ['Best Streak', `${ledger.bestStreak || 0} d`], ['Clean Ink Seals', String(ledger.cleanInkSolves || 0)],
          ['Pure Newsprint', String(ledger.pureNewsprintSolves || 0)],
          ...DAILY_TIERS.map((t) => [`Best ${TIER_LABELS[t]}`, ledger.bestTimesMs?.[t] ? formatTimerClock(ledger.bestTimesMs[t]) : '—']),
        ]) dl.append(makeEl('dt', '', k), makeEl('dd', 'tabular', v));
      }
    } else if (activePressroomTab === 'colophon') {
      renderFieldNote();
      const hasMaster = state.activeClipCount >= PRESS_CLIPPINGS.length;
      setHidden('colophon-archivist-seal', !hasMaster);
      const artOk = !artLoader?.getStatus?.().artDisabled && root.dataset.forcedColors !== 'true';
      const showSealImg = setDecorImg('archivist-seal-img', 'seal-wax-brass', hasMaster && artOk);
      const sealSvg = byId('colophon-archivist-seal')?.querySelector('.archivist-seal-svg');
      if (sealSvg) sealSvg.hidden = showSealImg;
    }
  }

  function commitAudioSlider(kind, slId, prefKey) {
    const sl = byId(slId);
    if (!sl) return;
    const dirty = kind === 'sfx' ? dirtySfxVal : dirtyMusicVal;
    if (dirty === null) return;
    if (kind === 'sfx') dirtySfxVal = null; else dirtyMusicVal = null;
    const val = Number(sl.value) / 100;
    (actions.onPatchPrefs || actions.setPrefs)?.({ [prefKey]: val });
  }

  function openDrawerUi(name, opener = null) {
    clearToast();
    drawerOpenerEl = opener || (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
    const isEd = name === 'editions';
    if (isEd) activeEditionMode = isVeinMode(gs.getState().mode) ? 'vein' : 'classic';
    if (name === 'scrapbook' || name === 'ledgers') activePressroomTab = 'scrapbook';
    else if (name === 'colophon') activePressroomTab = 'colophon';
    else if (name === 'settings' || name === 'pressroom') activePressroomTab = 'settings';
    setHidden('drawer-backdrop', false); setHidden('drawer-editions', !isEd); setHidden('drawer-pressroom', isEd);
    uim?.trackMicroTransition?.(`drawer_open_${name}`, 160); render();
    const first = getFocusableIn(byId(isEd ? 'drawer-editions' : 'drawer-pressroom'))[0];
    tryFocus(first);
  }

  function closeDrawerUi() {
    clearToast();
    commitAudioSlider('sfx', 'qs-sfx-slider', 'sfxVolume');
    commitAudioSlider('music', 'qs-music-slider', 'musicVolume');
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
    if (screen !== lastScreenRendered) clearToast();
    lastScreenRendered = screen;
    const isCover = screen === 'cover';
    setHidden('front-cover', !isCover); setHidden('broadsheet-desk', isCover);
    applyThemeAttrs(state.prefs, {
      reducedMotion: snap.reducedMotion, motionPref: snap.motionPref,
      forcedColors: root.dataset.forcedColors === 'true',
      woodcutInvert: root.dataset.forcedColors === 'true' ? (root.dataset.woodcutInvert === 'true') : (state.prefs.theme === 'night_lamp'),
    });
    syncDecorativeArt(screen, state);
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
    if (seg) { emitUiKeycap('seg_pref'); actions.setPrefs?.({ [seg.dataset.pref]: seg.dataset.val }); return; }
    const filter = ev.target.closest?.('.chip-filter[data-beat]');
    if (filter) { emitUiKeycap('scrapbook_filter'); activeScrapbookBeat = filter.dataset.beat || 'all'; render(); return; }
    const bridge = ev.target.closest?.('.bridge-btn[data-bridge]');
    if (bridge) { emitUiKeycap('field_note_bridge'); activeBridge = bridge.dataset.bridge || 'r1'; renderFieldNote(); return; }
    const target = ev.target.closest?.('[data-act]');
    if (!target || target.disabled) return;
    const act = target.dataset.act, arg = target.dataset.arg;
    if (act !== 'toggleTheme') emitUiKeycap(act);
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
        const clip = getNewlyUnlockedClippingId(gs.getState());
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
      setTab: () => {
        activePressroomTab = arg;
        if (arg === 'scrapbook') au?.enterScrapbookReprise?.();
        else if (actions.enterPauseMuffle) actions.enterPauseMuffle();
        else au?.enterPauseMuffle?.();
        render();
      },
      requestPure: () => {
        const st = gs.getState(), nv = !st.prefs.pureNewsprint;
        if (st.firstMoveArmed && !st.solved) { pendingPureTarget = nv; setText('preview-pure-text', nv ? 'Turning Pure Newsprint ON mid-solve bakes current notes; Pure seal requires Move-0 (both Hint and Check waive honor seals).' : 'Turning Pure Newsprint OFF restores highlights & counts and forfeits Pure seal.'); setHidden('preview-pure-slip', false); }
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

  for (const [kind, slId, valId, prefKey] of [
    ['sfx', 'qs-sfx-slider', 'qs-sfx-val', 'sfxVolume'],
    ['music', 'qs-music-slider', 'qs-music-val', 'musicVolume'],
  ]) {
    const sl = byId(slId);
    on(sl, 'input', () => {
      const val = Number(sl.value) / 100;
      setText(valId, `${Math.round(val * 100)}%`);
      if (kind === 'sfx') dirtySfxVal = val; else dirtyMusicVal = val;
      if (actions.previewAudioVolume) actions.previewAudioVolume(kind, val);
      else if (kind === 'sfx') au?.setSfxVolume?.(val);
      else au?.setMusicVolume?.(val);
    });
    on(sl, 'change', () => commitAudioSlider(kind, slId, prefKey));
    on(sl, 'pointerup', () => commitAudioSlider(kind, slId, prefKey));
    on(sl, 'blur', () => commitAudioSlider(kind, slId, prefKey));
  }

  const boardPos = (ev) => { const r = gridOverlay.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  on(gridOverlay, 'pointerdown', (ev) => {
    if (ev.button > 0) return;
    if (fsm.getSnapshot().deskPhase === DESK_PHASES.VICTORY_RIBBON_SETTLE) { actions.skipVictory?.(); return; }
    const cBtn = ev.target.closest?.('.grid-cell');
    const res = fsm.boardPointerDown({ pointerId: ev.pointerId, ...boardPos(ev), cell: cBtn ? Number(cBtn.dataset.cell) : undefined, pointerType: ev.pointerType || 'touch', metrics: currentMetrics });
    if (res?.ok) { try { gridOverlay.setPointerCapture(ev.pointerId); } catch {} actions.onBoardInteraction?.(res); }
  });
  on(gridOverlay, 'pointermove', (ev) => { const res = fsm.boardPointerMove({ pointerId: ev.pointerId, ...boardPos(ev), metrics: currentMetrics }); if (res?.gliding) actions.onBoardInteraction?.(res); });
  on(gridOverlay, 'pointerup', (ev) => { const res = fsm.boardPointerUp({ pointerId: ev.pointerId, ...boardPos(ev), metrics: currentMetrics }); if (res?.ok || res?.reason === 'peer_blocked') actions.onBoardInteraction?.(res); });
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
    const hintSet = getActiveHintSpotlightSet(state);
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
    if (res?.ok) {
      activeCtrlRect = btn.getBoundingClientRect();
      try { btn.setPointerCapture(ev.pointerId); } catch {}
      if (controlId === 'digit') startHoldChargeLoop();
      render();
    }
  });
  on(deskControls, 'pointermove', (ev) => {
    const insideButton = Boolean(
      activeCtrlRect
      && ev.clientX >= activeCtrlRect.left - 8 && ev.clientX <= activeCtrlRect.right + 8
      && ev.clientY >= activeCtrlRect.top - 8 && ev.clientY <= activeCtrlRect.bottom + 8,
    );
    const res = fsm.controlsPointerMove({ pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, insideButton });
    if (res?.cancelledBySlop) { activeCtrlRect = null; stopHoldChargeLoop(); render(); }
  });
  on(deskControls, 'pointerup', (ev) => {
    activeCtrlRect = null;
    stopHoldChargeLoop();
    const res = fsm.controlsPointerUp({ pointerId: ev.pointerId });
    if ((!res?.ok && res?.reason !== 'peer_blocked') || res.cancelledBySlop) { render(); return; }
    if (res.action === 'control_tap') actions.dispatchControl?.(res.controlId); else actions.onBoardInteraction?.(res);
  });
  on(deskControls, 'pointercancel', (ev) => { activeCtrlRect = null; stopHoldChargeLoop(); fsm.controlsPointerCancel({ pointerId: ev.pointerId }); render(); });
  on(win, 'blur', () => { activeCtrlRect = null; stopHoldChargeLoop(); });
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
      if (!byId('cover-confirm-slip')?.hidden || !byId('keepsake-confirm-slip')?.hidden) { actions.cancelPendingEdition?.(); return; }
      if (snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN && snap.explicitPaused) { actions.resume?.(); return; }
      if (!byId('keepsake-share-slip')?.hidden) { setHidden('keepsake-share-slip', true); tryFocus(byId('keepsake-share-btn')); return; }
      if (onboardingWhisper && state.consultDock?.kind === 'IDLE') { onboardingWhisper = null; render(); focusActiveCell(); return; }
      if (isProofreadPending(state)) { actions.cancelProofread?.(); focusActiveCell(); return; }
      if (isRewindPending(state)) { actions.cancelRewind?.(); focusActiveCell(); return; }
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
    if (cmd.type === 'lock_digit') { fsm.toggleDigitLock(); actions.onBoardInteraction?.({}); return; }
    if (cmd.type === 'pause') { actions.pause?.(); return; }
    if (cmd.type === 'mute') { actions.toggleMute?.(); return; }
    if (cmd.type === 'help') { actions.openDrawer?.('colophon', doc.activeElement); return; }
  });
  on(doc, 'keyup', (ev) => { if (modMap[ev.key]) fsm.setModifier(modMap[ev.key], false); });

  return {
    render, syncLayout, applyThemeAttrs, probeForcedColors, syncZoomTier, getZoomTier: () => currentZoomTier,
    announce, resetAnnouncer: () => liveAnnouncer.reset(),
    getAnnouncerStats: () => liveAnnouncer.getStats(), showToast, clearToast, openDrawerUi, closeDrawerUi,
    syncVictoryCeremony, focusActiveCell,
    setOnboardingWhisper(w) { onboardingWhisper = w ? { ...w } : null; render(); },
    getOnboardingWhisper: () => (onboardingWhisper ? { ...onboardingWhisper } : null),
    setRung2Pulse(active) { rung2PulseActive = Boolean(active); render(); },
    getCellButtons: () => cellButtons,
    getControlButtonsOrder: () => (deskControls ? Array.from(deskControls.querySelectorAll('[data-ctrl]')).map((b) => (b.dataset.ctrl === 'digit' ? `digit:${b.dataset.digit}` : b.dataset.ctrl)) : []),
    dispose() { stopHoldChargeLoop(); liveAnnouncer.dispose(); fcProbeRoot?.remove?.(); fcProbeRoot = null; if (toastTimer) clearTimeout(toastTimer); for (const fn of cleanups) fn(); cleanups.length = 0; },
  };
}
