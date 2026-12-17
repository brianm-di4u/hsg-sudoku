import { solveMvr } from '../src/core/transforms.js';

export const tests=[{
  name:'Checked and unlocated proofs on separate editions copy identically after reload',
  reducedMotion:true,
  initScript:()=>{
    window.issueClock=new Date(2026,11,12,12).getTime();
    Date.now=()=>window.issueClock;
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedProof=text;}}});
  },
  async run(t) {
    const p=t.page, mobile=t.viewport==='mobile';
    const use=sel=>mobile?p.tap(sel,{timeout:3000}):p.click(sel,{timeout:3000});
    const act=(...args)=>t.game('act',...args);
    async function read(label) {
      await p.waitForSelector('#keepsake-share-btn:visible',{timeout:4000});
      await use('#keepsake-share-btn');
      const card=await p.inputValue('#keepsake-share-text');
      await use('#keepsake-share-copy');
      t.equal(await p.evaluate(()=>window.copiedProof),card,'clipboard matches');
      t.log(JSON.stringify({label,card}));
      if (!label.startsWith('return')) await t.shot(label);
      await use('#keepsake-share-close');
      return card;
    }
    const cards=[];
    for (const [mode,count] of [['classic',mobile?1:11],['vein',0]]) {
      await t.game('newGame',{mode,tier:'easy',dateKey:'2026-12-12'});
      const {givens}=await t.state(), answer=Array.from(solveMvr(givens,mode));
      const open=givens.flatMap((v,i)=>v?[]:[i]);
      const checked=new Set();
      for (const cell of open.slice(0,count)) {
        await act('placeDigit',{cell,digit:answer[cell]});
        checked.add(3*Math.floor(cell/27)+Math.floor(cell%9/3));
      }
      await act('proofread',{confirmed:true});
      const st=await t.state();
      t.log(JSON.stringify({count,boxes:st.boxEvents,errors:st.proofreadErrors.filter(Boolean).length}));
      t.equal(st.proofreadErrors.filter(Boolean).length,0,'no false carets');
      t.equal(st.boxEvents,Array.from({length:9},(_,i)=>checked.has(i)?2:0),'exact consulted boxes');
      await act('dismissConsult');
      await p.evaluate(({answer,remaining})=>{
        for (const cell of remaining) {
          window.issueClock+=1000;
          window.__game.act('placeDigit',{cell,digit:answer[cell]});
        }
      },{answer,remaining:open.slice(count)});
      const card=await read('checked-'+count);
      t.expect(card.includes('Assisted · Proofread: 1'),'summary');
      t.equal((await t.state()).ledgers[mode].bestTimesMs.easy,null,'no best');
      if (count) t.equal(card.split('\n').slice(2,5).join(' ').split(' '),
        Array.from({length:9},(_,i)=>checked.has(i)?'◪':'■'),'registered boxes only');
      else t.expect(card.includes('Sheet assisted')&&!/[■◆◈◪]/.test(card),'unattributed whole sheet');
      cards.push(card);
    }
    await p.reload();
    await p.waitForFunction(()=>window.__game?.getState().ready);
    await act('openDesk');
    for (const i of [0,1]) {
      await use('#keepsake-new-btn');
      await use('#editions-slots button:nth-child('+(i+1)+')');
      t.equal(await read('return-'+i),cards[i],'same proof retained');
    }
  }
}];
