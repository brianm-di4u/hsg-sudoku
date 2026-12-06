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
import {
  BEAT_WOODCUT_KEYS,
  buildBeatFallbackSvg,
  createArtLoader,
  isArtDisabled,
  isSafeVendorCssPath,
  shouldLoadVeranda,
} from '../src/render/art-loader.js';
import { BUDGETS } from '../src/core/config.js';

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

// --- W3-S3-02: Shipped 6-asset art pack parity, PROMPTS.md provenance, Colophon & art-loader.js ---

function createMockDom() {
  const byIdMap = new Map();
  const makeNode = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      dataset: {},
      style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
      attrs: {},
      children: [],
      hidden: false,
      isConnected: true,
      innerHTML: '',
      textContent: '',
      setAttribute(k, v) { this.attrs[k] = String(v); },
      removeAttribute(k) { delete this.attrs[k]; },
      hasAttribute(k) { return k in this.attrs; },
      getAttribute(k) { return this.attrs[k] ?? null; },
      appendChild(child) {
        this.children.push(child);
        if (child.id) byIdMap.set(child.id, child);
        return child;
      },
      insertBefore(child, ref) {
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.unshift(child);
        if (child.id) byIdMap.set(child.id, child);
        return child;
      },
      get firstChild() { return this.children[0] || null; },
      querySelector(sel) {
        const match = (n) => {
          if (sel.startsWith('#')) return n.id === sel.slice(1);
          if (sel.startsWith('.')) return (n.className || '').split(/\s+/).includes(sel.slice(1));
          if (sel === 'link[data-hsg-masthead-font]') return n.tagName === 'LINK' && n.dataset.hsgMastheadFont === 'true';
          return false;
        };
        for (const c of this.children) {
          if (match(c)) return c;
          const nested = c.querySelector?.(sel);
          if (nested) return nested;
        }
        return null;
      },
    };
    return node;
  };
  const head = makeNode('head');
  const body = makeNode('body');
  const shell = makeNode('div');
  shell.id = 'app-shell';
  body.appendChild(shell);
  const slot = makeNode('div');
  slot.id = 'cover-engraving-slot';
  const svg = makeNode('svg');
  svg.className = 'cover-skyline-svg';
  slot.appendChild(svg);
  shell.appendChild(slot);
  const documentElement = makeNode('html');
  return {
    documentElement,
    head,
    body,
    shell,
    slot,
    svg,
    createElement: makeNode,
    getElementById(id) { return byIdMap.get(id) || null; },
    querySelector(sel) { return head.querySelector(sel) || body.querySelector(sel); },
  };
}

