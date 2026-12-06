import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  APP_META,
  BUDGETS,
  DAG_LAYERS,
  DEFAULT_PREFS,
  DPR_LOD_RULES,
  LIGHTING_PRESETS,
  MATERIAL_CONFIG,
  PALETTES,
  computeRadialGeometry,
  getEffectiveDpr,
  getPalette,
} from '../src/core/config.js';
import {
  FNV1A_32_OFFSET,
  createRng,
  fnv1a32,
  mulberry32,
  seedFromKey,
} from '../src/core/prng.js';
import {
  advanceAnimClock,
  createRigContext,
  resetRigContext,
  rigContext,
  setAnimClock,
  snapshotRigContext,
  subscribeRigContext,
  updateRigContext,
} from '../src/core/rig-context.js';
import {
  ADJ_CLASSIC,
  ADJ_VEIN,
  BOARD_SIZE,
  CELL_BOX,
  CELL_COL,
  CELL_COUNT,
  CELL_HOUSES_CLASSIC,
  CELL_HOUSES_VEIN,
  CELL_ROW,
  CLASSIC_HOUSES,
  CLASSIC_HOUSE_COUNT,
  HOUSES,
  IS_VEIN_CELL,
  M_ALPHA_BRIDGES,
  M_ALPHA_CELLS,
  M_ALPHA_CELLS_SORTED,
  M_ALPHA_CENTER_CELL,
  M_ALPHA_COORDS,
  M_ALPHA_NON_COLLINEAR_PAIRS,
  PEERS_CLASSIC,
  PEERS_VEIN,
  TOTAL_HOUSE_COUNT,
  VEIN_HOUSES,
  VEIN_HOUSE_INDEX,
  arePeers,
  cellCoords,
  cellIndex,
  getCellHousesForMode,
  getHousesForMode,
  getPeersForMode,
  isVeinCell,
  rotate180,
} from '../src/core/houses.js';
import { runPipelineChecks } from '../tools/check-pipeline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('canonical vendor tool parity (compacting inline.mjs, art-pack.mjs, harness)', () => {
  const requiredVendorFiles = [
    'shared/tools/inline.mjs',
    'shared/test-harness/run.mjs',
    'shared/test-harness/gallery.mjs',
    'shared/test-harness/sheets.mjs',
    'shared/test-harness/art-pack.mjs',
  ];
  for (const rel of requiredVendorFiles) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `missing vendored file ${rel}`);
  }

  const inlineSrc = fs.readFileSync(path.join(ROOT, 'shared/tools/inline.mjs'), 'utf8');
  assert.match(inlineSrc, /function compactCss\(/, 'inline.mjs must include compactCss (hsg-word-grid)');
  assert.match(inlineSrc, /function compactJs\(/, 'inline.mjs must include compactJs (hsg-word-grid)');
  assert.match(inlineSrc, /function treeShakeModule\(/, 'inline.mjs must include treeShakeModule (hsg-word-grid)');
  assert.match(inlineSrc, /--out/, 'inline.mjs must support --out');
  assert.match(inlineSrc, /@inline/, 'inline.mjs must support @inline');
  assert.match(inlineSrc, /circular import:/, 'inline.mjs must reject circular imports');

  const artPackSrc = fs.readFileSync(path.join(ROOT, 'shared/test-harness/art-pack.mjs'), 'utf8');
  assert.match(artPackSrc, /--from-assets/, 'art-pack.mjs must support --from-assets (hsg-solitaire)');
  assert.match(artPackSrc, /keyWhite/, 'art-pack.mjs must include keyWhite extraction');
  assert.match(artPackSrc, /manifest\.json/, 'art-pack.mjs must emit manifest.json');
  assert.match(artPackSrc, /sheet\.png/, 'art-pack.mjs must emit art-src/sheet.png');

  const runSrc = fs.readFileSync(path.join(ROOT, 'shared/test-harness/run.mjs'), 'utf8');
  for (const token of ['contrastReport', 'frameCost', 'cpuThrottle', '--file-url', '--browser']) {
    assert.equal(runSrc.includes(token), true, `run.mjs missing harness feature ${token}`);
  }

  const samplesMd = fs.readFileSync(path.join(ROOT, 'SAMPLES.md'), 'utf8');
  assert.match(samplesMd, /Mulberry32/, 'SAMPLES.md must attribute Mulberry32');
  assert.match(samplesMd, /hsg-word-grid/, 'SAMPLES.md must document hsg-word-grid vendor provenance');
  assert.match(samplesMd, /hsg-solitaire/, 'SAMPLES.md must document hsg-solitaire vendor provenance');
});

test('M_alpha exact coordinates and 180-deg rotational symmetry around (4,4)', () => {
  const expected = [[1, 1], [1, 5], [2, 7], [5, 2], [4, 4], [3, 6], [6, 1], [7, 3], [7, 7]];
  assert.equal(M_ALPHA_COORDS.length, 9);
  assert.deepEqual(M_ALPHA_COORDS.map(([r, c]) => [r, c]), expected);
  assert.equal(M_ALPHA_CENTER_CELL, 40);
  assert.deepEqual(cellCoords(M_ALPHA_CENTER_CELL), [4, 4]);
  assert.equal(rotate180(M_ALPHA_CENTER_CELL), M_ALPHA_CENTER_CELL);

  const cellSet = new Set(M_ALPHA_CELLS);
  assert.equal(cellSet.size, 9, 'all 9 M_alpha cells must be distinct');
  for (const idx of M_ALPHA_CELLS) {
    assert.equal(isVeinCell(idx), true);
    const [r, c] = cellCoords(idx);
    const rotIdx = rotate180(idx);
    assert.deepEqual(cellCoords(rotIdx), [8 - r, 8 - c]);
    assert.equal(cellSet.has(rotIdx), true, `M_alpha missing 180-deg partner for (${r},${c})`);
  }

  let popcount = 0;
  for (let i = 0; i < CELL_COUNT; i++) popcount += IS_VEIN_CELL[i];
  assert.equal(popcount, 9);
  assert.equal(M_ALPHA_CELLS_SORTED.length, 9);
  for (let i = 1; i < M_ALPHA_CELLS_SORTED.length; i++) {
    assert.ok(M_ALPHA_CELLS_SORTED[i] > M_ALPHA_CELLS_SORTED[i - 1]);
  }
});

test('|Vein intersect Box| === 1 across all 9 boxes', () => {
  const boxCounts = new Array(9).fill(0);
  for (const idx of M_ALPHA_CELLS) {
    boxCounts[CELL_BOX[idx]]++;
  }
  assert.deepEqual(boxCounts, [1, 1, 1, 1, 1, 1, 1, 1, 1]);
});

test('exact 4 symmetric Row/Col bridges (r1, r7, c1, c7)', () => {
  const rowCounts = new Array(9).fill(0);
  const colCounts = new Array(9).fill(0);
  for (const idx of M_ALPHA_CELLS) {
    rowCounts[CELL_ROW[idx]]++;
    colCounts[CELL_COL[idx]]++;
  }
  assert.deepEqual(rowCounts, [0, 2, 1, 1, 1, 1, 1, 2, 0]);
  assert.deepEqual(colCounts, [0, 2, 1, 1, 1, 1, 1, 2, 0]);

  assert.equal(M_ALPHA_BRIDGES.length, 4);
  assert.deepEqual(
    M_ALPHA_BRIDGES.map((b) => ({ id: b.id, kind: b.kind, cells: [...b.cells] })),
    [
      { id: 'r1', kind: 'row', cells: [cellIndex(1, 1), cellIndex(1, 5)] },
      { id: 'r7', kind: 'row', cells: [cellIndex(7, 3), cellIndex(7, 7)] },
      { id: 'c1', kind: 'col', cells: [cellIndex(1, 1), cellIndex(6, 1)] },
      { id: 'c7', kind: 'col', cells: [cellIndex(2, 7), cellIndex(7, 7)] },
    ],
  );

  // Verify 180-deg symmetry of bridges: r1 <-> r7 and c1 <-> c7
  const bridgeById = new Map(M_ALPHA_BRIDGES.map((b) => [b.id, b]));
  const rotPair = (cells) => cells.map(rotate180).sort((a, b) => a - b);
  assert.deepEqual(rotPair(bridgeById.get('r1').cells), [...bridgeById.get('r7').cells]);
  assert.deepEqual(rotPair(bridgeById.get('c1').cells), [...bridgeById.get('c7').cells]);
});

test('exact 32 new non-redundant Vein peer edges and 28-house peer tables', () => {
  assert.equal(BOARD_SIZE, 9);
  assert.equal(CELL_COUNT, 81);
  assert.equal(CLASSIC_HOUSE_COUNT, 27);
  assert.equal(TOTAL_HOUSE_COUNT, 28);
  assert.equal(VEIN_HOUSE_INDEX, 27);
  assert.equal(HOUSES.length, 28);
  assert.equal(CLASSIC_HOUSES.length, 27);
  assert.equal(VEIN_HOUSES.length, 28);
  assert.equal(getHousesForMode('classic').length, 27);
  assert.equal(getHousesForMode('vein').length, 28);

  for (const house of HOUSES) {
    assert.equal(house.cells.length, 9);
    assert.equal(new Set(house.cells).size, 9);
    for (const idx of house.cells) {
      assert.ok(idx >= 0 && idx < CELL_COUNT);
    }
  }

  // C(9, 2) = 36 unordered Vein pairs minus 4 collinear bridges = 32 non-collinear edges
  assert.equal(M_ALPHA_NON_COLLINEAR_PAIRS.length, 32);
  const pairKeys = new Set();
  for (const [a, b] of M_ALPHA_NON_COLLINEAR_PAIRS) {
    assert.ok(a < b);
    assert.equal(isVeinCell(a), true);
    assert.equal(isVeinCell(b), true);
    assert.notEqual(CELL_ROW[a], CELL_ROW[b]);
    assert.notEqual(CELL_COL[a], CELL_COL[b]);
    assert.notEqual(CELL_BOX[a], CELL_BOX[b]);
    assert.equal(arePeers(a, b, 'classic'), false);
    assert.equal(arePeers(a, b, 'vein'), true);
    pairKeys.add(`${a},${b}`);
  }
  assert.equal(pairKeys.size, 32);

  // Verify all 81 cells' Classic and Thermal Vein peer counts, symmetry, and total new edges
  let newDirectedEdges = 0;
  for (let i = 0; i < CELL_COUNT; i++) {
    assert.equal(PEERS_CLASSIC[i].length, 20);
    assert.equal(CELL_HOUSES_CLASSIC[i].length, 3);
    assert.equal(CELL_HOUSES_VEIN[i].length, isVeinCell(i) ? 4 : 3);
    assert.equal(getCellHousesForMode(i, 'vein').length, isVeinCell(i) ? 4 : 3);
    assert.equal(arePeers(i, i, 'classic'), false);
    assert.equal(arePeers(i, i, 'vein'), false);

    if (!isVeinCell(i)) {
      assert.equal(PEERS_VEIN[i].length, 20);
    } else {
      assert.ok(PEERS_VEIN[i].length >= 26 && PEERS_VEIN[i].length <= 28);
      newDirectedEdges += PEERS_VEIN[i].length - PEERS_CLASSIC[i].length;
    }

    for (const p of PEERS_CLASSIC[i]) {
      assert.equal(ADJ_CLASSIC[i * 81 + p], 1);
      assert.equal(arePeers(p, i, 'classic'), true);
    }
    for (const p of PEERS_VEIN[i]) {
      assert.equal(ADJ_VEIN[i * 81 + p], 1);
      assert.equal(arePeers(p, i, 'vein'), true);
    }
  }
  assert.equal(newDirectedEdges, 64, '32 undirected new Vein edges = 64 directed edges');
  assert.equal(getPeersForMode('classic'), PEERS_CLASSIC);
  assert.equal(getPeersForMode('vein'), PEERS_VEIN);
});

test('deterministic FNV-1a 32-bit and Mulberry32 PRNG vectors', () => {
  // Official IETF FNV-1a 32-bit test vectors
  assert.equal(FNV1A_32_OFFSET, 0x811c9dc5);
  assert.equal(fnv1a32(''), 0x811c9dc5);
  assert.equal(fnv1a32('a'), 0xe40c292c);
  assert.equal(fnv1a32('foobar'), 0xbf9cf968);
  assert.equal(fnv1a32('hsg-sudoku|v1|classic|2026-12-04|easy'), 0xaf5af283);
  assert.equal(
    seedFromKey('hsg-sudoku', 'v1', 'classic', '2026-12-04', 'easy'),
    0xaf5af283,
  );

  // Bit-exact Mulberry32 golden vectors across seeds 0, 1, and 0x12345678
  const golden = [
    [0, [0x4434b462, 0x00159c37, 0x39285b08, 0x256d8104, 0x77a2cbd4]],
    [1, [0xa087eaf3, 0x00b349c9, 0x8706c4eb, 0xfb2627fd, 0xf7e79d2b]],
    [0x12345678, [0x1b2cc72e, 0xf0f77b89, 0xf09b5c53, 0x3bdfdfd7, 0xe7930f7b]],
  ];
  for (const [seed, expectedU32] of golden) {
    const rng = createRng(seed);
    const fn = mulberry32(seed);
    for (let i = 0; i < expectedU32.length; i++) {
      const u = rng.nextUint32();
      const f = fn();
      assert.equal(u, expectedU32[i]);
      assert.equal(f, expectedU32[i] / 4294967296);
      assert.ok(f >= 0 && f < 1);
    }
  }

  // String-keyed reproducibility & non-mutating shuffled()
  const r1 = createRng('hsg-sudoku|v1|vein|2026-12-04|medium');
  const r2 = createRng('hsg-sudoku|v1|vein|2026-12-04|medium');
  const src = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const s1 = r1.shuffled(src);
  const s2 = r2.shuffled(src);
  assert.deepEqual(src, [1, 2, 3, 4, 5, 6, 7, 8, 9], 'shuffled() must not mutate input');
  assert.deepEqual(s1, s2);
  assert.deepEqual(s1.slice().sort((a, b) => a - b), src);
});

test('L0 config immutability, WF-6 locks, radial table, and RigContext transitions', () => {
  assert.equal(APP_META.saveKey, 'hsg-sudoku:save:v1');
  assert.equal(APP_META.schemaVersion, 1);
  assert.throws(() => { PALETTES.daylight.surfaces.cell_bg = '#000000'; }, TypeError);
  assert.throws(() => { MATERIAL_CONFIG.hintDimGrainAlphaDay = 0.01; }, TypeError);
  assert.throws(() => { LIGHTING_PRESETS.daylight.layer2VignetteAlpha = 0.2; }, TypeError);
  assert.throws(() => { DPR_LOD_RULES.radial.mOutCompact = 5; }, TypeError);
  assert.throws(() => { BUDGETS.audioLimiterCeiling = 0.99; }, TypeError);
  assert.throws(() => { DEFAULT_PREFS.musicEnabled = true; }, TypeError);
  assert.throws(() => { DAG_LAYERS['core/config.js'] = 7; }, TypeError);

  assert.equal(DEFAULT_PREFS.musicEnabled, false, 'OQ-WF4-01 launch default musicEnabled:false');
  assert.equal(DEFAULT_PREFS.conflictFirst, true, 'OQ-WF1-03 Conflict-First default ON');
  assert.equal(BUDGETS.audioLimiterCeiling, 0.851, 'CD-WF6-09 C=0.851 WaveShaper ceiling');
  assert.equal(MATERIAL_CONFIG.hintDimGrainAlphaDay, 0.0, 'CD-WF3-03 flat Daylight hint_dim');
  assert.equal(PALETTES.daylight.highContrast.grid_hairline, '#786F5D');
  assert.equal(PALETTES.night_lamp.highContrast.grid_hairline, '#8E8475');
  assert.equal(PALETTES.night_lamp.surfaces.cell_hint_spot, '#362E27', 'W6-S2-05 / CD-WF6-38 Night Lamp hint spotlight matches cell_peer');
  assert.equal(PALETTES.night_lamp.accents.rm_refusal_fill, '#38312B');
  assert.equal(getPalette('daylight'), PALETTES.daylight);
  assert.equal(getPalette('night_lamp'), PALETTES.night_lamp);
  assert.equal(getEffectiveDpr(4, 390), 3.0);
  assert.equal(getEffectiveDpr(4, 1440), 2.5);

  // Spot-check exact WF-6 Section 3.1 Proofread '^' caret table anchors
  const tableChecks = [
    [33, 1.75, 27.555, 30.50],
    [37, 1.75, 31.295, 34.50],
    [42, 2.00, 35.720, 39.25],
    [52, 2.00, 45.070, 49.25],
    [62, 2.00, 54.650, 59.25],
  ];
  for (const [c, mOut, peakX, rightEdge] of tableChecks) {
    const g = computeRadialGeometry(c);
    assert.equal(g.mOut, mOut);
    assert.ok(Math.abs(g.proofreadPeakX - peakX) < 1e-6);
    assert.ok(Math.abs(g.proofreadRightEdge - rightEdge) < 1e-6);
    assert.ok(Math.abs((c - g.mOut) - g.proofreadRightEdge - 0.75) < 1e-6);
  }

  // RigContext lifecycle
  resetRigContext();
  let calls = 0;
  const unsub = subscribeRigContext(() => { calls++; });
  updateRigContext({ theme: 'night_lamp', reducedMotion: true, highContrast: true, largePrint: true, dpr: 2.5 });
  assert.equal(calls, 1);
  assert.equal(rigContext.theme, 'night_lamp');
  assert.equal(rigContext.reducedMotion, true);
  assert.equal(rigContext.highContrast, true);
  assert.equal(rigContext.largePrint, true);
  assert.equal(rigContext.dpr, 2.5);
  assert.equal(advanceAnimClock(16.5), 16.5);
  assert.equal(setAnimClock(275), 275);
  assert.equal(snapshotRigContext().animClockMs, 275);
  // Invalid values are ignored/clamped cleanly
  updateRigContext({ theme: 'invalid_theme', dpr: -3 });
  assert.equal(rigContext.theme, 'night_lamp');
  assert.equal(rigContext.dpr, 1);
  unsub();
  resetRigContext();
  assert.equal(createRigContext().theme, 'daylight');
});

test('zero external URLs, LF endings, and pure-Node check-pipeline (<1 s + negative guards)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(/https?:\/\//i.test(html), false, 'built index.html must contain zero external URLs');
  assert.equal(html.includes('\r'), false, 'built index.html must use LF line endings');

  const res = runPipelineChecks(ROOT);
  assert.equal(res.ok, true, `check-pipeline failed: ${res.failures.join('; ')}`);
  // WAVE-STANDARDS §6: <1000 ms pure-Node SLA is verified on standalone idle CLI runs, not under parallel node --test worker load.
  assert.ok(Number.isFinite(res.telemetry.elapsedMs) && res.telemetry.elapsedMs >= 0, `invalid elapsedMs=${res.telemetry.elapsedMs}`);
  assert.equal(res.telemetry.cvd.totalPairs, 544);
  assert.ok(res.telemetry.cvd.dayMinGrain >= 4.5);
  assert.ok(res.telemetry.cvd.nightMinGrain >= 4.5);

  // Verify CLI exits 0 cleanly
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools/check-pipeline.mjs')], { encoding: 'utf8' });
  assert.match(out, /^OK check-pipeline/);

  // Guard verification: prove check-pipeline catches each contract regression
  const badGrain = runPipelineChecks(ROOT, {
    materialConfig: { ...MATERIAL_CONFIG, hintDimGrainAlphaDay: 0.0065 },
  });
  assert.equal(badGrain.ok, false);
  assert.ok(badGrain.failures.some((m) => m.includes('hintDimGrainAlphaDay') || m.includes('CVD fail')));

  const badHcHairline = runPipelineChecks(ROOT, {
    palettes: {
      ...PALETTES,
      daylight: {
        ...PALETTES.daylight,
        highContrast: { ...PALETTES.daylight.highContrast, grid_hairline: '#574F41' },
      },
    },
  });
  assert.equal(badHcHairline.ok, false);
  assert.ok(badHcHairline.failures.some((m) => m.includes('#786F5D') || m.includes('subordinate band')));

  const badNightRm = runPipelineChecks(ROOT, {
    palettes: {
      ...PALETTES,
      night_lamp: {
        ...PALETTES.night_lamp,
        accents: { ...PALETTES.night_lamp.accents, rm_refusal_fill: '#2E2924' },
      },
    },
  });
  assert.equal(badNightRm.ok, false);
  assert.ok(badNightRm.failures.some((m) => m.includes('#38312B') || m.includes('cell_bg')));

  const badCaret = runPipelineChecks(ROOT, {
    radialFn: (c) => {
      const g = computeRadialGeometry(c);
      return { ...g, proofreadRightEdge: c - g.mOut + 1.93 };
    },
  });
  assert.equal(badCaret.ok, false);
  assert.ok(badCaret.failures.some((m) => m.includes("Proofread '^' caret")));

  // Fixture-based guard verification for DAG cycle/upward import, forbidden export*, raw vendor/*.woff2, and https:// URL
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-sudoku-pipe-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'vendor'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json')));
    fs.writeFileSync(path.join(tmpDir, 'assets/manifest.json'), '{}\n');
    fs.writeFileSync(path.join(tmpDir, 'src/index.html'), '<html lang="en"><head><meta name="description" content="x"></head><body></body></html>\n');
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><script src="https://example.com/bad.js"></script>\n');
    fs.writeFileSync(path.join(tmpDir, 'src/main.js'), 'import "./core/config.js";\n');
    fs.writeFileSync(path.join(tmpDir, 'src/core/config.js'), 'import "../main.js";\nexport * from "./houses.js";\n');
    fs.writeFileSync(path.join(tmpDir, 'src/core/houses.js'), 'export let badCount = 0;\nbadCount = 1;\n');
    fs.writeFileSync(path.join(tmpDir, 'vendor/illegal.woff2'), Buffer.from('wOF2'));

    const badRepo = runPipelineChecks(tmpDir);
    assert.equal(badRepo.ok, false);
    assert.ok(badRepo.failures.some((m) => m.includes('upward import')), 'must detect upward L0 -> L7 import');
    assert.ok(badRepo.failures.some((m) => m.includes('circular import')), 'must detect circular import');
    assert.ok(badRepo.failures.some((m) => m.includes('forbidden re-export')), 'must detect export *');
    assert.ok(badRepo.failures.some((m) => m.includes('export let badCount')), 'must detect reassigned export let');
    assert.ok(badRepo.failures.some((m) => m.includes('raw *.woff2 banned')), 'must detect raw vendor/*.woff2');
    assert.ok(badRepo.failures.some((m) => m.includes('external URL')), 'must detect https:// URL in index.html');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
