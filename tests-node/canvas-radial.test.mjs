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
  resolveMicroNoteStrokeWidth,
} from '../src/render/offscreen-cache.js';
import {
  CRUMB_POOL_SIZE,
  CRUMB_SOFT_CAP,
  CRUMB_TTL_MS,
  STROKE_POOL_SIZE,
  computeFocusEdgeOutsets,
  computeMAlphaRimStyle,
  computeNibTuckParams,
  computeRmRefusalBarRect,
  computeSubCellMarksGeometry,
  createBroadsheetCanvas,
  evalCrumbAlpha,
  evalCrumbDisplacement,
  evalGivenRefusalPose,
  evalVictoryStampPose,
} from '../src/render/broadsheet-canvas.js';
import { NOTE_DURATIONS_MS, getEffectiveDurationMs } from '../src/render/glyph-rigs.js';
import { DESK_PHASES, createMotionFsm } from '../src/render/motion-fsm.js';
import {
  DESK_PROP_BINDINGS,
  createArtLoader,
  shouldLoadNightTable,
  shouldLoadVeranda,
} from '../src/render/art-loader.js';
import { runPipelineChecks } from '../tools/check-pipeline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ============================================================================
// OD-W5-01: Ratified Skeuomorphic Bundle Ceilings (<= 650 KB soft / <= 750 KB hard raw,
//           <= 210 KB gz, verbatim inline.mjs, zero manual identifier golfing)
// ============================================================================

