import { paper, checkPrint } from './press-faces.test.mjs';

export const tests=[{
  name:'Raking light on the paper edge, never across the pencil or focus',
  reducedMotion:true,
  async run(t) {
    const p=t.page, missing=[];
    const mobile=t.viewport==='mobile';
    for(const [width,height] of mobile?[[320,568],[390,844],[414,896],[430,932]]:[[1280,800]]) {
      await p.setViewportSize({width,height});
      for(const theme of ['daylight','night_lamp']) {
        const id=width+'-'+theme;
        const s=await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
        await t.game('act','setPrefs',{theme});
        await p.evaluate(()=>document.fonts.ready);
        await t.shot(id+'-rest');
        const cell=s.grid.indexOf(0);
        await t.game('act','selectCell',{cell,source:'user'});
        await p.click('#desk-controls [data-ctrl=pencil]');
        await t.game('act','toggleNote',{cell,digit:9});
        await p.focus('.grid-cell[data-cell="'+cell+'"]');
        await t.waitIdle();
        await t.shot(id+'-active');
        const geometry=()=>p.evaluate(()=>{
          const get=s=>document.querySelector(s);
          const edge=getComputedStyle(get('.desk-folio'),'::before');
          const base=getComputedStyle(get('#board-well'),'::before');
          return {lip:edge.boxShadow,edge:edge.backgroundImage,base:base.backgroundImage,
            fixed:base.pointerEvents==='none' && edge.pointerEvents==='none',
            focus:document.activeElement.dataset.cell,scroll:scrollY};
        });
        const data=await geometry();
        t.log(id,JSON.stringify(data));
        t.equal(data.focus,String(cell),'focused square');
        if (mobile) {
          t.log(id,'edge layers',data.lip.split('inset').length-1);
          t.expect(data.lip.split('inset').length===4 && data.edge.startsWith('linear-gradient'),
            'three crisp inset edges and a linear wash');
        }
        if(mobile && (!data.lip.includes('inset')||!data.edge.includes('gradient')||!data.base.includes('gradient')||!data.fixed)) missing.push(id);
        const clip=await p.locator('#board-well').boundingBox();
        const pixels=await p.screenshot({clip});
        t.expect(pixels.equals(await p.screenshot({clip,style:'.desk-folio::before,#board-well::before{display:none!important}'})),'identical input pixels');
        if(await p.isVisible('#whisper-strip')) {
          const samples=await paper(t,id,'#whisper-strip','#whisper-strip-text');
          t.expect(samples.length>0,'ink present');
          checkPrint(t,id,samples);
        }
        if(width===390||!mobile) {
          for(const mode of ['print','forced']) {
            await p.emulateMedia({media:mode==='print'?'print':'screen',forcedColors:mode==='forced'?'active':'none'});
            await t.shot(id+'-'+mode);
            t.equal((await geometry()).base,'none',mode+' no relief');
          }
          await p.emulateMedia({media:'screen',forcedColors:'none'});
        }
      }
    }
    t.equal(missing,[],'lit perimeter and contact');
  }
}];
