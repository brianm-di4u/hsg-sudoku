import { HOUSES, M_ALPHA_BRIDGES, M_ALPHA_CELLS_SORTED, PEERS_VEIN } from '../src/core/houses.js';
import { findNextStep } from '../src/core/human-solver.js';
import { ALPHA_BRIDGES } from '../src/ui/broadsheet-ui.js';

function paperProof(t, pair, dashes, dots) {
  for (const [ruledOut, toRemove] of [[dashes, dots], [dots, dashes], [[], []]]) {
    const excluded = new Uint16Array(81);
    for (const cell of ruledOut) excluded[cell] = 256;
    const step = findNextStep(new Uint8Array(81), 'vein', excluded);
    t.equal(step?.eliminations.map(e => [e.cell, e.mask]) ?? [], toRemove.map(c => [c, 256]), 'only the other seven lose 9');
    t.equal(step?.proofCells ?? [], ruledOut.length ? pair : [], 'protected pair, no deduction without confinement');
  }
}

function describeDiagram() {
  const dg = document.getElementById('field-note-diagram');
  const mark = key => Array.from(dg.children).flatMap((el, i) => el.textContent === key ? [i] : []);
  const luminance = css => css.match(/\d+/g).slice(0, 3).reduce((sum, c, i) => {
    const s = c / 255;
    return sum + [.2126, .7152, .0722][i] * (s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4);
  }, 0);
  const contrast = node => {
    if (!node) return 0;
    let bg = node;
    while (bg.parentElement && getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)') bg = bg.parentElement;
    const a = luminance(getComputedStyle(node).color), b = luminance(getComputedStyle(bg).backgroundColor);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  };
  const buttons = Array.from(document.querySelectorAll('.bridge-btn'));
  const rect = dg.getBoundingClientRect();
  return {
    focus: document.activeElement?.dataset.bridge,
    selected: buttons.filter(b => b.ariaPressed === 'true').map(b => b.dataset.bridge),
    size: [rect.width, rect.height].map(Math.round),
    fits: dg.closest('section').scrollWidth <= dg.closest('section').clientWidth &&
      buttons.every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44 && b.scrollWidth <= b.clientWidth),
    contrast: ['.is-line', '.is-vein', '.is-bridge', '#field-note-caption', '#bridge-key'].map(sel => contrast(document.querySelector(sel))),
    caption: document.getElementById('field-note-caption').textContent,
    pair: mark('+'), dashes: mark('–'), dots: mark('•'),
  };
}

const saved = () => {
  const state = window.__game.getState();
  const { puzzleInstanceId, grid, manualNotes, elapsedMs, cleanInkEligible, attemptFlags, undoDepth, redoDepth } = state;
  const slots = JSON.parse(localStorage.getItem('hsg-sudoku:save:v1')).slots;
  return { puzzleInstanceId, grid, manualNotes, elapsedMs, cleanInkEligible, attemptFlags, undoDepth, redoDepth, slots };
};

