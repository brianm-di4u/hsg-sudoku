import { bindPortalScores } from './portal-scores.js';
// Layer 6: Broadsheet UI Controller.

import { PALETTES } from '../core/config.js';
import { HOUSES, BOARD_SIZE, CELL_COL, CELL_COUNT, CELL_ROW, IS_VEIN_CELL, M_ALPHA_BRIDGES, M_ALPHA_CENTER_CELL, isVeinMode } from '../core/houses.js';
import { DAILY_TIERS, EDITION_TITLES, formatDateShort, formatDatelineShort, getAlmanacIssueMeta, getFeaturedTierForDate } from '../core/daily.js';
import { CLIPPING_BEATS, PRESS_CLIPPINGS, getBeatMeta, getClippingById } from '../data/clippings.js';
import { BEAT_WOODCUT_KEYS } from '../render/art-loader.js';
import { BREAKPOINTS } from '../render/layout-metrics.js';
import { DESK_PHASES } from '../render/motion-fsm.js';

const F = Object.freeze, BP = BREAKPOINTS, DP = DESK_PHASES;
const TL = F({ easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' });
const TC = F({ easy: 'Easy', medium: 'Med', hard: 'Hard', expert: 'Exp' });

const MP = ['medium', 'hard', 'expert'];
export const COMPLETE_ARCHIVE_LABEL = 'Complete Press Morgue (Archive) · 28/28';

const BCAP = F({
  r1: 'Row 2 shares two Thermal Vein squares (Row 2, Columns 2 & 6). A digit confined to both clears Row 2 or the remaining 7 Vein squares.',
  r7: 'Row 8 shares two Thermal Vein squares (Row 8, Columns 4 & 8). Candidates locked to this bridge clear Row 8 or the Thermal Vein.',
  c1: 'Column 2 intersects the Alpha Fault at Column 2, Rows 2 & 7, forming a vertical Vein-to-Column pointing bridge.',
  c7: 'Column 8 intersects the Alpha Fault at Column 8, Rows 3 & 8, mirroring Column 2 across the 180-degree symmetric fault line.',
});

const abM = {};
for (const b of M_ALPHA_BRIDGES) abM[b.id] = F({ label: `${b.label} Bridge`, cells: b.cells, lineKind: b.kind, lineIdx: b.unitIndex, caption: BCAP[b.id] || '' });
export const ALPHA_BRIDGES = F(abM);

function issueRules(st, slot) {
  const p = st.prefs || {}, rules = slot?.rules || p;
  return [
    (slot ? rules.relaxed : p.relaxedDefault) ? 'Relaxed' : 'Timed',
    rules.pureNewsprint ? 'Pure Newsprint' : rules.autoCheck ? 'Auto-Check' : 'Standard',
    p.conflictFirst ? 'Conflict-First' : 'Quiet',
  ].join(' · ');
}

function retained(st, action) {
  if (action.kind === 'intro') return st.slots?.[2]?.isIntroSeed && st.slots[2];
  if (action.kind === 'daily') return st.slots?.find(s => s?.dateKey === st.todayDateKey && s?.mode === action.mode && s.tier === action.tier);
}

export function findUnfinishedDraftSlot(st) {
  const sl = st?.slots; if (!Array.isArray(sl)) return null;
  const ac = Number.isInteger(st.activeSlotIndex) ? st.activeSlotIndex : -1;
  const ord = ac >= 0 && ac < sl.length ? [ac] : [];
  for (let i = 0; i < sl.length; i++) if (i !== ac) ord.push(i);
  for (const idx of ord) { const s = sl[idx]; if (s?.hasDraft) return { index: idx, slot: s }; }
  return null;
}

export function getTodayCompletedTiers(st, mode = 'classic') {
  const m = isVeinMode(mode) ? 'vein' : 'classic', mp = st?.ledgers?.[m]?.dailyCompleted?.[st?.todayDateKey];
  return Array.isArray(mp) ? mp.filter((t) => DAILY_TIERS.includes(t)) : (mp && typeof mp === 'object' ? DAILY_TIERS.filter((t) => !!mp[t]) : []);
}

export function resolveNextUnsolvedDailyTier(st, mode = 'classic') {
  const ft = getFeaturedTierForDate(st.todayDateKey), dn = new Set(getTodayCompletedTiers(st, mode));
  return nextDaily(ft, dn);
}

function nextDaily(featured, completed) {
  for (const tier of [featured, ...DAILY_TIERS]) {
    if (!completed.has(tier)) return { tier, allSolvedToday: false };
  }
  return { tier: featured, allSolvedToday: true };
}

function hasStretchFeature(st, tier) {
  return !hasMidPlus(st) && (tier === 'hard' || tier === 'expert');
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
  if (hasStretchFeature(st, ft) && !dn.has('medium')) return { tier: 'medium', allSolvedToday: false, steppedToMedium: true };
  return { ...nextDaily(ft, dn), steppedToMedium: false };
}

const totSol = (st) => (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
const veinSolves = st => st?.ledgers?.vein?.veinSolves || st?.ledgers?.vein?.totalSolves || 0;

function lastMode(st) {
  if (st?.puzzleInstanceId) return isVeinMode(st.mode) ? 'vein' : 'classic';
  const cS = st?.ledgers?.classic?.totalSolves || 0, vS = veinSolves(st);
  if (vS > 0 && cS === 0) return 'vein';
  const cD = st?.ledgers?.classic?.lastCompletedDateKey || '', vD = st?.ledgers?.vein?.lastCompletedDateKey || '';
  return (vS > 0 && vD && (!cD || vD > cD)) ? 'vein' : 'classic';
}

export function resolveCoverPrimaryAction(st) {
  const action = coverChoice(st);
  const slot = action.kind === 'continue_slot' ? st.slots[action.slotIndex] : retained(st, action);
  if (slot) action.label += ' · ' + issueRules(st, slot);
  return action;
}

function coverChoice(st) {
  const dr = findUnfinishedDraftSlot(st);
  if (dr) return { kind: 'continue_slot', slotIndex: dr.index, mode: dr.slot.mode, tier: dr.slot.tier, label: `Continue · ${dr.slot.label} (${dr.slot.filledCount}/81)` };
  const tot = totSol(st);
  const vS = veinSolves(st);
  if (tot === 0) return { kind: 'daily', mode: 'classic', tier: 'easy', label: "Start Here · Today's Easy Classic" };
  const cD = new Set(getTodayCompletedTiers(st, 'classic')), vD = new Set(getTodayCompletedTiers(st, 'vein'));
  if (vS === 0 && cD.size > 0) return { kind: 'intro', mode: 'vein', tier: 'easy', label: 'Start Alpha Fault Primer (Intro Vein)' };
  const ft = getFeaturedTierForDate(st.todayDateKey), tg = hasStretchFeature(st, ft) ? 'medium' : ft;
  if (!cD.has(tg)) return { kind: 'daily', mode: 'classic', tier: tg, label: `Today's ${TL[tg]} Classic` };
  if (!vD.has(tg)) return { kind: 'daily', mode: 'vein', tier: tg, label: `Today's ${TL[tg]} Thermal Vein` };
  const pm = lastMode(st), am = pm === 'vein' ? 'classic' : 'vein';
  for (const m of [pm, am]) {
    const pk = pickDailyTierForPlayer(st, m);
    if (!pk.allSolvedToday) return { kind: 'daily', mode: m, tier: pk.tier, label: `Sweep ${(m === 'vein' ? vD : cD).size}/4 · ${TL[pk.tier]} ${m === 'vein' ? 'Vein' : 'Classic'}` };
  }
  return { kind: 'free', mode: pm, tier: tg, label: `Fresh Free ${TL[tg]} ${pm === 'vein' ? 'Thermal Vein' : 'Classic'}` };
}

const cSig = (a) => (!a ? '' : (a.kind === 'intro' ? 'intro' : `${a.kind}:${a.mode}:${a.tier}`));

function pkByp(st, m, ex, opt = false) {
  const iv = m === 'vein', ft = getFeaturedTierForDate(st.todayDateKey), dn = new Set(getTodayCompletedTiers(st, m));
  const mk = (k, t, l) => ({ kind: k, mode: m, tier: t, isVein: iv, label: l });
  if (opt && hasStretchFeature(st, ft) && !dn.has(ft)) {
    const o = mk('daily', ft, iv ? `Featured Vein: ${TL[ft]}` : `Today's Featured: ${TL[ft]}`);
    if (cSig(o) !== ex) return o;
  }
  for (const t of [ft, ...DAILY_TIERS]) {
    if (dn.has(t)) continue;
    const c = mk('daily', t, iv ? `Thermal Vein (${TL[t]})` : `${TL[t]} Classic`);
    if (cSig(c) !== ex) return c;
  }
  const fr = mk('free', ft, iv ? 'Fresh Free Vein' : 'Fresh Free Classic');
  return cSig(fr) !== ex ? fr : null;
}

export function resolveCoverBypassActions(st, pr = resolveCoverPrimaryAction(st)) {
  const pS = cSig(pr);
  const tot = totSol(st);
  const vS = veinSolves(st);
  const ft = getFeaturedTierForDate(st.todayDateKey), cP = pickDailyTierForPlayer(st, 'classic'), vP = pickDailyTierForPlayer(st, 'vein');
  const mk = (k, m, t, l) => ({ kind: k, mode: m, tier: t, isVein: m === 'vein', label: l });
  const inA = mk('intro', 'vein', 'easy', 'Alpha Fault Primer');
  const vSl = mk(vP.allSolvedToday ? 'free' : 'daily', 'vein', vP.tier, `${vP.allSolvedToday ? 'Fresh Free Vein' : 'Thermal Vein'} (${TL[vP.tier]})`);
  const cSl = mk(cP.allSolvedToday ? 'free' : 'daily', 'classic', cP.tier, `${cP.allSolvedToday ? 'Fresh Free' : 'Classic'} (${TL[cP.tier]})`);
  const cDay = mk(cP.allSolvedToday ? 'free' : 'daily', 'classic', cP.tier, `${cP.allSolvedToday ? 'Fresh Free' : "Today's"} ${TL[cP.tier]} Classic`);
  const fA = mk('daily', 'classic', ft, `Today's Featured: ${TL[ft]}`);
  if (pr.kind === 'continue_slot') {
    const ds = st.slots?.[pr.slotIndex];
    if (vS === 0) {
      if (ds?.isIntroSeed) return { slot1: cDay, slot2: null };
      const sk = (pr.mode === 'classic' && pr.tier === ft && ds?.dateKey === st.todayDateKey) || getTodayCompletedTiers(st, 'classic').includes(ft);
      return { slot1: sk ? null : fA, slot2: inA };
    }
    return isVeinMode(pr.mode) ? { slot1: cSl, slot2: null } : { slot1: null, slot2: vSl };
  }
  if (tot === 0) return { slot1: ft === 'easy' ? mk('daily', 'classic', 'medium', 'Medium Classic') : fA, slot2: inA };
  if (vS === 0) {
    if (pr.kind === 'intro') {
      const s2 = cP.steppedToMedium && !getTodayCompletedTiers(st, 'classic').includes(ft) ? fA : pkByp(st, 'classic', cSig(cDay));
      return { slot1: cDay, slot2: s2 };
    }
    return { slot1: pkByp(st, 'classic', pS, true), slot2: inA };
  }
  return isVeinMode(pr.mode) ? { slot1: cSl, slot2: pkByp(st, 'vein', pS, true) } : { slot1: pkByp(st, 'classic', pS, true), slot2: vSl };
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
  const nm = cm === 'vein' ? 'classic' : 'vein', niv = nm === 'vein', vS = veinSolves(st);
  if (niv && vS === 0) return { kind: 'intro', mode: 'vein', tier: 'easy', isVein: true, label: 'Try Alpha Primer' };
  const np = pickDailyTierForPlayer(st, nm); if (!np.allSolvedToday) return dA(nm, np);
  const sp = pickDailyTierForPlayer(st, cm); if (!sp.allSolvedToday) return dA(cm, sp);
  return { kind: 'free', mode: nm, tier: np.tier, isVein: niv, label: niv ? 'Fresh Free Vein' : 'Fresh Free Classic' };
}

const D9 = ['digit:1', 'digit:2', 'digit:3', 'digit:4', 'digit:5', 'digit:6', 'digit:7', 'digit:8', 'digit:9'];
const A5 = ['undo', 'redo', 'pencil', 'hint', 'proofread'];
export const CONTROLS_ORDER = F({
  desktop_landscape: F([...D9, 'undo', 'redo', 'erase', 'pencil', 'hint', 'proofread']),
  mobile_portrait: F([...A5, ...D9, 'erase']),
  tablet_portrait: F([...D9, 'erase', ...A5]),
});

const ACTION_BUTTON_DEFS = F([
  ['undo', 'Undo', '', 'Undo', ''],
  ['redo', 'Redo', '', 'Redo', ''],
  ['erase', 'Erase', '', 'Erase', 'keycap-erase'],
  ['pencil', 'Notes', '', 'Pencil notes', ''],
  ['hint', 'Hint', '', 'Smart Hint', ''],
  ['proofread', 'Proofread', 'Check', 'Editorial Proofread', ''],
]);

const KBD_MAPS = F({
  standard: F({ undo: 'Z', redo: 'Y', erase: '⌫', pencil: 'N', hint: 'H', proofread: 'C' }),
  wasd: F({ undo: 'R', redo: 'T', erase: 'E', pencil: 'Q', hint: 'F', proofread: 'G' }),
  arrows_numpad: F({ undo: '−', redo: '', erase: '⌫', pencil: '+', hint: '/', proofread: '' }),
});
const KBD_NO_SK = F({ undo: '', redo: '', erase: '⌫', pencil: '', hint: '', proofread: '' });

export function getKbdHintsForPrefs(pf = {}) {
  const p = pf?.keyboardPreset || 'standard', b = KBD_MAPS[p] || KBD_MAPS.standard;
  return pf?.singleKeyShortcuts === false ? (p === 'arrows_numpad' ? b : KBD_NO_SK) : b;
}

export function getNotesKeyLabel(pf = {}) {
  return getKbdHintsForPrefs(pf).pencil ?? KBD_MAPS.standard.pencil;
}

const LOCK_PROMPT = 'Select a filled square to lock its digit.';
const NO_LOCK = 'Cell-First uses no locks.';

function lockGuide(prefs) {
  if (prefs.inputStyle === 'cell_first') return NO_LOCK;
  if (prefs.singleKeyShortcuts === false) return 'Single-Key Shortcuts off.';
  return `Select a filled square and press ${prefs.keyboardPreset === 'wasd' ? 'X' : 'L'} to pin.`;
}

export function formatDeskGuideCopy(pf = {}, t = false) {
  const sy = pf?.inputStyle || 'smart', p = pf?.keyboardPreset || 'standard';
  const sk = !t && pf?.singleKeyShortcuts !== false, vb = t ? 'Tap' : 'Click';
  const nv = !sk ? `${vb} any square` : (p === 'wasd' ? 'Use WASD or click a square' : (p === 'arrows_numpad' ? 'Use Arrows or click a square' : 'Click any square'));
  const nm = t ? ', then tap a digit' : (p === 'arrows_numpad' && sk ? ' and press Numpad 1–9' : ' and press 1–9');
  const nc = t ? 'Tap Notes for pencil marks.' : (sk ? `Press ${getNotesKeyLabel(pf)} for pencil notes.` : 'Click Notes or hold Shift+1–9 for pencil marks.');
  const entry = sy === 'digit_first' ? `${vb} a digit to pin. Repeat to release.` : nv + nm + '.';
  const hold = sy === 'smart' ? ' Hold a tray digit to pin.' : '';
  const shortcut = sk && sy !== 'cell_first' && p !== 'arrows_numpad' ? ' ' + lockGuide(pf) : '';
  return `${entry}${hold}${shortcut} ${nc}`;
}

const SLIP_RETURN_FOCUS = F({
  'preview-relaxed-slip': 'set-relaxed', 'preview-pure-slip': 'set-pure', 'preview-autocheck-slip': 'set-autocheck', 'set-restart-confirm': 'set-btn-restart',
  'set-clear-step1': 'set-btn-clear-all', 'set-clear-step2': 'set-btn-clear-all', 'pause-restart-confirm': 'pause-btn-restart', 'keepsake-share-slip': 'keepsake-share-btn',
});

export function getControlsOrderForBreakpoint(bp) {
  return bp === BP.MOBILE_PORTRAIT ? CONTROLS_ORDER.mobile_portrait : (bp === BP.TABLET_PORTRAIT ? CONTROLS_ORDER.tablet_portrait : CONTROLS_ORDER.desktop_landscape);
}

export function formatTimerClock(ms) {
  const sc = Math.max(0, Math.floor((+ms || 0) / 1000)), h = Math.floor(sc / 3600), m = Math.floor((sc % 3600) / 60), s = sc % 60;
  const s2 = s < 10 ? `0${s}` : `${s}`;
  return h > 0 ? `${h}:${m < 10 ? `0${m}` : m}:${s2}` : `${m}:${s2}`;
}

export function getCraftSealLabel(st) {
  return st?.practiceReplay ? 'Practice Replay' : (st?.restarted ? 'Restarted Edition' : (st?.pureNewsprintEligible ? 'Pure Newsprint' : (st?.cleanInkEligible ? 'Clean Ink' : 'Assisted')));
}

export function getSealSummaryLabel(st) {
  if (st?.practiceReplay) return 'Practice Replay';
  const r = !!st?.relaxedTouched;
  if (st?.restarted) return r ? 'Restarted · Relaxed' : 'Restarted Edition';
  if (st?.pureNewsprintEligible) return r ? 'Pure Newsprint · Relaxed' : 'Pure Newsprint';
  if (st?.cleanInkEligible) return r ? 'Clean Ink · Relaxed' : 'Clean Ink';
  return r ? 'Relaxed · Assisted' : 'Assisted';
}

export function encodePressProofGrid(be = null, md = 'classic') {
  const vn = isVeinMode(md), ev = Array.isArray(be) || ArrayBuffer.isView(be) ? be : null, rs = [];
  for (let r = 0; r < 3; r++) {
    const cs = [];
    for (let c = 0; c < 3; c++) { const i = r * 3 + c, v = ev ? (Number(ev[i]) | 0) : 0; cs.push(v >= 2 ? '◪' : (v === 1 ? '◩' : (vn ? (i === 4 ? '◈' : '◆') : '■'))); }
    rs.push(cs.join(' '));
  }
  return rs;
}

const CLIPPING_ORDER = 'Each fresh solve adds one story. The Press chooses the order, so this story may come later.';

export function formatLockedMorgueStub(cl, bm = null) {
  const b = bm || getBeatMeta(cl?.beat || 1);
  return `${cl?.eraStamp || b.shortTitle} · ${b.title} — Complete any fresh edition to clip this story.`;
}

export function getCompletedBeatSeals(ids = []) {
  const s = new Set(ids || []), out = [];
  for (const b of CLIPPING_BEATS) {
    let ok = true;
    for (let id = b.rangeStart; id <= b.rangeEnd; id++) if (!s.has(id)) { ok = false; break; }
    if (ok) out.push({ id: b.id, sealName: b.sealName, shortTitle: b.shortTitle });
  }
  return out;
}

export function formatCompactHintSwapText(dk) {
  const h = dk?.hint; if (!h) return 'Smart Hint active';
  const hs = h.stage1?.houseLabels?.[0] || 'Spotlight';
  if (h.kind === 'stage0' || (dk.stage ?? 1) === 0) return h.isContradiction ? 'Clash detected' : (h.stage0Kind === 'stale_notes' ? 'Stale pencil notes' : 'Diagnostic note');
  if ((dk.stage ?? 1) >= 2) {
    const p = h.placements?.[0];
    if (p && Number.isInteger(p.cell) && p.digit) return `Row ${CELL_ROW[p.cell] + 1}, Col ${CELL_COL[p.cell] + 1} = ${p.digit}`;
    const ed = h.stage2?.eliminatedDigits?.length ? h.stage2.eliminatedDigits.join('/') : (h.eliminations?.[0]?.digits?.join('/') || '');
    if (ed) return `${hs} · Remove ${ed}`;
    const tc = h.stage2?.targetCells?.[0];
    if (Number.isInteger(tc)) return `Row ${CELL_ROW[tc] + 1}, Col ${CELL_COL[tc] + 1} · ${h.techniqueLabel || 'Hint'}`;
  }
  return `${hs} · ${h.techniqueLabel || 'Hint'}`;
}

export function buildOfflineShareCard(st) {
  const vn = isVeinMode(st.mode), dl = st.isIntroSeed ? 'Alpha Fault Primer' : (st.dateKey ? formatDateShort(st.dateKey) : 'Free Issue');
  const tl = (st.activeRules ? st.activeRules.relaxed : st.relaxedTouched) ? 'Relaxed' : formatTimerClock(st.elapsedMs), as = [];
  if ((st.nudgesUsed | 0) > 0) as.push(`Nudges: ${st.nudgesUsed | 0}`);
  if ((st.hintsUsed | 0) > 0) as.push(`Hints: ${st.hintsUsed | 0}`);
  if ((st.proofreadCount | 0) > 0) as.push(`Proofread: ${st.proofreadCount | 0}`);
  if (st.autoCheckUsed) as.push('Auto-Check');
  const unlocated = (as.length || getCraftSealLabel(st) === 'Assisted') && !st.boxEvents?.includes(2);
  const grid = encodePressProofGrid(st.boxEvents, st.mode);
  const key = vn ? 'Key: ◆ Vein Clean · ◈ Hub · ◩ Rubbed · ◪ Assisted' : 'Key: ■ Clean · ◩ Rubbed · ◪ Assisted';
  return [
    `The Central Avenue Press · ${dl}`,
    `${vn ? 'Thermal Vein' : 'Classic'} (${TL[st.tier] || st.tier}) · ${tl} · ${getCraftSealLabel(st)}${as.length ? ` · ${as.join(' · ')}` : ''}`,
    ...(unlocated ? grid.map(row => row.replace(/[■◆◈]/g, '·')) : grid),
    unlocated ? 'Sheet assisted · No box recorded for assistance. ◩ Rubbed' : key,
    'Central Avenue Sudoku · Hot Springs, Ark.',
  ].join('\n');
}

export const LIVE_REGION_THROTTLE_MS = 250;

export function parseCssRgb(str) {
  if (!str || typeof str !== 'string') return null;
  const s = str.trim(), m = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(s);
  if (m) return { r: +m[1], g: +m[2], b: +m[3] };
  const h6 = /^#([0-9a-f]{6})$/i.exec(s);
  if (h6) { const v = parseInt(h6[1], 16); return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 }; }
  const h3 = /^#([0-9a-f]{3})$/i.exec(s);
  return h3 ? { r: parseInt(h3[1][0] + h3[1][0], 16), g: parseInt(h3[1][1] + h3[1][1], 16), b: parseInt(h3[1][2] + h3[1][2], 16) } : null;
}

export function computeRelativeLuminance(rgb) {
  const c = typeof rgb === 'string' ? parseCssRgb(rgb) : rgb; if (!c) return 0;
  const ln = (v) => { const s = Math.max(0, Math.min(255, +v || 0)) / 255; return s <= .04045 ? s / 12.92 : Math.pow((s + .055) / 1.055, 2.4); };
  return .2126 * ln(c.r) + .7152 * ln(c.g) + .0722 * ln(c.b);
}

export function computeWoodcutInvert({ forcedColorsActive = false, osCanvasRgb = null, theme = 'daylight' } = {}) {
  if (forcedColorsActive) { const rgb = typeof osCanvasRgb === 'string' ? parseCssRgb(osCanvasRgb) : osCanvasRgb; if (rgb) return computeRelativeLuminance(rgb) < .5; }
  return theme === 'night_lamp';
}

export function buildForcedColorsCanvasPalette(sys) {
  if (!sys?.canvas || !sys.canvasText) return null;
  const bd = sys.buttonBorder || sys.canvasText, hl = sys.highlight || sys.canvasText, gr = sys.grayText || bd, pl = sys.linkText || sys.canvasText, cv = sys.canvas;
  return {
    cell_bg: cv, cell_hint_spot: cv, cell_vein: cv, cell_peer: cv, cell_vein_peer: cv, cell_match: cv, cell_vein_match: cv, cell_hint_dim: cv, sheet_bg: cv, rm_refusal_fill: cv,
    given_digit: sys.canvasText, player_digit: pl, notes_3x3: sys.canvasText,
    focus_ring: hl, conflict_first: hl, proofread_check: hl, m_alpha_vein_focus: hl, smart_hint_proof: hl, house_sweep_ink: hl, rm_refusal_bar: hl,
    m_alpha_vein: bd, grid_box_rule: bd, grid_hairline: gr, crumb_fill: gr,
  };
}

export function resolveActionBarZoomTier(px = 16) { const n = +px || 16; return n >= 22 ? 'text_only' : (n >= 19 ? 'compact_icon' : 'standard'); }

export function resolveDeskKeyCommand(ev, ctx = {}) {
  if (!ev || ev.isComposing || ev.keyCode === 229) return null;
  const k = String(ev.key || ''), cd = String(ev.code || ''), lo = k.toLowerCase();
  const ct = !!ev.ctrlKey, mt = !!ev.metaKey, al = !!ev.altKey, sh = !!ev.shiftKey, rp = !!ev.repeat, hm = ct || mt || al;
  const pr = ctx.keyboardPreset || 'standard', sk = ctx.singleKeyShortcuts !== false, sc = ctx.screen || 'desk';
  if (k === 'Escape' && !hm) return { type: 'escape' };
  if (ctx.isEditable || ctx.activeDrawer) return null;
  if (ctx.paused) return (!hm && !rp && sk && !sh && lo === 'p') ? { type: 'resume' } : null;
  if (sc === 'solved') return (ctx.canSkipVictory && !hm && !rp && (k === 'Enter' || k === ' ')) ? { type: 'skip_victory' } : null;
  if (sc !== 'desk') return null;
  if (hm) {
    if ((ct || mt) && !al) {
      if (lo === 'z' || cd === 'KeyZ') return { type: sh ? 'redo' : 'undo' };
      if ((lo === 'y' || cd === 'KeyY') && !sh) return { type: 'redo' };
      if (ct && !mt && !sh && (k === 'Home' || k === 'End')) return { type: 'nav', [k === 'Home' ? 'home' : 'end']: true, toBoard: true };
    }
    return null;
  }
  if (sh && cd.startsWith('Numpad')) return null;
  if (ctx.onGridCell && (k === 'Enter' || k === ' ')) return { type: 'grid_activate', key: k };
  const nC = /^Numpad([1-9])$/.exec(cd); if (nC) return { type: 'digit', digit: +nC[1], viaShift: false };
  const ar = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
  if (ar) return { type: 'nav', dr: ar[0], dc: ar[1] };
  if (k === 'Home' || k === 'End') return { type: 'nav', [k === 'Home' ? 'home' : 'end']: true, toBoard: false };
  const dC = /^Digit([1-9])$/.exec(cd); if (dC) return { type: 'digit', digit: +dC[1], viaShift: sh };
  if (!cd && /^[1-9]$/.test(k)) return { type: 'digit', digit: +k, viaShift: sh };
  if (k === 'Backspace' || k === 'Delete' || cd === 'Numpad0' || cd === 'NumpadDecimal' || (!sh && (cd === 'Digit0' || (!cd && k === '0')))) return { type: 'erase' };
  if (pr === 'arrows_numpad') {
    if (cd === 'NumpadAdd' || cd === 'NumpadMultiply') return rp ? null : { type: 'pencil' };
    if (cd === 'NumpadSubtract') return { type: 'undo' };
    if (cd === 'NumpadDivide') return rp ? null : { type: 'hint' };
  }
  if (!sk) return null;
  if (k === '?') return rp ? null : { type: 'help' };
  if (sh) return null;
  const wasd = pr === 'wasd';
  if (wasd) {
    const move = { w: [-1, 0], s: [1, 0], a: [0, -1], d: [0, 1] }[lo];
    if (move) return { type: 'nav', dr: move[0], dc: move[1] };
  }
  const type = (wasd
    ? { q: 'pencil', e: 'erase', r: 'undo', t: 'redo', f: 'hint', g: 'proofread', x: 'lock_digit', p: 'pause', m: 'mute' }
    : { n: 'pencil', z: 'undo', u: 'undo', y: 'redo', h: 'hint', c: 'proofread', l: 'lock_digit', p: 'pause', m: 'mute' })[lo];
  return !type || (rp && !['undo', 'redo', 'erase'].includes(type)) ? null : { type };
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
  const mk = () => ({ le: -Infinity, pd: null, tm: null, ec: 0, tc: 0, lt: '' }), ch = { polite: mk(), assertive: mk() };
  const em = (k, t) => { const s = ch[k], e = getTarget?.(k); if (e) { e.textContent = ''; e.textContent = t; } s.le = nowFn(); s.lt = t; s.ec++; };
  function announce(pol, txt) {
    const k = pol === 'assertive' ? 'assertive' : 'polite', m = String(txt ?? '').trim();
    if (!m) return { emitted: false, throttled: false, channel: k };
    const s = ch[k], el = nowFn() - s.le;
    if (el >= throttleMs) { if (s.tm) { clearTimeoutFn(s.tm); s.tm = null; } s.pd = null; em(k, m); return { emitted: true, throttled: false, channel: k, text: m }; }
    s.pd = m; s.tc++; const w = Math.max(1, throttleMs - el);
    if (!s.tm) { s.tm = setTimeoutFn(() => { s.tm = null; const q = s.pd; s.pd = null; if (q) em(k, q); }, w); s.tm?.unref?.(); }
    return { emitted: false, throttled: true, channel: k, text: m, waitMs: w };
  }
  function reset() { for (const k of ['polite', 'assertive']) { if (ch[k].tm) { clearTimeoutFn(ch[k].tm); ch[k].tm = null; } ch[k].le = -Infinity; ch[k].pd = null; } }
  const sn = (c) => ({ emitCount: c.ec, throttledCount: c.tc, lastText: c.lt, hasPending: c.pd !== null });
  function retract(stale) {
    const s = ch.polite;
    if (stale(s.pd)) { clearTimeoutFn(s.tm); s.pd = s.tm = null; }
    if (stale(s.lt)) {
      const el = getTarget?.('polite');
      if (el?.textContent === s.lt) el.textContent = '';
      s.lt = '';
    }
  }
  const retractClash = () => retract(text => /^Duplicate [1-9]|, Conflict(?: with |$|,)/.test(text));
  return { announce, reset, retract, retractClash, getStats: () => ({ polite: sn(ch.polite), assertive: sn(ch.assertive) }), dispose: reset };
}

const gFoc = (el) => (el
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
      render: noop, discardDocumentInput: noop, syncLayout: noop, applyThemeAttrs: noop, probeForcedColors: () => null,
      syncZoomTier: () => 'standard', getZoomTier: () => 'standard', announce: noop, resetAnnouncer: noop,
      getAnnouncerStats: () => null, showToast: noop, clearToast: noop, openDrawerUi: noop, closeDrawerUi: noop,
      syncVictoryCeremony: noop, focusActiveCell: noop, setOnboardingWhisper: noop, getOnboardingWhisper: () => null,
      expandOnboardingWhisper: noop, setRung2Pulse: noop, getCellButtons: () => [], getControlButtonsOrder: () => [], dispose: noop, closeTopLayer: () => false,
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
  const E = (tg, cl, tx) => {
    const n = doc.createElement(tg);
    if (cl) n.className = cl;
    if (tx !== undefined) n.textContent = tx;
    return n;
  };
  function button(cl, text) {
    const b = E('button', cl, text);
    b.type = 'button';
    return b;
  }
  const Q = (n, s) => n?.querySelector(s), QA = (n, s) => n?.querySelectorAll(s) || [];

  let cm = null, oKey = '', aEdM = 'classic', apTab = 'settings', asB = 'all', selCl = null;
  let aBr = 'r1', dOpen = null, pOpen = null, wExP = false, ackedBannerText = '', lAk = '', pPt = null, pAcSlot = false;
  let tTmr = null, cTmr = null, hRaf = null, aCR = null, ow = null, we = false, r2P = false;
  let lScr = 'cover', rov = 0, lWa = '', zT = 'standard', fcPr = null;
  let lPk = null, lUk = -Infinity, dSx = null, dMu = null;

  const getActRules = (st) => {
    const r = st?.activeRules, p = st?.prefs;
    return { autoCheck: !!(r ? r.autoCheck : p?.autoCheck), pureNewsprint: !!(r ? r.pureNewsprint : p?.pureNewsprint), relaxed: !!(r ? r.relaxed : (st?.puzzleInstanceId ? st.relaxedTouched : p?.relaxedDefault)) };
  };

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
      if (!ic && (spT || (cm?.showLeftGhostCol && root.dataset.compactDesktop !== 'true' && root.dataset.midDesktop !== 'true'))) ids.push('desk-clasp-img');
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
    const pending = lp.activeBar && !lp.locked ? (isRm() ? 1 : lp.charge) : 0;
    for (let d = 1; d <= 9; d++) {
      const bar = Q(cb.get(`digit:${d}`), '.digit-charge');
      if (bar) bar.style.transform = `scaleX(${d === lp.digit ? pending.toFixed(3) : 0})`;
    }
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
        const i = r * BOARD_SIZE + c, b = button('grid-cell');
        SA(b, 'role', 'gridcell'); b.dataset.cell = `${i}`; SA(b, 'aria-colindex', `${c + 1}`); b.tabIndex = i === 0 ? 0 : -1;
        cells[i] = b; rw.append(b);
      }
      fr.append(rw);
    }
    go.textContent = ''; go.append(fr);
  }

  const cb = new Map(), dc = G('desk-controls');
  if (dc) {
    const ps = [];
    const seat = '<span class="key-seat" aria-hidden="true"></span>';
    for (let d = 1; d <= 9; d++) ps.push(`<button type="button" class="keycap keycap-digit" data-ctrl="digit" data-digit="${d}" aria-label="Digit ${d}">${seat}<span class="digit-num tabular">${d}</span><span class="digit-rem tabular">9</span><span class="digit-lock-pin" aria-hidden="true"></span><span class="digit-charge" aria-hidden="true"></span></button>`);
    for (const [id, lb, cp, ar, ex] of ACTION_BUTTON_DEFS) {
      const lbH = cp ? `<span class="act-label act-label-full">${lb}</span><span class="act-label act-label-compact" aria-hidden="true">${cp}</span>` : `<span class="act-label">${lb}</span>`;
      ps.push(`<button type="button" class="keycap keycap-action ${ex}" data-ctrl="${id}" aria-label="${cp ? cp + ' — ' : ''}${ar}"${id === 'pencil' ? ' aria-pressed="false"' : ''}>${seat}<svg class="icon" aria-hidden="true"><use href="#ic-${id}"/></svg>${lbH}<span class="kbd-hint" aria-hidden="true">${KBD_MAPS.standard[id]}</span></button>`);
    }
    dc.innerHTML = ps.join('');
    for (const b of QA(dc, '[data-ctrl]')) cb.set(b.dataset.ctrl === 'digit' ? `digit:${b.dataset.digit}` : b.dataset.ctrl, b);
  }

  const rH = (id, lb, ds, a, ag = '') => `<div class="setting-row"><div class="setting-meta"><span class="setting-label">${lb}</span><span class="setting-desc" id="${id}-desc">${ds}</span></div><button id="${id}" type="button" class="press-switch" role="switch" aria-checked="false" aria-label="${lb}" data-act="${a}"${ag ? ` data-arg="${ag}"` : ''}>OFF</button></div>`;
  const sH = (lb, k, os) => `<div class="setting-block"><span class="setting-label">${lb}</span><div class="segmented-group" role="group" aria-label="${lb}">${os.map(([v, t]) => `<button type="button" class="keycap seg-btn" data-pref="${k}" data-val="${v}" aria-pressed="false">${t}</button>`).join('')}</div></div>`;
  const slH = (id, cl, tx, cL, cA, cAg, oL, oA, oC = '', oI = '') => `<div id="${id}" class="inline-slip ${cl}" hidden><p${id === 'preview-pure-slip' ? ' id="preview-pure-text"' : ''} class="slip-text">${tx}</p><div class="slip-actions"><button type="button" class="keycap keycap-sm" data-act="${cA}"${cAg ? ` data-arg="${cAg}"` : ''}>${cL}</button><button${oI ? ` id="${oI}"` : ''} type="button" class="keycap keycap-sm ${oC}" data-act="${oA}">${oL}</button></div></div>`;

  const sPnl = G('panel-settings');
  if (sPnl) {
    const aN = (id, key) => `<div id="set-${id}-active-note" class="setting-active-note" hidden><span id="set-${id}-active-text"></span><button id="set-${id}-apply-btn" type="button" class="keycap keycap-sm" aria-labelledby="set-${id}-apply-btn set-${id}" aria-describedby="set-${id}-active-text set-${id}-desc" data-act="applySlotRule" data-arg="${key}">Apply to This Issue</button></div>`;
    const sc = (s, h, b) => `<section class="scotch-section" data-section="${s}"><h3 class="section-heading">${h}</h3>${b}</section>`;
    sPnl.innerHTML = [
      sc('edition-solving', 'Edition &amp; Solving', [
        rH('set-relaxed', 'Relaxed (Untimed)', 'Hides clock and urgency. Mid-solve marks Relaxed Edition.', 'togglePref', 'relaxedDefault'), aN('relaxed', 'relaxed'),
        slH('preview-relaxed-slip', 'slip-proofread', 'Switch this issue to Relaxed (Untimed)? Hides the clock and forfeits Best Time for this solve.', 'Keep Timed', 'hideEl', 'preview-relaxed-slip', 'Switch to Relaxed', 'confirmRelaxed'),
        rH('set-pure', 'Pure Newsprint', 'No peer highlights, digit counts, or auto-note cleanup. Hint and Check waive honor seals.', 'requestPure'), aN('pure', 'pureNewsprint'),
        slH('preview-pure-slip', 'slip-proofread', '', 'Cancel', 'cancelPure', '', 'Confirm', 'confirmPure'),
        rH('set-conflict', 'Conflict-First Marks', 'Circles visible duplicates without checking the solution.', 'togglePref', 'conflictFirst'),
        rH('set-autocheck', 'Auto-Check (Spoiler)', 'Compares entries to the key; forfeits Clean Ink.', 'requestAutoCheck'), aN('autocheck', 'autoCheck'),
        slH('preview-autocheck-slip', 'slip-proofread', 'Auto-Check checks entries against the solution key and forfeits Clean Ink & Pure Newsprint.', 'Keep OFF', 'hideEl', 'preview-autocheck-slip', 'Enable Auto-Check', 'confirmAutoCheck'),
        sH('Input Style', 'inputStyle', [['smart', 'Smart'], ['digit_first', 'Digit-First'], ['cell_first', 'Cell-First']]),
        rH('set-direct-desk', 'Open Directly to Desk', 'Skip the Front-Page Cover on future visits.', 'togglePref', 'openDirectToDesk'),
      ].join('')),
      sc('comfort-accessibility', 'Comfort &amp; Accessibility', [
        rH('set-hc', 'High-Contrast Ink', 'Boosts digit contrast to AAA and clears board grain.', 'togglePref', 'highContrast'),
        rH('set-largeprint', 'Large Print (1.25×)', 'Enlarges copy, hints, drawers, and clippings.', 'togglePref', 'largePrint'),
        sH('Motion', 'motionPref', [['system', 'System'], ['reduced', 'Reduced'], ['full', 'Full']]),
        sH('Desk Handedness (Wide / Landscape)', 'deskHandedness', [['right', 'Right Rail'], ['left', 'Left Rail']]),
        '<div class="kbd-disclosure-block"><button id="btn-kbd-disclosure" type="button" class="keycap disclosure-btn" aria-expanded="true" aria-controls="kbd-settings-body" data-act="toggleKbd"><span>Keyboard Controls</span><svg class="icon disclosure-chevron" aria-hidden="true"><use href="#ic-chevron"/></svg></button><div id="kbd-settings-body" class="kbd-settings-body">',
        sH('Keyboard Preset', 'keyboardPreset', [['standard', 'Standard'], ['wasd', 'WASD'], ['arrows_numpad', 'Arrows + Numpad']]),
        rH('set-singlekey', 'Single-Key Shortcuts', 'Disable single-letter keys (N, H, C, P, M) for speech safety.', 'togglePref', 'singleKeyShortcuts'),
        '</div></div>',
      ].join('')),
      sc('issue-device', 'Issue &amp; Device', [
        '<div class="device-actions"><button id="set-btn-restart" type="button" class="keycap full-width-btn" data-act="showEl" data-arg="set-restart-confirm">Restart Active Issue</button>',
        slH('set-restart-confirm', 'slip-danger', 'Restarting clears placed digits and forfeits Clean Ink, Pure Newsprint, and Best Time.', 'Keep Progress', 'hideEl', 'set-restart-confirm', 'Restart Issue', 'confirmRestart', 'keycap-danger'),
        '<button id="set-btn-clear-all" type="button" class="keycap keycap-danger-outline full-width-btn" data-act="clearStep1">Clear All Device Data</button>',
        '<p id="clear-error" class="slip-text" hidden></p>',
        slH('set-clear-step1', 'slip-danger', 'Erase all saved puzzles, streaks, ledgers, and clippings on this device?', 'Cancel', 'hideEl', 'set-clear-step1', 'Continue to Final Confirm', 'clearStep2', 'keycap-danger'),
        slH('set-clear-step2', 'slip-danger', 'Final confirmation: permanently removes local progress and cannot be undone.', 'Keep My Data', 'hideEl', 'set-clear-step2', 'Erase Everything', 'confirmClearAll', 'keycap-danger', 'set-clear-confirm'),
        '</div>',
      ].join('')),
    ].join('');
    idC.clear();
    if (gs.getState().saveStatus?.sessionOnly) {
      T('set-btn-clear-all', 'Reset This Session');
      Q(G('set-clear-step1'), 'p').textContent = 'Reset this session only? Device storage is unavailable.';
      Q(G('set-clear-step2'), 'p').textContent = 'Discard this session? Any saved device data will stay untouched.';
      T('set-clear-confirm', 'Reset Session');
    }
  }

  uim?.bindElements?.({
    folio: doc.querySelector('.desk-folio'), flipStamp: G('victory-flip-stamp'),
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

  function fAC(c) { if (lScr === 'solved') return tryFocus(G('keepsake-clipping-btn')); const tg = Number.isInteger(c) && c >= 0 && c < CELL_COUNT ? c : rov; rov = tg; return tryFocus(cells[tg]); }

  function syncFocus(sc, sn) {
    const sk = Q(doc, '.skip-link'), cvE = G('front-cover'), dkE = G('broadsheet-desk'), tb = G('desk-top-bar'), rl = G('desk-rail');
    const hd = !!sn.activeDrawer, ip = sc !== 'cover' && (sc === 'paused' || sn.deskPhase === DP.PAUSED_CURTAIN);
    const sI = (ls, v) => { for (const x of ls) setInert(x, v); };
    if (hd) { sI([dkE, cvE, sk], true); sI([tb, go, rl], false); }
    else if (ip) {
      setInert(dkE, false); sI([cvE, sk, tb, go, rl], true);
      if (!wExP) { const ae = doc.activeElement; if (ae && ae !== doc.body && !G('pause-curtain')?.contains(ae)) pOpen = ae; wExP = true; tryFocus(G('btn-resume')); }
    } else {
      sI([dkE, cvE, sk, go], false);
      sI([tb, rl], sc === 'solved' && sn.deskPhase !== DP.SOLVED_SUMMARY);
      const active = doc.activeElement;
      if (sc === 'solved' && (active === doc.body || go.contains(active) || dc.contains(active) || !active.getClientRects().length)) {
        tryFocus(sn.deskPhase === DP.SOLVED_SUMMARY ? G('keepsake-clipping-btn') : go);
      }
      if (dockFocus && sc !== 'cover') {
        if (dockFocus === 'return') {
          if (!tryFocus(cb.get(dockCaller))) fAC(sn.selectedCell);
        } else tryFocus(dockFocus);
        dockFocus = null;
      }
      if (wExP) { wExP = false; const op = pOpen; pOpen = null; if (!tryFocus(op) && sc !== 'cover') fAC(); }
    }
  }

  function clearToast() { if (tTmr) { clearTimeout(tTmr); tTmr = null; } H('ui-toast', true); }
  function showToast(msg, dur = 2200, urgent = false) {
    const el = G('ui-toast');
    if (!el || !msg || fsm.getSnapshot().activeDrawer || (!el.hidden && el.dataset.alert && !urgent)) return;
    el.dataset.alert = urgent ? 'true' : '';
    el.textContent = msg; el.hidden = false;
    if (tTmr) clearTimeout(tTmr);
    tTmr = setTimeout(() => { el.hidden = true; tTmr = null; }, dur); tTmr?.unref?.();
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

  const rootSize = () => win?.getComputedStyle ? (parseFloat(win.getComputedStyle(root).fontSize) || 16) : 16;
  const issueTime = (st, ar) => (ar.relaxed || st.relaxedTouched) ? 'Relaxed' : formatTimerClock(st.elapsedMs);
  function syncZoomTier() {
    zT = resolveActionBarZoomTier(rootSize());
    root.dataset.zoomTier = zT; return zT;
  }

  function applyThemeAttrs(pf, { reducedMotion = false, motionPref = 'system', tugLamp = false, forcedColors = false, woodcutInvert, activePureNewsprint } = {}) {
    const th = pf?.theme === 'night_lamp' ? 'night_lamp' : 'daylight', pal = PALETTES[th];
    const inv = woodcutInvert !== undefined ? !!woodcutInvert : th === 'night_lamp';
    const actPN = activePureNewsprint !== undefined ? !!activePureNewsprint : !!pf?.pureNewsprint;
    Object.assign(root.dataset, {
      theme: th, highContrast: `${!!pf?.highContrast}`, largePrint: `${!!pf?.largePrint}`,
      pureNewsprint: `${actPN}`, handedness: pf?.deskHandedness === 'left' ? 'left' : 'right',
      motion: reducedMotion ? 'reduced' : 'full', motionPref: motionPref || pf?.motionPref || 'system',
      forcedColors: `${!!forcedColors}`, woodcutInvert: `${inv}`,
    });
    root.style.colorScheme = pal.colorScheme; SA(thMeta, 'content', pal.themeColor); syncZoomTier();
    if (tugLamp) { uim?.triggerPullChainTug?.(); au?.playCue?.('sfx_lamp_pullchain', { theme: th }); }
  }

  function syncOrder(bp0, m) {
    if (!dc) return;
    const bp = bp0 === BP.MOBILE_LANDSCAPE && m?.emergencyCompact && m.viewportWidth > 600 ? BP.MOBILE_PORTRAIT : bp0; // short landscape uses the portrait 5x3 tray (CSS)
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
    const zs = win?.visualViewport?.scale || 1, rx = rootSize();
    return m.rightPaneWidthPx < 285 || zs >= 1.25 || rx >= 20 || !!pf?.largePrint;
  }

  function syncLayout(m) {
    if (!m) return;
    const focusedKey = picker.contains(doc.activeElement) && doc.activeElement;
    cm = m;
    const bp = m.breakpoint, iW = bp === BP.DESKTOP_WIDE || bp === BP.DESKTOP_TWO_COL;
    Object.assign(root.dataset, {
      bp, wide: `${iW}`, tabletop: `${!!m.showTabletop}`, hintDock: m.hintDockMode || 'right_rail',
      passivePencil: `${!!m.showPassivePencil}`, narrowHeader: `${!!m.emergencyNarrowHeader}`, emergencyCompact: `${!!m.emergencyCompact}`,
      compactDesktop: `${iW && m.usableH < 620}`, midDesktop: `${iW && m.usableH >= 620 && m.usableH < 760}`,
      compactVeranda: `${m.sideTray}`, compactDock: `${isCompDock()}`, compactLandCover: `${bp === BP.MOBILE_LANDSCAPE && m.viewportWidth < 720}`,
      compactLandStrip: `${isCompLand(m, gs?.getState?.().prefs)}`,
      shortCover: `${bp !== BP.MOBILE_LANDSCAPE && (m.viewportHeight <= 600 || m.viewportWidth <= 355)}`,
      scrollFallback: `${bp === BP.MOBILE_PORTRAIT && m.usableH < 500}`,
    });
    for (const [k, v] of [['--board-px', `${m.boardPx}px`], ['--canvas-top-offset', `${-m.topBleedPx}px`], ['--right-pane-w', `${m.rightPaneWidthPx || 242}px`], ['--header-h', `${m.headerHeightPx}px`], ['--spare-h', `${Math.max(0, m.spareH || 0)}px`], ['--sheet-max-w', `${m.sheetMaxWidthPx}px`]]) root.style.setProperty(k, v);
    const wl = G('board-well'); if (wl) { wl.style.width = `${m.boardPx}px`; wl.style.height = `${m.boardPx}px`; }
    for (let i = 0; i < CELL_COUNT; i++) { const b = cells[i], vr = m.voronoiRect[i]; if (b && vr) {
      Object.assign(b.style, { left: `${vr.x}px`, top: `${vr.y}px`, width: `${vr.width}px`, height: `${vr.height}px` });
      // The first exterior pixel belongs to the Canvas selection ring, even on odd dividers.
      const {x,y,width,height} = m.cellRect[i];
      b.style.setProperty('--rim', [y-vr.y, vr.x+vr.width-x-width, vr.y+vr.height-y-height, x-vr.x].map(v => v-1+'px').join(' '));
    } }
    const offset = m.boardScreenX - m.safeInsets.left - (m.usableW - m.boardPx) / 2;
    G('desk-top-bar').style.setProperty('--board-offset', offset + 'px');
    G('board-well').style.left = bp === BP.MOBILE_PORTRAIT ? offset + 'px' : '';
    root.dataset.navigator = String(!!m.navigatorWidth);
    const short = bp === BP.MOBILE_LANDSCAPE && m.boardPx < 297;
    dc.classList.toggle('short-grid', short);
    syncOrder(m.sideTray ? BP.DESKTOP_TWO_COL : bp, m); bindRib(); syncZoomTier();
    if (!short || !focusedKey) closePicker();
    if (short) {
      dc.append(picker);
      if (focusedKey) tryFocus(focusedKey);
    } else {
      picker.remove();
      if (focusedKey) fAC();
    }
  }

  function syncVictoryCeremony({ startMs, hasNewClipping = false } = {}) {
    bindRib();
    const stE = G(cm?.breakpoint === BP.MOBILE_LANDSCAPE ? 'land-solved-stamp' : 'solved-ribbon-stamp');
    const lr = cv?.getVictoryStampRect?.() || null, wl = G('board-well');
    const wr = wl.getBoundingClientRect();
    const sr = lr && { ...lr, left: wr.left + lr.x, top: wr.top + lr.y };
    // Measure the plate before rotation, not its enclosing screen rectangle.
    stE.style.transform = 'none';
    const { left, top, width, height } = stE.getBoundingClientRect();
    const style = win.getComputedStyle(stE);
    const dr = { left, top, width, height, font: parseFloat(style.fontSize), leading: parseFloat(style.lineHeight) / parseFloat(style.fontSize), spacing: parseFloat(style.letterSpacing) || 0 };
    stE.style.transform = '';
    return uim?.startVictoryCeremony?.({ startMs, hasNewClipping, sourceRect: sr, targetRect: dr });
  }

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
  function jumpTo(section, caller) {
    const heading = Q(section, 'h3,h4,[role=heading]');
    heading.tabIndex = -1;
    heading.onkeydown = e => {
      if (e.key === 'Tab' && e.shiftKey && tryFocus(caller)) e.preventDefault();
    };
    tryFocus(heading);
    const bd = section.closest('.drawer-body');
    const top = Math.max(0, bd.scrollTop + (section.getBoundingClientRect().top - bd.getBoundingClientRect().top) - 2);
    bd.scrollTo({ top, behavior: isRm() ? 'auto' : 'smooth' });
  }
  let previewCaller;
  function revealPreview(id, caller) {
    previewCaller = caller;
    const text = Q(G(id), 'p');
    if (!text.id) text.id = id + '-text';
    for (const button of QA(G(id), 'button')) SA(button, 'aria-describedby', text.id);
    H(id, false);
    tryFocus(Q(G(id), 'button'));
  }
  const previews = ['preview-relaxed-slip', 'preview-pure-slip', 'preview-autocheck-slip'];
  const visible = el => el && !el.closest('[hidden],[inert]');
  let question;
  function forgetQuestions() {
    if (question) H(question.id, true);
    H('clear-error', true);
    question = pPt = null;
    pAcSlot = false;
    for (const id of previews) H(id, true);
  }
  function ask(id) {
    forgetQuestions();
    const slip = G(id), opener = G(SLIP_RETURN_FOCUS[id]);
    if (!visible(opener)) return;
    const st = gs.getState(), copy = Q(slip, 'p');
    copy.dataset.original ??= copy.textContent;
    const label = st.puzzleInstanceId ? [isVeinMode(st.mode) ? 'Thermal Vein' : 'Classic', TL[st.tier], st.dateKey || 'Free ' + st.seedIdx].join(' · ') + '. ' : '';
    copy.textContent = label + copy.dataset.original;
    // A delayed click on an old control cannot accept a later request.
    const actions = Q(slip, '.slip-actions');
    actions.replaceWith(actions.cloneNode(true));
    idC.clear();
    question = { id, slip, current: gs.guardAttempt() };
    H(id, false);
    tryFocus(Q(slip, 'button'));
    slip.scrollIntoView({ block: 'nearest' });
  }
  function accept(id, button) {
    if (question?.id !== id || !question.slip.contains(button)) return false;
    const valid = visible(question.slip) && question.current();
    forgetQuestions();
    return valid;
  }
  function dismissQuestion() {
    const id = question?.id || previews.find(key => visible(G(key)));
    if (!id || !visible(G(id))) return false;
    closeSlip(id);
    return true;
  }
  const rstCopy = () => { if (cTmr) { clearTimeout(cTmr); cTmr = null; } T('keepsake-share-copy', 'Copy Text'); };
  const closeSlip = (id) => {
    if (question?.id === id) question = null;
    if (!id) return;
    if (id === 'keepsake-share-slip') rstCopy();
    if (id === 'preview-pure-slip') pPt = null;
    if (id === 'preview-autocheck-slip') pAcSlot = false;
    H(id, true);
    if (previews.includes(id) && tryFocus(previewCaller)) return;
    const ret = SLIP_RETURN_FOCUS[id]; if (ret) tryFocus(G(ret));
  };
  const syncOvSlip = (pfx, pend, fresh = false) => {
    const sl = G(`${pfx}-confirm-slip`), hf = !!(!pend && sl && doc.activeElement && sl.contains(doc.activeElement));
    const reveal = pend && (fresh || sl?.hidden);
    H(`${pfx}-confirm-slip`, !pend);
    if (!pend) { if (hf && pfx !== 'editions') tryFocus(G(pfx === 'cover' ? 'cover-primary-cta' : 'keepsake-next-btn')); return; }
    T(`${pfx}-confirm-text`, pend.message); T(`${pfx}-confirm-keep`, pend.keepLabel || 'Keep Draft'); T(`${pfx}-confirm-go`, pend.confirmLabel || 'Replace Draft');
    if (reveal) {
      const keep = G(`${pfx}-confirm-keep`);
      SA(keep, 'aria-describedby', `${pfx}-confirm-text`);
      tryFocus(keep); sl.scrollIntoView({ block: 'nearest' });
      if (fresh) keep.scrollIntoView({ block: 'nearest' });
    }
  };

  function modeIcon(icon, vein) {
    if (!icon) return;
    SA(Q(icon, 'use'), 'href', vein ? '#ic-vein-9dot' : '#ic-classic-grid');
    icon.classList.toggle('icon-vein', !!vein);
  }

  function renderCover(st) {
    const pr = resolveCoverPrimaryAction(st), bp = resolveCoverBypassActions(st, pr), alm = getAlmanacIssueMeta(st.todayDateKey);
    const vw = cm?.viewportWidth || win?.innerWidth || 1280, iLC = cm?.breakpoint === BP.MOBILE_LANDSCAPE;
    const nbDate = String(alm.shortDate || '').replace(/\s+/g, '\u00A0'), nbIss = String(alm.issueLabel || '').replace(/\s+/g, '\u00A0');
    const nbEar = String(alm.earLine || '').replace(/(\b[A-Z][a-z]{2})\s+(\d+)/, '$1\u00A0$2');
    T('cover-vol-line', (cm?.emergencyNarrowHeader || vw < 480 || iLC) ? `Est.\u00A01924 · ${nbIss} · ${nbDate}` : nbEar);
    T('cover-spring-ear', (vw < 430 || iLC) ? '143°F · 47\u00A0VENTS' : '143°F · 47\u00A0VENTS · TWO\u00A0CENTS');
    bindChoice(G('cover-primary-cta'), pr, st);
    bindChoice(G('cover-bypass-featured'), bp.slot1, st);
    bindChoice(G('cover-bypass-vein'), bp.slot2, st);
    T('cover-cta-label', pr.label);
    const bRow = G('cover-bypass-row'), b1 = G('cover-bypass-featured'), b2 = G('cover-bypass-vein');
    H('cover-bypass-featured', !bp.slot1); H('cover-bypass-vein', !bp.slot2);
    for (const action of [bp.slot1, bp.slot2]) {
      const slot = action && retained(st, action);
      if (slot) action.label += ' · ' + issueRules(st, slot);
    }
    const defaults = issueRules(st);
    const differs = st.slots.some(s => s && !s.solved && issueRules(st, s) !== defaults);
    const cdEl = G('cover-defaults');
    if (cdEl) {
      const dTxt = 'New issues: ' + defaults + (differs ? '. Open the saved issue → Menu → Desk Settings → Apply to This Issue.' : '');
      const parts = dTxt.split('Conflict-First');
      cdEl.textContent = '';
      parts.forEach((pt, idx) => { if (idx) cdEl.append(E('span', 'nw', 'Conflict-First')); if (pt) cdEl.append(doc.createTextNode(pt)); });
    }
    if (bp.slot1) T('cover-bypass-featured', bp.slot1.label);
    if (bp.slot2) {
      T('cover-bypass-vein-label', bp.slot2.label);
      modeIcon(Q(b2, 'svg'), bp.slot2.isVein);
    }
    if (bRow) { bRow.hidden = !bp.slot1 && !bp.slot2; bRow.classList.toggle('is-single', Boolean(bp.slot1) !== Boolean(bp.slot2)); }
    T('cover-hook', st.prefs.theme === 'night_lamp' ? "Bathhouse Row's lamplit study — banker's lamp lit, pure forward logic, #2 pencil ready." : "Bathhouse Row's heritage broadsheet — pure forward logic, ink dry, #2 pencil ready.");
    P(G('chip-relaxed'), st.prefs.relaxedDefault); P(G('chip-pure'), st.prefs.pureNewsprint); P(G('chip-night'), st.prefs.theme === 'night_lamp');
    const shP = totSol(st) >= 1 || !!st.prefs.pureNewsprint;
    H('chip-pure', !shP); H('cover-pure-caption', !(shP && st.prefs.pureNewsprint));
    T('cover-clippings-label', vw < 430 ? `Clippings ${st.activeClipCount}/28` : `Press Clippings ${st.activeClipCount}/28`);
    SA(G('cover-link-scrapbook'), 'aria-label', `Press Clippings ${st.activeClipCount} of 28`);
    syncOvSlip('cover', pKind(st, 'overwrite_slot') && G('drawer-editions')?.hidden !== false ? st.pendingConfirmation : null);
    const wm = st.saveStatus?.tabConflict?.message || st.saveStatus?.bannerMessage || null;
    if (!wm) ackedBannerText = '';
    const sw = !!(wm && wm !== ackedBannerText);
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
    T('ghost-almanac-copy', `Spring Flow: 143°F · 47 Vents. ${edT} ${st.prefs.theme === 'night_lamp' ? "proofed by banker's lamp" : 'printed'} on cotton rag along Central Avenue, Hot Springs, Ark.`);

    const ar = getActRules(st);
    const mB = iV ? 'VEIN ▾' : 'CLASSIC ▾', dl = formatDatelineShort(st.dateKey, st.tier, iN && (cm?.viewportWidth ?? 320) < 380);
    const fld = st.grid.reduce((n, v) => n + (v > 0 ? 1 : 0), 0), tm = issueTime(st, ar);
    const fA = `Switch edition: ${iV ? 'Thermal Vein' : 'Classic'} ${formatDatelineShort(st.dateKey, st.tier, false)}`;
    SA(G('land-vein-wrap'), 'aria-label', `Thermal Vein ${st.veinProgress} of 9`);
    for (const id of ['btn-edition', 'btn-land-edition']) { const b = G(id); if (b) { b.dataset.mode = iV ? 'vein' : 'classic'; SA(b, 'aria-label', fA); } }
    for (const p of ['hdr', 'land']) {
      SA(G(`${p}-solved-count`), 'aria-label', `${fld} of 81 squares filled`);
      T(`${p}-solved-count`, `${fld}/81`); H(`${p}-vein-wrap`, !iV); T(`${p}-vein-count`, `${st.veinProgress}/9`); T(`${p}-timer`, tm);
      modeIcon(G(`${p}-mode-icon`), iV);
    }
    T('hdr-edition-l1', mB); T('hdr-edition-l2', st.isIntroSeed ? 'Alpha Primer' : dl);
    H('hdr-pure-badge', !ar.pureNewsprint); H('landscape-strip', !iL);
    T('land-ed-l1', iCL ? `${TC[st.tier] || 'Easy'} ▾` : mB); T('land-ed-l2', st.isIntroSeed ? 'Primer' : dl); H('land-ed-l2', iCL); H('land-vein-count', false);

    const iTS = cm?.hintDockMode === 'two_state', iHB = sn.deskPhase === DP.HINT_INSPECT_B && st.consultDock?.kind === 'HINT_A';
    const iHBS = iHB && iTS, iWS = !iS && !iHB && !!ow && !we && st.consultDock?.kind === 'IDLE' && iTS, shSw = !iS && (iHBS || iWS);
    const spl = (r, fb = '') => { const m = /^(.*?)\s*·\s*([^·]+)$/.exec(String(r || '')); return m ? [m[1].trim(), m[2].trim()] : [String(r || ''), fb]; };
    const [swC, swCt] = iHBS ? [formatCompactHintSwapText(st.consultDock), 'Reopen ▸']
      : (ow?.cta ? [ow.shortText || ow.text || '', ow.cta] : spl(ow?.shortText || ow?.text || ''));
    H('active-header-bar', shSC || shSw); H('header-swap-ribbon', !shSw); H('solved-ribbon', !shSC);
    H('landscape-active-bar', !iL || shSC || shSw); H('landscape-swap-ribbon', !iL || !shSw); H('landscape-solved-ribbon', !iL || !shSC);
    for (const id of ['header-swap-ribbon', 'landscape-swap-ribbon']) { const el = G(id); if (el) el.dataset.swapKind = iHBS ? 'hint' : 'whisper'; }
    if (shSw) { T('header-swap-text', swC); T('land-swap-text', swC); T('header-swap-cta', swCt); T('land-swap-cta', swCt); H('header-swap-cta', !swCt); H('land-swap-cta', !swCt); }
    if (shSC && !uim?.getState?.().victoryActive) {
      for (const rid of ['solved-ribbon', 'landscape-solved-ribbon']) { const rE = G(rid); if (rE) rE.dataset.ribbonSettled = 'true'; }
      for (const sid of ['solved-ribbon-stamp', 'land-solved-stamp']) { const sE = G(sid); if (sE) { sE.style.opacity = ''; sE.dataset.stampVisible = 'true'; } }
    }
    const sTm = (ar.relaxed || st.relaxedTouched) ? 'Untimed' : tm;
    T('solved-ribbon-time', sTm); T('land-solved-time', sTm); T('solved-ribbon-seal', getSealSummaryLabel(st));
  }

  const hintSpot = (st) => {
    const dk = st?.consultDock; if (dk?.kind !== 'HINT_A') return null;
    if (dk.stage === 0 || dk.hint?.kind === 'stage0') return dk.hint?.cells?.length ? new Set(dk.hint.cells) : null;
    if ((dk.stage ?? 1) < 2) return null;
    const s2 = dk.hint?.stage2; return s2 ? new Set([...(s2.targetCells || []), ...(s2.proofCells || [])]) : null;
  };

  function renderGridA11y(st, sn) {
    const sel = sn.selectedCell; if (sel >= 0 && sel < CELL_COUNT) rov = sel;
    const tc = st.solved ? -1 : sel >= 0 ? sel : rov, hs = hintSpot(st);
    go.tabIndex = -1;
    SA(go, 'aria-readonly', String(st.solved));
    for (let i = 0; i < CELL_COUNT; i++) {
      const b = cells[i]; if (!b) continue;
      const v = st.grid[i] | 0, g = (st.givens[i] | 0) !== 0, inv = !!((st.conflicts[i] && st.prefs.conflictFirst) || st.proofreadErrors[i]);
      b.tabIndex = i === tc ? 0 : -1; SA(b, 'aria-selected', i === sel ? 'true' : 'false');
      if (g || st.solved) SA(b, 'aria-readonly', 'true'); else b.removeAttribute('aria-readonly');
      if (inv) SA(b, 'aria-invalid', 'true'); else b.removeAttribute('aria-invalid');
      SA(b, 'aria-label', formatCellAriaLabel(i, st, v > 0 ? 0 : gs.getVisibleNotes(i), hs));
    }
  }

  const clashActions = [['Jump to Clash', 'btn-primary-sm', () => act.jumpToFirstClash?.()], ['Proofread Board', '', () => act.proofread?.()]];
  let dockStep, dockCaller, dockFocus;
  function renderDock(st, sn, sc) {
    const dE = G('consult-dock'), aE = G('consult-actions'); if (!dE || !aE) return;
    const iS = sc === 'solved' || !!st.solved, dk = st.consultDock || { kind: 'IDLE' }, iTS = cm?.hintDockMode === 'two_state';
    dockFocus = null;
    const previous = dockStep, active = doc.activeElement;
    dockStep = null;
    if (iS || sn.deskPhase === DP.PAUSED_CURTAIN) { dE.hidden = true; dE.dataset.dockState = 'IDLE'; return; }
    if (previous && dE.contains(active)) dockFocus = 'return';
    const cp = isCompDock();
    const mnt = (ds, kk, bd, sb, btns, pf = '', safe = btns.at(-1)) => {
      dE.hidden = false; dE.dataset.dockState = ds; T('consult-kicker', kk);
      const bE = G('consult-body');
      if (bE) { if (cp && pf) { bE.textContent = ''; bE.append(E('strong', 'consult-inline-prefix', `${pf}: `), doc.createTextNode(bd)); } else bE.textContent = bd; }
      H('consult-sub', !sb); if (sb) T('consult-sub', sb);
      const interactive = ds !== 'ONBOARDING_WHISPER';
      // Keep native focus and the same nodes on a passive repaint. All handlers
      // dispatch current actions, except Focus Stale Cell which captures a cell.
      dockStep = [st.puzzleInstanceId, ds, st.pendingConfirmation?.kind, dk.stage, dk.hint?.cells, bd, btns.map(b => b[0])].join('|');
      if (previous === dockStep) { dockFocus = null; syncOvCue(); return; }
      dockCaller = ds === 'HINT_A' ? 'hint' : 'proofread';
      aE.textContent = '';
      for (const action of btns) {
        const [lb, cl, fn] = action;
        const b = button(`keycap keycap-sm ${cl}`.trim(), lb);
        SA(b, 'aria-describedby', sb ? 'consult-body consult-sub' : 'consult-body');
        b.addEventListener('click', () => { if (aE.contains(b) && !dE.hidden) { uKcp('consult'); fn(); } });
        aE.append(b);
        // Prefer the non-mutating exit, or Jump on a clash-only diagnostic.
        if (interactive && action === safe) dockFocus = b;
      }
      if (interactive) G('consult-body').parentElement.scrollTop = 0;
      syncOvCue();
    };
    if (dk.kind === 'HINT_A' && sn.deskPhase === DP.HINT_INSPECT_B && iTS) { dE.hidden = true; dE.dataset.dockState = 'HINT_B'; return; }
    if (pKind(st, 'hint_pure_newsprint')) {
      const c = st.pendingConfirmation;
      return mnt('HINT_A', st.pureNewsprintEligible ? 'SMART HINT · PURE NEWSPRINT' : 'SMART HINT', c.message || 'Smart Hint forfeits Clean Ink & Pure Newsprint seals.', '', [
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
      const h = dk.hint, ar = getActRules(st);
      if (h.kind === 'stage0' || (dk.stage ?? 1) === 0) {
        const pL = (cp && h.applyWaivesSeals) ? 'Auto-Prune' : (h.applyLabel || 'Repair Notes');
        const bs = h.stage0Kind === 'stale_notes'
          ? [[pL, 'btn-primary-sm', () => act.applyHint?.({ stage0Repair: true })], ...(h.cells?.length ? [['Focus Stale Cell', '', () => act.focusStaleCell?.(h.cells[0])]] : []), ['Dismiss', '', () => act.dismissConsult?.()]]
          : (h.isContradiction ? clashActions
            : (h.stage0Kind === 'no_logical_step' ? [['Proofread Board', 'btn-primary-sm', () => act.proofread?.()], ...(st.undoDepth > 0 ? [['Undo Last Move', '', () => act.dispatchControl?.('undo')]] : []), ['Continue', '', () => act.dismissConsult?.()]] : [['Continue', '', () => act.dismissConsult?.()]]));
        const sN = h.stage0Kind === 'stale_notes' && ar.pureNewsprint
          ? (h.cleanInkSafe === false
            ? (cp ? 'Clean Ink & Pure waived.' : 'Square reveal recorded — Clean Ink & Pure Newsprint seals waived for this edition.')
            : (cp ? 'Auto-prune waives seals; clear manually to keep.' : 'Automated note pruning assists this issue and forfeits Clean Ink & Pure Newsprint seals.'))
          : (cp ? 'Clean Ink stays intact if fixed manually.' : 'Diagnostic only — Clean Ink stays intact if resolved manually or via Undo.');
        return mnt('HINT_A', 'COPY-EDITOR DIAGNOSTIC', h.summary || '', cp ? sN : (h.detail ? `${h.detail} ${sN}` : sN), bs, h.isContradiction ? 'Conflict' : 'Diagnostic', h.isContradiction ? bs[0] : undefined);
      }
      const s2 = (dk.stage ?? 1) >= 2, pn = ar.pureNewsprint ? ' and Pure Newsprint' : '';
      const sub = cp ? (ar.pureNewsprint ? 'Clean Ink & Pure waived.' : 'Clean Ink waived.')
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
    if (dk.kind === 'PROOFREAD_CLEAN') return mnt('PROOFREAD_CLEAN', 'EDITORIAL PROOFREAD', 'Proofread Clean — every entered digit matches. Assisted.', '', [['Continue', '', () => act.dismissConsult?.()]], 'Proofread');
    if (dk.kind === 'BOARD_FULL_CONFLICT') return mnt('BOARD_FULL_CONFLICT', 'DUPLICATE ON SHEET', 'All 81 squares are filled, but duplicate digits remain in at least one house.', '', clashActions, 'Duplicate', clashActions[0]);
  }

  function renderStats(dl, rows) {
    dl.textContent = '';
    for (const [k, v] of rows) dl.append(E('dt', '', k), E('dd', 'tabular', v));
  }

  function renderTray(st, sn, sc) {
    const iS = sc === 'solved' || !!st.solved, iP = sc === 'paused' || sn.deskPhase === DP.PAUSED_CURTAIN, bp = cm?.breakpoint, ar = getActRules(st);
    const shKT = iS && !uim?.getState?.().victoryPose?.beat1Active, pen = !!sn.pencilMode;
    const nav = G('square-nav');
    if (iP || iS || sn.activeDrawer || sn.deskPhase === DP.HINT_INSPECT_A) closePicker();
    nav.inert = iP || iS || sn.deskPhase === DP.HINT_INSPECT_A;
    const stamp = G('stamp-lock');
    stamp.disabled = !sn.digitFirstLocked || sn.selectedCell < 0;
    T('stamp-lock', sn.digitFirstLocked || '•');
    root.dataset.pencilMode = `${pen}`; if (dc) dc.dataset.pencilMode = `${pen}`;
    const iML = bp === BP.MOBILE_LANDSCAPE, mlCue = iML && !cm?.emergencyCompact && (cm?.rightPaneWidthPx ?? 0) >= 248 && (cm?.boardPx ?? 0) >= 320;
    const aSt = !iS && (bp === BP.DESKTOP_WIDE || bp === BP.DESKTOP_TWO_COL || ((cm?.spareH ?? 0) >= 24 && !iML) || mlCue);
    const pin = sn.digitFirstLocked;
    const stale = text => text === NO_LOCK ? sn.inputStyle !== 'cell_first'
      : text === LOCK_PROMPT && (pin || st.grid[sn.selectedCell] || sn.inputStyle === 'cell_first' || !st.prefs.singleKeyShortcuts);
    if (stale(G('ui-toast')?.textContent)) clearToast();
    lAnn.retract(stale);
    const release = sn.inputStyle === 'smart' ? 'Pause briefly, then press' : 'Press';
    const colVis = bp === BP.DESKTOP_WIDE && root.dataset.compactDesktop !== 'true' && root.dataset.midDesktop !== 'true';
    const m0 = !st.firstMoveArmed && sn.inputStyle !== 'digit_first' && !colVis && (bp === BP.MOBILE_PORTRAIT || !ow);
    const m0Txt = iML ? 'Tap a square, then a digit.' : (bp === BP.MOBILE_PORTRAIT || bp === BP.TABLET_PORTRAIT ? 'Tap an empty square, then tap a digit.' : 'Click a square, press 1–9 · N for notes.');
    const wsp = !aSt ? '' : (pin
      ? (iML ? '' : `${pen ? 'Notes' : 'Ink'} · ${release} ${pin} to release`)
      : (pen ? (iML ? '' : 'Pencil Notes Active · Digits jot 3×3 candidates') : (ar.pureNewsprint ? (iML ? '' : 'Pure Newsprint · Manual highlights & counts')
        : m0 ? m0Txt : '')));
    H('whisper-strip', !wsp); if (wsp) T('whisper-strip-text', wsp);

    const dkK = st.consultDock?.kind || 'IDLE', shG = !iS && !!G('consult-dock')?.hidden && bp === BP.DESKTOP_WIDE;
    H('desk-colophon-note', !shG);
    if (shG) {
      T('desk-guide', formatDeskGuideCopy(st.prefs, isTouchOrNoSingleKey(null, null, win)));
      const sdl = G('desk-status-dl');
      if (sdl) {
        const rs = [
          ['Edition', st.isIntroSeed ? 'Alpha Primer' : (EDITION_TITLES[st.tier] || TL[st.tier] || 'Morning Edition')],
          ['Seal', st.restarted ? 'Restarted' : (st.pureNewsprintEligible ? 'Pure Newsprint' : (st.cleanInkEligible ? 'Clean Ink' : 'Assisted'))],
          ['Checks', ar.pureNewsprint ? 'Pure Manual' : (ar.autoCheck ? 'Auto-Check' : (st.prefs.conflictFirst ? 'Conflict-First' : 'Quiet'))],
        ];
        if (ar.relaxed || st.relaxedTouched) rs.push(['Pacing', 'Relaxed']);
        if (isVeinMode(st.mode)) rs.push(['Alpha Fault', `${st.veinProgress}/9`]);
        renderStats(sdl, rs);
      }
    }

    if (dc) {
      const aCC = (dkK === 'HINT_A' && sn.deskPhase === DP.HINT_INSPECT_A) || (dkK === 'IDLE' && !!ow && we)
        || dkK === 'PROOFREAD_ERRORS' || dkK === 'PROOFREAD_CLEAN' || dkK === 'BOARD_FULL_CONFLICT'
        || pKind(st, 'hint_pure_newsprint') || pKind(st, 'proofread_pure_newsprint') || pKind(st, 'rewind_clean');
      dc.hidden = shKT || (!iS && aCC && cm?.hintDockMode === 'two_state');
      syncHC();
      const dep = sn.depressedControl;
      const sD = (sn.selectedCell >= 0 && sn.selectedCell < CELL_COUNT) ? (st.grid?.[sn.selectedCell] | 0) : 0;
      for (let d = 1; d <= 9; d++) {
        const b = cb.get(`digit:${d}`); if (!b) continue;
        const inf = st.digitPad?.[d - 1] || { remaining: 9, showCount: !ar.pureNewsprint };
        const clash = inf.hasConflict && st.prefs.conflictFirst;
        const excess = inf.showCount && inf.overCount > 0;
        const lk = sn.digitFirstLocked === d;
        b.removeAttribute('disabled');
        b.classList.toggle('keycap--retired', !!inf.retired); b.classList.toggle('keycap--over', excess);
        b.classList.toggle('keycap--conflict', !!clash); b.classList.toggle('is-depressed', !!(dep && dep.controlId === 'digit' && dep.digit === d));
        b.dataset.retired = `${!!inf.retired}`; b.dataset.locked = `${lk}`;
        b.dataset.activeMatch = `${!lk && !iS && !iP && !ar.pureNewsprint && sD === d}`; P(b, lk);
        const rm = Q(b, '.digit-rem'); if (rm) rm.textContent = !inf.showCount ? '' : (inf.overCountBadge || (inf.retired ? '✓' : `${inf.remaining}`));
        const count = !inf.showCount ? '' : inf.retired ? ', all 9 placed' : excess ? `, ${inf.overCount} over` : `, ${inf.remaining} remaining`;
        SA(b, 'aria-label', `Digit ${d}${lk ? `, locked. ${release} again to release` : ''}${clash ? ', duplicate' : ''}${count}`);
      }
      for (const [k, dis] of [['undo', st.undoDepth <= 0], ['redo', st.redoDepth <= 0]]) { const b = cb.get(k); if (b) { b.disabled = dis; b.classList.toggle('is-disabled', dis); } }
      const pnB = cb.get('pencil'); if (pnB) { P(pnB, pen); pnB.dataset.rung2Pulse = `${r2P && !pen}`; }
      P(cb.get('hint'), sn.hintStage >= 1);
      const khM = getKbdHintsForPrefs(st.prefs);
      for (const [id] of ACTION_BUTTON_DEFS) {
        const b = cb.get(id);
        b?.classList.toggle('is-depressed', !b.disabled && dep?.controlId === id);
        const kh = Q(b, '.kbd-hint'); if (kh) { const ch = khM[id] || ''; kh.textContent = ch; kh.hidden = !ch; }
      }
    }

    H('keepsake-tray', !shKT);
    dc.inert = iS;
    G('keepsake-tray').inert = sn.deskPhase !== DP.SOLVED_SUMMARY;
    if (!shKT) { H('keepsake-share-slip', true); H('keepsake-confirm-slip', true); }
    else {
      const iL = bp === BP.MOBILE_LANDSCAPE, iW = bp === BP.DESKTOP_WIDE || bp === BP.DESKTOP_TWO_COL, shC = showKsCert(cm);
      const aOk = !art?.getStatus?.().artDisabled && root.dataset.forcedColors !== 'true', cE = G('keepsake-certificate');
      if (cE) { cE.hidden = !shC; cE.classList.toggle('is-compact', shC && !iW); }
      const iV = isVeinMode(st.mode), lKs = iV ? st.ledgers?.vein : st.ledgers?.classic;
      if (shC) {
        const dl = G('keepsake-ledger-dl');
        if (dl) {
          const tV = issueTime(st, ar), sV = lKs?.currentStreak > 0 ? `${lKs.currentStreak}-Day Streak` : `${lKs?.totalSolves || 1} Solved`;
          const rs = iW ? [['Time', tV], ['Seal', getSealSummaryLabel(st)], ['Edition', `${iV ? 'Vein' : 'Classic'} · ${TL[st.tier] || 'Easy'}`], ...(iV ? [['Alpha Fault', '9/9 Complete']] : []), ['Record', sV]]
            : [['Time', tV], ['Seal', getSealSummaryLabel(st)], ['Record', sV], ...(iV ? [['Vein', '9/9']] : [])];
          renderStats(dl, rs);
        }
      }
      const sls = G('keepsake-seals-row');
      if (sls) {
        sls.textContent = '';
        if (iL) sls.append(E('span', 'seal-pill', getSealSummaryLabel(st)));
        if (iV && !shC) sls.append(E('span', 'seal-pill is-vein', 'Alpha Fault 9/9'));
        if (st.activeClipCount >= PRESS_CLIPPINGS.length) sls.append(E('span', 'seal-pill', COMPLETE_ARCHIVE_LABEL));
        if (lKs?.currentStreak > 0 && !shC) sls.append(E('span', 'seal-pill', `${lKs.currentStreak}-Day Streak`));
        sls.hidden = !sls.childNodes.length;
      }
      const cl = st.newlyUnlockedClippingId, cR = cl !== null ? getClippingById(cl) : null, iPR = st?.practiceReplay, tE = G('keepsake-clip-thumb');
      if (tE) {
        const src = ((iW ? shC : cm?.spareH >= 220) && aOk && !!cR && !iPR) ? art?.getAssetSrc?.(BEAT_WOODCUT_KEYS[cR.beat]) : null;
        if (!src) {
          tE.hidden = true;
          tE.onload = null;
          tE.removeAttribute('src');
        } else if (tE.getAttribute('src') !== src) {
          tE.hidden = true;
          tE.onload = () => { if (tE.getAttribute('src') === src && tE.naturalWidth) tE.hidden = false; };
          tE.src = src;
          if (tE.complete) tE.onload();
        }
      }
      if (iPR) { T('keepsake-clip-kicker', 'PRACTICE REPLAY · RECORD PRESERVED'); T('keepsake-clip-title', 'Practice Replay · Official Record Preserved — View Edition Ledger'); }
      else if (cR) { T('keepsake-clip-kicker', `NEW PRESS CLIPPING #${String(cl).padStart(2, '0')} · ${cR.eraStamp}`); T('keepsake-clip-title', cR.headline); }
      else if (st.activeClipCount >= PRESS_CLIPPINGS.length) { T('keepsake-clip-kicker', COMPLETE_ARCHIVE_LABEL.toUpperCase()); T('keepsake-clip-title', `${COMPLETE_ARCHIVE_LABEL} — Master Archivist`); }
      else { T('keepsake-clip-kicker', `PRESS CLIPPINGS · ${st.activeClipCount}/${PRESS_CLIPPINGS.length} COLLECTED`); T('keepsake-clip-title', 'Open Press Clippings & Edition Ledger'); }
      const next = G('keepsake-next-btn'), old = choices.get(next);
      const nA = old?.kind === 'intro' && old.owner === st.puzzleInstanceId && !st.ledgers.vein.totalSolves ? old : resolveKeepsakeNextAction(st);
      bindChoice(next, nA, st); T('keepsake-next-label', nA.label);
      modeIcon(Q(G('keepsake-next-btn'), 'svg'), nA.isVein);
      syncOvSlip('keepsake', pKind(st, 'overwrite_slot') && G('drawer-editions')?.hidden !== false ? st.pendingConfirmation : null);
      if (!G('keepsake-share-slip')?.hidden && G('keepsake-share-text')) G('keepsake-share-text').value = buildOfflineShareCard(st);
    }

    const iDF = !!(sn.drawerAutoPaused && !sn.explicitPaused), curE = G('pause-curtain');
    if (curE) curE.dataset.foldReason = iDF ? 'drawer' : 'pause';
    H('pause-curtain', !iP || sc === 'cover');
    T('pause-subtitle', iDF ? 'Close panel to return to your sheet'
      : (ar.relaxed || st.relaxedTouched) ? 'Relaxed · board concealed' : 'Clock paused · board concealed');
    P(G('pause-sfx-toggle'), st.prefs.sfxEnabled); P(G('pause-music-toggle'), st.prefs.musicEnabled); P(G('pause-lamp-toggle'), st.prefs.theme === 'night_lamp');
  }

  let editionRequest, returnMode;
  function renderEditions(st) {
    if (G('drawer-editions')?.hidden) return;
    const request = pKind(st, 'overwrite_slot') ? st.pendingConfirmation : null;
    const prior = editionRequest?.requested;
    const cancel = prior && !request;
    if (cancel) aEdM = returnMode;
    const fresh = request !== editionRequest;
    if (fresh && request) returnMode = aEdM;
    editionRequest = request;
    const iV = aEdM === 'vein';
    P(G('ed-mode-classic'), !iV); P(G('ed-mode-vein'), iV);
    T('ed-vein-summary', iV ? '9 chamfered sage squares form one extra 1–9 group' : 'Pure 9×9 logic — every row, column, and 3×3 box holds 1–9');
    const sE = G('editions-slots');
    T('ed-defaults', 'New issues: ' + issueRules(st));
    if (sE) {
      sE.textContent = '';
      ['Desk Edition 1 · Classic', 'Desk Edition 2 · Thermal Vein', 'Desk Edition 3 · Free / Primer'].forEach((fb, i) => {
        const s = st.slots?.[i], b = button('keycap slot-btn'), mt = E('span', 'slot-meta');
        b.disabled = !s; P(b, st.activeSlotIndex === i);
        mt.append(E('span', 'slot-title', s ? s.label : fb), E('span', 'slot-sub tabular', s ? (`${s.solved ? 'Solved · ' : ''}${s.filledCount}/81 · ${issueRules(st, s)}${s.isStaleDate ? ' · Prior day' : ''}`) : 'Available'));
        b.append(mt); b.addEventListener('click', () => { if (s) { uKcp('editions_slot'); act.switchSlot?.(i); } }); sE.append(b);
      });
    }
    bindChoice(G('ed-intro-alpha-btn'), { kind: 'intro' }, st);
    const dn = new Set(getTodayCompletedTiers(st, aEdM)), ft = getFeaturedTierForDate(st.todayDateKey);
    T('ed-daily-heading', `${formatDateShort(st.todayDateKey)} ${iV ? 'Thermal Vein' : 'Classic'} · ${dn.size}/4 Sweep`);
    const fT = (id, iD) => {
      const bx = G(id); if (!bx) return;
      for (const [i, tr] of DAILY_TIERS.entries()) {
        let b = bx.children[i];
        if (!b) {
          b = button('keycap');
          b.dataset.act = 'editions_tier';
          bx.append(b);
        }
        bindChoice(b, { kind: iD ? 'daily' : 'free', mode: aEdM, tier: tr }, st);
        b.textContent = iD ? `${TL[tr]}${tr === ft ? ' ★' : ''}` : `Free ${TL[tr]}`;
        delete b.dataset.solved;
        if (iD && dn.has(tr)) { b.dataset.solved = 'true'; const ck = E('span', iV ? 'tier-solved-badge is-vein' : 'tier-solved-badge', '✓'); SA(ck, 'aria-label', 'Solved'); b.append(ck); }
        if (iD) P(b, !!st.puzzleInstanceId && st.dateKey === st.todayDateKey && st.mode === aEdM && st.tier === tr);
      }
    };
    fT('ed-daily-tiers', true); fT('ed-free-tiers', false);
    syncOvSlip('editions', request, fresh);
    if (cancel) {
      const target = prior.kind === 'intro' ? G('ed-intro-alpha-btn') : G(`ed-${prior.kind}-tiers`).children[DAILY_TIERS.indexOf(prior.tier)];
      if (tryFocus(target)) target.scrollIntoView({ block: 'center' });
    }
  }

  function renderFN() {
    const dg = G('field-note-diagram'); if (!dg) return;
    const br = ALPHA_BRIDGES[aBr] || ALPHA_BRIDGES.r1, bS = new Set(br.cells);
    const line = (br.lineKind === 'row' ? 'Row ' : 'Column ') + (br.lineIdx + 1);
    SA(dg, 'aria-label', line + ' and the Thermal Vein');
    T('bridge-key', `Keep both shared squares (+). Seven dashes mark the rest of ${line}. Seven dots mark the rest of the Vein.`);
    dg.textContent = '';
    for (let i = 0; i < CELL_COUNT; i++) {
      const onLine = (br.lineKind === 'row' ? CELL_ROW : CELL_COL)[i] === br.lineIdx;
      dg.append(bS.has(i) ? E('div', 'fn-cell is-bridge', '+') :
        IS_VEIN_CELL[i] ? E('div', 'fn-cell is-vein', '•') :
        onLine ? E('div', 'fn-cell is-line', '–') : E('div', 'fn-cell'));
    }
    T('field-note-caption', br.caption);
    for (const b of QA(doc, '.bridge-btn')) P(b, b.dataset.bridge === aBr);
  }

  function selectSection(tab) {
    const beat = tab.dataset.beat;
    if (beat !== asB) {
      uKcp('scrapbook_filter');
      asB = beat;
      if (beat !== 'all' && String(getClippingById(selCl)?.beat) !== beat) selCl = null;
      render();
    }
    tryFocus(tab);
  }

  function markCurrent(card, current) {
    card.classList.toggle('is-selected', current);
    SA(card, 'aria-current', String(current));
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
      if (cR.id === 1) {
        const link = G('ed-bridges-link').cloneNode(true);
        link.removeAttribute('id');
        rd.append(link);
      }
    } else {
      const rw = E('div', 'slip-actions'), bk = button('keycap keycap-sm', lScr === 'cover' ? 'Return to Front Page' : 'Return to Desk');
      bk.dataset.act = 'closeDrawer'; rw.append(bk);
      SA(hd, 'role', 'heading'); SA(hd, 'aria-level', '4');
      rd.append(hd, E('p', 'clip-morgue-stub', formatLockedMorgueStub(cR, bM)), E('p', 'slip-text', CLIPPING_ORDER), rw);
    }
  }

  function renderPressroom(st, sc) {
    if (G('drawer-pressroom')?.hidden) return;
    const p = st.prefs, ar = getActRules(st), actU = Boolean(st.puzzleInstanceId && !st.solved);
    for (const [id, v] of [['qs-sfx-toggle', p.sfxEnabled], ['qs-music-toggle', p.musicEnabled], ['qs-lamp-toggle', p.theme === 'night_lamp'], ['set-relaxed', p.relaxedDefault], ['set-pure', p.pureNewsprint], ['set-conflict', p.conflictFirst], ['set-autocheck', p.autoCheck], ['set-direct-desk', p.openDirectToDesk], ['set-hc', p.highContrast], ['set-largeprint', p.largePrint], ['set-singlekey', p.singleKeyShortcuts]]) SW(G(id), v);
    for (const [id, dif, txt, canA] of [
      ['relaxed', actU && ar.relaxed !== !!p.relaxedDefault, ar.relaxed ? 'Active issue is Relaxed; default is Timed.' : 'Active issue is Timed; default is Relaxed.', !ar.relaxed || (!st.firstMoveArmed && !(st.moveCount | 0))],
      ['pure', actU && ar.pureNewsprint !== !!p.pureNewsprint, ar.pureNewsprint ? 'Active issue is Pure Newsprint; default is Standard.' : 'Active issue is Standard; default is Pure Newsprint.', true],
      ['autocheck', actU && ar.autoCheck !== !!p.autoCheck, ar.autoCheck ? 'Auto-Check is ON here; default is OFF.' : 'Auto-Check is OFF here; default is ON.', true],
    ]) { H(`set-${id}-active-note`, !dif); if (dif) { T(`set-${id}-active-text`, txt); H(`set-${id}-apply-btn`, !canA); } }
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
      if (wr && wr.conflict !== tc) {
        wr.conflict = tc;
        wr.textContent = '';
        if (tc) for (const [ch, lb, cl] of [['load_latest', 'Load Latest', 'btn-primary-sm'], ['keep_local', 'Keep Local', '']]) {
          const b = button(`keycap keycap-sm ${cl}`.trim(), lb);
          b.addEventListener('click', () => {
            if (gs.getState().saveStatus.tabConflict !== tc) return;
            uKcp('pressroom_conflict'); act.resolveTabConflict?.(ch); tryFocus(G('tab-' + apTab));
          }); wr.append(b);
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
        if (aC) sE.append(E('span', 'beat-seal-chip is-complete', COMPLETE_ARCHIVE_LABEL));
      }
      const gE = G('scrapbook-grid');
      if (gE) {
        const uS = new Set(st.unlockedClippings || []), rS = new Set(st.readClippings || []);
        gE.textContent = '';
        for (const cR of PRESS_CLIPPINGS) {
          const id = cR.id, bM = CLIPPING_BEATS[cR.beat - 1];
          if (asB !== 'all' && `${cR.beat}` !== asB) continue;
          const ok = uS.has(id), un = ok && !rS.has(id), c = button(`keycap clip-card ${ok ? 'is-unlocked' : 'is-locked'}`);
          markCurrent(c, selCl === id);
          c.dataset.clipId = `${id}`; c.dataset.deckle = `${cR.deckleIdx}`; c.dataset.cant = `${cR.cantDeg}`;
          c.style.setProperty('--clip-cant', `${cR.cantDeg}deg`);
          const pp = E('span', `clip-card-paper clip-deckle-${cR.deckleIdx}${cR.deckleMirror ? ' is-mirrored' : ''}`), eR = E('span', 'clip-era-row');
          eR.append(E('span', 'clip-era', ok ? `#${String(id).padStart(2, '0')} · ${cR.eraStamp}` : cR.eraStamp));
          if (un) eR.append(E('span', 'clip-unread-tag', 'NEW'));
          pp.append(eR, E('span', 'clip-headline', ok ? cR.headline : `${bM.shortTitle} · #${String(id).padStart(2, '0')}`));
          if (ok && cR.isLegend) pp.append(E('span', 'legend-stamp', '[LOCAL LEGEND]'));
          c.append(pp);
          c.addEventListener('click', () => {
            uKcp('scrapbook_card'); selCl = id;
            for (const o of QA(gE, '.clip-card.is-selected')) markCurrent(o, false);
            markCurrent(c, true);
            if (ok && !rS.has(id)) { rS.add(id); Q(c, '.clip-unread-tag')?.remove(); act.markClippingRead?.(id); }
            renderReader(gs.getState());
            jumpTo(G('scrapbook-reader'), Q(gE, '.is-selected'));
            const nm = `#${String(id).padStart(2, '0')}`;
            announce('polite', ok ? `Clipping ${nm}: ${cR.headline}` : `Clipping ${nm} locked. ${formatLockedMorgueStub(cR, bM)} ${CLIPPING_ORDER}`);
          });
          gE.append(c);
        }
      }
      renderReader(st);
      for (const [dId, ld, mk] of [['ledger-classic-stats', st.ledgers?.classic, 'classic'], ['ledger-vein-stats', st.ledgers?.vein, 'vein']]) {
        const dl = G(dId); if (!dl || !ld) continue;
        renderStats(dl, [["Today's Sweep", `${getTodayCompletedTiers(st, mk).length}/4`], ['Editions Solved', `${ld.totalSolves || 0}`], ['Current Streak', `${ld.currentStreak || 0} d`], ['Best Streak', `${ld.bestStreak || 0} d`], ['Clean Ink Seals', `${ld.cleanInkSolves || 0}`], ['Pure Newsprint', `${ld.pureNewsprintSolves || 0}`], ...DAILY_TIERS.map((t) => [`Best ${TL[t]}`, ld.bestTimesMs?.[t] ? formatTimerClock(ld.bestTimesMs[t]) : '—'])]);
      }
    } else if (apTab === 'colophon') {
      T('lock-help', lockGuide(p));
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

  function showDrawer(iE) {
    H('drawer-backdrop', false); H('drawer-editions', !iE); H('drawer-pressroom', iE);
  }

  function openDrawerUi(name, op = null) {
    forgetQuestions(); clearToast();
    const cd = op || (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
    if (!cd?.closest?.('.broadsheet-drawer') || !dOpen) dOpen = cd;
    const iE = name === 'editions';
    if (iE) { editionRequest = null; aEdM = isVeinMode(gs.getState().mode) ? 'vein' : 'classic'; }
    if (name === 'scrapbook' || name === 'ledgers') apTab = 'scrapbook';
    else if (name === 'colophon') apTab = 'colophon';
    else if (name === 'settings' || name === 'pressroom') apTab = 'settings';
    showDrawer(iE);
    const drawer = G(iE ? 'drawer-editions' : 'drawer-pressroom');
    uim?.startDrawer(drawer); render();
    tryFocus(gFoc(drawer)[0]);
    if (!iE) G('press-scroll').scrollTop = 0;
    if (name === 'ledgers') jumpTo(G('scrapbook-ledgers-section'), G('btn-jump-ledgers'));
    else if (name === 'scrapbook') { const bd = Q(G('drawer-pressroom'), '.drawer-body'); if (bd) bd.scrollTop = 0; }

  }

  function closeDrawerUi() {
    uim?.endFold();
    clearToast(); forgetQuestions(); cmtSl('sfx', 'qs-sfx-slider', 'sfxVolume'); cmtSl('music', 'qs-music-slider', 'musicVolume');
    for (const id of ['drawer-backdrop', 'drawer-editions', 'drawer-pressroom']) H(id, true);
    const sn = fsm.getSnapshot(); syncFocus(lScr, sn);
    const op = dOpen; dOpen = null;
    if (!tryFocus(op)) { if (sn.deskPhase === DP.PAUSED_CURTAIN && lScr !== 'cover') tryFocus(G('btn-resume')); else if (lScr === 'cover') tryFocus(G('cover-primary-cta')); else fAC(); }
  }

  let notesTimeout = null;
  function syncLessons(st) {
    if (!st.prefs.conflictFirst || !st.conflictPairs.length) {
      if (ow?.kind === 'rung1_conflict') { ow = null; we = false; }
      lAnn.retractClash();
    }
    if (ow?.kind !== 'rung2' || we || cm?.hintDockMode !== 'two_state') {
      clearTimeout(notesTimeout); notesTimeout = null;
    } else if (st.grid.some((v, i) => v && !st.givens[i])) {
      ow = null;
      clearTimeout(notesTimeout); notesTimeout = null;
    } else if (!notesTimeout) {
      notesTimeout = setTimeout(() => { notesTimeout = null; ow = null; render(); }, 10000);
    }
  }

  const choices = new WeakMap();
  let printedDay, midnight, pressed;
  function bindChoice(button, action, st) {
    if (!action) return choices.delete(button);
    choices.set(button, { ...action, owner: st.puzzleInstanceId, revision: st.saveStatus.lastSyncedRevision,
      dateKey: action.kind === 'daily' ? st.todayDateKey : null });
  }
  function refreshDay() {
    if (printedDay && printedDay !== gs.todayKey()) {
      render();
      announce('polite', formatDateShort(printedDay) + ' · Editions updated');
    }
  }
  function render(expSc) {
    const st = gs.getState(), sn = fsm.getSnapshot(), sc = expSc || lScr || st.screen || 'cover';
    if (printedDay !== st.todayDateKey) {
      printedDay = st.todayDateKey;
      clearTimeout(midnight);
      const now = new Date(Date.now());
      midnight = setTimeout(refreshDay, now.setHours(24, 0, 0, 0) - Date.now());
    }
    syncLessons(st);
    if (aCR && sn.controlsPointerId === null) { aCR = null; stopHC(); }
    if (sc !== lScr) {
      forgetQuestions(); clearToast(); resultPress = null;
      if (sc === 'solved') announce('polite', 'EXTRA! SOLVED · ' + getSealSummaryLabel(st));
    }
    lScr = sc; const ic = sc === 'cover', ar = getActRules(st);
    H('front-cover', !ic); H('broadsheet-desk', ic);
    applyThemeAttrs(st.prefs, {
      reducedMotion: sn.reducedMotion, motionPref: sn.motionPref,
      forcedColors: root.dataset.forcedColors === 'true',
      woodcutInvert: root.dataset.forcedColors === 'true' ? (root.dataset.woodcutInvert === 'true') : (st.prefs.theme === 'night_lamp'),
      activePureNewsprint: (!ic && st.puzzleInstanceId) ? ar.pureNewsprint : st.prefs.pureNewsprint,
    });
    if (ic) renderCover(st); else { renderHeaders(st, sn, sc); renderGridA11y(st, sn); renderDock(st, sn, sc); renderTray(st, sn, sc); }
    const ss = st.saveStatus || {}, tc = ss.tabConflict || null, qe = !!ss.quotaExceeded;
    const aKey = tc ? `tab:${tc.diskRevision || tc.detectedAt || 1}` : (qe ? `quota:${ss.bannerMessage || '1'}` : '');
    const aMsg = tc ? 'Another tab updated this edition — open Pressroom to Load Latest or Keep Local.' : (qe ? (ss.bannerMessage || 'Storage full — progress cannot save. Open Pressroom.') : '');
    for (const id of ['btn-menu', 'btn-land-menu', 'btn-solved-menu', 'btn-land-solved-menu']) {
      const btn = G(id); if (!btn) continue;
      if (tc || qe) { btn.dataset.alert = 'true'; SA(btn, 'aria-label', tc ? 'Open Pressroom menu (Edition updated in another tab)' : 'Open Pressroom menu (Storage full warning)'); }
      else { btn.removeAttribute('data-alert'); SA(btn, 'aria-label', 'Open Pressroom menu'); }
    }
    if (!sn.activeDrawer) { if (!G('drawer-backdrop')?.hidden) closeDrawerUi(); }
    else { const iE = sn.activeDrawer === 'editions'; showDrawer(iE); if (iE) renderEditions(st); else renderPressroom(st, sc); }
    if (!ic && !sn.activeDrawer) { if (aKey && aKey !== lAk) { lAk = aKey; announce('assertive', aMsg); showToast(aMsg, 4200, true); } else if (!aKey) lAk = ''; }
    scores.sync();
    // On a restored draft the onboarding reset renders before the first explicit screen.
    if (cm && (expSc || lPk !== null)) syncArt(sc, st, sn);
    syncFocus(sc, sn);
    if (question && (!question.current() || !visible(question.slip))) forgetQuestions();
  }

  const kdB = G('btn-kbd-disclosure');
  if (kdB && G('kbd-settings-body')) { const ic = !!win?.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches; SA(kdB, 'aria-expanded', `${!ic}`); H('kbd-settings-body', ic); }

  const clns = [];
  const on = (t, ev, fn) => { if (t?.addEventListener) { t.addEventListener(ev, fn); clns.push(() => t.removeEventListener(ev, fn)); } };
  const scores = bindPortalScores(win, gs.getEarnedTime, G, on, tryFocus);
  // The overview stays put. Two 3×3 choices give every square a large contact.
  const picker = E('div', 'box-picker'), choose = E('button', 'keycap', 'Boxes');
  picker.append(choose);
  SA(choose, 'aria-label', 'Boxes · Choose a box, then a square');
  function closePicker(restore) {
    if (!dc.classList.contains('picking')) return;
    picker.replaceChildren(choose);
    dc.classList.remove('picking');
    if (restore) tryFocus(choose);
    return true;
  }
  // Browsers can suppress the click following a canceled drag. Handle
  // physical releases here and leave click for keyboard and assistive input.
  function pickerInput(key, action) {
    let start, layout;
    const apply = () => {
      if (dc.contains(key) && !dc.closest('[hidden],[inert]')) action();
    };
    key.onpointerdown = e => {
      if (e.button || !e.isPrimary) return;
      e.preventDefault(); // A synthesized mousedown after release steals the new focus.
      start = e;
      layout = cm;
      key.setPointerCapture(e.pointerId);
    };
    key.onpointercancel = () => { start = null; };
    key.onpointermove = key.onpointerup = e => {
      if (start?.pointerId !== e.pointerId) return;
      if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > (e.pointerType === 'mouse' ? 14 : 12)) start = null;
      if (start && e.type === 'pointerup') { start = null; if (layout === cm) apply(); }
    };
    key.onclick = e => { if (!e.detail) apply(); };
  }
  function showPicker(box) {
    dc.classList.add('picking');
    const cancel = E('button', 'keycap', box ? box.label + ' · Cancel' : 'Cancel');
    pickerInput(cancel, () => closePicker(true));
    picker.replaceChildren(cancel);
    const grid = gs.getState().grid;
    for (let i = 0; i < 9; i++) {
      const cell = box?.cells[i], house = HOUSES[18 + i];
      const key = E('button', 'keycap', box ? grid[cell] || '·' : house.label);
      if (box) SA(key, 'aria-label', cells[cell].getAttribute('aria-label'));
      pickerInput(key, () => {
        if (!box) return showPicker(house);
        closePicker();
        actKbd(cell);
      });
      picker.append(key);
    }
    tryFocus(cancel.nextSibling);
  }
  pickerInput(choose, () => showPicker());
  on(G('square-nav'), 'click', e => {
    const b = e.target.closest('button'), sn = fsm.getSnapshot();
    if (!b || b.disabled || G('square-nav').inert || !cm.navigatorWidth) return;
    closePicker();
    if (b.id === 'stamp-lock') return actKbd(sn.selectedCell);
    const i = sn.selectedCell >= 0 ? sn.selectedCell : 40;
    const wrap = n => (n + 9) % 9;
    const cell = 9 * wrap(CELL_ROW[i] + Number(b.dataset.row || 0)) + wrap(CELL_COL[i] + Number(b.dataset.col || 0));
    fsm.selectCell(cell, { source: 'user', toggleDeselect: false });
    act.onBoardInteraction?.({ selectedCell: cell });
    announce('polite', cells[cell].getAttribute('aria-label'));
  });
  on(Q(doc, '.skip-link'), 'click', (e) => { e.preventDefault(); if (lScr === 'cover') tryFocus(G('cover-primary-cta')); else fAC(); });

  on(G('press-scroll'), 'focusin', ({ target }) => {
    target.closest('.inline-slip,.setting-row,.drawer-wire')?.scrollIntoView({ block: 'nearest' });
    target.scrollIntoView({ block: 'nearest' });
  });
  const selTab = (t) => {
    forgetQuestions();
    apTab = t || 'settings';
    if (apTab === 'scrapbook') au?.enterScrapbookReprise?.();
    else if (act.enterPauseMuffle) act.enterPauseMuffle();
    else au?.enterPauseMuffle?.();
    render();
    Q(G('press-scroll'), '.drawer-body').scrollTop = 0;
    G('pressroom-tabs').scrollIntoView({ block: 'start' });
  };
  on(Q(G('consult-dock'), '.consult-prose-scroll'), 'scroll', syncOvCue);

  // On touch the compatibility click can land on a new button under the lifted finger.
  const resultButton = el => el.closest?.('#keepsake-tray button,.solved-ribbon button');
  let resultPress;
  on(win, 'focus', refreshDay);
  on(doc, 'visibilitychange', () => { if (!doc.hidden) refreshDay(); });
  const remember = e => { pressed = choices.get(e.target.closest?.('button')); };
  on(doc, 'keydown', e => {
    if (!e.repeat) remember(e);
    else if (e.key === 'Enter' && choices.has(e.target)) e.preventDefault();
  });
  on(doc, 'pointerdown', e => {
    remember(e);
    const button = resultButton(e.target);
    resultPress = button && fsm.isKeepsakeCtaArmed() ? { button, id: e.pointerId } : null;
  });
  on(doc, 'pointercancel', () => { resultPress = null; });
  on(G('app-shell'), 'click', (e) => {
    const sg = e.target.closest?.('.seg-btn[data-pref]'); if (sg) { uKcp('seg_pref'); act.setPrefs?.({ [sg.dataset.pref]: sg.dataset.val }); return; }
    const fl = e.target.closest?.('.chip-filter[data-beat]'); if (fl) return selectSection(fl);
    const br = e.target.closest?.('.bridge-btn[data-bridge]'); if (br) { uKcp('field_note_bridge'); aBr = br.dataset.bridge || 'r1'; renderFN(); return; }
    const tg = e.target.closest?.('[data-act]'); if (!tg || tg.disabled) return;
    if (resultButton(tg)) {
      const press = resultPress;
      resultPress = null;
      if (!visible(tg) || !fsm.isKeepsakeCtaArmed() || !tg.getClientRects().length) return;
      if (e.detail && (press?.button !== tg || (e.pointerId > 0 && e.pointerId !== press.id))) return;
    } else if (tg.closest('#desk-top-bar,#landscape-strip') && fsm.getSnapshot().solvedCommitted) return;
    const a = tg.dataset.act, ag = tg.dataset.arg;
    if (['applySlotRule', 'requestPure', 'requestAutoCheck'].includes(a)) forgetQuestions();
    if (a !== 'toggleTheme') uKcp(a);
    if (choices.has(tg)) {
      const before = pressed || choices.get(tg);
      pressed = null;
      refreshDay();
      const choice = choices.get(tg);
      if (JSON.stringify(before) === JSON.stringify(choice)) act.openChoice(choice, !!tg.closest('#drawer-editions'));
      else announce('polite', 'Editions updated · Choose again');
      return;
    }
    const askPure = (nv, slotOnly) => {
      const st = gs.getState();
      if (st.firstMoveArmed && !st.solved) { pPt = { value: nv, slotOnly }; T('preview-pure-text', nv ? 'Turning Pure Newsprint ON mid-solve bakes current notes; Pure seal requires Move-0 (both Hint and Check waive honor seals).' : 'Turning Pure Newsprint OFF restores highlights & counts and forfeits Pure seal.'); revealPreview('preview-pure-slip', tg); }
      else if (slotOnly) act.setActiveSlotRule?.('pureNewsprint', nv); else act.setPrefs?.({ pureNewsprint: nv });
    };
    const mp = {
      ackCoverWire: () => { const st = gs.getState(); ackedBannerText = st.saveStatus?.tabConflict?.message || st.saveStatus?.bannerMessage || ''; render(); },
      applySlotRule: () => {
        const st = gs.getState(), p = st.prefs, ar = getActRules(st);
        if (ag === 'relaxed') {
          const nv = !!p.relaxedDefault;
          if (nv && !ar.relaxed && !st.solved && (st.firstMoveArmed || (st.moveCount | 0) > 0)) { revealPreview('preview-relaxed-slip', tg); }
          else act.setActiveSlotRule?.('relaxed', nv);
        }
        else if (ag === 'pureNewsprint') askPure(!!p.pureNewsprint, true);
        else if (ag === 'autoCheck') { if (p.autoCheck) { pAcSlot = true; revealPreview('preview-autocheck-slip', tg); } else act.setActiveSlotRule?.('autoCheck', false); }
      },
      togglePref: () => { if (ag === 'relaxedDefault') H('preview-relaxed-slip', true); act.togglePref?.(ag); }, toggleTheme: () => act.toggleTheme?.({ tugLamp: true }),
      openDrawer: () => act.openDrawer?.(ag, tg), closeDrawer: () => act.closeDrawer?.(),
      openBridges: () => { act.openDrawer?.('colophon', tg); scrollInto(G('field-note-diagram')?.closest?.('section') || G('field-note-diagram'), 'start'); tryFocus(Q(doc, '#panel-colophon .bridge-btn[aria-pressed="true"]') || Q(doc, '#panel-colophon .bridge-btn')); },
      pause: () => act.pause?.(), resume: () => act.resume?.(), goToCover: () => { act.closeDrawer?.(); act.goToCover?.(); },
      reopenHint: () => act.reopenHintFromSwap?.(), dismissSwap: () => { we = false; act.dismissConsult?.(); },
      showEl: () => ask(ag), hideEl: () => closeSlip(ag),
      confirmRestart: () => { if (accept(tg.closest('.inline-slip').id, tg)) { act.closeDrawer?.(); act.restart?.(); } },
      keepsakeClip: () => { const st = gs.getState(), cl = st.newlyUnlockedClippingId; if (cl !== null && !st?.practiceReplay) { selCl = cl; asB = 'all'; act.markClippingRead?.(cl); act.openDrawer?.('scrapbook', tg); } else act.openDrawer?.('ledgers', tg); },
      jumpLedgers: () => { jumpTo(G('scrapbook-ledgers-section'), G('btn-jump-ledgers')); announce('polite', 'Jumped to Separated Edition Ledgers'); },
      keepsakeNew: () => act.openDrawer?.('editions', tg),
      openScores: () => e.isTrusted && scores.open(tg), shareScore: () => e.isTrusted && scores.share(),
      keepsakeShare: () => { const s = G('keepsake-share-slip'), tx = G('keepsake-share-text'); if (tx) tx.value = buildOfflineShareCard(gs.getState()); if (s) { if (s.hidden) s.hidden = false; else closeSlip('keepsake-share-slip'); } },
      selectShare: () => { G('keepsake-share-text')?.focus(); G('keepsake-share-text')?.select(); },
      copyShare: () => {
        const tx = G('keepsake-share-text')?.value || buildOfflineShareCard(gs.getState()), inSlip = !G('keepsake-share-slip')?.hidden;
        const okC = () => {
          if (inSlip) { T('keepsake-share-copy', 'Copied ✓'); announce('polite', 'Proof card copied'); if (cTmr) clearTimeout(cTmr); cTmr = setTimeout(rstCopy, 2200); cTmr?.unref?.(); }
          else showToast('Proof card copied');
        };
        if (win?.navigator?.clipboard?.writeText) win.navigator.clipboard.writeText(tx).then(okC).catch(() => { G('keepsake-share-text')?.select(); inSlip ? announce('polite', 'Press Ctrl+C to copy') : showToast('Press Ctrl+C to copy'); });
        else { G('keepsake-share-text')?.select(); inSlip ? announce('polite', 'Select and copy proof card text') : showToast('Select and copy proof card text'); }
      },
      setEdMode: () => { aEdM = ag === 'vein' ? 'vein' : 'classic'; render(); },
      cancelPending: () => act.cancelPendingEdition?.(), confirmPending: () => act.confirmPendingEdition?.(),
      setTab: () => selTab(ag),
      confirmRelaxed: () => { closeSlip('preview-relaxed-slip'); act.setActiveSlotRule?.('relaxed', true); },
      requestPure: () => { H('preview-pure-slip', true); pPt = null; act.setPrefs?.({ pureNewsprint: !gs.getState().prefs.pureNewsprint, applyToActiveSlot: false }); }, cancelPure: () => closeSlip('preview-pure-slip'),
      confirmPure: () => { const t = pPt; closeSlip('preview-pure-slip'); if (t !== null) (t.slotOnly ? act.setActiveSlotRule?.('pureNewsprint', t.value) : act.setPrefs?.({ pureNewsprint: t.value, applyToActiveSlot: false })); },
      requestAutoCheck: () => { pAcSlot = false; if (!gs.getState().prefs.autoCheck) { revealPreview('preview-autocheck-slip', tg); } else act.setPrefs?.({ autoCheck: false, applyToActiveSlot: false }); },
      confirmAutoCheck: () => { const so = pAcSlot; closeSlip('preview-autocheck-slip'); if (so) act.setActiveSlotRule?.('autoCheck', true); else act.setPrefs?.({ pureNewsprint: false, autoCheck: true, applyToActiveSlot: false }); },
      toggleKbd: () => { const op = tg.getAttribute('aria-expanded') === 'true'; SA(tg, 'aria-expanded', `${!op}`); H('kbd-settings-body', op); },
      clearStep1: () => ask('set-clear-step1'),
      clearStep2: () => { if (accept('set-clear-step1', tg)) ask('set-clear-step2'); },
      confirmClearAll: () => {
        if (!accept('set-clear-step2', tg)) return;
        const result = act.clearAllData();
        if (result.ok) {
          selCl = null; asB = 'all';
          tryFocus(G('cover-primary-cta'));
          return;
        }
        const message = result.reason === 'forward_schema'
          ? 'Nothing erased. A newer save is protected.'
          : 'Could not erase device data. Your progress is still here.';
        T('clear-error', message); H('clear-error', false);
        tryFocus(G('set-btn-clear-all'));
        G('clear-error').scrollIntoView({ block: 'center' });
        announce('assertive', message);
      },
    };
    mp[a]?.();
  });

  const bindTabs = (el, pick) => on(el, 'keydown', (e) => {
    const ts = Array.from(QA(el, '[role="tab"]')), i = ts.indexOf(doc.activeElement); if (i < 0 || !ts.length) return;
    const ni = e.key === 'ArrowRight' ? (i + 1) % ts.length : (e.key === 'ArrowLeft' ? (i - 1 + ts.length) % ts.length : (e.key === 'Home' ? 0 : (e.key === 'End' ? ts.length - 1 : -1)));
    if (ni >= 0) { e.preventDefault(); pick(ts[ni]); tryFocus(ts[ni]); }
  });
  bindTabs(G('pressroom-tabs') || Q(doc, '.pressroom-tabs'), (t) => { uKcp('pressroom_tab'); selTab(t.dataset.arg || 'settings'); });
  bindTabs(G('scrapbook-filters'), selectSection);

  for (const [k, sId, vId, pK] of [['sfx', 'qs-sfx-slider', 'qs-sfx-val', 'sfxVolume'], ['music', 'qs-music-slider', 'qs-music-val', 'musicVolume']]) {
    const sl = G(sId);
    on(sl, 'input', () => {
      const v = +sl.value / 100; T(vId, `${Math.round(v * 100)}%`);
      if (k === 'sfx') dSx = v; else dMu = v;
      if (act.previewAudioVolume) act.previewAudioVolume(k, v); else if (k === 'sfx') au?.setSfxVolume?.(v); else au?.setMusicVolume?.(v);
    });
    for (const en of ['change', 'pointerup', 'blur']) on(sl, en, () => cmtSl(k, sId, pK));
  }

  const bPos = (e) => { const r = go.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  on(go, 'pointerdown', (e) => {
    closePicker();
    if (e.button > 0) return;
    if (we) { we = false; if (ow?.kind !== 'visit1') act.dismissConsult?.(); }
    const sn = fsm.getSnapshot();
    if (sn.solvedCommitted) {
      e.preventDefault();
      if (sn.deskPhase === DP.VICTORY_RIBBON_SETTLE) act.skipVictory?.();
      return;
    }
    const cB = e.target.closest?.('.grid-cell');
    const r = fsm.boardPointerDown({ pointerId: e.pointerId, ...bPos(e), cell: cB ? +cB.dataset.cell : undefined, pointerType: e.pointerType || 'touch', metrics: cm });
    if (r?.ok) { try { go.setPointerCapture(e.pointerId); } catch {} act.onBoardInteraction?.(r); }
  });
  on(go, 'pointermove', (e) => { const r = fsm.boardPointerMove({ pointerId: e.pointerId, ...bPos(e), metrics: cm }); if (r?.gliding) act.onBoardInteraction?.(r); });
  on(go, 'pointerup', (e) => { const r = fsm.boardPointerUp({ pointerId: e.pointerId, ...bPos(e), metrics: cm }); if (r?.ok || r?.reason === 'peer_blocked') act.onBoardInteraction?.(r); });
  on(go, 'pointercancel', (e) => fsm.boardPointerCancel({ pointerId: e.pointerId }));

  function actKbd(c) {
    const sn = fsm.getSnapshot(), st = gs.getState();
    if (sn.solvedCommitted) return;
    fsm.selectCell(c, { source: 'user', toggleDeselect: false });
    if (sn.digitFirstLocked > 0) act.onBoardInteraction?.(fsm.executeDigitOnCell(c, sn.digitFirstLocked));
    else { announce('polite', formatCellAriaLabel(c, st, (st.grid[c] | 0) > 0 ? 0 : gs.getVisibleNotes(c), hintSpot(st))); act.onBoardInteraction?.({ selectedCell: c }); }
    if (!fsm.getSnapshot().solvedCommitted) tryFocus(cells[c]);
  }
  on(go, 'click', (e) => {
    const cell = e.target.closest?.('.grid-cell');
    if (cell && !e.detail && !fsm.shouldIgnoreSyntheticClick(e, 'grid', +cell.dataset.cell)) actKbd(+cell.dataset.cell);
  });

  // Pointer-up swaps the compact tray under the finger. Suppress the
  // compatibility mouse click that would hit the new panel (or its close key).
  // A different contact can solve before this finger lifts. Cancel its native
  // mousedown too, or it can move focus off the clipping without a click.
  for (const surface of [dc, go]) on(surface, 'touchend', e => {
    if (e.cancelable && fsm.getSnapshot().solvedCommitted) e.preventDefault();
  });
  on(dc, 'touchstart', (e) => {
    if (e.cancelable && e.target.closest('[data-ctrl=hint],[data-ctrl=proofread]')) e.preventDefault();
  });
  on(dc, 'pointerdown', (e) => {
    if (e.button > 0) return;
    const b = e.target.closest?.('[data-ctrl]'); if (!b || b.disabled) return;
    const cid = b.dataset.ctrl, d = cid === 'digit' ? +b.dataset.digit : 0;
    const r = fsm.controlsPointerDown({ pointerId: e.pointerId, controlId: cid, digit: d, x: e.clientX, y: e.clientY, pointerType: e.pointerType || 'touch' });
    if (r?.ok) { aCR = b.getBoundingClientRect(); try { b.setPointerCapture(e.pointerId); } catch {} if (cid === 'digit') startHC(); render(); }
  });
  const keyPoint = ({ pointerId, clientX: x, clientY: y }) => ({
    pointerId, x, y, insideButton: !!(aCR && x >= aCR.left - 8 && x <= aCR.right + 8 && y >= aCR.top - 8 && y <= aCR.bottom + 8),
  });
  on(dc, 'pointermove', (e) => {
    if (fsm.controlsPointerMove(keyPoint(e))?.cancelledBySlop && aCR) { aCR = null; stopHC(); render(); }
  });
  on(dc, 'pointerup', (e) => {
    const r = fsm.controlsPointerUp(keyPoint(e));
    if (r.ignored) return;
    aCR = null; stopHC();
    if ((!r?.ok && r?.reason !== 'peer_blocked') || r.cancelledBySlop) { render(); return; }
    if (r.action === 'control_tap') {
      cb.get(r.controlId)?.classList.remove('is-depressed');
      act.dispatchControl?.(r.controlId);
    } else act.onBoardInteraction?.(r);
  });
  on(dc, 'pointercancel', (e) => { if (fsm.controlsPointerCancel({ pointerId: e.pointerId }).ok) render(); });
  on(win, 'blur', () => { aCR = null; stopHC(); });
  on(dc, 'click', (e) => {
    if (dc.inert || e.detail !== 0) return;
    const b = e.target.closest?.('[data-ctrl]'); if (!b || b.disabled) return;
    if (fsm.shouldIgnoreSyntheticClick(e, 'tray', +b.dataset.digit || b.dataset.ctrl)) return;
    if (b.dataset.ctrl === 'digit') act.onBoardInteraction?.(fsm.tapDigitPad(+b.dataset.digit)); else act.dispatchControl?.(b.dataset.ctrl);
  });

  // Android Back: close the top dialog layer (a confirmation slip, then a drawer) the way Escape does. Returns false when none is open.
  function closeTopLayer() {
    if (closePicker(true)) return true;
    const sn = fsm.getSnapshot(), st = gs.getState(), vis = (id) => G(id) && !G(id).hidden;
    if (dismissQuestion()) return true;
    if (sn.activeDrawer === 'editions' && vis('editions-confirm-slip')) { act.cancelPendingEdition?.(); return true; }
    if (sn.activeDrawer) { act.closeDrawer?.(); return true; }
    if (vis('cover-confirm-slip') || vis('keepsake-confirm-slip')) { act.cancelPendingEdition?.(); return true; }
    if (vis('keepsake-share-slip')) { closeSlip('keepsake-share-slip'); return true; }
    const pk = st.pendingConfirmation?.kind, cn = { hint_pure_newsprint: act.cancelHint, proofread_pure_newsprint: act.cancelProofread, rewind_clean: act.cancelRewind }[pk];
    if (cn) { cn(); return true; }
    return false;
  }

  const isEdT = (el) => !!(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || el.closest?.('[contenteditable="true"]')));
  const mMap = { Shift: 'shift', Control: 'ctrl', Meta: 'meta', Alt: 'alt' };
  on(doc, 'keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && (resultButton(e.target) ? e.repeat || !fsm.isKeepsakeCtaArmed() : e.repeat && e.target.closest?.('#consult-dock'))) {
      e.preventDefault(); return;
    }
    if (mMap[e.key]) fsm.setModifier(mMap[e.key], true);
    const sn = fsm.getSnapshot(), st = gs.getState();
    const md = sn.activeDrawer === 'editions' ? G('drawer-editions') : (sn.activeDrawer ? G('drawer-pressroom') : (!G('pause-curtain')?.hidden ? G('pause-curtain') : null));
    if (md && e.key === 'Tab') {
      const its = gFoc(md);
      if (its.length) {
        if (e.shiftKey && doc.activeElement === its[0]) { e.preventDefault(); its[its.length - 1].focus(); return; }
        if (!e.shiftKey && doc.activeElement === its[its.length - 1]) { e.preventDefault(); its[0].focus(); return; }
      }
    }
    const cB = e.target?.closest?.('.grid-cell') || null;
    const cmD = resolveDeskKeyCommand(e, {
      keyboardPreset: st.prefs.keyboardPreset || 'standard', singleKeyShortcuts: st.prefs.singleKeyShortcuts !== false,
      screen: lScr, activeDrawer: sn.activeDrawer, paused: sn.deskPhase === DP.PAUSED_CURTAIN,
      canSkipVictory: sn.deskPhase === DP.VICTORY_RIBBON_SETTLE, isEditable: isEdT(e.target), onGridCell: !!cB,
    });
    if (!cmD) return;
    e.preventDefault();
    const tp = cmD.type;
    if (e.repeat && ['digit', 'erase', 'grid_activate'].includes(tp)) return;
    if (closePicker(tp === 'escape') && tp === 'escape') return;
    if (tp === 'escape') {
      if (dismissQuestion()) return;
      if (sn.activeDrawer === 'editions' && !G('editions-confirm-slip')?.hidden) return void act.cancelPendingEdition?.();
      if (sn.activeDrawer) return void act.closeDrawer?.();
      if (!G('cover-confirm-slip')?.hidden || !G('keepsake-confirm-slip')?.hidden) return void act.cancelPendingEdition?.();
      if (sn.deskPhase === DP.PAUSED_CURTAIN && sn.explicitPaused) return void act.resume?.();
      if (!G('keepsake-share-slip')?.hidden) return closeSlip('keepsake-share-slip');
      if (ow && st.consultDock?.kind === 'IDLE') { we = false; act.dismissConsult?.(); return void fAC(); }
      if (pKind(st, 'hint_pure_newsprint')) { (act.cancelHint || act.dismissConsult)?.(); return void fAC(); }
      if (pKind(st, 'proofread_pure_newsprint')) { act.cancelProofread?.(); return void fAC(); }
      if (pKind(st, 'rewind_clean')) { act.cancelRewind?.(); return void fAC(); }
      const dK = st.consultDock?.kind;
      if (dK === 'PROOFREAD_ERRORS' || dK === 'PROOFREAD_CLEAN' || dK === 'BOARD_FULL_CONFLICT') { act.dismissConsult?.(); return void fAC(); }
      const esc = fsm.handleEscape(); if (esc?.ok) act.onEscapeHandled?.(esc); return;
    }
    if (tp === 'resume') return void act.resume?.();
    if (tp === 'skip_victory') return void act.skipVictory?.();
    if (tp === 'grid_activate') return void actKbd(+cB.dataset.cell);
    if (tp === 'nav') {
      const cur = sn.selectedCell >= 0 ? sn.selectedCell : rov, r0 = CELL_ROW[cur], c0 = CELL_COL[cur];
      let r = r0, c = c0;
      if (cmD.home) { c = 0; if (cmD.toBoard) r = 0; } else if (cmD.end) { c = BOARD_SIZE - 1; if (cmD.toBoard) r = BOARD_SIZE - 1; }
      else {
        r = Math.max(0, Math.min(BOARD_SIZE - 1, r0 + cmD.dr)); c = Math.max(0, Math.min(BOARD_SIZE - 1, c0 + cmD.dc));
        if (r === r0 && c === c0) { au?.playCue?.('sfx_cell_select', { cell: cur, col: c, edgeDetent: true }); cells[cur]?.focus({ preventScroll: true }); return; }
      }
      const nx = r * BOARD_SIZE + c; fsm.selectCell(nx, { source: 'user', toggleDeselect: false }); cells[nx]?.focus({ preventScroll: true }); act.onBoardInteraction?.({ selectedCell: nx }); return;
    }
    if (tp === 'digit') return void act.onBoardInteraction?.((cmD.viaShift && sn.selectedCell >= 0) ? fsm.executeDigitOnCell(sn.selectedCell, cmD.digit, { viaShift: true }) : fsm.tapDigitPad(cmD.digit, { viaShift: cmD.viaShift }));
    if (['erase', 'undo', 'redo', 'pencil', 'hint', 'proofread'].includes(tp)) return void act.dispatchControl?.(tp);
    if (tp === 'lock_digit') {
      const result = fsm.toggleDigitLock();
      if (!result.ok) {
        const msg = result.reason === 'cell_first_only' ? NO_LOCK : LOCK_PROMPT;
        showToast(msg); announce('polite', msg);
      }
      return;
    }
    if (tp === 'pause') return void act.pause?.();
    if (tp === 'mute') return void act.toggleMute?.();
    if (tp === 'help') return void act.openDrawer?.('colophon', doc.activeElement);
  });
  on(doc, 'keyup', (e) => { if (mMap[e.key]) fsm.setModifier(mMap[e.key], false); });

  return {
    render, syncLayout, applyThemeAttrs, probeForcedColors, syncZoomTier, getZoomTier: () => zT,
    discardDocumentInput() {
      closePicker();
      dSx = dMu = ow = pPt = null; pAcSlot = r2P = we = false;
      clearToast(); lAnn.reset(); stopHC();
      const { boardPointerId, controlsPointerId } = fsm.getSnapshot();
      if (boardPointerId !== null && go.hasPointerCapture(boardPointerId)) go.releasePointerCapture(boardPointerId);
      if (controlsPointerId !== null) for (const b of cb.values()) {
        if (b.hasPointerCapture(controlsPointerId)) b.releasePointerCapture(controlsPointerId);
      }
      forgetQuestions();
    },
    announce, resetAnnouncer: () => lAnn.reset(), getAnnouncerStats: () => lAnn.getStats(),
    showToast, clearToast, openDrawerUi, closeDrawerUi, syncVictoryCeremony, focusActiveCell: fAC,
    closeTopLayer,
    setOnboardingWhisper(w) { ow = w ? { ...w } : null; we = false; render(); },
    getOnboardingWhisper: () => (ow ? { ...ow } : null),
    expandOnboardingWhisper(op = true) { we = !!op && !!ow; render(); },
    setRung2Pulse(a) { r2P = !!a; render(); },
    getCellButtons: () => cells,
    getControlButtonsOrder: () => (dc ? Array.from(QA(dc, '[data-ctrl]')).map((b) => (b.dataset.ctrl === 'digit' ? `digit:${b.dataset.digit}` : b.dataset.ctrl)) : []),
    dispose() { clearTimeout(midnight); clearTimeout(notesTimeout); if (cTmr) clearTimeout(cTmr); stopHC(); lAnn.dispose(); fcPr?.remove?.(); fcPr = null; if (tTmr) clearTimeout(tTmr); for (const fn of clns) fn(); clns.length = 0; },
  };
}
