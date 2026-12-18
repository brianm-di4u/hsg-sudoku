// Layer 3: Single-source integer BoardLayoutMetrics across all responsive breakpoints.
// Drives BOTH Canvas 2D rendering (pointer-events: none) and flush Voronoi role="grid" DOM
// buttons (<= 0.5px alignment delta, 0px dead divider gaps, 0px scroll).
// Strictly imports L0 config.js & houses.js only (downward-only acyclic DAG, inline.mjs safe).

import {
  DPR_LOD_RULES,
  computeRadialGeometry,
  getEffectiveDpr,
} from '../core/config.js';
import { BOARD_SIZE, CELL_COUNT } from '../core/houses.js';

export const BREAKPOINTS = Object.freeze({
  MOBILE_LANDSCAPE: 'mobile_landscape',
  MOBILE_PORTRAIT: 'mobile_portrait',
  TABLET_PORTRAIT: 'tablet_portrait',
  DESKTOP_TWO_COL: 'desktop_two_col',
  DESKTOP_WIDE: 'desktop_wide',
});

export const CONTROL_MIN_TOUCH_PX = 44;
export const INLINE_HINT_MIN_SPARE_H = 68;
export const MOBILE_INLINE_HINT_MIN_SPARE_H = 118;
export const EMERGENCY_SPLIT_HEIGHT_PX = 517;

export function classifyBreakpoint(width, height) {
  const w = Math.max(1, Math.floor(Number(width) || 360));
  const h = Math.max(1, Math.floor(Number(height) || 640));
  const aspect = w / h;

  // WF-5 Section 3A Band 5: Mobile Landscape Compact (max-height: 540px and aspect > 1.2)
  if (h <= 540 && aspect > 1.2) {
    return BREAKPOINTS.MOBILE_LANDSCAPE;
  }
  // WF-5 Section 3A Band 4: Mobile Portrait (max-width: 767px)
  if (w < 768) {
    return BREAKPOINTS.MOBILE_PORTRAIT;
  }
  // WF-5 Section 3A Band 3: Stacked Portrait Tablet (768..839px and min-height: 541px)
  if (w < 840) {
    return BREAKPOINTS.TABLET_PORTRAIT;
  }
  // WF-5 Section 3A Band 2: Desktop 2-Column & Wide Tablet (840..1159px)
  if (w < 1160) {
    return BREAKPOINTS.DESKTOP_TWO_COL;
  }
  // WF-5 Section 3A Band 1: Desktop Wide (>= 1160px)
  return BREAKPOINTS.DESKTOP_WIDE;
}

export function snapHairline(posCss, dpr = 1) {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return (Math.round(posCss * safeDpr) + 0.5) / safeDpr;
}

export function getGridLineWidths(breakpoint) {
  const isMobile =
    breakpoint === BREAKPOINTS.MOBILE_PORTRAIT ||
    breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
  if (isMobile) {
    // 2 + 1 + 1 + 2 + 1 + 1 + 2 + 1 + 1 + 2 = 14px exact integer grid lines
    return Object.freeze({ outer: 2, box: 2, hairline: 1, totalGridLinePx: 14 });
  }
  // 4 + 1 + 1 + 3 + 1 + 1 + 3 + 1 + 1 + 4 = 20px exact integer grid lines
  return Object.freeze({ outer: 4, box: 3, hairline: 1, totalGridLinePx: 20 });
}

export function buildGridAxisOffsets(cellCss, lineWidths) {
  const coords = new Int32Array(BOARD_SIZE + 1);
  let pos = lineWidths.outer;
  for (let i = 0; i < BOARD_SIZE; i++) {
    coords[i] = pos;
    pos += cellCss;
    if (i < BOARD_SIZE - 1) {
      pos += lineWidths.pitchGap || ((i === 2 || i === 5) ? lineWidths.box : lineWidths.hairline);
    }
  }
  coords[BOARD_SIZE] = pos; // exact end edge of cell 8 (= boardPx - outer)
  return coords;
}

