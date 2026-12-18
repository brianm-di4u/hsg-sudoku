import test from 'node:test';
import assert from 'node:assert/strict';

import { BUDGETS, DEFAULT_PREFS } from '../src/core/config.js';
import { createRigContext, updateRigContext } from '../src/core/rig-context.js';
import { getAudioStrokeLut } from '../src/render/glyph-rigs.js';
import { createMotionFsm, DESK_PHASES } from '../src/render/motion-fsm.js';
import {
  ACTIVE_KEY_REGISTRY,
  AMBIENCE_IDS,
  AUDIO_DEFAULTS,
  AUDIO_MUSIC_STATES,
  BUS_TRIMS,
  CANONICAL_SFX_IDS,
  LIMITER_CEILING,
  LIMITER_CURVE_POINTS,
  LIMITER_K,
  LIMITER_KNEE,
  LIMITER_OVERSAMPLE,
  LIMITER_PRESCALE,
  LIMITER_WORST_GIBBS_FACTOR,
  MUSIC_TRACK_IDS,
  ROOM_PROFILES,
  S5_PROFILES,
  SELECT_MIN_INTERVAL_MS,
  SLIDER_AUDITION_THROTTLE_MS,
  STRESS_MIX_IDS,
  TRACE_RING_SIZE,
  VEIN_HUM_COOLDOWN_MS,
  VOICE_CEILINGS,
  analyzeAudioBuffer,
  buildAudioGraph,
  buildLimiterCurve,
  computeColumnPan,
  createRagGrainBuffer,
  createWebAudioEngine,
  encodeWavBase64,
  evalLimiterTransfer,
  midiToHz,
  rampParam,
  resolveRenderLevels,
  resolveScaleMidi,
  scheduleMusicPiece,
  synthCue,
} from '../src/audio/webaudio-engine.js';

function makeFakeParam(initial = 0) {
  const ops = [];
  let val = initial;
  return {
    get value() { return val; },
    set value(v) { val = v; ops.push({ op: 'set', v }); },
    cancelScheduledValues(t) { ops.push({ op: 'cancel', t }); },
    setValueAtTime(v, t) { val = v; ops.push({ op: 'setAt', v, t }); },
    linearRampToValueAtTime(v, t) { val = v; ops.push({ op: 'linRamp', v, t }); },
    exponentialRampToValueAtTime(v, t) { val = v; ops.push({ op: 'expRamp', v, t }); },
    setValueCurveAtTime(curve, t, dur) { ops.push({ op: 'curve', curve: Float32Array.from(curve), t, dur }); },
    ops,
  };
}