test('OD-W5-01: BUDGETS and check-pipeline enforce <= 650/750 KB raw & <= 210 KB gz with exact-inline telemetry', () => {
  assert.equal(BUDGETS.indexHtmlSoftBytes, 650 * 1024);
  assert.equal(BUDGETS.indexHtmlHardBytes, 750 * 1024);
  assert.equal(BUDGETS.indexHtmlGzipHardBytes, 210 * 1024);

  const res = runPipelineChecks(ROOT);
  assert.equal(res.ok, true, `check-pipeline failed: ${res.failures.join('; ')}`);
  assert.ok(res.telemetry.projectedBundle, 'Ruling 1 projectedBundle telemetry must be present');
  assert.equal(res.telemetry.projectedBundle.allSrcWired, true, 'All src/ modules including clippings.js must be wired');
  assert.equal(res.telemetry.projectedBundle.source, 'exact-inline', 'Full wiring must compute exact-inline projection');
  assert.ok(res.telemetry.projectedBundle.rawBytes > 0);
  assert.ok(res.telemetry.projectedBundle.gzipBytes > 0);
  assert.ok(res.telemetry.projectedBundle.rawBytes <= BUDGETS.indexHtmlHardBytes);
  assert.ok(res.telemetry.projectedBundle.gzipBytes <= BUDGETS.indexHtmlGzipHardBytes);

  const cliOut = execFileSync(process.execPath, [path.join(ROOT, 'tools/check-pipeline.mjs')], { encoding: 'utf8' });
  assert.match(cliOut, /<=650\/750 KB, <=210 KB gz/);
  assert.match(cliOut, /proj=\d+\.\d+ KB raw \/ \d+\.\d+ KB gz/);

  // Negative & boundary guards on a minimal isolated fixture repo
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-sudoku-odw501-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json')));
    fs.writeFileSync(path.join(tmpDir, 'assets/manifest.json'), '{}\n');
    fs.writeFileSync(path.join(tmpDir, 'src/index.html'), '<html lang="en"><head><meta name="description" content="x"></head><body></body></html>\n');
    fs.writeFileSync(path.join(tmpDir, 'src/main.js'), 'export const ok = 1;\n');

    // 580 KB compressible HTML (passes cleanly under OD-W5-01 650 KB soft cap with zero warning)
    const html580 = `<!doctype html><html><body><!-- ${'a'.repeat(580 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html580);
    const r580 = runPipelineChecks(tmpDir);
    assert.equal(r580.ok, true, `580 KB HTML must pass OD-W5-01: ${r580.failures.join('; ')}`);
    assert.equal(r580.warnings.some((w) => w.includes('soft target')), false);

    // 670 KB compressible HTML (between 650 KB soft and 750 KB hard -> passes with soft warning)
    const html670 = `<!doctype html><html><body><!-- ${'b'.repeat(670 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html670);
    const r670 = runPipelineChecks(tmpDir);
    assert.equal(r670.ok, true, `670 KB HTML must pass hard cap with warning: ${r670.failures.join('; ')}`);
    assert.ok(r670.warnings.some((w) => w.includes('650 KB soft target')), '670 KB HTML must warn above 650 KB soft');

    // 760 KB HTML -> MUST FAIL > 750 KB hard raw cap
    const html760 = `<!doctype html><html><body><!-- ${'c'.repeat(760 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html760);
    const r760 = runPipelineChecks(tmpDir);
    assert.equal(r760.ok, false, '760 KB HTML must fail > 750 KB hard raw budget');
    assert.ok(r760.failures.some((f) => f.includes('750 KB hard budget')));

    // High-entropy > 210 KB gzipped (under 750 KB raw) -> MUST FAIL > 210 KB gzip budget
    let seed = 0x12345678;
    const chunks = [];
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
    for (let i = 0; i < 305 * 1024; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      chunks.push(alphabet[(seed >>> 26) & 63]);
    }
    fs.writeFileSync(path.join(tmpDir, 'index.html'), `<!doctype html><html><body><!-- ${chunks.join('')} --></body></html>\n`);
    const rGz = runPipelineChecks(tmpDir);
    assert.equal(rGz.ok, false, '> 210 KB gzipped HTML must fail gzip hard budget');
    assert.ok(rGz.failures.some((f) => f.includes('210 KB hard budget')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('OD-W1-03: check-pipeline projectedBundle stays exact-inline & mtime-independent on clean copies/clones and catches unbuilt src growth', () => {
  const copyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-sudoku-clean-copy-'));
  try {
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(copyDir, 'package.json'));
    fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(copyDir, 'index.html'));
    fs.cpSync(path.join(ROOT, 'assets'), path.join(copyDir, 'assets'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'src'), path.join(copyDir, 'src'), { recursive: true });
    if (fs.existsSync(path.join(ROOT, 'vendor'))) {
      fs.cpSync(path.join(ROOT, 'vendor'), path.join(copyDir, 'vendor'), { recursive: true });
    }

    // Simulate clean git clone / worktree / directory copy where index.html predates src/*.js by >50ms
    const staleDate = new Date('2026-12-04T00:00:00Z');
    const freshDate = new Date('2026-12-04T00:05:00Z');
    fs.utimesSync(path.join(copyDir, 'index.html'), staleDate, staleDate);
    fs.utimesSync(path.join(copyDir, 'src/main.js'), freshDate, freshDate);

    const res = runPipelineChecks(copyDir);
    assert.equal(res.ok, true, `Clean copy check-pipeline failed: ${res.failures.join('; ')}`);
    assert.equal(res.telemetry.projectedBundle.source, 'exact-inline', 'Clean copy must compute exact-inline in-memory regardless of mtime');
    assert.equal(res.telemetry.projectedBundle.rawBytes, res.telemetry.indexHtml.rawBytes, 'In-memory bundle must match built index.html byte-for-byte');
    assert.equal(res.telemetry.projectedBundle.gzipBytes, res.telemetry.indexHtml.gzipBytes, 'In-memory gzip must match built index.html byte-for-byte');
    assert.ok(res.telemetry.projectedBundle.rawBytes <= BUDGETS.indexHtmlHardBytes);
    assert.ok(res.telemetry.projectedBundle.gzipBytes <= BUDGETS.indexHtmlGzipHardBytes);

    // Proves in-memory bundling reads live src/ instead of blindly trusting stale index.html
    const mainPath = path.join(copyDir, 'src/main.js');
    fs.appendFileSync(mainPath, `\nconst __unbuiltGrowthProbe = "${'z'.repeat(2048)}";\n`);
    const grown = runPipelineChecks(copyDir);
    assert.ok(
      grown.telemetry.projectedBundle.rawBytes >= res.telemetry.indexHtml.rawBytes + 2000,
      `Unbuilt src growth must reflect immediately in projectedBundle (${grown.telemetry.projectedBundle.rawBytes} vs ${res.telemetry.indexHtml.rawBytes})`,
    );
  } finally {
    fs.rmSync(copyDir, { recursive: true, force: true });
  }
});

// ============================================================================
// Mock Canvas 2D Harness (records every draw call, canvas allocation, eviction,
// and shadowBlur access in pure Node without Chromium)
// ============================================================================

function createMockCanvasHarness() {
  const canvases = [];
  let shadowBlurWrites = 0;
  let opSeq = 0;

  function makeCtx(canvasObj) {
    const ops = [];
    const pushOp = (entry) => { entry.seq = ++opSeq; ops.push(entry); };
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
        pushOp({ op: 'fillRect', x, y, w, h, fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
      },
      strokeRect(x, y, w, h) {
        pushOp({ op: 'strokeRect', x, y, w, h, strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, globalAlpha: state.globalAlpha });
      },
      fill(rule = 'nonzero') {
        pushOp({ op: 'fill', rule, fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
      },
      stroke() {
        pushOp({ op: 'stroke', strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, globalAlpha: state.globalAlpha });
      },
      drawImage(src, ...args) {
        pushOp({ op: 'drawImage', srcRef: src, srcW: src?.width || 0, srcH: src?.height || 0, args, globalAlpha: state.globalAlpha });
      },
      fillText(text, x, y) {
        pushOp({ op: 'fillText', text, x, y, fillStyle: state.fillStyle, font: state.font });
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

// ============================================================================
// W6-S4-03: Calibrated High-Contrast Hairlines (#786F5D Day / #8E8475 Night),
//           0.0 HC Board Grain, M_alpha Solid Fill + >=42px Boost, & >=38px Note Boost
// ============================================================================

test('W6-S4-03: High-Contrast hairlines, M_alpha cell-size boost gating, >=38px micro-note boost & 0.0 grain', () => {
  // 1. Verify exact calibrated HC hairline tokens & rejection of old inverted WF-5 tokens (#574F41 / #ADA291)
  assert.equal(PALETTES.daylight.highContrast.grid_hairline, '#786F5D');
  assert.equal(PALETTES.night_lamp.highContrast.grid_hairline, '#8E8475');
  assert.notEqual(PALETTES.daylight.highContrast.grid_hairline, '#574F41');
  assert.notEqual(PALETTES.night_lamp.highContrast.grid_hairline, '#ADA291');
  assert.equal(MATERIAL_CONFIG.highContrastBoardGrainAlpha, 0.0);

  // 2. Verify M_alpha HC solid fill & +0.35px stroke boost gating across EVERY c in [33..62]
  for (let c = 33; c <= 62; c++) {
    const g = computeRadialGeometry(c);
    const marks = computeSubCellMarksGeometry(c, { isVein: true });
    const hcStyle = computeMAlphaRimStyle(c, 2, true);
    const stdStyle = computeMAlphaRimStyle(c, 2, false);

    assert.equal(hcStyle.mode, 'hc_solid', `c=${c}: HC M_alpha must use solid fill`);
    assert.equal(hcStyle.intactWalls, true);
    assert.equal(hcStyle.outerInset, g.haloEnd, `c=${c}: HC outer inset stays flush at haloEnd`);

    if (c < 42) {
      assert.equal(hcStyle.hcBoostPx, 0, `c=${c}: HC M_alpha +0.35px boost MUST be 0 on c < 42px`);
      assert.equal(hcStyle.innerBound, g.mOut, `c=${c}: HC M_alpha solid fill stays strictly inside m_out on c < 42px`);
      assert.equal(stdStyle.mode, 'single');
    } else {
      assert.equal(hcStyle.hcBoostPx, 0.35, `c=${c}: HC M_alpha +0.35px boost applies strictly on c >= 42px`);
      assert.ok(Math.abs(hcStyle.innerBound - (g.mOut + 0.35)) < 1e-9);
      assert.equal(stdStyle.mode, 'double');
      // Verify HC boosted rim [haloEnd .. m_out + 0.35] still maintains zero overlap with Hint, Conflict & Proofread!
      assert.ok(marks.hintBrackets.outer >= hcStyle.innerBound - 1e-9, `c=${c}: Vein Hint overlaps HC boosted M_alpha`);
      const conflictOuterEdge = c * 0.5 - (marks.conflict.rx + marks.conflict.strokeW * 0.5);
      assert.ok(conflictOuterEdge > hcStyle.innerBound + 1.0, `c=${c}: Conflict oval collides with HC boosted M_alpha`);
      assert.ok(c - marks.proofread.rightEdge > hcStyle.innerBound, `c=${c}: Proofread caret collides with HC boosted M_alpha`);
    }

    // 3. Verify 3x3 micro-note +0.20px HC stroke boost gated strictly to c >= 38px
    const stdNoteW = resolveMicroNoteStrokeWidth(g, { highContrast: false });
    const hcNoteW = resolveMicroNoteStrokeWidth(g, { highContrast: true });
    if (c < 38) {
      assert.equal(hcNoteW, stdNoteW, `c=${c}: HC 3x3 note boost MUST be 0 on 33-37px cells`);
    } else {
      assert.ok(Math.abs((hcNoteW - stdNoteW) - 0.20) < 1e-9, `c=${c}: HC 3x3 note +0.20px boost MUST apply on c >= 38px`);
    }
  }

  // 4. Verify getSurfaceGrainAlpha returns strictly 0.0 on all HC interior cells in both themes
  for (const theme of ['daylight', 'night_lamp']) {
    for (const surf of ['cell_bg', 'cell_vein', 'cell_peer', 'cell_vein_peer', 'cell_match', 'cell_hint_spot', 'cell_hint_dim']) {
      assert.equal(getSurfaceGrainAlpha(surf, theme, true), 0.0, `HC ${theme}/${surf} must have 0.0 board grain`);
    }
    assert.ok(getSurfaceGrainAlpha('sheet_bg', theme, true) > 0, `HC ${theme} sheet_bg margin keeps quiet paper grain`);
  }

  // 5. End-to-end rendered canvas verification in Daylight HC & Night HC across compact (<38), mid (38-41), and desktop (>=42)
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', highContrast: true, animClockMs: 0 });
  const engine = createBroadsheetCanvas({
    createCanvas: harness.createCanvas,
    rigContext: rig,
    nowFn: () => rig.animClockMs,
  });

  // 5a. Compact 320x568 (c=33px < 38px): HC Daylight hairlines #786F5D, 0 grain draws, HC M_alpha evenodd fill, 0 note boost
  const m33 = computeBoardLayoutMetrics({ width: 320, height: 568, dpr: 2 });
  assert.equal(m33.cellCss, 33);
  engine.setLayout(m33);
  const state = makeBoardState({ selectedCell: M_ALPHA_CENTER_CELL });
  const settled33 = harness.canvases.find((cv) => cv.width === Math.round(m33.boardPx * m33.effectiveDpr));
  settled33._ctx.ops.length = 0;
  engine.setBoardState(state);

  const hcDayHairlines = settled33._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#786F5D');
  const oldWf5DayHairlines = settled33._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#574F41');
  const stdDayHairlines = settled33._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === PALETTES.daylight.accents.grid_hairline);
  assert.equal(hcDayHairlines.length, 12, 'HC Daylight must render all 12 interior hairlines in #786F5D');
  assert.equal(oldWf5DayHairlines.length, 0, 'Old inverted #574F41 hairline must NEVER be drawn');
  assert.equal(stdDayHairlines.length, 0, 'Standard hairline must not draw when HC is active');

  const hcDayGrainDraws = settled33._ctx.ops.filter((o) => o.op === 'drawImage' && o.srcW === 256);
  assert.equal(hcDayGrainDraws.length, 0, 'HC Daylight interior cells must receive 0 rag-fiber grain draws');

  const hcDayMAlphaFills = settled33._ctx.ops.filter((o) => o.op === 'fill' && o.rule === 'evenodd' && o.fillStyle === '#174B32');
  assert.equal(hcDayMAlphaFills.length, 9, 'HC Daylight must fill all 9 M_alpha chamfer bands solid (#174B32 evenodd)');

  // Verify dynamic Vein Focus stroke stays strictly inside m_out (bandWidth === 1.0px on c=33)
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(0);
  const veinFocus33 = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === '#174B32');
  assert.ok(veinFocus33, 'Dynamic Vein focus stroke must render when Vein cell is selected');
  assert.ok(Math.abs(veinFocus33.lineWidth - 1.0) < 1e-9, `c=33 HC Vein focus lineWidth=${veinFocus33.lineWidth} must stay 1.0px (0px boost)`);

  // Verify live animating note stroke width on c=33 has 0.0 HC boost
  engine.enqueueNote(2, 5, false, 100, { noStartLoop: true });
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(120);
  const liveNote33 = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === PALETTES.daylight.highContrast.notes_3x3);
  assert.ok(liveNote33, 'Live HC note stroke must render in HC Daylight notes color');
  assert.ok(Math.abs(liveNote33.lineWidth - m33.radial.noteStrokeW) < 1e-9, 'c=33 live note must have 0.0 HC boost');

  // 5b. Mid mobile 375x667 (c=39px: >= 38px note boost ON, < 42px M_alpha boost OFF)
  const m39 = computeBoardLayoutMetrics({ width: 375, height: 667, dpr: 2 });
  assert.ok(m39.cellCss >= 38 && m39.cellCss < 42, `expected 38 <= cellCss < 42, got ${m39.cellCss}`);
  engine.setLayout(m39);
  engine.enqueueNote(2, 6, false, 200, { noStartLoop: true });
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(220);
  const liveNote39 = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === PALETTES.daylight.highContrast.notes_3x3);
  assert.ok(liveNote39);
  assert.ok(Math.abs(liveNote39.lineWidth - (m39.radial.noteStrokeW + 0.20)) < 1e-9, 'c=39 live note MUST get +0.20px HC boost');
  const veinFocus39 = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === '#174B32');
  assert.ok(Math.abs(veinFocus39.lineWidth - 1.0) < 1e-9, 'c=39 HC M_alpha focus MUST still have 0.0 boost (< 42px)');

  // 5c. Desktop Night Lamp HC (c=62px >= 42px): hairlines #8E8475, 0 grain, M_alpha +0.35px boost (#9EE0B9), note +0.20px boost
  rig.theme = 'night_lamp';
  const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  assert.ok(m62.cellCss >= 42);
  engine.setLayout(m62);
  const settled62 = harness.canvases.find((cv) => cv.width === Math.round(m62.boardPx * m62.effectiveDpr));
  settled62._ctx.ops.length = 0;
  engine.setBoardState(state);

  const hcNightHairlines = settled62._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#8E8475');
  const oldWf5NightHairlines = settled62._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#ADA291');
  assert.equal(hcNightHairlines.length, 12, 'HC Night Lamp must render all 12 interior hairlines in #8E8475');
  assert.equal(oldWf5NightHairlines.length, 0, 'Old inverted #ADA291 hairline must NEVER be drawn');

  const hcNightGrainDraws = settled62._ctx.ops.filter((o) => o.op === 'drawImage' && o.srcW === 256);
  assert.equal(hcNightGrainDraws.length, 0, 'HC Night Lamp interior cells must receive 0 rag-fiber grain draws');

  const hcNightMAlphaFills = settled62._ctx.ops.filter((o) => o.op === 'fill' && o.rule === 'evenodd' && o.fillStyle === '#9EE0B9');
  assert.equal(hcNightMAlphaFills.length, 9, 'HC Night Lamp must fill all 9 M_alpha chamfer bands solid (#9EE0B9 evenodd)');

  const hcNightGiven = settled62._ctx.ops.filter((o) => o.op === 'fillText' && o.fillStyle === PALETTES.night_lamp.highContrast.given_digit);
  assert.ok(hcNightGiven.length > 0, 'HC Night Lamp Givens must use highContrast.given_digit');

  engine.enqueueNote(2, 7, false, 300, { noStartLoop: true });
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(320);
  const veinFocus62 = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === '#9EE0B9');
  assert.ok(veinFocus62);
  assert.ok(Math.abs(veinFocus62.lineWidth - 1.35) < 1e-9, `c>=42 HC Night Vein focus lineWidth=${veinFocus62.lineWidth} must equal 1.35px (+0.35px boost)`);
  const liveNote62 = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === PALETTES.night_lamp.highContrast.notes_3x3);
  assert.ok(liveNote62);
  assert.ok(Math.abs(liveNote62.lineWidth - (m62.radial.noteStrokeW + 0.20)) < 1e-9, 'c>=42 HC Night live note MUST get +0.20px boost');

  // 5d. Verify toggling HC -> Standard evicts old micro-note strip and restores standard hairline & grain
  const matEvictBefore = engine.perfStats().materialCaches.evictionCount;
  rig.highContrast = false;
  settled62._ctx.ops.length = 0;
  engine.setBoardState(state);
  assert.ok(engine.perfStats().materialCaches.evictionCount > matEvictBefore, 'Toggling HC must evict stale micro-note strip');
  const stdNightHairlines = settled62._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === PALETTES.night_lamp.accents.grid_hairline);
  assert.equal(stdNightHairlines.length, 12, 'Disabling HC must restore standard Night Lamp hairline');
  const stdNightGrain = settled62._ctx.ops.filter((o) => o.op === 'drawImage' && o.srcW === 256);
  assert.ok(stdNightGrain.length > 0, 'Disabling HC must restore Night Lamp rag-fiber board grain');

  // Verify offscreenCaches micro-note strip glyphStrokeW matches HC gating directly
  const caches = createOffscreenCaches({ createCanvas: harness.createCanvas });
  const s33Hc = caches.sync({ metrics: m33, theme: 'daylight', highContrast: true });
  assert.ok(Math.abs(s33Hc.microStrip.glyphStrokeW - m33.radial.noteStrokeW) < 1e-9);
  const s39Hc = caches.sync({ metrics: m39, theme: 'daylight', highContrast: true });
  assert.ok(Math.abs(s39Hc.microStrip.glyphStrokeW - (m39.radial.noteStrokeW + 0.20)) < 1e-9);
  caches.dispose();

  engine.dispose();
});

// ============================================================================
// W6-S4-10: Reduced-Motion Given-Refusal Detent
//           (180 ms Night #38312B / Day #EFE5CF fill + 1.5px neutral base bar, 0px shake)
// ============================================================================

test('W6-S4-10: Reduced-Motion Given-Refusal renders 180 ms Night #38312B / Day #EFE5CF + 1.5px press-lock bar with 0px shake & 0px overlap', () => {
  // 1. Canonical config tokens (Night upgraded from #2E2924 -> #38312B; 180 ms; 1.5px bar)
  assert.equal(PALETTES.night_lamp.accents.rm_refusal_fill, '#38312B');
  assert.notEqual(PALETTES.night_lamp.accents.rm_refusal_fill, '#2E2924');
  assert.equal(PALETTES.night_lamp.accents.rm_refusal_bar, '#D8CCB4');
  assert.equal(PALETTES.daylight.accents.rm_refusal_fill, '#EFE5CF');
  assert.equal(PALETTES.daylight.accents.rm_refusal_bar, '#2A2420');
  assert.equal(MATERIAL_CONFIG.rmRefusalDurationMs, 180);
  assert.equal(MATERIAL_CONFIG.rmRefusalBarHeightPx, 1.5);

  // 2. Deterministic pose timing & 0.0px shake invariant
  for (const t of [0, 1, 90, 179]) {
    const pose = evalGivenRefusalPose(t, true);
    assert.equal(pose.active, true, `RM refusal must be active at t=${t}ms`);
    assert.equal(pose.done, false);
    assert.equal(pose.dx, 0, 'RM refusal must have 0.0px horizontal shake');
    assert.equal(pose.dy, 0, 'RM refusal must have 0.0px vertical shake');
    assert.equal(pose.showBaseBar, true, `RM press-lock base bar must show at t=${t}ms`);
    assert.equal(pose.barHeightPx, 1.5);
    assert.equal(pose.durationMs, 180);
  }
  const donePose = evalGivenRefusalPose(180, true);
  assert.equal(donePose.active, false);
  assert.equal(donePose.done, true);
  assert.equal(donePose.showBaseBar, false);
  assert.equal(donePose.dx, 0);
  assert.equal(donePose.dy, 0);

  // Standard motion must NOT show the RM base bar
  assert.equal(evalGivenRefusalPose(20, false).showBaseBar, false);

  // 3. Verify 0.0px Focus halo & M_alpha collision across EVERY c in [33..62] (Classic & Vein, Std & HC)
  for (let c = 33; c <= 62; c++) {
    const g = computeRadialGeometry(c);
    const classicBar = computeRmRefusalBarRect(c, { isVein: false });
    assert.equal(classicBar.height, 1.5);
    assert.ok(classicBar.x >= g.haloEnd + 0.99, `c=${c}: Classic bar intrudes on left Focus halo`);
    assert.ok(classicBar.x + classicBar.width <= c - g.haloEnd - 0.99, `c=${c}: Classic bar intrudes on right Focus halo`);
    assert.ok(classicBar.y + classicBar.height <= c - g.haloEnd + 1e-9, `c=${c}: Classic bar intrudes on bottom Focus halo`);

    for (const hc of [false, true]) {
      const rim = computeMAlphaRimStyle(c, 2, hc);
      const veinBar = computeRmRefusalBarRect(c, { isVein: true, highContrast: hc, effectiveDpr: 2 });
      assert.equal(veinBar.height, 1.5);
      assert.ok(veinBar.x >= rim.innerBound + rim.bevel - 1e-9, `c=${c} hc=${hc}: Vein bar collides with left 45-deg chamfer`);
      assert.ok(veinBar.x + veinBar.width <= c - (rim.innerBound + rim.bevel) + 1e-9, `c=${c} hc=${hc}: Vein bar collides with right 45-deg chamfer`);
      assert.ok(veinBar.y + veinBar.height <= c - rim.innerBound - 0.34, `c=${c} hc=${hc}: Vein bar collides with bottom M_alpha wall`);
    }
  }

  // 4. End-to-end rendered canvas verification in BOTH Night Lamp and Daylight polarities
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'night_lamp', reducedMotion: true, animClockMs: 0 });
  const rafQueue = [];
  let nextId = 1;
  const engine = createBroadsheetCanvas({
    createCanvas: harness.createCanvas,
    rigContext: rig,
    requestAnimationFrame: (cb) => { const id = nextId++; rafQueue.push({ id, cb }); return id; },
    cancelAnimationFrame: (id) => {
      const idx = rafQueue.findIndex((r) => r.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    nowFn: () => rig.animClockMs,
  });

  const mDesk = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(mDesk);
  const state = makeBoardState({ selectedCell: 0 });
  engine.setBoardState(state);

  // 4a. Benign Given tap/selection MUST NOT trigger refusal detent
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(0);
  assert.equal(engine.boardCanvas._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#38312B').length, 0);
  assert.equal(engine.boardCanvas._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#D8CCB4').length, 0);

  // 4b. Non-Given cell rejects triggerGivenRefusal
  assert.equal(engine.triggerGivenRefusal(1, 100), false, 'Mutable cell must not trigger Given refusal');

  // 4c. Night Lamp RM refusal on Classic Given (cell 0)
  assert.equal(engine.triggerGivenRefusal(0, 100), true);
  assert.equal(engine.perfStats().rAFActive, true);
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(190); // elapsed = 90 ms (< 180 ms)

  const nightFill = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === '#38312B');
  const oldNightFill = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === '#2E2924');
  const nightBar = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === '#D8CCB4' && o.h === 1.5);
  const nightDigit = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fillText' && o.text === '5');
  assert.ok(nightFill, 'Night Lamp RM refusal must render #38312B interior fill');
  assert.equal(oldNightFill, undefined, 'Deprecated #2E2924 fill must NEVER be drawn');
  assert.ok(nightBar, 'Night Lamp RM refusal must render crisp 1.5px #D8CCB4 horizontal press-lock base bar');
  assert.ok(nightBar.w > mDesk.cellCss * 0.5, 'Press-lock base bar must span cell bottom clearly');
  assert.ok(nightDigit && Math.abs(nightDigit.x - (mDesk.colX[0] + mDesk.cellCss * 0.5)) < 1e-9, 'RM Given digit must render with 0.0px shake');

  // At t=280 ms (elapsed = 180 ms), RM refusal completes cleanly and rAF sleeps to 0 Hz
  rig.animClockMs = 280;
  engine.boardCanvas._ctx.ops.length = 0;
  while (rafQueue.length > 0) rafQueue.shift().cb();
  assert.equal(engine.perfStats().rAFActive, false, 'rAF must sleep back to 0 Hz at 180 ms');
  assert.equal(engine.boardCanvas._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#D8CCB4' && o.h === 1.5).length, 0);

  // 4d. Daylight RM refusal on Thermal Vein center Given (4,4) at compact 33px
  rig.theme = 'daylight';
  const m33 = computeBoardLayoutMetrics({ width: 320, height: 568, dpr: 2 });
  engine.setLayout(m33);
  engine.setBoardState(makeBoardState({ selectedCell: M_ALPHA_CENTER_CELL }));
  assert.equal(engine.triggerGivenRefusal(M_ALPHA_CENTER_CELL, 500, { noStartLoop: true }), true);
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(600); // elapsed = 100 ms (< 180 ms)

  const dayFill = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === '#EFE5CF');
  const dayBar = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === '#2A2420' && o.h === 1.5);
  const dayDigit = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fillText' && o.text === '4');
  const expectedVeinBar = computeRmRefusalBarRect(m33.cellCss, { isVein: true, highContrast: false, effectiveDpr: 2 });
  const ox4 = m33.colX[4];
  const oy4 = m33.rowY[4];
  assert.ok(dayFill, 'Daylight RM refusal must render #EFE5CF interior fill');
  assert.ok(dayBar, 'Daylight RM refusal must render crisp 1.5px #2A2420 horizontal press-lock base bar');
  assert.ok(Math.abs(dayBar.x - (ox4 + expectedVeinBar.x)) < 1e-9);
  assert.ok(Math.abs(dayBar.y - (oy4 + expectedVeinBar.y)) < 1e-9);
  assert.ok(Math.abs(dayBar.w - expectedVeinBar.width) < 1e-9);
  assert.ok(dayDigit && Math.abs(dayDigit.x - (ox4 + m33.cellCss * 0.5)) < 1e-9, 'Daylight Vein RM Given digit must have 0.0px shake');

  engine.dispose();
});

// ============================================================================
// W6-S4-01 Follow-Up Guards: Zero-Blink Completion Commit Order &
//                            settledBoardCache Peer/Same-Digit Invalidation
// ============================================================================

test('W6-S4-01: zero-blink completion commit order on exact finish frame (standalone renderAt & motion-fsm evalClock)', () => {
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', reducedMotion: false, animClockMs: 0 });
  const engine = createBroadsheetCanvas({
    createCanvas: harness.createCanvas,
    rigContext: rig,
    nowFn: () => rig.animClockMs,
  });

  const mDesk = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(mDesk);
  const state = makeBoardState({ mode: 'classic', selectedCell: -1 });
  state.grid[4] = 0;
  state.givens[4] = 0;
  engine.setBoardState(state);

  const settledCanvas = harness.canvases.find((cv) => cv !== engine.boardCanvas && cv.width === Math.round(mDesk.boardPx * mDesk.effectiveDpr));
  assert.ok(settledCanvas, 'found offscreen settledBoardCache canvas');
  const playerColor = PALETTES.daylight.foregrounds.player_digit;

  // 1. Standalone renderAt() exact completion frame (t = startMs + durationMs)
  const startMs = 100;
  const durMs = getEffectiveDurationMs(6, {});
  state.grid[4] = 6;
  engine.enqueueStroke(4, 6, startMs, { noStartLoop: true });
  // Mid-stroke draws live ribbon onto boardCanvas; settledCanvas has no player digit fill for cell 4
  settledCanvas._ctx.ops.length = 0;
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(startMs + Math.floor(durMs * 0.5));
  const midLiveFills = engine.boardCanvas._ctx.ops.filter((o) => o.op === 'fill' && o.rule === 'nonzero' && o.fillStyle === playerColor);
  assert.ok(midLiveFills.length > 0, 'mid-stroke must draw live graphite ribbon on boardCanvas');

  // Exact completion frame: settledCanvas MUST bake finished digit BEFORE boardCtx.drawImage(settledCanvas, ...)
  settledCanvas._ctx.ops.length = 0;
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(startMs + durMs);

  const blitOp = engine.boardCanvas._ctx.ops.find((o) => o.op === 'drawImage' && o.srcRef === settledCanvas);
  const bakedDigitOps = settledCanvas._ctx.ops.filter((o) => o.op === 'fill' && o.rule === 'nonzero' && o.fillStyle === playerColor);
  assert.ok(blitOp, 'boardCanvas must blit settledCanvas on completion frame');
  assert.ok(bakedDigitOps.length > 0, 'settledCanvas must bake completed player digit on completion frame');
  assert.ok(
    bakedDigitOps.every((o) => o.seq < blitOp.seq),
    `zero-blink invariant violated: settled digit bake seq (${bakedDigitOps.map((o) => o.seq)}) must precede board blit seq (${blitOp.seq})`,
  );

  // 2. Stolen-nib completion (stroke 1 finishes while stroke 2 owns nib, and rAF sleeps afterward)
  state.grid[5] = 2;
  state.grid[6] = 3;
  const dur2 = getEffectiveDurationMs(2, {});
  engine.enqueueStroke(5, 2, 500, { noStartLoop: true });
  engine.enqueueStroke(6, 3, 510, { noStartLoop: true });
  settledCanvas._ctx.ops.length = 0;
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(500 + dur2);
  const blitStolen = engine.boardCanvas._ctx.ops.find((o) => o.op === 'drawImage' && o.srcRef === settledCanvas);
  const bakedStolen = settledCanvas._ctx.ops.filter((o) => o.op === 'fill' && o.rule === 'nonzero' && o.fillStyle === playerColor);
  assert.ok(bakedStolen.length > 0 && bakedStolen.every((o) => o.seq < blitStolen.seq), 'stolen-nib stroke must bake BEFORE blit');
  engine.flushToSettled();

  // 3. Note pool completion commits BEFORE blit
  state.grid[7] = 0;
  state.manualNotes[7] = 1 << (4 - 1);
  engine.setBoardState(state, { dirtyCells: [7] });
  engine.enqueueNote(7, 4, false, 900, { noStartLoop: true });
  settledCanvas._ctx.ops.length = 0;
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(900 + NOTE_DURATIONS_MS[4]);
  const blitNote = engine.boardCanvas._ctx.ops.find((o) => o.op === 'drawImage' && o.srcRef === settledCanvas);
  const noteRepaintOps = settledCanvas._ctx.ops.filter((o) => o.op === 'fillRect' && o.x === mDesk.colX[7] && o.y === mDesk.rowY[0]);
  assert.ok(noteRepaintOps.length > 0 && noteRepaintOps.every((o) => o.seq < blitNote.seq), 'completed note must repaint settledCanvas BEFORE blit');

  // 4. Driven through createMotionFsm / fsm.animAt() (evalClock -> drainPool -> cv.renderAt)
  rig.animClockMs = 0;
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: engine,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });
  state.grid[8] = 8;
  const committed = fsm.commitDigitStroke({ cell: 8, digit: 8, puzzleInstanceId: state.puzzleInstanceId });
  assert.equal(committed.ok, true);
  fsm.animAt(committed.durationMs - 1);
  settledCanvas._ctx.ops.length = 0;
  engine.boardCanvas._ctx.ops.length = 0;
  fsm.animAt(committed.durationMs);

  const fsmBlit = engine.boardCanvas._ctx.ops.find((o) => o.op === 'drawImage' && o.srcRef === settledCanvas);
  const fsmBaked = settledCanvas._ctx.ops.filter((o) => o.op === 'fill' && o.rule === 'nonzero' && o.fillStyle === playerColor);
  assert.ok(fsmBlit, 'fsm.animAt completion frame must blit settledCanvas');
  assert.ok(fsmBaked.length > 0, 'fsm.animAt completion frame must bake player digit into settledCanvas');
  assert.ok(
    fsmBaked.every((o) => o.seq < fsmBlit.seq),
    `motion-fsm zero-blink violated: settled bake seq (${fsmBaked.map((o) => o.seq)}) must precede blit seq (${fsmBlit.seq})`,
  );

  fsm.dispose();
  engine.dispose();
});

test('W6-S4-01: settledBoardCache refreshes same-digit match washes (selDigit) and derived-mask peer notes on placeDigit/erase', () => {
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', reducedMotion: true, animClockMs: 0 });
  const engine = createBroadsheetCanvas({
    createCanvas: harness.createCanvas,
    rigContext: rig,
    nowFn: () => rig.animClockMs,
  });

  const mDesk = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(mDesk);

  // Classic board: cell 0 selected (empty), peer cell 1 has manual note '3', non-peer cell 21 has Given '3',
  // non-selected cell 50 (empty) has peer cell 51 with manual note '7'.
  const grid = new Uint8Array(CELL_COUNT);
  const givens = new Uint8Array(CELL_COUNT);
  const manualNotes = new Uint16Array(CELL_COUNT);
  givens[21] = 3; grid[21] = 3; // (row 2, col 3) — NOT a peer of cell 0 (row 0, col 0)
  manualNotes[1] = 1 << (3 - 1); // peer of cell 0 (same row)
  manualNotes[51] = 1 << (7 - 1); // peer of cell 50 (row 5, col 6 vs col 5)

  const state = {
    puzzleInstanceId: 'cache-invalidation-test',
    mode: 'classic',
    grid,
    givens,
    manualNotes,
    smudges: new Uint8Array(CELL_COUNT),
    conflicts: new Uint8Array(CELL_COUNT),
    proofreadErrors: new Uint8Array(CELL_COUNT),
    selectedCell: 0,
    conflictFirst: true,
    activeHint: null,
  };

  engine.setBoardState(state);
  const settledCanvas = harness.canvases.find((cv) => cv !== engine.boardCanvas && cv.width === Math.round(mDesk.boardPx * mDesk.effectiveDpr));
  assert.ok(settledCanvas);

  const cellBg = PALETTES.daylight.surfaces.cell_bg;
  const cellMatch = PALETTES.daylight.surfaces.cell_match;
  const hasNoteInCell = (ops, cellIdx) => {
    const ox = mDesk.colX[CELL_COL[cellIdx]];
    const oy = mDesk.rowY[CELL_ROW[cellIdx]];
    const c = mDesk.cellCss;
    return ops.some((o) => o.op === 'drawImage' && o.srcW !== 256 && o.args.length >= 6 && o.args[4] >= ox && o.args[4] < ox + c && o.args[5] >= oy && o.args[5] < oy + c);
  };
  const cellFillColor = (ops, cellIdx) => {
    const ox = mDesk.colX[CELL_COL[cellIdx]];
    const oy = mDesk.rowY[CELL_ROW[cellIdx]];
    const found = ops.find((o) => o.op === 'fillRect' && o.x === ox && o.y === oy && o.w === mDesk.cellCss && o.h === mDesk.cellCss);
    return found ? found.fillStyle : null;
  };

  // Case 1: Place '3' into already-selected cell 0 passing { dirtyCells: [0] }
  // MUST invalidate settledKey via selDigit -> highlight non-peer cell 21 as cell_match AND hide peer cell 1's note '3'
  state.grid[0] = 3;
  settledCanvas._ctx.ops.length = 0;
  engine.setBoardState(state, { dirtyCells: [0] });
  assert.equal(cellFillColor(settledCanvas._ctx.ops, 21), cellMatch, 'non-peer cell 21 holding 3 must switch to cell_match when selDigit becomes 3');
  assert.equal(hasNoteInCell(settledCanvas._ctx.ops, 1), false, 'peer cell 1 derived-mask note 3 must hide immediately on placeDigit');

  // Case 2: Erase '3' from selected cell 0 passing { dirtyCells: [0] }
  // MUST revert non-peer cell 21 to cell_bg AND resurface peer cell 1's manual note '3'
  state.grid[0] = 0;
  settledCanvas._ctx.ops.length = 0;
  engine.setBoardState(state, { dirtyCells: [0] });
  assert.equal(cellFillColor(settledCanvas._ctx.ops, 21), cellBg, 'non-peer cell 21 must revert to cell_bg when selDigit clears');
  assert.equal(hasNoteInCell(settledCanvas._ctx.ops, 1), true, 'peer cell 1 derived-mask note 3 must resurface immediately on erase');

  // Case 3: Non-selected placement into cell 50 passing { dirtyCells: [50] } (selDigit stays 0!)
  // MUST expand dirtyCells to peers without full 81-cell rebuild, hiding peer cell 51's note '7' and resurfacing on erase
  const rebuildsBefore = engine.perfStats().settledCacheRebuilds;
  state.grid[50] = 7;
  settledCanvas._ctx.ops.length = 0;
  engine.setBoardState(state, { dirtyCells: [50] });
  assert.equal(engine.perfStats().settledCacheRebuilds, rebuildsBefore, 'non-selected dirtyCells edit keeps fast dirty-cell path');
  assert.ok(cellFillColor(settledCanvas._ctx.ops, 51) !== null, 'peer cell 51 must be repainted when cell 50 digit changes');
  assert.equal(hasNoteInCell(settledCanvas._ctx.ops, 51), false, 'peer cell 51 derived-mask note 7 must hide on non-selected placement');

  state.grid[50] = 0;
  settledCanvas._ctx.ops.length = 0;
  engine.setBoardState(state, { dirtyCells: [50] });
  assert.equal(hasNoteInCell(settledCanvas._ctx.ops, 51), true, 'peer cell 51 derived-mask note 7 must resurface on non-selected erase');

  engine.dispose();
});

// ============================================================================
// Wave-7 Track B Regressions: W6-S5-06, W6-S4-06, W6-S6-01 & W6-S6-02
// ============================================================================

test('W6-S5-06: Switching selection directly between two cells holding the SAME digit repaints 1.5px baseline on both without full rebuild', () => {
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', reducedMotion: true, animClockMs: 0 });
  const engine = createBroadsheetCanvas({
    createCanvas: harness.createCanvas,
    rigContext: rig,
    nowFn: () => rig.animClockMs,
  });

  const mDesk = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(mDesk);

  // Two non-peer cells (0 and 20) both hold digit 5
  const grid = new Uint8Array(CELL_COUNT);
  const givens = new Uint8Array(CELL_COUNT);
  givens[0] = 5; grid[0] = 5;
  givens[20] = 5; grid[20] = 5;
  const state = {
    puzzleInstanceId: 'w6-s5-06-same-digit-sel',
    mode: 'classic',
    grid,
    givens,
    manualNotes: new Uint16Array(CELL_COUNT),
    smudges: new Uint8Array(CELL_COUNT),
    conflicts: new Uint8Array(CELL_COUNT),
    proofreadErrors: new Uint8Array(CELL_COUNT),
    selectedCell: 0,
    digitFirstLocked: 0,
    conflictFirst: true,
    activeHint: null,
  };

  engine.setBoardState(state);
  const settledCanvas = harness.canvases.find((cv) => cv !== engine.boardCanvas && cv.width === Math.round(mDesk.boardPx * mDesk.effectiveDpr));
  assert.ok(settledCanvas);
  const focusColor = PALETTES.daylight.foregrounds.focus_ring;

  const hasBaselineBar = (ops, cellIdx) => {
    const ox = mDesk.colX[CELL_COL[cellIdx]];
    const oy = mDesk.rowY[CELL_ROW[cellIdx]];
    const c = mDesk.cellCss;
    return ops.some((o) => o.op === 'fillRect' && o.fillStyle === focusColor && o.h === 1.5 && o.x >= ox && o.x < ox + c && o.y >= oy && o.y < oy + c);
  };
  const cellRepainted = (ops, cellIdx) => {
    const ox = mDesk.colX[CELL_COL[cellIdx]];
    const oy = mDesk.rowY[CELL_ROW[cellIdx]];
    return ops.some((o) => o.op === 'fillRect' && o.x === ox && o.y === oy && o.w === mDesk.cellCss && o.h === mDesk.cellCss);
  };

  // Initial state: cell 0 selected (NO baseline bar), cell 20 matches 5 (HAS baseline bar)
  assert.equal(hasBaselineBar(settledCanvas._ctx.ops, 0), false, 'Selected cell 0 must NOT have same-digit baseline bar');
  assert.equal(hasBaselineBar(settledCanvas._ctx.ops, 20), true, 'Unselected matching cell 20 MUST have same-digit baseline bar');

  // Switch selection directly from cell 0 -> cell 20 (same digit 5 -> cell_match surface key unchanged on both!)
  const rebuildsBefore = engine.perfStats().settledCacheRebuilds;
  state.selectedCell = 20;
  settledCanvas._ctx.ops.length = 0;
  engine.setBoardState(state);

  assert.equal(engine.perfStats().settledCacheRebuilds, rebuildsBefore, 'Same-digit selection change must use fast dirty-cell path');
  assert.equal(cellRepainted(settledCanvas._ctx.ops, 0), true, 'Previous selected cell 0 must be marked dirty and repainted');
  assert.equal(cellRepainted(settledCanvas._ctx.ops, 20), true, 'New selected cell 20 must be marked dirty and repainted');
  assert.equal(hasBaselineBar(settledCanvas._ctx.ops, 0), true, 'Previously selected cell 0 must now render 1.5px baseline bar');
  assert.equal(hasBaselineBar(settledCanvas._ctx.ops, 20), false, 'Newly selected cell 20 must clear 1.5px baseline bar');

  // Deselect to -1 while Digit-First 5 stays locked -> cell 20 stays cell_match and MUST regain 1.5px baseline bar!
  state.selectedCell = -1;
  state.digitFirstLocked = 5;
  settledCanvas._ctx.ops.length = 0;
  engine.setBoardState(state);
  assert.equal(cellRepainted(settledCanvas._ctx.ops, 20), true, 'Deselecting cell 20 under Digit-First lock must mark cell 20 dirty');
  assert.equal(hasBaselineBar(settledCanvas._ctx.ops, 20), true, 'Deselected cell 20 under Digit-First lock must repaint 1.5px baseline bar');

  engine.dispose();
});

test('W6-S4-06: DPR <= 1.05 enforces 1.05px micro-note ink floor with half-pixel-snapped coordinates & zero slotPx drift (honoring CD-WF6-04)', () => {
  const harness = createMockCanvasHarness();
  const caches = createOffscreenCaches({ createCanvas: harness.createCanvas });

  // Verify both compact 1x viewports (844x335 landscape c=34px & 320x568 portrait c=33px, both < 38px)
  for (const vp of [{ width: 844, height: 335, dpr: 1 }, { width: 320, height: 568, dpr: 1 }]) {
    const m1x = computeBoardLayoutMetrics(vp);
    assert.ok(m1x.cellCss < 38, `expected compact <38px cellCss, got ${m1x.cellCss}`);
    assert.equal(m1x.effectiveDpr, 1);

    // Direct stroke-width resolver check: 1x enforces 1.05px floor while 2x preserves 0.85px
    assert.equal(resolveMicroNoteStrokeWidth(m1x.radial, { highContrast: false, dpr: 1 }), 1.05);
    assert.equal(resolveMicroNoteStrokeWidth(m1x.radial, { highContrast: true, dpr: 1 }), 1.05);
    assert.equal(resolveMicroNoteStrokeWidth(m1x.radial, { highContrast: false, dpr: 2 }), m1x.radial.noteStrokeW);
    assert.equal(resolveMicroNoteStrokeWidth(m1x.radial, { highContrast: false }), m1x.radial.noteStrokeW);

    // Sync offscreen microStrip at 1x -> verify 1.05px ink floor, zero slotPx drift, and exact .5 pixel-center snapping
    const s1xStd = caches.sync({ metrics: m1x, theme: 'daylight', highContrast: false });
    assert.equal(s1xStd.microStrip.glyphStrokeW, 1.05);
    assert.equal(s1xStd.microStrip.slotPx, s1xStd.microStrip.slotCss, '1x slotPx must equal slotCss (zero 2px/glyph drift)');
    assert.equal(s1xStd.microStrip.canvas.width, s1xStd.microStrip.slotPx * 18);

    const coordOps = s1xStd.microStrip.canvas._ctx.ops.filter((o) => o.op === 'moveTo' || o.op === 'lineTo');
    assert.ok(coordOps.length > 50, 'micro-note strip must draw glyph strokes');
    for (const op of coordOps) {
      assert.ok(Math.abs((op.x % 1) - 0.5) < 1e-9, `1x micro-note x=${op.x} must snap to exact half-pixel center (.5)`);
      assert.ok(Math.abs((op.y % 1) - 0.5) < 1e-9, `1x micro-note y=${op.y} must snap to exact half-pixel center (.5)`);
    }

    // Verify HC on c < 38 @ 1x still honors CD-WF6-04 zero boost (stays 1.05px, not 1.25px)
    const s1xHc = caches.sync({ metrics: m1x, theme: 'daylight', highContrast: true });
    assert.equal(s1xHc.microStrip.glyphStrokeW, 1.05);
  }

  caches.dispose();
});

test('W6-S6-01 & W6-S6-02: art-loader single ownership — Night Lamp Cover 0 B Daylight fetch, showTabletop firewall & decode-before-reveal props', async () => {
  const manifest = {
    'masthead-engraving': { file: 'masthead-engraving.webp' },
    'masthead-engraving-night': { file: 'masthead-engraving-night.webp' },
    'cover-hero': { file: 'cover-hero.webp' },
    'veranda-table': { file: 'veranda-table.webp' },
    'table-walnut-night': { file: 'table-walnut-night.webp' },
    'prop-cedar-pencil': { file: 'prop-cedar-pencil.webp' },
    'prop-bevel-eraser': { file: 'prop-bevel-eraser.webp' },
    'prop-brass-loupe': { file: 'prop-brass-loupe.webp' },
    'broadsheet-clasp': { file: 'broadsheet-clasp.webp' },
    'seal-wax-brass': { file: 'seal-wax-brass.webp' },
  };

  // Verify all 8 required DESK_PROP_BINDINGS IDs are present
  const bindingIds = DESK_PROP_BINDINGS.map((b) => b.id);
  for (const id of [
    'prop-cedar-pencil-img', 'prop-bevel-eraser-img', 'prop-brass-loupe-img',
    'cover-clasp-img', 'desk-clasp-img', 'keepsake-seal-img', 'pause-seal-img', 'archivist-seal-img',
  ]) {
    assert.ok(bindingIds.includes(id), `DESK_PROP_BINDINGS missing ${id}`);
  }

  // Verify pure tabletop gating helpers accept explicit showTabletop boolean
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 844, showTabletop: false, manifest }), false);
  assert.equal(shouldLoadNightTable({ theme: 'night_lamp', viewportWidth: 844, showTabletop: false, manifest }), false);
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 844, showTabletop: true, manifest }), true);
  assert.equal(shouldLoadNightTable({ theme: 'night_lamp', viewportWidth: 844, showTabletop: true, manifest }), true);

  // Controllable fake DOM + deferred Image constructor to verify decode-before-reveal & exact asset fetches
  const makeEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      src: '',
      hidden: false,
      attrs: {},
      dataset: {},
      children: [],
      parentNode: null,
      get firstChild() { return this.children[0] || null; },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'hidden') this.hidden = true; },
      removeAttribute(k) { delete this.attrs[k]; if (k === 'hidden') this.hidden = false; },
      hasAttribute(k) { return k in this.attrs; },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      insertBefore(c, ref) { c.parentNode = this; const idx = ref ? this.children.indexOf(ref) : -1; if (idx >= 0) this.children.splice(idx, 0, c); else this.children.push(c); return c; },
      querySelector(sel) {
        if (sel.startsWith('#')) return this.children.find((c) => c.id === sel.slice(1)) || null;
        if (sel.startsWith('.')) return this.children.find((c) => (c.className || '').split(/\s+/).includes(sel.slice(1))) || null;
        return this.children.find((c) => c.tagName === sel.toUpperCase()) || null;
      },
    };
    return el;
  };

  const byId = new Map();
  const reg = (tag, id, hidden = false) => { const el = makeEl(tag, id); el.hidden = hidden; byId.set(id, el); return el; };
  const shell = reg('div', 'app-shell');
  const coverHeroLayer = reg('img', 'cover-hero-layer', true);
  const coverHeroScrim = reg('div', 'cover-hero-scrim', true);
  const verandaLayer = reg('img', 'veranda-table-layer', true);
  const nightLayer = reg('img', 'night-table-layer', true);
  const pencilImg = reg('img', 'prop-cedar-pencil-img', true);
  const pencilSvg = reg('svg', 'desk-cedar-pencil-svg', false);
  const eraserImg = reg('img', 'prop-bevel-eraser-img', true);
  const keepsakeSeal = reg('img', 'keepsake-seal-img', true);
  const coverSlot = reg('div', 'cover-slot');
  const coverSvg = makeEl('svg'); coverSvg.className = 'cover-skyline-svg'; coverSlot.appendChild(coverSvg);
  const doc = {
    documentElement: { dataset: {}, style: { setProperty() {} } },
    body: shell,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeEl(tag),
  };

  const requests = [];
  const pendingImages = new Map();
  class DeferredImage {
    set src(url) {
      this._src = url;
      requests.push(url);
      pendingImages.set(url, this);
    }
    get src() { return this._src; }
    decode() { return Promise.resolve(); }
  }

  const loader = createArtLoader({ document: doc, window: { location: { search: '' } }, manifest, Image: DeferredImage });

  // 1. Night Lamp cold-boot Cover engraving: decodes masthead-engraving-night directly (ZERO fetch of Daylight WebP!)
  const covP = loader.loadCoverEngraving(coverSlot, { theme: 'night_lamp' });
  assert.equal(requests.includes('assets/masthead-engraving-night.webp'), true);
  assert.equal(requests.includes('assets/masthead-engraving.webp'), false, 'Night Lamp cold-boot must NEVER fetch Daylight masthead-engraving.webp');
  pendingImages.get('assets/masthead-engraving-night.webp').onload();
  assert.equal(await covP, true);
  assert.equal(loader.getStatus().coverRequested, true);
  assert.equal(loader.getStatus().coverLoaded, true);
  assert.equal(coverSlot.querySelector('#cover-engraving-img').src, 'assets/masthead-engraving-night.webp');

  // 2. syncTabletop single ownership: showTabletop=false on wide 844px viewport fetches 0 B tabletop & hides both layers
  requests.length = 0;
  const noTab = await loader.syncTabletop({ theme: 'daylight', viewportWidth: 844, screen: 'desk', showTabletop: false });
  assert.equal(noTab, false);
  assert.equal(requests.length, 0, 'showTabletop:false must fetch 0 B of tabletop WebPs even at viewportWidth >= 768');
  assert.equal(verandaLayer.hidden, true);
  assert.equal(nightLayer.hidden, true);
  assert.equal(coverHeroLayer.hidden, true);

  // 3. syncTabletop on Cover shows cover-hero & hides both tabletops; Desk with showTabletop:true switches cleanly
  const heroP = loader.syncTabletop({ theme: 'daylight', viewportWidth: 1280, screen: 'cover', isBoot: true, showTabletop: true });
  pendingImages.get('assets/cover-hero.webp').onload();
  assert.equal(await heroP, true);
  assert.equal(coverHeroLayer.hidden, false);
  assert.equal(coverHeroScrim.hidden, false);
  assert.equal(verandaLayer.hidden, true);
  assert.equal(nightLayer.hidden, true);

  const dayDeskP = loader.syncTabletop({ theme: 'daylight', viewportWidth: 1280, screen: 'desk', showTabletop: true });
  pendingImages.get('assets/veranda-table.webp').onload();
  assert.equal(await dayDeskP, true);
  assert.equal(coverHeroLayer.hidden, true);
  assert.equal(verandaLayer.hidden, false);
  assert.equal(nightLayer.hidden, true);

  const nightDeskP = loader.syncTabletop({ theme: 'night_lamp', viewportWidth: 1280, screen: 'desk', showTabletop: true });
  pendingImages.get('assets/table-walnut-night.webp').onload();
  assert.equal(await nightDeskP, true);
  assert.equal(verandaLayer.hidden, true);
  assert.equal(nightLayer.hidden, false);

  // 4. loadDeskProps decode-before-reveal, broken-image SVG fallback retention, & omitted-prop mobile guard
  // Simulate mobile viewport where broadsheet-ui hid #desk-cedar-pencil-svg and omits prop-cedar-pencil-img from allowedSet
  pencilSvg.setAttribute('hidden', '');
  const mobP = loader.loadDeskProps(doc, ['keepsake-seal-img']);
  assert.equal(pencilImg.hidden, true);
  assert.equal(pencilSvg.hidden, true, 'Omitting prop-cedar-pencil-img from allowedSet MUST NOT unhide #desk-cedar-pencil-svg');
  assert.equal(keepsakeSeal.hidden, true, 'Allowed prop MUST stay hidden until decode resolves');
  pendingImages.get('assets/seal-wax-brass.webp').onload();
  const mobRes = await mobP;
  assert.equal(mobRes.loaded, 1);
  assert.equal(keepsakeSeal.hidden, false, 'Decoded allowed prop reveals cleanly');

  // Desktop viewport: pencil decodes OK (hides SVG fallback ONLY after decode); eraser fails onerror (stays hidden)
  pencilSvg.removeAttribute('hidden');
  const deskP = loader.loadDeskProps(doc, ['prop-cedar-pencil-img', 'prop-bevel-eraser-img']);
  assert.equal(pencilImg.hidden, true, 'Pencil img stays hidden while decoding');
  assert.equal(pencilSvg.hidden, false, 'Pencil SVG fallback stays visible while decoding');
  assert.equal(eraserImg.hidden, true);
  pendingImages.get('assets/prop-cedar-pencil.webp').onload();
  pendingImages.get('assets/prop-bevel-eraser.webp').onerror();
  const deskRes = await deskP;
  assert.equal(deskRes.loaded, 1);
  assert.equal(pencilImg.hidden, false, 'Pencil img reveals after decode');
  assert.equal(pencilSvg.hidden, true, 'Pencil SVG fallback hides ONLY after successful decode');
  assert.equal(eraserImg.hidden, true, 'Failed prop decode stays hidden (no broken image icon)');

  loader.destroy();
});

// ============================================================================
// Wave-8 Track B Regressions: W6-S4-04, W6-S4-03, W6-S2-01 & W6-S6-03
// ============================================================================

test('W6-S4-04 (CD-WF6-33): Pure Mineral-Sage M_alpha rims (zero raw hex literals / zero ticks) & deepened (4,4) miter pockets', () => {
  // 1. Static check: zero raw hex color literals inside drawMAlphaRimOnCtx()
  const canvasSrc = fs.readFileSync(path.join(ROOT, 'src/render/broadsheet-canvas.js'), 'utf8');
  const startIdx = canvasSrc.indexOf('function drawMAlphaRimOnCtx(');
  assert.ok(startIdx >= 0, 'drawMAlphaRimOnCtx must exist');
  const openBrace = canvasSrc.indexOf('{', startIdx);
  let depth = 0, endIdx = openBrace;
  for (let i = openBrace; i < canvasSrc.length; i++) {
    if (canvasSrc[i] === '{') depth++;
    else if (canvasSrc[i] === '}') { depth--; if (depth === 0) { endIdx = i; break; } }
  }
  const fnBody = canvasSrc.slice(startIdx, endIdx + 1);
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(fnBody), false, `drawMAlphaRimOnCtx must contain zero raw hex literals, found in: ${fnBody}`);

  // 2. Deepened (4,4) miter pockets across every integer c in [33..62] stay strictly clear of chamfer hypotenuse
  for (let c = 33; c <= 62; c++) {
    const marks = computeSubCellMarksGeometry(c, { isVein: true });
    const g = marks.radial;
    assert.equal(marks.mAlpha.pocketLeg, Math.max(2.0, g.bevel - 0.15), `c=${c}: deepened pocketLeg formula`);
    assert.ok(marks.mAlpha.pocketOrigin + marks.mAlpha.pocketLeg <= g.mOut + g.bevel - 0.1, `c=${c}: (4,4) pocket stays outside chamfer`);
  }

  // 3. Rendered HiDPI double-stroke M_alpha rims in Daylight & Night Lamp use ONLY pure palette m_alpha_vein (zero brass #8A6D3B/#C9A86A, zero interior ticks)
  for (const theme of ['daylight', 'night_lamp']) {
    const harness = createMockCanvasHarness();
    const rig = createRigContext({ theme, highContrast: false, animClockMs: 0 });
    const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig, nowFn: () => rig.animClockMs });
    const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
    engine.setLayout(m62);
    const settled = harness.canvases.find((cv) => cv !== engine.boardCanvas && cv.width === Math.round(m62.boardPx * m62.effectiveDpr));
    settled._ctx.ops.length = 0;
    engine.setBoardState(makeBoardState({ mode: 'vein', selectedCell: -1 }));

    const expectedVein = PALETTES[theme].foregrounds.m_alpha_vein;
    const veinStrokes = settled._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === expectedVein);
    assert.equal(veinStrokes.length, 18, `${theme}: 9 Vein cells x 2 hairline octagon strokes strictly in ${expectedVein} (zero interior corner ticks)`);
    assert.equal(veinStrokes.filter((o) => Math.abs(o.lineWidth - 0.55) < 1e-6).length, 9, `${theme}: 9 outer 0.55px strokes`);
    assert.equal(veinStrokes.filter((o) => Math.abs(o.lineWidth - 0.35) < 1e-6).length, 9, `${theme}: 9 inner 0.35px strokes`);

    const leakedNightBrass = settled._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#C9A86A');
    assert.equal(leakedNightBrass.length, 0, `${theme}: zero hardcoded #C9A86A strokes`);
    // Center hub (4,4) pockets filled in pure m_alpha_vein
    const hubPocketFills = settled._ctx.ops.filter((o) => o.op === 'fill' && o.fillStyle === expectedVein);
    assert.equal(hubPocketFills.length, 1, `${theme}: (4,4) center hub renders pure ${expectedVein} miter pockets`);
    engine.dispose();
  }
});

