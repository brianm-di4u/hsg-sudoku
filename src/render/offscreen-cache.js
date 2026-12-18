// Layer 3: Offscreen material micro-caches (M-01 rag tile, M-02 smudge atlas, M-04 micro-note strip, M-08 nib sprite, optical Given offset).
import { BOARD_MATERIAL, getPalette } from '../core/config.js';
import { createRng, fnv1a32 } from '../core/prng.js';
import { NOTE_MICRO_SKELETONS, NOTE_VARIANT_COUNT, computeNoteSlotRect } from './glyph-rigs.js';

const cacheContext = canvas => canvas.getContext('2d', { willReadFrequently: true });
const M = Math, PI2 = M.PI * 2;

export const NIB_GRIP_ANGLE_DEG = 42;
export const NIB_GRIP_ANGLE_RAD = (NIB_GRIP_ANGLE_DEG * M.PI) / 180;
export const NIB_BASE_CSS_PX = 24;
export const NIB_MAX_PIXEL_SIDE = 70;
export const GIVEN_SERIF_STACK = "'Old Standard TT', 'Georgia', 'Times New Roman', serif";

function defaultCreateCanvas(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  throw new Error('offscreen-cache requires document.createElement or opts.createCanvas');
}

export function evictCanvas(canvas) {
  if (!canvas) return false;
  canvas.width = 0; canvas.height = 0;
  return true;
}

export function estimateCanvasBytes(canvas) {
  return canvas ? M.max(0, Number(canvas.width) || 0) * M.max(0, Number(canvas.height) || 0) * 4 : 0;
}

export function getBoxGrainTransform(boxIdx) {
  const b = ((boxIdx | 0) % 9 + 9) % 9, dihedral = b % 8;
  return { dx: (b * 29) % 70, dy: (b * 43) % 70, dihedral, rot90: dihedral & 3, flipX: (dihedral & 4) !== 0 };
}

export function getSurfaceGrainAlpha(surfaceKey, theme, highContrast = false) {
  if (highContrast && surfaceKey !== 'sheet_bg') return BOARD_MATERIAL.highContrastBoardGrainAlpha;
  if (theme === 'night_lamp') return surfaceKey === 'sheet_bg' ? BOARD_MATERIAL.marginGrainAlphaNight : BOARD_MATERIAL.boardGrainAlphaNight;
  if (surfaceKey === 'cell_hint_dim') return BOARD_MATERIAL.hintDimGrainAlphaDay;
  return surfaceKey === 'sheet_bg' ? BOARD_MATERIAL.marginGrainAlphaDay : BOARD_MATERIAL.boardGrainAlphaDay;
}

export function getSmudgeStyle(puzzleInstanceId, cellIdx) {
  const h = fnv1a32(`${puzzleInstanceId || 'issue'}|smudge|${cellIdx}`), angleIdx = (h >>> 4) & 15;
  return {
    variant: h % BOARD_MATERIAL.smudgeDecalVariants,
    angleIdx, angleRad: (angleIdx / 16) * PI2,
    flipX: ((h >>> 8) & 1) === 1 ? -1 : 1,
    scaleX: 0.88 + (((h >>> 9) & 0x3f) / 63) * 0.22,
    scaleY: 0.86 + (((h >>> 15) & 0x3f) / 63) * 0.22,
    offsetX: ((((h >>> 21) & 0x1f) / 31) - 0.5) * 0.06,
    offsetY: ((((h >>> 26) & 0x1f) / 31) - 0.5) * 0.06,
  };
}

const tracePoly = (ctx, pts, close) => {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  if (close) ctx.closePath();
};

