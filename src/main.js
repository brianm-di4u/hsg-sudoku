// Layer 7: Entry wiring State (L2), LayoutMetrics (L3), WebAudio (L4), Canvas & MotionFSM (L5).
import { PALETTES } from './core/config.js';
import { rigContext as rc, updateRigContext as upRc } from './core/rig-context.js';
import { createGameState } from './core/state.js';
import { computeBoardLayoutMetrics as calcLm } from './render/layout-metrics.js';
import { createBroadsheetCanvas } from './render/broadsheet-canvas.js';
import { DESK_PHASES as DP, createMotionFsm } from './render/motion-fsm.js';
import { createWebAudioEngine } from './audio/webaudio-engine.js';

const D = typeof document !== 'undefined' ? document : null, W = typeof window !== 'undefined' ? window : null;
const [COV, DSK, PSD, SLV, SCRB] = 'cover desk paused solved scrapbook'.split(' '), CF = { confirmed: true };
const gs = createGameState(), G = gs.getState, p0 = G().prefs, au = createWebAudioEngine({ rigContext: rc, ...p0 });
const rAF = W?.requestAnimationFrame?.bind(W), cAF = W?.cancelAnimationFrame?.bind(W);
let sV = 1, scr = COV, curM = null, scb = 0, rId = null, pCb = null, pTs = -1;

const app = D?.getElementById('app') || D?.body, mast = D?.querySelector('.masthead');
let stg = null, cEl = null;
if (D && app) {
  stg = D.createElement('section'); stg.id = 'desk-stage'; stg.hidden = true;
  stg.style.cssText = 'display:none;justify-content:center;align-items:flex-start;overflow:hidden;width:100%';
  cEl = D.createElement('canvas'); cEl.id = 'broadsheet-canvas'; cEl.style.display = 'block';
  stg.appendChild(cEl); app.appendChild(stg);
}

const stopR = (id) => { pTs = -1; if (rId !== null && cAF) { cAF(rId); rId = null; } else if (id && id !== 1 && cAF) cAF(id); };
const cv = createBroadsheetCanvas({
  rigContext: rc, canvas: cEl || undefined, nowFn: () => rc.animClockMs,
  requestAnimationFrame: rAF ? (cb) => {
    pCb = cb; if (scb) return 1;
    return (rId = rAF((ts) => {
      rId = null; if (scb) return;
      const dt = pTs >= 0 ? Math.max(0, ts - pTs) : 16.67, fn = pCb;
      pTs = ts; pCb = null; fsm.stepLive(dt); fn?.();
      if (!cv.perfStats().rAFActive) pTs = -1;
    }));
  } : null,
  cancelAnimationFrame: cAF ? (id) => { pCb = null; stopR(id); } : null,
});

const fsm = createMotionFsm({ rigContext: rc, canvas: cv, audio: au, gameState: gs, initialPhase: DP.COVER_IDLE, inputStyle: p0.inputStyle });
const F = fsm.getSnapshot, cOf = (p) => (typeof p === 'number' ? p : p?.cell);
const bar = fsm.runSystemBarrier, fl = fsm.flushToSettled, muf = au.enterPauseMuffle, drEx = au.exitPauseOrDrawer;

const mkCv = (s = G(), f = F()) => {
  const dk = s.consultDock, h = dk?.kind === 'HINT_A' ? dk.hint : null, s2 = h?.stage2;
  return { ...s, conflictFirst: s.prefs.conflictFirst, selectedCell: f.selectedCell, puzzleInstanceId: s.puzzleInstanceId || 'issue', activeHint: h ? { stage: dk.stage ?? 1, targetCells: s2?.targetCells || [], proofCells: s2?.proofCells || [], houses: h.stage1?.houses || [], overlayNotes: s2?.overlayNotes || [] } : null };
};

const sAu = (s = G(), f = F()) => {
  if (f.activeDrawer || f.deskPhase === DP.PAUSED_CURTAIN) return;
  let em = 0, cf = 0;
  for (let i = 0; i < 81; i++) { if (!(s.grid[i] | 0)) em++; if (s.conflicts[i]) cf++; }
  au.updateGameContext({ phase: f.deskPhase, progress: (81 - em) / 81, emptyCells: em, conflicts: cf, relaxedMode: s.relaxedTouched, pureNewsprint: s.prefs.pureNewsprint, hintActive: f.hintStage >= 1 });
};

const sVis = () => {
  if (!stg) return;
  const on = scr !== COV; stg.hidden = !on; stg.style.display = on ? 'flex' : 'none';
  if (mast) mast.hidden = on;
  if (app?.id === 'app') { app.style.padding = on ? '4px 0' : ''; app.style.maxWidth = on ? '100%' : ''; }
};

const sLm = () => {
  curM = calcLm({ width: Math.max(240, W?.innerWidth || 1280), height: Math.max(240, W?.innerHeight || 800), dpr: W?.devicePixelRatio || 1 });
  upRc({ dpr: curM.effectiveDpr }); cv.setLayout(curM); return curM;
};

