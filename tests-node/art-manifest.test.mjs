import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  KEY_PAPER_LUMA_DEFAULTS,
  NIGHT_WOODCUT_MATRIX,
  applyKeyPaperLumaPixels,
  countOpaquePaperInteriorPx,
  packArtDirectory,
  resolveKeyPaperLumaOpts,
} from '../shared/test-harness/art-pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeRgbaBuffer(w, h, fill = [255, 255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = fill[3];
  }
  return data;
}

function setPx(data, w, x, y, r, g, b, a = 255) {
  const o = (y * w + x) * 4;
  data[o] = r;
  data[o + 1] = g;
  data[o + 2] = b;
  data[o + 3] = a;
}

function getPx(data, w, x, y) {
  const o = (y * w + x) * 4;
  return [data[o], data[o + 1], data[o + 2], data[o + 3]];
}

// Minimal pure-Node PNG encoder for deterministic synthetic Chromium art-pack fixtures (zero deps).
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function encodePngRgba(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowOff = y * (w * 4 + 1);
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < w * 4; x++) {
      raw[rowOff + 1 + x] = rgba[y * w * 4 + x];
    }
  }
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

test('W6-S4-02: applyKeyPaperLumaPixels enforces chroma<=36 && Y>=230 keying, [205..230] ramp, RGB defringe & a<0.15 neighbor clamp', () => {
  assert.equal(KEY_PAPER_LUMA_DEFAULTS.maxChroma, 36);
  assert.equal(KEY_PAPER_LUMA_DEFAULTS.yClear, 230);
  assert.equal(KEY_PAPER_LUMA_DEFAULTS.yRampStart, 205);
  assert.equal(KEY_PAPER_LUMA_DEFAULTS.minAlphaForUnmatte, 0.15);
  assert.equal(NIGHT_WOODCUT_MATRIX.length, 20);
  assert.deepEqual(resolveKeyPaperLumaOpts(false), null);

  // Build 12x12 frame: outer white (#FFFFFF), closed dark Lampblack (#1E1A17) box at [4..8],
  // interior studio-white AND warm cream (#F3E9D2: chroma=33<=36, Y=233.6>=230) paper counters,
  // adjacent ramp edge pixels, and a truly isolated dust pixel at (0,0) (>=4px from opaque ink).
  const W = 12, H = 12;
  const buf = makeRgbaBuffer(W, H, [255, 255, 255, 255]);

  // Draw solid closed frame at x in [4..8], y in [4..8] in #1E1A17 (30, 26, 23)
  for (let y = 4; y <= 8; y++) {
    for (let x = 4; x <= 8; x++) {
      if (x === 4 || x === 8 || y === 4 || y === 8) {
        setPx(buf, W, x, y, 30, 26, 23, 255);
      }
    }
  }
  // Enclosed interior paper counter: pure #FFFFFF at (5,5), #F3E9D2 cream at (6,6) (chroma=33, Y=233.6)
  setPx(buf, W, 5, 5, 255, 255, 255, 255);
  setPx(buf, W, 6, 6, 243, 233, 210, 255);
  // Colored Mineral-Sage ink (#216343 -> 33, 99, 67; chroma=66 > 36) at (7,7)
  setPx(buf, W, 7, 7, 33, 99, 67, 255);
  // Semi-transparent ramp pixel (a >= 0.15) adjacent to Lampblack frame at (3,6): chroma=2, Y=216.1
  setPx(buf, W, 3, 6, 217, 216, 215, 255);
  // Very faint ramp pixel (0 < a < 0.15) adjacent to Lampblack frame at (3,7): Y=228 -> a=0.08 (alpha=20)
  setPx(buf, W, 3, 7, 228, 228, 228, 255);
  // Isolated faint dust pixel at (0,0) with no opaque neighbors within 5x5: Y=228 -> must clear to alpha=0
  setPx(buf, W, 0, 0, 228, 228, 228, 255);

  // Before keying, countOpaquePaperInteriorPx detects the interior & exterior paper pixels
  assert.ok(countOpaquePaperInteriorPx(buf, W, H) > 20, 'Pre-keying paper pixels must be detected');

  const stats = applyKeyPaperLumaPixels(buf, W, H, true);
  assert.ok(stats.keyedTransparentPx > 0);
  assert.ok(stats.unmattedPx >= 1, 'Expected at least 1 un-matted ramp pixel');
  assert.ok(stats.neighborClampedPx >= 1, 'Expected at least 1 a<0.15 opaque-neighbor clamped pixel');
  assert.equal(stats.clearedDustPx, 1, 'Isolated dust pixel must clear cleanly');

  // 1. Exterior & enclosed interior #FFFFFF and #F3E9D2 cream counters are 100% transparent (alpha === 0)
  assert.equal(getPx(buf, W, 0, 6)[3], 0, 'Exterior #FFFFFF must be alpha=0');
  assert.equal(getPx(buf, W, 5, 5)[3], 0, 'Interior enclosed #FFFFFF counter must be alpha=0');
  assert.equal(getPx(buf, W, 6, 6)[3], 0, 'Interior enclosed #F3E9D2 cream counter (chroma=33, Y=233.6) must be alpha=0');

  // 2. Opaque Lampblack & Mineral-Sage ink remain alpha=255 with exact RGB
  assert.deepEqual(getPx(buf, W, 4, 6), [30, 26, 23, 255]);
  assert.deepEqual(getPx(buf, W, 7, 7), [33, 99, 67, 255]);

  // 3. Ramp pixel at (3,6) has smooth alpha in (0, 255) AND un-matted dark ink RGB (far below white 217!)
  const rampPx = getPx(buf, W, 3, 6);
  assert.ok(rampPx[3] > 100 && rampPx[3] < 200, `Expected mid-ramp alpha, got ${rampPx[3]}`);
  const expectedA = rampPx[3] / 255;
  const expectedR = Math.max(0, Math.min(255, Math.round((217 - (1 - expectedA) * 255) / expectedA)));
  assert.equal(rampPx[0], expectedR, 'Pre-halving RGB ink defringe must match exact un-matting formula');
  assert.ok(rampPx[0] < 195, `Defringed R=${rampPx[0]} must be significantly darker than matted 217`);

  // 4. Faint ramp pixel at (3,7) (a < 0.15) is clamped to opaque-neighbor Lampblack RGB (30, 26, 23)
  const faintPx = getPx(buf, W, 3, 7);
  assert.ok(faintPx[3] > 0 && faintPx[3] < 38, `Expected a<0.15 alpha byte, got ${faintPx[3]}`);
  assert.deepEqual(faintPx.slice(0, 3), [30, 26, 23], 'a<0.15 pixel must adopt opaque-neighbor average ink RGB');

  // 5. Isolated dust pixel at (0,0) cleared to alpha=0
  assert.equal(getPx(buf, W, 0, 0)[3], 0);

  // 6. Post-keying audit MUST report 0 opaque paper pixels
  assert.equal(countOpaquePaperInteriorPx(buf, W, H), 0, 'Post-keyPaperLuma buffer must report 0 opaque paper pixels');
});

