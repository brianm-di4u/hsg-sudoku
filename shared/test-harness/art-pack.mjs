#!/usr/bin/env node
// Packs generated art into compact WebP game assets, using the harness's own Chromium (no image libs).
//
//   node shared/test-harness/art-pack.mjs <gameDir> [--only name1,name2] [--from-assets]
//
// Reads <gameDir>/art-src/art.json:
//   { "quality": 0.82, "items": [ { "name": "masthead-engraving", "src": "raw/masthead-engraving.png",
//       "w": 960, "h": 180, "fit": "contain"|"cover", "crop": [x, y, w, h] (0..1, optional),
//       "keyWhite": 0..60 (optional), "keyPaperLuma": true|{...} (optional),
//       "trim": true (optional), "quality": 0.84 (optional) } ] }
// Writes <gameDir>/assets/<name>.webp, <gameDir>/assets/manifest.json and a review contact
// sheet at <gameDir>/art-src/sheet.png (open it with the Read tool).
// --from-assets falls back to existing <gameDir>/assets/<name>.webp whenever raw art-src/<src>
// masters are absent (preserving exact bytes if dimensions match and no crop is requested).
// keyWhite turns near-white background connected to the image edge into transparency.
// keyPaperLuma (WF-6 Section 3.2 / CD-WF6-05) globally keys studio-white interior & exterior paper
// counters (chroma <= 36 && Y >= 230, smooth ramp Y in [205..230]), performs pre-halving RGB ink
// defringing rgb_ink = clamp((rgb - (1 - a) * 255) / a, 0, 255) with opaque-neighbor clamping
// when a < 0.15 BEFORE 2:1 halving, and audits the packed WebP writing opaquePaperInteriorPx.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

export const KEY_PAPER_LUMA_DEFAULTS = Object.freeze({
  maxChroma: 36,
  yClear: 230,
  yRampStart: 205,
  minAlphaForUnmatte: 0.15,
  auditAlphaMin: 12,
  auditYMin: 225,
  auditMaxChroma: 40,
});

// WF-3 Section 2C hue-preserving Night Lamp woodcut <feColorMatrix> (sRGB).
export const NIGHT_WOODCUT_MATRIX = Object.freeze([
  0.3917, -1.0370, -0.1047, 0, 0.94,
  -0.3083, -0.3370, -0.1047, 0, 0.91,
  -0.3083, -1.0370, 0.5953, 0, 0.85,
  0, 0, 0, 1, 0,
]);

export function resolveKeyPaperLumaOpts(opt) {
  if (!opt) return null;
  if (typeof opt === 'number' && Number.isFinite(opt)) {
    const yClear = Math.max(180, Math.min(254, opt));
    return {
      maxChroma: KEY_PAPER_LUMA_DEFAULTS.maxChroma,
      yClear,
      yRampStart: Math.min(KEY_PAPER_LUMA_DEFAULTS.yRampStart, yClear - 20),
      minAlphaForUnmatte: KEY_PAPER_LUMA_DEFAULTS.minAlphaForUnmatte,
    };
  }
  if (typeof opt === 'object') {
    return {
      maxChroma: Number.isFinite(opt.maxChroma) ? opt.maxChroma : KEY_PAPER_LUMA_DEFAULTS.maxChroma,
      yClear: Number.isFinite(opt.yClear) ? opt.yClear : KEY_PAPER_LUMA_DEFAULTS.yClear,
      yRampStart: Number.isFinite(opt.yRampStart) ? opt.yRampStart : KEY_PAPER_LUMA_DEFAULTS.yRampStart,
      minAlphaForUnmatte: Number.isFinite(opt.minAlphaForUnmatte)
        ? opt.minAlphaForUnmatte
        : KEY_PAPER_LUMA_DEFAULTS.minAlphaForUnmatte,
    };
  }
  return {
    maxChroma: KEY_PAPER_LUMA_DEFAULTS.maxChroma,
    yClear: KEY_PAPER_LUMA_DEFAULTS.yClear,
    yRampStart: KEY_PAPER_LUMA_DEFAULTS.yRampStart,
    minAlphaForUnmatte: KEY_PAPER_LUMA_DEFAULTS.minAlphaForUnmatte,
  };
}

