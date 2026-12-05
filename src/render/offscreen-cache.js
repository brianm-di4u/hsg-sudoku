// Layer 3: Offscreen material micro-caches for Central Avenue Sudoku (hsg-sudoku).
// Holds ONLY tiny material micro-caches (zero full-board buffers):
//   - M-01 Seamless toroidal 256x256 rag-fiber noise tile (hybrid bipolar CVD grain; 0.0 on Day hint_dim)
//   - M-02 3x64x64 binary single-pass non-numeral SmudgeDecalAtlas (<= 55% Zone C, 48 KB VRAM)
//   - M-04 18-glyph DPR-snapped open-bowl 3x3 micro-note strip (9 digits x 2 variants)
//   - M-08 24x24@dpr cropped fixed-grip ~42-deg cedar pencil-nib sprite (<= 20 KB VRAM, 0 shadowBlur)
//   - Optical Given serif vertical centering cache (< 0.3 ms, 0 B atlas VRAM)
// Strictly imports Layer <= 3 modules only (downward-only acyclic DAG, inline.mjs safe).

import {
  MATERIAL_CONFIG,
  getPalette,
} from '../core/config.js';
import { createRng, fnv1a32 } from '../core/prng.js';
import {
  NOTE_MICRO_SKELETONS,
  NOTE_VARIANT_COUNT,
  computeNoteSlotRect,
} from './glyph-rigs.js';

export const NIB_GRIP_ANGLE_DEG = 42;
export const NIB_GRIP_ANGLE_RAD = (NIB_GRIP_ANGLE_DEG * Math.PI) / 180;
export const NIB_BASE_CSS_PX = 24;
export const NIB_MAX_PIXEL_SIDE = 70; // 70*70*4 = 19,600 B <= 20 KB VRAM ceiling
export const GIVEN_SERIF_STACK = "'Old Standard TT', 'Georgia', 'Times New Roman', serif";

function defaultCreateCanvas(width, height) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  throw new Error('offscreen-cache requires document.createElement or opts.createCanvas');
}

export function evictCanvas(canvas) {
  if (!canvas) return false;
  canvas.width = 0;
  canvas.height = 0;
  return true;
}

export function estimateCanvasBytes(canvas) {
  if (!canvas) return 0;
  const w = Math.max(0, Number(canvas.width) || 0);
  const h = Math.max(0, Number(canvas.height) || 0);
  return w * h * 4;
}

// M-01: 8 dihedral box turns x prime-coprime offsets masked cleanly under 3x3 box dividers.
export function getBoxGrainTransform(boxIdx) {
  const b = ((boxIdx | 0) % 9 + 9) % 9;
  const dihedral = b % 8;
  return {
    dx: (b * 29) % 70,
    dy: (b * 43) % 70,
    dihedral,
    rot90: dihedral & 3,
    flipX: (dihedral & 4) !== 0,
  };
}

// Hybrid two-tier CVD grain alpha (CD-WF3-03, W6-S4-03):
// Daylight hint_dim (#EAE0CA) strictly uses 0.000; High-Contrast interior board uses 0.000.
export function getSurfaceGrainAlpha(surfaceKey, theme, highContrast = false) {
  if (highContrast && surfaceKey !== 'sheet_bg') {
    return MATERIAL_CONFIG.highContrastBoardGrainAlpha; // 0.0
  }
  if (theme === 'night_lamp') {
    return surfaceKey === 'sheet_bg'
      ? MATERIAL_CONFIG.marginGrainAlphaNight
      : MATERIAL_CONFIG.boardGrainAlphaNight;
  }
  if (surfaceKey === 'cell_hint_dim') return MATERIAL_CONFIG.hintDimGrainAlphaDay; // 0.0
  if (surfaceKey === 'sheet_bg') return MATERIAL_CONFIG.marginGrainAlphaDay;
  return MATERIAL_CONFIG.boardGrainAlphaDay;
}

