// Layer 7: Broadsheet Entry Point wiring State (L2), LayoutMetrics (L3), WebAudio (L4),
// Canvas + MotionFSM + UiMotion (L5), and 16-Surface Broadsheet UI (L6).
// Zero localStorage writes on cold Cover boot; Ruling 15 save lifecycle & stamp handoff wired.

import { PALETTES } from './core/config.js';
import { rigContext, updateRigContext } from './core/rig-context.js';
import { getFeaturedTierForDate } from './core/daily.js';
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
  findUnfinishedDraftSlot, formatTimerClock, resolveCoverPrimaryAction, resolveKeepsakeNextAction, resolveNextUnsolvedDailyTier,
} from './ui/broadsheet-ui.js';

const doc = typeof document !== 'undefined' ? document : null;
const win = typeof window !== 'undefined' ? window : null;
const CONFIRMED = { confirmed: true };
const PREF_AUDIO_KEYS = ['pureNewsprint', 'musicEnabled', 'musicVolume', 'sfxEnabled', 'sfxVolume'];

const gs = createGameState();
const initialPrefs = gs.getState().prefs;
const au = createWebAudioEngine({ rigContext, ...initialPrefs, attachWindowHide: false });
const uim = createUiMotion({ rigContext, document: doc, window: win });
const art = createArtLoader({ document: doc, window: win });
if (doc?.documentElement) doc.documentElement.dataset.art = art.getStatus().artDisabled ? '0' : '1';
const rAF = win?.requestAnimationFrame?.bind(win) || null;
const cAF = win?.cancelAnimationFrame?.bind(win) || null;

let seedValue = 1, currentScreen = 'cover', currentMetrics = null, hasBootedArt = false, canvasLayoutApplied = false;
let scrubMode = false, suppressFsmCanvasRender = false, rafId = null, uiRafId = null, pendingCanvasCb = null, prevRafTs = -1;
let resizeHeightTimer = null, lastViewportW = win?.innerWidth || 1280, lastViewportH = win?.innerHeight || 800;
let idleElapsedMs = 0, idleSinceInputMs = 0, visit1WhisperShown = false, rung1ConflictShown = false, notesToggledSession = false, rung2WhisperDismissedSession = false;
let lastWoodcutInvert = false, lastFcCanvasBg = null, muteRestoreState = null;
let tickTimerId = null, lastUndoWallMs = -Infinity, undoBurstDepth = 0, lastUiKeycapMs = -Infinity;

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
      // W6-S6-02: Single cv.renderAt() per animated rAF frame when Canvas tick follows
      suppressFsmCanvasRender = Boolean(fn);
      try { fsm.stepLive(dt); } finally { suppressFsmCanvasRender = false; }
      fn?.();
      if (!cv.perfStats().rAFActive) {
        prevRafTs = -1;
        if (!fsm.isIdle() || !uim.isIdle()) pumpUiLoop();
      }
    });
    return rafId;
  } : null,
  cancelAnimationFrame: cAF ? (id) => { pendingCanvasCb = null; stopRafLoop(id); } : null,
});

const fsmCanvas = new Proxy(cv, {
  get(target, prop, receiver) {
    if (prop === 'renderAt' && suppressFsmCanvasRender) return () => {};
    const val = Reflect.get(target, prop, receiver);
    return typeof val === 'function' ? val.bind(target) : val;
  },
});

function markNotesToggledPersistent(pencilOn = true) {
  if (!pencilOn) return;
  notesToggledSession = true;
  if (ui.getOnboardingWhisper()?.kind === 'rung2') ui.setOnboardingWhisper(null);
  ui.setRung2Pulse(false);
  if (typeof gs.markNotesToggled === 'function') gs.markNotesToggled();
  else if (!gs.getState().notesToggledEver && typeof gs.setPrefs === 'function') gs.setPrefs({ notesToggledEver: true });
}

const fsm = createMotionFsm({
  rigContext, canvas: fsmCanvas, audio: au, uiMotion: uim, gameState: gs,
  initialPhase: DESK_PHASES.COVER_IDLE, inputStyle: initialPrefs.inputStyle, attachWindowHide: false,
  onAnnounce: (p, txt) => ui.announce(p, txt),
  onReducedMotionChange: (effRm, pref) => { uim.applyRootMotionAttrs({ motionPref: pref, reducedMotion: effRm }); ui.render(currentScreen); },
  onPhaseChange: (nextPhase) => {
    if (nextPhase === DESK_PHASES.SOLVED_SUMMARY) {
      currentScreen = 'solved'; cv.settleVictoryToRibbon(); ui.render('solved'); uim.scrubAt(rigContext.animClockMs);
    }
    syncTickTimer();
  },
  onAction: {
    onSelectChange: () => {
      if (ui.getOnboardingWhisper()?.kind === 'visit1') {
        const msg = describeVisit1CellWhisper(gs.getState(), fsm.getSnapshot().selectedCell);
        if (msg) ui.setOnboardingWhisper({ kind: 'visit1', kicker: 'FIRST MOVE', text: msg });
        else ui.setOnboardingWhisper(null);
      }
      refreshDesk();
    },
    onDigitLockChange: () => refreshDesk(),
    onPencilChange: (pencilOn) => {
      if (pencilOn) markNotesToggledPersistent(true);
      ui.render(currentScreen);
    },
    onDismissConfirmation: () => { gs.cancelPendingAction(); ui.render(currentScreen); },
    onDismissBoardFullConflict: () => {
      if (gs.getState().consultDock?.kind === 'BOARD_FULL_CONFLICT') gs.dismissConsultDock();
    },
  },
});

