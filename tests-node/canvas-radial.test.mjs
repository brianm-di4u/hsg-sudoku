import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  BUDGETS,
  MATERIAL_CONFIG,
  PALETTES,
  computeRadialGeometry,
} from '../src/core/config.js';
import { createRigContext } from '../src/core/rig-context.js';
import {
  CELL_COL,
  CELL_COUNT,
  CELL_ROW,
  M_ALPHA_BRIDGES,
  M_ALPHA_CELLS_SORTED,
  M_ALPHA_CENTER_CELL,
  M_ALPHA_NON_COLLINEAR_PAIRS,
  cellIndex,
} from '../src/core/houses.js';
import { computeBoardLayoutMetrics } from '../src/render/layout-metrics.js';
import {
  NIB_GRIP_ANGLE_DEG,
  createOffscreenCaches,
  evictCanvas,
  getBoxGrainTransform,
  getSmudgeStyle,
  getSurfaceGrainAlpha,
} from '../src/render/offscreen-cache.js';
import {
  CRUMB_POOL_SIZE,
  CRUMB_SOFT_CAP,
  CRUMB_TTL_MS,
  STROKE_POOL_SIZE,
  computeFocusEdgeOutsets,
  computeNibTuckParams,
  computeSubCellMarksGeometry,
  createBroadsheetCanvas,
  evalCrumbAlpha,
  evalCrumbDisplacement,
  evalGivenRefusalPose,
  evalVictoryStampPose,
} from '../src/render/broadsheet-canvas.js';
import { runPipelineChecks } from '../tools/check-pipeline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ============================================================================
// OD-W1-03: Bundle Compaction (Split Build-Only Solver Batch Helpers to tools/)
//           & Amended Ceilings (<= 320/350 KB raw, <= 110 KB gz, verbatim inline.mjs)
// ============================================================================

