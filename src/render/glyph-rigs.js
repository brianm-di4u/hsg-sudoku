// Layer 3: 27-variant #2 graphite Bezier skeletons, 32-step 2/3-power-law curvature-velocity
// LUTs (shared with L4 webaudio-engine.js), self-intersection-safe single-polygon ribbon
// builder, and 18 open-bowl lod_note micro-skeletons (9 digits x 2 variants).
// Pure math (zero DOM); imports strictly L0 prng.js (downward-only acyclic DAG).

import { fnv1a32 } from '../core/prng.js';

export const LUT_STEPS = 32;
export const PLAYER_VARIANT_COUNT = 3;
export const NOTE_VARIANT_COUNT = 2;
export const PLAYER_FRAME0_BITE = 0.12;
const strokePhase = t => PLAYER_FRAME0_BITE + (1 - PLAYER_FRAME0_BITE) * t;
export const NOTE_FRAME0_BITE = 0.18;
export const PEN_LIFT_MS = 28;
export const CASCADE_FLOOR_MS = 160;
export const FINAL_DIGIT_MS = 160;
export const MITER_CLAMP_RATIO = 1.35;

export const DIGIT_DURATIONS_MS = Object.freeze({
  1: 160, 2: 190, 3: 195, 4: 205, 5: 210, 6: 195, 7: 175, 8: 220, 9: 200,
});

export const STROKE_TIMING_MS = Object.freeze({
  4: Object.freeze({ s1: 85, lift: 28, s2: 92 }),
  5: Object.freeze({ s1: 125, lift: 28, s2: 57 }),
});

export const NOTE_DURATIONS_MS = Object.freeze({
  1: 80, 2: 95, 3: 95, 4: 110, 5: 110, 6: 95, 7: 95, 8: 110, 9: 95,
});

// Compact chained cubic encoding in [0..100]: [x0,y0, cx1,cy1,cx2,cy2,x1,y1, ...].
// Decodes cleanly to exact [0..1] 8-float cubic segments (<= 8 cubics / variant, ~2.8 KB JS).
const PACKED_PLAYER_CUBICS = {
  1: [
    [[39,18,43,13,48,9,52,6,51,35,50,65,50,94]],
    [[40,19,44,14,49,9,53,6,52,36,49,66,48,94]],
    [[39,17,44,12,48,8,52,6,52,36,51,66,51,94]],
  ],
  2: [
    [[24,24,28,9,46,5,62,9,78,13,78,32,65,48,52,64,34,78,22,92,42,91,61,92,79,91]],
    [[25,22,30,8,49,6,64,10,77,15,76,34,62,50,48,65,33,79,23,93,43,94,62,90,80,92]],
    [[23,25,27,10,45,6,60,8,76,12,77,30,66,46,53,62,35,77,21,91,41,90,60,92,78,90]],
  ],
  3: [
    [[25,18,34,6,60,5,71,15,79,23,72,43,44,47,76,50,82,72,68,85,56,95,34,95,22,83]],
    [[27,16,37,7,62,6,72,17,78,26,70,44,46,48,77,52,80,74,66,87,54,96,32,93,23,81]],
    [[24,20,33,7,58,5,70,14,77,23,71,42,43,46,75,49,81,70,69,84,57,94,35,94,21,84]],
  ],
  4: [
    [[24,8,23,25,21,42,19,58,41,57,63,57,84,56],[64,7,64,36,63,65,62,94]],
    [[26,9,24,26,22,42,20,57,42,58,64,56,85,55],[65,8,64,37,63,66,63,94]],
    [[23,8,22,25,20,43,18,59,40,58,62,58,83,57],[63,7,63,35,62,65,61,93]],
  ],
  5: [
    [[28,8,27,21,26,34,25,46,43,39,68,41,76,57,83,75,66,94,44,94,33,94,25,89,20,83],[28,8,45,8,61,7,77,7]],
    [[29,9,28,21,26,34,26,45,44,38,70,42,77,59,82,76,64,95,43,93,32,93,24,88,21,82],[29,9,46,8,62,8,78,8]],
    [[27,8,26,21,25,35,24,47,42,40,67,41,75,56,82,74,66,93,45,94,34,94,25,90,20,84],[27,8,44,7,60,7,76,8]],
  ],
  6: [
    [[67,10,51,4,31,16,25,40,19,62,22,86,46,93,71,97,82,75,75,59,69,45,44,43,24,60]],
    [[69,11,52,5,33,18,26,42,20,64,23,87,47,94,72,96,81,73,74,57,67,44,43,44,25,61]],
    [[66,9,49,5,30,15,24,39,18,61,21,85,45,93,70,96,81,76,75,60,68,46,45,44,23,59]],
  ],
  7: [
    [[20,9,40,8,60,8,80,8,66,34,50,64,37,94]],
    [[21,10,41,9,60,8,79,9,64,35,48,65,39,94]],
    [[19,8,39,8,59,9,81,8,67,32,51,63,36,93]],
  ],
  8: [
    [[50,7,30,7,21,22,29,36,35,44,45,47,53,50,74,56,84,74,72,87,60,97,35,96,25,84,15,71,27,54,48,47,69,40,79,25,71,14,65,7,57,7,50,7]],
    [[51,7,31,8,22,23,30,37,36,45,46,48,54,51,75,57,83,75,71,88,59,96,34,95,25,83,16,70,28,54,49,47,70,40,78,24,70,13,64,7,58,7,51,7]],
    [[49,7,29,7,21,21,28,35,34,43,44,46,52,49,73,55,83,73,72,86,61,96,36,96,26,85,16,72,27,55,47,47,68,41,78,26,71,15,65,8,56,7,49,7]],
  ],
  9: [
    [[73,28,72,12,58,6,44,8,26,11,19,28,27,41,35,52,62,52,73,28,71,54,59,78,36,93]],
    [[74,29,73,13,59,7,45,8,27,12,20,29,28,42,36,51,63,51,74,29,72,55,58,79,38,93]],
    [[72,27,71,11,57,6,43,8,25,10,19,27,26,40,34,51,61,51,72,27,70,53,57,77,35,92]],
  ],
};

