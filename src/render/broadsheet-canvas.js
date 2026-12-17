// Layer 5: Render-on-Demand 2-Buffer Broadsheet Canvas Engine (0 Hz idle rAF, 0 shadowBlur, <= 35 peak draws).
import { BUDGETS, DPR_LOD_RULES, MATERIAL_CONFIG, computeRadialGeometry, getPalette } from '../core/config.js';
import { isHouseVisiblyComplete } from '../core/state.js';
import { createRng } from '../core/prng.js';
import { rigContext } from '../core/rig-context.js';
import {
  BOARD_SIZE, CELL_BOX, CELL_COL, CELL_COUNT, CELL_ROW, HOUSES,
  IS_VEIN_CELL, M_ALPHA_CELLS_SORTED, M_ALPHA_CENTER_CELL, PEERS_CLASSIC, PEERS_VEIN, isVeinMode,
} from '../core/houses.js';
import {
  NOTE_DURATIONS_MS, NOTE_MICRO_SKELETONS, NOTE_VARIANT_COUNT, buildStrokeRibbonPolygon, computeNoteSlotRect,
  evalStrokePose, getEffectiveDurationMs, getPlayerGlyphRig, selectGlyphHandStyle,
} from './glyph-rigs.js';
import {
  GIVEN_SERIF_STACK, NIB_GRIP_ANGLE_RAD, createOffscreenCaches, estimateCanvasBytes, evictCanvas,
  getBoxGrainTransform, getSmudgeStyle, getSurfaceGrainAlpha, resolveMicroNoteStrokeWidth,
} from './offscreen-cache.js';

const M = Math, PI2 = M.PI * 2, F = Object.freeze;

export const STROKE_POOL_SIZE = 8;
export const NOTE_POOL_SIZE = 12;
export const CRUMB_POOL_SIZE = 24;
export const CRUMB_SOFT_CAP = 18;
export const SWEEP_POOL_SIZE = 4;
export const VEIN_ARC_POOL_SIZE = 2;
export const STAMP_MAX_CSS_W = 312;
export const STAMP_MAX_CSS_H = 112;
export const STAMP_CANVAS_MAX_PX_W = 384;
export const STAMP_CANVAS_MAX_PX_H = 180;
export const STANDARD_REFUSAL_MS = 70;
export const ERASER_DURATION_MS = 165;
export const HOUSE_SWEEP_DURATION_MS = 300;
export const VEIN_RIPPLE_DURATION_MS = 460;
export const RUNG4_PULSE_DURATION_MS = 460;
export const CLEAN_PROOFREAD_DURATION_MS = 240;
export const VEIN_ARC_DURATION_MS = 350;
export const CRUMB_TTL_MS = 260;
export const PEER_PULSE_DURATION_MS = 220;

const VEIN9_RINGS = F([F([40]), F([33, 47, 14, 66]), F([25, 55, 10, 70])]);
const VEIN9_RING_WINDOWS = F([F([0, 0.56]), F([0.18, 0.78]), F([0.36, 1])]);
const VEIN_BUCKET_ALPHAS = F([0.35, 0.7, 1]);
const SWEEP_DURS = { vein9: VEIN_RIPPLE_DURATION_MS, rung4: RUNG4_PULSE_DURATION_MS, clean_proofread: CLEAN_PROOFREAD_DURATION_MS };
const CELL_DIGIT_BIT = new Uint16Array(10);
for (let d = 1; d <= 9; d++) CELL_DIGIT_BIT[d] = 1 << (d - 1);

const evalEraserDigitFadeAlpha = (p) => (p < 0 || p >= 2 / 3 ? 0 : (p < 1 / 3 ? 1 - 1.5 * p : 0.5 - 1.2 * (p - 1 / 3)));
const validCell = (i) => i >= 0 && i < CELL_COUNT;
const isBoardSolved = (st) => !!(st && (st.solved || st.deskPhase === 'SOLVED_SUMMARY' || st.phase === 'SOLVED_SUMMARY'));
const createZeroGcPool = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

function defaultCreateCanvas(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  throw new Error('broadsheet-canvas requires document.createElement or opts.createCanvas');
}

export function computeFocusEdgeOutsets(row, col, radial, lw = { outer: 2, box: 2, hairline: 1 }) {
  const bx = radial.focusBoxOut, hr = radial.focusHairOut;
  const side = (idx, edge, b1, b2) => (idx === edge ? M.min(bx, lw.outer) : (idx === b1 || idx === b2 ? M.min(bx, lw.box) : hr));
  return { left: side(col, 0, 3, 6), right: side(col, 8, 2, 5), top: side(row, 0, 3, 6), bottom: side(row, 8, 2, 5), haloEnd: radial.haloEnd };
}

export function computeMAlphaRimStyle(cellCss, effectiveDpr = 2, highContrast = false) {
  const g = computeRadialGeometry(cellCss), rimBand = g.mOut - g.haloEnd;
  const base = { outerInset: g.haloEnd, bevel: g.bevel, intactWalls: true };
  if (highContrast) return { ...base, mode: 'hc_solid', innerBound: g.mOut + g.hcMAlphaBoost, bandWidth: rimBand + g.hcMAlphaBoost, hcBoostPx: g.hcMAlphaBoost };
  if (cellCss < 42 || effectiveDpr < 1.5) {
    return { ...base, mode: 'single', innerBound: g.mOut, bandWidth: M.min(DPR_LOD_RULES.radial.mAlphaDpr1SingleStrokePx, rimBand), hcBoostPx: 0 };
  }
  return { ...base, mode: 'double', innerBound: g.mOut, outerW: 0.55, innerW: 0.35, bandWidth: rimBand, hcBoostPx: 0 };
}

export function computeSubCellMarksGeometry(cellCss, opts = {}) {
  const g = computeRadialGeometry(cellCss), c = g.cellCss, isVein = Boolean(opts.isVein);
  const hintOuter = isVein ? g.hintVeinOuter : g.hintClassicOuter;
  const hintInner = isVein ? g.hintVeinInner : g.hintClassicInner;
  const hintStrokeW = M.max(0.75, hintInner - hintOuter), notchY0 = g.mOut + 1;
  const hatchY0 = g.proofreadPeakY + g.proofreadLegH + 1.1;
  return {
    cellCss: c, radial: g,
    mAlpha: { haloEnd: g.haloEnd, mOut: g.mOut, bevel: g.bevel, rimBand: g.mOut - g.haloEnd, pocketOrigin: g.haloEnd + 0.15, pocketLeg: M.max(2.0, g.bevel - 0.15), intactWalls: true },
    hintBrackets: { outer: hintOuter, inner: hintInner, strokeW: hintStrokeW, xLeftCenter: hintOuter + hintStrokeW * 0.5, xRightCenter: c - hintOuter - hintStrokeW * 0.5, yTop: c * 0.18, yBot: c * 0.82, armLen: M.max(1.5, hintStrokeW * 1.4) },
    conflict: { cx: c * 0.5, cy: c * 0.5, rx: g.conflictRadius, ry: g.conflictRadius, strokeW: g.conflictStrokeW, notchLeftX: c * 0.5 - 1.4, notchRightX: c * 0.5 + 1.4, notchY0, notchY1: notchY0 + 2.4 },
    proofread: {
      peakX: g.proofreadPeakX, peakY: g.proofreadPeakY, halfW: g.proofreadHalfW, legH: g.proofreadLegH,
      strokeW: g.proofreadStrokeW, leftEdge: g.proofreadLeftEdge, rightEdge: g.proofreadRightEdge,
      hasDoubleHatch: c >= 42, hatchX0: g.proofreadPeakX + g.proofreadHalfW * 0.3, hatchX1: g.proofreadPeakX + g.proofreadHalfW * 0.95, hatchY0, hatchY1: hatchY0 + 1.5,
    },
  };
}

export function computeNibTuckParams(cellRow, cellCol, metrics) {
  const th = DPR_LOD_RULES.radial.nibEdgeTuckThresholdPx;
  const tuckRight = cellCol === 8 && (metrics.rightBleedPx ?? 20) < th;
  const tuckTop = cellRow === 0 && (metrics.topBleedPx ?? 20) < th;
  const tucked = tuckRight || tuckTop;
  return { tucked, tuckRight, tuckTop, scale: tucked ? 0.85 : 1, flickExcursionPx: tucked ? 1.5 : 4.5, baseAlpha: 0.72, edgeFeatherAlpha: tucked ? 0.45 : 0.72, featherEdgePx: 6 };
}

export const evalCrumbDisplacement = (elapsedMs, maxDistPx) => maxDistPx * (1 - M.exp(-15 * (M.max(0, Number(elapsedMs) || 0) / 1000)));
export function evalCrumbAlpha(elapsedMs, baseAlpha = 0.9) {
  const t = M.max(0, Number(elapsedMs) || 0);
  return t >= CRUMB_TTL_MS ? 0 : (t <= 160 ? baseAlpha : baseAlpha * (1 - (t - 160) / (CRUMB_TTL_MS - 160)));
}

export function evalVictoryStampPose(elapsedMs, reducedMotion = false) {
  const t = M.round(M.max(0, Number(elapsedMs) || 0) * 1000) / 1000;
  const mk = (visible, phase, scaleX, scaleY, alpha, shadowOffsetPx, outerSealAlpha, impactContact) =>
    ({ visible, phase, scaleX, scaleY, alpha, angleDeg: -7, shadowOffsetPx, outerSealAlpha, impactContact, boardShiftY: 0 });
  if (reducedMotion) return mk(false, 'settled', 1, 1, 0, 0, 0, t >= 0);
  if (t < 175) return mk(false, 'final_stroke', 1.28, 1.28, 0, 4, 0, false);
  if (t < 220) return mk(false, 'breath', 1.28, 1.28, 0, 4, (t - 175) / 45, false);
  if (t < 275) {
    const p = (t - 220) / 55, ease = p * p * p, s = 1.28 - 0.32 * ease;
    return mk(true, 'drop', s, s, M.min(1, 0.35 + 0.65 * ease), 4 * (1 - ease), 1, false);
  }
  if (t < 305) return mk(true, 'platen_contact', 1.02, 0.94, 1, 0, 1, true);
  if (t < 360) { const p = (t - 305) / 55; return mk(true, 'release', 1.02 - 0.02 * p, 0.94 + 0.06 * p, 1, 0, 1, false); }
  if (t < 1010) return mk(true, 'hold', 1, 1, 1, 0, 1, false);
  return mk(false, t < 1250 ? 'flip_handoff' : 'settled', 1, 1, 0, 0, t < 1250 ? 1 : 0, false);
}

export function computeRmRefusalBarRect(cellCss, opts = {}) {
  const g = computeRadialGeometry(cellCss), c = g.cellCss, height = MATERIAL_CONFIG.rmRefusalBarHeightPx;
  if (opts.isVein) {
    const rim = computeMAlphaRimStyle(c, opts.effectiveDpr ?? 2, Boolean(opts.highContrast));
    const clipInset = rim.innerBound, clipBevel = M.max(1.5, rim.bevel - rim.bandWidth * 0.4), xInset = clipInset + rim.bevel;
    return { x: xInset, y: c - clipInset - 0.35 - height, width: M.max(6, c - 2 * xInset), height, clipInset, clipBevel, isVein: true };
  }
  const xInset = g.haloEnd + 1;
  return { x: xInset, y: c - g.haloEnd - height, width: M.max(8, c - 2 * xInset), height, clipInset: g.haloEnd, clipBevel: 0, isVein: false };
}

export function evalGivenRefusalPose(elapsedMs, reducedMotion = false) {
  const t = M.max(0, Number(elapsedMs) || 0);
  const mk = (active, dx, tintAlpha, showBaseBar, durationMs) =>
    ({ active, done: !active, dx, dy: 0, tintAlpha, showBaseBar, barHeightPx: showBaseBar ? MATERIAL_CONFIG.rmRefusalBarHeightPx : 0, durationMs });
  if (reducedMotion) {
    const dur = MATERIAL_CONFIG.rmRefusalDurationMs, active = t < dur;
    return mk(active, 0, active ? 1 : 0, active, dur);
  }
  if (t >= STANDARD_REFUSAL_MS) return mk(false, 0, 0, false, STANDARD_REFUSAL_MS);
  const dx = t < 14 ? -1.5 * (1 - (1 - t / 14) ** 2) : (t < 32 ? -1.5 + 2.5 * ((t - 14) / 18) : (t < 50 ? 1 - 1.35 * ((t - 32) / 18) : -0.35 * (1 - (t - 50) / 20)));
  return mk(true, dx, 0, false, STANDARD_REFUSAL_MS);
}

function appendChamferSubpath(target, ox, oy, c, inset, b) {
  const x0 = ox + inset, y0 = oy + inset, x1 = ox + c - inset, y1 = oy + c - inset;
  target.moveTo(x0 + b, y0); target.lineTo(x1 - b, y0); target.lineTo(x1, y0 + b); target.lineTo(x1, y1 - b);
  target.lineTo(x1 - b, y1); target.lineTo(x0 + b, y1); target.lineTo(x0, y1 - b); target.lineTo(x0, y0 + b);
  target.closePath();
}

function forCorners(ox, oy, c, inset, fn) {
  for (let corner = 0; corner < 4; corner++) {
    const sx = (corner & 1) ? -1 : 1, sy = (corner & 2) ? -1 : 1;
    fn(ox + (sx > 0 ? inset : c - inset), oy + (sy > 0 ? inset : c - inset), sx, sy);
  }
}

