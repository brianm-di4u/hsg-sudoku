export const tests = [{
  name: 'Erase groups retire by affected cell on a controlled audio clock',
  viewports: ['desktop'],
  async run(t) {
    await t.game('newGame',{dateKey:'2026-12-12',mode:'classic',tier:'easy'});
    await t.game('act','selectCell',{cell:0,toggleDeselect:false});
    for (const [key,value] of [['1',1],['Backspace',0],['z',1],['Backspace',0],['9',9]]) {
      await t.page.keyboard.press(key);
      t.equal((await t.state()).grid[0],value,'live history after '+key);
    }
    await t.shot('replacement');
    const rows = await t.page.evaluate(async () => {
      const {createMotionFsm} = await import('/src/render/motion-fsm.js');
      const {createRigContext} = await import('/src/core/rig-context.js');
      const {createWebAudioEngine} = await import('/src/audio/webaudio-engine.js');
      const rows = [];
      for (const action of ['undo','replace','multi','hide','other','complete','mute','bulk']) {
        const sources = [], fades = [];
        let ctx, time = .1;
        class Clock extends OfflineAudioContext {
          constructor() { super(2,44100,44100); ctx=this; }
          get state() { return 'running'; }
          get currentTime() { return time; }
          async suspend() {}
          async close() {}
          createGain() {
            const g=super.createGain(), ramp=g.gain.linearRampToValueAtTime.bind(g.gain);
            g.gain.linearRampToValueAtTime=(v,t)=>{
              if (v===.0001 && Math.abs(t-.531)<1e-6) fades.push(t);
              return ramp(v,t);
            };
            return g;
          }
          createBufferSource() {
            const n=super.createBufferSource(), start=n.start.bind(n), stop=n.stop.bind(n);
            const row={};
            n.start=(t,...args)=>{row.t=t; sources.push(row); start(t,...args);};
            n.stop=t=>{row.end=t; stop(t);};
            return n;
          }
        }
        const audio=createWebAudioEngine({AudioContext:Clock,sfxEnabled:action!=='mute'});
        audio.unlock();
        const rigContext=createRigContext({reducedMotion:false});
        const fsm=createMotionFsm({rigContext,audio});
        const cells=action==='bulk'?[0,1,2,3,4]:action==='multi'?[0,2]:[0];
        time=.5;
        fsm.commitErase(cells,{prevDigit:1});
        const rub=sources.filter(s=>s.t>=.5);
        time=.52;
        rigContext.animClockMs=20;
        if (action==='undo') fsm.commitUndoRedo({cells});
        if (action==='hide') { audio.handleTabHide(true); audio.handleTabReturn(); }
        if (['replace','multi','other','bulk'].includes(action))
          fsm.commitDigitStroke({cell:action==='other'?7:cells.at(-1),digit:9});
        const buffer=await ctx.startRendering();
        const data=buffer.getChannelData(0);
        const peak=(a,b)=>data.slice(a*44100,b*44100).reduce((m,x)=>Math.max(m,Math.abs(x)),0);
        rows.push({action,cells,rub:structuredClone(rub),fades,hand:fsm.animAt(20).handMode,
          late:peak(.6,.66),attack:peak(.51,.54),cues:audio.audioTrace().filter(e=>e.cueId==='audio_choke')});
        audio.dispose();
      }
      return rows;
    });
    t.log(JSON.stringify(rows));
    for (const {action,rub,fades,hand,late} of rows) {
      if(action==='mute') { t.equal(rub.length,0,'no muted sources'); t.equal(late,0,'muted output'); continue; }
      const bulk=action==='bulk';
      t.equal(rub.length,bulk?1:6,action+' noise starts');
      const cut=!['other','complete'].includes(action);
      t.expect(rub.every(s=>cut?s.end<=.536001:s.end>s.t),action+' group lifetime');
      if (cut && action!=='hide') t.expect(fades.length>=rub.length,action+' fade to floor');
      if (action==='undo') t.equal(hand,'HAND_HIDDEN','undo hides eraser');
      if (['complete','other','replace','multi'].includes(action)) t.expect(late>.0001,action+' late output');
      if (action==='hide') t.expect(late<.0001,'silent return');
    }
  },
}];
