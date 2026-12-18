export const tests = ['checked','manual','pure','muted'].map(mode=>({
  name: 'Editorial contact with '+mode+' entry',
  reducedMotion:true,
  async run(t) {
    const page=t.page, checked=mode==='checked'||mode==='muted', mute=mode==='muted';
    await t.game('newGame',{mode:'classic',dateKey:'2026-12-12',tier:'easy'});
    await t.game('act','setPrefs',{autoCheck:checked,pureNewsprint:mode==='pure',conflictFirst:true,
      sfxEnabled:!mute,musicEnabled:false,inputStyle:'cell_first'});
    const select=()=>t.game('act','selectCell',{cell:0,toggleDeselect:false});
    await select();
    for(const digit of [2,9,1]) {
      const since=await page.evaluate(()=>window.__game.audioTrace().at(-1)?.seq||0);
      if(t.viewport==='mobile') await page.tap('#desk-controls [data-digit="'+digit+'"]');
      else await page.keyboard.press(String(digit));
      await select();
      const row=await page.evaluate(since=>{
        const g=window.__game,s=g.getState();
        const cues=g.audioTrace().filter(e=>e.seq>since && /inscribe|proofread|conflict/.test(e.cueId) && !e.flushedFromQueue);
        return {value:s.grid[0],caret:s.proofreadErrors[0],seal:s.cleanInkEligible,box:s.boxEvents[0],
          manual:s.proofreadCount,auto:s.autoCheckUsed,
          label:document.querySelector('[role=gridcell][data-cell="0"]').ariaLabel,
          cues:cues.map(e=>[e.cueId,e.suppressed,e.scheduled||e.queued||false])};
      },since);
      t.log(JSON.stringify(row));
      t.equal(row.value,digit,'placement');
      t.equal(row.auto,checked,'consent');
      t.equal(row.seal,!checked,'Clean Ink');
      t.equal(row.manual,0,'no manual proofread');
      if(checked) t.equal(row.box,2,'comparison in box one');
      const flagged=checked && digit!==9;
      t.equal(row.caret,Number(flagged),'caret');
      t.equal(row.label.includes('Proofread error'),flagged,'spoken description');
      const expected=['sfx_inscribe_digit'];
      if(digit===1) expected.push('sfx_conflict_duplicate');
      else if(flagged) expected.push('sfx_proofread_error');
      t.equal(row.cues,expected.map(id=>[id,mute,!mute]),'one diagnostic at most including repaint');
      if(checked && digit!==9) await t.shot(mode+'-'+digit);
    }
  },
}));