function drawCenterHubPockets(ctx, ox, oy, c, p0, pLen, fillCol, strokeCol) {
  ctx.fillStyle = fillCol; ctx.beginPath();
  forCorners(ox, oy, c, p0, (cx0, cy0, sx, sy) => { ctx.moveTo(cx0, cy0); ctx.lineTo(cx0 + sx * pLen, cy0); ctx.lineTo(cx0, cy0 + sy * pLen); ctx.closePath(); });
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol; ctx.lineWidth = 0.6; ctx.beginPath();
    forCorners(ox, oy, c, p0, (cx0, cy0, sx, sy) => { ctx.moveTo(cx0 + sx * pLen, cy0); ctx.lineTo(cx0, cy0 + sy * pLen); });
    ctx.stroke();
  }
}

function traceNoteSkeleton(ctx, strokes, x, y, w, h, u = 1) {
  for (let s = 0; s < strokes.length; s++) {
    const poly = strokes[s];
    const maxIdx = u < 1 ? M.min((poly.length >> 1) - 1, M.max(1, M.ceil(M.max(1, (poly.length >> 1) - 1) * u))) : (poly.length >> 1) - 1;
    for (let k = 0; k <= maxIdx; k++) {
      const px = x + poly[k * 2] * w, py = y + poly[k * 2 + 1] * h;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
  }
}

const fillBorderBand = (ctx, inset, thick, bp, color) => {
  ctx.fillStyle = color;
  const span = bp - 2 * inset;
  ctx.fillRect(inset, inset, span, thick);
  ctx.fillRect(inset, bp - inset - thick, span, thick);
  ctx.fillRect(inset, inset, thick, span);
  ctx.fillRect(bp - inset - thick, inset, thick, span);
};

const setRoundStroke = (ctx, style, w) => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; };
const fillQuad = (ctx, pts, style) => {
  ctx.fillStyle = style; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath(); ctx.fill();
};

function isCanvasHiddenInDom(canvas) {
  if (!canvas) return false;
  if (canvas.hidden) return true;
  if (typeof canvas.closest === 'function') { try { return Boolean(canvas.closest('[hidden]')); } catch {} }
  return false;
}