function buildCanvasState(state = gs.getState(), snap = fsm.getSnapshot()) {
  const dock = state.consultDock, hint = dock?.kind === 'HINT_A' ? dock.hint : null, s2 = hint?.stage2;
  return {
    ...state, conflictFirst: state.prefs.conflictFirst, selectedCell: snap.selectedCell,
    digitFirstLocked: snap.digitFirstLocked || 0,
    puzzleInstanceId: state.puzzleInstanceId || 'issue',
    activeHint: hint ? { stage: dock.stage ?? 1, targetCells: s2?.targetCells || [], proofCells: s2?.proofCells || [], houses: hint.stage1?.houses || [], overlayNotes: s2?.overlayNotes || [] } : null,
  };
}

function syncAudioContext(state = gs.getState(), snap = fsm.getSnapshot()) {
  if (snap.activeDrawer || snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN) return;
  let emptyCells = 0, conflicts = 0;
  for (let i = 0; i < 81; i++) { if (!(state.grid[i] | 0)) emptyCells++; if (state.conflicts[i]) conflicts++; }
  au.updateGameContext({
    phase: snap.deskPhase, mode: state.mode, progress: (81 - emptyCells) / 81,
    emptyCells, conflicts, relaxedMode: state.relaxedTouched, pureNewsprint: state.prefs.pureNewsprint,
    hintActive: snap.hintStage >= 1, idleMs: state.firstMoveArmed ? idleSinceInputMs : 0,
  });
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
  if (changed) {
    updateRigContext({ dpr: next.effectiveDpr });
    fsm.setShowPassivePencil?.(next.showPassivePencil);
    // W6-S6-07: Defer offscreen Canvas allocation while on Front Cover
    if (currentScreen !== 'cover') { cv.setLayout(next); canvasLayoutApplied = true; }
    else canvasLayoutApplied = false;
    ui.syncLayout(next);
    if (hasBootedArt) syncTabletopArt(false);
  }
  return currentMetrics;
}

function ensureCanvasLayout() {
  if (!currentMetrics) computeAndApplyLayout(true);
  if (!canvasLayoutApplied && currentMetrics) { cv.setLayout(currentMetrics); canvasLayoutApplied = true; }
}

let lastTabletopScreen = null, lastTabletopTheme = null, lastTabletopFc = null;
const syncTabletopArt = (isBoot = false, force = false) => {
  const vw = currentMetrics?.viewportWidth || lastViewportW;
  const theme = rigContext.theme, fc = rigContext.forcedColors, scr = currentScreen;
  if (!force && !isBoot && scr === lastTabletopScreen && theme === lastTabletopTheme && fc === lastTabletopFc) return;
  lastTabletopScreen = scr; lastTabletopTheme = theme; lastTabletopFc = fc;
  art.syncTabletop({ theme, viewportWidth: vw, forcedColors: fc, isBoot, screen: scr });
};

function serializeLayoutMetrics() {
  const m = computeAndApplyLayout(false);
  const { cellRect: _a, zoneCRect: _b, voronoiRect: _c, colX, rowY, ...rest } = m;
  return { ...rest, colX: Array.from(colX), rowY: Array.from(rowY) };
}

function syncCanvasBoard(dirtyCells) {
  ensureCanvasLayout();
  const state = gs.getState(), snap = fsm.getSnapshot();
  cv.setBoardState(buildCanvasState(state, snap), dirtyCells ? { dirtyCells } : undefined);
  syncAudioContext(state, snap);
}

function refreshDesk(dirtyCells) {
  if (currentScreen !== 'cover') syncCanvasBoard(dirtyCells);
  ui.render(currentScreen);
  if (hasBootedArt) syncTabletopArt(false);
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
  // W6-S2-04: Prefer a true Naked Single (POPCOUNT === 1) before falling back to Hidden Single
  for (let i = 0; i < 81; i++) {
    if ((state.givens[i] | 0) === 0 && (state.grid[i] | 0) === 0) {
      if (POPCOUNT[derivedValidMask(state.grid, i, state.mode)] === 1) return { cell: i, kind: 'naked' };
    }
  }
  const step = findNextStep(state.grid, state.mode, null, 1);
  if (step?.kind === 'placement' && step.placements?.length > 0) {
    const cell = step.placements[0].cell;
    if (cell >= 0 && (state.givens[cell] | 0) === 0 && (state.grid[cell] | 0) === 0) {
      const isNaked = POPCOUNT[derivedValidMask(state.grid, cell, state.mode)] === 1;
      return { cell, kind: isNaked ? 'naked' : 'hidden' };
    }
  }
  return { cell: -1, kind: null };
}

function visit1InputCue() {
  const bp = currentMetrics?.breakpoint;
  const isWideOrLand = currentMetrics?.hintDockMode === 'right_rail'
    || bp === 'desktop_wide' || bp === 'desktop_two_col' || bp === 'mobile_landscape';
  return isWideOrLand ? 'choose a digit in the key tray or press 1–9' : 'tap a digit below';
}

function describeVisit1CellWhisper(state, cell) {
  if (!Number.isInteger(cell) || cell < 0 || cell >= 81 || (state.grid[cell] | 0) !== 0) return null;
  if (POPCOUNT[derivedValidMask(state.grid, cell, state.mode)] === 1) {
    return `This highlighted square has only one legal number — ${visit1InputCue()}.`;
  }
  const step = findNextStep(state.grid, state.mode, null, 1);
  if (step?.kind === 'placement' && step.placements?.some((p) => p.cell === cell)) {
    return `Only this square in its house can hold a missing digit — check its peers and ${visit1InputCue()}.`;
  }
  return null;
}

const getTotalSolves = (st) => (st.ledgers?.classic?.totalSolves || 0) + (st.ledgers?.vein?.totalSolves || 0);
const getVeinSolves = (st) => st.ledgers?.vein?.veinSolves || st.ledgers?.vein?.totalSolves || 0;
const finishProofread = (res) => { if (res?.ok) fsm.triggerDiagnostic({ kind: 'proofread', clean: res.clean, cells: res.wrongCells }); refreshDesk(); return res; };

