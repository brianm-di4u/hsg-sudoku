import {installLinks} from './vein-meter.mjs';
export const tests=[{
  name:'A crowded center retains its distant relation and single cue',
  async run(t) {
    const act=(...args)=>t.game('act',...args);
    await t.game('newGame',{intro:true});
    await t.page.evaluate(installLinks);
    let clock=0;
    for (const theme of ['daylight','night_lamp']) for (const reduced of [false,true]) {
      await act('setPrefs',{theme,motionPref:reduced?'reduced':'full',sfxEnabled:!reduced});
      for(const digit of [2,1]) {
        await act('animAt',clock+=600);
        const before=await t.page.evaluate(()=>__game.audioTrace().at(-1)?.seq??-1);
        await act('placeDigit',{cell:40,digit});
        await act('animAt',clock+90);
        const frame=await t.page.evaluate(()=>linkFrame());
        const sound=await t.page.evaluate(before=>__game.audioTrace().filter(e=>e.seq>before&&
          e.cueId.startsWith('sfx_conflict_')&&!e.flushedFromQueue),before);
        t.log(JSON.stringify({theme,reduced,digit,frame,sound}));
        await t.shot(theme+'-'+digit+'-'+reduced,{wait:false});
        t.equal(frame.links,digit===2?[[40,66]]:[[14,40]],'eligible link only');
        t.equal(frame.rings.length,digit===2?2:5,'all rings');
        t.equal(sound.map(e=>e.cueId),['sfx_conflict_vein_arc'],'one cue');
        t.equal(sound[0]?.suppressed,reduced,'mute');
        await act('undo');
      }
    }
  }
}];
