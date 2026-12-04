// Wave-1 1-Bit Monochrome Proxy Gate (W3-S1-03):
// Renders pure 1-bit monochrome proxy 9x9 boards at 33px, 37px, and 62px cell sizes into
// screenshots/latest/ using L3 layout-metrics.js & glyph-rigs.js, and audits actual
// Chromium-rasterized pixels for:
//   (1) Zero sub-cell collisions across M_alpha rims, (4,4) outer corner-pocket miters,
//       Focus Ring + inner halo, Vein-aware Smart Hint [ ], 0.39*c Conflict oval + '//',
//       P-F01 outer-right Proofread '^' caret, and 3x3 open-bowl micro-notes;
//   (2) Crisp 1/7, 4/9, 5/6, 3/8 pixel-silhouette separation and open 6/8/9 bowls at 33px;
//   (3) Unmistakable 1-bit M_alpha chamfered-octagon silhouette visibility across all 9 cells.

import { M_ALPHA_CELLS, M_ALPHA_CENTER_CELL, IS_VEIN_CELL } from '../src/core/houses.js';
import { computeBoardLayoutMetrics } from '../src/render/layout-metrics.js';
import {
  NOTE_MICRO_SKELETONS,
  buildStrokeRibbonPolygon,
  computeNoteSlotRect,
  getPlayerGlyphRig,
  selectGlyphHandStyle,
} from '../src/render/glyph-rigs.js';

const PROXY_CASES = [
  {
    id: '33px',
    shotName: '01-monochrome-proxy-33px',
    label: '33px Mobile Landscape (844x335 iOS lr=44 sb=21)',
    layoutInput: { width: 844, height: 335, safeLeft: 44, safeRight: 44, safeBottom: 21, dpr: 2 },
    expectedCellCss: 33,
  },
  {
    id: '37px',
    shotName: '02-monochrome-proxy-37px',
    label: '37px Mobile Portrait SE (375x553)',
    layoutInput: { width: 375, height: 553, dpr: 2 },
    expectedCellCss: 37,
  },
  {
    id: '62px',
    shotName: '03-monochrome-proxy-62px',
    label: '62px Desktop Wide (1280x800)',
    layoutInput: { width: 1280, height: 800, dpr: 2 },
    expectedCellCss: 62,
  },
];