function handlePeerBlocked(res) {
  if (res?.reason !== 'peer_blocked') return;
  if (res.message) {
    ui.announce('polite', res.message);
    ui.showToast?.(res.message);
  }
  if (!gs.getState().prefs.pureNewsprint) {
    if (Array.isArray(res.blockingPeers) && res.blockingPeers.length) {
      cv.triggerBlockingPeerPulse?.(res.blockingPeers, rigContext.animClockMs, { durationMs: res.pulseMs || 220 });
    }
    au.playCue('sfx_given_refusal', { reason: 'peer_blocked' });
  }
}

function triggerVisit1WhisperIfEligible() {
  if (visit1WhisperShown || currentScreen !== 'desk') return false;
  const st = gs.getState();
  if (getTotalSolves(st) > 0 || st.firstMoveArmed || st.solved || st.isIntroSeed || st.mode !== 'classic' || st.tier !== 'easy') return false;
  if (st.consultDock?.kind !== 'IDLE') return false;
  visit1WhisperShown = true;
  let activeCell = fsm.getSnapshot().selectedCell;
  let msg = activeCell >= 0 ? describeVisit1CellWhisper(st, activeCell) : null;
  if (!msg) {
    const pick = pickVisit1SingleCell(st);
    if (pick.cell >= 0 && activeCell < 0) {
      fsm.setAutoFocus(pick.cell);
      activeCell = pick.cell;
      msg = describeVisit1CellWhisper(st, activeCell);
    }
  }
  if (!msg) msg = `Find a square where its row, column, and box leave only one legal digit — ${visit1InputCue()}.`;
  ui.setOnboardingWhisper({ kind: 'visit1', kicker: 'FIRST MOVE', text: msg });
  ui.announce('polite', msg);
  refreshDesk();
  return true;
}

