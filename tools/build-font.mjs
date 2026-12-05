#!/usr/bin/env node
// Two-mode OQ-WF2-01 masthead display font pipeline for Central Avenue Sudoku (hsg-sudoku).
//   node tools/build-font.mjs --preview [--refresh] [--offline] [--no-render]
//     Downloads/subsets all 3 SIL OFL 1.1 candidates (Grenze Gotisch 700, Germania One 400,
//     UnifrakturMaguntia 400) strictly into gitignored art-src/fonts/preview/, computes
//     @font-face fallback metric overrides matching --font-serif-victorian, and renders
//     340px mobile + 1080px desktop Daylight & Night Lamp PNG proof strips while keeping
//     vendor/ completely empty prior to Owner final sign-off (OQ-WF2-01, CD-WF6-10).
//
//   node tools/build-font.mjs [--bundle [manifest|all|<id>]] [--single] [--from-preview] [--dry-run]
//     Multi-family Wave-6 emitter (OQ-WF6-R3-02): reads declarative art-src/fonts/bundle.json
//     with checked-in Latin-subset WOFF2 files & per-family SIL OFL 1.1 license texts,
//     deterministically emits <= 200 KB vendor/masthead-font.css + combined vendor/OFL.txt
//     (banning raw vendor/*.woff2), and updates manifest font metadata in assets/manifest.json.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { BUDGETS, PALETTES } from '../src/core/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Basic Latin (U+0020-007E) + broadsheet punctuation: degree, middle dot, en/em dashes, curly quotes.
export const SUBSET_UNICODES = 'U+0020-007E,U+00B0,U+00B7,U+2013-2014,U+2018-201D';

export const SYSTEM_SERIF_STACK = '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, "Times New Roman", serif';
export const FALLBACK_FONT_FAMILY = 'CentralPressMastheadFallback';

export const PROOF_SPECIMENS = Object.freeze({
  masthead: 'The Central Avenue Press',
  subtitle: 'Est. 1924 · Heritage Print Edition',
  ear: '143°F · 47 Vents — “Hot Springs, Ark.”',
  banner: 'EXTRA! SOLVED',
});

export const FONT_CANDIDATES = Object.freeze([
  Object.freeze({
    id: 'grenze-gotisch',
    rank: 1,
    recommended: true,
    family: 'Grenze Gotisch',
    weight: 700,
    style: 'normal',
    display: 'swap',
    mastheadFontStyle: 'hybrid',
    allCapsSafe: true,
    license: 'SIL OFL 1.1',
    googleCssUrl: 'https://fonts.googleapis.com/css2?family=Grenze+Gotisch:wght@700&display=swap',
    oflUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/grenzegotisch/OFL.txt',
    sourceFile: 'grenze-gotisch-700-subset.woff2',
    licenseFile: 'grenze-gotisch-OFL.txt',
    note: 'Recommended primary (OQ-WF2-01): hybrid Blackletter-Roman press face; crisp in both Title-Case masthead and ALL-CAPS banners.',
  }),
  Object.freeze({
    id: 'germania-one',
    rank: 2,
    recommended: false,
    family: 'Germania One',
    weight: 400,
    style: 'normal',
    display: 'swap',
    mastheadFontStyle: 'hybrid',
    allCapsSafe: true,
    license: 'SIL OFL 1.1',
    googleCssUrl: 'https://fonts.googleapis.com/css2?family=Germania+One&display=swap',
    oflUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/germaniaone/OFL.txt',
    sourceFile: 'germania-one-400-subset.woff2',
    licenseFile: 'germania-one-OFL.txt',
    note: 'Alternate #2: condensed geometric-blackletter civic press face with tight 340px width economy.',
  }),
  Object.freeze({
    id: 'unifraktur-maguntia',
    rank: 3,
    recommended: false,
    family: 'UnifrakturMaguntia',
    weight: 400,
    style: 'normal',
    display: 'swap',
    mastheadFontStyle: 'fraktur',
    allCapsSafe: false,
    license: 'SIL OFL 1.1',
    googleCssUrl: 'https://fonts.googleapis.com/css2?family=UnifrakturMaguntia&display=swap',
    oflUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/unifrakturmaguntia/OFL.txt',
    sourceFile: 'unifraktur-maguntia-400-subset.woff2',
    licenseFile: 'unifraktur-maguntia-OFL.txt',
    note: 'Alternate #3: classical Fraktur strictly restricted to Title-Case masthead; banners pair with --font-serif-victorian small-caps (CD-WF2-05).',
  }),
]);

export function getCandidate(id) {
  return FONT_CANDIDATES.find((c) => c.id === id) || null;
}