// 18 dedicated zero-jitter open-bowl lod_note micro-skeletons (9 digits x 2 variants, <= 10 verts, ~0.7 KB JS).
const PACKED_NOTES = {
  1: [[[40,18,52,8,52,92]], [[42,16,53,8,51,92]]],
  2: [[[22,24,48,8,76,22,72,44,22,90,80,90]], [[24,22,50,8,77,24,70,46,23,91,79,90]]],
  3: [[[24,16,66,8,74,32,44,48,78,66,66,92,22,84]], [[26,15,68,9,73,34,46,48,77,68,64,92,23,82]]],
  4: [[[24,8,18,58,84,58],[64,8,64,92]], [[26,9,20,57,85,57],[65,8,63,92]]],
  5: [[[26,10,24,46,62,46,78,68,54,92,22,84],[26,10,78,10]], [[28,10,25,45,64,47,77,70,52,92,23,83],[28,10,79,10]]],
  6: [[[68,10,32,26,22,64,48,92,78,72,58,48,26,56]], [[70,11,34,28,23,66,50,92,77,70,56,48,27,58]]],
  7: [[[18,10,80,10,38,92]], [[20,10,81,10,40,92]]],
  8: [[[50,48,24,26,50,8,76,26,50,48,78,72,50,92,22,72,50,48]], [[50,48,25,27,51,8,75,27,50,48,77,73,49,92,23,71,50,48]]],
  9: [[[74,30,50,8,22,28,48,50,74,30,64,68,34,92]], [[73,29,48,8,23,29,49,50,73,29,62,69,36,92]]],
};

function decodeChainedCubics(flat) {
  const segs = [];
  for (let i = 2; i < flat.length; i += 6) {
    segs.push(Object.freeze([
      flat[i - 2] / 100, flat[i - 1] / 100,
      flat[i] / 100, flat[i + 1] / 100,
      flat[i + 2] / 100, flat[i + 3] / 100,
      flat[i + 4] / 100, flat[i + 5] / 100,
    ]));
  }
  return Object.freeze(segs);
}

const decodedNotes = {};
for (let d = 1; d <= 9; d++) {
  decodedNotes[d] = Object.freeze(
    PACKED_NOTES[d].map((v) => Object.freeze(v.map((p) => Object.freeze(p.map((n) => n / 100))))),
  );
}
export const NOTE_MICRO_SKELETONS = Object.freeze(decodedNotes);

