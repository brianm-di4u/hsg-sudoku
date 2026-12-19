import { solveMvr } from '../src/core/transforms.js';

const header={channel:'hsg-scores-v1',game:'sudoku'};
const issue={mode:'classic',tier:'easy',dateKey:'2026-12-12'};
const control='#keepsake-score', article='#keepsake-clipping-btn', proof='#keepsake-share-btn';

function monitor() {
  window.pressClock=new Date(2026,11,12,12).getTime();
  Date.now=()=>window.pressClock;
  window.contacts=[];
  for(const ev of ['pointerdown','pointerup','click','focusin','keydown','keyup']) {
    addEventListener(ev,e=>{
      window.contacts.push([e.type,e.target.id,e.pointerId,e.key,e.repeat,performance.now()]);
    },true);
  }
}

function inspect() {
  const g=window.__game,s=g.getState(),q=id=>document.querySelector(id);
  const {x,y,width,height}=q('#board-well').getBoundingClientRect();
  return {phase:s.deskPhase,issue:s.puzzleInstanceId,cell:s.selectedCell,elapsed:s.elapsedMs,history:s.undoDepth,
    clip:s.activeClipCount,box:[x,y,width,height],drawer:s.activeDrawer,focus:document.activeElement.id,
    gate:q('#keepsake-tray').inert,alpha:q('#keepsake-beat3-row').style.opacity,proof:q('#keepsake-share-slip').hidden,
    live:q('#sr-polite').textContent,sound:g.audioTrace().filter(e=>e.cueId==='sfx_ui_keycap').at(-1)?.seq};
}

export const tests=['full','skip','reduced'].map(mode=>({
  name:'Fresh result activation under host, '+mode,
  initScript:monitor,
  reducedMotion:mode==='reduced',
  async run(t) {
    const p=t.page,touch=t.viewport==='mobile',child=p.url(),parent=new URL('/local-host',child).href;
    if(touch) await p.setViewportSize({width:390,height:844});
    await p.route(parent,r=>r.fulfill({contentType:'text/html',body:`<!doctype html>
      <meta name="viewport" content="width=device-width"><style>body{margin:0}iframe{width:100vw;height:100vh;border:0}</style>
      <script>window.sent=[];addEventListener('message',e=>sent.push(e.data))</script><iframe src="${child}"></iframe>`}));
    await p.goto(parent);
    const f=p.frames()[1];
    const send=type=>p.evaluate(data=>frames[0].postMessage(data,location.origin),{...header,type});
    const out=()=>p.evaluate(()=>sent.filter(m=>m.type==='share'));
    const read=()=>f.evaluate(inspect);
    const press=id=>touch?f.tap(id,{timeout:3000}):f.click(id,{timeout:3000});
    await f.waitForFunction(()=>window.__game?.isIdle());
    await send('ready');
    await f.waitForSelector('#cover-scores:visible');
    await press('#cover-primary-cta');
    await f.waitForFunction(()=>window.__game.isIdle()&&window.__game.getState().screen==='desk');
    const start=await f.evaluate(()=>window.__game.getState());
    const solution=Array.from(solveMvr(start.givens,start.mode)),last=start.grid.lastIndexOf(0);
    // DOM only. The host accepts no seeded or harness-written results.
    await f.evaluate(({solution,last})=>{
      const g=window.__game,{grid}=g.getState();
      for(let cell=0;cell<last;cell++) if(!grid[cell]) {
        const key=document.querySelector('[data-cell="'+cell+'"]');
        key.click();
        const digit=String(solution[cell]);
        key.dispatchEvent(new KeyboardEvent('keydown',{key:digit,code:'Digit'+digit,bubbles:true,cancelable:true}));
        window.pressClock+=100;
      }
      document.querySelector('[data-cell="'+last+'"]').click();
      g.act('animAt',152.05);
      window.contacts.length=0;
      // Keep Tab inside the document. Exiting the frame is a separate blur barrier.
      const sentinel=document.createElement('button');
      sentinel.id='end-of-game';
      sentinel.style.position='fixed';
      sentinel.style.top='0';
      sentinel.style.left='0';
      document.body.append(sentinel);
      window.resultNotices=[];
      new MutationObserver(()=>window.resultNotices.push(document.querySelector('#sr-polite').textContent))
        .observe(document.querySelector('#sr-polite'),{childList:true});
    },{solution,last});
    const digit=String(solution[last]),key='#desk-controls [data-digit="'+digit+'"]';
    await f.focus(key);
    const was=await read();
    if(touch) await press(key); else await p.keyboard.press(digit);
    await f.waitForFunction(()=>window.__game.getState().solved && !document.querySelector('#keepsake-score').hidden,null,{timeout:4000});
    const epoch=await f.evaluate(()=>window.__game.getState().victoryStartMs);
    const scrub=ms=>f.evaluate(v=>window.__game.act('animAt',v),epoch+ms);
    if(mode==='full') {
      for(const ms of [1010,1100,1130,1190,1250,1300,1395,1554]) {
        await scrub(ms);
        if(ms===1100) { await send('ready');await send('ready'); }
        const before=await read();
        const trials=await f.evaluate(()=>{
          const trials=[];
          for(const b of document.querySelectorAll('#keepsake-beat3-row button,#keepsake-clipping-btn,#btn-solved-menu')) {
            const r=b.getBoundingClientRect();
            const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
            b.focus();
            trials.push([b.id,!!b.closest('[inert]'),document.activeElement===b,b.contains(hit)]);
            b.click();
          }
          return trials;
        });
        const now=await read();
        t.log(JSON.stringify({ms,trials,now}));
        t.expect(trials.length===6&&trials.every(([,inert,focused,hit])=>inert&&!focused&&!hit),'inert results '+ms);
        t.equal(now,before,'no click, cue or focus');
        if(ms===1100||ms===1300) {
          const r=await f.locator(control).boundingBox();
          if(touch) await p.touchscreen.tap(r.x+8,r.y+8);else await p.mouse.click(r.x+8,r.y+8);
          await f.focus('#grid-overlay');
          await p.keyboard.press('Tab');
          t.equal((await read()).focus,'end-of-game','no live tray or menu stop');
          await f.focus('#grid-overlay');
          t.expect(!(await f.evaluate(()=>!!document.activeElement.closest('#keepsake-tray,.solved-ribbon'))),'Tab skips result');
          await t.shot('unarmed-'+ms);
        }
      }
      await scrub(1555);
    } else if(mode==='skip') {
      await scrub(360);
      await f.evaluate(()=>{
        const time=performance.now();
        Object.defineProperty(performance,'now',{value:()=>time,configurable:true});
      });
      await p.keyboard.down('Enter');
      t.equal((await read()).phase,'SOLVED_SUMMARY','skip at fractional origin plus 360 ms');
      await scrub(609);
      await press(control);
      await f.evaluate(()=>document.querySelector('#keepsake-share-btn').click());
      t.expect((await read()).proof,'guard at 249 ms');
      await scrub(610);
      await p.keyboard.down('Enter');
      await p.keyboard.up('Enter');
      await f.evaluate(()=>{delete performance.now});
    }
    await f.waitForFunction(()=>document.querySelector('#sr-polite')?.textContent?.includes('SOLVED'),null,{timeout:3000});
    const done=await read();
    t.log(JSON.stringify({mode,done,contacts:await f.evaluate(()=>window.contacts.slice(-12))}));
    t.equal([done.phase,done.gate,done.drawer,done.proof,done.box],['SOLVED_SUMMARY',false,null,true,was.box],'stable result');
    t.equal(await f.locator(control).count(),1,'one mounted action');
    await f.evaluate(()=>{
      for(const b of document.querySelectorAll('#keepsake-beat3-row button,#keepsake-clipping-btn,#btn-solved-menu'))
        b.dispatchEvent(new PointerEvent('click',{bubbles:true,pointerId:99,pointerType:'touch',detail:1}));
    });
    t.equal(await read(),done,'retained release ignored');
    t.equal(await out(),[],'no early send');
    await t.shot('settled-'+mode);
    await press(proof);
    t.expect(!(await read()).proof,'private card accessible');
    await press('#keepsake-share-close');
    t.equal(await out(),[],'proof stayed private');
    for(const n of [1,2]){
      await press(control);
      await p.waitForFunction(n=>sent.filter(m=>m.type==='share').length>=n,n,{timeout:3000});
      await send('closed');
      await f.waitForFunction(()=>document.activeElement.id==='keepsake-score',null,{timeout:3000});
    }
    const shares=await out();
    const announcements=await f.evaluate(()=>window.resultNotices);
    t.log(JSON.stringify({shares,announcements}));
    t.equal(announcements.filter(v=>v.includes('SOLVED')),['EXTRA! SOLVED · Clean Ink'],'one result announcement');
    t.equal(shares.length,2,'one message per intent');
    t.equal(shares[0],shares[1],'one immutable receipt');
    await press(article);
    await press('#btn-close-pressroom');
    t.equal((await read()).focus,article.slice(1),'named opener restored');
  }
}));