function createFakeAudioContextClass({ sampleRate = 44100, initialState = 'suspended' } = {}) {
  const instances = [];
  class FakeAudioContext {
    constructor() {
      this.sampleRate = sampleRate;
      this.currentTime = 1.0;
      this.state = initialState;
      this.destination = { kind: 'destination' };
      this.nodes = [];
      this.listeners = new Map();
      this.resumeCalls = 0;
      this.suspendCalls = 0;
      this.closeCalls = 0;
      instances.push(this);
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
      this.listeners.get(ev).add(fn);
    }
    removeEventListener(ev, fn) { this.listeners.get(ev)?.delete(fn); }
    setState(next) {
      this.state = next;
      for (const fn of this.listeners.get('statechange') || []) fn({ type: 'statechange' });
    }
    resume() {
      this.resumeCalls++;
      this.setState('running');
      return Promise.resolve();
    }
    suspend() {
      this.suspendCalls++;
      this.setState('suspended');
      return Promise.resolve();
    }
    close() {
      this.closeCalls++;
      this.setState('closed');
      return Promise.resolve();
    }
    createConvolver() {
      throw new Error('ConvolverNode is banned (CD-WF4-08)');
    }
    createBuffer(channels, length, sr) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate: sr, getChannelData: (c) => data[c] };
    }
    createGain() {
      const n = { kind: 'gain', gain: makeFakeParam(1), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createBiquadFilter() {
      const n = { kind: 'biquad', type: 'lowpass', frequency: makeFakeParam(350), Q: makeFakeParam(1), gain: makeFakeParam(0), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createDelay(maxDelay = 1) {
      const n = { kind: 'delay', maxDelay, delayTime: makeFakeParam(0), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createStereoPanner() {
      const n = { kind: 'panner', pan: makeFakeParam(0), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createDynamicsCompressor() {
      const n = {
        kind: 'compressor',
        threshold: makeFakeParam(-24),
        knee: makeFakeParam(30),
        ratio: makeFakeParam(12),
        attack: makeFakeParam(0.003),
        release: makeFakeParam(0.25),
        connections: [],
        connect(d) { this.connections.push(d); return d; },
      };
      this.nodes.push(n);
      return n;
    }
    createWaveShaper() {
      const n = { kind: 'waveshaper', curve: null, oversample: 'none', connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createBufferSource() {
      const n = {
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        startedAt: null,
        offset: 0,
        stoppedAt: null,
        connections: [],
        connect(d) { this.connections.push(d); return d; },
        start(t = 0, off = 0) { this.startedAt = t; this.offset = off; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      this.nodes.push(n);
      return n;
    }
    createOscillator() {
      const n = {
        kind: 'oscillator',
        type: 'sine',
        frequency: makeFakeParam(440),
        detune: makeFakeParam(0),
        startedAt: null,
        stoppedAt: null,
        connections: [],
        connect(d) { this.connections.push(d); return d; },
        start(t = 0) { this.startedAt = t; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      this.nodes.push(n);
      return n;
    }
  }
  return { FakeAudioContext, instances };
}

function createFakeBrowserEnv() {
  const winListeners = [];
  const docListeners = [];
  const doc = {
    visibilityState: 'visible',
    hidden: false,
    addEventListener(ev, fn, opts) { docListeners.push({ ev, fn, opts }); },
    removeEventListener(ev, fn) {
      for (let i = docListeners.length - 1; i >= 0; i--) if (docListeners[i].ev === ev && docListeners[i].fn === fn) docListeners.splice(i, 1);
    },
    emit(ev) { for (const l of docListeners.filter((x) => x.ev === ev)) l.fn(); },
  };
  const win = {
    addEventListener(ev, fn, opts) { winListeners.push({ ev, fn, opts }); },
    removeEventListener(ev, fn) {
      for (let i = winListeners.length - 1; i >= 0; i--) if (winListeners[i].ev === ev && winListeners[i].fn === fn) winListeners.splice(i, 1);
    },
    emit(ev) { for (const l of winListeners.filter((x) => x.ev === ev)) l.fn(); },
  };
  return { window: win, document: doc, winListeners, docListeners };
}

// ============================================================================
// W6-S5-01: C = 0.851 WaveShaper Limiter Math, Sample-Rate-Agnostic DSP Graph,
//           iOS 'interrupted' Lifecycle, suspendEpoch & S5a/S5b/S5c States
// ============================================================================

test('W6-S5-01: C = 0.851 WaveShaper curve has 0% THD <= 0.70, odd symmetry, and <= 0.927 Gibbs bound (< 0.95)', () => {
  assert.equal(LIMITER_CEILING, 0.851);
  assert.equal(LIMITER_CEILING, BUDGETS.audioLimiterCeiling);
  assert.equal(LIMITER_KNEE, 0.70);
  assert.equal(LIMITER_PRESCALE, 0.25);
  assert.equal(LIMITER_K, 4.0);
  assert.equal(LIMITER_CURVE_POINTS, 4096);
  assert.equal(LIMITER_OVERSAMPLE, '2x');

  // Exact linear unity gain (0.0% THD) for all |x| <= 0.70
  for (const x of [-0.70, -0.68, -0.45, -0.22, 0, 0.22, 0.45, 0.68, 0.70]) {
    assert.equal(evalLimiterTransfer(x), x, `linear knee violated at x=${x}`);
  }

  // Smooth saturation above 0.70 strictly bounded by C = 0.851 (saturates in float64 by x >= 4)
  let prev = 0.70;
  for (const x of [0.75, 0.90, 1.2, 2.0, 4.0, 10.0]) {
    const y = evalLimiterTransfer(x);
    assert.ok(x <= 2.0 ? y > prev : y >= prev, `monotonicity failed at x=${x}`);
    assert.ok(y <= LIMITER_CEILING, `ceiling exceeded at x=${x}: ${y}`);
    assert.equal(evalLimiterTransfer(-x), -y, `odd symmetry failed at x=${x}`);
    prev = y;
  }

  const curve = buildLimiterCurve();
  assert.equal(curve.length, 4096);
  let maxAbs = 0;
  for (let i = 0; i < curve.length; i++) {
    const symErr = Math.abs(curve[i] + curve[curve.length - 1 - i]);
    assert.ok(symErr < 1e-6, `odd symmetry broken at idx=${i}: err=${symErr}`);
    if (Math.abs(curve[i]) > maxAbs) maxAbs = Math.abs(curve[i]);
  }
  // Exact 0.0 interpolated midpoint between indices 2047 & 2048
  assert.equal(curve[2047] + curve[2048], 0);
  assert.ok(maxAbs <= LIMITER_CEILING + 1e-6);

  // Worst-case 8.95% 2x FIR Gibbs step overshoot stays strictly <= 0.9272 < 0.95
  const worstGibbs = maxAbs * LIMITER_WORST_GIBBS_FACTOR;
  assert.ok(worstGibbs <= 0.928, `worst 2x Gibbs ${worstGibbs} exceeded 0.928`);
  assert.ok(worstGibbs < BUDGETS.audioPeakGate, `worst 2x Gibbs ${worstGibbs} >= 0.95`);
});

test('W6-S5-01: Sample-rate-agnostic buildAudioGraph (44.1/48/22.05 kHz), 4-tap DelayNode room glue (0 ConvolverNode) & OQ-WF4-01 defaults', () => {
  assert.equal(AUDIO_DEFAULTS.musicEnabled, false);
  assert.equal(AUDIO_DEFAULTS.sfxEnabled, true);
  assert.equal(AUDIO_DEFAULTS.sfxVolume, 0.75);
  assert.equal(AUDIO_DEFAULTS.musicVolume, 0.40);
  assert.equal(AUDIO_DEFAULTS.musicEnabled, DEFAULT_PREFS.musicEnabled);

  for (const sr of [44100, 48000, 22050]) {
    const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: sr });
    const ctx = new FakeAudioContext();
    const graph = buildAudioGraph(ctx, { sfx: 0.75, music: 0.40 }, { theme: 'daylight' });

    assert.equal(graph.hasConvolver, false);
    assert.equal(graph.sampleRate, sr);
    assert.equal(graph.ragBuffer.sampleRate, sr);
    assert.equal(graph.ragBuffer.length, sr);
    assert.equal(graph.roomDay.delays.length, 4);
    assert.equal(graph.roomNight.delays.length, 4);
    assert.deepEqual(
      graph.roomDay.delays.map((d) => Number((d.delayTime.value * 1000).toFixed(1))),
      [...ROOM_PROFILES.daylight.tapsMs],
    );
    assert.deepEqual(
      graph.roomNight.delays.map((d) => Number((d.delayTime.value * 1000).toFixed(1))),
      [...ROOM_PROFILES.night_lamp.tapsMs],
    );
    assert.equal(graph.preScaleGain.gain.value, LIMITER_PRESCALE);
    assert.equal(graph.limiter.oversample, '2x');
    assert.equal(graph.limiter.curve.length, 4096);
    assert.equal(graph.sfxTrim.gain.value, BUS_TRIMS.sfx);
    assert.equal(graph.uiTrim.gain.value, BUS_TRIMS.ui);
    assert.equal(graph.musicTrim.gain.value, BUS_TRIMS.music);
    assert.equal(graph.roomReturnTrim.gain.value, BUS_TRIMS.roomReturn);

    // Equal-power room crossfade & polarity LPF update on theme switch
    assert.equal(graph.roomDay.wetGain.gain.value, ROOM_PROFILES.daylight.wet);
    assert.equal(graph.roomNight.wetGain.gain.value, 0);
    assert.equal(graph.musicPolarityLpf.frequency.value, 4200);
    graph.setTheme('night_lamp', 250);
    assert.equal(graph.roomDay.wetGain.gain.value, 0);
    assert.equal(graph.roomNight.wetGain.gain.value, ROOM_PROFILES.night_lamp.wet);
    assert.equal(graph.musicPolarityLpf.frequency.value, 2600);
  }

  // Shared ACTIVE_KEY_REGISTRY Daylight D Major / B Aeolian <-> Night Lamp G Major / E Aeolian (CD-WF6-36)
  assert.equal(ACTIVE_KEY_REGISTRY.daylight.rootMidi, 62);
  assert.equal(ACTIVE_KEY_REGISTRY.night_lamp.rootMidi, 67);
  assert.equal(ACTIVE_KEY_REGISTRY.daylight.name, 'D Major / B Aeolian');
  assert.equal(ACTIVE_KEY_REGISTRY.night_lamp.name, 'G Major / E Aeolian');
  assert.deepEqual([...ACTIVE_KEY_REGISTRY.daylight.aeolian], [0, 2, 3, 5, 7, 8, 10]);
  assert.deepEqual([...ACTIVE_KEY_REGISTRY.night_lamp.aeolian], [0, 2, 3, 5, 7, 8, 10]);
  assert.equal('dorian' in ACTIVE_KEY_REGISTRY.daylight, false, 'Non-relative Dorian permanently retired');
  assert.equal('dorian' in ACTIVE_KEY_REGISTRY.night_lamp, false, 'Non-relative Dorian permanently retired');
  assert.equal(resolveScaleMidi('daylight', 0), 62);
  assert.equal(resolveScaleMidi('night_lamp', 0), 67);
  assert.equal(resolveScaleMidi('daylight', 0, 0, 'aeolian'), 59);
  assert.equal(resolveScaleMidi('night_lamp', 0, 0, 'aeolian'), 64);
  assert.ok(Math.abs(midiToHz(69) - 440) < 1e-9);
  assert.equal(computeColumnPan(0), -0.28);
  assert.equal(computeColumnPan(4), 0);
  assert.equal(computeColumnPan(8), 0.28);
});

function coldAudio(t, prefs = {}, chromium = true) {
  const env = createFakeBrowserEnv();
  const { FakeAudioContext, instances } = createFakeAudioContextClass();
  const userActivation = { hasBeenActive: false };
  let frame, task;
  Object.assign(env.window, {
    navigator: { userActivation, userAgentData: { brands: chromium ? [{ brand: 'Chromium' }] : [] } },
    requestAnimationFrame(fn) { frame = fn; return 1; },
    cancelAnimationFrame() { frame = null; },
  });
  const engine = createWebAudioEngine({ AudioContext: FakeAudioContext, nowMs: () => 100,
    setTimeout(fn) { task = fn; return 1; }, clearTimeout() { task = null; }, ...prefs });
  engine.attachLifecycleListeners(env);
  t.after(() => engine.dispose());
  return { engine, instances, env, userActivation, idle() {
    const before = instances.length;
    frame?.();
    assert.equal(instances.length, before, 'device query stays outside the first paint');
    task?.();
  }, send(type, isTrusted = true) {
    for (const l of env.winListeners) if (l.ev === type) l.fn({ type, isTrusted });
  } };
}

test('W3-S5-01: Chromium can prepare one silent device without enabling the graph or advancing activation', t => {
  const { engine, instances, idle, send, userActivation } = coldAudio(t);
  assert.equal(instances.length, 0, 'registration must not block on audio');
  idle();
  assert.equal(instances.length, 1, 'device query outside input');
  const ctx = instances[0];
  assert.equal(ctx.suspendCalls, 1);
  send('focus'); send('keydown', false); send('pointerdown', false);
  assert.equal(ctx.nodes.length, 0);
  assert.equal(ctx.resumeCalls, 0);
  assert.equal(engine.getState().unlocked, false);
  assert.equal(engine.getGraph(), null);
  userActivation.hasBeenActive = true;
  send('keydown');
  assert.equal(instances.length, 1);
  assert.equal(ctx.resumeCalls, 1);
  assert.equal(ctx.state, 'running');
  assert.ok(engine.getGraph());
  ctx.setState('interrupted');
  send('pointerdown');
  assert.equal(ctx.resumeCalls, 2);
  assert.equal(ctx.state, 'running');
});

test('W3-S5-01: touch release owns activation and the pending key sounds exactly once', t => {
  for (const chromium of [true, false]) {
    const { engine, instances, idle, send, userActivation } = coldAudio(t, {}, chromium);
    idle();
    send('pointerdown');
    assert.equal(engine.getState().unlocked, false, 'down lacks activation');
    assert.equal(instances.length, chromium ? 1 : 0);
    assert.equal(engine.playCue('sfx_ui_keycap').queued, true);
    userActivation.hasBeenActive = true;
    send('pointerup');
    assert.equal(instances.length, 1);
    assert.equal(instances[0].state, 'running');
    assert.equal(engine.audioTrace().filter(c => c.scheduled && c.cueId === 'sfx_ui_keycap').length, 1);
    assert.equal(engine.getState().pendingCueCount, 0);
  }
});

test('W3-S5-01: cancel, mute, hide and detachment cannot leave a pending strike or an unused context', t => {
  for (const end of ['pointercancel', 'pagehide', 'mute']) {
    const { engine, idle, send, userActivation } = coldAudio(t);
    idle(); send('pointerdown');
    assert.equal(engine.playCue('sfx_ui_keycap').queued, true);
    if (end === 'mute') engine.setSfxEnabled(false); else send(end);
    userActivation.hasBeenActive = true;
    send('pointerup'); send('keydown');
    assert.equal(engine.audioTrace().filter(c => c.scheduled).length, 0);
    assert.equal(engine.getState().pendingCueCount, 0);
  }
  const muted = coldAudio(t, { sfxEnabled: false, musicEnabled: false });
  muted.idle();
  assert.equal(muted.instances.length, 0);
  const hidden = coldAudio(t);
  hidden.env.document.hidden = true; hidden.idle();
  assert.equal(hidden.instances.length, 0);
  const unused = coldAudio(t);
  unused.idle(); unused.engine.detachLifecycleListeners();
  assert.equal(unused.instances[0].closeCalls, 1);
  const early = coldAudio(t);
  early.userActivation.hasBeenActive = true;
  early.send('pointerdown'); early.idle();
  assert.equal(early.instances.length, 1);
  assert.equal(early.instances[0].state, 'running');
});

test('W6-S5-01: Capture-phase first-gesture unlock, iOS interrupted statechange recovery & atomic suspendEpoch guard', () => {
  const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 48000, initialState: 'suspended' });
  const env = createFakeBrowserEnv();
  const timers = [];
  const fakeSetTimeout = (fn, ms) => { const id = { fn, ms, cleared: false }; timers.push(id); return id; };
  const fakeClearTimeout = (id) => { if (id) id.cleared = true; };

  const engine = createWebAudioEngine({
    AudioContext: FakeAudioContext,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
  });
  engine.attachLifecycleListeners(env);

  // Verify capture-phase pointerdown & keydown listeners registered
  const pd = env.winListeners.find((l) => l.ev === 'pointerdown');
  const kd = env.winListeners.find((l) => l.ev === 'keydown');
  assert.equal(pd?.opts?.capture, true);
  assert.equal(kd?.opts?.capture, true);

  // First gesture unlocks AudioContext
  env.window.emit('pointerdown');
  assert.equal(instances.length, 1);
  const ctx = instances[0];
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.resumeCalls, 1);
  assert.equal(engine.getState().audioAvailable, true);
  assert.equal(engine.getState().musicEnabled, false, 'OQ-WF4-01 musicEnabled defaults false');

  // iOS WebKit 'interrupted' statechange marks needsResume and recovers on next user gesture
  ctx.setState('interrupted');
  assert.equal(engine.getState().needsResume, true);
  assert.equal(engine.getState().contextState, 'interrupted');
  env.window.emit('keydown');
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.resumeCalls, 2);
  assert.equal(engine.getState().needsResume, false);

  // Atomic suspendEpoch: rapid tab-hide followed by quick visible return cancels stale delayed suspend
  const epochBeforeHide = engine.getState().suspendEpoch;
  env.document.visibilityState = 'hidden';
  env.document.hidden = true;
  env.document.emit('visibilitychange');
  assert.ok(engine.getState().suspendEpoch > epochBeforeHide);
  assert.equal(timers.length, 1);
  assert.equal(ctx.suspendCalls, 0, 'tab hide ramps before suspending');

  // Verify rampParam called cancelScheduledValues -> setValueAtTime -> linearRampToValueAtTime
  const gateOps = engine.getGraph().masterGate.gain.ops;
  const lastThree = gateOps.slice(-3).map((x) => x.op);
  assert.deepEqual(lastThree, ['cancel', 'setAt', 'linRamp']);

  // Tab returns BEFORE delayed suspend fires -> epoch advances, stale timer must NOT suspend ctx
  env.document.visibilityState = 'visible';
  env.document.hidden = false;
  env.document.emit('visibilitychange');
  assert.equal(timers[0].cleared, true);
  timers[0].fn(); // Even if invoked late, epoch guard blocks stale suspend!
  assert.equal(ctx.suspendCalls, 0);
  assert.equal(ctx.state, 'running');

  // Uncancelled tab-hide DOES suspend ctx after ramp
  env.document.visibilityState = 'hidden';
  env.document.emit('visibilitychange');
  assert.equal(timers.length, 2);
  timers[1].fn();
  assert.equal(ctx.suspendCalls, 1);
  assert.equal(ctx.state, 'suspended');

  // pagehide suspends synchronously without waiting for a timer
  env.window.emit('pointerdown');
  assert.equal(ctx.state, 'running');
  const prevSuspend = ctx.suspendCalls;
  env.window.emit('pagehide');
  assert.equal(ctx.suspendCalls, prevSuspend + 1);
  assert.equal(ctx.state, 'suspended');

  engine.dispose();
});

test('W6-S5-01: Partitioned S5a/S5b/S5c audio states, 150 ms unmuffled audition & >=180 ms throttled live SFX tap', (t) => {
  const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
  let clockMs = 1000;
  const engine = createWebAudioEngine({
    AudioContext: FakeAudioContext,
    rigContext: createRigContext(),
    nowMs: () => clockMs,
  });
  t.after(() => engine.dispose());
  engine.unlock();
  const g = engine.getGraph();

  // Start in Desk S2_DEEP_FOCUS -> enter Pause S5a_PAUSED_MUFFLE (-10 dB / 900 Hz LP)
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.45, emptyCells: 40, conflicts: 0 });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);

  engine.enterPauseMuffle();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S5a_PAUSED_MUFFLE);
  assert.ok(Math.abs(g.musicStateGain.gain.value - S5_PROFILES.S5a_PAUSED_MUFFLE.gain) < 1e-5);
  assert.equal(g.musicStateFilter.frequency.value, 900);

  // Toggling Music ON while paused transitions smoothly (150 ms) into S5b_AUDIO_AUDITION (0 dB / 20 kHz flat LP)
  const mOn = engine.setMusicEnabled(true);
  assert.equal(mOn.musicState, AUDIO_MUSIC_STATES.S5b_AUDIO_AUDITION);
  assert.equal(g.musicStateGain.gain.value, 1.0);
  assert.equal(g.musicStateFilter.frequency.value, 20000);
  const lastStateRamp = g.musicStateFilter.frequency.ops.slice(-2);
  assert.ok(Math.abs((lastStateRamp[1].t - lastStateRamp[0].t) - 0.15) < 1e-6, 'S5b ramp must be 150 ms');

  // Dragging Music slider from S5a also enters S5b_AUDIO_AUDITION
  engine.enterPauseMuffle();
  const mVol = engine.setMusicVolume(0.55);
  assert.equal(mVol.musicState, AUDIO_MUSIC_STATES.S5b_AUDIO_AUDITION);
  assert.equal(g.musicStateGain.gain.value, 1.0);
  assert.equal(g.musicStateFilter.frequency.value, 20000);

  // Dragging SFX slider enters S5b AND fires >= 180 ms throttled live #2 graphite audition tap
  engine.enterPauseMuffle();
  const s1 = engine.setSfxVolume(0.80, { nowMs: 2000 });
  assert.equal(s1.musicState, AUDIO_MUSIC_STATES.S5b_AUDIO_AUDITION);
  assert.equal(s1.auditionFired, true);
  // 100 ms later (< 180 ms) -> throttled
  const s2 = engine.setSfxVolume(0.85, { nowMs: 2100 });
  assert.equal(s2.auditionFired, false);
  // 180 ms later (>= 180 ms) -> fires again
  const s3 = engine.setSfxVolume(0.90, { nowMs: 2000 + SLIDER_AUDITION_THROTTLE_MS });
  assert.equal(s3.auditionFired, true);

  // S5c_SCRAPBOOK_REPRISE sets -6 dB reprise without clashing with S5a
  engine.enterScrapbookReprise();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S5c_SCRAPBOOK_REPRISE);
  assert.ok(Math.abs(g.musicStateGain.gain.value - S5_PROFILES.S5c_SCRAPBOOK_REPRISE.gain) < 1e-5);

  // Exiting pause/drawer restores prePauseState (S2_DEEP_FOCUS) cleanly at 0 dB
  engine.exitPauseOrDrawer();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);
  assert.equal(g.musicStateGain.gain.value, 1.0);

  // CD-WF4-12 & CD-WF6-03: S3_DOMINO_FLOW suppressed in Relaxed or Pure Newsprint, allowed in Standard clean endgame
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.85, emptyCells: 10, conflicts: 0, relaxedMode: true });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.85, emptyCells: 10, conflicts: 0, relaxedMode: false, pureNewsprint: true });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.85, emptyCells: 10, conflicts: 0, relaxedMode: false, pureNewsprint: false });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S3_DOMINO_FLOW);

  // Verify LUT-driven '4' pen-lift gap scheduled on ctx.currentTime via setValueCurveAtTime
  const lut4 = getAudioStrokeLut(4, 0);
  const res4 = engine.playCue('sfx_inscribe_digit', { digit: 4, col: 6, cell: 15, lut: lut4 });
  assert.equal(res4.played, true);
  assert.equal(res4.scheduled, true);
  const curveOps = g.ctx.nodes.filter((n) => n.kind === 'gain').flatMap((n) => n.gain.ops.filter((o) => o.op === 'curve'));
  assert.ok(curveOps.length >= 3, 'graphite stroke should schedule LUT gain curves');
  const biteCurve = curveOps[curveOps.length - 3].curve;
  assert.ok(Math.min(...biteCurve) <= 0.0002, 'digit 4 28 ms pen-lift must drop graphite curve to near-zero');

  // Zero-GC 64-slot audioTrace ring buffer cap & graceful no-AudioContext fallback
  for (let i = 0; i < 80; i++) engine.logTrace({ cueId: `trace_${i}` });
  assert.equal(engine.audioTrace().length, TRACE_RING_SIZE);
  assert.equal(engine.audioTrace()[TRACE_RING_SIZE - 1].cueId, 'trace_79');

  const noAudioEngine = createWebAudioEngine({ AudioContext: null });
  assert.equal(noAudioEngine.unlock(), false);
  assert.equal(noAudioEngine.getState().audioAvailable, false);
  assert.equal(noAudioEngine.playCue('sfx_inscribe_digit', { digit: 1 }).played, true);

  // rampParam safety check
  const p = makeFakeParam(0.8);
  rampParam(p, 0.2, 0.05, 2.0);
  assert.deepEqual(p.ops.map((o) => o.op), ['cancel', 'setAt', 'linRamp']);
  assert.equal(p.value, 0.2);

  engine.dispose();
});