test('W6-S4-03 (CD-WF6-33): drawBlockingPeerPulseDynamic uses Channel-2 conflictColor & insets clear of M_alpha chamfer walls', () => {
  for (const theme of ['daylight', 'night_lamp']) {
    const harness = createMockCanvasHarness();
    const rig = createRigContext({ theme, highContrast: false, animClockMs: 0 });
    const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig, nowFn: () => rig.animClockMs });
    const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
    engine.setLayout(m62);
    engine.setBoardState(makeBoardState({ mode: 'vein', selectedCell: -1 }));

    // Trigger peer pulse simultaneously on Vein center cell (4,4) and Classic cell (0,0)
    assert.equal(engine.triggerBlockingPeerPulse([M_ALPHA_CENTER_CELL, 0], 100, { noStartLoop: true }), true);
    engine.boardCanvas._ctx.ops.length = 0;
    engine.renderAt(210); // peak sine alpha

    const expectedConflict = PALETTES[theme].foregrounds.conflict_first;
    const forbiddenProofread = PALETTES[theme].foregrounds.proofread_check;
    const pulseStroke = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === expectedConflict);
    const proofreadStroke = engine.boardCanvas._ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === forbiddenProofread);
    assert.ok(pulseStroke, `${theme}: blocking peer pulse MUST stroke in Channel-2 conflictColor (${expectedConflict})`);
    assert.equal(proofreadStroke, undefined, `${theme}: blocking peer pulse MUST NEVER use Channel-3 proofreadColor`);

    // Verify Vein cell (4,4) traced a chamfered octagon clear of mOut + 0.55 (zero rect inside cell (4,4))
    const ox4 = m62.colX[4], oy4 = m62.rowY[4], c = m62.cellCss, minOuter = m62.radial.mOut + 0.55;
    const rectsInHub = engine.boardCanvas._ctx.ops.filter((o) => o.op === 'rect' && o.x >= ox4 && o.x < ox4 + c && o.y >= oy4 && o.y < oy4 + c);
    assert.equal(rectsInHub.length, 0, `${theme}: Vein blocking peer pulse must trace chamfered octagon, not square rect`);
    const hubPts = engine.boardCanvas._ctx.ops.filter((o) => (o.op === 'moveTo' || o.op === 'lineTo') && o.x >= ox4 && o.x <= ox4 + c && o.y >= oy4 && o.y <= oy4 + c);
    assert.ok(hubPts.length >= 8, `${theme}: Vein peer pulse traces 8-vertex chamfered octagon`);
    for (const pt of hubPts) {
      const dx = Math.min(pt.x - ox4, ox4 + c - pt.x);
      const dy = Math.min(pt.y - oy4, oy4 + c - pt.y);
      assert.ok(dx - pulseStroke.lineWidth * 0.5 >= minOuter - 1e-6, `${theme}: Vein pulse X breaches M_alpha wall`);
      assert.ok(dy - pulseStroke.lineWidth * 0.5 >= minOuter - 1e-6, `${theme}: Vein pulse Y breaches M_alpha wall`);
    }

    // Verify Classic cell (0,0) rect pulse also clears mOut + 0.55
    const ox0 = m62.colX[0], oy0 = m62.rowY[0];
    const classicRect = engine.boardCanvas._ctx.ops.find((o) => o.op === 'rect' && o.x >= ox0 && o.x < ox0 + c && o.y >= oy0 && o.y < oy0 + c);
    assert.ok(classicRect, `${theme}: Classic blocking peer pulse draws inset rect`);
    assert.ok((classicRect.x - ox0) - pulseStroke.lineWidth * 0.5 >= minOuter - 1e-6, `${theme}: Classic pulse clears mOut + 0.55`);
    engine.dispose();
  }
});