for (const [width,height] of [[640,360],[844,390],[1280,800]]) tests.push({
  name:'Terminal Vein release under new tray '+width,
  reducedMotion:true,
  initScript:monitor,
  async run(t) {
    const p=t.page;
    await p.setViewportSize({width,height});
    for(const hand of ['left','right']){
      await t.game('act','setPrefs',{deskHandedness:hand,inputStyle:'cell_first'});
      const s=await t.game('newGame',{...issue,mode:'vein'});
      const last=s.grid.lastIndexOf(0),digits=Array.from(solveMvr(s.givens,'vein'));
      await p.evaluate(({last,digits})=>{
        const g=window.__game,{grid}=g.getState();
        digits.forEach((digit,cell)=>{if(!grid[cell]&&cell!==last)g.act('placeDigit',{cell,digit})});
        g.act('selectCell',{cell:last,toggleDeselect:false});
        window.contacts.length=0;
      },{last,digits});
      const key='#desk-controls [data-digit="'+digits[last]+'"]';
      const board=await p.locator('#board-well').boundingBox();
      if(t.viewport==='mobile') await p.tap(key); else await p.click(key);
      await p.waitForFunction(()=>window.__game.getState().deskPhase==='SOLVED_SUMMARY',null,{timeout:3000});
      const after=await p.evaluate(inspect);
      t.log(JSON.stringify({hand,width,after,events:await p.evaluate(()=>window.contacts)}));
      t.equal([after.drawer,after.proof,after.focus],[null,true,'keepsake-clipping-btn'],'no ghost');
      t.expect(!await p.isVisible('#keepsake-confirm-slip'),'no confirmation');
      t.equal(await p.locator('#board-well').boundingBox(),board,'no recoil');
      await t.shot('vein-'+width+'-'+hand);
    }
  }
});
