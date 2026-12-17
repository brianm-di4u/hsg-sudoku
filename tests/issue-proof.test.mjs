import { solveMvr } from '../src/core/transforms.js';

export const tests = [{
  name:'Returning to each Daily reopens only its own printed proof, article or replay ledger',
  reducedMotion:true,
  initScript:()=>{
    window.pressTime = new Date(2026,11,12,12).valueOf();
    Date.now = () => window.pressTime;
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}});
  },
  async run(t) {
    const p = t.page, touch = t.viewport==='mobile';
    const use = sel => touch ? p.tap(sel,{timeout:3500}) : p.locator(sel).press('Enter',{timeout:3500});
    const focus = () => p.evaluate(()=>document.activeElement.id || document.activeElement.tagName);
    const act = (...args) => t.game('act',...args);
    async function finish(mode,ms,replay=false) {
      if (replay) await act('restart');
      else await t.game('newGame',{mode,tier:'easy',dateKey:'2026-12-12'});
      const s = await t.state();
      if (mode==='vein' && !replay) {
        if (touch) await act('setActiveSlotRule',{ruleKey:'autoCheck',value:true});
        else await act('hint',{confirmed:true});
      }
      await p.evaluate(({digits,ms})=>{
        const game = window.__game, {grid} = game.getState();
        digits.forEach((digit,cell)=>{
          if (!grid[cell]) {
            game.act('placeDigit',{cell,digit});
            window.pressTime += ms;
            ms = 0;
          }
        });
      },{digits:Array.from(solveMvr(s.givens,mode)),ms});
      await p.waitForSelector('#keepsake-share-btn:visible',{timeout:4000});
      return (await t.state()).lastCompletion;
    }
    const proof = async () => {
      await use('#keepsake-share-btn');
      const card = await p.inputValue('#keepsake-share-text');
      await use('#keepsake-share-copy');
      t.equal(await p.evaluate(()=>window.copied),card,'copy matches preview');
      await use('#keepsake-share-close');
      return card;
    };
    const classic = await finish('classic',45000), original = await proof();
    t.expect(original.includes('0:45 · Clean Ink') && original.includes('■ ■ ■\n■ ■ ■\n■ ■ ■'),'clean Classic proof');
    const vein = await finish('vein',67000), assisted = await proof();
    t.expect(assisted.includes(touch ? 'Auto-Check' : 'Nudges: 1') && assisted.includes('1:07 · Assisted'),'separate assisted history');
    const ledgers = (await t.state()).ledgers;
    async function visit(tag,index,receipt,card,clip,capture) {
      const before = await t.state();
      await use('#keepsake-new-btn');
      const choice = '#editions-slots button:nth-child('+(index+1)+')';
      if (!touch && index===1) await p.click(choice);
      else await use(choice);
      await p.waitForSelector('#keepsake-share-btn:visible',{timeout:4000});
      const st = await t.state(), title = await p.textContent('#keepsake-clip-title');
      const observed = await proof();
      t.log(JSON.stringify({tag,before:before.puzzleInstanceId,after:st.puzzleInstanceId,receipt:st.lastCompletion,title,observed,focus:await focus()}));
      if (capture) await t.shot(tag+'-tray');
      t.equal(observed,card,tag+' identical proof');
      t.equal(st.lastCompletion,receipt,tag+' same receipt');
      t.equal(st.readClippings,before.readClippings,tag+' no implicit read');
      t.equal(st.ledgers,ledgers,tag+' original records');
      t.equal(st.unlockedClippings,[1,2],tag+' no extra awards');
      t.expect(!await p.isVisible('#keepsake-score'),'fixture cannot offer public sharing');
      await use('#keepsake-clipping-btn');
      t.log(tag+' reader focus '+await focus());
      if (clip) {
        t.equal(await p.textContent('#scrapbook-reader .clip-reader-title'),title,'headline matches');
        t.expect((await p.textContent('#scrapbook-reader .clip-era')).startsWith('#0'+clip),'reader owns article '+clip);
        t.equal((await t.state()).readClippings,[...new Set([...before.readClippings,clip])].sort(),'only that article marked read');
      } else {
        t.expect(title.includes('Practice Replay') && await p.isVisible('#ledger-vein-stats'),'practice opens ledger');
        t.equal((await t.state()).readClippings,before.readClippings,'no replay award');
      }
      if (capture) await t.shot(tag+'-reader');
      await use('#btn-close-pressroom');
    }
    async function reload() {
      await p.reload();
      await p.waitForFunction(()=>window.__game?.getState().ready);
      await act('openDesk');
    }
    for (const restored of [false,true]) {
      if (restored) await reload();
      await visit('classic-'+restored,0,classic,original,1,!restored);
      await visit('vein-'+restored,1,vein,assisted,2,!restored);
    }
    const replay = await finish('vein',12000,true), practice = await proof();
    t.expect(practice.includes('Practice Replay'),'only replay is practice');
    for (const restored of [false,true]) {
      if (restored) await reload();
      await visit('first-'+restored,0,classic,original,1,restored);
      await visit('replay-'+restored,1,replay,practice,null,restored);
    }
  }
}];