test('W6-S2-01 (CD-WF6-34): Stage-0 spatial board highlights (house spotlight for dead house & zero-overlap brackets for contradictions/stale_notes)', () => {
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', animClockMs: 0 });
  const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig, nowFn: () => rig.animClockMs });
  const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(m62);
  const settled = harness.canvases.find((cv) => cv !== engine.boardCanvas && cv.width === Math.round(m62.boardPx * m62.effectiveDpr));

  const cellFillAt = (ops, idx) => {
    const ox = m62.colX[CELL_COL[idx]], oy = m62.rowY[CELL_ROW[idx]];
    return ops.find((o) => o.op === 'fillRect' && o.x === ox && o.y === oy && o.w === m62.cellCss && o.h === m62.cellCss)?.fillStyle || null;
  };

  // 1. Stage-0 contradiction_dead_house: Box 5 (house 22) spotlighted + cell (4,4) bracketed in conflictColor (NOT proofreadColor)
  settled._ctx.ops.length = 0;
  engine.boardCanvas._ctx.ops.length = 0;
  engine.setBoardState(makeBoardState({
    mode: 'vein',
    selectedCell: 0,
    activeHint: { stage: 0, houses: [22], targetCells: [M_ALPHA_CENTER_CELL], proofCells: [], stage0Kind: 'contradiction_dead_house' },
  }));
  assert.equal(cellFillAt(settled._ctx.ops, M_ALPHA_CENTER_CELL), PALETTES.daylight.surfaces.cell_hint_spot, 'Dead house cell receives Checkerboard spotlight');
  assert.equal(cellFillAt(settled._ctx.ops, 0), PALETTES.daylight.surfaces.cell_hint_dim, 'Outside cell dims neutrally on Stage-0 house spotlight');
  assert.ok(engine.boardCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === PALETTES.daylight.foregrounds.conflict_first), 'Contradiction Stage-0 renders [ ] brackets in conflictColor');
  assert.equal(engine.boardCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === PALETTES.daylight.foregrounds.proofread_check), false, 'Stage-0 never leaks Channel-3 proofreadColor');

  // 2. Stage-0 stale_notes (houses: []): no full-board dim, neutral hintColor [ ] brackets on target cell, Focus Ring preserved
  settled._ctx.ops.length = 0;
  engine.boardCanvas._ctx.ops.length = 0;
  engine.setBoardState(makeBoardState({
    mode: 'classic',
    selectedCell: 2,
    activeHint: { stage: 0, houses: [], targetCells: [2], proofCells: [], stage0Kind: 'stale_notes' },
  }));
  assert.equal(cellFillAt(settled._ctx.ops, 80), PALETTES.daylight.surfaces.cell_bg, 'Stage-0 stale_notes without houses preserves live cell_bg (no 80-cell dim)');
  assert.ok(engine.boardCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === PALETTES.daylight.foregrounds.smart_hint_proof), 'Stage-0 stale_notes renders [ ] brackets in neutral hintColor');
  assert.ok(engine.boardCanvas._ctx.ops.some((o) => o.op === 'fill' && o.fillStyle === PALETTES.daylight.foregrounds.focus_ring), 'Stage-0 keeps player Focus Ring visible');
  engine.dispose();
});

