// Layer 7: Broadsheet Entry Point wiring State (L2), LayoutMetrics (L3), WebAudio (L4),
// Canvas + MotionFSM + UiMotion (L5), and 16-Surface Broadsheet UI (L6).
// Zero localStorage writes on cold Cover boot; Ruling 15 save lifecycle & stamp handoff wired.

import { PALETTES } from './core/config.js';
import { rigContext, updateRigContext } from './core/rig-context.js';
import { getDayOfWeekUtc, getFeaturedTierForDate } from './core/daily.js';
import { isVeinMode } from './core/houses.js';
import { findNextStep } from './core/human-solver.js';
import { createGameState } from './core/state.js';
import { computeBoardLayoutMetrics } from './render/layout-metrics.js';
import { createArtLoader } from './render/art-loader.js';
import { createBroadsheetCanvas } from './render/broadsheet-canvas.js';
import { DESK_PHASES, createMotionFsm } from './render/motion-fsm.js';
import { createWebAudioEngine } from './audio/webaudio-engine.js';
import { createUiMotion } from './ui/ui-motion.js';
import { buildForcedColorsCanvasPalette, computeWoodcutInvert, createBroadsheetUi, formatTimerClock } from './ui/broadsheet-ui.js';

const doc = typeof document !== 'undefined' ? document : null;
const win = typeof window !== 'undefined' ? window : null;
const CONFIRMED = { confirmed: true };
const PREF_AUDIO_KEYS = ['pureNewsprint', 'musicEnabled', 'musicVolume', 'sfxEnabled', 'sfxVolume'];

const gs = createGameState();
const initialPrefs = gs.getState().prefs;
const au = createWebAudioEngine({ rigContext, ...initialPrefs });
const uim = createUiMotion({ rigContext, document: doc, window: win });
const art = createArtLoader({ document: doc, window: win });
const rAF = win?.requestAnimationFrame?.bind(win) || null;
const cAF = win?.cancelAnimationFrame?.bind(win) || null;

let seedValue = 1, currentScreen = 'cover', currentMetrics = null, hasBootedArt = false;
let scrubMode = false, rafId = null, uiRafId = null, pendingCanvasCb = null, prevRafTs = -1;
let resizeHeightTimer = null, lastViewportW = win?.innerWidth || 1280, lastViewportH = win?.innerHeight || 800;
let idleElapsedMs = 0, visit1WhisperShown = false, rung2Shown = false, lastWoodcutInvert = false, lastFcCanvasBg = null, muteRestoreState = null;

function stopRafLoop(id) {
  prevRafTs = -1;
  if (rafId !== null && cAF) { cAF(rafId); rafId = null; }
  else if (id && id !== 1 && cAF) cAF(id);
  if (uiRafId !== null && cAF) { cAF(uiRafId); uiRafId = null; }
}

function pumpUiLoop() {
  if (!rAF || scrubMode || uiRafId !== null || rafId !== null) return;
  if (fsm.isIdle() && uim.isIdle()) return;
  let prev = -1;
  const step = (ts) => {
    uiRafId = null;
    if (scrubMode || rafId !== null) return;
    const dt = prev >= 0 ? Math.max(0, ts - prev) : 16.67;
    prev = ts;
    fsm.stepLive(dt);
    if (!fsm.isIdle() || !uim.isIdle()) uiRafId = rAF(step);
  };
  uiRafId = rAF(step);
}

const cv = createBroadsheetCanvas({
  rigContext,
  canvas: doc?.getElementById('broadsheet-canvas') || undefined,
  nowFn: () => rigContext.animClockMs,
  requestAnimationFrame: rAF ? (cb) => {
    pendingCanvasCb = cb;
    if (scrubMode) return 1;
    rafId = rAF((ts) => {
      rafId = null;
      if (scrubMode) return;
      const dt = prevRafTs >= 0 ? Math.max(0, ts - prevRafTs) : 16.67;
      const fn = pendingCanvasCb; prevRafTs = ts; pendingCanvasCb = null;
      fsm.stepLive(dt); fn?.();
      if (!cv.perfStats().rAFActive) {
        prevRafTs = -1;
        if (!fsm.isIdle() || !uim.isIdle()) pumpUiLoop();
      }
    });
    return rafId;
  } : null,
  cancelAnimationFrame: cAF ? (id) => { pendingCanvasCb = null; stopRafLoop(id); } : null,
});

const fsm = createMotionFsm({
  rigContext, canvas: cv, audio: au, uiMotion: uim, gameState: gs,
  initialPhase: DESK_PHASES.COVER_IDLE, inputStyle: initialPrefs.inputStyle,
  onAnnounce: (p, txt) => ui.announce(p, txt),
  onReducedMotionChange: (effRm, pref) => { uim.applyRootMotionAttrs({ motionPref: pref, reducedMotion: effRm }); ui.render(currentScreen); },
  onPhaseChange: (nextPhase) => {
    if (nextPhase === DESK_PHASES.SOLVED_SUMMARY) {
      currentScreen = 'solved'; cv.settleVictoryToRibbon(); ui.render('solved'); uim.scrubAt(rigContext.animClockMs);
    }
  },
  onAction: {
    onSelectChange: () => refreshDesk(),
    onDigitLockChange: () => ui.render(currentScreen),
    onPencilChange: () => ui.render(currentScreen),
    onDismissConfirmation: () => { gs.cancelPendingAction(); ui.render(currentScreen); },
  },
});

