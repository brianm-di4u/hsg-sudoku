// The production graph schedules into a real offline destination. Keep the
// application clock live until settlement, then render the whole performance.
function captureGraph() {
  window.sources = [];
  window.AudioContext = class extends OfflineAudioContext {
    constructor() {
      super(2, 44100 * 5, 44100);
      window.mix = this;
    }
    get state() { return 'running'; }
    async suspend() {}
    async close() {}
    get currentTime() {
      return window.originMs ? 1 + (performance.now() - window.originMs) / 1000 : .05;
    }
    createOscillator() {
      const osc = super.createOscillator(), row = {};
      const start = osc.start.bind(osc), stop = osc.stop.bind(osc);
      osc.start = time => {
        row.start = time;
        row.hz = osc.frequency.value;
        if (row.hz === 68) {
          const s = window.__game.getState();
          row.beat = s.animClockMs - s.victoryStartMs;
        }
        window.sources.push(row);
        start(time);
      };
      osc.stop = time => { row.stop = time; stop(time); };
      return osc;
    }
  };
}

async function measure() {
  const cues = window.__game.audioTrace().filter(e => e.seq > window.marker);
  const nodes = window.sources.slice(window.boundary);
  const body = nodes.find(o => o.hz === 68);
  const durations = hz => nodes.filter(o => o.hz === hz).map(o => Math.round((o.stop-o.start)*1000));
  const attacks = [.09,.135,.18,.225,.27].map(delay => nodes.filter(o =>
    Math.abs(o.start - body?.start - delay) < .00001 && o.stop > o.start + .65 && o.stop < o.start + 1).length);
  const buffer = await window.mix.startRendering();
  let peak = 0, clips = 0;
  const envelope = Array(12).fill(0);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 44100; i < data.length; i++) {
      const level = Math.abs(data[i]);
      peak = Math.max(peak, level);
      if (level >= 1) clips++;
      const bin = Math.floor((i / 44100 - (body?.start ?? 1)) * 20);
      if (bin >= 0 && bin < envelope.length) envelope[bin] = Math.max(envelope[bin], level);
    }
  }
  return {
    low: durations(68), high: durations(136), beat: body?.beat, attacks, peak, clips, envelope,
    retirement: cues.filter(e => e.cueId === 'sfx_digit_retire').length,
    cues: cues.filter(e => e.scheduled || e.cueId === 'music_victory_tag').map(e => e.cueId),
    shear: nodes.filter(o => o.hz > 6800 && o.hz < 8100 && Math.round((o.stop-o.start)*1000) === 41).length,
    sources: nodes.length,
  };
}

const solution = '952716438738452196416398725297164853561283974384975261143529687679831542825647319';
export const tests = [];
for (const reduced of [true,false]) for (const buses of [1,3,2,0]) for (const replay of [false,true]) {
  tests.push({
    name: 'Last nine ' + [reduced ? 'still' : 'full motion', buses, replay ? 'replay' : 'first'].join(' '),
    initScript: captureGraph,
    async run(t) {
      const page = t.page, mobile = t.viewport === 'mobile';
      // Cover the synchronous receipt path as well as the Web Locks handoff.
      if (reduced) await page.evaluate(()=>Object.defineProperty(navigator,'locks',{value:undefined}) && true);
      const sfx = !!(buses & 1), music = !!(buses & 2);
      const full = mobile !== replay;
      const theme = mobile ? 'night_lamp' : 'daylight';
      const issue = { dateKey:'2026-12-12', mode:'classic', tier:'easy' };
      const prefs = patch => t.game('act','setPrefs',patch);
      const fill = (first,last) => page.evaluate(({first,last,solution})=>{
        const game = window.__game, grid = game.getState().grid;
        for (let cell = first; cell <= last; cell++) if (!grid[cell])
          game.act('placeDigit',{cell,digit:Number(solution[cell])});
      },{first,last,solution});
      await t.game('newGame',issue);
      await prefs({motionPref:'reduced',sfxEnabled:false,theme});
      if (replay) {
        await fill(0,80);
        await page.waitForFunction(()=>window.__game.getState().lastCompletion);
        await t.game('newGame',issue);
      }
      await fill(0,72);
      await prefs({sfxEnabled:true,motionPref:reduced?'reduced':'full',inputStyle:'cell_first'});
      await t.game('act','selectCell',{cell:73,toggleDeselect:false});
      const marker = await page.evaluate(()=>window.__game.audioTrace().at(-1).seq);
      if (mobile) await page.tap('#desk-controls [data-digit="2"]');
      else await page.keyboard.press('2');
      const earlier = await page.evaluate(marker=>window.__game.audioTrace().filter(e=>
        e.seq > marker && e.cueId === 'sfx_digit_retire' && e.scheduled).length,marker);
      t.equal(earlier,1,'input 87 retires exactly once');
      await prefs({sfxEnabled:false});
      await fill(74,79);
      await prefs({inputStyle:mobile?'digit_first':'cell_first'});
      if (mobile) {
        await page.tap('#desk-controls [data-digit="9"]');
        t.equal((await t.state()).digitFirstLocked,9,'pin acquired');
      } else await t.game('act','selectCell',{cell:80,toggleDeselect:false});
      await page.evaluate(()=>{ window.originMs = performance.now(); });
      await prefs({sfxEnabled:sfx,musicEnabled:music,sfxVolume:full?1:.75,musicVolume:full?1:.4});
      await page.evaluate(()=>{
        window.marker = window.__game.audioTrace().at(-1).seq;
        window.boundary = window.sources.length;
      });
      if (mobile) await page.tap('.grid-cell[data-cell="80"]');
      else await page.keyboard.press('9');
      await page.waitForFunction(()=>window.__game.getState().deskPhase === 'SOLVED_SUMMARY');
      const s = await t.state(), m = await page.evaluate(measure);
      t.log(JSON.stringify({theme,full,earlier,article:s.lastCompletion.newlyUnlockedClippingId,...m}));
      t.equal([s.grid.join(''),s.digitFirstLocked,s.lastCompletion.newlyUnlockedClippingId],
        [solution,0,replay?null:1],'same proof, released lock, article once');
      t.equal(m.low,sfx?[245]:[],'68 Hz stop');
      t.equal(m.high,sfx?[195]:[],'136 Hz stop');
      t.equal(m.attacks,Array(5).fill(sfx&&!music?3:0),'five intact SFX piano attacks only without music');
      t.equal(m.cues.filter(id=>id==='music_victory_tag').length,Number(music),'single music owner');
      t.equal(m.shear,Number(sfx&&!replay),'surviving cutting edge');
      t.equal(m.retirement,0,'no terminal tick');
      if (sfx) {
        t.expect(reduced ? m.beat===0 : m.beat>=275,'contact on animation clock');
        t.expect(m.envelope.slice(0,5).every(v=>v>0),'output through 250 ms');
      }
      if (!buses) t.equal([m.sources,m.peak],[0,0],'silent result');
      else t.expect(m.peak>0 && m.peak<.95 && m.clips===0,'audible mix within ceiling');
      if (buses===1 && !replay) await t.shot(reduced?'immediate':'settled');
    }
  });
}
