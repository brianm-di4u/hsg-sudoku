import { solveMvr } from '../src/core/transforms.js';

export const tests=['conflict','disabled','pure'].map(mode=>({
  name:'Filled squares include duplicates, '+mode, reducedMotion:true,
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile', use=mobile?'tap':'click';
    if(mobile) await p.setViewportSize({width:320,height:568});
    await t.game('act','setPrefs',{pureNewsprint:mode==='pure',conflictFirst:mode!=='disabled',autoCheck:false});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    const s=await t.state(), total=s.grid.filter(Boolean).length;
    t.equal([s.prefs.conflictFirst,s.activeRules.pureNewsprint,s.activeRules.autoCheck],[mode!=='disabled',mode==='pure',false],'settings');
    const ledger=p.locator('#hdr-ledger');
    async function check(label,count) {
      const tree=await ledger.ariaSnapshot();
      const text=await ledger.innerText();
      t.log(JSON.stringify({label,tree,text}));
      await t.shot(mode+'-'+label);
      t.expect(await ledger.isVisible() && text.includes('Filled') && text.includes(count+'/81'),'visible occupancy');
      t.expect(tree.includes(count+' of 81 squares filled'),'named occupancy');
    }
    await t.game('act','toggleNote',{cell:0,digit:9});
    await t.game('act','selectCell',{cell:0,toggleDeselect:false});
    await check('note',total);
    await p.locator('[data-ctrl="digit"][data-digit="1"]')[use]();
    const clash=await t.state();
    const story=await p.locator('body').innerText();
    t.log(JSON.stringify({mode,story,cell:clash.grid[0],note:clash.manualNotes[0]}));
    t.expect(!clash.solved && clash.grid[0]===1 && clash.conflicts[0] && !clash.proofreadErrors[0],'duplicate without solution check');
    t.expect(!await p.isVisible('#solved-ribbon'),'no stamp');
    t.equal(/Duplicate ringed/i.test(story),mode!=='disabled','conflict guidance');
    if(await p.isVisible('#btn-header-swap-close')) await p.locator('#btn-header-swap-close')[use]();
    await check('duplicate',total+1);
    await p.locator('[data-ctrl=undo]')[use]();
    const restored=await t.state();
    t.equal([restored.grid[0],restored.manualNotes[0],restored.conflicts[0]],[0,256,0],'undo returns note');
    await check('undo',total);
    await p.evaluate(solution=>{
      const g=window.__game, {grid}=g.getState();
      solution.forEach((digit,cell)=>{ if(!grid[cell]) g.act('placeDigit',{cell,digit}); });
    },Array.from(solveMvr(s.givens,s.mode)));
    await p.waitForSelector('#solved-ribbon:visible',{timeout:5000});
    t.expect((await t.state()).solved,'legal result');
    await t.shot(mode+'-solved');
  }
}));