export function computeBoardLayoutMetrics(input = {}) {
  const viewportWidth = Math.max(240, Math.floor(Number(input.width ?? input.viewportWidth) || 1280));
  const viewportHeight = Math.max(240, Math.floor(Number(input.height ?? input.viewportHeight) || 800));
  const rawDpr = Number(input.dpr ?? input.devicePixelRatio ?? 1);
  const safeTop = Math.max(0, Math.floor(Number(input.safeTop ?? 0) || 0));
  const safeRight = Math.max(0, Math.floor(Number(input.safeRight ?? 0) || 0));
  const safeBottom = Math.max(0, Math.floor(Number(input.safeBottom ?? 0) || 0));
  const safeLeft = Math.max(0, Math.floor(Number(input.safeLeft ?? 0) || 0));
  const rawZoomTier = input.zoomTier;
  const zoomTier = rawZoomTier === 'text_only'
    ? 'text_only'
    : (rawZoomTier === 'compact' || rawZoomTier === 'compact_icon' || rawZoomTier === 'standard'
      ? rawZoomTier
      : 'full');

  const usableW = Math.max(240, viewportWidth - safeLeft - safeRight);
  const usableH = Math.max(1, viewportHeight - safeTop - safeBottom);
  const breakpoint = classifyBreakpoint(viewportWidth, viewportHeight);
  const effectiveDpr = getEffectiveDpr(rawDpr, viewportWidth);
  let lineWidths = getGridLineWidths(breakpoint);
  let totalGridLinePx = lineWidths.totalGridLinePx;

  const maxCell = DPR_LOD_RULES.maxCellPx; // 62
  const minCellDefault = DPR_LOD_RULES.minCellPx; // 33

  let headerHeightPx = 56;
  let postSolveRibbonHeightPx = 56;
  let controlsHeightPx = 0;
  let rightPaneWidthPx = 0;
  let leftGhostColPx = 0;
  let gutterPx = 0;
  let availBoardW = usableW;
  let availBoardH = usableH;
  let boardScreenX = safeLeft;
  let boardScreenY = safeTop;
  let externalKeyMinW = CONTROL_MIN_TOUCH_PX;
  let externalKeyMinH = CONTROL_MIN_TOUCH_PX;
  let showTabletop = false;
  let showLeftGhostCol = false;
  let showPassivePencil = false;
  let sheetMaxWidthPx = usableW;
  let emergencyCompact = false;
  let emergencyNarrowHeader = false;
  let spareH = 0;
  let hintDockMode = 'right_rail';
  let minCell = minCellDefault;
  const sideTray = breakpoint === BREAKPOINTS.TABLET_PORTRAIT && usableH <= 640;
  const physicalLeft = input.physicalLeft ?? safeLeft, physicalRight = input.physicalRight ?? safeRight;
  const landscape = breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE;
  const portrait = breakpoint === BREAKPOINTS.MOBILE_PORTRAIT;
  let navigatorWidth = 0;

  if (breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE) {
    // Band 5: Two-Column Landscape Folio — zero top masthead above board.
    headerHeightPx = 44; // Right-pane compact top strip only
    postSolveRibbonHeightPx = 44;
    const boardMarginV = viewportHeight >= 375 ? 6 : 1;
    gutterPx = 8;
    const sidePad = 4;
    // Right pane >= 248px (44px strip + 3x3 Digit Pad + 2x3 Actions)
    if (usableH < 299 && usableW >= 752) navigatorWidth = 150;
    const minRightPane = Math.max(205, Math.min(248, usableW - 297 - 16));
    const tentativeBoardH = Math.max(180, usableH - 2 * boardMarginV);
    // Reserve the even contact pitch before giving spare width to the tray.
    const maxBoardFromH = tentativeBoardH < 297 ? Math.floor(tentativeBoardH / BOARD_SIZE) * BOARD_SIZE
      : Math.floor((tentativeBoardH - totalGridLinePx) / BOARD_SIZE) * BOARD_SIZE + totalGridLinePx;
    rightPaneWidthPx = Math.max(minRightPane, Math.min(340, usableW - sidePad * 2 - gutterPx - maxBoardFromH - navigatorWidth));
    availBoardW = Math.max(180, usableW - sidePad * 2 - gutterPx - rightPaneWidthPx - navigatorWidth);
    availBoardH = tentativeBoardH;
    externalKeyMinW = Math.max(CONTROL_MIN_TOUCH_PX, Math.floor((rightPaneWidthPx - 16) / 3));
    externalKeyMinH = CONTROL_MIN_TOUCH_PX;
    controlsHeightPx = usableH;
    hintDockMode = 'two_state';
    showTabletop = false;
    showLeftGhostCol = false;
    showPassivePencil = false;
    if (usableH < 310 || (viewportHeight >= 375 && usableH < 330)) {
      emergencyCompact = true;
      minCell = 24;
    }
  } else if (breakpoint === BREAKPOINTS.MOBILE_PORTRAIT) {
    // Band 4: Mobile Portrait — edge-to-edge newsprint, 48px header, art=1 chrome synced per height band (CD-WF6-31).
    headerHeightPx = 48;
    postSolveRibbonHeightPx = 48;
    emergencyNarrowHeader = usableW < 356;
    const sideMargin = 2;
    let verticalGaps = 16;
    if (viewportHeight >= 800) {
      // >=800px: 48px header + 174px art=1 controls (two 50px ergonomic digit rows, W6-S1-04) + 18px exact folio/body/rail gaps = 240px.
      controlsHeightPx = zoomTier === 'text_only' ? 290 : 174;
      verticalGaps = 14 + Math.max(0, 4 - safeBottom);
    } else if (viewportHeight >= 740) {
      // 740-799px: 48px header (0px mini-masthead per CD-WF5-04) + 166px art=1 controls + 8px folio pad + 16px gaps = 238px.
      controlsHeightPx = zoomTier === 'text_only' ? 270 : 166;
      verticalGaps = 16 + 2 + Math.max(0, 6 - safeBottom);
    } else if (viewportHeight >= 680) {
      // 680-739px: 48px header + 184px art=1 controls + 10px bottom pad + 18px gaps = 260px.
      controlsHeightPx = zoomTier === 'text_only' ? 284 : 184;
      verticalGaps = 18 + Math.max(0, 10 - safeBottom);
    } else {
      // <680px compact mobile: 48px header + 142px Action+5+5 Pad + 16px gaps = 206px.
      controlsHeightPx = zoomTier === 'text_only' ? 248 : 142;
      verticalGaps = 16;
    }
    const physicalW = viewportWidth - physicalLeft - physicalRight;
    const minimum = (viewportWidth < 414 ? 33 : 44) * BOARD_SIZE;
    availBoardW = Math.min(physicalW, Math.max(minimum, input.android
      ? viewportWidth - Math.max(24, physicalLeft) - Math.max(24, physicalRight)
      : physicalW - sideMargin * 2));
    availBoardH = usableH - headerHeightPx - controlsHeightPx - verticalGaps;
    if (usableH < EMERGENCY_SPLIT_HEIGHT_PX) {
      emergencyCompact = true;
      minCell = 24;
    }
    const padInnerW = usableW - 8;
    externalKeyMinW = Math.floor((padInnerW - 16) / 5);
    externalKeyMinH = CONTROL_MIN_TOUCH_PX;
    showTabletop = false;
    showLeftGhostCol = false;
    showPassivePencil = false;
  } else if (breakpoint === BREAKPOINTS.TABLET_PORTRAIT) {
    // Band 3: Stacked Portrait Tablet (768..839px, vh >= 541px).
    headerHeightPx = 56;
    postSolveRibbonHeightPx = 56;
    controlsHeightPx = 106; // 52px 1x9+Erase + 8px gap + 46px 5-btn Action Bar
    const verandaMarginV = usableH <= 620 ? 4 : 16;
    const verticalGaps = usableH <= 620 ? 12 : 16;
    const sideMargin = 16;
    availBoardW = usableW - sideMargin * 2;
    availBoardH = usableH - headerHeightPx - controlsHeightPx - verandaMarginV * 2 - verticalGaps;
    if (sideTray) {
      rightPaneWidthPx = 244;
      gutterPx = 10;
      availBoardW = usableW - 28 - gutterPx - rightPaneWidthPx;
      availBoardH = usableH - headerHeightPx - 22;
      controlsHeightPx = availBoardH;
    }
    externalKeyMinW = 60;
    externalKeyMinH = 46;
    showTabletop = true;
    showLeftGhostCol = false;
    showPassivePencil = false;
  } else if (breakpoint === BREAKPOINTS.DESKTOP_TWO_COL) {
    // Band 2: Desktop 2-Column & Wide Tablet (840..1159px, vh >= 541px).
    headerHeightPx = usableH < 620 ? 56 : (usableH < 760 ? 72 : 88);
    postSolveRibbonHeightPx = 56;
    rightPaneWidthPx = 242;
    gutterPx = 24;
    const padH = usableW < 920 ? 16 : 24;
    const padV = usableH < 620 ? 12 : 16;
    availBoardW = usableW - rightPaneWidthPx - gutterPx - padH * 2;
    availBoardH = usableH - headerHeightPx - padV * 2;
    controlsHeightPx = availBoardH;
    externalKeyMinW = 74;
    externalKeyMinH = usableH < 620 ? 44 : 46;
    hintDockMode = 'right_rail';
    showTabletop = true;
    showLeftGhostCol = false;
    showPassivePencil = false;
  } else {
    // Band 1: Desktop Wide (>= 1160px, vh >= 541px) — centered broadsheet with generous Royal typewriter tray at >= 1180px.
    const isGenerousWide = viewportWidth >= 1180;
    headerHeightPx = usableH < 620 ? 56 : (usableH < 760 ? 72 : 88);
    postSolveRibbonHeightPx = 56;
    leftGhostColPx = 168;
    rightPaneWidthPx = isGenerousWide ? 256 : 242;
    gutterPx = 24;
    const sheetW = isGenerousWide ? Math.min(1100, usableW - 32) : Math.min(1080, usableW - 32);
    sheetMaxWidthPx = sheetW;
    const innerPadH = 22;
    const padV = usableH < 620 ? 12 : 16;
    availBoardW = sheetW - leftGhostColPx - rightPaneWidthPx - gutterPx * 2 - innerPadH * 2;
    availBoardH = usableH - headerHeightPx - padV * 2;
    controlsHeightPx = availBoardH;
    externalKeyMinW = isGenerousWide ? 78 : 74;
    externalKeyMinH = usableH < 620 ? 44 : 46;
    hintDockMode = 'right_rail';
    showTabletop = true;
    showLeftGhostCol = true;
    showPassivePencil = isGenerousWide;
  }

  const rawCell = Math.floor((Math.min(availBoardW, availBoardH) - totalGridLinePx) / BOARD_SIZE);
  let cellCss = Math.max(minCell, Math.min(maxCell, rawCell));
  // When the usual alternating rule widths cost a whole contact, use an
  // even pitch. Reserve a two-pixel channel, shared equally by neighbours.
  const limit = Math.min(availBoardW, availBoardH);
  if ((portrait || landscape) && (rawCell + 1 < (portrait && viewportWidth >= 414 ? 44 : 33) || rawCell < minCell)) {
    cellCss = Math.max(1, Math.floor(limit / BOARD_SIZE) - 2);
    totalGridLinePx = 2 * BOARD_SIZE;
    lineWidths = { outer: 1, hairline: 1, box: 2, pitchGap: 2, totalGridLinePx };
  }
  const boardPx = cellCss * BOARD_SIZE + totalGridLinePx;

  // Compute live spareH and dynamic Hint docking on stacked layouts (Band 3 & Band 4).
  if (breakpoint === BREAKPOINTS.MOBILE_PORTRAIT || breakpoint === BREAKPOINTS.TABLET_PORTRAIT) {
    spareH = Math.max(0, Math.floor(availBoardH - boardPx));
    const minInlineSpare = breakpoint === BREAKPOINTS.MOBILE_PORTRAIT
      ? MOBILE_INLINE_HINT_MIN_SPARE_H
      : INLINE_HINT_MIN_SPARE_H;
    hintDockMode = sideTray || (breakpoint === BREAKPOINTS.MOBILE_PORTRAIT && zoomTier === 'text_only')
      ? 'two_state'
      : (spareH >= minInlineSpare ? 'inline' : 'two_state');
  } else {
    spareH = Math.max(0, Math.floor(availBoardH - boardPx));
  }

  // Compute screen-space top-left origin of the 9x9 board for bleed & Col-8/Row-0 tuck math.
  if (breakpoint === BREAKPOINTS.MOBILE_LANDSCAPE) {
    const totalContentW = boardPx + gutterPx + rightPaneWidthPx + navigatorWidth;
    boardScreenX = safeLeft + Math.max(4, Math.floor((usableW - totalContentW) / 2));
    boardScreenY = safeTop + Math.max(1, Math.floor((usableH - boardPx) / 2));
  } else if (breakpoint === BREAKPOINTS.MOBILE_PORTRAIT || breakpoint === BREAKPOINTS.TABLET_PORTRAIT) {
    boardScreenX = safeLeft + Math.floor((usableW - boardPx - gutterPx - rightPaneWidthPx) / 2);
    if (portrait) boardScreenX = Math.max(physicalLeft, Math.min(boardScreenX, viewportWidth - physicalRight - boardPx));
    const topSpace = breakpoint === BREAKPOINTS.TABLET_PORTRAIT
      ? (usableH <= 620 ? 4 : 16) + headerHeightPx + 6
      : headerHeightPx + 8;
    boardScreenY = safeTop + topSpace;
  } else if (breakpoint === BREAKPOINTS.DESKTOP_TWO_COL) {
    const totalContentW = boardPx + gutterPx + rightPaneWidthPx;
    boardScreenX = safeLeft + Math.max(16, Math.floor((usableW - totalContentW) / 2));
    boardScreenY = safeTop + headerHeightPx + (usableH < 620 ? 12 : 16);
  } else {
    const sheetW = sheetMaxWidthPx;
    const sheetX = safeLeft + Math.floor((usableW - sheetW) / 2);
    const innerPadH = 22;
    boardScreenX = sheetX + innerPadH + leftGhostColPx + gutterPx;
    boardScreenY = safeTop + headerHeightPx + (usableH < 620 ? 12 : 16);
  }

  // Clipped 20px nib bleed fields (WF-5 Section 3B, WF-6 Section 3.5 & 4.4).
  const maxBleed = DPR_LOD_RULES.radial.nibBleedPx; // 20
  const availRightMarginPx = Math.max(0, Math.floor((viewportWidth - physicalRight) - (boardScreenX + boardPx)));
  const availTopMarginPx = Math.max(0, Math.floor(boardScreenY - safeTop));
  const rightBleedPx = Math.min(maxBleed, availRightMarginPx);
  const topBleedPx = Math.min(maxBleed, availTopMarginPx);
  const boardOriginX = 0;
  const boardOriginY = topBleedPx;
  const nibTuckThreshold = DPR_LOD_RULES.radial.nibEdgeTuckThresholdPx; // 16
  const nibTuckRight = rightBleedPx < nibTuckThreshold;
  const nibTuckTop = topBleedPx < nibTuckThreshold;

  const canvasCssWidth = boardPx + rightBleedPx;
  const canvasCssHeight = boardPx + topBleedPx;
  const canvasPixelWidth = Math.round(canvasCssWidth * effectiveDpr);
  const canvasPixelHeight = Math.round(canvasCssHeight * effectiveDpr);

  // Integer colX[0..9] & rowY[0..9] inside board coordinates [0..boardPx].
  const colX = buildGridAxisOffsets(cellCss, lineWidths);
  const rowY = buildGridAxisOffsets(cellCss, lineWidths);

  // Radial clearances, cell rects, Zone C safe-boxes, and flush Voronoi zero-gap hitboxes.
  const radial = computeRadialGeometry(cellCss);
  const cellRect = new Array(CELL_COUNT);
  const zoneCRect = new Array(CELL_COUNT);
  const voronoiRect = new Array(CELL_COUNT);

  const vColBounds = new Int32Array(BOARD_SIZE + 1);
  const vRowBounds = new Int32Array(BOARD_SIZE + 1);
  vColBounds[0] = 0;
  vRowBounds[0] = 0;
  for (let i = 1; i < BOARD_SIZE; i++) {
    vColBounds[i] = Math.floor((colX[i - 1] + cellCss + colX[i]) / 2);
    vRowBounds[i] = Math.floor((rowY[i - 1] + cellCss + rowY[i]) / 2);
  }
  vColBounds[BOARD_SIZE] = boardPx;
  vRowBounds[BOARD_SIZE] = boardPx;

  for (let r = 0; r < BOARD_SIZE; r++) {
    const y = rowY[r];
    const vy = vRowBounds[r];
    const vh = vRowBounds[r + 1] - vy;
    for (let c = 0; c < BOARD_SIZE; c++) {
      const idx = r * BOARD_SIZE + c;
      const x = colX[c];
      const vx = vColBounds[c];
      const vw = vColBounds[c + 1] - vx;
      cellRect[idx] = { x, y, width: cellCss, height: cellCss };
      zoneCRect[idx] = {
        x: x + radial.zoneCInset,
        y: y + radial.zoneCInset,
        width: radial.zoneCWidth,
        height: radial.zoneCWidth,
      };
      voronoiRect[idx] = { x: vx, y: vy, width: vw, height: vh };
    }
  }

  return {
    viewportWidth,
    viewportHeight,
    usableW,
    usableH,
    sideTray, navigatorWidth, physicalLeft, physicalRight,
    safeInsets: { top: safeTop, right: safeRight, bottom: safeBottom, left: safeLeft },
    breakpoint,
    effectiveDpr,
    lineWidths,
    totalGridLinePx,
    cellCss,
    boardPx,
    colX,
    rowY,
    cellRect,
    zoneCRect,
    voronoiRect,
    radial,
    headerHeightPx,
    postSolveRibbonHeightPx,
    controlsHeightPx,
    rightPaneWidthPx,
    leftGhostColPx,
    sheetMaxWidthPx,
    gutterPx,
    boardScreenX,
    boardScreenY,
    topBleedPx,
    rightBleedPx,
    boardOriginX,
    boardOriginY,
    availTopMarginPx,
    availRightMarginPx,
    nibTuckTop,
    nibTuckRight,
    canvasCssWidth,
    canvasCssHeight,
    canvasPixelWidth,
    canvasPixelHeight,
    spareH,
    hintDockMode,
    zoomTier,
    externalKeyMinW,
    externalKeyMinH,
    showTabletop,
    showLeftGhostCol,
    showPassivePencil,
    emergencyCompact,
    emergencyNarrowHeader,
  };
}

// Fast Voronoi point-to-cell lookup in board-local CSS coordinates [0..boardPx].
export function hitTestBoardPoint(metrics, boardX, boardY) {
  if (!metrics) return -1;
  if (boardX < 0 || boardY < 0 || boardX >= metrics.boardPx || boardY >= metrics.boardPx) {
    return -1;
  }
  let col = BOARD_SIZE - 1;
  let row = BOARD_SIZE - 1;
  for (let i = 0; i < BOARD_SIZE; i++) {
    const r = metrics.voronoiRect[i];
    if (boardX < r.x + r.width) { col = i; break; }
  }
  for (let i = 0; i < BOARD_SIZE; i++) {
    const r = metrics.voronoiRect[i * BOARD_SIZE];
    if (boardY < r.y + r.height) { row = i; break; }
  }
  return row * BOARD_SIZE + col;
}
