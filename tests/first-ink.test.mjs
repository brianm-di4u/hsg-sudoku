import { solveMvr } from '../src/core/transforms.js';

export const tests = [[320,568],[390,844],[430,932],[1440,960]].map(([width,height])=>({
  name:'First square and digit at '+width,
  viewports:[width<500?'mobile':'desktop'], reducedMotion:true,
  async run(t) {
    const p=t.page, touch=width<500;
    await p.setViewportSize({width,height});
    if (touch) await p.tap('#cover-primary-cta');
    else await p.press('#cover-primary-cta','Enter');
    await p.waitForSelector('.grid-cell:visible');
    await t.waitIdle();
    const s=await t.state(), i=s.grid.indexOf(0), digit=solveMvr(s.givens,s.mode)[i];
    const cue=p.locator(touch?'#whisper-strip':'#desk-guide');
    const text=await cue.innerText();
    const rects=await p.evaluate(()=>[...document.querySelectorAll('#desk-controls button,#active-header-bar button')].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect().toJSON()));
    t.log(JSON.stringify({width,text,rects,selected:s.selectedCell}));
    await t.shot('start-'+width);
    t.expect(rects.length>=18 && rects.every(r=>r.width>=44 && r.height>=44 && r.left>=0 && r.right<=width && r.bottom<=height),'targets');
    t.expect(await cue.isVisible() && (touch?/Tap an empty square, then tap a digit/:/square.*press 1–9/i).test(text),'visible entry guide');
    const cell=p.locator('.grid-cell').nth(i);
    if (touch) await cell.tap();
    else await cell.press('Enter');
    const selected=await t.state();
    t.equal([selected.selectedCell,selected.elapsedMs,selected.timerRunning],[i,0,false],'selection before clock');
    if (touch) await p.tap('[data-ctrl="digit"][data-digit="'+digit+'"]');
    else await cell.press(String(digit));
    const end=await t.state();
    t.equal([end.grid[i],end.timerRunning],[digit,true],'ink starts timer');
    if(touch) t.expect(!await cue.isVisible(),'first cue yields');
    await t.shot('ink-'+width);
  }
}));
