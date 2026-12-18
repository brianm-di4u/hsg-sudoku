// Install before the game binds rAF. The independent display clock and the
// 2s observation timer bypass the wrapper. A sleeping game cannot earn fps.
import assert from 'node:assert/strict';
import { solveMvr } from '../src/core/transforms.js';
import { derivedValidMask } from '../src/core/human-solver.js';
import { BUDGETS } from '../src/core/config.js';

export function installMeter() {
  const frame = requestAnimationFrame.bind(window);
  const now = () => performance.now();
  const attention = () => ({at:now(), focus:document.hasFocus(), visibility:document.visibilityState});
  const onset = {init:attention(), events:[], activity:[], tasks:[], ink:[]};
  for (const type of ['focus','blur','visibilitychange','DOMContentLoaded','load']) {
    addEventListener(type,()=>onset.activity.push({type,...attention()}));
  }
  frame(ts=>{ onset.firstFrame={ts,...attention()}; });
  // EventTiming duration includes presentation, rounded by Chromium. Only
  // reported slow events appear here. Keep the separate receipt for every key.
  for (const type of ['event','longtask']) if (PerformanceObserver.supportedEntryTypes.includes(type)) {
    new PerformanceObserver(list=>{
      for (const e of list.getEntries()) {
        const {name,startTime,duration,processingStart,processingEnd,interactionId}=e;
        (type==='event'?onset.events:onset.tasks).push({name,startTime,duration,processingStart,processingEnd,interactionId});
      }
    }).observe({type,durationThreshold:16});
  }
  let record, painting = false, stamp = false;
  const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage;
  proto.drawImage = function (...args) {
    if (this.canvas.id === 'broadsheet-canvas') {
      onset.ink.push({window:record?.name,at:now()});
      if (!record) return draw.apply(this,args);
      painting = true;
      // The stamp is centered at the transformed origin. Other board
      // sprites are drawn in world coordinates.
      if (record.name==='imprint' && args.length===5 && args[1]===-args[3]/2 && args[2]===-args[4]/2) stamp = true;
    }
    return draw.apply(this, args);
  };
  const counters = () => {
    const p = window.__game.perfStats();
    return {
      draws:p.lastFrameDrawCalls, active:p.activeAnimations, buffers:p.fullBoardBuffers,
      dirty:p.dirtyCellRepaints, builds:p.settledCacheRebuilds, bytes:p.totalVramBytes,
      raf:p.rAFActive, high:p.peakFrameDrawCalls,
    };
  };
  window.requestAnimationFrame = cb => frame(ts => {
    if (!record) return cb(ts);
    painting = stamp = false;
    const start = now();
    cb(ts);
    record.callbacks.push({ts, ms:now()-start, painting, stamp, ...counters()});
  });
  function input(e) {
    if (!record || !e.isTrusted) return;
    const receipt = {type:e.type, key:e.code, x:e.clientX, y:e.clientY, target:e.target.closest?.('button')?.dataset.ctrl, ts:e.timeStamp, at:now()};
    record.inputs.push(receipt);
    // The first frame is a presentation opportunity, not a GPU fence.
    frame(() => {
      receipt.toFrame = now()-receipt.ts;
      frame(() => { receipt.nextFrame = now()-receipt.ts; });
    });
  }
  for (const type of ['keydown','pointerdown','pointerup','click']) addEventListener(type, input, true);
  const start = name => record = {name, start:now(), before:counters(), callbacks:[], inputs:[], frames:[], edits:[]};
  const end = () => {
    const data = record;
    record = null;
    return {...data, after:counters(), end:now()};
  };
  window.pressMeter = {
    timeline() {
      return {...onset, end:attention(), paints:performance.getEntriesByType('paint').map(e=>e.toJSON()),
        navigation:performance.getEntriesByType('navigation')[0].toJSON()};
    },
    start(name) {
      return new Promise(resolve => {
        const data = start(name);
        data.attention=attention();
        data.received=[];
        const sample = ts => {
          if (record !== data) return;
          data.frames.push(ts);
          data.received.push(now());
          if (data.frames.length === 1) resolve();
          if (data.finishing && data.inputs.every(i=>i.toFrame!==undefined) && window.__game.isIdle()) {
            return data.finishing(end());
          }
          frame(sample);
        };
        frame(sample);
      });
    },
    mark(cell) {
      const s = window.__game.getState();
      const edit = {cell, ts:now(), value:s.grid[cell], notes:s.manualNotes[cell], pencil:s.pencilMode,
        selected:s.selectedCell, clash:s.conflicts[cell], blank:s.grid.filter(n=>!n).length,
        stage:s.consultDock?.stage || 0, solved:s.solved, phase:s.deskPhase, ...counters()};
      record.edits.push(edit);
      return edit;
    },
    finish() { return new Promise((resolve,reject) => {
      const timer = setTimeout(()=>reject(Error('Active desk did not settle')),10000);
      record.finishing = data => { clearTimeout(timer); resolve(data); };
    }); },
    idle(name) { return new Promise(resolve => {
      start(name);
      setTimeout(() => resolve(end()), 2000);
    }); },
  };
}

