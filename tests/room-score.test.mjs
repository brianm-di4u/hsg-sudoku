// Compare actual oscillator starts, independently of the reported key or track.
async function measure() {
  const {createWebAudioEngine} = await import('/src/audio/webaudio-engine.js');
  const seed = 354, rows = [];
  const game = window.__game;
  const defaults = game.getState().audioState;
  for (const theme of ['daylight','night_lamp']) for (const victory of [true,false]) {
    const id = victory ? 'mix:victory_cascade' : 'mix:rapid_notes_music';
    for (const full of [false,true]) {
      const live = [], offline = [];
      function monitor(dest, context) {
        const make = context.createOscillator.bind(context);
        context.createOscillator = () => {
          const osc = make(), start = osc.start.bind(osc);
          osc.start = time => {
            const hz = osc.frequency.value;
            if (hz >= 1) dest.push([+time.toFixed(6), +hz.toFixed(3), osc.type, osc.detune.value]);
            start(time);
          };
          return osc;
        };
      }
      let now = victory ? .275 : .02, tick;
      class Clock extends OfflineAudioContext {
        constructor() { super(2, 44100*5, 44100); monitor(live,this); }
        get currentTime() { return now; }
        get state() { return 'running'; }
      }
      const engine = createWebAudioEngine({
        AudioContext:Clock, seed, theme, mode:victory?'vein':'classic',
        musicEnabled:true, musicVolume:full?1:.4, sfxVolume:full?1:.75,
        setTimeout(fn) { tick = fn; return 1; },
      });
      engine.unlock();
      engine.setMusicState(victory?'S4_EDITION_RESOLVED':'S5b_AUDIO_AUDITION');
      if (!victory) {
        tick();
        // The tag lasts through the render cutoff. Rapid notes reach a second bar.
        now = .05+240/(theme==='daylight'?68:64)-.05;
        tick();
      }
      const options = {theme,seed,OfflineAudioContext:class extends OfflineAudioContext {
        constructor(...args) { super(...args); monitor(offline,this); }
      }};
      if (full) Object.assign(options,{sfx:1,music:1});
      const {peak,rms,clippedSamples,levels,built} = await game.audioRender(id,4,false,options);
      // Music is scheduled before effects. The live scheduler goes beyond the render window.
      const scheduled = live.filter(([time])=>time<3.92);
      const rendered = offline.slice(0,scheduled.length);
      const piano = notes => notes.filter(n=>n[3]===-3.5).map(([time,hz])=>[time,hz]);
      rows.push({theme,id,full,seed,peak,rms,clippedSamples,levels,music:built.music,
        scheduled,rendered,livePiano:piano(scheduled),offlinePiano:piano(rendered)});
    }
  }
  return {rows,defaults:[defaults.sfxEnabled,defaults.sfxVolume,defaults.musicEnabled,defaults.musicVolume]};
}

export const tests = [{
  name:'Live and rendered room scores agree through the first bar change',
  viewports:['desktop'],
  async run(t) {
    const {rows,defaults} = await t.page.evaluate(measure);
    t.log(JSON.stringify({defaults,rows:rows.map(({scheduled,rendered,...row})=>({
      ...row,liveFirst:scheduled[0],offlineFirst:rendered[0],voices:scheduled.length,
      equal:JSON.stringify(scheduled)===JSON.stringify(rendered),
    }))}));
    t.equal(defaults,[true,.75,false,.4],'launch settings');
    for (const row of rows) {
      const {theme,id,full,peak,rms,clippedSamples,levels,music,scheduled,rendered,livePiano} = row;
      const label = theme+' '+id+' '+(full?'full':'nominal');
      t.expect(peak>.01 && peak<.95 && rms>0 && clippedSamples===0,label+' headroom');
      t.equal([levels.sfx,levels.music],full?[1,1]:[.75,.4],label+' render controls');
      t.expect(scheduled.length>18 && livePiano.length>=3,label+' instruments');
      if (id==='mix:victory_cascade') {
        t.equal(livePiano.slice(0,5).map(n=>n[0]),[.305,.365,.425,.505,.585],label+' contact + 30 ms');
        t.equal(livePiano[0][1],theme==='daylight'?293.665:391.995,label+' tonic');
      } else {
        const second = .05+240/(theme==='daylight'?68:64);
        t.expect(scheduled.some(([time])=>Math.abs(time-second)<.000001),label+' tempo');
      }
      t.equal(rendered,scheduled,label+' pitch, detune, waveform and audio clock');
      t.equal(music.theme,theme,label+' telemetry');
    }
  },
},{
  name:'Seven standalone previews retain complete audible renders and their own arrangements',
  viewports:['desktop'],
  async run(t) {
    const previews = await t.page.evaluate(async()=>{
      const game=window.__game, {music,ambience}=game.audioList(), results=[];
      for (const name of [...music,...ambience]) {
        const duration=music.includes(name)?64:30;
        const {seconds,peak,clippedSamples,longestSilence,built,secs} = await game.audioRender(name,duration,false,{seed:354});
        results.push({name,seconds,peak,clippedSamples,longestSilence,theme:built.theme,last:secs.at(-1)});
      }
      return results;
    });
    t.log(JSON.stringify(previews));
    t.equal(previews.map(p=>p.name),['veranda_day','study_night','crux_focus','victory_suite','veranda_breeze','lamp_hum','sfx_foley_reel'],'complete list');
    t.equal(previews.slice(0,4).map(p=>p.theme),['daylight','night_lamp','daylight','daylight'],'named preview rooms');
    previews.forEach((p,i)=>{
      t.equal(p.seconds,i<4?64:30,p.name+' duration');
      t.expect(p.peak>.002 && p.peak<.95 && p.clippedSamples===0 && p.longestSilence<=4,p.name+' level and continuity');
    });
  },
}];
