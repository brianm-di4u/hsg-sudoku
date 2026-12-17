import { solveMvr } from '../src/core/transforms.js';

function read() {
  const g=window.__game, s=g.getState(), a=s.audioState;
  const rect=document.querySelector('#board-well').getBoundingClientRect();
  const visible=[...document.querySelectorAll('.solved-stamp,#victory-flip-stamp')].filter(el=>
    el.getClientRects().length && +getComputedStyle(el).opacity).map(el=>el.id);
  return {
    phase:s.deskPhase,start:s.victoryStartMs,pose:s.victoryFlip.activeStampOwner,
    ui:s.uiMotion.victoryActive,animations:s.perfStats.activeAnimations,loop:s.perfStats.rAFActive,
    audio:a.musicState,hush:a.victoryAnticipating,pending:a.pendingCueCount,visible,
    receipt:[s.puzzleInstanceId,s.elapsedMs,s.activeClipCount,s.newlyUnlockedClippingId,s.lastCompletion],
    box:[rect.x,rect.y,rect.width,rect.height],focus:document.activeElement.id,
    attacks:g.audioTrace().filter(e=>e.seq>window.contactMarker && /stamp_victory|victory_tag|clipping_shear/.test(e.cueId)).map(e=>[e.cueId,e.scheduled,e.suppressedLive])
  };
}

export const tests=['resize','system','blur','visibilitychange','pagehide'].map(kind=>({
  name:'Interrupted press via '+kind,
  reducedMotion:false,
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile';
    const before=mobile?{width:390,height:844}:{width:1280,height:800};
    const after=mobile?{width:844,height:390}:{width:1100,height:730};
    const points=kind==='resize'?[100,240,250,300,400,520,550,1100]:kind==='system'?[100,300,1100]:[100,180,240,275,300,400,1100];
    for(const ms of points) {
      await p.emulateMedia({reducedMotion:'no-preference'});
      await p.setViewportSize(before);
      await t.game('act','clearAllData');
      const st=await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
      const solution=Array.from(solveMvr(st.givens,'classic')), last=st.grid.lastIndexOf(0);
      await p.evaluate(({solution,last,mobile,ms})=>{
        const g=window.__game;
        g.act('setPrefs',{motionPref:'reduced',sfxEnabled:false});
        const {grid}=g.getState();
        solution.forEach((digit,cell)=>{ if(!grid[cell] && cell!==last) g.act('placeDigit',{cell,digit}); });
        g.act('setPrefs',{motionPref:'system',musicEnabled:mobile,sfxEnabled:mobile||ms===400||ms===520});
        g.act('selectCell',{cell:last,toggleDeselect:false});
        window.contactMarker=g.audioTrace().at(-1).seq;
        g.act('animAt',g.getState().animClockMs);
      },{solution,last,mobile,ms});
      await p.keyboard.press(String(solution[last]));
      await p.waitForFunction(()=>window.__game.getState().victoryStartMs>=0,null,{timeout:3000});
      const start=(await t.state()).victoryStartMs;
      await t.game('act','animAt',start+ms);
      await t.game('act','advanceIdleMs',0);
      const mid=await p.evaluate(read);
      t.log(JSON.stringify({ms,mid}));
      if(ms===240||ms===1100) await t.shot(kind+ms+'-before');
      if(ms<275) t.expect(mid.hush && mid.audio!=='S4_EDITION_RESOLVED','hush through descent');
      if(kind==='resize') {
        await p.evaluate(()=>{ window.didResize=false; addEventListener('resize',()=>window.didResize=true,{once:true}); });
        await p.setViewportSize(after);
        await p.waitForFunction(()=>window.didResize,null,{timeout:2500});
      } else if(kind==='system') {
        await p.emulateMedia({reducedMotion:'reduce'});
        await p.waitForFunction(()=>window.__game.getState().reducedMotion,null,{timeout:2500});
      } else await p.evaluate(kind=>{
        if(kind==='visibilitychange') {
          Object.defineProperty(document,'hidden',{configurable:true,value:true});
          document.dispatchEvent(new Event(kind));
        } else dispatchEvent(new Event(kind));
      },kind);
      const end=await p.evaluate(read);
      t.log(JSON.stringify({ms,end}));
      t.equal([end.phase,end.start,end.pose,end.ui,end.animations,end.loop,end.audio,end.hush,end.pending,end.visible.length],
        ['SOLVED_SUMMARY',-1,'dom_ribbon',false,0,false,'S4_EDITION_RESOLVED',false,0,1],'one quiet settled owner');
      t.equal(end.receipt,mid.receipt,'same claim');
      if(kind!=='resize') t.equal(end.box,mid.box,'stationary result');
      if(kind==='visibilitychange') await p.evaluate(()=>{
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      if(kind==='blur'||kind==='pagehide') await p.evaluate(kind=>dispatchEvent(new Event(kind==='blur'?'focus':'pageshow')),kind);
      if(!['resize','system'].includes(kind)) {
        await p.waitForFunction(()=>window.__game.getState().audioState.contextState==='running',null,{timeout:3000});
        t.equal((await t.state()).audioState.ambienceActive,false,'quiet return');
      }
      await t.game('act','animAt',start+ms+2000);
      const late=await p.evaluate(read);
      t.equal([late.attacks,late.box,late.receipt],[mid.attacks,end.box,end.receipt],'no new attack or displacement');
      if(ms===240||ms===1100) await t.shot(kind+ms+'-after');
      await t.game('act','animAt',null);
      if(ms===1100) {
        await p.click('#keepsake-clipping-btn');
        t.equal((await t.state()).audioState.musicState,'S5c_SCRAPBOOK_REPRISE','article');
        await t.game('act','setPrefs',{musicEnabled:true});
        await p.click('#btn-close-pressroom');
        t.equal((await p.evaluate(read)).attacks,late.attacks,'no tag after enabling music');
        t.equal((await t.state()).audioState.musicState,'S4_EDITION_RESOLVED','return');
        await t.game('newGame',{mode:'vein',tier:'easy',dateKey:'2026-12-13'});
        const next=await t.state();
        t.expect(next.givens.filter(Boolean).length>81*.25 && !next.solved,'fresh Vein above opening threshold');
        t.equal(next.audioState.musicState,'S1_OPENING_BREEZE','new desk excludes givens');
        const answer=Array.from(solveMvr(next.givens,'vein'));
        await p.evaluate(answer=>{
          const g=window.__game,{grid}=g.getState();
          g.act('setPrefs',{sfxEnabled:true,musicEnabled:true,motionPref:'full'});
          answer.forEach((digit,cell)=>{ if(!grid[cell]) g.act('placeDigit',{cell,digit}); });
        },answer);
        await p.waitForFunction(()=>window.__game.getState().deskPhase==='SOLVED_SUMMARY');
        const tags=await p.evaluate(()=>window.__game.audioTrace().filter(e=>e.cueId==='music_victory_tag').length);
        t.equal(tags,1,'next genuine Vein solution earns one tag');
      }
    }
  },
}));
