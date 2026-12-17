export const tests = [{
  name: 'Read saved issue rules before a single launch, then choose whether to apply defaults',
  reducedMotion:true,
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile';
    const press = sel => mobile ? p.tap(sel) : p.click(sel);
    const launch = () => mobile ? press('#cover-primary-cta') : p.press('#cover-primary-cta','Enter');
    const cover = async () => { await press('#btn-pause'); await press('#pause-btn-cover'); };
    const date = () => t.game('act','setDate','2026-12-12');
    const read = async tag => {
      const s=await t.state();
      const info=await p.evaluate(()=>({
        focus:document.activeElement.id,
        choice:document.querySelector('#cover-primary-cta').innerText,
        defaults:document.querySelector('#cover-defaults')?.innerText,
      }));
      t.log(JSON.stringify({tag,...info,id:s.puzzleInstanceId,rules:s.activeRules,armed:s.firstMoveArmed}));
      await t.shot(tag);
      return info;
    };
    if (mobile) await p.setViewportSize({width:320,height:568});
    await date();
    await launch();
    const first=await t.state();
    await cover();
    await press('#chip-relaxed');
    await press('#cover-link-menu');
    await press('#set-pure');
    await press('#btn-close-pressroom');
    const timed=/Timed.*Standard.*Conflict-First/is, relaxed=/Relaxed.*Pure Newsprint.*Conflict-First/is;
    const expectSaved=async tag=>{
      const info=await read(tag);
      t.expect(timed.test(info.choice) && /Easy Classic|Classic Daily/i.test(info.choice),'timed saved issue');
      t.expect(relaxed.test(info.defaults) && /Apply to This Issue/i.test(info.defaults),'future defaults and explicit route');
      t.equal(await p.getByRole('button',{name:timed}).count(),1,'accessible choice');
    };
    await expectSaved('blank');
    await launch();
    const open=await t.state();
    t.equal([open.puzzleInstanceId,open.activeRules,open.firstMoveArmed],[first.puzzleInstanceId,first.activeRules,false],'same blank sheet');
    await read('opened');
    const cell=open.grid.indexOf(0);
    await press('.grid-cell[data-cell="'+cell+'"]');
    await press('[data-ctrl=pencil]');
    await press('[data-digit="9"]');
    await cover();
    await p.reload();
    await p.waitForFunction(()=>!!window.__game);
    await date();
    await expectSaved('marked');
    // Model the extra button's footprint here. portal-scores covers actual handshake and focus.
    if (mobile) {
      await p.evaluate(()=>{
        document.documentElement.classList.add('android');
        document.querySelector('#cover-links').classList.add('has-scores');
        document.querySelector('#cover-scores').hidden=false;
      });
      for (const width of [320,340,356,390,412,430]) {
        await p.setViewportSize({width,height:568});
        for (const id of ['cover-primary-cta','cover-bypass-vein','chip-relaxed','cover-scores']) {
          const button=p.locator('#'+id);
          await button.scrollIntoViewIfNeeded();
          const m=await button.evaluate(el=>{
            const {width,height,left,right,top}=el.getBoundingClientRect();
            return {width,height,left,right,hit:el.contains(document.elementFromPoint(left+width/2,top+height/2))};
          });
          t.expect(m.width>=44 && m.height>=44 && m.hit && m.left>=0 && m.right<=width,width+id+JSON.stringify(m));
          if (width===320 && id==='cover-scores') await t.shot('score-row');
        }
      }
      await p.setViewportSize({width:320,height:568});
    }
    await press('#cover-link-editions');
    t.expect(timed.test(await p.innerText('.slot-btn:first-child')), 'actual slot checks');
    t.expect(relaxed.test(await p.evaluate(()=>document.querySelector('#ed-defaults')?.textContent)), 'new issue rules');
    await t.shot('editions');
    await press('#ed-free-tiers button:first-child');
    const free=await t.state();
    t.expect(free.activeRules.relaxed && free.activeRules.pureNewsprint && !free.timerRunning,'fresh issue uses defaults');
    await press('#btn-edition');
    await press('.slot-btn:first-child');
    const back=await t.state();
    t.equal([back.activeRules,back.manualNotes[cell],back.puzzleInstanceId],[first.activeRules,256,first.puzzleInstanceId],'switch back without conversion');
    await press('#btn-menu');
    await press('#set-relaxed-apply-btn');
    t.expect(/forfeits Best Time/i.test(await p.innerText('#preview-relaxed-slip')) && !(await t.state()).activeRules.relaxed,'no forfeiture before choice');
    await read('forfeiture');
    await press('[data-act=confirmRelaxed]');
    await press('#btn-close-pressroom');
    const after=await t.state();
    t.expect(after.activeRules.relaxed && !after.timerRunning && !after.activeRules.pureNewsprint,'only the chosen rule changed');
    t.equal(after.slots[2],free.slots[2],'parked issue unchanged');
    await cover();
    await press('#chip-relaxed');
    await press('#chip-pure');
    t.expect(/Relaxed.*Standard/is.test((await read('reverse')).choice),'saved untimed with timed defaults');
    await launch();
    t.expect(!(await t.state()).timerRunning,'still untimed');
  },
},{
  name: 'A retained Primer has its own rules and a single alternative after writing',
  reducedMotion:true,
  async run(t) {
    const p=t.page;
    await t.game('act','setDate','2026-12-12');
    await t.game('act','setPrefs',{relaxedDefault:true,pureNewsprint:true});
    await t.game('newGame',{intro:true});
    const s=await t.state();
    t.expect(s.isIntroSeed && s.activeRules.relaxed && s.activeRules.pureNewsprint,'blank Pure Primer');
    await t.game('scene','cover');
    await t.game('act','setPrefs',{relaxedDefault:false,pureNewsprint:false,applyToActiveSlot:false});
    const label=await p.innerText('#cover-bypass-vein');
    t.expect(/Primer.*Relaxed.*Pure Newsprint/is.test(label),label);
    if (t.viewport==='mobile') await p.tap('#cover-bypass-vein');
    else await p.click('#cover-bypass-vein');
    t.equal((await t.state()).activeRules,s.activeRules,'retained Primer');
    await t.game('act','toggleNote',{cell:s.grid.indexOf(0),digit:9});
    t.expect((await t.state()).firstMoveArmed,'Primer draft');
    await t.game('scene','cover');
    await t.shot('primer');
    t.expect(/Continue.*Primer/is.test(await p.innerText('#cover-primary-cta')) && !await p.isVisible('#cover-bypass-vein'),'one secondary choice for Primer');
  }
}];