// Lightweight pure-JS sample-rendering OfflineAudioContext for Node DSP verification (0 B shipped).
function createSimOfflineAudioContextClass() {
  const evalParamAt = (param, t) => {
    let val = param.initial;
    let lastT = 0;
    for (const ev of param.ops) {
      if (ev.op === 'set') { val = ev.v; continue; }
      if (ev.op === 'curve') {
        if (t >= ev.t && t <= ev.t + ev.dur && ev.curve.length > 0) {
          const frac = ev.dur > 0 ? Math.min(1, Math.max(0, (t - ev.t) / ev.dur)) : 1;
          const idx = Math.min(ev.curve.length - 1, Math.floor(frac * (ev.curve.length - 1)));
          return ev.curve[idx];
        }
        if (t > ev.t + ev.dur) { val = ev.curve[ev.curve.length - 1]; lastT = ev.t + ev.dur; }
        continue;
      }
      if (ev.op === 'setAt') {
        if (t >= ev.t) { val = ev.v; lastT = ev.t; }
      } else if (ev.op === 'linRamp') {
        if (t >= ev.t) { val = ev.v; lastT = ev.t; }
        else if (t > lastT && ev.t > lastT) return val + (ev.v - val) * ((t - lastT) / (ev.t - lastT));
      } else if (ev.op === 'expRamp') {
        if (t >= ev.t) { val = ev.v; lastT = ev.t; }
        else if (t > lastT && ev.t > lastT) {
          const v0 = Math.max(1e-5, val), v1 = Math.max(1e-5, ev.v);
          return v0 * Math.pow(v1 / v0, (t - lastT) / (ev.t - lastT));
        }
      }
    }
    return val;
  };

  const makeSimParam = (initial) => {
    const p = makeFakeParam(initial);
    p.initial = initial;
    return p;
  };

  return class SimOfflineAudioContext {
    constructor(channels, length, sampleRate) {
      this.numberOfChannels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
      this.currentTime = 0;
      this.destination = { kind: 'destination', inputs: [] };
      this.sources = [];
      this.waveshapers = [];
    }
    createConvolver() { throw new Error('ConvolverNode banned (CD-WF4-08)'); }
    createBuffer(ch, len, sr) {
      const d = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (i) => d[i] };
    }
    _node(kind, extra = {}) {
      return {
        kind, outputs: [], ...extra,
        connect(dst) { this.outputs.push(dst); return dst; },
      };
    }
    createGain() { return this._node('gain', { gain: makeSimParam(1) }); }
    createBiquadFilter() { return this._node('biquad', { type: 'lowpass', frequency: makeSimParam(350), Q: makeSimParam(1), gain: makeSimParam(0) }); }
    createDelay(max = 1) { return this._node('delay', { max, delayTime: makeSimParam(0) }); }
    createStereoPanner() { return this._node('panner', { pan: makeSimParam(0) }); }
    createDynamicsCompressor() {
      return this._node('compressor', { threshold: makeSimParam(-24), knee: makeSimParam(30), ratio: makeSimParam(12), attack: makeSimParam(0.003), release: makeSimParam(0.25) });
    }
    createWaveShaper() {
      const ws = this._node('waveshaper', { curve: null, oversample: 'none' });
      this.waveshapers.push(ws);
      return ws;
    }
    createBufferSource() {
      const s = this._node('bufferSource', {
        buffer: null, loop: false, startedAt: 0, offset: 0, stoppedAt: this.length / this.sampleRate,
        start(t = 0, off = 0) { this.startedAt = t; this.offset = off; },
        stop(t) { this.stoppedAt = t; },
      });
      this.sources.push(s);
      return s;
    }
    createOscillator() {
      const s = this._node('oscillator', {
        type: 'sine', frequency: makeSimParam(440), detune: makeSimParam(0), startedAt: 0, stoppedAt: this.length / this.sampleRate,
        start(t = 0) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      });
      this.sources.push(s);
      return s;
    }
    async startRendering() {
      const sr = this.sampleRate, n = this.length;
      const L = new Float32Array(n), R = new Float32Array(n);

      // Trace each source's path to destination (skipping LFOs connected to AudioParams rather than nodes)
      const collectPaths = (node, chain = [], visited = new Set()) => {
        if (!node || typeof node !== 'object' || !('kind' in node)) return [];
        if (node.kind === 'destination') return [chain];
        if (visited.has(node)) return [];
        const nextV = new Set(visited); nextV.add(node);
        const out = [];
        for (const o of node.outputs || []) {
          if (o && typeof o === 'object' && 'kind' in o) out.push(...collectPaths(o, [...chain, o], nextV));
        }
        return out;
      };

      const preWsL = new Float32Array(n), preWsR = new Float32Array(n);
      const wsNode = this.waveshapers[0] || null;

      for (const src of this.sources) {
        const paths = collectPaths(src);
        if (paths.length === 0) continue;
        // Take direct dry path (exclude delay-room secondary paths for fast accurate simulation)
        const directPaths = paths.filter((p) => !p.some((x) => x.kind === 'delay'));
        const activePath = directPaths[0] || paths[0];
        const i0 = Math.max(0, Math.floor(src.startedAt * sr));
        const i1 = Math.min(n, Math.ceil(src.stoppedAt * sr));
        if (i1 <= i0) continue;

        let pan = 0;
        const gains = [];
        let biquadScale = 1;
        for (const node of activePath) {
          if (node.kind === 'waveshaper') break;
          if (node.kind === 'gain') gains.push(node.gain);
          if (node.kind === 'panner') pan = Math.max(-1, Math.min(1, node.pan.value));
          if (node.kind === 'biquad' && node.type === 'bandpass') biquadScale *= 0.65;
        }
        const gL = Math.cos((pan + 1) * Math.PI * 0.25) * Math.SQRT2 * biquadScale;
        const gR = Math.sin((pan + 1) * Math.PI * 0.25) * Math.SQRT2 * biquadScale;
        const bufData = src.kind === 'bufferSource' && src.buffer ? src.buffer.getChannelData(0) : null;
        const bufLen = bufData ? bufData.length : 0;
        const offIdx = bufLen ? Math.floor((src.offset || 0) * sr) % bufLen : 0;
        let phase = 0;

        for (let i = i0; i < i1; i++) {
          const t = i / sr;
          let gTot = 1;
          for (let gi = 0; gi < gains.length; gi++) {
            gTot *= evalParamAt(gains[gi], t);
            if (gTot <= 1e-6) { gTot = 0; break; }
          }
          if (gTot === 0) continue;
          let s = 0;
          if (bufData) {
            s = bufData[(offIdx + (i - i0)) % bufLen];
          } else {
            const f = evalParamAt(src.frequency, t);
            phase += (2 * Math.PI * f) / sr;
            if (src.type === 'triangle') {
              const frac = (phase / (2 * Math.PI)) % 1;
              s = 4 * Math.abs(frac - 0.5) - 1;
            } else {
              s = Math.sin(phase);
            }
          }
          preWsL[i] += s * gTot * gL;
          preWsR[i] += s * gTot * gR;
        }
      }

      // Apply WaveShaperNode lookup (input is already pre-scaled by preScaleGain(0.25) in path!)
      const curve = wsNode?.curve;
      const shape = (u) => {
        if (!curve) return u;
        const cl = Math.max(-1, Math.min(1, u));
        const pos = ((cl + 1) * 0.5) * (curve.length - 1);
        const lo = Math.floor(pos), hi = Math.min(curve.length - 1, lo + 1);
        return curve[lo] + (curve[hi] - curve[lo]) * (pos - lo);
      };
      for (let i = 0; i < n; i++) {
        L[i] = shape(preWsL[i]);
        R[i] = shape(preWsR[i]);
      }
      return {
        numberOfChannels: 2,
        length: n,
        sampleRate: sr,
        getChannelData: (ch) => (ch === 0 ? L : R),
      };
    }
  };
}

// ============================================================================
// W6-P-N01: ambience: ['sfx_foley_reel'], 64 s Continuous victory_suite &
//           Nominal Audition audioRender()
// ============================================================================

test('W6-P-N01: audioList exposes 4 music pieces (incl. victory_suite) and 3 ambience items (incl. sfx_foley_reel)', () => {
  const engine = createWebAudioEngine({ AudioContext: null });
  const list = engine.audioList();
  assert.deepEqual(list.music, ['veranda_day', 'study_night', 'crux_focus', 'victory_suite']);
  assert.deepEqual(list.ambience, ['veranda_breeze', 'lamp_hum', 'sfx_foley_reel']);
  assert.deepEqual(list.music, [...MUSIC_TRACK_IDS]);
  assert.deepEqual(list.ambience, [...AMBIENCE_IDS]);
});

test('W6-P-N01: 64 s continuous victory_suite & all 4 parlor chamber-jazz tracks have distinctBars >= 16, longestSilence <= 4.5 s, peak < 0.95', async () => {
  const SimOC = createSimOfflineAudioContextClass();
  const engine = createWebAudioEngine({
    AudioContext: null,
    OfflineAudioContext: SimOC,
    musicEnabled: false, // Saved pref muted! audioRender MUST ignore when opts & __FV omitted
    sfxEnabled: false,
  });

  // Render all 4 64 s music tracks at nominal audition defaults (wantWav: false skips WAV)
  for (const track of MUSIC_TRACK_IDS) {
    const res = await engine.audioRender(track, 64, false, { rate: 8000 });
    assert.equal(res.seconds, 64);
    assert.equal(res.wav, null, `${track}: wantWav=false must skip base64 WAV encoding`);
    assert.deepEqual(res.levels, { sfx: 0.75, music: 0.40 }, `${track}: must render at nominal 0.75/0.40 when musicEnabled=false`);
    assert.ok(res.peak > 0.01 && res.peak < BUDGETS.audioPeakGate, `${track}: peak=${res.peak}`);
    assert.equal(res.clippedSamples, 0, `${track}: zero clipped samples`);
    assert.ok(res.rmsDb > -40, `${track}: non-silent rmsDb=${res.rmsDb}`);
    assert.ok(res.longestSilence <= 4.5, `${track}: longestSilence=${res.longestSilence}s > 4.5s`);
    assert.ok(res.built.distinctBars >= 16, `${track}: distinctBars=${res.built.distinctBars} < 16`);
    assert.ok(res.built.pitches >= 8, `${track}: pitches=${res.built.pitches} < 8`);
  }
});

test('W6-P-N01: ambience sfx_foley_reel (30 s) paces cues with longestSilence <= 1.2 s, valid WAV header when wantWav=true & honors window.__FV', async () => {
  const SimOC = createSimOfflineAudioContextClass();
  const engine = createWebAudioEngine({
    AudioContext: null,
    OfflineAudioContext: SimOC,
    musicEnabled: false,
    sfxEnabled: false,
  });

  // Nominal audition defaults when opts & window.__FV are omitted
  assert.deepEqual(resolveRenderLevels(undefined, null), {
    sfx: 0.75, music: 0.40, ambience: 0.40,
    sfxEnabled: true, musicEnabled: true, ambienceEnabled: true, nominal: true,
  });

  // Render 30 s sfx_foley_reel with wantWav=true -> valid RIFF/WAVE base64
  const reel = await engine.audioRender('sfx_foley_reel', 30, true, { rate: 8000 });
  assert.equal(reel.seconds, 30);
  assert.ok(reel.peak > 0.01 && reel.peak < BUDGETS.audioPeakGate, `sfx_foley_reel peak=${reel.peak}`);
  assert.equal(reel.clippedSamples, 0);
  assert.ok(reel.longestSilence <= 1.2, `sfx_foley_reel longestSilence=${reel.longestSilence}s > 1.2s`);
  assert.ok(typeof reel.wav === 'string' && reel.wav.length > 100);
  const rawWav = Buffer.from(reel.wav, 'base64');
  assert.equal(rawWav.slice(0, 4).toString('ascii'), 'RIFF');
  assert.equal(rawWav.slice(8, 12).toString('ascii'), 'WAVE');
  assert.equal(rawWav.readUInt16LE(22), 2, 'stereo WAV');
  assert.equal(rawWav.readUInt32LE(24), 8000, 'sampleRate in WAV header');

  // Render veranda_breeze & lamp_hum ambience beds (30 s, non-silent, continuous)
  for (const bed of ['veranda_breeze', 'lamp_hum']) {
    const r = await engine.audioRender(bed, 10, false, { rate: 8000 });
    assert.ok(r.peak > 0.002 && r.peak < BUDGETS.audioPeakGate, `${bed}: peak=${r.peak}`);
    assert.equal(r.longestSilence, 0, `${bed}: continuous bed longestSilence=${r.longestSilence}`);
  }

  // Honor window.__FV full-volume override (1.0 / 1.0) even when opts passes { digit: 4 }
  globalThis.__FV = { sfx: 1.0, music: 1.0 };
  try {
    const fvRes = await engine.audioRender('sfx_inscribe_digit', 1, false, { digit: 4, rate: 8000 });
    assert.deepEqual(fvRes.levels, { sfx: 1.0, music: 1.0 });
    assert.ok(fvRes.peak > 0.01 && fvRes.peak < BUDGETS.audioPeakGate);
    assert.equal(fvRes.wav, null);
  } finally {
    delete globalThis.__FV;
  }

  // Standalone encodeWavBase64 + analyzeAudioBuffer sanity check
  const bufL = new Float32Array(1000).fill(0.25);
  const bufR = new Float32Array(1000).fill(-0.25);
  const an = analyzeAudioBuffer(bufL, bufR, 1000, 1, { wantWav: true, name: 'unit' });
  assert.equal(an.peak, 0.25);
  assert.equal(an.clippedSamples, 0);
  assert.ok(an.wav === encodeWavBase64(bufL, bufR, 1000));
});