export function evalCubicPoint(seg, t) {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return [
    a * seg[0] + b * seg[2] + c * seg[4] + d * seg[6],
    a * seg[1] + b * seg[3] + c * seg[5] + d * seg[7],
  ];
}

export function evalCubicDeriv(seg, t) {
  const mt = 1 - t;
  const a = 3 * mt * mt;
  const b = 6 * mt * t;
  const c = 3 * t * t;
  return [
    a * (seg[2] - seg[0]) + b * (seg[4] - seg[2]) + c * (seg[6] - seg[4]),
    a * (seg[3] - seg[1]) + b * (seg[5] - seg[3]) + c * (seg[7] - seg[5]),
  ];
}

export function evalCubicSecondDeriv(seg, t) {
  const mt = 1 - t;
  return [
    6 * mt * (seg[4] - 2 * seg[2] + seg[0]) + 6 * t * (seg[6] - 2 * seg[4] + seg[2]),
    6 * mt * (seg[5] - 2 * seg[3] + seg[1]) + 6 * t * (seg[7] - 2 * seg[5] + seg[3]),
  ];
}

function buildStrokeLut(segments, stationCount) {
  const densePerSeg = 24;
  const totalDense = segments.length * densePerSeg;
  const px = new Float32Array(totalDense + 1);
  const py = new Float32Array(totalDense + 1);
  const tx = new Float32Array(totalDense + 1);
  const ty = new Float32Array(totalDense + 1);
  const kap = new Float32Array(totalDense + 1);
  const cumS = new Float32Array(totalDense + 1);

  let idx = 0;
  let arc = 0;
  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    for (let k = s === 0 ? 0 : 1; k <= densePerSeg; k++) {
      const t = k / densePerSeg;
      const [x, y] = evalCubicPoint(seg, t);
      const [dx, dy] = evalCubicDeriv(seg, t);
      const [ddx, ddy] = evalCubicSecondDeriv(seg, t);
      const spd = Math.hypot(dx, dy) || 1e-6;
      if (idx > 0) arc += Math.hypot(x - px[idx - 1], y - py[idx - 1]);
      px[idx] = x; py[idx] = y;
      tx[idx] = dx / spd; ty[idx] = dy / spd;
      kap[idx] = Math.min(25, Math.abs(dx * ddy - dy * ddx) / (spd * spd * spd));
      cumS[idx++] = arc;
    }
  }

  const totalLen = Math.max(1e-5, cumS[idx - 1]);
  const xOut = new Float32Array(stationCount);
  const yOut = new Float32Array(stationCount);
  const txOut = new Float32Array(stationCount);
  const tyOut = new Float32Array(stationCount);
  const kappaOut = new Float32Array(stationCount);
  const speedOut = new Float32Array(stationCount);
  const arcOut = new Float32Array(stationCount);
  const timeOut = new Float32Array(stationCount);
  const widthOut = new Float32Array(stationCount);

  let cur = 0;
  for (let i = 0; i < stationCount; i++) {
    const frac = stationCount === 1 ? 0 : i / (stationCount - 1);
    const targetS = frac * totalLen;
    while (cur < idx - 2 && cumS[cur + 1] < targetS) cur++;
    const a = cumS[cur + 1] > cumS[cur] ? Math.min(1, Math.max(0, (targetS - cumS[cur]) / (cumS[cur + 1] - cumS[cur]))) : 0;
    const dtx = tx[cur] + (tx[cur + 1] - tx[cur]) * a;
    const dty = ty[cur] + (ty[cur + 1] - ty[cur]) * a;
    const tm = Math.hypot(dtx, dty) || 1;
    const ux = dtx / tm;
    const uy = dty / tm;
    const kv = kap[cur] + (kap[cur + 1] - kap[cur]) * a;
    const env = Math.min(Math.min(1, frac / 0.14), Math.min(1, (1 - frac) / 0.16));

    xOut[i] = px[cur] + (px[cur + 1] - px[cur]) * a;
    yOut[i] = py[cur] + (py[cur + 1] - py[cur]) * a;
    txOut[i] = ux;
    tyOut[i] = uy;
    kappaOut[i] = kv;
    speedOut[i] = 1 / Math.cbrt(1 + 1.8 * kv);
    arcOut[i] = frac;
    widthOut[i] = 0.60 + (0.40 + Math.max(0, uy) * 0.22) * env;
  }

  let cumT = 0;
  for (let i = 1; i < stationCount; i++) {
    cumT += Math.max(1e-5, arcOut[i] - arcOut[i - 1]) / Math.max(0.05, 0.5 * (speedOut[i - 1] + speedOut[i]));
    timeOut[i] = cumT;
  }
  const totalT = Math.max(1e-5, timeOut[stationCount - 1]);
  for (let i = 0; i < stationCount; i++) {
    timeOut[i] = i === 0 ? 0 : (i === stationCount - 1 ? 1 : timeOut[i] / totalT);
  }

  return Object.freeze({
    length: totalLen, stationCount, x: xOut, y: yOut, tx: txOut, ty: tyOut,
    kappa: kappaOut, speed: speedOut, arc: arcOut, time: timeOut, widthFactor: widthOut,
  });
}

