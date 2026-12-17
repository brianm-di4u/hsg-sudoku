import {solveMvr} from '../src/core/transforms.js';
const cases = ['standard','pure','relaxed','vein'].flatMap(rule=>['hint','proofread'].map(command=>({rule,command})));
cases.push({rule:'stale',command:'hint'},{rule:'entered',command:'proofread'});
export const tests=cases.map(({rule,command})=>({
  name:'Editor choice '+rule+' '+command, reducedMotion:true,
  initScript:()=>{ Date.now=()=>new Date(2026,11,12,12).getTime(); },
  async run(t) {
    const p=t.page, phone=t.viewport==='mobile', hint=command==='hint';
    if (phone) await p.setViewportSize({width:320,height:568});
    const pureNewsprint=['pure','stale'].includes(rule), relaxedDefault=rule==='relaxed';
    const mode=rule==='vein'?'vein':'classic', entered=['entered','vein'].includes(rule);
    const action=(...args)=>t.game('act',...args);
    await action('setPrefs',{pureNewsprint,relaxedDefault,autoCheck:false});
    await t.game('newGame',{mode,tier:rule==='stale'?'hard':'easy',dateKey:rule==='stale'?'2026-12-04':'2026-12-12'});
    if (entered) {
      const {grid}=await t.state(), cell=grid.indexOf(0);
      await action('placeDigit',{cell,digit:solveMvr(grid,mode)[cell]});
    }
    if (rule==='stale') await p.evaluate(()=>{
      const g=window.__game, {grid}=g.getState();
      grid.forEach((d,cell)=>{
        const start=cell-cell%9;
        if (!d) g.act('toggleNote',{cell,digit:grid.slice(start,start+9).find(Boolean)});
      });
    });
    await t.waitIdle();
    const hit=loc=>phone?loc.tap({timeout:3000}):loc.click({timeout:3000});
    const ask=()=>phone||entered?hit(p.locator('[data-ctrl='+command+']')):p.keyboard.press(hint?'h':'c');
    const buttons=p.locator('#consult-actions button');
    const snapshot=async()=>{
      const s=await t.state();
      return [s.grid,s.selectedCell,s.manualNotes,s.elapsedMs,s.firstMoveArmed,s.timerRunning,s.cleanInkEligible,s.pureNewsprintEligible,s.nudgesUsed,s.proofreadCount,s.undoDepth,s.redoDepth];
    };
    const before=await snapshot();
    await ask();
    const q=await t.state(), text=await p.locator('#consult-body').innerText();
    const focus=await p.evaluate(()=>[document.activeElement.textContent.slice(0,30),document.activeElement.getAttribute('aria-describedby')]);
    t.log(JSON.stringify({rule,command,text,focus,before:before.slice(3),choice:await buttons.allTextContents()}));
    t.expect(q.pendingConfirmation && text.includes('Clean Ink') && !/Row [0-9]|Column [0-9]/i.test(text),'cost before disclosure');
    t.equal([text.includes('Pure Newsprint'),text.includes('timed best'),text.includes('ranking')],[pureNewsprint,!relaxedDefault,!relaxedDefault],'specific cost');
    t.expect(focus[0].includes('Keep') && focus[1]?.includes('consult-body'),'safe named exit');
    t.equal(await snapshot(),before,'preflight unchanged');
    await t.shot(rule+'-'+command+'-cost');
    if (!q.pendingConfirmation) return;
    await hit(buttons.last());
    t.equal(await snapshot(),before,'decline unchanged');
    await ask();
    await hit(buttons.first());
    const paid=await t.state();
    t.log(JSON.stringify({paid:(await snapshot()).slice(3),dock:paid.consultDock.kind}));
    t.equal([paid.cleanInkEligible,paid.pureNewsprintEligible,paid.timerRunning,paid.proofreadCount,paid.nudgesUsed],[false,false,!relaxedDefault,hint?0:1,hint?1:0],'charged once');
    if (!hint) t.expect((await p.locator('#consult-body').innerText()).includes('Assisted'),'correct comparison recorded');
    await t.shot(rule+'-'+command+'-paid');
    if (rule==='standard' && hint) {
      t.equal(paid.selectedCell,before[1],'no target jump');
      await hit(buttons.first());
      await p.keyboard.press('h');
      t.equal((await t.state()).grid,before[0],'explain and shortcut never apply');
      await hit(buttons.last());
      t.expect(await p.locator('[data-ctrl=hint]').isVisible(),'tray back');
    } else {
      await action('dismissConsult');
    }
    await ask();
    t.expect(!(await t.state()).pendingConfirmation,'no recurring wall');
    if (entered) {
      await action('undo');
      t.expect(!(await t.state()).cleanInkEligible,'undo cannot reclaim seals');
    }
  }
}));
