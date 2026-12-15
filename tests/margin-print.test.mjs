import { checkPrint, expanded, paper } from './press-faces.test.mjs';

const margin = '.desk-left-ghost';
const text = '.ghost-head, #ghost-dropcap, #ghost-dispatch-rest, #ghost-almanac-copy';

async function audit(t, id) {
  const { page } = t;
  await page.evaluate(() => document.fonts.ready);
  await t.waitIdle();
  const layout = await page.evaluate(() => {
    const el = document.querySelector('.desk-left-ghost');
    const { top, left, right } = el.getBoundingClientRect();
    const fold = getComputedStyle(el, '::after');
    const x = left + parseFloat(fold.left);
    const end = x + parseFloat(fold.width);
    const well = document.querySelector('#board-well').getBoundingClientRect();
    const obstacles = [...document.querySelectorAll('#desk-rail, #board-well, .desk-prop-img, #desk-top-bar')]
      .map(p => p.getBoundingClientRect()).filter(r => r.width && r.height);
    const lines = [...el.querySelectorAll('p')].flatMap(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()];
    });
    const errors = lines.filter(l => l.left < left - .5 || l.right > right + .5 || l.top < top ||
      l.bottom > innerHeight || obstacles.some(r => r.right > l.left && r.left < l.right && r.top < l.bottom && r.bottom > l.top));
    return { left, right, x, end, well: well.toJSON(), rows: lines.length, errors: errors.map(l => l.toJSON()),
      passive: el.ariaHidden === 'true' && getComputedStyle(el).pointerEvents === 'none' && !el.querySelector('button,[tabindex],a'),
      aligned: (x >= right && end < well.left) || (end <= left && x > well.right) };
  });
  t.log(JSON.stringify({ id, layout }));
  t.expect(layout.aligned && layout.passive && !layout.errors.length, id + ' margin clears crease, tools and grid');
  const samples = await paper(t, id, margin, text);
  t.equal(samples.length, 5, id + ' both captions, initial and both stories');
  checkPrint(t, id, samples);
  if (expanded) await t.shot(id);
  return layout.well;
}

async function lampPair(t, id) {
  const { page } = t;
  const active = await audit(t, id);
  const capture = () => page.screenshot({ clip: { x: active.x, y: active.y, width: active.width, height: active.height } });
  const lit = await capture();
  // Isolate only exterior gradients and crease. Keep woodcuts, paper grain and hardware.
  const style = await page.addStyleTag({ content: `
    .desk-folio { --pap: none,url(assets/paper-newsprint.webp) }
    [data-theme="night_lamp"] .desk-folio { --pap: none,url(assets/paper-newsprint-night.webp) }
    .desk-left-ghost::after { display:none }
  ` });
  t.expect(lit.equals(await capture()), id + ' exterior light has no effect on board pixels');
  if (expanded) {
    await t.shot(id + '-unlit');
    checkPrint(t, id + '-unlit', await paper(t, id + '-unlit', margin, text));
  }
  await style.evaluate(s => s.remove());
  return active;
}

export const tests = [{
  name: 'The passive editorial column clears the tools and crease and reads on the final lit sheet',
  viewports: ['desktop'], reducedMotion: true,
  async run(t) {
    const { page } = t;
    const widths = expanded ? [[1160,720],[1180,800],[1280,720],[1280,800],[1920,900]] : [[1280,800]];
    for (const art of expanded ? [1, 0] : [1]) {
      if (!art) {
        await page.goto(t.origin + '/index.html?art=0');
        await page.waitForFunction(() => !!window.__game);
      }
      for (const [width,height] of widths) {
        await page.setViewportSize({width,height});
        await t.game('newGame', { mode: 'classic', tier: 'expert', dateKey: '2026-12-12' });
        await t.game('act','selectCell',{cell: (await t.state()).grid.indexOf(0), source:'user'});
        await t.game('act','toggleNote',{cell: (await t.state()).grid.indexOf(0), digit: 9});
        for (const deskHandedness of ['right','left']) for (const theme of ['daylight','night_lamp']) {
          const tag = [width,height,art,deskHandedness,theme].join('-');
          await t.game('act','setPrefs',{deskHandedness,theme,largePrint:height===720,highContrast:height===720});
          await t.game('act','pause');
          await t.game('act','resume');
          const initial = await lampPair(t, tag);
          if (width===1280 && height===800 && art && expanded) {
            await t.game('act','hint');
            await audit(t, tag + '-hint');
            await t.game('scene','solved');
            const solved = await audit(t, tag + '-solved');
            t.equal(solved, initial, tag + ' stamp keeps the board still');
            await t.game('newGame',{intro:true});
            t.expect((await t.state()).isIntroSeed, tag + ' Primer');
            await audit(t, tag + '-primer');
            await t.game('newGame',{mode:'classic',tier:'expert',dateKey:'2026-12-12'});
          }
        }
      }
    }
    await page.emulateMedia({forcedColors:'active'});
    t.equal(await page.locator(margin).isVisible(),false,'forced colors retain working sheet only');
  }
}];