function buildDigitRig(digit, variant, rawStrokes) {
  const durationMs = DIGIT_DURATIONS_MS[digit];
  const timing = STROKE_TIMING_MS[digit] || null;
  const strokeCount = rawStrokes.length;
  const cubicCount = rawStrokes.reduce((acc, st) => acc + st.length, 0);
  const stations = strokeCount === 1
    ? [LUT_STEPS]
    : (() => {
        const n1 = Math.max(8, Math.min(LUT_STEPS - 8, Math.round(LUT_STEPS * (timing.s1 / (timing.s1 + timing.s2)))));
        return [n1, LUT_STEPS - n1];
      })();

  const strokeLuts = rawStrokes.map((segs, i) => buildStrokeLut(segs, stations[i]));
  const timeLut = new Float32Array(LUT_STEPS);
  const arcLut = new Float32Array(LUT_STEPS);
  const speedLut = new Float32Array(LUT_STEPS);
  const xLut = new Float32Array(LUT_STEPS);
  const yLut = new Float32Array(LUT_STEPS);
  const strokeIdLut = new Uint8Array(LUT_STEPS);
  let liftWindowNorm = null;
  let liftWindowMs = null;

  if (strokeCount === 1) {
    const st = strokeLuts[0];
    timeLut.set(st.time); arcLut.set(st.arc); speedLut.set(st.speed);
    xLut.set(st.x); yLut.set(st.y);
  } else {
    const [st0, st1] = strokeLuts;
    const totalArc = st0.length + st1.length;
    const t1End = timing.s1 / durationMs;
    const t2Start = (timing.s1 + timing.lift) / durationMs;
    const t2Span = timing.s2 / durationMs;
    const s0W = st0.length / totalArc;
    const s1W = st1.length / totalArc;
    liftWindowNorm = Object.freeze([Number(t1End.toFixed(4)), Number(t2Start.toFixed(4))]);
    liftWindowMs = Object.freeze([timing.s1, timing.s1 + timing.lift]);
    let k = 0;
    for (let i = 0; i < st0.stationCount; i++, k++) {
      timeLut[k] = st0.time[i] * t1End; arcLut[k] = st0.arc[i] * s0W;
      speedLut[k] = st0.speed[i]; xLut[k] = st0.x[i]; yLut[k] = st0.y[i]; strokeIdLut[k] = 0;
    }
    for (let i = 0; i < st1.stationCount; i++, k++) {
      arcLut[k] = i === 0 ? Math.min(1, s0W + 1e-4) : s0W + st1.arc[i] * s1W;
      timeLut[k] = i === st1.stationCount - 1 ? 1 : t2Start + st1.time[i] * t2Span;
      speedLut[k] = st1.speed[i]; xLut[k] = st1.x[i]; yLut[k] = st1.y[i]; strokeIdLut[k] = 1;
    }
  }

  const audioSpeedCurve = new Float32Array(LUT_STEPS);
  for (let i = 0; i < LUT_STEPS; i++) {
    const u = strokePhase(i / (LUT_STEPS - 1));
    if (liftWindowNorm && u > liftWindowNorm[0] && u < liftWindowNorm[1]) {
      audioSpeedCurve[i] = 0;
    } else {
      let lo = 0;
      while (lo < LUT_STEPS - 2 && timeLut[lo + 1] < u) lo++;
      const a = timeLut[lo + 1] > timeLut[lo] ? Math.min(1, Math.max(0, (u - timeLut[lo]) / (timeLut[lo + 1] - timeLut[lo]))) : 0;
      audioSpeedCurve[i] = speedLut[lo] + (speedLut[lo + 1] - speedLut[lo]) * a;
    }
  }

  return Object.freeze({
    digit, variant, durationMs, strokeCount, cubicCount,
    penLiftMs: timing ? timing.lift : 0,
    liftWindowNorm, liftWindowMs, strokes: Object.freeze(rawStrokes),
    strokeLuts: Object.freeze(strokeLuts),
    timeLut, arcLut, speedLut, xLut, yLut, strokeIdLut, audioSpeedCurve,
  });
}