test('W6-S4-02: Chromium art-pack.mjs keyPaperLuma eliminates enclosed paper & Night halos and writes opaquePaperInteriorPx=0', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-art-pack-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'art-src', 'raw'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    // Pre-seed non-asset font metadata in manifest.json to verify art-pack preserves it!
    fs.writeFileSync(
      path.join(tmpDir, 'assets', 'manifest.json'),
      JSON.stringify({ mastheadFontStyle: 'hybrid', mastheadFontFamily: 'Grenze Gotisch' }, null, 1) + '\n',
    );

    // Synthesize a 128x64 test engraving with an enclosed arch window (#FFFFFF + #F3E9D2) and anti-aliased edges
    const W = 128, H = 64;
    const rgba = makeRgbaBuffer(W, H, [255, 255, 255, 255]);
    for (let y = 10; y < 54; y++) {
      for (let x = 20; x < 108; x++) {
        const isBorder = x < 28 || x >= 100 || y < 18 || y >= 46;
        const isOuterHalo = x === 19 || x === 108 || y === 9 || y === 54;
        if (isBorder) {
          setPx(rgba, W, x, y, 30, 26, 23, 255);
        } else if (isOuterHalo) {
          setPx(rgba, W, x, y, 220, 218, 215, 255);
        } else if (x >= 40 && x < 88 && y >= 24 && y < 40) {
          // Interior enclosed cream-tinted window counter (#F3E9D2)
          setPx(rgba, W, x, y, 243, 233, 210, 255);
        }
      }
    }
    // Add anti-aliased edge pixels around the outer border
    for (let x = 20; x < 108; x++) {
      setPx(rgba, W, x, 9, 222, 220, 218, 255);
      setPx(rgba, W, x, 54, 228, 227, 226, 255);
    }

    fs.writeFileSync(path.join(tmpDir, 'art-src', 'raw', 'sample-woodcut.png'), encodePngRgba(W, H, rgba));
    fs.writeFileSync(path.join(tmpDir, 'art-src', 'raw', 'sample-legacy.png'), encodePngRgba(W, H, rgba));

    // Pack sample-woodcut with keyPaperLuma:true AND sample-legacy with border-only keyWhite:20 (guard contrast!)
    fs.writeFileSync(
      path.join(tmpDir, 'art-src', 'art.json'),
      JSON.stringify({
        quality: 0.82,
        items: [
          { name: 'sample-woodcut', src: 'raw/sample-woodcut.png', w: 64, h: 32, fit: 'contain', keyPaperLuma: true },
          { name: 'sample-legacy', src: 'raw/sample-legacy.png', w: 64, h: 32, fit: 'contain', keyWhite: 20 },
        ],
      }, null, 2) + '\n',
    );

    const res = await packArtDirectory(tmpDir);
    assert.equal(res.ok, true);
    assert.equal(res.manifest['sample-woodcut'].opaquePaperInteriorPx, 0, 'keyPaperLuma packed WebP must audit opaquePaperInteriorPx === 0');
    assert.equal(res.manifest.mastheadFontStyle, 'hybrid', 'art-pack must preserve non-asset mastheadFontStyle metadata');
    assert.equal(res.manifest.mastheadFontFamily, 'Grenze Gotisch', 'art-pack must preserve non-asset mastheadFontFamily metadata');
    assert.equal(fs.existsSync(path.join(tmpDir, 'assets', 'sample-woodcut.webp')), true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'art-src', 'sheet.png')), true);

    // Verify LF endings on written manifest.json
    const manRaw = fs.readFileSync(path.join(tmpDir, 'assets', 'manifest.json'));
    assert.equal(manRaw.includes(0x0d), false, 'assets/manifest.json must use LF line endings');

    // Verify --from-assets fallback keeps packed bytes AND still audits opaquePaperInteriorPx === 0
    fs.rmSync(path.join(tmpDir, 'art-src', 'raw', 'sample-woodcut.png'));
    const bytesBefore = fs.statSync(path.join(tmpDir, 'assets', 'sample-woodcut.webp')).size;
    const resFallback = await packArtDirectory(tmpDir, { only: ['sample-woodcut'], fromAssets: true });
    assert.equal(resFallback.ok, true);
    assert.equal(resFallback.manifest['sample-woodcut'].bytes, bytesBefore);
    assert.equal(resFallback.manifest['sample-woodcut'].opaquePaperInteriorPx, 0);

    // Negative guard proof: re-auditing border-only keyWhite WebP via keyPaperLuma --from-assets catches trapped interior paper (> 0)!
    fs.writeFileSync(
      path.join(tmpDir, 'art-src', 'art.json'),
      JSON.stringify({
        quality: 0.82,
        items: [
          { name: 'sample-legacy', src: 'raw/missing-forces-from-assets.png', w: 64, h: 32, fit: 'contain', keyPaperLuma: true },
        ],
      }, null, 2) + '\n',
    );
    const resLegacyAudit = await packArtDirectory(tmpDir, { only: ['sample-legacy'], fromAssets: true });
    assert.ok(
      resLegacyAudit.manifest['sample-legacy'].opaquePaperInteriorPx > 50,
      `Audit must catch trapped interior white/cream paper from border-only keyWhite (got ${resLegacyAudit.manifest['sample-legacy'].opaquePaperInteriorPx})`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W6-S4-02: CLI invocation validates usage error cleanly', () => {
  let threw = false;
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'shared/test-harness/art-pack.mjs')], { stdio: 'pipe' });
  } catch (err) {
    threw = true;
    assert.equal(err.status, 2);
  }
  assert.equal(threw, true);
});