test('W3-S3-02 / OD-W5-01: shipped art.json == assets/manifest.json == assets/*.webp parity, <=3584 KB & opaquePaperInteriorPx===0', () => {
  const artSpec = JSON.parse(fs.readFileSync(path.join(ROOT, 'art-src/art.json'), 'utf8'));
  const manifestBuf = fs.readFileSync(path.join(ROOT, 'assets/manifest.json'));
  assert.equal(manifestBuf.includes(0x0d), false, 'assets/manifest.json must use LF line endings');
  const manifest = JSON.parse(manifestBuf.toString('utf8'));

  const expected = {
    'action-key-ebony': { w: 224, h: 140, maxBytes: 25 * 1024, woodcut: false },
    'action-key-gold': { w: 224, h: 140, maxBytes: 25 * 1024, woodcut: false },
    'action-key-ivory': { w: 224, h: 140, maxBytes: 25 * 1024, woodcut: false },
    'action-key-navy': { w: 224, h: 140, maxBytes: 25 * 1024, woodcut: false },
    'broadsheet-clasp': { w: 360, h: 220, maxBytes: 40 * 1024, woodcut: false },
    'clip-civic': { w: 768, h: 432, maxBytes: 220 * 1024, woodcut: false, minMeanSat: 0.16 },
    'clip-geology': { w: 768, h: 432, maxBytes: 220 * 1024, woodcut: false, hueGuard: true, minMeanSat: 0.16 },
    'clip-landmarks': { w: 768, h: 432, maxBytes: 220 * 1024, woodcut: false, minMeanSat: 0.16 },
    'clip-legends': { w: 768, h: 432, maxBytes: 220 * 1024, woodcut: false, minMeanSat: 0.16 },
    'cover-hero': { w: 1440, h: 810, maxBytes: 420 * 1024, woodcut: false },
    'cover-hero-night': { w: 1440, h: 810, maxBytes: 420 * 1024, woodcut: false },
    'masthead-engraving': { w: 1120, h: 306, maxBytes: 180 * 1024, woodcut: true },
    'masthead-engraving-night': { w: 1120, h: 306, maxBytes: 180 * 1024, woodcut: true },
    'paper-newsprint': { w: 512, h: 512, maxBytes: 40 * 1024, woodcut: false },
    'paper-newsprint-night': { w: 512, h: 512, maxBytes: 40 * 1024, woodcut: false },
    'prop-bevel-eraser': { w: 320, h: 200, maxBytes: 40 * 1024, woodcut: false },
    'prop-brass-loupe': { w: 320, h: 320, maxBytes: 60 * 1024, woodcut: false },
    'prop-cedar-pencil': { w: 960, h: 108, maxBytes: 60 * 1024, woodcut: false },
    'seal-wax-brass': { w: 256, h: 256, maxBytes: 40 * 1024, woodcut: false },
    'table-walnut-night': { w: 1440, h: 810, maxBytes: 250 * 1024, woodcut: false },
    'tray-frame-brass': { w: 512, h: 512, maxBytes: 60 * 1024, woodcut: false },
    'typewriter-key-active': { w: 224, h: 224, maxBytes: 30 * 1024, woodcut: false },
    'typewriter-key-ebony': { w: 224, h: 224, maxBytes: 30 * 1024, woodcut: false },
    'typewriter-key-ivory': { w: 224, h: 224, maxBytes: 30 * 1024, woodcut: false },
    'veranda-table': { w: 1440, h: 810, maxBytes: 250 * 1024, woodcut: false },
  };

  const specNames = artSpec.items.map((it) => it.name).sort();
  const manNames = Object.entries(manifest).filter(([, v]) => v && typeof v === 'object' && 'file' in v).map(([k]) => k).sort();
  const diskNames = fs.readdirSync(path.join(ROOT, 'assets')).filter((f) => f.endsWith('.webp')).map((f) => f.replace(/\.webp$/, '')).sort();
  assert.deepEqual(specNames, Object.keys(expected).sort());
  assert.deepEqual(manNames, specNames);
  assert.deepEqual(diskNames, specNames);

  let totalBytes = 0;
  for (const [name, rule] of Object.entries(expected)) {
    const entry = manifest[name];
    const diskBytes = fs.statSync(path.join(ROOT, 'assets', entry.file)).size;
    assert.equal(entry.file, `${name}.webp`);
    assert.equal(entry.w, rule.w);
    assert.equal(entry.h, rule.h);
    assert.equal(entry.bytes, diskBytes, `${name} manifest bytes must equal disk bytes`);
    assert.ok(diskBytes > 400 && diskBytes <= rule.maxBytes, `${name} (${diskBytes} B) must be <= ${rule.maxBytes} B`);
    if (rule.woodcut) {
      assert.equal(entry.opaquePaperInteriorPx, 0, `${name} must report opaquePaperInteriorPx === 0`);
    }
    if (rule.hueGuard) {
      assert.ok(entry.hueAudit && entry.hueAudit.orangeSharePct < 1.0 && entry.hueAudit.turquoiseSharePct < 1.0,
        `${name} must pass HABS drab-gray tufa hueAudit (got ${JSON.stringify(entry.hueAudit)})`);
    }
    if (typeof rule.minMeanSat === 'number') {
      assert.ok(entry.hueAudit && entry.hueAudit.meanSat >= rule.minMeanSat,
        `${name} gouache saturation floor meanSat >= ${rule.minMeanSat} (got ${JSON.stringify(entry.hueAudit)})`);
    }
    totalBytes += diskBytes;
  }
  assert.ok(totalBytes <= BUDGETS.webpTotalHardBytes, `Total WebP bytes (${totalBytes}) must be <= ${BUDGETS.webpTotalHardBytes}`);

  // Built index.html embeds ART_MANIFEST natively (zero fetch)
  const builtHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(builtHtml, /const ART_MANIFEST\s*=\s*\{/);
  assert.match(builtHtml, /"masthead-engraving"/);
  assert.match(builtHtml, /"veranda-table"/);
});

test('W3-S3-02: PROMPTS.md provenance, vendor-neutral Colophon (Decisions 4/51/136) & zero raw PNG/JPG staged', () => {
  const promptsBuf = fs.readFileSync(path.join(ROOT, 'art-src/PROMPTS.md'));
  assert.equal(promptsBuf.includes(0x0d), false, 'art-src/PROMPTS.md must use LF line endings');
  const prompts = promptsBuf.toString('utf8');
  for (const name of ['masthead-engraving', 'cover-hero-night', 'veranda-table', 'clip-geology', 'clip-landmarks', 'clip-civic', 'clip-legends']) {
    assert.ok(prompts.includes(name), `PROMPTS.md must document ${name}`);
  }
  assert.ok(prompts.includes('#FFFFFF'), 'PROMPTS.md must document #FFFFFF studio-white mandate');
  assert.ok(/(?:zero|no)\s+(?:1983\s+)?Mountain\s+Tower/i.test(prompts), 'W6-S1-01 / CD-WF3-05: PROMPTS.md must forbid 1983 Mountain Tower');

  const srcHtml = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
  const colophonMatch = srcHtml.match(/class="drawer-section colophon-box">[\s\S]*?<\/section>/);
  assert.ok(colophonMatch, 'Colophon section must exist');
  const colophon = colophonMatch[0];
  assert.ok(
    /Original woodcut(?:,\s*gouache,)?\s+and desk illustrations were created with AI image tools\./.test(colophon),
    'Colophon must include plain vendor-neutral AI-art credit line',
  );
  assert.equal(/Midjourney|DALL-?E|Gemini|OpenAI|Google|Stable Diffusion|Flux|finished by hand/i.test(colophon), false, 'Colophon must contain zero AI vendor names or finished-by-hand claim');

  const trackedArt = execFileSync('git', ['ls-files', 'art-src'], { cwd: ROOT, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);
  for (const f of trackedArt) {
    assert.equal(/\.(png|jpg|jpeg)$/i.test(f), false, `Raw image ${f} must never be tracked in git`);
  }
});

test('W3-S3-02: art-loader.js enforces ?art=0 SVG fallback, 0 B veranda firewall, lazy Scrapbook, font gate & <=1500ms idle cap', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/manifest.json'), 'utf8'));
  assert.equal(Object.keys(BEAT_WOODCUT_KEYS).length, 4);
  assert.match(buildBeatFallbackSvg(1), /clip-fallback-svg/);
  assert.equal(isArtDisabled({ location: { search: '?art=0' } }), true);
  assert.equal(isArtDisabled({ location: { search: '?art=1' } }), false);
  assert.equal(isSafeVendorCssPath('vendor/masthead-font.css'), true);
  assert.equal(isSafeVendorCssPath('vendor/../evil.css'), false);
  assert.equal(isSafeVendorCssPath('https://cdn.example/f.css'), false);

  // Veranda tabletop firewall helper matrix (CD-WF3-04)
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 1280, forcedColors: false, artDisabled: false, manifest }), true);
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 768, forcedColors: false, artDisabled: false, manifest }), true);
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 767, forcedColors: false, artDisabled: false, manifest }), false);
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 360, forcedColors: false, artDisabled: false, manifest }), false);
  assert.equal(shouldLoadVeranda({ theme: 'night_lamp', viewportWidth: 1440, forcedColors: false, artDisabled: false, manifest }), false);
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 1440, forcedColors: true, artDisabled: false, manifest }), false);
  assert.equal(shouldLoadVeranda({ theme: 'daylight', viewportWidth: 1440, forcedColors: false, artDisabled: true, manifest }), false);

  // 1. ?art=0 mode: 0 WebP requests, SVG fallback visible, immediately idle
  const requestedDisabled = [];
  class TrackingImageDisabled {
    set src(v) { requestedDisabled.push(v); }
  }
  const dom0 = createMockDom();
  const loader0 = createArtLoader({
    document: dom0,
    window: { location: { search: '?art=0' } },
    manifest,
    Image: TrackingImageDisabled,
  });
  assert.equal(dom0.documentElement.dataset.mastheadFont, 'hybrid');
  assert.equal(loader0.isInitialArtSettled(), true);
  await loader0.loadCoverEngraving(dom0.slot);
  await loader0.syncTabletop({ theme: 'daylight', viewportWidth: 1440, forcedColors: false, isBoot: true });
  const reader0 = dom0.createElement('div');
  loader0.mountBeatWoodcut(reader0, 2);
  assert.equal(requestedDisabled.length, 0, '?art=0 must issue 0 image requests');
  assert.equal(dom0.svg.hasAttribute('hidden'), false, '?art=0 must keep inline SVG visible');
  assert.match(reader0.children[0].innerHTML, /clip-fallback-svg/);
  loader0.destroy();

  // 2. Normal mode: mobile/Night Lamp 0 B veranda, Daylight >=768 loads veranda, lazy Scrapbook excluded from isIdle()
  const requested = [];
  class SyncImage {
    set src(v) {
      requested.push(v);
      this._src = v;
      queueMicrotask(() => this.onload?.());
    }
    decode() { return Promise.resolve(); }
  }
  const dom1 = createMockDom();
  const unbundledManifest = { ...manifest };
  delete unbundledManifest.mastheadFontCss;
  const loader1 = createArtLoader({
    document: dom1,
    window: { location: { search: '' } },
    manifest: unbundledManifest,
    Image: SyncImage,
  });

  // Font gate: absent mastheadFontCss -> 0 <link> tags injected; live OD-W1-01 manifest declares vendor/masthead-font.css
  const fontRes0 = loader1.loadMastheadFont({ immediate: true });
  assert.equal(fontRes0.requested, false);
  assert.equal(dom1.head.children.length, 0);
  assert.equal(manifest.mastheadFontCss, 'vendor/masthead-font.css', 'OD-W1-01: live manifest declares vendor/masthead-font.css');
  assert.equal(manifest.mastheadFontStyle, 'hybrid', 'OD-W1-01: live manifest declares hybrid mastheadFontStyle');

  // Mobile (<768px) and Night Lamp desktop -> 0 veranda requests!
  await loader1.syncTabletop({ theme: 'daylight', viewportWidth: 360, forcedColors: false, isBoot: true });
  await loader1.syncTabletop({ theme: 'night_lamp', viewportWidth: 1440, forcedColors: false, isBoot: false });
  assert.equal(requested.includes('assets/veranda-table.webp'), false, 'Mobile and Night Lamp must issue 0 veranda requests');

  // Cover engraving loads & hides inline SVG via real [hidden] attribute (SVGElement has no .hidden property!)
  const coverOk = await loader1.loadCoverEngraving(dom1.slot);
  assert.equal(coverOk, true);
  assert.equal(dom1.svg.hasAttribute('hidden'), true);
  assert.equal(dom1.slot.querySelector('#cover-engraving-img').className, 'woodcut-img cover-engraving-img');

  // Daylight desktop >=768px loads veranda once, Night Lamp hides it immediately
  const verandaOk = await loader1.syncTabletop({ theme: 'daylight', viewportWidth: 1280, forcedColors: false, isBoot: false });
  assert.equal(verandaOk, true);
  assert.equal(dom1.getElementById('veranda-table-layer').hidden, false);
  await loader1.syncTabletop({ theme: 'night_lamp', viewportWidth: 1280, forcedColors: false, isBoot: false });
  assert.equal(dom1.getElementById('veranda-table-layer').hidden, true);
  assert.equal(requested.filter((u) => u.includes('veranda-table')).length, 1, 'Veranda image decoded at most once');

  // Lazy Scrapbook woodcut: 0 requests until opened; then decodes clip-geology
  assert.equal(requested.some((u) => u.includes('clip-')), false, 'No clip-* requested on boot');
  const reader1 = dom1.createElement('div');
  loader1.mountBeatWoodcut(reader1, 1);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(requested.includes('assets/clip-geology.webp'), true);
  assert.equal(reader1.children[0].children[0].className, 'editorial-plate-img clip-woodcut-img');
  loader1.destroy();

  // 3. Manifest-gated vendor/masthead-font.css + fraktur attribute + <=1500ms boot idle cap (lazy clip NEVER holds idle)
  const dom2 = createMockDom();
  class StalledImage {
    set src(v) { this._src = v; }
  }
  const loader2 = createArtLoader({
    document: dom2,
    window: { location: { search: '' } },
    manifest: {
      ...manifest,
      mastheadFontStyle: 'fraktur',
      mastheadFontFamily: 'Grenze Gotisch',
      mastheadFontCss: 'vendor/masthead-font.css',
    },
    Image: StalledImage,
    settleTimeoutMs: 40,
  });
  assert.equal(dom2.documentElement.dataset.mastheadFont, 'fraktur');
  const fontRes1 = loader2.loadMastheadFont({ immediate: true });
  assert.equal(fontRes1.requested, true);
  assert.equal(dom2.head.children.length, 1);
  assert.equal(dom2.head.children[0].href, 'vendor/masthead-font.css');
  dom2.head.children[0].onload();
  assert.match(dom2.documentElement.style.props['--font-masthead'], /Grenze Gotisch/);
  assert.match(dom2.documentElement.style.props['--fd'], /Old Standard TT/);

  // Stalled boot cover holds isIdle false initially, then caps at settleTimeoutMs
  loader2.loadCoverEngraving(dom2.slot);
  assert.equal(loader2.isInitialArtSettled(), false);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(loader2.isInitialArtSettled(), true, 'Stalled boot art must auto-settle within idle cap');

  // Lazy Scrapbook clip stalled must NEVER hold isInitialArtSettled() false
  const reader2 = dom2.createElement('div');
  loader2.mountBeatWoodcut(reader2, 4);
  assert.equal(loader2.isInitialArtSettled(), true, 'Lazy Scrapbook woodcut must never block isIdle()');
  loader2.destroy();

  // 4. W6-S1-02 & W6-S6-03: Night Cover mounts cover-hero-night + data-hero-night="true", and repeated syncTabletop/loadDeskProps never rewrite identical src
  const dom3 = createMockDom();
  const propImg = dom3.createElement('img');
  propImg.id = 'prop-cedar-pencil-img';
  dom3.shell.appendChild(propImg);
  let srcWrites = 0;
  Object.defineProperty(propImg, 'src', {
    get() { return this.attrs.src ? `http://localhost:8080/${this.attrs.src}` : ''; },
    set(v) { srcWrites++; this.attrs.src = v; },
    configurable: true,
  });
  const loader3 = createArtLoader({
    document: dom3,
    window: { location: { search: '' } },
    manifest,
    Image: SyncImage,
  });
  await loader3.syncTabletop({ theme: 'night_lamp', viewportWidth: 1280, forcedColors: false, screen: 'cover', isBoot: true });
  assert.equal(dom3.documentElement.dataset.heroNight, 'true', 'W6-S1-02: Night Cover sets data-hero-night="true"');
  assert.equal(dom3.getElementById('cover-hero-layer').getAttribute('src'), 'assets/cover-hero-night.webp');
  await loader3.syncTabletop({ theme: 'daylight', viewportWidth: 1280, forcedColors: false, screen: 'cover', isBoot: false });
  assert.equal(dom3.documentElement.dataset.heroNight, 'false', 'Daylight Cover sets data-hero-night="false"');
  assert.equal(dom3.getElementById('cover-hero-layer').getAttribute('src'), 'assets/cover-hero.webp');
  await loader3.loadDeskProps(dom3, ['prop-cedar-pencil-img']);
  await loader3.loadDeskProps(dom3, ['prop-cedar-pencil-img']);
  await loader3.loadDeskProps(dom3, ['prop-cedar-pencil-img']);
  assert.equal(srcWrites, 1, 'W6-S6-03: getAttribute("src") check prevents redundant prop img.src writes when resolved URL differs from relative path');
  loader3.destroy();
});