function buildCanvasState(state = gs.getState(), snap = fsm.getSnapshot()) {
  const dock = state.consultDock, hint = dock?.kind === 'HINT_A' ? dock.hint : null, s2 = hint?.stage2;
  return {
    ...state, conflictFirst: state.prefs.conflictFirst, selectedCell: snap.selectedCell,
    puzzleInstanceId: state.puzzleInstanceId || 'issue',
    activeHint: hint ? { stage: dock.stage ?? 1, targetCells: s2?.targetCells || [], proofCells: s2?.proofCells || [], houses: hint.stage1?.houses || [], overlayNotes: s2?.overlayNotes || [] } : null,
  };
}

function syncAudioContext(state = gs.getState(), snap = fsm.getSnapshot()) {
  if (snap.activeDrawer || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN) return;
  let emptyCells = 0, conflicts = 0;
  for (let i = 0; i < 81; i++) { if (!(state.grid[i] | 0)) emptyCells++; if (state.conflicts[i]) conflicts++; }
  au.updateGameContext({ phase: snap.deskPhase, progress: (81 - emptyCells) / 81, emptyCells, conflicts, relaxedMode: state.relaxedTouched, pureNewsprint: state.prefs.pureNewsprint, hintActive: snap.hintStage >= 1 });
}

function readSafeInsets() {
  if (!doc?.documentElement || !win?.getComputedStyle) return { safeTop: 0, safeRight: 0, safeBottom: 0, safeLeft: 0 };
  const cs = win.getComputedStyle(doc.documentElement);
  return {
    safeTop: parseFloat(cs.getPropertyValue('--safe-top')) || 0,
    safeRight: parseFloat(cs.getPropertyValue('--safe-right')) || 0,
    safeBottom: parseFloat(cs.getPropertyValue('--safe-bottom')) || 0,
    safeLeft: parseFloat(cs.getPropertyValue('--safe-left')) || 0,
  };
}

function computeAndApplyLayout(force = false) {
  const vw = Math.max(240, Math.round(win?.visualViewport?.width || win?.innerWidth || 1280));
  const vh = Math.max(240, Math.round(win?.visualViewport?.height || win?.innerHeight || 800));
  const insets = readSafeInsets();
  const next = computeBoardLayoutMetrics({ width: vw, height: vh, dpr: win?.devicePixelRatio || 1, ...insets });
  const changed = force || !currentMetrics || next.viewportWidth !== currentMetrics.viewportWidth
    || next.viewportHeight !== currentMetrics.viewportHeight || next.effectiveDpr !== currentMetrics.effectiveDpr
    || next.boardPx !== currentMetrics.boardPx || next.breakpoint !== currentMetrics.breakpoint
    || next.usableW !== currentMetrics.usableW || next.usableH !== currentMetrics.usableH;
  currentMetrics = next; lastViewportW = vw; lastViewportH = vh;
  if (changed) { updateRigContext({ dpr: next.effectiveDpr }); cv.setLayout(next); ui.syncLayout(next); if (hasBootedArt) syncTabletopArt(false); }
  return currentMetrics;
}

const syncTabletopArt = (isBoot = false) => art.syncTabletop({ theme: rigContext.theme, viewportWidth: currentMetrics?.viewportWidth || lastViewportW, forcedColors: rigContext.forcedColors, isBoot });

function serializeLayoutMetrics() {
  const m = computeAndApplyLayout(false);
  const { cellRect: _a, zoneCRect: _b, voronoiRect: _c, colX, rowY, ...rest } = m;
  return { ...rest, colX: Array.from(colX), rowY: Array.from(rowY) };
}

function syncCanvasBoard(dirtyCells) {
  if (!currentMetrics) computeAndApplyLayout(true);
  const state = gs.getState(), snap = fsm.getSnapshot();
  cv.setBoardState(buildCanvasState(state, snap), dirtyCells ? { dirtyCells } : undefined);
  syncAudioContext(state, snap);
}

function refreshDesk(dirtyCells) {
  if (currentScreen !== 'cover') syncCanvasBoard(dirtyCells);
  ui.render(currentScreen);
  pumpUiLoop();
}

function applyTheme(nextTheme, persist = true, { tugLamp = false } = {}) {
  const theme = nextTheme === 'night_lamp' ? 'night_lamp' : 'daylight', pal = PALETTES[theme];
  if (persist) gs.setPrefs({ theme });
  const forcedColors = Boolean(win?.matchMedia?.('(forced-colors: active)')?.matches);
  const sysColors = forcedColors ? ui.probeForcedColors() : null;
  const fcPalette = forcedColors ? buildForcedColorsCanvasPalette(sysColors) : null;
  const woodcutInvert = computeWoodcutInvert({ forcedColorsActive: forcedColors, osCanvasRgb: sysColors?.canvas, theme });
  lastWoodcutInvert = woodcutInvert;
  lastFcCanvasBg = sysColors?.canvas || null;
  updateRigContext({ theme, forcedColors });
  cv.setForcedColorsPalette(fcPalette);
  au.applyTheme(theme);
  const snap = fsm.getSnapshot();
  ui.applyThemeAttrs(gs.getState().prefs, { reducedMotion: snap.reducedMotion, motionPref: snap.motionPref, tugLamp, forcedColors, woodcutInvert });
  if (doc?.body) {
    doc.body.style.background = forcedColors ? '' : pal.surfaces.sheet_bg;
    doc.body.style.color = forcedColors ? '' : pal.foregrounds.given_digit;
  }
  if (hasBootedArt) syncTabletopArt(false);
  if (persist) fsm.runSystemBarrier('applyTheme', { theme, forcedColors });
  refreshDesk();
  return theme;
}