// ============================================================================
// W6-S5-04: 24 Canonical audioList().sfx IDs, Stress Mixes,
//           Pure Newsprint Retirement Mute & Gated Beat-2 Scissor Shear
// ============================================================================

test('W6-S5-04: audioList().sfx exposes all 24 canonical Foley IDs + 2 stress mixes and every cue renders non-silent < 0.95 at 1.0/1.0', async () => {
  const SimOC = createSimOfflineAudioContextClass();
  const engine = createWebAudioEngine({ AudioContext: null, OfflineAudioContext: SimOC });
  const list = engine.audioList();

  assert.equal(CANONICAL_SFX_IDS.length, 24);
  assert.deepEqual([...STRESS_MIX_IDS], ['mix:victory_cascade', 'mix:rapid_notes_music']);
  assert.equal(list.sfx.length, 26);
  for (const required of ['sfx_lamp_pullchain', 'sfx_pencil_toggle', 'sfx_eraser_bulk_rub', 'sfx_stamp_victory', 'sfx_clipping_shear', 'sfx_digit_retire', 'mix:victory_cascade', 'mix:rapid_notes_music']) {
    assert.ok(list.sfx.includes(required), `missing required audioList().sfx ID: ${required}`);
  }

  // Render all 24 canonical SFX cues at 1.0/1.0 full volume -> non-silent, peak < 0.95, 0 clipped
  for (const cueId of CANONICAL_SFX_IDS) {
    const res = await engine.audioRender(cueId, 1.1, false, { sfx: 1.0, music: 1.0, digit: 5, rate: 8000 });
    assert.ok(res.peak > 0.005, `${cueId}: rendered silent (peak=${res.peak})`);
    assert.ok(res.peak < BUDGETS.audioPeakGate, `${cueId}: full-volume peak=${res.peak} >= 0.95`);
    assert.equal(res.clippedSamples, 0, `${cueId}: clippedSamples=${res.clippedSamples}`);
    assert.equal(res.wav, null);
  }

  // Render sfx_foley_reel across 30 s -> schedules all 27 showcase cues (graphite 1/4/5/8 + 23 others)
  const reel = await engine.audioRender('sfx_foley_reel', 30, false, { rate: 8000 });
  assert.equal(reel.built.cuesScheduled, 27);
  assert.ok(reel.longestSilence <= 1.2, `full 27-cue sfx_foley_reel longestSilence=${reel.longestSilence}`);
  assert.ok(reel.peak > 0.05 && reel.peak < BUDGETS.audioPeakGate);

  // Stress mixes at 1.0/1.0 full volume AND per-stem RMS > -40 dBFS verification (WF-6 Section 4.3)
  for (const mixId of STRESS_MIX_IDS) {
    const full = await engine.audioRender(mixId, 4.0, false, { sfx: 1.0, music: 1.0, rate: 8000 });
    assert.ok(full.peak > 0.1 && full.peak < BUDGETS.audioPeakGate, `${mixId} full peak=${full.peak}`);
    assert.equal(full.clippedSamples, 0, `${mixId} clippedSamples=${full.clippedSamples}`);
    assert.ok(full.rmsDb > -40, `${mixId} full rmsDb=${full.rmsDb}`);

    const musOnly = await engine.audioRender(mixId, 4.0, false, { sfx: 0.0, music: 1.0, rate: 8000 });
    assert.ok(musOnly.rmsDb > -40, `${mixId} music-stem rmsDb=${musOnly.rmsDb} <= -40`);

    const sfxOnly = await engine.audioRender(mixId, 4.0, false, { sfx: 1.0, music: 0.0, rate: 8000 });
    assert.ok(sfxOnly.rmsDb > -40, `${mixId} sfx-stem rmsDb=${sfxOnly.rmsDb} <= -40`);
  }
});

test('W6-S5-04: Cast-Iron stamp <180 Hz weight on stampBus, R4/R5/R6 orthogonality, Pure Newsprint suppression & gated Beat-2 scissor shear', (t) => {
  const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
  const rig = createRigContext({ pureNewsprint: false });
  let nowMs = 5000;
  const engine = createWebAudioEngine({ AudioContext: FakeAudioContext, rigContext: rig, nowMs: () => nowMs });
  t.after(() => engine.dispose());
  engine.unlock();
  const g = engine.getGraph();

  // Verify sfx_stamp_victory routes <180 Hz fundamental & phone-speaker harmonic onto stampBus (bypassing 160 Hz HPF)
  const nodesBefore = g.ctx.nodes.length;
  synthCue(g, 'sfx_stamp_victory', 1.0, { theme: 'daylight' });
  const stampOscs = g.ctx.nodes.slice(nodesBefore).filter((n) => n.kind === 'oscillator');
  const stampFreqs = stampOscs.map((o) => o.frequency.value);
  assert.ok(stampFreqs.some((f) => f <= 75), `expected <75 Hz sub desk mass in stampFreqs=${stampFreqs}`);
  assert.ok(stampFreqs.some((f) => f >= 120 && f <= 160), `expected <180 Hz phone harmonic in stampFreqs=${stampFreqs}`);

  // Verify Pure Newsprint suppresses sfx_digit_retire AND sfx_vein_focus_hum (CD-WF6-03)
  const stdRetire = engine.playCue('sfx_digit_retire', { digit: 9 });
  assert.equal(stdRetire.played, true);
  assert.equal(stdRetire.suppressed, undefined);

  engine.setPureNewsprint(true);
  const pnRetire = engine.playCue('sfx_digit_retire', { digit: 9 });
  assert.equal(pnRetire.played, false);
  assert.equal(pnRetire.suppressed, true);
  assert.equal(pnRetire.reason, 'pure_newsprint');

  const pnHum = engine.playCue('sfx_vein_focus_hum', { prevVein: false, nextVein: true });
  assert.equal(pnHum.played, false);
  assert.equal(pnHum.reason, 'pure_newsprint');

  // Re-enable Standard mode; verify live rigContext.pureNewsprint tracking AND payload override both suppress
  engine.setPureNewsprint(null);
  updateRigContext({ pureNewsprint: true }, rig);
  assert.equal(engine.playCue('sfx_digit_retire', { digit: 8 }).reason, 'pure_newsprint');
  updateRigContext({ pureNewsprint: false }, rig);
  assert.equal(engine.playCue('sfx_digit_retire', { digit: 8, pureNewsprint: true }).reason, 'pure_newsprint');

  // Verify sfx_vein_focus_hum state-edge & 180 ms cooldown
  const h1 = engine.playCue('sfx_vein_focus_hum', { prevVein: false, nextVein: true, timeMs: 6000 });
  assert.equal(h1.played, true);
  assert.equal(engine.playCue('sfx_vein_focus_hum', { prevVein: true, nextVein: true, timeMs: 6300 }).reason, 'vein_same_state');
  assert.equal(engine.playCue('sfx_vein_focus_hum', { prevVein: false, nextVein: true, timeMs: 6050 }).reason, 'vein_hum_cooldown');
  assert.equal(engine.playCue('sfx_vein_focus_hum', { prevVein: false, nextVein: true, timeMs: 6000 + VEIN_HUM_COOLDOWN_MS }).played, true);

  // Verify Victory Beat-2 sfx_clipping_shear gated strictly on newlyUnlockedClipping !== null (W6-S5-04, CD-WF6-07)
  const gatedNull = engine.playVictoryBeat2Shear(null);
  assert.equal(gatedNull.played, false);
  assert.equal(gatedNull.suppressed, true);
  assert.equal(gatedNull.reason, 'no_new_clipping');
  assert.equal(engine.playCue('sfx_clipping_shear', { newlyUnlockedClipping: null }).reason, 'no_new_clipping');
  assert.equal(engine.playCue('sfx_clipping_shear', { clippingId: null }).reason, 'no_new_clipping');

  const gatedUnlocked = engine.playVictoryBeat2Shear({ id: 1, headline: 'Alpha Thrust Fault' });
  assert.equal(gatedUnlocked.played, true);
  assert.equal(gatedUnlocked.scheduled, true);

  // Verify partitioned non-starving SFX voice lanes: graphite overflow NEVER steals protected lane (CD-WF4-11)
  engine.playCue('sfx_house_complete', { col: 4 });
  engine.playCue('sfx_conflict_vein_arc', { col: 2 });
  assert.equal(engine.getState().activeVoices.protected, VOICE_CEILINGS.protected);
  for (let i = 0; i < 6; i++) engine.playCue('sfx_inscribe_digit', { digit: 8, cell: i, col: i });
  assert.equal(engine.getState().activeVoices.graphite, VOICE_CEILINGS.graphite, 'graphite lane capped at 2');
  assert.equal(engine.getState().activeVoices.protected, VOICE_CEILINGS.protected, 'graphite bursts must NEVER steal protected lane');

  // Verify chokeVoice chokes matching cell cleanly
  assert.equal(engine.chokeVoice(5, 'stroke', 11), 1);

  // Verify sfx_cell_select rate-limiter (35 ms floor)
  assert.equal(engine.playCue('sfx_cell_select', { col: 1, timeMs: 7000 }).played, true);
  assert.equal(engine.playCue('sfx_cell_select', { col: 2, timeMs: 7010 }).reason, 'select_rate_limit');
  assert.equal(engine.playCue('sfx_cell_select', { col: 3, timeMs: 7000 + SELECT_MIN_INTERVAL_MS }).played, true);

  // Live Motion FSM -> WebAudio Engine integration check (Victory with null vs unlocked clipping)
  const fsmRig = createRigContext({ animClockMs: 0 });
  const fsm = createMotionFsm({ rigContext: fsmRig, audio: engine, initialPhase: DESK_PHASES.DESK_ACTIVE });
  const seqBeforeNull = engine.audioTrace().at(-1)?.seq || 0;
  fsm.commitDigitStroke({ cell: 12, digit: 4 });
  fsm.triggerVictory({ cell: 80, digit: 9, newlyUnlockedClipping: null });
  for (let step = 0; step < 55; step++) fsm.stepLive(30);
  const trAfterNull = engine.audioTrace().filter((e) => e.seq > seqBeforeNull);
  assert.ok(trAfterNull.some((e) => e.cueId === 'sfx_stamp_victory' && !e.suppressed), 'stamp fired through FSM');
  assert.ok(!trAfterNull.some((e) => e.cueId === 'sfx_clipping_shear' && !e.suppressed), 'scissor shear did not fire when newlyUnlockedClipping === null');

  // Now trigger a fresh Victory WITH newlyUnlockedClipping: 1 -> scissor shear MUST fire at Beat-2
  const fsmRig2 = createRigContext({ animClockMs: 0 });
  const fsm2 = createMotionFsm({ rigContext: fsmRig2, audio: engine, initialPhase: DESK_PHASES.DESK_ACTIVE });
  const seqBeforeUnlock = engine.audioTrace().at(-1)?.seq || 0;
  fsm2.triggerVictory({ cell: 80, digit: 9, newlyUnlockedClipping: 1 });
  for (let step = 0; step < 55; step++) fsm2.stepLive(30);
  const trAfterUnlock = engine.audioTrace().filter((e) => e.seq > seqBeforeUnlock);
  assert.ok(trAfterUnlock.some((e) => e.cueId === 'sfx_clipping_shear' && !e.suppressed), 'scissor shear MUST fire when newlyUnlockedClipping !== null');

  engine.dispose();
});

// ============================================================================
// Wave-7 Track B Regressions: W6-S5-02, W6-S5-04, W6-S5-05 & W6-S6-05
// ============================================================================

test('W6-S5-02: Split ui (cap 2) vs protected (cap 2) SFX voice lanes prevent UI bursts from stealing milestone/victory/error cues', async (t) => {
  assert.equal(VOICE_CEILINGS.ui, 2);
  assert.equal(VOICE_CEILINGS.protected, 2);
  assert.equal(VOICE_CEILINGS.sfxTotal, 6);

  const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
  const engine = createWebAudioEngine({ AudioContext: FakeAudioContext, nowMs: () => 5000 });
  t.after(() => engine.dispose());
  engine.unlock();
  const ctx = instances[0];

  // Fill protected lane to cap 2 with milestone + victory cues and snapshot their stopNodes' scheduled stop times
  const nodesBeforeProtected = ctx.nodes.length;
  const rHouse = engine.playCue('sfx_house_complete', { col: 3, timeMs: 5000 });
  const rVictory = engine.playCue('sfx_stamp_victory', { col: 4, timeMs: 5000 });
  assert.equal(rHouse.lane, 'protected');
  assert.equal(rVictory.lane, 'protected');
  const protectedStopNodes = ctx.nodes
    .slice(nodesBeforeProtected)
    .filter((n) => n.kind === 'oscillator' || n.kind === 'bufferSource');
  assert.ok(protectedStopNodes.length >= 4);
  const initialStopTimes = protectedStopNodes.map((n) => n.stoppedAt);

  // Fire rapid simultaneous UI taps (all 6 UI cue types) + graphite + notes at the same audio currentTime!
  const uiCues = ['sfx_cell_select', 'sfx_ui_keycap', 'sfx_pencil_toggle', 'sfx_undo_redo', 'sfx_paper_fold', 'sfx_lamp_pullchain'];
  for (let i = 0; i < uiCues.length; i++) {
    const r = engine.playCue(uiCues[i], { col: i % 9, timeMs: 6000 + i * 100 });
    assert.equal(r.played, true, `${uiCues[i]} must play`);
    assert.equal(r.lane, 'ui', `${uiCues[i]} must route to ui lane`);
  }
  for (let i = 0; i < 4; i++) engine.playCue('sfx_inscribe_digit', { digit: 8, cell: i, col: i, timeMs: 7000 });
  for (let i = 0; i < 4; i++) engine.playCue('sfx_pencil_note_add', { digit: 3, cell: 10 + i, col: i, timeMs: 7000 });

  const av = engine.getState().activeVoices;
  assert.ok(av.ui <= VOICE_CEILINGS.ui, `ui lane=${av.ui} must stay <= ${VOICE_CEILINGS.ui}`);
  assert.equal(av.protected, VOICE_CEILINGS.protected, 'protected lane must remain untouched at 2');
  const totalSfx = av.ui + av.graphite + av.note + av.eraser + av.protected;
  assert.ok(totalSfx <= VOICE_CEILINGS.sfxTotal, `total SFX voices ${totalSfx} exceeded sfxTotal=${VOICE_CEILINGS.sfxTotal}`);

  // Confirm ZERO protected voice nodes were truncated/evicted early by UI/graphite/note bursts
  for (let i = 0; i < protectedStopNodes.length; i++) {
    assert.equal(protectedStopNodes[i].stoppedAt, initialStopTimes[i], `protected node ${i} was voice-stolen!`);
  }

  // Full-volume peak headroom sanity check with split lanes (< 0.95, 0 clips)
  const SimOC = createSimOfflineAudioContextClass();
  const offEngine = createWebAudioEngine({ AudioContext: null, OfflineAudioContext: SimOC });
  const mix = await offEngine.audioRender('mix:victory_cascade', 4.0, false, { sfx: 1.0, music: 1.0, rate: 8000 });
  assert.ok(mix.peak < BUDGETS.audioPeakGate, `full-volume peak ${mix.peak} >= 0.95`);
  assert.equal(mix.clippedSamples, 0);
});