const rigsByDigit = {};
for (let d = 1; d <= 9; d++) {
  rigsByDigit[d] = Object.freeze(
    PACKED_PLAYER_CUBICS[d].map((packedStrokes, v) => buildDigitRig(d, v, packedStrokes.map(decodeChainedCubics))),
  );
}
export const PLAYER_GLYPH_RIGS = Object.freeze(rigsByDigit);

export function getPlayerGlyphRig(digit, variant = 0) {
  const list = PLAYER_GLYPH_RIGS[digit];
  if (!list) throw new Error(`Invalid digit ${digit}`);
  return list[((variant % PLAYER_VARIANT_COUNT) + PLAYER_VARIANT_COUNT) % PLAYER_VARIANT_COUNT];
}

export function getNoteMicroSkeleton(digit, variant = 0) {
  const list = NOTE_MICRO_SKELETONS[digit];
  if (!list) throw new Error(`Invalid note digit ${digit}`);
  return list[((variant % NOTE_VARIANT_COUNT) + NOTE_VARIANT_COUNT) % NOTE_VARIANT_COUNT];
}

export function selectGlyphVariant(puzzleInstanceId, cellIdx, digit) {
  const row = (cellIdx / 9) | 0;
  const box = ((row / 3) | 0) * 3 + (((cellIdx % 9) / 3) | 0);
  return (fnv1a32(`${puzzleInstanceId}|${cellIdx}|${digit}`) + box + row) % PLAYER_VARIANT_COUNT;
}

export function selectGlyphHandStyle(puzzleInstanceId, cellIdx, digit) {
  const h = fnv1a32(`${puzzleInstanceId}|style|${cellIdx}|${digit}`);
  const cantDeg = -2.0 + ((h & 0xffff) / 65535) * 5.0;
  return {
    variant: selectGlyphVariant(puzzleInstanceId, cellIdx, digit),
    cantDeg,
    cantRad: (cantDeg * Math.PI) / 180,
    scaleFactor: 0.985 + (((h >>> 16) & 0xff) / 255) * 0.03,
    jitterX: (((h >>> 24) & 0xff) / 255 - 0.5) * 0.03,
    jitterY: (((h >>> 8) & 0xff) / 255 - 0.5) * 0.03,
  };
}

export function getEffectiveDurationMs(digit, opts = {}) {
  const base = DIGIT_DURATIONS_MS[digit] || 190;
  if (opts.isFinal81st) return FINAL_DIGIT_MS;
  if (opts.cascadeStreak >= 2 && (opts.interInputMs ?? 999) <= 350) {
    return Math.max(CASCADE_FLOOR_MS, Math.round(base * 0.82));
  }
  return base;
}

export function getAudioStrokeLut(digit, variant = 0, opts = {}) {
  const rig = getPlayerGlyphRig(digit, variant);
  const durationMs = getEffectiveDurationMs(digit, opts);
  const liftWindowNorm = rig.liftWindowNorm?.map(u => (u - PLAYER_FRAME0_BITE) / (1 - PLAYER_FRAME0_BITE)) ?? null;
  return {
    digit: rig.digit,
    variant: rig.variant,
    durationMs,
    strokeCount: rig.strokeCount,
    speedCurve: rig.audioSpeedCurve,
    liftWindowNorm,
    liftWindowMs: liftWindowNorm?.map(t => Math.round(t * durationMs)) ?? null,
  };
}