function pickVisit1SingleCell(state) {
  const step = findNextStep(state.grid, state.mode, null, 1);
  if (step?.kind === 'placement' && step.placements?.length > 0) {
    const cell = step.placements[0].cell;
    if (cell >= 0 && (state.givens[cell] | 0) === 0 && (state.grid[cell] | 0) === 0) return cell;
  }
  return -1;
}

const getTotalSolves = (st) => (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
const getVeinSolves = (st) => st.ledgers?.vein?.veinSolves || st.ledgers?.vein?.totalSolves || 0;
const finishProofread = (res) => { if (res?.ok) fsm.triggerDiagnostic({ kind: 'proofread', clean: res.clean, cells: res.wrongCells }); refreshDesk(); return res; };

function triggerVisit1WhisperIfEligible() {
  if (visit1WhisperShown || currentScreen !== 'desk') return false;
  const st = gs.getState();
  if (getTotalSolves(st) > 0 || st.firstMoveArmed || st.solved || st.isIntroSeed || st.mode !== 'classic' || st.tier !== 'easy') return false;
  if (st.consultDock?.kind !== 'IDLE') return false;
  visit1WhisperShown = true;
  if (fsm.getSnapshot().selectedCell < 0) {
    const target = pickVisit1SingleCell(st);
    if (target >= 0) fsm.setAutoFocus(target);
  }
  const msg = 'This highlighted square has only one legal number — tap a digit below.';
  ui.setOnboardingWhisper({ kind: 'visit1', kicker: 'FIRST MOVE', text: msg });
  ui.announce('polite', msg);
  refreshDesk();
  return true;
}

function syncOnboardingForActiveIssue() {
  idleElapsedMs = 0;
  visit1WhisperShown = false;
  ui.resetAnnouncer();
  ui.setOnboardingWhisper(null);
  ui.setRung2Pulse(false);
  const st = gs.getState();
  if (st.solved || st.firstMoveArmed) return;
  if (st.isIntroSeed) {
    const msg = 'The 9 chamfered sage squares trace the Alpha Fault and form one extra 1–9 group.';
    ui.setOnboardingWhisper({ kind: 'rung4', kicker: 'ALPHA FAULT PRIMER', text: msg });
    ui.announce('polite', `Alpha Fault Primer: ${msg}`);
    fsm.triggerRung4Pulse();
  } else if (st.tier === 'medium' && !rung2Shown) {
    rung2Shown = true;
    const msg = 'Medium editions reward pencil notes — tap Notes (N) to jot small candidates in any square.';
    ui.setRung2Pulse(true);
    ui.setOnboardingWhisper({ kind: 'rung2', kicker: 'PENCIL NOTES', text: msg });
    ui.announce('polite', msg);
  } else if (getTotalSolves(st) === 0 && st.mode === 'classic' && st.tier === 'easy') {
    const singleCell = pickVisit1SingleCell(st);
    if (singleCell >= 0) fsm.setAutoFocus(singleCell);
  }
}

function openPuzzleSpec(opts = {}) {
  const mode = opts.mode || 'classic';
  if (opts.intro) gs.openIntroAlpha(CONFIRMED);
  else if (opts.free) gs.openFreeIssue({ ...CONFIRMED, mode, tier: opts.tier || 'easy', issueId: opts.issueId ?? null });
  else gs.openDaily({ ...CONFIRMED, mode, tier: opts.tier || null, dateKey: opts.dateKey || null });
  const st = gs.getState(); fsm.syncBoardActors(st);
  if (st.selectedCell >= 0) fsm.setAutoFocus(st.selectedCell);
}

const ensureActivePuzzle = (opts) => { if (!gs.getState().puzzleInstanceId) openPuzzleSpec(opts); };

function emitBoardMutationEvents(result) {
  const events = result?.events || [], state = gs.getState();
  const sweeps = events.filter((e) => e.type === 'house_sweep' || e.type === 'vein_sweep');
  if (sweeps.length) fsm.triggerHouseSweeps(sweeps, { conflictFirst: state.prefs.conflictFirst });
  for (const ev of events) if (ev.type === 'digit_retire') fsm.triggerDigitRetire(ev.digit);
  if (state.conflictPairs?.length && state.prefs.conflictFirst) fsm.triggerDiagnostic({ kind: 'conflict', pairs: state.conflictPairs });
}

function beginVictoryCeremony(completion, { overrideClipping } = {}) {
  currentScreen = 'solved'; ui.render('solved');
  const clip = overrideClipping !== undefined ? overrideClipping : (completion?.newlyUnlockedClipping ?? null);
  const snap = fsm.getSnapshot();
  ui.syncVictoryCeremony({ startMs: snap.victoryStartMs >= 0 ? snap.victoryStartMs : rigContext.animClockMs, hasNewClipping: clip !== null });
  if (rigContext.reducedMotion) cv.settleVictoryToRibbon();
  else pumpUiLoop();
  syncAudioContext();
}

function handleBoardInteraction(res) {
  idleElapsedMs = 0;
  const state = gs.getState();
  if (res?.reason === 'peer_blocked' && res.message) ui.announce('polite', res.message);
  if (res?.stateResult) {
    emitBoardMutationEvents(res.stateResult);
    if (res.stateResult.completion) { syncCanvasBoard(); beginVictoryCeremony(res.stateResult.completion); return; }
    if (res.action === 'place_digit' && state.prefs.conflictFirst && Number.isInteger(res.cell) && state.conflicts[res.cell]) {
      const pair = state.conflictPairs?.find((p) => p.a === res.cell || p.b === res.cell);
      ui.announce('polite', `Duplicate ${res.digit}${pair?.houseLabel ? ` in ${pair.houseLabel}` : ''}`);
    }
  }
  if (state.firstMoveArmed && ui.getOnboardingWhisper()) {
    ui.setOnboardingWhisper(null);
    ui.setRung2Pulse(false);
  }
  refreshDesk(Number.isInteger(res?.cell) ? [res.cell] : undefined);
}

function applyPrefsPatch(patch) {
  if (!patch || typeof patch !== 'object' || !Object.keys(initialPrefs).some((k) => k in patch)) return gs.getState().prefs;
  if (patch.sfxEnabled === true || patch.musicEnabled === true) muteRestoreState = null;
  const prevTheme = gs.getState().prefs.theme;
  const prefs = gs.setPrefs(patch).prefs || gs.getState().prefs;
  if ('theme' in patch && prefs.theme !== prevTheme) { applyTheme(prefs.theme, false); fsm.runSystemBarrier('applyTheme', { theme: prefs.theme }); }
  if ('motionPref' in patch) fsm.setMotionPref(prefs.motionPref);
  if ('inputStyle' in patch) fsm.setInputStyle(prefs.inputStyle);
  for (const k of PREF_AUDIO_KEYS) if (k in patch) au[`set${k[0].toUpperCase()}${k.slice(1)}`](prefs[k]);
  const snap = fsm.getSnapshot();
  ui.applyThemeAttrs(prefs, { reducedMotion: snap.reducedMotion, motionPref: snap.motionPref, forcedColors: rigContext.forcedColors, woodcutInvert: lastWoodcutInvert });
  refreshDesk();
  return prefs;
}

function toggleMuteAll() {
  const { sfxEnabled, musicEnabled } = gs.getState().prefs;
  if (sfxEnabled || musicEnabled) {
    muteRestoreState = { sfxEnabled: Boolean(sfxEnabled), musicEnabled: Boolean(musicEnabled) };
    applyPrefsPatch({ sfxEnabled: false, musicEnabled: false });
    ui.announce('polite', 'Audio muted');
    return { ok: true, muted: true, sfxEnabled: false, musicEnabled: false };
  }
  const restore = muteRestoreState || { sfxEnabled: true, musicEnabled: false };
  muteRestoreState = null;
  applyPrefsPatch({ sfxEnabled: restore.sfxEnabled, musicEnabled: restore.musicEnabled });
  ui.announce('polite', restore.musicEnabled ? 'Sound effects and music unmuted' : 'Sound effects unmuted');
  return { ok: true, muted: false, sfxEnabled: restore.sfxEnabled, musicEnabled: restore.musicEnabled };
}

function enterDesk(opts = {}) {
  ensureActivePuzzle(opts);
  gs.enterDesk();
  const st = gs.getState(); currentScreen = st.solved ? 'solved' : 'desk';
  fsm.syncBoardActors(st);
  computeAndApplyLayout(false);
  const res = fsm.openDesk();
  if (opts.instant !== false) fsm.flushToSettled('openDesk');
  else { uim.startCoverFold(rigContext.animClockMs); pumpUiLoop(); }
  syncOnboardingForActiveIssue();
  refreshDesk();
  ui.focusActiveCell(fsm.getSnapshot().selectedCell);
  return res;
}

function openDrawerFlow(name, openerEl = null) {
  const drawerName = typeof name === 'string' ? name : (name?.drawer || 'pressroom');
  const fsmName = drawerName === 'editions' ? 'editions' : (drawerName === 'scrapbook' ? 'scrapbook' : 'pressroom');
  gs.setDrawerAutoPaused(true);
  const res = fsm.openDrawer(fsmName);
  if (fsmName === 'scrapbook') au.enterScrapbookReprise(); else au.enterPauseMuffle();
  ui.openDrawerUi(drawerName, openerEl);
  pumpUiLoop();
  return res;
}

function closeDrawerFlow() {
  const res = fsm.closeDrawer();
  gs.setDrawerAutoPaused(false);
  if (currentScreen === 'settings' || currentScreen === 'scrapbook' || currentScreen === 'editions') {
    const snap = fsm.getSnapshot();
    currentScreen = snap.deskPhase === DESK_PHASES.COVER_IDLE
      ? 'cover'
      : (gs.getState().solved ? 'solved' : (snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN ? 'paused' : 'desk'));
  }
  au.exitPauseOrDrawer(); ui.closeDrawerUi(); ui.render(currentScreen); return res;
}

function mountOpenedEdition() {
  fsm.runSystemBarrier('editionSwitch', { nextPhase: DESK_PHASES.DESK_READY_MOVE0 });
  const st = gs.getState(); fsm.syncBoardActors(st);
  if (st.selectedCell >= 0) fsm.setAutoFocus(st.selectedCell);
  closeDrawerFlow(); currentScreen = st.solved ? 'solved' : 'desk';
  syncOnboardingForActiveIssue();
  refreshDesk();
}

const cellOf = (p) => (typeof p === 'number' ? p : p?.cell);
const runUndoRedo = (re) => { const r = re ? gs.redo() : gs.undo(); if (r?.ok) { fsm.commitUndoRedo({ isRedo: re }); refreshDesk(); } return r; };

const ACTS = {
  animAt(pl) {
    if (pl === null) { scrubMode = false; return { scrubMode: false, clockMs: rigContext.animClockMs }; }
    scrubMode = true; stopRafLoop();
    const res = fsm.animAt(Number(pl) || 0);
    if (pendingCanvasCb && fsm.isIdle() && cv.isIdle() && uim.isIdle()) { const fn = pendingCanvasCb; pendingCanvasCb = null; fn(); }
    return res;
  },
  openDesk: (pl) => enterDesk(pl || {}),
  setTheme: (pl) => (pl ? applyTheme(pl, true) : rigContext.theme),
  syncTheme: () => { applyTheme(gs.getState().prefs.theme, false); return { forcedColors: rigContext.forcedColors, woodcutInvert: lastWoodcutInvert, forcedColorsCanvasBg: lastFcCanvasBg, zoomTier: ui.getZoomTier() }; },
  setPrefs: applyPrefsPatch,
  setDate: (pl) => { gs.setDateKey(pl); ui.render(currentScreen); return getStateSnapshot(); },
  selectCell: (pl) => { ensureActivePuzzle(); const r = fsm.selectCell(cellOf(pl), typeof pl === 'object' && pl ? pl : undefined); refreshDesk(); return r; },
  placeDigit: (pl) => { ensureActivePuzzle(); const { cell, digit, viaShift } = pl || {}; const r = fsm.executeDigitOnCell(cell, digit, { viaShift }); handleBoardInteraction(r); return r; },
  toggleNote: (pl) => {
    ensureActivePuzzle(); const { cell, digit } = pl || {}, r = gs.toggleNote(cell, digit);
    if (r?.ok) { fsm.commitNoteToggle({ cell, digit, removing: !(r.next & (1 << (digit - 1))) }); refreshDesk([cell]); }
    return r;
  },
  erase: (pl) => {
    ensureActivePuzzle(); const c = cellOf(pl), r = gs.eraseCell(c);
    if (r?.ok && !r.noop) { fsm.commitErase([c]); refreshDesk([c]); }
    return r;
  },
  undo: () => runUndoRedo(false), redo: () => runUndoRedo(true),
  hint() {
    ensureActivePuzzle();
    const dk = gs.getState().consultDock, snap = fsm.getSnapshot();
    if (dk?.kind === 'HINT_A' && (dk.stage || 1) >= 2) {
      if (snap.deskPhase === DESK_PHASES.HINT_INSPECT_B) fsm.openHintInspect({ stage: 2, compactSheet: true });
      refreshDesk(); return { ok: true, stage: 2, cappedAtStage2: true, hint: dk.hint, hintMs: 0 };
    }
    const nowPerf = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const t0 = nowPerf();
    const r = dk?.kind === 'HINT_A' && dk.stage === 1 ? gs.advanceHintToExplain() : gs.requestHint();
    const hintMs = Number((nowPerf() - t0).toFixed(3));
    if (r?.ok) {
      fsm.openHintInspect({ stage: r.stage || 1, compactSheet: true });
      const h = r.hint;
      const msg = r.stage === 2 ? (h?.stage2?.explainText || h?.stage1?.nudgeText) : (h?.kind === 'stage0' ? h?.summary : h?.stage1?.nudgeText);
      if (msg) ui.announce('polite', msg);
    }
    refreshDesk(); return r ? { ...r, hintMs } : r;
  },
  applyHint() {
    const r = gs.applyActiveHint();
    if (r?.ok) {
      if (!fsm.requestApplyHintStage3().ok) fsm.dismissHint();
      if (r.completion) {
        fsm.triggerVictory({ newlyUnlockedClipping: r.completion.newlyUnlockedClipping, puzzleInstanceId: gs.getState().puzzleInstanceId || 'issue' });
        syncCanvasBoard(); beginVictoryCeremony(r.completion);
      } else { emitBoardMutationEvents(r); refreshDesk(); }
    }
    return r;
  },
  proofread(pl) { ensureActivePuzzle(); return finishProofread(gs.proofreadBoard({ confirmed: Boolean(pl?.confirmed) })); },
  clearMarkedErrors() {
    const r = gs.clearMarkedErrors();
    if (r?.ok) { if (r.clearedCells?.length) fsm.commitErase(r.clearedCells, { kind: 'clear_errors' }); refreshDesk(r.clearedCells); }
    return r;
  },
  rewindToLastClean() {
    const r = gs.rewindToLastClean();
    if (r?.ok) { fsm.commitBulkMutation(Array.from({ length: 81 }, (_, i) => i), { kind: 'rewind_clean' }); refreshDesk(); }
    return r;
  },
  jumpToFirstClash() {
    const r = gs.jumpToFirstClash();
    if (r?.ok && Number.isInteger(r.cell)) { fsm.selectCell(r.cell, { source: 'user', toggleDeselect: false }); refreshDesk(); }
    return r;
  },
  dismissConsult: () => { if (gs.getState().pendingConfirmation?.kind === 'proofread_pure_newsprint') gs.cancelPendingAction(); gs.dismissConsultDock(); fsm.dismissHint(); ui.setOnboardingWhisper(null); ui.setRung2Pulse(false); refreshDesk(); return { ok: true }; },
  togglePencil: (v) => { const r = fsm.togglePencilMode(v); ui.render(currentScreen); return r; },
  lockDigit: (d) => { const r = fsm.setDigitFirstLock(d); ui.render(currentScreen); return r; },
  pause(pl) {
    gs.pause(); const r = fsm.pause({ instant: Boolean(pl?.instant) }); currentScreen = 'paused';
    uim.startPauseCurtain(rigContext.animClockMs, { instant: Boolean(pl?.instant) }); au.enterPauseMuffle(); ui.render(currentScreen); pumpUiLoop(); return r;
  },
  resume() {
    gs.resume(); const r = fsm.resume(); currentScreen = gs.getState().solved ? 'solved' : 'desk';
    au.exitPauseOrDrawer(); refreshDesk(); return r;
  },
  openDrawer: (pl) => openDrawerFlow(pl), closeDrawer: () => closeDrawerFlow(),
  restart() {
    const r = gs.restartIssue(CONFIRMED); fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.DESK_READY_MOVE0 });
    fsm.syncBoardActors(gs.getState()); currentScreen = 'desk'; refreshDesk(); return r;
  },
  skipVictory(pl) {
    const r = fsm.skipVictory({ programmatic: Boolean(pl?.programmatic) });
    if (r?.ok) { cv.settleVictoryToRibbon(); currentScreen = 'solved'; ui.render('solved'); uim.scrubAt(rigContext.animClockMs); }
    return r;
  },
  solveAll: (pl) => ACTS.triggerVictory(pl),
  triggerVictory(pl) {
    ensureActivePuzzle(); currentScreen = 'desk'; computeAndApplyLayout(false);
    const completion = gs.solveActiveDirectlyForTest(); syncCanvasBoard();
    const clip = pl && 'newlyUnlockedClipping' in pl ? pl.newlyUnlockedClipping : (completion?.newlyUnlockedClipping ?? null);
    const r = fsm.triggerVictory({ newlyUnlockedClipping: clip, puzzleInstanceId: gs.getState().puzzleInstanceId || 'issue' });
    beginVictoryCeremony(completion, { overrideClipping: clip }); return r;
  },
  clearAllData() {
    const r = gs.clearAllData();
    if (r?.ok) { rung2Shown = false; visit1WhisperShown = false; idleElapsedMs = 0; muteRestoreState = null; fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.COVER_IDLE }); closeDrawerFlow(); currentScreen = 'cover'; applyTheme(gs.getState().prefs.theme, false); }
    return r;
  },
  advanceIdleMs(pl) {
    idleElapsedMs += Math.max(0, Number(pl) || 0);
    const fired = idleElapsedMs >= 22000 ? triggerVisit1WhisperIfEligible() : false;
    return { ok: true, idleElapsedMs, whisperFired: fired, whisper: ui.getOnboardingWhisper() };
  },
  playCue: (pl) => au.playCue(pl?.id || pl, typeof pl === 'object' ? pl : {}),
  markClippingRead: (id) => gs.markClippingRead(id),
  toggleMute: () => toggleMuteAll(),
};

