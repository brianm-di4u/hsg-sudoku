// Layer 7: Entry point.

import { PALETTES } from './core/config.js';
import { rigContext, updateRigContext } from './core/rig-context.js';
import { HOUSES, isVeinMode } from './core/houses.js';
import { POPCOUNT, derivedValidMask, findNextStep } from './core/human-solver.js';
import { createGameState } from './core/state.js';
import { computeBoardLayoutMetrics } from './render/layout-metrics.js';
import { createArtLoader } from './render/art-loader.js';
import { createBroadsheetCanvas } from './render/broadsheet-canvas.js';
import { DESK_PHASES, createMotionFsm } from './render/motion-fsm.js';
import { createWebAudioEngine } from './audio/webaudio-engine.js';
import { createUiMotion } from './ui/ui-motion.js';
import {
  buildForcedColorsCanvasPalette, computeWoodcutInvert, createBroadsheetUi,
  findUnfinishedDraftSlot, formatTimerClock, getNotesKeyLabel, isTouchOrNoSingleKey,
  pickDailyTierForPlayer, resolveCoverBypassActions, resolveCoverPrimaryAction, resolveKeepsakeNextAction,
} from './ui/broadsheet-ui.js';

const doc = typeof document !== 'undefined' ? document : null;
const win = typeof window !== 'undefined' ? window : null;
const DP = DESK_PHASES, rc = rigContext, CONF = { confirmed: true };
const PA_KEYS = ['pureNewsprint', 'musicEnabled', 'musicVolume', 'sfxEnabled', 'sfxVolume'];
const ALL_C = Array.from({ length: 81 }, (_, i) => i);

let uiReady = false;
// UI and harness share the same action handlers. Attribute only harness writes,
// including a pending final move, without changing local awards or the timer.
let harnessWrite = false, seededIssue = false;
function testAction(action) {
  harnessWrite = true;
  try { return action(); } finally { harnessWrite = false; }
}
const gs = createGameState({ testInput: () => harnessWrite || seededIssue, onTabConflict: () => { if (uiReady) ui.render(scr); } }), S = () => gs.getState(), initP = S().prefs;
const au = createWebAudioEngine({ rigContext: rc, ...initP, attachWindowHide: false });
const uim = createUiMotion({ rigContext: rc, document: doc, window: win });
const art = createArtLoader({ document: doc, window: win });
if (doc?.documentElement) doc.documentElement.dataset.art = art.getStatus().artDisabled ? '0' : '1';
const rAF = win?.requestAnimationFrame?.bind(win) || null;
const cAF = win?.cancelAnimationFrame?.bind(win) || null;
const nowP = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const isInt = Number.isInteger;

let seedV = 1, scr = 'cover', cm = null, bootedArt = false, cvLay = false;
let scM = false, supCv = false, rId = null, uRId = null, pCb = null, pTs = -1;
let rHtm = null, lVw = win?.innerWidth || 1280, lVh = win?.innerHeight || 800, lZt = 'standard';
let iEl = 0, iIn = 0, v1W = false, r1C = false, nTs = false, r2D = false, r4S = false, s2f = false;
let lWi = false, lFc = null, mRs = null, tId = null, lUw = -Infinity, uBd = 0, lUk = -Infinity;
let lTs = null, lTt = null, lTf = null, lTsh = null;

// Android turns a swipe in from either side edge (or the Back key) into Back, which leaves the page and, on a tab's first page,
// closes the tab. html.android keeps the desk out of the edge strips (CSS --edge-shell, read below as a safe-area inset), and
// while a puzzle is in progress the desk keeps one extra history entry: the first Back lands on it and closes an open drawer or
// slip, or pauses the puzzle and says how to leave; the next Back leaves as usual. The entry is pushed only from a press
// (Chrome skips entries pushed without one) and never put back on its own, so the guard costs at most one extra Back.
const IS_ANDROID = /Android/i.test(win?.navigator?.userAgent || '');
doc?.documentElement?.classList.toggle('android', IS_ANDROID);
const BG = { android: IS_ANDROID, armed: false, skip: 0, arms: 0, caught: 0 }, hist = win?.history;
let lyrAt = -1e9; // when a drawer last closed: Android hands the swipe's first touch to the page, and on the backdrop it closes the drawer
const onGuard = () => { try { return !!hist?.state?.hsgGuard; } catch { return false; } };
function disarmBG() {
  if (!BG.armed) return;
  BG.armed = false; // step off the entry so the next Back leaves at once instead of landing on a guard that guards nothing
  if (onGuard()) { BG.skip++; try { hist.back(); } catch { BG.skip--; } }
}

function stopRaf(id) {
  pTs = -1;
  if (rId !== null && cAF) { cAF(rId); rId = null; }
  else if (id && id !== 1 && cAF) cAF(id);
  if (uRId !== null && cAF) { cAF(uRId); uRId = null; }
}

function pumpUi() {
  if (!rAF || scM || uRId !== null || rId !== null || (fsm.isIdle() && uim.isIdle())) return;
  let prev = -1;
  const step = (ts) => {
    uRId = null;
    if (scM || rId !== null) return;
    const dt = prev >= 0 ? Math.max(0, ts - prev) : 16.67;
    prev = ts; fsm.stepLive(dt);
    if (!fsm.isIdle() || !uim.isIdle()) uRId = rAF(step);
  };
  uRId = rAF(step);
}

const cv = createBroadsheetCanvas({
  rigContext: rc, canvas: doc?.getElementById('broadsheet-canvas') || undefined, nowFn: () => rc.animClockMs,
  requestAnimationFrame: rAF ? (cb) => {
    pCb = cb;
    if (scM) return 1;
    rId = rAF((ts) => {
      rId = null;
      if (scM) return;
      const dt = pTs >= 0 ? Math.max(0, ts - pTs) : 16.67, fn = pCb;
      pTs = ts; pCb = null; supCv = !!fn;
      try { fsm.stepLive(dt); } finally { supCv = false; }
      fn?.();
      if (!cv.perfStats().rAFActive) { pTs = -1; if (!fsm.isIdle() || !uim.isIdle()) pumpUi(); }
    });
    return rId;
  } : null,
  cancelAnimationFrame: cAF ? (id) => { pCb = null; stopRaf(id); } : null,
});

const fsmCv = new Proxy(cv, {
  get(t, p, r) {
    if (p === 'renderAt' && supCv) return () => {};
    const v = Reflect.get(t, p, r);
    return typeof v === 'function' ? v.bind(t) : v;
  },
});

function markNotes(on = true) {
  if (!on) return;
  nTs = true;
  if (ui.getOnboardingWhisper()?.kind === 'rung2') ui.setOnboardingWhisper(null);
  ui.setRung2Pulse(false);
  if (typeof gs.markNotesToggled === 'function') gs.markNotesToggled();
  else if (!S().notesToggledEver && typeof gs.setPrefs === 'function') gs.setPrefs({ notesToggledEver: true });
}

const fsm = createMotionFsm({
  rigContext: rc, canvas: fsmCv, audio: au, uiMotion: uim, gameState: gs,
  initialPhase: DP.COVER_IDLE, inputStyle: initP.inputStyle, attachWindowHide: false,
  onAnnounce: (p, t) => ui.announce(p, t),
  onReducedMotionChange: (rm, pref) => { uim.applyRootMotionAttrs({ motionPref: pref, reducedMotion: rm }); ui.render(scr); },
  onPhaseChange: (np) => {
    if (np === DP.SOLVED_SUMMARY) { scr = 'solved'; cv.settleVictoryToRibbon(); ui.render('solved'); uim.scrubAt(rc.animClockMs); }
    sTT();
  },
  onAction: {
    onSelectChange: (c, src) => {
      const st = S();
      if (c >= 0 && src === 'user') markS2(st);
      if (ui.getOnboardingWhisper()?.kind === 'visit1') {
        if (st.firstMoveArmed || st.solved) ui.setOnboardingWhisper(null);
        else ui.setOnboardingWhisper({ kind: 'visit1', kicker: 'FIRST MOVE', ...(descV1(st, SN().selectedCell) || v1Fb(st)) });
      }
      rf();
    },
    onDigitLockChange: () => rf(),
    onPencilChange: (on) => { if (on) markNotes(true); ui.render(scr); },
    onDismissConfirmation: () => { gs.cancelPendingAction(); ui.render(scr); },
    onDismissBoardFullConflict: () => { if (S().consultDock?.kind === 'BOARD_FULL_CONFLICT') gs.dismissConsultDock(); },
  },
});
const SN = () => fsm.getSnapshot();
const markS2 = (st = S()) => { if (st.consultDock?.kind === 'HINT_A' && (st.consultDock.stage ?? 0) >= 2) s2f = true; };

