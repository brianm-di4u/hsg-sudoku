import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUDGETS } from '../src/core/config.js';
import {
  FALLBACK_FONT_FAMILY,
  FONT_CANDIDATES,
  SUBSET_UNICODES,
  buildMastheadCss,
  computeFallbackMetrics,
  extractLatinWoff2Url,
  getCandidate,
  isValidWoff2Buffer,
  isVendorEmpty,
  runFontBundle,
  runFontPreview,
} from '../tools/build-font.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakeWoff2(sizeBytes = 256) {
  const buf = Buffer.alloc(sizeBytes, 0x41);
  buf.write('wOF2', 0, 'ascii');
  return buf;
}

test('W6-S5-12: FONT_CANDIDATES lock OQ-WF2-01 shortlist and CD-WF2-05 Fraktur rule', () => {
  assert.equal(FONT_CANDIDATES.length, 3);
  assert.deepEqual(
    FONT_CANDIDATES.map((c) => c.id),
    ['grenze-gotisch', 'germania-one', 'unifraktur-maguntia'],
  );

  const primary = getCandidate('grenze-gotisch');
  assert.equal(primary.recommended, true);
  assert.equal(primary.weight, 700);
  assert.equal(primary.mastheadFontStyle, 'hybrid');
  assert.equal(primary.allCapsSafe, true);

  const germania = getCandidate('germania-one');
  assert.equal(germania.mastheadFontStyle, 'hybrid');
  assert.equal(germania.allCapsSafe, true);

  const fraktur = getCandidate('unifraktur-maguntia');
  assert.equal(fraktur.mastheadFontStyle, 'fraktur');
  assert.equal(fraktur.allCapsSafe, false, 'CD-WF2-05: UnifrakturMaguntia must ban ALL-CAPS banners');

  assert.match(SUBSET_UNICODES, /U\+0020-007E/);
  assert.match(SUBSET_UNICODES, /U\+00B0/);
  assert.match(SUBSET_UNICODES, /U\+00B7/);
  assert.match(SUBSET_UNICODES, /U\+2013-2014/);
  assert.match(SUBSET_UNICODES, /U\+2018-201D/);
});

test('W6-S5-12: extractLatinWoff2Url selects /* latin */ block over vietnamese/latin-ext', () => {
  const sampleCss = [
    '/* vietnamese */',
    '@font-face { src: url(https://fonts.gstatic.com/s/test/viet.woff2) format("woff2"); }',
    '/* latin-ext */',
    '@font-face { src: url(https://fonts.gstatic.com/s/test/ext.woff2) format("woff2"); }',
    '/* latin */',
    '@font-face { src: url(https://fonts.gstatic.com/s/test/latin.woff2) format("woff2"); }',
  ].join('\n');
  assert.equal(extractLatinWoff2Url(sampleCss), 'https://fonts.gstatic.com/s/test/latin.woff2');
  assert.equal(extractLatinWoff2Url(''), null);
});

test('W6-S5-12: computeFallbackMetrics & buildMastheadCss generate CLS-matched LF CSS', () => {
  const fb = computeFallbackMetrics(
    { unitsPerEm: 1000, ascent: 1100, descent: -380, lineGap: 0 },
    { candidateWidthPx: 400, serifWidthPx: 490 },
  );
  assert.equal(fb.fallbackFamily, FALLBACK_FONT_FAMILY);
  assert.ok(fb.sizeAdjustPct > 80 && fb.sizeAdjustPct < 83, `expected ~81.63%, got ${fb.sizeAdjustPct}`);
  assert.match(fb.cssBlock, /size-adjust:/);
  assert.match(fb.cssBlock, /ascent-override:/);
  assert.match(fb.cssBlock, /descent-override:/);

  const woff = makeFakeWoff2(512);
  assert.equal(isValidWoff2Buffer(woff), true);
  assert.equal(isValidWoff2Buffer(Buffer.from('OTTO')), false);

  const css = buildMastheadCss(getCandidate('grenze-gotisch'), woff, fb);
  assert.equal(css.includes('\r'), false, 'CSS must use strict LF endings');
  assert.match(css, /font-family:"Grenze Gotisch"/);
  assert.match(css, /data:font\/woff2;base64,/);
  assert.match(css, /CentralPressMastheadFallback/);
});