const tryMount = (res) => { if (!res?.needsConfirmation) mountOpenedEdition(); else ui.render(currentScreen); };
const ui = createBroadsheetUi({
  document: doc, window: win, gameState: gs, motionFsm: fsm, uiMotion: uim, audio: au, canvas: cv, artLoader: art,
  actions: {
    ...ACTS, openDrawer: openDrawerFlow, goToCover: () => goToScene('cover'),
    skipVictory: () => ACTS.skipVictory({ programmatic: false }), onBoardInteraction: handleBoardInteraction,
    toggleTheme: (opts) => applyTheme(gs.getState().prefs.theme === 'night_lamp' ? 'daylight' : 'night_lamp', true, opts),
    togglePref: (key) => applyPrefsPatch({ [key]: !gs.getState().prefs[key] }),
    toggleMute: () => toggleMuteAll(),
    startPrimaryFromCover() {
      const st = gs.getState(), slot = st.slots?.[st.activeSlotIndex];
      if (slot && !slot.solved && (slot.placedCount > 0 || slot.notesCount > 0)) { enterDesk({ instant: false }); return; }
      if (getTotalSolves(st) === 0) { openPuzzleSpec({ mode: 'classic', tier: 'easy' }); enterDesk({ instant: false }); return; }
      const dow = getDayOfWeekUtc(st.todayDateKey), isVeinDay = dow === 0 || dow >= 4;
      openPuzzleSpec(isVeinDay && getVeinSolves(st) === 0 ? { intro: true } : { mode: isVeinDay ? 'vein' : 'classic', tier: getFeaturedTierForDate(st.todayDateKey) });
      enterDesk({ instant: false });
    },
    startFeaturedFromCover: () => { openPuzzleSpec({ mode: 'classic', tier: getFeaturedTierForDate(gs.getState().todayDateKey) }); enterDesk({ instant: false }); },
    startVeinFromCover: () => {
      const st = gs.getState();
      openPuzzleSpec(getVeinSolves(st) === 0 ? { intro: true } : { mode: 'vein', tier: getFeaturedTierForDate(st.todayDateKey) }); enterDesk({ instant: false });
    },
    startNextFromKeepsake: () => {
      const st = gs.getState(), nextVein = !isVeinMode(st.mode);
      openPuzzleSpec(nextVein && getVeinSolves(st) === 0 ? { intro: true } : { mode: nextVein ? 'vein' : 'classic', tier: getFeaturedTierForDate(st.todayDateKey) });
      mountOpenedEdition();
    },
    openDailyEdition: (mode, tier) => tryMount(gs.openDaily({ mode, tier })),
    openFreeEdition: (mode, tier) => tryMount(gs.openFreeIssue({ mode, tier })),
    openIntroAlpha: () => tryMount(gs.openIntroAlpha()),
    switchSlot: (idx) => { if (gs.switchToSlot(idx)?.ok) mountOpenedEdition(); },
    confirmPendingEdition: () => { if (gs.confirmPendingAction()?.ok) mountOpenedEdition(); },
    cancelPendingEdition: () => { gs.cancelPendingAction(); ui.render(currentScreen); },
    confirmProofread: () => finishProofread(gs.confirmPendingAction()),
    cancelProofread: () => { gs.cancelPendingAction(); refreshDesk(); },
    dispatchControl(id) {
      if (id === 'undo') runUndoRedo(false);
      else if (id === 'redo') runUndoRedo(true);
      else if (id === 'pencil') { fsm.togglePencilMode(); ui.setRung2Pulse(false); ui.render(currentScreen); }
      else if (id === 'erase') { const c = fsm.getSnapshot().selectedCell; if (c >= 0) ACTS.erase(c); }
      else if (id === 'hint') ACTS.hint();
      else if (id === 'proofread') ACTS.proofread();
    },
    advanceHint: () => { if (gs.advanceHintToExplain()?.ok) { fsm.openHintInspect({ stage: 2, compactSheet: true }); refreshDesk(); } },
    collapseHintToPad: () => {
      const s2 = gs.getState().consultDock?.hint?.stage2;
      const targetCell = s2?.targetCells?.[0] ?? s2?.proofCells?.[0] ?? fsm.getSnapshot().selectedCell;
      fsm.collapseHintToLivePad();
      if (Number.isInteger(targetCell) && targetCell >= 0) fsm.selectCell(targetCell, { source: 'user', toggleDeselect: false });
      refreshDesk();
      ui.focusActiveCell(targetCell);
    },
    reopenHintFromSwap: () => { const dk = gs.getState().consultDock; if (dk?.kind === 'HINT_A') { fsm.openHintInspect({ stage: dk.stage || 1, compactSheet: true }); ui.render(currentScreen); } },
    resolveTabConflict: (ch) => { gs.resolveTabConflict(ch); fsm.syncBoardActors(gs.getState()); refreshDesk(); },
    onEscapeHandled: (esc) => {
      if (esc.dismissed === 'hint_b') gs.dismissConsultDock();
      refreshDesk();
      if (esc.dismissed === 'hint_a' || esc.dismissed === 'hint_b') ui.focusActiveCell(fsm.getSnapshot().selectedCell);
    },
  },
});

