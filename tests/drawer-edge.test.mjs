export const tests = ['full','reduced'].map(motionPref => ({
  name:'Press Clippings lip and immediate return '+motionPref, reducedMotion:false,
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile', full=motionPref==='full';
    const act=(...args)=>t.game('act',...args);
    await t.game('newGame',{free:true,mode:'classic',tier:'easy',issueId:41});
    await act('setPrefs',{motionPref});
    await act('triggerVictory');
    await act('animAt',(await t.state()).animClockMs+1600);
    const read=async()=>{
      const result=await p.evaluate(()=>{
        const panel=document.querySelector('#drawer-pressroom'), lip=getComputedStyle(panel,'::after');
        const matrix=new DOMMatrix(lip.transform), close=document.querySelector('#btn-close-pressroom');
        const rect=close.getBoundingClientRect(), style=getComputedStyle(panel);
        return {pending:window.__game.getState().uiMotion.pendingMicroCount, focus:document.activeElement.id,
          close:[rect.x,rect.y,rect.width,rect.height], opaque:style.opacity==='1' && style.transform==='none',
          lip:lip.content!=='none' && lip.pointerEvents==='none' && lip.left==='0px' && lip.top==='0px',
          x:matrix.a,y:matrix.d};
      });
      t.log(JSON.stringify(result));
      return result;
    };
    const caller='keepsake-clipping-btn', exit='btn-close-pressroom';
    for(const interrupt of [true,false]) {
      await p.press('#'+caller,'Enter');
      const start=(await t.state()).animClockMs;
      const first=await read();
      if(interrupt) await t.shot(motionPref+'-first',{wait:false});
      await act('animAt',start+80);
      const mid=await read();
      if(interrupt) await t.shot(motionPref+'-mid',{wait:false});
      for(const frame of [first,mid]){
        t.equal([frame.focus,frame.close,frame.opaque,frame.pending],[exit,first.close,true,+full],'fixed focused exit');
        t.expect(frame.close[2]>=44 && frame.close[3]>=44,'exit target');
        t.expect(frame.lip && (mobile?frame.x:frame.y)===1,'single leading edge');
      }
      const scale=f=>mobile?f.y:f.x;
      t.equal(scale(first),+full,'first frame');
      t.expect(full?scale(mid)>0 && scale(mid)<1:scale(mid)===0,'mid frame');
      if(!interrupt){
        await act('animAt',start+160);
        const end=await read();
        t.equal([end.pending,scale(end)],[0,0],'settled');
        await p.press('#sb-tab-1','Enter');
        const tab=await read();
        t.equal([tab.pending,scale(tab),await p.getAttribute('#sb-tab-1','aria-selected')],[0,0,'true'],'filter skips fold');
      }
      if(mobile) await p.tap('#'+exit);
      else await p.keyboard.press('Escape');
      for(const late of [false,true]){
        if(late) await act('animAt',start+400);
        const closed=await read();
        t.equal([closed.focus,closed.pending],[caller,0],'caller owns return');
      }
    }
    await act('animAt',null);
  }
}));
