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

const F = Object.freeze;
const TIER_LABELS = F({ easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' });
const TIER_COMPACT = F({ easy: 'Easy', medium: 'Med', hard: 'Hard', expert: 'Exp' });
const BEAT_KEYS = F({ 1: 'clip-geology', 2: 'clip-landmarks', 3: 'clip-civic', 4: 'clip-legends' });
const MID_PLUS_TIERS = ['medium', 'hard', 'expert'];

const BRIDGE_CAPTIONS = F({
  r1: 'Row 2 shares two Thermal Vein squares (R2C2 & R2C6). A digit confined to both clears Row 2 or the remaining 7 Vein squares.',
  r7: 'Row 8 shares two Thermal Vein squares (R8C4 & R8C8). Candidates locked to this bridge clear Row 8 or the Thermal Vein.',
  c1: 'Column 2 intersects the Alpha Fault at R2C2 & R7C2, forming a vertical Vein-to-Column pointing bridge.',
  c7: 'Column 8 intersects the Alpha Fault at R3C8 & R8C8, mirroring Column 2 across the 180-degree symmetric fault line.',
});

const alphaBridgesMap = {};
for (const b of M_ALPHA_BRIDGES) {
  alphaBridgesMap[b.id] = F({ label: `${b.label} Bridge`, cells: b.cells, lineKind: b.kind, lineIdx: b.unitIndex, caption: BRIDGE_CAPTIONS[b.id] || '' });
}
export const ALPHA_BRIDGES = F(alphaBridgesMap);

export function findUnfinishedDraftSlot(state) {
  const slots = state?.slots;
  if (!Array.isArray(slots)) return null;
  const active = Number.isInteger(state.activeSlotIndex) ? state.activeSlotIndex : -1;
  const order = active >= 0 && active < slots.length ? [active] : [];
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
  return map && typeof map === 'object' ? DAILY_TIERS.filter((t) => Boolean(map[t])) : [];
}

export function resolveNextUnsolvedDailyTier(state, mode = 'classic') {
  const featured = getFeaturedTierForDate(state.todayDateKey);
  const done = new Set(getTodayCompletedTiers(state, mode));
  if (!done.has(featured)) return { tier: featured, allSolvedToday: false };
  for (const tier of DAILY_TIERS) if (!done.has(tier)) return { tier, allSolvedToday: false };
  return { tier: featured, allSolvedToday: true };
}

function hasMediumPlusSolve(state) {
  for (const m of ['classic', 'vein']) {
    const l = state?.ledgers?.[m];
    if (!l) continue;
    if (MID_PLUS_TIERS.some((t) => (l.bestTimesMs?.[t] || 0) > 0)) return true;
    for (const rec of Object.values(l.dailyCompleted || {})) {
      if (Array.isArray(rec) ? rec.some((t) => MID_PLUS_TIERS.includes(t)) : (rec && MID_PLUS_TIERS.some((t) => Boolean(rec[t])))) return true;
    }
  }
  return (Array.isArray(state?.slots) && state.slots.some((s) => s?.solved && MID_PLUS_TIERS.includes(s.tier)))
    || Boolean(state?.solved && MID_PLUS_TIERS.includes(state.tier));
}

export function pickDailyTierForPlayer(state, mode = 'classic') {
  const featured = getFeaturedTierForDate(state.todayDateKey);
  const done = new Set(getTodayCompletedTiers(state, mode));
  if (!hasMediumPlusSolve(state) && (featured === 'hard' || featured === 'expert') && !done.has('medium')) {
    return { tier: 'medium', allSolvedToday: false, steppedToMedium: true };
  }
  if (!done.has(featured)) return { tier: featured, allSolvedToday: false, steppedToMedium: false };
  for (const tier of DAILY_TIERS) if (!done.has(tier)) return { tier, allSolvedToday: false, steppedToMedium: false };
  return { tier: featured, allSolvedToday: true, steppedToMedium: false };
}

function resolveLastPlayedMode(state) {
  if (state?.puzzleInstanceId) return isVeinMode(state.mode) ? 'vein' : 'classic';
  const cS = state?.ledgers?.classic?.totalSolves || 0;
  const vS = state?.ledgers?.vein?.veinSolves || state?.ledgers?.vein?.totalSolves || 0;
  if (vS > 0 && cS === 0) return 'vein';
  const cDate = state?.ledgers?.classic?.lastCompletedDateKey || '';
  const vDate = state?.ledgers?.vein?.lastCompletedDateKey || '';
  return (vS > 0 && vDate && (!cDate || vDate > cDate)) ? 'vein' : 'classic';
}

export function resolveCoverPrimaryAction(state) {
  const draft = findUnfinishedDraftSlot(state);
  if (draft) {
    return { kind: 'continue_slot', slotIndex: draft.index, mode: draft.slot.mode, tier: draft.slot.tier, label: `Continue · ${draft.slot.label} (${draft.slot.filledCount}/81)` };
  }
  const totalSolves = (state.ledgers?.classic?.totalSolves || 0) + (state.ledgers?.vein?.totalSolves || 0);
  const veinSolves = state.ledgers?.vein?.veinSolves || state.ledgers?.vein?.totalSolves || 0;
  if (totalSolves === 0) return { kind: 'daily', mode: 'classic', tier: 'easy', label: "Start Here · Today's Easy Classic" };
  if (veinSolves === 0) return { kind: 'intro', mode: 'vein', tier: 'easy', label: 'Start Alpha Fault Primer (Intro Vein)' };

  const featured = getFeaturedTierForDate(state.todayDateKey);
  const targetTier = !hasMediumPlusSolve(state) && (featured === 'hard' || featured === 'expert') ? 'medium' : featured;
  const classicDone = new Set(getTodayCompletedTiers(state, 'classic'));
  const veinDone = new Set(getTodayCompletedTiers(state, 'vein'));
  if (!classicDone.has(targetTier)) return { kind: 'daily', mode: 'classic', tier: targetTier, label: `Today's ${TIER_LABELS[targetTier]} Classic` };
  if (!veinDone.has(targetTier)) return { kind: 'daily', mode: 'vein', tier: targetTier, label: `Today's ${TIER_LABELS[targetTier]} Thermal Vein` };

  const primaryMode = resolveLastPlayedMode(state);
  const altMode = primaryMode === 'vein' ? 'classic' : 'vein';
  for (const m of [primaryMode, altMode]) {
    const pick = pickDailyTierForPlayer(state, m);
    if (!pick.allSolvedToday) {
      const doneN = m === 'vein' ? veinDone.size : classicDone.size;
      return { kind: 'daily', mode: m, tier: pick.tier, label: `Sweep ${doneN}/4 · ${TIER_LABELS[pick.tier]} ${m === 'vein' ? 'Vein' : 'Classic'}` };
    }
  }
  return { kind: 'free', mode: primaryMode, tier: targetTier, label: `Fresh Free ${TIER_LABELS[targetTier]} ${primaryMode === 'vein' ? 'Thermal Vein' : 'Classic'}` };
}

export function resolveCoverBypassActions(state) {
  const primary = resolveCoverPrimaryAction(state);
  const totalSolves = (state.ledgers?.classic?.totalSolves || 0) + (state.ledgers?.vein?.totalSolves || 0);
  const veinSolves = state.ledgers?.vein?.veinSolves || state.ledgers?.vein?.totalSolves || 0;
  const featured = getFeaturedTierForDate(state.todayDateKey);
  const classicPick = pickDailyTierForPlayer(state, 'classic');
  const veinPick = pickDailyTierForPlayer(state, 'vein');
  const editionsAct = { kind: 'editions', isVein: false, label: 'All Editions' };
  const introAct = { kind: 'intro', mode: 'vein', tier: 'easy', isVein: true, label: 'Alpha Fault Primer' };
  const veinSlot = {
    kind: veinPick.allSolvedToday ? 'free' : 'daily',
    mode: 'vein', tier: veinPick.tier, isVein: true,
    label: `Thermal Vein (${TIER_LABELS[veinPick.tier]})`,
  };
  const classicSlot = classicPick.allSolvedToday
    ? { kind: 'free', mode: 'classic', tier: classicPick.tier, isVein: false, label: `Fresh Free (${TIER_LABELS[classicPick.tier]})` }
    : { kind: 'daily', mode: 'classic', tier: classicPick.tier, isVein: false, label: `Classic (${TIER_LABELS[classicPick.tier]})` };

  if (primary.kind === 'continue_slot') {
    const draftSlot = state.slots?.[primary.slotIndex];
    if (veinSolves === 0) {
      if (draftSlot?.isIntroSeed) {
        const c1 = classicPick.allSolvedToday
          ? { kind: 'free', mode: 'classic', tier: classicPick.tier, isVein: false, label: `Fresh Free ${TIER_LABELS[classicPick.tier]} Classic` }
          : { kind: 'daily', mode: 'classic', tier: classicPick.tier, isVein: false, label: `Today's ${TIER_LABELS[classicPick.tier]} Classic` };
        return { slot1: c1, slot2: editionsAct };
      }
      const f1 = (primary.mode === 'classic' && primary.tier === featured)
        ? editionsAct
        : { kind: 'daily', mode: 'classic', tier: featured, isVein: false, label: `Today's Featured: ${TIER_LABELS[featured]}` };
      return { slot1: f1, slot2: introAct };
    }
    return isVeinMode(primary.mode)
      ? { slot1: classicSlot, slot2: editionsAct }
      : { slot1: editionsAct, slot2: veinSlot };
  }

  if (totalSolves === 0) {
    const slot1 = featured === 'easy'
      ? { kind: 'daily', mode: 'classic', tier: 'medium', isVein: false, label: 'Medium Classic' }
      : { kind: 'daily', mode: 'classic', tier: featured, isVein: false, label: `Today's Featured: ${TIER_LABELS[featured]}` };
    return { slot1, slot2: introAct };
  }

  if (veinSolves === 0) {
    const slot1 = classicPick.allSolvedToday
      ? { kind: 'free', mode: 'classic', tier: classicPick.tier, isVein: false, label: `Fresh Free ${TIER_LABELS[classicPick.tier]} Classic` }
      : { kind: 'daily', mode: 'classic', tier: classicPick.tier, isVein: false, label: `Today's ${TIER_LABELS[classicPick.tier]} Classic` };
    return { slot1, slot2: editionsAct };
  }

  return isVeinMode(primary.mode)
    ? { slot1: classicSlot, slot2: editionsAct }
    : { slot1: editionsAct, slot2: veinSlot };
}

export function isTouchOrNoSingleKey(state, metrics = null, winObj = (typeof window !== 'undefined' ? window : null)) {
  if (state?.prefs?.singleKeyShortcuts === false) return true;
  const bp = metrics?.breakpoint;
  if (bp === BREAKPOINTS.MOBILE_PORTRAIT || bp === BREAKPOINTS.MOBILE_LANDSCAPE) return true;
  if (winObj?.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches) return true;
  return false;
}

export function resolveKeepsakeNextAction(state) {
  const currentMode = isVeinMode(state?.mode) ? 'vein' : 'classic';
  const featured = getFeaturedTierForDate(state?.todayDateKey);
  const dailyAct = (mode, pick) => {
    const isVein = mode === 'vein';
    const doneN = getTodayCompletedTiers(state, mode).length;
    const isSweep = doneN > 0 && pick.tier !== featured && !pick.steppedToMedium;
    return {
      kind: 'daily', mode, tier: pick.tier, isVein,
      label: `${isSweep ? `Sweep ${doneN}/4 ·` : "Today's"} ${TIER_LABELS[pick.tier]} ${isVein ? 'Vein' : 'Classic'}`,
    };
  };
  if (state?.dateKey && state?.todayDateKey && state.dateKey < state.todayDateKey) {
    const samePick = pickDailyTierForPlayer(state, currentMode);
    if (!samePick.allSolvedToday) return dailyAct(currentMode, samePick);
  }
  const nextMode = currentMode === 'vein' ? 'classic' : 'vein';
  const nextIsVein = nextMode === 'vein';
  const veinSolves = state?.ledgers?.vein?.veinSolves || state?.ledgers?.vein?.totalSolves || 0;
  if (nextIsVein && veinSolves === 0) return { kind: 'intro', mode: 'vein', tier: 'easy', isVein: true, label: 'Try Alpha Primer' };
  const nextPick = pickDailyTierForPlayer(state, nextMode);
  if (!nextPick.allSolvedToday) return dailyAct(nextMode, nextPick);
  const samePick = pickDailyTierForPlayer(state, currentMode);
  if (!samePick.allSolvedToday) return dailyAct(currentMode, samePick);
  return { kind: 'free', mode: nextMode, tier: nextPick.tier, isVein: nextIsVein, label: nextIsVein ? 'Fresh Free Vein' : 'Fresh Free Classic' };
}

export const CONTROLS_ORDER = F({
  desktop_landscape: F(['digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'undo', 'redo', 'erase', 'pencil', 'hint', 'proofread']),
  mobile_portrait: F(['undo', 'redo', 'pencil', 'hint', 'proofread', 'digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'erase']),
  tablet_portrait: F(['digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9', 'erase', 'undo', 'redo', 'pencil', 'hint', 'proofread']),
});

const ACTION_BUTTON_DEFS = F([
  ['undo', 'ic-undo', 'Undo', '', 'Z', 'Undo', ''],
  ['redo', 'ic-redo', 'Redo', '', 'Y', 'Redo', ''],
  ['erase', 'ic-erase', 'Erase', '', '⌫', 'Erase', 'keycap-erase'],
  ['pencil', 'ic-pencil', 'Notes', '', 'N', 'Pencil notes', ''],
  ['hint', 'ic-hint', 'Hint', '', 'H', 'Smart Hint', ''],
  ['proofread', 'ic-proofread', 'Proofread', 'Check', 'C', 'Editorial Proofread', ''],
]);

export function getControlsOrderForBreakpoint(bp) {
  return bp === BREAKPOINTS.MOBILE_PORTRAIT ? CONTROLS_ORDER.mobile_portrait
    : (bp === BREAKPOINTS.TABLET_PORTRAIT ? CONTROLS_ORDER.tablet_portrait : CONTROLS_ORDER.desktop_landscape);
}

export function formatTimerClock(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(sec / 3600), mins = Math.floor((sec % 3600) / 60), s = sec % 60;
  const s2 = s < 10 ? `0${s}` : `${s}`;
  return hrs > 0 ? `${hrs}:${mins < 10 ? `0${mins}` : mins}:${s2}` : `${mins}:${s2}`;
}

const isPracticeReplayState = (st) => Boolean(st?.practiceReplay || st?.lastCompletion?.practiceReplay);
const getNewlyUnlockedClippingId = (st) => (st?.lastCompletion?.newlyUnlockedClipping ?? st?.newlyUnlockedClippingId ?? null);

export function getCraftSealLabel(st) {
  if (isPracticeReplayState(st)) return 'Practice Replay';
  if (st?.restarted) return 'Restarted Edition';
  if (st?.pureNewsprintEligible) return 'Pure Newsprint';
  return st?.cleanInkEligible ? 'Clean Ink' : 'Assisted';
}

export function getSealSummaryLabel(st) {
  if (isPracticeReplayState(st)) return 'Practice Replay';
  const rel = Boolean(st?.relaxedTouched);
  if (st?.restarted) return rel ? 'Restarted · Relaxed' : 'Restarted Edition';
  if (st?.pureNewsprintEligible) return rel ? 'Pure Newsprint · Relaxed' : 'Pure Newsprint';
  if (st?.cleanInkEligible) return rel ? 'Clean Ink · Relaxed' : 'Clean Ink';
  return rel ? 'Relaxed · Assisted' : 'Assisted';
}

function getNarrowSealLabel(st) {
  if (isPracticeReplayState(st)) return 'Replay';
  if (st?.restarted) return 'Restarted';
  if (st?.pureNewsprintEligible) return 'Pure Print';
  return st?.cleanInkEligible ? 'Clean Ink' : 'Assisted';
}

export function encodePressProofGrid(boxEvents = null, mode = 'classic') {
  const vein = isVeinMode(mode);
  const evs = Array.isArray(boxEvents) || ArrayBuffer.isView(boxEvents) ? boxEvents : null;
  const rows = [];
  for (let r = 0; r < 3; r++) {
    const cells = [];
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c, ev = evs ? (Number(evs[idx]) | 0) : 0;
      cells.push(ev >= 2 ? '◪' : (ev === 1 ? '◩' : (vein ? (idx === 4 ? '◈' : '◆') : '■')));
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
  const set = new Set(unlockedIds || []), seals = [];
  for (const b of CLIPPING_BEATS) {
    let all = true;
    for (let id = b.rangeStart; id <= b.rangeEnd; id++) if (!set.has(id)) { all = false; break; }
    if (all) seals.push({ id: b.id, sealName: b.sealName, shortTitle: b.shortTitle });
  }
  return seals;
}

export function buildOfflineShareCard(st) {
  const vein = isVeinMode(st.mode);
  const dateLabel = st.isIntroSeed ? 'Alpha Fault Primer' : (st.dateKey ? formatDateShort(st.dateKey) : 'Free Issue');
  const timeLabel = st.relaxedTouched ? 'Relaxed' : formatTimerClock(st.elapsedMs);
  const assist = [];
  if ((st.nudgesUsed | 0) > 0) assist.push(`Nudges: ${st.nudgesUsed | 0}`);
  if ((st.hintsUsed | 0) > 0) assist.push(`Hints: ${st.hintsUsed | 0}`);
  if ((st.proofreadCount | 0) > 0) assist.push(`Proofread: ${st.proofreadCount | 0}`);
  return [
    `The Central Avenue Press · ${dateLabel}`,
    `${vein ? 'Thermal Vein' : 'Classic'} (${TIER_LABELS[st.tier] || st.tier}) · ${timeLabel} · ${getCraftSealLabel(st)}${assist.length ? ` · ${assist.join(' · ')}` : ''}`,
    ...encodePressProofGrid(st.lastCompletion?.boxEvents || st.boxEvents || null, st.mode),
    vein ? 'Key: ◆ Vein Clean · ◈ Hub · ◩ Rubbed · ◪ Assisted' : 'Key: ■ Clean · ◩ Rubbed · ◪ Assisted',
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
  return h3 ? { r: parseInt(h3[1][0] + h3[1][0], 16), g: parseInt(h3[1][1] + h3[1][1], 16), b: parseInt(h3[1][2] + h3[1][2], 16) } : null;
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
  if (!sys?.canvas || !sys.canvasText) return null;
  const bd = sys.buttonBorder || sys.canvasText, hl = sys.highlight || sys.canvasText;
  const gr = sys.grayText || bd, pl = sys.linkText || sys.canvasText, cv = sys.canvas;
  return {
    cell_bg: cv, cell_hint_spot: cv, cell_vein: cv, cell_peer: cv, cell_vein_peer: cv,
    cell_match: cv, cell_vein_match: cv, cell_hint_dim: cv, sheet_bg: cv, rm_refusal_fill: cv,
    given_digit: sys.canvasText, player_digit: pl, notes_3x3: sys.canvasText,
    focus_ring: hl, conflict_first: hl, proofread_check: hl, m_alpha_vein_focus: hl,
    smart_hint_proof: hl, house_sweep_ink: hl, rm_refusal_bar: hl,
    m_alpha_vein: bd, grid_box_rule: bd, grid_hairline: gr, crumb_fill: gr,
  };
}

export function resolveActionBarZoomTier(rootFontPx = 16) {
  const px = Number(rootFontPx) || 16;
  return px >= 22 ? 'text_only' : (px >= 19 ? 'compact_icon' : 'standard');
}

export function resolveDeskKeyCommand(ev, ctx = {}) {
  if (!ev || ev.isComposing || ev.keyCode === 229) return null;
  const key = String(ev.key || ''), code = String(ev.code || ''), lower = key.toLowerCase();
  const ctrl = Boolean(ev.ctrlKey), meta = Boolean(ev.metaKey), alt = Boolean(ev.altKey), shift = Boolean(ev.shiftKey);
  const repeat = Boolean(ev.repeat), hasMod = ctrl || meta || alt;
  const preset = ctx.keyboardPreset || 'standard', singleKey = ctx.singleKeyShortcuts !== false, screen = ctx.screen || 'desk';

  if (key === 'Escape' && !hasMod) return { type: 'escape' };
  if (ctx.isEditable || ctx.activeDrawer) return null;
  if (ctx.paused) return (!hasMod && !repeat && singleKey && !shift && lower === 'p') ? { type: 'resume' } : null;
  if (screen === 'solved') return (ctx.canSkipVictory && !hasMod && !repeat && (key === 'Enter' || key === ' ')) ? { type: 'skip_victory' } : null;
  if (screen !== 'desk') return null;

  if (hasMod) {
    if ((ctrl || meta) && !alt) {
      if (lower === 'z' || code === 'KeyZ') return { type: shift ? 'redo' : 'undo' };
      if ((lower === 'y' || code === 'KeyY') && !shift) return { type: 'redo' };
      if (ctrl && !meta && !shift && key === 'Home') return { type: 'nav', home: true, toBoard: true };
      if (ctrl && !meta && !shift && key === 'End') return { type: 'nav', end: true, toBoard: true };
    }
    return null;
  }
  if (shift && code.startsWith('Numpad')) return null;
  if (ctx.onGridCell && (key === 'Enter' || key === ' ')) return repeat ? null : { type: 'grid_activate', key };

  const nCode = /^Numpad([1-9])$/.exec(code);
  if (nCode) return { type: 'digit', digit: Number(nCode[1]), viaShift: false };

  const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
  if (arrow) return { type: 'nav', dr: arrow[0], dc: arrow[1] };
  if (key === 'Home') return { type: 'nav', home: true, toBoard: false };
  if (key === 'End') return { type: 'nav', end: true, toBoard: false };

  const dCode = /^Digit([1-9])$/.exec(code);
  if (dCode) return { type: 'digit', digit: Number(dCode[1]), viaShift: shift };
  if (!code && /^[1-9]$/.test(key)) return { type: 'digit', digit: Number(key), viaShift: shift };

  if (key === 'Backspace' || key === 'Delete' || code === 'Numpad0' || code === 'NumpadDecimal' || (!shift && (code === 'Digit0' || (!code && key === '0')))) {
    return { type: 'erase' };
  }
  if (preset === 'arrows_numpad') {
    if (code === 'NumpadAdd' || code === 'NumpadMultiply') return repeat ? null : { type: 'pencil' };
    if (code === 'NumpadSubtract') return { type: 'undo' };
    if (code === 'NumpadDivide') return repeat ? null : { type: 'hint' };
  }
  if (!singleKey) return null;
  if (key === '?') return repeat ? null : { type: 'help' };
  if (shift) return null;

  if (preset === 'wasd') {
    const wNav = { w: [-1, 0], s: [1, 0], a: [0, -1], d: [0, 1] }[lower];
    if (wNav) return { type: 'nav', dr: wNav[0], dc: wNav[1] };
    const wAct = { q: 'pencil', e: 'erase', r: 'undo', t: 'redo', f: 'hint', g: 'proofread', x: 'lock_digit', p: 'pause', m: 'mute' }[lower];
    if (!wAct) return null;
    return (repeat && wAct !== 'erase' && wAct !== 'undo' && wAct !== 'redo') ? null : { type: wAct };
  }
  const sAct = { n: 'pencil', z: 'undo', u: 'undo', y: 'redo', h: 'hint', c: 'proofread', l: 'lock_digit', p: 'pause', m: 'mute' }[lower];
  if (!sAct) return null;
  return (repeat && sAct !== 'undo' && sAct !== 'redo') ? null : { type: sAct };
}

export function formatCellAriaLabel(cellIdx, state, visibleNotesMask = 0, hintSpotlightSet = null) {
  const parts = [`Row ${CELL_ROW[cellIdx] + 1} Col ${CELL_COL[cellIdx] + 1}`];
  if (isVeinMode(state.mode) && IS_VEIN_CELL[cellIdx]) parts.push(cellIdx === M_ALPHA_CENTER_CELL ? 'Thermal Vein Hub' : 'Thermal Vein');
  const val = state.grid?.[cellIdx] | 0;
  if (val > 0) parts.push((state.givens?.[cellIdx] | 0) ? `Given ${val}` : String(val));
  else if (visibleNotesMask) {
    const ns = [];
    for (let d = 1; d <= 9; d++) if (visibleNotesMask & (1 << (d - 1))) ns.push(d);
    parts.push(`Notes ${ns.join(' ')}`);
  } else parts.push('Empty');
  if (state.conflicts?.[cellIdx] && state.prefs?.conflictFirst !== false) {
    const pair = state.conflictPairs?.find((p) => p.a === cellIdx || p.b === cellIdx);
    const other = pair ? (pair.a === cellIdx ? pair.b : pair.a) : -1;
    parts.push(other >= 0 ? `Conflict with R${CELL_ROW[other] + 1} C${CELL_COL[other] + 1}` : 'Conflict');
  }
  if (state.proofreadErrors?.[cellIdx]) parts.push('Proofread error');
  if (hintSpotlightSet?.has(cellIdx)) parts.push('Hint spotlight');
  return parts.join(', ');
}

export function createLiveAnnouncer({
  getTarget, throttleMs = LIVE_REGION_THROTTLE_MS, nowFn = () => Date.now(),
  setTimeoutFn = (fn, ms) => setTimeout(fn, ms), clearTimeoutFn = (id) => clearTimeout(id),
} = {}) {
  const mk = () => ({ lastEmitMs: -Infinity, pending: null, timer: null, emitCount: 0, throttledCount: 0, lastText: '' });
  const ch = { polite: mk(), assertive: mk() };

  function emitNow(key, text) {
    const st = ch[key], el = getTarget?.(key);
    if (el) { el.textContent = ''; el.textContent = text; }
    st.lastEmitMs = nowFn(); st.lastText = text; st.emitCount += 1;
  }

  function announce(politeness, text) {
    const key = politeness === 'assertive' ? 'assertive' : 'polite', msg = String(text ?? '').trim();
    if (!msg) return { emitted: false, throttled: false, channel: key };
    const st = ch[key], elapsed = nowFn() - st.lastEmitMs;
    if (elapsed >= throttleMs) {
      if (st.timer) { clearTimeoutFn(st.timer); st.timer = null; }
      st.pending = null; emitNow(key, msg);
      return { emitted: true, throttled: false, channel: key, text: msg };
    }
    st.pending = msg; st.throttledCount += 1;
    const waitMs = Math.max(1, throttleMs - elapsed);
    if (!st.timer) {
      st.timer = setTimeoutFn(() => {
        st.timer = null; const q = st.pending; st.pending = null;
        if (q) emitNow(key, q);
      }, waitMs);
      st.timer?.unref?.();
    }
    return { emitted: false, throttled: true, channel: key, text: msg, waitMs };
  }

  function reset() {
    for (const k of ['polite', 'assertive']) {
      if (ch[k].timer) { clearTimeoutFn(ch[k].timer); ch[k].timer = null; }
      ch[k].lastEmitMs = -Infinity; ch[k].pending = null;
    }
  }

  const snapCh = (c) => ({ emitCount: c.emitCount, throttledCount: c.throttledCount, lastText: c.lastText, hasPending: c.pending !== null });
  return { announce, reset, getStats: () => ({ polite: snapCh(ch.polite), assertive: snapCh(ch.assertive) }), dispose: reset };
}

const getFocusableIn = (el) => (el
  ? Array.from(el.querySelectorAll('button:not([disabled]):not([hidden]):not([tabindex="-1"]),input:not([disabled]):not([hidden]),textarea:not([hidden]),[tabindex="0"]'))
    .filter((n) => !n.closest('[hidden]') && !n.closest('[inert]'))
  : []);

export function createBroadsheetUi(deps = {}) {
  const doc = deps.document || (typeof document !== 'undefined' ? document : null);
  const win = deps.window || (typeof window !== 'undefined' ? window : null);
  const { gameState: gs, motionFsm: fsm, uiMotion: uim, audio: au, canvas: cv, artLoader, actions = {} } = deps;

  if (!doc) {
    const noop = () => {};
    return {
      render: noop, syncLayout: noop, applyThemeAttrs: noop, probeForcedColors: () => null,
      syncZoomTier: () => 'standard', getZoomTier: () => 'standard', announce: noop, resetAnnouncer: noop,
      getAnnouncerStats: () => null, showToast: noop, clearToast: noop, openDrawerUi: noop, closeDrawerUi: noop,
      syncVictoryCeremony: noop, focusActiveCell: noop, setOnboardingWhisper: noop, getOnboardingWhisper: () => null,
      expandOnboardingWhisper: noop, setRung2Pulse: noop, getCellButtons: () => [], getControlButtonsOrder: () => [], dispose: noop,
    };
  }

  const root = doc.documentElement, themeMeta = doc.querySelector('meta[name="theme-color"]');
  const idCache = new Map();
  const byId = (id) => {
    let el = idCache.get(id);
    if (!el) { el = doc.getElementById(id); if (el) idCache.set(id, el); }
    return el;
  };
  const setText = (id, text) => { const n = byId(id); if (n) n.textContent = text; };
  const setHidden = (id, hidden) => { const n = byId(id); if (n) n.hidden = Boolean(hidden); };
  const setPressed = (n, on) => { if (n) n.setAttribute('aria-pressed', on ? 'true' : 'false'); };
  const setSwitch = (n, on) => {
    if (!n) return;
    n.setAttribute('aria-checked', on ? 'true' : 'false');
    const st = n.querySelector('.sw-state');
    if (st) st.textContent = on ? 'ON' : 'OFF';
    else if (n.classList.contains('press-switch')) n.textContent = on ? 'ON' : 'OFF';
  };
  const makeEl = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  let currentMetrics = null, currentOrderKey = '', activeEditionMode = 'classic';
  let activePressroomTab = 'settings', activeScrapbookBeat = 'all', selectedClippingId = null;
  let activeBridge = 'r1', drawerOpenerEl = null, pauseOpenerEl = null, wasExplicitPaused = false, coverWireDismissed = false, pendingPureTarget = null;
  let toastTimer = null, holdRafId = null, activeCtrlRect = null, onboardingWhisper = null, whisperExpanded = false, rung2PulseActive = false;
  let lastScreenRendered = 'cover', rovingCell = 0, lastWireAnnounced = '', currentZoomTier = 'standard', fcProbeRoot = null;
  let lastRequestedPropKey = null, lastUiKeycapMs = -Infinity, dirtySfxVal = null, dirtyMusicVal = null;

  const emitUiKeycap = (source = 'ui') => {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - lastUiKeycapMs < 45) return;
    lastUiKeycapMs = nowMs;
    if (actions.playUiKeycap) actions.playUiKeycap(source);
    else au?.playCue?.('sfx_ui_keycap', { source });
  };

  function shouldShowKeepsakeCert(m) {
    if (!m) return false;
    const bp = m.breakpoint;
    if (bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL) return root.dataset.compactDesktop !== 'true';
    const spare = m.spareH || 0;
    return (bp === BREAKPOINTS.MOBILE_PORTRAIT && spare >= 180) || (bp === BREAKPOINTS.TABLET_PORTRAIT && spare >= 160);
  }

  // W6-S6-01/02: Art-loader owns all decorative <img> decode/reveal/fallback transitions; UI requests active prop IDs only.
  function syncDecorativeArt(screen, state, snap) {
    const artDisabled = Boolean(artLoader?.getStatus?.().artDisabled);
    const artOk = !artDisabled && root.dataset.forcedColors !== 'true';
    root.dataset.art = artDisabled ? '0' : '1';
    const isCover = screen === 'cover';
    const vw = currentMetrics?.viewportWidth || win?.innerWidth || 0;
    const vh = currentMetrics?.viewportHeight || win?.innerHeight || 0;
    const showCoverClasp = artOk && isCover && vw >= 768 && vh >= 680;
    const isSpaciousTablet = currentMetrics?.breakpoint === BREAKPOINTS.TABLET_PORTRAIT && (currentMetrics?.usableH || 0) >= 860;
    const showDeskClasp = artOk && !isCover && (Boolean(currentMetrics?.showLeftGhostCol) || isSpaciousTablet);
    const showProps = artOk && !isCover && Boolean(currentMetrics?.showPassivePencil) && root.dataset.compactDesktop !== 'true';
    const pencilImg = byId('prop-cedar-pencil-img');
    const pencilReady = Boolean(showProps && pencilImg && !pencilImg.hidden);
    setHidden('desk-cedar-pencil-svg', pencilReady || !currentMetrics?.showPassivePencil || root.dataset.compactDesktop === 'true');

    const visiblePropIds = [];
    if (artOk) {
      if (showCoverClasp) visiblePropIds.push('cover-clasp-img');
      if (showDeskClasp) visiblePropIds.push('desk-clasp-img');
      if (showProps) visiblePropIds.push('prop-cedar-pencil-img', 'prop-bevel-eraser-img', 'prop-brass-loupe-img');
      const isSolvedNow = screen === 'solved' || Boolean(state?.solved);
      if (isSolvedNow && shouldShowKeepsakeCert(currentMetrics)) visiblePropIds.push('keepsake-seal-img');
      if (!isCover && Boolean(snap?.drawerAutoPaused && !snap?.explicitPaused)) visiblePropIds.push('pause-seal-img');
      if (activePressroomTab === 'colophon' && !byId('drawer-pressroom')?.hidden && (state?.activeClipCount || 0) >= PRESS_CLIPPINGS.length) {
        visiblePropIds.push('archivist-seal-img');
      }
    }
    const propKey = visiblePropIds.join(',');
    if (propKey !== lastRequestedPropKey) {
      lastRequestedPropKey = propKey;
      artLoader?.loadDeskProps?.(doc, visiblePropIds);
    }
  }

  function stopHoldChargeLoop() {
    if (holdRafId !== null && typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(holdRafId);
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
  const cellButtons = new Array(CELL_COUNT), gridOverlay = byId('grid-overlay');
  if (gridOverlay) {
    const frag = doc.createDocumentFragment();
    for (let r = 0; r < BOARD_SIZE; r++) {
      const rowEl = makeEl('div', 'grid-row');
      rowEl.setAttribute('role', 'row'); rowEl.setAttribute('aria-rowindex', String(r + 1));
      for (let c = 0; c < BOARD_SIZE; c++) {
        const i = r * BOARD_SIZE + c, btn = makeEl('button', 'grid-cell');
        btn.type = 'button'; btn.setAttribute('role', 'gridcell'); btn.dataset.cell = String(i);
        btn.setAttribute('aria-colindex', String(c + 1)); btn.tabIndex = i === 0 ? 0 : -1;
        cellButtons[i] = btn; rowEl.appendChild(btn);
      }
      frag.appendChild(rowEl);
    }
    gridOverlay.textContent = ''; gridOverlay.appendChild(frag);
  }

  // 2. Mount single-instance 15 M-09 controls once
  const ctrlButtons = new Map(), deskControls = byId('desk-controls');
  if (deskControls) {
    const parts = [];
    for (let d = 1; d <= 9; d++) {
      parts.push(`<button type="button" class="keycap keycap-digit" data-ctrl="digit" data-digit="${d}" aria-label="Digit ${d}"><span class="digit-num tabular">${d}</span><span class="digit-rem tabular">9</span><span class="digit-lock-pin" aria-hidden="true"></span><span class="digit-charge" aria-hidden="true"></span></button>`);
    }
    for (const [id, icon, label, compact, kbd, aria, extra] of ACTION_BUTTON_DEFS) {
      const lbl = compact ? `<span class="act-label act-label-full">${label}</span><span class="act-label act-label-compact" aria-hidden="true">${compact}</span>` : `<span class="act-label">${label}</span>`;
      parts.push(`<button type="button" class="keycap keycap-action ${extra}" data-ctrl="${id}" aria-label="${aria}"${id === 'pencil' ? ' aria-pressed="false"' : ''}><svg class="icon" aria-hidden="true"><use href="#${icon}"/></svg>${lbl}<span class="kbd-hint" aria-hidden="true">${kbd}</span></button>`);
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
    ribbonStamp: byId('solved-ribbon-stamp'), solvedRibbon: byId('solved-ribbon'), activeHeader: byId('active-header-bar'),
    deskControls: byId('desk-controls'), keepsakeTray: byId('keepsake-tray'), beat2Card: byId('keepsake-clipping-btn'),
    beat3Row: byId('keepsake-beat3-row'), lampIcons: Array.from(doc.querySelectorAll('.lamp-icon')),
  });

  const liveAnnouncer = createLiveAnnouncer({ getTarget: (k) => byId(k === 'assertive' ? 'sr-assertive' : 'sr-polite') });
  const announce = (politeness, text) => liveAnnouncer.announce(politeness, text);

  function setInert(el, on) {
    if (!el) return;
    el.inert = Boolean(on);
    if (on) { el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); }
    else { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); }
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
    const skip = doc.querySelector('.skip-link'), cover = byId('front-cover'), desk = byId('broadsheet-desk');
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
    setHidden('ui-toast', true);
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
      fcProbeRoot = makeEl('div'); fcProbeRoot.id = 'hsg-fc-probe'; fcProbeRoot.setAttribute('aria-hidden', 'true');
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
    return { canvas: csC.backgroundColor, canvasText: csC.color, highlight: csH.backgroundColor, highlightText: csH.color, buttonBorder: csB.borderTopColor, grayText: csB.color, linkText: csL.color };
  }

  function syncZoomTier() {
    const rootPx = win?.getComputedStyle ? (parseFloat(win.getComputedStyle(root).fontSize) || 16) : 16;
    currentZoomTier = resolveActionBarZoomTier(rootPx);
    root.dataset.zoomTier = currentZoomTier;
    return currentZoomTier;
  }

  function applyThemeAttrs(prefs, { reducedMotion = false, motionPref = 'system', tugLamp = false, forcedColors = false, woodcutInvert } = {}) {
    const theme = prefs?.theme === 'night_lamp' ? 'night_lamp' : 'daylight', pal = PALETTES[theme];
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

  function syncControlsOrder(bp) {
    if (!deskControls) return;
    const key = bp === BREAKPOINTS.MOBILE_PORTRAIT ? 'p' : (bp === BREAKPOINTS.TABLET_PORTRAIT ? 't' : 'd');
    if (key === currentOrderKey) return;
    currentOrderKey = key;
    const focused = doc.activeElement, inside = Boolean(focused && deskControls.contains(focused));
    for (const id of getControlsOrderForBreakpoint(bp)) {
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

  function isCompactLandscapeStrip(m, prefs) {
    if (!m || m.breakpoint !== BREAKPOINTS.MOBILE_LANDSCAPE) return false;
    const zoomScale = win?.visualViewport?.scale || 1;
    const rootPx = win?.getComputedStyle ? (parseFloat(win.getComputedStyle(root).fontSize) || 16) : 16;
    return m.rightPaneWidthPx < 285 || zoomScale >= 1.25 || rootPx >= 20 || Boolean(prefs?.largePrint);
  }

  function syncLayout(m) {
    if (!m) return;
    currentMetrics = m;
    const bp = m.breakpoint, isWide = bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL;
    Object.assign(root.dataset, {
      bp, wide: String(isWide), tabletop: String(Boolean(m.showTabletop)), hintDock: m.hintDockMode || 'right_rail',
      passivePencil: String(Boolean(m.showPassivePencil)), narrowHeader: String(Boolean(m.emergencyNarrowHeader)),
      emergencyCompact: String(Boolean(m.emergencyCompact)), compactDesktop: String(isWide && m.usableH < 620),
      midDesktop: String(isWide && m.usableH >= 620 && m.usableH < 760), compactVeranda: String(bp === BREAKPOINTS.TABLET_PORTRAIT && m.usableH <= 620),
      compactLandCover: String(bp === BREAKPOINTS.MOBILE_LANDSCAPE && m.viewportWidth < 720),
      compactLandStrip: String(isCompactLandscapeStrip(m, gs?.getState?.().prefs)),
      shortCover: String(bp !== BREAKPOINTS.MOBILE_LANDSCAPE && (m.viewportHeight <= 600 || m.viewportWidth <= 355)),
      scrollFallback: String(bp === BREAKPOINTS.MOBILE_PORTRAIT && m.usableH < 500),
    });
    for (const [k, v] of [['--board-px', `${m.boardPx}px`], ['--canvas-top-offset', `${-m.topBleedPx}px`], ['--right-pane-w', `${m.rightPaneWidthPx || 242}px`], ['--header-h', `${m.headerHeightPx}px`], ['--spare-h', `${Math.max(0, m.spareH || 0)}px`]]) {
      root.style.setProperty(k, v);
    }
    const well = byId('board-well');
    if (well) { well.style.width = `${m.boardPx}px`; well.style.height = `${m.boardPx}px`; }
    for (let i = 0; i < CELL_COUNT; i++) {
      const btn = cellButtons[i], vr = m.voronoiRect[i];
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
  const isProofreadPending = (st) => st.pendingConfirmation?.kind === 'proofread_pure_newsprint';
  const isHintPending = (st) => st.pendingConfirmation?.kind === 'hint_pure_newsprint';
  const isRewindPending = (st) => st.pendingConfirmation?.kind === 'rewind_clean';
  const isOverwritePending = (st) => st.pendingConfirmation?.kind === 'overwrite_slot';
  const isCompactConsultDock = () => {
    if (!currentMetrics) return false;
    const bp = currentMetrics.breakpoint, vh = currentMetrics.viewportHeight || 0;
    return (bp === BREAKPOINTS.TABLET_PORTRAIT && currentMetrics.usableH <= 620)
      || (bp === BREAKPOINTS.MOBILE_PORTRAIT && (currentMetrics.hintDockMode === 'two_state' || (vh >= 740 && vh <= 799)));
  };
  const syncConsultOverflowCue = () => {
    const p = byId('consult-dock')?.querySelector('.consult-prose-scroll');
    if (!p) return;
    p.dataset.overflow = String(p.scrollHeight > p.clientHeight + 2 && p.scrollTop + p.clientHeight < p.scrollHeight - 2);
  };
  const scrollElIntoView = (el, block = 'nearest') => {
    if (!el?.scrollIntoView) return;
    const rm = Boolean(fsm?.getSnapshot?.().reducedMotion || root.dataset.motion === 'reduced');
    try { el.scrollIntoView({ block, behavior: rm ? 'auto' : 'smooth' }); }
    catch { try { el.scrollIntoView(); } catch {} }
  };
  const syncOverwriteSlip = (prefix, pending) => {
    setHidden(`${prefix}-confirm-slip`, !pending);
    if (!pending) return;
    setText(`${prefix}-confirm-text`, pending.message);
    setText(`${prefix}-confirm-keep`, pending.keepLabel || 'Keep Draft');
    setText(`${prefix}-confirm-go`, pending.confirmLabel || 'Replace Draft');
  };

  function renderCover(state) {
    const totalSolves = totalSolvesOf(state), primary = resolveCoverPrimaryAction(state);
    const bypass = resolveCoverBypassActions(state), almanac = getAlmanacIssueMeta(state.todayDateKey);
    const vw = currentMetrics?.viewportWidth || win?.innerWidth || 1280;
    const isLandCover = currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
    const narrow = Boolean(currentMetrics?.emergencyNarrowHeader) || vw < 356 || isLandCover;
    setText('cover-vol-line', narrow ? `Est. 1924 · ${almanac.issueLabel} · ${almanac.shortDate}` : almanac.earLine);
    setText('cover-spring-ear', (vw < 430 || isLandCover) ? '143°F · 47 VENTS' : '143°F · 47 VENTS · TWO CENTS');
    setText('cover-cta-label', primary.label);
    setText('cover-bypass-featured', bypass.slot1.label);
    setText('cover-bypass-vein-label', bypass.slot2.label);
    const veinBtnIcon = byId('cover-bypass-vein')?.querySelector('svg');
    if (veinBtnIcon) {
      veinBtnIcon.querySelector('use')?.setAttribute('href', bypass.slot2.isVein ? '#ic-vein-9dot' : '#ic-paperclip');
      veinBtnIcon.classList.toggle('icon-vein', Boolean(bypass.slot2.isVein));
    }
    setText('cover-hook', state.prefs.theme === 'night_lamp'
      ? "Bathhouse Row's lamplit study — banker's lamp lit, pure forward logic, #2 pencil ready."
      : "Bathhouse Row's heritage broadsheet — pure forward logic, ink dry, #2 pencil ready.");
    setPressed(byId('chip-relaxed'), Boolean(state.prefs.relaxedDefault));
    setPressed(byId('chip-pure'), Boolean(state.prefs.pureNewsprint));
    setPressed(byId('chip-night'), state.prefs.theme === 'night_lamp');
    const showPure = totalSolves >= 1 || Boolean(state.prefs.pureNewsprint);
    setHidden('chip-pure', !showPure); setHidden('cover-pure-caption', !(showPure && state.prefs.pureNewsprint));
    setText('cover-clippings-label', `Press Clippings ${state.activeClipCount}/28`);
    syncOverwriteSlip('cover', isOverwritePending(state) && byId('drawer-editions')?.hidden !== false ? state.pendingConfirmation : null);
    const wireMsg = state.saveStatus?.bannerMessage || null, showWire = Boolean(wireMsg && !coverWireDismissed);
    setHidden('cover-wire-banner', !showWire); setHidden('cover-engraving-slot', showWire);
    if (showWire) {
      setText('cover-wire-text', wireMsg);
      if (wireMsg !== lastWireAnnounced) { lastWireAnnounced = wireMsg; announce('assertive', wireMsg); }
    }
  }

  function renderHeaders(state, snap, screen) {
    const isVein = isVeinMode(state.mode), isSolved = screen === 'solved' || Boolean(state.solved);
    const showSolvedChrome = isSolved && !Boolean(uim?.getState?.().victoryPose?.beat1Active);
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
      setText('ghost-dispatch-rest', `ankers' lamps glow along Bathhouse Row as thermal mist drifts past Magnolia Promenade and the ${edTitleCopy.toLowerCase()} proof sheets settle dry.`);
    } else {
      setText('ghost-dropcap', 'T');
      setText('ghost-dispatch-rest', `he Arlington veranda catches warm sunlight along Bathhouse Row as steam rises over Magnolia Promenade and the ${edTitleCopy.toLowerCase()} proof sheets leave the pressroom dry.`);
    }
    setText('ghost-almanac-copy', `Spring Flow: 143°F · 47 Vents. ${edTitleCopy} printed on cotton rag along Central Avenue, Hot Springs, Ark.`);

    const modeBadge = isVein ? 'VEIN ▾' : 'CLASSIC ▾', dateline = formatDatelineShort(state.dateKey, state.tier, isNarrow);
    const filled = state.grid.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
    const timer = state.relaxedTouched ? 'Relaxed' : formatTimerClock(state.elapsedMs);
    const fullAria = `Switch edition: ${isVein ? 'Thermal Vein' : 'Classic'} ${formatDatelineShort(state.dateKey, state.tier, false)}`;
    byId('land-vein-wrap')?.setAttribute('aria-label', `Thermal Vein ${state.veinProgress} of 9`);

    for (const id of ['btn-edition', 'btn-land-edition']) {
      const b = byId(id); if (b) { b.dataset.mode = isVein ? 'vein' : 'classic'; b.setAttribute('aria-label', fullAria); }
    }
    for (const p of ['hdr', 'land']) {
      setText(`${p}-solved-count`, `${filled}/81`); setHidden(`${p}-vein-wrap`, !isVein);
      setText(`${p}-vein-count`, `${state.veinProgress}/9`); setText(`${p}-timer`, timer);
      const ic = byId(`${p}-mode-icon`);
      if (ic) { ic.querySelector('use')?.setAttribute('href', isVein ? '#ic-vein-9dot' : '#ic-classic-grid'); ic.classList.toggle('icon-vein', isVein); }
    }
    setText('hdr-edition-l1', modeBadge); setText('hdr-edition-l2', state.isIntroSeed ? 'Alpha Primer' : dateline);
    setHidden('hdr-pure-badge', !state.prefs.pureNewsprint || isNarrow);
    setHidden('landscape-strip', !isLand);
    setText('land-ed-l1', isCompactLand ? `${TIER_COMPACT[state.tier] || 'Easy'} ▾` : modeBadge);
    setText('land-ed-l2', state.isIntroSeed ? 'Primer' : dateline);
    setHidden('land-ed-l2', isCompactLand);
    // W6-S4-05: Keep #land-vein-count visible on 640x360; CSS hides decorative pip so k/9 stays legible
    setHidden('land-vein-count', false);

    const isTwoState = currentMetrics?.hintDockMode === 'two_state';
    const isHintB = snap.deskPhase === DESK_PHASES.HINT_INSPECT_B && state.consultDock?.kind === 'HINT_A';
    const isHintBSwap = isHintB && isTwoState;
    const isWhisperSwap = !isSolved && !isHintB && Boolean(onboardingWhisper) && !whisperExpanded && state.consultDock?.kind === 'IDLE' && isTwoState;
    const showSwap = !isSolved && (isHintBSwap || isWhisperSwap), swapKind = isHintBSwap ? 'hint' : 'whisper';
    const baseHintText = state.consultDock.hint?.stage1?.nudgeText || state.consultDock.hint?.summary || 'Smart Hint active';
    const swapText = isHintBSwap
      ? (baseHintText.toLowerCase().includes('reopen') ? baseHintText : `${baseHintText} · Tap to reopen`)
      : (onboardingWhisper?.shortText || onboardingWhisper?.text || '');

    setHidden('active-header-bar', showSolvedChrome || showSwap); setHidden('header-swap-ribbon', !showSwap); setHidden('solved-ribbon', !showSolvedChrome);
    setHidden('landscape-active-bar', !isLand || showSolvedChrome || showSwap); setHidden('landscape-swap-ribbon', !isLand || !showSwap); setHidden('landscape-solved-ribbon', !isLand || !showSolvedChrome);
    if (byId('header-swap-ribbon')) byId('header-swap-ribbon').dataset.swapKind = swapKind;
    if (byId('landscape-swap-ribbon')) byId('landscape-swap-ribbon').dataset.swapKind = swapKind;
    if (showSwap) { setText('header-swap-text', swapText); setText('land-swap-text', swapText); }
    setText('solved-ribbon-time', timer); setText('land-solved-time', timer);
    setText('solved-ribbon-seal', isNarrow ? getNarrowSealLabel(state) : getSealSummaryLabel(state));
  }

  const getActiveHintSpotlightSet = (state) => {
    const dk = state?.consultDock;
    if (dk?.kind !== 'HINT_A') return null;
    if (dk.stage === 0 || dk.hint?.kind === 'stage0') return dk.hint?.cells?.length ? new Set(dk.hint.cells) : null;
    if ((dk.stage ?? 1) < 2) return null;
    const s2 = dk.hint?.stage2;
    return s2 ? new Set([...(s2.targetCells || []), ...(s2.proofCells || [])]) : null;
  };

  function renderGridAccessibility(state, snap) {
    const sel = snap.selectedCell;
    if (sel >= 0 && sel < CELL_COUNT) rovingCell = sel;
    const tabCell = sel >= 0 ? sel : rovingCell, hintSet = getActiveHintSpotlightSet(state);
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
    const isTwoState = currentMetrics?.hintDockMode === 'two_state';
    if (isSolved || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN) { dockEl.hidden = true; dockEl.dataset.dockState = 'IDLE'; return; }

    const compact = isCompactConsultDock();
    const mountDock = (dockState, kicker, body, sub, buttons, inlinePrefix = '') => {
      dockEl.hidden = false; dockEl.dataset.dockState = dockState;
      setText('consult-kicker', kicker);
      const bodyEl = byId('consult-body');
      if (bodyEl) {
        if (compact && inlinePrefix) {
          bodyEl.textContent = '';
          bodyEl.append(makeEl('strong', 'consult-inline-prefix', `${inlinePrefix}: `), doc.createTextNode(body));
        } else {
          bodyEl.textContent = body;
        }
      }
      setHidden('consult-sub', !sub); if (sub) setText('consult-sub', sub);
      actsEl.textContent = '';
      for (const [label, cls, fn] of buttons) {
        const b = makeEl('button', `keycap keycap-sm ${cls}`.trim(), label); b.type = 'button';
        b.addEventListener('click', () => { emitUiKeycap('consult'); fn(); });
        actsEl.appendChild(b);
      }
      syncConsultOverflowCue();
    };

    // W6-S2-03: Restrict HINT_INSPECT_B collapse strictly to two_state; keep full proof/Stage-0 actions on right_rail & inline
    if (dk.kind === 'HINT_A' && snap.deskPhase === DESK_PHASES.HINT_INSPECT_B && isTwoState) {
      dockEl.hidden = true; dockEl.dataset.dockState = 'HINT_B'; return;
    }
    if (isHintPending(state)) {
      const c = state.pendingConfirmation;
      return mountDock('HINT_A', 'SMART HINT · PURE NEWSPRINT', c.message || 'Smart Hint forfeits Clean Ink & Pure Newsprint seals.', '', [
        [c.confirmLabel || 'Show Hint', 'btn-primary-sm', () => (actions.confirmHint ? actions.confirmHint() : actions.confirmPendingEdition?.())],
        [c.keepLabel || c.cancelLabel || 'Keep Pure', '', () => (actions.cancelHint ? actions.cancelHint() : actions.dismissConsult?.())],
      ], 'Hint');
    }
    if (isProofreadPending(state)) {
      const c = state.pendingConfirmation;
      return mountDock('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', c.message, '', [
        [c.confirmLabel || 'Check Board Now', 'btn-primary-sm', () => actions.confirmProofread?.()],
        [c.cancelLabel || 'Keep Solving', '', () => actions.cancelProofread?.()],
      ], 'Proofread');
    }
    if (isRewindPending(state)) {
      const c = state.pendingConfirmation;
      return mountDock('PROOFREAD_ERRORS', 'CONFIRM REWIND', c.message || 'Rewind to the last clean snapshot? Newer entries can still be restored with Undo.', '', [
        [c.confirmLabel || 'Rewind to Last Clean', 'keycap-danger', () => actions.confirmRewind?.()],
        [c.cancelLabel || 'Keep Solving', '', () => actions.cancelRewind?.()],
      ], 'Rewind');
    }
    if (dk.kind === 'IDLE') {
      if (onboardingWhisper && (!isTwoState || whisperExpanded)) {
        mountDock('ONBOARDING_WHISPER', onboardingWhisper.kicker || 'PRESS NOTE', onboardingWhisper.text, '', [
          ['Got It', '', () => { whisperExpanded = false; actions.dismissConsult?.(); }],
        ], onboardingWhisper.kicker || 'Note');
      } else { dockEl.hidden = true; dockEl.dataset.dockState = 'IDLE'; }
      return;
    }
    if (dk.kind === 'HINT_A' && dk.hint) {
      const h = dk.hint;
      if (h.kind === 'stage0' || (dk.stage ?? 1) === 0) {
        const pruneLbl = (compact && h.applyWaivesSeals) ? 'Auto-Prune' : (h.applyLabel || 'Repair Notes');
        const btns = h.stage0Kind === 'stale_notes'
          ? [
              [pruneLbl, 'btn-primary-sm', () => actions.applyHint?.({ stage0Repair: true })],
              ...(h.cells?.length ? [['Focus Stale Cell', '', () => actions.focusStaleCell?.(h.cells[0])]] : []),
              ['Dismiss', '', () => actions.dismissConsult?.()],
            ]
          : (h.isContradiction
            ? [['Jump to Clash', 'btn-primary-sm', () => actions.jumpToFirstClash?.()], ['Proofread Board', '', () => actions.proofread?.()]]
            : (h.stage0Kind === 'no_logical_step'
              ? [['Proofread Board', 'btn-primary-sm', () => actions.proofread?.()], ...(state.undoDepth > 0 ? [['Undo Last Move', '', () => actions.dispatchControl?.('undo')]] : []), ['Continue', '', () => actions.dismissConsult?.()]]
              : [['Continue', '', () => actions.dismissConsult?.()]]));
        const s0SealNote = h.stage0Kind === 'stale_notes' && state.prefs?.pureNewsprint
          ? (compact ? 'Auto-prune waives seals; clear manually to keep.' : 'Automated note pruning assists this issue and forfeits Clean Ink & Pure Newsprint seals. Clear stale marks manually or via Undo to keep both seals intact.')
          : (compact ? 'Clean Ink stays intact if fixed manually.' : 'Diagnostic only — Clean Ink stays intact if resolved manually or via Undo.');
        const s0Sub = compact ? s0SealNote : (h.detail ? `${h.detail} ${s0SealNote}` : s0SealNote);
        return mountDock('HINT_A', 'COPY-EDITOR DIAGNOSTIC', h.summary || '', s0Sub, btns, h.isContradiction ? 'Conflict' : 'Diagnostic');
      }
      const s2 = (dk.stage ?? 1) >= 2, pn = state.prefs?.pureNewsprint ? ' and Pure Newsprint' : '';
      const sealSub = compact
        ? (state.prefs?.pureNewsprint ? 'Clean Ink & Pure waived.' : 'Clean Ink waived.')
        : (s2
          ? `Applying this step inscribes the deduction on your sheet. Clean Ink${pn} seal waived for this edition.`
          : `Nudge recorded — Clean Ink${pn} seal waived for this edition.`);
      const secondaryBtn = isTwoState
        ? ['Let Me Try', '', () => actions.collapseHintToPad?.()]
        : ['Dismiss', '', () => actions.dismissConsult?.()];
      return mountDock('HINT_A', `SMART HINT · ${h.techniqueLabel || 'DEDUCTION'}`,
        s2 ? (h.stage2?.explainText || h.stage1?.nudgeText || '') : (h.stage1?.nudgeText || ''),
        sealSub,
        [s2 ? [h.stage3?.applyLabel || 'Apply Step', 'btn-primary-sm', () => actions.applyHint?.({ fromUi: true })] : ['Explain Why', 'btn-primary-sm', () => actions.advanceHint?.()], secondaryBtn],
        h.techniqueLabel || 'Hint');
    }
    if (dk.kind === 'PROOFREAD_ERRORS') {
      const n = dk.wrongCells?.length || 0;
      const shortBtns = compact || currentMetrics?.breakpoint === BREAKPOINTS.MOBILE_PORTRAIT;
      return mountDock('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', `${n} ${n === 1 ? 'square does' : 'squares do'} not match the press proof. Marked with copper proofread carets.`, '', [
        [shortBtns ? 'Clear Errors' : 'Clear Marked Errors', 'btn-primary-sm', () => actions.clearMarkedErrors?.()],
        [shortBtns ? 'Rewind Clean' : 'Rewind to Last Clean', '', () => actions.rewindToLastClean?.({ confirmed: false })],
        [shortBtns ? 'Keep Going' : 'Keep Working', '', () => actions.dismissConsult?.()],
      ], 'Proofread');
    }
    if (dk.kind === 'PROOFREAD_CLEAN') {
      return mountDock('PROOFREAD_CLEAN', 'EDITORIAL PROOFREAD', 'Proofread Clean — every entered digit matches the edition key so far.', '', [['Continue', '', () => actions.dismissConsult?.()]], 'Proofread');
    }
    if (dk.kind === 'BOARD_FULL_CONFLICT') {
      return mountDock('BOARD_FULL_CONFLICT', 'DUPLICATE ON SHEET', 'All 81 squares are filled, but duplicate digits remain in at least one house.', '', [
        ['Jump to Clash', 'btn-primary-sm', () => actions.jumpToFirstClash?.()],
        ['Proofread Board', '', () => actions.proofread?.()],
      ], 'Duplicate');
    }
  }

  function renderControlsAndTray(state, snap, screen) {
    const isSolved = screen === 'solved' || Boolean(state.solved), bp = currentMetrics?.breakpoint;
    const showSolvedTray = isSolved && !Boolean(uim?.getState?.().victoryPose?.beat1Active);
    const penOn = Boolean(snap.pencilMode);
    root.dataset.pencilMode = String(penOn);
    if (deskControls) deskControls.dataset.pencilMode = String(penOn);
    const allowStrip = !isSolved && (bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL || ((currentMetrics?.spareH ?? 0) >= 24 && bp !== BREAKPOINTS.MOBILE_LANDSCAPE));
    const releaseCue = isTouchOrNoSingleKey(state, currentMetrics, win) ? '(tap digit again to release)' : '(Esc to release)';
    const whisper = !allowStrip ? '' : (snap.digitFirstLocked > 0
      ? (penOn ? `Notes · Digit ${snap.digitFirstLocked} Locked · Tap squares to toggle note ${releaseCue}` : `Digit ${snap.digitFirstLocked} Locked · Tap squares to inscribe ${releaseCue}`)
      : (penOn ? 'Pencil Notes Active · Digits jot 3×3 candidates' : (state.prefs.pureNewsprint ? 'Pure Newsprint · Manual highlights & counts' : '')));
    setHidden('whisper-strip', !whisper); if (whisper) setText('whisper-strip-text', whisper);

    const dkKind = state.consultDock?.kind || 'IDLE';
    const showGuide = !isSolved && Boolean(byId('consult-dock')?.hidden) && bp === BREAKPOINTS.DESKTOP_WIDE;
    setHidden('desk-colophon-note', !showGuide);
    if (showGuide) {
      const sdl = byId('desk-status-dl');
      if (sdl) {
        const rows = [
          ['Edition', state.isIntroSeed ? 'Alpha Primer' : (EDITION_TITLES[state.tier] || TIER_LABELS[state.tier] || 'Morning Edition')],
          ['Seal', state.restarted ? 'Restarted' : (state.pureNewsprintEligible ? 'Pure Newsprint' : (state.cleanInkEligible ? 'Clean Ink' : 'Assisted'))],
          ['Checks', state.prefs.pureNewsprint ? 'Pure Manual' : (state.prefs.conflictFirst ? 'Conflict-First' : 'Quiet')],
        ];
        if (state.relaxedTouched) rows.push(['Pacing', 'Relaxed']);
        if (isVeinMode(state.mode)) rows.push(['Alpha Fault', `${state.veinProgress}/9`]);
        sdl.textContent = '';
        for (const [k, v] of rows) sdl.append(makeEl('dt', '', k), makeEl('dd', 'tabular', v));
      }
    }

    if (deskControls) {
      const activeConsultCard = (dkKind === 'HINT_A' && snap.deskPhase === DESK_PHASES.HINT_INSPECT_A)
        || (dkKind === 'IDLE' && Boolean(onboardingWhisper) && whisperExpanded)
        || dkKind === 'PROOFREAD_ERRORS' || dkKind === 'PROOFREAD_CLEAN' || dkKind === 'BOARD_FULL_CONFLICT'
        || isHintPending(state) || isProofreadPending(state) || isRewindPending(state);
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
      const isWideKs = bp === BREAKPOINTS.DESKTOP_WIDE || bp === BREAKPOINTS.DESKTOP_TWO_COL;
      const showCert = shouldShowKeepsakeCert(currentMetrics);
      const artOkKs = !artLoader?.getStatus?.().artDisabled && root.dataset.forcedColors !== 'true';
      const certEl = byId('keepsake-certificate');
      if (certEl) { certEl.hidden = !showCert; certEl.classList.toggle('is-compact', showCert && !isWideKs); }
      const ledgerKs = isVeinMode(state.mode) ? state.ledgers?.vein : state.ledgers?.classic;
      if (showCert) {
        const dl = byId('keepsake-ledger-dl');
        if (dl) {
          const timeVal = state.relaxedTouched ? 'Relaxed' : formatTimerClock(state.elapsedMs);
          const streakVal = ledgerKs?.currentStreak > 0 ? `${ledgerKs.currentStreak}-Day Streak` : `${ledgerKs?.totalSolves || 1} Solved`;
          const rows = isWideKs
            ? [['Time', timeVal], ['Seal', getSealSummaryLabel(state)], ['Edition', `${isVeinMode(state.mode) ? 'Vein' : 'Classic'} · ${TIER_LABELS[state.tier] || 'Easy'}`], ...(isVeinMode(state.mode) ? [['Alpha Fault', '9/9 Complete']] : []), ['Record', streakVal]]
            : [['Time', timeVal], ['Seal', getSealSummaryLabel(state)], ['Record', streakVal], ...(isVeinMode(state.mode) ? [['Vein', '9/9']] : [])];
          dl.textContent = '';
          for (const [k, v] of rows) dl.append(makeEl('dt', '', k), makeEl('dd', 'tabular', v));
        }
      }
      const seals = byId('keepsake-seals-row');
      if (seals) {
        seals.textContent = '';
        if (isLand) seals.appendChild(makeEl('span', 'seal-pill', getSealSummaryLabel(state)));
        if (isVeinMode(state.mode) && !showCert) seals.appendChild(makeEl('span', 'seal-pill is-vein', 'Alpha Fault 9/9'));
        if (state.activeClipCount >= PRESS_CLIPPINGS.length) seals.appendChild(makeEl('span', 'seal-pill', 'Complete Press Morgue · 28/28'));
        if (ledgerKs?.currentStreak > 0 && !showCert) seals.appendChild(makeEl('span', 'seal-pill', `${ledgerKs.currentStreak}-Day Streak`));
        seals.hidden = !seals.childNodes.length;
      }
      const clip = getNewlyUnlockedClippingId(state), clipRec = clip !== null ? getClippingById(clip) : null;
      const isPracticeReplay = isPracticeReplayState(state);
      const thumbEl = byId('keepsake-clip-thumb');
      if (thumbEl) {
        const allowThumb = isWideKs || (currentMetrics?.spareH || 0) >= 220;
        const src = (allowThumb && artOkKs && Boolean(clipRec) && !isPracticeReplay) ? artLoader?.getAssetSrc?.(BEAT_KEYS[clipRec.beat] || 'clip-geology') : null;
        if (!src) thumbEl.hidden = true;
        else if (thumbEl.getAttribute('src') === src && thumbEl.complete && thumbEl.naturalWidth > 0) thumbEl.hidden = false;
        else {
          thumbEl.hidden = true;
          const reveal = () => { if (thumbEl.getAttribute('src') === src) thumbEl.hidden = false; };
          thumbEl.onload = reveal; thumbEl.onerror = () => { thumbEl.hidden = true; }; thumbEl.src = src;
          if (thumbEl.complete && thumbEl.naturalWidth > 0) reveal();
        }
      }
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
      if (nextIcon) { nextIcon.querySelector('use')?.setAttribute('href', nextAct.isVein ? '#ic-vein-9dot' : '#ic-classic-grid'); nextIcon.classList.toggle('icon-vein', nextAct.isVein); }
      syncOverwriteSlip('keepsake', isOverwritePending(state) && byId('drawer-editions')?.hidden !== false ? state.pendingConfirmation : null);
      if (!byId('keepsake-share-slip')?.hidden && byId('keepsake-share-text')) byId('keepsake-share-text').value = buildOfflineShareCard(state);
    }

    const isPaused = screen === 'paused' || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN;
    const isDrawerFold = Boolean(snap.drawerAutoPaused && !snap.explicitPaused);
    const curtainEl = byId('pause-curtain');
    if (curtainEl) curtainEl.dataset.foldReason = isDrawerFold ? 'drawer' : 'pause';
    setHidden('pause-curtain', !isPaused || screen === 'cover');
    setText('pause-subtitle', isDrawerFold ? 'Close panel to return to your sheet' : 'Clock paused · board concealed');
    setPressed(byId('pause-sfx-toggle'), Boolean(state.prefs.sfxEnabled));
    setPressed(byId('pause-music-toggle'), Boolean(state.prefs.musicEnabled));
    setPressed(byId('pause-lamp-toggle'), state.prefs.theme === 'night_lamp');
  }

  function renderEditionSwitcher(state) {
    if (byId('drawer-editions')?.hidden) return;
    const isVeinEd = activeEditionMode === 'vein';
    setPressed(byId('ed-mode-classic'), !isVeinEd); setPressed(byId('ed-mode-vein'), isVeinEd);
    setText('ed-vein-summary', isVeinEd
      ? '9 chamfered sage squares form one extra 1–9 group'
      : 'Pure 9×9 logic — every row, column, and 3×3 box holds 1–9');
    syncOverwriteSlip('editions', isOverwritePending(state) ? state.pendingConfirmation : null);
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
    setText('ed-daily-heading', `${formatDateShort(state.todayDateKey)} ${isVeinEd ? 'Thermal Vein' : 'Classic'} · ${doneToday.size}/4 Sweep`);
    const featured = getFeaturedTierForDate(state.todayDateKey);
    const fillTiers = (id, isDaily) => {
      const box = byId(id); if (!box) return;
      box.textContent = '';
      for (const tier of DAILY_TIERS) {
        const solvedTier = isDaily && doneToday.has(tier), b = makeEl('button', 'keycap');
        b.type = 'button';
        b.appendChild(doc.createTextNode(isDaily ? `${TIER_LABELS[tier]}${tier === featured ? ' ★' : ''}` : `Free ${TIER_LABELS[tier]}`));
        if (solvedTier) {
          b.dataset.solved = 'true';
          const chk = makeEl('span', isVeinEd ? 'tier-solved-badge is-vein' : 'tier-solved-badge', '✓');
          chk.setAttribute('aria-label', 'Solved'); b.appendChild(chk);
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
    const unlocked = (state.unlockedClippings || []).includes(selectedClippingId), clipRec = getClippingById(selectedClippingId);
    const beatMeta = getBeatMeta(clipRec ? clipRec.beat : 1);
    reader.hidden = false; reader.textContent = '';
    if (!clipRec) return;
    const head = makeEl('div', 'clip-reader-head');
    head.appendChild(makeEl('span', 'clip-era', `${unlocked ? '' : 'Press Clipping '}#${String(clipRec.id).padStart(2, '0')} · ${clipRec.eraStamp}`));
    if (clipRec.isLegend) head.appendChild(makeEl('span', 'legend-stamp', '[LOCAL LEGEND]'));
    if (unlocked) {
      artLoader?.mountBeatWoodcut?.(reader, clipRec.beat, { label: '', cropPos: clipRec.cropPos, cropScale: clipRec.cropScale, floatSide: clipRec.floatSide });
      reader.append(head, makeEl('h4', 'clip-reader-title', clipRec.headline), makeEl('p', 'clip-reader-body', clipRec.body), makeEl('p', 'clip-reader-source', `Source: ${clipRec.sourceLabel}`));
    } else {
      const row = makeEl('div', 'slip-actions'), back = makeEl('button', 'keycap keycap-sm', 'Return to Desk');
      back.type = 'button'; back.dataset.act = 'closeDrawer'; row.appendChild(back);
      reader.append(head, makeEl('p', 'clip-morgue-stub', formatLockedMorgueStub(clipRec, beatMeta)), row);
    }
  }

  function renderPressroom(state, screen) {
    if (byId('drawer-pressroom')?.hidden) return;
    const p = state.prefs;
    for (const [id, val] of [
      ['qs-sfx-toggle', p.sfxEnabled], ['qs-music-toggle', p.musicEnabled], ['qs-lamp-toggle', p.theme === 'night_lamp'],
      ['set-relaxed', p.relaxedDefault], ['set-pure', p.pureNewsprint], ['set-conflict', p.conflictFirst],
      ['set-autocheck', p.autoCheck], ['set-direct-desk', p.openDirectToDesk], ['set-hc', p.highContrast],
      ['set-largeprint', p.largePrint], ['set-singlekey', p.singleKeyShortcuts],
    ]) setSwitch(byId(id), Boolean(val));
    setHidden('set-relaxed-active-note', !(state.relaxedTouched && !p.relaxedDefault && !state.solved && state.puzzleInstanceId));

    for (const [slId, valId, raw, enabled, dirty] of [
      ['qs-sfx-slider', 'qs-sfx-val', p.sfxVolume ?? 0.75, p.sfxEnabled, dirtySfxVal],
      ['qs-music-slider', 'qs-music-val', p.musicVolume ?? 0.4, p.musicEnabled, dirtyMusicVal],
    ]) {
      const pct = Math.round((dirty !== null ? dirty : raw) * 100), sl = byId(slId);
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
      const tBtn = byId(`tab-${id}`), isSel = activePressroomTab === id;
      if (tBtn) { tBtn.setAttribute('aria-selected', String(isSel)); tBtn.tabIndex = isSel ? 0 : -1; }
      setHidden(`panel-${id}`, !isSel);
    }
    for (const seg of byId('panel-settings')?.querySelectorAll('.seg-btn[data-pref]') || []) setPressed(seg, p[seg.dataset.pref] === seg.dataset.val);

    if (activePressroomTab === 'scrapbook') {
      setHidden('scrapbook-back-row', !(screen === 'solved' || state.solved));
      setText('scrapbook-count-badge', `${state.activeClipCount} / ${PRESS_CLIPPINGS.length}`);
      for (const fBtn of byId('scrapbook-filters')?.querySelectorAll('.chip-filter') || []) {
        const isSel = fBtn.dataset.beat === activeScrapbookBeat;
        fBtn.setAttribute('aria-selected', String(isSel)); fBtn.tabIndex = isSel ? 0 : -1;
      }
      byId('scrapbook-panel')?.setAttribute('aria-labelledby', `sb-tab-${activeScrapbookBeat}`);
      const sealsEl = byId('scrapbook-beat-seals');
      if (sealsEl) {
        const beatSeals = getCompletedBeatSeals(state.unlockedClippings), allComplete = state.activeClipCount >= PRESS_CLIPPINGS.length;
        sealsEl.textContent = ''; sealsEl.hidden = !beatSeals.length && !allComplete;
        for (const s of beatSeals) sealsEl.appendChild(makeEl('span', 'beat-seal-chip', s.sealName));
        if (allComplete) sealsEl.appendChild(makeEl('span', 'beat-seal-chip is-complete', 'Complete Press Morgue · 28/28'));
      }
      const gridEl = byId('scrapbook-grid');
      if (gridEl) {
        const unlockedSet = new Set(state.unlockedClippings || []), readSet = new Set(state.readClippings || []);
        gridEl.textContent = '';
        for (const clipRec of PRESS_CLIPPINGS) {
          const id = clipRec.id, beatMeta = CLIPPING_BEATS[clipRec.beat - 1];
          if (activeScrapbookBeat !== 'all' && String(clipRec.beat) !== activeScrapbookBeat) continue;
          const ok = unlockedSet.has(id), unread = ok && !readSet.has(id);
          const card = makeEl('button', `keycap clip-card ${ok ? 'is-unlocked' : 'is-locked'}${selectedClippingId === id ? ' is-selected' : ''}`);
          card.type = 'button'; card.dataset.clipId = String(id); card.dataset.deckle = String(clipRec.deckleIdx); card.dataset.cant = String(clipRec.cantDeg);
          card.style.setProperty('--clip-cant', `${clipRec.cantDeg}deg`);
          const paper = makeEl('span', `clip-card-paper clip-deckle-${clipRec.deckleIdx}${clipRec.deckleMirror ? ' is-mirrored' : ''}`);
          const eraRow = makeEl('span', 'clip-era-row');
          eraRow.appendChild(makeEl('span', 'clip-era', ok ? `#${String(id).padStart(2, '0')} · ${clipRec.eraStamp}` : clipRec.eraStamp));
          if (unread) eraRow.appendChild(makeEl('span', 'clip-unread-tag', 'NEW'));
          paper.append(eraRow, makeEl('span', 'clip-headline', ok ? clipRec.headline : `${beatMeta.shortTitle} · #${String(id).padStart(2, '0')}`));
          if (ok && clipRec.isLegend) paper.appendChild(makeEl('span', 'legend-stamp', '[LOCAL LEGEND]'));
          card.appendChild(paper);
          card.addEventListener('click', () => {
            emitUiKeycap('scrapbook_card'); selectedClippingId = id;
            for (const o of gridEl.querySelectorAll('.clip-card.is-selected')) o.classList.remove('is-selected');
            card.classList.add('is-selected');
            if (ok && !readSet.has(id)) { readSet.add(id); card.querySelector('.clip-unread-tag')?.remove(); actions.markClippingRead?.(id); }
            renderScrapbookReader(gs.getState());
            scrollElIntoView(byId('scrapbook-reader'), 'nearest');
            const num = `#${String(id).padStart(2, '0')}`;
            announce('polite', ok ? `Clipping ${num}: ${clipRec.headline}` : `Clipping ${num} locked. ${formatLockedMorgueStub(clipRec, beatMeta)}`);
          });
          gridEl.appendChild(card);
        }
      }
      renderScrapbookReader(state);
      for (const [dlId, ledger, modeKey] of [['ledger-classic-stats', state.ledgers?.classic, 'classic'], ['ledger-vein-stats', state.ledgers?.vein, 'vein']]) {
        const dl = byId(dlId); if (!dl || !ledger) continue;
        dl.textContent = '';
        for (const [k, v] of [
          ["Today's Sweep", `${getTodayCompletedTiers(state, modeKey).length}/4`],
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
      const sealImg = byId('archivist-seal-img'), sealSvg = byId('colophon-archivist-seal')?.querySelector('.archivist-seal-svg');
      if (sealSvg) sealSvg.hidden = Boolean(hasMaster && artOk && sealImg && !sealImg.hidden);
    }
  }

  function commitAudioSlider(kind, slId, prefKey) {
    const sl = byId(slId), dirty = kind === 'sfx' ? dirtySfxVal : dirtyMusicVal;
    if (!sl || dirty === null) return;
    if (kind === 'sfx') dirtySfxVal = null; else dirtyMusicVal = null;
    (actions.onPatchPrefs || actions.setPrefs)?.({ [prefKey]: Number(sl.value) / 100 });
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
    tryFocus(getFocusableIn(byId(isEd ? 'drawer-editions' : 'drawer-pressroom'))[0]);
    if (name === 'ledgers') scrollElIntoView(byId('scrapbook-ledgers-section') || byId('ledger-classic-stats'), 'start');
    else if (name === 'scrapbook' && selectedClippingId) scrollElIntoView(byId('scrapbook-reader'), 'nearest');
  }

  function closeDrawerUi() {
    clearToast();
    commitAudioSlider('sfx', 'qs-sfx-slider', 'sfxVolume'); commitAudioSlider('music', 'qs-music-slider', 'musicVolume');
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
    if (isCover) renderCover(state);
    else { renderHeaders(state, snap, screen); renderGridAccessibility(state, snap); renderConsultDock(state, snap, screen); renderControlsAndTray(state, snap, screen); }
    if (!snap.activeDrawer) { if (!byId('drawer-backdrop')?.hidden) closeDrawerUi(); }
    else {
      const isEd = snap.activeDrawer === 'editions';
      setHidden('drawer-backdrop', false); setHidden('drawer-editions', !isEd); setHidden('drawer-pressroom', isEd);
      if (isEd) renderEditionSwitcher(state); else renderPressroom(state, screen);
    }
    syncDecorativeArt(screen, state, snap);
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

  on(doc.querySelector('.skip-link'), 'click', (ev) => {
    ev.preventDefault();
    if (lastScreenRendered === 'cover') tryFocus(byId('cover-primary-cta')); else focusActiveCell();
  });

  const selectPressroomTab = (tabId) => {
    activePressroomTab = tabId || 'settings';
    if (activePressroomTab === 'scrapbook') au?.enterScrapbookReprise?.();
    else if (actions.enterPauseMuffle) actions.enterPauseMuffle();
    else au?.enterPauseMuffle?.();
    render();
  };

  on(byId('consult-dock')?.querySelector('.consult-prose-scroll'), 'scroll', syncConsultOverflowCue);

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
      startPrimary: () => actions.startPrimaryFromCover?.(), startFeatured: () => actions.startFeaturedFromCover?.(target), startVein: () => actions.startVeinFromCover?.(target),
      togglePref: () => actions.togglePref?.(arg), toggleTheme: () => actions.toggleTheme?.({ tugLamp: true }),
      openDrawer: () => actions.openDrawer?.(arg, target), closeDrawer: () => actions.closeDrawer?.(),
      openBridges: () => { actions.openDrawer?.('colophon', target); byId('field-note-diagram')?.scrollIntoView?.({ block: 'center' }); },
      pause: () => actions.pause?.(), resume: () => actions.resume?.(), goToCover: () => { actions.closeDrawer?.(); actions.goToCover?.(); },
      reopenHint: () => actions.reopenHintFromSwap?.(),
      dismissSwap: () => { whisperExpanded = false; actions.dismissConsult?.(); },
      showEl: () => setHidden(arg, false), hideEl: () => setHidden(arg, true),
      confirmRestart: () => { setHidden('pause-restart-confirm', true); setHidden('set-restart-confirm', true); actions.closeDrawer?.(); actions.restart?.(); },
      keepsakeClip: () => guardKeepsake(() => {
        const st = gs.getState(), clip = getNewlyUnlockedClippingId(st);
        if (clip !== null && !isPracticeReplayState(st)) {
          selectedClippingId = clip; activeScrapbookBeat = 'all'; actions.markClippingRead?.(clip);
          actions.openDrawer?.('scrapbook', target);
        } else {
          actions.openDrawer?.('ledgers', target);
        }
      }),
      jumpLedgers: () => {
        scrollElIntoView(byId('scrapbook-ledgers-section') || byId('ledger-classic-stats'), 'start');
        announce('polite', 'Jumped to Separated Edition Ledgers');
      },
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
      setTab: () => selectPressroomTab(arg),
      requestPure: () => {
        const st = gs.getState(), nv = !st.prefs.pureNewsprint;
        if (st.firstMoveArmed && !st.solved) {
          pendingPureTarget = nv;
          setText('preview-pure-text', nv ? 'Turning Pure Newsprint ON mid-solve bakes current notes; Pure seal requires Move-0 (both Hint and Check waive honor seals).' : 'Turning Pure Newsprint OFF restores highlights & counts and forfeits Pure seal.');
          setHidden('preview-pure-slip', false);
        } else actions.setPrefs?.({ pureNewsprint: nv });
      },
      cancelPure: () => { pendingPureTarget = null; setHidden('preview-pure-slip', true); },
      confirmPure: () => { const t = pendingPureTarget; pendingPureTarget = null; setHidden('preview-pure-slip', true); if (t !== null) actions.setPrefs?.({ pureNewsprint: t }); },
      requestAutoCheck: () => { if (!gs.getState().prefs.autoCheck) setHidden('preview-autocheck-slip', false); else actions.setPrefs?.({ autoCheck: false }); },
      confirmAutoCheck: () => { setHidden('preview-autocheck-slip', true); actions.setPrefs?.({ pureNewsprint: false, autoCheck: true }); },
      toggleKbd: () => { const open = target.getAttribute('aria-expanded') === 'true'; target.setAttribute('aria-expanded', String(!open)); setHidden('kbd-settings-body', open); },
      clearStep1: () => { setHidden('set-clear-step1', false); setHidden('set-clear-step2', true); },
      clearStep2: () => { setHidden('set-clear-step1', true); setHidden('set-clear-step2', false); },
      confirmClearAll: () => { selectedClippingId = null; activeScrapbookBeat = 'all'; setHidden('set-clear-step2', true); actions.clearAllData?.(); },
    };
    map[act]?.();
  });

  const prTabsEl = byId('pressroom-tabs') || doc.querySelector('.pressroom-tabs');
  on(prTabsEl, 'keydown', (ev) => {
    const tabs = Array.from(prTabsEl?.querySelectorAll('[role="tab"]') || []), idx = tabs.indexOf(doc.activeElement);
    if (idx < 0 || !tabs.length) return;
    const nextIdx = ev.key === 'ArrowRight' ? (idx + 1) % tabs.length : (ev.key === 'ArrowLeft' ? (idx - 1 + tabs.length) % tabs.length : (ev.key === 'Home' ? 0 : (ev.key === 'End' ? tabs.length - 1 : -1)));
    if (nextIdx >= 0) { ev.preventDefault(); emitUiKeycap('pressroom_tab'); selectPressroomTab(tabs[nextIdx].dataset.arg || 'settings'); tryFocus(tabs[nextIdx]); }
  });

  on(byId('scrapbook-filters'), 'keydown', (ev) => {
    const tabs = Array.from(byId('scrapbook-filters')?.querySelectorAll('[role="tab"]') || []), idx = tabs.indexOf(doc.activeElement);
    if (idx < 0 || !tabs.length) return;
    const nextIdx = ev.key === 'ArrowRight' ? (idx + 1) % tabs.length : (ev.key === 'ArrowLeft' ? (idx - 1 + tabs.length) % tabs.length : (ev.key === 'Home' ? 0 : (ev.key === 'End' ? tabs.length - 1 : -1)));
    if (nextIdx >= 0) { ev.preventDefault(); activeScrapbookBeat = tabs[nextIdx].dataset.beat || 'all'; render(); tryFocus(tabs[nextIdx]); }
  });

  for (const [kind, slId, valId, prefKey] of [['sfx', 'qs-sfx-slider', 'qs-sfx-val', 'sfxVolume'], ['music', 'qs-music-slider', 'qs-music-val', 'musicVolume']]) {
    const sl = byId(slId);
    on(sl, 'input', () => {
      const val = Number(sl.value) / 100;
      setText(valId, `${Math.round(val * 100)}%`);
      if (kind === 'sfx') dirtySfxVal = val; else dirtyMusicVal = val;
      if (actions.previewAudioVolume) actions.previewAudioVolume(kind, val);
      else if (kind === 'sfx') au?.setSfxVolume?.(val); else au?.setMusicVolume?.(val);
    });
    for (const evName of ['change', 'pointerup', 'blur']) on(sl, evName, () => commitAudioSlider(kind, slId, prefKey));
  }

  const boardPos = (ev) => { const r = gridOverlay.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  on(gridOverlay, 'pointerdown', (ev) => {
    if (ev.button > 0) return;
    if (whisperExpanded) { whisperExpanded = false; actions.dismissConsult?.(); }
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
    fsm.selectCell(cell, { source: 'user', toggleDeselect: false });
    if (snap.digitFirstLocked > 0) actions.onBoardInteraction?.(fsm.executeDigitOnCell(cell, snap.digitFirstLocked));
    else {
      announce('polite', formatCellAriaLabel(cell, state, (state.grid[cell] | 0) > 0 ? 0 : gs.getVisibleNotes(cell), getActiveHintSpotlightSet(state)));
      actions.onBoardInteraction?.({ selectedCell: cell });
    }
    tryFocus(cellButtons[cell]);
  }

  on(gridOverlay, 'click', (ev) => {
    if (ev.detail !== 0 || fsm.shouldIgnoreSyntheticClick()) return;
    const cBtn = ev.target.closest?.('.grid-cell'); if (cBtn) activateGridCellKeyboard(Number(cBtn.dataset.cell));
  });

  on(deskControls, 'pointerdown', (ev) => {
    if (ev.button > 0) return;
    const btn = ev.target.closest?.('[data-ctrl]'); if (!btn || btn.disabled) return;
    const controlId = btn.dataset.ctrl, digit = controlId === 'digit' ? Number(btn.dataset.digit) : 0;
    const res = fsm.controlsPointerDown({ pointerId: ev.pointerId, controlId, digit, x: ev.clientX, y: ev.clientY, pointerType: ev.pointerType || 'touch' });
    if (res?.ok) { activeCtrlRect = btn.getBoundingClientRect(); try { btn.setPointerCapture(ev.pointerId); } catch {} if (controlId === 'digit') startHoldChargeLoop(); render(); }
  });
  on(deskControls, 'pointermove', (ev) => {
    const insideButton = Boolean(activeCtrlRect && ev.clientX >= activeCtrlRect.left - 8 && ev.clientX <= activeCtrlRect.right + 8 && ev.clientY >= activeCtrlRect.top - 8 && ev.clientY <= activeCtrlRect.bottom + 8);
    if (fsm.controlsPointerMove({ pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, insideButton })?.cancelledBySlop) { activeCtrlRect = null; stopHoldChargeLoop(); render(); }
  });
  on(deskControls, 'pointerup', (ev) => {
    activeCtrlRect = null; stopHoldChargeLoop();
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
      keyboardPreset: state.prefs.keyboardPreset || 'standard', singleKeyShortcuts: state.prefs.singleKeyShortcuts !== false,
      screen: lastScreenRendered, activeDrawer: snap.activeDrawer, paused: snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN,
      canSkipVictory: snap.deskPhase === DESK_PHASES.VICTORY_RIBBON_SETTLE, isEditable: isEditableTarget(ev.target), onGridCell: Boolean(cBtn),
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
      if (onboardingWhisper && state.consultDock?.kind === 'IDLE') { whisperExpanded = false; actions.dismissConsult?.(); focusActiveCell(); return; }
      if (isHintPending(state)) { (actions.cancelHint || actions.dismissConsult)?.(); focusActiveCell(); return; }
      if (isProofreadPending(state)) { actions.cancelProofread?.(); focusActiveCell(); return; }
      if (isRewindPending(state)) { actions.cancelRewind?.(); focusActiveCell(); return; }
      if (state.consultDock?.kind === 'PROOFREAD_ERRORS' || state.consultDock?.kind === 'PROOFREAD_CLEAN' || state.consultDock?.kind === 'BOARD_FULL_CONFLICT') {
        actions.dismissConsult?.(); focusActiveCell(); return;
      }
      const esc = fsm.handleEscape(); if (esc?.ok) actions.onEscapeHandled?.(esc); return;
    }
    if (cmd.type === 'resume') return void actions.resume?.();
    if (cmd.type === 'skip_victory') return void actions.skipVictory?.();
    if (cmd.type === 'grid_activate') return void activateGridCellKeyboard(Number(cBtn.dataset.cell));
    if (cmd.type === 'nav') {
      const cur = snap.selectedCell >= 0 ? snap.selectedCell : rovingCell, r0 = CELL_ROW[cur], c0 = CELL_COL[cur];
      let r = r0, c = c0;
      if (cmd.home) { c = 0; if (cmd.toBoard) r = 0; }
      else if (cmd.end) { c = BOARD_SIZE - 1; if (cmd.toBoard) r = BOARD_SIZE - 1; }
      else {
        r = Math.max(0, Math.min(BOARD_SIZE - 1, r0 + cmd.dr));
        c = Math.max(0, Math.min(BOARD_SIZE - 1, c0 + cmd.dc));
        if (r === r0 && c === c0) {
          au?.playCue?.('sfx_cell_select', { cell: cur, col: c, edgeDetent: true });
          cellButtons[cur]?.focus({ preventScroll: true });
          return;
        }
      }
      const next = r * BOARD_SIZE + c;
      fsm.selectCell(next, { source: 'user', toggleDeselect: false }); cellButtons[next]?.focus({ preventScroll: true }); actions.onBoardInteraction?.({ selectedCell: next }); return;
    }
    if (cmd.type === 'digit') {
      const res = (cmd.viaShift && snap.selectedCell >= 0) ? fsm.executeDigitOnCell(snap.selectedCell, cmd.digit, { viaShift: true }) : fsm.tapDigitPad(cmd.digit, { viaShift: cmd.viaShift });
      return void actions.onBoardInteraction?.(res);
    }
    if (['erase', 'undo', 'redo', 'pencil', 'hint', 'proofread'].includes(cmd.type)) return void actions.dispatchControl?.(cmd.type);
    if (cmd.type === 'lock_digit') { fsm.toggleDigitLock(); actions.onBoardInteraction?.({}); return; }
    if (cmd.type === 'pause') return void actions.pause?.();
    if (cmd.type === 'mute') return void actions.toggleMute?.();
    if (cmd.type === 'help') return void actions.openDrawer?.('colophon', doc.activeElement);
  });
  on(doc, 'keyup', (ev) => { if (modMap[ev.key]) fsm.setModifier(modMap[ev.key], false); });

  return {
    render, syncLayout, applyThemeAttrs, probeForcedColors, syncZoomTier, getZoomTier: () => currentZoomTier,
    announce, resetAnnouncer: () => liveAnnouncer.reset(), getAnnouncerStats: () => liveAnnouncer.getStats(),
    showToast, clearToast, openDrawerUi, closeDrawerUi, syncVictoryCeremony, focusActiveCell,
    setOnboardingWhisper(w) { onboardingWhisper = w ? { ...w } : null; whisperExpanded = false; render(); },
    getOnboardingWhisper: () => (onboardingWhisper ? { ...onboardingWhisper } : null),
    expandOnboardingWhisper(open = true) { whisperExpanded = Boolean(open) && Boolean(onboardingWhisper); render(); },
    setRung2Pulse(active) { rung2PulseActive = Boolean(active); render(); },
    getCellButtons: () => cellButtons,
    getControlButtonsOrder: () => (deskControls ? Array.from(deskControls.querySelectorAll('[data-ctrl]')).map((b) => (b.dataset.ctrl === 'digit' ? `digit:${b.dataset.digit}` : b.dataset.ctrl)) : []),
    dispose() { stopHoldChargeLoop(); liveAnnouncer.dispose(); fcProbeRoot?.remove?.(); fcProbeRoot = null; if (toastTimer) clearTimeout(toastTimer); for (const fn of cleanups) fn(); cleanups.length = 0; },
  };
}
