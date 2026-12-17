import { solveMvr } from '../src/core/transforms.js';

export const tests = ['classic','vein'].map(mode=>({
  name:'Read-only proof after the last key, '+mode,
  reducedMotion:mode==='vein',
  async run(t) {
    const p=t.page, touch=t.viewport==='mobile';
    const hit=sel=>touch ? p.tap(sel,{timeout:3000}) : p.click(sel,{timeout:3000});
    const focus=()=>p.evaluate(()=>document.activeElement.id || document.activeElement.tagName);
    if(touch) await p.setViewportSize({width:320,height:568});
    const s=await t.game('newGame',{mode,tier:'easy',dateKey:'2026-12-12'});
    const digits=Array.from(solveMvr(s.givens,mode));
    const last=s.grid.lastIndexOf(0);
    await p.evaluate(({digits,last})=>{
      const g=window.__game, {grid}=g.getState();
      digits.forEach((digit,cell)=>{if(!grid[cell] && cell!==last) g.act('placeDigit',{cell,digit});});
      g.act('selectCell',{cell:last,toggleDeselect:false});
    },{digits,last});
    const key='#desk-controls [data-digit="'+digits[last]+'"]';
    await p.focus(key);
    if(touch) await hit(key); else await p.keyboard.press(String(digits[last]));
    const cell=i=>'.grid-cell[data-cell="'+i+'"]';
    if(touch && mode==='classic') {
      await p.waitForFunction(()=>window.__game.getState().deskPhase==='VICTORY_RIBBON_SETTLE',null,{timeout:4000});
      await hit(cell(4));
    }
    await p.waitForFunction(()=>window.__game.getState().deskPhase==='SOLVED_SUMMARY',null,{timeout:5000});
    const clip='keepsake-clipping-btn';
    const state=async()=>{
      const s=await t.state();
      return [s.grid,s.selectedCell,s.undoDepth,s.elapsedMs,s.lastCompletion,s.unlockedClippings,s.activeDrawer];
    };
    const before=await state();
    t.log('settled',last,digits[last],await focus(),JSON.stringify(before));
    t.equal(await focus(),clip,'safe result focus');
    t.equal(before[0],digits,'genuine solution');
    t.equal(await p.locator('.grid-cell[aria-readonly="true"][tabindex="-1"][aria-label]').count(),81,'all names, no live tab stop');
    await t.shot(mode+'-settled');
    const sounds=async()=> (await t.game('audioTrace')).map(e=>e.cueId).filter(Boolean);
    const cues=await sounds();
    await hit(cell(s.givens.findIndex(Boolean)));
    await hit(cell(s.grid.indexOf(0)));
    await p.locator(cell(4)).evaluate(b=>b.click());
    await p.locator(cell(4)).press('Enter');
    await p.dragAndDrop(cell(4),cell(7));
    t.log('cue IDs',JSON.stringify(await sounds()));
    t.equal(await state(),before,'immutable selection, history and proof');
    t.equal(await sounds(),cues,'no gameplay cue');
    await hit('#'+clip);
    await hit('#btn-close-pressroom');
    t.equal(await focus(),clip,'article return');
    await hit('#keepsake-share-btn');
    t.expect((await p.inputValue('#keepsake-share-text')).length>10,'private card');
    await hit('#keepsake-share-close');
    t.equal(await focus(),'keepsake-share-btn','card return');
    await t.game('newGame',{mode:'classic',tier:'medium',dateKey:'2026-12-13'});
    const blank=(await t.state()).grid.indexOf(0);
    await hit(cell(blank));
    t.equal((await t.state()).selectedCell,blank,'next issue accepts input');
  }
}));