test('W6-S6-03 (CD-WF6-35): Desk Night-Lamp toggle fetches 0 B masthead-engraving-night.webp until returning to Cover + font link onerror settles listeners', async () => {
  const manifest = {
    'masthead-engraving': { file: 'masthead-engraving.webp' },
    'masthead-engraving-night': { file: 'masthead-engraving-night.webp' },
    'veranda-table': { file: 'veranda-table.webp' },
    'table-walnut-night': { file: 'table-walnut-night.webp' },
    mastheadFontCss: 'vendor/masthead-font.css',
    mastheadFontFamily: 'Grenze Gotisch',
  };

  const listenersMap = new WeakMap();
  const makeEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(), id, className: '', src: '', hidden: false, attrs: {}, dataset: {}, children: [], parentNode: null,
      get firstChild() { return this.children[0] || null; },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'hidden') this.hidden = true; },
      removeAttribute(k) { delete this.attrs[k]; if (k === 'hidden') this.hidden = false; },
      hasAttribute(k) { return k in this.attrs; },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      insertBefore(c, ref) { c.parentNode = this; const idx = ref ? this.children.indexOf(ref) : -1; if (idx >= 0) this.children.splice(idx, 0, c); else this.children.push(c); return c; },
      addEventListener(ev, fn) { if (!listenersMap.has(el)) listenersMap.set(el, new Map()); const m = listenersMap.get(el); if (!m.has(ev)) m.set(ev, []); m.get(ev).push(fn); },
      emit(ev) { for (const fn of listenersMap.get(el)?.get(ev) || []) fn(); },
      querySelector(sel) {
        if (sel.startsWith('#')) return this.children.find((c) => c.id === sel.slice(1)) || null;
        if (sel.startsWith('.')) return this.children.find((c) => (c.className || '').split(/\s+/).includes(sel.slice(1))) || null;
        return null;
      },
    };
    return el;
  };

  const byId = new Map();
  const reg = (tag, id, hidden = false) => { const el = makeEl(tag, id); el.hidden = hidden; byId.set(id, el); return el; };
  const head = reg('head', 'head');
  const shell = reg('div', 'app-shell');
  reg('img', 'veranda-table-layer', true);
  reg('img', 'night-table-layer', true);
  const coverSlot = reg('div', 'cover-slot');
  const coverSvg = makeEl('svg'); coverSvg.className = 'cover-skyline-svg'; coverSlot.appendChild(coverSvg);
  const cssProps = {};
  const doc = {
    head, body: shell,
    documentElement: { dataset: {}, style: { setProperty(k, v) { cssProps[k] = v; } } },
    getElementById: (id) => {
      if (byId.has(id)) return byId.get(id);
      return coverSlot.querySelector(`#${id}`);
    },
    createElement: (tag) => makeEl(tag),
    querySelector: () => null,
  };

  const requests = [];
  const pending = new Map();
  class DeferredImg {
    set src(url) { this._src = url; requests.push(url); pending.set(url, this); }
    get src() { return this._src; }
    decode() { return Promise.resolve(); }
  }

  const loader = createArtLoader({ document: doc, window: { location: { search: '' } }, manifest, Image: DeferredImg });

  // 1. Boot on Daylight Cover -> loads Daylight engraving
  const covP = loader.loadCoverEngraving(coverSlot, { theme: 'daylight' });
  pending.get('assets/masthead-engraving.webp').onload();
  assert.equal(await covP, true);
  const engImg = coverSlot.querySelector('#cover-engraving-img');
  assert.equal(engImg.hidden, false);

  // 2. Enter Active Desk & toggle Night Lamp -> MUST NOT fetch masthead-engraving-night.webp while on Desk!
  requests.length = 0;
  const nightDeskP = loader.syncTabletop({ theme: 'night_lamp', viewportWidth: 1280, screen: 'desk', showTabletop: true });
  pending.get('assets/table-walnut-night.webp').onload();
  assert.equal(await nightDeskP, true);
  assert.equal(requests.includes('assets/masthead-engraving-night.webp'), false, 'CD-WF6-35: Desk Night-Lamp toggle fetches 0 B of unseen masthead-engraving-night.webp');
  assert.equal(engImg.src, 'assets/masthead-engraving.webp');

  // 3. Return to Front-Page Cover in Night Lamp -> NOW swaps engraving cleanly!
  loader.syncTabletop({ theme: 'night_lamp', viewportWidth: 1280, screen: 'cover', showTabletop: true });
  assert.equal(requests.includes('assets/masthead-engraving-night.webp'), true, 'Returning to Cover fetches masthead-engraving-night.webp');
  pending.get('assets/masthead-engraving-night.webp').onload();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(engImg.src, 'assets/masthead-engraving-night.webp');

  // 4. Dynamic font <link> onerror cleanly settles queued & subsequent fontReadyListeners without setting fontLoaded=true
  let settledCount = 0;
  loader.loadMastheadFont({ immediate: true, onFontReady: () => { settledCount++; } });
  const fontLink = head.children.find((el) => el.tagName === 'LINK');
  assert.ok(fontLink, 'Injected font stylesheet <link>');
  fontLink.emit('error');
  assert.equal(settledCount, 1, 'Pending onFontReady listener settles cleanly on link error');
  assert.equal(loader.getStatus().fontLoaded, false, 'Failed font link keeps fontLoaded === false');
  assert.equal(cssProps['--font-masthead'], undefined, 'Failed font link leaves system fallback intact');

  // Subsequent caller after failed load also settles without hanging
  let lateSettled = false;
  loader.loadMastheadFont({ immediate: true, onFontReady: () => { lateSettled = true; } });
  assert.equal(lateSettled, true);
  loader.destroy();
});