export function buildRagFiberTile(createCanvas, theme = 'daylight') {
  const sz = BOARD_MATERIAL.grainTileSizePx, canvas = createCanvas(sz, sz), ctx = cacheContext(canvas);
  if (!ctx) return canvas;
  const isNight = theme === 'night_lamp', rng = createRng(`hsg-sudoku|m01|rag-fiber|${theme}`);
  if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
    const img = ctx.createImageData(sz, sz), data = img.data, total = sz * sz, field = new Float32Array(total);
    const pWire = rng.next() * PI2, pChain = rng.next() * PI2, pA = rng.next() * PI2, pB = rng.next() * PI2;
    for (let y = 0; y < sz; y++) {
      const ny = (y / sz) * PI2, laidWire = M.sin(ny * 16 + pWire) * 0.14, cloudY = M.sin(ny * 2 + pA) * 0.11, row = y * sz;
      for (let x = 0; x < sz; x++) {
        const nx = (x / sz) * PI2;
        field[row + x] = laidWire + M.cos(nx * 4 + pChain) * 0.08 + cloudY * M.cos(nx * 2 + pB) + M.sin((nx + ny) * 3 + pA) * 0.09 + (rng.next() * 2 - 1) * 0.44;
      }
    }
    for (let f = 0; f < 520; f++) {
      const x0 = rng.next() * sz, y0 = rng.next() * sz;
      const ang = rng.next() < 0.70 ? (rng.next() - 0.5) * 0.28 : M.PI * 0.5 + (rng.next() - 0.5) * 0.34;
      const len = 9 + rng.next() * 24, bend = (rng.next() - 0.5) * 1.9, amp = (0.38 + rng.next() * 0.48) * ((f & 1) === 0 ? 1 : -1);
      const steps = M.ceil(len), dx = M.cos(ang), dy = M.sin(ang);
      for (let s = 0; s <= steps; s++) {
        const taper = M.sin((s / steps) * M.PI), arc = taper * bend;
        const px = ((M.round(x0 + dx * s - dy * arc) % sz) + sz) % sz;
        const py = ((M.round(y0 + dy * s + dx * arc) % sz) + sz) % sz;
        const idx = py * sz + px;
        field[idx] = M.max(-1, M.min(1, field[idx] + amp * taper));
      }
    }
    for (let k = 0; k < 48; k++) field[M.floor(rng.next() * sz) * sz + M.floor(rng.next() * sz)] = (k & 1) === 0 ? -0.92 : 0.88;
    let sum = 0;
    for (let i = 0; i < total; i++) sum += field[i];
    const mean = sum / total, hi = isNight ? [242, 224, 194] : [255, 250, 238], lo = isNight ? [18, 13, 9] : [56, 44, 30];
    for (let i = 0; i < total; i++) {
      const v = M.max(-1, M.min(1, field[i] - mean)), p = i * 4, rgb = v >= 0 ? hi : lo;
      data[p] = rgb[0]; data[p + 1] = rgb[1]; data[p + 2] = rgb[2]; data[p + 3] = M.min(255, M.round(M.abs(v) * 255));
    }
    ctx.putImageData(img, 0, 0);
  } else {
    ctx.clearRect(0, 0, sz, sz);
    ctx.fillStyle = isNight ? 'rgba(242,224,194,0.5)' : 'rgba(56,44,30,0.5)';
    for (let i = 0; i < 12; i++) ctx.fillRect(M.floor(rng.next() * (sz - 16)), M.floor(rng.next() * (sz - 2)), 16, 1);
  }
  return canvas;
}