export const tests = [{
  name: 'Alpha Fault Field Note keeps both shared squares through all three paper proofs',
  reducedMotion: true,
  async run(t) {
    const p = t.page, mobile = t.viewport === 'mobile';
    if (mobile) {
      await p.setViewportSize({ width: 320, height: 568 });
      await t.game('backGuard', { android: true });
    }
    const use = (selector, method) => {
      const el = p.locator(selector);
      return method === 'keyboard' ? el.press('Enter') : method === 'touch' ? el.tap() : el.click();
    };
    for (const style of ['daylight', 'night_lamp', 'grayscale', 'forced-light', 'forced-dark']) {
      const forced = style.startsWith('forced');
      await p.emulateMedia({ forcedColors: forced ? 'active' : 'none', colorScheme: style === 'forced-dark' ? 'dark' : 'light' });
      await p.evaluate(gray => { document.documentElement.style.filter = gray ? 'grayscale(1)' : ''; }, style === 'grayscale');
      const intro = style === 'night_lamp' || style === 'forced-dark';
      await t.game('act', 'setPrefs', { theme: intro ? 'night_lamp' : 'daylight', largePrint: intro });
      const board = await t.game('newGame', { intro, mode: 'vein', tier: 'easy', dateKey: '2026-12-12' });
      const cell = board.grid.findIndex((n, i) => !n && !board.manualNotes[i]);
      const digit = Array.from({ length: 9 }, (_, i) => i + 1).find(d => !PEERS_VEIN[cell].some(c => board.grid[c] === d));
      t.expect((await t.game('act', 'toggleNote', { cell, digit })).ok, 'fixture has a real pencil mark');
      t.equal(board.isIntroSeed, intro, 'Primer or Daily Vein');
      await t.game('act', 'pause', { instant: true });
      const before = await p.evaluate(saved);
      const pointer = mobile ? 'touch' : 'mouse';
      await use('#pause-btn-editions', pointer);
      await use('#ed-bridges-link', mobile ? pointer : 'keyboard');
      t.expect(await p.locator('.bridge-btn[aria-pressed="true"]').evaluate(b => b === document.activeElement), 'active bridge gets focus');
      const ax = await p.context().newCDPSession(p);
      for (const { id, kind, unitIndex, houseIndex, cells } of M_ALPHA_BRIDGES) {
        const label = (kind === 'row' ? 'Row ' : 'Column ') + (unitIndex + 1);
        const line = [...HOUSES[houseIndex].cells].filter(i => !cells.includes(i));
        const vein = [...M_ALPHA_CELLS_SORTED].filter(i => !cells.includes(i));
        for (const method of [pointer, 'keyboard']) {
          await use('[data-bridge="' + id + '"]', method);
          const d = await p.evaluate(describeDiagram);
          t.equal(d.selected, [id], 'one selector pressed');
          if (method === 'keyboard') t.equal(d.focus, id, 'pressed bridge retains keyboard focus');
          t.equal(d.caption, ALPHA_BRIDGES[id].caption, 'original caption');
          t.equal([d.pair, d.dashes, d.dots], [cells, line, vein], 'pair and two exclusive sets match the houses');
          t.equal(d.size, [198, 198], 'single square plate');
          t.expect(d.fits && d.contrast.every(c => c >= 4.5), 'legible marks, text and controls ' + JSON.stringify(d));
          const nodes = (await ax.send('Accessibility.getFullAXTree')).nodes;
          const image = nodes.find(n => n.role?.value === 'image' && n.name?.value === label + ' and the Thermal Vein');
          const desc = image?.description?.value || '';
          t.expect(desc.includes(d.caption) && desc.includes('Keep both shared squares') && desc.includes('Seven dashes mark the rest of ' + label) &&
            desc.includes('Seven dots mark the rest of the Vein') && /line allows 9 only in the pair, cross out 9 at the dots/.test(desc) &&
            /Vein allows 9 only in the pair, cross out 9 at the dashes/.test(desc) && desc.includes('third possible square for 9, erase nothing'), 'text alternative follows selection ' + desc);
          t.log(style, method, id, JSON.stringify(d), desc);
          if (!image) throw new Error('Missing named accessible Field Note image for ' + label);
          paperProof(t, d.pair, d.dashes, d.dots);
        }
        await p.locator('#field-note-diagram').evaluate(el => el.scrollIntoView({ block: 'start' }));
        await t.shot('bridge-' + style + '-' + id);
      }
      await ax.detach();
      await use('#btn-close-pressroom', pointer);
      t.equal(await p.evaluate(saved), before, 'closed to same live and saved draft, clock, eligibility and history');
      t.expect((await t.state()).paused, 'pause is preserved');
      await t.game('act', 'resume');
    }
  },
}, {
  name: 'The first unlocked article opens the same optional Field Note',
  reducedMotion: true,
  async run(t) {
    await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' });
    await t.game('act', 'triggerVictory');
    await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
    await t.game('act', 'animAt', null);
    await t.page.click('#keepsake-clipping-btn');
    const link = t.page.locator('#scrapbook-reader [data-act="openBridges"]');
    t.equal(await link.count(), 1, 'unlocked first article has a single link');
    if (await link.count()) {
      await link.press('Enter');
      t.expect(await t.page.locator('#field-note-diagram').isVisible(), 'article opens the diagram');
      t.expect((await t.state()).solved, 'inspection keeps result');
    }
  },
}];