// ============================================================================
// Wave-9 Track B Regressions: W6-S5-05 (Rung-4 / Vein 9/9 Choreography),
//   W6-S2-05 (Stage-1 House Perimeters & CD-WF4-06), W6-S5-02 (Stage-2 Focus),
//   and W6-S6-06 (Memoized resolveColors)
// ============================================================================

test('W6-S5-05: Rung-4 traces M_ALPHA_CELLS_SORTED north-to-south with (4,4) hold; Vein 9/9 blooms concentrically from (4,4)', () => {
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', reducedMotion: false, animClockMs: 0 });
  const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig, nowFn: () => rig.animClockMs });
  const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(m62);
  engine.setBoardState(makeBoardState({ mode: 'vein', selectedCell: -1 }));

  const findStrokedVeinCells = (ops) => {
    const hit = new Set();
    const c = m62.cellCss;
    for (const op of ops) {
      if (op.op !== 'moveTo') continue;
      for (const idx of M_ALPHA_CELLS_SORTED) {
        const ox = m62.colX[CELL_COL[idx]], oy = m62.rowY[CELL_ROW[idx]];
        if (op.x >= ox && op.x <= ox + c && op.y >= oy && op.y <= oy + c) hit.add(idx);
      }
    }
    return hit;
  };

  // 1. Rung-4 Primer sweep: north-to-south sequential trace with subtle (4,4) center hold
  engine.triggerSweep('rung4', 27, 1000, { noStartLoop: true });
  // Early p = 0.08 (37 ms): north cells (1,1)=10 & (1,5)=14 lit; center (4,4)=40 & south (7,7)=70 NOT lit yet
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(1037);
  const rung4Early = findStrokedVeinCells(engine.boardCanvas._ctx.ops);
  assert.equal(rung4Early.has(10), true, 'Rung-4 early frame must light north cell (1,1)');
  assert.equal(rung4Early.has(40), false, 'Rung-4 early frame must NOT start concentrically at (4,4)');
  assert.equal(rung4Early.has(70), false, 'Rung-4 early frame must NOT light south cell (7,7) yet');

  // Late p = 0.86 (396 ms): north (1,1)=10 has faded, while (4,4) subtle hold AND south (7,7)=70 remain active
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(1396);
  const rung4Late = findStrokedVeinCells(engine.boardCanvas._ctx.ops);
  assert.equal(rung4Late.has(10), false, 'Rung-4 late frame north cell (1,1) has completed');
  assert.equal(rung4Late.has(40), true, 'Rung-4 late frame retains subtle (4,4) center hold');
  assert.equal(rung4Late.has(70), true, 'Rung-4 late frame reaches south cell (7,7)');

  // 2. Vein 9/9 completion ripple: concentric outward bloom from center hub (4,4) -> Ring 1 -> Ring 2
  engine.cancelSweep('rung4');
  engine.triggerSweep('vein9', 27, 2000, { noStartLoop: true });
  // Early p = 0.08 (37 ms): ONLY Ring 0 center hub (4,4)=40 blooms!
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(2037);
  const vein9Early = findStrokedVeinCells(engine.boardCanvas._ctx.ops);
  assert.deepEqual([...vein9Early], [40], 'Vein 9/9 early frame must bloom ONLY from center hub (4,4)');

  // Mid p = 0.25 (115 ms): Ring 0 [40] + Ring 1 [33, 47, 14, 66] active; Ring 2 [25, 55, 10, 70] not yet active
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(2115);
  const vein9Mid = findStrokedVeinCells(engine.boardCanvas._ctx.ops);
  for (const idx of [40, 33, 47, 14, 66]) assert.equal(vein9Mid.has(idx), true, `Vein 9/9 mid frame lights Ring 0/1 cell ${idx}`);
  for (const idx of [25, 55, 10, 70]) assert.equal(vein9Mid.has(idx), false, `Vein 9/9 mid frame holds Ring 2 cell ${idx} until outer ring window`);

  // Outer p = 0.65 (299 ms): Ring 0 [40] done; Ring 2 outer corners [25, 55, 10, 70] blooming outward
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(2299);
  const vein9Outer = findStrokedVeinCells(engine.boardCanvas._ctx.ops);
  assert.equal(vein9Outer.has(40), false, 'Vein 9/9 outer frame has completed Ring 0 hub');
  for (const idx of [25, 55, 10, 70]) assert.equal(vein9Outer.has(idx), true, `Vein 9/9 outer frame blooms Ring 2 cell ${idx}`);

  engine.dispose();
});

