import { solveMvr } from '../src/core/transforms.js';

const clock = {
  reducedMotion: true,
  initScript: () => {
    window.pressClock = new Date(2026, 11, 12, 23, 59, 40).getTime();
    Date.now = () => window.pressClock;
  },
};
const ready = p => p.waitForFunction(() => window.__game?.isIdle());
const rollover = (p, focus) => p.evaluate(focus => {
  window.pressClock += 30000;
  if (focus) dispatchEvent(new Event('focus'));
}, focus);
const mounted = s => [s.mode, s.tier, s.dateKey];

export const tests = ['cover','draft'].map(where => ({
  ...clock,
  name: 'Printed Daily through midnight on ' + where,
  async run(t) {
    const p = t.page, draft = where === 'draft', keyboard = t.viewport === 'desktop';
    if (!keyboard) await p.setViewportSize({width:320,height:568});
    if (draft) {
      await p.click('#cover-primary-cta');
      await ready(p);
      const { grid } = await t.state(), cell = grid.indexOf(0);
      await t.game('act','placeDigit',{cell,digit:solveMvr(grid,'classic')[cell]});
      await t.game('act','pause',{instant:true});
      await p.click('#pause-btn-editions');
    }
    const b = p.locator(draft ? '#ed-daily-tiers button:nth-child(3)' : '#cover-bypass-featured');
    const log = async stage => {
      const s = await t.state();
      t.log(stage, JSON.stringify({slots:s.slots, focus:await b.evaluate(e => document.activeElement === e),
        date:await p.textContent(draft ? '#ed-daily-heading' : '#cover-vol-line'), label:await b.textContent()}));
      await t.shot(where + '-' + stage);
      return s;
    };
    await b.scrollIntoViewIfNeeded();
    await b.focus();
    t.expect((await b.textContent()).includes('Hard'), 'Saturday Hard');
    const start = await log('before');
    if (keyboard) await p.keyboard.down('Space');
    else {
      const {x,y,width,height} = await b.boundingBox();
      await p.mouse.move(x+width/2,y+height/2);
      await p.mouse.down();
    }
    await rollover(p,draft);
    if (keyboard) await p.keyboard.up('Space');
    else await p.mouse.up();
    const end = await log('release');
    t.equal(end.puzzleInstanceId,start.puzzleInstanceId,'no silent mount');
    t.expect(!end.pendingConfirmation && end.slots[0]?.placedCount === start.slots[0]?.placedCount, 'no mutation or question');
    if (end.puzzleInstanceId !== start.puzzleInstanceId || end.pendingConfirmation) return;
    t.expect((await p.textContent(draft ? '#ed-daily-heading' : '#cover-vol-line')).includes('13'), 'Sunday visible');
    if (!draft) t.expect((await b.textContent()).includes('Expert'),'new feature printed');
    if (keyboard) await b.press('Enter'); else await b.tap();
    if (draft) {
      const pending = await log('confirm');
      t.equal(pending.slots[0].dateKey,'2026-12-12','draft still Saturday');
      t.equal(pending.pendingConfirmation.requested.dateKey,'2026-12-13','new Sunday request');
      await p.click('#editions-confirm-go');
    }
    await ready(p);
    t.equal(mounted(await log('fresh')),['classic', draft?'hard':'expert','2026-12-13'],'fresh choice');
  },
}));

tests.push({
  ...clock,
  name: 'Saturday proof and visible Primer stay bound on Sunday',
  async run(t) {
    const p = t.page, src = p.url(), host = new URL('/mock',src).href;
    await p.route(host,r => r.fulfill({contentType:'text/html',body:`<!doctype html>
      <meta name="viewport" content="width=device-width"><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style>
      <script>window.log=[];onmessage=e=>{if(e.data.type==='hello')e.source.postMessage({...e.data,type:'ready'},location.origin);
      if(e.data.type==='share'){log.push(e.data);e.source.postMessage({...e.data,type:'closed'},location.origin)}};</script>
      <iframe src="${src}"></iframe>`}));
    await p.goto(host);
    const f = p.frames()[1], state = () => f.evaluate(() => window.__game.getState());
    await ready(f);
    await f.click('#cover-primary-cta');
    await ready(f);
    const start = await state(), key = solveMvr(start.grid,start.mode);
    t.equal(mounted(start),['classic','easy','2026-12-12'],'first press');
    for (const [i,v] of start.grid.entries()) if (!v) {
      const cell = '.grid-cell[data-cell="'+i+'"]';
      await f.press(cell,'Enter');
      await f.press(cell,String(key[i]));
      await f.evaluate(() => { window.pressClock += 100; });
    }
    await f.waitForSelector('#keepsake-score:visible');
    await ready(f);
    const next = '#keepsake-next-btn';
    t.expect((await f.textContent(next)).includes('Try Alpha Primer'),'printed Primer');
    await t.shot('saturday-proof');
    const before = await state();
    await rollover(f,false);
    for (const n of [1,2]) {
      await f.click('#keepsake-score');
      await p.waitForFunction(n => log.length === n,n);
    }
    const receipts = await p.evaluate(() => window.log);
    t.equal(receipts[0],receipts[1],'same proof');
    t.expect(receipts[0].runId && receipts[0].dimensions.date === '2026-12-12','Saturday result');
    await t.shot('sunday-proof');
    await f.click(next);
    await ready(f);
    const primer = await state();
    t.log(JSON.stringify({receipts, slots:primer.slots, ledger:primer.ledgers.classic}));
    t.equal(primer.puzzleInstanceId,'intro-alpha-v1','Primer #513');
    t.equal(primer.ledgers.classic.totalSolves,1,'one grant');
    t.equal(primer.ledgers.classic.bestTimesMs,before.ledgers.classic.bestTimesMs,'same record');
    if (!primer.isIntroSeed) return;
    await f.click('#btn-edition');
    await f.click('#ed-mode-vein');
    t.expect((await f.textContent('#ed-daily-heading')).includes('13'),'Sunday Fresh');
    await t.shot('sunday-choices');
    await f.click('#ed-daily-tiers button:first-child');
    await ready(f);
    const daily = await state();
    t.log(JSON.stringify(daily.slots));
    t.equal(mounted(daily),['vein','easy','2026-12-13'],'new Daily');
    t.equal(daily.slots[0].dateKey,'2026-12-12','original remains');
  },
});
