const day = '2026-12-12';
async function fresh(t,tier='easy') {
  await t.page.goto(t.origin+'/index.html');
  await t.page.waitForFunction(()=>window.__game?.getState().ready);
  await t.game('act','setDate',day);
  await t.game('newGame',{mode:'classic',tier,dateKey:day});
  await t.waitIdle();
}
const initScript = () => localStorage.clear();
export const tests = [{
  name:'Last visible pair retires the warning and speech on the correction redraw',
  reducedMotion:true, initScript,
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile';
    const hit=sel=>mobile?p.tap(sel,{timeout:3000}):p.click(sel,{timeout:3000});
    const key=k=>hit('#desk-controls [data-'+(typeof k==='number'?'digit':'ctrl')+'="'+k+'"]');
    async function trace(label) {
      const snap=await p.evaluate(()=>{
        const s=window.__game.getState(), id=x=>document.getElementById(x);
        return {rings:s.conflicts.filter(Boolean).length,pairs:s.conflictPairs.length,grid:s.grid[0],
          note:s.manualNotes[0],clean:s.cleanInkEligible,selected:s.selectedCell,tip:s.onboardingWhisper?.kind||null,
          header:id('hdr-solved-count').textContent,swap:!id('header-swap-ribbon').hidden,
          dock:id('consult-dock')?.dataset.dockState,live:id('sr-polite').textContent,
          focus:document.activeElement.id,invalid:document.querySelectorAll('[data-cell][aria-invalid=true]').length,
          tray:document.querySelectorAll('#desk-controls .keycap--conflict').length};
      });
      t.log(label+' '+JSON.stringify(snap));
      return snap;
    }
    for (const width of mobile?[320,390]:[1280]) {
      await p.setViewportSize({width,height:width===320?568:844});
      for (const repair of ['undo','shortcut','erase','replace','quiet','second']) {
        await fresh(t);
        await hit('[data-cell="0"]');
        await key('pencil'); await key(9); await key('pencil');
        await trace('note');
        await key(1);
        const clash=await trace('clash');
        t.equal([clash.rings,clash.tip,clash.invalid],[4,'rung1_conflict',4],'four visible rings and advice');
        if (repair==='undo') await t.shot('rings-'+width);
        if (repair==='shortcut') await p.keyboard.press('z');
        else if (repair==='quiet') await t.game('act','setPrefs',{conflictFirst:false});
        else if (repair==='second') {
          const s=await t.state(), cell=s.grid.findIndex((v,i)=>i>8&&!v);
          const digit=s.givens.slice(9,18).find(v=>v && v!==1);
          await t.game('act','placeDigit',{cell,digit});
          await t.game('act','erase',0);
          const other=await trace('survivor');
          t.expect(other.invalid>=2 && other.tip==='rung1_conflict' && other.tray===1,'independent clash retained');
          await t.game('act','erase',cell);
        } else await key(repair==='replace'?9:repair);
        const s=await trace(repair+'-'+width);
        if (repair==='undo') await t.shot('return-'+width);
        t.equal([s.tip,s.swap,s.invalid,s.tray,s.clean],[null,false,0,0,true],'visible warning cleared immediately');
        t.expect(!/Duplicate|, Conflict/.test(s.live),'speech agrees');
        if (repair==='quiet'||repair==='replace') continue;
        t.equal([s.rings,s.note,s.header],[0,256,'36/81'],'9 restored');
        if (repair==='second') continue;
        await key(9);
        const next=await trace('next');
        t.equal([next.grid,next.header,next.clean],[9,'37/81',true],'next input');
        if (repair==='undo') {
          await t.shot('correct-'+width);
          await key('undo'); await key('undo'); await key('redo'); await key('redo');
          t.equal((await trace('redo')).grid,9,'redo works');
        }
      }
    }
  }
},{
  name:'Compact Notes returns the header on entry or ten seconds, preserving explicit reading',
  initScript, reducedMotion:true, viewports:['mobile'],
  async run(t) {
    const p=t.page;
    await p.clock.install();
    for (const [width,height] of [[320,568],[844,335]]) {
      await p.setViewportSize({width,height});
      const pre=width===320?'':'land-';
      for (const cause of ['timer','digit','expand']) {
        await fresh(t,'medium');
        const btn=pre?'#btn-land-swap-reopen':'#btn-header-swap-reopen';
        t.expect(await p.isVisible(btn),'compact invitation');
        if (cause==='timer') await t.shot('invitation-'+width);
        if (cause==='digit') {
          const s=await t.state(), cell=s.grid.indexOf(0);
          await t.game('act','selectCell',cell);
          const digit=[1,2,3,4,5,6,7,8,9].find(d=>!s.grid.some((v,i)=>v===d &&
            (Math.floor(i/9)===Math.floor(cell/9)||i%9===cell%9||Math.floor(i/27)===Math.floor(cell/27)&&Math.floor(i%9/3)===Math.floor(cell%9/3))));
          await p.keyboard.press(String(digit));
          t.equal((await t.state()).grid[cell],digit,'early entry accepted');
        } else {
          if (cause==='expand') await p.tap(btn);
          await p.clock.fastForward(10000);
        }
        const tip=(await t.state()).onboardingWhisper;
        t.log(JSON.stringify({width,cause,tip}));
        if (cause==='expand') t.equal(tip?.kind,'rung2','explicit reading remains');
        else {
          t.equal(tip,null,'collapsed guidance retired');
          for (const id of ['edition','pause','menu']) t.expect(await p.isVisible('#btn-'+pre+id),'restored '+id);
        }
        await t.shot(cause+'-'+width);
      }
    }
  }
}];