// Pure pixel-buffer implementation of WF-6 Section 3.2 keyPaperLuma + pre-halving RGB ink defringing.
// Mutates RGBA Uint8ClampedArray `data` in-place (width W x height H) and returns diagnostic counts.
export function applyKeyPaperLumaPixels(data, W, H, rawOpts = true) {
  const opts = resolveKeyPaperLumaOpts(rawOpts) || KEY_PAPER_LUMA_DEFAULTS;
  const maxChroma = opts.maxChroma;
  const yClear = opts.yClear;
  const yRampStart = opts.yRampStart;
  const rampSpan = Math.max(1, yClear - yRampStart);
  const minAlpha = opts.minAlphaForUnmatte;
  const totalPx = W * H;

  const origR = new Uint8Array(totalPx);
  const origG = new Uint8Array(totalPx);
  const origB = new Uint8Array(totalPx);
  const rampIndices = [];
  let keyedTransparentPx = 0;
  let opaqueInkPx = 0;

  // Pass 1: Global Rec.709 luminance + chroma keying across both exterior and interior paper counters.
  for (let i = 0; i < totalPx; i++) {
    const o = i * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const aOrig = data[o + 3];
    origR[i] = r;
    origG[i] = g;
    origB[i] = b;

    if (aOrig === 0) {
      keyedTransparentPx++;
      continue;
    }

    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const chroma = maxC - minC;
    const yLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    if (chroma <= maxChroma && yLuma >= yClear) {
      data[o + 3] = 0;
      keyedTransparentPx++;
    } else if (chroma <= maxChroma && yLuma > yRampStart) {
      const aNorm = Math.max(0, Math.min(1, (yClear - yLuma) / rampSpan));
      const aByte = Math.round((aNorm * aOrig));
      data[o + 3] = aByte;
      if (aByte === 0) {
        keyedTransparentPx++;
      } else if (aByte < 255) {
        rampIndices.push(i);
      } else {
        opaqueInkPx++;
      }
    } else if (aOrig === 255) {
      opaqueInkPx++;
    } else {
      rampIndices.push(i);
    }
  }

  // Pass 2: Pre-halving RGB ink defringing against pure white matte (#FFFFFF).
  // For a >= 0.15: rgb_ink = clamp((rgb - (1 - a) * 255) / a, 0, 255).
  // For a < 0.15: clamp to opaque-neighbor average ink color (prevents small-a noise explosion & #473F30 Night halos).
  let unmattedPx = 0;
  let neighborClampedPx = 0;
  let clearedDustPx = 0;

  for (let k = 0; k < rampIndices.length; k++) {
    const i = rampIndices[k];
    const o = i * 4;
    const aByte = data[o + 3];
    if (aByte === 0 || aByte === 255) continue;
    const a = aByte / 255;

    if (a >= minAlpha) {
      const inv = 1 - a;
      const nr = Math.round((origR[i] - inv * 255) / a);
      const ng = Math.round((origG[i] - inv * 255) / a);
      const nb = Math.round((origB[i] - inv * 255) / a);
      data[o] = nr < 0 ? 0 : (nr > 255 ? 255 : nr);
      data[o + 1] = ng < 0 ? 0 : (ng > 255 ? 255 : ng);
      data[o + 2] = nb < 0 ? 0 : (nb > 255 ? 255 : nb);
      unmattedPx++;
      continue;
    }

    const x = i % W;
    const y = (i / W) | 0;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let cnt = 0;

    for (let rad = 1; rad <= 2 && cnt === 0; rad++) {
      const y0 = Math.max(0, y - rad);
      const y1 = Math.min(H - 1, y + rad);
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(W - 1, x + rad);
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if (nx === x && ny === y) continue;
          const j = ny * W + nx;
          if (data[j * 4 + 3] === 255) {
            sr += origR[j];
            sg += origG[j];
            sb += origB[j];
            cnt++;
          }
        }
      }
    }

    if (cnt > 0) {
      data[o] = Math.round(sr / cnt);
      data[o + 1] = Math.round(sg / cnt);
      data[o + 2] = Math.round(sb / cnt);
      neighborClampedPx++;
    } else {
      // Isolated near-transparent paper speckle with zero opaque ink neighbors within 5x5.
      data[o + 3] = 0;
      clearedDustPx++;
      keyedTransparentPx++;
    }
  }

  return {
    totalPx,
    keyedTransparentPx,
    opaqueInkPx,
    unmattedPx,
    neighborClampedPx,
    clearedDustPx,
  };
}

// Chromium post-pack pixel audit (WF-6 Section 3.2 / CD-WF6-05):
// Counts pixels in the final decoded WebP matching alpha > 12 && Y >= 225 && chroma <= 40.
export function countOpaquePaperInteriorPx(data, W, H, opts = {}) {
  const alphaMin = Number.isFinite(opts.auditAlphaMin) ? opts.auditAlphaMin : KEY_PAPER_LUMA_DEFAULTS.auditAlphaMin;
  const yMin = Number.isFinite(opts.auditYMin) ? opts.auditYMin : KEY_PAPER_LUMA_DEFAULTS.auditYMin;
  const maxChroma = Number.isFinite(opts.auditMaxChroma) ? opts.auditMaxChroma : KEY_PAPER_LUMA_DEFAULTS.auditMaxChroma;
  let count = 0;
  const totalPx = W * H;
  for (let i = 0; i < totalPx; i++) {
    const o = i * 4;
    const a = data[o + 3];
    if (a <= alphaMin) continue;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const chroma = maxC - minC;
    if (chroma > maxChroma) continue;
    const yLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (yLuma >= yMin) count++;
  }
  return count;
}

