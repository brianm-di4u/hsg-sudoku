export const tests=[{
  name:'Simultaneous editorial errors and handwriting stay below ceiling with music',
  viewports:['desktop'],
  async run(t) {
    const mixes=await t.page.evaluate(async()=>{
      const {buildAudioGraph,synthCue,scheduleMusicPiece,MUSIC_TRACK_IDS}=await import('/src/audio/webaudio-engine.js');
      const mixes=[];
      for(const theme of ['daylight','night_lamp']) for(const full of [false,true]) {
        const ctx=new OfflineAudioContext(2,44100*3,44100);
        const g=buildAudioGraph(ctx,{sfx:full?1:.75,music:full?1:.4,theme});
        const track=MUSIC_TRACK_IDS[Number(theme==='night_lamp')];
        scheduleMusicPiece(g,track,3,314159);
        for(let i=0;i<12;i++) {
          const start=.4+i*.108;
          synthCue(g,'sfx_inscribe_digit',start,{theme,digit:[2,4,5][i%3],variant:i%3,col:i%9});
          synthCue(g,'sfx_proofread_error',start,{theme,errorCount:1});
        }
        const buffer=await ctx.startRendering();
        let peak=0,clips=0;
        for (let i=0;i<2;i++) for (const x of buffer.getChannelData(i)) {
          peak=Math.max(peak,Math.abs(x));
          if(Math.abs(x)>=1) clips++;
        }
        mixes.push({theme,full,track,peak,clips});
      }
      return mixes;
    });
    t.log(JSON.stringify(mixes));
    t.expect(mixes.every(m=>m.peak>.01 && m.peak<.95 && m.clips===0),'audible with headroom');
  },
}];
