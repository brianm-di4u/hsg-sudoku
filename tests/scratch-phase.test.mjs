export const tests = [{
  name: 'Graphite gain follows both pencil contacts across every hand and tempo',
  viewports: ['desktop'],
  async run(t) {
    const results = await t.page.evaluate(async () => {
      const {buildAudioGraph,synthCue}=await import('/src/audio/webaudio-engine.js');
      const {getAudioStrokeLut,evalStrokePose}=await import('/src/render/glyph-rigs.js');
      const rows=[], errors=[];
      for(const level of [.75,1]) {
        const ctx=new OfflineAudioContext(2,44100*10,44100);
        const graph=buildAudioGraph(ctx,{sfx:level});
        let start=.1;
        const gains=[];
        const make=ctx.createGain.bind(ctx);
        ctx.createGain=()=>{
          const node=make(), curve=node.gain.setValueCurveAtTime.bind(node.gain);
          node.gain.setValueCurveAtTime=(values,t,d)=>{
            gains.push([...values]);
            return curve(values,t,d);
          };
          return node;
        };
        const group=[];
        for(const digit of [4,5,9]) for(let variant=0;variant<3;variant++)
          for(const opts of [{},{cascadeStreak:2,interInputMs:90},{isFinal81st:true}]) {
            const lut=getAudioStrokeLut(digit,variant,opts);
            const voice=synthCue(graph,'sfx_inscribe_digit',start,{digit,lut});
            const curves=gains.splice(0);
            const samples=Array.from(lut.speedCurve,(speed,i)=>{
              const ms=i*voice.durSec*1000/(lut.speedCurve.length-1);
              const pose=evalStrokePose(digit,variant,ms,opts);
              const gain=curves.map(c=>c[i]);
              if(curves.length!==3 || pose.airborne!==(speed===0) ||
                (i>0 && i<31 && gain.some(v=>(v<.00011)!==pose.airborne))) errors.push({digit,variant,ms,gain,speed});
              return [ms,pose.uTime,pose.airborne,speed,...gain];
            });
            group.push({level,digit,variant,start,ms:lut.durationMs,lift:lut.liftWindowMs,samples});
            start+=.32;
          }
        const short=synthCue(graph,'sfx_inscribe_digit',start,{digit:4,reducedMotion:true});
        if(short.durSec!==.06 || gains.length) errors.push('short cue');
        const output=(await ctx.startRendering()).getChannelData(0);
        for (const row of group) {
          const peak=(a,b)=>output.slice((row.start+a/1000)*44100,(row.start+b/1000)*44100)
            .reduce((m,x)=>Math.max(m,Math.abs(x)),0);
          row.attacks=row.lift?[peak(0,row.lift[0]),peak(row.lift[1]+12,row.ms)]:[peak(0,row.ms)];
          if(row.attacks.some(v=>v<=.0001 || v>=.95)) errors.push(row.attacks);
          rows.push(row);
        }
      }
      const {createMotionFsm}=await import('/src/render/motion-fsm.js');
      const {createWebAudioEngine}=await import('/src/audio/webaudio-engine.js');
      for(const mute of [true,false]) {
        let time=.2;
        class Clock extends OfflineAudioContext {
          constructor(){super(2,44100,44100);}
          get state(){return 'running';}
          get currentTime(){return time;}
          async close(){}
        }
        const audio=createWebAudioEngine({AudioContext:Clock,sfxEnabled:!mute});
        audio.unlock();
        const rigContext={animClockMs:0,reducedMotion:false};
        const fsm=createMotionFsm({rigContext,audio});
        fsm.commitDigitStroke({cell:0,digit:4});
        time+=.085;
        rigContext.animClockMs=85;
        const next=fsm.commitDigitStroke({cell:0,digit:9});
        const trace=audio.audioTrace();
        if(!next.snappedSameCell || !trace.some(e=>e.kind==='stroke' && e.chokeMs===11 && e.choked===Number(!mute))
          || trace.filter(e=>e.scheduled).length!==(mute?0:2)) errors.push({mute,trace});
        audio.dispose();
      }
      return {rows,errors};
    });
    for(const row of results.rows) t.log(JSON.stringify(row));
    t.equal(results.errors,[],'both contacts audible and airborne friction at floor');
  },
}];