export async function packArtDirectory(gameDir, { only = null, fromAssets = false, preferAssets = false } = {}) {
  const { chromium } = await import('playwright');
  const srcDir = path.join(gameDir, 'art-src');
  const outDir = path.join(gameDir, 'assets');
  const spec = JSON.parse(fs.readFileSync(path.join(srcDir, 'art.json'), 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  const manPath = path.join(outDir, 'manifest.json');
  const manifest = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, 'utf8')) : {};

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><body>
    <svg width="0" height="0" style="position:absolute">
      <defs>
        <filter id="hsg-night-woodcut" color-interpolation-filters="sRGB">
          <feColorMatrix type="matrix" values="${NIGHT_WOODCUT_MATRIX.join(' ')}"/>
        </filter>
      </defs>
    </svg>
  </body>`);

  const auditWebpDataUrl = async (webpDataUrl, auditOpts) => page.evaluate(async ({ dataUrl, ao }) => {
    const im = new Image();
    im.src = dataUrl;
    await im.decode();
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth;
    cv.height = im.naturalHeight;
    const ctx = cv.getContext('2d');
    ctx.drawImage(im, 0, 0);
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let count = 0;
    let maxY = 0;
    const total = cv.width * cv.height;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const a = d[o + 3];
      if (a <= ao.auditAlphaMin) continue;
      const r = d[o], g = d[o + 1], b = d[o + 2];
      const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const chroma = maxC - minC;
      if (chroma > ao.auditMaxChroma) continue;
      const yLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (yLuma > maxY) maxY = yLuma;
      if (yLuma >= ao.auditYMin) count++;
    }
    return { w: cv.width, h: cv.height, opaquePaperInteriorPx: count, maxKeyedLuma: Math.round(maxY) };
  }, { dataUrl: webpDataUrl, ao: auditOpts });

  const auditHueDataUrl = async (webpDataUrl) => page.evaluate(async (dataUrl) => {
    const im = new Image();
    im.src = dataUrl;
    await im.decode();
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth;
    cv.height = im.naturalHeight;
    const ctx = cv.getContext('2d');
    ctx.drawImage(im, 0, 0);
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const total = cv.width * cv.height;
    let orangePx = 0;
    let turquoisePx = 0;
    let satSum = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const r = d[o] / 255, g = d[o + 1] / 255, b = d[o + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), df = mx - mn;
      const s = mx > 0 ? df / mx : 0;
      satSum += s;
      if (df < 0.08 || s < 0.34 || mx < 0.28) continue;
      let h = 0;
      if (mx === r) h = 60 * (((g - b) / df) % 6);
      else if (mx === g) h = 60 * ((b - r) / df + 2);
      else h = 60 * ((r - g) / df + 4);
      if (h < 0) h += 360;
      // Yellowstone travertine golden-orange band (14..48 deg with strong saturation & warmth)
      if (h >= 14 && h <= 48 && s >= 0.42 && mx >= 0.45) orangePx++;
      // Bright turquoise / cyan pool band (165..215 deg with vivid saturation)
      if (h >= 165 && h <= 215 && s >= 0.38 && mx >= 0.38) turquoisePx++;
    }
    return {
      orangeSharePct: Number(((orangePx / total) * 100).toFixed(3)),
      turquoiseSharePct: Number(((turquoisePx / total) * 100).toFixed(3)),
      meanSat: Number((satSum / total).toFixed(3)),
    };
  }, webpDataUrl);

  const auditKeycapContrastDataUrl = async (webpDataUrl, cfg) => page.evaluate(async ({ dataUrl, cfg }) => {
    const im = new Image();
    im.src = dataUrl;
    await im.decode();
    const W = im.naturalWidth, H = im.naturalHeight;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.drawImage(im, 0, 0);
    const d = ctx.getImageData(0, 0, W, H).data;
    const toLin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const hexToLin = (hex) => {
      const n = parseInt(hex.replace('#', ''), 16);
      return [toLin((n >> 16) & 255), toLin((n >> 8) & 255), toLin(n & 255)];
    };
    const MATS = {
      normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
      protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
      deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
      tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
    };
    const cvdLuma = (lin, m) => {
      const r = Math.min(1, Math.max(0, m[0][0] * lin[0] + m[0][1] * lin[1] + m[0][2] * lin[2]));
      const g = Math.min(1, Math.max(0, m[1][0] * lin[0] + m[1][1] * lin[1] + m[1][2] * lin[2]));
      const b = Math.min(1, Math.max(0, m[2][0] * lin[0] + m[2][1] * lin[1] + m[2][2] * lin[2]));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const pixels = [];
    if (cfg.shape === 'circle') {
      const cx = W / 2, cy = H / 2, rMax = Math.min(W, H) * (cfg.radiusFrac || 0.25), r2 = rMax * rMax;
      for (let y = 0; y < H; y++) {
        const dy = y + 0.5 - cy;
        for (let x = 0; x < W; x++) {
          const dx = x + 0.5 - cx;
          if (dx * dx + dy * dy > r2) continue;
          const o = (y * W + x) * 4;
          if (d[o + 3] <= 200) continue;
          pixels.push([toLin(d[o]), toLin(d[o + 1]), toLin(d[o + 2])]);
        }
      }
    } else {
      const [sTop, sRight, sBot, sLeft] = cfg.slice || [30, 34, 30, 34];
      for (let y = sTop; y < H - sBot; y++) {
        for (let x = sLeft; x < W - sRight; x++) {
          const o = (y * W + x) * 4;
          if (d[o + 3] <= 200) continue;
          pixels.push([toLin(d[o]), toLin(d[o + 1]), toLin(d[o + 2])]);
        }
      }
    }
    const modeNames = Object.keys(MATS);
    const bgLumasByMode = {};
    for (const mode of modeNames) {
      const m = MATS[mode];
      const arr = new Float64Array(pixels.length);
      for (let i = 0; i < pixels.length; i++) arr[i] = cvdLuma(pixels[i], m);
      bgLumasByMode[mode] = arr;
    }
    let overallMinP5 = Infinity;
    let worstCase = '';
    const pairs = {};
    for (const fg of cfg.foregrounds || []) {
      const fgLin = hexToLin(fg.hex);
      let fgMinP5 = Infinity;
      let fgMinMean = Infinity;
      let fgMinPx = Infinity;
      for (const mode of modeNames) {
        const fgL = cvdLuma(fgLin, MATS[mode]);
        const bgArr = bgLumasByMode[mode];
        const ratios = new Float64Array(bgArr.length);
        let sum = 0;
        for (let i = 0; i < bgArr.length; i++) {
          const l1 = bgArr[i] > fgL ? bgArr[i] : fgL;
          const l2 = bgArr[i] > fgL ? fgL : bgArr[i];
          const cr = (l1 + 0.05) / (l2 + 0.05);
          ratios[i] = cr;
          sum += cr;
        }
        ratios.sort();
        const p5 = ratios.length ? ratios[Math.floor(ratios.length * 0.05)] : 0;
        const mn = ratios.length ? ratios[0] : 0;
        const mean = ratios.length ? sum / ratios.length : 0;
        if (p5 < fgMinP5) fgMinP5 = p5;
        if (mean < fgMinMean) fgMinMean = mean;
        if (mn < fgMinPx) fgMinPx = mn;
        if (p5 < overallMinP5) {
          overallMinP5 = p5;
          worstCase = `${fg.name}(${fg.hex}):${mode}`;
        }
      }
      pairs[fg.name] = {
        hex: fg.hex,
        p5: Number(fgMinP5.toFixed(2)),
        mean: Number(fgMinMean.toFixed(2)),
        min: Number(fgMinPx.toFixed(2)),
      };
    }
    return {
      shape: cfg.shape || 'slice',
      sampleCount: pixels.length,
      minP5: Number((overallMinP5 === Infinity ? 0 : overallMinP5).toFixed(2)),
      worstCase,
      pairs,
    };
  }, { dataUrl: webpDataUrl, cfg });

  const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
  const auditOpts = {
    auditAlphaMin: KEY_PAPER_LUMA_DEFAULTS.auditAlphaMin,
    auditYMin: KEY_PAPER_LUMA_DEFAULTS.auditYMin,
    auditMaxChroma: KEY_PAPER_LUMA_DEFAULTS.auditMaxChroma,
  };
  let failed = 0;

  try {
    for (const it of spec.items) {
      if (only && !only.includes(it.name)) continue;
      let file = path.join(srcDir, it.src);
      let fallback = false;
      const packed = path.join(outDir, it.name + '.webp');
      if ((preferAssets && fs.existsSync(packed)) || !fs.existsSync(file)) {
        if ((preferAssets || fromAssets) && fs.existsSync(packed)) { file = packed; fallback = true; }
        else { console.log(`  missing  ${it.name} (${it.src})`); failed++; continue; }
      }
      const url = `data:${MIME[path.extname(file).toLowerCase()] || 'image/png'};base64,` + fs.readFileSync(file).toString('base64');
      const lumaOpts = resolveKeyPaperLumaOpts(it.keyPaperLuma);

      if (fallback && !it.crop) {
        const dim = await page.evaluate(async (u) => { const im = new Image(); im.src = u; await im.decode(); return { w: im.naturalWidth, h: im.naturalHeight }; }, url);
        if (dim.w === it.w && dim.h === it.h) {
          const rawBuf = fs.readFileSync(file);
          const bytes = rawBuf.length;
          const sha256 = crypto.createHash('sha256').update(rawBuf).digest('hex').slice(0, 16);
          const entry = { file: it.name + '.webp', w: it.w, h: it.h, bytes, sha256 };
          if (lumaOpts || it.auditWoodcut) {
            const audit = await auditWebpDataUrl(url, auditOpts);
            entry.opaquePaperInteriorPx = audit.opaquePaperInteriorPx;
          }
          if (it.hueGuard || typeof it.minMeanSat === 'number') {
            entry.hueAudit = await auditHueDataUrl(url);
          }
          if (it.contrastAudit) {
            entry.keycapContrastAudit = await auditKeycapContrastDataUrl(url, it.contrastAudit);
          }
          manifest[it.name] = entry;
          const note = (lumaOpts || it.auditWoodcut)
            ? `  opaquePaperInteriorPx=${entry.opaquePaperInteriorPx}`
            : (entry.keycapContrastAudit ? `  keycapP5=${entry.keycapContrastAudit.minP5}:1 (${entry.keycapContrastAudit.worstCase})` : '');
          console.log(`  kept     ${it.name.padEnd(22)} ${it.w}x${it.h}  ${(bytes / 1024).toFixed(1)} KB (from assets)${note}`);
          continue;
        }
      }

      const b64 = await page.evaluate(async ({ url, it, q, lumaOpts }) => {
        const img = new Image(); img.src = url; await img.decode();
        const [cx, cy, cw, chh] = it.crop || [0, 0, 1, 1];
        const sx = cx * img.naturalWidth, sy = cy * img.naturalHeight, sw = cw * img.naturalWidth, sh = chh * img.naturalHeight;
        let src = document.createElement('canvas'); src.width = Math.round(sw); src.height = Math.round(sh);
        src.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, src.width, src.height);

        if (lumaOpts) {
          // WF-6 Section 3.2 global keyPaperLuma + pre-halving RGB ink defringing (BEFORE 2:1 halving loop).
          const g = src.getContext('2d'), W = src.width, H = src.height;
          const imgData = g.getImageData(0, 0, W, H), p = imgData.data;
          const totalPx = W * H;
          const origR = new Uint8Array(totalPx), origG = new Uint8Array(totalPx), origB = new Uint8Array(totalPx);
          const rampIndices = [];
          const maxChroma = lumaOpts.maxChroma, yClear = lumaOpts.yClear, yRampStart = lumaOpts.yRampStart;
          const rampSpan = Math.max(1, yClear - yRampStart), minAlpha = lumaOpts.minAlphaForUnmatte;

          for (let i = 0; i < totalPx; i++) {
            const o = i * 4;
            const r = p[o], gr = p[o + 1], b = p[o + 2], aOrig = p[o + 3];
            origR[i] = r; origG[i] = gr; origB[i] = b;
            if (aOrig === 0) continue;
            const maxC = r > gr ? (r > b ? r : b) : (gr > b ? gr : b);
            const minC = r < gr ? (r < b ? r : b) : (gr < b ? gr : b);
            const chroma = maxC - minC;
            const yLuma = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
            if (chroma <= maxChroma && yLuma >= yClear) {
              p[o + 3] = 0;
            } else if (chroma <= maxChroma && yLuma > yRampStart) {
              const aNorm = Math.max(0, Math.min(1, (yClear - yLuma) / rampSpan));
              const aByte = Math.round(aNorm * aOrig);
              p[o + 3] = aByte;
              if (aByte > 0 && aByte < 255) rampIndices.push(i);
            } else if (aOrig < 255) {
              rampIndices.push(i);
            }
          }

          for (let k = 0; k < rampIndices.length; k++) {
            const i = rampIndices[k], o = i * 4, aByte = p[o + 3];
            if (aByte === 0 || aByte === 255) continue;
            const a = aByte / 255;
            if (a >= minAlpha) {
              const inv = 1 - a;
              const nr = Math.round((origR[i] - inv * 255) / a);
              const ng = Math.round((origG[i] - inv * 255) / a);
              const nb = Math.round((origB[i] - inv * 255) / a);
              p[o] = nr < 0 ? 0 : (nr > 255 ? 255 : nr);
              p[o + 1] = ng < 0 ? 0 : (ng > 255 ? 255 : ng);
              p[o + 2] = nb < 0 ? 0 : (nb > 255 ? 255 : nb);
            } else {
              const x = i % W, y = (i / W) | 0;
              let sr = 0, sg = 0, sb = 0, cnt = 0;
              for (let rad = 1; rad <= 2 && cnt === 0; rad++) {
                const y0 = Math.max(0, y - rad), y1 = Math.min(H - 1, y + rad);
                const x0 = Math.max(0, x - rad), x1 = Math.min(W - 1, x + rad);
                for (let ny = y0; ny <= y1; ny++) {
                  for (let nx = x0; nx <= x1; nx++) {
                    if (nx === x && ny === y) continue;
                    const j = ny * W + nx;
                    if (p[j * 4 + 3] === 255) { sr += origR[j]; sg += origG[j]; sb += origB[j]; cnt++; }
                  }
                }
              }
              if (cnt > 0) { p[o] = Math.round(sr / cnt); p[o + 1] = Math.round(sg / cnt); p[o + 2] = Math.round(sb / cnt); }
              else { p[o + 3] = 0; }
            }
          }
          g.putImageData(imgData, 0, 0);
        } else if (it.keyWhite) {
          // Flood-fill from the border through near-white pixels, then feather and 1 px defringe the alpha edge.
          const g = src.getContext('2d'), W = src.width, H = src.height, d = g.getImageData(0, 0, W, H), p = d.data;
          const lim = 255 - it.keyWhite, seen = new Uint8Array(W * H), stack = [];
          const white = (i) => p[i * 4] >= lim && p[i * 4 + 1] >= lim && p[i * 4 + 2] >= lim;
          for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
          for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
          while (stack.length) {
            const i = stack.pop(); if (seen[i] || !white(i)) continue; seen[i] = 1;
            const x = i % W, y = (i / W) | 0;
            if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1);
            if (y > 0) stack.push(i - W); if (y < H - 1) stack.push(i + W);
          }
          const edgePx = [];
          for (let i = 0; i < W * H; i++) {
            if (seen[i]) { p[i * 4 + 3] = 0; continue; }
            const x = i % W, y = (i / W) | 0;
            const edge = (x > 0 && seen[i - 1]) || (x < W - 1 && seen[i + 1]) || (y > 0 && seen[i - W]) || (y < H - 1 && seen[i + W]);
            if (edge) {
              const m = Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);
              p[i * 4 + 3] = Math.min(255, Math.round((255 - m) * 255 / (255 - lim + 1)));
              edgePx.push(i);
            }
          }
          for (const i of edgePx) {
            const x = i % W, y = (i / W) | 0;
            let r = 0, gr = 0, b = 0, n = 0;
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const nx = x + dx, ny = y + dy;
              if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
              const j = ny * W + nx;
              if (!seen[j] && p[j * 4 + 3] === 255) { r += p[j * 4]; gr += p[j * 4 + 1]; b += p[j * 4 + 2]; n++; }
            }
            if (n) { p[i * 4] = Math.round(r / n); p[i * 4 + 1] = Math.round(gr / n); p[i * 4 + 2] = Math.round(b / n); }
          }
          g.putImageData(d, 0, 0);
        }

        if (it.trim) {
          // Crop to the visible (alpha > 8) bounding box so every motif fills its box consistently.
          const g = src.getContext('2d'), W = src.width, H = src.height, p = g.getImageData(0, 0, W, H).data;
          let x0 = W, y0 = H, x1 = -1, y1 = -1;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          if (x1 > x0 && y1 > y0) {
            const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
            c.getContext('2d').drawImage(src, -x0, -y0); src = c;
          }
        }

        // Fit, then halve repeatedly so the final resample is never more than 2:1 (sharper than one big step).
        const W = it.w, H = it.h, fit = it.fit || 'cover';
        const s = fit === 'cover' ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
        const targetW = src.width * s;
        while (src.width / 2 >= targetW) {
          const c = document.createElement('canvas'); c.width = Math.ceil(src.width / 2); c.height = Math.ceil(src.height / 2);
          const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); src = c;
        }
        const out = document.createElement('canvas'); out.width = W; out.height = H;
        const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
        const k = fit === 'cover' ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
        const dw = src.width * k, dh = src.height * k;
        g.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);

        if (it.toneGrade && Array.isArray(it.toneGrade.targetRgb)) {
          // Calibrate dry-matte opaque tabletop mean RGB & contrast spread (WF-3 veranda-table <= 18% delta).
          const imgD = g.getImageData(0, 0, W, H), d = imgD.data;
          const total = W * H;
          let sr = 0, sg = 0, sb = 0;
          for (let i = 0; i < total; i++) { const o = i * 4; sr += d[o]; sg += d[o + 1]; sb += d[o + 2]; }
          const mr = sr / total, mg = sg / total, mb = sb / total;
          const [tr, tg, tb] = it.toneGrade.targetRgb;
          const contrast = Number.isFinite(it.toneGrade.contrast) ? it.toneGrade.contrast : 0.72;
          for (let i = 0; i < total; i++) {
            const o = i * 4;
            const r = Math.round(tr + (d[o] - mr) * contrast);
            const gr = Math.round(tg + (d[o + 1] - mg) * contrast);
            const b = Math.round(tb + (d[o + 2] - mb) * contrast);
            d[o] = r < 0 ? 0 : (r > 255 ? 255 : r);
            d[o + 1] = gr < 0 ? 0 : (gr > 255 ? 255 : gr);
            d[o + 2] = b < 0 ? 0 : (b > 255 ? 255 : b);
          }
          g.putImageData(imgD, 0, 0);
        }

        if (it.alphaStep && it.alphaStep > 1) {
          // Clean near-zero bilinear dust (a <= 8 -> 0) and quantize smooth woodcut edge alpha for compact VP8L alpha.
          const step = it.alphaStep;
          const imgD = g.getImageData(0, 0, W, H), d = imgD.data;
          for (let i = 0; i < d.length; i += 4) {
            let a = d[i + 3];
            if (a <= 8) a = 0;
            else if (a >= 248) a = 255;
            else a = Math.min(255, Math.round(a / step) * step);
            d[i + 3] = a;
            if (a === 0) { d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; }
          }
          g.putImageData(imgD, 0, 0);
        }

        return out.toDataURL('image/webp', q).split(',')[1];
      }, { url, it, q: it.quality || spec.quality || 0.82, lumaOpts });

      const buf = Buffer.from(b64, 'base64');
      fs.writeFileSync(path.join(outDir, it.name + '.webp'), buf);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
      const entry = { file: it.name + '.webp', w: it.w, h: it.h, bytes: buf.length, sha256 };
      if (lumaOpts || it.auditWoodcut) {
        const audit = await auditWebpDataUrl('data:image/webp;base64,' + b64, auditOpts);
        entry.opaquePaperInteriorPx = audit.opaquePaperInteriorPx;
      }
      if (it.hueGuard || typeof it.minMeanSat === 'number') {
        entry.hueAudit = await auditHueDataUrl('data:image/webp;base64,' + b64);
      }
      if (it.contrastAudit) {
        entry.keycapContrastAudit = await auditKeycapContrastDataUrl('data:image/webp;base64,' + b64, it.contrastAudit);
      }
      manifest[it.name] = entry;
      const note = (lumaOpts || it.auditWoodcut)
        ? `  opaquePaperInteriorPx=${entry.opaquePaperInteriorPx}`
        : (entry.keycapContrastAudit ? `  keycapP5=${entry.keycapContrastAudit.minP5}:1 (${entry.keycapContrastAudit.worstCase})` : '');
      console.log(`  packed   ${it.name.padEnd(22)} ${it.w}x${it.h}  ${(buf.length / 1024).toFixed(1)} KB${note}`);
    }

    // Drop removed asset entries while preserving non-asset manifest metadata (e.g. mastheadFontStyle).
    for (const k of Object.keys(manifest)) {
      const val = manifest[k];
      if (val && typeof val === 'object' && 'file' in val && !spec.items.some((i) => i.name === k)) {
        delete manifest[k];
      }
    }
    fs.writeFileSync(manPath, JSON.stringify(manifest, null, 2) + '\n');

    const assetEntries = Object.entries(manifest).filter(([, v]) => v && typeof v === 'object' && 'file' in v);
    const total = assetEntries.reduce((a, [, m]) => a + (m.bytes || 0), 0);
    console.log(`  total    ${assetEntries.length} assets, ${(total / 1024).toFixed(1)} KB (${(total / 1024 / 1024).toFixed(2)} MB)`);

    // Contact sheet: Daylight (#F3E9D2) & Night Lamp (#1C1815) audit rows driven by art-src/art.json metadata.
    const specByName = new Map(spec.items.map((it) => [it.name, it]));
    const names = assetEntries.map(([k]) => k).sort();
    const cells = names.map((n) => {
      const sp = specByName.get(n) || {};
      return {
        n,
        w: manifest[n].w,
        h: manifest[n].h,
        bytes: manifest[n].bytes,
        keyed: Boolean(sp.keyPaperLuma),
        woodcut: Boolean(sp.woodcut || sp.keyPaperLuma || sp.auditWoodcut),
        theme: sp.theme || 'both',
        role: sp.role || (sp.source === 'blender-cycles' ? 'Blender Cycles 3D Asset' : 'Painted Plate'),
        paperPx: manifest[n].opaquePaperInteriorPx,
        hueAudit: manifest[n].hueAudit || null,
        keycapContrastAudit: manifest[n].keycapContrastAudit || null,
        url: 'data:image/webp;base64,' + fs.readFileSync(path.join(outDir, manifest[n].file)).toString('base64'),
      };
    });

    const sheet = await page.evaluate(async (cells) => {
      const pad = 16;
      const colW = 460;
      const headH = 44;
      const rows = cells.map((c) => ({
        c,
        previewH: c.w / c.h > 3 ? 110 : 175,
        labelH: 24,
      }));
      const totalH = headH + rows.reduce((s, r) => s + r.previewH + r.labelH + pad, pad);
      const totalW = pad * 3 + colW * 2;
      const cv = document.createElement('canvas');
      cv.width = totalW;
      cv.height = Math.max(120, totalH);
      const g = cv.getContext('2d');
      g.fillStyle = '#3D4941';
      g.fillRect(0, 0, totalW, totalH);
      g.fillStyle = '#FBF6EA';
      g.font = 'bold 16px system-ui';
      g.fillText(`Central Avenue Sudoku — ${cells.length}-Asset Packed WebP Review Sheet (Daylight #F3E9D2 vs. Night Lamp #1C1815)`, pad, 28);

      let y = headH;
      for (const { c, previewH, labelH } of rows) {
        const img = new Image();
        img.src = c.url;
        await img.decode();
        const k = Math.min((colW - 16) / img.width, (previewH - 12) / img.height);
        const dw = img.width * k, dh = img.height * k;

        // Left pane: Daylight swatch (#F3E9D2)
        g.save();
        g.fillStyle = '#F3E9D2';
        g.fillRect(pad, y, colW, previewH);
        if (c.theme === 'night') {
          g.fillStyle = '#5C5242';
          g.font = '13px system-ui';
          g.fillText('Night Lamp dedicated asset — preview on right pane ->', pad + 18, y + previewH / 2 + 4);
        } else {
          g.drawImage(img, pad + (colW - dw) / 2, y + (previewH - dh) / 2, dw, dh);
        }
        g.strokeStyle = '#6B6251';
        g.strokeRect(pad + 0.5, y + 0.5, colW - 1, previewH - 1);
        g.restore();

        // Right pane: Night Lamp swatch (#1C1815)
        const rx = pad * 2 + colW;
        g.save();
        g.fillStyle = '#1C1815';
        g.fillRect(rx, y, colW, previewH);
        if (c.theme === 'day' && c.keyed) {
          g.filter = 'url(#hsg-night-woodcut)';
          g.drawImage(img, rx + (colW - dw) / 2, y + (previewH - dh) / 2, dw, dh);
        } else if (c.theme === 'day') {
          g.fillStyle = '#B5AB99';
          g.font = '13px system-ui';
          g.fillText('Daylight dedicated asset (Night Lamp uses dedicated counterpart)', rx + 18, y + previewH / 2 + 4);
        } else {
          g.drawImage(img, rx + (colW - dw) / 2, y + (previewH - dh) / 2, dw, dh);
        }
        g.filter = 'none';
        g.strokeStyle = '#6B6251';
        g.strokeRect(rx + 0.5, y + 0.5, colW - 1, previewH - 1);
        g.restore();

        const extra = [];
        extra.push(c.role);
        if (c.woodcut && typeof c.paperPx === 'number') extra.push(`opaquePaperInteriorPx=${c.paperPx}`);
        if (c.hueAudit) extra.push(`sat=${c.hueAudit.meanSat} org=${c.hueAudit.orangeSharePct}% turq=${c.hueAudit.turquoiseSharePct}%`);
        if (c.keycapContrastAudit) extra.push(`p5>=${c.keycapContrastAudit.minP5}:1`);
        g.fillStyle = '#F3E9D2';
        g.font = '13px system-ui';
        g.fillText(`${c.n}.webp  (${c.w}x${c.h}, ${(c.bytes / 1024).toFixed(1)} KB · ${extra.join(' · ')})`, pad, y + previewH + 17);
        y += previewH + labelH + pad;
      }
      return cv.toDataURL('image/png').split(',')[1];
    }, cells);
    fs.writeFileSync(path.join(srcDir, 'sheet.png'), Buffer.from(sheet, 'base64'));

    return { ok: failed === 0, failed, manifest, totalBytes: total };
  } finally {
    await browser.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');
  const only = (() => { const i = args.indexOf('--only'); return i >= 0 ? args[i + 1].split(',') : null; })();
  const fromAssets = args.includes('--from-assets');
  const preferAssets = args.includes('--prefer-assets');
  if (!target) {
    console.error('usage: node shared/test-harness/art-pack.mjs <gameDir> [--only a,b] [--from-assets] [--prefer-assets]');
    process.exit(2);
  }
  const gameDir = path.resolve(ROOT, target);
  const res = await packArtDirectory(gameDir, { only, fromAssets, preferAssets });
  process.exit(res.ok ? 0 : 1);
}