// Deterministic showcase board placing Printed Givens, all 9 #2 graphite Player Digits (3 variants),
// 3x3 open-bowl micro-notes (including full 1..9 note cells on both Classic & M_alpha cells and
// lone center '5' scale check), plus Focus, Hint [ ], Conflict, and Proofread diagnostic cells.
function buildShowcasePayload(layoutInput) {
  const m = computeBoardLayoutMetrics(layoutInput);
  const givens = new Array(81).fill(0);
  const players = new Array(81).fill(0);
  const notes = new Array(81).fill(null);

  // Valid partial Thermal Vein showcase placements (givens on distinct cells; players covering 1..9 x3)
  const givenMap = [
    [0, 5], [2, 8], [4, 1], [7, 4], [10, 7], [14, 3], [19, 9], [25, 6],
    [28, 2], [33, 5], [38, 4], [42, 8], [47, 1], [52, 7], [55, 3], [61, 9],
    [66, 6], [70, 2], [73, 4], [76, 8], [80, 1],
  ];
  for (const [idx, d] of givenMap) givens[idx] = d;

  // Place player digits 1..9 across multiple cells (including M_alpha cells) to showcase all 3 variants
  const playerMap = [
    [1, 1], [3, 7], [5, 4], [6, 9], [8, 5], [9, 6], [11, 3], [12, 8], [13, 2],
    [20, 1], [21, 7], [22, 4], [23, 9], [24, 5], [27, 6], [29, 3], [30, 8], [31, 2],
    [40, 5], // (4,4) center M_alpha hub with #2 graphite '5'
    [46, 7], [48, 4], [49, 9], [50, 6], [51, 3], [53, 8], [64, 1], [65, 2], [67, 7],
  ];
  for (const [idx, d] of playerMap) {
    if (!givens[idx]) players[idx] = d;
  }

  // Rich 3x3 open-bowl notes on both Classic and M_alpha cells
  notes[15] = [1, 2, 3, 4, 5, 6, 7, 8, 9]; // full 9-note Classic cell
  notes[16] = [5];                        // lone center '5' scale check
  notes[33] = null;
  notes[32] = [1, 7, 4, 9];               // confusion pairs 1/7 & 4/9 notes
  notes[34] = [5, 6, 3, 8];               // confusion pairs 5/6 & 3/8 notes
  notes[58] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  notes[60] = [1, 3, 7, 9];               // corner slots on Classic cell
  notes[70] = null;
  // M_alpha cells with full 1..9 notes to stress chamfer vs corner slots 1/3/7/9
  notes[47] = null;
  notes[55] = null;
  // M_alpha cells: 10(1,1), 14(1,5), 25(2,7), 33(3,6), 40(4,4), 47(5,2), 55(6,1), 66(7,3), 70(7,7)
  // Put full 9-notes on M_alpha (1,5)=14? 14 has given 3 -> move given off 14 & 66 so M_alpha shows notes too!
  givens[14] = 0;
  notes[14] = [1, 2, 3, 4, 5, 6, 7, 8, 9]; // full 9-note M_alpha cell
  givens[66] = 0;
  notes[66] = [1, 3, 5, 7, 9];             // corner+center M_alpha cell

  // Precompute tapered ribbon polygons for every player digit cell using L3 glyph-rigs.js
  const scratch = new Float32Array(256);
  const playerPolygons = {};
  for (let idx = 0; idx < 81; idx++) {
    const d = players[idx];
    if (!d) continue;
    const style = selectGlyphHandStyle('wave1-monochrome-proxy', idx, d);
    const rig = getPlayerGlyphRig(d, style.variant);
    const cr = m.cellRect[idx];
    const strokePolys = [];
    for (let s = 0; s < rig.strokeCount; s++) {
      const verts = buildStrokeRibbonPolygon(rig, s, 1.0, cr.x, cr.y, m.cellCss, style.cantRad, scratch);
      strokePolys.push(Array.from(scratch.subarray(0, verts * 2)));
    }
    playerPolygons[idx] = strokePolys;
  }

  // Precompute isolated cell-local [0..cellCss] polygons for all 9 digits (variant 0) for pixel separation audit
  const isolatedDigitPolys = {};
  for (let d = 1; d <= 9; d++) {
    const rig = getPlayerGlyphRig(d, 0);
    const strokePolys = [];
    for (let s = 0; s < rig.strokeCount; s++) {
      const verts = buildStrokeRibbonPolygon(rig, s, 1.0, 0, 0, m.cellCss, 0, scratch);
      strokePolys.push(Array.from(scratch.subarray(0, verts * 2)));
    }
    isolatedDigitPolys[d] = strokePolys;
  }

  // Precompute all 9 note slot rects in cell-local space
  const noteSlotRects = {};
  for (let d = 1; d <= 9; d++) {
    noteSlotRects[d] = computeNoteSlotRect(0, 0, m.radial, d);
  }

  return {
    cellCss: m.cellCss,
    boardPx: m.boardPx,
    effectiveDpr: m.effectiveDpr,
    lineWidths: m.lineWidths,
    colX: Array.from(m.colX),
    rowY: Array.from(m.rowY),
    radial: m.radial,
    mAlphaCells: Array.from(M_ALPHA_CELLS),
    mAlphaCenter: M_ALPHA_CENTER_CELL,
    isVein: Array.from(IS_VEIN_CELL),
    givens,
    players,
    notes,
    playerPolygons,
    isolatedDigitPolys,
    noteSlotRects,
    noteSkeletons: NOTE_MICRO_SKELETONS,
    diagnostics: {
      focusCell: 40,       // (4,4) M_alpha center hub
      hintVeinCell: 14,    // (1,5) M_alpha full-9-note cell with Vein-aware [ ] brackets
      conflictCell: 25,    // (2,7) M_alpha cell with Conflict oval + '//'
      proofreadCell: 47,   // (5,2) M_alpha cell with outer-right P-F01 '^' caret
      stackedCell: 55,     // (6,1) M_alpha cell showing Conflict + Proofread together
    },
  };
}