function syncOnboardingForActiveIssue() {
  idleElapsedMs = 0;
  idleSinceInputMs = 0;
  visit1WhisperShown = false;
  ui.resetAnnouncer();
  ui.setOnboardingWhisper(null);
  ui.setRung2Pulse(false);
  const st = gs.getState();
  if (st.solved) return;
  const notesUsed = Boolean(st.notesToggledEver || notesToggledSession);
  if (st.isIntroSeed && !st.firstMoveArmed) {
    const msg = 'The 9 chamfered sage squares trace the Alpha Fault and form one extra 1–9 group.';
    ui.setOnboardingWhisper({ kind: 'rung4', kicker: 'ALPHA FAULT PRIMER', text: msg });
    ui.announce('polite', `Alpha Fault Primer: ${msg}`);
    fsm.triggerRung4Pulse();
  } else if (st.tier !== 'easy' && !notesUsed) {
    const tierName = st.tier === 'hard' ? 'Hard' : (st.tier === 'expert' ? 'Expert' : (st.tier === 'master' ? 'Master' : 'Medium'));
    const msg = `${tierName} editions reward pencil notes — tap Notes (N) to jot small candidates in any square.`;
    ui.setRung2Pulse(true);
    if (!rung2WhisperDismissedSession) {
      ui.setOnboardingWhisper({ kind: 'rung2', kicker: 'PENCIL NOTES', text: msg });
      ui.announce('polite', msg);
    }
  } else if (!st.firstMoveArmed && getTotalSolves(st) === 0 && st.mode === 'classic' && st.tier === 'easy') {
    const pick = pickVisit1SingleCell(st);
    if (pick.cell >= 0) fsm.setAutoFocus(pick.cell);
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
  for (const ev of events) {
    if (ev.type === 'digit_retire') {
      fsm.triggerDigitRetire(ev.digit);
      if (fsm.getSnapshot().digitFirstLocked === ev.digit) {
        fsm.setDigitFirstLock(0, 'digit_retired');
        ui.announce('polite', `All 9 ${ev.digit}s placed — digit lock released`);
      }
    }
  }
  if (state.conflictPairs?.length && state.prefs.conflictFirst) fsm.triggerDiagnostic({ kind: 'conflict', pairs: state.conflictPairs });
}

function beginVictoryCeremony(completion, { overrideClipping } = {}) {
  stopTickTimer();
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
  idleSinceInputMs = 0;
  let state = gs.getState();
  if (state.consultDock?.kind === 'BOARD_FULL_CONFLICT' && (res?.dismissedBoardFullConflict || res?.boardPointerId !== undefined)) {
    gs.dismissConsultDock();
    state = gs.getState();
  }
  if (res?.reason === 'peer_blocked') handlePeerBlocked(res);
  else if (res?.action === 'noop_occupied_cell' && res.message) ui.showToast?.(res.message);
  if (res?.action === 'toggle_note' && res?.stateResult?.ok) {
    markNotesToggledPersistent(true);
  }
  if (res?.stateResult) {
    emitBoardMutationEvents(res.stateResult);
    if (res.stateResult.completion) { syncCanvasBoard(); beginVictoryCeremony(res.stateResult.completion); return; }
    const moveCount = Number(state.moveCount) || 0;
    if (res.action === 'place_digit' && state.prefs.conflictFirst && Number.isInteger(res.cell) && state.conflicts[res.cell]) {
      const pair = state.conflictPairs?.find((p) => p.a === res.cell || p.b === res.cell);
      const hLabel = pair?.houseLabel || (Array.isArray(pair?.houses) && pair.houses.length ? HOUSES[pair.houses[0]]?.label : '');
      ui.announce('polite', `Duplicate ${res.digit}${hLabel ? ` in ${hLabel}` : ''}`);
      if (!rung1ConflictShown && getTotalSolves(state) === 0 && moveCount >= 1 && state.consultDock?.kind === 'IDLE') {
        rung1ConflictShown = true;
        ui.setOnboardingWhisper({ kind: 'rung1_conflict', kicker: 'CONFLICT-FIRST', text: 'Duplicate ringed in red — two matching digits share a house. Tap Erase or Undo to clear.' });
      }
    }
  }
  const activeWhisper = ui.getOnboardingWhisper();
  if (activeWhisper?.kind === 'rung1_conflict') {
    if (!state.conflictPairs?.length) ui.setOnboardingWhisper(null);
  } else if (activeWhisper?.kind === 'rung2') {
    if (state.notesToggledEver || notesToggledSession || fsm.getSnapshot().pencilMode) {
      ui.setOnboardingWhisper(null);
      ui.setRung2Pulse(false);
    }
  } else if (state.firstMoveArmed && activeWhisper) {
    ui.setOnboardingWhisper(null);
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
  const unmuteMsg = restore.sfxEnabled && restore.musicEnabled
    ? 'Sound effects and music unmuted'
    : (restore.musicEnabled ? 'Music unmuted' : 'Sound effects unmuted');
  ui.announce('polite', unmuteMsg);
  return { ok: true, muted: false, sfxEnabled: restore.sfxEnabled, musicEnabled: restore.musicEnabled };
}

function enterDesk(opts = {}) {
  ensureActivePuzzle(opts);
  gs.enterDesk();
  const st = gs.getState(); currentScreen = st.solved ? 'solved' : 'desk';
  fsm.syncBoardActors(st);
  if (st.selectedCell >= 0) fsm.setAutoFocus(st.selectedCell);
  computeAndApplyLayout(false);
  ensureCanvasLayout();
  const res = fsm.openDesk();
  if (opts.instant !== false) fsm.flushToSettled('openDesk');
  else { uim.startCoverFold(rigContext.animClockMs); pumpUiLoop(); }
  syncOnboardingForActiveIssue();
  refreshDesk();
  syncTickTimer();
  ui.focusActiveCell(fsm.getSnapshot().selectedCell);
  return res;
}

function openDrawerFlow(name, openerEl = null) {
  const drawerName = typeof name === 'string' ? name : (name?.drawer || 'pressroom');
  const fsmName = drawerName === 'editions' ? 'editions' : (drawerName === 'scrapbook' ? 'scrapbook' : 'pressroom');
  gs.setDrawerAutoPaused(true);
  const res = fsm.openDrawer(fsmName);
  stopTickTimer();
  if (fsmName === 'scrapbook') au.enterScrapbookReprise(); else au.enterPauseMuffle();
  ui.openDrawerUi(drawerName, openerEl);
  pumpUiLoop();
  return res;
}

function closeDrawerFlow() {
  const res = fsm.closeDrawer();
  gs.setDrawerAutoPaused(false);
  const snap = fsm.getSnapshot();
  if (currentScreen === 'settings' || currentScreen === 'scrapbook' || currentScreen === 'editions') {
    currentScreen = snap.deskPhase === DESK_PHASES.COVER_IDLE
      ? 'cover'
      : (gs.getState().solved ? 'solved' : (snap.deskPhase === DESK_PHASES.PAUSED_CURTAIN ? 'paused' : 'desk'));
  }
  // W6-S5-03 / W6-P-N02: Restore S5a muffle when returning to Pause Curtain, else resume active music
  if (!snap.explicitPaused && snap.deskPhase !== DESK_PHASES.PAUSED_CURTAIN) au.exitPauseOrDrawer();
  else au.enterPauseMuffle();
  ui.closeDrawerUi(); ui.render(currentScreen);
  syncTickTimer();
  return res;
}

function mountOpenedEdition() {
  fsm.runSystemBarrier('editionSwitch', { nextPhase: DESK_PHASES.DESK_READY_MOVE0 });
  gs.enterDesk();
  gs.resume?.();
  const st = gs.getState(); fsm.syncBoardActors(st);
  if (st.selectedCell >= 0) fsm.setAutoFocus(st.selectedCell);
  closeDrawerFlow(); currentScreen = st.solved ? 'solved' : 'desk';
  ensureCanvasLayout();
  au.exitPauseOrDrawer();
  syncOnboardingForActiveIssue();
  refreshDesk();
  syncTickTimer();
}

function openInteractiveEdition(res, { fromCover = false } = {}) {
  if (res?.needsConfirmation) { ui.render(currentScreen); return res; }
  if (fromCover) enterDesk({ instant: false });
  else mountOpenedEdition();
  return res;
}

function autoPauseOnHide(reason = 'visibilitychange') {
  stopTickTimer();
  const st = gs.getState();
  const immediateHide = reason === 'pagehide';
  if (!st.puzzleInstanceId || currentScreen === 'cover' || st.solved) {
    fsm.runSystemBarrier(reason);
    return;
  }
  const snap = fsm.getSnapshot();
  const needsPause = !snap.activeDrawer && (!st.paused || currentScreen !== 'paused' || snap.deskPhase !== DESK_PHASES.PAUSED_CURTAIN);
  if (needsPause) {
    gs.pause();
    const isActiveOrHint = snap.deskPhase === DESK_PHASES.DESK_ACTIVE
      || snap.deskPhase === DESK_PHASES.HINT_INSPECT_A
      || snap.deskPhase === DESK_PHASES.HINT_INSPECT_B;
    if (isActiveOrHint) {
      fsm.runSystemBarrier(reason);
    } else {
      if (snap.deskPhase !== DESK_PHASES.PAUSED_CURTAIN) fsm.pause({ instant: true });
      au.handleTabHide?.(immediateHide);
    }
    currentScreen = 'paused';
    uim.startPauseCurtain(rigContext.animClockMs, { instant: true });
    au.enterPauseMuffle();
    ui.render('paused');
    return;
  }
  if (st.timerRunning) {
    gs.flushWallClockTimer();
    gs.persistNow();
  }
  fsm.runSystemBarrier(reason);
}

const cellOf = (p) => (typeof p === 'number' ? p : p?.cell);
function extractFrameCells(r) {
  if (Array.isArray(r?.cells) && r.cells.length) return r.cells;
  const f = r?.frame;
  if (!f) return [];
  if (Number.isInteger(f.c)) return [f.c];
  if (f.k === 'w') return Array.from({ length: 81 }, (_, i) => i);
  const set = new Set();
  for (const arr of [f.g, f.n, f.s, f.e, f.ch]) {
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      const idx = Number.isInteger(item?.cell) ? item.cell : (Number.isInteger(item?.c) ? item.c : -1);
      if (idx >= 0) set.add(idx);
    }
  }
  return Array.from(set);
}
function runUndoRedo(re) {
  idleSinceInputMs = 0;
  const r = re ? gs.redo() : gs.undo();
  if (r?.ok) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    undoBurstDepth = (nowMs - lastUndoWallMs) <= 450 ? undoBurstDepth + 1 : 1;
    lastUndoWallMs = nowMs;
    const cells = extractFrameCells(r);
    fsm.commitUndoRedo({ cells, burstDepth: undoBurstDepth, isRedo: re });
    refreshDesk(cells.length > 0 && cells.length <= 12 ? cells : undefined);
  }
  return r;
}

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
  selectCell: (pl) => { ensureActivePuzzle(); idleSinceInputMs = 0; const r = fsm.selectCell(cellOf(pl), typeof pl === 'object' && pl ? pl : undefined); refreshDesk(); return r; },
  placeDigit: (pl) => { ensureActivePuzzle(); idleSinceInputMs = 0; const { cell, digit, viaShift } = pl || {}; const r = fsm.executeDigitOnCell(cell, digit, { viaShift }); handleBoardInteraction(r); return r; },
  toggleNote: (pl) => {
    ensureActivePuzzle(); idleSinceInputMs = 0; const { cell, digit } = pl || {}, r = gs.toggleNote(cell, digit);
    if (r?.reason === 'peer_blocked') handlePeerBlocked(r);
    if (r?.ok) {
      markNotesToggledPersistent(true);
      fsm.commitNoteToggle({ cell, digit, removing: !(r.next & (1 << (digit - 1))) });
      refreshDesk([cell]);
    }
    return r;
  },
  erase: (pl) => {
    ensureActivePuzzle(); idleSinceInputMs = 0; const c = cellOf(pl);
    const preSt = gs.getState();
    const prevDigit = (Number.isInteger(c) && c >= 0 && c < 81) ? (preSt.grid?.[c] | 0) : 0;
    const r = gs.eraseCell(c);
    // W6-P-N03 / CD-WF6-15 / W6-S5-02: Given refusal detent + 0-crumb note wipe + prevDigit progressive fade
    if (r?.refused === 'given' || r?.reason === 'given_cell') {
      fsm.triggerGivenRefusal(c); refreshDesk([c]); return r;
    }
    if (r?.ok && !r.noop) {
      if (r.cleared === 'notes') {
        if (fsm.commitNoteClear) fsm.commitNoteClear(c);
        else { cv.triggerErase?.([c], rigContext.animClockMs, { noteOnly: true }); au.playCue('sfx_pencil_note_remove', { cell: c }); }
      } else {
        fsm.commitErase([c], { prevDigit, prevDigits: prevDigit > 0 ? { [c]: prevDigit } : undefined });
      }
      refreshDesk([c]);
    }
    return r;
  },
  undo: () => runUndoRedo(false), redo: () => runUndoRedo(true),
  hint() {
    ensureActivePuzzle(); idleSinceInputMs = 0;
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
  applyHint(pl) {
    idleSinceInputMs = 0;
    const st = gs.getState();
    const isStage0Repair = st.consultDock?.hint?.kind === 'stage0' && st.consultDock?.hint?.stage0Kind === 'stale_notes';
    // W6-P-N01 / W6-S5-04: Enforce Stage-3 350ms wall-clock debounce on UI clicks (programmatic callers bypass)
    const enforceDebounce = !isStage0Repair && Boolean(pl?.fromUi || pl?.programmatic === false);
    if (enforceDebounce) {
      const guard = fsm.requestApplyHintStage3();
      if (!guard?.ok) return guard;
    }
    const r = gs.applyActiveHint();
    if (r?.ok) {
      if (!enforceDebounce) fsm.dismissHint();
      const postSt = gs.getState();
      const gridChanges = r.delta?.gridChanges || [];
      const noteChanges = r.delta?.noteChanges || [];
      if (r.completion) {
        const lastG = gridChanges[gridChanges.length - 1];
        fsm.triggerVictory({
          cell: lastG?.cell, digit: lastG?.next,
          newlyUnlockedClipping: r.completion.newlyUnlockedClipping,
          puzzleInstanceId: postSt.puzzleInstanceId || 'issue',
        });
        syncCanvasBoard(); beginVictoryCeremony(r.completion);
      } else {
        const dirty = new Set();
        if (gridChanges.length > 0) {
          for (const ch of gridChanges) {
            dirty.add(ch.cell);
            if ((ch.next | 0) > 0) {
              fsm.commitDigitStroke({
                cell: ch.cell, digit: ch.next, replacing: (ch.prev | 0) > 0,
                puzzleInstanceId: postSt.puzzleInstanceId || 'issue',
              });
            }
          }
        } else if (noteChanges.length > 0) {
          if (noteChanges.length > 3) {
            const cells = noteChanges.map((ch) => ch.cell);
            for (const c of cells) dirty.add(c);
            fsm.commitBulkMutation(cells, { kind: 'hint_notes', playBroadRub: true });
          } else {
            for (const ch of noteChanges) {
              dirty.add(ch.cell);
              const removedMask = (ch.prev & ~ch.next) & 0x1ff;
              const addedMask = (ch.next & ~ch.prev) & 0x1ff;
              const diffMask = removedMask || addedMask;
              const removing = removedMask !== 0;
              for (let d = 1; d <= 9; d++) {
                if (diffMask & (1 << (d - 1))) {
                  fsm.commitNoteToggle({ cell: ch.cell, digit: d, removing });
                  break;
                }
              }
            }
          }
        }
        if (r.targetNotesWereEmpty) ui.showToast?.('Deduction noted — target square had no pencil marks.');
        emitBoardMutationEvents(r);
        refreshDesk(dirty.size > 0 && dirty.size <= 12 ? Array.from(dirty) : undefined);
      }
    }
    return r;
  },
  proofread(pl) { ensureActivePuzzle(); idleSinceInputMs = 0; return finishProofread(gs.proofreadBoard({ confirmed: Boolean(pl?.confirmed) })); },
  clearMarkedErrors() {
    idleSinceInputMs = 0;
    const preSt = gs.getState(), prevDigits = {};
    for (let i = 0; i < 81; i++) if (preSt.proofreadErrors?.[i] && (preSt.grid?.[i] | 0) > 0) prevDigits[i] = preSt.grid[i] | 0;
    const r = gs.clearMarkedErrors();
    if (r?.ok) {
      if (r.clearedCells?.length) {
        const prevDigit = r.clearedCells.length === 1 ? (prevDigits[r.clearedCells[0]] || 0) : 0;
        fsm.commitErase(r.clearedCells, { kind: 'clear_errors', prevDigit, prevDigits });
      }
      refreshDesk(r.clearedCells);
    }
    return r;
  },
  rewindToLastClean(pl) {
    idleSinceInputMs = 0;
    const confirmed = pl && 'confirmed' in pl ? Boolean(pl.confirmed) : true;
    const r = gs.rewindToLastClean({ confirmed });
    if (r?.ok) { fsm.commitBulkMutation(Array.from({ length: 81 }, (_, i) => i), { kind: 'rewind_clean' }); refreshDesk(); }
    else if (r?.needsConfirmation) { ui.render(currentScreen); }
    return r;
  },
  jumpToFirstClash() {
    idleSinceInputMs = 0;
    const r = gs.jumpToFirstClash();
    if (r?.ok && Number.isInteger(r.cell)) {
      const dk = gs.getState().consultDock;
      if (currentMetrics?.hintDockMode === 'two_state') {
        if (dk?.kind === 'BOARD_FULL_CONFLICT') gs.dismissConsultDock();
        else if (dk?.kind === 'HINT_A' && (dk.stage === 0 || dk.hint?.kind === 'stage0')) fsm.collapseHintToLivePad();
      }
      fsm.selectCell(r.cell, { source: 'user', toggleDeselect: false });
      refreshDesk();
      ui.focusActiveCell(r.cell);
    }
    return r;
  },
  dismissConsult: () => {
    const pk = gs.getState().pendingConfirmation?.kind;
    if (pk === 'proofread_pure_newsprint' || pk === 'rewind_clean') gs.cancelPendingAction();
    const curW = ui.getOnboardingWhisper();
    if (curW?.kind === 'rung2') rung2WhisperDismissedSession = true;
    gs.dismissConsultDock(); fsm.dismissHint(); ui.setOnboardingWhisper(null);
    if (curW?.kind !== 'rung2') ui.setRung2Pulse(false);
    refreshDesk(); return { ok: true };
  },
  togglePencil: (v) => { idleSinceInputMs = 0; const r = fsm.togglePencilMode(v); if (r?.pencilMode) markNotesToggledPersistent(true); ui.render(currentScreen); return r; },
  lockDigit: (d) => { idleSinceInputMs = 0; const r = fsm.setDigitFirstLock(d); ui.render(currentScreen); return r; },
  pause(pl) {
    stopTickTimer();
    gs.pause(); const r = fsm.pause({ instant: Boolean(pl?.instant) }); currentScreen = 'paused';
    uim.startPauseCurtain(rigContext.animClockMs, { instant: Boolean(pl?.instant) }); au.enterPauseMuffle(); ui.render(currentScreen); pumpUiLoop(); return r;
  },
  resume() {
    idleSinceInputMs = 0;
    gs.resume(); const r = fsm.resume(); currentScreen = gs.getState().solved ? 'solved' : 'desk';
    au.exitPauseOrDrawer(); refreshDesk(); syncTickTimer(); return r;
  },
  openDrawer: (pl) => openDrawerFlow(pl), closeDrawer: () => closeDrawerFlow(),
  restart() {
    const r = gs.restartIssue(CONFIRMED);
    gs.enterDesk(); gs.resume?.();
    fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.DESK_READY_MOVE0 });
    fsm.syncBoardActors(gs.getState()); currentScreen = 'desk'; ensureCanvasLayout(); au.exitPauseOrDrawer(); refreshDesk(); syncTickTimer(); return r;
  },
  skipVictory(pl) {
    const r = fsm.skipVictory({ programmatic: Boolean(pl?.programmatic) });
    if (r?.ok) { stopTickTimer(); cv.settleVictoryToRibbon(); currentScreen = 'solved'; ui.render('solved'); uim.scrubAt(rigContext.animClockMs); }
    return r;
  },
  solveAll: (pl) => ACTS.triggerVictory(pl),
  triggerVictory(pl) {
    ensureActivePuzzle(); currentScreen = 'desk'; computeAndApplyLayout(false); ensureCanvasLayout();
    const completion = gs.solveActiveDirectlyForTest(); syncCanvasBoard();
    const clip = pl && 'newlyUnlockedClipping' in pl ? pl.newlyUnlockedClipping : (completion?.newlyUnlockedClipping ?? null);
    const r = fsm.triggerVictory({ newlyUnlockedClipping: clip, puzzleInstanceId: gs.getState().puzzleInstanceId || 'issue' });
    beginVictoryCeremony(completion, { overrideClipping: clip }); return r;
  },
  clearAllData() {
    const r = gs.clearAllData();
    if (r?.ok) {
      stopTickTimer();
      rung1ConflictShown = false; notesToggledSession = false; rung2WhisperDismissedSession = false; visit1WhisperShown = false; idleElapsedMs = 0; idleSinceInputMs = 0; undoBurstDepth = 0; muteRestoreState = null;
      fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.COVER_IDLE }); closeDrawerFlow(); currentScreen = 'cover'; applyTheme(gs.getState().prefs.theme, false);
    }
    return r;
  },
  advanceIdleMs(pl) {
    const delta = Math.max(0, Number(pl) || 0);
    const st = gs.getState();
    let fired = false;
    if (!st.firstMoveArmed) {
      idleElapsedMs += delta;
      fired = idleElapsedMs >= 22000 ? triggerVisit1WhisperIfEligible() : false;
    } else {
      idleSinceInputMs += delta;
      syncAudioContext(st, fsm.getSnapshot());
    }
    return { ok: true, idleElapsedMs, idleSinceInputMs, whisperFired: fired, whisper: ui.getOnboardingWhisper() };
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
    onPatchPrefs: applyPrefsPatch,
    enterPauseMuffle: () => au.enterPauseMuffle(),
    previewAudioVolume(kind, val) {
      if (kind === 'sfx') au.setSfxVolume(val);
      else if (kind === 'music') au.setMusicVolume(val);
    },
    playUiKeycap(source = 'ui') {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - lastUiKeycapMs < 45) return;
      lastUiKeycapMs = nowMs;
      au.playCue('sfx_ui_keycap', { source });
    },
    skipVictory: () => ACTS.skipVictory({ programmatic: false }), onBoardInteraction: handleBoardInteraction,
    toggleTheme: (opts) => applyTheme(gs.getState().prefs.theme === 'night_lamp' ? 'daylight' : 'night_lamp', true, opts),
    togglePref: (key) => applyPrefsPatch({ [key]: !gs.getState().prefs[key] }),
    toggleMute: () => toggleMuteAll(),
    startPrimaryFromCover() {
      const st = gs.getState();
      const action = resolveCoverPrimaryAction(st);
      if (action.kind === 'continue_slot') {
        if (action.slotIndex !== st.activeSlotIndex) gs.switchToSlot(action.slotIndex);
        enterDesk({ instant: false });
        return;
      }
      const res = action.kind === 'intro'
        ? gs.openIntroAlpha()
        : (action.kind === 'free'
          ? gs.openFreeIssue({ mode: action.mode, tier: action.tier })
          : gs.openDaily({ mode: action.mode, tier: action.tier }));
      openInteractiveEdition(res, { fromCover: true });
    },
    startFeaturedFromCover: () => {
      const st = gs.getState();
      openInteractiveEdition(gs.openDaily({ mode: 'classic', tier: getFeaturedTierForDate(st.todayDateKey) }), { fromCover: true });
    },
    startVeinFromCover: () => {
      const st = gs.getState();
      let res;
      if (getVeinSolves(st) === 0) {
        res = gs.openIntroAlpha();
      } else {
        const pick = resolveNextUnsolvedDailyTier(st, 'vein');
        res = pick.allSolvedToday
          ? gs.openFreeIssue({ mode: 'vein', tier: pick.tier })
          : gs.openDaily({ mode: 'vein', tier: pick.tier });
      }
      openInteractiveEdition(res, { fromCover: true });
    },
    startNextFromKeepsake: () => {
      const act = resolveKeepsakeNextAction(gs.getState());
      const res = act.kind === 'intro'
        ? gs.openIntroAlpha()
        : (act.kind === 'free'
          ? gs.openFreeIssue({ mode: act.mode, tier: act.tier })
          : gs.openDaily({ mode: act.mode, tier: act.tier }));
      openInteractiveEdition(res, { fromCover: false });
    },
    openDailyEdition: (mode, tier) => tryMount(gs.openDaily({ mode, tier })),
    openFreeEdition: (mode, tier) => tryMount(gs.openFreeIssue({ mode, tier })),
    openIntroAlpha: () => tryMount(gs.openIntroAlpha()),
    switchSlot: (idx) => { if (gs.switchToSlot(idx)?.ok) mountOpenedEdition(); },
    confirmPendingEdition: () => {
      const fromCover = currentScreen === 'cover';
      if (gs.confirmPendingAction()?.ok) {
        if (fromCover) enterDesk({ instant: false });
        else mountOpenedEdition();
      }
    },
    cancelPendingEdition: () => { gs.cancelPendingAction(); ui.render(currentScreen); },
    confirmProofread: () => finishProofread(gs.confirmPendingAction()),
    cancelProofread: () => { gs.cancelPendingAction(); refreshDesk(); },
    confirmRewind: () => {
      const r = gs.confirmPendingAction();
      if (r?.ok) fsm.commitBulkMutation(Array.from({ length: 81 }, (_, i) => i), { kind: 'rewind_clean' });
      refreshDesk();
      return r;
    },
    cancelRewind: () => { gs.cancelPendingAction(); refreshDesk(); },
    dispatchControl(id) {
      idleSinceInputMs = 0;
      if (id === 'undo') runUndoRedo(false);
      else if (id === 'redo') runUndoRedo(true);
      else if (id === 'pencil') { const r = fsm.togglePencilMode(); if (r?.pencilMode) markNotesToggledPersistent(true); ui.render(currentScreen); }
      else if (id === 'erase') { const c = fsm.getSnapshot().selectedCell; if (c >= 0) ACTS.erase(c); }
      else if (id === 'hint') ACTS.hint();
      else if (id === 'proofread') ACTS.proofread();
    },
    advanceHint: () => { if (gs.advanceHintToExplain()?.ok) { fsm.openHintInspect({ stage: 2, compactSheet: true }); refreshDesk(); } },
    collapseHintToPad: () => {
      const dk = gs.getState().consultDock;
      const stage = dk?.stage || 1;
      const prevSel = fsm.getSnapshot().selectedCell;
      const s2 = stage >= 2 ? dk?.hint?.stage2 : null;
      const targetCell = stage >= 2 ? (s2?.targetCells?.[0] ?? s2?.proofCells?.[0] ?? prevSel) : prevSel;
      fsm.collapseHintToLivePad();
      if (stage >= 2 && Number.isInteger(targetCell) && targetCell >= 0) fsm.selectCell(targetCell, { source: 'user', toggleDeselect: false });
      refreshDesk();
      ui.focusActiveCell(targetCell >= 0 ? targetCell : undefined);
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
    stopTickTimer();
    currentScreen = 'cover';
    gs.leaveDesk();
    gs.setDrawerAutoPaused(false);
    fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.COVER_IDLE });
    ui.closeDrawerUi(); ui.render('cover'); au.updateGameContext({ phase: DESK_PHASES.COVER_IDLE });
    return getStateSnapshot();
  }
  ensureActivePuzzle(); computeAndApplyLayout(false); ensureCanvasLayout();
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
  refreshDesk(); syncTickTimer(); return getStateSnapshot();
}