function getStateSnapshot() {
  const s = gs.getState(), f = fsm.getSnapshot();
  return {
    ready: true, seed: seedValue, schemaVersion: 1, ...s, ...f,
    screen: currentScreen, drawerOpen: f.activeDrawer, paused: f.deskPhase === DESK_PHASES.PAUSED_CURTAIN || s.paused,
    forcedColors: rigContext.forcedColors, woodcutInvert: lastWoodcutInvert, forcedColorsCanvasBg: lastFcCanvasBg, zoomTier: ui.getZoomTier(),
    animClockMs: rigContext.animClockMs, audioState: au.getState(), uiMotion: uim.getState(),
    victoryFlip: uim.getVictoryFlipState(), onboardingWhisper: ui.getOnboardingWhisper(),
    controlsOrder: ui.getControlButtonsOrder(), layoutMetrics: serializeLayoutMetrics(), perfStats: cv.perfStats(),
    artStatus: art.getStatus(),
  };
}

function goToScene(name = 'cover') {
  const next = name || 'cover'; scrubMode = false;
  if (next === 'cover') {
    currentScreen = 'cover';
    gs.leaveDesk();
    gs.setDrawerAutoPaused(false);
    fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.COVER_IDLE });
    ui.closeDrawerUi(); ui.render('cover'); au.updateGameContext({ phase: DESK_PHASES.COVER_IDLE });
    return getStateSnapshot();
  }
  ensureActivePuzzle(); computeAndApplyLayout(false);
  if ((next === 'desk' || next === 'paused' || next === 'solved') && fsm.getSnapshot().activeDrawer) {
    closeDrawerFlow();
  }
  currentScreen = next;
  const ph = fsm.getSnapshot().deskPhase;
  if (next === 'desk' || next === 'paused') {
    if (ph === DESK_PHASES.COVER_IDLE) { gs.enterDesk(); fsm.openDesk(); fsm.flushToSettled('scene'); }
    if (next === 'paused') ACTS.pause({ instant: true }); else if (ph === DESK_PHASES.PAUSED_CURTAIN) ACTS.resume();
  } else if (next === 'settings' || next === 'scrapbook' || next === 'editions') {
    if (ph === DESK_PHASES.COVER_IDLE) { fsm.openDesk(); fsm.flushToSettled('scene'); }
    openDrawerFlow(next === 'scrapbook' ? 'scrapbook' : (next === 'editions' ? 'editions' : 'pressroom'));
  } else if (next === 'solved') {
    ACTS.triggerVictory(); fsm.animAt(rigContext.animClockMs + 1600); cv.settleVictoryToRibbon(); fsm.flushToSettled('scene');
  }
  refreshDesk(); return getStateSnapshot();
}

