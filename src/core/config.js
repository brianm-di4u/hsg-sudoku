// Layer 0: Canonical frozen configuration, dual-polarity Machado-CVD palettes,
// material/lighting constants, DPR/radial LOD rules, budgets, and 8-layer DAG map.
// Zero upward or circular imports; inline.mjs safe (no export*, no reassigned export let).

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  if (ArrayBuffer.isView(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) {
      deepFreeze(child);
    }
  }
  return value;
}

export const APP_META = deepFreeze({
  slug: 'hsg-sudoku',
  title: 'Central Avenue Sudoku',
  masthead: 'The Central Avenue Press',
  established: 1924,
  subtitle: 'Est. 1924 · Heritage Print Edition',
  saveKey: 'hsg-sudoku:save:v1',
  schemaVersion: 1,
  seedDomain: 'hsg-sudoku|v1',
});

// Canonical 8-layer downward-only acyclic ES module DAG (wf-6/CONTRACT.md Section 5.2)
export const DAG_LAYERS = deepFreeze({
  'core/config.js': 0,
  'core/prng.js': 0,
  'core/rig-context.js': 0,
  'core/houses.js': 0,
  'core/human-solver.js': 1,
  'core/transforms.js': 1,
  'core/daily.js': 1,
  'core/save.js': 1,
  'data/seeds-packed.js': 1,
  'data/clippings.js': 1,
  'core/state.js': 2,
  'render/layout-metrics.js': 3,
  'render/glyph-rigs.js': 3,
  'render/offscreen-cache.js': 3,
  'render/art-loader.js': 3,
  'audio/webaudio-engine.js': 4,
  'render/motion-fsm.js': 5,
  'render/broadsheet-canvas.js': 5,
  'ui/ui-motion.js': 5,
  'ui/portal-scores.js': 6,
  'ui/broadsheet-ui.js': 6,
  'main.js': 7,
});