function sampleStrokeAtTime(st, localTime) {
  const n = st.stationCount;
  if (localTime <= 0) return { x: st.x[0], y: st.y[0], arc: 0 };
  if (localTime >= 1) return { x: st.x[n - 1], y: st.y[n - 1], arc: 1 };
  let lo = 0;
  while (lo < n - 2 && st.time[lo + 1] < localTime) lo++;
  const a = st.time[lo + 1] > st.time[lo] ? (localTime - st.time[lo]) / (st.time[lo + 1] - st.time[lo]) : 0;
  return {
    x: st.x[lo] + (st.x[lo + 1] - st.x[lo]) * a,
    y: st.y[lo] + (st.y[lo + 1] - st.y[lo]) * a,
    arc: st.arc[lo] + (st.arc[lo + 1] - st.arc[lo]) * a,
  };
}

export function evalStrokePose(digit, variant, elapsedMs, opts = {}) {
  const rig = getPlayerGlyphRig(digit, variant);
  const durationMs = getEffectiveDurationMs(digit, opts);
  const normT = durationMs > 0 ? Math.min(1, Math.max(0, Number(elapsedMs) || 0) / durationMs) : 1;
  const uTime = strokePhase(normT);
  const done = normT >= 1;

  if (rig.strokeCount === 1) {
    const p = sampleStrokeAtTime(rig.strokeLuts[0], uTime);
    return { done, uTime, strokeIndex: 0, strokeProgress: [p.arc, 0], airborne: false, airborneLiftPx: 0, nibX: p.x, nibY: p.y, nibAlpha: done ? 0 : 0.72 };
  }

  const [t1End, t2Start] = rig.liftWindowNorm;
  const [st0, st1] = rig.strokeLuts;
  if (uTime <= t1End) {
    const p = sampleStrokeAtTime(st0, t1End > 0 ? uTime / t1End : 1);
    return { done: false, uTime, strokeIndex: 0, strokeProgress: [p.arc, 0], airborne: false, airborneLiftPx: 0, nibX: p.x, nibY: p.y, nibAlpha: 0.72 };
  }
  if (uTime < t2Start) {
    const f = (uTime - t1End) / (t2Start - t1End);
    const l0 = st0.stationCount - 1;
    return {
      done: false, uTime, strokeIndex: 0, strokeProgress: [1, 0], airborne: true,
      airborneLiftPx: 4.0 * Math.sin(Math.PI * f),
      nibX: st0.x[l0] + (st1.x[0] - st0.x[l0]) * f,
      nibY: st0.y[l0] + (st1.y[0] - st0.y[l0]) * f,
      nibAlpha: 0.55,
    };
  }
  const p = sampleStrokeAtTime(st1, Math.min(1, (uTime - t2Start) / (1 - t2Start)));
  return { done, uTime, strokeIndex: 1, strokeProgress: [1, p.arc], airborne: false, airborneLiftPx: 0, nibX: p.x, nibY: p.y, nibAlpha: done ? 0 : 0.72 };
}

const SLX = new Float32Array(64);
const SLY = new Float32Array(64);
const SRX = new Float32Array(64);
const SRY = new Float32Array(64);

