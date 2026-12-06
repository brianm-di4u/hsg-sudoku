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

const F = Object.freeze, BP = BREAKPOINTS, DP = DESK_PHASES;
const TL = F({ easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' });
const TC = F({ easy: 'Easy', medium: 'Med', hard: 'Hard', expert: 'Exp' });
const BK = F({ 1: 'clip-geology', 2: 'clip-landmarks', 3: 'clip-civic', 4: 'clip-legends' });
const MP = ['medium', 'hard', 'expert'];

const BCAP = F({
  r1: 'Row 2 shares two Thermal Vein squares (R2C2 & R2C6). A digit confined to both clears Row 2 or the remaining 7 Vein squares.',
  r7: 'Row 8 shares two Thermal Vein squares (R8C4 & R8C8). Candidates locked to this bridge clear Row 8 or the Thermal Vein.',
  c1: 'Column 2 intersects the Alpha Fault at R2C2 & R7C2, forming a vertical Vein-to-Column pointing bridge.',
  c7: 'Column 8 intersects the Alpha Fault at R3C8 & R8C8, mirroring Column 2 across the 180-degree symmetric fault line.',
});

const abM = {};
for (const b of M_ALPHA_BRIDGES) abM[b.id] = F({ label: `${b.label} Bridge`, cells: b.cells, lineKind: b.kind, lineIdx: b.unitIndex, caption: BCAP[b.id] || '' });
export const ALPHA_BRIDGES = F(abM);

export function findUnfinishedDraftSlot(st) {
  const sl = st?.slots; if (!Array.isArray(sl)) return null;
  const ac = Number.isInteger(st.activeSlotIndex) ? st.activeSlotIndex : -1;
  const ord = ac >= 0 && ac < sl.length ? [ac] : [];
  for (let i = 0; i < sl.length; i++) if (i !== ac) ord.push(i);
  for (const idx of ord) { const s = sl[idx]; if (s && !s.solved && (s.placedCount > 0 || s.notesCount > 0)) return { index: idx, slot: s }; }
  return null;
}

export function getTodayCompletedTiers(st, mode = 'classic') {
  const m = isVeinMode(mode) ? 'vein' : 'classic', mp = st?.ledgers?.[m]?.dailyCompleted?.[st?.todayDateKey];
  return Array.isArray(mp) ? mp.filter((t) => DAILY_TIERS.includes(t)) : (mp && typeof mp === 'object' ? DAILY_TIERS.filter((t) => !!mp[t]) : []);
}

export function resolveNextUnsolvedDailyTier(st, mode = 'classic') {
  const ft = getFeaturedTierForDate(st.todayDateKey), dn = new Set(getTodayCompletedTiers(st, mode));
  if (!dn.has(ft)) return { tier: ft, allSolvedToday: false };
  for (const t of DAILY_TIERS) if (!dn.has(t)) return { tier: t, allSolvedToday: false };
  return { tier: ft, allSolvedToday: true };
}

function hasMidPlus(st) {
  for (const m of ['classic', 'vein']) {
    const l = st?.ledgers?.[m]; if (!l) continue;
    if (MP.some((t) => (l.bestTimesMs?.[t] || 0) > 0 || !!l.solvedTiers?.[t])) return true;
    for (const r of Object.values(l.dailyCompleted || {})) if (Array.isArray(r) ? r.some((t) => MP.includes(t)) : (r && MP.some((t) => !!r[t]))) return true;
  }
  return (Array.isArray(st?.slots) && st.slots.some((s) => s?.solved && MP.includes(s.tier))) || !!(st?.solved && MP.includes(st.tier));
}

export function pickDailyTierForPlayer(st, mode = 'classic') {
  const ft = getFeaturedTierForDate(st.todayDateKey), dn = new Set(getTodayCompletedTiers(st, mode));
  if (!hasMidPlus(st) && (ft === 'hard' || ft === 'expert') && !dn.has('medium')) return { tier: 'medium', allSolvedToday: false, steppedToMedium: true };
  if (!dn.has(ft)) return { tier: ft, allSolvedToday: false, steppedToMedium: false };
  for (const t of DAILY_TIERS) if (!dn.has(t)) return { tier: t, allSolvedToday: false, steppedToMedium: false };
  return { tier: ft, allSolvedToday: true, steppedToMedium: false };
}

function lastMode(st) {
  if (st?.puzzleInstanceId) return isVeinMode(st.mode) ? 'vein' : 'classic';
  const cS = st?.ledgers?.classic?.totalSolves || 0, vS = st?.ledgers?.vein?.veinSolves || st?.ledgers?.vein?.totalSolves || 0;
  if (vS > 0 && cS === 0) return 'vein';
  const cD = st?.ledgers?.classic?.lastCompletedDateKey || '', vD = st?.ledgers?.vein?.lastCompletedDateKey || '';
  return (vS > 0 && vD && (!cD || vD > cD)) ? 'vein' : 'classic';
}

export function resolveCoverPrimaryAction(st) {
  const dr = findUnfinishedDraftSlot(st);
  if (dr) return { kind: 'continue_slot', slotIndex: dr.index, mode: dr.slot.mode, tier: dr.slot.tier, label: `Continue · ${dr.slot.label} (${dr.slot.filledCount}/81)` };
  const tot = (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
  const vS = st.ledgers?.vein?.veinSolves || st.ledgers?.vein?.totalSolves || 0;
  if (tot === 0) return { kind: 'daily', mode: 'classic', tier: 'easy', label: "Start Here · Today's Easy Classic" };
  if (vS === 0) return { kind: 'intro', mode: 'vein', tier: 'easy', label: 'Start Alpha Fault Primer (Intro Vein)' };
  const ft = getFeaturedTierForDate(st.todayDateKey), tg = !hasMidPlus(st) && (ft === 'hard' || ft === 'expert') ? 'medium' : ft;
  const cD = new Set(getTodayCompletedTiers(st, 'classic')), vD = new Set(getTodayCompletedTiers(st, 'vein'));
  if (!cD.has(tg)) return { kind: 'daily', mode: 'classic', tier: tg, label: `Today's ${TL[tg]} Classic` };
  if (!vD.has(tg)) return { kind: 'daily', mode: 'vein', tier: tg, label: `Today's ${TL[tg]} Thermal Vein` };
  const pm = lastMode(st), am = pm === 'vein' ? 'classic' : 'vein';
  for (const m of [pm, am]) {
    const pk = pickDailyTierForPlayer(st, m);
    if (!pk.allSolvedToday) return { kind: 'daily', mode: m, tier: pk.tier, label: `Sweep ${(m === 'vein' ? vD : cD).size}/4 · ${TL[pk.tier]} ${m === 'vein' ? 'Vein' : 'Classic'}` };
  }
  return { kind: 'free', mode: pm, tier: tg, label: `Fresh Free ${TL[tg]} ${pm === 'vein' ? 'Thermal Vein' : 'Classic'}` };
}

export function resolveCoverBypassActions(st) {
  const pr = resolveCoverPrimaryAction(st);
  const tot = (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
  const vS = st.ledgers?.vein?.veinSolves || st.ledgers?.vein?.totalSolves || 0;
  const ft = getFeaturedTierForDate(st.todayDateKey), cP = pickDailyTierForPlayer(st, 'classic'), vP = pickDailyTierForPlayer(st, 'vein');
  const edA = { kind: 'editions', isVein: false, label: 'All Editions' };
  const inA = { kind: 'intro', mode: 'vein', tier: 'easy', isVein: true, label: 'Alpha Fault Primer' };
  const vSl = { kind: vP.allSolvedToday ? 'free' : 'daily', mode: 'vein', tier: vP.tier, isVein: true, label: `Thermal Vein (${TL[vP.tier]})` };
  const cSl = { kind: cP.allSolvedToday ? 'free' : 'daily', mode: 'classic', tier: cP.tier, isVein: false, label: `${cP.allSolvedToday ? 'Fresh Free' : 'Classic'} (${TL[cP.tier]})` };
  const cDay = { kind: cP.allSolvedToday ? 'free' : 'daily', mode: 'classic', tier: cP.tier, isVein: false, label: `${cP.allSolvedToday ? 'Fresh Free' : "Today's"} ${TL[cP.tier]} Classic` };
  const featA = { kind: 'daily', mode: 'classic', tier: ft, isVein: false, label: `Today's Featured: ${TL[ft]}` };

  if (pr.kind === 'continue_slot') {
    if (vS === 0) {
      if (st.slots?.[pr.slotIndex]?.isIntroSeed) return { slot1: cDay, slot2: edA };
      return { slot1: (pr.mode === 'classic' && pr.tier === ft) ? edA : featA, slot2: inA };
    }
    return isVeinMode(pr.mode) ? { slot1: cSl, slot2: edA } : { slot1: edA, slot2: vSl };
  }
  if (tot === 0) return { slot1: ft === 'easy' ? { kind: 'daily', mode: 'classic', tier: 'medium', isVein: false, label: 'Medium Classic' } : featA, slot2: inA };
  if (vS === 0) return { slot1: cDay, slot2: edA };
  return isVeinMode(pr.mode) ? { slot1: cSl, slot2: edA } : { slot1: edA, slot2: vSl };
}

export function isTouchOrNoSingleKey(st, m = null, w = (typeof window !== 'undefined' ? window : null)) {
  if (st?.prefs?.singleKeyShortcuts === false) return true;
  const bp = m?.breakpoint;
  return bp === BP.MOBILE_PORTRAIT || bp === BP.MOBILE_LANDSCAPE || !!w?.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches;
}

export function resolveKeepsakeNextAction(st) {
  const cm = isVeinMode(st?.mode) ? 'vein' : 'classic', ft = getFeaturedTierForDate(st?.todayDateKey);
  const dA = (m, pk) => {
    const iv = m === 'vein', dN = getTodayCompletedTiers(st, m).length, sw = dN > 0 && pk.tier !== ft && !pk.steppedToMedium;
    return { kind: 'daily', mode: m, tier: pk.tier, isVein: iv, label: `${sw ? `Sweep ${dN}/4 ·` : "Today's"} ${TL[pk.tier]} ${iv ? 'Vein' : 'Classic'}` };
  };
  if (st?.dateKey && st?.todayDateKey && st.dateKey < st.todayDateKey) { const sp = pickDailyTierForPlayer(st, cm); if (!sp.allSolvedToday) return dA(cm, sp); }
  const nm = cm === 'vein' ? 'classic' : 'vein', niv = nm === 'vein', vS = st?.ledgers?.vein?.veinSolves || st?.ledgers?.vein?.totalSolves || 0;
  if (niv && vS === 0) return { kind: 'intro', mode: 'vein', tier: 'easy', isVein: true, label: 'Try Alpha Primer' };
  const np = pickDailyTierForPlayer(st, nm); if (!np.allSolvedToday) return dA(nm, np);
  const sp = pickDailyTierForPlayer(st, cm); if (!sp.allSolvedToday) return dA(cm, sp);
  return { kind: 'free', mode: nm, tier: np.tier, isVein: niv, label: niv ? 'Fresh Free Vein' : 'Fresh Free Classic' };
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

const KBD_HINT_MAPS = F({
  standard: F({ undo: 'Z', redo: 'Y', erase: '⌫', pencil: 'N', hint: 'H', proofread: 'C' }),
  wasd: F({ undo: 'R', redo: 'T', erase: 'E', pencil: 'Q', hint: 'F', proofread: 'G' }),
  arrows_numpad: F({ undo: '−', redo: '', erase: '⌫', pencil: '+', hint: '/', proofread: '' }),
});
const KBD_NO_SINGLE_STD = F({ undo: '', redo: '', erase: '⌫', pencil: '', hint: '', proofread: '' });

export function getKbdHintsForPrefs(prefs = {}) {
  const preset = prefs?.keyboardPreset || 'standard';
  const base = KBD_HINT_MAPS[preset] || KBD_HINT_MAPS.standard;
  return prefs?.singleKeyShortcuts === false ? (preset === 'arrows_numpad' ? base : KBD_NO_SINGLE_STD) : base;
}

export function getNotesKeyLabel(prefs = {}) {
  const p = prefs?.keyboardPreset || 'standard';
  if (p === 'arrows_numpad') return '+';
  if (prefs?.singleKeyShortcuts === false) return '';
  return p === 'wasd' ? 'Q' : 'N';
}

export function formatDeskGuideCopy(prefs = {}, isTouch = false) {
  const style = prefs?.inputStyle || 'smart', preset = prefs?.keyboardPreset || 'standard';
  const sk = !isTouch && prefs?.singleKeyShortcuts !== false, verb = isTouch ? 'Tap' : 'Click';
  const nav = !sk ? `${verb} any square` : (preset === 'wasd' ? 'Use WASD or click a square' : (preset === 'arrows_numpad' ? 'Use Arrows or click a square' : 'Click any square'));
  const num = isTouch ? ', then tap a digit' : (preset === 'arrows_numpad' && sk ? ' and press Numpad 1–9' : ' and press 1–9');
  const lockKey = !sk ? '' : (preset === 'wasd' ? ' (or press X)' : (preset === 'standard' ? ' (or press L)' : ''));
  const notesCue = isTouch ? 'Tap Notes for pencil marks.' : (sk ? `Press ${getNotesKeyLabel(prefs)} for pencil notes.` : 'Click Notes or hold Shift+1–9 for pencil marks.');
  if (style === 'cell_first') return `${nav}${num} to inscribe. ${notesCue}`;
  if (style === 'digit_first') return `${verb} a digit${lockKey} to lock & stamp across the sheet. ${notesCue}`;
  return `${nav}${num} to inscribe. Hold any digit key${lockKey} to lock & stamp across the sheet. ${notesCue}`;
}

const SLIP_RETURN_FOCUS = F({
  'preview-pure-slip': 'set-pure',
  'preview-autocheck-slip': 'set-autocheck',
  'set-restart-confirm': 'set-btn-restart',
  'set-clear-step1': 'set-btn-clear-all',
  'set-clear-step2': 'set-btn-clear-all',
  'pause-restart-confirm': 'pause-btn-restart',
  'keepsake-share-slip': 'keepsake-share-btn',
});

export function getControlsOrderForBreakpoint(bp) {
  return bp === BP.MOBILE_PORTRAIT ? CONTROLS_ORDER.mobile_portrait : (bp === BP.TABLET_PORTRAIT ? CONTROLS_ORDER.tablet_portrait : CONTROLS_ORDER.desktop_landscape);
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
    `${vein ? 'Thermal Vein' : 'Classic'} (${TL[st.tier] || st.tier}) · ${timeLabel} · ${getCraftSealLabel(st)}${assist.length ? ` · ${assist.join(' · ')}` : ''}`,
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

  const root = doc.documentElement, thMeta = doc.querySelector('meta[name="theme-color"]');
  const idC = new Map(), act = actions, art = artLoader;
  const G = (id) => { let el = idC.get(id); if (!el) { el = doc.getElementById(id); if (el) idC.set(id, el); } return el; };
  const T = (id, tx) => { const n = G(id); if (n) n.textContent = tx; };
  const H = (id, h) => { const n = G(id); if (n) n.hidden = !!h; };
  const SA = (n, k, v) => { if (n) n.setAttribute(k, v); };
  const P = (n, on) => SA(n, 'aria-pressed', on ? 'true' : 'false');
  const SW = (n, on) => {
    if (!n) return;
    SA(n, 'aria-checked', on ? 'true' : 'false');
    const st = n.querySelector('.sw-state');
    if (st) st.textContent = on ? 'ON' : 'OFF';
    else if (n.classList.contains('press-switch')) n.textContent = on ? 'ON' : 'OFF';
  };
  const E = (tg, cl, tx) => { const n = doc.createElement(tg); if (cl) n.className = cl; if (tx !== undefined) n.textContent = tx; return n; };
  const Q = (n, s) => n?.querySelector(s), QA = (n, s) => n?.querySelectorAll(s) || [];

  let cm = null, oKey = '', aEdM = 'classic', apTab = 'settings', asB = 'all', selCl = null;
  let aBr = 'r1', dOpen = null, pOpen = null, wExP = false, cWd = false, pPt = null;
  let tTmr = null, hRaf = null, aCR = null, ow = null, we = false, r2P = false;
  let lScr = 'cover', rov = 0, lWa = '', zT = 'standard', fcPr = null;
  let lPk = null, lUk = -Infinity, dSx = null, dMu = null;

  const uKcp = (src = 'ui') => {
    const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (t - lUk < 45) return;
    lUk = t;
    if (act.playUiKeycap) act.playUiKeycap(src); else au?.playCue?.('sfx_ui_keycap', { source: src });
  };

  function showKsCert(m) {
    if (!m) return false;
    const bp = m.breakpoint, sp = m.spareH || 0;
    if (bp === BP.DESKTOP_WIDE || bp === BP.DESKTOP_TWO_COL) return root.dataset.compactDesktop !== 'true';
    return (bp === BP.MOBILE_PORTRAIT && sp >= 180) || (bp === BP.TABLET_PORTRAIT && sp >= 160);
  }

  function syncArt(sc, st, sn) {
    const ad = !!art?.getStatus?.().artDisabled, aOk = !ad && root.dataset.forcedColors !== 'true';
    root.dataset.art = ad ? '0' : '1';
    const ic = sc === 'cover', vw = cm?.viewportWidth || win?.innerWidth || 0, vh = cm?.viewportHeight || win?.innerHeight || 0;
    const spT = cm?.breakpoint === BP.TABLET_PORTRAIT && (cm?.usableH || 0) >= 860;
    const shPr = aOk && !ic && !!cm?.showPassivePencil && root.dataset.compactDesktop !== 'true';
    const pImg = G('prop-cedar-pencil-img');
    H('desk-cedar-pencil-svg', (shPr && pImg && !pImg.hidden) || !cm?.showPassivePencil || root.dataset.compactDesktop === 'true');
    const ids = [];
    if (aOk) {
      if (ic && vw >= 768 && vh >= 680) ids.push('cover-clasp-img');
      if (!ic && (cm?.showLeftGhostCol || spT)) ids.push('desk-clasp-img');
      if (shPr) ids.push('prop-cedar-pencil-img', 'prop-bevel-eraser-img', 'prop-brass-loupe-img');
      if ((sc === 'solved' || st?.solved) && showKsCert(cm)) ids.push('keepsake-seal-img');
      const isP = sc === 'paused' || sn?.deskPhase === DP.PAUSED_CURTAIN;
      if (!ic && isP && ((sn?.drawerAutoPaused && !sn?.explicitPaused) || (cm?.boardPx || 0) >= 420)) ids.push('pause-seal-img');
      if (apTab === 'colophon' && !G('drawer-pressroom')?.hidden && (st?.activeClipCount || 0) >= PRESS_CLIPPINGS.length) ids.push('archivist-seal-img');
    }
    const pk = ids.join(',');
    if (pk !== lPk) { lPk = pk; art?.loadDeskProps?.(doc, ids); }
  }

  const stopHC = () => { if (hRaf !== null && typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(hRaf); hRaf = null; };
  function syncHC() {
    const lp = fsm.getLongPressState();
    for (let d = 1; d <= 9; d++) { const ch = Q(cb.get(`digit:${d}`), '.digit-charge'); if (ch) ch.style.transform = `scaleX(${((lp.active && lp.digit === d && lp.activeBar) ? lp.charge : 0).toFixed(3)})`; }
    return lp;
  }
  function startHC() {
    if (typeof win?.requestAnimationFrame !== 'function') return;
    stopHC();
    const tk = () => { hRaf = null; const lp = syncHC(); if (lp.active && !lp.locked) hRaf = win.requestAnimationFrame(tk); else if (lp.locked) render(); };
    hRaf = win.requestAnimationFrame(tk);
  }

  const cells = new Array(CELL_COUNT), go = G('grid-overlay');
  if (go) {
    const fr = doc.createDocumentFragment();
    for (let r = 0; r < BOARD_SIZE; r++) {
      const rw = E('div', 'grid-row'); SA(rw, 'role', 'row'); SA(rw, 'aria-rowindex', `${r + 1}`);
      for (let c = 0; c < BOARD_SIZE; c++) {
        const i = r * BOARD_SIZE + c, b = E('button', 'grid-cell');
        b.type = 'button'; SA(b, 'role', 'gridcell'); b.dataset.cell = `${i}`; SA(b, 'aria-colindex', `${c + 1}`); b.tabIndex = i === 0 ? 0 : -1;
        cells[i] = b; rw.append(b);
      }
      fr.append(rw);
    }
    go.textContent = ''; go.append(fr);
  }

  const cb = new Map(), dc = G('desk-controls');
  if (dc) {
    const ps = [];
    for (let d = 1; d <= 9; d++) ps.push(`<button type="button" class="keycap keycap-digit" data-ctrl="digit" data-digit="${d}" aria-label="Digit ${d}"><span class="digit-num tabular">${d}</span><span class="digit-rem tabular">9</span><span class="digit-lock-pin" aria-hidden="true"></span><span class="digit-charge" aria-hidden="true"></span></button>`);
    for (const [id, ic, lb, cp, kb, ar, ex] of ACTION_BUTTON_DEFS) {
      const lbH = cp ? `<span class="act-label act-label-full">${lb}</span><span class="act-label act-label-compact" aria-hidden="true">${cp}</span>` : `<span class="act-label">${lb}</span>`;
      ps.push(`<button type="button" class="keycap keycap-action ${ex}" data-ctrl="${id}" aria-label="${ar}"${id === 'pencil' ? ' aria-pressed="false"' : ''}><svg class="icon" aria-hidden="true"><use href="#${ic}"/></svg>${lbH}<span class="kbd-hint" aria-hidden="true">${kb}</span></button>`);
    }
    dc.innerHTML = ps.join('');
    for (const b of QA(dc, '[data-ctrl]')) cb.set(b.dataset.ctrl === 'digit' ? `digit:${b.dataset.digit}` : b.dataset.ctrl, b);
  }

  const rH = (id, lb, ds, a, ag = '') => `<div class="setting-row"><div class="setting-meta"><span class="setting-label">${lb}</span><span class="setting-desc">${ds}</span></div><button id="${id}" type="button" class="press-switch" role="switch" aria-checked="false" aria-label="${lb}" data-act="${a}"${ag ? ` data-arg="${ag}"` : ''}>OFF</button></div>`;
  const sH = (lb, k, os) => `<div class="setting-block"><span class="setting-label">${lb}</span><div class="segmented-group" role="group" aria-label="${lb}">${os.map(([v, t]) => `<button type="button" class="keycap seg-btn" data-pref="${k}" data-val="${v}" aria-pressed="false">${t}</button>`).join('')}</div></div>`;
  const slH = (id, cl, tx, cL, cA, cAg, oL, oA, oC = '', oI = '') => `<div id="${id}" class="inline-slip ${cl}" hidden><p${id === 'preview-pure-slip' ? ' id="preview-pure-text"' : ''} class="slip-text">${tx}</p><div class="slip-actions"><button type="button" class="keycap keycap-sm" data-act="${cA}"${cAg ? ` data-arg="${cAg}"` : ''}>${cL}</button><button${oI ? ` id="${oI}"` : ''} type="button" class="keycap keycap-sm ${oC}" data-act="${oA}">${oL}</button></div></div>`;

  const sPnl = G('panel-settings');
  if (sPnl) {
    sPnl.innerHTML = [
      '<section class="scotch-section" data-section="edition-solving"><h3 class="section-heading">Edition &amp; Solving</h3>',
      rH('set-relaxed', 'Relaxed (Untimed)', 'Hides clock and urgency. Mid-solve marks Relaxed Edition.', 'togglePref', 'relaxedDefault'),
      '<p id="set-relaxed-active-note" class="setting-active-note" hidden>Active issue marked Relaxed (Untimed); default for new issues is OFF.</p>',
      rH('set-pure', 'Pure Newsprint', 'No peer highlights, digit counts, or auto-note cleanup. Hint and Check waive honor seals.', 'requestPure'),
      slH('preview-pure-slip', 'slip-proofread', '', 'Cancel', 'cancelPure', '', 'Confirm', 'confirmPure'),
      rH('set-conflict', 'Conflict-First Marks', 'Circles visible duplicates without checking the solution.', 'togglePref', 'conflictFirst'),
      rH('set-autocheck', 'Auto-Check (Spoiler)', 'Compares entries to the key; forfeits Clean Ink.', 'requestAutoCheck'),
      slH('preview-autocheck-slip', 'slip-proofread', 'Auto-Check checks entries against the solution key and forfeits Clean Ink & Pure Newsprint.', 'Keep OFF', 'hideEl', 'preview-autocheck-slip', 'Enable Auto-Check', 'confirmAutoCheck'),
      sH('Input Style', 'inputStyle', [['smart', 'Smart'], ['digit_first', 'Digit-First'], ['cell_first', 'Cell-First']]),
      rH('set-direct-desk', 'Open Directly to Desk', 'Skip the Front-Page Cover on future visits.', 'togglePref', 'openDirectToDesk'),
      '</section><section class="scotch-section" data-section="comfort-accessibility"><h3 class="section-heading">Comfort &amp; Accessibility</h3>',
      rH('set-hc', 'High-Contrast Ink', 'Boosts digit contrast to AAA and clears board grain.', 'togglePref', 'highContrast'),
      rH('set-largeprint', 'Large Print (1.25×)', 'Enlarges copy, hints, drawers, and clippings.', 'togglePref', 'largePrint'),
      sH('Motion', 'motionPref', [['system', 'System'], ['reduced', 'Reduced'], ['full', 'Full']]),
      sH('Desk Handedness (Wide / Landscape)', 'deskHandedness', [['right', 'Right Rail'], ['left', 'Left Rail']]),
      '<div class="kbd-disclosure-block"><button id="btn-kbd-disclosure" type="button" class="keycap disclosure-btn" aria-expanded="true" aria-controls="kbd-settings-body" data-act="toggleKbd"><span>Keyboard Controls</span><svg class="icon disclosure-chevron" aria-hidden="true"><use href="#ic-chevron"/></svg></button><div id="kbd-settings-body" class="kbd-settings-body">',
      sH('Keyboard Preset', 'keyboardPreset', [['standard', 'Standard'], ['wasd', 'WASD'], ['arrows_numpad', 'Arrows + Numpad']]),
      rH('set-singlekey', 'Single-Key Shortcuts', 'Disable single-letter keys (N, H, C, P, M) for speech safety.', 'togglePref', 'singleKeyShortcuts'),
      '</div></div></section><section class="scotch-section" data-section="issue-device"><h3 class="section-heading">Issue &amp; Device</h3><div class="device-actions">',
      '<button id="set-btn-restart" type="button" class="keycap full-width-btn" data-act="showEl" data-arg="set-restart-confirm">Restart Active Issue</button>',
      slH('set-restart-confirm', 'slip-danger', 'Restarting clears placed digits and forfeits Clean Ink, Pure Newsprint, and Best Time.', 'Keep Progress', 'hideEl', 'set-restart-confirm', 'Restart Issue', 'confirmRestart', 'keycap-danger'),
      '<button id="set-btn-clear-all" type="button" class="keycap keycap-danger-outline full-width-btn" data-act="clearStep1">Clear All Device Data</button>',
      slH('set-clear-step1', 'slip-danger', 'Erase all saved puzzles, streaks, ledgers, and clippings on this device?', 'Cancel', 'hideEl', 'set-clear-step1', 'Continue to Final Confirm', 'clearStep2', 'keycap-danger'),
      slH('set-clear-step2', 'slip-danger', 'Final confirmation: permanently removes local progress and cannot be undone.', 'Keep My Data', 'hideEl', 'set-clear-step2', 'Erase Everything', 'confirmClearAll', 'keycap-danger', 'set-clear-confirm'),
      '</div></section>',
    ].join('');
    idC.clear();
  }

  uim?.bindElements?.({
    cover: G('front-cover'), pauseCurtain: G('pause-curtain'), flipStamp: G('victory-flip-stamp'),
    ribbonStamp: G('solved-ribbon-stamp'), solvedRibbon: G('solved-ribbon'), activeHeader: G('active-header-bar'),
    deskControls: dc, keepsakeTray: G('keepsake-tray'), beat2Card: G('keepsake-clipping-btn'),
    beat3Row: G('keepsake-beat3-row'), lampIcons: Array.from(QA(doc, '.lamp-icon')),
  });

  const lAnn = createLiveAnnouncer({ getTarget: (k) => G(k === 'assertive' ? 'sr-assertive' : 'sr-polite') });
  const announce = (p, t) => lAnn.announce(p, t);

  function setInert(el, on) {
    if (!el) return;
    el.inert = !!on;
    if (on) { SA(el, 'inert', ''); SA(el, 'aria-hidden', 'true'); }
    else { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); }
  }

  function tryFocus(el) {
    if (!el || !doc.contains(el) || el.disabled || el.closest?.('[hidden]') || el.closest?.('[inert]')) return false;
    try { el.focus({ preventScroll: true }); return doc.activeElement === el; } catch { return false; }
  }

  function focusActiveCell(c) { const tg = Number.isInteger(c) && c >= 0 && c < CELL_COUNT ? c : rov; rov = tg; return tryFocus(cells[tg]); }

  function syncFocus(sc, sn) {
    const sk = Q(doc, '.skip-link'), cvE = G('front-cover'), dkE = G('broadsheet-desk'), tb = G('desk-top-bar'), rl = G('desk-rail');
    const hd = !!sn.activeDrawer, ip = sc !== 'cover' && (sc === 'paused' || sn.deskPhase === DP.PAUSED_CURTAIN);
    if (hd) { setInert(dkE, true); setInert(cvE, true); setInert(sk, true); setInert(tb, false); setInert(go, false); setInert(rl, false); }
    else if (ip) {
      setInert(dkE, false); setInert(cvE, true); setInert(sk, true); setInert(tb, true); setInert(go, true); setInert(rl, true);
      if (!wExP) { const ae = doc.activeElement; if (ae && ae !== doc.body && !G('pause-curtain')?.contains(ae)) pOpen = ae; wExP = true; tryFocus(G('btn-resume')); }
    } else {
      setInert(dkE, false); setInert(cvE, false); setInert(sk, false); setInert(tb, false); setInert(go, false); setInert(rl, false);
      if (wExP) { wExP = false; const op = pOpen; pOpen = null; if (!tryFocus(op) && sc !== 'cover') focusActiveCell(); }
    }
  }

  function clearToast() { if (tTmr) { clearTimeout(tTmr); tTmr = null; } H('ui-toast', true); }
  function showToast(msg) {
    const el = G('ui-toast'); if (!el || !msg) return;
    el.textContent = String(msg); el.hidden = false;
    if (tTmr) clearTimeout(tTmr);
    tTmr = setTimeout(() => { el.hidden = true; tTmr = null; }, 2200); tTmr?.unref?.();
  }

  function probeForcedColors() {
    if (!win?.getComputedStyle || !doc.body) return null;
    if (!fcPr || !doc.contains(fcPr)) {
      fcPr = E('div'); fcPr.id = 'hsg-fc-probe'; SA(fcPr, 'aria-hidden', 'true');
      fcPr.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;forced-color-adjust:auto';
      const mk = (c) => { const s = E('span'); s.style.cssText = c; fcPr.append(s); return s; };
      fcPr._c = mk('background-color:Canvas;color:CanvasText'); fcPr._h = mk('background-color:Highlight;color:HighlightText');
      fcPr._b = mk('border:1px solid ButtonBorder;color:GrayText'); fcPr._l = mk('color:LinkText');
      doc.body.append(fcPr);
    }
    const g = (n) => win.getComputedStyle(n), cC = g(fcPr._c), cH = g(fcPr._h), cB = g(fcPr._b), cL = g(fcPr._l);
    return { canvas: cC.backgroundColor, canvasText: cC.color, highlight: cH.backgroundColor, highlightText: cH.color, buttonBorder: cB.borderTopColor, grayText: cB.color, linkText: cL.color };
  }

  function syncZoomTier() {
    zT = resolveActionBarZoomTier(win?.getComputedStyle ? (parseFloat(win.getComputedStyle(root).fontSize) || 16) : 16);
    root.dataset.zoomTier = zT; return zT;
  }

  function applyThemeAttrs(pf, { reducedMotion = false, motionPref = 'system', tugLamp = false, forcedColors = false, woodcutInvert } = {}) {
    const th = pf?.theme === 'night_lamp' ? 'night_lamp' : 'daylight', pal = PALETTES[th];
    const inv = woodcutInvert !== undefined ? !!woodcutInvert : th === 'night_lamp';
    Object.assign(root.dataset, {
      theme: th, highContrast: `${!!pf?.highContrast}`, largePrint: `${!!pf?.largePrint}`,
      pureNewsprint: `${!!pf?.pureNewsprint}`, handedness: pf?.deskHandedness === 'left' ? 'left' : 'right',
      motion: reducedMotion ? 'reduced' : 'full', motionPref: motionPref || pf?.motionPref || 'system',
      forcedColors: `${!!forcedColors}`, woodcutInvert: `${inv}`,
    });
    root.style.colorScheme = pal.colorScheme; SA(thMeta, 'content', pal.themeColor); syncZoomTier();
    if (tugLamp) { uim?.triggerPullChainTug?.(); au?.playCue?.('sfx_lamp_pullchain', { theme: th }); }
  }

  function syncOrder(bp) {
    if (!dc) return;
    const k = bp === BP.MOBILE_PORTRAIT ? 'p' : (bp === BP.TABLET_PORTRAIT ? 't' : 'd');
    if (k === oKey) return;
    oKey = k;
    const f = doc.activeElement, ins = !!(f && dc.contains(f));
    for (const id of getControlsOrderForBreakpoint(bp)) { const b = cb.get(id); if (b) dc.append(b); }
    if (ins) try { f.focus({ preventScroll: true }); } catch {}
  }

  function bindRib() {
    const iL = cm?.breakpoint === BP.MOBILE_LANDSCAPE;
    uim?.bindElements?.({
      ribbonStamp: G(iL ? 'land-solved-stamp' : 'solved-ribbon-stamp'), solvedRibbon: G(iL ? 'landscape-solved-ribbon' : 'solved-ribbon'),
      activeHeader: G(iL ? 'landscape-active-bar' : 'active-header-bar'), deskControls: dc,
    });
  }

  function isCompLand(m, pf) {
    if (!m || m.breakpoint !== BP.MOBILE_LANDSCAPE) return false;
    const zs = win?.visualViewport?.scale || 1, rx = win?.getComputedStyle ? (parseFloat(win.getComputedStyle(root).fontSize) || 16) : 16;
    return m.rightPaneWidthPx < 285 || zs >= 1.25 || rx >= 20 || !!pf?.largePrint;
  }

  function syncLayout(m) {
    if (!m) return;
    cm = m;
    const bp = m.breakpoint, iW = bp === BP.DESKTOP_WIDE || bp === BP.DESKTOP_TWO_COL;
    Object.assign(root.dataset, {
      bp, wide: `${iW}`, tabletop: `${!!m.showTabletop}`, hintDock: m.hintDockMode || 'right_rail',
      passivePencil: `${!!m.showPassivePencil}`, narrowHeader: `${!!m.emergencyNarrowHeader}`, emergencyCompact: `${!!m.emergencyCompact}`,
      compactDesktop: `${iW && m.usableH < 620}`, midDesktop: `${iW && m.usableH >= 620 && m.usableH < 760}`,
      compactVeranda: `${bp === BP.TABLET_PORTRAIT && m.usableH <= 620}`, compactLandCover: `${bp === BP.MOBILE_LANDSCAPE && m.viewportWidth < 720}`,
      compactLandStrip: `${isCompLand(m, gs?.getState?.().prefs)}`,
      shortCover: `${bp !== BP.MOBILE_LANDSCAPE && (m.viewportHeight <= 600 || m.viewportWidth <= 355)}`,
      scrollFallback: `${bp === BP.MOBILE_PORTRAIT && m.usableH < 500}`,
    });
    for (const [k, v] of [['--board-px', `${m.boardPx}px`], ['--canvas-top-offset', `${-m.topBleedPx}px`], ['--right-pane-w', `${m.rightPaneWidthPx || 242}px`], ['--header-h', `${m.headerHeightPx}px`], ['--spare-h', `${Math.max(0, m.spareH || 0)}px`], ['--sheet-max-w', `${m.sheetMaxWidthPx}px`]]) root.style.setProperty(k, v);
    const wl = G('board-well'); if (wl) { wl.style.width = `${m.boardPx}px`; wl.style.height = `${m.boardPx}px`; }
    for (let i = 0; i < CELL_COUNT; i++) { const b = cells[i], vr = m.voronoiRect[i]; if (b && vr) Object.assign(b.style, { left: `${vr.x}px`, top: `${vr.y}px`, width: `${vr.width}px`, height: `${vr.height}px` }); }
    syncOrder(bp); bindRib(); syncZoomTier();
  }

  function syncVictoryCeremony({ startMs, hasNewClipping = false } = {}) {
    bindRib();
    const stE = G(cm?.breakpoint === BP.MOBILE_LANDSCAPE ? 'land-solved-stamp' : 'solved-ribbon-stamp');
    const lr = cv?.getVictoryStampRect?.() || null, wl = G('board-well');
    let sr = null, dr = null;
    if (lr && wl) { const wr = wl.getBoundingClientRect(); sr = { left: wr.left + lr.x, top: wr.top + lr.y, width: lr.width, height: lr.height }; }
    if (stE) { const r = stE.getBoundingClientRect(); if (r.width > 0 && r.height > 0) dr = { left: r.left, top: r.top, width: r.width, height: r.height }; }
    return uim?.startVictoryCeremony?.({ startMs, hasNewClipping, sourceRect: sr, targetRect: dr });
  }

  const totSol = (st) => (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
  const pKind = (st, k) => st.pendingConfirmation?.kind === k;
  const isCompDock = () => {
    if (!cm) return false;
    const bp = cm.breakpoint, vh = cm.viewportHeight || 0;
    return (bp === BP.TABLET_PORTRAIT && cm.usableH <= 620) || (bp === BP.MOBILE_PORTRAIT && (cm.hintDockMode === 'two_state' || (vh >= 740 && vh <= 799)));
  };
  const syncOvCue = () => { const p = Q(G('consult-dock'), '.consult-prose-scroll'); if (p) p.dataset.overflow = `${p.scrollHeight > p.clientHeight + 2 && p.scrollTop + p.clientHeight < p.scrollHeight - 2}`; };
  const isRm = () => !!(fsm?.getSnapshot?.().reducedMotion || root.dataset.motion === 'reduced');
  const scrollInto = (el, blk = 'nearest') => {
    if (!el?.scrollIntoView) return;
    try { el.scrollIntoView({ block: blk, behavior: isRm() ? 'auto' : 'smooth' }); } catch { try { el.scrollIntoView(); } catch {} }
  };
  const scrollReader = () => {
    const rd = G('scrapbook-reader'); if (!rd || rd.hidden) return;
    const bd = rd.closest?.('.drawer-body');
    if (bd && typeof bd.getBoundingClientRect === 'function' && typeof rd.getBoundingClientRect === 'function') {
      const top = Math.max(0, bd.scrollTop + (rd.getBoundingClientRect().top - bd.getBoundingClientRect().top) - 10);
      if (typeof bd.scrollTo === 'function') bd.scrollTo({ top, behavior: isRm() ? 'auto' : 'smooth' }); else bd.scrollTop = top;
    } else scrollInto(rd, 'start');
  };
  const closeSlip = (id) => {
    if (!id) return;
    if (id === 'preview-pure-slip') pPt = null;
    H(id, true);
    const ret = SLIP_RETURN_FOCUS[id]; if (ret) tryFocus(G(ret));
  };
  const syncOvSlip = (pfx, pend) => {
    const sl = G(`${pfx}-confirm-slip`), hf = !!(!pend && sl && doc.activeElement && sl.contains(doc.activeElement));
    H(`${pfx}-confirm-slip`, !pend);
    if (!pend) { if (hf) tryFocus(G(pfx === 'cover' ? 'cover-primary-cta' : (pfx === 'keepsake' ? 'keepsake-next-btn' : 'btn-close-editions'))); return; }
    T(`${pfx}-confirm-text`, pend.message); T(`${pfx}-confirm-keep`, pend.keepLabel || 'Keep Draft'); T(`${pfx}-confirm-go`, pend.confirmLabel || 'Replace Draft');
  };

  function renderCover(st) {
    const pr = resolveCoverPrimaryAction(st), bp = resolveCoverBypassActions(st), alm = getAlmanacIssueMeta(st.todayDateKey);
    const vw = cm?.viewportWidth || win?.innerWidth || 1280, iLC = cm?.breakpoint === BP.MOBILE_LANDSCAPE;
    T('cover-vol-line', (cm?.emergencyNarrowHeader || vw < 356 || iLC) ? `Est. 1924 · ${alm.issueLabel} · ${alm.shortDate}` : alm.earLine);
    T('cover-spring-ear', (vw < 430 || iLC) ? '143°F · 47 VENTS' : '143°F · 47 VENTS · TWO CENTS');
    T('cover-cta-label', pr.label); T('cover-bypass-featured', bp.slot1.label); T('cover-bypass-vein-label', bp.slot2.label);
    const vIc = Q(G('cover-bypass-vein'), 'svg');
    if (vIc) { SA(Q(vIc, 'use'), 'href', bp.slot2.isVein ? '#ic-vein-9dot' : '#ic-paperclip'); vIc.classList.toggle('icon-vein', !!bp.slot2.isVein); }
    T('cover-hook', st.prefs.theme === 'night_lamp' ? "Bathhouse Row's lamplit study — banker's lamp lit, pure forward logic, #2 pencil ready." : "Bathhouse Row's heritage broadsheet — pure forward logic, ink dry, #2 pencil ready.");
    P(G('chip-relaxed'), st.prefs.relaxedDefault); P(G('chip-pure'), st.prefs.pureNewsprint); P(G('chip-night'), st.prefs.theme === 'night_lamp');
    const shP = totSol(st) >= 1 || !!st.prefs.pureNewsprint;
    H('chip-pure', !shP); H('cover-pure-caption', !(shP && st.prefs.pureNewsprint));
    T('cover-clippings-label', `Press Clippings ${st.activeClipCount}/28`);
    syncOvSlip('cover', pKind(st, 'overwrite_slot') && G('drawer-editions')?.hidden !== false ? st.pendingConfirmation : null);
    const wm = st.saveStatus?.bannerMessage || null, sw = !!(wm && !cWd);
    H('cover-wire-banner', !sw); H('cover-engraving-slot', sw);
    if (sw) { T('cover-wire-text', wm); if (wm !== lWa) { lWa = wm; announce('assertive', wm); } }
  }

  function renderHeaders(st, sn, sc) {
    const iV = isVeinMode(st.mode), iS = sc === 'solved' || !!st.solved, shSC = iS && !uim?.getState?.().victoryPose?.beat1Active;
    const iL = cm?.breakpoint === BP.MOBILE_LANDSCAPE, iN = !!cm?.emergencyNarrowHeader, iCL = isCompLand(cm, st.prefs);
    root.dataset.compactLandStrip = `${iCL}`;
    T('desk-vol-ear', getAlmanacIssueMeta(st.dateKey || st.todayDateKey).earLine);
    T('desk-spring-ear', '143°F · 47 Vents · Two Cents');
    const edT = st.isIntroSeed ? 'Alpha Fault Primer' : (EDITION_TITLES[st.tier] || 'Morning Edition');
    if (st.prefs.theme === 'night_lamp') {
      T('ghost-dropcap', 'B'); T('ghost-dispatch-rest', "ankers' lamps glow along Bathhouse Row as thermal mist drifts past Magnolia Promenade and tonight's proof sheets settle dry.");
    } else {
      T('ghost-dropcap', 'T');
      T('ghost-dispatch-rest', `he Arlington veranda catches warm sunlight along Bathhouse Row as steam rises over Magnolia Promenade and ${st.isIntroSeed ? 'the Alpha Fault primer sheet leaves the pressroom dry.' : `the ${edT.toLowerCase()} proof sheets leave the pressroom dry.`}`);
    }
    T('ghost-almanac-copy', `Spring Flow: 143°F · 47 Vents. ${edT} printed on cotton rag along Central Avenue, Hot Springs, Ark.`);

    const mB = iV ? 'VEIN ▾' : 'CLASSIC ▾', dl = formatDatelineShort(st.dateKey, st.tier, iN);
    const fld = st.grid.reduce((n, v) => n + (v > 0 ? 1 : 0), 0), tm = st.relaxedTouched ? 'Relaxed' : formatTimerClock(st.elapsedMs);
    const fA = `Switch edition: ${iV ? 'Thermal Vein' : 'Classic'} ${formatDatelineShort(st.dateKey, st.tier, false)}`;
    SA(G('land-vein-wrap'), 'aria-label', `Thermal Vein ${st.veinProgress} of 9`);
    for (const id of ['btn-edition', 'btn-land-edition']) { const b = G(id); if (b) { b.dataset.mode = iV ? 'vein' : 'classic'; SA(b, 'aria-label', fA); } }
    for (const p of ['hdr', 'land']) {
      T(`${p}-solved-count`, `${fld}/81`); H(`${p}-vein-wrap`, !iV); T(`${p}-vein-count`, `${st.veinProgress}/9`); T(`${p}-timer`, tm);
      const ic = G(`${p}-mode-icon`); if (ic) { SA(Q(ic, 'use'), 'href', iV ? '#ic-vein-9dot' : '#ic-classic-grid'); ic.classList.toggle('icon-vein', iV); }
    }
    T('hdr-edition-l1', mB); T('hdr-edition-l2', st.isIntroSeed ? 'Alpha Primer' : dl);
    H('hdr-pure-badge', !st.prefs.pureNewsprint || iN); H('landscape-strip', !iL);
    T('land-ed-l1', iCL ? `${TC[st.tier] || 'Easy'} ▾` : mB); T('land-ed-l2', st.isIntroSeed ? 'Primer' : dl); H('land-ed-l2', iCL); H('land-vein-count', false);

    const iTS = cm?.hintDockMode === 'two_state', iHB = sn.deskPhase === DP.HINT_INSPECT_B && st.consultDock?.kind === 'HINT_A';
    const iHBS = iHB && iTS, iWS = !iS && !iHB && !!ow && !we && st.consultDock?.kind === 'IDLE' && iTS, shSw = !iS && (iHBS || iWS);
    const bHT = st.consultDock.hint?.stage1?.nudgeText || st.consultDock.hint?.summary || 'Smart Hint active';
    const spl = (r, fb = '') => { const m = /^(.*?)\s*·\s*([^·]+)$/.exec(String(r || '')); return m ? [m[1].trim(), m[2].trim()] : [String(r || ''), fb]; };
    const [swC, swCt] = iHBS ? (bHT.toLowerCase().includes('reopen') ? spl(bHT) : [bHT, 'Reopen ▸'])
      : (ow?.cta ? [ow.shortText || ow.text || '', ow.cta] : spl(ow?.shortText || ow?.text || ''));
    H('active-header-bar', shSC || shSw); H('header-swap-ribbon', !shSw); H('solved-ribbon', !shSC);
    H('landscape-active-bar', !iL || shSC || shSw); H('landscape-swap-ribbon', !iL || !shSw); H('landscape-solved-ribbon', !iL || !shSC);
    for (const id of ['header-swap-ribbon', 'landscape-swap-ribbon']) { const el = G(id); if (el) el.dataset.swapKind = iHBS ? 'hint' : 'whisper'; }
    if (shSw) { T('header-swap-text', swC); T('land-swap-text', swC); T('header-swap-cta', swCt); T('land-swap-cta', swCt); H('header-swap-cta', !swCt); H('land-swap-cta', !swCt); }
    T('solved-ribbon-time', tm); T('land-solved-time', tm); T('solved-ribbon-seal', iN ? getNarrowSealLabel(st) : getSealSummaryLabel(st));
  }

  const hintSpot = (st) => {
    const dk = st?.consultDock; if (dk?.kind !== 'HINT_A') return null;
    if (dk.stage === 0 || dk.hint?.kind === 'stage0') return dk.hint?.cells?.length ? new Set(dk.hint.cells) : null;
    if ((dk.stage ?? 1) < 2) return null;
    const s2 = dk.hint?.stage2; return s2 ? new Set([...(s2.targetCells || []), ...(s2.proofCells || [])]) : null;
  };

  function renderGridA11y(st, sn) {
    const sel = sn.selectedCell; if (sel >= 0 && sel < CELL_COUNT) rov = sel;
    const tc = sel >= 0 ? sel : rov, hs = hintSpot(st);
    for (let i = 0; i < CELL_COUNT; i++) {
      const b = cells[i]; if (!b) continue;
      const v = st.grid[i] | 0, g = (st.givens[i] | 0) !== 0, inv = !!((st.conflicts[i] && st.prefs.conflictFirst) || st.proofreadErrors[i]);
      b.tabIndex = i === tc ? 0 : -1; SA(b, 'aria-selected', i === sel ? 'true' : 'false');
      if (g) SA(b, 'aria-readonly', 'true'); else b.removeAttribute('aria-readonly');
      if (inv) SA(b, 'aria-invalid', 'true'); else b.removeAttribute('aria-invalid');
      SA(b, 'aria-label', formatCellAriaLabel(i, st, v > 0 ? 0 : gs.getVisibleNotes(i), hs));
    }
  }

  function renderDock(st, sn, sc) {
    const dE = G('consult-dock'), aE = G('consult-actions'); if (!dE || !aE) return;
    const iS = sc === 'solved' || !!st.solved, dk = st.consultDock || { kind: 'IDLE' }, iTS = cm?.hintDockMode === 'two_state';
    if (iS || sn.deskPhase === DP.PAUSED_CURTAIN) { dE.hidden = true; dE.dataset.dockState = 'IDLE'; return; }
    const cp = isCompDock();
    const mnt = (ds, kk, bd, sb, btns, pf = '') => {
      dE.hidden = false; dE.dataset.dockState = ds; T('consult-kicker', kk);
      const bE = G('consult-body');
      if (bE) { if (cp && pf) { bE.textContent = ''; bE.append(E('strong', 'consult-inline-prefix', `${pf}: `), doc.createTextNode(bd)); } else bE.textContent = bd; }
      H('consult-sub', !sb); if (sb) T('consult-sub', sb);
      const hf = !!(doc.activeElement && aE.contains(doc.activeElement));
      aE.textContent = '';
      for (const [lb, cl, fn] of btns) { const b = E('button', `keycap keycap-sm ${cl}`.trim(), lb); b.type = 'button'; b.addEventListener('click', () => { uKcp('consult'); fn(); }); aE.append(b); }
      if (hf) tryFocus(Q(aE, 'button'));
      syncOvCue();
    };
    if (dk.kind === 'HINT_A' && sn.deskPhase === DP.HINT_INSPECT_B && iTS) { dE.hidden = true; dE.dataset.dockState = 'HINT_B'; return; }
    if (pKind(st, 'hint_pure_newsprint')) {
      const c = st.pendingConfirmation;
      return mnt('HINT_A', 'SMART HINT · PURE NEWSPRINT', c.message || 'Smart Hint forfeits Clean Ink & Pure Newsprint seals.', '', [
        [c.confirmLabel || 'Show Hint', 'btn-primary-sm', () => (act.confirmHint ? act.confirmHint() : act.confirmPendingEdition?.())],
        [c.keepLabel || c.cancelLabel || 'Keep Pure', '', () => (act.cancelHint ? act.cancelHint() : act.dismissConsult?.())],
      ], 'Hint');
    }
    if (pKind(st, 'proofread_pure_newsprint')) {
      const c = st.pendingConfirmation;
      return mnt('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', c.message, '', [[c.confirmLabel || 'Check Board Now', 'btn-primary-sm', () => act.confirmProofread?.()], [c.cancelLabel || 'Keep Solving', '', () => act.cancelProofread?.()]], 'Proofread');
    }
    if (pKind(st, 'rewind_clean')) {
      const c = st.pendingConfirmation;
      return mnt('PROOFREAD_ERRORS', 'CONFIRM REWIND', c.message || 'Rewind to the last clean snapshot? Newer entries can still be restored with Undo.', '', [[c.confirmLabel || 'Rewind to Last Clean', 'keycap-danger', () => act.confirmRewind?.()], [c.cancelLabel || 'Keep Solving', '', () => act.cancelRewind?.()]], 'Rewind');
    }
    if (dk.kind === 'IDLE') {
      if (ow && (!iTS || we)) mnt('ONBOARDING_WHISPER', ow.kicker || 'PRESS NOTE', ow.text, '', [['Got It', '', () => { we = false; act.dismissConsult?.(); }]], ow.kicker || 'Note');
      else { dE.hidden = true; dE.dataset.dockState = 'IDLE'; }
      return;
    }
    if (dk.kind === 'HINT_A' && dk.hint) {
      const h = dk.hint;
      if (h.kind === 'stage0' || (dk.stage ?? 1) === 0) {
        const pL = (cp && h.applyWaivesSeals) ? 'Auto-Prune' : (h.applyLabel || 'Repair Notes');
        const bs = h.stage0Kind === 'stale_notes'
          ? [[pL, 'btn-primary-sm', () => act.applyHint?.({ stage0Repair: true })], ...(h.cells?.length ? [['Focus Stale Cell', '', () => act.focusStaleCell?.(h.cells[0])]] : []), ['Dismiss', '', () => act.dismissConsult?.()]]
          : (h.isContradiction ? [['Jump to Clash', 'btn-primary-sm', () => act.jumpToFirstClash?.()], ['Proofread Board', '', () => act.proofread?.()]]
            : (h.stage0Kind === 'no_logical_step' ? [['Proofread Board', 'btn-primary-sm', () => act.proofread?.()], ...(st.undoDepth > 0 ? [['Undo Last Move', '', () => act.dispatchControl?.('undo')]] : []), ['Continue', '', () => act.dismissConsult?.()]] : [['Continue', '', () => act.dismissConsult?.()]]));
        const sN = h.stage0Kind === 'stale_notes' && st.prefs?.pureNewsprint
          ? (cp ? 'Auto-prune waives seals; clear manually to keep.' : 'Automated note pruning assists this issue and forfeits Clean Ink & Pure Newsprint seals. Clear stale marks manually or via Undo to keep both seals intact.')
          : (cp ? 'Clean Ink stays intact if fixed manually.' : 'Diagnostic only — Clean Ink stays intact if resolved manually or via Undo.');
        return mnt('HINT_A', 'COPY-EDITOR DIAGNOSTIC', h.summary || '', cp ? sN : (h.detail ? `${h.detail} ${sN}` : sN), bs, h.isContradiction ? 'Conflict' : 'Diagnostic');
      }
      const s2 = (dk.stage ?? 1) >= 2, pn = st.prefs?.pureNewsprint ? ' and Pure Newsprint' : '';
      const sub = cp ? (st.prefs?.pureNewsprint ? 'Clean Ink & Pure waived.' : 'Clean Ink waived.')
        : (s2 ? `Applying this step inscribes the deduction on your sheet. Clean Ink${pn} seal waived for this edition.` : `Nudge recorded — Clean Ink${pn} seal waived for this edition.`);
      const sec = iTS ? ['Let Me Try', '', () => act.collapseHintToPad?.()] : ['Dismiss', '', () => act.dismissConsult?.()];
      return mnt('HINT_A', `SMART HINT · ${h.techniqueLabel || 'DEDUCTION'}`, s2 ? (h.stage2?.explainText || h.stage1?.nudgeText || '') : (h.stage1?.nudgeText || ''), sub, [s2 ? [h.stage3?.applyLabel || 'Apply Step', 'btn-primary-sm', () => act.applyHint?.({ fromUi: true })] : ['Explain Why', 'btn-primary-sm', () => act.advanceHint?.()], sec], h.techniqueLabel || 'Hint');
    }
    if (dk.kind === 'PROOFREAD_ERRORS') {
      const n = dk.wrongCells?.length || 0, sh = cp || cm?.breakpoint === BP.MOBILE_PORTRAIT;
      return mnt('PROOFREAD_ERRORS', 'EDITORIAL PROOFREAD', `${n} ${n === 1 ? 'square does' : 'squares do'} not match the press proof. Marked with copper proofread carets.`, '', [
        [sh ? 'Clear Errors' : 'Clear Marked Errors', 'btn-primary-sm', () => act.clearMarkedErrors?.()],
        [sh ? 'Rewind Clean' : 'Rewind to Last Clean', '', () => act.rewindToLastClean?.({ confirmed: false })],
        [sh ? 'Keep Going' : 'Keep Working', '', () => act.dismissConsult?.()],
      ], 'Proofread');
    }
    if (dk.kind === 'PROOFREAD_CLEAN') return mnt('PROOFREAD_CLEAN', 'EDITORIAL PROOFREAD', 'Proofread Clean — every entered digit matches the edition key so far.', '', [['Continue', '', () => act.dismissConsult?.()]], 'Proofread');
    if (dk.kind === 'BOARD_FULL_CONFLICT') return mnt('BOARD_FULL_CONFLICT', 'DUPLICATE ON SHEET', 'All 81 squares are filled, but duplicate digits remain in at least one house.', '', [['Jump to Clash', 'btn-primary-sm', () => act.jumpToFirstClash?.()], ['Proofread Board', '', () => act.proofread?.()]], 'Duplicate');
  }

  function renderTray(st, sn, sc) {
    const iS = sc === 'solved' || !!st.solved, iP = sc === 'paused' || sn.deskPhase === DP.PAUSED_CURTAIN, bp = cm?.breakpoint;
    const shKT = iS && !uim?.getState?.().victoryPose?.beat1Active, pen = !!sn.pencilMode;
    root.dataset.pencilMode = `${pen}`; if (dc) dc.dataset.pencilMode = `${pen}`;
    const aSt = !iS && (bp === BP.DESKTOP_WIDE || bp === BP.DESKTOP_TWO_COL || ((cm?.spareH ?? 0) >= 24 && bp !== BP.MOBILE_LANDSCAPE));
    const noK = isTouchOrNoSingleKey(st, cm, win), lV = noK ? 'Tap' : 'Click', rC = noK ? '(tap digit again to release)' : '(Esc to release)';
    const wsp = !aSt ? '' : (sn.digitFirstLocked > 0
      ? (pen ? `Notes · Digit ${sn.digitFirstLocked} Locked · ${lV} squares to toggle note ${rC}` : `Digit ${sn.digitFirstLocked} Locked · ${lV} squares to inscribe ${rC}`)
      : (pen ? 'Pencil Notes Active · Digits jot 3×3 candidates' : (st.prefs.pureNewsprint ? 'Pure Newsprint · Manual highlights & counts' : '')));
    H('whisper-strip', !wsp); if (wsp) T('whisper-strip-text', wsp);

    const dkK = st.consultDock?.kind || 'IDLE', shG = !iS && !!G('consult-dock')?.hidden && bp === BP.DESKTOP_WIDE;
    H('desk-colophon-note', !shG);
    if (shG) {
      const gC = Q(G('desk-colophon-note'), '.colophon-note-copy');
      if (gC) gC.textContent = formatDeskGuideCopy(st.prefs, !!win?.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);
      const sdl = G('desk-status-dl');
      if (sdl) {
        const rs = [
          ['Edition', st.isIntroSeed ? 'Alpha Primer' : (EDITION_TITLES[st.tier] || TL[st.tier] || 'Morning Edition')],
          ['Seal', st.restarted ? 'Restarted' : (st.pureNewsprintEligible ? 'Pure Newsprint' : (st.cleanInkEligible ? 'Clean Ink' : 'Assisted'))],
          ['Checks', st.prefs.pureNewsprint ? 'Pure Manual' : (st.prefs.conflictFirst ? 'Conflict-First' : 'Quiet')],
        ];
        if (st.relaxedTouched) rs.push(['Pacing', 'Relaxed']);
        if (isVeinMode(st.mode)) rs.push(['Alpha Fault', `${st.veinProgress}/9`]);
        sdl.textContent = ''; for (const [k, v] of rs) sdl.append(E('dt', '', k), E('dd', 'tabular', v));
      }
    }

    if (dc) {
      const aCC = (dkK === 'HINT_A' && sn.deskPhase === DP.HINT_INSPECT_A) || (dkK === 'IDLE' && !!ow && we)
        || dkK === 'PROOFREAD_ERRORS' || dkK === 'PROOFREAD_CLEAN' || dkK === 'BOARD_FULL_CONFLICT'
        || pKind(st, 'hint_pure_newsprint') || pKind(st, 'proofread_pure_newsprint') || pKind(st, 'rewind_clean');
      dc.hidden = shKT || (!iS && aCC && cm?.hintDockMode === 'two_state');
      const lp = fsm.getLongPressState(), dep = sn.depressedControl;
      const sD = (sn.selectedCell >= 0 && sn.selectedCell < CELL_COUNT) ? (st.grid?.[sn.selectedCell] | 0) : 0;
      for (let d = 1; d <= 9; d++) {
        const b = cb.get(`digit:${d}`); if (!b) continue;
        const inf = st.digitPad?.[d - 1] || { remaining: 9, overCount: 0, overCountBadge: '', conflictUnderline: false, retired: false, showCount: true };
        const lk = sn.digitFirstLocked === d;
        b.removeAttribute('disabled');
        b.classList.toggle('keycap--retired', !!inf.retired); b.classList.toggle('keycap--over', inf.overCount > 0);
        b.classList.toggle('keycap--conflict', !!inf.conflictUnderline); b.classList.toggle('is-depressed', !!(dep && dep.controlId === 'digit' && dep.digit === d));
        b.dataset.retired = `${!!inf.retired}`; b.dataset.locked = `${lk}`;
        b.dataset.activeMatch = `${!lk && !iS && !iP && !st.prefs.pureNewsprint && sD === d}`; P(b, lk);
        const rm = Q(b, '.digit-rem'); if (rm) rm.textContent = !inf.showCount ? '' : (inf.overCountBadge || (inf.retired ? '✓' : `${inf.remaining}`));
        const ch = Q(b, '.digit-charge'); if (ch) ch.style.transform = `scaleX(${((lp.active && lp.digit === d && lp.activeBar) ? lp.charge : 0).toFixed(3)})`;
        SA(b, 'aria-label', `Digit ${d}${lk ? ', locked' : ''}${inf.retired ? ', all 9 placed' : (inf.overCount > 0 ? `, ${inf.overCount} over` : (inf.showCount ? `, ${inf.remaining} remaining` : ''))}`);
      }
      for (const [k, dis] of [['undo', st.undoDepth <= 0], ['redo', st.redoDepth <= 0]]) { const b = cb.get(k); if (b) { b.disabled = dis; b.classList.toggle('is-disabled', dis); } }
      const pnB = cb.get('pencil'); if (pnB) { P(pnB, pen); pnB.dataset.rung2Pulse = `${r2P && !pen}`; }
      P(cb.get('hint'), sn.hintStage >= 1);
      const khM = getKbdHintsForPrefs(st.prefs);
      for (const [id] of ACTION_BUTTON_DEFS) { const kh = Q(cb.get(id), '.kbd-hint'); if (kh) { const ch = khM[id] || ''; kh.textContent = ch; kh.hidden = !ch; } }
    }

    H('keepsake-tray', !shKT);
    if (!shKT) { H('keepsake-share-slip', true); H('keepsake-confirm-slip', true); }
    else {
      const iL = bp === BP.MOBILE_LANDSCAPE, iW = bp === BP.DESKTOP_WIDE || bp === BP.DESKTOP_TWO_COL, shC = showKsCert(cm);
      const aOk = !art?.getStatus?.().artDisabled && root.dataset.forcedColors !== 'true', cE = G('keepsake-certificate');
      if (cE) { cE.hidden = !shC; cE.classList.toggle('is-compact', shC && !iW); }
      const iV = isVeinMode(st.mode), lKs = iV ? st.ledgers?.vein : st.ledgers?.classic;
      if (shC) {
        const dl = G('keepsake-ledger-dl');
        if (dl) {
          const tV = st.relaxedTouched ? 'Relaxed' : formatTimerClock(st.elapsedMs), sV = lKs?.currentStreak > 0 ? `${lKs.currentStreak}-Day Streak` : `${lKs?.totalSolves || 1} Solved`;
          const rs = iW ? [['Time', tV], ['Seal', getSealSummaryLabel(st)], ['Edition', `${iV ? 'Vein' : 'Classic'} · ${TL[st.tier] || 'Easy'}`], ...(iV ? [['Alpha Fault', '9/9 Complete']] : []), ['Record', sV]]
            : [['Time', tV], ['Seal', getSealSummaryLabel(st)], ['Record', sV], ...(iV ? [['Vein', '9/9']] : [])];
          dl.textContent = ''; for (const [k, v] of rs) dl.append(E('dt', '', k), E('dd', 'tabular', v));
        }
      }
      const sls = G('keepsake-seals-row');
      if (sls) {
        sls.textContent = '';
        if (iL) sls.append(E('span', 'seal-pill', getSealSummaryLabel(st)));
        if (iV && !shC) sls.append(E('span', 'seal-pill is-vein', 'Alpha Fault 9/9'));
        if (st.activeClipCount >= PRESS_CLIPPINGS.length) sls.append(E('span', 'seal-pill', 'Complete Press Morgue · 28/28'));
        if (lKs?.currentStreak > 0 && !shC) sls.append(E('span', 'seal-pill', `${lKs.currentStreak}-Day Streak`));
        sls.hidden = !sls.childNodes.length;
      }
      const cl = getNewlyUnlockedClippingId(st), cR = cl !== null ? getClippingById(cl) : null, iPR = isPracticeReplayState(st), tE = G('keepsake-clip-thumb');
      if (tE) {
        const src = ((iW || (cm?.spareH || 0) >= 220) && aOk && !!cR && !iPR) ? art?.getAssetSrc?.(BK[cR.beat] || 'clip-geology') : null;
        if (!src) tE.hidden = true;
        else if (tE.getAttribute('src') === src && tE.complete && tE.naturalWidth > 0) tE.hidden = false;
        else { tE.hidden = true; const rv = () => { if (tE.getAttribute('src') === src) tE.hidden = false; }; tE.onload = rv; tE.onerror = () => { tE.hidden = true; }; tE.src = src; if (tE.complete && tE.naturalWidth > 0) rv(); }
      }
      if (iPR) { T('keepsake-clip-kicker', 'PRACTICE REPLAY · RECORD PRESERVED'); T('keepsake-clip-title', 'Practice Replay · Official Record Preserved — View Edition Ledger'); }
      else if (cR) { T('keepsake-clip-kicker', `NEW PRESS CLIPPING #${String(cl).padStart(2, '0')} · ${cR.eraStamp}`); T('keepsake-clip-title', cR.headline); }
      else if (st.activeClipCount >= PRESS_CLIPPINGS.length) { T('keepsake-clip-kicker', 'COMPLETE PRESS MORGUE · 28/28'); T('keepsake-clip-title', 'Complete Press Morgue · 28/28 — Master Archivist'); }
      else { T('keepsake-clip-kicker', `PRESS CLIPPINGS · ${st.activeClipCount}/${PRESS_CLIPPINGS.length} COLLECTED`); T('keepsake-clip-title', 'Open Press Clippings & Edition Ledger'); }
      const nA = resolveKeepsakeNextAction(st); T('keepsake-next-label', nA.label);
      const nI = Q(G('keepsake-next-btn'), 'svg'); if (nI) { SA(Q(nI, 'use'), 'href', nA.isVein ? '#ic-vein-9dot' : '#ic-classic-grid'); nI.classList.toggle('icon-vein', nA.isVein); }
      syncOvSlip('keepsake', pKind(st, 'overwrite_slot') && G('drawer-editions')?.hidden !== false ? st.pendingConfirmation : null);
      if (!G('keepsake-share-slip')?.hidden && G('keepsake-share-text')) G('keepsake-share-text').value = buildOfflineShareCard(st);
    }

    const iDF = !!(sn.drawerAutoPaused && !sn.explicitPaused), curE = G('pause-curtain');
    if (curE) curE.dataset.foldReason = iDF ? 'drawer' : 'pause';
    H('pause-curtain', !iP || sc === 'cover'); T('pause-subtitle', iDF ? 'Close panel to return to your sheet' : 'Clock paused · board concealed');
    P(G('pause-sfx-toggle'), st.prefs.sfxEnabled); P(G('pause-music-toggle'), st.prefs.musicEnabled); P(G('pause-lamp-toggle'), st.prefs.theme === 'night_lamp');
  }

  function renderEditions(st) {
    if (G('drawer-editions')?.hidden) return;
    const iV = aEdM === 'vein';
    P(G('ed-mode-classic'), !iV); P(G('ed-mode-vein'), iV);
    T('ed-vein-summary', iV ? '9 chamfered sage squares form one extra 1–9 group' : 'Pure 9×9 logic — every row, column, and 3×3 box holds 1–9');
    syncOvSlip('editions', pKind(st, 'overwrite_slot') ? st.pendingConfirmation : null);
    const sE = G('editions-slots');
    if (sE) {
      sE.textContent = '';
      ['Desk Edition 1 · Classic', 'Desk Edition 2 · Thermal Vein', 'Desk Edition 3 · Free / Primer'].forEach((fb, i) => {
        const s = st.slots?.[i], b = E('button', 'keycap slot-btn'), mt = E('span', 'slot-meta');
        b.type = 'button'; b.disabled = !s; P(b, st.activeSlotIndex === i);
        mt.append(E('span', 'slot-title', s ? s.label : fb), E('span', 'slot-sub tabular', s ? (s.solved ? 'Solved · 81/81' : `${s.filledCount}/81${s.isStaleDate ? ' · Prior day' : ''}`) : 'Available'));
        b.append(mt); b.addEventListener('click', () => { if (s) { uKcp('editions_slot'); act.switchSlot?.(i); } }); sE.append(b);
      });
    }
    const dn = new Set(getTodayCompletedTiers(st, aEdM)), ft = getFeaturedTierForDate(st.todayDateKey);
    T('ed-daily-heading', `${formatDateShort(st.todayDateKey)} ${iV ? 'Thermal Vein' : 'Classic'} · ${dn.size}/4 Sweep`);
    const fT = (id, iD) => {
      const bx = G(id); if (!bx) return; bx.textContent = '';
      for (const tr of DAILY_TIERS) {
        const b = E('button', 'keycap'); b.type = 'button';
        b.append(doc.createTextNode(iD ? `${TL[tr]}${tr === ft ? ' ★' : ''}` : `Free ${TL[tr]}`));
        if (iD && dn.has(tr)) { b.dataset.solved = 'true'; const ck = E('span', iV ? 'tier-solved-badge is-vein' : 'tier-solved-badge', '✓'); SA(ck, 'aria-label', 'Solved'); b.append(ck); }
        if (iD) P(b, !!st.puzzleInstanceId && st.dateKey === st.todayDateKey && st.mode === aEdM && st.tier === tr);
        b.addEventListener('click', () => { uKcp('editions_tier'); (iD ? act.openDailyEdition : act.openFreeEdition)?.(aEdM, tr); });
        bx.append(b);
      }
    };
    fT('ed-daily-tiers', true); fT('ed-free-tiers', false);
  }

  function renderFN() {
    const dg = G('field-note-diagram'); if (!dg) return;
    const br = ALPHA_BRIDGES[aBr] || ALPHA_BRIDGES.r1, bS = new Set(br.cells);
    dg.textContent = '';
    for (let i = 0; i < CELL_COUNT; i++) {
      const sq = E('div', 'fn-cell'), inL = br.lineKind === 'row' ? CELL_ROW[i] === br.lineIdx : CELL_COL[i] === br.lineIdx;
      if (bS.has(i)) { sq.classList.add('is-bridge'); sq.textContent = '×'; } else if (IS_VEIN_CELL[i]) { sq.classList.add('is-vein'); sq.textContent = '•'; } else if (inL) sq.classList.add('is-line');
      dg.append(sq);
    }
    T('field-note-caption', br.caption);
    for (const b of QA(doc, '.bridge-btn')) P(b, b.dataset.bridge === aBr);
  }

  function renderReader(st) {
    const rd = G('scrapbook-reader'); if (!rd) return;
    if (!selCl) { rd.hidden = true; return; }
    const unl = (st.unlockedClippings || []).includes(selCl), cR = getClippingById(selCl), bM = getBeatMeta(cR ? cR.beat : 1);
    rd.hidden = false; rd.textContent = ''; if (!cR) return;
    const hd = E('div', 'clip-reader-head');
    hd.append(E('span', 'clip-era', `${unl ? '' : 'Press Clipping '}#${String(cR.id).padStart(2, '0')} · ${cR.eraStamp}`));
    if (cR.isLegend) hd.append(E('span', 'legend-stamp', '[LOCAL LEGEND]'));
    if (unl) {
      art?.mountBeatWoodcut?.(rd, cR.beat, { label: '', cropPos: cR.cropPos, cropScale: cR.cropScale, floatSide: cR.floatSide });
      rd.append(hd, E('h4', 'clip-reader-title', cR.headline), E('p', 'clip-reader-body', cR.body), E('p', 'clip-reader-source', `Source: ${cR.sourceLabel}`));
    } else {
      const rw = E('div', 'slip-actions'), bk = E('button', 'keycap keycap-sm', 'Return to Desk');
      bk.type = 'button'; bk.dataset.act = 'closeDrawer'; rw.append(bk);
      rd.append(hd, E('p', 'clip-morgue-stub', formatLockedMorgueStub(cR, bM)), rw);
    }
  }

  function renderPressroom(st, sc) {
    if (G('drawer-pressroom')?.hidden) return;
    const p = st.prefs;
    for (const [id, v] of [['qs-sfx-toggle', p.sfxEnabled], ['qs-music-toggle', p.musicEnabled], ['qs-lamp-toggle', p.theme === 'night_lamp'], ['set-relaxed', p.relaxedDefault], ['set-pure', p.pureNewsprint], ['set-conflict', p.conflictFirst], ['set-autocheck', p.autoCheck], ['set-direct-desk', p.openDirectToDesk], ['set-hc', p.highContrast], ['set-largeprint', p.largePrint], ['set-singlekey', p.singleKeyShortcuts]]) SW(G(id), v);
    H('set-relaxed-active-note', !(st.relaxedTouched && !p.relaxedDefault && !st.solved && st.puzzleInstanceId));
    const hI = !!st.puzzleInstanceId, rB = G('set-btn-restart');
    if (rB) { rB.disabled = !hI; rB.hidden = !hI; }
    if (!hI) H('set-restart-confirm', true);

    for (const [sId, vId, rw, en, dt] of [['qs-sfx-slider', 'qs-sfx-val', p.sfxVolume ?? .75, p.sfxEnabled, dSx], ['qs-music-slider', 'qs-music-val', p.musicVolume ?? .4, p.musicEnabled, dMu]]) {
      const pc = Math.round((dt !== null ? dt : rw) * 100), sl = G(sId);
      if (sl && doc.activeElement !== sl) sl.value = `${pc}`;
      if (sl?.parentElement) sl.parentElement.dataset.muted = `${!en}`;
      T(vId, `${pc}%`);
    }

    const tc = st.saveStatus?.tabConflict, wm = tc ? tc.message : st.saveStatus?.bannerMessage;
    H('pressroom-wire-banner', !wm);
    if (wm) {
      T('pressroom-wire-text', tc ? 'This edition was updated in another browser tab. Choose which draft to keep.' : wm);
      const wr = G('pressroom-wire-actions');
      if (wr) {
        wr.textContent = '';
        if (tc) for (const [ch, lb, cl] of [['load_latest', 'Load Latest', 'btn-primary-sm'], ['keep_local', 'Keep Local', '']]) {
          const b = E('button', `keycap keycap-sm ${cl}`.trim(), lb); b.type = 'button';
          b.addEventListener('click', () => { uKcp('pressroom_conflict'); act.resolveTabConflict?.(ch); }); wr.append(b);
        }
      }
    }

    const prD = G('drawer-pressroom'); if (prD) prD.dataset.activeTab = apTab;
    for (const id of ['settings', 'scrapbook', 'colophon']) { const tb = G(`tab-${id}`), sel = apTab === id; if (tb) { SA(tb, 'aria-selected', `${sel}`); tb.tabIndex = sel ? 0 : -1; } H(`panel-${id}`, !sel); }
    for (const sg of QA(G('panel-settings'), '.seg-btn[data-pref]')) P(sg, p[sg.dataset.pref] === sg.dataset.val);

    if (apTab === 'scrapbook') {
      H('scrapbook-back-row', !(sc === 'solved' || st.solved)); T('scrapbook-count-badge', `${st.activeClipCount} / ${PRESS_CLIPPINGS.length}`);
      for (const fb of QA(G('scrapbook-filters'), '.chip-filter')) { const sel = fb.dataset.beat === asB; SA(fb, 'aria-selected', `${sel}`); fb.tabIndex = sel ? 0 : -1; }
      SA(G('scrapbook-panel'), 'aria-labelledby', `sb-tab-${asB}`);
      const sE = G('scrapbook-beat-seals');
      if (sE) {
        const bS = getCompletedBeatSeals(st.unlockedClippings), aC = st.activeClipCount >= PRESS_CLIPPINGS.length;
        sE.textContent = ''; sE.hidden = !bS.length && !aC;
        for (const s of bS) sE.append(E('span', 'beat-seal-chip', s.sealName));
        if (aC) sE.append(E('span', 'beat-seal-chip is-complete', 'Complete Press Morgue · 28/28'));
      }
      const gE = G('scrapbook-grid');
      if (gE) {
        const uS = new Set(st.unlockedClippings || []), rS = new Set(st.readClippings || []);
        gE.textContent = '';
        for (const cR of PRESS_CLIPPINGS) {
          const id = cR.id, bM = CLIPPING_BEATS[cR.beat - 1];
          if (asB !== 'all' && `${cR.beat}` !== asB) continue;
          const ok = uS.has(id), un = ok && !rS.has(id), c = E('button', `keycap clip-card ${ok ? 'is-unlocked' : 'is-locked'}${selCl === id ? ' is-selected' : ''}`);
          c.type = 'button'; c.dataset.clipId = `${id}`; c.dataset.deckle = `${cR.deckleIdx}`; c.dataset.cant = `${cR.cantDeg}`;
          c.style.setProperty('--clip-cant', `${cR.cantDeg}deg`);
          const pp = E('span', `clip-card-paper clip-deckle-${cR.deckleIdx}${cR.deckleMirror ? ' is-mirrored' : ''}`), eR = E('span', 'clip-era-row');
          eR.append(E('span', 'clip-era', ok ? `#${String(id).padStart(2, '0')} · ${cR.eraStamp}` : cR.eraStamp));
          if (un) eR.append(E('span', 'clip-unread-tag', 'NEW'));
          pp.append(eR, E('span', 'clip-headline', ok ? cR.headline : `${bM.shortTitle} · #${String(id).padStart(2, '0')}`));
          if (ok && cR.isLegend) pp.append(E('span', 'legend-stamp', '[LOCAL LEGEND]'));
          c.append(pp);
          c.addEventListener('click', () => {
            uKcp('scrapbook_card'); selCl = id;
            for (const o of QA(gE, '.clip-card.is-selected')) o.classList.remove('is-selected');
            c.classList.add('is-selected');
            if (ok && !rS.has(id)) { rS.add(id); Q(c, '.clip-unread-tag')?.remove(); act.markClippingRead?.(id); }
            renderReader(gs.getState()); scrollReader();
            const nm = `#${String(id).padStart(2, '0')}`;
            announce('polite', ok ? `Clipping ${nm}: ${cR.headline}` : `Clipping ${nm} locked. ${formatLockedMorgueStub(cR, bM)}`);
          });
          gE.append(c);
        }
      }
      renderReader(st);
      for (const [dId, ld, mk] of [['ledger-classic-stats', st.ledgers?.classic, 'classic'], ['ledger-vein-stats', st.ledgers?.vein, 'vein']]) {
        const dl = G(dId); if (!dl || !ld) continue; dl.textContent = '';
        for (const [k, v] of [["Today's Sweep", `${getTodayCompletedTiers(st, mk).length}/4`], ['Editions Solved', `${ld.totalSolves || 0}`], ['Current Streak', `${ld.currentStreak || 0} d`], ['Best Streak', `${ld.bestStreak || 0} d`], ['Clean Ink Seals', `${ld.cleanInkSolves || 0}`], ['Pure Newsprint', `${ld.pureNewsprintSolves || 0}`], ...DAILY_TIERS.map((t) => [`Best ${TL[t]}`, ld.bestTimesMs?.[t] ? formatTimerClock(ld.bestTimesMs[t]) : '—'])]) dl.append(E('dt', '', k), E('dd', 'tabular', v));
      }
    } else if (apTab === 'colophon') {
      renderFN();
      const hM = st.activeClipCount >= PRESS_CLIPPINGS.length; H('colophon-archivist-seal', !hM);
      const aOk = !art?.getStatus?.().artDisabled && root.dataset.forcedColors !== 'true', sI = G('archivist-seal-img'), sS = Q(G('colophon-archivist-seal'), '.archivist-seal-svg');
      if (sS) sS.hidden = !!(hM && aOk && sI && !sI.hidden);
    }
  }

  function cmtSl(k, sId, pK) {
    const sl = G(sId), dt = k === 'sfx' ? dSx : dMu; if (!sl || dt === null) return;
    if (k === 'sfx') dSx = null; else dMu = null;
    (act.onPatchPrefs || act.setPrefs)?.({ [pK]: Number(sl.value) / 100 });
  }

  function openDrawerUi(name, op = null) {
    clearToast();
    const cd = op || (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
    if (!cd?.closest?.('.broadsheet-drawer') || !dOpen) dOpen = cd;
    const iE = name === 'editions';
    if (iE) aEdM = isVeinMode(gs.getState().mode) ? 'vein' : 'classic';
    if (name === 'scrapbook' || name === 'ledgers') apTab = 'scrapbook';
    else if (name === 'colophon') apTab = 'colophon';
    else if (name === 'settings' || name === 'pressroom') apTab = 'settings';
    H('drawer-backdrop', false); H('drawer-editions', !iE); H('drawer-pressroom', iE);
    uim?.trackMicroTransition?.(`drawer_open_${name}`, 160); render();
    tryFocus(getFocusableIn(G(iE ? 'drawer-editions' : 'drawer-pressroom'))[0]);
    if (name === 'ledgers') scrollInto(G('scrapbook-ledgers-section') || G('ledger-classic-stats'), 'start');
    else if (name === 'scrapbook' && selCl) scrollReader();
  }

  function closeDrawerUi() {
    clearToast(); pPt = null; cmtSl('sfx', 'qs-sfx-slider', 'sfxVolume'); cmtSl('music', 'qs-music-slider', 'musicVolume');
    for (const id of ['drawer-backdrop', 'drawer-editions', 'drawer-pressroom', 'preview-pure-slip', 'preview-autocheck-slip', 'set-restart-confirm', 'set-clear-step1', 'set-clear-step2']) H(id, true);
    const sn = fsm.getSnapshot(); syncFocus(lScr, sn);
    const op = dOpen; dOpen = null;
    if (!tryFocus(op)) { if (sn.deskPhase === DP.PAUSED_CURTAIN && lScr !== 'cover') tryFocus(G('btn-resume')); else if (lScr === 'cover') tryFocus(G('cover-primary-cta')); else focusActiveCell(); }
  }

  function render(expSc) {
    const st = gs.getState(), sn = fsm.getSnapshot(), sc = expSc || lScr || st.screen || 'cover';
    if (sc !== lScr) clearToast();
    lScr = sc; const ic = sc === 'cover';
    H('front-cover', !ic); H('broadsheet-desk', ic);
    applyThemeAttrs(st.prefs, { reducedMotion: sn.reducedMotion, motionPref: sn.motionPref, forcedColors: root.dataset.forcedColors === 'true', woodcutInvert: root.dataset.forcedColors === 'true' ? (root.dataset.woodcutInvert === 'true') : (st.prefs.theme === 'night_lamp') });
    if (ic) renderCover(st); else { renderHeaders(st, sn, sc); renderGridA11y(st, sn); renderDock(st, sn, sc); renderTray(st, sn, sc); }
    if (!sn.activeDrawer) { if (!G('drawer-backdrop')?.hidden) closeDrawerUi(); }
    else { const iE = sn.activeDrawer === 'editions'; H('drawer-backdrop', false); H('drawer-editions', !iE); H('drawer-pressroom', iE); if (iE) renderEditions(st); else renderPressroom(st, sc); }
    syncArt(sc, st, sn); syncFocus(sc, sn);
  }

  const kdB = G('btn-kbd-disclosure');
  if (kdB && G('kbd-settings-body')) { const ic = !!win?.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches; SA(kdB, 'aria-expanded', `${!ic}`); H('kbd-settings-body', ic); }

  const clns = [];
  const on = (t, ev, fn) => { if (t?.addEventListener) { t.addEventListener(ev, fn); clns.push(() => t.removeEventListener(ev, fn)); } };
  const gKs = (fn) => { if (fsm.isKeepsakeCtaArmed()) fn(); };
  on(Q(doc, '.skip-link'), 'click', (ev) => { ev.preventDefault(); if (lScr === 'cover') tryFocus(G('cover-primary-cta')); else focusActiveCell(); });

  const selTab = (t) => { apTab = t || 'settings'; if (apTab === 'scrapbook') au?.enterScrapbookReprise?.(); else if (act.enterPauseMuffle) act.enterPauseMuffle(); else au?.enterPauseMuffle?.(); render(); };
  on(Q(G('consult-dock'), '.consult-prose-scroll'), 'scroll', syncOvCue);

  on(G('app-shell'), 'click', (ev) => {
    const sg = ev.target.closest?.('.seg-btn[data-pref]'); if (sg) { uKcp('seg_pref'); act.setPrefs?.({ [sg.dataset.pref]: sg.dataset.val }); return; }
    const fl = ev.target.closest?.('.chip-filter[data-beat]'); if (fl) { uKcp('scrapbook_filter'); asB = fl.dataset.beat || 'all'; render(); return; }
    const br = ev.target.closest?.('.bridge-btn[data-bridge]'); if (br) { uKcp('field_note_bridge'); aBr = br.dataset.bridge || 'r1'; renderFN(); return; }
    const tg = ev.target.closest?.('[data-act]'); if (!tg || tg.disabled) return;
    const a = tg.dataset.act, ag = tg.dataset.arg;
    if (a !== 'toggleTheme') uKcp(a);
    const mp = {
      ackCoverWire: () => { cWd = true; render(); },
      startPrimary: () => act.startPrimaryFromCover?.(), startFeatured: () => act.startFeaturedFromCover?.(tg), startVein: () => act.startVeinFromCover?.(tg),
      togglePref: () => act.togglePref?.(ag), toggleTheme: () => act.toggleTheme?.({ tugLamp: true }),
      openDrawer: () => act.openDrawer?.(ag, tg), closeDrawer: () => act.closeDrawer?.(),
      openBridges: () => { act.openDrawer?.('colophon', tg); scrollInto(G('field-note-diagram')?.closest?.('section') || G('field-note-diagram'), 'start'); tryFocus(Q(doc, '#panel-colophon .bridge-btn[aria-pressed="true"]') || Q(doc, '#panel-colophon .bridge-btn')); },
      pause: () => act.pause?.(), resume: () => act.resume?.(), goToCover: () => { act.closeDrawer?.(); act.goToCover?.(); },
      reopenHint: () => act.reopenHintFromSwap?.(), dismissSwap: () => { we = false; act.dismissConsult?.(); },
      showEl: () => { H(ag, false); if (ag in SLIP_RETURN_FOCUS) tryFocus(getFocusableIn(G(ag))[0]); }, hideEl: () => closeSlip(ag),
      confirmRestart: () => { H('pause-restart-confirm', true); H('set-restart-confirm', true); act.closeDrawer?.(); act.restart?.(); },
      keepsakeClip: () => gKs(() => { const st = gs.getState(), cl = getNewlyUnlockedClippingId(st); if (cl !== null && !isPracticeReplayState(st)) { selCl = cl; asB = 'all'; act.markClippingRead?.(cl); act.openDrawer?.('scrapbook', tg); } else act.openDrawer?.('ledgers', tg); }),
      jumpLedgers: () => { scrollInto(G('scrapbook-ledgers-section') || G('ledger-classic-stats'), 'start'); announce('polite', 'Jumped to Separated Edition Ledgers'); },
      keepsakeNext: () => gKs(() => act.startNextFromKeepsake?.()), keepsakeNew: () => gKs(() => act.openDrawer?.('editions', tg)),
      keepsakeShare: () => gKs(() => { const s = G('keepsake-share-slip'), tx = G('keepsake-share-text'); if (tx) tx.value = buildOfflineShareCard(gs.getState()); if (s) { if (s.hidden) s.hidden = false; else closeSlip('keepsake-share-slip'); } }),
      selectShare: () => { G('keepsake-share-text')?.focus(); G('keepsake-share-text')?.select(); },
      copyShare: () => {
        const tx = G('keepsake-share-text')?.value || buildOfflineShareCard(gs.getState());
        if (win?.navigator?.clipboard?.writeText) win.navigator.clipboard.writeText(tx).then(() => showToast('Proof card copied')).catch(() => { G('keepsake-share-text')?.select(); showToast('Press Ctrl+C to copy'); });
        else { G('keepsake-share-text')?.select(); showToast('Select and copy proof card text'); }
      },
      setEdMode: () => { aEdM = ag === 'vein' ? 'vein' : 'classic'; render(); },
      cancelPending: () => act.cancelPendingEdition?.(), confirmPending: () => act.confirmPendingEdition?.(), openIntroAlpha: () => act.openIntroAlpha?.(),
      setTab: () => selTab(ag),
      requestPure: () => {
        const st = gs.getState(), nv = !st.prefs.pureNewsprint;
        if (st.firstMoveArmed && !st.solved) { pPt = nv; T('preview-pure-text', nv ? 'Turning Pure Newsprint ON mid-solve bakes current notes; Pure seal requires Move-0 (both Hint and Check waive honor seals).' : 'Turning Pure Newsprint OFF restores highlights & counts and forfeits Pure seal.'); H('preview-pure-slip', false); tryFocus(getFocusableIn(G('preview-pure-slip'))[0]); }
        else act.setPrefs?.({ pureNewsprint: nv });
      },
      cancelPure: () => closeSlip('preview-pure-slip'),
      confirmPure: () => { const t = pPt; closeSlip('preview-pure-slip'); if (t !== null) act.setPrefs?.({ pureNewsprint: t }); },
      requestAutoCheck: () => { if (!gs.getState().prefs.autoCheck) { H('preview-autocheck-slip', false); tryFocus(getFocusableIn(G('preview-autocheck-slip'))[0]); } else act.setPrefs?.({ autoCheck: false }); },
      confirmAutoCheck: () => { closeSlip('preview-autocheck-slip'); act.setPrefs?.({ pureNewsprint: false, autoCheck: true }); },
      toggleKbd: () => { const op = tg.getAttribute('aria-expanded') === 'true'; SA(tg, 'aria-expanded', `${!op}`); H('kbd-settings-body', op); },
      clearStep1: () => { H('set-clear-step1', false); H('set-clear-step2', true); tryFocus(getFocusableIn(G('set-clear-step1'))[0]); },
      clearStep2: () => { H('set-clear-step1', true); H('set-clear-step2', false); tryFocus(getFocusableIn(G('set-clear-step2'))[0]); },
      confirmClearAll: () => { selCl = null; asB = 'all'; H('set-clear-step2', true); act.clearAllData?.(); },
    };
    mp[a]?.();
  });

  const bindTabs = (el, pick) => on(el, 'keydown', (ev) => {
    const ts = Array.from(QA(el, '[role="tab"]')), i = ts.indexOf(doc.activeElement); if (i < 0 || !ts.length) return;
    const ni = ev.key === 'ArrowRight' ? (i + 1) % ts.length : (ev.key === 'ArrowLeft' ? (i - 1 + ts.length) % ts.length : (ev.key === 'Home' ? 0 : (ev.key === 'End' ? ts.length - 1 : -1)));
    if (ni >= 0) { ev.preventDefault(); pick(ts[ni]); tryFocus(ts[ni]); }
  });
  bindTabs(G('pressroom-tabs') || Q(doc, '.pressroom-tabs'), (t) => { uKcp('pressroom_tab'); selTab(t.dataset.arg || 'settings'); });
  bindTabs(G('scrapbook-filters'), (t) => { asB = t.dataset.beat || 'all'; render(); });

  for (const [k, sId, vId, pK] of [['sfx', 'qs-sfx-slider', 'qs-sfx-val', 'sfxVolume'], ['music', 'qs-music-slider', 'qs-music-val', 'musicVolume']]) {
    const sl = G(sId);
    on(sl, 'input', () => {
      const v = Number(sl.value) / 100; T(vId, `${Math.round(v * 100)}%`);
      if (k === 'sfx') dSx = v; else dMu = v;
      if (act.previewAudioVolume) act.previewAudioVolume(k, v); else if (k === 'sfx') au?.setSfxVolume?.(v); else au?.setMusicVolume?.(v);
    });
    for (const en of ['change', 'pointerup', 'blur']) on(sl, en, () => cmtSl(k, sId, pK));
  }

  const bPos = (ev) => { const r = go.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  on(go, 'pointerdown', (ev) => {
    if (ev.button > 0) return;
    if (we) { we = false; act.dismissConsult?.(); }
    if (fsm.getSnapshot().deskPhase === DP.VICTORY_RIBBON_SETTLE) { act.skipVictory?.(); return; }
    const cB = ev.target.closest?.('.grid-cell');
    const r = fsm.boardPointerDown({ pointerId: ev.pointerId, ...bPos(ev), cell: cB ? Number(cB.dataset.cell) : undefined, pointerType: ev.pointerType || 'touch', metrics: cm });
    if (r?.ok) { try { go.setPointerCapture(ev.pointerId); } catch {} act.onBoardInteraction?.(r); }
  });
  on(go, 'pointermove', (ev) => { const r = fsm.boardPointerMove({ pointerId: ev.pointerId, ...bPos(ev), metrics: cm }); if (r?.gliding) act.onBoardInteraction?.(r); });
  on(go, 'pointerup', (ev) => { const r = fsm.boardPointerUp({ pointerId: ev.pointerId, ...bPos(ev), metrics: cm }); if (r?.ok || r?.reason === 'peer_blocked') act.onBoardInteraction?.(r); });
  on(go, 'pointercancel', (ev) => fsm.boardPointerCancel({ pointerId: ev.pointerId }));

  function actCellKbd(c) {
    const sn = fsm.getSnapshot(), st = gs.getState();
    fsm.selectCell(c, { source: 'user', toggleDeselect: false });
    if (sn.digitFirstLocked > 0) act.onBoardInteraction?.(fsm.executeDigitOnCell(c, sn.digitFirstLocked));
    else { announce('polite', formatCellAriaLabel(c, st, (st.grid[c] | 0) > 0 ? 0 : gs.getVisibleNotes(c), hintSpot(st))); act.onBoardInteraction?.({ selectedCell: c }); }
    tryFocus(cells[c]);
  }
  on(go, 'click', (ev) => { if (ev.detail === 0 && !fsm.shouldIgnoreSyntheticClick()) { const cB = ev.target.closest?.('.grid-cell'); if (cB) actCellKbd(Number(cB.dataset.cell)); } });

  on(dc, 'pointerdown', (ev) => {
    if (ev.button > 0) return;
    const b = ev.target.closest?.('[data-ctrl]'); if (!b || b.disabled) return;
    const cid = b.dataset.ctrl, d = cid === 'digit' ? Number(b.dataset.digit) : 0;
    const r = fsm.controlsPointerDown({ pointerId: ev.pointerId, controlId: cid, digit: d, x: ev.clientX, y: ev.clientY, pointerType: ev.pointerType || 'touch' });
    if (r?.ok) { aCR = b.getBoundingClientRect(); try { b.setPointerCapture(ev.pointerId); } catch {} if (cid === 'digit') startHC(); render(); }
  });
  on(dc, 'pointermove', (ev) => {
    const ins = !!(aCR && ev.clientX >= aCR.left - 8 && ev.clientX <= aCR.right + 8 && ev.clientY >= aCR.top - 8 && ev.clientY <= aCR.bottom + 8);
    if (fsm.controlsPointerMove({ pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, insideButton: ins })?.cancelledBySlop) { aCR = null; stopHC(); render(); }
  });
  on(dc, 'pointerup', (ev) => {
    aCR = null; stopHC();
    const r = fsm.controlsPointerUp({ pointerId: ev.pointerId });
    if ((!r?.ok && r?.reason !== 'peer_blocked') || r.cancelledBySlop) { render(); return; }
    if (r.action === 'control_tap') act.dispatchControl?.(r.controlId); else act.onBoardInteraction?.(r);
  });
  on(dc, 'pointercancel', (ev) => { aCR = null; stopHC(); fsm.controlsPointerCancel({ pointerId: ev.pointerId }); render(); });
  on(win, 'blur', () => { aCR = null; stopHC(); });
  on(dc, 'click', (ev) => {
    if (ev.detail !== 0 || fsm.shouldIgnoreSyntheticClick()) return;
    const b = ev.target.closest?.('[data-ctrl]'); if (!b || b.disabled) return;
    if (b.dataset.ctrl === 'digit') act.onBoardInteraction?.(fsm.tapDigitPad(Number(b.dataset.digit))); else act.dispatchControl?.(b.dataset.ctrl);
  });

  const isEdT = (el) => !!(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || el.closest?.('[contenteditable="true"]')));
  const mMap = { Shift: 'shift', Control: 'ctrl', Meta: 'meta', Alt: 'alt' };
  on(doc, 'keydown', (ev) => {
    if (mMap[ev.key]) fsm.setModifier(mMap[ev.key], true);
    const sn = fsm.getSnapshot(), st = gs.getState();
    const md = sn.activeDrawer === 'editions' ? G('drawer-editions') : (sn.activeDrawer ? G('drawer-pressroom') : (!G('pause-curtain')?.hidden ? G('pause-curtain') : null));
    if (md && ev.key === 'Tab') {
      const its = getFocusableIn(md);
      if (its.length) {
        if (ev.shiftKey && doc.activeElement === its[0]) { ev.preventDefault(); its[its.length - 1].focus(); return; }
        if (!ev.shiftKey && doc.activeElement === its[its.length - 1]) { ev.preventDefault(); its[0].focus(); return; }
      }
    }
    const cB = ev.target?.closest?.('.grid-cell') || null;
    const cmd = resolveDeskKeyCommand(ev, {
      keyboardPreset: st.prefs.keyboardPreset || 'standard', singleKeyShortcuts: st.prefs.singleKeyShortcuts !== false,
      screen: lScr, activeDrawer: sn.activeDrawer, paused: sn.deskPhase === DP.PAUSED_CURTAIN,
      canSkipVictory: sn.deskPhase === DP.VICTORY_RIBBON_SETTLE, isEditable: isEdT(ev.target), onGridCell: !!cB,
    });
    if (!cmd) return;
    ev.preventDefault();
    if (cmd.type === 'escape') {
      if (!G('pause-restart-confirm')?.hidden) { closeSlip('pause-restart-confirm'); return; }
      if (sn.activeDrawer === 'editions' && !G('editions-confirm-slip')?.hidden) { act.cancelPendingEdition?.(); return; }
      if (sn.activeDrawer && sn.activeDrawer !== 'editions') { for (const sid of ['preview-pure-slip', 'preview-autocheck-slip', 'set-restart-confirm', 'set-clear-step1', 'set-clear-step2']) if (!G(sid)?.hidden) { closeSlip(sid); return; } }
      if (sn.activeDrawer) { act.closeDrawer?.(); return; }
      if (!G('cover-confirm-slip')?.hidden || !G('keepsake-confirm-slip')?.hidden) { act.cancelPendingEdition?.(); return; }
      if (sn.deskPhase === DP.PAUSED_CURTAIN && sn.explicitPaused) { act.resume?.(); return; }
      if (!G('keepsake-share-slip')?.hidden) { closeSlip('keepsake-share-slip'); return; }
      if (ow && st.consultDock?.kind === 'IDLE') { we = false; act.dismissConsult?.(); focusActiveCell(); return; }
      if (pKind(st, 'hint_pure_newsprint')) { (act.cancelHint || act.dismissConsult)?.(); focusActiveCell(); return; }
      if (pKind(st, 'proofread_pure_newsprint')) { act.cancelProofread?.(); focusActiveCell(); return; }
      if (pKind(st, 'rewind_clean')) { act.cancelRewind?.(); focusActiveCell(); return; }
      const dK = st.consultDock?.kind;
      if (dK === 'PROOFREAD_ERRORS' || dK === 'PROOFREAD_CLEAN' || dK === 'BOARD_FULL_CONFLICT') { act.dismissConsult?.(); focusActiveCell(); return; }
      const esc = fsm.handleEscape(); if (esc?.ok) act.onEscapeHandled?.(esc); return;
    }
    if (cmd.type === 'resume') return void act.resume?.();
    if (cmd.type === 'skip_victory') return void act.skipVictory?.();
    if (cmd.type === 'grid_activate') return void actCellKbd(Number(cB.dataset.cell));
    if (cmd.type === 'nav') {
      const cur = sn.selectedCell >= 0 ? sn.selectedCell : rov, r0 = CELL_ROW[cur], c0 = CELL_COL[cur];
      let r = r0, c = c0;
      if (cmd.home) { c = 0; if (cmd.toBoard) r = 0; } else if (cmd.end) { c = BOARD_SIZE - 1; if (cmd.toBoard) r = BOARD_SIZE - 1; }
      else {
        r = Math.max(0, Math.min(BOARD_SIZE - 1, r0 + cmd.dr)); c = Math.max(0, Math.min(BOARD_SIZE - 1, c0 + cmd.dc));
        if (r === r0 && c === c0) { au?.playCue?.('sfx_cell_select', { cell: cur, col: c, edgeDetent: true }); cells[cur]?.focus({ preventScroll: true }); return; }
      }
      const nx = r * BOARD_SIZE + c; fsm.selectCell(nx, { source: 'user', toggleDeselect: false }); cells[nx]?.focus({ preventScroll: true }); act.onBoardInteraction?.({ selectedCell: nx }); return;
    }
    if (cmd.type === 'digit') {
      const r = (cmd.viaShift && sn.selectedCell >= 0) ? fsm.executeDigitOnCell(sn.selectedCell, cmd.digit, { viaShift: true }) : fsm.tapDigitPad(cmd.digit, { viaShift: cmd.viaShift });
      return void act.onBoardInteraction?.(r);
    }
    if (['erase', 'undo', 'redo', 'pencil', 'hint', 'proofread'].includes(cmd.type)) return void act.dispatchControl?.(cmd.type);
    if (cmd.type === 'lock_digit') { fsm.toggleDigitLock(); act.onBoardInteraction?.({}); return; }
    if (cmd.type === 'pause') return void act.pause?.();
    if (cmd.type === 'mute') return void act.toggleMute?.();
    if (cmd.type === 'help') return void act.openDrawer?.('colophon', doc.activeElement);
  });
  on(doc, 'keyup', (ev) => { if (mMap[ev.key]) fsm.setModifier(mMap[ev.key], false); });

  return {
    render, syncLayout, applyThemeAttrs, probeForcedColors, syncZoomTier, getZoomTier: () => zT,
    announce, resetAnnouncer: () => lAnn.reset(), getAnnouncerStats: () => lAnn.getStats(),
    showToast, clearToast, openDrawerUi, closeDrawerUi, syncVictoryCeremony, focusActiveCell,
    setOnboardingWhisper(w) { ow = w ? { ...w } : null; we = false; render(); },
    getOnboardingWhisper: () => (ow ? { ...ow } : null),
    expandOnboardingWhisper(op = true) { we = !!op && !!ow; render(); },
    setRung2Pulse(a) { r2P = !!a; render(); },
    getCellButtons: () => cells,
    getControlButtonsOrder: () => (dc ? Array.from(QA(dc, '[data-ctrl]')).map((b) => (b.dataset.ctrl === 'digit' ? `digit:${b.dataset.digit}` : b.dataset.ctrl)) : []),
    dispose() { stopHC(); lAnn.dispose(); fcPr?.remove?.(); fcPr = null; if (tTmr) clearTimeout(tTmr); for (const fn of clns) fn(); clns.length = 0; },
  };
}