// Frozen Daylight (P6 linen-postcard) & Night Lamp dual-polarity hex matrices.
// 256 Daylight pairs (8 foregrounds x 8 distinct surfaces x 4 vision modes)
// + 288 Night Lamp pairs (8 foregrounds x 9 distinct surfaces x 4 vision modes) = 544 pairs.
// Zero pure #000000/#FFFFFF (CD-WF2-01); calibrated WF-6 HC hairlines (#786F5D / #8E8475)
// and upgraded Night RM refusal (#38312B) (CD-WF6-04, CD-WF6-08).
export const PALETTES = deepFreeze({
  daylight: {
    id: 'daylight',
    colorScheme: 'light',
    themeColor: '#F3E9D2',
    surfaces: {
      cell_bg: '#FBF6EA',
      cell_hint_spot: '#FBF6EA',
      cell_vein: '#EBF3E9',
      cell_peer: '#F0E6D2',
      cell_vein_peer: '#E1ECDF',
      cell_match: '#DFECF8',
      cell_vein_match: '#D5E8E7',
      cell_hint_dim: '#EAE0CA',
      sheet_bg: '#F3E9D2',
    },
    distinctSurfaces: [
      'cell_bg',
      'cell_vein',
      'cell_peer',
      'cell_vein_peer',
      'cell_match',
      'cell_vein_match',
      'cell_hint_dim',
      'sheet_bg',
    ],
    foregrounds: {
      given_digit: '#1E1A17',
      player_digit: '#2B3F66',
      notes_3x3: '#4A5675',
      focus_ring: '#1B5E9E',
      conflict_first: '#A82614',
      proofread_check: '#854B00',
      m_alpha_vein: '#216343',
      smart_hint_proof: '#5E347A',
    },
    accents: {
      m_alpha_vein_focus: '#174B32',
      grid_hairline: '#A59B86',
      grid_box_rule: '#2A2420',
      patina_grain_max: '#F6EFE1',
      ghost_smudge_max: '#F3ECE0',
      ghost_decor_rules: '#DFD5BF',
      margin_info_text: '#4A5675',
      cta_primary_bg: '#1F2F5C',
      cta_primary_fg: '#FBF6EA',
      tabletop_surround: '#3D4941',
      tabletop_surround_alt: '#474B44',
      crumb_fill: '#D4B5A4',
      crumb_alpha: 0.90,
      rm_refusal_fill: '#EFE5CF',
      rm_refusal_bar: '#2A2420',
      house_sweep_ink: '#1F2F5C',
    },
    highContrast: {
      given_digit: '#1E1A17',
      player_digit: '#182A4D',
      notes_3x3: '#33415C',
      grid_hairline: '#786F5D',
      m_alpha_vein_solid: '#174B32',
    },
    chrome: {
      sheet_bg: '#F3E9D2',
      drawer_bg: '#F7F0E0',
      keycap_bg: '#FBF6EA',
      keycap_hover: '#F6EFE0',
      keycap_pressed: '#F0E7D4',
      keycap_retired_bg: '#EFE6D1',
      keycap_retired_fg: '#4A5675',
      keycap_disabled_bg: '#ECE3CE',
      keycap_disabled_fg: '#5E594E',
      keycap_border: '#6B6251',
      disabled_border: '#857B69',
      slip_proofread_bg: '#F8EFE0',
      slip_proofread_fg: '#854B00',
      slip_hint_bg: '#F7F1E2',
      slip_hint_fg: '#5E347A',
      slip_vein_bg: '#EBF3E9',
      slip_vein_fg: '#216343',
      slip_danger_bg: '#F9ECE8',
      slip_danger_fg: '#A82614',
    },
  },
  night_lamp: {
    id: 'night_lamp',
    colorScheme: 'dark',
    themeColor: '#1C1815',
    surfaces: {
      cell_bg: '#231F1B',
      cell_hint_spot: '#362E27',
      cell_vein: '#1E2A23',
      cell_peer: '#362E27',
      cell_vein_peer: '#25362C',
      cell_match: '#203245',
      cell_vein_match: '#1E3538',
      cell_hint_dim: '#191613',
      sheet_bg: '#1C1815',
    },
    distinctSurfaces: [
      'cell_bg',
      'cell_hint_spot',
      'cell_vein',
      'cell_peer',
      'cell_vein_peer',
      'cell_match',
      'cell_vein_match',
      'cell_hint_dim',
      'sheet_bg',
    ],
    foregrounds: {
      given_digit: '#F3E9D2',
      player_digit: '#C0D2EC',
      notes_3x3: '#A9B5C4',
      focus_ring: '#6EB8F7',
      conflict_first: '#FA8E78',
      proofread_check: '#EEB342',
      m_alpha_vein: '#7BCE9F',
      smart_hint_proof: '#D3A6F4',
    },
    accents: {
      m_alpha_vein_focus: '#9EE0B9',
      grid_hairline: '#574E43',
      grid_box_rule: '#D8CCB4',
      patina_grain_max: '#2A2520',
      ghost_smudge_max: '#312B25',
      ghost_decor_rules: '#2E2823',
      margin_info_text: '#B5AB99',
      cta_primary_bg: '#EAE0C8',
      cta_primary_fg: '#1C1815',
      tabletop_surround: '#14110E',
      tabletop_surround_lit: '#241E18',
      crumb_fill: '#7E6E64',
      crumb_alpha: 0.78,
      rm_refusal_fill: '#38312B',
      rm_refusal_bar: '#D8CCB4',
      house_sweep_ink: '#EAE0C8',
    },
    highContrast: {
      given_digit: '#F3E9D2',
      player_digit: '#D8E7FA',
      notes_3x3: '#C4CFDC',
      grid_hairline: '#8E8475',
      m_alpha_vein_solid: '#9EE0B9',
    },
    chrome: {
      sheet_bg: '#1C1815',
      drawer_bg: '#211D19',
      keycap_bg: '#26211D',
      keycap_hover: '#2E2823',
      keycap_pressed: '#352F29',
      keycap_retired_bg: '#221E1A',
      keycap_retired_fg: '#A9B5C4',
      keycap_disabled_bg: '#201C18',
      keycap_disabled_fg: '#9B9284',
      keycap_border: '#948979',
      disabled_border: '#766D60',
      slip_proofread_bg: '#2B2318',
      slip_proofread_fg: '#EEB342',
      slip_hint_bg: '#261F2D',
      slip_hint_fg: '#D3A6F4',
      slip_vein_bg: '#1E2A23',
      slip_vein_fg: '#7BCE9F',
      slip_danger_bg: '#2E1F1C',
      slip_danger_fg: '#FA8E78',
    },
  },
});

// Dry-matte paper grain, binary smudge, and Night Lamp woodcut <feColorMatrix> parameters (WF-3 Section 2B/2C).
export const BOARD_MATERIAL = deepFreeze({
  boardGrainAlphaDay: 0.0065,
  hintDimGrainAlphaDay: 0.0,
  boardGrainAlphaNight: 0.008,
  marginGrainAlphaDay: 0.013,
  marginGrainAlphaNight: 0.015,
  highContrastBoardGrainAlpha: 0.0,
  grainTileSizePx: 256,
  smudgeRadiusRatio: 0.55,
  smudgeDecalVariants: 3,
  smudgeDecalSizePx: 64,
  dryToothMinCellPx: 42,
  rmRefusalDurationMs: 180,
  rmRefusalBarHeightPx: 1.5,
});
// Include the audit thresholds and SVG reference matrix only for tooling.
export const MATERIAL_CONFIG = deepFreeze({
  ...BOARD_MATERIAL,
  smudgeMaxDeltaDay: 0.0702,
  smudgeMaxLStarNight: 6.43,
  dryToothOuterRatio: 0.15,
  nightWoodcutColorMatrix: [
    0.3917, -1.0370, -0.1047, 0, 0.94,
    -0.3083, -0.3370, -0.1047, 0, 0.91,
    -0.3083, -1.0370, 0.5953, 0, 0.85,
    0, 0, 0, 1, 0,
  ],
});

