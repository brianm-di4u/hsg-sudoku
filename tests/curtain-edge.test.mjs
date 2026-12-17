import { solveMvr } from '../src/core/transforms.js';

export const tests = ['full','reduced'].map(motionPref => ({
  name: 'First paused paint and early Resume ' + motionPref,
  reducedMotion:false,
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile', full=motionPref==='full';
    if (mobile) await p.setViewportSize({width:320,height:568});
    const press=selector=>mobile?p.tap(selector):p.click(selector);
    const act=(...args)=>t.game('act',...args);
    await act('clearAllData');
    await t.game('scene','cover');
    await act('setDate','2026-12-12');
    await act('setPrefs',{motionPref,theme:mobile?'night_lamp':'daylight'});
    let id;
    for(const draft of [false,true]){
      await act('animAt',0);
      await press('#cover-primary-cta');
      const start=await t.state();
      id ??= start.puzzleInstanceId;
      const cell=draft?start.grid.indexOf(0):start.selectedCell;
      const digit=solveMvr(start.givens,start.mode)[cell];
      await act('animAt',start.animClockMs+40);
      if(cell!==start.selectedCell) await press('.grid-cell[data-cell="'+cell+'"]');
      await p.keyboard.press(String(digit));
      const edit=await t.state();
      t.log(JSON.stringify([id,start.tier,cell,digit,edit.animClockMs,edit.undoDepth,edit.firstMoveArmed]));
      t.equal([start.tier,start.firstMoveArmed,start.uiMotion.coverActive,edit.grid[cell],edit.undoDepth,edit.timerRunning],
        ['easy',draft,full,digit,1+Number(draft),true],'one early edit');
      t.equal(edit.animClockMs-start.animClockMs,40,'during opening');
      await press('#btn-pause');
      const tag=motionPref+(draft?'-draft':'-fresh');
      for(const ms of draft?[0,16.67]:[0,16.67,70,139,140]){
        if(ms) await act('animAt',edit.animClockMs+ms);
        const paint=await p.evaluate(()=>{
          const curtain=document.querySelector('#pause-curtain'), style=getComputedStyle(curtain);
          const resume=document.querySelector('#btn-resume'), button=resume.getBoundingClientRect();
          const inside=(x,y)=>curtain.contains(document.elementFromPoint(x,y));
          const cells=[...document.querySelectorAll('.grid-cell')].filter(c=>{
            const r=c.getBoundingClientRect();
            return inside(r.left+r.width/2,r.top+r.height/2);
          });
          const edge=getComputedStyle(document.querySelector('.desk-folio'),'::after');
          const s=window.__game.getState();
          return [s.deskPhase,s.timerRunning,s.selectedCell,s.puzzleInstanceId,document.activeElement.id,
            cells.length,style.clipPath,style.opacity,style.backgroundColor.startsWith('rgb('),
            resume.contains(document.elementFromPoint(button.left+button.width/2,button.top+button.height/2)),
            new DOMMatrix(edge.transform).d>0,s.uiMotion.pauseActive];
        });
        t.log(JSON.stringify({tag,ms,paint}));
        if(ms===0) await t.shot(tag,{wait:false});
        const moving=full&&ms<140;
        t.equal(paint,['PAUSED_CURTAIN',false,edit.selectedCell,id,'btn-resume',81,'none','1',true,true,moving,moving],'opaque and focused '+ms);
      }
      await press('#btn-resume');
      for(const ms of [0,500]){
        if(ms) await act('animAt',edit.animClockMs+ms);
        const s=await t.state();
        t.equal([s.deskPhase,s.puzzleInstanceId,s.selectedCell,s.grid,s.undoDepth,s.timerRunning,s.uiMotion.pauseActive],
          ['DESK_ACTIVE',id,edit.selectedCell,edit.grid,edit.undoDepth,true,false],'resume without replay');
      }
      if(!draft) { await press('#btn-pause'); await press('#pause-btn-cover'); }
    }
    await act('animAt',null);
  }
}));