test('W6-S5-04: S2 idleThin at 45 s genuinely thins arrangement by -3 dB (~0.708), skips beat-2 chords & rests even-beat melody (zero guitar->piano reroute)', (t) => {
  for (const theme of ['daylight', 'night_lamp']) {
    const runPass = (idleMs) => {
      const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
      const timers = [];
      const engine = createWebAudioEngine({
        AudioContext: FakeAudioContext,
        theme,
        musicEnabled: true,
        musicVolume: 0.4,
        seed: 0x202607,
        setTimeout: (fn, ms) => { const id = { fn, ms, cleared: false }; timers.push(id); return id; },
        clearTimeout: (id) => { if (id) id.cleared = true; },
      });
      t.after(() => engine.dispose());
      engine.unlock();
      const ctx = instances[0];
      engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'classic', progress: 0.45, emptyCells: 40, conflicts: 0, idleMs });

      const startNodeIdx = ctx.nodes.length;
      // Advance audio clock across 4 bars (~15 seconds) so beat-2 chords and even/odd melody notes are scheduled
      for (let step = 0; step < 8; step++) {
        ctx.currentTime = 1.0 + step * 2.5;
        const nextTimer = timers.findLast((tm) => !tm.cleared);
        if (nextTimer) { nextTimer.cleared = true; nextTimer.fn(); }
      }
      const created = ctx.nodes.slice(startNodeIdx);
      const guitarBodyFilters = created.filter((n) => n.kind === 'biquad' && n.type === 'peaking' && Math.abs(n.frequency.value - 195) < 1);
      const oscs = created.filter((n) => n.kind === 'oscillator');
      // Extract scheduled envelope peak gains (first expRamp/linRamp target on each voice gain node)
      const voicePeaks = [];
      let zeroPeakVoices = 0;
      for (const n of created) {
        if (n.kind !== 'gain') continue;
        const ramps = n.gain.ops.filter((o) => o.op === 'linRamp' || o.op === 'expRamp');
        if (ramps.length >= 2) {
          const pk = ramps[0].v;
          if (pk <= 0.0002) zeroPeakVoices++;
          else voicePeaks.push(pk);
        }
      }
      return { guitarCount: guitarBodyFilters.length, oscCount: oscs.length, maxPeak: Math.max(0, ...voicePeaks), zeroPeakVoices };
    };

    const normal = runPass(0);
    const thinned = runPass(45000);

    assert.ok(normal.guitarCount > 0, `${theme}: active S2 must include nylon guitar chords`);
    assert.equal(thinned.guitarCount, 0, `${theme}: idleThin (45 s) must drop guitar completely`);
    assert.equal(thinned.zeroPeakVoices, 0, `${theme}: idleThin must not allocate silent 0-gain piano/guitar voices`);
    assert.ok(thinned.oscCount < normal.oscCount, `${theme}: idleThin oscCount (${thinned.oscCount}) must be strictly fewer than active S2 (${normal.oscCount}) — no guitar->piano reroute`);
    const ratio = thinned.maxPeak / normal.maxPeak;
    assert.ok(ratio > 0.65 && ratio <= 0.74, `${theme}: idleThin peak gain ratio=${ratio.toFixed(3)} must approximate -3 dB (0.708)`);
  }
});

test('W6-S5-05: Vein Mineral Bell is strictly gated on Vein mode in live S3 & S4 victory tag (0 leaks in Classic, fires in Vein)', async (t) => {
  // vBell uniquely creates a sine 3x overtone into a 0.126 gain -> envelope gain -> panner (no biquad)
  const hasMineralBellVoice = (nodes) => nodes.some((n) => (
    n.kind === 'oscillator'
    && n.type === 'sine'
    && n.connections.some((g1) => (
      g1.kind === 'gain'
      && Math.abs(g1.gain.value - 0.126) < 1e-6
      && g1.connections.some((envG) => envG.kind === 'gain' && envG.connections.some((p) => p.kind === 'panner'))
    ))
  ));

  for (const theme of ['daylight', 'night_lamp']) {
    const runMode = (mode) => {
      const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
      const timers = [];
      const engine = createWebAudioEngine({
        AudioContext: FakeAudioContext,
        theme,
        mode,
        musicEnabled: true,
        musicVolume: 0.4,
        seed: 0x5505,
        setTimeout: (fn, ms) => { const id = { fn, ms, cleared: false }; timers.push(id); return id; },
        clearTimeout: (id) => { if (id) id.cleared = true; },
      });
      t.after(() => engine.dispose());
      engine.unlock();
      const ctx = instances[0];

      // 1. Live S3_DOMINO_FLOW across 6 bars (covers bellMod=4 & bellMod=8 bar indices)
      const beforeS3 = ctx.nodes.length;
      engine.updateGameContext({ phase: 'DESK_ACTIVE', mode, progress: 0.85, emptyCells: 10, conflicts: 0 });
      for (let step = 0; step < 12; step++) {
        ctx.currentTime = 1.0 + step * 2.0;
        const nextTimer = timers.findLast((tm) => !tm.cleared);
        if (nextTimer) { nextTimer.cleared = true; nextTimer.fn(); }
      }
      const s3Nodes = ctx.nodes.slice(beforeS3);

      // 2. Live S4_EDITION_RESOLVED victory tag (strictly at VICTORY_STAMP_IMPACT, not VICTORY_ANTICIPATE)
      const beforeS4 = ctx.nodes.length;
      ctx.currentTime += 3.0;
      engine.updateGameContext({ phase: 'VICTORY_STAMP_IMPACT', stampContact: true, mode, progress: 1.0, emptyCells: 0, conflicts: 0 });
      const s4Nodes = ctx.nodes.slice(beforeS4);

      return {
        s3HasBell: hasMineralBellVoice(s3Nodes),
        s4HasBell: hasMineralBellVoice(s4Nodes),
        victoryTagPlayed: engine.getState().victoryTagPlayed,
      };
    };

    const classic = runMode('classic');
    assert.equal(classic.victoryTagPlayed, true);
    assert.equal(classic.s3HasBell, false, `${theme} Classic S3 must NEVER schedule Vein Mineral Bell`);
    assert.equal(classic.s4HasBell, false, `${theme} Classic S4 victory tag must NEVER schedule Vein Mineral Bell`);

    const vein = runMode('vein');
    assert.equal(vein.victoryTagPlayed, true);
    assert.equal(vein.s3HasBell, true, `${theme} Vein S3 must schedule Mineral Bell`);
    assert.equal(vein.s4HasBell, true, `${theme} Vein S4 victory tag must schedule Mineral Bell`);
  }

  // Standalone offline victory_suite showcase render stays unaffected & non-silent
  const SimOC = createSimOfflineAudioContextClass();
  const offEngine = createWebAudioEngine({ AudioContext: null, OfflineAudioContext: SimOC });
  const vs = await offEngine.audioRender('victory_suite', 8, false, { rate: 8000 });
  assert.ok(vs.peak > 0.02 && vs.peak < BUDGETS.audioPeakGate);
  assert.equal(vs.clippedSamples, 0);
});

test('W6-S6-05: handleTabReturn/ret() keeps needsResume true whenever ctx.state !== running (suspended or Safari interrupted)', async (t) => {
  for (const blockedState of ['suspended', 'interrupted']) {
    const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 48000, initialState: 'running' });
    class BlockedResumeAudioContext extends FakeAudioContext {
      resume() {
        this.resumeCalls++;
        if (this.blockResume) return Promise.reject(new Error('gesture required'));
        this.setState('running');
        return Promise.resolve();
      }
    }
    const engine = createWebAudioEngine({ AudioContext: BlockedResumeAudioContext });
    t.after(() => engine.dispose());
    engine.unlock();
    const ctx = instances[0];
    ctx.blockResume = true;

    // Context enters suspended or Safari/iOS 'interrupted' state
    ctx.setState(blockedState);
    assert.equal(engine.getState().needsResume, true);

    // Tab return attempts resume(), which rejects (non-gesture Safari policy) -> needsResume MUST stay true!
    engine.handleTabReturn();
    assert.equal(engine.getState().needsResume, true, `${blockedState}: ret() must set needsResume from ctx.state !== 'running'`);
    await Promise.resolve();
    assert.equal(engine.getState().needsResume, true, `${blockedState}: needsResume must remain true after rejected resume()`);
    assert.equal(engine.getState().contextState, blockedState);

    // Subsequent user-gesture unlock succeeds -> ctx transitions to 'running' and needsResume clears to false
    ctx.blockResume = false;
    engine.unlock();
    await Promise.resolve();
    assert.equal(engine.getState().contextState, 'running');
    assert.equal(engine.getState().needsResume, false);
  }
});

test('W6-S5-08 (CD-WF6-35): 10 consecutive unchanged 1 Hz updateGameContext ticks emit 0 extra music_state traces & 0 redundant filter ramps', (t) => {
  const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
  let clockMs = 1000;
  const engine = createWebAudioEngine({
    AudioContext: FakeAudioContext,
    rigContext: createRigContext(),
    nowMs: () => clockMs,
  });
  t.after(() => engine.dispose());
  engine.unlock();
  const g = engine.getGraph();

  // Transition into S2_DEEP_FOCUS once
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.45, emptyCells: 40, conflicts: 0, hintActive: false, idleMs: 0 });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);

  const countMusicState = () => engine.audioTrace().filter((e) => e.cueId === 'music_state').length;
  const tracesBefore = countMusicState();
  const gainOpsBefore = g.musicStateGain.gain.ops.length;
  const freqOpsBefore = g.musicStateFilter.frequency.ops.length;

  // 10 consecutive unchanged 1 Hz ticks (while idleMs advances toward 45s S2 idle thinning!)
  for (let i = 1; i <= 10; i++) {
    clockMs += 1000;
    engine.updateGameContext({
      phase: 'DESK_ACTIVE', progress: 0.45, emptyCells: 40, conflicts: 0, hintActive: false, idleMs: i === 10 ? 45000 : i * 1000,
    });
  }
  assert.equal(countMusicState(), tracesBefore, '10 unchanged 1 Hz ticks must emit 0 extra music_state trace entries');
  assert.equal(g.musicStateGain.gain.ops.length, gainOpsBefore, '10 unchanged 1 Hz ticks must schedule 0 redundant gain ramps');
  assert.equal(g.musicStateFilter.frequency.ops.length, freqOpsBefore, '10 unchanged 1 Hz ticks must schedule 0 redundant LPF ramps');
  assert.equal(engine.getState().idleMs, 45000, 'gIdleMs must still update every 1 Hz tick for 45s S2 idle thinning');

  // Opening Hint applies -3 dB / 1600 Hz filter once; subsequent unchanged ticks with hintActive:true schedule 0 extra ramps/logs
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.45, emptyCells: 40, conflicts: 0, hintActive: true, idleMs: 46000 });
  assert.equal(g.musicStateFilter.frequency.value, 1600);
  const tracesWithHint = countMusicState();
  const gainOpsHint = g.musicStateGain.gain.ops.length;
  const freqOpsHint = g.musicStateFilter.frequency.ops.length;
  for (let i = 0; i < 5; i++) {
    clockMs += 1000;
    engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.45, emptyCells: 40, conflicts: 0, hintActive: true, idleMs: 47000 + i * 1000 });
  }
  assert.equal(countMusicState(), tracesWithHint, 'Unchanged hintActive:true ticks emit 0 extra music_state traces');
  assert.equal(g.musicStateGain.gain.ops.length, gainOpsHint, 'Unchanged hintActive:true ticks schedule 0 extra gain ramps');
  assert.equal(g.musicStateFilter.frequency.ops.length, freqOpsHint, 'Unchanged hintActive:true ticks schedule 0 extra filter ramps');

  // Closing Hint restores 0 dB / 20000 Hz filter cleanly once
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.45, emptyCells: 40, conflicts: 0, hintActive: false, idleMs: 52000 });
  assert.equal(g.musicStateGain.gain.value, 1.0);
  assert.equal(g.musicStateFilter.frequency.value, 20000);
});

// ============================================================================
// Wave-9 Track B Regressions: W6-S5-01 (Relative Aeolian & Mode-Derived Bass)
//                             & W6-P-N02 (Zero 120 Hz Sine & Ambience Isolation)
// ============================================================================