function buildCvState(st = S(), sn = SN()) {
  const dk = st.consultDock, h = dk?.kind === 'HINT_A' ? dk.hint : null, s2 = h?.stage2;
  const s0 = !!(h && (dk.stage === 0 || h.kind === 'stage0'));
  const activeHint = !h ? null : (s0
    ? { stage: 0, houses: h.houses || [], targetCells: h.cells || [], proofCells: [], overlayNotes: [], stage0Kind: h.stage0Kind || null }
    : { stage: dk.stage ?? 1, targetCells: s2?.targetCells || [], proofCells: s2?.proofCells || [], houses: h.stage1?.houses || [], overlayNotes: s2?.overlayNotes || [] });
  return {
    ...st, conflictFirst: st.prefs.conflictFirst, selectedCell: sn.selectedCell,
    digitFirstLocked: sn.digitFirstLocked || 0, puzzleInstanceId: st.puzzleInstanceId || 'issue',
    activeHint, showStage2Focus: !!(sn.deskPhase === DP.HINT_INSPECT_B || s2f),
  };
}

const actPN = (st = S()) => Boolean((scr !== 'cover' && st.puzzleInstanceId && st.activeRules) ? st.activeRules.pureNewsprint : st.prefs.pureNewsprint);
const actRel = (st = S()) => Boolean(st.activeRules ? st.activeRules.relaxed : st.relaxedTouched);

function syncAu(st = S(), sn = SN()) {
  if (sn.activeDrawer || sn.deskPhase === DP.PAUSED_CURTAIN) return;
  let emp = 0, cf = 0;
  for (let i = 0; i < 81; i++) { if (!(st.grid[i] | 0)) emp++; if (st.conflicts[i]) cf++; }
  au.updateGameContext({
    phase: sn.deskPhase, mode: st.mode, progress: (81 - emp) / 81, emptyCells: emp, conflicts: cf,
    relaxedMode: actRel(st), pureNewsprint: actPN(st), hintActive: sn.hintStage >= 1, idleMs: st.firstMoveArmed ? iIn : 0,
  });
}

function safeInsets() {
  if (!doc?.documentElement || !win?.getComputedStyle) return { safeTop: 0, safeRight: 0, safeBottom: 0, safeLeft: 0 };
  const cs = win.getComputedStyle(doc.documentElement), p = (k) => parseFloat(cs.getPropertyValue(k)) || 0;
  const physicalLeft = p('--safe-left'), physicalRight = p('--safe-right');
  const eg = p('--edge-shell');
  return { android: BG.android, physicalLeft, physicalRight, safeTop: p('--safe-top'), safeRight: Math.max(physicalRight, eg), safeBottom: p('--safe-bottom'), safeLeft: Math.max(physicalLeft, eg) };
}

function cAL(force = false) {
  const vw = Math.max(240, Math.round(win?.visualViewport?.width || win?.innerWidth || 1280));
  const vh = Math.max(240, Math.round(win?.visualViewport?.height || win?.innerHeight || 800));
  const zt = uiReady ? ui.syncZoomTier() : 'standard';
  const nx = computeBoardLayoutMetrics({ width: vw, height: vh, dpr: win?.devicePixelRatio || 1, zoomTier: zt, ...safeInsets() });
  const ch = force || !cm || nx.viewportWidth !== cm.viewportWidth || nx.viewportHeight !== cm.viewportHeight
    || nx.effectiveDpr !== cm.effectiveDpr || nx.boardPx !== cm.boardPx || nx.breakpoint !== cm.breakpoint
    || nx.physicalLeft !== cm.physicalLeft || nx.physicalRight !== cm.physicalRight
    || nx.usableW !== cm.usableW || nx.usableH !== cm.usableH || nx.hintDockMode !== cm.hintDockMode || zt !== lZt;
  cm = nx; lVw = vw; lVh = vh; lZt = zt;
  if (ch) {
    updateRigContext({ dpr: nx.effectiveDpr });
    fsm.setShowPassivePencil?.(nx.showPassivePencil);
    if (scr !== 'cover') { cv.setLayout(nx); cvLay = true; } else cvLay = false;
    ui.syncLayout(nx);
    if (bootedArt) sTA(false);
  }
  return cm;
}

function eCL() { if (!cm) cAL(true); if (!cvLay && cm) { cv.setLayout(cm); cvLay = true; } }

const ensEng = () => {
  if (!bootedArt) return;
  const sl = doc?.getElementById('cover-engraving-slot');
  if (sl && !doc.getElementById('cover-engraving-img')) art.loadCoverEngraving(sl, { theme: rc.theme });
};

const sTA = (isBoot = false, force = false) => {
  const vw = cm?.viewportWidth || lVw, th = rc.theme, fc = rc.forcedColors, st = !!cm?.showTabletop;
  if (!force && !isBoot && scr === lTs && th === lTt && fc === lTf && st === lTsh) return;
  lTs = scr; lTt = th; lTf = fc; lTsh = st;
  art.syncTabletop({ theme: th, viewportWidth: vw, forcedColors: fc, isBoot, screen: scr, showTabletop: st });
};

function serLm() {
  const { cellRect: _a, zoneCRect: _b, voronoiRect: _c, colX, rowY, ...rest } = cAL(false);
  return { ...rest, colX: Array.from(colX), rowY: Array.from(rowY) };
}

function syncCv(dirty) { eCL(); const st = S(), sn = SN(); cv.setBoardState(buildCvState(st, sn), dirty ? { dirtyCells: dirty } : undefined); syncAu(st, sn); }

function rf(dirty) {
  if (scr !== 'cover') syncCv(dirty);
  ui.render(scr);
  if (bootedArt) sTA(false);
  pumpUi();
}

const sTAtr = (st = S(), o = {}) => {
  const sn = SN();
  ui.applyThemeAttrs(st.prefs, { reducedMotion: sn.reducedMotion, motionPref: sn.motionPref, forcedColors: rc.forcedColors, woodcutInvert: lWi, activePureNewsprint: actPN(st), ...o });
};

function applyTheme(nextTheme, persist = true, { tugLamp = false } = {}) {
  const th = nextTheme === 'night_lamp' ? 'night_lamp' : 'daylight', pal = PALETTES[th];
  if (persist) gs.setPrefs({ theme: th });
  const fc = !!(win?.matchMedia?.('(forced-colors: active)')?.matches), sc = fc ? ui.probeForcedColors() : null;
  lWi = computeWoodcutInvert({ forcedColorsActive: fc, osCanvasRgb: sc?.canvas, theme: th }); lFc = sc?.canvas || null;
  updateRigContext({ theme: th, forcedColors: fc });
  cv.setForcedColorsPalette(fc ? buildForcedColorsCanvasPalette(sc) : null);
  au.applyTheme(th);
  if (persist) fsm.runSystemBarrier('applyTheme', { theme: th, forcedColors: fc });
  const sn = SN(), st = S();
  ui.applyThemeAttrs(st.prefs, { reducedMotion: sn.reducedMotion, motionPref: sn.motionPref, tugLamp, forcedColors: fc, woodcutInvert: lWi, activePureNewsprint: actPN(st) });
  if (cm && ui.getZoomTier() !== lZt) cAL(false);
  if (doc?.body) { doc.body.style.background = fc ? '' : pal.surfaces.sheet_bg; doc.body.style.color = fc ? '' : pal.foregrounds.given_digit; }
  if (bootedArt) sTA(false);
  rf(); return th;
}

function pickVisit1SingleCell(st) {
  for (let i = 0; i < 81; i++) if ((st.givens[i] | 0) === 0 && (st.grid[i] | 0) === 0 && POPCOUNT[derivedValidMask(st.grid, i, st.mode)] === 1) return { cell: i, kind: 'naked' };
  const sp = findNextStep(st.grid, st.mode, null, 1), c = sp?.kind === 'placement' ? (sp.placements?.[0]?.cell ?? -1) : -1;
  if (c >= 0 && (st.givens[c] | 0) === 0 && (st.grid[c] | 0) === 0) return { cell: c, kind: POPCOUNT[derivedValidMask(st.grid, c, st.mode)] === 1 ? 'naked' : 'hidden' };
  return { cell: -1, kind: null };
}