export function extractLatinWoff2Url(googleCss) {
  if (typeof googleCss !== 'string' || !googleCss) return null;
  // Prefer the explicit /* latin */ @font-face block (excludes latin-ext / vietnamese).
  const latinBlockRe = /\/\*\s*latin\s*\*\/\s*@font-face\s*\{([\s\S]*?)\}/i;
  const latinMatch = latinBlockRe.exec(googleCss);
  if (latinMatch) {
    const urlMatch = /url\((https?:\/\/[^)\s'"]+\.woff2)\)/i.exec(latinMatch[1]);
    if (urlMatch) return urlMatch[1];
  }
  // Fallback: last woff2 URL in the stylesheet (Google Fonts puts latin last).
  const allUrls = [...googleCss.matchAll(/url\((https?:\/\/[^)\s'"]+\.woff2)\)/gi)].map((m) => m[1]);
  return allUrls.length > 0 ? allUrls[allUrls.length - 1] : null;
}

export function isValidWoff2Buffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'wOF2';
}

export function isVendorEmpty(rootDir = ROOT) {
  const vendorDir = path.join(rootDir, 'vendor');
  if (!fs.existsSync(vendorDir)) return true;
  const entries = fs.readdirSync(vendorDir).filter((name) => name !== '.gitkeep');
  return entries.length === 0;
}

export function computeFallbackMetrics(fontMetrics, serifReference = null) {
  // Computes CSS @font-face fallback metric overrides (size-adjust, ascent-override,
  // descent-override, line-gap-override) matching --font-serif-victorian for CLS 0.000.
  const upm = fontMetrics?.unitsPerEm > 0 ? fontMetrics.unitsPerEm : 1000;
  const ascent = Number.isFinite(fontMetrics?.ascent) ? fontMetrics.ascent : Math.round(upm * 0.88);
  const descentAbs = Math.abs(Number.isFinite(fontMetrics?.descent) ? fontMetrics.descent : Math.round(upm * 0.24));
  const lineGap = Math.max(0, Number.isFinite(fontMetrics?.lineGap) ? fontMetrics.lineGap : 0);

  let sizeAdjustRatio = 1.0;
  if (
    serifReference &&
    Number.isFinite(serifReference.candidateWidthPx) &&
    Number.isFinite(serifReference.serifWidthPx) &&
    serifReference.serifWidthPx > 0
  ) {
    sizeAdjustRatio = serifReference.candidateWidthPx / serifReference.serifWidthPx;
  } else if (Number.isFinite(fontMetrics?.mastheadAvgAdvanceRatio) && fontMetrics.mastheadAvgAdvanceRatio > 0) {
    // Reference Palatino/Georgia average advance ratio across "The Central Avenue Press" (~0.495 em).
    sizeAdjustRatio = fontMetrics.mastheadAvgAdvanceRatio / 0.495;
  }

  // Clamp to practical CSS size-adjust range to avoid extreme metric distortion.
  const clampedAdjust = Math.min(1.35, Math.max(0.65, sizeAdjustRatio));
  const sizeAdjustPct = Number((clampedAdjust * 100).toFixed(2));
  const ascentOverridePct = Number(((ascent / (upm * clampedAdjust)) * 100).toFixed(2));
  const descentOverridePct = Number(((descentAbs / (upm * clampedAdjust)) * 100).toFixed(2));
  const lineGapOverridePct = Number(((lineGap / (upm * clampedAdjust)) * 100).toFixed(2));

  return {
    fallbackFamily: FALLBACK_FONT_FAMILY,
    sizeAdjustPct,
    ascentOverridePct,
    descentOverridePct,
    lineGapOverridePct,
    cssBlock:
      `@font-face{font-family:"${FALLBACK_FONT_FAMILY}";` +
      'src:local("Palatino Linotype"),local("Book Antiqua"),local("Palatino"),local("Georgia"),local("Times New Roman");' +
      `size-adjust:${sizeAdjustPct}%;` +
      `ascent-override:${ascentOverridePct}%;` +
      `descent-override:${descentOverridePct}%;` +
      `line-gap-override:${lineGapOverridePct}%}`,
  };
}

export function buildMastheadCss(candidate, woff2Buf, fallbackMetrics = null) {
  if (!candidate) throw new Error('buildMastheadCss requires a valid candidate');
  if (!isValidWoff2Buffer(woff2Buf)) {
    throw new Error(`Invalid WOFF2 buffer for ${candidate.id}`);
  }
  const b64 = woff2Buf.toString('base64');
  const header =
    `/* Generated by tools/build-font.mjs from art-src/fonts/${candidate.sourceFile} ` +
    `(${candidate.family} ${candidate.weight}, ${candidate.license}; see vendor/OFL.txt). Do not edit. */\n`;
  const primaryFace =
    `@font-face{font-family:"${candidate.family}";font-style:${candidate.style};font-weight:${candidate.weight};` +
    `font-display:${candidate.display};unicode-range:${SUBSET_UNICODES};` +
    `src:url(data:font/woff2;base64,${b64}) format("woff2")}\n`;
  const fallbackFace = fallbackMetrics?.cssBlock ? `${fallbackMetrics.cssBlock}\n` : '';
  return header + primaryFace + fallbackFace;
}

function normalizeLf(text) {
  return String(text).replace(/\r\n?/g, '\n');
}

function pythonBin() {
  return process.env.PYTHON_BIN || 'python';
}

function subsetWoff2WithFontTools(inputPath, outputPath) {
  try {
    execFileSync(
      pythonBin(),
      [
        '-m',
        'fontTools.subset',
        inputPath,
        `--output-file=${outputPath}`,
        '--flavor=woff2',
        `--unicodes=${SUBSET_UNICODES}`,
        '--layout-features=kern,liga',
        '--no-hinting',
        '--desubroutinize',
      ],
      { stdio: 'pipe', timeout: 30000 },
    );
    return fs.existsSync(outputPath) && isValidWoff2Buffer(fs.readFileSync(outputPath));
  } catch {
    return false;
  }
}

function inspectFontMetricsWithFontTools(woff2Path) {
  const py = [
    'import json, sys',
    'from fontTools.ttLib import TTFont',
    'font = TTFont(sys.argv[1])',
    'upm = font["head"].unitsPerEm',
    'os2 = font["OS/2"] if "OS/2" in font else None',
    'hhea = font["hhea"]',
    'ascent = os2.sTypoAscender if (os2 and os2.sTypoAscender) else hhea.ascent',
    'descent = os2.sTypoDescender if (os2 and os2.sTypoDescender) else hhea.descent',
    'line_gap = os2.sTypoLineGap if os2 else hhea.lineGap',
    'cap_h = getattr(os2, "sCapHeight", None) if os2 else None',
    'x_h = getattr(os2, "sxHeight", None) if os2 else None',
    'cmap = font.getBestCmap() or {}',
    'hmtx = font["hmtx"].metrics',
    'sample = "The Central Avenue Press"',
    'advs = [hmtx[cmap[ord(ch)]][0] for ch in sample if ord(ch) in cmap and cmap[ord(ch)] in hmtx]',
    'avg_ratio = (sum(advs) / len(advs) / upm) if advs else 0.495',
    'required = list(range(0x20, 0x7F)) + [0xB0, 0xB7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D]',
    'missing = [f"U+{cp:04X}" for cp in required if cp not in cmap]',
    'print(json.dumps({',
    '  "unitsPerEm": upm,',
    '  "ascent": ascent,',
    '  "descent": descent,',
    '  "lineGap": line_gap,',
    '  "capHeight": cap_h,',
    '  "xHeight": x_h,',
    '  "glyphCount": len(font.getGlyphOrder()),',
    '  "mastheadAvgAdvanceRatio": round(avg_ratio, 4),',
    '  "missingCodepoints": missing',
    '}))',
  ].join('\n');

  try {
    const out = execFileSync(pythonBin(), ['-c', py, woff2Path], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000,
    });
    return JSON.parse(out.trim());
  } catch {
    return null;
  }
}

async function fetchText(url, headers = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBuffer(url, headers = {}, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

async function acquireCandidateFont(candidate, previewDir, opts = {}) {
  const rawPath = path.join(previewDir, `${candidate.id}-raw.woff2`);
  const subsetPath = path.join(previewDir, candidate.sourceFile);
  const oflPath = path.join(previewDir, candidate.licenseFile);
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';

  let source = 'cached_preview';
  let networkError = null;

  const haveCached = !opts.refresh && fs.existsSync(subsetPath) && isValidWoff2Buffer(fs.readFileSync(subsetPath));
  if (!haveCached && !opts.offline) {
    try {
      const css = await fetchText(candidate.googleCssUrl, { 'User-Agent': ua });
      const woffUrl = extractLatinWoff2Url(css);
      if (!woffUrl) throw new Error(`No latin WOFF2 URL found for ${candidate.id}`);
      const rawBuf = await fetchBuffer(woffUrl, { 'User-Agent': ua });
      if (!isValidWoff2Buffer(rawBuf)) throw new Error(`Downloaded buffer is not valid WOFF2 for ${candidate.id}`);
      fs.writeFileSync(rawPath, rawBuf);

      const subsetOk = subsetWoff2WithFontTools(rawPath, subsetPath);
      if (!subsetOk) {
        fs.copyFileSync(rawPath, subsetPath);
      }

      const oflText = await fetchText(candidate.oflUrl, { 'User-Agent': ua });
      fs.writeFileSync(oflPath, `${normalizeLf(oflText).trimEnd()}\n`, 'utf8');
      source = subsetOk ? 'downloaded_subset' : 'downloaded_latin';
    } catch (err) {
      networkError = err instanceof Error ? err.message : String(err);
    }
  }

  if (fs.existsSync(subsetPath)) {
    const woff2Buf = fs.readFileSync(subsetPath);
    if (isValidWoff2Buffer(woff2Buf)) {
      const metrics = inspectFontMetricsWithFontTools(subsetPath);
      const fallback = computeFallbackMetrics(metrics);
      const css = buildMastheadCss(candidate, woff2Buf, fallback);
      const cssBytes = Buffer.byteLength(css, 'utf8');
      return {
        available: true,
        source,
        networkError,
        subsetPath,
        oflPath: fs.existsSync(oflPath) ? oflPath : null,
        woff2Buf,
        woff2Bytes: woff2Buf.length,
        woff2Sha256: crypto.createHash('sha256').update(woff2Buf).digest('hex'),
        cssBytes,
        withinWoff2Budget: woff2Buf.length <= BUDGETS.fontWoff2HardBytes,
        withinCssBudget: cssBytes <= BUDGETS.fontCssHardBytes,
        metrics,
        fallback,
      };
    }
  }

  // Clean local fallback when offline / network blocked and no cached WOFF2 exists.
  const fallback = computeFallbackMetrics(null);
  return {
    available: false,
    source: 'local_fallback',
    networkError: networkError || (opts.offline ? 'offline_mode' : 'font_unavailable'),
    subsetPath: null,
    oflPath: null,
    woff2Buf: null,
    woff2Bytes: 0,
    woff2Sha256: null,
    cssBytes: 0,
    withinWoff2Budget: true,
    withinCssBudget: true,
    metrics: null,
    fallback,
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStripHtml(candidate, acquired, widthPx) {
  const day = PALETTES.daylight;
  const night = PALETTES.night_lamp;
  const isMobile = widthPx <= 400;
  const mastheadSizePx = isMobile
    ? (candidate.id === 'unifraktur-maguntia' ? 21 : (candidate.id === 'grenze-gotisch' ? 24 : 23))
    : 52;
  const compareSizePx = isMobile ? 16 : 30;
  const subtitleSizePx = isMobile ? 11.5 : 15;
  const bannerSizePx = isMobile ? 19 : 34;

  const fontFaceCss = acquired.available
    ? buildMastheadCss(candidate, acquired.woff2Buf, acquired.fallback)
    : `${acquired.fallback.cssBlock}\n`;
  const displayStack = acquired.available
    ? `'${candidate.family}', '${FALLBACK_FONT_FAMILY}', ${SYSTEM_SERIF_STACK}`
    : SYSTEM_SERIF_STACK;
  const bannerStack = candidate.allCapsSafe ? displayStack : SYSTEM_SERIF_STACK;
  const bannerWeight = candidate.allCapsSafe ? candidate.weight : 700;
  const bannerExtraCss = candidate.allCapsSafe ? '' : 'font-variant: small-caps; letter-spacing: 0.08em;';
  const bannerStyleNote = candidate.allCapsSafe
    ? `${candidate.family} ${candidate.weight} (hybrid ALL-CAPS)`
    : '--font-serif-victorian bold small-caps (CD-WF2-05 Fraktur rule)';
  const sizeBadge = acquired.available
    ? `WOFF2 ${(acquired.woff2Bytes / 1024).toFixed(2)} KB / 35 KB · CSS ${(acquired.cssBytes / 1024).toFixed(2)} KB / 48 KB`
    : 'LOCAL FALLBACK (network blocked — system serif baseline)';

  const renderPanel = (modeLabel, bg, fg, muted, rule, stampFg) => `
    <section class="panel" style="background:${bg};color:${fg};border-color:${rule};">
      <div class="meta-bar" style="color:${muted};border-bottom:1px solid ${rule};">
        <span>${escapeHtml(modeLabel)} · ${widthPx}px</span>
        <span>${escapeHtml(candidate.family)} ${candidate.weight} (${candidate.mastheadFontStyle})</span>
      </div>
      <div class="masthead-rule" style="border-top:2.5px solid ${fg};border-bottom:1px solid ${fg};">
        <div class="eyebrow" style="color:${muted};">${escapeHtml(PROOF_SPECIMENS.subtitle)}</div>
        <h1 class="masthead-line font-display" data-measure="masthead">${escapeHtml(PROOF_SPECIMENS.masthead)}</h1>
        <div class="ear-line" style="color:${muted};">${escapeHtml(PROOF_SPECIMENS.ear)}</div>
      </div>
      <div class="banner-row">
        <span class="stamp-box font-banner" style="color:${stampFg};border-color:${stampFg};">${escapeHtml(PROOF_SPECIMENS.banner)}</span>
        <span class="banner-caption" style="color:${muted};">${escapeHtml(bannerStyleNote)}</span>
      </div>
      <div class="fallback-row" style="color:${muted};border-top:1px solid ${rule};">
        <div class="fallback-compare">
          <span class="cmp-label">Loaded:</span>
          <span class="cmp-sample font-display-cmp" data-measure="loaded-cmp">${escapeHtml(PROOF_SPECIMENS.masthead)}</span>
        </div>
        <div class="fallback-compare">
          <span class="cmp-label">Fallback:</span>
          <span class="cmp-sample font-fallback-cmp" data-measure="fallback-cmp">${escapeHtml(PROOF_SPECIMENS.masthead)}</span>
        </div>
        <div class="fallback-compare">
          <span class="cmp-label">Raw Serif:</span>
          <span class="cmp-sample font-serif-cmp" data-measure="serif-cmp">${escapeHtml(PROOF_SPECIMENS.masthead)}</span>
        </div>
      </div>
      <div class="foot-meta" style="color:${muted};">${escapeHtml(sizeBadge)} · size-adjust:${acquired.fallback.sizeAdjustPct}% ascent:${acquired.fallback.ascentOverridePct}% descent:${acquired.fallback.descentOverridePct}%</div>
    </section>
  `;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${fontFaceCss}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: ${widthPx}px;
  background: #2A2420;
  font-family: ${SYSTEM_SERIF_STACK};
  -webkit-font-smoothing: antialiased;
}
.font-display {
  font-family: ${displayStack};
  font-weight: ${candidate.weight};
  font-size: ${mastheadSizePx}px;
}
.font-banner {
  font-family: ${bannerStack};
  font-weight: ${bannerWeight};
  font-size: ${bannerSizePx}px;
  ${bannerExtraCss}
}
.font-display-cmp {
  font-family: ${displayStack};
  font-weight: ${candidate.weight};
  font-size: ${compareSizePx}px;
}
.font-fallback-cmp {
  font-family: '${FALLBACK_FONT_FAMILY}', ${SYSTEM_SERIF_STACK};
  font-weight: ${candidate.weight};
  font-size: ${compareSizePx}px;
}
.font-serif-cmp {
  font-family: ${SYSTEM_SERIF_STACK};
  font-weight: ${candidate.weight};
  font-size: ${compareSizePx}px;
}
.sheet {
  width: ${widthPx}px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.panel {
  width: ${widthPx}px;
  padding: ${isMobile ? '8px 8px 10px' : '16px 24px 18px'};
  border: 1px solid transparent;
}
.meta-bar {
  display: flex;
  justify-content: space-between;
  font-size: ${isMobile ? '9.5px' : '12px'};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding-bottom: 4px;
  margin-bottom: 6px;
}
.masthead-rule {
  padding: ${isMobile ? '6px 2px 7px' : '10px 8px 12px'};
  text-align: center;
}
.eyebrow {
  font-size: ${subtitleSizePx}px;
  letter-spacing: 0.05em;
  margin-bottom: ${isMobile ? '3px' : '6px'};
}
.masthead-line {
  margin: 0;
  line-height: 1.12;
  white-space: nowrap;
  letter-spacing: ${candidate.mastheadFontStyle === 'fraktur' ? '0.01em' : '0.015em'};
}
.ear-line {
  margin-top: ${isMobile ? '3px' : '6px'};
  font-size: ${isMobile ? '10.5px' : '13px'};
}
.banner-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin: ${isMobile ? '8px 0 6px' : '12px 0 10px'};
}
.stamp-box {
  display: inline-block;
  padding: ${isMobile ? '3px 8px' : '5px 14px'};
  border: 2px solid;
  line-height: 1.05;
  letter-spacing: 0.04em;
}
.banner-caption {
  font-size: ${isMobile ? '9.5px' : '12px'};
}
.fallback-row {
  padding-top: 6px;
  margin-top: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.fallback-compare {
  display: flex;
  align-items: baseline;
  gap: 6px;
  overflow: hidden;
}
.cmp-label {
  font-size: ${isMobile ? '8.5px' : '11px'};
  min-width: ${isMobile ? '48px' : '68px'};
  text-transform: uppercase;
  letter-spacing: 0.04em;
  flex-shrink: 0;
}
.cmp-sample {
  line-height: 1.12;
  white-space: nowrap;
}
.foot-meta {
  margin-top: 6px;
  font-size: ${isMobile ? '8.5px' : '11px'};
  font-variant-numeric: tabular-nums;
}
</style>
</head>
<body>
  <div class="sheet">
    ${renderPanel('DAYLIGHT (#F3E9D2 / #1E1A17)', day.surfaces.sheet_bg, day.foregrounds.given_digit, day.accents.margin_info_text, day.accents.grid_hairline, day.foregrounds.conflict_first)}
    ${renderPanel('NIGHT LAMP (#1C1815 / #F3E9D2)', night.surfaces.sheet_bg, night.foregrounds.given_digit, night.accents.margin_info_text, night.accents.grid_hairline, night.foregrounds.conflict_first)}
  </div>
</body>
</html>`;
}

function buildComparisonSheetHtml(results) {
  const day = PALETTES.daylight;
  const night = PALETTES.night_lamp;
  const fontFaces = results
    .map((r) => (r.acquired.available ? buildMastheadCss(r.candidate, r.acquired.woff2Buf, r.acquired.fallback) : ''))
    .join('\n');

  const candidateStyles = results.map(({ candidate, acquired }) => {
    const fam = acquired.available ? `'${candidate.family}', ${SYSTEM_SERIF_STACK}` : SYSTEM_SERIF_STACK;
    const bannerFam = candidate.allCapsSafe ? fam : SYSTEM_SERIF_STACK;
    return [
      `.title-${candidate.id} { font-family: ${fam}; font-weight: ${candidate.weight}; }`,
      `.stamp-${candidate.id} { font-family: ${bannerFam}; font-weight: ${candidate.allCapsSafe ? candidate.weight : 700}; ${candidate.allCapsSafe ? '' : 'font-variant: small-caps; letter-spacing: 0.08em;'} }`,
    ].join('\n');
  }).join('\n');

  const cards = results.map(({ candidate, acquired, fit340, calibratedFallback }) => {
    const fb = calibratedFallback || acquired.fallback;
    const kbText = acquired.available
      ? `WOFF2: ${(acquired.woff2Bytes / 1024).toFixed(2)} KB (cap 35 KB) | CSS: ${(acquired.cssBytes / 1024).toFixed(2)} KB (cap 48 KB)`
      : `LOCAL FALLBACK (${acquired.networkError})`;
    const fitText = fit340
      ? `340px single-line: ${fit340.fitsSingleLine ? 'PASS' : 'OVERFLOW'} (${fit340.textWidthPx.toFixed(1)}px / ${fit340.containerPx}px)`
      : '340px fit: unmeasured';

    return `
      <article class="card">
        <header class="card-head">
          <strong>#${candidate.rank} ${escapeHtml(candidate.family)} ${candidate.weight}${candidate.recommended ? ' [RECOMMENDED]' : ''}</strong>
          <span>${escapeHtml(candidate.license)} · style="${candidate.mastheadFontStyle}" · ${escapeHtml(kbText)}</span>
        </header>
        <div class="split">
          <div class="pane" style="background:${day.surfaces.sheet_bg};color:${day.foregrounds.given_digit};">
            <div class="sub" style="color:${day.accents.margin_info_text};">${escapeHtml(PROOF_SPECIMENS.subtitle)}</div>
            <div class="title title-${candidate.id}">${escapeHtml(PROOF_SPECIMENS.masthead)}</div>
            <div class="stamp stamp-${candidate.id}" style="color:${day.foregrounds.conflict_first};border-color:${day.foregrounds.conflict_first};">${escapeHtml(PROOF_SPECIMENS.banner)}</div>
          </div>
          <div class="pane" style="background:${night.surfaces.sheet_bg};color:${night.foregrounds.given_digit};">
            <div class="sub" style="color:${night.accents.margin_info_text};">${escapeHtml(PROOF_SPECIMENS.subtitle)}</div>
            <div class="title title-${candidate.id}">${escapeHtml(PROOF_SPECIMENS.masthead)}</div>
            <div class="stamp stamp-${candidate.id}" style="color:${night.foregrounds.conflict_first};border-color:${night.foregrounds.conflict_first};">${escapeHtml(PROOF_SPECIMENS.banner)}</div>
          </div>
        </div>
        <footer class="card-foot">
          <span>${escapeHtml(fitText)}</span>
          <span>Fallback: size-adjust ${fb.sizeAdjustPct}%, ascent ${fb.ascentOverridePct}%, descent ${fb.descentOverridePct}%</span>
        </footer>
      </article>
    `;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${fontFaces}
${candidateStyles}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 16px;
  width: 1120px;
  background: #3D4941;
  color: #1E1A17;
  font-family: ${SYSTEM_SERIF_STACK};
}
h1.sheet-title {
  margin: 0 0 4px;
  color: #FBF6EA;
  font-size: 22px;
}
p.sheet-sub {
  margin: 0 0 14px;
  color: #EAE0C8;
  font-size: 13px;
}
.card {
  background: #F7F0E0;
  border: 2px solid #2A2420;
  margin-bottom: 14px;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 8px 12px;
  background: #EFE6D1;
  border-bottom: 1px solid #6B6251;
  font-size: 13px;
}
.split {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.pane {
  padding: 14px 16px;
  text-align: center;
  border-right: 1px solid #6B6251;
}
.pane:last-child { border-right: none; }
.sub { font-size: 12px; margin-bottom: 4px; letter-spacing: 0.04em; }
.title { font-size: 34px; line-height: 1.12; white-space: nowrap; margin-bottom: 10px; }
.stamp {
  display: inline-block;
  border: 2px solid;
  padding: 4px 12px;
  font-size: 22px;
  line-height: 1.05;
  letter-spacing: 0.05em;
}
.card-foot {
  display: flex;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 11.5px;
  color: #4A5675;
  border-top: 1px solid #A59B86;
  font-variant-numeric: tabular-nums;
}
</style>
</head>
<body>
  <h1 class="sheet-title">OQ-WF2-01 Masthead Display Font Proof Pack — Central Avenue Sudoku</h1>
  <p class="sheet-sub">Wave-1 Preview ONLY (vendor/ kept empty pending Owner sign-off). Basic Latin + broadsheet punctuation (U+0020-007E, °, ·, –, —, ‘’ , “”).</p>
  ${cards}
</body>
</html>`;
}

async function loadPlaywright(rootDir = ROOT) {
  const pwIndex = path.join(rootDir, 'shared', 'test-harness', 'node_modules', 'playwright', 'index.mjs');
  const pwCjs = path.join(rootDir, 'shared', 'test-harness', 'node_modules', 'playwright', 'index.js');
  const entry = fs.existsSync(pwIndex) ? pwIndex : pwCjs;
  if (!fs.existsSync(entry)) return null;
  const mod = await import(pathToFileURL(entry).href);
  return mod.chromium || mod.default?.chromium || null;
}

export async function runFontPreview(opts = {}) {
  const rootDir = opts.rootDir || ROOT;
  const previewDir = opts.previewDir || path.join(rootDir, 'art-src', 'fonts', 'preview');
  fs.mkdirSync(previewDir, { recursive: true });

  const vendorWasEmpty = isVendorEmpty(rootDir);
  const results = [];

  for (const candidate of FONT_CANDIDATES) {
    const acquired = await acquireCandidateFont(candidate, previewDir, opts);
    results.push({
      candidate,
      acquired,
      calibratedFallback: acquired.fallback,
      fit340: null,
      fit1080: null,
      strips: {},
    });
  }

  let browserRendered = false;
  let browserError = null;
  if (!opts.noRender) {
    const chromium = await loadPlaywright(rootDir);
    if (!chromium) {
      browserError = 'Playwright Chromium unavailable under shared/test-harness/node_modules';
    } else {
      const browser = await chromium.launch({ headless: true });
      try {
        // First pass: measure actual loaded-vs-serif widths to refine fallback size-adjust overrides,
        // then render crisp 340px mobile (2x DPR) and 1080px desktop (1x DPR) Daylight+Night strips.
        for (const item of results) {
          const { candidate, acquired } = item;
          const measurePage = await browser.newPage({ viewport: { width: 1080, height: 600 }, deviceScaleFactor: 1 });
          try {
            await measurePage.setContent(buildStripHtml(candidate, acquired, 1080), { waitUntil: 'load' });
            await measurePage.evaluate(() => document.fonts.ready);
            const measured = await measurePage.evaluate((fam) => {
              const loadedEl = document.querySelector('[data-measure="loaded-cmp"]');
              const serifEl = document.querySelector('[data-measure="serif-cmp"]');
              const loadedRect = loadedEl ? loadedEl.getBoundingClientRect() : null;
              const serifRect = serifEl ? serifEl.getBoundingClientRect() : null;
              const loadedFonts = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/^['"]|['"]$/g, ''));
              return {
                fontLoaded: loadedFonts.includes(fam),
                candidateWidthPx: loadedRect ? loadedRect.width : 0,
                candidateHeightPx: loadedRect ? loadedRect.height : 0,
                serifWidthPx: serifRect ? serifRect.width : 0,
                serifHeightPx: serifRect ? serifRect.height : 0,
              };
            }, candidate.family);
            if (acquired.available && !measured.fontLoaded) {
              throw new Error(`Browser failed to load embedded WOFF2 face "${candidate.family}"`);
            }
            if (acquired.available && measured.candidateWidthPx > 0 && measured.serifWidthPx > 0) {
              item.calibratedFallback = computeFallbackMetrics(acquired.metrics, measured);
              acquired.fallback = item.calibratedFallback;
              // Recompute exact CSS byte size including calibrated fallback @font-face rule.
              const recalcCss = buildMastheadCss(candidate, acquired.woff2Buf, item.calibratedFallback);
              acquired.cssBytes = Buffer.byteLength(recalcCss, 'utf8');
              acquired.withinCssBudget = acquired.cssBytes <= BUDGETS.fontCssHardBytes;
            }
          } finally {
            await measurePage.close();
          }

          for (const widthPx of [340, 1080]) {
            const dpr = widthPx <= 400 ? 2 : 1;
            const page = await browser.newPage({
              viewport: { width: widthPx, height: widthPx <= 400 ? 480 : 620 },
              deviceScaleFactor: dpr,
            });
            try {
              await page.setContent(buildStripHtml(candidate, acquired, widthPx), { waitUntil: 'load' });
              await page.evaluate(() => document.fonts.ready);
              const metrics = await page.evaluate(() => {
                const h1 = document.querySelector('[data-measure="masthead"]');
                const parent = h1 ? h1.parentElement : null;
                const loaded = document.querySelector('[data-measure="loaded-cmp"]');
                const fallback = document.querySelector('[data-measure="fallback-cmp"]');
                const sheet = document.querySelector('.sheet');
                const range = document.createRange();
                if (h1 && h1.firstChild) range.selectNodeContents(h1);
                const textRect = h1 && h1.firstChild ? range.getBoundingClientRect() : { width: 0, height: 0 };
                const h1Rect = h1 ? h1.getBoundingClientRect() : { width: 0, height: 0 };
                const pRect = parent ? parent.getBoundingClientRect() : { width: 0 };
                const lRect = loaded ? loaded.getBoundingClientRect() : { width: 0, height: 0 };
                const fRect = fallback ? fallback.getBoundingClientRect() : { width: 0, height: 0 };
                const widthDeltaPct = lRect.width > 0
                  ? Math.abs(lRect.width - fRect.width) / lRect.width * 100
                  : 0;
                return {
                  textWidthPx: Number(textRect.width.toFixed(2)),
                  widthPx: Number(h1Rect.width.toFixed(2)),
                  heightPx: Number(h1Rect.height.toFixed(2)),
                  containerPx: Number(pRect.width.toFixed(2)),
                  fitsSingleLine: h1 ? textRect.width <= pRect.width + 0.5 && h1.scrollWidth <= h1.clientWidth + 1 : false,
                  fallbackWidthDeltaPct: Number(widthDeltaPct.toFixed(2)),
                  fallbackHeightDeltaPx: Number(Math.abs(lRect.height - fRect.height).toFixed(2)),
                  sheetHeightPx: sheet ? Math.ceil(sheet.getBoundingClientRect().height) : 400,
                };
              });
              await page.setViewportSize({ width: widthPx, height: Math.max(120, metrics.sheetHeightPx) });
              const outPng = path.join(previewDir, `${candidate.id}-${widthPx}px.png`);
              await page.screenshot({ path: outPng, fullPage: true });
              const key = widthPx === 340 ? 'mobile340' : 'desktop1080';
              item.strips[key] = path.relative(rootDir, outPng).split(path.sep).join('/');
              if (widthPx === 340) item.fit340 = metrics;
              else item.fit1080 = metrics;
            } finally {
              await page.close();
            }
          }
        }

        // Combined side-by-side comparison sheet for Owner review.
        const sheetPage = await browser.newPage({ viewport: { width: 1120, height: 820 }, deviceScaleFactor: 1 });
        try {
          await sheetPage.setContent(buildComparisonSheetHtml(results), { waitUntil: 'load' });
          await sheetPage.evaluate(() => document.fonts.ready);
          const sheetHeight = await sheetPage.evaluate(() => Math.ceil(document.body.scrollHeight));
          await sheetPage.setViewportSize({ width: 1120, height: Math.max(300, sheetHeight) });
          const cmpPath = path.join(previewDir, 'comparison-sheet.png');
          await sheetPage.screenshot({ path: cmpPath, fullPage: true });
        } finally {
          await sheetPage.close();
        }
        browserRendered = true;
      } catch (err) {
        browserError = err instanceof Error ? err.message : String(err);
      } finally {
        await browser.close();
      }
    }
  }

  const vendorStillEmpty = isVendorEmpty(rootDir);
  if (vendorWasEmpty && !vendorStillEmpty) {
    throw new Error('OQ-WF2-01 violation: --preview must never write files into vendor/');
  }

  const report = {
    mode: 'preview',
    generatedAt: new Date().toISOString(),
    subsetUnicodes: SUBSET_UNICODES,
    budgets: {
      woff2HardBytes: BUDGETS.fontWoff2HardBytes,
      cssHardBytes: BUDGETS.fontCssHardBytes,
    },
    vendorEmpty: vendorStillEmpty,
    browserRendered,
    browserError,
    comparisonSheet: browserRendered
      ? path.relative(rootDir, path.join(previewDir, 'comparison-sheet.png')).split(path.sep).join('/')
      : null,
    candidates: results.map(({ candidate, acquired, calibratedFallback, fit340, fit1080, strips }) => ({
      id: candidate.id,
      rank: candidate.rank,
      recommended: candidate.recommended,
      family: candidate.family,
      weight: candidate.weight,
      mastheadFontStyle: candidate.mastheadFontStyle,
      allCapsSafe: candidate.allCapsSafe,
      license: candidate.license,
      available: acquired.available,
      source: acquired.source,
      networkError: acquired.networkError,
      woff2Bytes: acquired.woff2Bytes,
      woff2Kb: Number((acquired.woff2Bytes / 1024).toFixed(2)),
      woff2Sha256: acquired.woff2Sha256,
      cssBytes: acquired.cssBytes,
      cssKb: Number((acquired.cssBytes / 1024).toFixed(2)),
      withinWoff2Budget: acquired.withinWoff2Budget,
      withinCssBudget: acquired.withinCssBudget,
      fontMetrics: acquired.metrics,
      fallbackOverrides: calibratedFallback,
      fit340,
      fit1080,
      strips,
    })),
  };

  const reportJsonPath = path.join(previewDir, 'preview-report.json');
  fs.writeFileSync(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const mdLines = [
    '# OQ-WF2-01 Masthead Display Font Proof Pack (Wave-1 Preview)',
    '',
    `- **Vendor Status**: \`vendor/\` empty = \`${report.vendorEmpty}\` (strictly untouched prior to Owner sign-off)`,
    `- **Subset Range**: \`${SUBSET_UNICODES}\``,
    `- **Budgets**: \`<= ${(BUDGETS.fontWoff2HardBytes / 1024).toFixed(0)} KB\` WOFF2 / \`<= ${(BUDGETS.fontCssHardBytes / 1024).toFixed(0)} KB\` base64 CSS`,
    `- **Browser Rendered**: \`${report.browserRendered}\`${report.comparisonSheet ? ` (\`${report.comparisonSheet}\`)` : ''}`,
    '',
    '| Rank | Candidate | Style | Source | WOFF2 KB | CSS KB | 340px Fit | Fallback `size-adjust` / `ascent` / `descent` |',
    '|---:|---|---|---|---:|---:|---|---|',
  ];
  for (const c of report.candidates) {
    const fb = c.fallbackOverrides;
    const fit = c.fit340 ? `${c.fit340.fitsSingleLine ? 'PASS' : 'FAIL'} (${c.fit340.textWidthPx}px / ${c.fit340.containerPx}px)` : 'n/a';
    mdLines.push(
      `| ${c.rank}${c.recommended ? ' (Rec.)' : ''} | ${c.family} ${c.weight} | \`${c.mastheadFontStyle}\` | ${c.source} | ${c.woff2Kb.toFixed(2)} | ${c.cssKb.toFixed(2)} | ${fit} | \`${fb.sizeAdjustPct}%\` / \`${fb.ascentOverridePct}%\` / \`${fb.descentOverridePct}%\` |`,
    );
  }
  mdLines.push('');
  fs.writeFileSync(path.join(previewDir, 'preview-report.md'), `${mdLines.join('\n')}\n`, 'utf8');

  return report;
}

export function runFontBundle(candidateId, opts = {}) {
  const candidate = getCandidate(candidateId);
  if (!candidate) {
    const valid = FONT_CANDIDATES.map((c) => c.id).join(', ');
    throw new Error(`Unknown font candidate "${candidateId}". Valid candidates: ${valid}`);
  }

  const rootDir = opts.rootDir || ROOT;
  const artFontsDir = path.join(rootDir, 'art-src', 'fonts');
  const previewDir = opts.previewDir || path.join(artFontsDir, 'preview');
  const sourceDir = opts.sourceDir || (opts.fromPreview ? previewDir : artFontsDir);
  const vendorDir = path.join(rootDir, 'vendor');
  const manifestPath = path.join(rootDir, 'assets', 'manifest.json');

  const srcWoffPath = path.join(sourceDir, candidate.sourceFile);
  const srcOflPath = fs.existsSync(path.join(sourceDir, candidate.licenseFile))
    ? path.join(sourceDir, candidate.licenseFile)
    : path.join(sourceDir, 'OFL.txt');

  if (!fs.existsSync(srcWoffPath)) {
    throw new Error(`Missing subset WOFF2: ${path.relative(rootDir, srcWoffPath)} (run --preview first or supply --from-preview)`);
  }
  if (!fs.existsSync(srcOflPath)) {
    throw new Error(`Missing SIL OFL license file beside ${candidate.sourceFile}`);
  }

  const woff2Buf = fs.readFileSync(srcWoffPath);
  if (!isValidWoff2Buffer(woff2Buf)) {
    throw new Error(`Invalid WOFF2 header in ${candidate.sourceFile}`);
  }
  if (woff2Buf.length > BUDGETS.fontWoff2HardBytes) {
    throw new Error(
      `${candidate.sourceFile} (${woff2Buf.length} B) exceeds ${BUDGETS.fontWoff2HardBytes} B subset cap (CD-WF2-05)`,
    );
  }

  // Pull calibrated fallback overrides from preview-report.json if present, else compute from fontTools.
  let fallbackOverrides = null;
  const previewReportPath = path.join(previewDir, 'preview-report.json');
  if (fs.existsSync(previewReportPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(previewReportPath, 'utf8'));
      const entry = (prev.candidates || []).find((c) => c.id === candidate.id);
      if (entry?.fallbackOverrides?.cssBlock) fallbackOverrides = entry.fallbackOverrides;
    } catch {
      // Ignore malformed preview report and compute directly.
    }
  }
  if (!fallbackOverrides) {
    const metrics = inspectFontMetricsWithFontTools(srcWoffPath);
    fallbackOverrides = computeFallbackMetrics(metrics);
  }

  const css = buildMastheadCss(candidate, woff2Buf, fallbackOverrides);
  const cssBytes = Buffer.byteLength(css, 'utf8');
  if (cssBytes > BUDGETS.fontCssHardBytes) {
    throw new Error(
      `vendor/masthead-font.css (${cssBytes} B) exceeds ${BUDGETS.fontCssHardBytes} B cap (CD-WF3-10)`,
    );
  }

  const oflText = `${normalizeLf(fs.readFileSync(srcOflPath, 'utf8')).trimEnd()}\n`;

  // Verify no raw *.woff2 lurks inside vendor/
  if (fs.existsSync(vendorDir)) {
    for (const entry of fs.readdirSync(vendorDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.woff2')) {
        throw new Error(`CD-WF3-10 violation: raw vendor/${entry.name} is forbidden inside vendor/`);
      }
    }
  }

  let manifestObj = {};
  if (fs.existsSync(manifestPath)) {
    manifestObj = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  }
  manifestObj.mastheadFontStyle = candidate.mastheadFontStyle;
  manifestObj.mastheadFontFamily = candidate.family;
  manifestObj.mastheadFontCss = 'vendor/masthead-font.css';

  const destWoffPath = path.join(artFontsDir, candidate.sourceFile);
  const destOflArtPath = path.join(artFontsDir, 'OFL.txt');
  const outCssPath = path.join(vendorDir, 'masthead-font.css');
  const outOflPath = path.join(vendorDir, 'OFL.txt');

  if (!opts.dryRun) {
    fs.mkdirSync(artFontsDir, { recursive: true });
    fs.mkdirSync(vendorDir, { recursive: true });
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    if (path.resolve(srcWoffPath) !== path.resolve(destWoffPath)) {
      fs.copyFileSync(srcWoffPath, destWoffPath);
    }
    fs.writeFileSync(destOflArtPath, oflText, 'utf8');
    fs.writeFileSync(outCssPath, css, 'utf8');
    fs.writeFileSync(outOflPath, oflText, 'utf8');
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifestObj, null, 2)}\n`, 'utf8');
  }

  return {
    ok: true,
    mode: 'bundle',
    candidateId: candidate.id,
    family: candidate.family,
    mastheadFontStyle: candidate.mastheadFontStyle,
    woff2Bytes: woff2Buf.length,
    woff2Sha256: crypto.createHash('sha256').update(woff2Buf).digest('hex'),
    cssBytes,
    outputCss: 'vendor/masthead-font.css',
    outputLicense: 'vendor/OFL.txt',
    manifestPath: 'assets/manifest.json',
    fallbackOverrides,
  };
}

export function runMultiFamilyFontBundle(opts = {}) {
  const rootDir = opts.rootDir || ROOT;
  const artFontsDir = path.join(rootDir, 'art-src', 'fonts');
  const bundleSpecPath = opts.bundleSpecPath || path.join(artFontsDir, 'bundle.json');
  const vendorDir = path.join(rootDir, 'vendor');
  const manifestPath = path.join(rootDir, 'assets', 'manifest.json');

  if (!fs.existsSync(bundleSpecPath)) {
    throw new Error(`Missing multi-family font manifest: ${path.relative(rootDir, bundleSpecPath)}`);
  }
  const spec = JSON.parse(fs.readFileSync(bundleSpecPath, 'utf8'));
  const faces = Array.isArray(spec.faces) ? spec.faces : [];
  if (faces.length === 0) {
    throw new Error('art-src/fonts/bundle.json declares zero font faces');
  }

  // Verify no raw *.woff2 lurks inside vendor/
  if (fs.existsSync(vendorDir)) {
    for (const entry of fs.readdirSync(vendorDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.woff2')) {
        throw new Error(`CD-WF3-10 violation: raw vendor/${entry.name} is forbidden inside vendor/`);
      }
    }
  }

  const lines = [
    '/* Central Avenue Sudoku (hsg-sudoku) — Bundled SIL OFL 1.1 Editorial Font Suite',
    ` * Decision: ${spec.decision || 'OQ-WF6-R3-02'} | Families: ${[...new Set(faces.map((f) => f.family))].join(', ')}`,
    ' * Built deterministically by tools/build-font.mjs from art-src/fonts/bundle.json (0 external URLs).',
    ' */',
  ];

  if (spec.fallback) {
    const fb = spec.fallback;
    const localSrc = (fb.local || []).map((n) => `local('${n}')`).join(', ');
    lines.push(
      `@font-face {`,
      `  font-family: '${fb.family || FALLBACK_FONT_FAMILY}';`,
      `  src: ${localSrc};`,
      `  font-weight: ${fb.weight || 700};`,
      `  font-style: ${fb.style || 'normal'};`,
      `  size-adjust: ${fb.sizeAdjust || '92.2%'};`,
      `  ascent-override: ${fb.ascentOverride || '104.5%'};`,
      `  descent-override: ${fb.descentOverride || '27.8%'};`,
      `  line-gap-override: ${fb.lineGapOverride || '0%'};`,
      `}`,
    );
  }

  let totalWoff2Bytes = 0;
  const builtFaces = [];
  for (const face of faces) {
    const woffPath = path.join(artFontsDir, face.file);
    if (!fs.existsSync(woffPath)) {
      throw new Error(`Missing bundled WOFF2 input: ${path.relative(rootDir, woffPath)}`);
    }
    const buf = fs.readFileSync(woffPath);
    if (!isValidWoff2Buffer(buf)) {
      throw new Error(`Invalid WOFF2 header in ${face.file}`);
    }
    if (buf.length > BUDGETS.fontWoff2HardBytes) {
      throw new Error(`${face.file} (${buf.length} B) exceeds ${BUDGETS.fontWoff2HardBytes} B per-face subset cap`);
    }
    totalWoff2Bytes += buf.length;
    const b64 = buf.toString('base64');
    lines.push(
      `@font-face {`,
      `  font-family: '${face.family}';`,
      `  font-style: ${face.style || 'normal'};`,
      `  font-weight: ${face.weight || 400};`,
      `  font-display: ${face.display || 'swap'};`,
      `  src: url(data:font/woff2;base64,${b64}) format('woff2');`,
      `}`,
    );
    builtFaces.push({
      id: face.id,
      family: face.family,
      weight: face.weight,
      style: face.style || 'normal',
      woff2Bytes: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16),
    });
  }

  const css = `${lines.join('\n')}\n`;
  const cssBytes = Buffer.byteLength(css, 'utf8');
  if (cssBytes > BUDGETS.fontCssHardBytes) {
    throw new Error(
      `vendor/masthead-font.css (${cssBytes} B) exceeds ${BUDGETS.fontCssHardBytes} B cap (CD-WF3-10 / OQ-WF6-R3-02)`,
    );
  }

  // Assemble combined SIL OFL 1.1 license notice covering every bundled family.
  const licenseChunks = [];
  for (const lic of spec.licenses || []) {
    const lp = path.join(artFontsDir, lic.file);
    if (!fs.existsSync(lp)) {
      throw new Error(`Missing SIL OFL license file: ${path.relative(rootDir, lp)}`);
    }
    const body = normalizeLf(fs.readFileSync(lp, 'utf8')).trim();
    licenseChunks.push(`========================================================================\n${lic.family} — SIL Open Font License 1.1\n========================================================================\n\n${body}`);
  }
  if (licenseChunks.length === 0) {
    throw new Error('art-src/fonts/bundle.json must list SIL OFL 1.1 license files');
  }
  const combinedOfl = `${licenseChunks.join('\n\n')}\n`;

  let manifestObj = {};
  if (fs.existsSync(manifestPath)) {
    manifestObj = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  }
  manifestObj.mastheadFontStyle = spec.mastheadFontStyle || 'hybrid';
  manifestObj.mastheadFontFamily = spec.mastheadFontFamily || 'Grenze Gotisch';
  manifestObj.mastheadFontCss = spec.mastheadFontCss || 'vendor/masthead-font.css';
  manifestObj.bundledFonts = builtFaces.map((f) => `${f.family} ${f.weight}${f.style === 'italic' ? 'i' : ''}`);

  const outCssPath = path.join(vendorDir, 'masthead-font.css');
  const outOflPath = path.join(vendorDir, 'OFL.txt');
  const artOflPath = path.join(artFontsDir, 'OFL.txt');

  if (!opts.dryRun) {
    fs.mkdirSync(vendorDir, { recursive: true });
    fs.writeFileSync(outCssPath, css, 'utf8');
    fs.writeFileSync(outOflPath, combinedOfl, 'utf8');
    fs.writeFileSync(artOflPath, combinedOfl, 'utf8');
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifestObj, null, 2)}\n`, 'utf8');
  }

  return {
    ok: true,
    mode: 'multi-bundle',
    faces: builtFaces,
    totalWoff2Bytes,
    cssBytes,
    outputCss: 'vendor/masthead-font.css',
    outputLicense: 'vendor/OFL.txt',
    manifestPath: 'assets/manifest.json',
    mastheadFontStyle: manifestObj.mastheadFontStyle,
  };
}

function parseCliArgs(argv) {
  const args = { mode: null, candidateId: null, single: false, refresh: false, offline: false, noRender: false, fromPreview: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--preview') args.mode = 'preview';
    else if (a === '--bundle') {
      args.mode = 'bundle';
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args.candidateId = next;
        i++;
      }
    } else if (a === '--single') args.single = true;
    else if (a === '--refresh') args.refresh = true;
    else if (a === '--offline') args.offline = true;
    else if (a === '--no-render') args.noRender = true;
    else if (a === '--from-preview') args.fromPreview = true;
    else if (a === '--dry-run') args.dryRun = true;
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  const multiManifestPath = path.join(ROOT, 'art-src', 'fonts', 'bundle.json');
  if (args.mode === 'preview') {
    const rep = await runFontPreview({
      refresh: args.refresh,
      offline: args.offline,
      noRender: args.noRender,
    });
    console.log(`OK build-font --preview (vendorEmpty=${rep.vendorEmpty}, browserRendered=${rep.browserRendered})`);
    for (const c of rep.candidates) {
      const fb = c.fallbackOverrides;
      const fit = c.fit340 ? `340px=${c.fit340.fitsSingleLine ? 'PASS' : 'OVERFLOW'}(${c.fit340.textWidthPx}px/${c.fit340.containerPx}px)` : '340px=n/a';
      console.log(
        `  #${c.rank} ${c.id} [${c.mastheadFontStyle}] ${c.source}: ` +
        `woff2=${c.woff2Kb} KB (${c.withinWoff2Budget ? 'ok' : 'OVER'}), ` +
        `css=${c.cssKb} KB (${c.withinCssBudget ? 'ok' : 'OVER'}), ${fit}, ` +
        `size-adjust=${fb.sizeAdjustPct}%`,
      );
    }
    const overBudget = rep.candidates.filter((c) => c.available && (!c.withinWoff2Budget || !c.withinCssBudget));
    if (overBudget.length > 0) {
      console.error(`FAIL: candidate(s) exceeded font size budget: ${overBudget.map((c) => c.id).join(', ')}`);
      process.exit(1);
    }
  } else if (
    (args.mode === null || args.mode === 'bundle') &&
    !args.single &&
    fs.existsSync(multiManifestPath) &&
    (!args.candidateId || args.candidateId === 'all' || args.candidateId === 'manifest' || args.candidateId === 'grenze-gotisch')
  ) {
    const res = runMultiFamilyFontBundle({ dryRun: args.dryRun });
    console.log(
      `OK build-font (multi-family): ${res.faces.length} faces -> ${res.outputCss} ` +
      `(${(res.cssBytes / 1024).toFixed(2)} KB / ${(BUDGETS.fontCssHardBytes / 1024).toFixed(0)} KB), ` +
      `woff2=${(res.totalWoff2Bytes / 1024).toFixed(2)} KB, manifest.mastheadFontStyle="${res.mastheadFontStyle}"`,
    );
  } else if (args.mode === 'bundle') {
    if (!args.candidateId) {
      console.error('Usage: node tools/build-font.mjs --bundle <all|grenze-gotisch|germania-one|unifraktur-maguntia> [--single] [--from-preview] [--dry-run]');
      process.exit(1);
    }
    const res = runFontBundle(args.candidateId, { fromPreview: args.fromPreview, dryRun: args.dryRun });
    console.log(
      `OK build-font --bundle ${res.candidateId}: ${res.outputCss} (${(res.cssBytes / 1024).toFixed(2)} KB / ${(BUDGETS.fontCssHardBytes / 1024).toFixed(0)} KB), ` +
      `woff2=${(res.woff2Bytes / 1024).toFixed(2)} KB, manifest.mastheadFontStyle="${res.mastheadFontStyle}"`,
    );
  } else {
    console.error('Usage:\n  node tools/build-font.mjs [--dry-run]\n  node tools/build-font.mjs --preview [--refresh] [--offline] [--no-render]\n  node tools/build-font.mjs --bundle <all|grenze-gotisch|germania-one|unifraktur-maguntia> [--single] [--from-preview] [--dry-run]');
    process.exit(1);
  }
}