test('W6-S5-01 (CD-WF6-36): 100% single-key diatonic pitch-class lock across all 16 Markov cells, 4 tracks, live states & melodic SFX (0 chromatic clashes)', (t) => {
  const DIATONIC_PCS = {
    daylight: new Set([2, 4, 6, 7, 9, 11, 1]),   // D Major / B Aeolian: {D, E, F#, G, A, B, C#}
    night_lamp: new Set([7, 9, 11, 0, 2, 4, 6]), // G Major / E Aeolian: {G, A, B, C, D, E, F#}
  };
  const hzToMidi = (f) => 69 + 12 * Math.log2(f / 440);
  const pcOf = (m) => ((Math.round(m) % 12) + 12) % 12;

  // 1. Scale resolver lock across degrees -7..21 in both Major and relative Aeolian
  for (const theme of ['daylight', 'night_lamp']) {
    const allowed = DIATONIC_PCS[theme];
    for (const mode of ['major', 'aeolian']) {
      for (let d = -7; d <= 21; d++) {
        for (const oct of [-2, -1, 0, 1]) {
          const m = resolveScaleMidi(theme, d, oct, mode);
          assert.ok(allowed.has(pcOf(m)), `${theme}/${mode} d=${d} oct=${oct} midi=${m} (pc=${pcOf(m)}) outside diatonic set`);
        }
      }
    }
  }

  // Extract fundamental pitched notes from scheduled FakeAudioContext nodes:
  // - Skip unpitched swept percussion (frequency has expRamp, e.g. vBass 140->75 Hz finger thud & stamp sub thump)
  // - Skip 2nd/3rd harmonic overtone sines wired to the same parent gain as a fundamental at f/2 or f/3
  const extractFundamentalMidis = (nodes) => {
    const oscs = nodes.filter((n) => n.kind === 'oscillator');
    const byStart = new Map();
    for (const o of oscs) {
      if (o.frequency.value < 20 || o.frequency.ops.some((op) => op.op === 'expRamp')) continue; // skip sub-audible breeze LFOs & swept percussion thuds
      const key = `${Math.round((o.startedAt || 0) * 10000)}`;
      if (!byStart.has(key)) byStart.set(key, []);
      byStart.get(key).push(o);
    }
    const notes = [];
    for (const group of byStart.values()) {
      const freqs = group.map((o) => o.frequency.value);
      for (const o of group) {
        const f = o.frequency.value;
        // Skip physical harmonic overtone sine (2x in vPiano, 3x in vGuitar/vBell) when fundamental is co-scheduled
        const isOvertone = o.type === 'sine' && freqs.some((other) => other < f * 0.6 && (Math.abs(f / other - 2) < 0.02 || Math.abs(f / other - 3) < 0.02));
        if (isOvertone) continue;
        const m = hzToMidi(f);
        assert.ok(Math.abs(m - Math.round(m)) < 0.02, `non-tempered oscillator frequency ${f} Hz (midi=${m.toFixed(3)})`);
        notes.push({ midi: Math.round(m), pc: pcOf(m), t: o.startedAt || 0, type: o.type, freq: f });
      }
    }
    return notes;
  };

  // 2. Audit all 4 64-second pieces (veranda_day, study_night, crux_focus, victory_suite) across multiple seeds
  let totalMusicNotesChecked = 0;
  for (const track of MUSIC_TRACK_IDS) {
    const expectedTheme = track === 'study_night' ? 'night_lamp' : 'daylight';
    const allowed = DIATONIC_PCS[expectedTheme];
    for (const seed of [0x1924A1, 0x202609, 0xCAFEBABE]) {
      const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
      const ctx = new FakeAudioContext();
      const g = buildAudioGraph(ctx, { sfx: 0.75, music: 0.40 }, { theme: expectedTheme, seed });
      const built = scheduleMusicPiece(g, track, 64, seed);
      assert.ok(built.distinctBars >= 16, `${track} seed=${seed}: distinctBars=${built.distinctBars} < 16`);
      const notes = extractFundamentalMidis(ctx.nodes);
      assert.ok(notes.length >= 100, `${track}: expected >=100 scheduled fundamental notes, got ${notes.length}`);
      for (const nt of notes) {
        assert.ok(allowed.has(nt.pc), `${track} (${expectedTheme}) midi=${nt.midi} pc=${nt.pc} breaks single-key diatonic lock`);
        if (expectedTheme === 'night_lamp') {
          assert.notEqual(nt.pc, 1, `${track}: forbidden C# chromatic clash detected (midi=${nt.midi})`);
        }
        totalMusicNotesChecked++;
      }
      // Verify every beat-1/beat-3 bass note doubles an exact chord tone 2 octaves below (root on beat 1, diatonic 5th on beat 3) —
      // proving zero wrong-root inversions and zero C3-vs-C#5 minor-9th clashes across all 16 Markov cells!
      const bassNotes = notes.filter((n) => n.midi < 56 && n.type === 'sine');
      assert.ok(bassNotes.length >= 10, `${track}: expected bass notes`);
      let checkedCoincidentChords = 0;
      for (const bNote of bassNotes) {
        // Chord strum spans [c0 - 0.012 .. c0 + 0.040] across k=0..2
        const chordAt = notes.filter((n) => n.midi >= 58 && n.t >= bNote.t - 0.015 && n.t <= bNote.t + 0.045);
        const chordMidis = new Set(chordAt.map((n) => n.midi));
        if (chordMidis.size >= 3) {
          checkedCoincidentChords++;
          assert.ok(chordMidis.has(bNote.midi + 24), `${track} t=${bNote.t.toFixed(2)}: bass midi=${bNote.midi} (+24=${bNote.midi + 24}) must exactly double a chord tone in [${[...chordMidis]}]`);
        }
      }
      assert.ok(checkedCoincidentChords >= 10, `${track}: expected >=10 bass+chord beat coincidences`);
    }
  }
  assert.ok(totalMusicNotesChecked >= 1000);

  // 3. Audit live adaptive states (S1, S2, S3, S4, S5b, S5c) in BOTH Daylight and Night Lamp across 24 bars each
  for (const theme of ['daylight', 'night_lamp']) {
    const allowed = DIATONIC_PCS[theme];
    const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
    const timers = [];
    const engine = createWebAudioEngine({
      AudioContext: FakeAudioContext,
      theme,
      mode: 'vein',
      musicEnabled: true,
      musicVolume: 0.4,
      seed: 0x9911,
      setTimeout: (fn, ms) => { const id = { fn, ms, cleared: false }; timers.push(id); return id; },
      clearTimeout: (id) => { if (id) id.cleared = true; },
    });
    t.after(() => engine.dispose());
    engine.unlock();
    const ctx = instances[0];

    const stateDrivers = [
      () => engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'vein', progress: 0.10, emptyCells: 72, conflicts: 0 }), // S1
      () => engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'vein', progress: 0.50, emptyCells: 40, conflicts: 0 }), // S2
      () => engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'vein', progress: 0.85, emptyCells: 12, conflicts: 0 }), // S3
      () => engine.enterAudioAudition(), // S5b
      () => engine.enterScrapbookReprise(), // S5c
      () => engine.updateGameContext({ phase: 'VICTORY_STAMP_IMPACT', stampContact: true, mode: 'vein', progress: 1.0, emptyCells: 0, conflicts: 0 }), // S4
    ];
    const startIdx = ctx.nodes.length;
    for (const drive of stateDrivers) {
      drive();
      for (let step = 0; step < 24; step++) {
        ctx.currentTime += 1.8;
        const nextTimer = timers.findLast((tm) => !tm.cleared);
        if (nextTimer) { nextTimer.cleared = true; nextTimer.fn(); }
      }
    }
    const liveNotes = extractFundamentalMidis(ctx.nodes.slice(startIdx));
    assert.ok(liveNotes.length >= 200, `${theme} live states must schedule >=200 fundamental notes`);
    for (const nt of liveNotes) {
      assert.ok(allowed.has(nt.pc), `${theme} live music midi=${nt.midi} pc=${nt.pc} outside diatonic key`);
    }
  }

  // 4. Audit ALL melodic SFX cues in BOTH Daylight and Night Lamp (100% shared key with music)
  const melodicSfxIds = [
    'sfx_proofread_clean', 'sfx_vein_focus_hum', 'sfx_digit_retire',
    'sfx_house_complete', 'sfx_vein_complete', 'sfx_hint_nudge',
    'sfx_hint_explain', 'sfx_stamp_victory',
  ];
  for (const theme of ['daylight', 'night_lamp']) {
    const allowed = DIATONIC_PCS[theme];
    const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
    const ctx = new FakeAudioContext();
    const g = buildAudioGraph(ctx, { sfx: 0.75, music: 0.40 }, { theme });
    for (const cueId of melodicSfxIds) {
      const before = ctx.nodes.length;
      synthCue(g, cueId, 1.0, { theme, col: 4, jitter: { bp: 1, gain: 1, offset: 0.1 } });
      const notes = extractFundamentalMidis(ctx.nodes.slice(before));
      assert.ok(notes.length >= 1, `${theme} ${cueId} must schedule pitched melodic note(s)`);
      for (const nt of notes) {
        assert.ok(allowed.has(nt.pc), `${theme} ${cueId} midi=${nt.midi} pc=${nt.pc} clashes with active key`);
      }
    }
  }
});

test('W6-P-N02 (CD-WF6-36, CD-WF4-12): Zero 120 Hz sine oscillator in lamp_hum & strict ambience silence in S0, S4 & S5a', async (t) => {
  // 1. Live ambience graph inspection: lamp_hum spawns ZERO sine oscillators (<= 160 Hz) & high-passes >= 160 Hz
  const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
  const timers = [];
  const engine = createWebAudioEngine({
    AudioContext: FakeAudioContext,
    theme: 'night_lamp',
    musicEnabled: true,
    musicVolume: 0.4,
    setTimeout: (fn, ms) => { const id = { fn, ms, cleared: false }; timers.push(id); return id; },
    clearTimeout: (id) => { if (id) id.cleared = true; },
  });
  t.after(() => engine.dispose());
  engine.unlock();
  const ctx = instances[0];

  // S0_COVER_STILLNESS: ambience MUST stay completely inactive even with musicEnabled=true & running context!
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S0_COVER_STILLNESS);
  assert.equal(engine.getState().ambienceActive, false, 'S0_COVER_STILLNESS must have ambienceActive === false');
  assert.equal(engine.getState().ambienceBed, null);
  engine.applyTheme('daylight');
  assert.equal(engine.getState().ambienceActive, false, 'Theme toggle on Cover (S0) must not start ambience');
  engine.applyTheme('night_lamp');
  assert.equal(engine.getState().ambienceActive, false, 'Night Lamp toggle on Cover (S0) must not start ambience');

  // Entering active solving (S1_OPENING_BREEZE) in Night Lamp starts lamp_hum with ZERO oscillators (no 120 Hz sine!)
  const nodesBeforeAmb = ctx.nodes.length;
  engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'classic', progress: 0.1, emptyCells: 72, conflicts: 0 });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S1_OPENING_BREEZE);
  assert.equal(engine.getState().ambienceActive, true, 'Active S1 solving starts ambience');
  assert.equal(engine.getState().ambienceBed, 'lamp_hum');
  const ambNodes = ctx.nodes.slice(nodesBeforeAmb);
  const lowSineOscs = ambNodes.filter((n) => n.kind === 'oscillator' && n.type === 'sine' && n.frequency.value <= 160);
  const allAmbOscs = ambNodes.filter((n) => n.kind === 'oscillator');
  assert.equal(lowSineOscs.length, 0, 'lamp_hum MUST spawn ZERO sine oscillators <= 160 Hz (120 Hz drone retired)');
  assert.equal(allAmbOscs.length, 0, 'lamp_hum MUST use filtered room air only (0 oscillators)');
  const hpfNodes = ambNodes.filter((n) => n.kind === 'biquad' && n.type === 'highpass');
  assert.ok(hpfNodes.length >= 2 && hpfNodes.every((f) => f.frequency.value >= 160), 'lamp_hum must high-pass room air >= 160 Hz');

  // S2_DEEP_FOCUS & S3_DOMINO_FLOW keep ambience active
  engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'classic', progress: 0.5, emptyCells: 40, conflicts: 0 });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);
  assert.equal(engine.getState().ambienceActive, true);
  engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'classic', progress: 0.85, emptyCells: 10, conflicts: 0 });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S3_DOMINO_FLOW);
  assert.equal(engine.getState().ambienceActive, true);

  // S5a_PAUSED_MUFFLE: ambience MUST stop immediately (0 active sources)
  engine.enterPauseMuffle();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S5a_PAUSED_MUFFLE);
  assert.equal(engine.getState().ambienceActive, false, 'S5a_PAUSED_MUFFLE must have ambienceActive === false');
  assert.equal(engine.getState().ambienceBed, null);

  // S5c_SCRAPBOOK_REPRISE: ambience runs gently for Scrapbook
  engine.enterScrapbookReprise();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S5c_SCRAPBOOK_REPRISE);
  assert.equal(engine.getState().ambienceActive, true, 'S5c_SCRAPBOOK_REPRISE allows study ambience');

  // S4_EDITION_RESOLVED: ambience MUST stop immediately (0 active sources)
  engine.updateGameContext({ phase: 'SOLVED_SUMMARY', mode: 'classic', progress: 1.0, emptyCells: 0, conflicts: 0 });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S4_EDITION_RESOLVED);
  assert.equal(engine.getState().ambienceActive, false, 'S4_EDITION_RESOLVED must have ambienceActive === false');
  assert.equal(engine.getState().ambienceBed, null);
  engine.applyTheme('daylight');
  assert.equal(engine.getState().ambienceActive, false, 'Theme toggle in S4 must keep ambienceActive === false');

  // Return to S0_COVER_STILLNESS from active play stops ambience cleanly
  engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'classic', progress: 0.4, emptyCells: 48, conflicts: 0 });
  assert.equal(engine.getState().ambienceActive, true);
  engine.updateGameContext({ phase: 'COVER_IDLE' });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S0_COVER_STILLNESS);
  assert.equal(engine.getState().ambienceActive, false, 'Returning to S0_COVER_STILLNESS stops ambience');

  // 2. Offline render of lamp_hum (30 s): non-silent warm room air with peak < 0.05, longestSilence === 0, 0 sine oscillators
  const SimOC = createSimOfflineAudioContextClass();
  let renderedSources = [];
  class InspectingSimOC extends SimOC {
    async startRendering() {
      renderedSources = this.sources.slice();
      return super.startRendering();
    }
  }
  const offEngine = createWebAudioEngine({ AudioContext: null, OfflineAudioContext: InspectingSimOC });
  const lampRes = await offEngine.audioRender('lamp_hum', 30, false, { rate: 8000 });
  assert.equal(lampRes.seconds, 30);
  assert.ok(lampRes.peak > 0.002 && lampRes.peak < 0.05, `lamp_hum peak=${lampRes.peak} must stay in (0.002, 0.05)`);
  assert.equal(lampRes.longestSilence, 0, `lamp_hum must be continuous (longestSilence=${lampRes.longestSilence})`);
  assert.equal(lampRes.clippedSamples, 0);
  const oscSources = renderedSources.filter((s) => s.kind === 'oscillator');
  assert.equal(oscSources.length, 0, 'Offline lamp_hum render MUST spawn zero sine/tonal oscillators');
});