function v1Cue(st = S()) {
  const bp = cm?.breakpoint, tn = isTouchOrNoSingleKey(st, cm, win);
  if (bp === 'mobile_landscape') return 'choose a digit in the key tray';
  if (cm?.hintDockMode === 'right_rail' || bp === 'desktop_wide' || bp === 'desktop_two_col') return tn ? 'choose a digit in the key tray' : 'choose a digit in the key tray or press 1–9';
  return 'tap a digit below';
}

const v1Fb = (st) => ({ text: `Find a square where its row, column, and box leave only one legal digit — ${v1Cue(st)}.`, shortText: 'Find a one-digit square', cta: 'Tip ▸' });

function descV1(st, c) {
  if (!isInt(c) || c < 0 || c >= 81 || (st.grid[c] | 0) !== 0) return null;
  if (POPCOUNT[derivedValidMask(st.grid, c, st.mode)] === 1) return { text: `This highlighted square has only one legal number — ${v1Cue(st)}.`, shortText: 'Cell has only one legal number', cta: 'Tip ▸' };
  const sp = findNextStep(st.grid, st.mode, null, 1);
  if (sp?.kind === 'placement' && sp.placements?.some((p) => p.cell === c)) return { text: `Only this square in its house can hold a missing digit — check its peers and ${v1Cue(st)}.`, shortText: 'One square fits this digit', cta: 'Read ▸' };
  return null;
}