test('W6-S6-01 (CD-WF6-35): clean-clone packArtDirectory --from-assets preserves hueAudit on minMeanSat plates & passes check-pipeline', async () => {
  const { runPipelineChecks } = await import('../tools/check-pipeline.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-sudoku-cleanclone-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'art-src'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json')));
    fs.writeFileSync(path.join(tmpDir, 'src/index.html'), '<!doctype html><html lang="en"><head><meta name="description" content="t"></head><body></body></html>\n');
    fs.writeFileSync(path.join(tmpDir, 'src/main.js'), 'export const ok = 1;\n');
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><html lang="en"><body>ok</body></html>\n');

    // Copy ONLY packed assets/clip-*.webp (simulating git clone where gitignored art-src/painted/ is absent!)
    const fullSpec = JSON.parse(fs.readFileSync(path.join(ROOT, 'art-src/art.json'), 'utf8'));
    const clipItems = fullSpec.items.filter((i) => i.name.startsWith('clip-'));
    assert.equal(clipItems.length, 4);
    fs.writeFileSync(path.join(tmpDir, 'art-src/art.json'), `${JSON.stringify({ version: 4, items: clipItems }, null, 2)}\n`);
    for (const it of clipItems) {
      fs.copyFileSync(path.join(ROOT, 'assets', it.file), path.join(tmpDir, 'assets', it.file));
    }

    const packRes = await packArtDirectory(tmpDir, { fromAssets: true });
    assert.equal(packRes.ok, true, 'clean-clone --from-assets pack must succeed');
    for (const it of clipItems) {
      const entry = packRes.manifest[it.name];
      assert.ok(entry && entry.hueAudit && typeof entry.hueAudit.meanSat === 'number',
        `${it.name} must retain hueAudit under --from-assets (got ${JSON.stringify(entry)})`);
      assert.ok(entry.hueAudit.meanSat >= it.minMeanSat, `${it.name} meanSat ${entry.hueAudit.meanSat} >= ${it.minMeanSat}`);
    }
    const pipeRes = runPipelineChecks(tmpDir);
    assert.equal(pipeRes.ok, true, `clean-clone check-pipeline failed: ${pipeRes.failures.join('; ')}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