au.attachLifecycleListeners();
fsm.attachMediaListeners();
gs.saveManager.attachLifecycle(win, doc, {
  onFlushAndPause: () => { const st = gs.getState(); if (st.puzzleInstanceId && currentScreen !== 'cover' && !st.solved) { gs.flushWallClockTimer(); gs.persistNow(); } },
  onStorageEvent: (ev) => { if (gs.handleStorageEvent(ev)) { fsm.syncBoardActors(gs.getState()); refreshDesk(); } },
});

function handleResizeEvent(ev) {
  const vw = Math.max(240, Math.round(win?.visualViewport?.width || win?.innerWidth || 1280));
  const vh = Math.max(240, Math.round(win?.visualViewport?.height || win?.innerHeight || 800));
  const isVvToolbarBounce = ev?.target === win?.visualViewport && vw === lastViewportW && Math.abs(vh - lastViewportH) <= 120;
  const applyNow = () => { resizeHeightTimer = null; fsm.runSystemBarrier('resize'); computeAndApplyLayout(false); refreshDesk(); };
  if (!isVvToolbarBounce) { if (resizeHeightTimer) { clearTimeout(resizeHeightTimer); resizeHeightTimer = null; } applyNow(); }
  else if (vh !== lastViewportH) { if (resizeHeightTimer) clearTimeout(resizeHeightTimer); resizeHeightTimer = setTimeout(applyNow, 100); resizeHeightTimer?.unref?.(); }
}

