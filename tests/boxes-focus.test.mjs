import { solveMvr } from '../src/core/transforms.js';

const issue = { mode:'classic', tier:'easy', dateKey:'2026-12-12' };

async function resize(p, width, height) {
  await p.setViewportSize({width,height});
  await p.waitForFunction(([w,h]) => {
    const m = window.__game.layoutMetrics();
    return m.viewportWidth === w && m.viewportHeight === h;
  }, [width,height]);
}

function readFocus() {
  const e = document.activeElement, r = e.getBoundingClientRect();
  return {
    key: e.dataset.cell ?? (e.closest('.box-picker') ? e.getAttribute('aria-label') || e.innerText : e.tagName),
    visible: e.matches(':focus-visible') && r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
      document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e,
  };
}

function sheet(s) {
  return {grid:s.grid.join(''),notes:s.manualNotes.join(','),selected:s.selectedCell,depth:s.undoDepth,
    locked:s.digitFirstLocked,relaxed:s.activeRules.relaxed,running:s.timerRunning};
}

export const tests = [{
  name:'Resize retains each Boxes stage and rotation returns to the roving square without entering a digit',
  viewports:['mobile'], reducedMotion:true,
  async run(t) {
    const p=t.page, picker=p.locator('.box-picker button'), lost=[];
    await t.game('act','setPrefs',{relaxedDefault:true});
    await t.game('newGame',issue);
    await t.game('act','dismissConsult');
    const {grid}=await t.state(), solution=solveMvr(grid,issue.mode);
    const cell=grid.findIndex((d,i)=>!d && i>=27 && i%3!==0), digit=solution[cell];
    const box=Math.floor(cell/27)*3+Math.floor(cell%9/3), slot=Math.floor(cell/9)%3*3+cell%3;
    const other=grid.findIndex((d,i)=>!d && i!==cell);
    for (const noted of [false,true]) {
      if (noted) await t.game('act','toggleNote',{cell:other,digit:solution[other]});
      for (const deskHandedness of ['left','right']) for (const stage of [1,2]) for (const portrait of [false,true]) {
        const trace=[], press=async key=>{trace.push(key);await p.keyboard.press(key);};
        const advance=async n=>{for (let i=0;i<n;i++) await press('Tab');};
        await t.game('act','setPrefs',{deskHandedness});
        await resize(p,863,256);
        await t.game('act','selectCell',{cell,toggleDeselect:false});
        await picker.focus();
        await press('Enter');
        await advance(box);
        if (stage===2) {await press('Enter');await advance(slot);}
        const from=await p.evaluate(readFocus), before=sheet(await t.state());
        t.expect(from.visible && await picker.count()===10,'keyboard opened '+from.key);
        t.expect(before.relaxed && !before.running && !!(await t.state()).manualNotes[other]===noted,'fixture');
        trace.push(portrait?'390x844':'800x270');
        if (portrait) await resize(p,390,844);
        else await resize(p,800,270);
        const to=await p.evaluate(readFocus), after=sheet(await t.state());
        const row={noted,deskHandedness,stage,portrait,from,to,before,after,trace};
        t.equal(after,before,'no activation on resize');
        if (!noted && deskHandedness==='left') await t.shot('stage-'+stage+'-'+trace.at(-1));
        if (!to.visible || to.key!==(portrait?String(cell):from.key)) {
          lost.push([stage,portrait,from.key,to.key]);
          t.log(JSON.stringify(row));
          continue;
        }
        if (!portrait) {
          if (stage===1) {await press('Enter');await advance(slot);}
          await press('Enter');
        }
        t.equal((await p.evaluate(readFocus)).key,String(cell),'keyboard lands on expected square');
        await press(String(digit));
        const entered=sheet(await t.state());
        t.log(JSON.stringify({...row,entered}));
        t.equal(entered,{...before,grid:grid.with(cell,digit).join(''),depth:before.depth+1},'exactly one Relaxed entry');
        await t.game('act','undo');
        t.equal(sheet(await t.state()),before,'undo restores original sheet');
      }
    }
    t.equal(lost,[],'lost focus across geometry changes');
  },
},{
  name:'A pre-resize pointer release cannot stamp the retained keyboard square or steal drawer focus',
  viewports:['mobile'], reducedMotion:true,
  async run(t) {
    const p=t.page, picker=p.locator('.box-picker button');
    await resize(p,863,256);
    const {grid}=await t.game('newGame',issue);
    await t.game('act','dismissConsult');
    const cell=grid.indexOf(0), digit=solveMvr(grid,issue.mode)[cell];
    t.equal(cell,0,'seeded first square');
    await t.game('act','lockDigit',digit);
    await picker.press('Enter');
    await p.keyboard.press('Enter');
    const key=picker.nth(1), r=await key.boundingBox(), before=sheet(await t.state());
    t.equal(before.locked,digit,'armed');
    const clientX=Math.floor(r.x+r.width/2), clientY=Math.floor(r.y+r.height/2);
    await p.mouse.move(clientX,clientY);
    await p.mouse.down();
    await resize(p,800,270);
    // Replay even if reparenting dropped the browser's native pointer capture.
    await key.dispatchEvent('pointerup',{pointerId:1,pointerType:'mouse',clientX,clientY});
    await p.mouse.up();
    t.equal(sheet(await t.state()),before,'stale release cannot activate');
    await p.keyboard.press('Enter');
    const after=sheet(await t.state());
    t.equal([after.depth,after.grid[cell]],[before.depth+1,String(digit)],'new keyboard press activates once');
    await t.game('act','openDrawer','pressroom');
    await resize(p,390,844);
    t.expect(await p.evaluate(()=>!!document.activeElement.closest('[role=dialog]')),'drawer owns focus after resize');
  },
}];