// Stage-5 Layer 0-1 atmospheric lighting presets (strictly 0.0% Layer-2 interior board vignette/fold).
export const VERANDA_MIN_WIDTH = 768;
export const LIGHTING_PRESETS = deepFreeze({
  daylight: {
    kelvin: 5200,
    shadowAngleDeg: 315,
    layer2VignetteAlpha: 0.0,
    layer2FoldAlpha: 0.0,
    sheetNw: '#F5ECD6',
    sheetSe: '#EFE4CD',
    verandaMinWidthPx: VERANDA_MIN_WIDTH,
    maxFoldDelta: 0.025,
  },
  night_lamp: {
    kelvin: 2800,
    shadowAngleDeg: 315,
    layer2VignetteAlpha: 0.0,
    layer2FoldAlpha: 0.0,
    blotterHot: '#241E18',
    blotterEdge: '#14110E',
    marginHot: '#261F18',
    marginEdge: '#161310',
    bayerOrder: 2,
    maxFoldDelta: 0.025,
  },
});

// DPR ceilings, cell size bands, and WF-6 Section 3.1 zero-overlap 33-62px radial constants.
export const DPR_LOD_RULES = deepFreeze({
  maxDprMobile: 3.0,
  maxDprDesktop: 2.5,
  desktopBreakpointPx: 768,
  minCellPx: 33,
  maxCellPx: 62,
  radial: {
    compactMaxCellExclusive: 42,
    focusBoxOutCompact: 2.0,
    focusBoxOutStandard: 2.5,
    focusHairOutCompact: 1.5,
    focusHairOutStandard: 1.75,
    haloCompact: 0.75,
    haloStandard: 1.0,
    mOutCompact: 1.75,
    mOutStandard: 2.0,
    bevelLandscape: 2.25,
    bevelPortrait: 2.5,
    bevelDesktop: 3.25,
    hcMAlphaStrokeBoostPx: 0.35,
    hcMAlphaStrokeBoostMinCellPx: 42,
    hcNoteStrokeBoostPx: 0.20,
    hcNoteStrokeBoostMinCellPx: 38,
    hintVeinInnerGap: 0.35,
    hintVeinBandCompact: 0.90,
    hintVeinBandStandard: 1.00,
    conflictOvalRadiusRatio: 0.39,
    conflictStrokeW: 1.6,
    proofreadHalfWRatio: 0.065,
    proofreadHalfWMin: 2.0,
    proofreadHalfWMax: 3.8,
    proofreadStrokeW: 1.6,
    proofreadWallGap: 0.75,
    proofreadTopGap: 1.5,
    proofreadLegHeightRatio: 1.15,
    noteStrokeCompact: 0.85,
    noteStrokeStandard: 1.0,
    noteMaxHeightLandscape: 7.4,
    mAlphaDpr1SingleStrokePx: 1.0,
    nibEdgeTuckThresholdPx: 16,
    nibBleedPx: 20,
  },
});

// Byte, VRAM, latency, and WebAudio limiter ceilings (WF-3 Section 4B, WF-6 Section 4.2 & 5.3, OD-W5-01).
// Only the live limits are needed during play. Tooling imports the complete budget.
export const GAME_LIMITS = deepFreeze({
  maxFullBoardBuffers: 2,
  audioLimiterCeiling: 0.851,
  audioLimiterLinearKnee: 0.70,
  houseSweepCooldownMs: 1500,
  undoStackLimit: 200,
  initialArtIdleCapMs: 1500,
});
export const BUDGETS = deepFreeze({
  ...GAME_LIMITS,
  indexHtmlSoftBytes: 650 * 1024,
  indexHtmlHardBytes: 750 * 1024,
  indexHtmlGzipHardBytes: 210 * 1024,
  webpTotalHardBytes: 3584 * 1024,
  fontWoff2HardBytes: 35 * 1024,
  fontCssHardBytes: 200 * 1024,
  seedsPackedHardBytes: 32 * 1024,
  maxActiveDrawCalls: 45,
  targetPeakDrawCalls: 35,
  vramMobile360Bytes: Math.round(10.5 * 1024 * 1024),
  vramMobile414Bytes: Math.round(13.5 * 1024 * 1024),
  vramDesktop1440Bytes: Math.round(16.5 * 1024 * 1024),
  maxJsHeapBytes: 14 * 1024 * 1024,
  frameBudgetMs: 16.67,
  hintLatencyP95Ms: 8.0,
  hintLatencyMaxMs: 16.0,
  audioPeakGate: 0.95,
  defaultSfxVolume: 0.75,
  defaultMusicVolume: 0.40,
  defaultMusicEnabled: false,
  defaultSfxEnabled: true,
});