test('W6-S2-05 (CD-WF6-38, CD-WF4-06): Stage-1 renders 1.5px hintColor Classic house perimeters & Channel-4 veinFocus for h===27 (0 violet on Vein, HCM Highlight parity)', () => {
  const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  const c = m62.cellCss;

  for (const theme of ['daylight', 'night_lamp']) {
    const harness = createMockCanvasHarness();
    const rig = createRigContext({ theme, highContrast: false, forcedColors: false, animClockMs: 0 });
    const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig, nowFn: () => rig.animClockMs });
    engine.setLayout(m62);

    const hintCol = PALETTES[theme].foregrounds.smart_hint_proof;
    const veinFocusCol = PALETTES[theme].accents.m_alpha_vein_focus;

    // 1. Classic Row (h=3), Col (h=11), Box (h=22): exact 1.5px inset outer perimeter in colors.hintColor (zero cell spoofing)
    const classicCases = [
      { h: 3, x: m62.colX[0] + 0.75, y: m62.rowY[3] + 0.75, w: (m62.colX[9] - m62.colX[0]) - 1.5, hh: c - 1.5 },
      { h: 11, x: m62.colX[2] + 0.75, y: m62.rowY[0] + 0.75, w: c - 1.5, hh: (m62.rowY[9] - m62.rowY[0]) - 1.5 },
      { h: 22, x: m62.colX[3] + 0.75, y: m62.rowY[3] + 0.75, w: (m62.colX[5] + c - m62.colX[3]) - 1.5, hh: (m62.rowY[5] + c - m62.rowY[3]) - 1.5 },
    ];
    for (const tc of classicCases) {
      engine.boardCanvas._ctx.ops.length = 0;
      engine.setBoardState(makeBoardState({
        mode: 'vein',
        selectedCell: -1,
        activeHint: { stage: 1, houses: [tc.h], targetCells: [40], proofCells: [40] },
      }));
      const hintStrokes = engine.boardCanvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === hintCol);
      assert.equal(hintStrokes.length, 1, `${theme} h=${tc.h}: Stage-1 draws 1 batched 1.5px hintColor perimeter stroke`);
      assert.equal(hintStrokes[0].lineWidth, 1.5, `${theme} h=${tc.h}: Stage-1 perimeter lineWidth === 1.5px`);
      const perimRect = engine.boardCanvas._ctx.ops.find(
        (o) => o.op === 'rect' && Math.abs(o.x - tc.x) < 1e-6 && Math.abs(o.y - tc.y) < 1e-6 && Math.abs(o.w - tc.w) < 1e-6 && Math.abs(o.h - tc.hh) < 1e-6,
      );
      assert.ok(perimRect, `${theme} h=${tc.h}: Stage-1 perimeter rect must stay strictly inset 0.75px inside house boundary`);
      // Verify Stage-1 NEVER draws Stage-2 individual cell [ ] brackets
      const bracketLines = engine.boardCanvas._ctx.ops.filter((o) => o.op === 'lineTo');
      assert.equal(bracketLines.length, 0, `${theme} h=${tc.h}: Stage-1 must not spoil individual cells with [ ] brackets`);
    }

    // 2. Thermal Vein (h===27): STRICTLY ZERO violet hintColor strokes; Channel-4 boosted veinFocus composite chamfered octagons!
    engine.boardCanvas._ctx.ops.length = 0;
    engine.setBoardState(makeBoardState({
      mode: 'vein',
      selectedCell: -1,
      activeHint: { stage: 1, houses: [27], targetCells: [40], proofCells: [40] },
    }));
    const violetStrokes = engine.boardCanvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === hintCol);
    assert.equal(violetStrokes.length, 0, `${theme} CD-WF4-06: Stage-1 h===27 MUST draw ZERO violet overpaint on Vein cells`);
    const veinStrokes = engine.boardCanvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === veinFocusCol);
    assert.equal(veinStrokes.length, 1, `${theme} h===27: Stage-1 strokes composite Vein perimeter in Channel-4 veinFocus (${veinFocusCol})`);
    const hubPocketFill = engine.boardCanvas._ctx.ops.find((o) => o.op === 'fill' && o.fillStyle === veinFocusCol);
    assert.ok(hubPocketFill, `${theme} h===27: Stage-1 reinforces (4,4) hub corner pockets in Channel-4 veinFocus`);

    // 3. Windows High Contrast Mode (forcedColorsPalette): BOTH Classic and Vein Stage-1 perimeters map cleanly to OS Highlight
    const OS_HIGHLIGHT = '#ffff00';
    rig.forcedColors = true;
    engine.setForcedColorsPalette({
      cell_bg: '#000000', cell_hint_spot: '#000000', cell_hint_dim: '#000000',
      smart_hint_proof: OS_HIGHLIGHT, m_alpha_vein_focus: OS_HIGHLIGHT, m_alpha_vein: '#ffffff',
    });
    engine.boardCanvas._ctx.ops.length = 0;
    engine.setBoardState(makeBoardState({
      mode: 'vein',
      selectedCell: -1,
      activeHint: { stage: 1, houses: [3, 27], targetCells: [40], proofCells: [40] },
    }));
    const hcmHighlightStrokes = engine.boardCanvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === OS_HIGHLIGHT);
    assert.equal(hcmHighlightStrokes.length, 2, `${theme} HCM: Stage-1 Classic + Vein perimeters both stroke in OS Highlight (${OS_HIGHLIGHT})`);

    engine.dispose();
  }
});

test('W6-S5-02 (CD-WF6-38) & W6-S6-06: Stage-2 outward-flush Focus ring with 0.0px bracket overlap across c in [33..62] & memoized resolveColors()', () => {
  // 1. Verify 0.0px radial overlap between outward-flush Focus ring + inner halo and Stage-2 [ ] brackets across EVERY c in [33..62]
  for (let c = 33; c <= 62; c++) {
    const g = computeRadialGeometry(c);
    for (const isVein of [false, true]) {
      const marks = computeSubCellMarksGeometry(c, { isVein });
      const hb = marks.hintBrackets;
      assert.ok(hb.outer >= g.haloEnd + 0.35 - 1e-9, `c=${c} isVein=${isVein}: Hint [ ] outer (${hb.outer}) overlaps Focus inner halo (${g.haloEnd})`);
      assert.ok(hb.yTop > g.haloEnd + 4.0 && (c - hb.yBot) > g.haloEnd + 4.0, `c=${c}: Hint [ ] vertical bounds stay strictly clear of Focus halo`);
    }
  }

  // 2. Verify Stage-2 Focus ring behavior (hidden by default; visible when showStage2Focus: true)
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', highContrast: false, forcedColors: false, animClockMs: 0 });
  const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig, nowFn: () => rig.animClockMs });
  const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(m62);

  const focusCol = PALETTES.daylight.foregrounds.focus_ring;
  const hintCol = PALETTES.daylight.foregrounds.smart_hint_proof;
  const baseHint = { stage: 2, houses: [1], proofCells: [cellIndex(1, 3)], targetCells: [cellIndex(1, 3)] };

  // Default Stage 2 (showStage2Focus falsy) suppresses Focus ring while rendering [ ] brackets
  engine.boardCanvas._ctx.ops.length = 0;
  engine.setBoardState(makeBoardState({ mode: 'classic', selectedCell: cellIndex(1, 3), activeHint: baseHint }));
  assert.equal(engine.boardCanvas._ctx.ops.some((o) => o.op === 'fill' && o.fillStyle === focusCol), false, 'Default Stage-2 hides Focus ring when showStage2Focus is falsy');
  assert.equal(engine.boardCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === hintCol), true, 'Stage-2 draws [ ] brackets');

  // Stage 2 with showStage2Focus: true (HINT_INSPECT_B / explicit pointer click) draws outward-flush Focus ring + [ ] brackets!
  engine.boardCanvas._ctx.ops.length = 0;
  engine.setBoardState(makeBoardState({ mode: 'classic', selectedCell: cellIndex(1, 3), activeHint: baseHint, showStage2Focus: true }));
  assert.equal(engine.boardCanvas._ctx.ops.some((o) => o.op === 'fill' && o.fillStyle === focusCol), true, 'W6-S5-02: Stage-2 with showStage2Focus:true renders outward-flush Focus ring');
  assert.equal(engine.boardCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === hintCol), true, 'W6-S5-02: Stage-2 brackets stay visible alongside Focus ring');

  // 3. W6-S6-06: Verify setForcedColorsPalette invalidates memoized resolveColors() even when forcedColors stays true
  rig.forcedColors = true;
  engine.setForcedColorsPalette({ cell_bg: '#000000', focus_ring: '#00ffff', smart_hint_proof: '#00ffff' });
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(0);
  assert.equal(engine.boardCanvas._ctx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#00ffff'), true, 'First forcedColorsPalette applied');

  engine.setForcedColorsPalette({ cell_bg: '#ffffff', focus_ring: '#0000ff', smart_hint_proof: '#0000ff' });
  engine.boardCanvas._ctx.ops.length = 0;
  engine.renderAt(0);
  assert.equal(engine.boardCanvas._ctx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#0000ff'), true, 'W6-S6-06: Swapping forcedColorsPalette invalidates memoized resolveColors cache');

  engine.dispose();
});