const aTh = (nx, persist = true) => {
  const th = nx === 'night_lamp' ? 'night_lamp' : 'daylight', pal = PALETTES[th];
  if (persist) gs.setPrefs({ theme: th });
  upRc({ theme: th }); au.applyTheme(th);
  if (D) {
    D.documentElement.dataset.theme = th;
    if (D.body) { D.body.style.background = pal.surfaces.sheet_bg; D.body.style.color = pal.foregrounds.given_digit; }
    D.querySelector('meta[name="theme-color"]')?.setAttribute('content', pal.themeColor);
  }
  if (persist) bar('applyTheme', { theme: th });
  if (curM && scr !== COV) cv.setBoardState(mkCv());
  return th;
};

const oP = (o = {}) => {
  const m = o.mode || 'classic';
  o.intro ? gs.openIntroAlpha(CF) : o.free ? gs.openFreeIssue({ ...CF, mode: m, tier: o.tier || 'easy', issueId: o.issueId ?? null }) : gs.openDaily({ ...CF, mode: m, tier: o.tier || null, dateKey: o.dateKey || null });
  fsm.syncBoardActors(G());
};
const ens = (o) => { if (!G().puzzleInstanceId) oP(o); };
const sBd = (d) => { if (!curM) sLm(); const s = G(), f = F(); cv.setBoardState(mkCv(s, f), d ? { dirtyCells: d } : undefined); sAu(s, f); };
const show = (s = DSK, o) => { ens(o); scr = s; sVis(); sLm(); };
const lM = () => { const { cellRect: _a, zoneCRect: _b, voronoiRect: _c, colX, rowY, ...r } = curM || sLm(); return { ...r, colX: [...colX], rowY: [...rowY] }; };

const fEv = (r) => {
  const evs = r?.events || [], sw = evs.filter((e) => e.type === 'house_sweep' || e.type === 'vein_sweep'), s = G();
  if (sw.length) fsm.triggerHouseSweeps(sw, { conflictFirst: s.prefs.conflictFirst });
  for (const e of evs) if (e.type === 'digit_retire') fsm.triggerDigitRetire(e.digit);
  if (s.conflictPairs?.length && s.prefs.conflictFirst) fsm.triggerDiagnostic({ kind: 'conflict', pairs: s.conflictPairs });
};

const PK = 'motionPref inputStyle pureNewsprint musicEnabled musicVolume sfxEnabled sfxVolume'.split(' ');
const aPr = (pt) => {
  if (!pt || typeof pt !== 'object' || !Object.keys(p0).some((k) => k in pt)) return G().prefs;
  const old = G().prefs.theme, p = gs.setPrefs(pt).prefs || G().prefs;
  if ('theme' in pt && pt.theme !== old) { aTh(p.theme, false); bar('applyTheme', { theme: p.theme }); }
  PK.forEach((k, i) => { if (k in pt) (i < 2 ? fsm : au)[`set${k[0].toUpperCase()}${k.slice(1)}`](p[k]); });
  if (curM && scr !== COV) cv.setBoardState(mkCv());
  return p;
};

const snap = () => {
  const s = G(), f = F();
  return { ready: true, seed: sV, schemaVersion: 1, ...s, ...f, screen: scr, drawerOpen: f.activeDrawer, paused: f.deskPhase === DP.PAUSED_CURTAIN || s.paused, animClockMs: rc.animClockMs, audioState: au.getState(), layoutMetrics: lM(), perfStats: cv.perfStats() };
};