function stopTickTimer() {
  if (tickTimerId !== null && typeof win?.clearInterval === 'function') {
    win.clearInterval(tickTimerId);
    tickTimerId = null;
  }
}

function shouldRunTickTimer() {
  if (typeof win?.setInterval !== 'function' || currentScreen !== 'desk') return false;
  if (doc?.hidden || doc?.visibilityState === 'hidden') return false;
  const snap = fsm.getSnapshot(), st = gs.getState();
  return snap.deskPhase !== DESK_PHASES.PAUSED_CURTAIN && !snap.activeDrawer && !st.solved;
}

function syncTickTimer() {
  if (!shouldRunTickTimer()) { stopTickTimer(); return; }
  if (tickTimerId !== null) return;
  tickTimerId = win.setInterval(() => {
    if (!shouldRunTickTimer()) { stopTickTimer(); return; }
    const snap = fsm.getSnapshot(), st = gs.getState();
    if (!st.firstMoveArmed) {
      idleElapsedMs += 1000;
      if (idleElapsedMs >= 22000) triggerVisit1WhisperIfEligible();
      return;
    }
    idleSinceInputMs += 1000;
    syncAudioContext(st, snap);
    if (st.relaxedTouched) return;
    const txt = formatTimerClock(st.elapsedMs);
    const h = doc?.getElementById('hdr-timer'), l = doc?.getElementById('land-timer');
    if (h) h.textContent = txt; if (l) l.textContent = txt;
  }, 1000);
  tickTimerId?.unref?.();
}