export function buildStrokeRibbonPolygon(rig, strokeIdx, arcProgress, cellX, cellY, cellCss, cantRad = 0, outBuf = new Float32Array(256)) {
  const st = rig.strokeLuts[strokeIdx];
  if (!st || arcProgress <= 0) return 0;

  const box = 0.64 * cellCss;
  const ox = cellX + (cellCss - box) * 0.5;
  const oy = cellY + (cellCss - box) * 0.5;
  const cx = cellX + cellCss * 0.5;
  const cy = cellY + cellCss * 0.5;
  const cosC = Math.cos(cantRad);
  const sinC = Math.sin(cantRad);
  const baseW = Math.max(1.62, Math.min(2.60, cellCss * 0.048));
  const prog = Math.min(1, Math.max(0.01, arcProgress));
  let sc = 0;

  for (let i = 0; i < st.stationCount; i++) {
    const past = st.arc[i] > prog;
    let nx, ny, ntx, nty, wf;
    if (!past) {
      nx = st.x[i]; ny = st.y[i]; ntx = st.tx[i]; nty = st.ty[i]; wf = st.widthFactor[i];
    } else if (i > 0) {
      const f = st.arc[i] > st.arc[i - 1] ? (prog - st.arc[i - 1]) / (st.arc[i] - st.arc[i - 1]) : 0;
      nx = st.x[i - 1] + (st.x[i] - st.x[i - 1]) * f;
      ny = st.y[i - 1] + (st.y[i] - st.y[i - 1]) * f;
      const rx = st.tx[i - 1] + (st.tx[i] - st.tx[i - 1]) * f;
      const ry = st.ty[i - 1] + (st.ty[i] - st.ty[i - 1]) * f;
      const m = Math.hypot(rx, ry) || 1;
      ntx = rx / m; nty = ry / m;
      wf = st.widthFactor[i - 1] + (st.widthFactor[i] - st.widthFactor[i - 1]) * f;
    } else break;

    const px0 = ox + nx * box - cx;
    const py0 = oy + ny * box - cy;
    const wx = cx + px0 * cosC - py0 * sinC;
    const wy = cy + px0 * sinC + py0 * cosC;
    const wtx = ntx * cosC - nty * sinC;
    const wty = ntx * sinC + nty * cosC;
    const hw = Math.min(0.5 * baseW * wf * MITER_CLAMP_RATIO, 0.5 * baseW * wf);

    let lx = wx - wty * hw;
    let ly = wy + wtx * hw;
    let rx = wx + wty * hw;
    let ry = wy - wtx * hw;
    if (sc > 0) {
      if ((lx - SLX[sc - 1]) * wtx + (ly - SLY[sc - 1]) * wty < 0) { lx = 0.5 * (SLX[sc - 1] + lx); ly = 0.5 * (SLY[sc - 1] + ly); }
      if ((rx - SRX[sc - 1]) * wtx + (ry - SRY[sc - 1]) * wty < 0) { rx = 0.5 * (SRX[sc - 1] + rx); ry = 0.5 * (SRY[sc - 1] + ry); }
    }
    SLX[sc] = lx; SLY[sc] = ly; SRX[sc] = rx; SRY[sc] = ry; sc++;
    if (past) break;
  }
  if (sc < 2) return 0;

  let o = 0;
  for (let i = 0; i < sc; i++) { outBuf[o++] = SLX[i]; outBuf[o++] = SLY[i]; }
  const hMx = 0.5 * (SLX[sc - 1] + SRX[sc - 1]);
  const hMy = 0.5 * (SLY[sc - 1] + SRY[sc - 1]);
  const hR = 0.35 * Math.hypot(SLX[sc - 1] - SRX[sc - 1], SLY[sc - 1] - SRY[sc - 1]);
  const hDx = hMx - 0.5 * (SLX[sc - 2] + SRX[sc - 2]);
  const hDy = hMy - 0.5 * (SLY[sc - 2] + SRY[sc - 2]);
  const hM = Math.hypot(hDx, hDy) || 1;
  outBuf[o++] = hMx + (hDx / hM) * hR; outBuf[o++] = hMy + (hDy / hM) * hR;

  for (let i = sc - 1; i >= 0; i--) { outBuf[o++] = SRX[i]; outBuf[o++] = SRY[i]; }
  const sMx = 0.5 * (SLX[0] + SRX[0]);
  const sMy = 0.5 * (SLY[0] + SRY[0]);
  const sR = 0.35 * Math.hypot(SLX[0] - SRX[0], SLY[0] - SRY[0]);
  const sDx = sMx - 0.5 * (SLX[1] + SRX[1]);
  const sDy = sMy - 0.5 * (SLY[1] + SRY[1]);
  const sM = Math.hypot(sDx, sDy) || 1;
  outBuf[o++] = sMx + (sDx / sM) * sR; outBuf[o++] = sMy + (sDy / sM) * sR;

  return o >> 1;
}

export function computeNoteSlotRect(cellX, cellY, radial, digit) {
  const idx = digit - 1;
  const sw = radial.slotWidth;
  const gh = radial.noteMaxHeight;
  const gw = gh * 0.72;
  const sx = cellX + radial.zoneCInset + (idx % 3) * sw;
  const sy = cellY + radial.zoneCInset + ((idx / 3) | 0) * sw;
  return { slotX: sx, slotY: sy, slotSize: sw, x: sx + (sw - gw) * 0.5, y: sy + (sw - gh) * 0.5, width: gw, height: gh };
}