// Browser-side pure 1-bit monochrome proxy renderer & pixel collision / separation auditor.
function renderAndAuditInPage({ payload, titleLabel }) {
  const INK = '#111111';
  const PAPER = '#F6F6F6';
  const VEIN_WASH = '#E6E6E6'; // Subtle neutral monochrome value step (1-bit luminance check, zero color)

  const c = payload.cellCss;
  const g = payload.radial;
  const dpr = 2; // Crisp 2x rasterization for sub-pixel audit

  function drawChamferPath(ctx, ox, oy, inset, bevel) {
    const x0 = ox + inset;
    const y0 = oy + inset;
    const x1 = ox + c - inset;
    const y1 = oy + c - inset;
    const b = bevel;
    ctx.beginPath();
    ctx.moveTo(x0 + b, y0);
    ctx.lineTo(x1 - b, y0);
    ctx.lineTo(x1, y0 + b);
    ctx.lineTo(x1, y1 - b);
    ctx.lineTo(x1 - b, y1);
    ctx.lineTo(x0 + b, y1);
    ctx.lineTo(x0, y1 - b);
    ctx.lineTo(x0, y0 + b);
    ctx.closePath();
  }

  function drawMAlphaRim(ctx, ox, oy, isCenterHub, strokeColor) {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';
    // Intact 4-wall chamfered-octagon rim strictly inside [haloEnd .. mOut] (CD-WF6-04)
    const rimBand = g.mOut - g.haloEnd; // 1.0px (<42) or 1.0px (>=42)
    const centerInset = g.haloEnd + rimBand * 0.5;
    if (c < 42) {
      ctx.lineWidth = Math.min(1.0, rimBand);
      drawChamferPath(ctx, ox, oy, centerInset, g.bevel);
      ctx.stroke();
    } else {
      // Engraved double hairline strictly inside [haloEnd .. mOut]
      ctx.lineWidth = 0.65;
      drawChamferPath(ctx, ox, oy, g.haloEnd + 0.325, g.bevel);
      ctx.stroke();
      ctx.lineWidth = 0.45;
      drawChamferPath(ctx, ox, oy, g.mOut - 0.225, Math.max(1.6, g.bevel - 0.35));
      ctx.stroke();
    }
    if (isCenterHub) {
      // Four 45-deg outer corner-pocket miter triangles strictly outside chamfer hypotenuse (CD-WF3-02)
      const p0 = g.haloEnd + 0.15;
      const pLen = Math.max(1.2, g.bevel - 0.75);
      const corners = [
        [[ox + p0, oy + p0], [ox + p0 + pLen, oy + p0], [ox + p0, oy + p0 + pLen]],
        [[ox + c - p0, oy + p0], [ox + c - p0 - pLen, oy + p0], [ox + c - p0, oy + p0 + pLen]],
        [[ox + p0, oy + c - p0], [ox + p0 + pLen, oy + c - p0], [ox + p0, oy + c - p0 - pLen]],
        [[ox + c - p0, oy + c - p0], [ox + c - p0 - pLen, oy + c - p0], [ox + c - p0, oy + c - p0 - pLen]],
      ];
      for (const tri of corners) {
        ctx.beginPath();
        ctx.moveTo(tri[0][0], tri[0][1]);
        ctx.lineTo(tri[1][0], tri[1][1]);
        ctx.lineTo(tri[2][0], tri[2][1]);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawHintBrackets(ctx, ox, oy, isVeinCell, strokeColor) {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    const outer = isVeinCell ? g.hintVeinOuter : g.hintClassicOuter;
    const inner = isVeinCell ? g.hintVeinInner : g.hintClassicInner;
    const w = Math.max(0.75, inner - outer);
    const xL = ox + outer + w * 0.5;
    const xR = ox + c - outer - w * 0.5;
    const yTop = oy + c * 0.18;
    const yBot = oy + c * 0.82;
    const arm = Math.max(1.5, w * 1.4);
    ctx.lineWidth = w;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(xL + arm, yTop); ctx.lineTo(xL, yTop); ctx.lineTo(xL, yBot); ctx.lineTo(xL + arm, yBot);
    ctx.moveTo(xR - arm, yTop); ctx.lineTo(xR, yTop); ctx.lineTo(xR, yBot); ctx.lineTo(xR - arm, yBot);
    ctx.stroke();
    ctx.restore();
  }

  function drawConflictMark(ctx, ox, oy, strokeColor) {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = g.conflictStrokeW;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(ox + c * 0.5, oy + c * 0.5, g.conflictRadius, g.conflictRadius, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Top-center '//' notch (strictly within x in [c*0.5 - 2.0 .. c*0.5 + 2.0])
    const ny0 = oy + g.mOut + 1.0;
    const ny1 = ny0 + 2.4;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(ox + c * 0.5 - 1.4, ny1); ctx.lineTo(ox + c * 0.5 - 0.3, ny0);
    ctx.moveTo(ox + c * 0.5 + 0.3, ny1); ctx.lineTo(ox + c * 0.5 + 1.4, ny0);
    ctx.stroke();
    ctx.restore();
  }

  function drawProofreadCaret(ctx, ox, oy, strokeColor) {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = g.proofreadStrokeW;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    const px = ox + g.proofreadPeakX;
    const py = oy + g.proofreadPeakY;
    ctx.beginPath();
    ctx.moveTo(px - g.proofreadHalfW, py + g.proofreadLegH);
    ctx.lineTo(px, py);
    ctx.lineTo(px + g.proofreadHalfW, py + g.proofreadLegH);
    ctx.stroke();
    ctx.restore();
  }

  function drawFocusRing(ctx, ox, oy, r, col, strokeColor, haloColor) {
    ctx.save();
    // Edge-matched outward-flush Focus Ring (WF-6 Section 3.1)
    const outL = (col === 0 || col === 3 || col === 6) ? g.focusBoxOut : g.focusHairOut;
    const outR = (col === 8 || col === 2 || col === 5) ? g.focusBoxOut : g.focusHairOut;
    const outT = (r === 0 || r === 3 || r === 6) ? g.focusBoxOut : g.focusHairOut;
    const outB = (r === 8 || r === 2 || r === 5) ? g.focusBoxOut : g.focusHairOut;

    // Inner paper-isolation halo [0 .. haloEnd]
    ctx.fillStyle = haloColor;
    ctx.fillRect(ox, oy, c, g.haloEnd);
    ctx.fillRect(ox, oy + c - g.haloEnd, c, g.haloEnd);
    ctx.fillRect(ox, oy, g.haloEnd, c);
    ctx.fillRect(ox + c - g.haloEnd, oy, g.haloEnd, c);

    // Outward-flush solid Focus bars strictly outside [0..c]
    ctx.fillStyle = strokeColor;
    ctx.fillRect(ox - outL, oy - outT, c + outL + outR, outT);
    ctx.fillRect(ox - outL, oy + c, c + outL + outR, outB);
    ctx.fillRect(ox - outL, oy, outL, c);
    ctx.fillRect(ox + c, oy, outR, c);
    ctx.restore();
  }

  function drawNoteGlyph(ctx, ox, oy, digit, variant, strokeColor) {
    const rect = payload.noteSlotRects[digit];
    const strokes = payload.noteSkeletons[digit][variant % 2];
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = g.noteStrokeW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const poly of strokes) {
      ctx.beginPath();
      for (let i = 0; i < poly.length; i += 2) {
        const px = ox + rect.x + poly[i] * rect.width;
        const py = oy + rect.y + poly[i + 1] * rect.height;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawRibbonPolys(ctx, strokePolys, fillColor, offsetX = 0, offsetY = 0) {
    ctx.save();
    ctx.fillStyle = fillColor;
    for (const flat of strokePolys) {
      if (flat.length < 6) continue;
      ctx.beginPath();
      ctx.moveTo(flat[0] + offsetX, flat[1] + offsetY);
      for (let i = 2; i < flat.length; i += 2) {
        ctx.lineTo(flat[i] + offsetX, flat[i + 1] + offsetY);
      }
      ctx.closePath();
      ctx.fill('nonzero');
    }
    ctx.restore();
  }

  // --- (A) Render visible 1-bit monochrome proxy board into DOM ---
  document.body.innerHTML = '';
  document.body.style.margin = '0';
  document.body.style.padding = '16px';
  document.body.style.background = '#DCDCDC';
  document.body.style.fontFamily = '"Palatino Linotype", Georgia, serif';
  document.body.style.color = INK;

  const wrap = document.createElement('div');
  wrap.style.display = 'inline-block';
  wrap.style.background = PAPER;
  wrap.style.padding = '12px 14px 14px';
  wrap.style.border = `2px solid ${INK}`;

  const heading = document.createElement('div');
  heading.textContent = `1-BIT MONOCHROME PROXY — ${titleLabel}`;
  heading.style.fontSize = '13px';
  heading.style.fontWeight = '700';
  heading.style.letterSpacing = '0.04em';
  heading.style.marginBottom = '8px';
  wrap.appendChild(heading);

  const canvas = document.createElement('canvas');
  canvas.width = payload.boardPx * dpr;
  canvas.height = payload.boardPx * dpr;
  canvas.style.width = `${payload.boardPx}px`;
  canvas.style.height = `${payload.boardPx}px`;
  canvas.style.display = 'block';
  wrap.appendChild(canvas);

  const legend = document.createElement('div');
  legend.textContent = `cell=${c}px | board=${payload.boardPx}px | M_alpha: 9 chamfered rims + (4,4) hub | Focus (4,4) | Hint [ ] (1,5) | Conflict (2,7) | Caret (5,2)`;
  legend.style.fontSize = '11px';
  legend.style.marginTop = '8px';
  wrap.appendChild(legend);

  document.body.appendChild(wrap);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // Fill paper ground
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, payload.boardPx, payload.boardPx);

  // Draw subtle monochrome M_alpha cell fills + rims
  for (let r = 0; r < 9; r++) {
    for (let col = 0; col < 9; col++) {
      const idx = r * 9 + col;
      const ox = payload.colX[col];
      const oy = payload.rowY[r];
      if (payload.isVein[idx]) {
        ctx.fillStyle = VEIN_WASH;
        ctx.fillRect(ox, oy, c, c);
      }
    }
  }

  // Draw integer grid rules (hairlines + 3x3 box rules + outer border)
  const lw = payload.lineWidths;
  ctx.fillStyle = '#777777';
  for (let i = 1; i < 9; i++) {
    if (i === 3 || i === 6) continue;
    const gx = payload.colX[i] - lw.hairline;
    const gy = payload.rowY[i] - lw.hairline;
    ctx.fillRect(gx, lw.outer, lw.hairline, payload.boardPx - 2 * lw.outer);
    ctx.fillRect(lw.outer, gy, payload.boardPx - 2 * lw.outer, lw.hairline);
  }
  ctx.fillStyle = INK;
  for (const bIdx of [3, 6]) {
    const bx = payload.colX[bIdx] - lw.box;
    const by = payload.rowY[bIdx] - lw.box;
    ctx.fillRect(bx, 0, lw.box, payload.boardPx);
    ctx.fillRect(0, by, payload.boardPx, lw.box);
  }
  ctx.fillRect(0, 0, payload.boardPx, lw.outer);
  ctx.fillRect(0, payload.boardPx - lw.outer, payload.boardPx, lw.outer);
  ctx.fillRect(0, 0, lw.outer, payload.boardPx);
  ctx.fillRect(payload.boardPx - lw.outer, 0, lw.outer, payload.boardPx);

  // Draw M_alpha chamfered rims on all 9 Vein cells
  for (const idx of payload.mAlphaCells) {
    const r = (idx / 9) | 0;
    const col = idx % 9;
    drawMAlphaRim(ctx, payload.colX[col], payload.rowY[r], idx === payload.mAlphaCenter, INK);
  }

  // Draw Printed Givens (bold upright system serif), Player Digits (#2 graphite polygons), & 3x3 micro-notes
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let idx = 0; idx < 81; idx++) {
    const r = (idx / 9) | 0;
    const col = idx % 9;
    const ox = payload.colX[col];
    const oy = payload.rowY[r];
    if (payload.givens[idx]) {
      ctx.fillStyle = INK;
      ctx.font = `700 ${Math.round(0.64 * c)}px "Palatino Linotype", Georgia, serif`;
      ctx.fillText(String(payload.givens[idx]), ox + c * 0.5, oy + c * 0.52);
    } else if (payload.players[idx]) {
      drawRibbonPolys(ctx, payload.playerPolygons[idx], INK, 0, 0);
    } else if (payload.notes[idx]) {
      for (const nd of payload.notes[idx]) {
        drawNoteGlyph(ctx, ox, oy, nd, (idx + nd) % 2, INK);
      }
    }
  }

  // Draw Diagnostic Marks on distinct showcase cells (all pure 1-bit monochrome)
  const diag = payload.diagnostics;
  const placeDiag = (idx, fn) => {
    const r = (idx / 9) | 0;
    const col = idx % 9;
    fn(payload.colX[col], payload.rowY[r], r, col);
  };
  placeDiag(diag.hintVeinCell, (ox, oy) => drawHintBrackets(ctx, ox, oy, true, INK));
  placeDiag(diag.conflictCell, (ox, oy) => drawConflictMark(ctx, ox, oy, INK));
  placeDiag(diag.proofreadCell, (ox, oy) => drawProofreadCaret(ctx, ox, oy, INK));
  placeDiag(diag.stackedCell, (ox, oy) => {
    drawConflictMark(ctx, ox, oy, INK);
    drawProofreadCaret(ctx, ox, oy, INK);
  });
  placeDiag(diag.focusCell, (ox, oy, r, col) => drawFocusRing(ctx, ox, oy, r, col, INK, PAPER));

  // --- (B) Exact Offscreen Pixel-Mask Collision & Silhouette Separation Audit ---
  const pad = 4;
  const maskSize = (c + pad * 2) * dpr;

  function renderLayerMask(drawFn) {
    const oc = document.createElement('canvas');
    oc.width = maskSize;
    oc.height = maskSize;
    const octx = oc.getContext('2d');
    octx.scale(dpr, dpr);
    drawFn(octx, pad, pad);
    const data = octx.getImageData(0, 0, maskSize, maskSize).data;
    const alphaMask = new Uint8Array(maskSize * maskSize);
    let inkPx = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      if (data[i + 3] >= 96) {
        alphaMask[p] = 1;
        inkPx++;
      }
    }
    return { mask: alphaMask, inkPx };
  }

  function countOverlap(a, b) {
    let n = 0;
    for (let i = 0; i < a.mask.length; i++) {
      if (a.mask[i] && b.mask[i]) n++;
    }
    return n;
  }

  const mAlphaMask = renderLayerMask((mctx, ox, oy) => drawMAlphaRim(mctx, ox, oy, true, INK));
  const notesMask = renderLayerMask((mctx, ox, oy) => {
    for (let d = 1; d <= 9; d++) drawNoteGlyph(mctx, ox, oy, d, 0, INK);
  });
  const hintVeinMask = renderLayerMask((mctx, ox, oy) => drawHintBrackets(mctx, ox, oy, true, INK));
  const conflictMask = renderLayerMask((mctx, ox, oy) => drawConflictMark(mctx, ox, oy, INK));
  const proofreadMask = renderLayerMask((mctx, ox, oy) => drawProofreadCaret(mctx, ox, oy, INK));
  const focusBarMask = renderLayerMask((mctx, ox, oy) => {
    // Only the outward-flush Focus ring bars (not the inner halo)
    const out = g.focusBoxOut;
    mctx.fillStyle = INK;
    mctx.fillRect(ox - out, oy - out, c + out * 2, out);
    mctx.fillRect(ox - out, oy + c, c + out * 2, out);
    mctx.fillRect(ox - out, oy, out, c);
    mctx.fillRect(ox + c, oy, out, c);
  });

  // Check pairwise 3x3 note slot isolation
  let noteSlotCrossOverlap = 0;
  const perNoteMasks = [];
  for (let d = 1; d <= 9; d++) {
    perNoteMasks.push(renderLayerMask((mctx, ox, oy) => drawNoteGlyph(mctx, ox, oy, d, 0, INK)));
  }
  for (let i = 0; i < 9; i++) {
    for (let j = i + 1; j < 9; j++) {
      noteSlotCrossOverlap += countOverlap(perNoteMasks[i], perNoteMasks[j]);
    }
  }

  const overlaps = {
    mAlphaVsNotes: countOverlap(mAlphaMask, notesMask),
    mAlphaVsHintVein: countOverlap(mAlphaMask, hintVeinMask),
    mAlphaVsConflict: countOverlap(mAlphaMask, conflictMask),
    mAlphaVsProofread: countOverlap(mAlphaMask, proofreadMask),
    conflictVsProofread: countOverlap(conflictMask, proofreadMask),
    mAlphaVsFocusBars: countOverlap(mAlphaMask, focusBarMask),
    noteSlotCrossOverlap,
  };

  // --- (C) 1/7, 4/9, 5/6, 3/8 Pixel Silhouette Separation & Open-Bowl Check ---
  const digitMasks = {};
  for (let d = 1; d <= 9; d++) {
    digitMasks[d] = renderLayerMask((mctx, ox, oy) => {
      drawRibbonPolys(mctx, payload.isolatedDigitPolys[d], INK, ox, oy);
    });
  }

  function xorDistance(mA, mB) {
    let diff = 0;
    let union = 0;
    for (let i = 0; i < mA.mask.length; i++) {
      if (mA.mask[i] || mB.mask[i]) {
        union++;
        if (mA.mask[i] !== mB.mask[i]) diff++;
      }
    }
    return union > 0 ? diff / union : 0;
  }

  const pairSeparations = {
    '1_vs_7': Number(xorDistance(digitMasks[1], digitMasks[7]).toFixed(3)),
    '4_vs_9': Number(xorDistance(digitMasks[4], digitMasks[9]).toFixed(3)),
    '5_vs_6': Number(xorDistance(digitMasks[5], digitMasks[6]).toFixed(3)),
    '3_vs_8': Number(xorDistance(digitMasks[3], digitMasks[8]).toFixed(3)),
  };

  // Verify open interior background pixels (flood-fill exterior, count remaining enclosed interior holes)
  function countEnclosedBowlPixels(maskObj) {
    const w = maskSize;
    const h = maskSize;
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    const enqueue = (idx) => {
      if (!visited[idx] && !maskObj.mask[idx]) {
        visited[idx] = 1;
        queue[tail++] = idx;
      }
    };
    for (let x = 0; x < w; x++) {
      enqueue(x);
      enqueue((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      enqueue(y * w);
      enqueue(y * w + (w - 1));
    }
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur / w) | 0;
      if (x > 0) enqueue(cur - 1);
      if (x < w - 1) enqueue(cur + 1);
      if (y > 0) enqueue(cur - w);
      if (y < h - 1) enqueue(cur + w);
    }
    let enclosed = 0;
    for (let i = 0; i < w * h; i++) {
      if (!visited[i] && !maskObj.mask[i]) enclosed++;
    }
    return enclosed;
  }

  const openBowlPx = {
    digit6: countEnclosedBowlPixels(digitMasks[6]),
    digit8: countEnclosedBowlPixels(digitMasks[8]),
    digit9: countEnclosedBowlPixels(digitMasks[9]),
  };

  // Verify M_alpha 1-bit silhouette visibility on the rendered main board canvas
  const boardData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  function measureCellRimInk(cellIdx) {
    const r = (cellIdx / 9) | 0;
    const col = cellIdx % 9;
    const ox = payload.colX[col];
    const oy = payload.rowY[r];
    // Sample along top, bottom, left, right straight walls of M_alpha rim
    const mid = g.haloEnd + (g.mOut - g.haloEnd) * 0.5;
    let hits = 0;
    let total = 0;
    const start = Math.ceil(g.bevel + 2);
    const end = Math.floor(c - g.bevel - 2);
    const samplePx = (xCss, yCss) => {
      const px = Math.round(xCss * dpr);
      const py = Math.round(yCss * dpr);
      // Check 3x3 neighborhood at 2x DPR to capture sub-pixel stroke center
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const sx = px + dx;
          const sy = py + dy;
          if (sx < 0 || sy < 0 || sx >= canvas.width || sy >= canvas.height) continue;
          const off = (sy * canvas.width + sx) * 4;
          if (boardData[off] < 120) return true;
        }
      }
      return false;
    };
    for (let t = start; t <= end; t += 2) {
      total += 4;
      if (samplePx(ox + t, oy + mid)) hits++;
      if (samplePx(ox + t, oy + c - mid)) hits++;
      if (samplePx(ox + mid, oy + t)) hits++;
      if (samplePx(ox + c - mid, oy + t)) hits++;
    }
    return total > 0 ? hits / total : 0;
  }

  let minVeinWallCoverage = 1;
  for (const idx of payload.mAlphaCells) {
    minVeinWallCoverage = Math.min(minVeinWallCoverage, measureCellRimInk(idx));
  }
  // Check empty non-vein regular cells have 0 rim ink (e.g., cells 17, 18, 35, 36)
  let maxRegularWallInk = 0;
  for (const idx of [17, 18, 35, 36]) {
    if (!payload.isVein[idx] && !payload.givens[idx] && !payload.players[idx] && !payload.notes[idx]) {
      maxRegularWallInk = Math.max(maxRegularWallInk, measureCellRimInk(idx));
    }
  }

  return {
    cellCss: c,
    boardPx: payload.boardPx,
    overlaps,
    pairSeparations,
    openBowlPx,
    mAlphaHubInkPx: mAlphaMask.inkPx,
    minVeinWallCoverage: Number(minVeinWallCoverage.toFixed(3)),
    maxRegularWallInk: Number(maxRegularWallInk.toFixed(3)),
  };
}

// Zoomed 4x specimen sheet showing all 9 digits x 3 variants, all 9 notes x 2 variants, and 1/7, 4/9, 5/6, 3/8 pairs.
function renderPairsCloseupInPage(spec) {
  const INK = '#111111';
  const PAPER = '#F6F6F6';
  const dpr = 2;
  const W = 940;
  const H = 560;

  document.body.innerHTML = '';
  document.body.style.margin = '0';
  document.body.style.padding = '16px';
  document.body.style.background = '#DCDCDC';

  const canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  canvas.style.display = 'block';
  canvas.style.border = `2px solid ${INK}`;
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = INK;
  ctx.font = '700 14px "Palatino Linotype", Georgia, serif';
  ctx.fillText('WAVE-1 1-BIT MONOCHROME SPECIMEN PLATE: 27 #2 GRAPHITE RIGS + 18 OPEN-BOWL MICRO-NOTES + ANTI-CONFUSION PAIRS', 16, 26);

  // Row 1-3: 9 digits x 3 variants at 62px cell scale
  for (let v = 0; v < 3; v++) {
    const oy = 44 + v * 74;
    ctx.fillStyle = '#444444';
    ctx.font = '600 11px monospace';
    ctx.fillText(`v${v}`, 16, oy + 36);
    for (let d = 1; d <= 9; d++) {
      const ox = 46 + (d - 1) * 74;
      ctx.strokeStyle = '#BBBBBB';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox, oy, 62, 62);
      ctx.fillStyle = INK;
      for (const flat of spec.variants62[d][v]) {
        ctx.beginPath();
        ctx.moveTo(flat[0] + ox, flat[1] + oy);
        for (let i = 2; i < flat.length; i += 2) ctx.lineTo(flat[i] + ox, flat[i + 1] + oy);
        ctx.closePath();
        ctx.fill('nonzero');
      }
    }
  }

  // Right column: 1/7, 4/9, 5/6, 3/8 side-by-side confusion pairs at 33px cell scale (1:1 and 2x)
  const pairs = [[1, 7], [4, 9], [5, 6], [3, 8]];
  ctx.fillStyle = INK;
  ctx.font = '700 12px monospace';
  ctx.fillText('33px 1:1 PAIRS', 730, 56);
  for (let p = 0; p < pairs.length; p++) {
    const [a, b] = pairs[p];
    const py = 68 + p * 54;
    ctx.fillStyle = '#444444';
    ctx.font = '600 11px monospace';
    ctx.fillText(`${a}/${b}`, 726, py + 20);
    for (let k = 0; k < 2; k++) {
      const digit = k === 0 ? a : b;
      const px = 760 + k * 44;
      ctx.strokeStyle = '#999999';
      ctx.lineWidth = 1;
      ctx.strokeRect(px, py, 33, 33);
      ctx.fillStyle = INK;
      for (const flat of spec.digits33[digit]) {
        ctx.beginPath();
        ctx.moveTo(flat[0] + px, flat[1] + py);
        for (let i = 2; i < flat.length; i += 2) ctx.lineTo(flat[i] + px, flat[i + 1] + py);
        ctx.closePath();
        ctx.fill('nonzero');
      }
    }
  }

  // Bottom section: 18 open-bowl lod_note micro-skeletons (9 digits x 2 variants) at 3x zoom + 33px 1:1 3x3 grid
  ctx.fillStyle = INK;
  ctx.font = '700 12px monospace';
  ctx.fillText('18 OPEN-BOWL lod_note MICRO-SKELETONS (9x2 @ 3x ZOOM + 33px/37px/62px 1:1 CELLS)', 16, 294);
  for (let v = 0; v < 2; v++) {
    const oy = 310 + v * 54;
    ctx.fillStyle = '#444444';
    ctx.font = '600 11px monospace';
    ctx.fillText(`n${v}`, 16, oy + 24);
    for (let d = 1; d <= 9; d++) {
      const ox = 46 + (d - 1) * 56;
      ctx.strokeStyle = '#CCCCCC';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox, oy, 40, 40);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const poly of spec.noteSkeletons[d][v]) {
        ctx.beginPath();
        for (let i = 0; i < poly.length; i += 2) {
          const x = ox + 7 + poly[i] * 26;
          const y = oy + 5 + poly[i + 1] * 30;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }

  // 1:1 33px / 37px / 62px M_alpha + full 3x3 notes + Hint [ ] + Proofread caret comparison
  let cx = 580;
  for (const sample of spec.cellSamples) {
    const sc = sample.cellCss;
    const sg = sample.radial;
    const cy = 326;
    ctx.fillStyle = '#444444';
    ctx.font = '600 11px monospace';
    ctx.fillText(`${sc}px`, cx, cy - 8);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx, cy, sc, sc);
    // M_alpha chamfer
    const mid = sg.haloEnd + (sg.mOut - sg.haloEnd) * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx + mid + sg.bevel, cy + mid);
    ctx.lineTo(cx + sc - mid - sg.bevel, cy + mid);
    ctx.lineTo(cx + sc - mid, cy + mid + sg.bevel);
    ctx.lineTo(cx + sc - mid, cy + sc - mid - sg.bevel);
    ctx.lineTo(cx + sc - mid - sg.bevel, cy + sc - mid);
    ctx.lineTo(cx + mid + sg.bevel, cy + sc - mid);
    ctx.lineTo(cx + mid, cy + sc - mid - sg.bevel);
    ctx.lineTo(cx + mid, cy + mid + sg.bevel);
    ctx.closePath();
    ctx.stroke();
    // All 9 notes
    ctx.lineWidth = sg.noteStrokeW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let d = 1; d <= 9; d++) {
      const rect = sample.noteSlotRects[d];
      for (const poly of spec.noteSkeletons[d][0]) {
        ctx.beginPath();
        for (let i = 0; i < poly.length; i += 2) {
          const x = cx + rect.x + poly[i] * rect.width;
          const y = cy + rect.y + poly[i + 1] * rect.height;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    cx += sc + 36;
  }

  return true;
}

export const tests = [
  {
    name: 'W3-S1-03: 1-bit monochrome proxy renders at 33px, 37px, and 62px with zero sub-cell overlap and crisp M_alpha & digit separation',
    viewports: ['desktop'],
    async run(t) {
      for (const tc of PROXY_CASES) {
        const payload = buildShowcasePayload(tc.layoutInput);
        t.equal(payload.cellCss, tc.expectedCellCss, `${tc.id} cellCss matches ${tc.expectedCellCss}px`);

        const audit = await t.page.evaluate(renderAndAuditInPage, { payload, titleLabel: tc.label });

        // Zero sub-cell pixel overlaps across every active channel & 3x3 note
        t.equal(audit.overlaps.mAlphaVsNotes, 0, `${tc.id}: M_alpha rim must have 0px overlap with 3x3 notes`);
        t.equal(audit.overlaps.mAlphaVsHintVein, 0, `${tc.id}: M_alpha rim must have 0px overlap with Vein Hint [ ]`);
        t.equal(audit.overlaps.mAlphaVsConflict, 0, `${tc.id}: M_alpha rim must have 0px overlap with Conflict oval`);
        t.equal(audit.overlaps.mAlphaVsProofread, 0, `${tc.id}: M_alpha rim must have 0px overlap with Proofread '^' caret`);
        t.equal(audit.overlaps.conflictVsProofread, 0, `${tc.id}: Conflict '//' must have 0px overlap with Proofread '^' caret`);
        t.equal(audit.overlaps.mAlphaVsFocusBars, 0, `${tc.id}: M_alpha rim must have 0px overlap with outward Focus Ring`);
        t.equal(audit.overlaps.noteSlotCrossOverlap, 0, `${tc.id}: 3x3 note slots must have 0px cross-slot bleed`);

        // Crisp 1/7, 4/9, 5/6, 3/8 silhouette separation & open 6/8/9 bowls
        for (const [pairKey, dist] of Object.entries(audit.pairSeparations)) {
          t.expect(dist >= 0.25, `${tc.id}: ${pairKey} pixel XOR separation ${dist} must be >= 0.25`);
        }
        t.expect(audit.openBowlPx.digit6 > 0, `${tc.id}: digit 6 lower bowl must remain visibly open (enclosedPx=${audit.openBowlPx.digit6})`);
        t.expect(audit.openBowlPx.digit8 > 0, `${tc.id}: digit 8 counters must remain visibly open (enclosedPx=${audit.openBowlPx.digit8})`);
        t.expect(audit.openBowlPx.digit9 > 0, `${tc.id}: digit 9 upper bowl must remain visibly open (enclosedPx=${audit.openBowlPx.digit9})`);

        // Unmistakable 1-bit M_alpha chamfered-octagon silhouette visibility across all 9 Vein cells
        t.expect(audit.minVeinWallCoverage >= 0.85, `${tc.id}: all 9 M_alpha cells must show intact rim walls (min=${audit.minVeinWallCoverage})`);
        t.equal(audit.maxRegularWallInk, 0, `${tc.id}: regular empty cells must have 0 rim ink`);
        t.expect(audit.mAlphaHubInkPx > 0, `${tc.id}: (4,4) hub renders ink pixels`);

        const totalOverlapPx = Object.values(audit.overlaps).reduce((a, b) => a + b, 0);
        t.log(
          `${tc.id} audit: overlaps=${totalOverlapPx}, sep=${JSON.stringify(audit.pairSeparations)}, ` +
          `bowls=${JSON.stringify(audit.openBowlPx)}, veinWall=${audit.minVeinWallCoverage}`,
        );

        await t.shot(tc.shotName, { wait: false });
      }

      // Render zoomed 1-bit specimen plate for human visual inspection
      const scratch = new Float32Array(256);
      const variants62 = {};
      const digits33 = {};
      for (let d = 1; d <= 9; d++) {
        variants62[d] = [];
        for (let v = 0; v < 3; v++) {
          const rig = getPlayerGlyphRig(d, v);
          const polys = [];
          for (let s = 0; s < rig.strokeCount; s++) {
            const n = buildStrokeRibbonPolygon(rig, s, 1.0, 0, 0, 62, 0, scratch);
            polys.push(Array.from(scratch.subarray(0, n * 2)));
          }
          variants62[d].push(polys);
        }
        const rig33 = getPlayerGlyphRig(d, 0);
        const polys33 = [];
        for (let s = 0; s < rig33.strokeCount; s++) {
          const n = buildStrokeRibbonPolygon(rig33, s, 1.0, 0, 0, 33, 0, scratch);
          polys33.push(Array.from(scratch.subarray(0, n * 2)));
        }
        digits33[d] = polys33;
      }

      const cellSamples = PROXY_CASES.map((tc) => {
        const m = computeBoardLayoutMetrics(tc.layoutInput);
        const noteSlotRects = {};
        for (let d = 1; d <= 9; d++) noteSlotRects[d] = computeNoteSlotRect(0, 0, m.radial, d);
        return { cellCss: m.cellCss, radial: m.radial, noteSlotRects };
      });

      await t.page.evaluate(renderPairsCloseupInPage, {
        variants62,
        digits33,
        noteSkeletons: NOTE_MICRO_SKELETONS,
        cellSamples,
      });
      await t.shot('04-monochrome-pairs-closeup', { wait: false });
    },
  },
];