export function buildSmudgeDecalAtlas(createCanvas, theme = 'daylight') {
  const variants = BOARD_MATERIAL.smudgeDecalVariants, tile = BOARD_MATERIAL.smudgeDecalSizePx, w = variants * tile;
  const canvas = createCanvas(w, tile), ctx = cacheContext(canvas);
  if (!ctx) return canvas;
  const isNight = theme === 'night_lamp', baseRgb = isNight ? [196, 178, 158] : [92, 80, 66], peakAlpha = isNight ? 0.105 : 0.088;
  if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
    const img = ctx.createImageData(w, tile), data = img.data, half = tile * 0.5, maxR = half * 0.88;
    for (let v = 0; v < variants; v++) {
      const rng = createRng(`hsg-sudoku|m02|smudge|${theme}|v${v}`), lobes = [];
      for (let l = 0; l < 5; l++) {
        const cx = half + (rng.next() - 0.5) * 14, cy = half + (rng.next() - 0.5) * 14;
        const rx = 11 + rng.next() * 11, ry = 6 + rng.next() * 7, ang = -0.61 + (rng.next() - 0.5) * 0.45;
        lobes.push({ cx, cy, rx, ry, ca: M.cos(ang), sa: M.sin(ang), w: 0.45 + rng.next() * 0.45 });
      }
      for (let y = 0; y < tile; y++) {
        for (let x = 0; x < tile; x++) {
          const radial = M.hypot(x - half, y - half) / maxR;
          if (radial >= 1) continue;
          const fade = (1 - radial * radial) ** 2;
          let acc = 0;
          for (let l = 0; l < 5; l++) {
            const lb = lobes[l], ox = x - lb.cx, oy = y - lb.cy;
            const d2 = ((ox * lb.ca + oy * lb.sa) / lb.rx) ** 2 + ((-ox * lb.sa + oy * lb.ca) / lb.ry) ** 2;
            if (d2 < 1) acc += (1 - d2) * lb.w;
          }
          const p = (y * w + v * tile + x) * 4;
          data[p] = baseRgb[0]; data[p + 1] = baseRgb[1]; data[p + 2] = baseRgb[2];
          data[p + 3] = M.round(M.min(1, acc * 0.65) * fade * (0.72 + rng.next() * 0.28) * peakAlpha * 255);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  } else {
    ctx.clearRect(0, 0, w, tile);
    ctx.fillStyle = `rgba(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]},${peakAlpha})`;
    for (let v = 0; v < variants; v++) { ctx.beginPath(); ctx.arc(v * tile + tile * 0.5, tile * 0.5, tile * 0.36, 0, PI2); ctx.fill(); }
  }
  return canvas;
}

export function resolveMicroNoteStrokeWidth(radial, opts = {}) {
  const w = radial.noteStrokeW + (opts.highContrast ? radial.hcNoteBoost : 0) + (Number(opts.extraStrokePx) || 0);
  const dpr = Number(opts.dpr);
  return dpr > 0 && dpr <= 1.05 ? M.max(1.05, w) : w;
}

export function buildMicroNoteStrip(createCanvas, metrics, theme = 'daylight', opts = {}) {
  const radial = metrics.radial, dpr = metrics.effectiveDpr || 1, lowDpr = dpr <= 1.05;
  const pal = getPalette(theme), slotCss = M.ceil(radial.slotWidth);
  const slotPx = M.max(slotCss, M.ceil(slotCss * dpr)), totalGlyphs = 9 * NOTE_VARIANT_COUNT;
  const canvas = createCanvas(slotPx * totalGlyphs, slotPx), ctx = cacheContext(canvas);
  const strokeW = resolveMicroNoteStrokeWidth(radial, { ...opts, dpr });
  if (!ctx) return { canvas, slotCss, slotPx, glyphStrokeW: strokeW };

  const noteColor = opts.noteColor || (opts.highContrast ? pal.highContrast.notes_3x3 : pal.foregrounds.notes_3x3);
  const allowCant = metrics.cellCss >= 48 && !lowDpr, drawScale = slotPx / M.max(1, slotCss);
  ctx.save();
  ctx.scale(drawScale, drawScale);
  ctx.strokeStyle = noteColor; ctx.lineWidth = strokeW; ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  const baseRect = computeNoteSlotRect(0, 0, radial, 1);
  const padX = (slotCss - baseRect.width) * 0.5, padY = (slotCss - baseRect.height) * 0.5;
  for (let d = 1; d <= 9; d++) {
    for (let v = 0; v < NOTE_VARIANT_COUNT; v++) {
      const ox = ((d - 1) * NOTE_VARIANT_COUNT + v) * slotCss, strokes = NOTE_MICRO_SKELETONS[d][v];
      ctx.save();
      if (allowCant && v === 1) {
        const cx = ox + slotCss * 0.5, cy = slotCss * 0.5;
        ctx.translate(cx, cy);
        ctx.rotate(((d % 2 === 0 ? 1.2 : -1.2) * M.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      for (let s = 0; s < strokes.length; s++) {
        const poly = strokes[s];
        ctx.beginPath();
        for (let i = 0; i < poly.length; i += 2) {
          let px = ox + padX + poly[i] * baseRect.width, py = padY + poly[i + 1] * baseRect.height;
          if (lowDpr) { px = M.floor(px) + 0.5; py = M.floor(py) + 0.5; }
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.restore();
  return { canvas, slotCss, slotPx, glyphStrokeW: strokeW, noteColor, glyphCount: totalGlyphs };
}

export function buildPencilNibSprite(createCanvas, effectiveDpr = 1, theme = 'daylight') {
  const safeDpr = Number.isFinite(effectiveDpr) && effectiveDpr > 0 ? effectiveDpr : 1;
  const pxSide = M.max(24, M.min(NIB_MAX_PIXEL_SIDE, M.round(NIB_BASE_CSS_PX * safeDpr)));
  const canvas = createCanvas(pxSide, pxSide), ctx = cacheContext(canvas);
  if (!ctx) return { canvas, cssSize: NIB_BASE_CSS_PX, pixelSize: pxSide, tipX: 0, tipY: NIB_BASE_CSS_PX, gripAngleDeg: NIB_GRIP_ANGLE_DEG };
  const isNight = theme === 'night_lamp', sc = pxSide / NIB_BASE_CSS_PX;
  ctx.save();
  ctx.scale(sc, sc);
  ctx.translate(1, NIB_BASE_CSS_PX - 1);
  ctx.rotate(-NIB_GRIP_ANGLE_RAD);
  ctx.fillStyle = isNight ? '#B89B76' : '#DFC7A0';
  tracePoly(ctx, [7.2, -1.65, 22, -4.6, 22, 4.6, 7.2, 1.65], true); ctx.fill();
  ctx.fillStyle = isNight ? '#8D7250' : '#B8996E';
  tracePoly(ctx, [7.2, 0.2, 22, 0.6, 22, 4.6, 7.2, 1.65], true); ctx.fill();
  ctx.fillStyle = isNight ? '#C0D2EC' : '#2B3F66';
  tracePoly(ctx, [0, 0, 7.6, -1.75, 7.6, 1.75], true); ctx.fill();
  ctx.strokeStyle = isNight ? '#E8DCC8' : '#2A2420'; ctx.lineWidth = 0.85; ctx.lineJoin = 'round';
  tracePoly(ctx, [22, -4.6, 0, 0, 22, 4.6], false); ctx.stroke();
  ctx.restore();
  return { canvas, cssSize: NIB_BASE_CSS_PX, pixelSize: pxSide, tipX: 1, tipY: NIB_BASE_CSS_PX - 1, gripAngleDeg: NIB_GRIP_ANGLE_DEG };
}

export function measureOpticalGivenOffset(createCanvas, cellCss) {
  const fontPx = M.round(0.64 * cellCss), font = `700 ${fontPx}px ${GIVEN_SERIF_STACK}`;
  let yOffsetPx = 0.02 * cellCss, method = 'fallback_ratio';
  try {
    const probe = createCanvas(64, 64), pctx = cacheContext(probe);
    if (pctx) {
      pctx.font = font; pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
      if (typeof pctx.measureText === 'function') {
        const tm = pctx.measureText('08');
        if (tm && Number.isFinite(tm.actualBoundingBoxAscent) && Number.isFinite(tm.actualBoundingBoxDescent) && (tm.actualBoundingBoxAscent + tm.actualBoundingBoxDescent) > 0) {
          yOffsetPx = (tm.actualBoundingBoxAscent - tm.actualBoundingBoxDescent) * 0.5;
          method = 'text_metrics';
        }
      }
      if (method === 'fallback_ratio' && typeof pctx.getImageData === 'function') {
        pctx.clearRect(0, 0, 64, 64); pctx.fillStyle = '#1E1A17'; pctx.fillText('8', 32, 32);
        const data = pctx.getImageData(0, 0, 64, 64).data;
        let minY = 64, maxY = -1;
        for (let y = 0; y < 64; y++) {
          for (let x = 0; x < 64; x++) {
            if (data[(y * 64 + x) * 4 + 3] > 32) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
          }
        }
        if (maxY >= minY) { yOffsetPx = 32 - (minY + maxY) * 0.5; method = 'pixel_bbox'; }
      }
    }
    evictCanvas(probe);
  } catch {}
  const lim = M.max(2, cellCss * 0.1);
  return { font, fontPx, yOffsetPx: M.max(-lim, M.min(lim, yOffsetPx)), method };
}

export function createOffscreenCaches(options = {}) {
  const createCanvas = typeof options.createCanvas === 'function' ? options.createCanvas : defaultCreateCanvas;
  let ragTile = null, ragKey = '', smudgeAtlas = null, smudgeKey = '', microStrip = null, microKey = '';
  let nibSprite = null, nibKey = '', opticalGiven = null, opticalKey = '';
  let evictionCount = 0, microRebuildCount = 0, dirtyCount = 0, fullBoardDirty = true;
  const dirtyFlags = new Uint8Array(81);

  const safeEvict = (c) => { if (c && evictCanvas(c)) evictionCount++; };
  const resetDirty = (full) => { fullBoardDirty = full; dirtyFlags.fill(0); dirtyCount = 0; };
  function markCellDirty(cell) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= 81) return false;
    if (dirtyFlags[cell] === 0) { dirtyFlags[cell] = 1; dirtyCount++; }
    return true;
  }
  function markCellsDirty(cells) {
    if (!cells) return 0;
    let added = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (Number.isInteger(c) && c >= 0 && c < 81 && dirtyFlags[c] === 0) { dirtyFlags[c] = 1; dirtyCount++; added++; }
    }
    return added;
  }
  function consumeDirtyCells(out = []) {
    if (fullBoardDirty) { resetDirty(false); return null; }
    out.length = 0;
    if (dirtyCount === 0) return out;
    for (let i = 0; i < 81; i++) if (dirtyFlags[i]) { dirtyFlags[i] = 0; out.push(i); }
    dirtyCount = 0;
    return out;
  }
  function getMetrics() {
    const ragTileBytes = estimateCanvasBytes(ragTile), smudgeAtlasBytes = estimateCanvasBytes(smudgeAtlas);
    const microAtlasBytes = microStrip ? estimateCanvasBytes(microStrip.canvas) : 0;
    const nibSpriteBytes = nibSprite ? estimateCanvasBytes(nibSprite.canvas) : 0;
    return {
      ragTileBytes, smudgeAtlasBytes, microAtlasBytes, nibSpriteBytes,
      totalMaterialBytes: ragTileBytes + smudgeAtlasBytes + microAtlasBytes + nibSpriteBytes,
      evictionCount, microRebuildCount,
    };
  }
  const getState = () => ({ ragTile, smudgeAtlas, microStrip, nibSprite, opticalGiven, metrics: getMetrics() });

  function sync({ metrics, theme = 'daylight', highContrast = false, noteColor = null, extraNoteStrokePx = 0 }) {
    if (!metrics) return getState();
    const dpr = metrics.effectiveDpr || 1, pal = getPalette(theme);
    const resolvedNoteColor = noteColor || (highContrast ? pal.highContrast.notes_3x3 : pal.foregrounds.notes_3x3);
    if (theme !== ragKey || !ragTile) { safeEvict(ragTile); ragTile = buildRagFiberTile(createCanvas, theme); ragKey = theme; }
    if (theme !== smudgeKey || !smudgeAtlas) { safeEvict(smudgeAtlas); smudgeAtlas = buildSmudgeDecalAtlas(createCanvas, theme); smudgeKey = theme; }
    const nextMicroKey = `${metrics.cellCss}|${dpr}|${theme}|${highContrast ? 1 : 0}|${resolvedNoteColor}|${extraNoteStrokePx}`;
    if (nextMicroKey !== microKey || !microStrip) {
      if (microStrip) safeEvict(microStrip.canvas);
      microStrip = buildMicroNoteStrip(createCanvas, metrics, theme, { highContrast, noteColor: resolvedNoteColor, extraStrokePx: extraNoteStrokePx });
      microKey = nextMicroKey; microRebuildCount++;
    }
    const nextNibKey = `${dpr}|${theme}`;
    if (nextNibKey !== nibKey || !nibSprite) {
      if (nibSprite) safeEvict(nibSprite.canvas);
      nibSprite = buildPencilNibSprite(createCanvas, dpr, theme);
      nibKey = nextNibKey;
    }
    const nextOptKey = `${metrics.cellCss}`;
    if (nextOptKey !== opticalKey || !opticalGiven) { opticalGiven = measureOpticalGivenOffset(createCanvas, metrics.cellCss); opticalKey = nextOptKey; }
    return getState();
  }

  function dispose() {
    safeEvict(ragTile); safeEvict(smudgeAtlas);
    if (microStrip) safeEvict(microStrip.canvas);
    if (nibSprite) safeEvict(nibSprite.canvas);
    ragTile = smudgeAtlas = microStrip = nibSprite = opticalGiven = null;
    ragKey = smudgeKey = microKey = nibKey = opticalKey = '';
    resetDirty(true);
  }

  return {
    sync, getState, getMetrics, markCellDirty, markCellsDirty,
    markAllDirty: () => resetDirty(true), clearDirty: () => resetDirty(false),
    hasDirtyCells: () => fullBoardDirty || dirtyCount > 0, isFullBoardDirty: () => fullBoardDirty,
    consumeDirtyCells, invalidateOpticalGiven: () => { opticalKey = ''; opticalGiven = null; }, dispose,
  };
}