// ============================================================================
// Wave-10 Track B Regression: W6-S5-02 (CD-WF6-42) Music-ON Victory Breath
//                             & Single-Owner Maj9 Resolution (t = 0..600 ms)
// ============================================================================

test('W6-S5-02 (CD-WF6-42): Music-ON VICTORY_ANTICIPATE hushes 0..160 ms (dead-calm 175..220 ms breath, 0 S4 tag) & t>=275 ms fires single-owner Maj9 with 0 self-ducking', async (t) => {
  const routesToBus = (node, targetBus, visited = new Set()) => {
    if (!node || typeof node !== 'object' || visited.has(node)) return false;
    if (node === targetBus) return true;
    visited.add(node);
    return (node.connections || []).some((c) => routesToBus(c, targetBus, visited));
  };

  for (const theme of ['daylight', 'night_lamp']) {
    for (const order of ['cue_first', 'context_first']) {
      const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
      const timers = [];
      let clockMs = 10000;
      const engine = createWebAudioEngine({
        AudioContext: FakeAudioContext,
        theme,
        mode: 'classic',
        musicEnabled: true,
        musicVolume: 0.4,
        sfxEnabled: true,
        sfxVolume: 0.75,
        nowMs: () => clockMs,
        setTimeout: (fn, ms) => { const id = { fn, ms, cleared: false }; timers.push(id); return id; },
        clearTimeout: (id) => { if (id) id.cleared = true; },
      });
      t.after(() => engine.dispose());
      engine.unlock();
      const ctx = instances[0];
      const g = engine.getGraph();
      ctx.currentTime = 10.0;

      // Active S3 endgame with music & ambience running
      engine.updateGameContext({ phase: 'DESK_ACTIVE', mode: 'classic', progress: 0.90, emptyCells: 8, conflicts: 0 });
      assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S3_DOMINO_FLOW);
      assert.equal(engine.getState().ambienceActive, true);
      assert.ok(timers.some((tm) => !tm.cleared), 'S3 lookahead scheduler active before victory');

      // t = 0 ms: 81st digit placed -> VICTORY_ANTICIPATE (0..220 ms)
      const nodesBeforeAnt = ctx.nodes.length;
      const gainOpsBeforeAnt = g.musicStateGain.gain.ops.length;
      engine.updateGameContext({ phase: 'VICTORY_ANTICIPATE', mode: 'classic', progress: 1.0, emptyCells: 0, conflicts: 0 });

      assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S3_DOMINO_FLOW, `${theme}/${order}: VICTORY_ANTICIPATE must NOT jump to S4`);
      assert.equal(engine.getState().victoryAnticipating, true);
      assert.equal(engine.getState().victoryTagPlayed, false, `${theme}/${order}: ZERO S4 victory tag during VICTORY_ANTICIPATE`);
      assert.equal(engine.getState().ambienceActive, false, `${theme}/${order}: ambience hushed for victory breath`);
      assert.equal(timers.every((tm) => tm.cleared), true, `${theme}/${order}: lookahead scheduler halted during 0..220 ms`);
      assert.equal(engine.audioTrace().some((e) => e.cueId === 'music_victory_tag'), false);

      // Verify smooth hush ramp across 0..160 ms so 175..220 ms breath is dead-calm (gain <= 0.001 by t=160 ms)
      const antGainOps = g.musicStateGain.gain.ops.slice(gainOpsBeforeAnt);
      const hushRamp = antGainOps.find((o) => o.op === 'linRamp');
      assert.ok(hushRamp, `${theme}/${order}: musicStateGain must schedule smooth hush ramp`);
      assert.ok(hushRamp.v <= 0.001, `${theme}/${order}: hush target ${hushRamp.v} must reach near-silence`);
      assert.ok(Math.abs((hushRamp.t - 10.0) - 0.16) < 1e-6, `${theme}/${order}: hush completes at t=160 ms before 175..220 ms breath`);

      // Advance through locked 175..220 ms breath: repeated VICTORY_ANTICIPATE updates schedule 0 extra notes/ramps
      ctx.currentTime = 10.19;
      engine.updateGameContext({ phase: 'VICTORY_ANTICIPATE', mode: 'classic', progress: 1.0, emptyCells: 0, conflicts: 0 });
      assert.equal(ctx.nodes.length, nodesBeforeAnt, `${theme}/${order}: ZERO nodes scheduled during 0..220 ms breath`);
      assert.equal(engine.getState().victoryTagPlayed, false);

      engine.updateGameContext({ phase: 'VICTORY_STAMP_IMPACT', stampContact: false });
      assert.equal(engine.getState().victoryAnticipating, true, 'descending stamp retains hush');
      assert.equal(engine.getState().victoryTagPlayed, false, 'no tag before physical contact');
      // t = 275 ms: platen contact! Fire VICTORY_STAMP_IMPACT + sfx_stamp_victory in both possible call orders
      ctx.currentTime = 10.275;
      clockMs = 10275;
      const nodesBeforeImpact = ctx.nodes.length;
      const duckOpsBeforeImpact = g.musicDuckGain.gain.ops.length;
      if (order === 'cue_first') {
        engine.playCue('sfx_stamp_victory', { offsetMs: 275, col: 4, timeMs: clockMs });
        engine.updateGameContext({ phase: 'VICTORY_STAMP_IMPACT', stampContact: true, mode: 'classic', progress: 1.0, emptyCells: 0, conflicts: 0 });
      } else {
        engine.updateGameContext({ phase: 'VICTORY_STAMP_IMPACT', stampContact: true, mode: 'classic', progress: 1.0, emptyCells: 0, conflicts: 0 });
        engine.playCue('sfx_stamp_victory', { offsetMs: 275, col: 4, timeMs: clockMs });
      }

      assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S4_EDITION_RESOLVED);
      assert.equal(engine.getState().victoryAnticipating, false);
      assert.equal(engine.getState().victoryTagPlayed, true);
      assert.equal(g.musicStateGain.gain.value, 1.0, `${theme}/${order}: musicStateGain restored to unity for S4`);

      // Verify ZERO -8 dB self-ducking on musicDuckGain!
      const duckOpsAfter = g.musicDuckGain.gain.ops.slice(duckOpsBeforeImpact);
      assert.equal(duckOpsAfter.length, 0, `${theme}/${order}: sfx_stamp_victory MUST NOT self-duck S4 Victory Tag on musicDuckGain`);

      // Inspect nodes created at t = 275..600 ms:
      // 1) Cast-Iron platen thump oscillators on stampBus (68 / 136 / 220 Hz)
      // 2) Single-owner 5-note Maj9 piano arpeggio STRICTLY on musicBus (ZERO duplicate piano notes on sfxBus!)
      const impactNodes = ctx.nodes.slice(nodesBeforeImpact);
      const impactOscs = impactNodes.filter((n) => n.kind === 'oscillator');
      const stampBusOscs = impactOscs.filter((o) => routesToBus(o, g.stampBus));
      const sfxBusOscs = impactOscs.filter((o) => routesToBus(o, g.sfxBus));
      const musicBusTriOscs = impactOscs.filter((o) => o.type === 'triangle' && routesToBus(o, g.musicBus) && o.startedAt >= 10.275 && o.startedAt <= 10.60);

      assert.equal(stampBusOscs.length, 3, `${theme}/${order}: Cast-Iron platen 3-osc thump preserved on stampBus`);
      assert.equal(sfxBusOscs.length, 0, `${theme}/${order}: ZERO duplicate Maj9 piano oscillators on sfxBus when Music is ON`);
      // vPiano spawns 2 detuned triangle oscillators per Maj9 note (5 notes * 2 = 10) + 1 triangle in vBass root = 11
      assert.equal(musicBusTriOscs.length, 11, `${theme}/${order}: single-owner 5-note Maj9 piano (10 tri) + bass root (1 tri) on musicBus across t=275..600 ms`);

      // All 5 Maj9 piano starts fall cleanly at t = 305..585 ms (strictly after t = 295 ms 20 ms gain restore!)
      const pianoStarts = [...new Set(musicBusTriOscs.filter((o) => o.frequency.value > 200).map((o) => +(o.startedAt - 10.0).toFixed(3)))].sort((a, b) => a - b);
      assert.equal(pianoStarts.length, 5, `${theme}/${order}: exactly 5 distinct Maj9 piano onset times`);
      assert.ok(pianoStarts[0] >= 0.30 && pianoStarts[4] <= 0.60, `${theme}/${order}: Maj9 arpeggio spans 305..585 ms (${pianoStarts})`);

      // Subsequent VICTORY_RIBBON_SETTLE & SOLVED_SUMMARY transitions stay idempotent (still 1 music_victory_tag)
      ctx.currentTime = 10.40;
      engine.updateGameContext({ phase: 'VICTORY_RIBBON_SETTLE', mode: 'classic', progress: 1.0, emptyCells: 0, conflicts: 0 });
      ctx.currentTime = 11.60;
      engine.updateGameContext({ phase: 'SOLVED_SUMMARY', mode: 'classic', progress: 1.0, emptyCells: 0, conflicts: 0 });
      assert.equal(engine.audioTrace().filter((e) => e.cueId === 'music_victory_tag').length, 1, `${theme}/${order}: single victory tag trace across entire ceremony`);
    }
  }

  // Music-OFF (SFX-only): sfx_stamp_victory STILL plays its own 5-note Maj9 piano arpeggio on sfxBus!
  {
    const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
    const engine = createWebAudioEngine({ AudioContext: FakeAudioContext, musicEnabled: false, sfxEnabled: true, sfxVolume: 0.75 });
    t.after(() => engine.dispose());
    engine.unlock();
    const ctx = instances[0];
    const g = engine.getGraph();
    engine.updateGameContext({ phase: 'VICTORY_ANTICIPATE', progress: 1, emptyCells: 0, conflicts: 0 });
    const before = ctx.nodes.length;
    engine.playCue('sfx_stamp_victory', { offsetMs: 275, col: 4 });
    const sfxOscs = ctx.nodes.slice(before).filter((n) => n.kind === 'oscillator' && routesToBus(n, g.sfxBus));
    assert.ok(sfxOscs.length >= 10, `Music-OFF sfx_stamp_victory retains full Maj9 piano arpeggio on sfxBus (got ${sfxOscs.length} oscs)`);
  }

  // SFX-OFF + Music-ON: playCue('sfx_stamp_victory') STILL cleanly transitions VICTORY_ANTICIPATE -> S4_EDITION_RESOLVED!
  {
    const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
    const engine = createWebAudioEngine({ AudioContext: FakeAudioContext, musicEnabled: true, musicVolume: 0.4, sfxEnabled: false });
    t.after(() => engine.dispose());
    engine.unlock();
    const ctx = instances[0];
    ctx.currentTime = 5.0;
    engine.updateGameContext({ phase: 'VICTORY_ANTICIPATE', progress: 1, emptyCells: 0, conflicts: 0 });
    assert.equal(engine.getState().victoryTagPlayed, false);
    ctx.currentTime = 5.275;
    const res = engine.playCue('sfx_stamp_victory', { offsetMs: 275, col: 4 });
    assert.equal(res.suppressed, true);
    assert.equal(res.reason, 'sfx_muted');
    assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S4_EDITION_RESOLVED);
    assert.equal(engine.getState().victoryTagPlayed, true);
  }
});

