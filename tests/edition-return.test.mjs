import { PEERS_CLASSIC } from '../src/core/houses.js';
const today = '2026-12-13';
function snapshot({ puzzleInstanceId, slots, grid, manualNotes, undoDepth, redoDepth, elapsedMs }) {
  return { puzzleInstanceId, slots, grid, manualNotes, undoDepth, redoDepth, elapsedMs };
}
function inspect(selector) {
  const body = document.querySelector('#drawer-editions .drawer-body');
  const bounds = body.getBoundingClientRect();
  const rect = el => {
    const { x, y, width, height, right, bottom } = el.getBoundingClientRect();
    return { x, y, width, height, inside: x >= bounds.left && right <= bounds.right && y >= bounds.top && bottom <= bounds.bottom && height > 0 };
  };
  const get = suffix => document.querySelector('#editions-confirm-' + suffix);
  const target = document.querySelector(selector), keep = get('keep');
  return { scroll: body.scrollTop, focus: document.activeElement.id || document.activeElement.textContent.slice(0, 30),
    restored: target === document.activeElement, target: rect(target), question: rect(get('text')), text: get('text').textContent,
    keep: rect(keep), go: rect(get('go')), label: keep.textContent, description: keep.getAttribute('aria-describedby') };
}

export const tests = ['primer', 'vein', 'fresh', 'daily', 'prior'].map(kind => ({
  name: 'Edition replacement returns to the visible ' + kind + ' choice',
  reducedMotion: true,
  async run(t) {
    const p = t.page, mobile = t.viewport === 'mobile', free = !['daily','prior'].includes(kind);
    const selector = kind === 'primer' ? '#ed-intro-alpha-btn' : free ? '#ed-free-tiers button:first-child' : '#ed-daily-tiers button:nth-child(2)';
    const use = (sel, keyboard = false) => keyboard ? p.locator(sel).press('Enter') : mobile ? p.tap(sel) : p.click(sel);
    const read = async phase => {
      const r = await p.evaluate(inspect, selector);
      t.log(phase, JSON.stringify(r));
      return r;
    };
    if (mobile) {
      await p.setViewportSize({width:320,height:568});
      await t.game('backGuard', {android:true});
    }
    await t.game('act','setDate',today);
    const s = await t.game('newGame', {free, mode:'classic', tier:'easy', dateKey:kind === 'prior' ? '2026-12-12' : today});
    const cell = s.grid.findIndex((value,i) => !value && !PEERS_CLASSIC[i].some(peer => s.grid[peer] === 9));
    if (!(await t.game('act','toggleNote',{cell,digit:9})).ok) throw Error('Expected a legal 9 for the draft');
    await t.game('act','pause',{instant:true});
    await use('#pause-btn-editions');
    if (kind === 'vein') await use('#ed-mode-vein');
    const before = snapshot(await t.state());
    t.expect(before.undoDepth === 1 && before.manualNotes[cell] === 256, 'visible work');
    t.log('original', JSON.stringify(before));
    const drawer = p.locator('#drawer-editions .drawer-body');
    const bottom = () => drawer.evaluate(el => el.scrollTop = el.scrollHeight);
    await bottom();
    await read('bottom');
    await t.shot(kind + '-before');
    for (const way of ['Escape','Keep',...(mobile && kind === 'daily' ? ['Back'] : []),'Start']) {
      const key = way === 'Escape' || (!mobile && way === 'Start');
      if (kind === 'vein' && way === 'Keep') {
        await use('#ed-intro-alpha-btn');
        await bottom();
        const scroll = await drawer.evaluate(el => el.scrollTop);
        await t.game('act','setDate',today);
        t.equal(await drawer.evaluate(el => el.scrollTop), scroll, 'refresh leaves inspection alone');
      }
      await use(selector, key);
      const r = await read(way);
      t.expect(r.focus === 'editions-confirm-keep' && r.description === 'editions-confirm-text' &&
        r.label.startsWith('Keep') && r.text.includes('?') && r.question.inside, 'safe described choice in view');
      t.expect([r.keep,r.go].every(a => a.inside && a.width >= 44 && a.height >= 44), 'both choices visible and reachable');
      t.equal(snapshot(await t.state()), before, 'no replacement on request');
      if (way === 'Escape') await t.shot(kind + '-decision');
      if (way === 'Start') {
        await use('#editions-confirm-go', key);
        break;
      }
      if (way === 'Escape') await p.keyboard.press('Escape');
      if (way === 'Keep') await use('#editions-confirm-keep');
      if (way === 'Back') {
        await p.waitForFunction(() => window.__game.backGuard().armed);
        await p.evaluate(() => history.back());
        await p.waitForFunction(() => window.__game.backGuard().caught);
      }
      const ret = await read('returned');
      if (way === 'Escape') await t.shot(kind + '-return');
      t.expect(ret.restored && ret.target.inside && !ret.question.inside, 'visible opener restored');
      await t.game('act','setDate',today);
      t.expect((await read('refresh')).restored, 'ordinary redraw retains keyboard focus');
      const after = await t.state();
      t.equal(snapshot(after), before, 'history intact');
      t.equal(after.pendingConfirmation, null, 'no stale request');
    }
    const end = await t.state();
    t.log('accepted', JSON.stringify(snapshot(end)));
    t.expect(!end.drawerOpen && !end.pendingConfirmation && end.puzzleInstanceId !== before.puzzleInstanceId && end.undoDepth === 0, 'one fresh sheet');
    if (kind === 'primer') t.expect(end.isIntroSeed, 'Primer');
    else if (free) t.equal(end.puzzleInstanceId, kind === 'vein' ? 'free:vein:easy:1' : 'free:classic:easy:2', 'advanced once');
    else t.equal([end.dateKey,end.tier],[today,'medium'],'requested Daily');
  },
}));