test('W6-S5-12: --preview keeps isolated vendor/ empty while live repo ships OD-W1-01 approved grenze-gotisch bundle', async () => {
  // Post-OD-W1-01 (Rulings 5 & 16): live repo vendor/ ships Owner-approved Grenze Gotisch 700 CSS + OFL.txt (0 raw .woff2).
  assert.equal(isVendorEmpty(ROOT), false, 'OD-W1-01: live repo vendor/ must ship approved masthead-font.css + OFL.txt');
  assert.equal(fs.existsSync(path.join(ROOT, 'vendor', 'masthead-font.css')), true, 'vendor/masthead-font.css exists');
  assert.equal(fs.existsSync(path.join(ROOT, 'vendor', 'OFL.txt')), true, 'vendor/OFL.txt exists');
  assert.equal(fs.readdirSync(path.join(ROOT, 'vendor')).some((f) => f.toLowerCase().endsWith('.woff2')), false, 'CD-WF3-10: zero raw .woff2 in vendor/');

  // Verify offline fallback works cleanly in an isolated temp root without creating vendor/.
  const tmpRoot = makeTempDir('hsg-font-preview-');
  try {
    const rep = await runFontPreview({
      rootDir: tmpRoot,
      offline: true,
      noRender: true,
    });
    assert.equal(rep.mode, 'preview');
    assert.equal(rep.vendorEmpty, true);
    assert.equal(fs.existsSync(path.join(tmpRoot, 'vendor')), false, '--preview must never create vendor/');
    assert.equal(rep.candidates.length, 3);
    for (const c of rep.candidates) {
      assert.equal(c.source, 'local_fallback');
      assert.equal(c.available, false);
      assert.ok(c.fallbackOverrides.cssBlock.includes('size-adjust:'));
    }
    assert.equal(fs.existsSync(path.join(tmpRoot, 'art-src', 'fonts', 'preview', 'preview-report.json')), true);
    assert.equal(fs.existsSync(path.join(tmpRoot, 'art-src', 'fonts', 'preview', 'preview-report.md')), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('W6-S5-12: --bundle emits <= 48 KB CSS + vendor/OFL.txt + manifest.mastheadFontStyle & enforces guards', () => {
  const tmpRoot = makeTempDir('hsg-font-bundle-');
  try {
    const artFonts = path.join(tmpRoot, 'art-src', 'fonts');
    const assetsDir = path.join(tmpRoot, 'assets');
    fs.mkdirSync(artFonts, { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'manifest.json'), '{}\n', 'utf8');

    // Bundle hybrid primary candidate (Grenze Gotisch 700)
    const primary = getCandidate('grenze-gotisch');
    fs.writeFileSync(path.join(artFonts, primary.sourceFile), makeFakeWoff2(8600));
    fs.writeFileSync(path.join(artFonts, primary.licenseFile), 'SIL OPEN FONT LICENSE Version 1.1\r\n', 'utf8');

    const res = runFontBundle('grenze-gotisch', { rootDir: tmpRoot });
    assert.equal(res.ok, true);
    assert.equal(res.mastheadFontStyle, 'hybrid');
    assert.ok(res.woff2Bytes <= BUDGETS.fontWoff2HardBytes);
    assert.ok(res.cssBytes <= BUDGETS.fontCssHardBytes);

    const outCss = fs.readFileSync(path.join(tmpRoot, 'vendor', 'masthead-font.css'), 'utf8');
    const outOfl = fs.readFileSync(path.join(tmpRoot, 'vendor', 'OFL.txt'), 'utf8');
    const outManifest = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'assets', 'manifest.json'), 'utf8'));
    assert.equal(outCss.includes('\r'), false, 'vendor/masthead-font.css must be LF');
    assert.equal(outOfl.includes('\r'), false, 'vendor/OFL.txt must be LF');
    assert.equal(outManifest.mastheadFontStyle, 'hybrid');
    assert.equal(outManifest.mastheadFontFamily, 'Grenze Gotisch');

    // Bundle Fraktur alternate records mastheadFontStyle === 'fraktur'
    const fraktur = getCandidate('unifraktur-maguntia');
    fs.writeFileSync(path.join(artFonts, fraktur.sourceFile), makeFakeWoff2(13000));
    fs.writeFileSync(path.join(artFonts, fraktur.licenseFile), 'SIL OPEN FONT LICENSE Version 1.1\n', 'utf8');
    const frRes = runFontBundle('unifraktur-maguntia', { rootDir: tmpRoot });
    assert.equal(frRes.mastheadFontStyle, 'fraktur');
    const frManifest = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'assets', 'manifest.json'), 'utf8'));
    assert.equal(frManifest.mastheadFontStyle, 'fraktur');

    // Guard 1: reject > 35 KB subset WOFF2
    const germania = getCandidate('germania-one');
    fs.writeFileSync(path.join(artFonts, germania.sourceFile), makeFakeWoff2(BUDGETS.fontWoff2HardBytes + 64));
    fs.writeFileSync(path.join(artFonts, germania.licenseFile), 'SIL OFL 1.1\n', 'utf8');
    assert.throws(() => runFontBundle('germania-one', { rootDir: tmpRoot }), /exceeds .* subset cap/);

    // Guard 2: reject raw *.woff2 inside vendor/
    fs.writeFileSync(path.join(tmpRoot, 'vendor', 'forbidden.woff2'), makeFakeWoff2(64));
    assert.throws(() => runFontBundle('grenze-gotisch', { rootDir: tmpRoot }), /CD-WF3-10 violation/);
    fs.rmSync(path.join(tmpRoot, 'vendor', 'forbidden.woff2'));

    // Guard 3: reject unknown candidate ID
    assert.throws(() => runFontBundle('pirata-one', { rootDir: tmpRoot }), /Unknown font candidate/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('W6-S5-12: generated Wave-1 preview pack in art-src/fonts/preview/ satisfies OQ-WF2-01 budgets', () => {
  const previewReportPath = path.join(ROOT, 'art-src', 'fonts', 'preview', 'preview-report.json');
  if (!fs.existsSync(previewReportPath)) return; // Skip only on clean checkout before running --preview
  const rep = JSON.parse(fs.readFileSync(previewReportPath, 'utf8'));
  assert.equal(rep.vendorEmpty, true);
  assert.equal(rep.candidates.length, 3);
  for (const c of rep.candidates) {
    assert.equal(c.withinWoff2Budget, true, `${c.id} WOFF2 over 35 KB`);
    assert.equal(c.withinCssBudget, true, `${c.id} CSS over 48 KB`);
    if (c.available) {
      assert.ok(c.woff2Bytes > 1024 && c.woff2Bytes <= BUDGETS.fontWoff2HardBytes);
      assert.ok(c.cssBytes > 1024 && c.cssBytes <= BUDGETS.fontCssHardBytes);
      assert.deepEqual(c.fontMetrics.missingCodepoints, [], `${c.id} missing required broadsheet glyphs`);
      if (rep.browserRendered) {
        assert.equal(c.fit340.fitsSingleLine, true, `${c.id} must fit single-line at 340px`);
        assert.equal(fs.existsSync(path.join(ROOT, c.strips.mobile340)), true);
        assert.equal(fs.existsSync(path.join(ROOT, c.strips.desktop1080)), true);
      }
    }
  }
});

import {
  BREAKPOINTS,
  CONTROL_MIN_TOUCH_PX,
  MOBILE_INLINE_HINT_MIN_SPARE_H,
  classifyBreakpoint,
  computeBoardLayoutMetrics,
  hitTestBoardPoint,
  snapHairline,
} from '../src/render/layout-metrics.js';
import {
  CASCADE_FLOOR_MS,
  DIGIT_DURATIONS_MS,
  FINAL_DIGIT_MS,
  LUT_STEPS,
  NOTE_DURATIONS_MS,
  NOTE_MICRO_SKELETONS,
  NOTE_VARIANT_COUNT,
  PEN_LIFT_MS,
  PLAYER_FRAME0_BITE,
  PLAYER_GLYPH_RIGS,
  PLAYER_VARIANT_COUNT,
  buildStrokeRibbonPolygon,
  computeNoteSlotRect,
  evalCubicDeriv,
  evalCubicPoint,
  evalStrokePose,
  getAudioStrokeLut,
  getNoteMicroSkeleton,
  getPlayerGlyphRig,
  selectGlyphHandStyle,
  selectGlyphVariant,
} from '../src/render/glyph-rigs.js';

function sampleStrokePoints(segments, stepsPerSeg = 20) {
  const pts = [];
  for (let s = 0; s < segments.length; s++) {
    const start = s === 0 ? 0 : 1;
    for (let k = start; k <= stepsPerSeg; k++) {
      pts.push(evalCubicPoint(segments[s], k / stepsPerSeg));
    }
  }
  return pts;
}

function bboxOfPoints(pts) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
}

test('W3-S1-03: 27 graphite skeletons satisfy stroke count, cubic budget, and duration specs', () => {
  let totalVariants = 0;
  for (let d = 1; d <= 9; d++) {
    assert.equal(PLAYER_GLYPH_RIGS[d].length, PLAYER_VARIANT_COUNT);
    assert.ok(DIGIT_DURATIONS_MS[d] >= 160 && DIGIT_DURATIONS_MS[d] <= 220, `digit ${d} duration in [160,220]`);
    assert.ok(NOTE_DURATIONS_MS[d] >= 80 && NOTE_DURATIONS_MS[d] <= 110, `note ${d} duration in [80,110]`);

    for (let v = 0; v < PLAYER_VARIANT_COUNT; v++) {
      totalVariants++;
      const rig = getPlayerGlyphRig(d, v);
      assert.equal(rig.digit, d);
      assert.equal(rig.variant, v);
      assert.ok(rig.cubicCount <= 8, `digit ${d} v${v} cubics=${rig.cubicCount} > 8`);
      if (d === 4 || d === 5) {
        assert.equal(rig.strokeCount, 2, `digit ${d} v${v} must be strictly 2-stroke`);
        assert.ok(rig.penLiftMs >= 25 && rig.penLiftMs <= 30, `digit ${d} penLiftMs=${rig.penLiftMs} in [25,30]`);
        assert.ok(Array.isArray(rig.liftWindowNorm) && rig.liftWindowNorm[0] < rig.liftWindowNorm[1]);
      } else {
        assert.equal(rig.strokeCount, 1, `digit ${d} v${v} must be strictly 1-stroke (CD-WF3-01/02)`);
        assert.equal(rig.penLiftMs, 0);
        assert.equal(rig.liftWindowNorm, null);
      }

      // Verify all control/anchor points stay cleanly within normalized [0..1]
      for (const st of rig.strokes) {
        for (const seg of st) {
          assert.equal(seg.length, 8);
          for (const coord of seg) {
            assert.ok(coord >= 0 && coord <= 1, `digit ${d} v${v} coord ${coord} out of [0..1]`);
          }
        }
      }
    }
  }
  assert.equal(totalVariants, 27);
  assert.equal(PEN_LIFT_MS, 28);
});

test('W3-S1-03: 27 graphite skeletons clear all WF-3 Section 1B anti-confusion thresholds (1/7, 4/9, 5/6, 3/8)', () => {
  for (let v = 0; v < PLAYER_VARIANT_COUNT; v++) {
    // 1 vs 7: '1' entry tick <= 14%, serifless stem; '7' flat top >= 52%, >= 65-deg corner, 1-stroke crossbar-free
    const r1 = getPlayerGlyphRig(1, v);
    const tickDx = Math.abs(r1.strokes[0][0][6] - r1.strokes[0][0][0]);
    assert.ok(tickDx <= 0.14, `digit 1 v${v} entry tick ${tickDx.toFixed(3)} > 0.14`);

    const r7 = getPlayerGlyphRig(7, v);
    assert.equal(r7.strokeCount, 1, 'CD-WF3-01: digit 7 must be 1-stroke crossbar-free');
    const pts7 = sampleStrokePoints(r7.strokes[0]);
    const bb7 = bboxOfPoints(pts7);
    const topBarW7 = Math.abs(r7.strokes[0][0][6] - r7.strokes[0][0][0]);
    assert.ok(topBarW7 >= 0.52, `digit 7 v${v} normalized top bar ${topBarW7.toFixed(3)} < 0.52`);
    assert.ok(topBarW7 / bb7.width >= 0.52, `digit 7 v${v} top bar ratio ${(topBarW7 / bb7.width).toFixed(3)} < 0.52`);
    const [t1x, t1y] = evalCubicDeriv(r7.strokes[0][0], 1);
    const [t2x, t2y] = evalCubicDeriv(r7.strokes[0][1], 0);
    const cosAng7 = (t1x * t2x + t1y * t2y) / (Math.hypot(t1x, t1y) * Math.hypot(t2x, t2y));
    const turnDeg7 = (Math.acos(Math.max(-1, Math.min(1, cosAng7))) * 180) / Math.PI;
    assert.ok(turnDeg7 >= 65, `digit 7 v${v} upper-right turn ${turnDeg7.toFixed(1)} deg < 65 deg`);

    // 4 vs 9: '4' 2-stroke open top gap >= 28%, right crossbar overhang >= 16%; '9' closed upper bowl y <= 0.52
    const r4 = getPlayerGlyphRig(4, v);
    const pts4 = [...sampleStrokePoints(r4.strokes[0]), ...sampleStrokePoints(r4.strokes[1])];
    const bb4 = bboxOfPoints(pts4);
    const leftTopX4 = r4.strokes[0][0][0];
    const rightTopX4 = r4.strokes[1][0][0];
    const crossbarEndX4 = r4.strokes[0][1][6];
    const openTopRatio4 = (rightTopX4 - leftTopX4) / bb4.width;
    const overhangRatio4 = (crossbarEndX4 - rightTopX4) / bb4.width;
    assert.ok(openTopRatio4 >= 0.28, `digit 4 v${v} open-top gap ${openTopRatio4.toFixed(3)} < 0.28`);
    assert.ok(overhangRatio4 >= 0.16, `digit 4 v${v} right overhang ${overhangRatio4.toFixed(3)} < 0.16`);

    const r9 = getPlayerGlyphRig(9, v);
    const bowlPts9 = sampleStrokePoints(r9.strokes[0].slice(0, 3));
    const bowlBb9 = bboxOfPoints(bowlPts9);
    assert.ok(bowlBb9.maxY <= 0.52, `digit 9 v${v} upper bowl maxY=${bowlBb9.maxY.toFixed(3)} > 0.52`);
    const bowlCloseDist9 = Math.hypot(
      r9.strokes[0][0][0] - r9.strokes[0][2][6],
      r9.strokes[0][0][1] - r9.strokes[0][2][7],
    );
    assert.ok(bowlCloseDist9 <= 0.02, `digit 9 v${v} upper bowl not closed (dist=${bowlCloseDist9})`);

    // 5 vs 6: '5' 2-stroke flat cap >= 46%; '6' open lower bowl height >= 24%
    const r5 = getPlayerGlyphRig(5, v);
    const pts5 = [...sampleStrokePoints(r5.strokes[0]), ...sampleStrokePoints(r5.strokes[1])];
    const bb5 = bboxOfPoints(pts5);
    const capW5 = Math.abs(r5.strokes[1][0][6] - r5.strokes[1][0][0]);
    assert.ok(capW5 / bb5.width >= 0.46, `digit 5 v${v} flat cap ratio ${(capW5 / bb5.width).toFixed(3)} < 0.46`);

    const r6 = getPlayerGlyphRig(6, v);
    const bowlPts6 = sampleStrokePoints(r6.strokes[0].slice(1));
    const bowlBb6 = bboxOfPoints(bowlPts6);
    const clearBowlH6 = bowlBb6.maxY - bowlBb6.minY - 0.12;
    assert.ok(clearBowlH6 >= 0.24, `digit 6 v${v} lower bowl clear height ${clearBowlH6.toFixed(3)} < 0.24`);

    // 3 vs 8: '3' open left mouth >= 32%; '8' two enclosed counters >= 18% each & waist <= 52%
    const r3 = getPlayerGlyphRig(3, v);
    const pts3 = sampleStrokePoints(r3.strokes[0]);
    const bb3 = bboxOfPoints(pts3);
    const midRight3 = Math.max(...pts3.filter(([, y]) => y > 0.25 && y < 0.75).map(([x]) => x));
    const leftGap3 = midRight3 - Math.max(r3.strokes[0][0][0], r3.strokes[0][3][6]);
    assert.ok(leftGap3 / bb3.width >= 0.32, `digit 3 v${v} open left mouth ratio ${(leftGap3 / bb3.width).toFixed(3)} < 0.32`);

    const r8 = getPlayerGlyphRig(8, v);
    const pts8 = sampleStrokePoints(r8.strokes[0]);
    const bb8 = bboxOfPoints(pts8);
    const waistPts8 = pts8.filter(([, y]) => Math.abs(y - 0.48) < 0.04);
    const waistSpan8 = Math.max(...waistPts8.map(([x]) => x)) - Math.min(...waistPts8.map(([x]) => x));
    assert.ok(waistSpan8 / bb8.width <= 0.52, `digit 8 v${v} waist ratio ${(waistSpan8 / bb8.width).toFixed(3)} > 0.52`);
    const topClear8 = 0.46 - bb8.minY - 0.10;
    const botClear8 = bb8.maxY - 0.48 - 0.10;
    assert.ok(topClear8 >= 0.18 && botClear8 >= 0.18, `digit 8 v${v} counter clear heights ${topClear8.toFixed(3)}/${botClear8.toFixed(3)} < 0.18`);
  }
});

test('W3-S1-03: 32-step LUT strict monotonicity, 2/3-power-law slowdown, audio LUT & single-polygon ribbon', () => {
  const scratch = new Float32Array(256);
  for (let d = 1; d <= 9; d++) {
    for (let v = 0; v < PLAYER_VARIANT_COUNT; v++) {
      const rig = getPlayerGlyphRig(d, v);
      assert.equal(rig.timeLut.length, LUT_STEPS);
      assert.equal(rig.arcLut.length, LUT_STEPS);
      assert.equal(rig.speedLut.length, LUT_STEPS);
      assert.equal(rig.timeLut[0], 0);
      assert.equal(rig.timeLut[LUT_STEPS - 1], 1);
      assert.equal(rig.arcLut[0], 0);
      assert.equal(rig.arcLut[LUT_STEPS - 1], 1);

      for (let i = 0; i < LUT_STEPS - 1; i++) {
        assert.ok(rig.timeLut[i] < rig.timeLut[i + 1], `digit ${d} v${v} timeLut not strictly increasing at ${i}`);
        assert.ok(rig.arcLut[i] < rig.arcLut[i + 1], `digit ${d} v${v} arcLut not strictly increasing at ${i}`);
        assert.ok(rig.speedLut[i] > 0 && rig.speedLut[i] <= 1.0001);
      }

      // Curved/cornered digits must show curvature slowdown (min speed < max speed)
      if (d !== 1) {
        const minSpd = Math.min(...rig.speedLut);
        const maxSpd = Math.max(...rig.speedLut);
        assert.ok(minSpd < maxSpd, `digit ${d} v${v} lacks 2/3-power-law curvature slowdown`);
      }

      // Pose evaluator Frame-0 12% bite & completion
      const p0 = evalStrokePose(d, v, 0);
      assert.equal(p0.done, false);
      assert.ok(Math.abs(p0.uTime - PLAYER_FRAME0_BITE) < 1e-6);
      const pEnd = evalStrokePose(d, v, rig.durationMs);
      assert.equal(pEnd.done, true);

      // Single-polygon tapered ribbon stays finite and clear of 33px Zone C edges
      for (let s = 0; s < rig.strokeCount; s++) {
        const verts = buildStrokeRibbonPolygon(rig, s, 1.0, 0, 0, 33, 0, scratch);
        assert.ok(verts >= 6 && verts * 2 <= scratch.length, `digit ${d} v${v} s${s} invalid ribbon verts=${verts}`);
        for (let i = 0; i < verts * 2; i += 2) {
          const x = scratch[i];
          const y = scratch[i + 1];
          assert.ok(Number.isFinite(x) && Number.isFinite(y));
          assert.ok(x >= 1.75 + 2.0 && x <= 33 - 1.75 - 2.0, `digit ${d} v${v} x=${x.toFixed(2)} breaches 33px Zone C`);
          assert.ok(y >= 1.75 + 2.0 && y <= 33 - 1.75 - 2.0, `digit ${d} v${v} y=${y.toFixed(2)} breaches 33px Zone C`);
        }
      }
    }
  }

  // Verify 2-stroke airborne pen lift on '4' and '5' + shared audio LUT export + cascade compression
  for (const d of [4, 5]) {
    const audioLut = getAudioStrokeLut(d, 0);
    assert.equal(audioLut.speedCurve.length, LUT_STEPS);
    const raw = getPlayerGlyphRig(d, 0).liftWindowMs;
    assert.equal(raw[1] - raw[0], 28);
    assert.deepEqual(audioLut.liftWindowMs, raw.map(ms =>
      Math.round((ms - PLAYER_FRAME0_BITE * audioLut.durationMs) / (1 - PLAYER_FRAME0_BITE))));
    assert.ok([...audioLut.speedCurve].some((val) => val === 0), `digit ${d} audio LUT must dip to 0 during pen lift`);

    const midLiftMs = (audioLut.liftWindowMs[0] + audioLut.liftWindowMs[1]) / 2;
    const liftPose = evalStrokePose(d, 0, midLiftMs);
    assert.equal(liftPose.airborne, true, `digit ${d} must report airborne nib during pen lift`);
    assert.ok(liftPose.airborneLiftPx > 0);
  }

  const final8 = getAudioStrokeLut(8, 0, { isFinal81st: true });
  assert.equal(final8.durationMs, FINAL_DIGIT_MS);
  const cascade8 = getAudioStrokeLut(8, 0, { cascadeStreak: 3, interInputMs: 180 });
  assert.ok(cascade8.durationMs >= CASCADE_FLOOR_MS && cascade8.durationMs < DIGIT_DURATIONS_MS[8]);

  // Deterministic variant & hand style selection
  const sA = selectGlyphHandStyle('daily-2026-12-04-classic-easy', 40, 7);
  const sB = selectGlyphHandStyle('daily-2026-12-04-classic-easy', 40, 7);
  assert.deepEqual(sA, sB);
  assert.equal(sA.variant, selectGlyphVariant('daily-2026-12-04-classic-easy', 40, 7));
  assert.ok(sA.cantDeg >= -2.0 && sA.cantDeg <= 3.0);
  assert.ok(Math.abs(sA.jitterX) <= 0.0151 && Math.abs(sA.jitterY) <= 0.0151);
});

test('W3-S1-03: 18 open-bowl lod_note micro-skeletons (9x2) satisfy vertex caps and 33px slot geometry', () => {
  let count = 0;
  for (let d = 1; d <= 9; d++) {
    assert.equal(NOTE_MICRO_SKELETONS[d].length, NOTE_VARIANT_COUNT);
    for (let v = 0; v < NOTE_VARIANT_COUNT; v++) {
      count++;
      const strokes = getNoteMicroSkeleton(d, v);
      assert.equal(strokes.length, (d === 4 || d === 5) ? 2 : 1, `note ${d} v${v} stroke count`);
      let verts = 0;
      for (const poly of strokes) {
        assert.equal(poly.length % 2, 0);
        verts += poly.length / 2;
        for (const coord of poly) {
          assert.ok(coord >= 0 && coord <= 1, `note ${d} v${v} coord ${coord} out of [0..1]`);
        }
      }
      assert.ok(verts <= 10, `note ${d} v${v} vertex count ${verts} exceeds <= 10 cap`);
    }
  }
  assert.equal(count, 18);

  // Verify 33px landscape note slot geometry: height <= 7.4px, inter-row gutter >= 2.27px, >= 2.77:1 vs full digit
  const m33 = computeBoardLayoutMetrics({ width: 844, height: 335, safeLeft: 44, safeRight: 44, safeBottom: 21, dpr: 3 });
  assert.equal(m33.cellCss, 33);
  const slot1 = computeNoteSlotRect(0, 0, m33.radial, 1);
  const slot4 = computeNoteSlotRect(0, 0, m33.radial, 4);
  assert.ok(slot1.height <= 7.4 + 1e-6, `33px note height ${slot1.height} > 7.4px`);
  const interRowGutter = slot4.y - (slot1.y + slot1.height);
  assert.ok(interRowGutter >= 2.27, `33px note inter-row gutter ${interRowGutter.toFixed(3)} < 2.27px`);
  const fullDigitHeight = 0.64 * 33;
  assert.ok(fullDigitHeight / slot1.height >= 2.77, `lone-5 ratio ${(fullDigitHeight / slot1.height).toFixed(2)} < 2.77:1`);
});

test('W3-S1-03: integer BoardLayoutMetrics across 320x568, 375x553, 844x335, 768x541, 1280x800 & extended matrix', () => {
  const cases = [
    { label: '320x568', width: 320, height: 568, dpr: 2, bp: BREAKPOINTS.MOBILE_PORTRAIT, minC: 33, maxC: 33, dock: 'two_state', narrow: true },
    { label: '375x553', width: 375, height: 553, dpr: 2, bp: BREAKPOINTS.MOBILE_PORTRAIT, minC: 37, maxC: 37, dock: 'two_state', spare: 0 },
    { label: '360x580', width: 360, height: 580, dpr: 3, bp: BREAKPOINTS.MOBILE_PORTRAIT, minC: 38, maxC: 38, dock: 'two_state', spare: 18 },
    { label: '360x640', width: 360, height: 640, dpr: 3, bp: BREAKPOINTS.MOBILE_PORTRAIT, minC: 38, maxC: 38, dock: 'two_state', spare: 78 },
    { label: '844x335 (no insets)', width: 844, height: 335, dpr: 3, bp: BREAKPOINTS.MOBILE_LANDSCAPE, minC: 33, maxC: 36, dock: 'two_state' },
    { label: '844x335 (iOS lr44 sb21)', width: 844, height: 335, safeLeft: 44, safeRight: 44, safeBottom: 21, dpr: 3, bp: BREAKPOINTS.MOBILE_LANDSCAPE, minC: 33, maxC: 33, dock: 'two_state' },
    { label: '768x541', width: 768, height: 541, dpr: 2, bp: BREAKPOINTS.TABLET_PORTRAIT, minC: 43, maxC: 50, dock: 'two_state' },
    { label: '768x1024', width: 768, height: 1024, dpr: 2, bp: BREAKPOINTS.TABLET_PORTRAIT, minC: 62, maxC: 62, dock: 'inline' },
    { label: '840x541', width: 840, height: 541, dpr: 2, bp: BREAKPOINTS.DESKTOP_TWO_COL, minC: 48, maxC: 50, dock: 'right_rail' },
    { label: '1280x800', width: 1280, height: 800, dpr: 3, bp: BREAKPOINTS.DESKTOP_WIDE, minC: 62, maxC: 62, dock: 'right_rail', passivePencil: true },
  ];

  for (const tc of cases) {
    const m = computeBoardLayoutMetrics(tc);
    assert.equal(m.breakpoint, tc.bp, `${tc.label} breakpoint`);
    assert.equal(classifyBreakpoint(tc.width, tc.height), tc.bp);
    assert.ok(Number.isInteger(m.cellCss), `${tc.label} cellCss integer`);
    assert.ok(Number.isInteger(m.boardPx), `${tc.label} boardPx integer`);
    assert.ok(m.cellCss >= tc.minC && m.cellCss <= tc.maxC, `${tc.label} cellCss=${m.cellCss} outside [${tc.minC},${tc.maxC}]`);
    assert.equal(m.hintDockMode, tc.dock, `${tc.label} hintDockMode`);
    if (tc.spare !== undefined) assert.equal(m.spareH, tc.spare, `${tc.label} spareH`);
    if (tc.narrow !== undefined) assert.equal(m.emergencyNarrowHeader, tc.narrow, `${tc.label} emergencyNarrowHeader`);
    if (tc.passivePencil !== undefined) assert.equal(m.showPassivePencil, tc.passivePencil, `${tc.label} showPassivePencil`);

    // OQ-WF1-01: 100% of external controls >= 44x44px across every breakpoint
    assert.ok(m.externalKeyMinW >= CONTROL_MIN_TOUCH_PX, `${tc.label} externalKeyMinW=${m.externalKeyMinW} < 44`);
    assert.ok(m.externalKeyMinH >= CONTROL_MIN_TOUCH_PX, `${tc.label} externalKeyMinH=${m.externalKeyMinH} < 44`);

    // Effective DPR caps: <= 3.0 mobile, <= 2.5 desktop (CD-WF3-07)
    if (tc.width >= 768) {
      assert.ok(m.effectiveDpr <= 2.5, `${tc.label} desktop effectiveDpr=${m.effectiveDpr} > 2.5`);
    } else {
      assert.ok(m.effectiveDpr <= 3.0, `${tc.label} mobile effectiveDpr=${m.effectiveDpr} > 3.0`);
    }

    // Bleed fields strictly integer and clamped to prevent horizontal viewport overflow
    for (const f of ['topBleedPx', 'rightBleedPx', 'boardOriginX', 'boardOriginY', 'canvasCssWidth', 'canvasCssHeight']) {
      assert.ok(Number.isInteger(m[f]) && m[f] >= 0, `${tc.label} ${f}=${m[f]} must be non-negative integer`);
    }
    assert.equal(m.boardOriginX, 0);
    assert.equal(m.boardOriginY, m.topBleedPx);
    assert.ok(m.rightBleedPx <= 20 && m.topBleedPx <= 20);
    assert.ok(
      m.boardScreenX + m.boardPx + m.rightBleedPx <= tc.width - (tc.safeRight || 0),
      `${tc.label} right bleed overflows viewport`,
    );
    assert.equal(m.nibTuckRight, m.rightBleedPx < 16);
    assert.equal(m.nibTuckTop, m.topBleedPx < 16);

    // Exact integer colX[0..9] & rowY[0..9], 81 Zone C rects, and flush zero-gap Voronoi coverage
    assert.equal(m.colX.length, 10);
    assert.equal(m.rowY.length, 10);
    assert.equal(m.zoneCRect.length, 81);
    assert.equal(m.voronoiRect.length, 81);
    assert.equal(m.colX[9] + m.lineWidths.outer, m.boardPx);
    assert.equal(m.rowY[9] + m.lineWidths.outer, m.boardPx);
    for (let i = 0; i < 9; i++) {
      assert.ok(Number.isInteger(m.colX[i]) && Number.isInteger(m.rowY[i]));
      assert.ok(m.colX[i] + m.cellCss <= m.colX[i + 1]);
      assert.ok(m.rowY[i] + m.cellCss <= m.rowY[i + 1]);
    }

    // Verify flush Voronoi boundaries (0px dead gaps across every row/col divider)
    let voronoiArea = 0;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const idx = r * 9 + c;
        const vr = m.voronoiRect[idx];
        const cr = m.cellRect[idx];
        const zr = m.zoneCRect[idx];
        voronoiArea += vr.width * vr.height;
        assert.ok(vr.x <= cr.x && vr.x + vr.width >= cr.x + cr.width);
        assert.ok(vr.y <= cr.y && vr.y + vr.height >= cr.y + cr.height);
        assert.ok(zr.x > cr.x && zr.x + zr.width < cr.x + cr.width);
        assert.equal(hitTestBoardPoint(m, cr.x + m.cellCss * 0.5, cr.y + m.cellCss * 0.5), idx);
        if (c < 8) {
          assert.equal(vr.x + vr.width, m.voronoiRect[idx + 1].x, `${tc.label} horizontal Voronoi gap at (${r},${c})`);
        }
        if (r < 8) {
          assert.equal(vr.y + vr.height, m.voronoiRect[idx + 9].y, `${tc.label} vertical Voronoi gap at (${r},${c})`);
        }
      }
    }
    assert.equal(voronoiArea, m.boardPx * m.boardPx, `${tc.label} Voronoi cells must partition 100% of boardPx^2`);
    assert.equal(hitTestBoardPoint(m, -1, 10), -1);
    assert.equal(hitTestBoardPoint(m, m.boardPx, 10), -1);
  }

  // DPR hairline snapping helper
  assert.equal(snapHairline(10, 1), 10.5);
  assert.equal(snapHairline(10, 2), 10.25);
});

