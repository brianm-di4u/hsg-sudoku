import {installLinks} from './vein-meter.mjs';
export const tests=[{
  name:'A corrected Primer loses its dashed path on the same repaint',
  async run(t) {
    const act=(...args)=>t.game('act',...args);
    await t.game('newGame',{intro:true});
    await t.page.evaluate(installLinks);
    let base=0;
    for(const reduced of [false,true]) for(const fix of ['undo','erase','replace','disable']) {
      await act('setPrefs',{motionPref:reduced?'reduced':'full',sfxEnabled:false,conflictFirst:true});
      await act('animAt',base+=1500);
      await act('placeDigit',{cell:40,digit:2});
      await act('animAt',base+40);
      const sample=()=>t.page.evaluate(()=>linkFrame());
      const before=await sample();
      t.equal(before.links,[[40,66]],'live before '+fix);
      if(fix==='undo') await t.shot('before-'+reduced,{wait:false});
      if(fix==='disable') await act('setPrefs',{conflictFirst:false});
      else if(fix==='replace') await act('placeDigit',{cell:40,digit:3});
      else await act(fix,40);
      const after=[await sample()];
      if(fix==='undo'||fix==='disable') await t.shot(fix+'-'+reduced,{wait:false});
      for(const ms of [60,200,351,800]) {
        await act('animAt',base+ms);
        after.push(await sample());
      }
      t.log(JSON.stringify({reduced,fix,before,after}));
      t.expect(after.every(f=>!f.links.length),'no stale link '+fix);
      if(fix!=='disable') t.expect(after.every(f=>!f.rings.length),'no stale rings');
      else t.equal((await t.state()).prefs.conflictFirst,false,'disabled');
      t.equal(after[0].center,fix==='disable'?2:fix==='replace'?3:0,'correction');
      t.expect(!after.at(-1).activeAnimations&&!after.at(-1).rAFActive,'sleep');
      if(after.at(-1).center) await act('erase',40);
    }
  }
}];
