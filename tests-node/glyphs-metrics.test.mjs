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

test('W6-S5-12: --preview keeps repo vendor/ completely empty and records clean offline fallback', async () => {
  // Verify the live worktree vendor/ is completely empty (OQ-WF2-01).
  assert.equal(isVendorEmpty(ROOT), true, 'OQ-WF2-01: repo vendor/ must remain empty prior to Owner pick');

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