export function createBroadsheetCanvas(options = {}) {
  const createCanvas = typeof options.createCanvas === 'function' ? options.createCanvas : defaultCreateCanvas;
  const rig = options.rigContext || rigContext;
  const requestFrameFn = options.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
  const cancelFrameFn = options.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
  const nowFn = typeof options.nowFn === 'function'
    ? options.nowFn
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

  const boardCanvas = options.canvas || createCanvas(1, 1);
  if (boardCanvas?.style) boardCanvas.style.pointerEvents = 'none';
  boardCanvas?.setAttribute?.('aria-hidden', 'true');
  if ((options.canvas && isCanvasHiddenInDom(boardCanvas)) || options.lazyBuffers) { boardCanvas.width = 0; boardCanvas.height = 0; }
  const boardCtx = boardCanvas.getContext('2d');

  let settledCanvas = null, settledCtx = null, settledDpr = 1, disposed = false;
  let fontWatcherAttached = false, fontLoadedApplied = false, fontDoneHandler = null;
  let stampCanvas = null, stampKey = '', stampCssW = 0, stampCssH = 0;
  let veinFocusCompositePath = null, veinFocusPathKey = '';
  let metrics = null, boardState = null, forcedColorsPalette = null;
  let cachedColors = null, cachedColorsKey = '';
  let lastBufferKey = '', lastSettledKey = '', seqCounter = 0, prevSelectedCell = -1;
  let rafId = null, rAFActive = false, lastClockMs = 0, frameDrawCalls = 0;
  let ctxLost = false, ctxRecoveries = 0;

  const offscreenCaches = createOffscreenCaches({ createCanvas });
  const ribbonScratch = new Float32Array(256), houseRectScratch = new Float64Array(4);
  const strokePool = createZeroGcPool(STROKE_POOL_SIZE, () => ({ active: false, cell: -1, digit: 0, variant: 0, cantRad: 0, startMs: 0, durationMs: 190, isFinal81st: false, cascadeStreak: 0, interInputMs: 999, seq: 0 }));
  const notePool = createZeroGcPool(NOTE_POOL_SIZE, () => ({ active: false, cell: -1, digit: 0, variant: 0, removing: false, startMs: 0, durationMs: 95, seq: 0 }));
  const crumbPool = createZeroGcPool(CRUMB_POOL_SIZE, () => ({ active: false, ox: 0, oy: 0, dirX: 0, dirY: 0, maxDist: 0, size: 2, startMs: 0, rot: 0 }));
  const sweepPool = createZeroGcPool(SWEEP_POOL_SIZE, () => ({ active: false, kind: 'house', houseIndex: -1, startMs: 0, durationMs: HOUSE_SWEEP_DURATION_MS, alphaScale: 1 }));
  const veinArcPool = createZeroGcPool(VEIN_ARC_POOL_SIZE, () => ({ active: false, cellA: -1, cellB: -1, kind: 'conflict', startMs: 0, durationMs: VEIN_ARC_DURATION_MS }));
  const allPools = [strokePool, notePool, crumbPool, sweepPool, veinArcPool];
  const ephPools = [crumbPool, sweepPool, veinArcPool];
  const writePools = [strokePool, notePool];
  const veinMasks = [0, 0, 0];
  const handState = { mode: 'hidden', cell: -1, digit: 0, variant: 0, startMs: 0, durationMs: 190, flickStartMs: -1, flickX: 0, flickY: 0, flickRow: 0, flickCol: 0, eraserCells: [-1, -1, -1], eraserDigits: [0, 0, 0], eraserCount: 0 };
  const refusalState = { active: false, cell: -1, startMs: 0 };
  const victoryState = { active: false, startMs: 0, label: 'EXTRA! SOLVED' };
  const peerPulseState = { active: false, cells: new Int8Array(8), count: 0, startMs: 0, durationMs: PEER_PULSE_DURATION_MS };

  const prevGrid = new Uint8Array(CELL_COUNT), prevManualNotes = new Uint16Array(CELL_COUNT), prevSmudges = new Uint8Array(CELL_COUNT);
  const prevSurfaceKeys = new Array(CELL_COUNT).fill(''), dirtyScratch = [];
  const stats = {
    fullBoardBuffers: 2, rAFActive: false, canvasBackingBytes: 0, microAtlasBytes: 0, totalVramBytes: 0,
    settledCacheRebuilds: 0, dirtyCellRepaints: 0, lastFrameDrawCalls: 0, peakFrameDrawCalls: 0,
    shadowBlurCalls: 0, bufferEvictions: 0, activeAnimations: 0,
    poolWatermarks: { strokes: 0, notes: 0, crumbs: 0, sweeps: 0, arcs: 0 },
  };

  const countDraw = (n = 1) => { frameDrawCalls += n; };
  const cellX = (i) => metrics.colX[CELL_COL[i]];
  const cellY = (i) => metrics.rowY[CELL_ROW[i]];
  const dprOf = () => metrics.effectiveDpr || 1;
  const hideNib = () => { handState.mode = 'hidden'; handState.flickStartMs = -1; };
  const dirtyCell = (i) => offscreenCaches.markCellDirty(i);
  const setRaf = (on) => { rAFActive = stats.rAFActive = on; };
  const pickFreeOrFirst = (pool) => pool.find((s) => !s.active) || pool[0];
  const getOptGiven = (cs, c) => cs.opticalGiven || { font: `700 ${M.round(0.64 * c)}px ${GIVEN_SERIF_STACK}`, yOffsetPx: 0 };

  function evictSettled() {
    if (!settledCanvas) return;
    evictCanvas(settledCanvas); settledCanvas = settledCtx = null; stats.bufferEvictions++;
  }

  function snapshotCell(idx, g, mn, sm) {
    prevGrid[idx] = g ? (g[idx] | 0) : 0;
    prevManualNotes[idx] = mn ? (mn[idx] & 0x1ff) : 0;
    prevSmudges[idx] = sm ? (sm[idx] | 0) : 0;
  }

  function syncPrevSnapshots(state) {
    if (!state) { prevGrid.fill(0); prevManualNotes.fill(0); prevSmudges.fill(0); prevSurfaceKeys.fill(''); prevSelectedCell = -1; return; }
    const { grid: g, manualNotes: mn, smudges: sm } = state;
    prevSelectedCell = state.selectedCell ?? -1;
    for (let i = 0; i < CELL_COUNT; i++) { snapshotCell(i, g, mn, sm); prevSurfaceKeys[i] = resolveCellSurfaceKey(i); }
  }

  function resolveColors() {
    const fc = rig.forcedColors && forcedColorsPalette ? forcedColorsPalette : null;
    const key = `${rig.theme}|${rig.highContrast}|${rig.forcedColors}|${fc ? 1 : 0}`;
    if (cachedColors && key === cachedColorsKey) return cachedColors;
    const pal = getPalette(rig.theme), hc = rig.highContrast;
    const { surfaces: s, foregrounds: f, accents: a, highContrast: h } = pal;
    const pick = (k, d) => fc?.[k] || d;
    cachedColorsKey = key;
    return (cachedColors = {
      pal,
      surfaces: fc ? Object.fromEntries(Object.keys(s).map((k) => [k, fc[k] || s[k]])) : s,
      givenDigit: pick('given_digit', hc ? h.given_digit : f.given_digit),
      playerDigit: pick('player_digit', hc ? h.player_digit : f.player_digit),
      notesColor: pick('notes_3x3', hc ? h.notes_3x3 : f.notes_3x3),
      focusRing: pick('focus_ring', f.focus_ring),
      conflictColor: pick('conflict_first', f.conflict_first),
      proofreadColor: pick('proofread_check', f.proofread_check),
      veinRim: pick('m_alpha_vein', hc ? h.m_alpha_vein_solid : f.m_alpha_vein),
      veinFocus: pick('m_alpha_vein_focus', hc ? h.m_alpha_vein_solid : a.m_alpha_vein_focus),
      hintColor: pick('smart_hint_proof', f.smart_hint_proof),
      hairline: pick('grid_hairline', hc ? h.grid_hairline : a.grid_hairline),
      boxRule: pick('grid_box_rule', a.grid_box_rule),
      crumbFill: pick('crumb_fill', a.crumb_fill), crumbAlpha: a.crumb_alpha,
      houseSweepInk: pick('house_sweep_ink', a.house_sweep_ink),
      rmRefusalFill: pick('rm_refusal_fill', a.rm_refusal_fill), rmRefusalBar: pick('rm_refusal_bar', a.rm_refusal_bar),
    });
  }

  const syncMaterialCaches = () => offscreenCaches.sync({ metrics, theme: rig.theme, highContrast: rig.highContrast, noteColor: resolveColors().notesColor, extraNoteStrokePx: 0 });
  const poseOf = (slot, clockMs) => evalStrokePose(slot.digit, slot.variant, M.max(0, clockMs - slot.startMs), slot);

  function allocBakeSlot(pool) {
    let target = pool[0];
    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active) return pool[i];
      if (pool[i].seq < target.seq) target = pool[i];
    }
    const evictedCell = target.cell;
    target.active = false;
    repaintCell(evictedCell);
    return target;
  }

  function clearEphemeralPools() {
    for (const p of ephPools) for (let i = 0; i < p.length; i++) p[i].active = false;
    hideNib();
    handState.eraserDigits[0] = handState.eraserDigits[1] = handState.eraserDigits[2] = 0;
    refusalState.active = false; refusalState.cell = -1;
    peerPulseState.active = false; peerPulseState.count = 0;
  }

  function drawNibSprite(ctx, nib, wx, wy, targetSize, alpha) {
    const sc = targetSize / nib.cssSize;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.drawImage(nib.canvas, wx - nib.tipX * sc, wy - nib.tipY * sc, nib.cssSize * sc, nib.cssSize * sc);
    ctx.restore(); countDraw();
  }

  function updateVramStats() {
    const bB = estimateCanvasBytes(boardCanvas), sB = estimateCanvasBytes(settledCanvas), stB = estimateCanvasBytes(stampCanvas);
    const mat = offscreenCaches.getMetrics();
    stats.fullBoardBuffers = (bB > 0 ? 1 : 0) + (sB > 0 ? 1 : 0);
    stats.canvasBackingBytes = bB + sB + stB;
    stats.microAtlasBytes = mat.microAtlasBytes;
    stats.totalVramBytes = stats.canvasBackingBytes + mat.totalMaterialBytes;
  }

  function detachOldStandardFontWatch() {
    if (fontDoneHandler && typeof document !== 'undefined' && document.fonts?.removeEventListener) {
      try { document.fonts.removeEventListener('loadingdone', fontDoneHandler); } catch {}
    }
    fontDoneHandler = null;
  }

  function applyOldStandardFontRefresh(force = false) {
    if (disposed || fontLoadedApplied) return fontLoadedApplied;
    let loaded = force;
    if (!loaded && typeof document !== 'undefined' && document.fonts?.check) {
      try { loaded = Boolean(document.fonts.check('700 24px "Old Standard TT"')); } catch {}
    }
    if (!loaded) return false;
    fontLoadedApplied = true; detachOldStandardFontWatch(); offscreenCaches.invalidateOpticalGiven();
    if (!metrics || !boardState || !settledCanvas) return true;
    syncMaterialCaches(); rebuildSettledCache(); renderAt(lastClockMs);
    return true;
  }

  function attachOldStandardFontWatch() {
    if (fontLoadedApplied || typeof document === 'undefined' || !document.fonts) return;
    if (typeof document.fonts.check === 'function') {
      try { if (document.fonts.check('700 24px "Old Standard TT"')) { fontLoadedApplied = true; detachOldStandardFontWatch(); return; } } catch { return; }
    }
    if (!fontDoneHandler && typeof document.fonts.addEventListener === 'function') {
      fontDoneHandler = () => { applyOldStandardFontRefresh(false); };
      try { document.fonts.addEventListener('loadingdone', fontDoneHandler); } catch {}
    }
    if (!fontWatcherAttached && typeof document.fonts.ready?.then === 'function') {
      fontWatcherAttached = true;
      document.fonts.ready.then(() => { if (!applyOldStandardFontRefresh(false)) fontWatcherAttached = false; }).catch(() => { fontWatcherAttached = false; });
    }
  }

  function notifyFontLoaded() {
    if (disposed) return false;
    if (fontLoadedApplied) return true;
    return applyOldStandardFontRefresh(!(typeof document !== 'undefined' && typeof document.fonts?.check === 'function'));
  }

  function ensureBuffers(nextMetrics) {
    metrics = nextMetrics;
    const dpr = dprOf(), boardPxW = M.min(1320, M.round(metrics.boardPx * dpr));
    settledDpr = boardPxW / M.max(1, metrics.boardPx);
    const dispPxW = metrics.canvasPixelWidth, dispPxH = metrics.canvasPixelHeight;
    const bufKey = `${dispPxW}x${dispPxH}|${boardPxW}x${boardPxW}|${dpr}`;
    if (bufKey !== lastBufferKey || !settledCanvas || boardCanvas.width !== dispPxW || boardCanvas.height !== dispPxH) {
      evictSettled();
      boardCanvas.width = dispPxW; boardCanvas.height = dispPxH;
      if (boardCanvas.style) { boardCanvas.style.width = `${metrics.canvasCssWidth}px`; boardCanvas.style.height = `${metrics.canvasCssHeight}px`; }
      settledCanvas = createCanvas(boardPxW, boardPxW);
      settledCtx = settledCanvas.getContext('2d');
      lastBufferKey = bufKey; lastSettledKey = ''; veinFocusPathKey = '';
      offscreenCaches.markAllDirty();
    }
    syncMaterialCaches(); attachOldStandardFontWatch(); updateVramStats();
  }

  function buildVeinFocusCompositePath() {
    if (!metrics) return null;
    const style = computeMAlphaRimStyle(metrics.cellCss, dprOf(), rig.highContrast);
    const key = `${metrics.cellCss}|${metrics.boardPx}|${metrics.effectiveDpr}|${style.outerInset}|${style.innerBound}`;
    if (key === veinFocusPathKey && veinFocusCompositePath) return veinFocusCompositePath;
    veinFocusPathKey = key;
    if (typeof Path2D !== 'function') { veinFocusCompositePath = null; return null; }
    const c = metrics.cellCss, centerInset = style.outerInset + (style.innerBound - style.outerInset) * 0.5, path = new Path2D();
    for (let i = 0; i < M_ALPHA_CELLS_SORTED.length; i++) {
      const idx = M_ALPHA_CELLS_SORTED[i];
      appendChamferSubpath(path, cellX(idx), cellY(idx), c, centerInset, style.bevel);
    }
    return (veinFocusCompositePath = path);
  }

  function isCellInHintSpotlight(cellIdx, hint) {
    if (!hint) return false;
    if ((hint.stage === 0 || hint.stage >= 2) && (hint.proofCells?.includes(cellIdx) || hint.targetCells?.includes(cellIdx))) return true;
    if (hint.houses?.length > 0) {
      for (let i = 0; i < hint.houses.length; i++) {
        const h = HOUSES[hint.houses[i]];
        if (h?.cells.includes(cellIdx)) return true;
      }
      return false;
    }
    return Boolean(hint.proofCells?.includes(cellIdx) || hint.targetCells?.includes(cellIdx));
  }

  function resolveCellSurfaceKey(cellIdx) {
    if (!boardState) return 'cell_bg';
    const veinOn = isVeinMode(boardState.mode), isVein = veinOn && IS_VEIN_CELL[cellIdx] === 1;
    const hint = boardState.activeHint;
    if (hint && ((hint.stage >= 1 && hint.stage <= 2) || (hint.stage === 0 && hint.houses?.length > 0))) {
      return isCellInHintSpotlight(cellIdx, hint) ? 'cell_hint_spot' : 'cell_hint_dim';
    }
    if (rig.pureNewsprint || isBoardSolved(boardState)) return isVein ? 'cell_vein' : 'cell_bg';
    const sel = boardState.selectedCell ?? -1, selDigit = validCell(sel) ? (boardState.grid[sel] | 0) : 0;
    const matchDigit = (boardState.digitFirstLocked | 0) > 0 ? (boardState.digitFirstLocked | 0) : selDigit;
    if (matchDigit > 0 && (boardState.grid[cellIdx] | 0) === matchDigit) return isVein ? 'cell_vein_match' : 'cell_match';
    if (validCell(sel) && sel !== cellIdx) {
      const peers = veinOn ? PEERS_VEIN[sel] : PEERS_CLASSIC[sel];
      for (let i = 0; i < peers.length; i++) if (peers[i] === cellIdx) return isVein ? 'cell_vein_peer' : 'cell_peer';
    }
    return isVein ? 'cell_vein' : 'cell_bg';
  }

  const isCellAnimatingDigit = (cellIdx) => strokePool.some((s) => s.active && s.cell === cellIdx);
  const isCellAnimatingNote = (cellIdx, digit) => notePool.some((s) => s.active && s.cell === cellIdx && s.digit === digit);

  function drawMAlphaRimOnCtx(ctx, ox, oy, isCenterHub, strokeColor) {
    const g = metrics.radial, c = metrics.cellCss, style = computeMAlphaRimStyle(c, dprOf(), rig.highContrast);
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = strokeColor; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
    if (style.mode === 'hc_solid') {
      ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, style.outerInset, style.bevel);
      appendChamferSubpath(ctx, ox, oy, c, style.innerBound, M.max(1.5, style.bevel - style.bandWidth * 0.4));
      ctx.fill('evenodd');
    } else if (style.mode === 'single') {
      ctx.lineWidth = style.bandWidth; ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, g.haloEnd + (g.mOut - g.haloEnd) * 0.5, g.bevel);
      ctx.stroke();
    } else {
      ctx.lineWidth = style.outerW; ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, g.haloEnd + style.outerW * 0.5, g.bevel); ctx.stroke();
      ctx.lineWidth = style.innerW; ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, g.mOut - style.innerW * 0.5, M.max(1.8, g.bevel - 0.35)); ctx.stroke();
    }
    if (isCenterHub) {
      drawCenterHubPockets(ctx, ox, oy, c, g.haloEnd + 0.15, M.max(2.0, g.bevel - 0.15), strokeColor, null);
    }
    ctx.restore();
  }

  function drawRibbonPolygon(ctx, rigObj, strokeIdx, arcProg, ox, oy, cellCss, cantRad, fillColor, dryTooth = false) {
    const verts = buildStrokeRibbonPolygon(rigObj, strokeIdx, arcProg, ox, oy, cellCss, cantRad, ribbonScratch);
    if (verts < 3) return false;
    ctx.fillStyle = fillColor; ctx.beginPath(); ctx.moveTo(ribbonScratch[0], ribbonScratch[1]);
    for (let i = 2; i < verts * 2; i += 2) ctx.lineTo(ribbonScratch[i], ribbonScratch[i + 1]);
    ctx.closePath(); ctx.fill('nonzero');
    if (dryTooth && cellCss >= MATERIAL_CONFIG.dryToothMinCellPx) {
      ctx.save(); ctx.globalAlpha = 0.22; ctx.strokeStyle = fillColor; ctx.lineWidth = 0.6;
      ctx.setLineDash?.([1.2, 2.1]); ctx.stroke(); ctx.restore();
    }
    return true;
  }

  // The explanation borrows one interior. Keep the stored candidates untouched.
  let explainedCell = -1;
  function computeVisibleNoteMask(cellIdx, rawMask) {
    if (cellIdx === explainedCell) return 0;
    if (rig.pureNewsprint) return rawMask;
    if (!boardState?.grid) return rawMask;
    const peers = isVeinMode(boardState.mode) ? PEERS_VEIN[cellIdx] : PEERS_CLASSIC[cellIdx];
    let blocked = 0;
    for (let i = 0; i < peers.length; i++) {
      const v = boardState.grid[peers[i]] | 0;
      if (v >= 1 && v <= 9) blocked |= CELL_DIGIT_BIT[v];
    }
    return rawMask & ~blocked;
  }

  function paintSettledCell(cellIdx) {
    if (!settledCtx || !metrics || !boardState) return;
    const r = CELL_ROW[cellIdx], col = CELL_COL[cellIdx], ox = metrics.colX[col], oy = metrics.rowY[r];
    const c = metrics.cellCss, g = metrics.radial, colors = resolveColors(), cacheState = offscreenCaches.getState();
    const isVein = isVeinMode(boardState.mode) && IS_VEIN_CELL[cellIdx] === 1;

    settledCtx.save();
    settledCtx.beginPath(); settledCtx.rect(ox, oy, c, c); settledCtx.clip();

    const surfKey = resolveCellSurfaceKey(cellIdx);
    prevSurfaceKeys[cellIdx] = surfKey;
    settledCtx.fillStyle = colors.surfaces[surfKey];
    settledCtx.fillRect(ox, oy, c, c);

    const grainAlpha = rig.forcedColors ? 0 : getSurfaceGrainAlpha(surfKey, rig.theme, rig.highContrast);
    if (grainAlpha > 0 && cacheState.ragTile) {
      const boxT = getBoxGrainTransform(CELL_BOX[cellIdx]), span = MATERIAL_CONFIG.grainTileSizePx - c;
      const sx = ((col * c + boxT.dx) % span + span) % span, sy = ((r * c + boxT.dy) % span + span) % span;
      settledCtx.save(); settledCtx.globalAlpha = grainAlpha;
      if (boxT.rot90 || boxT.flipX) {
        settledCtx.translate(ox + c * 0.5, oy + c * 0.5);
        if (boxT.flipX) settledCtx.scale(-1, 1);
        if (boxT.rot90) settledCtx.rotate(boxT.rot90 * (M.PI * 0.5));
        settledCtx.drawImage(cacheState.ragTile, sx, sy, c, c, -c * 0.5, -c * 0.5, c, c);
      } else settledCtx.drawImage(cacheState.ragTile, sx, sy, c, c, ox, oy, c, c);
      settledCtx.restore();
    }

    const digit = boardState.grid[cellIdx] | 0, isGiven = Boolean(boardState.givens && (boardState.givens[cellIdx] | 0));
    if (boardState.smudges && (boardState.smudges[cellIdx] | 0) === 1 && digit === 0 && cacheState.smudgeAtlas) {
      const st = getSmudgeStyle(boardState.puzzleInstanceId, cellIdx), tile = MATERIAL_CONFIG.smudgeDecalSizePx;
      const zoneW = g.zoneCWidth, drawDiam = zoneW * MATERIAL_CONFIG.smudgeRadiusRatio * 2;
      settledCtx.save();
      settledCtx.translate(ox + c * 0.5 + st.offsetX * zoneW, oy + c * 0.5 + st.offsetY * zoneW);
      settledCtx.rotate(st.angleRad); settledCtx.scale(st.flipX * st.scaleX, st.scaleY);
      settledCtx.drawImage(cacheState.smudgeAtlas, st.variant * tile, 0, tile, tile, -drawDiam * 0.5, -drawDiam * 0.5, drawDiam, drawDiam);
      settledCtx.restore();
    }

    if (isVein) drawMAlphaRimOnCtx(settledCtx, ox, oy, cellIdx === M_ALPHA_CENTER_CELL, colors.veinRim);

    if (!rig.pureNewsprint && !isBoardSolved(boardState) && !(boardState.activeHint && boardState.activeHint.stage >= 1 && boardState.activeHint.stage <= 2)
      && digit > 0 && cellIdx !== (boardState.selectedCell ?? -1) && (surfKey === 'cell_match' || surfKey === 'cell_vein_match')) {
      const baseInset = isVein ? g.mOut + g.bevel + 1 : g.mOut + 2.5;
      settledCtx.fillStyle = colors.focusRing;
      settledCtx.fillRect(ox + baseInset, oy + c - g.mOut - 2, M.max(4, c - baseInset * 2), 1.5);
    }

    if (digit > 0 && isGiven) {
      const opt = getOptGiven(cacheState, c), gx = ox + c * 0.5, gy = oy + c * 0.5 + opt.yOffsetPx, txt = String(digit);
      settledCtx.font = opt.font; settledCtx.textAlign = 'center'; settledCtx.textBaseline = 'middle';
      if (!rig.highContrast && !rig.forcedColors) {
        const isNight = rig.theme === 'night_lamp';
        settledCtx.fillStyle = isNight ? 'rgba(10, 7, 5, 0.78)' : 'rgba(255, 252, 242, 0.72)';
        settledCtx.fillText(txt, gx + (isNight ? 0.45 : 0.35), gy + (isNight ? 0.8 : 0.65));
      }
      settledCtx.fillStyle = colors.givenDigit; settledCtx.fillText(txt, gx, gy);
    } else if (digit > 0 && !isGiven && !isCellAnimatingDigit(cellIdx)) {
      const style = selectGlyphHandStyle(boardState.puzzleInstanceId || 'issue', cellIdx, digit), rigObj = getPlayerGlyphRig(digit, style.variant);
      for (let s = 0; s < rigObj.strokeCount; s++) drawRibbonPolygon(settledCtx, rigObj, s, 1, ox, oy, c, style.cantRad, colors.playerDigit, true);
    } else if (digit === 0 && boardState.manualNotes && cacheState.microStrip) {
      const rawMask = boardState.manualNotes[cellIdx] & 0x1ff;
      if (rawMask) {
        const visibleMask = computeVisibleNoteMask(cellIdx, rawMask);
        const strip = cacheState.microStrip, sw = g.slotWidth, snap1x = settledDpr <= 1.05;
        for (let d = 1; d <= 9; d++) {
          if ((visibleMask & CELL_DIGIT_BIT[d]) === 0 || isCellAnimatingNote(cellIdx, d)) continue;
          const glyphIdx = (d - 1) * NOTE_VARIANT_COUNT + ((cellIdx + d) % NOTE_VARIANT_COUNT);
          const sr = computeNoteSlotRect(ox, oy, g, d);
          let dx = sr.slotX + (sw - strip.slotCss) * 0.5, dy = sr.slotY + (sw - strip.slotCss) * 0.5;
          if (snap1x) { dx = M.round(dx); dy = M.round(dy); }
          settledCtx.drawImage(strip.canvas, glyphIdx * strip.slotPx, 0, strip.slotPx, strip.slotPx, dx, dy, strip.slotCss, strip.slotCss);
        }
      }
    }
    settledCtx.restore();
  }

  function paintGridRulesOnSettled() {
    if (!settledCtx || !metrics) return;
    const colors = resolveColors(), lw = metrics.lineWidths, bp = metrics.boardPx;
    const isNight = rig.theme === 'night_lamp', richChase = !rig.highContrast && !rig.forcedColors;
    const brassRule = isNight ? '#B8975A' : '#8A6D3B';

    settledCtx.fillStyle = colors.hairline;
    for (let i = 1; i < BOARD_SIZE; i++) {
      if (i === 3 || i === 6) continue;
      settledCtx.fillRect(metrics.colX[i] - lw.hairline, lw.outer, lw.hairline, bp - 2 * lw.outer);
      settledCtx.fillRect(lw.outer, metrics.rowY[i] - lw.hairline, bp - 2 * lw.outer, lw.hairline);
    }
    settledCtx.fillStyle = colors.boxRule;
    for (const idx of [3, 6]) {
      settledCtx.fillRect(metrics.colX[idx] - lw.box, 0, lw.box, bp);
      settledCtx.fillRect(0, metrics.rowY[idx] - lw.box, bp, lw.box);
    }
    if (richChase) {
      settledCtx.save();
      settledCtx.strokeStyle = isNight ? 'rgba(0, 0, 0, 0.24)' : 'rgba(92, 68, 38, 0.09)';
      settledCtx.lineWidth = 1.5;
      settledCtx.strokeRect(lw.outer + 0.75, lw.outer + 0.75, bp - 2 * (lw.outer + 0.75), bp - 2 * (lw.outer + 0.75));
      settledCtx.restore();
    }
    if (richChase && lw.outer >= 4) {
      const innerPos = lw.outer - 1;
      fillBorderBand(settledCtx, 0, lw.outer, bp, colors.surfaces.sheet_bg);
      fillBorderBand(settledCtx, 0, 2, bp, colors.boxRule);
      fillBorderBand(settledCtx, innerPos, 1, bp, brassRule);
      if (lw.box >= 3) {
        settledCtx.save(); settledCtx.strokeStyle = brassRule; settledCtx.globalAlpha = isNight ? 0.55 : 0.42; settledCtx.lineWidth = 0.65;
        settledCtx.beginPath();
        for (const idx of [3, 6]) {
          const bMidX = metrics.colX[idx] - lw.box * 0.5, bMidY = metrics.rowY[idx] - lw.box * 0.5;
          settledCtx.moveTo(bMidX, innerPos); settledCtx.lineTo(bMidX, bp - innerPos);
          settledCtx.moveTo(innerPos, bMidY); settledCtx.lineTo(bp - innerPos, bMidY);
        }
        settledCtx.stroke(); settledCtx.restore();
      }
      if (metrics.cellCss >= 40) {
        settledCtx.save(); settledCtx.strokeStyle = settledCtx.fillStyle = brassRule; settledCtx.lineWidth = 0.75;
        settledCtx.beginPath();
        for (const [cx, cy] of [[2.5, 2.5], [bp - 2.5, 2.5], [2.5, bp - 2.5], [bp - 2.5, bp - 2.5]]) {
          settledCtx.moveTo(cx - 1.5, cy); settledCtx.lineTo(cx + 1.5, cy);
          settledCtx.moveTo(cx, cy - 1.5); settledCtx.lineTo(cx, cy + 1.5);
        }
        settledCtx.stroke();
        for (const bx of [3, 6]) {
          const ix = metrics.colX[bx] - lw.box * 0.5;
          for (const by of [3, 6]) {
            const iy = metrics.rowY[by] - lw.box * 0.5;
            fillQuad(settledCtx, [ix, iy - 1.5, ix + 1.5, iy, ix, iy + 1.5, ix - 1.5, iy], brassRule);
          }
        }
        settledCtx.restore();
      }
    } else {
      fillBorderBand(settledCtx, 0, lw.outer, bp, colors.boxRule);
      if (richChase) {
        settledCtx.save(); settledCtx.strokeStyle = brassRule; settledCtx.lineWidth = 0.5;
        settledCtx.strokeRect(lw.outer - 0.25, lw.outer - 0.25, bp - 2 * (lw.outer - 0.25), bp - 2 * (lw.outer - 0.25));
        settledCtx.restore();
      }
    }
  }

  function rebuildSettledCache() {
    if (!settledCtx || !metrics || !boardState) return;
    settledCtx.save();
    settledCtx.setTransform(settledDpr, 0, 0, settledDpr, 0, 0);
    settledCtx.fillStyle = resolveColors().surfaces.cell_bg;
    settledCtx.fillRect(0, 0, metrics.boardPx, metrics.boardPx);
    for (let i = 0; i < CELL_COUNT; i++) paintSettledCell(i);
    paintGridRulesOnSettled();
    settledCtx.restore();
    syncPrevSnapshots(boardState);
    offscreenCaches.clearDirty();
    stats.settledCacheRebuilds++;
  }

  function repaintCells(cellList) {
    if (!settledCtx || !metrics || !boardState || !cellList?.length) return;
    settledCtx.save(); settledCtx.setTransform(settledDpr, 0, 0, settledDpr, 0, 0);
    for (let i = 0; i < cellList.length; i++) if (validCell(cellList[i])) { paintSettledCell(cellList[i]); stats.dirtyCellRepaints++; }
    settledCtx.restore();
  }

  function repaintCell(cellIdx) {
    if (!settledCtx || !metrics || !boardState || !validCell(cellIdx)) return;
    settledCtx.save(); settledCtx.setTransform(settledDpr, 0, 0, settledDpr, 0, 0);
    paintSettledCell(cellIdx); settledCtx.restore(); stats.dirtyCellRepaints++;
  }

  function ensureVictoryStampCanvas() {
    if (!metrics) return null;
    const { width, height, font } = getVictoryStampRect(), wCss = width + 12, hCss = height + 12;
    const key = `${wCss}x${hCss}|${rig.theme}|${rig.forcedColors}|${victoryState.label}`;
    if (stampCanvas && stampKey === key) return stampCanvas;
    if (stampCanvas) { evictCanvas(stampCanvas); stats.bufferEvictions++; }
    const dpr = M.min(dprOf(), STAMP_CANVAS_MAX_PX_W / M.max(1, wCss));
    const pxW = M.min(STAMP_CANVAS_MAX_PX_W, M.max(64, M.round(wCss * dpr)));
    const pxH = M.min(STAMP_CANVAS_MAX_PX_H, M.max(32, M.round(hCss * dpr)));
    stampCssW = wCss; stampCssH = hCss; stampCanvas = createCanvas(pxW, pxH); stampKey = key;
    const sctx = stampCanvas.getContext('2d');
    if (sctx) {
      const cols = resolveColors(), ink = cols.conflictColor, paper = cols.surfaces.cell_bg;
      sctx.save(); sctx.scale(pxW / wCss, pxH / hCss);
      sctx.fillStyle = paper; sctx.globalAlpha = 0.94; sctx.fillRect(6, 6, wCss - 12, hCss - 12); sctx.globalAlpha = 1;
      sctx.strokeStyle = ink; sctx.lineWidth = 2.5; sctx.strokeRect(7.25, 7.25, wCss - 14.5, hCss - 14.5);
      sctx.lineWidth = 1; sctx.strokeRect(11, 11, wCss - 22, hCss - 22);
      sctx.fillStyle = ink; sctx.font = `700 ${font}px ${GIVEN_SERIF_STACK}`;
      sctx.textAlign = 'center'; sctx.textBaseline = 'alphabetic';
      // Match the centered CSS line box at pickup, including the fallback face.
      const line = sctx.measureText(victoryState.label);
      sctx.fillText(victoryState.label, wCss / 2, M.floor((hCss + line.fontBoundingBoxAscent - line.fontBoundingBoxDescent) / 2));
      const rng = createRng(`hsg-sudoku|stamp-flecks|${rig.theme}`);
      for (let i = 0; i < 7; i++) {
        const edge = i % 4;
        const fx = edge < 2 ? 8 + rng.next() * (wCss - 16) : (edge === 2 ? 3 + rng.next() * 3 : wCss - 6 + rng.next() * 3);
        const fy = edge >= 2 ? 8 + rng.next() * (hCss - 16) : (edge === 0 ? 3 + rng.next() * 3 : hCss - 6 + rng.next() * 3);
        sctx.fillRect(fx, fy, 1.4, 1.4);
      }
      sctx.fillStyle = paper; sctx.globalAlpha = 0.32;
      for (let i = 0; i < 18; i++) sctx.fillRect(6 + rng.next() * (wCss - 12), (i & 1) === 0 ? 6 + rng.next() * 3 : hCss - 9 + rng.next() * 3, 1.5, 1.2);
      sctx.restore();
    }
    updateVramStats();
    return stampCanvas;
  }

  function evictVictoryStamp() {
    if (!stampCanvas) return;
    evictCanvas(stampCanvas); stampCanvas = null; stampKey = ''; stats.bufferEvictions++; updateVramStats();
  }

  function drawFocusRingDynamic(ctx, cellIdx, colors) {
    if (!validCell(cellIdx)) return;
    const r = CELL_ROW[cellIdx], col = CELL_COL[cellIdx], ox = metrics.colX[col], oy = metrics.rowY[r], c = metrics.cellCss;
    const out = computeFocusEdgeOutsets(r, col, metrics.radial, metrics.lineWidths), h = out.haloEnd;
    ctx.fillStyle = colors.surfaces[resolveCellSurfaceKey(cellIdx)];
    ctx.beginPath(); ctx.rect(ox, oy, c, c); ctx.rect(ox + h, oy + h, c - 2 * h, c - 2 * h); ctx.fill('evenodd'); countDraw();
    ctx.fillStyle = colors.focusRing;
    ctx.beginPath(); ctx.rect(ox - out.left, oy - out.top, c + out.left + out.right, c + out.top + out.bottom); ctx.rect(ox, oy, c, c); ctx.fill('evenodd'); countDraw();
  }

  function fillClassicHouseRect(h, out) {
    const c = metrics.cellCss;
    if (h < 9) { out[0] = metrics.colX[0]; out[1] = metrics.rowY[h]; out[2] = metrics.colX[9] - out[0]; out[3] = c; }
    else if (h < 18) { out[0] = metrics.colX[h - 9]; out[1] = metrics.rowY[0]; out[2] = c; out[3] = metrics.rowY[9] - out[1]; }
    else {
      const b = h - 18, br = ((b / 3) | 0) * 3, bc = (b % 3) * 3;
      out[0] = metrics.colX[bc]; out[1] = metrics.rowY[br]; out[2] = (metrics.colX[bc + 2] + c) - out[0]; out[3] = (metrics.rowY[br + 2] + c) - out[1];
    }
  }

  function strokeVeinFocusComposite(ctx, colors, includeHubPockets = false) {
    const c = metrics.cellCss, style = computeMAlphaRimStyle(c, dprOf(), rig.highContrast);
    const bandW = style.innerBound - style.outerInset, composite = buildVeinFocusCompositePath();
    ctx.save(); ctx.strokeStyle = colors.veinFocus; ctx.lineWidth = bandW; ctx.lineJoin = 'miter';
    if (composite) ctx.stroke(composite);
    else {
      const centerInset = style.outerInset + bandW * 0.5;
      ctx.beginPath();
      for (let i = 0; i < M_ALPHA_CELLS_SORTED.length; i++) {
        const idx = M_ALPHA_CELLS_SORTED[i];
        appendChamferSubpath(ctx, cellX(idx), cellY(idx), c, centerInset, style.bevel);
      }
      ctx.stroke();
    }
    if (includeHubPockets) {
      const g = metrics.radial;
      drawCenterHubPockets(ctx, cellX(M_ALPHA_CENTER_CELL), cellY(M_ALPHA_CENTER_CELL), c, g.haloEnd + 0.15, M.max(2.0, g.bevel - 0.15), colors.veinFocus, null);
    }
    ctx.restore(); countDraw(includeHubPockets ? 2 : 1);
  }

  function drawVeinFocusDynamic(ctx, colors) {
    if (!boardState || rig.pureNewsprint || isBoardSolved(boardState) || !isVeinMode(boardState.mode)) return;
    const sel = boardState.selectedCell ?? -1;
    if (sel < 0 || IS_VEIN_CELL[sel] !== 1) return;
    strokeVeinFocusComposite(ctx, colors, sel === M_ALPHA_CENTER_CELL);
  }

  function drawDiagnosticMarksDynamic(ctx, colors) {
    if (!boardState) return;
    const c = metrics.cellCss, g = metrics.radial, veinOn = isVeinMode(boardState.mode);
    const conflicts = boardState.conflicts;
    if (conflicts && boardState.conflictFirst !== false && conflicts.some(Boolean)) {
      ctx.save(); setRoundStroke(ctx, colors.conflictColor, g.conflictStrokeW); ctx.beginPath();
      const maxR = g.conflictRadius, loopSteps = 22, totalSpan = M.PI * 2.34;
      for (let i = 0; i < CELL_COUNT; i++) {
        if (!conflicts[i]) continue;
        const cx = cellX(i) + c * 0.5, cy = cellY(i) + c * 0.5, h = ((i + 1) * 2654435761) >>> 0;
        const startAng = -0.78 + (((h & 0xff) / 255) - 0.5) * 0.42;
        const p1 = ((h >>> 8) & 0xff) / 255 * PI2, p2 = ((h >>> 16) & 0xff) / 255 * PI2;
        const baseRx = maxR * (0.945 + (((h >>> 24) & 0x0f) / 15) * 0.025), baseRy = maxR * (0.935 + (((h >>> 28) & 0x0f) / 15) * 0.03);
        let prevPx = 0, prevPy = 0;
        for (let s = 0; s <= loopSteps; s++) {
          const u = s / loopSteps, ang = startAng + u * totalSpan;
          const wobble = 1 + 0.024 * M.sin(2 * ang + p1) + 0.014 * M.cos(3 * ang + p2) - (u > 0.8 ? (u - 0.8) * 0.22 : 0);
          const px = cx + M.cos(ang) * M.min(maxR, baseRx * wobble), py = cy + M.sin(ang) * M.min(maxR, baseRy * wobble);
          if (s === 0) ctx.moveTo(px, py);
          else if (s === loopSteps) ctx.lineTo(px, py);
          else ctx.quadraticCurveTo(prevPx, prevPy, (prevPx + px) * 0.5, (prevPy + py) * 0.5);
          prevPx = px; prevPy = py;
        }
      }
      ctx.stroke(); countDraw();
      const ny0 = g.mOut + 1, ny1 = ny0 + 2.4;
      ctx.lineWidth = 1.1; ctx.beginPath();
      for (let i = 0; i < CELL_COUNT; i++) {
        if (!conflicts[i]) continue;
        const cx = cellX(i) + c * 0.5, oy = cellY(i);
        ctx.moveTo(cx - 1.4, oy + ny1); ctx.lineTo(cx - 0.3, oy + ny0);
        ctx.moveTo(cx + 0.3, oy + ny1); ctx.lineTo(cx + 1.4, oy + ny0);
      }
      ctx.stroke(); countDraw(); ctx.restore();
    }

    const prErrors = boardState.proofreadErrors;
    if (prErrors && prErrors.some(Boolean)) {
      const pr = computeSubCellMarksGeometry(c, { isVein: veinOn }).proofread;
      ctx.save(); setRoundStroke(ctx, colors.proofreadColor, M.max(1.85, pr.strokeW)); ctx.beginPath();
      for (let i = 0; i < CELL_COUNT; i++) {
        if (!prErrors[i]) continue;
        const ox = cellX(i), oy = cellY(i), px = ox + pr.peakX, py = oy + pr.peakY;
        ctx.moveTo(px - pr.halfW, py + pr.legH); ctx.lineTo(px, py); ctx.lineTo(px + pr.halfW, py + pr.legH);
        if (pr.hasDoubleHatch) { ctx.moveTo(ox + pr.hatchX0, oy + pr.hatchY1); ctx.lineTo(ox + pr.hatchX1, oy + pr.hatchY0); }
      }
      ctx.stroke(); countDraw(); ctx.restore();
    }

    const hint = boardState.activeHint;
    if (hint && hint.stage === 1 && hint.houses?.length) {
      let hasClassic = false, hasVein = false;
      ctx.save(); ctx.strokeStyle = colors.hintColor; ctx.lineWidth = 1.5; ctx.lineJoin = 'miter'; ctx.beginPath();
      for (let i = 0; i < hint.houses.length; i++) {
        const h = hint.houses[i];
        if (h === 27) { hasVein = true; continue; }
        if (h < 0 || h >= 27) continue;
        hasClassic = true;
        fillClassicHouseRect(h, houseRectScratch);
        ctx.rect(houseRectScratch[0] + 0.75, houseRectScratch[1] + 0.75, houseRectScratch[2] - 1.5, houseRectScratch[3] - 1.5);
      }
      if (hasClassic) { ctx.stroke(); countDraw(); }
      ctx.restore();
      if (hasVein) strokeVeinFocusComposite(ctx, colors, true);
    } else if (hint && (hint.stage === 0 || hint.stage >= 2)) {
      const isStage0 = hint.stage === 0;
      const bracketCells = isStage0
        ? (hint.targetCells?.length ? hint.targetCells : (hint.proofCells || []))
        : (hint.proofCells?.length ? hint.proofCells : (hint.targetCells || []));
      if (bracketCells.length) {
        const sV = computeSubCellMarksGeometry(c, { isVein: true }).hintBrackets;
        const sC = computeSubCellMarksGeometry(c, { isVein: false }).hintBrackets;
        const isStage0Contradiction = isStage0 && typeof hint.stage0Kind === 'string' && hint.stage0Kind.startsWith('contradiction');
        ctx.save(); ctx.strokeStyle = isStage0Contradiction ? colors.conflictColor : colors.hintColor; ctx.lineCap = 'butt'; ctx.lineWidth = sV.strokeW; ctx.beginPath();
        for (let i = 0; i < bracketCells.length; i++) {
          const idx = bracketCells[i];
          if (!validCell(idx)) continue;
          const hb = veinOn && IS_VEIN_CELL[idx] === 1 ? sV : sC;
          const ox = cellX(idx), oy = cellY(idx), xL = ox + hb.xLeftCenter, xR = ox + hb.xRightCenter, yT = oy + hb.yTop, yB = oy + hb.yBot;
          ctx.moveTo(xL + hb.armLen, yT); ctx.lineTo(xL, yT); ctx.lineTo(xL, yB); ctx.lineTo(xL + hb.armLen, yB);
          ctx.moveTo(xR - hb.armLen, yT); ctx.lineTo(xR, yT); ctx.lineTo(xR, yB); ctx.lineTo(xR - hb.armLen, yB);
        }
        ctx.stroke(); countDraw(); ctx.restore();
      }
      if (!isStage0 && hint.overlayNotes?.length) {
        ctx.save();
        if (explainedCell >= 0) {
          const targetDigit = 32 - M.clz32(hint.overlayNotes[0].mask);
          const cx = cellX(explainedCell) + c * 0.5, cy = cellY(explainedCell) + c * 0.5, gh = M.max(14, c * 0.42), gw = gh * 0.72;
          setRoundStroke(ctx, colors.hintColor, M.max(1.5, c * 0.032)); ctx.setLineDash?.([]);
          ctx.beginPath(); traceNoteSkeleton(ctx, NOTE_MICRO_SKELETONS[targetDigit][0], cx - gw * 0.5, cy - gh * 0.5, gw, gh); ctx.stroke(); countDraw();
          ctx.lineWidth = 1.35; ctx.setLineDash?.([2.2, 2]);
          ctx.beginPath(); ctx.arc(cx, cy, M.min(c * 0.3, (c - 2 * g.mOut) * 0.41), 0, PI2); ctx.stroke(); countDraw();
        } else {
          let hasTransientNum = false, hasHalo = false, hasElim = false;
          const forMask = (ox, oy, mask, fn) => {
            for (let d = 1; d <= 9; d++) if (mask & CELL_DIGIT_BIT[d]) fn(d, computeNoteSlotRect(ox, oy, g, d));
          };
          setRoundStroke(ctx, colors.hintColor, resolveMicroNoteStrokeWidth(g, { highContrast: rig.highContrast, dpr: dprOf() }));
          ctx.setLineDash?.([]); ctx.beginPath();
          for (let i = 0; i < hint.overlayNotes.length; i++) {
            const item = hint.overlayNotes[i], cell = item.cell;
            if (!validCell(cell) || (boardState.grid && (boardState.grid[cell] | 0) !== 0)) continue;
            const rawM = boardState.manualNotes ? (boardState.manualNotes[cell] & 0x1ff) : 0;
            const visM = computeVisibleNoteMask(cell, rawM);
            const needed = (((item.mask || 0) | (item.eliminatedMask || 0)) & 0x1ff) & ~visM;
            if (needed) forMask(cellX(cell), cellY(cell), needed, (d, sr) => { traceNoteSkeleton(ctx, NOTE_MICRO_SKELETONS[d][0], sr.x, sr.y, sr.width, sr.height); hasTransientNum = true; });
          }
          if (hasTransientNum) { ctx.stroke(); countDraw(); }
          ctx.strokeStyle = colors.hintColor; ctx.lineWidth = 1.1; ctx.setLineDash?.([1.5, 1.5]); ctx.beginPath();
          for (let i = 0; i < hint.overlayNotes.length; i++) {
            const item = hint.overlayNotes[i], mask = (item.mask || 0) & 0x1ff;
            forMask(cellX(item.cell), cellY(item.cell), mask, (_d, sr) => {
              const rH = M.min(sr.slotSize * 0.37, sr.height * 0.56), cx = sr.slotX + sr.slotSize * 0.5, cy = sr.slotY + sr.slotSize * 0.5;
              ctx.moveTo(cx + rH, cy); ctx.ellipse(cx, cy, rH, rH, 0, 0, PI2); hasHalo = true;
            });
            if (item.eliminatedMask) hasElim = true;
          }
          if (hasHalo) { ctx.stroke(); countDraw(); }
          if (hasElim) {
            ctx.setLineDash?.([]); ctx.strokeStyle = colors.conflictColor; ctx.lineWidth = 1.3; ctx.beginPath();
            for (let i = 0; i < hint.overlayNotes.length; i++) {
              const item = hint.overlayNotes[i], eMask = (item.eliminatedMask || 0) & 0x1ff;
              if (eMask) forMask(cellX(item.cell), cellY(item.cell), eMask, (_d, sr) => { ctx.moveTo(sr.x, sr.y + sr.height); ctx.lineTo(sr.x + sr.width, sr.y); });
            }
            ctx.stroke(); countDraw();
          }
        }
        ctx.restore();
      }
    }
  }

  function settleCompletedPools(clockMs) {
    const c = metrics.cellCss, dirty = [];
    for (let i = 0; i < STROKE_POOL_SIZE; i++) {
      const slot = strokePool[i];
      if (!slot.active) continue;
      const pose = poseOf(slot, clockMs);
      if (rig.reducedMotion || pose.done) {
        slot.active = false;
        if (!dirty.includes(slot.cell)) dirty.push(slot.cell);
        if (handState.mode === 'nib' && handState.cell === slot.cell) {
          if (rig.reducedMotion) hideNib();
          else {
            const box = 0.64 * c;
            handState.flickStartMs = slot.startMs + slot.durationMs;
            handState.flickRow = CELL_ROW[slot.cell]; handState.flickCol = CELL_COL[slot.cell];
            handState.flickX = metrics.colX[handState.flickCol] + (c - box) * 0.5 + pose.nibX * box;
            handState.flickY = metrics.rowY[handState.flickRow] + (c - box) * 0.5 + pose.nibY * box;
          }
        }
      }
    }
    for (let i = 0; i < NOTE_POOL_SIZE; i++) {
      const slot = notePool[i];
      if (slot.active && (rig.reducedMotion || M.max(0, clockMs - slot.startMs) >= slot.durationMs)) {
        slot.active = false;
        if (!dirty.includes(slot.cell)) dirty.push(slot.cell);
      }
    }
    if (dirty.length) repaintCells(dirty);
  }

  function drawActiveStrokesAndNotes(ctx, clockMs, colors) {
    const c = metrics.cellCss, g = metrics.radial;
    let activeStrokes = 0, activeNotes = 0;
    for (let i = 0; i < STROKE_POOL_SIZE; i++) {
      const slot = strokePool[i];
      if (!slot.active) continue;
      const pose = poseOf(slot, clockMs), ox = cellX(slot.cell), oy = cellY(slot.cell), rigObj = getPlayerGlyphRig(slot.digit, slot.variant);
      activeStrokes++;
      for (let s = 0; s < rigObj.strokeCount; s++) {
        const prog = pose.strokeProgress[s] || 0;
        if (prog > 0 && drawRibbonPolygon(ctx, rigObj, s, prog, ox, oy, c, slot.cantRad, colors.playerDigit, false)) countDraw();
      }
    }
    for (let i = 0; i < NOTE_POOL_SIZE; i++) if (notePool[i].active) activeNotes++;
    if (activeNotes > 0) {
      ctx.save();
      setRoundStroke(ctx, colors.notesColor, resolveMicroNoteStrokeWidth(g, { highContrast: rig.highContrast, dpr: dprOf() }));
      ctx.beginPath();
      for (let i = 0; i < NOTE_POOL_SIZE; i++) {
        const slot = notePool[i];
        if (!slot.active || !computeVisibleNoteMask(slot.cell, CELL_DIGIT_BIT[slot.digit])) continue;
        const p = M.min(1, M.max(0, (clockMs - slot.startMs) / slot.durationMs)), ease = 1 - (1 - p) ** 3;
        const u = slot.removing ? (1 - ease) : (0.18 + 0.82 * ease);
        if (u <= 0.01) continue;
        const sr = computeNoteSlotRect(cellX(slot.cell), cellY(slot.cell), g, slot.digit);
        traceNoteSkeleton(ctx, NOTE_MICRO_SKELETONS[slot.digit][slot.variant % NOTE_VARIANT_COUNT], sr.x, sr.y, sr.width, sr.height, u);
      }
      ctx.stroke(); countDraw(); ctx.restore();
    }
    if (activeStrokes > stats.poolWatermarks.strokes) stats.poolWatermarks.strokes = activeStrokes;
    if (activeNotes > stats.poolWatermarks.notes) stats.poolWatermarks.notes = activeNotes;
    return activeStrokes + activeNotes;
  }

  function drawPlanarCrumbs(ctx, clockMs, colors) {
    if (rig.reducedMotion) return 0;
    let activeCount = 0, mask = 0;
    for (let i = 0; i < CRUMB_POOL_SIZE; i++) {
      const cr = crumbPool[i];
      if (!cr.active) continue;
      const el = clockMs - cr.startMs;
      if (el >= CRUMB_TTL_MS || el < 0) { cr.active = false; continue; }
      activeCount++; mask |= el <= 160 ? 1 : 2;
    }
    if (!activeCount) return 0;
    if (activeCount > stats.poolWatermarks.crumbs) stats.poolWatermarks.crumbs = activeCount;
    ctx.save(); ctx.fillStyle = colors.crumbFill;
    for (let b = 0; b < 2; b++) {
      if ((mask & (1 << b)) === 0) continue;
      ctx.globalAlpha = b === 0 ? colors.crumbAlpha : colors.crumbAlpha * 0.45;
      ctx.beginPath();
      for (let i = 0; i < CRUMB_POOL_SIZE; i++) {
        const cr = crumbPool[i];
        if (!cr.active) continue;
        const el = clockMs - cr.startMs;
        if ((b === 0) !== (el <= 160)) continue;
        const dist = evalCrumbDisplacement(el, cr.maxDist);
        ctx.rect(cr.ox + cr.dirX * dist - cr.size * 0.5, cr.oy + cr.dirY * dist - cr.size * 0.5, cr.size, cr.size * 0.78);
      }
      ctx.fill(); countDraw();
    }
    ctx.restore();
    return activeCount;
  }

  function drawAtomicHand(ctx, clockMs, colors) {
    if (rig.reducedMotion || handState.mode === 'hidden') return 0;
    const c = metrics.cellCss, cosG = M.cos(NIB_GRIP_ANGLE_RAD), sinG = M.sin(NIB_GRIP_ANGLE_RAD);
    if (handState.mode === 'nib') {
      const nib = offscreenCaches.getState().nibSprite;
      if (!nib?.canvas) return 0;
      const activeSlot = strokePool.find((s) => s.active && s.cell === handState.cell);
      if (activeSlot) {
        const el = M.max(0, clockMs - activeSlot.startMs), pose = poseOf(activeSlot, clockMs);
        const row = CELL_ROW[activeSlot.cell], col = CELL_COL[activeSlot.cell], tuck = computeNibTuckParams(row, col, metrics);
        const box = 0.64 * c, touchOff = 1 - M.min(1, el / 18), lift = pose.airborne ? pose.airborneLiftPx : 0;
        const wx = metrics.colX[col] + (c - box) * 0.5 + pose.nibX * box + (1.8 * touchOff + lift * cosG) * tuck.scale;
        const wy = metrics.rowY[row] + (c - box) * 0.5 + pose.nibY * box - (1.7 * touchOff + lift * sinG) * tuck.scale;
        drawNibSprite(ctx, nib, wx, wy, M.max(14, M.min(20, c * 0.36)) * tuck.scale, pose.airborne ? 0.55 : (tuck.tucked ? tuck.edgeFeatherAlpha : pose.nibAlpha));
        return 1;
      }
      if (handState.flickStartMs >= 0) {
        const fe = clockMs - handState.flickStartMs;
        if (fe >= 45 || fe < 0) { hideNib(); return 0; }
        const p = fe / 45, tuck = computeNibTuckParams(handState.flickRow, handState.flickCol, metrics), slide = tuck.flickExcursionPx * p;
        drawNibSprite(ctx, nib, handState.flickX + slide * cosG, handState.flickY - slide * sinG, M.max(14, M.min(20, c * 0.36)) * tuck.scale, (tuck.tucked ? tuck.edgeFeatherAlpha : tuck.baseAlpha) * (1 - p));
        return 1;
      }
      handState.mode = 'hidden';
      return 0;
    }
    if (handState.mode === 'eraser') {
      const el = clockMs - handState.startMs;
      if (el >= handState.durationMs || el < 0) { handState.mode = 'hidden'; handState.eraserDigits[0] = handState.eraserDigits[1] = handState.eraserDigits[2] = 0; return 0; }
      const p = el / handState.durationMs, fadeAlpha = evalEraserDigitFadeAlpha(p);
      if (fadeAlpha > 0.01 && boardState && colors) {
        const pid = boardState.puzzleInstanceId || 'issue';
        for (let ci = 0; ci < handState.eraserCount && ci < 3; ci++) {
          const eCell = handState.eraserCells[ci], eDigit = handState.eraserDigits[ci];
          if (!validCell(eCell) || eDigit < 1 || eDigit > 9) continue;
          const style = selectGlyphHandStyle(pid, eCell, eDigit), rigObj = getPlayerGlyphRig(eDigit, style.variant);
          ctx.save(); ctx.globalAlpha = fadeAlpha;
          for (let s = 0; s < rigObj.strokeCount; s++) if (drawRibbonPolygon(ctx, rigObj, s, 1, cellX(eCell), cellY(eCell), c, style.cantRad, colors.playerDigit, false)) countDraw();
          ctx.restore();
        }
      }
      const cx0 = cellX(handState.cell) + c * 0.5, cy0 = cellY(handState.cell) + c * 0.5, saw = M.sin(p * M.PI * 3);
      const eSize = M.min(0.46 * c, 20), halfW = eSize * 0.56, halfH = eSize * 0.27, bev = eSize * 0.16, splitX = halfW * 0.22;
      const isNight = rig.theme === 'night_lamp', rot = (-35 * M.PI) / 180;
      ctx.save(); ctx.translate(cx0, cy0); ctx.rotate(rot); ctx.globalAlpha = 0.16 * (1 - p * 0.55);
      ctx.fillStyle = isNight ? '#B8A898' : '#7A6B5C'; ctx.beginPath();
      ctx.ellipse(0, 0, eSize * (0.42 + 0.26 * M.min(1, p * 2.2)), halfH * 0.78, 0, 0, PI2); ctx.fill(); countDraw(); ctx.restore();
      ctx.save(); ctx.translate(cx0 + saw * c * 0.18, cy0 - saw * c * 0.12); ctx.rotate(rot);
      fillQuad(ctx, [-halfW + bev, -halfH, splitX, -halfH, splitX - bev * 0.45, halfH, -halfW, halfH], isNight ? '#B57B72' : '#D98E82'); countDraw();
      fillQuad(ctx, [splitX, -halfH, halfW, -halfH, halfW - bev, halfH, splitX - bev * 0.45, halfH], isNight ? '#5C6F88' : '#536A84'); countDraw();
      ctx.strokeStyle = isNight ? '#E8DCC8' : '#2A2420'; ctx.lineWidth = 0.8; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-halfW + bev, -halfH); ctx.lineTo(halfW, -halfH); ctx.lineTo(halfW - bev, halfH); ctx.lineTo(-halfW, halfH); ctx.closePath();
      ctx.moveTo(splitX, -halfH); ctx.lineTo(splitX - bev * 0.45, halfH); ctx.stroke(); countDraw(); ctx.restore();
      return 1;
    }
    return 0;
  }

  function drawSweepsAndArcs(ctx, clockMs, colors) {
    let activeCount = 0, activeSweeps = 0, activeArcs = 0;
    const c = metrics.cellCss, bp = metrics.boardPx;
    for (let i = 0; i < SWEEP_POOL_SIZE; i++) {
      const sw = sweepPool[i];
      if (!sw.active) continue;
      const el = clockMs - sw.startMs;
      if (el >= sw.durationMs) { sw.active = false; continue; }
      activeSweeps++; activeCount++;
      if (el < 0) continue;
      const p = el / sw.durationMs;
      ctx.save();
      ctx.globalAlpha = (rig.reducedMotion ? 0.85 : (p < 0.64 ? 1 : M.max(0, 1 - (p - 0.64) / 0.36))) * sw.alphaScale;
      ctx.lineWidth = 2;
      if (sw.kind === 'clean_proofread') {
        ctx.strokeStyle = colors.houseSweepInk; ctx.strokeRect(1, 1, bp - 2, bp - 2); countDraw();
      } else if (sw.kind === 'vein9' || sw.kind === 'rung4') {
        const style = computeMAlphaRimStyle(c, dprOf(), rig.highContrast), bandW = style.innerBound - style.outerInset, inset = style.outerInset + bandW * 0.5;
        ctx.strokeStyle = colors.veinFocus; ctx.lineWidth = bandW;
        const strokeCells = (cells, bitMask = -1) => {
          ctx.beginPath();
          for (let k = 0; k < cells.length; k++) if (bitMask < 0 || (bitMask & (1 << k))) appendChamferSubpath(ctx, cellX(cells[k]), cellY(cells[k]), c, inset, style.bevel);
          ctx.stroke(); countDraw();
        };
        if (rig.reducedMotion) strokeCells(M_ALPHA_CELLS_SORTED);
        else if (sw.kind === 'vein9') {
          for (let rIdx = 0; rIdx < VEIN9_RINGS.length; rIdx++) {
            const win = VEIN9_RING_WINDOWS[rIdx], lr = (p - win[0]) / (win[1] - win[0]);
            if (lr <= 0 || lr >= 1) continue;
            const ra = lr < 0.28 ? (1 - (1 - lr / 0.28) ** 2) : (1 - (lr - 0.28) / 0.72);
            if (ra <= 0.02) continue;
            ctx.globalAlpha = ra * sw.alphaScale; strokeCells(VEIN9_RINGS[rIdx]);
          }
        } else {
          veinMasks[0] = veinMasks[1] = veinMasks[2] = 0;
          for (let k = 0; k < M_ALPHA_CELLS_SORTED.length; k++) {
            const isHub = M_ALPHA_CELLS_SORTED[k] === M_ALPHA_CENTER_CELL;
            const lk = (p - (k / 8) * 0.42) / (isHub ? 0.72 : 0.58);
            if (lk <= 0 || lk >= 1) continue;
            const la = isHub
              ? (lk < 0.25 ? lk / 0.25 : (lk < 0.55 ? 1 : (1 - lk) / 0.45))
              : (lk < 0.35 ? lk / 0.35 : (1 - lk) / 0.65);
            veinMasks[la < 0.4 ? 0 : (la < 0.78 ? 1 : 2)] |= (1 << k);
          }
          for (let b = 0; b < 3; b++) if (veinMasks[b]) { ctx.globalAlpha = VEIN_BUCKET_ALPHAS[b] * sw.alphaScale; strokeCells(M_ALPHA_CELLS_SORTED, veinMasks[b]); }
        }
      } else if (sw.houseIndex >= 0 && sw.houseIndex < 27) {
        ctx.strokeStyle = colors.houseSweepInk;
        fillClassicHouseRect(sw.houseIndex, houseRectScratch);
        const rx = houseRectScratch[0], ry = houseRectScratch[1], rw = houseRectScratch[2], rh = houseRectScratch[3];
        if (!rig.reducedMotion && typeof ctx.setLineDash === 'function') {
          const perim = 2 * (rw + rh), ease = 1 - (1 - p) ** 4;
          ctx.setLineDash([M.max(1, perim * ease), perim]); ctx.lineDashOffset = 0;
        }
        ctx.strokeRect(rx, ry, rw, rh); countDraw();
      }
      ctx.restore();
    }
    if (activeSweeps > stats.poolWatermarks.sweeps) stats.poolWatermarks.sweeps = activeSweeps;

    for (let i = 0; i < VEIN_ARC_POOL_SIZE; i++) {
      const arc = veinArcPool[i];
      if (!arc.active) continue;
      const el = clockMs - arc.startMs, dur = rig.reducedMotion ? 220 : arc.durationMs;
      if (el >= dur || el < 0) { arc.active = false; continue; }
      activeArcs++; activeCount++;
      const x1 = cellX(arc.cellA) + c * 0.5, y1 = cellY(arc.cellA) + c * 0.5, x2 = cellX(arc.cellB) + c * 0.5, y2 = cellY(arc.cellB) + c * 0.5;
      const dx = x2 - x1, dy = y2 - y1, len = M.hypot(dx, dy) || 1, trim = c * 0.52, bow = M.min(28, len * 0.16);
      const sx = x1 + (dx / len) * trim, sy = y1 + (dy / len) * trim, ex = x2 - (dx / len) * trim, ey = y2 - (dy / len) * trim;
      if (activeArcs === 1) {
        // Share the cutouts across both links. Reserve the full note field,
        // including a departing note whose saved bit has already cleared.
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, bp, bp);
        for (let cell = 0; cell < CELL_COUNT; cell++) {
          const notes = boardState.manualNotes?.[cell] || boardState.activeHint?.overlayNotes?.some(n => n.cell === cell)
            || notePool.some(n => n.active && n.cell === cell);
          if (!notes && !boardState.grid[cell] && !isCellAnimatingDigit(cell)) continue;
          const inset = notes ? 1 : c * 0.1;
          ctx.rect(cellX(cell) + inset, cellY(cell) + inset, c - 2 * inset, c - 2 * inset);
        }
        ctx.clip('evenodd');
      }
      ctx.globalAlpha = rig.reducedMotion ? 0.55 : M.min(0.72, 0.72 * (1 - (el / dur) * 0.65));
      ctx.strokeStyle = arc.kind === 'hint' ? colors.hintColor : colors.conflictColor; ctx.lineWidth = 1.5; ctx.setLineDash?.([4, 4]);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + ex) * 0.5 - (dy / len) * bow, (sy + ey) * 0.5 + (dx / len) * bow, ex, ey);
      ctx.stroke(); countDraw();
    }
    if (activeArcs) ctx.restore();
    if (activeArcs > stats.poolWatermarks.arcs) stats.poolWatermarks.arcs = activeArcs;
    return activeCount;
  }

  function drawGivenRefusalDynamic(ctx, clockMs, colors) {
    if (!refusalState.active || refusalState.cell < 0) return 0;
    const pose = evalGivenRefusalPose(clockMs - refusalState.startMs, rig.reducedMotion);
    if (pose.done) { refusalState.active = false; refusalState.cell = -1; return 0; }
    const idx = refusalState.cell, ox = cellX(idx), oy = cellY(idx), c = metrics.cellCss;
    const digit = boardState?.grid ? (boardState.grid[idx] | 0) : 0;
    const barRect = computeRmRefusalBarRect(c, { isVein: Boolean(boardState && isVeinMode(boardState.mode)) && IS_VEIN_CELL[idx] === 1, highContrast: rig.highContrast, effectiveDpr: dprOf() });
    const opt = getOptGiven(offscreenCaches.getState(), c);
    ctx.save(); ctx.beginPath();
    if (barRect.isVein) appendChamferSubpath(ctx, ox, oy, c, barRect.clipInset, barRect.clipBevel);
    else ctx.rect(ox + barRect.clipInset, oy + barRect.clipInset, c - 2 * barRect.clipInset, c - 2 * barRect.clipInset);
    ctx.clip();
    ctx.fillStyle = rig.reducedMotion ? colors.rmRefusalFill : colors.surfaces[resolveCellSurfaceKey(idx)];
    ctx.fillRect(ox + barRect.clipInset, oy + barRect.clipInset, c - 2 * barRect.clipInset, c - 2 * barRect.clipInset); countDraw();
    if (pose.showBaseBar) { ctx.fillStyle = colors.rmRefusalBar; ctx.fillRect(ox + barRect.x, oy + barRect.y, barRect.width, barRect.height); countDraw(); }
    if (digit > 0) {
      ctx.fillStyle = colors.givenDigit; ctx.font = opt.font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(digit), ox + c * 0.5 + pose.dx, oy + c * 0.5 + opt.yOffsetPx); countDraw();
    }
    ctx.restore();
    return 1;
  }

  function drawVictoryStampDynamic(ctx, clockMs, colors) {
    if (!victoryState.active) return 0;
    const el = clockMs - victoryState.startMs, pose = evalVictoryStampPose(el, rig.reducedMotion);
    if (rig.reducedMotion || el >= 1250) { victoryState.active = false; return 0; }
    if (pose.outerSealAlpha > 0) {
      ctx.save(); ctx.globalAlpha = pose.outerSealAlpha; ctx.strokeStyle = colors.houseSweepInk; ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, metrics.boardPx - 2, metrics.boardPx - 2); ctx.restore(); countDraw();
    }
    if (pose.visible) {
      const sc = ensureVictoryStampCanvas();
      if (sc) {
        ctx.save(); ctx.globalAlpha = pose.alpha; ctx.translate(metrics.boardPx * 0.5, metrics.boardPx * 0.5);
        ctx.rotate((pose.angleDeg * M.PI) / 180); ctx.scale(pose.scaleX, pose.scaleY);
        ctx.drawImage(sc, -stampCssW * 0.5, -stampCssH * 0.5, stampCssW, stampCssH); ctx.restore(); countDraw();
      }
    }
    return 1;
  }

  function drawBlockingPeerPulseDynamic(ctx, clockMs, colors) {
    if (!peerPulseState.active || peerPulseState.count <= 0 || rig.pureNewsprint) return 0;
    const el = clockMs - peerPulseState.startMs;
    if (el >= peerPulseState.durationMs || el < 0) { peerPulseState.active = false; peerPulseState.count = 0; return 0; }
    const alpha = rig.reducedMotion ? 0.65 : M.sin(M.PI * (el / peerPulseState.durationMs)) * 0.85;
    if (alpha <= 0.01) return 1;
    const c = metrics.cellCss, g = metrics.radial, lw = 1.6;
    const veinOn = Boolean(boardState && isVeinMode(boardState.mode));
    const rim = veinOn ? computeMAlphaRimStyle(c, dprOf(), rig.highContrast) : null;
    const vInset = rim ? rim.innerBound + 0.55 + lw * 0.5 : g.mOut + 0.55 + lw * 0.5;
    const vBevel = rim ? M.max(1.5, rim.bevel - 0.35) : 0;
    const cInset = g.mOut + 0.55 + lw * 0.5;
    ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = colors.conflictColor; ctx.lineWidth = lw; ctx.beginPath();
    for (let i = 0; i < peerPulseState.count; i++) {
      const idx = peerPulseState.cells[i];
      if (!validCell(idx)) continue;
      const ox = cellX(idx), oy = cellY(idx);
      if (veinOn && IS_VEIN_CELL[idx] === 1) appendChamferSubpath(ctx, ox, oy, c, vInset, vBevel);
      else ctx.rect(ox + cInset, oy + cInset, c - cInset * 2, c - cInset * 2);
    }
    ctx.stroke(); ctx.restore(); countDraw();
    return 1;
  }

  function renderAt(clockMs = rig.animClockMs) {
    if (!boardCtx || !metrics || !settledCanvas || ctxLost) return 0;
    lastClockMs = clockMs; frameDrawCalls = 0;
    if (boardState && offscreenCaches.hasDirtyCells()) {
      const pending = offscreenCaches.consumeDirtyCells(dirtyScratch);
      if (pending === null) rebuildSettledCache(); else if (pending.length) repaintCells(pending);
    }
    settleCompletedPools(clockMs);
    const dpr = dprOf(), colors = resolveColors();
    boardCtx.save(); boardCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    boardCtx.clearRect(0, 0, metrics.canvasCssWidth, metrics.canvasCssHeight);
    boardCtx.translate(metrics.boardOriginX, metrics.boardOriginY);
    boardCtx.drawImage(settledCanvas, 0, 0, metrics.boardPx, metrics.boardPx); countDraw();

    let activeTotal = drawPlanarCrumbs(boardCtx, clockMs, colors) + drawActiveStrokesAndNotes(boardCtx, clockMs, colors)
      + drawGivenRefusalDynamic(boardCtx, clockMs, colors) + drawBlockingPeerPulseDynamic(boardCtx, clockMs, colors);
    drawDiagnosticMarksDynamic(boardCtx, colors);
    if (boardState && !isBoardSolved(boardState) && (!(boardState.activeHint && boardState.activeHint.stage >= 2) || boardState.showStage2Focus) && boardState.selectedCell >= 0) {
      drawFocusRingDynamic(boardCtx, boardState.selectedCell, colors);
    }
    drawVeinFocusDynamic(boardCtx, colors);
    activeTotal += drawSweepsAndArcs(boardCtx, clockMs, colors) + drawAtomicHand(boardCtx, clockMs, colors) + drawVictoryStampDynamic(boardCtx, clockMs, colors);
    boardCtx.restore();

    stats.activeAnimations = activeTotal; stats.lastFrameDrawCalls = frameDrawCalls;
    if (frameDrawCalls > stats.peakFrameDrawCalls) stats.peakFrameDrawCalls = frameDrawCalls;
    return activeTotal;
  }

  function hasActiveVisuals() {
    if (handState.mode !== 'hidden' || refusalState.active || peerPulseState.active) return true;
    if (victoryState.active && !rig.reducedMotion && (lastClockMs - victoryState.startMs) < 1250) return true;
    return allPools.some((p) => p.some((s) => s.active));
  }

  function stopLoop() { if (rafId !== null && cancelFrameFn) cancelFrameFn(rafId); rafId = null; setRaf(false); }
  function tickLoop() {
    rafId = null;
    if (renderAt(nowFn()) > 0 && requestFrameFn) { setRaf(true); rafId = requestFrameFn(tickLoop); }
    else setRaf(false);
  }
  function startLoop() {
    if (rafId !== null) return;
    if (!hasActiveVisuals()) { setRaf(false); return; }
    if (!requestFrameFn) { renderAt(lastClockMs); setRaf(false); return; }
    setRaf(true); rafId = requestFrameFn(tickLoop);
  }

  function releaseBuffers() {
    stopLoop(); evictSettled(); evictVictoryStamp(); evictCanvas(boardCanvas); offscreenCaches.dispose();
    lastBufferKey = lastSettledKey = veinFocusPathKey = ''; prevSelectedCell = -1; updateVramStats();
  }

  // Context loss: a GPU process restart (memory pressure, driver reset, a long stay in the background) blanks the board canvas
  // and every offscreen cache (settled board, rag tile, smudge atlas, note strip, nib, stamp). Draw nothing while lost; on
  // restore drop all caches and repaint the board from state.
  function recoverContext() {
    if (disposed || boardCtx?.isContextLost?.()) return false;
    ctxLost = false; ctxRecoveries++;
    evictSettled(); evictVictoryStamp(); offscreenCaches.dispose(); cachedColors = null;
    lastBufferKey = lastSettledKey = veinFocusPathKey = '';
    if (metrics && boardState) {
      ensureBuffers(metrics); rebuildSettledCache(); if (victoryState.active) ensureVictoryStampCanvas();
      renderAt(lastClockMs); startLoop();
    }
    return true;
  }
  boardCanvas?.addEventListener?.('contextlost', () => { ctxLost = true; stopLoop(); });
  boardCanvas?.addEventListener?.('contextrestored', recoverContext);
  function checkContext() { if (boardCtx?.isContextLost?.()) { ctxLost = true; stopLoop(); } else if (ctxLost) recoverContext(); return ctxLost; }

  function setLayout(nextMetrics, opts = {}) {
    if (!boardState && (opts.deferBuffers || options.lazyBuffers || isCanvasHiddenInDom(boardCanvas))) {
      metrics = nextMetrics; evictSettled();
      if (boardCanvas.width || boardCanvas.height) evictCanvas(boardCanvas);
      lastBufferKey = lastSettledKey = ''; updateVramStats(); return;
    }
    ensureBuffers(nextMetrics);
    if (boardState) { rebuildSettledCache(); renderAt(rig.animClockMs); }
  }

  function setBoardState(nextState, opts = {}) {
    const changedIssue = boardState?.puzzleInstanceId !== nextState?.puzzleInstanceId;
    boardState = nextState;
    for (const arc of veinArcPool) {
      if (!arc.active) continue;
      if (changedIssue) arc.active = false;
      else if (arc.kind === 'conflict') {
        arc.active = nextState?.conflictFirst !== false && !!nextState?.conflictPairs?.some(p =>
          p.isVeinNonCollinear && p.a === arc.cellA && p.b === arc.cellB && p.digit === arc.digit);
      }
    }
    for (const sw of sweepPool) {
      if (sw.active && (sw.kind === 'house' || sw.kind === 'vein9')) {
        sw.active = !changedIssue && !rig.pureNewsprint && !nextState?.solved && !!nextState?.grid
          && isHouseVisiblyComplete(nextState.grid, sw.houseIndex, nextState.conflicts);
      }
    }
    if (!metrics) return;
    if (!settledCanvas || !boardCanvas.width || !boardCanvas.height) ensureBuffers(metrics);
    else { syncMaterialCaches(); updateVramStats(); }

    if (nextState) {
      const { grid: ng, givens: ngiv, manualNotes: nmn } = nextState;
      for (let i = 0; i < STROKE_POOL_SIZE; i++) {
        const slot = strokePool[i];
        if (!slot.active) continue;
        const cIdx = slot.cell;
        if ((ngiv && (ngiv[cIdx] | 0) !== 0) || (ng ? (ng[cIdx] | 0) : 0) !== slot.digit) {
          slot.active = false; dirtyCell(cIdx);
          if (handState.mode === 'nib' && handState.cell === cIdx) hideNib();
        }
      }
      for (let i = 0; i < NOTE_POOL_SIZE; i++) {
        const slot = notePool[i];
        if (!slot.active) continue;
        const cIdx = slot.cell, hasBit = ((nmn ? (nmn[cIdx] & 0x1ff) : 0) & (CELL_DIGIT_BIT[slot.digit] || 0)) !== 0;
        if ((ng ? (ng[cIdx] | 0) : 0) !== 0 || (slot.removing ? hasBit : !hasBit)) { slot.active = false; dirtyCell(cIdx); }
      }
      if (handState.mode === 'eraser' && ng) {
        for (let i = 0; i < handState.eraserCount && i < 3; i++) {
          const eCell = handState.eraserCells[i];
          if (validCell(eCell) && (ng[eCell] | 0) !== 0) { handState.eraserDigits[i] = 0; if (handState.cell === eCell) handState.mode = 'hidden'; }
        }
      }
    }

    const ah = nextState?.activeHint;
    const single = ah?.stage === 2 && ah.overlayNotes?.length === 1 ? ah.overlayNotes[0] : null;
    const mask = single?.mask;
    explainedCell = Number.isInteger(mask) && mask > 0 && mask <= 256 && !(mask & (mask - 1)) && !single.eliminatedMask
      && Number.isInteger(single.cell) && validCell(single.cell) && nextState.grid?.[single.cell] === 0 ? single.cell : -1;
    const hintKey = ah ? `${explainedCell}:${ah.stage}:${ah.stage0Kind || ''}:${(ah.proofCells || []).join(',')}:${(ah.targetCells || []).join(',')}:${(ah.houses || []).join(',')}` : 'none';
    const nextSettledKey = `${rig.theme}|${rig.pureNewsprint}|${rig.highContrast}|${rig.forcedColors}|${nextState?.mode}|${hintKey}|${nextState?.puzzleInstanceId}`;

    if (!opts.forceRebuild && !offscreenCaches.isFullBoardDirty() && nextSettledKey === lastSettledKey) {
      const peerTable = isVeinMode(nextState?.mode) ? PEERS_VEIN : PEERS_CLASSIC;
      const markPeers = (idx) => { const ps = peerTable[idx]; for (let p = 0; p < ps.length; p++) dirtyCell(ps[p]); };
      const nextSel = nextState?.selectedCell ?? -1;
      if (nextSel !== prevSelectedCell) {
        if (validCell(prevSelectedCell)) dirtyCell(prevSelectedCell);
        if (validCell(nextSel)) dirtyCell(nextSel);
      }
      if (opts.dirtyCells?.length) {
        for (let i = 0; i < opts.dirtyCells.length; i++) {
          const idx = opts.dirtyCells[i];
          if (!validCell(idx)) continue;
          dirtyCell(idx);
          if (opts.includePeers || (nextState?.grid ? (nextState.grid[idx] | 0) : 0) !== prevGrid[idx]) markPeers(idx);
        }
      }
      const g = nextState?.grid, mn = nextState?.manualNotes, sm = nextState?.smudges;
      for (let i = 0; i < CELL_COUNT; i++) {
        const gVal = g ? (g[i] | 0) : 0, nVal = mn ? (mn[i] & 0x1ff) : 0, sVal = sm ? (sm[i] | 0) : 0;
        if (gVal !== prevGrid[i]) { dirtyCell(i); markPeers(i); }
        else if (nVal !== prevManualNotes[i] || sVal !== prevSmudges[i] || resolveCellSurfaceKey(i) !== prevSurfaceKeys[i]) dirtyCell(i);
      }
      const pending = offscreenCaches.consumeDirtyCells(dirtyScratch);
      if (pending === null) rebuildSettledCache();
      else if (pending.length) {
        repaintCells(pending);
        for (let i = 0; i < pending.length; i++) snapshotCell(pending[i], g, mn, sm);
      }
      prevSelectedCell = nextSel;
    } else {
      rebuildSettledCache(); lastSettledKey = nextSettledKey;
    }
    renderAt(opts.clockMs ?? rig.animClockMs);
  }

  function setForcedColorsPalette(paletteOverride) {
    forcedColorsPalette = paletteOverride || null;
    cachedColors = null; cachedColorsKey = '';
    if (metrics && boardState) { lastSettledKey = ''; setBoardState(boardState); }
  }

  function enqueueStroke(cellIdx, digit, startMs, opts = {}) {
    if (!metrics || !boardState) return;
    if (rig.reducedMotion) { repaintCell(cellIdx); renderAt(startMs); return; }
    for (let i = 0; i < STROKE_POOL_SIZE; i++) if (strokePool[i].active && strokePool[i].cell === cellIdx) { strokePool[i].active = false; repaintCell(cellIdx); }
    const target = allocBakeSlot(strokePool), style = selectGlyphHandStyle(boardState.puzzleInstanceId || 'issue', cellIdx, digit);
    Object.assign(target, {
      active: true, cell: cellIdx, digit, variant: style.variant, cantRad: style.cantRad, startMs,
      durationMs: getEffectiveDurationMs(digit, opts), isFinal81st: Boolean(opts.isFinal81st),
      cascadeStreak: opts.cascadeStreak || 0, interInputMs: opts.interInputMs ?? 999, seq: ++seqCounter,
    });
    Object.assign(handState, { mode: 'nib', cell: cellIdx, digit, variant: style.variant, startMs, durationMs: target.durationMs, flickStartMs: -1 });
    repaintCell(cellIdx);
    if (!opts.noStartLoop) startLoop();
  }

  function enqueueNote(cellIdx, digit, removing, startMs, opts = {}) {
    if (!metrics || !boardState) return;
    if (rig.reducedMotion) { repaintCell(cellIdx); renderAt(startMs); return; }
    for (let i = 0; i < NOTE_POOL_SIZE; i++) if (notePool[i].active && notePool[i].cell === cellIdx && notePool[i].digit === digit) notePool[i].active = false;
    Object.assign(allocBakeSlot(notePool), {
      active: true, cell: cellIdx, digit, variant: (cellIdx + digit) % NOTE_VARIANT_COUNT,
      removing: Boolean(removing), startMs, durationMs: removing ? 65 : (NOTE_DURATIONS_MS[digit] || 95), seq: ++seqCounter,
    });
    repaintCell(cellIdx);
    if (!opts.noStartLoop) startLoop();
  }

  function triggerErase(cells, startMs, opts = {}) {
    if (!metrics || !boardState) return;
    const cellList = Array.isArray(cells) ? cells : (Number.isInteger(cells) && validCell(cells) ? [cells] : []);
    if (!cellList.length) return;
    const isArgObj = typeof startMs === 'object' || typeof startMs === 'boolean' || startMs === undefined;
    const start = isArgObj ? rig.animClockMs : startMs, optArg = isArgObj ? (startMs ?? {}) : opts;
    const resolvedOpts = typeof optArg === 'boolean' ? { noteOnly: optArg } : (optArg || {}), noteOnly = Boolean(resolvedOpts.noteOnly);

    for (let ci = 0; ci < cellList.length; ci++) {
      const idx = cellList[ci];
      for (const p of writePools) for (let i = 0; i < p.length; i++) if (p[i].active && p[i].cell === idx) p[i].active = false;
      if (handState.mode === 'nib' && handState.cell === idx) hideNib();
    }
    if (rig.reducedMotion || cellList.length > 3) { repaintCells(cellList); renderAt(start); return; }

    const c = metrics.cellCss, isMob = c < 42, perCellCrumbs = isMob ? 4 : 6, maxRadius = (isMob ? 0.52 : 0.62) * c;
    Object.assign(handState, { mode: 'eraser', cell: cellList[0], startMs: start, durationMs: ERASER_DURATION_MS, eraserCount: cellList.length });
    handState.eraserDigits[0] = handState.eraserDigits[1] = handState.eraserDigits[2] = 0;
    const pd = resolvedOpts.prevDigits;
    for (let i = 0; i < cellList.length; i++) {
      const idx = cellList[i];
      handState.eraserCells[i] = idx;
      if (!noteOnly) {
        const expD = Array.isArray(pd) ? (pd[i] | 0) : (pd && typeof pd === 'object' ? (pd[idx] | 0) : (i === 0 && resolvedOpts.prevDigit != null ? (resolvedOpts.prevDigit | 0) : 0));
        const fbD = (boardState.givens && (boardState.givens[idx] | 0) !== 0) ? 0 : (prevGrid[idx] | 0);
        const d = expD >= 1 && expD <= 9 ? expD : fbD;
        handState.eraserDigits[i] = d >= 1 && d <= 9 ? d : 0;
      }
    }
    let activeNow = crumbPool.filter((cr) => cr.active).length;
    for (let ci = 0; ci < cellList.length; ci++) {
      const idx = cellList[ci], ox = cellX(idx) + c * 0.5, oy = cellY(idx) + c * 0.5, rng = createRng(`hsg-sudoku|crumbs|${idx}|${M.floor(start)}`);
      for (let k = 0; k < perCellCrumbs && activeNow < CRUMB_SOFT_CAP; k++) {
        const slot = crumbPool.find((cr) => !cr.active);
        if (!slot) break;
        const ang = (k / perCellCrumbs) * PI2 + (rng.next() - 0.5) * 0.55;
        Object.assign(slot, { active: true, ox, oy, dirX: M.cos(ang), dirY: M.sin(ang), maxDist: maxRadius * (0.45 + rng.next() * 0.55), size: isMob ? 1.5 + rng.next() * 0.9 : 2.2 + rng.next() * 1.4, startMs: start, rot: rng.next() * M.PI });
        activeNow++;
      }
    }
    repaintCells(cellList);
    if (!resolvedOpts.noStartLoop) startLoop();
  }

  function triggerGivenRefusal(cellIdx, startMs, opts = {}) {
    if (!metrics || !validCell(cellIdx) || (boardState?.givens && (boardState.givens[cellIdx] | 0) === 0)) return false;
    Object.assign(refusalState, { active: true, cell: cellIdx, startMs });
    if (!opts.noStartLoop) startLoop();
    return true;
  }

  function triggerBlockingPeerPulse(cells, startMs = rig.animClockMs, opts = {}) {
    if (!metrics || !cells?.length || rig.pureNewsprint) return false;
    const count = M.min(peerPulseState.cells.length, cells.length);
    for (let i = 0; i < count; i++) peerPulseState.cells[i] = cells[i] | 0;
    Object.assign(peerPulseState, { count, startMs, durationMs: opts.durationMs || PEER_PULSE_DURATION_MS, active: true });
    if (!opts.noStartLoop) startLoop();
    return true;
  }

  function triggerSweep(kind, houseIndex, startMs, opts = {}) {
    Object.assign(pickFreeOrFirst(sweepPool), { active: true, kind, houseIndex, startMs, durationMs: opts.durationMs || SWEEP_DURS[kind] || HOUSE_SWEEP_DURATION_MS, alphaScale: opts.alphaScale ?? 1 });
    if (!opts.noStartLoop) startLoop();
  }

  function cancelSweep(kind) {
    let hit = false;
    for (let i = 0; i < sweepPool.length; i++) if (sweepPool[i].active && (!kind || sweepPool[i].kind === kind)) { sweepPool[i].active = false; hit = true; }
    if (hit && !hasActiveVisuals()) { stopLoop(); renderAt(rig.animClockMs); }
    return hit;
  }

  function triggerVeinArc(cellA, cellB, kind, startMs, opts = {}) {
    if (CELL_ROW[cellA] === CELL_ROW[cellB] || CELL_COL[cellA] === CELL_COL[cellB]) return false;
    const slot = veinArcPool.find(a => a.active && a.cellA === cellA && a.cellB === cellB)
      || veinArcPool.find(a => !a.active) || veinArcPool.reduce((a, b) => a.seq < b.seq ? a : b);
    Object.assign(slot, { active: true, seq: ++seqCounter, cellA, cellB, digit: opts.digit ?? boardState?.grid?.[cellA], kind: kind || 'conflict', startMs });
    if (!opts.noStartLoop) startLoop();
    return true;
  }

  function triggerVictoryStamp(startMs, label = 'EXTRA! SOLVED', opts = {}) {
    cancelSweep();
    Object.assign(victoryState, { active: !rig.reducedMotion, startMs, label });
    if (victoryState.active) { ensureVictoryStampCanvas(); if (!opts.noStartLoop) startLoop(); }
    else renderAt(startMs);
  }

  function getVictoryStampRect() {
    if (!metrics) return null;
    const wCss = M.min(STAMP_MAX_CSS_W, M.round(0.68 * metrics.boardPx)), hCss = M.min(STAMP_MAX_CSS_H, M.round(wCss * 0.34));
    return { x: (metrics.boardPx - wCss) / 2 + 6, y: (metrics.boardPx - hCss) / 2 + 6, width: wCss - 12, height: hCss - 12, font: M.max(13, M.round(hCss * 0.31)), angleDeg: -7, boardOriginX: metrics.boardOriginX, boardOriginY: metrics.boardOriginY };
  }

  function flushToSettled() {
    stopLoop();
    const dirty = [];
    for (const p of writePools) for (let i = 0; i < p.length; i++) if (p[i].active) { dirty.push(p[i].cell); p[i].active = false; }
    clearEphemeralPools();
    if (victoryState.active && (rig.reducedMotion || (rig.animClockMs - victoryState.startMs) >= 1250)) victoryState.active = false;
    if (dirty.length) repaintCells(dirty);
    renderAt(rig.animClockMs);
  }

  function abortAllPools() {
    stopLoop();
    for (const p of writePools) for (let i = 0; i < p.length; i++) p[i].active = false;
    clearEphemeralPools(); victoryState.active = false; evictVictoryStamp(); stats.activeAnimations = 0;
  }

  function perfStats() {
    updateVramStats();
    return { ...stats, maxFullBoardBuffers: BUDGETS.maxFullBoardBuffers, rAFActive, poolWatermarks: { ...stats.poolWatermarks }, materialCaches: offscreenCaches.getMetrics() };
  }

  function dispose() {
    disposed = true; detachOldStandardFontWatch(); abortAllPools(); evictSettled(); evictCanvas(boardCanvas); offscreenCaches.dispose(); updateVramStats();
  }

  return {
    boardCanvas, setLayout, setBoardState, setForcedColorsPalette,
    markCellDirty: dirtyCell, markCellsDirty: (cs) => offscreenCaches.markCellsDirty(cs),
    releaseBuffers, repaintCell, repaintCells, rebuildSettledCache, notifyFontLoaded, renderAt,
    enqueueStroke, enqueueNote, triggerErase, triggerGivenRefusal,
    triggerBlockingPeerPulse, triggerPeerPulse: triggerBlockingPeerPulse,
    triggerSweep, cancelSweep, triggerVeinArc, triggerVictoryStamp,
    settleVictoryToRibbon: () => { victoryState.active = false; evictVictoryStamp(); renderAt(rig.animClockMs); },
    getVictoryStampRect, flushToSettled, abortAllPools, isIdle: () => !hasActiveVisuals(), perfStats, dispose,
    checkContext, contextLoss: () => ({ lost: ctxLost, recoveries: ctxRecoveries, settled: !!settledCanvas }),
  };
}
