import { solveMvr } from '../src/core/transforms.js';

// Let the real scheduler queue a bar, then render it on a controlled audio clock.
function instrument() {
  window.at = .1;
  window.tones = [];
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function(dest,...args) {
    this.route ??= dest;
    return connect.call(this,dest,...args);
  };
  window.AudioContext = class extends OfflineAudioContext {
    constructor() { super(2,44100*10,44100); window.mix = this; }
    get state() { return 'running'; }
    get currentTime() { return window.at; }
    async suspend() {}
    async close() {}
    createGain() {
      const g=super.createGain();
      for (const method of ['setValueAtTime','linearRampToValueAtTime']) {
        const fn=g.gain[method].bind(g.gain);
        g.gain[method]=(v,t)=>{g.last=[v,t];return fn(v,t);};
      }
      return g;
    }
    createOscillator() {
      const osc=super.createOscillator(), start=osc.start.bind(osc), stop=osc.stop.bind(osc);
      osc.start=t=>{window.tones.push({osc,t,hz:osc.frequency.value});start(t);};
      osc.stop=t=>{osc.end=t;stop(t);};
      return osc;
    }
  };
}

async function output() {
  const previous = window.tones.slice(0,window.boundary);
  const old = previous.filter(n=>n.hz>=1);
  const breeze = previous.filter(n=>n.hz<1).map(n=>[n.hz,n.osc.end-window.at]);
  const newer = window.tones.slice(window.boundary);
  const cut = old.filter(({osc})=>{
    for(let n=osc;n;n=n.route) if(n.last?.[0]===0 && n.last[1]<=window.at+.031) return true;
    return false;
  });
  const sound = await window.mix.startRendering();
  let peak=0, tail=0, clips=0;
  for (const ch of [0,1]) {
    const data=sound.getChannelData(ch);
    for(let i=0;i<data.length;i++) {
      const a=Math.abs(data[i]);
      if(i>(window.at+.4)*44100) tail=Math.max(tail,a);
      peak=Math.max(peak,a);
      if(a>=1) clips++;
    }
  }
  return {peak,tail,clips,breeze,cut:cut.length,old:old.length,
    starts:old.map(n=>[n.t,n.osc.end,n.hz]),future:old.filter(n=>n.t>window.at).length,
    body:newer.filter(n=>n.hz===68).length,
    tags:window.__game.audioTrace().filter(e=>e.cueId==='music_victory_tag').length};
}

export const tests = [];
for (const path of ['cover','early','middle','late']) for (const full of [false,true]) tests.push({
  name:'Queued bar '+path+(full?' full':' nominal'),initScript:instrument,
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile', mode=full?'vein':'classic';
    const st=await t.game('newGame',{mode,tier:'easy',dateKey:'2026-12-12'});
    const last=st.grid.lastIndexOf(0), solution=Array.from(solveMvr(st.givens,mode));
    const act=(...args)=>t.game('act',...args);
    const theme=mobile?'night_lamp':'daylight';
    await act('setPrefs',{theme,motionPref:'reduced',sfxEnabled:false});
    await p.evaluate(({last,solution})=>{
      const g=window.__game, {grid}=g.getState();
      solution.forEach((digit,cell)=>{ if(!grid[cell] && cell!==last) g.act('placeDigit',{cell,digit}); });
    },{last,solution});
    await act('selectCell',{cell:last,toggleDeselect:false});
    await p.keyboard.press('Shift');
    await act('setPrefs',{musicEnabled:true,musicVolume:full?1:.4,sfxVolume:full?1:.75,motionPref:'full',inputStyle:'cell_first'});
    await p.waitForFunction(()=>window.tones.some(n=>n.t>1));
    t.equal((await t.state()).audioState.musicState,'S3_DOMINO_FLOW','queued tension');
    const cover=path==='cover';
    await p.evaluate(path=>{window.boundary=window.tones.length;window.at={cover:.6,early:.25,middle:1.7,late:3.2}[path];},path);
    if (cover) {
      await act('pause');
      await act('setPrefs',{theme:mobile?'daylight':'night_lamp'});
      await act('resume');
      await p.waitForFunction(()=>window.tones.length>window.boundary);
      await p.evaluate(()=>{window.at+=.4;window.boundary=window.tones.length;});
      await act('pause');
      await t.game('scene','cover');
      t.expect(!(await t.state()).audioState.ambienceActive,'no cover bed');
    } else {
      await act('setPrefs',{sfxEnabled:true});
      if (mobile) await p.tap('#desk-controls [data-digit="'+solution[last]+'"]');
      else await p.keyboard.press(String(solution[last]));
      await p.waitForFunction(()=>window.__game.getState().victoryStartMs>=0);
      await p.evaluate(()=>{window.at+=.275;});
      await p.waitForFunction(()=>window.__game.getState().deskPhase==='SOLVED_SUMMARY');
      await p.click('#keepsake-clipping-btn');
    }
    const result=await p.evaluate(output);
    t.log(JSON.stringify({theme,mode,path,full,...result}));
    t.expect(result.breeze.every(([hz,end])=>[.11,.14].includes(+hz.toFixed(2)) && end<=.131),'breeze LFO stopped');
    t.equal(result.cut,result.old,'every old oscillator routed through a retired gain');
    t.equal([result.body,result.tags],cover?[0,0]:[1,1],'contact and cadence once');
    t.expect(result.peak>0 && result.peak<.95 && !result.clips,'real output within ceiling');
    if(cover) t.expect(result.tail<.00001,'silence beyond room decay for full bar');
    if(path==='early') t.expect(result.future>0,'outgoing notes actually scheduled');
  }
});