au.attachLifecycleListeners({ attachWindowHide: false });
fsm.attachMediaListeners({ attachWindowHide: false });
gs.saveManager.attachLifecycle(win, doc, {
  onFlushAndPause: (reason) => autoPauseOnHide(reason || 'visibilitychange'),
  onStorageEvent: (ev) => { if (gs.handleStorageEvent(ev)) { fsm.syncBoardActors(gs.getState()); refreshDesk(); } },
});
win?.addEventListener?.('focus', () => { au.handleTabReturn?.(); syncTickTimer(); });
doc?.addEventListener?.('visibilitychange', () => {
  if (!doc.hidden && doc.visibilityState !== 'hidden') {
    au.handleTabReturn?.();
    syncTickTimer();
  }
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

applyTheme(initialPrefs.theme, false);
computeAndApplyLayout(true);
hasBootedArt = true;
art.loadCoverEngraving(doc?.getElementById('cover-engraving-slot'));
syncTabletopArt(true, true);
art.loadMastheadFont(doc, {
  onFontReady: () => {
    if (currentScreen !== 'cover' && canvasLayoutApplied) cv.notifyFontLoaded?.();
  },
});
const bootSt = gs.getState();
const bootDraft = findUnfinishedDraftSlot(bootSt);
if (initialPrefs.openDirectToDesk && !bootSt.saveStatus?.bannerMessage && (getTotalSolves(bootSt) > 0 || Boolean(bootDraft))) {
  if (bootDraft && bootDraft.index !== bootSt.activeSlotIndex) gs.switchToSlot(bootDraft.index);
  else if (!bootSt.puzzleInstanceId) openPuzzleSpec({ mode: 'classic', tier: getFeaturedTierForDate(bootSt.todayDateKey) });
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
      openPuzzleSpec(opts); gs.enterDesk(); gs.resume?.(); currentScreen = 'desk';
      computeAndApplyLayout(false); ensureCanvasLayout(); syncOnboardingForActiveIssue(); refreshDesk(); syncTickTimer(); return getStateSnapshot();
    },
    act: (type, pl) => (ACTS[type] ? ACTS[type](pl) : { ok: false, reason: 'unknown_action' }),
    audioList: au.audioList, audioRender: au.audioRender, audioTrace: au.audioTrace,
    layoutMetrics: serializeLayoutMetrics, perfStats: cv.perfStats, victoryFlipState: () => uim.getVictoryFlipState(),
  };
}
