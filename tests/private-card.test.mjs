import { solveMvr } from '../src/core/transforms.js';

export const tests = ['standalone','qualified','relaxed'].map(mode=>({
  name:'Private proof and consent at 320, '+mode,
  reducedMotion:true, viewports:['mobile'],
  initScript:()=>{
    window.pressClock=new Date(2026,11,12,12).getTime();
    Date.now=()=>window.pressClock;
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}});
    window.messages=[];
    addEventListener('message',e=>messages.push(e.data));
  },
  async run(t) {
    const p=t.page, child=p.url(), parent=new URL('/mock',child).href;
    await p.setViewportSize({width:320,height:568});
    let f=p.mainFrame();
    if (mode!=='standalone') {
      await p.route(parent,r=>r.fulfill({contentType:'text/html',body:`<!doctype html>
        <meta name="viewport" content="width=device-width"><style>body{margin:0}iframe{width:100vw;height:100vh;border:0}</style>
        <iframe src="${child}"></iframe>`}));
      await p.goto(parent);
      f=p.frames()[1];
      await f.waitForFunction(()=>window.__game?.isIdle());
      await p.evaluate(()=>frames[0].postMessage({channel:'hsg-scores-v1',game:'sudoku',type:'ready'},location.origin));
      await f.waitForSelector('#cover-scores:visible');
    }
    const tap=id=>f.tap('#'+id,{timeout:3000});
    if (mode==='relaxed') await tap('chip-relaxed');
    await tap('cover-primary-cta');
    await f.waitForSelector('.grid-cell:visible');
    await f.waitForFunction(()=>window.__game.isIdle());
    const start=await f.evaluate(()=>window.__game.getState());
    t.equal(start.activeRules.relaxed,mode==='relaxed','rules');
    await f.evaluate(solution=>{
      const {grid}=window.__game.getState();
      solution.forEach((digit,cell)=>{
        if (grid[cell]) return;
        const key=document.querySelector('[data-cell="'+cell+'"]');
        key.click();
        key.dispatchEvent(new KeyboardEvent('keydown',{key:String(digit),code:'Digit'+digit,bubbles:true,cancelable:true}));
        window.pressClock+=100;
      });
    },Array.from(solveMvr(start.givens,start.mode)));
    await f.waitForSelector('#keepsake-share-btn:visible',{timeout:4000});
    await f.waitForFunction(()=>window.__game.isIdle());
    const card=f.locator('#keepsake-share-btn'), board=()=>f.locator('#board-well').boundingBox();
    const before=await board();
    const target=async id=>{
      const el=f.locator('#'+id);
      await el.scrollIntoViewIfNeeded();
      const rect=await el.boundingBox();
      t.log(id,JSON.stringify(rect));
      t.expect(rect.width>=44 && rect.height>=44 && rect.x>=0 && rect.x+rect.width<=320 && rect.y>=0 && rect.y+rect.height<=568,id);
    };
    await target('keepsake-share-btn');
    await t.shot(mode+'-result');
    t.equal([await card.textContent(),await card.getAttribute('aria-label')],['Proof Card','Copy Proof Card'],'local purpose');
    t.equal(await f.isVisible('#keepsake-score'),mode==='qualified','public eligibility');
    await tap('keepsake-share-btn');
    await target('keepsake-share-copy');
    await t.shot(mode+'-copy');
    await tap('keepsake-share-copy');
    const text=await f.inputValue('#keepsake-share-text');
    t.expect(text.length>0 && await f.evaluate(()=>window.copied)===text,'local copy');
    await target('keepsake-share-close');
    await tap('keepsake-share-close');
    const focus=await f.evaluate(()=>document.activeElement.id);
    t.equal(focus,'keepsake-share-btn','return');
    t.equal(await board(),before,'board retained');
    const sent=()=>p.evaluate(()=>messages.filter(m=>m.type==='share'));
    t.equal(await sent(),[],'no implicit sharing');
    if (mode==='qualified') {
      await target('keepsake-score');
      await tap('keepsake-score');
      await p.waitForFunction(()=>messages.some(m=>m.type==='share'));
      t.equal((await sent()).length,1,'explicit');
    }
    t.log(JSON.stringify({focus,before,after:await board(),messages:await p.evaluate(()=>messages)}));
  }
}));