test('W6-P-N02 (CD-WF6-31): MOBILE_PORTRAIT true art=1 chrome sync routes <118px spareH to two_state & keeps >=740px tall phones inline', () => {
  assert.equal(MOBILE_INLINE_HINT_MIN_SPARE_H, 118);

  const portraitCases = [
    // 680..739px band: 48px header + 184px art=1 controls + 10px bottom pad + 18px gaps = 260px -> two_state (<118px)
    { label: '360x680', width: 360, height: 680, dpr: 3, boardPx: 356, controlsH: 184, spareH: 64, dock: 'two_state' },
    { label: '390x680', width: 390, height: 680, dpr: 3, boardPx: 383, controlsH: 184, spareH: 37, dock: 'two_state' },
    { label: '390x700', width: 390, height: 700, dpr: 3, boardPx: 383, controlsH: 184, spareH: 57, dock: 'two_state' },
    { label: '390x720', width: 390, height: 720, dpr: 3, boardPx: 383, controlsH: 184, spareH: 77, dock: 'two_state' },
    // <680px compact band: 206px chrome -> two_state (<118px)
    { label: '390x640', width: 390, height: 640, dpr: 3, boardPx: 383, controlsH: 142, spareH: 51, dock: 'two_state' },
    // 740..799px tall phones: 48px header (0px mini-masthead) + 166px art=1 controls + 8px folio pad + 16px gaps = 238px -> inline (>=118px)
    { label: '390x740', width: 390, height: 740, dpr: 3, boardPx: 383, controlsH: 166, spareH: 119, dock: 'inline' },
    { label: '414x780', width: 414, height: 780, dpr: 3, boardPx: 410, controlsH: 166, spareH: 132, dock: 'inline' },
    // >=800px flagship tall phones (W6-S1-04): 48px header + 174px art=1 controls (50px ergonomic digit keys) + 18px exact gaps = 240px -> inline (>=118px, 390x844 spareH=221 >= 220 thumb threshold)
    { label: '390x800', width: 390, height: 800, dpr: 3, boardPx: 383, controlsH: 174, spareH: 177, dock: 'inline' },
    { label: '390x844', width: 390, height: 844, dpr: 3, boardPx: 383, controlsH: 174, spareH: 221, dock: 'inline' },
    { label: '412x915', width: 412, height: 915, dpr: 3, boardPx: 401, controlsH: 174, spareH: 274, dock: 'inline' },
    // Safe-bottom inset reducing available height below 118px cleanly drops to two_state without overflow
    { label: '390x740-sb20', width: 390, height: 740, safeBottom: 20, dpr: 3, boardPx: 383, controlsH: 166, spareH: 105, dock: 'two_state' },
  ];

  for (const tc of portraitCases) {
    const m = computeBoardLayoutMetrics(tc);
    assert.equal(m.breakpoint, BREAKPOINTS.MOBILE_PORTRAIT, `${tc.label} breakpoint`);
    assert.equal(m.headerHeightPx, 48, `${tc.label} headerHeightPx`);
    assert.equal(m.controlsHeightPx, tc.controlsH, `${tc.label} controlsHeightPx`);
    assert.equal(m.boardPx, tc.boardPx, `${tc.label} boardPx`);
    assert.equal(m.spareH, tc.spareH, `${tc.label} exact spareH`);
    assert.equal(m.hintDockMode, tc.dock, `${tc.label} hintDockMode`);
  }

  // W6-S4-05: Desktop Wide single-source sheetMaxWidthPx (1100px at >=1180px, 1080px at 1160..1179px)
  const m1280 = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  assert.equal(m1280.breakpoint, BREAKPOINTS.DESKTOP_WIDE);
  assert.equal(m1280.sheetMaxWidthPx, 1100);
  const m1168 = computeBoardLayoutMetrics({ width: 1168, height: 800, dpr: 2 });
  assert.equal(m1168.breakpoint, BREAKPOINTS.DESKTOP_WIDE);
  assert.equal(m1168.sheetMaxWidthPx, 1080);
});