// Deterministic M-02 smudge placement style: 96+ unique abrasions via variant x 16 angles x mirror x scale.
export function getSmudgeStyle(puzzleInstanceId, cellIdx) {
  const h = fnv1a32(`${puzzleInstanceId || 'issue'}|smudge|${cellIdx}`);
  const variant = h % MATERIAL_CONFIG.smudgeDecalVariants;
  const angleIdx = (h >>> 4) & 15;
  const angleRad = (angleIdx / 16) * Math.PI * 2;
  const flipX = ((h >>> 8) & 1) === 1 ? -1 : 1;
  const scaleX = 0.88 + (((h >>> 9) & 0x3f) / 63) * 0.22;
  const scaleY = 0.86 + (((h >>> 15) & 0x3f) / 63) * 0.22;
  const offsetX = ((((h >>> 21) & 0x1f) / 31) - 0.5) * 0.06;
  const offsetY = ((((h >>> 26) & 0x1f) / 31) - 0.5) * 0.06;
  return { variant, angleIdx, angleRad, flipX, scaleX, scaleY, offsetX, offsetY };
}

// M-01: Toroidal 256x256 zero-mean warm 1924 cotton-rag laid paper tile
// (multi-scale laid wire/chain weave + curved cellulose fibers + archival micro-tooth;
// drawn strictly at surface globalAlpha <= 0.008 so 544/544 Machado CVD pairs stay >= 4.5:1).
export function buildRagFiberTile(createCanvas, theme = 'daylight') {
  const size = MATERIAL_CONFIG.grainTileSizePx; // 256
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const isNight = theme === 'night_lamp';
  const rng = createRng(`hsg-sudoku|m01|rag-fiber|${theme}`);
  if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const total = size * size;
    const field = new Float32Array(total);
    const twoPi = Math.PI * 2;

    // Scale 1: Toroidal laid-paper wire/chain weave + low-frequency cotton-pulp cloud
    const pWire = rng.next() * twoPi;
    const pChain = rng.next() * twoPi;
    const pCloudA = rng.next() * twoPi;
    const pCloudB = rng.next() * twoPi;
    for (let y = 0; y < size; y++) {
      const ny = (y / size) * twoPi;
      const laidWire = Math.sin(ny * 16 + pWire) * 0.14;
      const cloudY = Math.sin(ny * 2 + pCloudA) * 0.11;
      const rowOff = y * size;
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * twoPi;
        const laidChain = Math.cos(nx * 4 + pChain) * 0.08;
        const pulpCloud = cloudY * Math.cos(nx * 2 + pCloudB) + Math.sin((nx + ny) * 3 + pCloudA) * 0.09;
        // Scale 3: Fine cotton micro-tooth speckle
        const tooth = (rng.next() * 2 - 1) * 0.44;
        field[rowOff + x] = laidWire + laidChain + pulpCloud + tooth;
      }
    }

    // Scale 2: Wrap-around toroidal gently curved cotton/linen cellulose fibers
    for (let f = 0; f < 520; f++) {
      const x0 = rng.next() * size;
      const y0 = rng.next() * size;
      const horiz = rng.next() < 0.70;
      const angle = horiz
        ? (rng.next() - 0.5) * 0.28
        : Math.PI * 0.5 + (rng.next() - 0.5) * 0.34;
      const len = 9 + rng.next() * 24;
      const bend = (rng.next() - 0.5) * 1.9;
      const sign = (f & 1) === 0 ? 1 : -1;
      const amp = (0.38 + rng.next() * 0.48) * sign;
      const steps = Math.ceil(len);
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const nx = -dy;
      const ny = dx;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const taper = Math.sin(u * Math.PI);
        const arcOff = taper * bend;
        const px = ((Math.round(x0 + dx * s + nx * arcOff) % size) + size) % size;
        const py = ((Math.round(y0 + dy * s + ny * arcOff) % size) + size) % size;
        const idx = py * size + px;
        field[idx] = Math.max(-1, Math.min(1, field[idx] + amp * taper));
      }
    }

    // Subtle zero-mean archival cotton-rag pin flecks (warm umber / warm parchment micro-specks)
    for (let k = 0; k < 48; k++) {
      const fx = Math.floor(rng.next() * size);
      const fy = Math.floor(rng.next() * size);
      const val = (k & 1) === 0 ? -0.92 : 0.88;
      field[fy * size + fx] = val;
    }

    // Remove residual mean so net surface luminance delta stays centered at 0.0
    let sum = 0;
    for (let i = 0; i < total; i++) sum += field[i];
    const mean = sum / total;

    // Warm archival cotton-rag tones strictly inside [0..255] (bounded inside worst-case black/white CVD envelope)
    const hiRgb = isNight ? [242, 224, 194] : [255, 250, 238];
    const loRgb = isNight ? [18, 13, 9] : [56, 44, 30];

    for (let i = 0; i < total; i++) {
      const v = Math.max(-1, Math.min(1, field[i] - mean));
      const p = i * 4;
      const rgb = v >= 0 ? hiRgb : loRgb;
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
      data[p + 3] = Math.min(255, Math.round(Math.abs(v) * 255));
    }
    ctx.putImageData(img, 0, 0);
  } else {
    // Fallback for lightweight mock 2D contexts without ImageData
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = isNight ? 'rgba(242,224,194,0.5)' : 'rgba(56,44,30,0.5)';
    for (let i = 0; i < 12; i++) {
      const x = Math.floor(rng.next() * (size - 16));
      const y = Math.floor(rng.next() * (size - 2));
      ctx.fillRect(x, y, 16, 1);
    }
  }
  return canvas;
}

