// Layer 5: Render-on-Demand 2-Buffer Broadsheet Canvas Engine for Central Avenue Sudoku.
// Enforces:
//   - Strict 2 full-board buffer cap (visible boardCanvas + unified settledBoardCache; explicit w=h=0 eviction)
//   - 0 Hz idle rAF sleep (perfStats().rAFActive === false at rest; 0 shadowBlur; <= 35 peak active draws)
//   - Exact WF-6 Section 3.1 zero-overlap 33-62px sub-cell coordinates (Focus, intact M_alpha,
//     Vein-aware Hint [ ], 0.39*c Conflict oval + '//', outer-right P-F01 Proofread '^' caret)
//   - Single-polygon Bezier graphite ribbons (Float32Array(256) scratch, zero per-frame allocs),
//     1 composite M_alpha Vein focus Path2D, Col-8/Row-0 nib tuck (<16px bleed),
//     24-slot planar-friction crumb ring buffer, 1-draw Zone-D sweeps, porous -7-deg press stamp.
// Strictly imports Layer <= 5 modules only (downward-only acyclic DAG, inline.mjs safe).

import {
  BUDGETS,
  DPR_LOD_RULES,
  MATERIAL_CONFIG,
  computeRadialGeometry,
  getPalette,
} from '../core/config.js';
import { createRng } from '../core/prng.js';
import { rigContext } from '../core/rig-context.js';
import {
  BOARD_SIZE,
  CELL_BOX,
  CELL_COL,
  CELL_COUNT,
  CELL_ROW,
  HOUSES,
  IS_VEIN_CELL,
  M_ALPHA_CELLS_SORTED,
  M_ALPHA_CENTER_CELL,
  PEERS_CLASSIC,
  PEERS_VEIN,
  VEIN_HOUSE_INDEX,
  isVeinMode,
} from '../core/houses.js';
import {
  NOTE_MICRO_SKELETONS,
  NOTE_VARIANT_COUNT,
  buildStrokeRibbonPolygon,
  computeNoteSlotRect,
  evalStrokePose,
  getEffectiveDurationMs,
  getPlayerGlyphRig,
  selectGlyphHandStyle,
} from './glyph-rigs.js';
import {
  GIVEN_SERIF_STACK,
  NIB_GRIP_ANGLE_RAD,
  createOffscreenCaches,
  estimateCanvasBytes,
  evictCanvas,
  getBoxGrainTransform,
  getSmudgeStyle,
  getSurfaceGrainAlpha,
  resolveMicroNoteStrokeWidth,
} from './offscreen-cache.js';

export const STROKE_POOL_SIZE = 8;
export const NOTE_POOL_SIZE = 12;
export const CRUMB_POOL_SIZE = 24;
export const CRUMB_SOFT_CAP = 18;
export const SWEEP_POOL_SIZE = 4;
export const VEIN_ARC_POOL_SIZE = 2;
export const STAMP_MAX_CSS_W = 312;
export const STAMP_MAX_CSS_H = 112;
export const STAMP_CANVAS_MAX_PX_W = 384;
export const STAMP_CANVAS_MAX_PX_H = 180; // 384*180*4 = 276,480 B <= 280 KB transient cap
export const STANDARD_REFUSAL_MS = 70;
export const ERASER_DURATION_MS = 165;
export const HOUSE_SWEEP_DURATION_MS = 300;
export const VEIN_RIPPLE_DURATION_MS = 460;
export const RUNG4_PULSE_DURATION_MS = 460;
export const CLEAN_PROOFREAD_DURATION_MS = 240;
export const VEIN_ARC_DURATION_MS = 350;
export const CRUMB_TTL_MS = 260;
export const PEER_PULSE_DURATION_MS = 220;

const RUNG4_RINGS = Object.freeze([
  Object.freeze([40]),
  Object.freeze([33, 47, 14, 66]),
  Object.freeze([25, 55, 10, 70]),
]);
const RUNG4_RING_WINDOWS = Object.freeze([
  Object.freeze([0.00, 0.56]),
  Object.freeze([0.18, 0.78]),
  Object.freeze([0.36, 1.00]),
]);
const VEIN_BUCKET_ALPHAS = Object.freeze([0.35, 0.70, 1.0]);

function evalEraserDigitFadeAlpha(p) {
  if (p < 0 || p >= 2 / 3) return 0;
  if (p < 1 / 3) return 1.0 - 0.50 * (p * 3);
  return 0.50 - 0.40 * ((p - 1 / 3) * 3);
}

const CELL_DIGIT_BIT = new Uint16Array(10);
for (let d = 1; d <= 9; d++) CELL_DIGIT_BIT[d] = 1 << (d - 1);

function defaultCreateCanvas(width, height) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  throw new Error('broadsheet-canvas requires document.createElement or opts.createCanvas');
}

// Edge-matched Focus Ring outsets (WF-6 Section 3.1: 0.0px board overhang, >= +0.25px clear of neighbor M_alpha).
export function computeFocusEdgeOutsets(row, col, radial, lineWidths = { outer: 2, box: 2, hairline: 1 }) {
  const maxBox = radial.focusBoxOut;
  const hair = radial.focusHairOut;
  const left = col === 0
    ? Math.min(maxBox, lineWidths.outer)
    : ((col === 3 || col === 6) ? Math.min(maxBox, lineWidths.box) : hair);
  const right = col === 8
    ? Math.min(maxBox, lineWidths.outer)
    : ((col === 2 || col === 5) ? Math.min(maxBox, lineWidths.box) : hair);
  const top = row === 0
    ? Math.min(maxBox, lineWidths.outer)
    : ((row === 3 || row === 6) ? Math.min(maxBox, lineWidths.box) : hair);
  const bottom = row === 8
    ? Math.min(maxBox, lineWidths.outer)
    : ((row === 2 || row === 5) ? Math.min(maxBox, lineWidths.box) : hair);
  return { left, right, top, bottom, haloEnd: radial.haloEnd };
}

// Calibrated M_alpha rim LOD & High-Contrast cell-size gating (W6-S4-03 / CD-WF6-04):
//   - HC solid fill stays strictly inside m_out on c < 42px (0.0px inward expansion)
//   - HC +0.35px stroke boost is gated strictly to c >= 42px
export function computeMAlphaRimStyle(cellCss, effectiveDpr = 2, highContrast = false) {
  const g = computeRadialGeometry(cellCss);
  const rimBand = g.mOut - g.haloEnd;
  if (highContrast) {
    const boost = g.hcMAlphaBoost; // 0.0 for c < 42, 0.35 for c >= 42
    return {
      mode: 'hc_solid',
      outerInset: g.haloEnd,
      innerBound: g.mOut + boost,
      bandWidth: rimBand + boost,
      hcBoostPx: boost,
      bevel: g.bevel,
      intactWalls: true,
    };
  }
  if (cellCss < 42 || effectiveDpr < 1.5) {
    return {
      mode: 'single',
      outerInset: g.haloEnd,
      innerBound: g.mOut,
      bandWidth: Math.min(DPR_LOD_RULES.radial.mAlphaDpr1SingleStrokePx, rimBand),
      hcBoostPx: 0,
      bevel: g.bevel,
      intactWalls: true,
    };
  }
  return {
    mode: 'double',
    outerInset: g.haloEnd,
    innerBound: g.mOut,
    outerW: 0.55,
    innerW: 0.35,
    bandWidth: rimBand,
    hcBoostPx: 0,
    bevel: g.bevel,
    intactWalls: true,
  };
}

// Single-source sub-cell mark coordinates across c in [33..62] (WF-6 Section 3.1).
export function computeSubCellMarksGeometry(cellCss, opts = {}) {
  const g = computeRadialGeometry(cellCss);
  const c = g.cellCss;
  const isVein = Boolean(opts.isVein);
  const hintOuter = isVein ? g.hintVeinOuter : g.hintClassicOuter;
  const hintInner = isVein ? g.hintVeinInner : g.hintClassicInner;
  const hintStrokeW = Math.max(0.75, hintInner - hintOuter);
  const notchY0 = g.mOut + 1.0;
  const notchY1 = notchY0 + 2.4;

  // Center-hub (4,4) outer corner-pocket miter triangles strictly outside chamfer hypotenuse (CD-WF3-02).
  const pocketOrigin = g.haloEnd + 0.15;
  const pocketLeg = Math.max(1.2, g.bevel - 0.75);

  // Proofread caret top-right double-hatch strictly gated to c >= 42 where outer pocket stays well clear of 0.39*c oval.
  const hasDoubleHatch = c >= 42;
  const hatchX0 = g.proofreadPeakX + g.proofreadHalfW * 0.30;
  const hatchX1 = g.proofreadPeakX + g.proofreadHalfW * 0.95;
  const hatchY0 = g.proofreadPeakY + g.proofreadLegH + 1.1;
  const hatchY1 = hatchY0 + 1.5;

  return {
    cellCss: c,
    radial: g,
    mAlpha: {
      haloEnd: g.haloEnd,
      mOut: g.mOut,
      bevel: g.bevel,
      rimBand: g.mOut - g.haloEnd,
      pocketOrigin,
      pocketLeg,
      intactWalls: true,
    },
    hintBrackets: {
      outer: hintOuter,
      inner: hintInner,
      strokeW: hintStrokeW,
      xLeftCenter: hintOuter + hintStrokeW * 0.5,
      xRightCenter: c - hintOuter - hintStrokeW * 0.5,
      yTop: c * 0.18,
      yBot: c * 0.82,
      armLen: Math.max(1.5, hintStrokeW * 1.4),
    },
    conflict: {
      cx: c * 0.5,
      cy: c * 0.5,
      rx: g.conflictRadius,
      ry: g.conflictRadius,
      strokeW: g.conflictStrokeW,
      notchLeftX: c * 0.5 - 1.4,
      notchRightX: c * 0.5 + 1.4,
      notchY0,
      notchY1,
    },
    proofread: {
      peakX: g.proofreadPeakX,
      peakY: g.proofreadPeakY,
      halfW: g.proofreadHalfW,
      legH: g.proofreadLegH,
      strokeW: g.proofreadStrokeW,
      leftEdge: g.proofreadLeftEdge,
      rightEdge: g.proofreadRightEdge,
      hasDoubleHatch,
      hatchX0,
      hatchX1,
      hatchY0,
      hatchY1,
    },
  };
}

// WF-6 Section 3.5: Col-8 & Row-0 gliding pencil nib edge tuck when availBleedPx < 16px.
export function computeNibTuckParams(cellRow, cellCol, metrics) {
  const thresh = DPR_LOD_RULES.radial.nibEdgeTuckThresholdPx; // 16
  const tuckRight = cellCol === 8 && (metrics.rightBleedPx ?? 20) < thresh;
  const tuckTop = cellRow === 0 && (metrics.topBleedPx ?? 20) < thresh;
  const tucked = tuckRight || tuckTop;
  return {
    tucked,
    tuckRight,
    tuckTop,
    scale: tucked ? 0.85 : 1.0,
    flickExcursionPx: tucked ? 1.5 : 4.5,
    baseAlpha: 0.72,
    edgeFeatherAlpha: tucked ? 0.45 : 0.72,
    featherEdgePx: 6,
  };
}

// CD-WF4-05: Strict 90-deg planar desk friction D(dt) = D_max*(1 - exp(-15*dt)) (zero downward screen-Y gravity).
export function evalCrumbDisplacement(elapsedMs, maxDistPx) {
  const tSec = Math.max(0, Number(elapsedMs) || 0) / 1000;
  return maxDistPx * (1 - Math.exp(-15 * tSec));
}

export function evalCrumbAlpha(elapsedMs, baseAlpha = 0.90) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  if (t >= CRUMB_TTL_MS) return 0;
  if (t <= 160) return baseAlpha;
  return baseAlpha * (1 - (t - 160) / (CRUMB_TTL_MS - 160));
}

// WF-4 Section 1C + WF-5 Section 4B + Ruling 15:
// Deterministic 'EXTRA! SOLVED' press-stamp timeline (t=275ms platen contact, 0.0px board shift,
// t=1010..1249ms DOM FLIP handoff, t>=1250ms settled DOM Post-Solve ribbon — zero duplicate stamps).
export function evalVictoryStampPose(elapsedMs, reducedMotion = false) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  const mk = (visible, phase, scaleX, scaleY, alpha, shadowOffsetPx, outerSealAlpha, impactContact) => ({
    visible, phase, scaleX, scaleY, alpha, angleDeg: -7, shadowOffsetPx, outerSealAlpha, impactContact, boardShiftY: 0,
  });
  if (reducedMotion) return mk(false, 'settled', 1, 1, 0, 0, 0, t >= 0);
  if (t < 175) return mk(false, 'final_stroke', 1.28, 1.28, 0, 4, 0, false);
  if (t < 220) return mk(false, 'breath', 1.28, 1.28, 0, 4, (t - 175) / 45, false);
  if (t < 275) {
    const p = (t - 220) / 55;
    const ease = p * p * p; // easeInCubic
    const s = 1.28 - 0.32 * ease;
    return mk(true, 'drop', s, s, Math.min(1, 0.35 + 0.65 * ease), 4 * (1 - ease), 1, false);
  }
  if (t < 305) return mk(true, 'platen_contact', 1.02, 0.94, 1, 0, 1, true);
  if (t < 360) {
    const p = (t - 305) / 55;
    return mk(true, 'release', 1.02 - 0.02 * p, 0.94 + 0.06 * p, 1, 0, 1, false);
  }
  if (t < 1010) return mk(true, 'hold', 1, 1, 1, 0, 1, false);
  if (t < 1250) return mk(false, 'flip_handoff', 1, 1, 0, 0, 1, false);
  return mk(false, 'settled', 1, 1, 0, 0, 0, false);
}

// W6-S4-10: Reduced-Motion Given-Refusal 1.5px neutral horizontal press-lock base bar geometry.
// Strictly clears Focus Ring inner halo [0..haloEnd] AND intact M_alpha rim [haloEnd..innerBound] (+45-deg chamfers).
export function computeRmRefusalBarRect(cellCss, opts = {}) {
  const g = computeRadialGeometry(cellCss);
  const c = g.cellCss;
  const height = MATERIAL_CONFIG.rmRefusalBarHeightPx; // 1.5px
  const isVein = Boolean(opts.isVein);
  if (isVein) {
    const rim = computeMAlphaRimStyle(c, opts.effectiveDpr ?? 2, Boolean(opts.highContrast));
    const clipInset = rim.innerBound;
    const clipBevel = Math.max(1.5, rim.bevel - rim.bandWidth * 0.4);
    const xInset = clipInset + rim.bevel;
    return {
      x: xInset,
      y: c - clipInset - 0.35 - height,
      width: Math.max(6, c - 2 * xInset),
      height,
      clipInset,
      clipBevel,
      isVein: true,
    };
  }
  const xInset = g.haloEnd + 1.0;
  return {
    x: xInset,
    y: c - g.haloEnd - height,
    width: Math.max(8, c - 2 * xInset),
    height,
    clipInset: g.haloEnd,
    clipBevel: 0,
    isVein: false,
  };
}

// WF-4 Section 1C + W6-S4-10: 70ms standard asymmetric cast-lead horizontal jam (<= +-1.5px, dy=0),
// or 180ms Reduced-Motion Night #38312B / Day #EFE5CF interior fill + 1.5px neutral press-lock base bar (0px shake).
export function evalGivenRefusalPose(elapsedMs, reducedMotion = false) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  const mk = (active, dx, tintAlpha, showBaseBar, durationMs) => ({
    active, done: !active, dx, dy: 0, tintAlpha, showBaseBar,
    barHeightPx: showBaseBar ? MATERIAL_CONFIG.rmRefusalBarHeightPx : 0, durationMs,
  });
  if (reducedMotion) {
    const dur = MATERIAL_CONFIG.rmRefusalDurationMs; // 180 ms
    const active = t < dur;
    return mk(active, 0, active ? 1 : 0, active, dur);
  }
  if (t >= STANDARD_REFUSAL_MS) return mk(false, 0, 0, false, STANDARD_REFUSAL_MS);
  let dx = 0;
  if (t < 14) { const p = t / 14; dx = -1.5 * (1 - (1 - p) * (1 - p)); }
  else if (t < 32) dx = -1.5 + 2.5 * ((t - 14) / 18);
  else if (t < 50) dx = 1.0 - 1.35 * ((t - 32) / 18);
  else dx = -0.35 * (1 - (t - 50) / 20);
  return mk(true, dx, 0, false, STANDARD_REFUSAL_MS);
}

function appendChamferSubpath(target, ox, oy, c, inset, bevel) {
  const x0 = ox + inset;
  const y0 = oy + inset;
  const x1 = ox + c - inset;
  const y1 = oy + c - inset;
  const b = bevel;
  target.moveTo(x0 + b, y0);
  target.lineTo(x1 - b, y0);
  target.lineTo(x1, y0 + b);
  target.lineTo(x1, y1 - b);
  target.lineTo(x1 - b, y1);
  target.lineTo(x0 + b, y1);
  target.lineTo(x0, y1 - b);
  target.lineTo(x0, y0 + b);
  target.closePath();
}