const p95 = a => a.toSorted((a,b)=>a-b)[Math.ceil(a.length*.95)-1] ?? null;
export function summary(data) {
  const {before, after, frames, callbacks, inputs, edits} = data;
  const samples = [before, ...callbacks, ...edits, after];
  const gaps = frames.slice(1).map((t,i)=>t-frames[i]);
  const delays = inputs.filter(i=>i.type==='keydown'||i.type==='pointerup').map(i=>i.toFrame);
  const duration = gaps.length ? frames.at(-1)-frames[0] : data.end-data.start;
  return {name:data.name, duration, intervals:gaps.length, fps:gaps.length*1000/duration, p95:p95(gaps),
    overBudget:gaps.filter(g=>g>16.67).length,
    missed:gaps.reduce((n,g)=>n+Math.max(0,Math.round(g*60/1000)-1),0),
    p95Delay:p95(delays), maxDelay:delays.length?Math.max(...delays):null, over50:delays.filter(d=>d>50).length,
    canvasCallbacks:callbacks.filter(c=>c.painting).length, callbacks:callbacks.length,
    stampFrames:callbacks.filter(c=>c.stamp).length, peakActive:Math.max(...samples.map(s=>s.active)),
    peakDraws:Math.max(...samples.map(s=>s.draws)), high:after.high,
    buffers:Math.max(...samples.map(s=>s.buffers)), bytes:Math.max(...samples.map(s=>s.bytes)),
    dirty:after.dirty-before.dirty, builds:after.builds-before.builds};
}

export function checkWindow(data, cap) {
  const s = summary(data);
  assert.ok(s.buffers===2 && s.high<=BUDGETS.maxActiveDrawCalls && s.bytes>0 && s.bytes<=cap, JSON.stringify(s));
  assert.equal(data.after.raf,false);
  if (data.name.startsWith('idle-')) {
    assert.equal(s.canvasCallbacks,0,JSON.stringify(s));
    assert.equal(s.builds,0,JSON.stringify(s));
    assert.equal(s.dirty,0,JSON.stringify(s));
  } else {
    assert.ok(s.intervals && data.edits.length && data.inputs.length && Number.isFinite(s.p95Delay),JSON.stringify(s));
  }
  return s;
}

