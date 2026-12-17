// Dated Easy trace. Use the shipped clock and paint path, including the first repaint.
const moves = [[0,9],[1,5],[2,2],[3,7],[6,4],[8,8],[9,7],[10,3],[11,8],[12,4],[14,2],[17,6],
  [18,4],[20,6],[21,3],[22,9],[23,8],[25,2],[27,2],[29,7],[32,4],[33,8],[35,3],[36,5],
  [37,6],[38,1],[39,2],[41,3],[43,7],[45,3],[51,2],[52,6],[53,1],[55,4],[59,9],[60,6],
  [66,8],[67,3],[73,2],[75,6],[76,4],[77,7],[78,3],[79,1],[80,9]];

export const tests = ['lamp','day','mute','reduced','early','late','pure'].map(mode=>({
  name:'One chord and staggered edges survive repaint, never Undo or victory '+mode,
  async run(t) {
    const page=t.page, mobile=t.viewport==='mobile';
    const act=(name,payload)=>t.game('act',name,payload);
    await t.game('newGame',{dateKey:'2026-12-12',mode:'classic',tier:'easy'});
    await page.evaluate(moves=>{
      const g=window.__game, act=(...a)=>g.act(...a);
      const ctx=document.querySelector('#broadsheet-canvas').getContext('2d');
      let rects=[], base=0;
      const clear=ctx.clearRect, rect=ctx.strokeRect;
      ctx.clearRect=function(...args){ rects=[]; return clear.apply(this,args); };
      ctx.strokeRect=function(x,y,w,h){
        if (this.lineWidth===2 && Math.max(w,h)>=90 && Math.min(w,h)>=30)
          rects.push({x,y,w,h,alpha:this.globalAlpha});
        return rect.call(this,x,y,w,h);
      };
      window.proof={
        play(start,end) {
          for(const [cell,digit] of moves.slice(start,end)) {
            act('placeDigit',{cell,digit});
            act('animAt',base+=500);
          }
        },
        reset() {act('animAt',base+=2500);},
        frame(ms) {
          if(ms!==null) act('animAt',base+ms);
          const {activeAnimations,rAFActive}=g.perfStats();
          return {ms,rects,activeAnimations,rAFActive};
        }
      };
      act('animAt',0);
      act('toggleNote',{cell:0,digit:9});
      act('placeDigit',{cell:0,digit:1});
      act('undo');
      proof.play(0,17);
    },moves);
    const sample=ms=>page.evaluate(ms=>proof.frame(ms),ms);
    {
      const reduced=mode==='reduced', pure=mode==='pure', early=mode==='early', late=mode==='late';
      await act('setPrefs',{theme:mode==='day'?'daylight':'night_lamp',sfxEnabled:mode!=='mute',motionPref:reduced?'reduced':'full'});
      await act('setActiveSlotRule',{ruleKey:'pureNewsprint',value:pure});
      await act('selectCell',{cell:25,toggleDeselect:false});
      await page.evaluate(()=>proof.reset());
      const cues=()=>page.evaluate(()=>__game.audioTrace().filter(e=>e.cueId==='sfx_house_complete'&&!e.flushedFromQueue));
      const before=(await cues()).length;
      if(mobile) await page.locator('#desk-controls [data-digit="2"]').tap();
      else await page.keyboard.press('2');
      const st=await t.state(), sound=(await cues()).slice(before);
      const row=st.grid.slice(18,27).join(''), box=[6,7,8,15,16,17,24,25,26].map(i=>st.grid[i]).join('');
      const frames=[];
      for (const ms of [null,16,30,32,44,46,48,64,80,90,96,100,150,302,310,345,346,350,700]) {
        if ((early&&ms===30)||(late&&ms===150)) {
          await sample(ms);
          await act('undo');
          if(early) await act('placeDigit',{cell:27,digit:2});
        }
        frames.push(await sample(ms));
        if(mode==='lamp' && [16,46,100,310].includes(ms)) await t.shot('edges-'+ms,{wait:false});
      }
      t.log(JSON.stringify({mode,row,box,sound,frames}));
      t.equal(row,'416398725','row 3');
      t.equal(box,'438196725','box 3');
      t.equal(sound.length,pure?0:1,'one combined request '+mode);
      if(!pure) t.equal(sound[0].suppressed,mode==='mute','sound gating');
      for(const {ms,rects} of frames) {
        const off=pure||(early&&ms>=30)||(late&&ms>=150);
        const want=off?[]:[...(ms<300?['row']:[]),...(ms<(reduced?300:345)&&(reduced||ms>=45)?['box']:[])];
        t.equal(rects.map(r=>r.w===r.h?'box':'row'),want,mode+' '+ms+'ms');
        if(rects.length===2) t.expect(Math.abs(rects[1].alpha/rects[0].alpha-.72)<.001,'diminished second');
      }
      t.expect(!frames.at(-1).activeAnimations && !frames.at(-1).rAFActive,'Canvas sleeps');
      if(early||late) {
        if(early) await act('undo');
        await act('placeDigit',{cell:25,digit:2});
        t.equal((await sample(810)).rects.length,0,'cooldown');
      }
      if(mode!=='lamp') return;
    }
    await page.evaluate(()=>{proof.play(18,38);__game.act('placeDigit',{cell:73,digit:2});});
    const ninth=await sample(100);
    t.log(JSON.stringify({ninth,events:(await t.state()).lastEvents}));
    t.equal(ninth.rects.length,2,'paired edges with retirement');
    t.expect((await t.state()).lastEvents.some(e=>e.type==='digit_retire'&&e.digit===2),'ninth two');
    await page.evaluate(()=>{proof.play(39,44);__game.act('placeDigit',{cell:80,digit:9});});
    t.expect((await t.state()).solved,'final nine');
    for(const ms of [0,100,300,1500]) {
      const {rects}=await sample(ms);
      t.log(JSON.stringify({terminal:ms,rects}));
      // The victory seal at (1,1) surrounds the entire grid, well beyond a box.
      t.expect(rects.every(r=>r.x===1&&r.y===1&&r.w===r.h&&r.w>ninth.rects[1].w*2),'no terminal sweep');
    }
    await t.shot('final-nine',{wait:false});
  }
}));