win?.addEventListener?.('resize', handleResizeEvent);
win?.visualViewport?.addEventListener?.('resize', handleResizeEvent);
for (const q of ['(forced-colors: active)', '(prefers-color-scheme: dark)']) {
  const mql = win?.matchMedia?.(q);
  const onMq = () => applyTheme(gs.getState().prefs.theme, false);
  if (typeof mql?.addEventListener === 'function') mql.addEventListener('change', onMq);
  else if (typeof mql?.addListener === 'function') mql.addListener(onMq);
}

if (typeof win?.setInterval === 'function') {
  const tickId = win.setInterval(() => {
    if (currentScreen !== 'desk') return;
    const snap = fsm.getSnapshot(), st = gs.getState();
    if (snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN || snap.activeDrawer || st.solved) return;
    if (!st.firstMoveArmed) {
      idleElapsedMs += 1000;
      if (idleElapsedMs >= 22000) triggerVisit1WhisperIfEligible();
      return;
    }
    if (st.relaxedTouched) return;
    const txt = formatTimerClock(st.elapsedMs);
    const h = doc?.getElementById('hdr-timer'), l = doc?.getElementById('land-timer');
    if (h) h.textContent = txt; if (l) l.textContent = txt;
  }, 1000);
  tickId?.unref?.();
}

