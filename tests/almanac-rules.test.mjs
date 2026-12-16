import { paper, checkPrint } from './press-faces.test.mjs';

const issue = '2026-12-12';
const sizes = [[320,568],[340,640],[355,700],[356,700],[375,812],[390,844],
  [400,850],[412,880],[430,932],[480,320],[568,320],[640,360],[844,390],[1160,720],[1280,800]];

async function measure(t, id, width, height, proof) {
  const { page } = t;
  await page.setViewportSize({width,height});
  await t.waitIdle();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.locator('#cover-almanac').scrollIntoViewIfNeeded();
  const m = await page.evaluate(() => {
    const box = e => e.getBoundingClientRect();
    const row = document.querySelector('#cover-almanac');
    const r = box(row), sheet = box(row.closest('.cover-sheet'));
    const s = getComputedStyle(row);
    const left = r.left + parseFloat(s.paddingLeft), right = r.right - parseFloat(s.paddingRight);
    const groups = Array.from(row.children, e => {
      const range = document.createRange();
      range.selectNodeContents(e);
      const lines = range.getClientRects();
      const {left, right, top, bottom, width} = range.getBoundingClientRect();
      return {text:e.textContent.replace(/\s/g,' ').toUpperCase(), left, right, top, bottom, width, lines:lines.length};
    });
    const targets = Array.from(document.querySelectorAll('.cover-sheet button'), e => {
      const {left, right, width, height} = box(e);
      return {id:e.id, left,right,width,height};
    }).filter(e => e.width);
    return {groups, left,right, sheet:[sheet.left,sheet.right], rule:[r.top,r.bottom],
      gap:parseFloat(s.columnGap), font:parseFloat(s.fontSize), targets, title:box(document.querySelector('h1')).top};
  });
  t.log(JSON.stringify({id,...m}));
  if (width === 390 && id === 'fresh-daylight-normal-390') t.equal(m.groups[0].top,m.groups[1].top,'standard 390 stays on one line');
  const [a,b] = m.groups;
  const compact = width < 430 || (height <= 540 && width/height > 1.2);
  t.expect(a.text.startsWith('EST. 1924 · ') && a.text.endsWith('NO. 346 · DEC 12') &&
    b.text === '143°F · 47 VENTS' + (compact ? '' : ' · TWO CENTS'), id + ' complete issue and springs');
  t.expect(m.font >= 11 && m.left >= m.sheet[0] && m.right <= m.sheet[1] && m.rule[1] <= m.title &&
    m.groups.every(g => g.lines === 1 && g.left >= m.left-.5 && g.right <= m.right+.5 &&
      g.top >= m.rule[0] && g.bottom <= m.rule[1]), id + ' single groups between the rules');
  const fits = a.width+b.width+m.gap <= m.right-m.left;
  t.expect(Math.abs(b.right-m.right) < .5 && (fits ? a.top === b.top && a.right <= b.left : a.bottom <= b.top),
    id + ' spring ear ends at the right rule on the first available line');
  t.expect(['cover-primary-cta','chip-relaxed','cover-link-editions'].every(id => m.targets.some(e=>e.id===id)) &&
    m.targets.every(e => e.width >= 44 && e.height >= 44 && e.left >= 0 && e.right <= width), id + ' accessible buttons');
  if (proof) {
    await t.shot(id);
    checkPrint(t, id, await paper(t,id,'#cover-almanac','#cover-almanac span'));
  }
}

export const tests = [{
  name: 'Both almanac groups print inside the actual rules before and after rotation',
  reducedMotion:true,
  async run(t) {
    const { page } = t;
    const touch = t.viewport === 'mobile';
    const press = selector => touch ? page.tap(selector) : page.press(selector, 'Enter');
    for (const blocked of [false,true]) {
      if (blocked) {
        await page.addInitScript(() => {
          Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError');}});
        });
        await page.reload();
        await page.waitForFunction(() => !!window.__game);
      }
      await t.game('act','setDate',issue);
      await page.evaluate(android => document.documentElement.classList.toggle('android',android),touch);
      if (blocked) {
        await page.addStyleTag({content:'html:root{--safe-left:29px;--safe-right:9px}'});
        t.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--safe-left').trim()),
          '29px','asymmetric insets active');
        t.expect(await page.isVisible('#cover-wire-banner'), 'storage notice');
      }
      for (const theme of ['daylight','night_lamp']) for (const largePrint of [false,true]) {
        await t.game('act','setPrefs',{theme,largePrint});
        const tag = [blocked?'warning':'fresh',theme,largePrint?'large':'normal'].join('-');
        const fallback = await page.addStyleTag({content:'#cover-almanac{font-family:system-ui}'});
        for (const [w,h] of [[320,568],[568,320],[640,360],[1280,800]]) {
          await measure(t,tag+'-fallback-'+w,w,h,false);
        }
        await fallback.evaluate(el => el.remove());
        for (const [w,h] of sizes) {
          await measure(t,tag+'-'+w,w,h,w===320 || (!blocked && !largePrint && [356,390,640,1280].includes(w)));
        }
        const zoom = await page.addStyleTag({content:'html{--fs:2!important}'});
        await measure(t,tag+'-double-text',1280,800,false);
        await zoom.evaluate(el => el.remove());
        await measure(t,tag+'-return',320,568,false);
      }
      await press('#chip-relaxed');
      await press('#chip-relaxed');
      await press('#cover-primary-cta');
      await t.waitIdle();
      const s = await t.state();
      t.log(JSON.stringify({tier:s.tier,date:s.dateKey,armed:s.firstMoveArmed,running:s.timerRunning}));
      t.equal([s.tier,s.dateKey,s.firstMoveArmed,s.timerRunning],['easy',issue,false,false],'dated Easy waits for input');
      await t.shot(blocked?'warning-desk':'desk');
      const cell = s.grid.indexOf(0);
      await t.game('act','placeDigit',{cell,digit:1});
      t.equal((await t.state()).grid[cell],1,'first stamp');
      await t.game('scene','cover');
      await measure(t,blocked?'warning-back':'back',320,568,true);
    }
  }
}];