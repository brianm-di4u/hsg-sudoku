import { solveMvr } from '../src/core/transforms.js';

const header = {channel:'hsg-scores-v1', game:'sudoku'};

export const tests = [{
  name: 'Same-origin High Scores on the cover and paused desk, separate eligible result and private Proof Card',
  reducedMotion:true,
  initScript: () => {
    window.pressClock = new Date(2026,11,12,23,59,55).getTime();
    Date.now = () => window.pressClock;
  },
  async run(t) {
    const page = t.page, touch = t.viewport === 'mobile';
    if (touch) await page.setViewportSize({width:320,height:568});
    const child = page.url(), parent = new URL('/mock',child).href;
    await page.route(parent,route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
      <meta name="viewport" content="width=device-width">
      <style>body{margin:0}iframe{width:100vw;height:100vh;display:block;border:0}</style>
      <script>window.inbox=[]; addEventListener('message',e=>inbox.push({origin:e.origin,...e.data}));</script>
      <iframe src="${child}"></iframe><iframe hidden style="display:none"></iframe>`}));
    await page.goto(parent);
    const game = page.frames()[1];
    const state = () => game.evaluate(()=>window.__game.getState());
    const messages = () => page.evaluate(()=>window.inbox);
    const reply = type => page.evaluate(data=>frames[0].postMessage(data,location.origin),{...header,type});
    const press = id => touch ? game.tap(id) : game.press(id,'Enter');
    const count = n => page.waitForFunction(n=>inbox.length>=n,n,{timeout:4000});
    const ready = () => game.waitForFunction(()=>!!window.__game && window.__game.isIdle());
    await ready();
    await game.evaluate(android=>document.documentElement.classList.toggle('android',android),touch);
    const before = await messages();
    t.equal(before,[{origin:new URL(child).origin,...header,type:'hello'}],'one hello');
    if (before.length !== 1) return;
    await game.evaluate(data=>{
      for (const patch of [{origin:'https://invalid.example'},{source:parent.frames[1]},
        {data:{...data,game:'other'}},{data:{...data,channel:'other'}}]) {
        dispatchEvent(new MessageEvent('message',{source:parent,origin:location.origin,data,...patch}));
      }
    },{...header,type:'ready'});
    t.expect(!await game.isVisible('#cover-scores'),'invalid events ignored');
    await reply('ready'); await reply('ready');
    await game.waitForSelector('#cover-scores:visible');
    const target = async id => {
      await game.locator(id).scrollIntoViewIfNeeded();
      const rect = await game.locator(id).boundingBox();
      t.log(JSON.stringify({id,rect}));
      t.expect(rect.width>=44 && rect.height>=44 && rect.x>=0 && rect.x+rect.width<=page.viewportSize().width,id+' full target');
    };
    const restore = async id => {
      await game.evaluate(({id,data})=>{
        document.querySelector(id).blur();
        dispatchEvent(new MessageEvent('message',{source:parent,origin:'https://invalid.example',data}));
        dispatchEvent(new MessageEvent('message',{source:window,origin:location.origin,data}));
      },{id,data:{...header,type:'closed'}});
      t.expect(!await game.locator(id).evaluate(e=>document.activeElement===e),'no untrusted focus');
      await reply('closed');
      await game.waitForFunction(id=>document.activeElement===document.querySelector(id),id,{timeout:3000});
    };
    await target('#cover-scores');
    await t.shot('host-cover');
    await press('#cover-scores'); await count(2); await restore('#cover-scores');
    await press('#cover-primary-cta');
    await game.waitForSelector('.grid-cell:visible');
    await ready();
    const start = await state(), key = solveMvr(start.givens,start.mode);
    const cells = start.grid.flatMap((v,i)=>v ? [] : [i]);
    const first = cells.shift();
    const move = async i => {
      const cell = '.grid-cell[data-cell="'+i+'"]';
      if (touch) {
        if ((await state()).selectedCell !== i) await game.tap(cell);
        await game.tap('#desk-controls [data-digit="'+key[i]+'"]');
      } else {
        await game.press(cell,'Enter');
        await game.press(cell,String(key[i]));
      }
      t.equal((await state()).grid[i],key[i],'player placement '+i);
    };
    await move(first);
    await game.evaluate(()=>{window.pressClock+=1000;});
    await press('#btn-pause');
    await game.waitForSelector('#pause-scores:visible');
    const paused = await state();
    await target('#pause-scores'); await t.shot('host-pause');
    await press('#pause-scores'); await count(3);
    await game.evaluate(()=>{window.pressClock+=60000;});
    await restore('#pause-scores');
    const back = await state();
    t.expect(back.paused && !back.timerRunning && back.elapsedMs===paused.elapsedMs,'clock remained paused across midnight');
    await press('#btn-resume');
    await ready();
    await game.evaluate(()=>{window.pressClock+=3000;});
    for (const i of cells) await move(i);
    await game.waitForSelector('#keepsake-score:visible',{timeout:5000});
    await ready();
    const control = '#keepsake-score', board = await game.locator('#board-well').boundingBox();
    await target(control);
    await t.shot('host-solved');
    await press('#keepsake-share-btn');
    t.expect((await game.inputValue('#keepsake-share-text')).includes('Clean Ink'),'private card');
    await press('#keepsake-share-close');
    t.equal((await messages()).map(m=>m.type),['hello','open','open'],'no automatic share');
    for (const n of [4,5]) {
      await press(control); await count(n); await restore(control);
      t.equal(await game.locator('#board-well').boundingBox(),board,'stationary solved board');
    }
    const log = await messages(), end = await state();
    t.log(JSON.stringify({log,paused:paused.elapsedMs,returned:back.elapsedMs,receipt:end.lastCompletion}));
    t.equal(log.length,5,'one message per explicit action');
    t.equal(log[3],log[4],'stable run');
    t.expect(!!log[3].runId,'opaque id');
    t.equal(log[3],{origin:new URL(child).origin,...header,type:'share',board:'daily',
      dimensions:{variant:'classic',difficulty:'easy',rules:'standard',date:'2026-12-12'},value:4000,runId:log[3].runId},'exact receipt');
    t.equal(end.elapsedMs,4000,'no paused time');
    t.expect(end.solved && !end.timerRunning,'solved game retained');
    await t.shot('host-return');
  },
}];