test('W6-S5-04 (CD-WF6-42): Canvas enqueueNote syncs per-digit durationMs to NOTE_DURATIONS_MS (80 ms for 1, 110 ms for 4/5/8, 95 ms others, 65 ms removing)', () => {
  const harness = createMockCanvasHarness();
  const rig = createRigContext({ theme: 'daylight', reducedMotion: false, animClockMs: 0 });
  const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig, nowFn: () => rig.animClockMs });
  const m62 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  engine.setLayout(m62);
  engine.setBoardState(makeBoardState({ selectedCell: -1 }));

  assert.equal(NOTE_DURATIONS_MS[1], 80);
  assert.equal(NOTE_DURATIONS_MS[4], 110);
  assert.equal(NOTE_DURATIONS_MS[5], 110);
  assert.equal(NOTE_DURATIONS_MS[8], 110);

  // 1. Adding notes across all 9 digits: active at start + dur - 1 ms, settled at start + dur ms
  let tBase = 1000;
  for (let d = 1; d <= 9; d++) {
    const expectedDur = NOTE_DURATIONS_MS[d];
    engine.enqueueNote(2, d, false, tBase, { noStartLoop: true });
    engine.renderAt(tBase + expectedDur - 1);
    assert.equal(engine.isIdle(), false, `digit ${d} note must remain active at ${expectedDur - 1} ms`);
    engine.renderAt(tBase + expectedDur);
    assert.equal(engine.isIdle(), true, `digit ${d} note must settle at exact ${expectedDur} ms`);
    tBase += 200;
  }

  // 2. Removing notes (including 80 ms digit 1 and 110 ms digit 8) settles at exact 65 ms
  for (const d of [1, 4, 5, 8]) {
    engine.enqueueNote(2, d, true, tBase, { noStartLoop: true });
    engine.renderAt(tBase + 64);
    assert.equal(engine.isIdle(), false, `removing digit ${d} note stays active at 64 ms`);
    engine.renderAt(tBase + 65);
    assert.equal(engine.isIdle(), true, `removing digit ${d} note settles at exact 65 ms`);
    tBase += 200;
  }

  engine.dispose();
});

test('A revealed single borrows only its own interior, including the moving pencil', () => {
  for (const [width,height,theme] of [[320,568,'daylight'],[1280,800,'night_lamp']]) {
    for (const mode of ['classic','vein']) {
      const cell = mode==='classic'?0:M_ALPHA_CENTER_CELL;
      const harness = createMockCanvasHarness(), rig = createRigContext({theme,animClockMs:0});
      const engine = createBroadsheetCanvas({createCanvas:harness.createCanvas,rigContext:rig,nowFn:()=>rig.animClockMs});
      const metrics = computeBoardLayoutMetrics({width,height,dpr:2});
      engine.setLayout(metrics);
      const size = metrics.cellCss, x = metrics.colX[CELL_COL[cell]], y = metrics.rowY[CELL_ROW[cell]];
      const state = makeBoardState({mode,selectedCell:cell});
      state.grid.fill(0); state.givens.fill(0); state.manualNotes.fill(0);
      state.manualNotes[cell]=346; state.manualNotes[80]=4;
      const single = {cell,mask:256,eliminatedMask:0};
      const hint = {stage:2,houses:[0],targetCells:[cell],proofCells:[],overlayNotes:[single]};
      const settled = harness.canvases.find(cv=>cv!==engine.boardCanvas && cv.width===Math.round(metrics.boardPx*metrics.effectiveDpr))._ctx.ops;
      const board=engine.boardCanvas._ctx.ops;
      function draw(activeHint) {
        settled.length=board.length=0;
        engine.setBoardState({...state,activeHint});
        const images=settled.filter(o=>o.op==='drawImage' && o.srcW===18*o.srcH);
        const mask=images.reduce((bits,o)=>{
          const [, ,w,,dx,dy]=o.args;
          return dx>=x && dx<x+size && dy>=y && dy<y+size ? bits | (1<<Math.floor(o.args[0]/(2*w))) : bits;
        },0);
        const ring=board.some(o=>o.op==='arc' && o.x===x+size/2 && o.y===y+size/2);
        assert.equal(state.manualNotes[cell],346);
        return [mask,ring,images.some(o=>o.args[4]>=metrics.colX[8])];
      }
      assert.deepEqual(draw({...hint,stage:1}),[346,false,true]);
      assert.deepEqual(draw(hint),[0,true,true]);
      assert.equal(draw({...hint,overlayNotes:[{...single,eliminatedMask:256}]})[0],346);
      assert.deepEqual(draw(hint),[0,true,true]);
      assert.equal(draw({...hint,overlayNotes:[single,{cell:80,mask:4,eliminatedMask:4}]})[0],346);
      assert.equal(draw(null)[0],346);
      engine.enqueueNote(cell,5,false,100,{noStartLoop:true});
      function moving(activeHint) {
        engine.setBoardState({...state,activeHint});
        board.length=0;
        engine.renderAt(125);
        const stroke=board.findIndex(o=>o.op==='stroke' && o.strokeStyle===PALETTES[theme].foregrounds.notes_3x3);
        assert.ok(stroke>=0);
        return board[stroke-1].op!=='beginPath';
      }
      assert.ok(moving(null));
      assert.equal(moving(hint),false);
      assert.ok(moving(null));
      state.grid[cell+1]=5;
      assert.equal(moving(null),false);
      rig.pureNewsprint=true;
      assert.ok(moving(null));
      rig.pureNewsprint=false;
      state.grid[cell+1]=0;
      assert.ok(moving(null));
    }
  }
});

test('Pair identity survives unrelated edits and expires on a changed digit or edition',()=>{
  const rig=createRigContext(), {createCanvas}=createMockCanvasHarness();
  const cv=createBroadsheetCanvas({createCanvas,rigContext:rig});
  cv.setLayout(computeBoardLayoutMetrics({width:390,height:844,dpr:2}));
  const a={a:40,b:66,digit:2,isVeinNonCollinear:true}, b={a:10,b:47,digit:4,isVeinNonCollinear:true};
  const st=makeBoardState({mode:'vein',selectedCell:-1,conflictPairs:[a,b]});
  st.grid[40]=st.grid[66]=2;
  st.grid[10]=st.grid[47]=4;
  cv.setBoardState(st);
  const show=p=>cv.triggerVeinArc(p.a,p.b,'conflict',0,{noStartLoop:true});
  const frame=(state,count)=>{
    const ops=cv.boardCanvas._ctx.ops;
    ops.length=0;
    cv.setBoardState(state,{clockMs:40});
    const paths=ops.filter(o=>o.op==='quadTo');
    assert.equal(paths.length,count);
    assert.equal(cv.isIdle(),!count);
    return paths;
  };
  show(b);
  const independent=frame(st,1);
  show(a);
  frame(st,2);
  assert.deepEqual(frame({...st,conflictPairs:[b]},1),independent);
  show(a);
  st.grid[40]=st.grid[66]=3;
  assert.deepEqual(frame({...st,conflictPairs:[b,{...a,digit:3}]},1),independent);
  frame({...st,puzzleInstanceId:'next'},0);
  cv.dispose();
});

test('W3-P-N02: only a loaded heavy face invalidates optics and repaints, once', async () => {
  const harness = createMockCanvasHarness();
  let probes = 0;
  const cv = createBroadsheetCanvas({
    createCanvas(w,h) {
      const canvas = harness.createCanvas(w,h);
      canvas.getContext('2d').measureText = text => {
        if (text === '08') probes++;
        return { actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 6 };
      };
      return canvas;
    },
    rigContext: createRigContext({theme:'daylight'}),
  });
  cv.setLayout(computeBoardLayoutMetrics({width:390,height:844,dpr:2}));
  cv.setBoardState(makeBoardState());
  const initial = cv.perfStats().settledCacheRebuilds;
  const count = probes;
  assert.ok(count > 0 && initial > 0);
  for (const faces of [[], [{weight:'700',status:'loading'}], [{weight:'400',status:'loaded'}], null, [{weight:'700',status:'loaded'}]]) {
    const link = { dataset:{} };
    const doc = {
      head:{appendChild(){}}, createElement:()=>link,
      fonts:{check:()=>true, load:async descriptor => {
        if (!faces) throw new Error('decode failed');
        return faces;
      }},
    };
    const loader = createArtLoader({document:doc,manifest:{mastheadFontCss:'vendor/masthead-font.css'}});
    const notices = [];
    const subscribe = () => loader.loadMastheadFont({immediate:true,onFontReady:loaded => {
      notices.push(loaded);
      cv.notifyFontLoaded(loaded);
    }});
    subscribe(); subscribe();
    await link.onload();
    subscribe();
    const expected = faces?.[0]?.weight === '700' && faces[0].status === 'loaded';
    assert.deepEqual(notices, Array(3).fill(expected));
    assert.equal(probes, count + Number(expected));
    assert.equal(cv.perfStats().settledCacheRebuilds, initial + Number(expected));
  }
  cv.dispose();
  assert.equal(cv.notifyFontLoaded(true),false);
});

test('Inclined nib tracks all hands through approach, lifts and release without spinning', async () => {
  const { selectGlyphHandStyle, evalStrokePose, getPlayerGlyphRig, PLAYER_FRAME0_BITE } = await import('../src/render/glyph-rigs.js');
  const angle = NIB_GRIP_ANGLE_DEG * Math.PI / 180;
  let worst = 0, samples = 0;
  for (const width of [320, 1280]) {
    const harness = createMockCanvasHarness(), rig = createRigContext({ animClockMs: 0 });
    const engine = createBroadsheetCanvas({ createCanvas: harness.createCanvas, rigContext: rig });
    const m = computeBoardLayoutMetrics({width, height: width === 320 ? 568 : 800, dpr: 2});
    const c = m.cellCss;
    assert.equal(c, width === 320 ? 33 : 62);
    engine.setLayout(m);
    const ops = engine.boardCanvas._ctx.ops;
    for (const cell of [77, 8]) for (let digit = 1; digit <= 9; ++digit) {
      const seen = new Set();
      for (let seed = 0; seen.size < 3 && seed < 100; ++seed) {
        const puzzleInstanceId = seed ? 'hand-' + seed : 'daily:classic:2026-12-12:easy';
        const {variant, cantRad} = selectGlyphHandStyle(puzzleInstanceId, cell, digit);
        if (seen.has(variant)) continue;
        seen.add(variant);
        const state = makeBoardState({mode:'classic', puzzleInstanceId, selectedCell:-1});
        state.grid[cell] = digit;
        engine.setBoardState(state);
        const row = Math.floor(cell / 9), col = cell % 9;
        const tuck = computeNibTuckParams(row, col, m);
        for (const cascadeStreak of [1, 2]) {
          const opts = {cascadeStreak, interInputMs:100, noStartLoop:true};
          engine.enqueueStroke(cell, digit, 0, opts);
          const duration = getEffectiveDurationMs(digit, opts);
          const times = Array.from({length:duration + 1}, (_, i) => i);
          for (const t of getPlayerGlyphRig(digit, variant).liftWindowNorm || []) {
            times.push(duration * (t - PLAYER_FRAME0_BITE) / (1 - PLAYER_FRAME0_BITE));
          }
          for (const ms of times.sort((a,b) => a-b)) {
            ops.length = 0;
            engine.renderAt(ms);
            const sprites = ops.filter(o => o.op === 'drawImage' && o.args.length === 4 && o.args[2] <= 20);
            assert.equal(sprites.length, 1);
            const [x,y,size] = sprites[0].args;
            const pose = evalStrokePose(digit, variant, ms, opts);
            const approach = Math.max(0, 1 - ms / 18);
            const tx = x + size / 24 - tuck.scale * (1.8 * approach + pose.airborneLiftPx * Math.cos(angle));
            const ty = y + size * 23 / 24 + tuck.scale * (1.7 * approach + pose.airborneLiftPx * Math.sin(angle));
            const a = Math.atan2(pose.nibY - .5, pose.nibX - .5) + cantRad;
            const radius = Math.hypot(pose.nibY - .5, pose.nibX - .5) * .64 * c;
            const ex = m.colX[col] + c / 2 + radius * Math.cos(a);
            const ey = m.rowY[row] + c / 2 + radius * Math.sin(a);
            const error = Math.hypot(tx - ex, ty - ey);
            if (!seed && cell === 77 && digit === 7 && cascadeStreak === 1 && (ms === 53 || ms === duration))
              console.log({c, ms, tx, ty, ex, ey, error});
            worst = Math.max(worst,error);
            samples++;
          }
        }
      }
      assert.equal(seen.size, 3);
    }
    engine.dispose();
  }
  console.log({samples, worst});
  assert.ok(worst <= .1);
});