applyTheme(initialPrefs.theme, false);
computeAndApplyLayout(true);
hasBootedArt = true;
art.loadCoverEngraving(doc?.getElementById('cover-engraving-slot'));
syncTabletopArt(true);
art.loadMastheadFont();
const bootSt = gs.getState(), bootSlot = bootSt.slots?.[bootSt.activeSlotIndex];
const bootHasDraft = Boolean(bootSlot && !bootSlot.solved && (bootSlot.placedCount > 0 || bootSlot.notesCount > 0));
if (initialPrefs.openDirectToDesk && !bootSt.saveStatus?.bannerMessage && (getTotalSolves(bootSt) > 0 || bootHasDraft)) {
  if (!bootSt.puzzleInstanceId) openPuzzleSpec({ mode: 'classic', tier: getFeaturedTierForDate(bootSt.todayDateKey) });
  enterDesk({ instant: true });
} else {
  ui.render('cover');
}

if (win) {
  win.__game = {
    seed: (n) => { seedValue = Number(n) || 1; return seedValue; },
    getState: getStateSnapshot,
    isIdle: () => Boolean(fsm.isIdle() && cv.isIdle() && uim.isIdle() && art.isInitialArtSettled()),
    scene: goToScene,
    setState(spec) {
      if (!spec || typeof spec !== 'object') return getStateSnapshot();
      if ('screen' in spec) fsm.runSystemBarrier('setState', spec.screen === 'desk' ? { nextPhase: DESK_PHASES.DESK_READY_MOVE0 } : undefined);
      else fsm.flushToSettled('setState');
      if (spec.dateKey) gs.setDateKey(spec.dateKey);
      applyPrefsPatch(spec);
      if ('screen' in spec) goToScene(spec.screen);
      if ('selectedCell' in spec) fsm.selectCell(spec.selectedCell, { source: spec.selectionSource || 'user', toggleDeselect: false });
      refreshDesk(); return getStateSnapshot();
    },
    newGame(opts = {}) {
      scrubMode = false; fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.DESK_READY_MOVE0 });
      openPuzzleSpec(opts); currentScreen = 'desk'; computeAndApplyLayout(false); syncOnboardingForActiveIssue(); refreshDesk(); return getStateSnapshot();
    },
    act: (type, pl) => (ACTS[type] ? ACTS[type](pl) : { ok: false, reason: 'unknown_action' }),
    audioList: au.audioList, audioRender: au.audioRender, audioTrace: au.audioTrace,
    layoutMetrics: serializeLayoutMetrics, perfStats: cv.perfStats, victoryFlipState: () => uim.getVictoryFlipState(),
  };
}
