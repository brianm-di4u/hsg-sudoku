export const tests = [{
  name:'Printed commands and issue consequences through decline and rotation',
  reducedMotion:true,
  async run(t) {
    const p=t.page;
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','placeDigit',{cell:(await t.state()).grid.indexOf(0),digit:1});
    const rules=(await t.state()).activeRules;
    const proof=p.locator('[data-ctrl=proofread]');
    for (const {width,height} of [p.viewportSize(),{width:844,height:390},{width:390,height:844}]) {
      await p.setViewportSize({width,height});
      if (width===390) await p.evaluate(()=>document.documentElement.style.fontSize='32px');
      await t.waitIdle();
      const name=await proof.ariaSnapshot(), label=await proof.locator('.act-label:visible').innerText();
      t.log(JSON.stringify({width,label,name}));
      t.expect(name.toLowerCase().includes(label.toLowerCase()),'printed verb in accessible name');
    }
    await t.game('scene','settings');
    t.expect((await p.locator('#qs-sfx-toggle').ariaSnapshot()).includes('SFX'),'switch name');
    for (const [rule,label] of [['relaxed','Relaxed'],['pure','Pure Newsprint'],['autocheck','Auto-Check']]) {
      await p.press('#set-'+rule,'Enter');
      const slip='#preview-'+rule+'-slip';
      if (rule==='autocheck') await p.press(slip+' button:last-child','Enter');
      const caller=p.locator('#set-'+rule+'-apply-btn');
      const name=await caller.ariaSnapshot();
      const describe=el=>el.getAttribute('aria-describedby')?.split(' ').map(id=>document.getElementById(id).innerText).join(' ');
      const note=await caller.evaluate(describe);
      await caller.press('Enter');
      const consequence=await p.locator(slip+' button:first-child').evaluate(describe);
      t.log(JSON.stringify({name,note,consequence}));
      t.expect(name.includes('Apply to This Issue') && name.includes(label) && note.includes('default') && consequence.includes(label),'rule, default and consequence');
      await p.keyboard.press('Enter');
      t.expect(await caller.evaluate(el=>document.activeElement===el && el.getBoundingClientRect().bottom<=innerHeight+1),'focus restored');
      t.equal((await t.state()).activeRules,rules,'issued rules unchanged');
    }
  },
}];
