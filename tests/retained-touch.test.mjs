import { solveMvr } from '../src/core/transforms.js';

export const tests=['#desk-controls [data-digit="9"]','.grid-cell[data-cell="80"]'].map(selector=>({
  name:'A retained touch cannot steal the result focus from '+selector,
  viewports:['mobile'], reducedMotion:true,
  async run(t) {
    const p=t.page;
    await p.setViewportSize({width:390,height:844});
    const s=await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await p.evaluate(digits=>{
      const g=window.__game,{grid}=g.getState();
      g.act('setPrefs',{motionPref:'reduced',theme:'night_lamp',inputStyle:'cell_first'});
      for(let i=0;i<80;i++) if(!grid[i]) g.act('placeDigit',{cell:i,digit:digits[i]});
      g.act('selectCell',{cell:80,toggleDeselect:false});
      window.stream=[];
      for(const type of ['focusin','focusout','pointerdown','pointerup','touchend','mousedown','click']) {
        document.addEventListener(type,e=>window.stream.push([type,e.target.id,e.defaultPrevented,performance.now()]));
      }
    },Array.from(solveMvr(s.givens,'classic')));
    const c=await p.context().newCDPSession(p);
    const r=await p.locator(selector).boundingBox();
    const focus=()=>p.evaluate(()=>document.activeElement.id);
    const clip='keepsake-clipping-btn';
    await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+5,y:r.y+5,id:13}]});
    const active=await t.state();
    t.expect((active.controlsPointerId??active.boardPointerId)!=null,'retained contact');
    await p.keyboard.press('9');
    await p.waitForFunction(()=>window.__game.getState().deskPhase==='SOLVED_SUMMARY',null,{timeout:3500});
    t.equal(await focus(),clip,'focus at settlement');
    await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    const end=await t.state();
    t.log(JSON.stringify({selector,events:await p.evaluate(()=>window.stream),focus:await focus()}));
    t.equal([await focus(),end.activeDrawer,end.selectedCell,end.activeClipCount],[clip,null,80,1],'unchanged after release');
    await t.shot(selector.startsWith('#')?'held-digit':'held-grid');
    await p.tap('#'+clip);
    t.equal((await t.state()).activeDrawer,'scrapbook','fresh press');
    await c.detach();
  },
}));