test('W6-S5-01 (CD-WF6-43): layout-metrics zoomTier=text_only routes MOBILE_PORTRAIT to two_state & reserves 5-row pad with 0px overflow while full/compact stay bit-identical', () => {
  // 1. Default ('full'), 'standard', 'compact', 'compact_icon' stay 100% bit-for-bit identical to Wave-9 geometry
  for (const vp of [{ width: 390, height: 844, dpr: 3 }, { width: 360, height: 680, dpr: 3 }, { width: 390, height: 740, dpr: 3 }]) {
    const base = computeBoardLayoutMetrics(vp);
    assert.equal(base.zoomTier, 'full');
    for (const tier of ['full', 'standard', 'compact', 'compact_icon']) {
      const m = computeBoardLayoutMetrics({ ...vp, zoomTier: tier });
      assert.equal(m.zoomTier, tier);
      assert.equal(m.boardPx, base.boardPx);
      assert.equal(m.cellCss, base.cellCss);
      assert.equal(m.controlsHeightPx, base.controlsHeightPx);
      assert.equal(m.spareH, base.spareH);
      assert.equal(m.hintDockMode, base.hintDockMode);
    }
  }

  // 2. MOBILE_PORTRAIT + zoomTier='text_only': unconditional two_state dock & clean vertical fit <= usableH
  const textOnlyCases = [
    { label: '390x844', width: 390, height: 844, dpr: 3, minCell: 41 },
    { label: '412x915', width: 412, height: 915, dpr: 3, minCell: 42 },
    { label: '390x740', width: 390, height: 740, dpr: 3, minCell: 41 },
    { label: '360x680', width: 360, height: 680, dpr: 3, minCell: 34 },
    { label: '360x640', width: 360, height: 640, dpr: 3, minCell: 34 },
  ];
  for (const tc of textOnlyCases) {
    const m = computeBoardLayoutMetrics({ ...tc, zoomTier: 'text_only' });
    assert.equal(m.breakpoint, BREAKPOINTS.MOBILE_PORTRAIT, `${tc.label}: mobile_portrait`);
    assert.equal(m.zoomTier, 'text_only', `${tc.label}: exposes zoomTier`);
    assert.equal(m.hintDockMode, 'two_state', `${tc.label}: text_only forces two_state dock unconditionally`);
    assert.ok(m.controlsHeightPx >= 248, `${tc.label}: reserves 5-row text_only controls (${m.controlsHeightPx}px)`);
    assert.ok(m.cellCss >= tc.minCell, `${tc.label}: keeps legible cellCss=${m.cellCss} >= ${tc.minCell}`);
    const totalUsed = m.headerHeightPx + m.boardPx + m.controlsHeightPx;
    assert.ok(totalUsed <= m.usableH, `${tc.label}: header(${m.headerHeightPx}) + board(${m.boardPx}) + controls(${m.controlsHeightPx}) = ${totalUsed} <= usableH(${m.usableH})`);
  }
});