// M-02: 3x64x64 non-numeral abstract rubber-eraser abrasion strip (strictly <= 55% Zone C, 48 KB VRAM).
// Calibrated so single-pass binary smudgeState: 0|1 stays <= 7.02% dY Day / <= 6.43 L* Night (CD-WF3-03).
export function buildSmudgeDecalAtlas(createCanvas, theme = 'daylight') {
  const variants = MATERIAL_CONFIG.smudgeDecalVariants; // 3
  const tile = MATERIAL_CONFIG.smudgeDecalSizePx; // 64
  const width = variants * tile;
  const height = tile;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const isNight = theme === 'night_lamp';
  // Daylight darkens cream toward #F3ECE0 (subtle warm graphite-gum sheen); Night lifts #231F1B toward #312B25.
  const baseRgb = isNight ? [196, 178, 158] : [92, 80, 66];
  const peakAlpha = isNight ? 0.105 : 0.088;

  if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
    const img = ctx.createImageData(width, height);
    const data = img.data;
    const half = tile * 0.5;
    const maxR = half * 0.88;

    for (let v = 0; v < variants; v++) {
      const rng = createRng(`hsg-sudoku|m02|smudge|${theme}|v${v}`);
      // Generate 5 soft overlapping diagonal rubber-rub lobes (strictly abstract non-numeral cloud)
      const lobes = [];
      for (let l = 0; l < 5; l++) {
        lobes.push({
          cx: half + (rng.next() - 0.5) * 14,
          cy: half + (rng.next() - 0.5) * 14,
          rx: 11 + rng.next() * 11,
          ry: 6 + rng.next() * 7,
          ang: -0.61 + (rng.next() - 0.5) * 0.45, // ~ -35 deg rub axis
          w: 0.45 + rng.next() * 0.45,
        });
      }

      for (let y = 0; y < tile; y++) {
        for (let x = 0; x < tile; x++) {
          const dxC = x - half;
          const dyC = y - half;
          const radial = Math.hypot(dxC, dyC) / maxR;
          if (radial >= 1.0) continue;
          const edgeFade = (1 - radial * radial);
          const smoothFade = edgeFade * edgeFade;

          let acc = 0;
          for (let l = 0; l < lobes.length; l++) {
            const lb = lobes[l];
            const ox = x - lb.cx;
            const oy = y - lb.cy;
            const ca = Math.cos(lb.ang);
            const sa = Math.sin(lb.ang);
            const rx = (ox * ca + oy * sa) / lb.rx;
            const ry = (-ox * sa + oy * ca) / lb.ry;
            const d2 = rx * rx + ry * ry;
            if (d2 < 1.0) acc += (1 - d2) * lb.w;
          }

          // Fine matte dry-paper tooth stipple
          const grain = 0.72 + rng.next() * 0.28;
          const density = Math.min(1, acc * 0.65) * smoothFade * grain;
          const a = Math.round(density * peakAlpha * 255);
          const p = (y * width + (v * tile + x)) * 4;
          data[p] = baseRgb[0];
          data[p + 1] = baseRgb[1];
          data[p + 2] = baseRgb[2];
          data[p + 3] = a;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  } else {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = `rgba(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]},${peakAlpha})`;
    for (let v = 0; v < variants; v++) {
      ctx.beginPath();
      ctx.arc(v * tile + tile * 0.5, tile * 0.5, tile * 0.36, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvas;
}

// Compute effective 3x3 micro-note stroke width (W6-S4-03 / CD-WF6-04):
// High-Contrast +0.20px stroke boost is gated strictly to c >= 38px (0.0px on 33-37px cells).
export function resolveMicroNoteStrokeWidth(radial, opts = {}) {
  const base = radial.noteStrokeW;
  const hcBoost = opts.highContrast ? radial.hcNoteBoost : 0;
  return base + hcBoost + (Number(opts.extraStrokePx) || 0);
}

// M-04: 18-glyph DPR-snapped 3x3 micro-note strip (9 digits x 2 variants, zero edge tooth).
export function buildMicroNoteStrip(createCanvas, metrics, theme = 'daylight', opts = {}) {
  const radial = metrics.radial;
  const dpr = metrics.effectiveDpr || 1;
  const pal = getPalette(theme);
  const slotCss = Math.ceil(radial.slotWidth);
  const slotPx = Math.max(12, Math.ceil(slotCss * dpr));
  const totalGlyphs = 9 * NOTE_VARIANT_COUNT; // 18
  const canvas = createCanvas(slotPx * totalGlyphs, slotPx);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, slotCss, slotPx, glyphStrokeW: radial.noteStrokeW };

  const noteColor = opts.noteColor || (opts.highContrast ? pal.highContrast.notes_3x3 : pal.foregrounds.notes_3x3);
  const strokeW = resolveMicroNoteStrokeWidth(radial, opts);
  const allowCant = metrics.cellCss >= 48;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.strokeStyle = noteColor;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const baseRect = computeNoteSlotRect(0, 0, radial, 1);
  const padX = (slotCss - baseRect.width) * 0.5;
  const padY = (slotCss - baseRect.height) * 0.5;

  for (let d = 1; d <= 9; d++) {
    for (let v = 0; v < NOTE_VARIANT_COUNT; v++) {
      const idx = (d - 1) * NOTE_VARIANT_COUNT + v;
      const ox = idx * slotCss;
      const strokes = NOTE_MICRO_SKELETONS[d][v];

      ctx.save();
      if (allowCant && v === 1) {
        const cx = ox + slotCss * 0.5;
        const cy = slotCss * 0.5;
        const cantRad = ((d % 2 === 0 ? 1.2 : -1.2) * Math.PI) / 180;
        ctx.translate(cx, cy);
        ctx.rotate(cantRad);
        ctx.translate(-cx, -cy);
      }

      for (let s = 0; s < strokes.length; s++) {
        const poly = strokes[s];
        ctx.beginPath();
        for (let i = 0; i < poly.length; i += 2) {
          const px = ox + padX + poly[i] * baseRect.width;
          const py = padY + poly[i + 1] * baseRect.height;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.restore();

  return {
    canvas,
    slotCss,
    slotPx,
    glyphStrokeW: strokeW,
    noteColor,
    glyphCount: totalGlyphs,
  };
}

// M-08: 24x24@dpr cropped fixed-grip ~42-deg cedar pencil-nib sprite (<= 20 KB VRAM, 0 shadowBlur).
// Contact tip anchors at local (0, sizeCss), expanding strictly into upper-right (+x, -y).
export function buildPencilNibSprite(createCanvas, effectiveDpr = 1, theme = 'daylight') {
  const safeDpr = Number.isFinite(effectiveDpr) && effectiveDpr > 0 ? effectiveDpr : 1;
  const pxSide = Math.max(24, Math.min(NIB_MAX_PIXEL_SIDE, Math.round(NIB_BASE_CSS_PX * safeDpr)));
  const scale = pxSide / NIB_BASE_CSS_PX;
  const canvas = createCanvas(pxSide, pxSide);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      canvas,
      cssSize: NIB_BASE_CSS_PX,
      pixelSize: pxSide,
      tipX: 0,
      tipY: NIB_BASE_CSS_PX,
      gripAngleDeg: NIB_GRIP_ANGLE_DEG,
    };
  }

  const isNight = theme === 'night_lamp';
  const graphiteColor = isNight ? '#C0D2EC' : '#2B3F66';
  const cedarLight = isNight ? '#B89B76' : '#DFC7A0';
  const cedarShade = isNight ? '#8D7250' : '#B8996E';
  const outline = isNight ? '#E8DCC8' : '#2A2420';

  ctx.save();
  ctx.scale(scale, scale);
  // Anchor tip at (1, 23) and rotate -42 deg into upper-right (+x, -y)
  ctx.translate(1.0, NIB_BASE_CSS_PX - 1.0);
  ctx.rotate(-NIB_GRIP_ANGLE_RAD);

  // Shaved cedar collar (65% of cone: x in [7.2 .. 22.0])
  ctx.fillStyle = cedarLight;
  ctx.beginPath();
  ctx.moveTo(7.2, -1.65);
  ctx.lineTo(22.0, -4.6);
  ctx.lineTo(22.0, 4.6);
  ctx.lineTo(7.2, 1.65);
  ctx.closePath();
  ctx.fill();

  // Matte lower facet shadow along cedar collar (dry matte, 0 specular)
  ctx.fillStyle = cedarShade;
  ctx.beginPath();
  ctx.moveTo(7.2, 0.2);
  ctx.lineTo(22.0, 0.6);
  ctx.lineTo(22.0, 4.6);
  ctx.lineTo(7.2, 1.65);
  ctx.closePath();
  ctx.fill();

  // Dark #2 graphite cone tip (35% of cone: x in [0 .. 7.6])
  ctx.fillStyle = graphiteColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(7.6, -1.75);
  ctx.lineTo(7.6, 1.75);
  ctx.closePath();
  ctx.fill();

  // Crisp dry-ink contour along cone edges
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.85;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(22.0, -4.6);
  ctx.lineTo(0, 0);
  ctx.lineTo(22.0, 4.6);
  ctx.stroke();

  ctx.restore();

  return {
    canvas,
    cssSize: NIB_BASE_CSS_PX,
    pixelSize: pxSide,
    tipX: 1.0,
    tipY: NIB_BASE_CSS_PX - 1.0,
    gripAngleDeg: NIB_GRIP_ANGLE_DEG,
  };
}

// WF-3 Section 1A Actor 1: < 0.3 ms optical Given centering via TextMetrics + 64x64 pixel-bbox fallback.
export function measureOpticalGivenOffset(createCanvas, cellCss) {
  const fontPx = Math.round(0.64 * cellCss);
  const font = `700 ${fontPx}px ${GIVEN_SERIF_STACK}`;
  let yOffsetPx = 0.02 * cellCss;
  let method = 'fallback_ratio';

  try {
    const probe = createCanvas(64, 64);
    const pctx = probe.getContext('2d');
    if (pctx) {
      pctx.font = font;
      pctx.textAlign = 'center';
      pctx.textBaseline = 'middle';
      if (typeof pctx.measureText === 'function') {
        const tm = pctx.measureText('08');
        if (
          tm &&
          Number.isFinite(tm.actualBoundingBoxAscent) &&
          Number.isFinite(tm.actualBoundingBoxDescent) &&
          (tm.actualBoundingBoxAscent + tm.actualBoundingBoxDescent) > 0
        ) {
          yOffsetPx = (tm.actualBoundingBoxAscent - tm.actualBoundingBoxDescent) * 0.5;
          method = 'text_metrics';
        }
      }
      if (method === 'fallback_ratio' && typeof pctx.getImageData === 'function') {
        pctx.clearRect(0, 0, 64, 64);
        pctx.fillStyle = '#1E1A17';
        pctx.fillText('8', 32, 32);
        const data = pctx.getImageData(0, 0, 64, 64).data;
        let minY = 64;
        let maxY = -1;
        for (let y = 0; y < 64; y++) {
          for (let x = 0; x < 64; x++) {
            if (data[(y * 64 + x) * 4 + 3] > 32) {
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxY >= minY) {
          const midY = (minY + maxY) * 0.5;
          yOffsetPx = 32 - midY;
          method = 'pixel_bbox';
        }
      }
    }
    evictCanvas(probe);
  } catch {
    // Keep safe ratio fallback if canvas unavailable
  }

  // Clamp optical vertical shift strictly to sane bounds (<= 10% cellCss)
  const clampLim = Math.max(2, cellCss * 0.1);
  yOffsetPx = Math.max(-clampLim, Math.min(clampLim, yOffsetPx));
  return { font, fontPx, yOffsetPx, method };
}

// Unified L3 material micro-cache manager (0 full-board canvases; explicit Safari w=h=0 eviction).
export function createOffscreenCaches(options = {}) {
  const createCanvas = typeof options.createCanvas === 'function' ? options.createCanvas : defaultCreateCanvas;

  let ragTile = null;
  let ragKey = '';
  let smudgeAtlas = null;
  let smudgeKey = '';
  let microStrip = null;
  let microKey = '';
  let nibSprite = null;
  let nibKey = '';
  let opticalGiven = null;
  let opticalKey = '';

  let evictionCount = 0;
  let microRebuildCount = 0;

  // W6-S6-02: Zero-GC single-cell dirty invalidation tracker (avoids redundant 81-cell rebuilds)
  const dirtyFlags = new Uint8Array(81);
  let dirtyCount = 0;
  let fullBoardDirty = true;

  function markCellDirty(cell) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= 81) return false;
    if (dirtyFlags[cell] === 0) {
      dirtyFlags[cell] = 1;
      dirtyCount++;
    }
    return true;
  }

  function markCellsDirty(cells) {
    if (!cells) return 0;
    let added = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (Number.isInteger(c) && c >= 0 && c < 81 && dirtyFlags[c] === 0) {
        dirtyFlags[c] = 1;
        dirtyCount++;
        added++;
      }
    }
    return added;
  }

  function markAllDirty() {
    fullBoardDirty = true;
    dirtyFlags.fill(0);
    dirtyCount = 0;
  }

  function clearDirty() {
    fullBoardDirty = false;
    dirtyFlags.fill(0);
    dirtyCount = 0;
  }

  function hasDirtyCells() {
    return fullBoardDirty || dirtyCount > 0;
  }

  function isFullBoardDirty() {
    return fullBoardDirty;
  }

  function consumeDirtyCells(out = []) {
    if (fullBoardDirty) {
      clearDirty();
      return null;
    }
    out.length = 0;
    if (dirtyCount === 0) return out;
    for (let i = 0; i < 81; i++) {
      if (dirtyFlags[i] !== 0) {
        dirtyFlags[i] = 0;
        out.push(i);
      }
    }
    dirtyCount = 0;
    return out;
  }

  function invalidateOpticalGiven() {
    opticalKey = '';
    opticalGiven = null;
  }

  function safeEvict(canvas) {
    if (canvas && evictCanvas(canvas)) evictionCount++;
  }

  function sync({ metrics, theme = 'daylight', highContrast = false, noteColor = null, extraNoteStrokePx = 0 }) {
    if (!metrics) return getState();
    const dpr = metrics.effectiveDpr || 1;
    const pal = getPalette(theme);
    const resolvedNoteColor = noteColor || (highContrast ? pal.highContrast.notes_3x3 : pal.foregrounds.notes_3x3);

    const nextRagKey = `${theme}`;
    if (nextRagKey !== ragKey || !ragTile) {
      safeEvict(ragTile);
      ragTile = buildRagFiberTile(createCanvas, theme);
      ragKey = nextRagKey;
    }

    const nextSmudgeKey = `${theme}`;
    if (nextSmudgeKey !== smudgeKey || !smudgeAtlas) {
      safeEvict(smudgeAtlas);
      smudgeAtlas = buildSmudgeDecalAtlas(createCanvas, theme);
      smudgeKey = nextSmudgeKey;
    }

    const nextMicroKey = `${metrics.cellCss}|${dpr}|${theme}|${highContrast ? 1 : 0}|${resolvedNoteColor}|${extraNoteStrokePx}`;
    if (nextMicroKey !== microKey || !microStrip) {
      if (microStrip) safeEvict(microStrip.canvas);
      microStrip = buildMicroNoteStrip(createCanvas, metrics, theme, {
        highContrast,
        noteColor: resolvedNoteColor,
        extraStrokePx: extraNoteStrokePx,
      });
      microKey = nextMicroKey;
      microRebuildCount++;
    }

    const nextNibKey = `${dpr}|${theme}`;
    if (nextNibKey !== nibKey || !nibSprite) {
      if (nibSprite) safeEvict(nibSprite.canvas);
      nibSprite = buildPencilNibSprite(createCanvas, dpr, theme);
      nibKey = nextNibKey;
    }

    const nextOptKey = `${metrics.cellCss}`;
    if (nextOptKey !== opticalKey || !opticalGiven) {
      opticalGiven = measureOpticalGivenOffset(createCanvas, metrics.cellCss);
      opticalKey = nextOptKey;
    }

    return getState();
  }

  function getMetrics() {
    const ragTileBytes = estimateCanvasBytes(ragTile);
    const smudgeAtlasBytes = estimateCanvasBytes(smudgeAtlas);
    const microAtlasBytes = microStrip ? estimateCanvasBytes(microStrip.canvas) : 0;
    const nibSpriteBytes = nibSprite ? estimateCanvasBytes(nibSprite.canvas) : 0;
    return {
      ragTileBytes,
      smudgeAtlasBytes,
      microAtlasBytes,
      nibSpriteBytes,
      totalMaterialBytes: ragTileBytes + smudgeAtlasBytes + microAtlasBytes + nibSpriteBytes,
      evictionCount,
      microRebuildCount,
    };
  }

  function getState() {
    return {
      ragTile,
      smudgeAtlas,
      microStrip,
      nibSprite,
      opticalGiven,
      metrics: getMetrics(),
    };
  }

  function dispose() {
    safeEvict(ragTile);
    safeEvict(smudgeAtlas);
    if (microStrip) safeEvict(microStrip.canvas);
    if (nibSprite) safeEvict(nibSprite.canvas);
    ragTile = null;
    smudgeAtlas = null;
    microStrip = null;
    nibSprite = null;
    opticalGiven = null;
    ragKey = '';
    smudgeKey = '';
    microKey = '';
    nibKey = '';
    opticalKey = '';
    markAllDirty();
  }

  return {
    sync,
    getState,
    getMetrics,
    markCellDirty,
    markCellsDirty,
    markAllDirty,
    clearDirty,
    hasDirtyCells,
    isFullBoardDirty,
    consumeDirtyCells,
    invalidateOpticalGiven,
    dispose,
  };
}