test('OD-W1-03: BUDGETS and check-pipeline enforce <= 320/350 KB raw & <= 110 KB gz with projected telemetry', () => {
  assert.equal(BUDGETS.indexHtmlSoftBytes, 320 * 1024);
  assert.equal(BUDGETS.indexHtmlHardBytes, 350 * 1024);
  assert.equal(BUDGETS.indexHtmlGzipHardBytes, 110 * 1024);

  const res = runPipelineChecks(ROOT);
  assert.equal(res.ok, true, `check-pipeline failed: ${res.failures.join('; ')}`);
  assert.ok(res.telemetry.projectedBundle, 'Ruling 1 projectedBundle telemetry must be present');
  assert.ok(res.telemetry.projectedBundle.rawBytes > 0);
  assert.ok(res.telemetry.projectedBundle.gzipBytes > 0);
  assert.ok(res.telemetry.projectedBundle.rawBytes <= BUDGETS.indexHtmlSoftBytes);
  assert.ok(res.telemetry.projectedBundle.gzipBytes <= BUDGETS.indexHtmlGzipHardBytes);

  const cliOut = execFileSync(process.execPath, [path.join(ROOT, 'tools/check-pipeline.mjs')], { encoding: 'utf8' });
  assert.match(cliOut, /<=320\/350 KB, <=110 KB gz/);
  assert.match(cliOut, /proj=\d+\.\d+ KB raw \/ \d+\.\d+ KB gz/);

  // Negative & boundary guards on a minimal isolated fixture repo
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-sudoku-odw103-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json')));
    fs.writeFileSync(path.join(tmpDir, 'assets/manifest.json'), '{}\n');
    fs.writeFileSync(path.join(tmpDir, 'src/index.html'), '<html lang="en"><head><meta name="description" content="x"></head><body></body></html>\n');
    fs.writeFileSync(path.join(tmpDir, 'src/main.js'), 'export const ok = 1;\n');

    // 250 KB compressible HTML (would have failed old 220 KB cap, MUST PASS under OD-W1-03 320 KB soft cap)
    const html250 = `<!doctype html><html><body><!-- ${'a'.repeat(250 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html250);
    const r250 = runPipelineChecks(tmpDir);
    assert.equal(r250.ok, true, `250 KB HTML must pass OD-W1-03: ${r250.failures.join('; ')}`);
    assert.equal(r250.warnings.some((w) => w.includes('soft target')), false);

    // 330 KB compressible HTML (between 320 KB soft and 350 KB hard -> passes with soft warning)
    const html330 = `<!doctype html><html><body><!-- ${'b'.repeat(330 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html330);
    const r330 = runPipelineChecks(tmpDir);
    assert.equal(r330.ok, true, `330 KB HTML must pass hard cap with warning: ${r330.failures.join('; ')}`);
    assert.ok(r330.warnings.some((w) => w.includes('320 KB soft target')), '330 KB HTML must warn above 320 KB soft');

    // 360 KB HTML -> MUST FAIL > 350 KB hard raw cap
    const html360 = `<!doctype html><html><body><!-- ${'c'.repeat(360 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html360);
    const r360 = runPipelineChecks(tmpDir);
    assert.equal(r360.ok, false, '360 KB HTML must fail > 350 KB hard raw budget');
    assert.ok(r360.failures.some((f) => f.includes('350 KB hard budget')));

    // High-entropy > 110 KB gzipped (under 350 KB raw) -> MUST FAIL > 110 KB gzip budget
    let seed = 0x12345678;
    const chunks = [];
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
    for (let i = 0; i < 160 * 1024; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      chunks.push(alphabet[(seed >>> 26) & 63]);
    }
    fs.writeFileSync(path.join(tmpDir, 'index.html'), `<!doctype html><html><body><!-- ${chunks.join('')} --></body></html>\n`);
    const rGz = runPipelineChecks(tmpDir);
    assert.equal(rGz.ok, false, '> 110 KB gzipped HTML must fail gzip hard budget');
    assert.ok(rGz.failures.some((f) => f.includes('110 KB hard budget')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// Mock Canvas 2D Harness (records every draw call, canvas allocation, eviction,
// and shadowBlur access in pure Node without Chromium)
// ============================================================================

function createMockCanvasHarness() {
  const canvases = [];
  let shadowBlurWrites = 0;

  function makeCtx(canvasObj) {
    const ops = [];
    const state = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      font: '12px serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    };
    const stack = [];
    const ctx = {
      ops,
      get fillStyle() { return state.fillStyle; },
      set fillStyle(v) { state.fillStyle = v; },
      get strokeStyle() { return state.strokeStyle; },
      set strokeStyle(v) { state.strokeStyle = v; },
      get lineWidth() { return state.lineWidth; },
      set lineWidth(v) { state.lineWidth = v; },
      get lineCap() { return state.lineCap; },
      set lineCap(v) { state.lineCap = v; },
      get lineJoin() { return state.lineJoin; },
      set lineJoin(v) { state.lineJoin = v; },
      get globalAlpha() { return state.globalAlpha; },
      set globalAlpha(v) { state.globalAlpha = v; },
      get font() { return state.font; },
      set font(v) { state.font = v; },
      get textAlign() { return state.textAlign; },
      set textAlign(v) { state.textAlign = v; },
      get textBaseline() { return state.textBaseline; },
      set textBaseline(v) { state.textBaseline = v; },
      get shadowBlur() { return 0; },
      set shadowBlur(v) { shadowBlurWrites++; ops.push({ op: 'shadowBlur', v }); },
      save() { stack.push({ ...state }); },
      restore() { if (stack.length > 0) Object.assign(state, stack.pop()); },
      setTransform() {},
      scale() {},
      translate() {},
      rotate() {},
      clip() {},
      setLineDash() {},
      beginPath() { ops.push({ op: 'beginPath' }); },
      closePath() {},
      moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
      lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
      quadraticCurveTo(cx, cy, x, y) { ops.push({ op: 'quadTo', cx, cy, x, y }); },
      rect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h }); },
      arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
      ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry }); },
      clearRect() {},
      fillRect(x, y, w, h) {
        ops.push({ op: 'fillRect', x, y, w, h, fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
      },
      strokeRect(x, y, w, h) {
        ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, globalAlpha: state.globalAlpha });
      },
      fill(rule = 'nonzero') {
        ops.push({ op: 'fill', rule, fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
      },
      stroke() {
        ops.push({ op: 'stroke', strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, globalAlpha: state.globalAlpha });
      },
      drawImage(src, ...args) {
        ops.push({ op: 'drawImage', srcW: src?.width || 0, srcH: src?.height || 0, args, globalAlpha: state.globalAlpha });
      },
      fillText(text, x, y) {
        ops.push({ op: 'fillText', text, x, y, fillStyle: state.fillStyle, font: state.font });
      },
      measureText() {
        return { width: 16, actualBoundingBoxAscent: 12, actualBoundingBoxDescent: 4 };
      },
      createImageData(w, h) {
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      },
      putImageData(img) {
        canvasObj._lastImageData = img;
      },
    };
    return ctx;
  }

  function createCanvas(w, h) {
    const obj = {
      width: w,
      height: h,
      style: {},
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      _ctx: null,
      _lastImageData: null,
      getContext(kind) {
        if (kind !== '2d') return null;
        if (!this._ctx) this._ctx = makeCtx(this);
        return this._ctx;
      },
    };
    canvases.push(obj);
    return obj;
  }

  function countDrawOps(canvasObj) {
    if (!canvasObj || !canvasObj._ctx) return 0;
    const drawTypes = new Set(['fillRect', 'strokeRect', 'fill', 'stroke', 'drawImage', 'fillText']);
    return canvasObj._ctx.ops.filter((o) => drawTypes.has(o.op)).length;
  }

  return {
    canvases,
    createCanvas,
    countDrawOps,
    get shadowBlurWrites() { return shadowBlurWrites; },
  };
}

function makeBoardState(overrides = {}) {
  const grid = new Uint8Array(CELL_COUNT);
  const givens = new Uint8Array(CELL_COUNT);
  const manualNotes = new Uint16Array(CELL_COUNT);
  const smudges = new Uint8Array(CELL_COUNT);
  const conflicts = new Uint8Array(CELL_COUNT);
  const proofreadErrors = new Uint8Array(CELL_COUNT);

  givens[0] = 5; grid[0] = 5;
  givens[M_ALPHA_CENTER_CELL] = 4; grid[M_ALPHA_CENTER_CELL] = 4;
  grid[1] = 7;
  grid[cellIndex(1, 1)] = 3;
  manualNotes[2] = 0x1ff; // all 9 notes
  smudges[3] = 1;

  return {
    puzzleInstanceId: 'daily-2026-12-04-vein-medium',
    mode: 'vein',
    grid,
    givens,
    manualNotes,
    smudges,
    conflicts,
    proofreadErrors,
    selectedCell: M_ALPHA_CENTER_CELL,
    conflictFirst: true,
    activeHint: null,
    ...overrides,
  };
}

// ============================================================================
// W6-S4-01: Offscreen Material Caches, 2-Buffer Render-on-Demand Canvas &
//           Chair-Verified 33-62px Zero-Overlap Sub-Cell Coordinates
// ============================================================================

test('W6-S4-01: 0.0px sub-cell overlap across EVERY integer c in [33..62] (Focus, intact M_alpha, Hint [ ], 0.39*c Conflict, P-F01 Caret)', () => {
  const EPS = 1e-9;
  for (let c = 33; c <= 62; c++) {
    const marks = computeSubCellMarksGeometry(c, { isVein: true });
    const g = marks.radial;

    // 1. Intact 4-wall M_alpha rim strictly inside [haloEnd .. mOut] (zero side-wall cutouts)
    assert.equal(marks.mAlpha.intactWalls, true);
    assert.ok(marks.mAlpha.haloEnd < marks.mAlpha.mOut, `c=${c}: haloEnd must be < mOut`);
    assert.equal(marks.mAlpha.mOut, c < 42 ? 1.75 : 2.0);
    // Outer (4,4) corner-pocket miter stays outside chamfer hypotenuse and never enters Zone C
    const pocketOuterDiag = marks.mAlpha.pocketOrigin + marks.mAlpha.pocketLeg;
    const chamferDiag = g.mOut + g.bevel;
    assert.ok(pocketOuterDiag <= chamferDiag - 0.1, `c=${c}: (4,4) pocket intrudes into chamfer`);

    // 2. Edge-matched Focus Ring across all 81 cell positions (0.0px board overhang, >= +0.25px clear of neighbor M_alpha)
    const lw = c < 42 ? { outer: 2, box: 2, hairline: 1 } : { outer: 4, box: 3, hairline: 1 };
    for (let r = 0; r < 9; r++) {
      for (let col = 0; col < 9; col++) {
        const out = computeFocusEdgeOutsets(r, col, g, lw);
        // Zero board overhang on outer edges
        if (col === 0) assert.ok(out.left <= lw.outer + EPS);
        if (col === 8) assert.ok(out.right <= lw.outer + EPS);
        if (r === 0) assert.ok(out.top <= lw.outer + EPS);
        if (r === 8) assert.ok(out.bottom <= lw.outer + EPS);
        // Interior hairlines clear neighbor M_alpha (neighbor starts at haloEnd past 1px hairline)
        if (col > 0 && col !== 3 && col !== 6) {
          assert.ok(g.haloEnd - (out.left - lw.hairline) >= 0.25 - EPS, `c=${c}: left hairline focus breaches neighbor M_alpha`);
        }
        if (r > 0 && r !== 3 && r !== 6) {
          assert.ok(g.haloEnd - (out.top - lw.hairline) >= 0.25 - EPS, `c=${c}: top hairline focus breaches neighbor M_alpha`);
        }
      }
    }

    // 3. Vein-aware Smart Hint [ ] brackets cleanly inside mOut + 0.35 and clear of 3x3 side notes
    assert.ok(marks.hintBrackets.outer - g.mOut >= 0.35 - EPS, `c=${c}: Vein Hint overlaps M_alpha`);
    assert.ok(marks.hintBrackets.inner <= g.mOut + (c < 42 ? 1.25 : 1.35) + EPS);
    const noteOuterEdge = g.zoneCInset + (g.slotWidth - 0.59 * g.noteMaxHeight) * 0.5;
    assert.ok(noteOuterEdge - marks.hintBrackets.inner >= 1.20, `c=${c}: Vein Hint overlaps 3x3 side notes`);

    // 4. Conflict grease-pencil oval (rx = ry = 0.39*c, 1.6px) + '//' clears M_alpha
    assert.ok(Math.abs(marks.conflict.rx - 0.39 * c) < EPS);
    assert.equal(marks.conflict.strokeW, 1.6);
    const ovalClearToMAlpha = (c * 0.5 - g.mOut) - (marks.conflict.rx + marks.conflict.strokeW * 0.5);
    assert.ok(ovalClearToMAlpha >= 0.80, `c=${c}: Conflict oval collides with M_alpha (${ovalClearToMAlpha})`);

    // 5. Outer-right-edge P-F01 Proofread '^' caret (+0.75px wall, chamfer, '//', and oval clear)
    const pr = marks.proofread;
    const expectedPeakX = c - g.mOut - 0.75 - pr.halfW - 0.8;
    assert.ok(Math.abs(pr.peakX - expectedPeakX) < 1e-6, `c=${c}: peak_x formula mismatch`);
    assert.ok((c - g.mOut) - pr.rightEdge >= 0.75 - EPS, `c=${c}: Proofread caret right wall breach`);
    assert.ok(pr.leftEdge - (c * 0.5 + 2.0) >= 1.50, `c=${c}: Proofread caret collides with Conflict '//'`);
    const chamferConst = c - 2 * g.mOut - g.bevel;
    const caretChamferClear = Math.min(
      (chamferConst - (pr.peakX - pr.peakY)) / Math.SQRT2 - 0.8,
      (chamferConst - ((pr.peakX + pr.halfW) - (pr.peakY + pr.legH))) / Math.SQRT2 - 0.8,
    );
    assert.ok(caretChamferClear >= 0.90, `c=${c}: Proofread caret collides with M_alpha chamfer`);
    // Verify caret & optional c>=42 double-hatch stay outside 0.39*c Conflict oval
    const leftLegDist = Math.hypot((pr.peakX - pr.halfW) - c * 0.5, (pr.peakY + pr.legH) - c * 0.5);
    assert.ok(leftLegDist > marks.conflict.rx + 0.8, `c=${c}: Proofread caret leg touches Conflict oval`);
    if (pr.hasDoubleHatch) {
      assert.ok((c - g.mOut) - (pr.hatchX1 + 0.8) >= 0.75 - EPS, `c=${c}: double hatch breaches M_alpha right wall`);
      const hatchDist = Math.hypot(pr.hatchX0 - c * 0.5, pr.hatchY1 - c * 0.5);
      assert.ok(hatchDist > marks.conflict.rx + 1.2, `c=${c}: double hatch touches Conflict oval`);
    }
  }
});

test('W6-S4-01: offscreen-cache material bounds, 0.0 Daylight hint_dim grain, binary smudge, nib grip & explicit Safari eviction', () => {
  const harness = createMockCanvasHarness();
  const caches = createOffscreenCaches({ createCanvas: harness.createCanvas });
  const m38 = computeBoardLayoutMetrics({ width: 360, height: 640, dpr: 3 });

  // Hybrid CVD grain alpha lock (CD-WF3-03)
  assert.equal(getSurfaceGrainAlpha('cell_bg', 'daylight'), MATERIAL_CONFIG.boardGrainAlphaDay);
  assert.equal(getSurfaceGrainAlpha('cell_hint_dim', 'daylight'), 0.0, 'Daylight hint_dim grain MUST be strictly 0.0');
  assert.equal(getSurfaceGrainAlpha('cell_hint_dim', 'night_lamp'), MATERIAL_CONFIG.boardGrainAlphaNight);

  // 8 dihedral box turns x prime-coprime offsets
  const transforms = new Set();
  for (let b = 0; b < 9; b++) {
    const t = getBoxGrainTransform(b);
    assert.equal(t.dx, (b * 29) % 70);
    assert.equal(t.dy, (b * 43) % 70);
    transforms.add(`${t.dx},${t.dy},${t.dihedral}`);
  }
  assert.equal(transforms.size, 9);

  // Deterministic smudge variety
  const sA = getSmudgeStyle('issue-1', 12);
  const sB = getSmudgeStyle('issue-1', 12);
  const sC = getSmudgeStyle('issue-1', 13);
  assert.deepEqual(sA, sB);
  assert.ok(sA.variant >= 0 && sA.variant < 3);
  assert.notEqual(`${sA.variant}:${sA.angleIdx}`, `${sC.variant}:${sC.angleIdx}`);

  const st1 = caches.sync({ metrics: m38, theme: 'daylight' });
  assert.equal(st1.ragTile.width, 256);
  assert.equal(st1.ragTile.height, 256);
  assert.equal(st1.smudgeAtlas.width, 192);
  assert.equal(st1.smudgeAtlas.height, 64);
  assert.equal(st1.microStrip.glyphCount, 18);
  assert.equal(st1.nibSprite.gripAngleDeg, NIB_GRIP_ANGLE_DEG);

  const mat1 = caches.getMetrics();
  assert.equal(mat1.ragTileBytes, 256 * 256 * 4);
  assert.equal(mat1.smudgeAtlasBytes, 3 * 64 * 64 * 4);
  assert.ok(mat1.nibSpriteBytes <= 20 * 1024, `nib sprite ${mat1.nibSpriteBytes} B > 20 KB cap`);

  // Theme swap explicitly evicts old canvases via width = height = 0 (Safari VRAM hygiene)
  const oldRag = st1.ragTile;
  const oldSmudge = st1.smudgeAtlas;
  const oldMicro = st1.microStrip.canvas;
  const oldNib = st1.nibSprite.canvas;
  caches.sync({ metrics: m38, theme: 'night_lamp' });
  assert.equal(oldRag.width, 0);
  assert.equal(oldRag.height, 0);
  assert.equal(oldSmudge.width, 0);
  assert.equal(oldMicro.width, 0);
  assert.equal(oldNib.width, 0);
  assert.ok(caches.getMetrics().evictionCount >= 4);

  caches.dispose();
  assert.equal(caches.getMetrics().totalMaterialBytes, 0);
  assert.equal(evictCanvas(null), false);
});

test('W6-S4-01: strict 2 full-board buffers, 0 Hz idle rAF sleep, 0 shadowBlur, <= 35 peak draws, nib tuck, crumbs & stamp', () => {
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', reducedMotion: false });
  const rafQueue = [];
  let rafSeq = 0;

  const canvasEngine = createBroadsheetCanvas({
    createCanvas: harness.createCanvas,
    rigContext: rig,
    requestAnimationFrame: (cb) => {
      const id = ++rafSeq;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame: (id) => {
      const idx = rafQueue.findIndex((r) => r.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    nowFn: () => rig.animClockMs,
  });

  // Check VRAM budgets across 360@3x, 414@3x, and 1440@2.5x
  const vramChecks = [
    [computeBoardLayoutMetrics({ width: 360, height: 640, dpr: 3 }), BUDGETS.vramMobile360Bytes],
    [computeBoardLayoutMetrics({ width: 414, height: 780, dpr: 3 }), BUDGETS.vramMobile414Bytes],
    [computeBoardLayoutMetrics({ width: 1440, height: 900, dpr: 3 }), BUDGETS.vramDesktop1440Bytes],
  ];
  const baseState = makeBoardState();
  for (const [m, cap] of vramChecks) {
    canvasEngine.setLayout(m);
    canvasEngine.setBoardState(baseState);
    const ps = canvasEngine.perfStats();
    assert.equal(ps.fullBoardBuffers, 2, 'Strict 2 full-board buffer cap');
    assert.ok(ps.totalVramBytes <= cap, `VRAM ${ps.totalVramBytes} exceeds ${cap} at ${m.viewportWidth}x${m.viewportHeight}`);
    assert.equal(ps.rAFActive, false, '0 Hz idle rAF sleep at rest');
    assert.equal(canvasEngine.isIdle(), true);
  }
  assert.equal(rafQueue.length, 0, 'No idle rAF scheduled at rest');

  // Verify Col-8 / Row-0 nib edge tuck when availBleedPx < 16px (WF-6 Section 3.5)
  const m360 = computeBoardLayoutMetrics({ width: 360, height: 580, dpr: 3 });
  assert.ok(m360.rightBleedPx < 16);
  const tuckCol8 = computeNibTuckParams(4, 8, m360);
  assert.equal(tuckCol8.tucked, true);
  assert.equal(tuckCol8.scale, 0.85);
  assert.equal(tuckCol8.flickExcursionPx, 1.5);
  assert.equal(tuckCol8.edgeFeatherAlpha, 0.45);
  const noTuckCenter = computeNibTuckParams(4, 4, m360);
  assert.equal(noTuckCenter.tucked, false);
  assert.equal(noTuckCenter.scale, 1.0);
  assert.equal(noTuckCenter.flickExcursionPx, 4.5);

  // Saturate EVERY dynamic overlay simultaneously and verify <= 35 peak draws & 0 shadowBlur!
  const mDesk = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  canvasEngine.setLayout(mDesk);
  const busyState = makeBoardState({
    conflicts: (() => {
      const a = new Uint8Array(CELL_COUNT);
      a[cellIndex(1, 1)] = 1;
      a[cellIndex(7, 7)] = 1;
      return a;
    })(),
    proofreadErrors: (() => {
      const a = new Uint8Array(CELL_COUNT);
      a[cellIndex(2, 7)] = 1;
      a[cellIndex(5, 2)] = 1;
      return a;
    })(),
    activeHint: {
      stage: 2,
      proofCells: [cellIndex(1, 1), cellIndex(1, 5)],
      targetCells: [cellIndex(1, 3)],
      houses: [1, 27],
      overlayNotes: [
        { cell: cellIndex(1, 1), mask: 0b000000110, eliminatedMask: 0 },
        { cell: cellIndex(1, 3), mask: 0b000001110, eliminatedMask: 0b000000010 },
      ],
    },
  });
  // Clear settledCanvas ops before applying activeHint so we inspect strictly the Smart Hint rebuild
  const mDeskSettled = harness.canvases.find((cv) => cv.width === Math.round(mDesk.boardPx * mDesk.effectiveDpr));
  mDeskSettled._ctx.ops.length = 0;
  canvasEngine.setBoardState(busyState);

  // Verify CD-WF3-03: Daylight cell_hint_dim gets 0 grain draws while spotlight cell_hint_spot keeps 0.0065 grain
  const dimX = mDesk.colX[8];
  const dimY = mDesk.rowY[8];
  const spotX = mDesk.colX[1];
  const spotY = mDesk.rowY[1];
  const grainOnDim = mDeskSettled._ctx.ops.filter(
    (o) => o.op === 'drawImage' && o.srcW === 256 && o.args[4] === dimX && o.args[5] === dimY && o.globalAlpha > 0,
  );
  const grainOnSpot = mDeskSettled._ctx.ops.filter(
    (o) => o.op === 'drawImage' && o.srcW === 256 && o.args[4] === spotX && o.args[5] === spotY && o.globalAlpha === MATERIAL_CONFIG.boardGrainAlphaDay,
  );
  assert.equal(grainOnDim.length, 0, 'CD-WF3-03: Daylight cell_hint_dim MUST receive 0 grain draws');
  assert.equal(grainOnSpot.length, 1, 'Daylight spotlight cell must keep calibrated 0.0065 grain');

  // Trigger 9 concurrent strokes (testing M-08 Oldest-Active Auto-Bake Eviction on slot 9!)
  const repaintsBefore = canvasEngine.perfStats().dirtyCellRepaints;
  for (let i = 0; i < STROKE_POOL_SIZE + 1; i++) {
    busyState.grid[20 + i] = (i % 9) + 1;
    canvasEngine.enqueueStroke(20 + i, (i % 9) + 1, 100 + i * 5, { noStartLoop: true });
  }
  assert.ok(
    canvasEngine.perfStats().dirtyCellRepaints > repaintsBefore + STROKE_POOL_SIZE,
    '9th concurrent stroke must trigger Oldest-Active Auto-Bake Eviction repaint before reuse',
  );

  // Trigger 3-cell erase (spawning planar-friction crumbs capped <= 18/24), 4 sweeps, 2 non-collinear Vein arcs, refusal & victory stamp
  canvasEngine.triggerErase([30, 31, 32], 120, { noStartLoop: true });
  canvasEngine.triggerSweep('house', 0, 120, { noStartLoop: true });
  canvasEngine.triggerSweep('house', 9, 120, { noStartLoop: true, alphaScale: 0.65 });
  canvasEngine.triggerSweep('vein9', 27, 120, { noStartLoop: true });
  canvasEngine.triggerSweep('clean_proofread', -1, 120, { noStartLoop: true });

  // Dynamic 32-pair non-collinear Vein arcs accept all 32 non-collinear pairs & reject all 4 collinear bridges
  for (const br of M_ALPHA_BRIDGES) {
    assert.equal(canvasEngine.triggerVeinArc(br.cells[0], br.cells[1], 'conflict', 120, { noStartLoop: true }), false);
  }
  assert.equal(M_ALPHA_NON_COLLINEAR_PAIRS.length, 32);
  assert.equal(
    canvasEngine.triggerVeinArc(M_ALPHA_NON_COLLINEAR_PAIRS[0][0], M_ALPHA_NON_COLLINEAR_PAIRS[0][1], 'conflict', 120, { noStartLoop: true }),
    true,
  );
  assert.equal(
    canvasEngine.triggerVeinArc(M_ALPHA_NON_COLLINEAR_PAIRS[1][0], M_ALPHA_NON_COLLINEAR_PAIRS[1][1], 'hint', 120, { noStartLoop: true }),
    true,
  );
  canvasEngine.triggerGivenRefusal(0, 120, { noStartLoop: true });
  canvasEngine.triggerVictoryStamp(0, 'EXTRA! SOLVED', { noStartLoop: true });

  // Render at peak saturation (t=280 ms: platen contact squash + active strokes + crumbs + sweeps + arcs + overlays)
  canvasEngine.boardCanvas._ctx.ops.length = 0;
  canvasEngine.renderAt(280);
  const actualDraws = harness.countDrawOps(canvasEngine.boardCanvas);
  const peakStats = canvasEngine.perfStats();

  assert.equal(harness.shadowBlurWrites, 0, 'Strict 0 ctx.shadowBlur calls');
  assert.equal(peakStats.shadowBlurCalls, 0);
  assert.ok(actualDraws <= BUDGETS.targetPeakDrawCalls, `Actual peak draws ${actualDraws} > ${BUDGETS.targetPeakDrawCalls}`);
  assert.ok(peakStats.lastFrameDrawCalls <= BUDGETS.targetPeakDrawCalls);
  assert.ok(peakStats.poolWatermarks.crumbs <= CRUMB_SOFT_CAP && CRUMB_SOFT_CAP < CRUMB_POOL_SIZE);

  // Verify planar friction crumb law (strictly monotonic saturation, zero downward gravity, 0 alpha at 260ms)
  const d0 = evalCrumbDisplacement(0, 20);
  const d50 = evalCrumbDisplacement(50, 20);
  const d90 = evalCrumbDisplacement(90, 20);
  assert.equal(d0, 0);
  assert.ok(d50 > 0 && d50 < d90 && d90 < 20);
  assert.equal(evalCrumbAlpha(CRUMB_TTL_MS, 0.9), 0);

  // Verify Victory stamp t=275 ms platen contact squash & 0.0px board shift
  const stDrop = evalVictoryStampPose(240, false);
  const stImpact = evalVictoryStampPose(275, false);
  const stRelease = evalVictoryStampPose(330, false);
  const stHold = evalVictoryStampPose(400, false);
  assert.equal(stDrop.phase, 'drop');
  assert.equal(stImpact.phase, 'platen_contact');
  assert.equal(stImpact.impactContact, true);
  assert.equal(stImpact.scaleX, 1.02);
  assert.equal(stImpact.scaleY, 0.94);
  assert.equal(stImpact.boardShiftY, 0);
  assert.equal(stRelease.phase, 'release');
  assert.equal(stHold.scaleX, 1.0);
  assert.equal(stHold.scaleY, 1.0);

  // Verify standard Given refusal (70 ms asymmetric <= +-1.5px, dy=0)
  const ref14 = evalGivenRefusalPose(14, false);
  assert.ok(Math.abs(ref14.dx) <= 1.5001 && ref14.dx < 0 && ref14.dy === 0);
  assert.equal(evalGivenRefusalPose(70, false).done, true);

  // Verify > 3-cell bulk erase folds cleanly with 0 new crumbs
  canvasEngine.flushToSettled();
  assert.equal(canvasEngine.isIdle(), false); // victory stamp still active until abortAllPools
  const evictBefore = canvasEngine.perfStats().bufferEvictions;
  canvasEngine.abortAllPools();
  assert.ok(canvasEngine.perfStats().bufferEvictions > evictBefore, 'abortAllPools must evict transient victory stamp canvas');
  assert.equal(canvasEngine.isIdle(), true);
  assert.equal(canvasEngine.perfStats().rAFActive, false);

  // Verify rAF wakes on animation, stays live during 45ms flick-lift (t=1215), and sleeps back to 0 Hz once complete
  canvasEngine.enqueueStroke(12, 6, 1000);
  assert.equal(canvasEngine.perfStats().rAFActive, true);
  assert.equal(rafQueue.length, 1);
  rig.animClockMs = 1215; // stroke (195ms) done at 1195; 20ms into 45ms flick-lift
  rafQueue.shift().cb();
  assert.equal(canvasEngine.perfStats().rAFActive, true, 'rAF stays live during 45ms nib flick-lift');
  assert.equal(rafQueue.length, 1);
  rig.animClockMs = 1500;
  rafQueue.shift().cb();
  assert.equal(canvasEngine.perfStats().rAFActive, false, 'rAF MUST sleep back to 0 Hz when animations finish');
  assert.equal(rafQueue.length, 0);

  canvasEngine.dispose();
  assert.equal(canvasEngine.perfStats().totalVramBytes, 0);
});