const ur = (re) => { const r = gs[re ? 'redo' : 'undo'](); if (r?.ok) { sBd(); fsm.commitUndoRedo({ isRedo: re }); } return r; };
const go = (fn, d) => { ens(); const r = fn(); sBd(d); return r; };
const ACTS = {
  animAt: (pl) => {
    if (pl === null) { scb = 0; return { scrubMode: false, clockMs: rc.animClockMs }; }
    scb = 1; stopR();
    const r = fsm.animAt(Number(pl) || 0);
    if (pCb && fsm.isIdle() && cv.isIdle()) { const fn = pCb; pCb = null; fn(); }
    return r;
  },
  openDesk: (pl) => { show(DSK, pl); const r = fsm.openDesk(); if (!pl || pl.instant !== false) fl('od'); sBd(); return r; },
  setTheme: (pl) => (pl ? aTh(pl) : rc.theme),
  setPrefs: aPr,
  setDate: (pl) => (gs.setDateKey(pl), snap()),
  selectCell: (pl) => go(() => fsm.selectCell(cOf(pl), typeof pl === 'object' && pl ? pl : undefined)),
  placeDigit: (pl) => { const { cell, digit, viaShift } = pl || {}, r = go(() => fsm.executeDigitOnCell(cell, digit, { viaShift }), [cell]); fEv(r.stateResult); return r; },
  toggleNote: (pl) => { ens(); const { cell, digit } = pl || {}, r = gs.toggleNote(cell, digit); if (r?.ok) { sBd([cell]); fsm.commitNoteToggle({ cell, digit, removing: !(r.next & (1 << (digit - 1))) }); } return r; },
  erase: (pl) => { ens(); const c = cOf(pl), r = gs.eraseCell(c); if (r?.ok && !r.noop) { sBd([c]); fsm.commitErase([c]); } return r; },
  undo: () => ur(false), redo: () => ur(true),
  hint: () => go(() => { const dk = G().consultDock, r = dk?.kind === 'HINT_A' && dk.stage === 1 ? gs.advanceHintToExplain() : gs.requestHint(); if (r?.ok) fsm.openHintInspect({ stage: r.stage || 1, compactSheet: true }); return r; }),
  applyHint: () => {
    const r = gs.applyActiveHint();
    if (r?.ok) {
      if (!fsm.requestApplyHintStage3().ok) fsm.dismissHint();
      if (r.completion) { fsm.triggerVictory({ newlyUnlockedClipping: r.completion.newlyUnlockedClipping, puzzleInstanceId: G().puzzleInstanceId || 'issue' }); scr = SLV; }
      sBd(); fEv(r);
    }
    return r;
  },
  proofread: () => go(() => { const r = gs.proofreadBoard(CF); if (r?.ok) fsm.triggerDiagnostic({ kind: 'proofread', clean: r.clean, cells: r.wrongCells }); return r; }),
  togglePencil: fsm.togglePencilMode, lockDigit: fsm.setDigitFirstLock,
  pause: (pl) => { gs.pause(); const r = fsm.pause({ instant: Boolean(pl?.instant) }); scr = PSD; muf(); return r; },
  resume: () => { gs.resume(); const r = fsm.resume(); scr = G().solved ? SLV : DSK; drEx(); sBd(); return r; },
  openDrawer: (pl) => { const nm = typeof pl === 'string' ? pl : (pl?.drawer || 'pressroom'), r = fsm.openDrawer(nm); nm === SCRB ? au.enterScrapbookReprise() : muf(); return r; },
  closeDrawer: () => { const r = fsm.closeDrawer(); drEx(); return r; },
  restart: () => { const r = gs.restartIssue(CF); bar('newGame', { nextPhase: DP.DESK_READY_MOVE0 }); fsm.syncBoardActors(G()); sBd(); return r; },
  solveAll: (pl) => ACTS.triggerVictory(pl),
  triggerVictory: (pl) => {
    show(DSK); const c = gs.solveActiveDirectlyForTest(); sBd();
    const r = fsm.triggerVictory({ newlyUnlockedClipping: pl && 'newlyUnlockedClipping' in pl ? pl.newlyUnlockedClipping : (c?.newlyUnlockedClipping ?? null), puzzleInstanceId: G().puzzleInstanceId || 'issue' });
    scr = SLV; sAu(); return r;
  },
  playCue: (pl) => au.playCue(pl?.id || pl, typeof pl === 'object' ? pl : {}),
};

const scn = (nm = COV) => {
  const nx = nm || COV; scb = 0; scr = nx;
  if (nx === COV) { bar('newGame', { nextPhase: DP.COVER_IDLE }); sVis(); au.updateGameContext({ phase: DP.COVER_IDLE }); return snap(); }
  show(nx);
  const ph = F().deskPhase;
  if (nx === DSK || nx === PSD) { if (ph === DP.COVER_IDLE) { fsm.openDesk(); fl('sc'); } nx === PSD ? ACTS.pause({ instant: 1 }) : (ph === DP.PAUSED_CURTAIN && ACTS.resume()); }
  else if (nx === 'settings' || nx === SCRB) ACTS.openDrawer(nx === SCRB ? SCRB : 'pressroom');
  else if (nx === SLV) { ACTS.triggerVictory(); fsm.animAt(rc.animClockMs + 1600); fl('sc'); }
  sBd(); return snap();
};

au.attachLifecycleListeners(); fsm.attachMediaListeners(); aTh(p0.theme, false); sVis(); sLm();
W?.addEventListener?.('resize', () => { bar('resize'); sLm(); if (scr !== COV) cv.setBoardState(mkCv()); });

if (W) W.__game = {
  seed: (n) => (sV = Number(n) || 1), getState: snap, isIdle: () => Boolean(fsm.isIdle() && cv.isIdle()), scene: scn,
  setState: (sp) => {
    if (!sp || typeof sp !== 'object') return snap();
    if ('screen' in sp) bar('setState', sp.screen === DSK ? { nextPhase: DP.DESK_READY_MOVE0 } : undefined);
    else fl('setState');
    if (sp.dateKey) gs.setDateKey(sp.dateKey);
    aPr(sp); if ('screen' in sp) scn(sp.screen);
    if ('selectedCell' in sp) fsm.selectCell(sp.selectedCell, { source: sp.selectionSource || 'user', toggleDeselect: false });
    if (scr !== COV) sBd(); return snap();
  },
  newGame: (o = {}) => { scb = 0; bar('newGame', { nextPhase: DP.DESK_READY_MOVE0 }); oP(o); scr = DSK; sVis(); sLm(); sBd(); return snap(); },
  act: (t, pl) => (ACTS[t] ? ACTS[t](pl) : { ok: false, reason: 'unknown_action' }),
  audioList: au.audioList, audioRender: au.audioRender, audioTrace: au.audioTrace, layoutMetrics: lM, perfStats: cv.perfStats,
};