function isCanvasHiddenInDom(canvas) {
  if (!canvas) return false;
  if (canvas.hidden) return true;
  if (typeof canvas.closest === 'function') {
    try { return Boolean(canvas.closest('[hidden]')); } catch { return false; }
  }
  return false;
}

function isBoardSolved(st) {
  return Boolean(st && (st.solved || st.deskPhase === 'SOLVED_SUMMARY' || st.phase === 'SOLVED_SUMMARY'));
}

function createZeroGcPool(size, factory) {
  const items = new Array(size);
  for (let i = 0; i < size; i++) items[i] = factory(i);
  return items;
}

export function createBroadsheetCanvas(options = {}) {
  const createCanvas = typeof options.createCanvas === 'function' ? options.createCanvas : defaultCreateCanvas;
  const rig = options.rigContext || rigContext;
  const requestFrameFn = options.requestAnimationFrame
    || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
  const cancelFrameFn = options.cancelAnimationFrame
    || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
  const nowFn = typeof options.nowFn === 'function'
    ? options.nowFn
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

  // Strict 2 full-board buffers max (CD-WF3-07) with W6-S6-07 lazy Desk allocation:
  //   Buffer 1: boardCanvas (visible display surface, pointer-events: none)
  //   Buffer 2: settledBoardCache (unified offscreen settled board cache)
  const boardCanvas = options.canvas || createCanvas(1, 1);
  if (boardCanvas && boardCanvas.style) {
    boardCanvas.style.pointerEvents = 'none';
  }
  if (boardCanvas && typeof boardCanvas.setAttribute === 'function') {
    boardCanvas.setAttribute('aria-hidden', 'true');
  }
  // W6-S6-07: Zero default 300x150 HTML canvas VRAM while sitting idle on Cold Cover
  if ((options.canvas && isCanvasHiddenInDom(boardCanvas)) || options.lazyBuffers) {
    boardCanvas.width = 0;
    boardCanvas.height = 0;
  }
  const boardCtx = boardCanvas.getContext('2d');

  let settledCanvas = null;
  let settledCtx = null;
  let settledDpr = 1;
  let disposed = false;
  let fontWatcherAttached = false;
  let fontLoadedApplied = false;
  let fontDoneHandler = null;

  // Victory-only transient stamp canvas (<= 384x180, <= 280 KB VRAM; freed via w=h=0 on reset/newGame/dispose).
  let stampCanvas = null;
  let stampKey = '';
  let stampCssW = 0;
  let stampCssH = 0;

  // L3 material micro-caches (rag tile, smudge atlas, 18-glyph micro-note strip, nib sprite, optical Given offset).
  const offscreenCaches = createOffscreenCaches({ createCanvas });

  // Cached composite Path2D for all 9 M_alpha Vein focus rims (9 draws -> 1 draw, CD-WF4-06).
  let veinFocusCompositePath = null;
  let veinFocusPathKey = '';

  // Pre-allocated Float32Array(256) ribbon scratch (0 heap allocs/frame, CD-WF4-01).
  const ribbonScratch = new Float32Array(256);

  // Pre-allocated M-08 animation & VFX ring buffers (0 per-frame heap allocations).
  const strokePool = createZeroGcPool(STROKE_POOL_SIZE, () => ({
    active: false,
    cell: -1,
    digit: 0,
    variant: 0,
    cantRad: 0,
    startMs: 0,
    durationMs: 190,
    isFinal81st: false,
    cascadeStreak: 0,
    interInputMs: 999,
    seq: 0,
  }));

  const notePool = createZeroGcPool(NOTE_POOL_SIZE, () => ({
    active: false,
    cell: -1,
    digit: 0,
    variant: 0,
    removing: false,
    startMs: 0,
    durationMs: 95,
    seq: 0,
  }));

  const crumbPool = createZeroGcPool(CRUMB_POOL_SIZE, () => ({
    active: false,
    ox: 0,
    oy: 0,
    dirX: 0,
    dirY: 0,
    maxDist: 0,
    size: 2,
    startMs: 0,
    rot: 0,
  }));

  const sweepPool = createZeroGcPool(SWEEP_POOL_SIZE, () => ({
    active: false,
    kind: 'house', // 'house' | 'vein9' | 'clean_proofread' | 'rung4'
    houseIndex: -1,
    startMs: 0,
    durationMs: HOUSE_SWEEP_DURATION_MS,
    alphaScale: 1.0,
  }));

  const veinArcPool = createZeroGcPool(VEIN_ARC_POOL_SIZE, () => ({
    active: false,
    cellA: -1,
    cellB: -1,
    kind: 'conflict', // 'conflict' | 'hint'
    startMs: 0,
    durationMs: VEIN_ARC_DURATION_MS,
  }));

  // ONE atomic first-person hand (mutually exclusive nib vs. eraser) + single refusal + victory stamp state.
  const handState = {
    mode: 'hidden', // 'hidden' | 'nib' | 'eraser'
    cell: -1,
    digit: 0,
    variant: 0,
    startMs: 0,
    durationMs: 190,
    flickStartMs: -1,
    flickX: 0,
    flickY: 0,
    flickRow: 0,
    flickCol: 0,
    eraserCells: [-1, -1, -1],
    eraserDigits: [0, 0, 0],
    eraserCount: 0,
  };

  const refusalState = {
    active: false,
    cell: -1,
    startMs: 0,
  };

  const victoryState = {
    active: false,
    startMs: 0,
    label: 'EXTRA! SOLVED',
  };

  // CD-WF6-15: 220ms blocking-peer pulse state (0 heap allocs/frame, suppressed in Pure Newsprint)
  const peerPulseState = {
    active: false,
    cells: new Int8Array(8),
    count: 0,
    startMs: 0,
    durationMs: PEER_PULSE_DURATION_MS,
  };

  // Board & render snapshot state
  let metrics = null;
  let boardState = null;
  let forcedColorsPalette = null;
  let lastBufferKey = '';
  let lastSettledKey = '';
  let seqCounter = 0;
  const prevGrid = new Uint8Array(CELL_COUNT);
  const prevManualNotes = new Uint16Array(CELL_COUNT);
  const prevSmudges = new Uint8Array(CELL_COUNT);
  const prevSurfaceKeys = new Array(CELL_COUNT).fill('');
  const dirtyScratch = [];
  function syncPrevSnapshots(state) {
    if (!state) {
      prevGrid.fill(0);
      prevManualNotes.fill(0);
      prevSmudges.fill(0);
      prevSurfaceKeys.fill('');
      return;
    }
    const g = state.grid;
    const mn = state.manualNotes;
    const sm = state.smudges;
    for (let i = 0; i < CELL_COUNT; i++) {
      prevGrid[i] = g ? (g[i] | 0) : 0;
      prevManualNotes[i] = mn ? (mn[i] & 0x1ff) : 0;
      prevSmudges[i] = sm ? (sm[i] | 0) : 0;
      prevSurfaceKeys[i] = resolveCellSurfaceKey(i);
    }
  }

  // Render-on-Demand rAF loop state (0 Hz idle sleep!)
  let rafId = null;
  let rAFActive = false;
  let lastClockMs = 0;

  // Performance telemetry (exposed via perfStats())
  const stats = {
    fullBoardBuffers: 2,
    rAFActive: false,
    canvasBackingBytes: 0,
    microAtlasBytes: 0,
    totalVramBytes: 0,
    settledCacheRebuilds: 0,
    dirtyCellRepaints: 0,
    lastFrameDrawCalls: 0,
    peakFrameDrawCalls: 0,
    shadowBlurCalls: 0,
    bufferEvictions: 0,
    activeAnimations: 0,
    poolWatermarks: { strokes: 0, notes: 0, crumbs: 0, sweeps: 0, arcs: 0 },
  };

  // Lightweight per-frame draw-call counter wrapper on boardCtx
  let frameDrawCalls = 0;
  function countDraw(n = 1) {
    frameDrawCalls += n;
  }

  function resolveColors() {
    const pal = getPalette(rig.theme);
    const hc = rig.highContrast;
    const fc = rig.forcedColors && forcedColorsPalette ? forcedColorsPalette : null;
    const s = pal.surfaces, f = pal.foregrounds, a = pal.accents, h = pal.highContrast;
    const pick = (k, d) => fc?.[k] || d;
    return {
      pal,
      surfaces: fc ? {
        cell_bg: pick('cell_bg', s.cell_bg), cell_hint_spot: pick('cell_hint_spot', s.cell_hint_spot),
        cell_vein: pick('cell_vein', s.cell_vein), cell_peer: pick('cell_peer', s.cell_peer),
        cell_vein_peer: pick('cell_vein_peer', s.cell_vein_peer), cell_match: pick('cell_match', s.cell_match),
        cell_vein_match: pick('cell_vein_match', s.cell_vein_match), cell_hint_dim: pick('cell_hint_dim', s.cell_hint_dim),
        sheet_bg: pick('sheet_bg', s.sheet_bg),
      } : s,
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
      crumbFill: pick('crumb_fill', a.crumb_fill),
      crumbAlpha: a.crumb_alpha,
      houseSweepInk: pick('house_sweep_ink', a.house_sweep_ink),
      rmRefusalFill: pick('rm_refusal_fill', a.rm_refusal_fill),
      rmRefusalBar: pick('rm_refusal_bar', a.rm_refusal_bar),
    };
  }

  function poseOf(slot, clockMs) {
    return evalStrokePose(slot.digit, slot.variant, Math.max(0, clockMs - slot.startMs), slot);
  }

  function allocBakeSlot(pool) {
    for (let i = 0; i < pool.length; i++) if (!pool[i].active) return pool[i];
    let target = pool[0];
    for (let i = 1; i < pool.length; i++) if (pool[i].seq < target.seq) target = pool[i];
    const evictedCell = target.cell;
    target.active = false;
    repaintCell(evictedCell);
    return target;
  }

  function clearEphemeralPools() {
    for (let i = 0; i < CRUMB_POOL_SIZE; i++) crumbPool[i].active = false;
    for (let i = 0; i < SWEEP_POOL_SIZE; i++) sweepPool[i].active = false;
    for (let i = 0; i < VEIN_ARC_POOL_SIZE; i++) veinArcPool[i].active = false;
    handState.mode = 'hidden';
    handState.flickStartMs = -1;
    handState.eraserDigits[0] = handState.eraserDigits[1] = handState.eraserDigits[2] = 0;
    refusalState.active = false;
    refusalState.cell = -1;
    peerPulseState.active = false;
    peerPulseState.count = 0;
  }

  function drawNibSprite(ctx, nib, wx, wy, targetSize, alpha) {
    const sc = targetSize / nib.cssSize;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(nib.canvas, wx - nib.tipX * sc, wy - nib.tipY * sc, nib.cssSize * sc, nib.cssSize * sc);
    ctx.restore();
    countDraw();
  }

  function updateVramStats() {
    const boardBytes = estimateCanvasBytes(boardCanvas);
    const settledBytes = estimateCanvasBytes(settledCanvas);
    const stampBytes = estimateCanvasBytes(stampCanvas);
    const mat = offscreenCaches.getMetrics();
    stats.fullBoardBuffers = (boardBytes > 0 ? 1 : 0) + (settledBytes > 0 ? 1 : 0);
    stats.canvasBackingBytes = boardBytes + settledBytes + stampBytes;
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
    fontLoadedApplied = true;
    detachOldStandardFontWatch();
    offscreenCaches.invalidateOpticalGiven();
    if (!metrics || !boardState || !settledCanvas) return true;
    const colors = resolveColors();
    offscreenCaches.sync({
      metrics,
      theme: rig.theme,
      highContrast: rig.highContrast,
      noteColor: colors.notesColor,
      extraNoteStrokePx: 0,
    });
    rebuildSettledCache();
    renderAt(lastClockMs);
    return true;
  }

  function attachOldStandardFontWatch() {
    if (fontLoadedApplied || typeof document === 'undefined' || !document.fonts) return;
    if (typeof document.fonts.check === 'function') {
      try {
        if (document.fonts.check('700 24px "Old Standard TT"')) {
          fontLoadedApplied = true;
          detachOldStandardFontWatch();
          return;
        }
      } catch {
        return;
      }
    }
    if (!fontDoneHandler && typeof document.fonts.addEventListener === 'function') {
      fontDoneHandler = () => { applyOldStandardFontRefresh(false); };
      try { document.fonts.addEventListener('loadingdone', fontDoneHandler); } catch {}
    }
    if (!fontWatcherAttached && typeof document.fonts.ready?.then === 'function') {
      fontWatcherAttached = true;
      document.fonts.ready.then(() => {
        if (!applyOldStandardFontRefresh(false)) {
          // Do not permanently latch before vendor/masthead-font.css injects (W6-S6-05)
          fontWatcherAttached = false;
        }
      }).catch(() => { fontWatcherAttached = false; });
    }
  }

  function notifyFontLoaded() {
    if (disposed) return false;
    if (fontLoadedApplied) return true;
    const hasFontApi = typeof document !== 'undefined' && typeof document.fonts?.check === 'function';
    return applyOldStandardFontRefresh(!hasFontApi);
  }

  function ensureBuffers(nextMetrics) {
    metrics = nextMetrics;
    const dpr = metrics.effectiveDpr || 1;
    // Cap settledBoardCache physical side at 1320px (>2.28x Retina on 578px desktop) so 1440@2.5x
    // total VRAM (display + settled + material micro-caches + transient stamp) stays <= 16.5 MB (CD-WF3-07).
    const maxSettledSide = 1320;
    const rawSettledSide = Math.round(metrics.boardPx * dpr);
    const boardPxW = Math.min(maxSettledSide, rawSettledSide);
    const boardPxH = boardPxW;
    settledDpr = boardPxW / Math.max(1, metrics.boardPx);
    const dispPxW = metrics.canvasPixelWidth;
    const dispPxH = metrics.canvasPixelHeight;
    const bufKey = `${dispPxW}x${dispPxH}|${boardPxW}x${boardPxH}|${dpr}`;

    if (bufKey !== lastBufferKey || !settledCanvas || boardCanvas.width !== dispPxW || boardCanvas.height !== dispPxH) {
      if (settledCanvas) {
        evictCanvas(settledCanvas);
        stats.bufferEvictions++;
      }
      boardCanvas.width = dispPxW;
      boardCanvas.height = dispPxH;
      if (boardCanvas.style) {
        boardCanvas.style.width = `${metrics.canvasCssWidth}px`;
        boardCanvas.style.height = `${metrics.canvasCssHeight}px`;
      }
      settledCanvas = createCanvas(boardPxW, boardPxH);
      settledCtx = settledCanvas.getContext('2d');
      lastBufferKey = bufKey;
      lastSettledKey = '';
      veinFocusPathKey = '';
      offscreenCaches.markAllDirty();
    }

    const colors = resolveColors();
    offscreenCaches.sync({
      metrics,
      theme: rig.theme,
      highContrast: rig.highContrast,
      noteColor: colors.notesColor,
      extraNoteStrokePx: 0,
    });
    attachOldStandardFontWatch();
    updateVramStats();
  }

  function buildVeinFocusCompositePath() {
    if (!metrics) return null;
    const style = computeMAlphaRimStyle(metrics.cellCss, metrics.effectiveDpr || 1, rig.highContrast);
    const key = `${metrics.cellCss}|${metrics.boardPx}|${metrics.effectiveDpr}|${style.outerInset}|${style.innerBound}`;
    if (key === veinFocusPathKey && veinFocusCompositePath) return veinFocusCompositePath;
    if (typeof Path2D !== 'function') {
      veinFocusPathKey = key;
      veinFocusCompositePath = null;
      return null;
    }
    const c = metrics.cellCss;
    const centerInset = style.outerInset + (style.innerBound - style.outerInset) * 0.5;
    const path = new Path2D();
    for (let i = 0; i < M_ALPHA_CELLS_SORTED.length; i++) {
      const idx = M_ALPHA_CELLS_SORTED[i];
      const ox = metrics.colX[CELL_COL[idx]];
      const oy = metrics.rowY[CELL_ROW[idx]];
      appendChamferSubpath(path, ox, oy, c, centerInset, style.bevel);
    }
    veinFocusCompositePath = path;
    veinFocusPathKey = key;
    return path;
  }

  // Resolve discrete non-multiplicative cell surface key (WF-2 Section 3 & CD-WF2-01).
  function resolveCellSurfaceKey(cellIdx) {
    if (!boardState) return 'cell_bg';
    const veinOn = isVeinMode(boardState.mode);
    const isVein = veinOn && IS_VEIN_CELL[cellIdx] === 1;

    // Background-only Checkerboard Smart Hint suppression (clears transient peer/match washes on non-involved cells)
    const hint = boardState.activeHint;
    if (hint && hint.stage >= 1 && hint.stage <= 2) {
      const involved = isCellInHintSpotlight(cellIdx, hint);
      if (!involved) return 'cell_hint_dim';
      return 'cell_hint_spot';
    }

    // W6-S1-08: Clear transient peer & match washes when puzzle is solved or in Pure Newsprint
    if (rig.pureNewsprint || isBoardSolved(boardState)) {
      return isVein ? 'cell_vein' : 'cell_bg';
    }

    const sel = boardState.selectedCell ?? -1;
    const selDigit = sel >= 0 && sel < CELL_COUNT ? (boardState.grid[sel] | 0) : 0;
    const matchDigit = (boardState.digitFirstLocked | 0) > 0 ? (boardState.digitFirstLocked | 0) : selDigit;
    const cellDigit = boardState.grid[cellIdx] | 0;

    if (matchDigit > 0 && cellDigit === matchDigit) {
      return isVein ? 'cell_vein_match' : 'cell_match';
    }
    if (sel >= 0 && sel < CELL_COUNT && sel !== cellIdx) {
      const peers = veinOn ? PEERS_VEIN[sel] : PEERS_CLASSIC[sel];
      for (let i = 0; i < peers.length; i++) {
        if (peers[i] === cellIdx) return isVein ? 'cell_vein_peer' : 'cell_peer';
      }
    }
    return isVein ? 'cell_vein' : 'cell_bg';
  }

  function isCellInHintSpotlight(cellIdx, hint) {
    if (!hint) return false;
    // CD-WF6-17: Stage-1 highlights ONLY the target house(s) so it never spoils the answer cell
    if (hint.stage >= 2) {
      if (hint.proofCells && hint.proofCells.includes(cellIdx)) return true;
      if (hint.targetCells && hint.targetCells.includes(cellIdx)) return true;
    }
    if (hint.houses && hint.houses.length > 0) {
      for (let i = 0; i < hint.houses.length; i++) {
        const h = HOUSES[hint.houses[i]];
        if (!h) continue;
        for (let k = 0; k < h.cells.length; k++) {
          if (h.cells[k] === cellIdx) return true;
        }
      }
      return false;
    }
    if (hint.proofCells && hint.proofCells.includes(cellIdx)) return true;
    if (hint.targetCells && hint.targetCells.includes(cellIdx)) return true;
    return false;
  }

  function isCellAnimatingDigit(cellIdx) {
    for (let i = 0; i < STROKE_POOL_SIZE; i++) {
      if (strokePool[i].active && strokePool[i].cell === cellIdx) return true;
    }
    return false;
  }

  function isCellAnimatingNote(cellIdx, digit) {
    for (let i = 0; i < NOTE_POOL_SIZE; i++) {
      const slot = notePool[i];
      if (slot.active && slot.cell === cellIdx && slot.digit === digit) return true;
    }
    return false;
  }

  function drawMAlphaRimOnCtx(ctx, ox, oy, isCenterHub, strokeColor) {
    const g = metrics.radial;
    const c = metrics.cellCss;
    const dpr = metrics.effectiveDpr || 1;
    const style = computeMAlphaRimStyle(c, dpr, rig.highContrast);
    const isNight = rig.theme === 'night_lamp';
    const brassSurvey = isNight ? '#C9A86A' : '#8A6D3B';

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';

    // Intact 4-wall chamfered-octagon rim (CD-WF6-04 / W6-S4-03 / OD-W5-01 geological survey inlay).
    if (style.mode === 'hc_solid') {
      // Solid chamfered-octagon band: strictly inside [haloEnd .. mOut] on c < 42,
      // with +0.35px stroke boost gated strictly to c >= 42.
      ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, style.outerInset, style.bevel);
      appendChamferSubpath(ctx, ox, oy, c, style.innerBound, Math.max(1.5, style.bevel - style.bandWidth * 0.4));
      ctx.fill('evenodd');
    } else if (style.mode === 'single') {
      // DPR=1 crisp single chamfer or compact mobile single chamfer strictly inside [haloEnd .. mOut]
      ctx.lineWidth = style.bandWidth;
      ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, g.haloEnd + (g.mOut - g.haloEnd) * 0.5, g.bevel);
      ctx.stroke();
    } else {
      // Engraved double-faceted Mineral-Sage & antique-brass survey inlay strictly inside [haloEnd .. mOut] at DPR >= 2
      ctx.lineWidth = Math.max(style.outerW, 0.62);
      ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, g.haloEnd + 0.30, g.bevel);
      ctx.stroke();

      ctx.strokeStyle = rig.forcedColors ? strokeColor : brassSurvey;
      ctx.lineWidth = Math.max(style.innerW, 0.42);
      ctx.beginPath();
      appendChamferSubpath(ctx, ox, oy, c, g.mOut - 0.21, Math.max(1.8, g.bevel - 0.35));
      ctx.stroke();

      // Miniature hand-engraved antique-brass survey ticks on the 4 beveled corners (strictly outward of inner bevel)
      if (!rig.forcedColors) {
        const outerIn = g.haloEnd + 0.2;
        const bMid = g.bevel * 0.5;
        const tickOut = 1.05;
        ctx.strokeStyle = brassSurvey;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        for (let corner = 0; corner < 4; corner++) {
          const sx = (corner & 1) ? -1 : 1;
          const sy = (corner & 2) ? -1 : 1;
          const mx = ox + (sx > 0 ? outerIn + bMid : c - outerIn - bMid);
          const my = oy + (sy > 0 ? outerIn + bMid : c - outerIn - bMid);
          ctx.moveTo(mx, my);
          ctx.lineTo(mx - sx * tickOut, my - sy * tickOut);
        }
        ctx.stroke();
      }
    }

    if (isCenterHub) {
      // Four 45-deg outer corner-pocket miter accents strictly outside chamfer hypotenuse (CD-WF3-02).
      const p0 = g.haloEnd + 0.15;
      const pLen = Math.max(1.2, g.bevel - 0.75);
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      for (let corner = 0; corner < 4; corner++) {
        const sx = (corner & 1) ? -1 : 1;
        const sy = (corner & 2) ? -1 : 1;
        const cx0 = ox + (sx > 0 ? p0 : c - p0);
        const cy0 = oy + (sy > 0 ? p0 : c - p0);
        ctx.moveTo(cx0, cy0);
        ctx.lineTo(cx0 + sx * pLen, cy0);
        ctx.lineTo(cx0, cy0 + sy * pLen);
        ctx.closePath();
      }
      ctx.fill();

      // Subtle antique-brass surveyor's benchmark inlay along center-hub pocket hypotenuses
      if (!rig.highContrast && !rig.forcedColors) {
        ctx.strokeStyle = brassSurvey;
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        for (let corner = 0; corner < 4; corner++) {
          const sx = (corner & 1) ? -1 : 1;
          const sy = (corner & 2) ? -1 : 1;
          const cx0 = ox + (sx > 0 ? p0 : c - p0);
          const cy0 = oy + (sy > 0 ? p0 : c - p0);
          ctx.moveTo(cx0 + sx * pLen, cy0);
          ctx.lineTo(cx0, cy0 + sy * pLen);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawRibbonPolygon(ctx, rigObj, strokeIdx, arcProg, ox, oy, cellCss, cantRad, fillColor, dryTooth = false) {
    const verts = buildStrokeRibbonPolygon(rigObj, strokeIdx, arcProg, ox, oy, cellCss, cantRad, ribbonScratch);
    if (verts < 3) return false;
    ctx.fillStyle = fillColor;
    ctx.beginPath();
    ctx.moveTo(ribbonScratch[0], ribbonScratch[1]);
    for (let i = 2; i < verts * 2; i += 2) {
      ctx.lineTo(ribbonScratch[i], ribbonScratch[i + 1]);
    }
    ctx.closePath();
    ctx.fill('nonzero');

    // Subtle outer-15% dry-paper tooth breakup gated strictly to settled digits at cellCss >= 42px (WF-3 MAT-03).
    if (dryTooth && cellCss >= MATERIAL_CONFIG.dryToothMinCellPx) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = fillColor;
      ctx.lineWidth = 0.6;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([1.2, 2.1]);
      ctx.stroke();
      ctx.restore();
    }
    return true;
  }

  function paintSettledCell(cellIdx) {
    if (!settledCtx || !metrics || !boardState) return;
    const r = CELL_ROW[cellIdx];
    const col = CELL_COL[cellIdx];
    const ox = metrics.colX[col];
    const oy = metrics.rowY[r];
    const c = metrics.cellCss;
    const g = metrics.radial;
    const colors = resolveColors();
    const cacheState = offscreenCaches.getState();
    const veinOn = isVeinMode(boardState.mode);
    const isVein = veinOn && IS_VEIN_CELL[cellIdx] === 1;

    settledCtx.save();
    settledCtx.beginPath();
    settledCtx.rect(ox, oy, c, c);
    settledCtx.clip();

    // Tier 6a: Discrete flat non-multiplicative cell paper fill
    const surfKey = resolveCellSurfaceKey(cellIdx);
    prevSurfaceKeys[cellIdx] = surfKey;
    settledCtx.fillStyle = colors.surfaces[surfKey];
    settledCtx.fillRect(ox, oy, c, c);

    // Tier 6b: Toroidal rag-fiber grain with 8 dihedral box turns (0.0 on Daylight cell_hint_dim, High Contrast & forced-colors)
    const grainAlpha = rig.forcedColors ? 0 : getSurfaceGrainAlpha(surfKey, rig.theme, rig.highContrast);
    if (grainAlpha > 0 && cacheState.ragTile) {
      const boxT = getBoxGrainTransform(CELL_BOX[cellIdx]);
      const tileSz = MATERIAL_CONFIG.grainTileSizePx;
      const sx = ((col * c + boxT.dx) % (tileSz - c) + (tileSz - c)) % (tileSz - c);
      const sy = ((r * c + boxT.dy) % (tileSz - c) + (tileSz - c)) % (tileSz - c);
      settledCtx.save();
      settledCtx.globalAlpha = grainAlpha;
      if (boxT.rot90 !== 0 || boxT.flipX) {
        settledCtx.translate(ox + c * 0.5, oy + c * 0.5);
        if (boxT.flipX) settledCtx.scale(-1, 1);
        if (boxT.rot90 !== 0) settledCtx.rotate(boxT.rot90 * (Math.PI * 0.5));
        settledCtx.drawImage(cacheState.ragTile, sx, sy, c, c, -c * 0.5, -c * 0.5, c, c);
      } else {
        settledCtx.drawImage(cacheState.ragTile, sx, sy, c, c, ox, oy, c, c);
      }
      settledCtx.restore();
    }

    const digit = boardState.grid[cellIdx] | 0;
    const isGiven = boardState.givens && (boardState.givens[cellIdx] | 0) !== 0;

    // Tier 6c: Binary single-pass non-numeral ghost smudge (strictly <= 55% Zone C, hidden beneath committed digits)
    const smudged = boardState.smudges && (boardState.smudges[cellIdx] | 0) === 1;
    if (smudged && digit === 0 && cacheState.smudgeAtlas) {
      const st = getSmudgeStyle(boardState.puzzleInstanceId, cellIdx);
      const tile = MATERIAL_CONFIG.smudgeDecalSizePx;
      const zoneW = g.zoneCWidth;
      const drawDiam = zoneW * MATERIAL_CONFIG.smudgeRadiusRatio * 2; // <= 55% radius inside Zone C
      const cx = ox + c * 0.5 + st.offsetX * zoneW;
      const cy = oy + c * 0.5 + st.offsetY * zoneW;
      settledCtx.save();
      settledCtx.translate(cx, cy);
      settledCtx.rotate(st.angleRad);
      settledCtx.scale(st.flipX * st.scaleX, st.scaleY);
      settledCtx.drawImage(
        cacheState.smudgeAtlas,
        st.variant * tile, 0, tile, tile,
        -drawDiam * 0.5, -drawDiam * 0.5, drawDiam, drawDiam,
      );
      settledCtx.restore();
    }

    // Tier 5: Permanent chamfered-octagon M_alpha rim (+ (4,4) outer corner-pocket miters)
    if (isVein) {
      drawMAlphaRimOnCtx(settledCtx, ox, oy, cellIdx === M_ALPHA_CENTER_CELL, colors.veinRim);
    }

    // Tier 3: Same-digit scan 1.5px bottom baseline rule (off on selected cell, Pure Newsprint, solved & Smart Hint)
    if (
      !rig.pureNewsprint &&
      !isBoardSolved(boardState) &&
      !(boardState.activeHint && boardState.activeHint.stage >= 1 && boardState.activeHint.stage <= 2) &&
      digit > 0 &&
      cellIdx !== (boardState.selectedCell ?? -1) &&
      (surfKey === 'cell_match' || surfKey === 'cell_vein_match')
    ) {
      const baseInset = isVein ? (g.mOut + g.bevel + 1.0) : (g.mOut + 2.5);
      settledCtx.fillStyle = colors.focusRing;
      settledCtx.fillRect(ox + baseInset, oy + c - g.mOut - 2.0, Math.max(4, c - baseInset * 2), 1.5);
    }

    // Tier 4 / Tier 2: Givens (Old Standard TT + subtle letterpress ink-bite), Settled Player Digits, or 3x3 Notes
    if (digit > 0 && isGiven) {
      const opt = cacheState.opticalGiven || { font: `700 ${Math.round(0.64 * c)}px ${GIVEN_SERIF_STACK}`, yOffsetPx: 0 };
      const gx = ox + c * 0.5;
      const gy = oy + c * 0.5 + opt.yOffsetPx;
      settledCtx.font = opt.font;
      settledCtx.textAlign = 'center';
      settledCtx.textBaseline = 'middle';
      // OD-W5-01: Crisp 0.5px letterpress ink-bite highlight (Day) / recessed press impression (Night), 0 shadowBlur
      if (!rig.highContrast && !rig.forcedColors) {
        if (rig.theme === 'night_lamp') {
          settledCtx.fillStyle = 'rgba(10, 7, 5, 0.78)';
          settledCtx.fillText(String(digit), gx + 0.45, gy + 0.80);
        } else {
          settledCtx.fillStyle = 'rgba(255, 252, 242, 0.72)';
          settledCtx.fillText(String(digit), gx + 0.35, gy + 0.65);
        }
      }
      settledCtx.fillStyle = colors.givenDigit;
      settledCtx.fillText(String(digit), gx, gy);
    } else if (digit > 0 && !isGiven && !isCellAnimatingDigit(cellIdx)) {
      const style = selectGlyphHandStyle(boardState.puzzleInstanceId || 'issue', cellIdx, digit);
      const rigObj = getPlayerGlyphRig(digit, style.variant);
      for (let s = 0; s < rigObj.strokeCount; s++) {
        drawRibbonPolygon(settledCtx, rigObj, s, 1.0, ox, oy, c, style.cantRad, colors.playerDigit, true);
      }
    } else if (digit === 0 && boardState.manualNotes) {
      const rawMask = boardState.manualNotes[cellIdx] & 0x1ff;
      if (rawMask !== 0 && cacheState.microStrip) {
        const visibleMask = rig.pureNewsprint ? rawMask : computeVisibleNoteMask(cellIdx, rawMask);
        const strip = cacheState.microStrip;
        const sw = g.slotWidth;
        for (let d = 1; d <= 9; d++) {
          if ((visibleMask & CELL_DIGIT_BIT[d]) === 0) continue;
          if (isCellAnimatingNote(cellIdx, d)) continue;
          const variant = (cellIdx + d) % NOTE_VARIANT_COUNT;
          const glyphIdx = (d - 1) * NOTE_VARIANT_COUNT + variant;
          const slotRect = computeNoteSlotRect(ox, oy, g, d);
          const dx = slotRect.slotX + (sw - strip.slotCss) * 0.5;
          const dy = slotRect.slotY + (sw - strip.slotCss) * 0.5;
          settledCtx.drawImage(
            strip.canvas,
            glyphIdx * strip.slotPx, 0, strip.slotPx, strip.slotPx,
            dx, dy, strip.slotCss, strip.slotCss,
          );
        }
      }
    }

    settledCtx.restore();
  }

  function computeVisibleNoteMask(cellIdx, rawMask) {
    if (!boardState || !boardState.grid) return rawMask;
    const peers = isVeinMode(boardState.mode) ? PEERS_VEIN[cellIdx] : PEERS_CLASSIC[cellIdx];
    let blocked = 0;
    for (let i = 0; i < peers.length; i++) {
      const v = boardState.grid[peers[i]] | 0;
      if (v >= 1 && v <= 9) blocked |= CELL_DIGIT_BIT[v];
    }
    return rawMask & ~blocked;
  }

  function paintGridRulesOnSettled() {
    if (!settledCtx || !metrics) return;
    const colors = resolveColors();
    const lw = metrics.lineWidths;
    const bp = metrics.boardPx;
    const isNight = rig.theme === 'night_lamp';
    const richChase = !rig.highContrast && !rig.forcedColors;
    const brassRule = isNight ? '#B8975A' : '#8A6D3B';

    // 1px interior cell hairlines (exact 12 fillRect calls in colors.hairline)
    settledCtx.fillStyle = colors.hairline;
    for (let i = 1; i < BOARD_SIZE; i++) {
      if (i === 3 || i === 6) continue;
      const gx = metrics.colX[i] - lw.hairline;
      const gy = metrics.rowY[i] - lw.hairline;
      settledCtx.fillRect(gx, lw.outer, lw.hairline, bp - 2 * lw.outer);
      settledCtx.fillRect(lw.outer, gy, bp - 2 * lw.outer, lw.hairline);
    }

    // 2-3px 3x3 box dividers
    settledCtx.fillStyle = colors.boxRule;
    for (let b = 0; b < 2; b++) {
      const idx = b === 0 ? 3 : 6;
      const bx = metrics.colX[idx] - lw.box;
      const by = metrics.rowY[idx] - lw.box;
      settledCtx.fillRect(bx, 0, lw.box, bp);
      settledCtx.fillRect(0, by, bp, lw.box);
    }

    // Subtle recessed inner paper-edge warmth right along the outer chase lip (0 interior digit occlusion!)
    if (richChase) {
      settledCtx.save();
      settledCtx.strokeStyle = isNight ? 'rgba(0, 0, 0, 0.24)' : 'rgba(92, 68, 38, 0.09)';
      settledCtx.lineWidth = 1.5;
      settledCtx.strokeRect(lw.outer + 0.75, lw.outer + 0.75, bp - 2 * (lw.outer + 0.75), bp - 2 * (lw.outer + 0.75));
      settledCtx.restore();
    }

    // OD-W5-01: 1924 double-rule letterpress chase border strictly inside [0..lw.outer]
    if (richChase && lw.outer >= 4) {
      const boldW = 2.0;
      const innerRuleW = 1.0;
      const innerPos = lw.outer - innerRuleW; // 3.0..4.0

      // Warm paper channel groove across full outer chase band, framed by bold outer chase + fine brass/sepia inner rule
      settledCtx.fillStyle = colors.surfaces.sheet_bg;
      settledCtx.fillRect(0, 0, bp, lw.outer);
      settledCtx.fillRect(0, bp - lw.outer, bp, lw.outer);
      settledCtx.fillRect(0, 0, lw.outer, bp);
      settledCtx.fillRect(bp - lw.outer, 0, lw.outer, bp);

      settledCtx.fillStyle = colors.boxRule;
      settledCtx.fillRect(0, 0, bp, boldW);
      settledCtx.fillRect(0, bp - boldW, bp, boldW);
      settledCtx.fillRect(0, 0, boldW, bp);
      settledCtx.fillRect(bp - boldW, 0, boldW, bp);

      settledCtx.fillStyle = brassRule;
      settledCtx.fillRect(innerPos, innerPos, bp - 2 * innerPos, innerRuleW);
      settledCtx.fillRect(innerPos, bp - lw.outer, bp - 2 * innerPos, innerRuleW);
      settledCtx.fillRect(innerPos, innerPos, innerRuleW, bp - 2 * innerPos);
      settledCtx.fillRect(bp - lw.outer, innerPos, innerRuleW, bp - 2 * innerPos);

      // Subtle antique-brass press-rule highlight along center of 3px 3x3 box dividers
      if (lw.box >= 3) {
        settledCtx.save();
        settledCtx.strokeStyle = brassRule;
        settledCtx.globalAlpha = isNight ? 0.55 : 0.42;
        settledCtx.lineWidth = 0.65;
        settledCtx.beginPath();
        for (let b = 0; b < 2; b++) {
          const idx = b === 0 ? 3 : 6;
          const bMidX = metrics.colX[idx] - lw.box * 0.5;
          const bMidY = metrics.rowY[idx] - lw.box * 0.5;
          settledCtx.moveTo(bMidX, innerPos);
          settledCtx.lineTo(bMidX, bp - innerPos);
          settledCtx.moveTo(innerPos, bMidY);
          settledCtx.lineTo(bp - innerPos, bMidY);
        }
        settledCtx.stroke();
        settledCtx.restore();
      }

      // Miniature corner printer's registration crosshairs & 3x3 intersection ticks on cells >= 40px
      if (metrics.cellCss >= 40) {
        settledCtx.save();
        settledCtx.strokeStyle = brassRule;
        settledCtx.lineWidth = 0.75;
        settledCtx.beginPath();
        const cOff = 2.5;
        const corners = [
          [cOff, cOff],
          [bp - cOff, cOff],
          [cOff, bp - cOff],
          [bp - cOff, bp - cOff],
        ];
        for (let k = 0; k < 4; k++) {
          const [cx, cy] = corners[k];
          settledCtx.moveTo(cx - 1.5, cy);
          settledCtx.lineTo(cx + 1.5, cy);
          settledCtx.moveTo(cx, cy - 1.5);
          settledCtx.lineTo(cx, cy + 1.5);
        }
        settledCtx.stroke();

        // Crisp brass diamond registration pips at the four 3x3 box divider intersections
        settledCtx.fillStyle = brassRule;
        for (let bx = 0; bx < 2; bx++) {
          const ix = metrics.colX[bx === 0 ? 3 : 6] - lw.box * 0.5;
          for (let by = 0; by < 2; by++) {
            const iy = metrics.rowY[by === 0 ? 3 : 6] - lw.box * 0.5;
            settledCtx.beginPath();
            settledCtx.moveTo(ix, iy - 1.5);
            settledCtx.lineTo(ix + 1.5, iy);
            settledCtx.lineTo(ix, iy + 1.5);
            settledCtx.lineTo(ix - 1.5, iy);
            settledCtx.closePath();
            settledCtx.fill();
          }
        }
        settledCtx.restore();
      }
    } else {
      settledCtx.fillStyle = colors.boxRule;
      settledCtx.fillRect(0, 0, bp, lw.outer);
      settledCtx.fillRect(0, bp - lw.outer, bp, lw.outer);
      settledCtx.fillRect(0, 0, lw.outer, bp);
      settledCtx.fillRect(bp - lw.outer, 0, lw.outer, bp);
      if (richChase) {
        settledCtx.save();
        settledCtx.strokeStyle = brassRule;
        settledCtx.lineWidth = 0.5;
        settledCtx.strokeRect(lw.outer - 0.25, lw.outer - 0.25, bp - 2 * (lw.outer - 0.25), bp - 2 * (lw.outer - 0.25));
        settledCtx.restore();
      }
    }
  }

  function rebuildSettledCache() {
    if (!settledCtx || !metrics || !boardState) return;
    const colors = resolveColors();

    settledCtx.save();
    settledCtx.setTransform(settledDpr, 0, 0, settledDpr, 0, 0);
    settledCtx.fillStyle = colors.surfaces.cell_bg;
    settledCtx.fillRect(0, 0, metrics.boardPx, metrics.boardPx);

    for (let i = 0; i < CELL_COUNT; i++) paintSettledCell(i);
    paintGridRulesOnSettled();
    settledCtx.restore();
    syncPrevSnapshots(boardState);
    offscreenCaches.clearDirty();

    stats.settledCacheRebuilds++;
  }

  // Clipped dirty-cell repaint into unified settledBoardCache (<= 0.8 ms/edit, 0 full rebuild).
  function repaintCells(cellList) {
    if (!settledCtx || !metrics || !boardState || !cellList || cellList.length === 0) return;
    settledCtx.save();
    settledCtx.setTransform(settledDpr, 0, 0, settledDpr, 0, 0);
    for (let i = 0; i < cellList.length; i++) {
      const idx = cellList[i];
      if (idx >= 0 && idx < CELL_COUNT) {
        paintSettledCell(idx);
        stats.dirtyCellRepaints++;
      }
    }
    settledCtx.restore();
  }

  function repaintCell(cellIdx) {
    if (!settledCtx || !metrics || !boardState || cellIdx < 0 || cellIdx >= CELL_COUNT) return;
    settledCtx.save();
    settledCtx.setTransform(settledDpr, 0, 0, settledDpr, 0, 0);
    paintSettledCell(cellIdx);
    settledCtx.restore();
    stats.dirtyCellRepaints++;
  }

  // Victory-only porous -7-deg 'EXTRA! SOLVED' stamp canvas (<= 384x180 <= 280 KB VRAM, freed on reset).
  function ensureVictoryStampCanvas() {
    if (!metrics) return null;
    const wCss = Math.min(STAMP_MAX_CSS_W, Math.round(Math.min(0.86, 0.68) * metrics.boardPx));
    const hCss = Math.min(STAMP_MAX_CSS_H, Math.round(wCss * 0.34));
    const key = `${wCss}x${hCss}|${rig.theme}|${rig.forcedColors}|${victoryState.label}`;
    if (stampCanvas && stampKey === key) return stampCanvas;

    if (stampCanvas) {
      evictCanvas(stampCanvas);
      stats.bufferEvictions++;
    }

    const dpr = Math.min(metrics.effectiveDpr || 1, STAMP_CANVAS_MAX_PX_W / Math.max(1, wCss));
    const pxW = Math.min(STAMP_CANVAS_MAX_PX_W, Math.max(64, Math.round(wCss * dpr)));
    const pxH = Math.min(STAMP_CANVAS_MAX_PX_H, Math.max(32, Math.round(hCss * dpr)));
    stampCssW = wCss;
    stampCssH = hCss;
    stampCanvas = createCanvas(pxW, pxH);
    stampKey = key;

    const sctx = stampCanvas.getContext('2d');
    if (sctx) {
      const cols = resolveColors();
      const ink = cols.conflictColor; // Crimson-Brick #A82614 / Vermilion-Coral #FA8E78 / HCM Highlight
      const paper = cols.surfaces.cell_bg;
      const sx = pxW / wCss;
      const sy = pxH / hCss;

      sctx.save();
      sctx.scale(sx, sy);
      // Light opaque paper backing inside double border so stamp stays >= 6.0:1 over board digits
      sctx.fillStyle = paper;
      sctx.globalAlpha = 0.94;
      sctx.fillRect(6, 6, wCss - 12, hCss - 12);
      sctx.globalAlpha = 1.0;

      // Double-bordered rectangular press stamp (2.5px outer + 1.5px gap + 1.0px inner)
      sctx.strokeStyle = ink;
      sctx.lineWidth = 2.5;
      sctx.strokeRect(7.25, 7.25, wCss - 14.5, hCss - 14.5);
      sctx.lineWidth = 1.0;
      sctx.strokeRect(11.0, 11.0, wCss - 22.0, hCss - 22.0);

      // Bold hot-metal letterpress headline (W6-S4-02 / CD-WF6-18: Old Standard TT 1:1 with DOM FLIP stamp)
      const fontSize = Math.max(13, Math.round(hCss * 0.31));
      sctx.fillStyle = ink;
      sctx.font = `700 ${fontSize}px ${GIVEN_SERIF_STACK}`;
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.fillText(victoryState.label, wCss * 0.5, hCss * 0.52);

      // 6-8 static dry-ink perimeter flecks pre-baked inside transient canvas (0 flying confetti, CD-WF4-05)
      const rng = createRng(`hsg-sudoku|stamp-flecks|${rig.theme}`);
      for (let i = 0; i < 7; i++) {
        const edge = i % 4;
        const fx = edge < 2 ? 8 + rng.next() * (wCss - 16) : (edge === 2 ? 3 + rng.next() * 3 : wCss - 6 + rng.next() * 3);
        const fy = edge >= 2 ? 8 + rng.next() * (hCss - 16) : (edge === 0 ? 3 + rng.next() * 3 : hCss - 6 + rng.next() * 3);
        sctx.fillRect(fx, fy, 1.4, 1.4);
      }

      // Subtle <= 12% porous dry-rubber distress pores along border only (text remains >= 6.0:1)
      sctx.fillStyle = paper;
      sctx.globalAlpha = 0.32;
      for (let i = 0; i < 18; i++) {
        const px = 6 + rng.next() * (wCss - 12);
        const py = (i & 1) === 0 ? 6 + rng.next() * 3 : hCss - 9 + rng.next() * 3;
        sctx.fillRect(px, py, 1.5, 1.2);
      }
      sctx.restore();
    }
    updateVramStats();
    return stampCanvas;
  }

  function evictVictoryStamp() {
    if (stampCanvas) {
      evictCanvas(stampCanvas);
      stampCanvas = null;
      stampKey = '';
      stats.bufferEvictions++;
      updateVramStats();
    }
  }

  // --- Dynamic Overlay Draw Helpers (Batched for <= 35 Peak Active Draws, 0 shadowBlur) ---

  function drawFocusRingDynamic(ctx, cellIdx, colors) {
    if (cellIdx < 0 || cellIdx >= CELL_COUNT) return;
    const r = CELL_ROW[cellIdx];
    const col = CELL_COL[cellIdx];
    const ox = metrics.colX[col];
    const oy = metrics.rowY[r];
    const c = metrics.cellCss;
    const out = computeFocusEdgeOutsets(r, col, metrics.radial, metrics.lineWidths);
    const h = out.haloEnd;
    const surfKey = resolveCellSurfaceKey(cellIdx);

    // 1 draw: Inner paper-isolation halo [0 .. haloEnd] via compound evenodd rect
    ctx.fillStyle = colors.surfaces[surfKey];
    ctx.beginPath();
    ctx.rect(ox, oy, c, c);
    ctx.rect(ox + h, oy + h, c - 2 * h, c - 2 * h);
    ctx.fill('evenodd');
    countDraw();

    // 1 draw: Outward-flush Focus bars [-out .. 0] painted strictly ABOVE box dividers (0.0px interior intrusion)
    ctx.fillStyle = colors.focusRing;
    ctx.beginPath();
    ctx.rect(ox - out.left, oy - out.top, c + out.left + out.right, c + out.top + out.bottom);
    ctx.rect(ox, oy, c, c);
    ctx.fill('evenodd');
    countDraw();
  }

  function drawVeinFocusDynamic(ctx, colors) {
    if (!boardState || rig.pureNewsprint || isBoardSolved(boardState) || !isVeinMode(boardState.mode)) return;
    const sel = boardState.selectedCell ?? -1;
    if (sel < 0 || IS_VEIN_CELL[sel] !== 1) return;

    const c = metrics.cellCss;
    const style = computeMAlphaRimStyle(c, metrics.effectiveDpr || 1, rig.highContrast);
    const bandW = style.innerBound - style.outerInset;
    const composite = buildVeinFocusCompositePath();
    ctx.save();
    ctx.strokeStyle = colors.veinFocus;
    ctx.lineWidth = bandW;
    ctx.lineJoin = 'miter';
    if (composite) {
      ctx.stroke(composite);
    } else {
      const centerInset = style.outerInset + bandW * 0.5;
      ctx.beginPath();
      for (let i = 0; i < M_ALPHA_CELLS_SORTED.length; i++) {
        const idx = M_ALPHA_CELLS_SORTED[i];
        appendChamferSubpath(ctx, metrics.colX[CELL_COL[idx]], metrics.rowY[CELL_ROW[idx]], c, centerInset, style.bevel);
      }
      ctx.stroke();
    }
    // Emphasize the selected Vein cell's chamfered identity + center-hub pockets strictly inside [haloEnd..mOut]
    if (sel === M_ALPHA_CENTER_CELL) {
      const g = metrics.radial;
      const ox = metrics.colX[CELL_COL[sel]];
      const oy = metrics.rowY[CELL_ROW[sel]];
      const p0 = g.haloEnd + 0.15;
      const pLen = Math.max(1.5, g.bevel - 0.55);
      ctx.fillStyle = colors.veinFocus;
      ctx.beginPath();
      for (let corner = 0; corner < 4; corner++) {
        const sx = (corner & 1) ? -1 : 1;
        const sy = (corner & 2) ? -1 : 1;
        const cx0 = ox + (sx > 0 ? p0 : c - p0);
        const cy0 = oy + (sy > 0 ? p0 : c - p0);
        ctx.moveTo(cx0, cy0);
        ctx.lineTo(cx0 + sx * pLen, cy0);
        ctx.lineTo(cx0, cy0 + sy * pLen);
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.restore();
    countDraw();
  }

  function drawDiagnosticMarksDynamic(ctx, colors) {
    if (!boardState) return;
    const c = metrics.cellCss;
    const g = metrics.radial;
    const veinOn = isVeinMode(boardState.mode);

    // 1. W6-S4-06: Batched organic hand-drawn double-loop copy-editor's pencil circle (<=0.39*c, 1.6px) + '//' notch (2 draws total)
    const conflicts = boardState.conflicts;
    if (conflicts && boardState.conflictFirst !== false) {
      let hasConf = false;
      for (let i = 0; i < CELL_COUNT; i++) {
        if (conflicts[i]) { hasConf = true; break; }
      }
      if (hasConf) {
        ctx.save();
        ctx.strokeStyle = colors.conflictColor;
        ctx.lineWidth = g.conflictStrokeW;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const maxR = g.conflictRadius;
        const loopSteps = 22;
        const totalSpan = Math.PI * 2.34; // Organic ~1.17-turn copy-editor's double-loop
        for (let i = 0; i < CELL_COUNT; i++) {
          if (!conflicts[i]) continue;
          const ox = metrics.colX[CELL_COL[i]];
          const oy = metrics.rowY[CELL_ROW[i]];
          const cx = ox + c * 0.5;
          const cy = oy + c * 0.5;
          const h = ((i + 1) * 2654435761) >>> 0;
          const startAng = -0.78 + (((h & 0xff) / 255) - 0.5) * 0.42;
          const p1 = ((h >>> 8) & 0xff) / 255 * Math.PI * 2;
          const p2 = ((h >>> 16) & 0xff) / 255 * Math.PI * 2;
          const baseRx = maxR * (0.945 + (((h >>> 24) & 0x0f) / 15) * 0.025);
          const baseRy = maxR * (0.935 + (((h >>> 28) & 0x0f) / 15) * 0.030);
          let prevPx = 0;
          let prevPy = 0;
          for (let s = 0; s <= loopSteps; s++) {
            const u = s / loopSteps;
            const ang = startAng + u * totalSpan;
            // Subtle hand-drawn spiral tightening on the overlap tail + 2-harmonic pen wobble (strictly <= maxR)
            const tailShrink = u > 0.80 ? (u - 0.80) * 0.22 : 0;
            const wobble = 1.0 + 0.024 * Math.sin(2 * ang + p1) + 0.014 * Math.cos(3 * ang + p2) - tailShrink;
            const rx = Math.min(maxR, baseRx * wobble);
            const ry = Math.min(maxR, baseRy * wobble);
            const px = cx + Math.cos(ang) * rx;
            const py = cy + Math.sin(ang) * ry;
            if (s === 0) {
              ctx.moveTo(px, py);
            } else if (s === loopSteps) {
              ctx.lineTo(px, py);
            } else {
              ctx.quadraticCurveTo(prevPx, prevPy, (prevPx + px) * 0.5, (prevPy + py) * 0.5);
            }
            prevPx = px;
            prevPy = py;
          }
        }
        ctx.stroke();
        countDraw();

        // Top-center '//' notch strictly inside x in [0.5*c - 2.0 .. 0.5*c + 2.0]
        const ny0 = g.mOut + 1.0;
        const ny1 = ny0 + 2.4;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let i = 0; i < CELL_COUNT; i++) {
          if (!conflicts[i]) continue;
          const ox = metrics.colX[CELL_COL[i]];
          const oy = metrics.rowY[CELL_ROW[i]];
          ctx.moveTo(ox + c * 0.5 - 1.4, oy + ny1);
          ctx.lineTo(ox + c * 0.5 - 0.3, oy + ny0);
          ctx.moveTo(ox + c * 0.5 + 0.3, oy + ny1);
          ctx.lineTo(ox + c * 0.5 + 1.4, oy + ny0);
        }
        ctx.stroke();
        countDraw();
        ctx.restore();
      }
    }

    // 2. Batched outer-right-edge P-F01 Proofread '^' carets (1 draw total)
    const prErrors = boardState.proofreadErrors;
    if (prErrors) {
      let hasErr = false;
      for (let i = 0; i < CELL_COUNT; i++) {
        if (prErrors[i]) { hasErr = true; break; }
      }
      if (hasErr) {
        const marks = computeSubCellMarksGeometry(c, { isVein: veinOn });
        const pr = marks.proofread;
        ctx.save();
        ctx.strokeStyle = colors.proofreadColor;
        ctx.lineWidth = Math.max(1.85, pr.strokeW);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < CELL_COUNT; i++) {
          if (!prErrors[i]) continue;
          const ox = metrics.colX[CELL_COL[i]];
          const oy = metrics.rowY[CELL_ROW[i]];
          const px = ox + pr.peakX;
          const py = oy + pr.peakY;
          ctx.moveTo(px - pr.halfW, py + pr.legH);
          ctx.lineTo(px, py);
          ctx.lineTo(px + pr.halfW, py + pr.legH);
          if (pr.hasDoubleHatch) {
            ctx.moveTo(ox + pr.hatchX0, oy + pr.hatchY1);
            ctx.lineTo(ox + pr.hatchX1, oy + pr.hatchY0);
          }
        }
        ctx.stroke();
        countDraw();
        ctx.restore();
      }
    }

    // 3. CD-WF6-17 / W6-S4-01: Stage-2+ Vein-aware Smart Hint [ ] brackets, transient proof numerals, dotted halos & '/' eliminations
    //    Stage-1 highlights ONLY the target house (zero spoiler brackets or numerals!).
    const hint = boardState.activeHint;
    if (hint && hint.stage >= 2) {
      const bracketCells = hint.proofCells && hint.proofCells.length > 0
        ? hint.proofCells
        : (hint.targetCells || []);
      if (bracketCells.length > 0) {
        ctx.save();
        ctx.strokeStyle = colors.hintColor;
        ctx.lineCap = 'butt';
        const sampleVein = computeSubCellMarksGeometry(c, { isVein: true }).hintBrackets;
        const sampleClassic = computeSubCellMarksGeometry(c, { isVein: false }).hintBrackets;
        ctx.lineWidth = sampleVein.strokeW;
        ctx.beginPath();
        for (let i = 0; i < bracketCells.length; i++) {
          const idx = bracketCells[i];
          const isV = veinOn && IS_VEIN_CELL[idx] === 1;
          const hb = isV ? sampleVein : sampleClassic;
          const ox = metrics.colX[CELL_COL[idx]];
          const oy = metrics.rowY[CELL_ROW[idx]];
          const xL = ox + hb.xLeftCenter;
          const xR = ox + hb.xRightCenter;
          const yT = oy + hb.yTop;
          const yB = oy + hb.yBot;
          ctx.moveTo(xL + hb.armLen, yT); ctx.lineTo(xL, yT); ctx.lineTo(xL, yB); ctx.lineTo(xL + hb.armLen, yB);
          ctx.moveTo(xR - hb.armLen, yT); ctx.lineTo(xR, yT); ctx.lineTo(xR, yB); ctx.lineTo(xR - hb.armLen, yB);
        }
        ctx.stroke();
        countDraw();
        ctx.restore();
      }

      // Stage 2 transient proof candidate numerals (for missing manualNotes) + dotted halos & '/' elimination slashes
      if (hint.overlayNotes && hint.overlayNotes.length > 0) {
        ctx.save();
        const singleItem = hint.overlayNotes.length === 1 ? hint.overlayNotes[0] : null;
        const sMask = singleItem ? ((singleItem.mask || 0) & 0x1ff) : 0;
        const singlePlacement = Boolean(
          singleItem &&
          sMask > 0 &&
          (sMask & (sMask - 1)) === 0 &&
          !((singleItem.eliminatedMask || 0) & 0x1ff) &&
          singleItem.cell >= 0 && singleItem.cell < CELL_COUNT &&
          (!boardState.grid || (boardState.grid[singleItem.cell] | 0) === 0),
        );

        if (singlePlacement) {
          // Single-digit placement proof (Hidden/Naked Single, Full House): centered bold editorial proof digit + dotted circle
          let targetDigit = 1;
          for (let d = 1; d <= 9; d++) if (sMask & CELL_DIGIT_BIT[d]) { targetDigit = d; break; }
          const ox = metrics.colX[CELL_COL[singleItem.cell]];
          const oy = metrics.rowY[CELL_ROW[singleItem.cell]];
          const cx = ox + c * 0.5;
          const cy = oy + c * 0.5;
          const gh = Math.max(14, c * 0.42);
          const gw = gh * 0.72;
          const gx = cx - gw * 0.5;
          const gy = cy - gh * 0.5;

          ctx.strokeStyle = colors.hintColor;
          ctx.lineWidth = Math.max(1.5, c * 0.032);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
          ctx.beginPath();
          const strokes = NOTE_MICRO_SKELETONS[targetDigit][0];
          for (let s = 0; s < strokes.length; s++) {
            const poly = strokes[s];
            for (let k = 0; k < poly.length; k += 2) {
              const px = gx + poly[k] * gw;
              const py = gy + poly[k + 1] * gh;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
          }
          ctx.stroke();
          countDraw();

          // Concentric dotted copy-editor proof ring strictly inside Zone C & Hint [ ] brackets
          const rProof = Math.min(c * 0.30, (c - 2 * g.mOut) * 0.41);
          ctx.lineWidth = 1.35;
          if (typeof ctx.setLineDash === 'function') ctx.setLineDash([2.2, 2.0]);
          ctx.beginPath();
          ctx.arc(cx, cy, rProof, 0, Math.PI * 2);
          ctx.stroke();
          countDraw();
          ctx.restore();
        } else {
        // 3a. Transient CVD-safe (>= 4.5:1) proof candidate numerals inside every circled/slashed sub-slot missing from manualNotes[cell] (1 batched draw, zero mutation)
        let hasTransientNum = false;
        ctx.strokeStyle = colors.hintColor;
        ctx.lineWidth = resolveMicroNoteStrokeWidth(g, { highContrast: rig.highContrast });
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        ctx.beginPath();
        for (let i = 0; i < hint.overlayNotes.length; i++) {
          const item = hint.overlayNotes[i];
          const cell = item.cell;
          if (cell < 0 || cell >= CELL_COUNT) continue;
          if (boardState.grid && (boardState.grid[cell] | 0) !== 0) continue;
          const rawManual = boardState.manualNotes ? (boardState.manualNotes[cell] & 0x1ff) : 0;
          const visibleManual = rig.pureNewsprint ? rawManual : computeVisibleNoteMask(cell, rawManual);
          const neededMask = (((item.mask || 0) | (item.eliminatedMask || 0)) & 0x1ff) & ~visibleManual;
          if (!neededMask) continue;
          const ox = metrics.colX[CELL_COL[cell]];
          const oy = metrics.rowY[CELL_ROW[cell]];
          for (let d = 1; d <= 9; d++) {
            if ((neededMask & CELL_DIGIT_BIT[d]) === 0) continue;
            const sr = computeNoteSlotRect(ox, oy, g, d);
            const strokes = NOTE_MICRO_SKELETONS[d][0];
            for (let s = 0; s < strokes.length; s++) {
              const poly = strokes[s];
              for (let k = 0; k < poly.length; k += 2) {
                const px = sr.x + poly[k] * sr.width;
                const py = sr.y + poly[k + 1] * sr.height;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
            }
            hasTransientNum = true;
          }
        }
        if (hasTransientNum) {
          ctx.stroke();
          countDraw();
        }

        // 3b. Dotted proof halos around target/proof candidate sub-slots
        ctx.strokeStyle = colors.hintColor;
        ctx.lineWidth = 1.1;
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([1.5, 1.5]);
        ctx.beginPath();
        let hasHalo = false;
        let hasElim = false;
        for (let i = 0; i < hint.overlayNotes.length; i++) {
          const item = hint.overlayNotes[i];
          const ox = metrics.colX[CELL_COL[item.cell]];
          const oy = metrics.rowY[CELL_ROW[item.cell]];
          const mask = (item.mask || 0) & 0x1ff;
          for (let d = 1; d <= 9; d++) {
            if ((mask & CELL_DIGIT_BIT[d]) === 0) continue;
            const sr = computeNoteSlotRect(ox, oy, g, d);
            const rHalo = Math.min(sr.slotSize * 0.37, sr.height * 0.56);
            const cx = sr.slotX + sr.slotSize * 0.5;
            const cy = sr.slotY + sr.slotSize * 0.5;
            ctx.moveTo(cx + rHalo, cy);
            ctx.ellipse(cx, cy, rHalo, rHalo, 0, 0, Math.PI * 2);
            hasHalo = true;
          }
          if (item.eliminatedMask) hasElim = true;
        }
        if (hasHalo) {
          ctx.stroke();
          countDraw();
        }

        // 3c. Crimson '/' elimination slashes
        if (hasElim) {
          if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
          ctx.strokeStyle = colors.conflictColor;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          for (let i = 0; i < hint.overlayNotes.length; i++) {
            const item = hint.overlayNotes[i];
            const eMask = (item.eliminatedMask || 0) & 0x1ff;
            if (!eMask) continue;
            const ox = metrics.colX[CELL_COL[item.cell]];
            const oy = metrics.rowY[CELL_ROW[item.cell]];
            for (let d = 1; d <= 9; d++) {
              if ((eMask & CELL_DIGIT_BIT[d]) === 0) continue;
              const sr = computeNoteSlotRect(ox, oy, g, d);
              ctx.moveTo(sr.x, sr.y + sr.height);
              ctx.lineTo(sr.x + sr.width, sr.y);
            }
          }
          ctx.stroke();
          countDraw();
        }
        ctx.restore();
        }
      }
    }
  }

  // Zero-blink completion commit pass (W6-S4-01 / CD-WF4-01/03):
  // Retires finished strokes/notes and repaints settledBoardCache BEFORE boardCtx blits settledCanvas.
  function settleCompletedPools(clockMs) {
    const c = metrics.cellCss;
    const dirty = [];
    for (let i = 0; i < STROKE_POOL_SIZE; i++) {
      const slot = strokePool[i];
      if (!slot.active) continue;
      const pose = poseOf(slot, clockMs);
      if (rig.reducedMotion || pose.done) {
        slot.active = false;
        if (!dirty.includes(slot.cell)) dirty.push(slot.cell);
        if (handState.mode === 'nib' && handState.cell === slot.cell) {
          if (rig.reducedMotion) {
            handState.mode = 'hidden';
            handState.flickStartMs = -1;
          } else {
            handState.flickStartMs = slot.startMs + slot.durationMs;
            handState.flickRow = CELL_ROW[slot.cell];
            handState.flickCol = CELL_COL[slot.cell];
            const box = 0.64 * c;
            handState.flickX = metrics.colX[handState.flickCol] + (c - box) * 0.5 + pose.nibX * box;
            handState.flickY = metrics.rowY[handState.flickRow] + (c - box) * 0.5 + pose.nibY * box;
          }
        }
      }
    }
    for (let i = 0; i < NOTE_POOL_SIZE; i++) {
      const slot = notePool[i];
      if (!slot.active) continue;
      if (rig.reducedMotion || Math.max(0, clockMs - slot.startMs) >= slot.durationMs) {
        slot.active = false;
        if (!dirty.includes(slot.cell)) dirty.push(slot.cell);
      }
    }
    if (dirty.length > 0) repaintCells(dirty);
  }

  function drawActiveStrokesAndNotes(ctx, clockMs, colors) {
    const c = metrics.cellCss;
    const g = metrics.radial;
    let activeStrokes = 0;
    let activeNotes = 0;

    // 1. Active #2 graphite strokes (1 closed polygon ctx.fill('nonzero') per stroke)
    for (let i = 0; i < STROKE_POOL_SIZE; i++) {
      const slot = strokePool[i];
      if (!slot.active) continue;
      const pose = poseOf(slot, clockMs);
      activeStrokes++;
      const ox = metrics.colX[CELL_COL[slot.cell]];
      const oy = metrics.rowY[CELL_ROW[slot.cell]];
      const rigObj = getPlayerGlyphRig(slot.digit, slot.variant);
      for (let s = 0; s < rigObj.strokeCount; s++) {
        const prog = pose.strokeProgress[s] || 0;
        if (prog > 0 && drawRibbonPolygon(ctx, rigObj, s, prog, ox, oy, c, slot.cantRad, colors.playerDigit, false)) {
          countDraw();
        }
      }
    }

    // 2. Active 3x3 micro-note write-ins (batched into 1 stroke call!)
    for (let i = 0; i < NOTE_POOL_SIZE; i++) {
      if (notePool[i].active) activeNotes++;
    }
    if (activeNotes > 0) {
      ctx.save();
      ctx.strokeStyle = colors.notesColor;
      ctx.lineWidth = resolveMicroNoteStrokeWidth(g, { highContrast: rig.highContrast });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < NOTE_POOL_SIZE; i++) {
        const slot = notePool[i];
        if (!slot.active) continue;
        const p = Math.min(1, Math.max(0, (clockMs - slot.startMs) / slot.durationMs));
        const ease = 1 - (1 - p) * (1 - p) * (1 - p);
        const u = slot.removing ? (1 - ease) : (0.18 + 0.82 * ease);
        if (u <= 0.01) continue;
        const ox = metrics.colX[CELL_COL[slot.cell]];
        const oy = metrics.rowY[CELL_ROW[slot.cell]];
        const sr = computeNoteSlotRect(ox, oy, g, slot.digit);
        const strokes = NOTE_MICRO_SKELETONS[slot.digit][slot.variant % NOTE_VARIANT_COUNT];
        for (let s = 0; s < strokes.length; s++) {
          const poly = strokes[s];
          const segCount = Math.max(1, (poly.length >> 1) - 1);
          const maxSeg = Math.max(1, Math.ceil(segCount * u));
          for (let k = 0; k <= maxSeg && k * 2 + 1 < poly.length; k++) {
            const px = sr.x + poly[k * 2] * sr.width;
            const py = sr.y + poly[k * 2 + 1] * sr.height;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        }
      }
      ctx.stroke();
      countDraw();
      ctx.restore();
    }

    if (activeStrokes > stats.poolWatermarks.strokes) stats.poolWatermarks.strokes = activeStrokes;
    if (activeNotes > stats.poolWatermarks.notes) stats.poolWatermarks.notes = activeNotes;
    return activeStrokes + activeNotes;
  }

  function drawPlanarCrumbs(ctx, clockMs, colors) {
    if (rig.reducedMotion) return 0;
    let activeCount = 0;
    let mask = 0;
    for (let i = 0; i < CRUMB_POOL_SIZE; i++) {
      const cr = crumbPool[i];
      if (!cr.active) continue;
      const elapsed = clockMs - cr.startMs;
      if (elapsed >= CRUMB_TTL_MS || elapsed < 0) { cr.active = false; continue; }
      activeCount++;
      mask |= elapsed <= 160 ? 1 : 2;
    }
    if (activeCount === 0) return 0;
    if (activeCount > stats.poolWatermarks.crumbs) stats.poolWatermarks.crumbs = activeCount;

    // Strictly <= 2 opacity-bucketed fill draw calls (CD-WF4-05)
    ctx.save();
    ctx.fillStyle = colors.crumbFill;
    for (let b = 0; b < 2; b++) {
      if ((mask & (1 << b)) === 0) continue;
      ctx.globalAlpha = b === 0 ? colors.crumbAlpha : colors.crumbAlpha * 0.45;
      ctx.beginPath();
      for (let i = 0; i < CRUMB_POOL_SIZE; i++) {
        const cr = crumbPool[i];
        if (!cr.active) continue;
        const elapsed = clockMs - cr.startMs;
        if ((b === 0) !== (elapsed <= 160)) continue;
        const dist = evalCrumbDisplacement(elapsed, cr.maxDist);
        const x = cr.ox + cr.dirX * dist;
        const y = cr.oy + cr.dirY * dist;
        ctx.rect(x - cr.size * 0.5, y - cr.size * 0.5, cr.size, cr.size * 0.78);
      }
      ctx.fill();
      countDraw();
    }
    ctx.restore();
    return activeCount;
  }

  function drawAtomicHand(ctx, clockMs, colors) {
    if (rig.reducedMotion || handState.mode === 'hidden') return 0;
    const c = metrics.cellCss;
    const cacheState = offscreenCaches.getState();

    if (handState.mode === 'nib') {
      const nib = cacheState.nibSprite;
      if (!nib || !nib.canvas) return 0;

      // Active stroke nib or 45 ms flick-lift tail
      let activeSlot = null;
      for (let i = 0; i < STROKE_POOL_SIZE; i++) {
        if (strokePool[i].active && strokePool[i].cell === handState.cell) {
          activeSlot = strokePool[i];
          break;
        }
      }

      if (activeSlot) {
        const elapsed = Math.max(0, clockMs - activeSlot.startMs);
        const pose = poseOf(activeSlot, clockMs);
        const row = CELL_ROW[activeSlot.cell], col = CELL_COL[activeSlot.cell];
        const tuck = computeNibTuckParams(row, col, metrics);
        const box = 0.64 * c;
        let wx = metrics.colX[col] + (c - box) * 0.5 + pose.nibX * box;
        let wy = metrics.rowY[row] + (c - box) * 0.5 + pose.nibY * box;
        const touchOff = 1 - Math.min(1, elapsed / 18);
        const lift = pose.airborne ? pose.airborneLiftPx : 0;
        wx += (1.8 * touchOff + lift * Math.cos(NIB_GRIP_ANGLE_RAD)) * tuck.scale;
        wy -= (1.7 * touchOff + lift * Math.sin(NIB_GRIP_ANGLE_RAD)) * tuck.scale;
        const targetSize = Math.max(14, Math.min(20, c * 0.36)) * tuck.scale;
        const alpha = pose.airborne ? 0.55 : (tuck.tucked ? tuck.edgeFeatherAlpha : pose.nibAlpha);
        drawNibSprite(ctx, nib, wx, wy, targetSize, alpha);
        return 1;
      }

      if (handState.flickStartMs >= 0) {
        const flickElapsed = clockMs - handState.flickStartMs;
        if (flickElapsed >= 45 || flickElapsed < 0) {
          handState.mode = 'hidden';
          handState.flickStartMs = -1;
          return 0;
        }
        const p = flickElapsed / 45;
        const tuck = computeNibTuckParams(handState.flickRow, handState.flickCol, metrics);
        const slide = tuck.flickExcursionPx * p;
        const wx = handState.flickX + slide * Math.cos(NIB_GRIP_ANGLE_RAD);
        const wy = handState.flickY - slide * Math.sin(NIB_GRIP_ANGLE_RAD);
        const targetSize = Math.max(14, Math.min(20, c * 0.36)) * tuck.scale;
        drawNibSprite(ctx, nib, wx, wy, targetSize, (tuck.tucked ? tuck.edgeFeatherAlpha : tuck.baseAlpha) * (1 - p));
        return 1;
      }

      handState.mode = 'hidden';
      return 0;
    }

    if (handState.mode === 'eraser') {
      const elapsed = clockMs - handState.startMs;
      if (elapsed >= handState.durationMs || elapsed < 0) {
        handState.mode = 'hidden';
        handState.eraserDigits[0] = handState.eraserDigits[1] = handState.eraserDigits[2] = 0;
        return 0;
      }
      const p = elapsed / handState.durationMs;
      // W6-S5-02: Progressively attenuate erased player digit across Passes 1-2 (1.0 -> 0.50 -> 0.10) before settling empty on Pass 3
      const fadeAlpha = evalEraserDigitFadeAlpha(p);
      if (fadeAlpha > 0.01 && boardState && colors) {
        const pid = boardState.puzzleInstanceId || 'issue';
        for (let ci = 0; ci < handState.eraserCount && ci < 3; ci++) {
          const eCell = handState.eraserCells[ci];
          const eDigit = handState.eraserDigits[ci];
          if (eCell < 0 || eCell >= CELL_COUNT || eDigit < 1 || eDigit > 9) continue;
          const eOx = metrics.colX[CELL_COL[eCell]];
          const eOy = metrics.rowY[CELL_ROW[eCell]];
          const style = selectGlyphHandStyle(pid, eCell, eDigit);
          const rigObj = getPlayerGlyphRig(eDigit, style.variant);
          ctx.save();
          ctx.globalAlpha = fadeAlpha;
          for (let s = 0; s < rigObj.strokeCount; s++) {
            if (drawRibbonPolygon(ctx, rigObj, s, 1.0, eOx, eOy, c, style.cantRad, colors.playerDigit, false)) {
              countDraw();
            }
          }
          ctx.restore();
        }
      }
      const cellIdx = handState.cell;
      const ox = metrics.colX[CELL_COL[cellIdx]];
      const oy = metrics.rowY[CELL_ROW[cellIdx]];
      const cx0 = ox + c * 0.5;
      const cy0 = oy + c * 0.5;
      // W6-S4-06: -35 deg 3-pass sawtooth rub with realistic angled two-tone pink/slate beveled eraser + smudge trail
      const saw = Math.sin(p * Math.PI * 3);
      const ex = cx0 + saw * c * 0.18;
      const ey = cy0 - saw * c * 0.12;
      const eSize = Math.min(0.46 * c, 20);
      const halfW = eSize * 0.56;
      const halfH = eSize * 0.27;
      const bevelSlant = eSize * 0.16;
      const splitX = halfW * 0.22;
      const isNight = rig.theme === 'night_lamp';
      const rot = (-35 * Math.PI) / 180;

      // Draw 1: Subtle angled dry-rubber smudge trail behind sweep
      ctx.save();
      ctx.translate(cx0, cy0);
      ctx.rotate(rot);
      ctx.globalAlpha = 0.16 * (1 - p * 0.55);
      ctx.fillStyle = isNight ? '#B8A898' : '#7A6B5C';
      const trailRx = eSize * (0.42 + 0.26 * Math.min(1, p * 2.2));
      const trailRy = halfH * 0.78;
      ctx.beginPath();
      ctx.ellipse(0, 0, trailRx, trailRy, 0, 0, Math.PI * 2);
      ctx.fill();
      countDraw();
      ctx.restore();

      // Draws 2-4: Two-tone coral-pink (pencil) / blue-slate (ink) beveled rubber eraser + crisp dry-ink outline
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(rot);
      // Left 62% coral-pink beveled rubber half
      ctx.fillStyle = isNight ? '#B57B72' : '#D98E82';
      ctx.beginPath();
      ctx.moveTo(-halfW + bevelSlant, -halfH);
      ctx.lineTo(splitX, -halfH);
      ctx.lineTo(splitX - bevelSlant * 0.45, halfH);
      ctx.lineTo(-halfW, halfH);
      ctx.closePath();
      ctx.fill();
      countDraw();

      // Right 38% blue-slate grit ink-eraser beveled half
      ctx.fillStyle = isNight ? '#5C6F88' : '#536A84';
      ctx.beginPath();
      ctx.moveTo(splitX, -halfH);
      ctx.lineTo(halfW, -halfH);
      ctx.lineTo(halfW - bevelSlant, halfH);
      ctx.lineTo(splitX - bevelSlant * 0.45, halfH);
      ctx.closePath();
      ctx.fill();
      countDraw();

      // Crisp dry-ink contour & two-tone seam
      ctx.strokeStyle = isNight ? '#E8DCC8' : '#2A2420';
      ctx.lineWidth = 0.8;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-halfW + bevelSlant, -halfH);
      ctx.lineTo(halfW, -halfH);
      ctx.lineTo(halfW - bevelSlant, halfH);
      ctx.lineTo(-halfW, halfH);
      ctx.closePath();
      ctx.moveTo(splitX, -halfH);
      ctx.lineTo(splitX - bevelSlant * 0.45, halfH);
      ctx.stroke();
      countDraw();
      ctx.restore();
      return 1;
    }

    return 0;
  }

  function drawSweepsAndArcs(ctx, clockMs, colors) {
    let activeCount = 0;
    const c = metrics.cellCss;
    const bp = metrics.boardPx;

    // 1. 1-Draw Zone-D Perimeter Sweeps (0% interior fill, 0 trailing echo, CD-WF4-06)
    let activeSweeps = 0;
    for (let i = 0; i < SWEEP_POOL_SIZE; i++) {
      const sw = sweepPool[i];
      if (!sw.active) continue;
      const elapsed = clockMs - sw.startMs;
      if (elapsed >= sw.durationMs || elapsed < 0) {
        sw.active = false;
        continue;
      }
      activeSweeps++;
      activeCount++;
      const p = elapsed / sw.durationMs;
      const alpha = rig.reducedMotion
        ? 0.85 * sw.alphaScale
        : (p < 0.64 ? 1.0 : Math.max(0, 1 - (p - 0.64) / 0.36)) * sw.alphaScale;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2.0;

      if (sw.kind === 'clean_proofread') {
        // Neutral Press-Ink outer 9x9 perimeter gliss (NEVER Mineral-Sage!)
        ctx.strokeStyle = colors.houseSweepInk;
        ctx.strokeRect(1.0, 1.0, bp - 2.0, bp - 2.0);
        countDraw();
      } else if (sw.kind === 'vein9' || sw.kind === 'rung4') {
        // Mineral-Sage outer-rim survey pulse strictly inside M_alpha band (0 crossing lines, 0 sparks)
        const style = computeMAlphaRimStyle(c, metrics.effectiveDpr || 1, rig.highContrast);
        const bandW = style.innerBound - style.outerInset;
        ctx.strokeStyle = colors.veinFocus;
        ctx.lineWidth = bandW;
        const inset = style.outerInset + bandW * 0.5;
        if (rig.reducedMotion) {
          ctx.beginPath();
          for (let k = 0; k < M_ALPHA_CELLS_SORTED.length; k++) {
            const idx = M_ALPHA_CELLS_SORTED[k];
            appendChamferSubpath(ctx, metrics.colX[CELL_COL[idx]], metrics.rowY[CELL_ROW[idx]], c, inset, style.bevel);
          }
          ctx.stroke();
          countDraw();
        } else if (sw.kind === 'rung4') {
          // W6-S5-05: 3 concentric radial rings outward from center (4,4) over 460 ms
          for (let rIdx = 0; rIdx < RUNG4_RINGS.length; rIdx++) {
            const win = RUNG4_RING_WINDOWS[rIdx];
            const lr = (p - win[0]) / (win[1] - win[0]);
            if (lr <= 0 || lr >= 1) continue;
            const ra = lr < 0.28 ? (1 - (1 - lr / 0.28) * (1 - lr / 0.28)) : (1 - (lr - 0.28) / 0.72);
            if (ra <= 0.02) continue;
            ctx.globalAlpha = ra * sw.alphaScale;
            const ringCells = RUNG4_RINGS[rIdx];
            ctx.beginPath();
            for (let k = 0; k < ringCells.length; k++) {
              const idx = ringCells[k];
              appendChamferSubpath(ctx, metrics.colX[CELL_COL[idx]], metrics.rowY[CELL_ROW[idx]], c, inset, style.bevel);
            }
            ctx.stroke();
            countDraw();
          }
        } else {
          // W6-S5-05: Stagger vein9 completion north-to-south across M_ALPHA_CELLS_SORTED over 460 ms (<= 3 batched draws)
          let mask0 = 0;
          let mask1 = 0;
          let mask2 = 0;
          for (let k = 0; k < M_ALPHA_CELLS_SORTED.length; k++) {
            const startFrac = (k / 8) * 0.42;
            const lk = (p - startFrac) / 0.58;
            if (lk <= 0 || lk >= 1) continue;
            const la = lk < 0.35 ? (lk / 0.35) : ((1 - lk) / 0.65);
            if (la < 0.40) mask0 |= (1 << k);
            else if (la < 0.78) mask1 |= (1 << k);
            else mask2 |= (1 << k);
          }
          for (let b = 0; b < 3; b++) {
            const bm = b === 0 ? mask0 : (b === 1 ? mask1 : mask2);
            if (!bm) continue;
            ctx.globalAlpha = VEIN_BUCKET_ALPHAS[b] * sw.alphaScale;
            ctx.beginPath();
            for (let k = 0; k < M_ALPHA_CELLS_SORTED.length; k++) {
              if ((bm & (1 << k)) === 0) continue;
              const idx = M_ALPHA_CELLS_SORTED[k];
              appendChamferSubpath(ctx, metrics.colX[CELL_COL[idx]], metrics.rowY[CELL_ROW[idx]], c, inset, style.bevel);
            }
            ctx.stroke();
            countDraw();
          }
        }
      } else if (sw.houseIndex >= 0 && sw.houseIndex < 27) {
        // 1-draw Zone-D outer perimeter Press-Ink rule around row, col, or 3x3 box (0% interior fill!)
        ctx.strokeStyle = colors.houseSweepInk;
        let rx = 0;
        let ry = 0;
        let rw = bp;
        let rh = bp;
        if (sw.houseIndex < 9) {
          rx = metrics.colX[0];
          ry = metrics.rowY[sw.houseIndex];
          rw = metrics.colX[9] - rx;
          rh = c;
        } else if (sw.houseIndex < 18) {
          const col = sw.houseIndex - 9;
          rx = metrics.colX[col];
          ry = metrics.rowY[0];
          rw = c;
          rh = metrics.rowY[9] - ry;
        } else {
          const b = sw.houseIndex - 18;
          const br = ((b / 3) | 0) * 3;
          const bc = (b % 3) * 3;
          rx = metrics.colX[bc];
          ry = metrics.rowY[br];
          rw = (metrics.colX[bc + 2] + c) - rx;
          rh = (metrics.rowY[br + 2] + c) - ry;
        }
        if (!rig.reducedMotion && typeof ctx.setLineDash === 'function') {
          // W6-S5-05: easeOutQuart progressive perimeter trace in a single draw call (0% interior fill)
          const perim = 2 * (rw + rh);
          const inv = 1 - p;
          const ease = 1 - inv * inv * inv * inv;
          ctx.setLineDash([Math.max(1, perim * ease), perim]);
          ctx.lineDashOffset = 0;
        }
        ctx.strokeRect(rx, ry, rw, rh);
        countDraw();
      }
      ctx.restore();
    }
    if (activeSweeps > stats.poolWatermarks.sweeps) stats.poolWatermarks.sweeps = activeSweeps;

    // 2. Dynamic 32-Pair Non-Collinear Vein Conflict / Hint Arcs (<= 2 active, gutter-biased Bezier, alpha <= 0.72)
    let activeArcs = 0;
    for (let i = 0; i < VEIN_ARC_POOL_SIZE; i++) {
      const arc = veinArcPool[i];
      if (!arc.active) continue;
      const elapsed = clockMs - arc.startMs;
      const dur = rig.reducedMotion ? 220 : arc.durationMs;
      if (elapsed >= dur || elapsed < 0) {
        arc.active = false;
        continue;
      }
      activeArcs++;
      activeCount++;
      const rA = CELL_ROW[arc.cellA];
      const cA = CELL_COL[arc.cellA];
      const rB = CELL_ROW[arc.cellB];
      const cB = CELL_COL[arc.cellB];
      // Dynamically verify non-collinear (CD-WF4-06: all 32 non-collinear M_alpha pairs)
      if (rA === rB || cA === cB) continue;

      const x1 = metrics.colX[cA] + c * 0.5;
      const y1 = metrics.rowY[rA] + c * 0.5;
      const x2 = metrics.colX[cB] + c * 0.5;
      const y2 = metrics.rowY[rB] + c * 0.5;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      // Clip start/end outside endpoint Zone C so arcs never cross digits
      const trim = c * 0.52;
      const sx = x1 + (dx / len) * trim;
      const sy = y1 + (dy / len) * trim;
      const ex = x2 - (dx / len) * trim;
      const ey = y2 - (dy / len) * trim;
      // Bias Bezier control point along cell gutter perpendicular to chord
      const bow = Math.min(28, len * 0.16);
      const cx = (sx + ex) * 0.5 - (dy / len) * bow;
      const cy = (sy + ey) * 0.5 + (dx / len) * bow;

      const p = elapsed / dur;
      const alpha = rig.reducedMotion ? 0.55 : Math.min(0.72, 0.72 * (1 - p * 0.65));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = arc.kind === 'hint' ? colors.hintColor : colors.conflictColor;
      ctx.lineWidth = 1.5;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();
      ctx.restore();
      countDraw();
    }
    if (activeArcs > stats.poolWatermarks.arcs) stats.poolWatermarks.arcs = activeArcs;

    return activeCount;
  }

  function drawGivenRefusalDynamic(ctx, clockMs, colors) {
    if (!refusalState.active || refusalState.cell < 0) return 0;
    const elapsed = clockMs - refusalState.startMs;
    const pose = evalGivenRefusalPose(elapsed, rig.reducedMotion);
    if (pose.done) {
      refusalState.active = false;
      refusalState.cell = -1;
      return 0;
    }

    const idx = refusalState.cell;
    const ox = metrics.colX[CELL_COL[idx]];
    const oy = metrics.rowY[CELL_ROW[idx]];
    const c = metrics.cellCss;
    const digit = boardState && boardState.grid ? (boardState.grid[idx] | 0) : 0;
    const veinOn = Boolean(boardState && isVeinMode(boardState.mode));
    const isVein = veinOn && IS_VEIN_CELL[idx] === 1;
    const barRect = computeRmRefusalBarRect(c, {
      isVein,
      highContrast: rig.highContrast,
      effectiveDpr: metrics.effectiveDpr || 1,
    });
    const cacheState = offscreenCaches.getState();
    const opt = cacheState.opticalGiven || { font: `700 ${Math.round(0.64 * c)}px ${GIVEN_SERIF_STACK}`, yOffsetPx: 0 };

    ctx.save();
    ctx.beginPath();
    if (barRect.isVein) {
      // Clip strictly inside intact M_alpha rim so refusal tint never overwrites Vein walls or (4,4) pockets
      appendChamferSubpath(ctx, ox, oy, c, barRect.clipInset, barRect.clipBevel);
    } else {
      // Clip strictly inside Focus Ring inner halo [haloEnd .. c - haloEnd]
      ctx.rect(ox + barRect.clipInset, oy + barRect.clipInset, c - 2 * barRect.clipInset, c - 2 * barRect.clipInset);
    }
    ctx.clip();

    ctx.fillStyle = rig.reducedMotion ? colors.rmRefusalFill : colors.surfaces[resolveCellSurfaceKey(idx)];
    ctx.fillRect(ox + barRect.clipInset, oy + barRect.clipInset, c - 2 * barRect.clipInset, c - 2 * barRect.clipInset);
    countDraw();

    if (pose.showBaseBar) {
      // W6-S4-10: 180 ms crisp 1.5px neutral horizontal press-lock base bar along cell bottom (both polarities)
      ctx.fillStyle = colors.rmRefusalBar;
      ctx.fillRect(ox + barRect.x, oy + barRect.y, barRect.width, barRect.height);
      countDraw();
    }

    if (digit > 0) {
      ctx.fillStyle = colors.givenDigit;
      ctx.font = opt.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(digit), ox + c * 0.5 + pose.dx, oy + c * 0.5 + opt.yOffsetPx);
      countDraw();
    }
    ctx.restore();
    return 1;
  }

  function drawVictoryStampDynamic(ctx, clockMs, colors) {
    if (!victoryState.active) return 0;
    const elapsed = clockMs - victoryState.startMs;
    const pose = evalVictoryStampPose(elapsed, rig.reducedMotion);

    if (rig.reducedMotion || elapsed >= 1250) {
      victoryState.active = false;
      return 0;
    }

    if (pose.outerSealAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = pose.outerSealAlpha;
      ctx.strokeStyle = colors.houseSweepInk;
      ctx.lineWidth = 2.0;
      ctx.strokeRect(1.0, 1.0, metrics.boardPx - 2.0, metrics.boardPx - 2.0);
      ctx.restore();
      countDraw();
    }

    if (pose.visible) {
      const sc = ensureVictoryStampCanvas();
      if (sc) {
        ctx.save();
        ctx.globalAlpha = pose.alpha;
        ctx.translate(metrics.boardPx * 0.5, metrics.boardPx * 0.5);
        ctx.rotate((pose.angleDeg * Math.PI) / 180);
        ctx.scale(pose.scaleX, pose.scaleY);
        ctx.drawImage(sc, -stampCssW * 0.5, -stampCssH * 0.5, stampCssW, stampCssH);
        ctx.restore();
        countDraw();
      }
    }

    return elapsed < 1250 ? 1 : 0;
  }

  function drawBlockingPeerPulseDynamic(ctx, clockMs, colors) {
    if (!peerPulseState.active || peerPulseState.count <= 0 || rig.pureNewsprint) return 0;
    const elapsed = clockMs - peerPulseState.startMs;
    if (elapsed >= peerPulseState.durationMs || elapsed < 0) {
      peerPulseState.active = false;
      peerPulseState.count = 0;
      return 0;
    }
    const p = elapsed / peerPulseState.durationMs;
    const alpha = rig.reducedMotion ? 0.65 : Math.sin(Math.PI * p) * 0.85;
    if (alpha <= 0.01) return 1;
    const c = metrics.cellCss;
    const inset = metrics.radial.haloEnd + 0.75;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = colors.proofreadColor;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (let i = 0; i < peerPulseState.count; i++) {
      const idx = peerPulseState.cells[i];
      if (idx < 0 || idx >= CELL_COUNT) continue;
      ctx.rect(metrics.colX[CELL_COL[idx]] + inset, metrics.rowY[CELL_ROW[idx]] + inset, c - inset * 2, c - inset * 2);
    }
    ctx.stroke();
    ctx.restore();
    countDraw();
    return 1;
  }

  function renderAt(clockMs = rig.animClockMs) {
    if (!boardCtx || !metrics || !settledCanvas) return 0;
    lastClockMs = clockMs;
    frameDrawCalls = 0;

    // W6-S6-02: Flush any pending single-cell dirty invalidations before blitting settledCanvas
    if (boardState && offscreenCaches.hasDirtyCells()) {
      const pending = offscreenCaches.consumeDirtyCells(dirtyScratch);
      if (pending === null) rebuildSettledCache();
      else if (pending.length > 0) repaintCells(pending);
    }

    // Retire & bake finished strokes/notes into settledCanvas BEFORE blitting onto boardCtx (0 blank-cell frames!)
    settleCompletedPools(clockMs);

    const dpr = metrics.effectiveDpr || 1;
    const colors = resolveColors();

    boardCtx.save();
    boardCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    boardCtx.clearRect(0, 0, metrics.canvasCssWidth, metrics.canvasCssHeight);

    // Translate to (boardOriginX, boardOriginY) leaving clipped topBleedPx / rightBleedPx for Row-0/Col-8 nib
    boardCtx.translate(metrics.boardOriginX, metrics.boardOriginY);

    // Draw 1: Blit unified settledBoardCache (1 draw for entire 9x9 paper, grain, smudges, M_alpha, Givens, digits, notes)
    boardCtx.drawImage(settledCanvas, 0, 0, metrics.boardPx, metrics.boardPx);
    countDraw();

    // Dynamic overlays strictly ordered per 6-tier priority stack
    const activeCrumbs = drawPlanarCrumbs(boardCtx, clockMs, colors);
    const activeWrites = drawActiveStrokesAndNotes(boardCtx, clockMs, colors);
    const activeRefusal = drawGivenRefusalDynamic(boardCtx, clockMs, colors);
    const activePeerPulse = drawBlockingPeerPulseDynamic(boardCtx, clockMs, colors);
    drawDiagnosticMarksDynamic(boardCtx, colors);
    const hintSuppressesFocus = Boolean(boardState?.activeHint && boardState.activeHint.stage >= 2);
    if (boardState && !isBoardSolved(boardState) && !hintSuppressesFocus && boardState.selectedCell >= 0) {
      drawFocusRingDynamic(boardCtx, boardState.selectedCell, colors);
    }
    drawVeinFocusDynamic(boardCtx, colors);
    const activeSweeps = drawSweepsAndArcs(boardCtx, clockMs, colors);
    const activeHand = drawAtomicHand(boardCtx, clockMs, colors);
    const activeVictory = drawVictoryStampDynamic(boardCtx, clockMs, colors);

    boardCtx.restore();

    const activeTotal = activeCrumbs + activeWrites + activeRefusal + activePeerPulse + activeSweeps + activeHand + activeVictory;
    stats.activeAnimations = activeTotal;
    stats.lastFrameDrawCalls = frameDrawCalls;
    if (frameDrawCalls > stats.peakFrameDrawCalls) stats.peakFrameDrawCalls = frameDrawCalls;
    return activeTotal;
  }

  function hasActiveVisuals() {
    if (handState.mode !== 'hidden') return true;
    if (refusalState.active) return true;
    if (peerPulseState.active) return true;
    if (victoryState.active && !rig.reducedMotion && (lastClockMs - victoryState.startMs) < 1250) return true;
    for (let i = 0; i < STROKE_POOL_SIZE; i++) if (strokePool[i].active) return true;
    for (let i = 0; i < NOTE_POOL_SIZE; i++) if (notePool[i].active) return true;
    for (let i = 0; i < CRUMB_POOL_SIZE; i++) if (crumbPool[i].active) return true;
    for (let i = 0; i < SWEEP_POOL_SIZE; i++) if (sweepPool[i].active) return true;
    for (let i = 0; i < VEIN_ARC_POOL_SIZE; i++) if (veinArcPool[i].active) return true;
    return false;
  }

  function stopLoop() {
    if (rafId !== null && cancelFrameFn) cancelFrameFn(rafId);
    rafId = null;
    rAFActive = false;
    stats.rAFActive = false;
  }

  function tickLoop() {
    rafId = null;
    const active = renderAt(nowFn());
    if (active > 0 && requestFrameFn) {
      rAFActive = true;
      stats.rAFActive = true;
      rafId = requestFrameFn(tickLoop);
    } else {
      rAFActive = false;
      stats.rAFActive = false;
    }
  }

  function startLoop() {
    if (rafId !== null) return;
    if (!hasActiveVisuals()) {
      rAFActive = false;
      stats.rAFActive = false;
      return;
    }
    if (!requestFrameFn) {
      renderAt(lastClockMs);
      rAFActive = false;
      stats.rAFActive = false;
      return;
    }
    rAFActive = true;
    stats.rAFActive = true;
    rafId = requestFrameFn(tickLoop);
  }

  // --- Public Mutation & Animation API ---

  function markCellDirty(cellIdx) {
    return offscreenCaches.markCellDirty(cellIdx);
  }

  function markCellsDirty(cells) {
    return offscreenCaches.markCellsDirty(cells);
  }

  function releaseBuffers() {
    stopLoop();
    if (settledCanvas) {
      evictCanvas(settledCanvas);
      settledCanvas = null;
      settledCtx = null;
      stats.bufferEvictions++;
    }
    evictVictoryStamp();
    evictCanvas(boardCanvas);
    offscreenCaches.dispose();
    lastBufferKey = '';
    lastSettledKey = '';
    veinFocusPathKey = '';
    updateVramStats();
  }

  function setLayout(nextMetrics, opts = {}) {
    // W6-S6-07: Defer heavy full-board Desk buffer allocation while sitting idle on Cold Cover
    if (!boardState && (opts.deferBuffers || options.lazyBuffers || isCanvasHiddenInDom(boardCanvas))) {
      metrics = nextMetrics;
      if (settledCanvas) {
        evictCanvas(settledCanvas);
        settledCanvas = null;
        settledCtx = null;
        stats.bufferEvictions++;
      }
      if (boardCanvas.width !== 0 || boardCanvas.height !== 0) {
        evictCanvas(boardCanvas);
      }
      lastBufferKey = '';
      lastSettledKey = '';
      updateVramStats();
      return;
    }
    ensureBuffers(nextMetrics);
    if (boardState) {
      rebuildSettledCache();
      renderAt(rig.animClockMs);
    }
  }

  function setBoardState(nextState, opts = {}) {
    boardState = nextState;
    if (!metrics) return;
    if (!settledCanvas || boardCanvas.width === 0 || boardCanvas.height === 0) {
      ensureBuffers(metrics);
    } else {
      const colors = resolveColors();
      offscreenCaches.sync({
        metrics,
        theme: rig.theme,
        highContrast: rig.highContrast,
        noteColor: colors.notesColor,
        extraNoteStrokePx: 0,
      });
      updateVramStats();
    }

    // W6-S5-02: Cancel any active strokePool/notePool entries whose cell digit/note bit no longer matches nextState
    if (nextState) {
      const ng = nextState.grid;
      const ngiv = nextState.givens;
      const nmn = nextState.manualNotes;
      for (let i = 0; i < STROKE_POOL_SIZE; i++) {
        const slot = strokePool[i];
        if (!slot.active) continue;
        const cIdx = slot.cell;
        const curD = ng ? (ng[cIdx] | 0) : 0;
        const isGiv = ngiv ? (ngiv[cIdx] | 0) !== 0 : false;
        if (isGiv || curD !== slot.digit) {
          slot.active = false;
          offscreenCaches.markCellDirty(cIdx);
          if (handState.mode === 'nib' && handState.cell === cIdx) {
            handState.mode = 'hidden';
            handState.flickStartMs = -1;
          }
        }
      }
      for (let i = 0; i < NOTE_POOL_SIZE; i++) {
        const slot = notePool[i];
        if (!slot.active) continue;
        const cIdx = slot.cell;
        const curD = ng ? (ng[cIdx] | 0) : 0;
        const rawM = nmn ? (nmn[cIdx] & 0x1ff) : 0;
        const hasBit = (rawM & (CELL_DIGIT_BIT[slot.digit] || 0)) !== 0;
        if (curD !== 0 || (slot.removing ? hasBit : !hasBit)) {
          slot.active = false;
          offscreenCaches.markCellDirty(cIdx);
        }
      }
      if (handState.mode === 'eraser' && ng) {
        for (let i = 0; i < handState.eraserCount && i < 3; i++) {
          const eCell = handState.eraserCells[i];
          if (eCell >= 0 && eCell < CELL_COUNT && (ng[eCell] | 0) !== 0) {
            handState.eraserDigits[i] = 0;
            if (handState.cell === eCell) handState.mode = 'hidden';
          }
        }
      }
    }

    const ah = nextState?.activeHint;
    const hintKey = ah
      ? `${ah.stage}:${(ah.proofCells || []).join(',')}:${(ah.targetCells || []).join(',')}:${(ah.houses || []).join(',')}`
      : 'none';
    // W6-S6-02: Exclude sel/selDigit from full-rebuild key so interactive selections & edits use targeted cell invalidation
    const nextSettledKey = `${rig.theme}|${rig.pureNewsprint}|${rig.highContrast}|${rig.forcedColors}|${nextState?.mode}|${hintKey}|${nextState?.puzzleInstanceId}`;

    if (!opts.forceRebuild && !offscreenCaches.isFullBoardDirty() && nextSettledKey === lastSettledKey) {
      const peerTable = isVeinMode(nextState?.mode) ? PEERS_VEIN : PEERS_CLASSIC;
      if (opts.dirtyCells && opts.dirtyCells.length > 0) {
        for (let i = 0; i < opts.dirtyCells.length; i++) {
          const idx = opts.dirtyCells[i];
          if (idx < 0 || idx >= CELL_COUNT) continue;
          offscreenCaches.markCellDirty(idx);
          const curVal = nextState?.grid ? (nextState.grid[idx] | 0) : 0;
          if (opts.includePeers || curVal !== prevGrid[idx]) {
            const peers = peerTable[idx];
            for (let p = 0; p < peers.length; p++) offscreenCaches.markCellDirty(peers[p]);
          }
        }
      }
      const g = nextState?.grid;
      const mn = nextState?.manualNotes;
      const sm = nextState?.smudges;
      for (let i = 0; i < CELL_COUNT; i++) {
        const gVal = g ? (g[i] | 0) : 0;
        const nVal = mn ? (mn[i] & 0x1ff) : 0;
        const sVal = sm ? (sm[i] | 0) : 0;
        const surf = resolveCellSurfaceKey(i);
        if (gVal !== prevGrid[i]) {
          offscreenCaches.markCellDirty(i);
          const peers = peerTable[i];
          for (let p = 0; p < peers.length; p++) offscreenCaches.markCellDirty(peers[p]);
        } else if (nVal !== prevManualNotes[i] || sVal !== prevSmudges[i] || surf !== prevSurfaceKeys[i]) {
          offscreenCaches.markCellDirty(i);
        }
      }
      const pending = offscreenCaches.consumeDirtyCells(dirtyScratch);
      if (pending === null) {
        rebuildSettledCache();
      } else if (pending.length > 0) {
        repaintCells(pending);
        for (let i = 0; i < pending.length; i++) {
          const idx = pending[i];
          prevGrid[idx] = g ? (g[idx] | 0) : 0;
          prevManualNotes[idx] = mn ? (mn[idx] & 0x1ff) : 0;
          prevSmudges[idx] = sm ? (sm[idx] | 0) : 0;
        }
      }
    } else {
      rebuildSettledCache();
      lastSettledKey = nextSettledKey;
    }
    renderAt(opts.clockMs ?? rig.animClockMs);
  }

  function setForcedColorsPalette(paletteOverride) {
    forcedColorsPalette = paletteOverride || null;
    if (metrics && boardState) {
      lastSettledKey = '';
      setBoardState(boardState);
    }
  }

  function enqueueStroke(cellIdx, digit, startMs, opts = {}) {
    if (!metrics || !boardState) return;
    if (rig.reducedMotion) {
      repaintCell(cellIdx);
      renderAt(startMs);
      return;
    }
    // Rapid same-cell snap-to-settled before starting next stroke (CD-WF4-03)
    for (let i = 0; i < STROKE_POOL_SIZE; i++) {
      if (strokePool[i].active && strokePool[i].cell === cellIdx) {
        strokePool[i].active = false;
        repaintCell(cellIdx);
      }
    }
    // Allocate free slot or execute M-08 Oldest-Active Auto-Bake Eviction
    const target = allocBakeSlot(strokePool);
    const style = selectGlyphHandStyle(boardState.puzzleInstanceId || 'issue', cellIdx, digit);
    Object.assign(target, {
      active: true, cell: cellIdx, digit, variant: style.variant, cantRad: style.cantRad, startMs,
      durationMs: getEffectiveDurationMs(digit, opts), isFinal81st: Boolean(opts.isFinal81st),
      cascadeStreak: opts.cascadeStreak || 0, interInputMs: opts.interInputMs ?? 999, seq: ++seqCounter,
    });
    Object.assign(handState, {
      mode: 'nib', cell: cellIdx, digit, variant: style.variant, startMs, durationMs: target.durationMs, flickStartMs: -1,
    });
    repaintCell(cellIdx);
    if (!opts.noStartLoop) startLoop();
  }

  function enqueueNote(cellIdx, digit, removing, startMs, opts = {}) {
    if (!metrics || !boardState) return;
    if (rig.reducedMotion) {
      repaintCell(cellIdx);
      renderAt(startMs);
      return;
    }
    for (let i = 0; i < NOTE_POOL_SIZE; i++) {
      if (notePool[i].active && notePool[i].cell === cellIdx && notePool[i].digit === digit) {
        notePool[i].active = false;
      }
    }
    const target = allocBakeSlot(notePool);
    Object.assign(target, {
      active: true, cell: cellIdx, digit, variant: (cellIdx + digit) % NOTE_VARIANT_COUNT,
      removing: Boolean(removing), startMs, durationMs: removing ? 65 : 95, seq: ++seqCounter,
    });
    repaintCell(cellIdx);
    if (!opts.noStartLoop) startLoop();
  }

  // Sole particle-spawning event: 1-3 cell Rubber Eraser (4 mobile / 6 desktop planar-friction crumbs, <= 18/24 soft cap).
  function triggerErase(cells, startMs, opts = {}) {
    if (!metrics || !boardState) return;
    const cellList = Array.isArray(cells)
      ? cells
      : (Number.isInteger(cells) && cells >= 0 && cells < CELL_COUNT ? [cells] : []);
    if (cellList.length === 0) return;

    let start = startMs;
    let optArg = opts;
    if (typeof startMs === 'object' || typeof startMs === 'boolean' || startMs === undefined) {
      optArg = startMs ?? {};
      start = rig.animClockMs;
    }
    const resolvedOpts = typeof optArg === 'boolean' ? { noteOnly: optArg } : (optArg || {});
    const noteOnly = Boolean(resolvedOpts.noteOnly);

    // W6-S5-02: Cancel any active strokePool/notePool entries on erased cells immediately
    for (let ci = 0; ci < cellList.length; ci++) {
      const idx = cellList[ci];
      for (let i = 0; i < STROKE_POOL_SIZE; i++) {
        if (strokePool[i].active && strokePool[i].cell === idx) strokePool[i].active = false;
      }
      for (let i = 0; i < NOTE_POOL_SIZE; i++) {
        if (notePool[i].active && notePool[i].cell === idx) notePool[i].active = false;
      }
      if (handState.mode === 'nib' && handState.cell === idx) {
        handState.mode = 'hidden';
        handState.flickStartMs = -1;
      }
    }

    // > 3 cells -> Bulk-Mutation Fold (0 crumbs, 0 multi-eraser cloning, CD-WF4-03)
    if (rig.reducedMotion || cellList.length > 3) {
      repaintCells(cellList);
      renderAt(start);
      return;
    }

    const c = metrics.cellCss;
    const isMobileCell = c < 42;
    const perCellCrumbs = isMobileCell ? 4 : 6;
    const maxRadius = (isMobileCell ? 0.52 : 0.62) * c;

    handState.mode = 'eraser';
    handState.cell = cellList[0];
    handState.startMs = start;
    handState.durationMs = ERASER_DURATION_MS;
    handState.eraserCount = cellList.length;
    handState.eraserDigits[0] = handState.eraserDigits[1] = handState.eraserDigits[2] = 0;
    for (let i = 0; i < cellList.length; i++) {
      const idx = cellList[i];
      handState.eraserCells[i] = idx;
      if (!noteOnly) {
        const explicitD = Array.isArray(resolvedOpts.prevDigits)
          ? (resolvedOpts.prevDigits[i] | 0)
          : (i === 0 && resolvedOpts.prevDigit != null ? (resolvedOpts.prevDigit | 0) : 0);
        const fallbackD = (boardState.givens && (boardState.givens[idx] | 0) !== 0) ? 0 : (prevGrid[idx] | 0);
        const d = explicitD >= 1 && explicitD <= 9 ? explicitD : fallbackD;
        handState.eraserDigits[i] = d >= 1 && d <= 9 ? d : 0;
      }
    }

    // Count active crumbs to honor 18/24 soft cap + 6-slot fade headroom
    let activeNow = 0;
    for (let i = 0; i < CRUMB_POOL_SIZE; i++) if (crumbPool[i].active) activeNow++;

    for (let ci = 0; ci < cellList.length; ci++) {
      const idx = cellList[ci];
      const ox = metrics.colX[CELL_COL[idx]] + c * 0.5;
      const oy = metrics.rowY[CELL_ROW[idx]] + c * 0.5;
      const rng = createRng(`hsg-sudoku|crumbs|${idx}|${Math.floor(start)}`);
      for (let k = 0; k < perCellCrumbs; k++) {
        if (activeNow >= CRUMB_SOFT_CAP) break;
        let slot = null;
        for (let s = 0; s < CRUMB_POOL_SIZE; s++) {
          if (!crumbPool[s].active) { slot = crumbPool[s]; break; }
        }
        if (!slot) break;
        const angle = (k / perCellCrumbs) * Math.PI * 2 + (rng.next() - 0.5) * 0.55;
        slot.active = true;
        slot.ox = ox;
        slot.oy = oy;
        slot.dirX = Math.cos(angle);
        slot.dirY = Math.sin(angle);
        slot.maxDist = maxRadius * (0.45 + rng.next() * 0.55);
        slot.size = isMobileCell ? (1.5 + rng.next() * 0.9) : (2.2 + rng.next() * 1.4);
        slot.startMs = start;
        slot.rot = rng.next() * Math.PI;
        activeNow++;
      }
    }

    repaintCells(cellList);
    if (!resolvedOpts.noStartLoop) startLoop();
  }

  function triggerGivenRefusal(cellIdx, startMs, opts = {}) {
    if (!metrics || cellIdx < 0 || cellIdx >= CELL_COUNT) return false;
    if (boardState && boardState.givens && (boardState.givens[cellIdx] | 0) === 0) return false;
    refusalState.active = true;
    refusalState.cell = cellIdx;
    refusalState.startMs = startMs;
    if (!opts.noStartLoop) startLoop();
    return true;
  }

  function triggerBlockingPeerPulse(cells, startMs = rig.animClockMs, opts = {}) {
    if (!metrics || !cells || cells.length === 0 || rig.pureNewsprint) return false;
    const count = Math.min(peerPulseState.cells.length, cells.length);
    for (let i = 0; i < count; i++) peerPulseState.cells[i] = cells[i] | 0;
    peerPulseState.count = count;
    peerPulseState.startMs = startMs;
    peerPulseState.durationMs = opts.durationMs || PEER_PULSE_DURATION_MS;
    peerPulseState.active = true;
    if (!opts.noStartLoop) startLoop();
    return true;
  }

  function triggerSweep(kind, houseIndex, startMs, opts = {}) {
    let slot = null;
    for (let i = 0; i < SWEEP_POOL_SIZE; i++) {
      if (!sweepPool[i].active) { slot = sweepPool[i]; break; }
    }
    if (!slot) slot = sweepPool[0];
    slot.active = true;
    slot.kind = kind;
    slot.houseIndex = houseIndex;
    slot.startMs = startMs;
    slot.durationMs = opts.durationMs
      || (kind === 'vein9'
        ? VEIN_RIPPLE_DURATION_MS
        : (kind === 'rung4'
          ? RUNG4_PULSE_DURATION_MS
          : (kind === 'clean_proofread' ? CLEAN_PROOFREAD_DURATION_MS : HOUSE_SWEEP_DURATION_MS)));
    slot.alphaScale = opts.alphaScale ?? 1.0;
    if (!opts.noStartLoop) startLoop();
  }

  function triggerVeinArc(cellA, cellB, kind, startMs, opts = {}) {
    if (CELL_ROW[cellA] === CELL_ROW[cellB] || CELL_COL[cellA] === CELL_COL[cellB]) return false;
    let slot = null;
    for (let i = 0; i < VEIN_ARC_POOL_SIZE; i++) {
      if (!veinArcPool[i].active) { slot = veinArcPool[i]; break; }
    }
    if (!slot) slot = veinArcPool[0];
    slot.active = true;
    slot.cellA = cellA;
    slot.cellB = cellB;
    slot.kind = kind || 'conflict';
    slot.startMs = startMs;
    slot.durationMs = VEIN_ARC_DURATION_MS;
    if (!opts.noStartLoop) startLoop();
    return true;
  }

  function triggerVictoryStamp(startMs, label = 'EXTRA! SOLVED', opts = {}) {
    victoryState.active = !rig.reducedMotion;
    victoryState.startMs = startMs;
    victoryState.label = label;
    if (victoryState.active) {
      ensureVictoryStampCanvas();
      if (!opts.noStartLoop) startLoop();
    } else {
      renderAt(startMs);
    }
  }

  function settleVictoryToRibbon() {
    victoryState.active = false;
    evictVictoryStamp();
    renderAt(rig.animClockMs);
  }

  function getVictoryStampRect() {
    if (!metrics) return null;
    const wCss = Math.min(STAMP_MAX_CSS_W, Math.round(0.68 * metrics.boardPx));
    const hCss = Math.min(STAMP_MAX_CSS_H, Math.round(wCss * 0.34));
    return {
      x: (metrics.boardPx - wCss) * 0.5,
      y: (metrics.boardPx - hCss) * 0.5,
      width: wCss,
      height: hCss,
      angleDeg: -7,
      boardOriginX: metrics.boardOriginX,
      boardOriginY: metrics.boardOriginY,
    };
  }

  // L0_SYSTEM_BARRIER: synchronously bake all active strokes/notes into settledBoardCache BEFORE clearing slots.
  function flushToSettled() {
    stopLoop();
    const dirty = [];
    for (const pool of [strokePool, notePool]) {
      for (let i = 0; i < pool.length; i++) {
        if (pool[i].active) { dirty.push(pool[i].cell); pool[i].active = false; }
      }
    }
    clearEphemeralPools();
    if (victoryState.active && (rig.reducedMotion || (rig.animClockMs - victoryState.startMs) >= 1250)) {
      victoryState.active = false;
    }
    if (dirty.length > 0) repaintCells(dirty);
    renderAt(rig.animClockMs);
  }

  // L0_SYSTEM_BARRIER for newGame()/Edition Switch: abort all pools and evict victory-stamp canvas (w=h=0).
  function abortAllPools() {
    stopLoop();
    for (let i = 0; i < STROKE_POOL_SIZE; i++) strokePool[i].active = false;
    for (let i = 0; i < NOTE_POOL_SIZE; i++) notePool[i].active = false;
    clearEphemeralPools();
    victoryState.active = false;
    evictVictoryStamp();
    stats.activeAnimations = 0;
  }

  function isIdle() {
    return !hasActiveVisuals();
  }

  function perfStats() {
    updateVramStats();
    return {
      fullBoardBuffers: stats.fullBoardBuffers,
      maxFullBoardBuffers: BUDGETS.maxFullBoardBuffers,
      rAFActive,
      canvasBackingBytes: stats.canvasBackingBytes,
      microAtlasBytes: stats.microAtlasBytes,
      totalVramBytes: stats.totalVramBytes,
      settledCacheRebuilds: stats.settledCacheRebuilds,
      dirtyCellRepaints: stats.dirtyCellRepaints,
      lastFrameDrawCalls: stats.lastFrameDrawCalls,
      peakFrameDrawCalls: stats.peakFrameDrawCalls,
      shadowBlurCalls: stats.shadowBlurCalls,
      bufferEvictions: stats.bufferEvictions,
      activeAnimations: stats.activeAnimations,
      poolWatermarks: { ...stats.poolWatermarks },
      materialCaches: offscreenCaches.getMetrics(),
    };
  }

  function dispose() {
    disposed = true;
    detachOldStandardFontWatch();
    abortAllPools();
    if (settledCanvas) {
      evictCanvas(settledCanvas);
      settledCanvas = null;
      settledCtx = null;
      stats.bufferEvictions++;
    }
    evictCanvas(boardCanvas);
    offscreenCaches.dispose();
    updateVramStats();
  }

  return {
    boardCanvas,
    setLayout,
    setBoardState,
    setForcedColorsPalette,
    markCellDirty,
    markCellsDirty,
    releaseBuffers,
    repaintCell,
    repaintCells,
    rebuildSettledCache,
    notifyFontLoaded,
    renderAt,
    enqueueStroke,
    enqueueNote,
    triggerErase,
    triggerGivenRefusal,
    triggerBlockingPeerPulse,
    triggerPeerPulse: triggerBlockingPeerPulse,
    triggerSweep,
    triggerVeinArc,
    triggerVictoryStamp,
    settleVictoryToRibbon,
    getVictoryStampRect,
    flushToSettled,
    abortAllPools,
    isIdle,
    perfStats,
    dispose,
  };
}