export async function measurePress(page, {touch,theme,motion,cap,extended=false,roundTrip=false,save=()=>{},shot=()=>{}}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable',{timeDomain:'threadTicks'});
  const task = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m=>m.name==='TaskDuration').value;
  const idle = () => page.waitForFunction(()=>window.__game.isIdle(),null,{timeout:6000});
  const state = () => page.evaluate(()=>window.__game.getState());
  const act = (name,payload) => page.evaluate(([n,p])=>window.__game.act(n,p),[name,payload]);
  const rows = [];
  function keep(data) {
    save(data);
    rows.push({...checkWindow(data,cap),taskMs:data.taskMs});
  }
  async function rest(name) {
    await idle();
    const cpu = await task();
    const data = await page.evaluate(n=>window.pressMeter.idle('idle-'+n),name);
    data.taskMs = 1000*((await task())-cpu); // total, not per frame
    keep(data);
  }
  async function windowOf(name, play) {
    await idle();
    await page.evaluate(n=>window.pressMeter.start(n),name);
    const cpu = await task();
    await play();
    const data = await page.evaluate(()=>window.pressMeter.finish());
    data.taskMs = 1000*((await task())-cpu)/(data.frames.length-1);
    keep(data);
  }
  const mark = async (cell,expected) => {
    const actual = await page.evaluate(i=>window.pressMeter.mark(i),cell);
    for (const [k,v] of Object.entries(expected)) assert.equal(actual[k],v,JSON.stringify({expected,actual}));
    return actual;
  };
  const hit = async (selector,key) => {
    if (!touch && key) return page.keyboard.press(key);
    const point = await page.locator(selector).boundingBox();
    assert.ok(point,selector);
    const {x,y,width,height} = point;
    return (touch?page.touchscreen:page.mouse)[touch?'tap':'click'](x+width/2,y+height/2);
  };
  const control = (id,key) => hit('[data-ctrl='+id+']',key);
  const digit = d => hit('#desk-controls [data-digit="'+d+'"]',String(d));
  const select = async i => {
    if ((await state()).selectedCell!==i) await hit('.grid-cell[data-cell="'+i+'"]');
    await mark(i,{selected:i});
  };
  const bounds = () => page.locator('#broadsheet-canvas').boundingBox();
  const start = async mode => {
    await page.evaluate(m=>window.__game.newGame({mode:m,tier:m==='classic'?'easy':'hard',dateKey:'2026-12-12'}),mode);
    await idle();
    const s = await state();
    assert.deepEqual([s.theme,s.motionPref,s.relaxedTouched],[theme,motion,false]);
    return s;
  };
  await act('setDate','2026-12-12');
  await act('setPrefs',{theme,motionPref:motion,inputStyle:'cell_first'});
  await start('classic');
  await windowOf('notes',async()=>{
    await select(0);
    await control('pencil','n');
    let notes = 0;
    for (const d of [2,4,7,9,5]) {
      await digit(d);
      notes |= 1<<(d-1);
      await mark(0,{value:0,notes});
    }
    await control('pencil','n');
    await mark(0,{pencil:false});
  });
  if (extended) {
    await windowOf('explain',async()=>{
      await control('hint','h');
      await hit('#consult-actions button:first-child');
      await mark(0,{stage:1});
      await hit('#consult-actions button:first-child');
      await mark(0,{notes:346,stage:2});
    });
    await shot('explain');
    await windowOf('dismiss',async()=>{
      await hit(await page.locator('#consult-close-btn').isVisible()?'#consult-close-btn':'#consult-actions button:last-child');
      await mark(0,{notes:346,stage:0});
    });
  }
  await windowOf('correction',async()=>{
    await select(0);
    await control('erase','Backspace');
    await mark(0,{notes:0});
    await control('undo','z');
    await mark(0,{notes:346});
    await digit(6);
    assert.ok((await mark(0,{value:6})).clash);
    await control('erase','Backspace');
    await mark(0,{value:0});
    await digit(9);
    await mark(0,{value:9});
  });
  await rest('correction');
  if (roundTrip) {
    const {grid,mode}=await state();
    const masks=grid.map((n,i)=>n?0:derivedValidMask(grid,i,mode));
    const digits=mask=>[1,2,3,4,5,6,7,8,9].filter(d=>mask&(1<<(d-1)));
    const cell=masks.findIndex(mask=>digits(mask).length>=5);
    assert.ok(cell>=0,'Need five legal candidates for the round trip');
    const [a,b,c,d,e]=digits(masks[cell]);
    await windowOf('toggle-notes',async()=>{
      await select(cell);
      await control('pencil','n');
      let notes=0;
      for (const n of [a,b,c,d,e,c,a,d,e,b]) {
        await digit(n);
        notes ^= 1<<(n-1);
        await mark(cell,{selected:cell,pencil:true,value:0,notes});
      }
      await control('pencil','n');
      await mark(cell,{pencil:false,notes:0});
    });
    await rest('toggle-notes');
  }
  if (!extended) { await cdp.detach(); return rows; }
  const snapshot = async name => {
    await idle();
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const result = await page.evaluate(()=>{
      const s = window.__game.getState();
      const images = [...document.images].filter(i=>i.complete && i.naturalWidth)
        .map(i=>[i.src.split('/').at(-1),i.naturalWidth*i.naturalHeight*4]);
      return {theme:s.theme, dpr:s.layoutMetrics.effectiveDpr, stats:s.perfStats,
        grid:s.grid.join(''), images, loaded:s.artStatus.loadedIds, context:window.__game.canvasLoss()};
    });
    save({name:'cache-'+name,heap,...result});
    return result;
  };
  const cold = await snapshot('normal');
  const alt = theme==='daylight'?'night_lamp':'daylight';
  for (const t of [alt,theme,alt,theme]) {
    await act('setTheme',t);
    await idle();
    await snapshot('switch-'+t);
  }
  await rest('switch');
  const {width,height} = page.viewportSize();
  await page.setViewportSize({width:height,height:width});
  await page.waitForFunction(w=>window.__game.layoutMetrics().viewportWidth===w,height);
  await snapshot('rotate');
  await page.setViewportSize({width,height});
  await page.waitForFunction(w=>window.__game.layoutMetrics().viewportWidth===w,width);
  const warm = await snapshot('return');
  await page.evaluate(()=>{
    const canvas = document.getElementById('broadsheet-canvas');
    canvas.dispatchEvent(new Event('contextlost'));
    canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
    canvas.dispatchEvent(new Event('contextrestored'));
  });
  const restored = await snapshot('restore');
  assert.equal(restored.grid,cold.grid);
  assert.equal(restored.context.recoveries,warm.context.recoveries+1);
  assert.ok(restored.stats.settledCacheRebuilds>warm.stats.settledCacheRebuilds);
  const s = await start('vein');
  const solution = Array.from(solveMvr(s.givens,s.mode));
  const blanks = s.grid.flatMap((n,i)=>n?[]:[i]);
  const seed = async (cells,notes) => {
    await page.evaluate(({cells,notes,solution,motion})=>{
      const g = window.__game;
      g.act('setPrefs',{motionPref:'reduced'});
      for (const cell of cells) {
        if (notes) {
          for (let digit=1;digit<=9;digit++) {
            if (notes[cell] & (1<<(digit-1))) g.act('toggleNote',{cell,digit});
          }
        }
        else g.act('placeDigit',{cell,digit:solution[cell]});
      }
      g.act('setPrefs',{motionPref:motion});
    },{cells,notes,solution,motion});
    await idle();
  };
  const notes = s.grid.map((n,i)=>n?0:derivedValidMask(s.grid,i,s.mode));
  await seed(blanks,notes);
  const annotated = await state();
  assert.deepEqual(annotated.manualNotes,notes);
  save({name:'dense-start',notes:annotated.manualNotes,grid:annotated.grid,mode:annotated.mode});
  await shot('vein');
  const place = async (i,n) => {
    await select(i);
    await digit(solution[i]);
    await mark(i,{value:solution[i],blank:n});
  };
  await windowOf('dense',async()=>{
    for (let j=0;j<5;j++) await place(blanks[j],blanks.length-j-1);
  });
  await seed(blanks.slice(5,-18),false);
  const late = await state();
  assert.equal(late.grid.filter(n=>!n).length,18);
  assert.equal(late.relaxedTouched,false);
  save({name:'last18-start',grid:late.grid,stats:late.perfStats});
  const before = await bounds();
  await windowOf('last18-to-1',async()=>{
    for (let n=18;n>1;n--) await place(blanks.at(-n),n-1);
  });
  await windowOf('imprint',()=>place(blanks.at(-1),0));
  assert.equal((await state()).solved,true);
  const after = await bounds();
  save({name:'geometry',before,after});
  assert.deepEqual(after,before);
  assert.equal(rows.find(r=>r.name==='imprint').stampFrames>0,motion==='full');
  await rest('imprint');
  await shot('solved');
  const solved = await snapshot('solved');
  assert.equal(solved.grid,solution.join(''));
  await page.evaluate(()=>window.__game.scene('scrapbook'));
  await page.locator('[data-clip-id="1"]').click();
  await page.waitForFunction(()=>document.querySelector('#scrapbook-reader .clip-woodcut-img')?.naturalWidth===768);
  await snapshot('article');
  await act('closeDrawer');
  await rest('article');
  assert.equal((await snapshot('after')).grid,solved.grid);
  await cdp.detach();
  return rows;
}