// Canonical default preferences (WF-6 Section 2.7 + ratified OWNER-DECISIONS.json).
export const DEFAULT_PREFS = deepFreeze({
  theme: 'daylight',
  highContrast: false,
  largePrint: false,
  motionPref: 'system',
  inputStyle: 'smart',
  keyboardPreset: 'standard',
  singleKeyShortcuts: true,
  sfxEnabled: true,
  sfxVolume: 0.75,
  musicEnabled: false,
  musicVolume: 0.40,
  pureNewsprint: false,
  conflictFirst: true,
  relaxedDefault: false,
  openDirectToDesk: false,
  deskHandedness: 'right',
});

export function getPalette(theme) {
  return theme === 'night_lamp' ? PALETTES.night_lamp : PALETTES.daylight;
}

export function getEffectiveDpr(rawDpr, viewportWidth) {
  const safeDpr = Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1;
  const cap = viewportWidth >= DPR_LOD_RULES.desktopBreakpointPx
    ? DPR_LOD_RULES.maxDprDesktop
    : DPR_LOD_RULES.maxDprMobile;
  return Math.min(safeDpr, cap);
}

// Single-source WF-6 Section 3.1 zero-overlap sub-cell radial coordinate calculation.
export function computeRadialGeometry(cellCss) {
  const r = DPR_LOD_RULES.radial;
  const c = Number(cellCss);
  const compact = c < r.compactMaxCellExclusive;
  const mOut = compact ? r.mOutCompact : r.mOutStandard;
  const haloEnd = compact ? r.haloCompact : r.haloStandard;
  const bevel = c < 36 ? r.bevelLandscape : (compact ? r.bevelPortrait : r.bevelDesktop);
  const focusBoxOut = compact ? r.focusBoxOutCompact : r.focusBoxOutStandard;
  const focusHairOut = compact ? r.focusHairOutCompact : r.focusHairOutStandard;
  const hintVeinOuter = mOut + r.hintVeinInnerGap;
  const hintVeinInner = hintVeinOuter + (compact ? r.hintVeinBandCompact : r.hintVeinBandStandard);
  const hintClassicOuter = haloEnd + r.hintVeinInnerGap;
  const hintClassicInner = hintClassicOuter + 1.0;
  const conflictRadius = r.conflictOvalRadiusRatio * c;
  const conflictStrokeW = r.conflictStrokeW;
  const proofreadHalfW = Math.min(r.proofreadHalfWMax, Math.max(r.proofreadHalfWMin, r.proofreadHalfWRatio * c));
  const proofreadStrokeW = r.proofreadStrokeW;
  const proofreadHalfStroke = proofreadStrokeW * 0.5;
  const proofreadPeakX = c - mOut - r.proofreadWallGap - proofreadHalfW - proofreadHalfStroke;
  const proofreadPeakY = mOut + r.proofreadTopGap;
  const proofreadLegH = proofreadHalfW * r.proofreadLegHeightRatio;
  const proofreadRightEdge = proofreadPeakX + proofreadHalfW + proofreadHalfStroke;
  const proofreadLeftEdge = proofreadPeakX - proofreadHalfW - proofreadHalfStroke;
  const zoneCInset = mOut;
  const zoneCWidth = c - 2 * zoneCInset;
  const slotWidth = zoneCWidth / 3;
  const noteMaxHeight = c < 36 ? Math.min(r.noteMaxHeightLandscape, 0.26 * c) : 0.26 * c;
  const noteStrokeW = c < r.hcNoteStrokeBoostMinCellPx ? r.noteStrokeCompact : r.noteStrokeStandard;
  const hcMAlphaBoost = c >= r.hcMAlphaStrokeBoostMinCellPx ? r.hcMAlphaStrokeBoostPx : 0.0;
  const hcNoteBoost = c >= r.hcNoteStrokeBoostMinCellPx ? r.hcNoteStrokeBoostPx : 0.0;

  return {
    cellCss: c,
    compact,
    haloEnd,
    mOut,
    bevel,
    focusBoxOut,
    focusHairOut,
    hintVeinOuter,
    hintVeinInner,
    hintClassicOuter,
    hintClassicInner,
    conflictRadius,
    conflictStrokeW,
    proofreadHalfW,
    proofreadStrokeW,
    proofreadPeakX,
    proofreadPeakY,
    proofreadLegH,
    proofreadRightEdge,
    proofreadLeftEdge,
    zoneCInset,
    zoneCWidth,
    slotWidth,
    noteMaxHeight,
    noteStrokeW,
    hcMAlphaBoost,
    hcNoteBoost,
  };
}