test('W6-P-N01 (CD-WF6-46): Unified monotonic rate-limiter prevents Cover click & edge-arrow clock-domain lockout on Desk keypad & cell-select Foley', (t) => {
  const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
  const rig = createRigContext({ animClockMs: 0 });
  // No custom nowMs passed -> exact production default (performance.now() vs caller inputNowMs())
  const engine = createWebAudioEngine({ AudioContext: FakeAudioContext, rigContext: rig });
  t.after(() => engine.dispose());
  engine.unlock();
  const fsm = createMotionFsm({ rigContext: rig, audio: engine, initialPhase: DESK_PHASES.DESK_ACTIVE });

  // 1. Cover launch click omits timeMs -> must NOT poison lK against monotonic fsm.controlsPointerDown()
  const coverTap = engine.playCue('sfx_ui_keycap', { source: 'startPrimary' });
  assert.equal(coverTap.played, true);
  fsm.animAt(5000);
  fsm.controlsPointerDown({ pointerId: 1, controlId: 'digit', digit: 5 });
  fsm.controlsPointerUp({ pointerId: 1 });
  const afterDigit = engine.audioTrace().filter((e) => e.cueId === 'sfx_ui_keycap').at(-1);
  assert.equal(afterDigit?.suppressed, false, `Desk digit keycap must play after Cover click (got ${JSON.stringify(afterDigit)})`);

  fsm.animAt(6000);
  fsm.controlsPointerDown({ pointerId: 2, controlId: 'pencil' });
  fsm.controlsPointerUp({ pointerId: 2 });
  const afterPencil = engine.audioTrace().filter((e) => e.cueId === 'sfx_ui_keycap').at(-1);
  assert.equal(afterPencil?.suppressed, false, `Desk action keycap must play after Cover click (got ${JSON.stringify(afterPencil)})`);

  // Rapid <35 ms double-tap on Desk STILL properly rate-limits
  fsm.animAt(6010);
  fsm.controlsPointerDown({ pointerId: 3, controlId: 'undo' });
  fsm.controlsPointerUp({ pointerId: 3 });
  const rapidDup = engine.audioTrace().filter((e) => e.cueId === 'sfx_ui_keycap').at(-1);
  assert.equal(rapidDup?.suppressed, true);
  assert.equal(rapidDup?.reason, 'keycap_rate_limit');

  // 2. Board-edge arrow detent omits timeMs -> must NOT poison lS against monotonic fsm.selectCell()
  const edgeTap = engine.playCue('sfx_cell_select', { cell: 0, col: 0, edgeDetent: true });
  assert.equal(edgeTap.played, true);
  fsm.animAt(8000);
  fsm.selectCell(2);
  const afterSel1 = engine.audioTrace().filter((e) => e.cueId === 'sfx_cell_select').at(-1);
  assert.equal(afterSel1?.suppressed, false, `Cell select after edge detent must play (got ${JSON.stringify(afterSel1)})`);

  fsm.animAt(9000);
  fsm.selectCell(3);
  const afterSel2 = engine.audioTrace().filter((e) => e.cueId === 'sfx_cell_select').at(-1);
  assert.equal(afterSel2?.suppressed, false, `Subsequent cell select must play (got ${JSON.stringify(afterSel2)})`);

  // 3. Hostile Unix epoch timeMs (Date.now()) followed by monotonic caller timeMs must NEVER lock out
  assert.equal(engine.playCue('sfx_ui_keycap', { source: 'epoch_caller', timeMs: Date.now() }).played, true);
  fsm.animAt(9100);
  fsm.controlsPointerDown({ pointerId: 4, controlId: 'hint' });
  fsm.controlsPointerUp({ pointerId: 4 });
  const postEpoch = engine.audioTrace().filter((e) => e.cueId === 'sfx_ui_keycap').at(-1);
  assert.equal(postEpoch?.suppressed, false, `Monotonic keycap after epoch jump must not lock out (got ${JSON.stringify(postEpoch)})`);
});

test('Document adoption retires scheduled music, hydrates actual output gains and never auditions', () => {
  const { FakeAudioContext, instances } = createFakeAudioContextClass({ initialState: 'running' });
  const engine = createWebAudioEngine({ AudioContext: FakeAudioContext, musicEnabled: true, sfxEnabled: false });
  engine.unlock();
  engine.updateGameContext({ phase: 'DESK_ACTIVE' });
  engine.enterAudioAudition();
  const ctx = instances[0], graph = engine.getGraph();
  const sourceCount = () => ctx.nodes.filter(n => n.startedAt != null).length;
  const before = sourceCount();
  assert.ok(before > 0);
  for (const [screen, sx, music] of [['cover', .75, 0], ['paused', 0, .3], ['solved', .25, .6]]) {
    const oldBus = graph.musicBus;
    const prefs = { ...DEFAULT_PREFS, musicEnabled: !!music, musicVolume: music || .4, sfxEnabled: !!sx, sfxVolume: sx || .5 };
    engine.adoptDocument({ screen, prefs, mode: 'classic', activeRules: { pureNewsprint: true }, paused: screen === 'paused', solved: screen === 'solved' });
    assert.equal(oldBus.gain.value, 0);
    assert.notEqual(graph.musicBus, oldBus);
    assert.deepEqual([graph.sfxBus, graph.uiBus, graph.stampBus, graph.musicBus, graph.ambienceBus].map(bus => bus.gain.value), [sx, sx, sx, music, music]);
    assert.equal(engine.getState().ambienceActive, false);
    assert.equal(sourceCount(), before);
  }
  engine.updateGameContext({ phase: 'SOLVED_SUMMARY' });
  assert.equal(sourceCount(), before, 'a loaded receipt never schedules a second victory tag');
  assert.ok(!engine.audioTrace().some(e => e.auditionTap || e.cueId === 'music_victory_tag'));
  engine.dispose();
});

test('Opening on all sheets and exact timed Flow boundary', async t => {
  const bank = await import('../src/data/seeds-packed.js');
  const { FakeAudioContext, instances } = createFakeAudioContextClass({initialState:'running'});
  let tick;
  const engine = createWebAudioEngine({AudioContext:FakeAudioContext,musicEnabled:true,setTimeout:fn=>tick=fn,clearTimeout:()=>{}});
  t.after(()=>engine.dispose());
  engine.unlock();
  const sheets = [bank.decodeIntroAlphaSeed()];
  for (const mode of bank.SEED_MODES) for (const tier of bank.SEED_TIERS)
    for (let i=0;i<bank.getSeedCount(mode,tier);i++) sheets.push(bank.decodeBankSeed(mode,tier,i));
  assert.equal(sheets.length,513);
  const phase = opts => engine.updateGameContext({phase:'DESK_ACTIVE',...opts}).slice(0,2);
  for (const sheet of sheets) {
    const emptyCells = sheet.filter(v=>!v).length;
    assert.equal(phase({progress:0,emptyCells}),'S1');
  }
  const ctx = instances[0];
  ctx.currentTime = 1;
  tick();
  assert.ok(ctx.nodes.some(n=>n.kind==='oscillator' && n.startedAt>2));
  for (const emptyCells of [19,18,1,0]) for (const pureNewsprint of [true,false])
    for (const relaxedMode of [true,false]) for (const conflicts of [0,1]) {
      const flow = !pureNewsprint && !relaxedMode && !conflicts && [18,1].includes(emptyCells);
      assert.equal(phase({progress:.9,emptyCells,pureNewsprint,relaxedMode,conflicts}),flow?'S3':'S2');
    }
});

test('A scheduled bar cannot cross a desk, room, cover or platen boundary', () => {
  for (const theme of ['daylight','night_lamp']) for (const mode of ['classic','vein'])
    for (const offset of [.08,1.6,3.1]) for (const reduced of [true,false]) {
      const { FakeAudioContext, instances } = createFakeAudioContextClass({initialState:'running'});
      let tick;
      const engine = createWebAudioEngine({AudioContext:FakeAudioContext,theme,mode,musicEnabled:true,
        setTimeout:fn=>tick=fn,clearTimeout:()=>{}});
      engine.unlock();
      const ctx=instances[0], graph=engine.getGraph();
      const flow=()=>engine.updateGameContext({emptyCells:1,progress:.98});
      const bar=()=>{
        const start=ctx.nodes.length;
        tick();
        const notes=ctx.nodes.slice(start).filter(n=>n.kind==='oscillator');
        assert.ok(notes.length>5 && notes.some(n=>n.startedAt<ctx.currentTime+.1),'fresh downbeat');
        return graph.musicBus;
      };
      ctx.currentTime=1;
      flow();
      const opening=bar();
      flow();
      engine.applyTheme(theme);
      assert.equal(graph.musicBus,opening,'compatible refresh');
      const change = action => {
        const old=graph.musicBus;
        action();
        assert.equal(old.gain.value,0,'outgoing group muted');
        assert.notEqual(graph.musicBus,old);
        assert.equal(graph.musicBus.gain.value,.4);
      };
      ctx.currentTime+=.5;
      change(()=>engine.enterPauseMuffle());
      bar();
      change(()=>engine.applyTheme(theme==='daylight'?'night_lamp':'daylight'));
      bar();
      change(()=>engine.exitPauseOrDrawer());
      const first=ctx.nodes.length;
      const tension=bar();
      ctx.currentTime+=offset;
      const outgoing=ctx.nodes.slice(first).filter(n=>n.kind==='oscillator' && n.startedAt>=ctx.currentTime);
      if(offset<1) assert.ok(outgoing.length>0);
      if(!reduced) {
        engine.updateGameContext({phase:'VICTORY_ANTICIPATE'});
        ctx.currentTime+=.275;
      }
      change(()=>engine.playCue('sfx_stamp_victory',{immediate:reduced}));
      assert.ok(tension.gain.ops.at(-1).t<=ctx.currentTime);
      engine.enterScrapbookReprise();
      engine.exitPauseOrDrawer();
      assert.equal(engine.audioTrace().filter(e=>e.cueId==='music_victory_tag').length,1);
      bar();
      change(()=>engine.updateGameContext({phase:'COVER_IDLE'}));
      assert.equal(engine.getState().ambienceActive,false);
      engine.dispose();
    }
});

test('Returning to proof consumes the old attack, never the next issue', () => {
  for (const reason of ['blur','visibilitychange','pagehide']) for(const musicEnabled of [true,false])
    for(const ms of [100,180,240,275,400,1100]) for(const fast of [true,false]) {
      const { FakeAudioContext, instances }=createFakeAudioContextClass({initialState:'running'});
      const timers=[];
      const engine=createWebAudioEngine({AudioContext:FakeAudioContext,musicEnabled,
        setTimeout:(fn,delay)=>{const job={fn,delay};timers.push(job);return job;},
        clearTimeout:job=>job.cancelled=true});
      engine.unlock();
      const ctx=instances[0],g=engine.getGraph();
      ctx.currentTime=1;
      const tick=()=>{
        const job=timers.findLast(j=>j.delay===50 && !j.cancelled);
        if(job) { job.cancelled=true; job.fn(); }
      };
      const finish=()=>{
        engine.updateGameContext({phase:'DESK_ACTIVE',emptyCells:1,progress:.98});
        tick();
        engine.updateGameContext({phase:'VICTORY_ANTICIPATE'});
      };
      finish();
      const bus=g.musicBus;
      ctx.currentTime=1.275;
      if(ms>=275) engine.playCue('sfx_stamp_victory');
      const tag=()=>engine.audioTrace().filter(e=>e.cueId==='music_victory_tag').length;
      const atContact=tag(), cadence=g.musicBus;
      ctx.currentTime=1+ms/1000;
      engine.onSystemBarrier(reason,{settledVictory:true});
      const suspend=timers.findLast(j=>j.delay===35);
      if(!fast) suspend?.fn();
      assert.equal(g.masterGate.gain.value,0);
      if(musicEnabled) assert.deepEqual([bus.gain.value,cadence.gain.value],[0,0]);
      if(!musicEnabled && ms>=275) assert.ok(ctx.nodes.filter(n=>n.kind==='oscillator').every(n=>n.stoppedAt<=ctx.currentTime+.03));
      assert.ok(!timers.some(j=>j.delay===50 && !j.cancelled),'no hidden scheduler');
      engine.handleTabReturn();
      if(fast) suspend?.fn();
      assert.deepEqual([ctx.state,g.masterGate.gain.value,g.musicStateGain.gain.value,g.musicStateFilter.frequency.value],
        ['running',1,1,20000]);
      assert.equal(engine.getState().victoryAnticipating,false);
      engine.enterScrapbookReprise();
      engine.setMusicEnabled(true);
      engine.exitPauseOrDrawer();
      tick();
      assert.equal(tag(),atContact);
      engine.onSystemBarrier('newGame');
      finish();
      ctx.currentTime+=.275;
      engine.playCue('sfx_stamp_victory');
      assert.equal(tag(),atContact+1);
      engine.dispose();
    }
});

test('The effects-only cadence and reloaded proof cannot trigger music later', () => {
  for(const reload of [false,true]) {
    const { FakeAudioContext }=createFakeAudioContextClass({initialState:'running'});
    let tick;
    const engine=createWebAudioEngine({AudioContext:FakeAudioContext,musicEnabled:reload,setTimeout:fn=>tick=fn,clearTimeout:()=>{}});
    engine.unlock();
    if(!reload) engine.playCue('sfx_stamp_victory',{immediate:true});
    engine.updateGameContext({phase:'SOLVED_SUMMARY'});
    engine.enterScrapbookReprise();
    engine.setMusicEnabled(true);
    engine.exitPauseOrDrawer();
    tick();
    assert.ok(!engine.audioTrace().some(e=>e.cueId==='music_victory_tag'));
    engine.dispose();
  }
});

test('A reversed rub cannot survive touch unlock in the pending cue list', t => {
  for (const chromium of [true,false]) {
    const {engine,idle,send,userActivation}=coldAudio(t,{},chromium);
    idle();
    send('pointerdown');
    assert.ok(engine.playCue('sfx_eraser_rub',{cells:[0,2]}).queued);
    assert.ok(engine.playCue('sfx_inscribe_digit',{cell:3,digit:9}).queued);
    assert.equal(engine.chokeVoice(3,'eraser'),0);
    assert.equal(engine.chokeVoice(2,'eraser'),1);
    userActivation.hasBeenActive=true;
    send('pointerup');
    assert.deepEqual(engine.audioTrace().filter(e=>e.scheduled).map(e=>e.cueId),['sfx_inscribe_digit']);
    assert.equal(engine.getState().pendingCueCount,0);
  }
});
