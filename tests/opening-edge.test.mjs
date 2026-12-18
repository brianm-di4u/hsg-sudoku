export const tests = ['full','reduced'].map(motionPref=>({
  name:'Press opening edge '+motionPref, reducedMotion:false,
  async run(t) {
    const p=t.page;
    if(t.viewport==='mobile') await p.setViewportSize({width:320,height:568});
    const act=(...args)=>t.game('act',...args);
    const read=()=>p.evaluate(()=>{
      const s=window.__game.getState(), sheet=document.querySelector('.desk-folio');
      const fold=getComputedStyle(sheet,'::after'), rect=document.querySelector('#board-well').getBoundingClientRect();
      return [s.deskPhase,s.timerRunning,s.undoDepth,s.uiMotion.coverActive,s.grid[8],s.elapsedMs,
        [rect.x,rect.y,rect.width],fold.content!=='none' && new DOMMatrix(fold.transform).d>0 &&
          fold.pointerEvents==='none' && sheet.getBoundingClientRect().top+6<rect.y,s.activeRules];
    });
    for(const theme of ['daylight','night_lamp']) for(const action of ['inspect','note','digit','drawer','pause','restore']) {
      await act('clearAllData');
      await t.game('scene','cover');
      await act('setDate','2026-12-12');
      await act('setPrefs',{theme,motionPref});
      await act('animAt',0);
      if(action==='inspect' && theme==='daylight') await t.shot(motionPref+'-before',{wait:false});
      await p.click('#cover-primary-cta');
      const restored=action==='restore';
      if(restored){
        await p.keyboard.press('8');
        await t.game('scene','cover');
        await act('animAt',0);
        await act('openDesk',{instant:false});
      }
      const start=(await t.state()).animClockMs;
      await act('animAt',start+40);
      const early=await read();
      if(action==='inspect') await t.shot(theme+'-'+motionPref+'-edge',{wait:false});
      if(action==='drawer'||restored||action==='pause'){
        const pause=action==='pause';
        await p.click(pause?'#btn-pause':'#btn-menu');
        const covered=await read();
        t.equal([covered[0],covered[1],covered[3]],['PAUSED_CURTAIN',false,false],'immediate cover');
        await act('animAt',start+250);
        t.equal((await read())[0],'PAUSED_CURTAIN','no late expiry');
        await p.click(pause?'#btn-resume':'#btn-close-pressroom');
      }
      if(action!=='inspect'){
        if(action==='note') await p.keyboard.press('n');
        await p.keyboard.press(restored?'7':'8');
      }
      const first=await read();
      await act('animAt',start+500);
      const late=await read();
      t.log(JSON.stringify({action,theme,motionPref,early,first,late}));
      if(action==='inspect') await t.shot(theme+'-'+motionPref+'-settled',{wait:false});
      const armed=action!=='inspect', active='DESK_ACTIVE',ready='DESK_READY_MOVE0';
      t.equal(early.slice(0,4),[restored?active:ready,restored,+restored,motionPref==='full'],'draft authoritative');
      t.equal(early[7],motionPref==='full','visible exterior edge');
      if(armed) t.equal(first[3],false,'editing cancels fold');
      t.equal(late.slice(0,5),[armed?active:ready,armed,+armed + +restored,false,restored?7:armed&&action!=='note'?8:0],'one edit');
      t.equal([late[6],late[8]],[early[6],early[8]],'stationary and same rules');
      t.expect(armed?late[5]>=early[5]:late[5]===0,'clock');
      await act('animAt',null);
    }
  }
}));
