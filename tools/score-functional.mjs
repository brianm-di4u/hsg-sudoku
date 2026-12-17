// Short, CPU-only Playwright check. Every HTTP response, including the public
// hostname, is fulfilled from this checkout. No score service or network.
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { chromium } from '../shared/test-harness/node_modules/playwright/index.mjs';
import { solveMvr } from '../src/core/transforms.js';

const root = fileURLToPath(new URL('../',import.meta.url));
const header = {channel:'hsg-scores-v1',game:'sudoku'};
const browser = await chromium.launch({args:['--disable-gpu']});
const ids = new Set();
const failed = [];
try {
  const cases = ['seed','direct','file','standalone','absent','seeded','first','last','scene','synthetic','relaxed','primer','restart','auto'];
  for (const board of ['daily','free']) for (const variant of ['classic','vein']) {
    for (const difficulty of ['easy','medium','hard','expert']) for (const pure of [false,true]) {
      cases.push([board,variant,difficulty,pure?'pure-newsprint':'standard'].join('/'));
    }
  }
  for (const name of cases.filter(n=>process.argv.length===2 || process.argv.slice(2).includes(n))) {
    const [board,variant,difficulty,rules] = name.split('/');
    const ranked = !!rules;
    const hosted = !['file','standalone','direct'].includes(name);
    const origin = name==='direct' ? 'https://www.hsargames.com' : 'https://sudoku.invalid';
    const errors = [], requests = [];
    const context = await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
    try {
      context.setDefaultTimeout(4000);
      await context.route('**/*',route=>{
        const url = new URL(route.request().url());
        if (url.protocol==='file:' && url.href.startsWith(pathToFileURL(root).href)) return route.continue();
        requests.push(url.pathname);
        if (url.origin===origin && url.pathname==='/mock') return route.fulfill({contentType:'text/html',body:
          '<script>window.inbox=[];addEventListener("message",e=>inbox.push(e.data))</script><iframe width="960" height="720" src="/g/sudoku/"></iframe>'});
        if (url.origin===origin && /^\/g\/sudoku\/(?:index\.html|(?:assets|vendor)\/[\w.-]+)?$/.test(url.pathname)) {
          return route.fulfill({path:path.join(root,url.pathname.slice(10)||'index.html')});
        }
        errors.push(url.href);
        return route.abort();
      });
      await context.addInitScript(pure=>{
        window.now = new Date(2026,11,12,10).valueOf();
        Date.now = ()=>window.now;
        if (pure && location.pathname==='/g/sudoku/' && !localStorage.length) {
          localStorage.setItem('hsg-sudoku:save:v1',JSON.stringify({schemaVersion:1,prefs:{pureNewsprint:true}}));
        }
      },rules==='pure-newsprint');
      const p = await context.newPage();
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
      await p.goto(name==='file'?pathToFileURL(path.join(root,'index.html')).href:origin+(hosted?'/mock':'/g/sudoku/'));
      const g = hosted ? p.frames()[1] : p.mainFrame();
      const state = () => g.evaluate(()=>window.__game.getState());
      const wait = () => g.waitForFunction(()=>!!window.__game && window.__game.isIdle());
      const click = selector => g.locator(selector).evaluate(el=>el.click());
      const sent = () => p.evaluate(()=>window.inbox||[]);
      async function handshake() {
        await wait();
        if (hosted && name!=='absent') {
          await p.evaluate(data=>frames[0].postMessage(data,location.origin),{...header,type:'ready'});
          await g.waitForFunction(()=>!document.getElementById('cover-scores').hidden);
        }
      }
      await handshake();
      assert.equal(await g.isVisible('#cover-scores-link'),name==='direct');
      if (name==='direct') assert.equal(await g.getAttribute('#cover-scores-link','href'),'/scores/?game=sudoku');
      if (!hosted || name==='absent') assert.equal(await g.isVisible('#cover-scores'),false);
      if (name==='seeded') await g.evaluate(()=>window.__game.newGame({mode:'classic',tier:'easy'}));
      else if (name==='scene') await g.evaluate(()=>window.__game.scene('solved'));
      else {
        if (name==='seed') await g.evaluate(()=>window.__game.seed(19));
        if (name==='relaxed') await click('#chip-relaxed');
        await click('#cover-link-editions');
        if (variant==='vein') await click('#ed-mode-vein');
        await click(name==='primer'?'#ed-intro-alpha-btn':'#ed-'+(ranked?board:'daily')+'-tiers button:nth-child('+
          (ranked?1+['easy','medium','hard','expert'].indexOf(difficulty):1)+')');
      }
      await wait();
      if (name==='restart') {
        for (const id of ['#btn-pause','#pause-btn-restart','#pause-restart-go']) await click(id);
        await wait();
      }
      if (name==='auto') await g.evaluate(()=>window.__game.act('setActiveSlotRule',{ruleKey:'autoCheck',value:true}));
      if (name==='synthetic') await g.evaluate(()=>window.__game.act('solveAll'));
      if (!['scene','synthetic'].includes(name)) {
        const start = await state();
        const key = Array.from(solveMvr(start.givens,start.mode));
        const cells = start.grid.flatMap((d,i)=>d?[]:[i]);
        const play = list=>g.evaluate(({list,key})=>{
          for (const i of list) {
            document.querySelector('.grid-cell[data-cell="'+i+'"]').click();
            document.querySelector('#desk-controls [data-digit="'+key[i]+'"]').click();
            if (window.__game.getState().grid[i]!==key[i]) throw Error('cell '+i+' missed');
          }
        },{list,key});
        if (name==='first') {
          await g.evaluate(({cell,digit})=>{
            window.__game.act('placeDigit',{cell,digit});
            window.__game.act('undo');
          },{cell:cells[0],digit:key[cells[0]]});
          await p.setViewportSize({width:840,height:390});
          await click('#btn-pause');
          await click('#pause-btn-editions');
          await click('#ed-free-tiers button:first-child');
          await click('#btn-pause');
          await click('#pause-btn-editions');
          await click('#editions-slots button:first-child');
          assert.equal((await state()).activeSlotIndex,0);
          await g.goto(g.url());
          await handshake();
          await click('#cover-primary-cta');
          await wait();
        }
        await play([cells.shift()]);
        await g.evaluate(()=>{window.now+=4567;});
        const last = name==='last' ? cells.pop() : null;
        await play(cells);
        if (last!==null) await g.evaluate(move=>window.__game.act('placeDigit',move),{cell:last,digit:key[last]});
      }
      await g.waitForFunction(()=>!!window.__game.getState().lastCompletion && !document.querySelector('#keepsake-tray').hidden);
      await wait();
      const end = await state();
      assert.ok(end.solved);
      assert.equal(await g.isVisible('#keepsake-score'),ranked);
      if (ranked) await click('#keepsake-score'); // a script cannot grant player consent
      await click('#keepsake-share-btn');
      const card = await g.inputValue('#keepsake-share-text');
      assert.match(card,/Central Avenue Sudoku/);
      assert.ok((await sent()).every(m=>m.type==='hello'));
      if (ranked) {
        await click('#keepsake-share-close');
        await g.press('#keepsake-score','Enter');
        await p.waitForFunction(()=>inbox.length===2);
        const [hello,data] = await sent();
        assert.deepEqual(hello,{...header,type:'hello'});
        const dimensions = {variant,difficulty,rules};
        if (board==='daily') dimensions.date='2026-12-12';
        assert.ok(data.runId && !ids.has(data.runId));
        ids.add(data.runId);
        assert.deepEqual(data,{...header,type:'share',board,dimensions,value:4567,runId:data.runId});
      }
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({name,requests,received:await sent(),seal:card.split('\n')[1],time:end.elapsedMs}));
    } catch (error) {
      failed.push(name);
      console.error(name,errors,error.stack);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
assert.deepEqual(failed,[]);