const totSolves = (st) => (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
const veinSolvesOf = (st) => st.ledgers?.vein?.veinSolves || st.ledgers?.vein?.totalSolves || 0;
const finProof = (r) => { if (r?.ok) fsm.triggerDiagnostic({ kind: 'proofread', clean: r.clean, cells: r.wrongCells }); rf(); return r; };

function peerBlocked(r) {
  if (r?.reason !== 'peer_blocked') return;
  if (r.message) { ui.announce('polite', r.message); ui.showToast?.(r.message); }
  if (!actPN()) {
    if (r.blockingPeers?.length) cv.triggerBlockingPeerPulse?.(r.blockingPeers, rc.animClockMs, { durationMs: r.pulseMs || 220 });
    au.playCue('sfx_given_refusal', { reason: 'peer_blocked' });
  }
}

function trigV1() {
  if (v1W || scr !== 'desk') return false;
  const st = S();
  if (totSolves(st) > 0 || st.firstMoveArmed || st.solved || st.isIntroSeed || st.mode !== 'classic' || st.tier !== 'easy' || st.consultDock?.kind !== 'IDLE') return false;
  v1W = true;
  let ac = SN().selectedCell, w = ac >= 0 ? descV1(st, ac) : null;
  if (!w) { const pk = pickVisit1SingleCell(st); if (pk.cell >= 0 && ac < 0) { fsm.setAutoFocus(pk.cell); w = descV1(st, pk.cell); } }
  if (!w) w = v1Fb(st);
  ui.setOnboardingWhisper({ kind: 'visit1', kicker: 'FIRST MOVE', ...w });
  ui.announce('polite', w.text); rf(); return true;
}

function syncOb() {
  iEl = 0; iIn = 0; v1W = false;
  ui.resetAnnouncer(); ui.setOnboardingWhisper(null); ui.setRung2Pulse(false);
  const st = S(); if (st.solved) return;
  if (!st.firstMoveArmed && (st.isIntroSeed || (veinSolvesOf(st) === 0 && isVeinMode(st.mode) && !r4S))) {
    r4S = true;
    const pr = !!st.isIntroSeed, text = 'The 9 chamfered sage squares trace the Alpha Fault and form one extra 1–9 group.';
    ui.setOnboardingWhisper({ kind: 'rung4', kicker: pr ? 'ALPHA FAULT PRIMER' : 'THERMAL VEIN', text, shortText: '9 sage Vein cells = 1–9', cta: 'Read ▸' });
    ui.announce('polite', `${pr ? 'Alpha Fault Primer' : 'Thermal Vein'}: ${text}`);
    fsm.triggerRung4Pulse();
  } else if (st.tier !== 'easy' && !(st.notesToggledEver || nTs)) {
    const tn = { hard: 'Hard', expert: 'Expert', master: 'Master' }[st.tier] || 'Medium';
    const noK = isTouchOrNoSingleKey(st, cm, win), nk = getNotesKeyLabel(st.prefs);
    const text = noK ? `${tn} editions reward pencil notes — tap Notes to jot small candidates in any square.` : `${tn} editions reward pencil notes — click Notes (or press ${nk}) to jot small candidates in any square.`;
    ui.setRung2Pulse(true);
    if (!r2D) { ui.setOnboardingWhisper({ kind: 'rung2', kicker: 'PENCIL NOTES', text, shortText: noK ? 'Try Pencil Notes' : `Try Pencil Notes (${nk})`, cta: 'Tip ▸' }); ui.announce('polite', text); }
  } else if (!st.firstMoveArmed && totSolves(st) === 0 && st.mode === 'classic' && st.tier === 'easy') {
    const pk = pickVisit1SingleCell(st); if (pk.cell >= 0) fsm.setAutoFocus(pk.cell);
  }
}

function openSpec(o = {}) {
  s2f = false; const m = o.mode || 'classic';
  if (o.intro) gs.openIntroAlpha(CONF);
  else if (o.free) gs.openFreeIssue({ ...CONF, mode: m, tier: o.tier || 'easy', issueId: o.issueId ?? null });
  else gs.openDaily({ ...CONF, mode: m, tier: o.tier || null, dateKey: o.dateKey || null });
  const st = S(); fsm.syncBoardActors(st);
  if (st.selectedCell >= 0) fsm.setAutoFocus(st.selectedCell);
}

const eAP = (o) => { if (!S().puzzleInstanceId) openSpec(o); };

function emitMut(res, mut = null) {
  const evs = res?.events || [], st = S();
  const sw = evs.filter((e) => e.type === 'house_sweep' || e.type === 'vein_sweep');
  if (sw.length) fsm.triggerHouseSweeps(sw, { conflictFirst: st.prefs.conflictFirst });
  for (const ev of evs) {
    if (ev.type === 'digit_retire') {
      fsm.triggerDigitRetire(ev.digit);
      if (SN().digitFirstLocked === ev.digit) { fsm.setDigitFirstLock(0, 'digit_retired'); ui.announce('polite', `All 9 ${ev.digit}s placed — digit lock released`); }
    }
  }
  if (st.conflictPairs?.length && st.prefs.conflictFirst) {
    const ts = Array.isArray(mut) ? new Set(mut.filter(isInt)) : null;
    const ps = ts ? st.conflictPairs.filter((p) => ts.has(p.a) || ts.has(p.b)) : st.conflictPairs;
    if (ps.length) fsm.triggerDiagnostic({ kind: 'conflict', pairs: ps });
  }
}

function beginVic(comp, { overrideClipping } = {}) {
  if (comp?.then) return comp.then(receipt => receipt && beginVic(receipt));
  stopTT(); disarmBG(); scr = 'solved'; ui.render('solved');
  const clip = overrideClipping !== undefined ? overrideClipping : (comp?.newlyUnlockedClipping ?? null), sn = SN();
  ui.syncVictoryCeremony({ startMs: sn.victoryStartMs >= 0 ? sn.victoryStartMs : rc.animClockMs, hasNewClipping: clip !== null });
  if (rc.reducedMotion) cv.settleVictoryToRibbon(); else pumpUi();
  syncAu();
}

function hBI(res) {
  iEl = 0; iIn = 0;
  let st = S();
  if ((res?.boardPointerId !== undefined || isInt(res?.selectedCell)) && SN().selectedCell >= 0) markS2(st);
  const dk = st.consultDock?.kind;
  const disPr = cm?.hintDockMode === 'two_state' && res?.boardPointerId !== undefined && (dk === 'PROOFREAD_ERRORS' || dk === 'PROOFREAD_CLEAN');
  if ((dk === 'BOARD_FULL_CONFLICT' && (res?.dismissedBoardFullConflict || res?.boardPointerId !== undefined)) || disPr) { gs.dismissConsultDock(); st = S(); }
  if (res?.reason === 'peer_blocked') peerBlocked(res);
  else if (res?.action === 'noop_occupied_cell' && res.message) ui.showToast?.(res.message);
  if (res?.action === 'toggle_note' && res?.stateResult?.ok) markNotes(true);
  if (res?.stateResult) {
    emitMut(res.stateResult, isInt(res.cell) ? [res.cell] : (isInt(res.stateResult.cell) ? [res.stateResult.cell] : []));
    if (res.stateResult.completion) { syncCv(); beginVic(res.stateResult.completion); return; }
    if (res.action === 'place_digit' && st.prefs.conflictFirst && isInt(res.cell) && st.conflicts[res.cell]) {
      const pr = st.conflictPairs?.find((p) => p.a === res.cell || p.b === res.cell);
      const hl = pr?.houseLabel || (pr?.houses?.length ? HOUSES[pr.houses[0]]?.label : '');
      ui.announce('polite', `Duplicate ${res.digit}${hl ? ` in ${hl}` : ''}`);
      if (!r1C && totSolves(st) === 0 && (Number(st.moveCount) || 0) >= 1 && st.consultDock?.kind === 'IDLE') {
        r1C = true;
        const noK = isTouchOrNoSingleKey(st, cm, win), uk = st.prefs.keyboardPreset === 'wasd' ? 'R' : (st.prefs.keyboardPreset === 'arrows_numpad' ? '−' : 'Z');
        ui.setOnboardingWhisper({
          kind: 'rung1_conflict', kicker: 'CONFLICT-FIRST', shortText: 'Duplicate ringed in red', cta: 'Read ▸',
          text: noK ? 'Duplicate ringed in red — two matching digits share a house. Tap Erase or Undo to clear.' : `Duplicate ringed in red — two matching digits share a house. Click Erase or press Backspace/${uk} to clear.`,
        });
      }
    }
  }
  const aw = ui.getOnboardingWhisper();
  if (aw?.kind === 'rung1_conflict') { if (!st.conflictPairs?.length) ui.setOnboardingWhisper(null); }
  else if (aw?.kind === 'rung2') { if (st.notesToggledEver || nTs || SN().pencilMode) { ui.setOnboardingWhisper(null); ui.setRung2Pulse(false); } }
  else if (st.firstMoveArmed && aw) ui.setOnboardingWhisper(null);
  rf(isInt(res?.cell) ? [res.cell] : undefined);
}

function aPP(patch) {
  if (!patch || typeof patch !== 'object' || !Object.keys(initP).some((k) => k in patch)) return S().prefs;
  if (patch.sfxEnabled === true || patch.musicEnabled === true) mRs = null;
  const pTh = S().prefs.theme, pf = gs.setPrefs(patch).prefs || S().prefs;
  if ('motionPref' in patch) fsm.setMotionPref(pf.motionPref);
  if ('inputStyle' in patch) fsm.setInputStyle(pf.inputStyle);
  for (const k of PA_KEYS) if (k in patch) au[`set${k[0].toUpperCase()}${k.slice(1)}`](k === 'pureNewsprint' ? actPN() : pf[k]);
  if ('theme' in patch && pf.theme !== pTh) { fsm.runSystemBarrier('applyTheme', { theme: pf.theme }); applyTheme(pf.theme, false); }
  else { sTAtr(); rf(); }
  return pf;
}

function syncSolvedSlotState(st = S()) {
  if (!st?.solved) return false;
  scr = 'solved'; stopTT(); disarmBG(); fsm.hydrateSolvedState?.(true); cv.settleVictoryToRibbon?.(); uim.flushUiMotion?.('editionSwitch');
  return true;
}

function togMute() {
  const { sfxEnabled: se, musicEnabled: me } = S().prefs;
  if (se || me) {
    mRs = { sfxEnabled: !!se, musicEnabled: !!me };
    aPP({ sfxEnabled: false, musicEnabled: false }); ui.announce('polite', 'Audio muted');
    return { ok: true, muted: true, sfxEnabled: false, musicEnabled: false };
  }
  const rs = mRs || { sfxEnabled: true, musicEnabled: false }; mRs = null; aPP(rs);
  ui.announce('polite', rs.sfxEnabled && rs.musicEnabled ? 'Sound effects and music unmuted' : (rs.musicEnabled ? 'Music unmuted' : 'Sound effects unmuted'));
  return { ok: true, muted: false, ...rs };
}

function enterDesk(o = {}) {
  eAP(o); gs.enterDesk();
  const st = S();
  fsm.syncBoardActors(st);
  if (st.selectedCell >= 0) fsm.setAutoFocus(st.selectedCell);
  cAL(false); eCL();
  const r = fsm.openDesk();
  if (!syncSolvedSlotState(st)) {
    scr = 'desk';
    if (o.instant !== false) fsm.flushToSettled('openDesk');
    else { uim.startCoverFold(rc.animClockMs); pumpUi(); }
  }
  au.setPureNewsprint?.(actPN(st));
  syncOb(); rf(); sTT(); ui.focusActiveCell(SN().selectedCell);
  return r;
}

function oDF(name, op = null) {
  const dn = typeof name === 'string' ? name : (name?.drawer || 'pressroom');
  const fn = dn === 'editions' ? 'editions' : ((dn === 'scrapbook' || dn === 'ledgers') ? 'scrapbook' : 'pressroom');
  gs.setDrawerAutoPaused(true);
  const r = fsm.openDrawer(fn); stopTT();
  if (fn === 'scrapbook') au.enterScrapbookReprise(); else au.enterPauseMuffle();
  ui.openDrawerUi(dn, op); pumpUi(); return r;
}

function cDF() {
  if (SN().activeDrawer) lyrAt = nowP();
  const pk = S().pendingConfirmation?.kind;
  if (pk === 'overwrite_slot' || pk === 'restart_issue') gs.cancelPendingAction(['overwrite_slot', 'restart_issue']);
  const r = fsm.closeDrawer(); gs.setDrawerAutoPaused(false);
  const sn = SN();
  if (['settings', 'scrapbook', 'editions'].includes(scr)) {
    scr = sn.deskPhase === DP.COVER_IDLE ? 'cover' : (S().solved ? 'solved' : (sn.deskPhase === DP.PAUSED_CURTAIN ? 'paused' : 'desk'));
  }
  if (!sn.explicitPaused && sn.deskPhase !== DP.PAUSED_CURTAIN) au.exitPauseOrDrawer(); else au.enterPauseMuffle();
  ui.closeDrawerUi(); ui.render(scr); sTT(); return r;
}

function mountEd() {
  s2f = false;
  const st0 = S();
  fsm.runSystemBarrier('editionSwitch', { nextPhase: st0.solved ? DP.SOLVED_SUMMARY : DP.DESK_READY_MOVE0 });
  gs.enterDesk(); gs.resume?.();
  const st = S(); fsm.syncBoardActors(st);
  if (st.selectedCell >= 0) fsm.setAutoFocus(st.selectedCell);
  cDF(); eCL();
  if (!syncSolvedSlotState(st)) scr = 'desk';
  au.setPureNewsprint?.(actPN(st));
  au.exitPauseOrDrawer(); syncOb(); rf(); sTT();
}

const openIntEd = (r, { fromCover = false } = {}) => { if (r?.needsConfirmation) { ui.render(scr); return r; } if (fromCover) enterDesk({ instant: false }); else mountEd(); return r; };

function pauseHide(reason = 'visibilitychange') {
  stopTT(); const st = S();
  if (!st.puzzleInstanceId || scr === 'cover' || st.solved) { fsm.runSystemBarrier(reason); return; }
  const sn = SN();
  if (!sn.activeDrawer && (!st.paused || scr !== 'paused' || sn.deskPhase !== DP.PAUSED_CURTAIN)) {
    gs.pause();
    const act = sn.deskPhase === DP.DESK_ACTIVE || sn.deskPhase === DP.HINT_INSPECT_A || sn.deskPhase === DP.HINT_INSPECT_B;
    if (act) fsm.runSystemBarrier(reason);
    else { if (sn.deskPhase !== DP.PAUSED_CURTAIN) fsm.pause({ instant: true }); au.handleTabHide?.(reason === 'pagehide'); }
    scr = 'paused'; uim.startPauseCurtain(rc.animClockMs, { instant: true }); au.enterPauseMuffle(); ui.render('paused'); return;
  }
  if (st.timerRunning) { gs.flushWallClockTimer(); gs.persistNow(); }
  fsm.runSystemBarrier(reason);
}

const cOf = (p) => (typeof p === 'number' ? p : p?.cell);
function frCells(r) {
  if (r?.cells?.length) return r.cells;
  const f = r?.frame; if (!f) return [];
  if (isInt(f.c)) return [f.c];
  if (f.k === 'w') return ALL_C.slice();
  const set = new Set();
  for (const a of [f.g, f.n, f.s, f.e, f.ch]) if (Array.isArray(a)) for (const it of a) { const idx = isInt(it?.cell) ? it.cell : (isInt(it?.c) ? it.c : -1); if (idx >= 0) set.add(idx); }
  return Array.from(set);
}

function undoRedo(re) {
  iIn = 0; const r = re ? gs.redo() : gs.undo();
  if (r?.ok) {
    const t = nowP(); uBd = (t - lUw) <= 450 ? uBd + 1 : 1; lUw = t;
    const cs = frCells(r); fsm.commitUndoRedo({ cells: cs, burstDepth: uBd, isRedo: re });
    rf(cs.length > 0 && cs.length <= 12 ? cs : undefined);
  }
  return r;
}

function finHintConf() {
  const r = gs.confirmPendingAction();
  if (r?.ok && r?.hint) {
    s2f = false; const stg = r.stage ?? 1; fsm.openHintInspect({ stage: stg, compactSheet: true });
    const msg = (stg === 0 || r.hint.kind === 'stage0') ? r.hint.summary : r.hint.stage1?.nudgeText;
    if (msg) ui.announce('polite', msg);
  }
  rf(); return r;
}

// Adopt a document without going through the player's preference, pause or
// slider actions. Those can commit a write or audition a sound.
function adoptDocument() {
  const st = S();
  stopTT(); mRs = null; s2f = v1W = false; iEl = iIn = 0;
  ui.discardDocumentInput();
  scr = st.screen;
  if (scr === 'cover' || st.solved) disarmBG();
  if (!st.puzzleInstanceId) { r1C = nTs = r2D = r4S = false; uBd = 0; }
  fsm.adoptDocument(st, win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  au.adoptDocument(st);
  applyTheme(st.prefs.theme, false);
  if (scr === 'cover') ensEng();
  sTT();
}

const ACTS = {
  animAt(pl) {
    if (pl === null) { scM = false; return { scrubMode: false, clockMs: rc.animClockMs }; }
    scM = true; stopRaf();
    const r = fsm.animAt(Number(pl) || 0);
    if (pCb && fsm.isIdle() && cv.isIdle() && uim.isIdle()) { const fn = pCb; pCb = null; fn(); }
    return r;
  },
  openDesk: (pl) => enterDesk(pl || {}),
  setTheme: (pl) => (pl ? applyTheme(pl, true) : rc.theme),
  syncTheme: () => { applyTheme(S().prefs.theme, false); cAL(false); return { forcedColors: rc.forcedColors, woodcutInvert: lWi, forcedColorsCanvasBg: lFc, zoomTier: ui.getZoomTier() }; },
  setPrefs: aPP,
  setActiveSlotRule(pl, val) {
    const k = typeof pl === 'string' ? pl : pl?.ruleKey, v = typeof pl === 'string' ? val : pl?.value, r = gs.setActiveSlotRule?.(k, v);
    if (r?.ok) { const st = S(); fsm.syncBoardActors(st); sTAtr(st); au.setPureNewsprint?.(actPN(st)); rf(); sTT(); }
    return r || { ok: false, reason: 'unsupported' };
  },
  setDate: (pl) => { seededIssue = !!pl; gs.setDateKey(pl); ui.render(scr); return getSnap(); },
  selectCell: (pl) => { eAP(); iIn = 0; const r = fsm.selectCell(cOf(pl), typeof pl === 'object' && pl ? pl : undefined); if (r?.selectedCell >= 0) markS2(); rf(); return r; },
  placeDigit: (pl) => { eAP(); iIn = 0; const { cell, digit, viaShift } = pl || {}, r = fsm.executeDigitOnCell(cell, digit, { viaShift }); hBI(r); return r; },
  toggleNote: (pl) => {
    eAP(); iIn = 0; const { cell, digit } = pl || {}, r = gs.toggleNote(cell, digit);
    if (r?.reason === 'peer_blocked') peerBlocked(r);
    if (r?.ok) { markNotes(true); fsm.commitNoteToggle({ cell, digit, removing: !(r.next & (1 << (digit - 1))) }); rf([cell]); }
    return r;
  },
  erase: (pl) => {
    eAP(); iIn = 0; const c = cOf(pl), pd = (isInt(c) && c >= 0 && c < 81) ? (S().grid?.[c] | 0) : 0, r = gs.eraseCell(c);
    if (r?.refused === 'given' || r?.reason === 'given_cell') { fsm.triggerGivenRefusal(c); rf([c]); return r; }
    if (r?.ok && !r.noop) {
      if (r.cleared === 'notes') { if (fsm.commitNoteClear) fsm.commitNoteClear(c); else { cv.triggerErase?.([c], rc.animClockMs, { noteOnly: true }); au.playCue('sfx_pencil_note_remove', { cell: c }); } }
      else fsm.commitErase([c], { prevDigit: pd, prevDigits: pd > 0 ? { [c]: pd } : undefined });
      rf([c]);
    }
    return r;
  },
  undo: () => undoRedo(false), redo: () => undoRedo(true),
  hint(pl) {
    eAP(); iIn = 0;
    const dk = S().consultDock, sn = SN();
    if (dk?.kind === 'HINT_A' && (dk.stage ?? 1) >= 2) {
      if (sn.deskPhase === DP.HINT_INSPECT_B) fsm.openHintInspect({ stage: 2, compactSheet: true });
      rf(); return { ok: true, stage: 2, cappedAtStage2: true, hint: dk.hint, hintMs: 0 };
    }
    const t0 = nowP(), r = dk?.kind === 'HINT_A' && dk.stage === 1 ? gs.advanceHintToExplain() : gs.requestHint({ confirmed: !!pl?.confirmed });
    const hintMs = Number((nowP() - t0).toFixed(3));
    if (r?.ok) {
      s2f = false; const stg = r.stage ?? 1, h = r.hint;
      fsm.openHintInspect({ stage: stg, compactSheet: true });
      const msg = stg === 2 ? (h?.stage2?.explainText || h?.stage1?.nudgeText) : ((stg === 0 || h?.kind === 'stage0') ? h?.summary : h?.stage1?.nudgeText);
      if (msg) ui.announce('polite', msg);
    }
    rf(); return r ? { ...r, hintMs } : r;
  },
  applyHint(pl) {
    iIn = 0; const st = S(), s0r = st.consultDock?.hint?.kind === 'stage0' && st.consultDock?.hint?.stage0Kind === 'stale_notes';
    const deb = !s0r && !!(pl?.fromUi || pl?.programmatic === false);
    if (deb) { const g = fsm.requestApplyHintStage3(); if (!g?.ok) return g; }
    const r = gs.applyActiveHint();
    if (r?.ok) {
      s2f = false; if (!deb) fsm.dismissHint();
      const ps = S(), gc = r.delta?.gridChanges || [], nc = r.delta?.noteChanges || [];
      if (r.completion) {
        const lg = gc[gc.length - 1];
        const victory = receipt => receipt && fsm.triggerVictory({ cell: lg?.cell, digit: lg?.next, newlyUnlockedClipping: receipt.newlyUnlockedClipping, puzzleInstanceId: ps.puzzleInstanceId || 'issue' });
        if (r.completion.then) r.completion.then(victory);
        else victory(r.completion);
        syncCv(); beginVic(r.completion);
      } else {
        const dt = new Set();
        if (gc.length > 0) for (const ch of gc) { dt.add(ch.cell); if ((ch.next | 0) > 0) fsm.commitDigitStroke({ cell: ch.cell, digit: ch.next, replacing: (ch.prev | 0) > 0, puzzleInstanceId: ps.puzzleInstanceId || 'issue' }); }
        else if (nc.length > 3) { const cs = nc.map((ch) => ch.cell); for (const c of cs) dt.add(c); fsm.commitBulkMutation(cs, { kind: 'hint_notes', playBroadRub: true }); }
        else for (const ch of nc) { dt.add(ch.cell); const rm = (ch.prev & ~ch.next) & 0x1ff, df = rm || ((ch.next & ~ch.prev) & 0x1ff); for (let d = 1; d <= 9; d++) if (df & (1 << (d - 1))) { fsm.commitNoteToggle({ cell: ch.cell, digit: d, removing: rm !== 0 }); break; } }
        if (r.targetNotesWereEmpty) ui.showToast?.('Deduction noted — target square had no pencil marks.');
        emitMut(r, gc.map((ch) => ch.cell)); rf(dt.size > 0 && dt.size <= 12 ? Array.from(dt) : undefined);
      }
    }
    return r;
  },
  proofread: (pl) => { eAP(); iIn = 0; return finProof(gs.proofreadBoard({ confirmed: !!pl?.confirmed })); },
  clearMarkedErrors() {
    iIn = 0; const ps = S(), pd = {};
    for (let i = 0; i < 81; i++) if (ps.proofreadErrors?.[i] && (ps.grid?.[i] | 0) > 0) pd[i] = ps.grid[i] | 0;
    const r = gs.clearMarkedErrors();
    if (r?.ok) { if (r.clearedCells?.length) fsm.commitErase(r.clearedCells, { kind: 'clear_errors', prevDigit: r.clearedCells.length === 1 ? (pd[r.clearedCells[0]] || 0) : 0, prevDigits: pd }); rf(r.clearedCells); }
    return r;
  },
  rewindToLastClean(pl) {
    iIn = 0; const r = gs.rewindToLastClean({ confirmed: pl && 'confirmed' in pl ? !!pl.confirmed : true });
    if (r?.ok) { fsm.commitBulkMutation(ALL_C.slice(), { kind: 'rewind_clean' }); rf(); }
    else if (r?.needsConfirmation) { if (r.confirmation?.message) ui.announce('polite', r.confirmation.message); ui.render(scr); }
    return r;
  },
  jumpToFirstClash() {
    iIn = 0; const r = gs.jumpToFirstClash();
    if (r?.ok && isInt(r.cell)) {
      const dk = S().consultDock;
      if (cm?.hintDockMode === 'two_state') {
        if (dk?.kind === 'BOARD_FULL_CONFLICT') gs.dismissConsultDock();
        else if (dk?.kind === 'HINT_A' && (dk.stage === 0 || dk.hint?.kind === 'stage0')) fsm.collapseHintToLivePad();
      }
      fsm.selectCell(r.cell, { source: 'user', toggleDeselect: false }); rf(); ui.focusActiveCell(r.cell);
    }
    return r;
  },
  focusStaleCell(pl) {
    iIn = 0; const dk = S().consultDock, tg = isInt(pl) ? pl : (isInt(pl?.cell) ? pl.cell : (dk?.hint?.cells?.[0] ?? -1));
    if (!isInt(tg) || tg < 0 || tg >= 81) return { ok: false, reason: 'no_stale_cell' };
    if (cm?.hintDockMode === 'two_state' && dk?.kind === 'HINT_A' && (dk.stage === 0 || dk.hint?.kind === 'stage0')) fsm.collapseHintToLivePad();
    fsm.selectCell(tg, { source: 'user', toggleDeselect: false }); rf(); ui.focusActiveCell(tg);
    return { ok: true, cell: tg };
  },
  dismissConsult: () => {
    const st = S(), pk = st.pendingConfirmation?.kind;
    if (pk === 'proofread_pure_newsprint' || pk === 'hint_pure_newsprint' || pk === 'rewind_clean') gs.cancelPendingAction();
    const cw = ui.getOnboardingWhisper();
    if (cw?.kind === 'rung2' || (cw && st.tier !== 'easy')) r2D = true;
    gs.dismissConsultDock(); fsm.dismissHint(); s2f = false; ui.setOnboardingWhisper(null);
    if (cw?.kind !== 'rung2') ui.setRung2Pulse(false);
    rf(); return { ok: true };
  },
  togglePencil: (v) => { iIn = 0; const r = fsm.togglePencilMode(v); if (r?.pencilMode) markNotes(true); ui.render(scr); return r; },
  lockDigit: (d) => { iIn = 0; const r = fsm.setDigitFirstLock(d); ui.render(scr); return r; },
  pause(pl) {
    if (S().solved && SN().deskPhase === DP.SOLVED_SUMMARY) return { ok: false, reason: 'already_solved', phase: DP.SOLVED_SUMMARY };
    stopTT(); gs.pause(); const r = fsm.pause({ instant: !!pl?.instant });
    if (!r?.ok && r?.reason === 'already_solved') return r;
    scr = 'paused'; uim.startPauseCurtain(rc.animClockMs, { instant: !!pl?.instant }); au.enterPauseMuffle(); ui.render(scr); pumpUi(); return r;
  },
  resume() { iIn = 0; gs.resume(); const r = fsm.resume(); scr = S().solved ? 'solved' : 'desk'; au.exitPauseOrDrawer(); rf(); sTT(); return r; },
  openDrawer: (pl) => oDF(pl), closeDrawer: () => cDF(),
  restart() {
    const r = gs.restartIssue(CONF); if (!r?.ok) return r;
    s2f = false; gs.enterDesk(); gs.resume?.(); fsm.runSystemBarrier('newGame', { nextPhase: DP.DESK_READY_MOVE0 });
    fsm.syncBoardActors(S()); scr = 'desk'; eCL(); au.exitPauseOrDrawer(); syncOb(); rf(); sTT(); return r;
  },
  skipVictory(pl) {
    const r = fsm.skipVictory({ programmatic: !!pl?.programmatic });
    if (r?.ok) { stopTT(); cv.settleVictoryToRibbon(); scr = 'solved'; ui.render('solved'); uim.scrubAt(rc.animClockMs); }
    return r;
  },
  solveAll: (pl) => ACTS.triggerVictory(pl),
  triggerVictory(pl) {
    eAP(); scr = 'desk'; cAL(false); eCL();
    const cp = gs.solveActiveDirectlyForTest(); syncCv();
    const cl = pl && 'newlyUnlockedClipping' in pl ? pl.newlyUnlockedClipping : (cp?.newlyUnlockedClipping ?? null);
    const r = fsm.triggerVictory({ newlyUnlockedClipping: cl, puzzleInstanceId: S().puzzleInstanceId || 'issue' });
    beginVic(cp, { overrideClipping: cl }); return r;
  },
  clearAllData() {
    const r = gs.clearAllData();
    if (r?.ok) {
      adoptDocument();
      ui.announce('polite', r.sessionOnly ? 'Session reset. Device storage was unavailable.' : 'Device data cleared.');
    } else ui.render(scr);
    return r;
  },
  advanceIdleMs(pl) {
    const d = Math.max(0, Number(pl) || 0), st = S(); let fired = false;
    if (!st.firstMoveArmed) { iEl += d; fired = iEl >= 22000 ? trigV1() : false; }
    else { iIn += d; syncAu(st, SN()); }
    return { ok: true, idleElapsedMs: iEl, idleSinceInputMs: iIn, whisperFired: fired, whisper: ui.getOnboardingWhisper() };
  },
  playCue: (pl) => au.playCue(pl?.id || pl, typeof pl === 'object' ? pl : {}),
  markClippingRead: (id) => gs.markClippingRead(id),
  toggleMute: () => togMute(),
};

const cPA = () => { gs.cancelPendingAction(); rf(); };
const tryMnt = (r) => { if (!r?.needsConfirmation) mountEd(); else ui.render(scr); };
const openActEd = (a) => (a.kind === 'intro' ? gs.openIntroAlpha() : (a.kind === 'free' ? gs.openFreeIssue({ mode: a.mode, tier: a.tier }) : gs.openDaily({ mode: a.mode, tier: a.tier })));

const ui = createBroadsheetUi({
  document: doc, window: win, gameState: gs, motionFsm: fsm, uiMotion: uim, audio: au, canvas: cv, artLoader: art,
  actions: {
    ...ACTS, openDrawer: oDF, goToCover: () => goScene('cover'), onPatchPrefs: aPP,
    enterPauseMuffle: () => au.enterPauseMuffle(),
    previewAudioVolume: (k, v) => (k === 'sfx' ? au.setSfxVolume(v) : (k === 'music' ? au.setMusicVolume(v) : undefined)),
    playUiKeycap(src = 'ui') { const t = nowP(); if (t - lUk < 45) return; lUk = t; au.playCue('sfx_ui_keycap', { source: src }); },
    skipVictory: () => ACTS.skipVictory({ programmatic: false }), onBoardInteraction: hBI,
    toggleTheme: (o) => applyTheme(S().prefs.theme === 'night_lamp' ? 'daylight' : 'night_lamp', true, o),
    togglePref: (k) => aPP((k === 'relaxedDefault' || k === 'pureNewsprint' || k === 'autoCheck') ? { [k]: !S().prefs[k], applyToActiveSlot: false } : { [k]: !S().prefs[k] }),
    toggleMute: () => togMute(),
    startPrimaryFromCover() {
      const st = S(), a = resolveCoverPrimaryAction(st);
      if (a.kind === 'continue_slot') { if (a.slotIndex !== st.activeSlotIndex) gs.switchToSlot(a.slotIndex); enterDesk({ instant: false }); return; }
      openIntEd(openActEd(a), { fromCover: true });
    },
    startFeaturedFromCover: () => { const a = resolveCoverBypassActions(S()).slot1; if (a) openIntEd(openActEd(a), { fromCover: true }); },
    startVeinFromCover: () => { const a = resolveCoverBypassActions(S()).slot2; if (a) openIntEd(openActEd(a), { fromCover: true }); },
    startNextFromKeepsake: () => openIntEd(openActEd(resolveKeepsakeNextAction(S())), { fromCover: false }),
    openDailyEdition: (m, t) => tryMnt(gs.openDaily({ mode: m, tier: t })),
    openFreeEdition: (m, t) => tryMnt(gs.openFreeIssue({ mode: m, tier: t })),
    openIntroAlpha: () => tryMnt(gs.openIntroAlpha()),
    switchSlot: (i) => { if (gs.switchToSlot(i)?.ok) mountEd(); },
    confirmPendingEdition: () => {
      if (S().pendingConfirmation?.kind === 'hint_pure_newsprint') return finHintConf();
      const fc = scr === 'cover';
      if (gs.confirmPendingAction()?.ok) { if (fc) enterDesk({ instant: false }); else mountEd(); }
    },
    cancelPendingEdition: () => { gs.cancelPendingAction(); ui.render(scr); },
    confirmHint: finHintConf, cancelHint: cPA, confirmProofread: () => finProof(gs.confirmPendingAction()), cancelProofread: cPA,
    confirmRewind: () => { const r = gs.confirmPendingAction(); if (r?.ok) fsm.commitBulkMutation(ALL_C.slice(), { kind: 'rewind_clean' }); rf(); return r; }, cancelRewind: cPA,
    dispatchControl(id) {
      iIn = 0;
      if (id === 'undo') undoRedo(false);
      else if (id === 'redo') undoRedo(true);
      else if (id === 'pencil') { const r = fsm.togglePencilMode(); if (r?.pencilMode) markNotes(true); ui.render(scr); }
      else if (id === 'erase') { const c = SN().selectedCell; if (c >= 0) ACTS.erase(c); }
      else if (id === 'hint') ACTS.hint();
      else if (id === 'proofread') ACTS.proofread();
    },
    advanceHint: () => {
      const r = gs.advanceHintToExplain();
      if (r?.ok) { s2f = false; fsm.openHintInspect({ stage: 2, compactSheet: true }); if (r.hint?.stage2?.explainText) ui.announce('polite', r.hint.stage2.explainText); rf(); }
      return r;
    },
    collapseHintToPad: () => {
      if (cm?.hintDockMode !== 'two_state') { ACTS.dismissConsult(); ui.focusActiveCell(SN().selectedCell); return; }
      const dk = S().consultDock, stg = dk?.stage ?? 1, ps = SN().selectedCell, s2 = stg >= 2 ? dk?.hint?.stage2 : null;
      const tc = stg >= 2 ? (s2?.targetCells?.[0] ?? s2?.proofCells?.[0] ?? ps) : ps;
      if (stg >= 2) s2f = true;
      fsm.collapseHintToLivePad();
      if (stg >= 2 && isInt(tc) && tc >= 0) fsm.selectCell(tc, { source: 'user', toggleDeselect: false });
      rf(); ui.focusActiveCell(tc >= 0 ? tc : undefined);
    },
    reopenHintFromSwap: () => {
      const dk = S().consultDock;
      if (dk?.kind === 'HINT_A') { fsm.openHintInspect({ stage: dk.stage ?? 1, compactSheet: true }); ui.render(scr); }
      else if (ui.getOnboardingWhisper()) ui.expandOnboardingWhisper?.(true);
    },
    resolveTabConflict: (ch) => {
      if (gs.resolveTabConflict(ch).adopted) adoptDocument();
      else { rf(); sTT(); }
    },
    onEscapeHandled: (esc) => {
      if (esc.dismissed === 'hint_b' || (esc.dismissed === 'hint_a' && cm?.hintDockMode !== 'two_state')) { gs.dismissConsultDock(); fsm.dismissHint(); s2f = false; }
      rf();
      if (esc.dismissed === 'hint_a' || esc.dismissed === 'hint_b') ui.focusActiveCell(SN().selectedCell);
    },
  },
});
uiReady = true;

function getSnap() {
  const s = S(), f = SN();
  return {
    ready: true, seed: seedV, schemaVersion: 1, ...s, ...f, screen: scr, drawerOpen: f.activeDrawer, paused: f.deskPhase === DP.PAUSED_CURTAIN || s.paused,
    forcedColors: rc.forcedColors, woodcutInvert: lWi, forcedColorsCanvasBg: lFc, zoomTier: ui.getZoomTier(),
    animClockMs: rc.animClockMs, audioState: au.getState(), uiMotion: uim.getState(), victoryFlip: uim.getVictoryFlipState(),
    onboardingWhisper: ui.getOnboardingWhisper(), controlsOrder: ui.getControlButtonsOrder(), layoutMetrics: serLm(), perfStats: cv.perfStats(), artStatus: art.getStatus(),
  };
}

function goScene(name = 'cover') {
  const nx = name || 'cover'; scM = false;
  if (nx === 'cover') {
    stopTT(); disarmBG(); s2f = false; scr = 'cover'; gs.leaveDesk(); gs.setDrawerAutoPaused(false);
    fsm.runSystemBarrier('newGame', { nextPhase: DP.COVER_IDLE });
    ui.closeDrawerUi(); ui.render('cover'); ensEng(); sTA(false); au.updateGameContext({ phase: DP.COVER_IDLE });
    return getSnap();
  }
  eAP(); cAL(false); eCL();
  if (['desk', 'paused', 'solved'].includes(nx) && SN().activeDrawer) cDF();
  scr = nx; const ph = SN().deskPhase;
  if (nx === 'desk' || nx === 'paused') {
    if (ph === DP.COVER_IDLE) { gs.enterDesk(); fsm.openDesk(); fsm.flushToSettled('scene'); }
    if (nx === 'paused') ACTS.pause({ instant: true }); else if (ph === DP.PAUSED_CURTAIN) ACTS.resume();
  } else if (nx === 'settings' || nx === 'scrapbook' || nx === 'editions') {
    if (ph === DP.COVER_IDLE) { fsm.openDesk(); fsm.flushToSettled('scene'); }
    oDF(nx === 'scrapbook' ? 'scrapbook' : (nx === 'editions' ? 'editions' : 'pressroom'));
  } else if (nx === 'solved') {
    ACTS.triggerVictory(); fsm.animAt(rc.animClockMs + 1600); cv.settleVictoryToRibbon(); fsm.flushToSettled('scene');
  }
  rf(); sTT(); return getSnap();
}

const stopTT = () => { if (tId !== null && typeof win?.clearInterval === 'function') { win.clearInterval(tId); tId = null; } };
const wantTT = () => {
  if (typeof win?.setInterval !== 'function' || scr !== 'desk' || doc?.hidden || doc?.visibilityState === 'hidden') return false;
  const sn = SN(), st = S(); return sn.deskPhase !== DP.PAUSED_CURTAIN && !sn.activeDrawer && !st.solved;
};

function sTT() {
  if (!wantTT()) { stopTT(); return; }
  if (tId !== null) return;
  tId = win.setInterval(() => {
    if (!wantTT()) { stopTT(); return; }
    const sn = SN(), st = S();
    if (!st.firstMoveArmed) { iEl += 1000; if (iEl >= 22000) trigV1(); return; }
    iIn += 1000; syncAu(st, sn);
    if (actRel(st)) return;
    const txt = formatTimerClock(st.elapsedMs), h = doc?.getElementById('hdr-timer'), l = doc?.getElementById('land-timer');
    if (h) h.textContent = txt; if (l) l.textContent = txt;
  }, 1000);
  tId?.unref?.();
}

au.attachLifecycleListeners({ attachWindowHide: false });
fsm.attachMediaListeners({ attachWindowHide: false });
gs.saveManager.attachLifecycle(win, doc, {
  onFlushAndPause: (r) => pauseHide(r || 'visibilitychange'),
  onVisible: () => { au.handleTabReturn?.(); sTT(); },
  onStorageEvent: (ev) => {
    const r = gs.handleStorageEvent(ev);
    if (!r) return;
    if (r.adopted || r.kind === 'cleared_remotely') { adoptDocument(); return; }
    const st = S(); fsm.syncBoardActors(st); if (st.solved && scr !== 'cover') syncSolvedSlotState(st); rf(); sTT();
  },
});
win?.addEventListener?.('focus', () => { au.handleTabReturn?.(); sTT(); });
doc?.addEventListener?.('visibilitychange', () => { if (!doc.hidden) cv.checkContext?.(); }); // a canvas can come back blank after a stay in the background

// Android Back guard (see IS_ANDROID).
const NOT_LIVE = new Set([DP.COVER_IDLE, DP.VICTORY_ANTICIPATE, DP.VICTORY_STAMP_IMPACT, DP.VICTORY_RIBBON_SETTLE, DP.SOLVED_SUMMARY]);
const bgLive = () => { const st = S(); return BG.android && scr !== 'cover' && scr !== 'solved' && !!st.puzzleInstanceId && !st.solved && !NOT_LIVE.has(SN().deskPhase); };
function armBG() {
  if (BG.armed || !bgLive()) return;
  try { hist.pushState({ hsgGuard: 1 }, ''); BG.armed = true; BG.arms++; } catch { /* history locked (sandboxed frame) */ }
}
// After the press's own handler, so the press that opens a puzzle from the cover arms the desk it opens.
for (const ev of ['pointerup', 'click', 'keydown']) doc?.addEventListener?.(ev, () => { if (BG.android && !BG.armed) setTimeout(armBG, 0); }, { capture: true, passive: true });
win?.addEventListener?.('popstate', () => {
  const was = BG.armed;
  BG.armed = onGuard();
  if (BG.skip) { BG.skip--; return; }
  if (!was || BG.armed) return;
  BG.caught++;
  const sn = SN();
  if (sn.boardPointerId !== null) fsm.boardPointerCancel({ pointerId: sn.boardPointerId });
  if (sn.controlsPointerId !== null) fsm.controlsPointerCancel({ pointerId: sn.controlsPointerId });
  if (ui.closeTopLayer()) return;
  if (nowP() - lyrAt < 700 || !bgLive()) { ui.render(scr); return; }
  if (sn.deskPhase !== DP.PAUSED_CURTAIN) ACTS.pause({ instant: true }); else gs.persistNow?.();
  const msg = 'Go back again to leave the puzzle.'; ui.showToast(msg, 3600); ui.announce('polite', msg);
});
win?.addEventListener?.('pageshow', () => { BG.armed = onGuard(); BG.skip = 0; });

function onRes(ev) {
  const vw = Math.max(240, Math.round(win?.visualViewport?.width || win?.innerWidth || 1280));
  const vh = Math.max(240, Math.round(win?.visualViewport?.height || win?.innerHeight || 800));
  const vb = ev?.target === win?.visualViewport && vw === lVw && Math.abs(vh - lVh) <= 120;
  const go = () => { rHtm = null; fsm.runSystemBarrier('resize'); cAL(false); rf(); };
  if (!vb) { if (rHtm) { clearTimeout(rHtm); rHtm = null; } go(); }
  else if (vh !== lVh) { if (rHtm) clearTimeout(rHtm); rHtm = setTimeout(go, 100); rHtm?.unref?.(); }
}

win?.addEventListener?.('resize', onRes);
win?.visualViewport?.addEventListener?.('resize', onRes);
for (const q of ['(forced-colors: active)', '(prefers-color-scheme: dark)']) {
  const mq = win?.matchMedia?.(q), fn = () => applyTheme(S().prefs.theme, false);
  if (typeof mq?.addEventListener === 'function') mq.addEventListener('change', fn);
  else if (typeof mq?.addListener === 'function') mq.addListener(fn);
}

applyTheme(initP.theme, false);
cAL(true);
const bSt = S(), bDr = findUnfinishedDraftSlot(bSt);
const openDir = !!(initP.openDirectToDesk && !bSt.saveStatus?.bannerMessage && (totSolves(bSt) > 0 || bDr));
art.loadMastheadFont(doc, { onFontReady: () => { if (scr !== 'cover' && cvLay) cv.notifyFontLoaded?.(); } });
if (openDir) {
  if (bDr) {
    if (bDr.index !== bSt.activeSlotIndex) gs.switchToSlot(bDr.index);
  } else if (!bSt.puzzleInstanceId || (bSt.solved && bSt.dateKey && bSt.dateKey !== bSt.todayDateKey)) {
    openSpec({ mode: 'classic', tier: pickDailyTierForPlayer(bSt, 'classic').tier });
  }
  enterDesk({ instant: true }); bootedArt = true; sTA(true, true);
} else {
  bootedArt = true; art.loadCoverEngraving(doc?.getElementById('cover-engraving-slot'), { theme: rc.theme });
  sTA(true, true); ui.render('cover');
}

if (win) {
  win.__game = {
    seed(n) { seededIssue = true; return seedV = Number(n) || 1; },
    getState: getSnap,
    isIdle: () => !!(fsm.isIdle() && cv.isIdle() && uim.isIdle() && art.isInitialArtSettled()),
    scene: name => testAction(() => goScene(name)),
    setState: sp => testAction(() => {
      if (!sp || typeof sp !== 'object') return getSnap();
      if ('screen' in sp) fsm.runSystemBarrier('setState', sp.screen === 'desk' ? { nextPhase: DP.DESK_READY_MOVE0 } : undefined);
      else fsm.flushToSettled('setState');
      if (sp.dateKey) { seededIssue = true; gs.setDateKey(sp.dateKey); }
      aPP(sp);
      if ('screen' in sp) goScene(sp.screen);
      if ('selectedCell' in sp) fsm.selectCell(sp.selectedCell, { source: sp.selectionSource || 'user', toggleDeselect: false });
      rf(); return getSnap();
    }),
    newGame: (o = {}) => testAction(() => {
      scM = false; fsm.runSystemBarrier('newGame', { nextPhase: DP.DESK_READY_MOVE0 });
      openSpec(o); if (S().solved) gs.restartIssue(CONF); gs.enterDesk(); gs.resume?.(); scr = 'desk';
      cAL(false); eCL(); syncOb(); rf(); sTT(); return getSnap();
    }),
    act: (t, pl) => ACTS[t] ? testAction(() => ACTS[t](pl)) : { ok: false, reason: 'unknown_action' },
    // Android Back guard: {android: bool} turns the Android behaviour (guard and html.android edge margins) on or off; {arm: true} arms now if live.
    backGuard(o) {
      if (o && typeof o.android === 'boolean') { BG.android = o.android; doc.documentElement.classList.toggle('android', o.android); if (!o.android) disarmBG(); cAL(false); rf(); }
      if (o?.arm) armBG();
      return { android: BG.android, armed: BG.armed, onEntry: onGuard(), live: bgLive(), arms: BG.arms, caught: BG.caught };
    },
    canvasLoss: () => cv.contextLoss(),
    audioList: au.audioList, audioRender: au.audioRender, audioTrace: au.audioTrace,
    layoutMetrics: serLm, perfStats: cv.perfStats, victoryFlipState: () => uim.getVictoryFlipState(),
  };
}
