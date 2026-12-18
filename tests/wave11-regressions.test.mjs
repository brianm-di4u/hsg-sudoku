// Wave-11 empirical regression gate covering all Round 4 / Wave 7 fixes:
// W6-S4-01 (desk-folio isolation, ::before z-index, zero bounce bleed on #desk-controls),
// W6-S4-07 (1024x600 Cover Grenze Gotisch >=24px + scrollHeight=600, 320x568 'Conflict-First' single line),
// W6-S2-01 (Move-0 whisper on 1024x600, 768x1024, 844x390, hides after first ink),
// W6-S2-07 (#keepsake-share-copy inline 'Copied ✓' at 320x568, #ui-toast hidden, buttons >=44px unclipped),
// W6-S1-01 (Proofread 'Keep Working' no mid-word/orphan wrap),
// W6-S1-02 (compact Classic Keepsake certificate last <dd> borderRightWidth === '0px'),
// W6-S4-06 (Scrapbook 'Legends' chip content-sized single-line >=44px at 390px Android),
// W6-P-N01 (320x568 hosted Vein solved tray shows #keepsake-seals-row 'Alpha Fault 9/9' at scrollTop=0),
// W6-P-N04 (414x896 Android header shows 'Dec 12 · Easy'),
// W6-S1-04 (Cover/Keepsake icons visible at 320px hosted .has-scores & .cover-link-btn text-decoration: none).

import { solveMvr } from '../src/core/transforms.js';

const FIXED_DATE = '2026-12-12';
const HEADER = { channel: 'hsg-scores-v1', game: 'sudoku' };

async function triggerProofreadError(t) {
  const move = await t.page.evaluate(() => {
    const st = window.__game.getState();
    for (let i = 0; i < 81; i++) {
      if ((st.givens[i] | 0) !== 0 || (st.grid[i] | 0) !== 0) continue;
      const r = Math.floor(i / 9), c = i % 9, br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      const used = new Set();
      for (let k = 0; k < 9; k++) {
        used.add(st.grid[r * 9 + k] | 0);
        used.add(st.grid[k * 9 + c] | 0);
        used.add(st.grid[(br + Math.floor(k / 3)) * 9 + (bc + (k % 3))] | 0);
      }
      const legal = [];
      for (let d = 1; d <= 9; d++) if (!used.has(d)) legal.push(d);
      if (legal.length >= 2) return { cell: i, d1: legal[0], d2: legal[1] };
    }
    return null;
  });
  t.expect(move !== null, 'found cell with >=2 legal candidates');
  await t.game('act', 'selectCell', { cell: move.cell, source: 'user', toggleDeselect: false });
  await t.game('act', 'placeDigit', { cell: move.cell, digit: move.d1 });
  let pr = await t.game('act', 'proofread');
  if (pr.clean) {
    await t.game('act', 'dismissConsult');
    await t.game('act', 'undo');
    await t.game('act', 'placeDigit', { cell: move.cell, digit: move.d2 });
    pr = await t.game('act', 'proofread');
  }
  await t.waitIdle();
  return pr;
}

export const tests = [
  {
    name: 'W11-01 (W6-S4-01 / W6-S4-07): folio isolation & bounce layer, Cover masthead >=24px at 1024x600 & single-line Conflict-First at 320x568',
    viewports: ['desktop'],
    async run(t) {
      await t.page.setViewportSize({ width: 1024, height: 600 });
      await t.game('scene', 'cover');
      await t.waitIdle();
      const cov1024 = await t.page.evaluate(() => {
        const title = document.querySelector('.masthead-title');
        const cs = title ? getComputedStyle(title) : null;
        return {
          fontFamily: cs?.fontFamily || '',
          fontSize: cs ? parseFloat(cs.fontSize) : 0,
          scrollH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
        };
      });
      t.expect(/Grenze Gotisch/i.test(cov1024.fontFamily), `1024x600 Cover preserves Grenze Gotisch (got ${cov1024.fontFamily})`);
      t.expect(cov1024.fontSize >= 24, `1024x600 Cover masthead >=24px (got ${cov1024.fontSize})`);
      t.equal(cov1024.scrollH, 600, '1024x600 Cover scrollHeight === 600');
      await t.shot('W11-1024x600-cover');

      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.waitIdle();
      const cf = await t.page.evaluate(() => {
        const el = document.getElementById('cover-defaults');
        const span = el?.querySelector('.nw');
        if (!span) return { found: false };
        const range = document.createRange();
        range.selectNodeContents(span);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        const tops = [...new Set(rects.map((r) => Math.round(r.top)))];
        return { found: true, text: span.textContent, rectCount: rects.length, tops };
      });
      t.equal(cf.found, true, '320x568 Cover wraps Conflict-First in .nw');
      t.equal(cf.text, 'Conflict-First', '320x568 Cover literal ASCII Conflict-First');
      t.equal(cf.tops?.length, 1, `320x568 Cover Conflict-First stays on one line (tops=${JSON.stringify(cf.tops)})`);
      await t.shot('W11-320x568-cover');

      for (const vp of [{ w: 320, h: 568 }, { w: 390, h: 844 }]) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: FIXED_DATE });
        for (const theme of ['daylight', 'night_lamp']) {
          await t.game('act', 'setTheme', theme);
          await t.waitIdle();
          const layer = await t.page.evaluate(() => {
            const folio = document.querySelector('.desk-folio');
            const body = document.querySelector('.desk-body');
            const ctrl = document.getElementById('desk-controls');
            const fcs = folio ? getComputedStyle(folio) : null;
            const bcs = body ? getComputedStyle(body) : null;
            const pcs = folio ? getComputedStyle(folio, '::before') : null;
            const cr = ctrl?.getBoundingClientRect();
            const midPt = cr ? document.elementFromPoint(cr.left + 8, cr.top + cr.height / 2) : null;
            return {
              bp: document.documentElement.dataset.bp,
              art: document.documentElement.dataset.art,
              isolation: fcs?.isolation,
              bodyPos: bcs?.position,
              bodyZ: bcs?.zIndex,
              beforeZ: pcs?.zIndex,
              ctrlOwned: Boolean(ctrl && midPt && (ctrl === midPt || ctrl.contains(midPt))),
            };
          });
          t.equal(layer.isolation, 'isolate', `${vp.w}x${vp.h} ${theme} .desk-folio isolation:isolate`);
          t.equal(layer.bodyPos, 'relative', `${vp.w}x${vp.h} ${theme} .desk-body position:relative`);
          t.equal(layer.bodyZ, '1', `${vp.w}x${vp.h} ${theme} .desk-body z-index:1`);
          if (layer.art === '1') {
            t.equal(layer.beforeZ, '0', `${vp.w}x${vp.h} ${theme} .desk-folio::before z-index:0`);
          }
          t.equal(layer.ctrlOwned, true, `${vp.w}x${vp.h} ${theme} #desk-controls sits above folio::before`);
          if (vp.w === 320 || theme === 'daylight') {
            await t.shot(`W11-${vp.w}x${vp.h}-desk-${theme}`);
          }
        }
      }
      await t.game('act', 'setTheme', 'daylight');
    },
  },
  {
    name: 'W11-02 (W6-S2-01 / W6-S1-01 / W6-S1-02 / W6-S2-07): Move-0 whisper, Proofread Keep Working wrap, compact Classic dd rule, inline Copy',
    viewports: ['desktop'],
    async run(t) {
      // W6-S2-01: Classic Move-0 whisper on fresh issues at 1024x600, 768x1024, 844x390
      const whisperVps = [
        { w: 1024, h: 600, dateKey: '2026-12-09' },
        { w: 768, h: 1024, dateKey: '2026-12-10' },
        { w: 844, h: 390, dateKey: '2026-12-11' },
      ];
      for (const vp of whisperVps) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: vp.dateKey });
        await t.waitIdle();
        const before = await t.page.evaluate(() => {
          const strip = document.getElementById('whisper-strip');
          const txt = document.getElementById('whisper-strip-text')?.textContent?.trim() || '';
          return { hidden: Boolean(strip?.hidden), txt, firstMoveArmed: window.__game.getState().firstMoveArmed };
        });
        t.equal(before.firstMoveArmed, false, `${vp.w}x${vp.h} starts unarmed`);
        t.equal(before.hidden, false, `${vp.w}x${vp.h} Move-0 whisper visible before first ink`);
        t.expect(before.txt.length > 0, `${vp.w}x${vp.h} Move-0 whisper has text ("${before.txt}")`);
        if (vp.w === 844 && vp.h === 390) await t.shot('W11-844x390-move0-whisper');

        const cell = await t.page.evaluate(() => window.__game.getState().givens.findIndex((v) => !v));
        await t.game('act', 'placeDigit', { cell, digit: 1 });
        await t.waitIdle();
        const after = await t.page.evaluate(() => {
          const strip = document.getElementById('whisper-strip');
          return { hidden: Boolean(strip?.hidden), txt: document.getElementById('whisper-strip-text')?.textContent?.trim() || '' };
        });
        t.expect(after.hidden || !/square|1–9/i.test(after.txt), `${vp.w}x${vp.h} Move-0 whisper clears on first ink (hidden=${after.hidden}, txt="${after.txt}")`);
      }

      // W6-S1-01: Proofread 'Keep Working' no orphan wrap at 1440x960 and 844x390
      for (const vp of [{ w: 1440, h: 960 }, { w: 844, h: 390 }]) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_DATE });
        await t.waitIdle();
        await triggerProofreadError(t);
        const btnInfo = await t.page.evaluate(() => {
          const btns = [...document.querySelectorAll('#consult-actions button')];
          const kw = btns.find((b) => /Keep Working/i.test(b.textContent || ''));
          if (!kw) return { found: false, labels: btns.map((b) => b.textContent.trim()) };
          const range = document.createRange();
          const walk = document.createTreeWalker(kw, NodeFilter.SHOW_TEXT);
          const tops = [];
          while (walk.nextNode()) {
            const n = walk.currentNode;
            if (!n.textContent.trim()) continue;
            range.selectNodeContents(n);
            for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) tops.push(Math.round(r.top));
          }
          const cs = getComputedStyle(kw);
          return { found: true, text: kw.textContent.trim(), w: Math.round(kw.getBoundingClientRect().width), h: Math.round(kw.getBoundingClientRect().height), overflowWrap: cs.overflowWrap, wordBreak: cs.wordBreak, lines: [...new Set(tops)].length };
        });
        t.equal(btnInfo.found, true, `${vp.w}x${vp.h} Proofread renders Keep Working (${JSON.stringify(btnInfo)})`);
        t.equal(btnInfo.overflowWrap, 'normal', `${vp.w}x${vp.h} Keep Working overflow-wrap:normal`);
        t.equal(btnInfo.wordBreak, 'keep-all', `${vp.w}x${vp.h} Keep Working word-break:keep-all`);
        t.equal(btnInfo.lines, 1, `${vp.w}x${vp.h} Keep Working stays cleanly on 1 line (${JSON.stringify(btnInfo)})`);
      }

      // W6-S1-02: Compact Classic Keepsake certificate at 390x844 (showKsCert true, !isWide)
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();
      await t.page.evaluate(() => window.__game.scene('solved'));
      await t.waitIdle();
      const ddAudit = await t.page.evaluate(() => {
        const cert = document.querySelector('.keepsake-certificate.is-compact');
        const dds = cert ? [...cert.querySelectorAll('.keepsake-ledger-dl dd')] : [];
        const last = dds.at(-1);
        return {
          hasCompact: Boolean(cert && !cert.hidden),
          ddCount: dds.length,
          lastBorderRight: last ? getComputedStyle(last).borderRightWidth : null,
        };
      });
      t.equal(ddAudit.hasCompact, true, '390x844 Classic solved uses visible .keepsake-certificate.is-compact');
      t.equal(ddAudit.lastBorderRight, '0px', `compact Classic certificate last <dd> borderRightWidth === 0px (got ${ddAudit.lastBorderRight})`);

      // W6-S2-07: Inline 'Copied ✓' at 320x568 with #ui-toast hidden
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.waitIdle();
      await t.page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: () => Promise.resolve() },
        });
      });
      await t.page.click('#keepsake-share-btn');
      await t.waitIdle();
      await t.page.click('#keepsake-share-copy');
      await t.page.waitForFunction(() => document.getElementById('keepsake-share-copy')?.textContent?.includes('Copied'), null, { timeout: 3000 });
      const shareAudit = await t.page.evaluate(() => {
        const copy = document.getElementById('keepsake-share-copy');
        const close = document.getElementById('keepsake-share-close');
        const toast = document.getElementById('ui-toast');
        const slip = document.getElementById('keepsake-share-slip');
        const sr = slip?.getBoundingClientRect();
        const cr = copy?.getBoundingClientRect();
        const clr = close?.getBoundingClientRect();
        return {
          copyText: copy?.textContent?.trim() || '',
          toastHidden: Boolean(toast?.hidden),
          copyH: cr?.height || 0,
          closeH: clr?.height || 0,
          copyInside: Boolean(sr && cr && cr.right <= sr.right + 1.5 && cr.bottom <= sr.bottom + 1.5 && cr.left >= sr.left - 1.5),
          closeInside: Boolean(sr && clr && clr.right <= sr.right + 1.5 && clr.bottom <= sr.bottom + 1.5 && clr.left >= sr.left - 1.5),
        };
      });
      t.expect(shareAudit.copyText.includes('Copied ✓'), `320x568 inline copy text shows Copied ✓ (got "${shareAudit.copyText}")`);
      t.equal(shareAudit.toastHidden, true, '320x568 inline copy keeps #ui-toast hidden');
      t.expect(shareAudit.copyH >= 43.5 && shareAudit.closeH >= 43.5, `320x568 share buttons >=44px (${shareAudit.copyH}, ${shareAudit.closeH})`);
      t.expect(shareAudit.copyInside && shareAudit.closeInside, '320x568 share buttons unclipped inside slip');
      await t.shot('W11-320x568-share-copied');
    },
  },
  {
    name: 'W11-03 (W6-S4-06 / W6-P-N04): Scrapbook Legends chip content-sized >=44px at 390px Android & 414x896 header dateline',
    viewports: ['mobile'],
    async run(t) {
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.page.evaluate(() => document.documentElement.classList.add('android'));
      await t.game('scene', 'scrapbook');
      await t.waitIdle();
      const chipAudit = await t.page.evaluate(() => {
        const chips = [...document.querySelectorAll('.chip-filter')];
        return chips.map((c) => {
          const r = c.getBoundingClientRect();
          const cs = getComputedStyle(c);
          return { text: c.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), flexGrow: cs.flexGrow, flexShrink: cs.flexShrink, whiteSpace: cs.whiteSpace };
        });
      });
      const legends = chipAudit.find((c) => /Legends/i.test(c.text));
      t.expect(Boolean(legends), `Scrapbook has Legends chip (${JSON.stringify(chipAudit)})`);
      t.equal(legends.flexGrow, '0', 'Legends chip flex-grow:0');
      t.equal(legends.flexShrink, '0', 'Legends chip flex-shrink:0');
      t.equal(legends.whiteSpace, 'nowrap', 'Legends chip single-line nowrap');
      t.expect(legends.w >= 44 && legends.h >= 44, `Legends chip >=44px (${JSON.stringify(legends)})`);
      t.expect(legends.w <= 120, `Legends chip not stretched across row (${legends.w}px)`);
      await t.shot('W11-390x844-scrapbook-chips');

      await t.page.setViewportSize({ width: 414, height: 896 });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();
      const dl = await t.page.evaluate(() => document.getElementById('hdr-edition-l2')?.textContent?.trim() || '');
      t.equal(dl, 'Dec 12 · Easy', `414x896 Android header shows Dec 12 · Easy (got "${dl}")`);
      await t.page.evaluate(() => document.documentElement.classList.remove('android'));
    },
  },
  {
    name: 'W11-04 (W6-P-N01 / W6-S1-04): 320x568 hosted Cover/Keepsake icons & Vein solved tray shows Alpha Fault 9/9 at scrollTop=0',
    viewports: ['mobile'],
    reducedMotion: true,
    initScript: () => {
      window.pressClock = new Date(2026, 11, 12, 12, 0, 0).getTime();
      Date.now = () => window.pressClock;
    },
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      const child = page.url();
      const parent = new URL('/mock-w10', child).href;
      await page.route(parent, (route) => route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}iframe{width:100vw;height:100vh;display:block;border:0}</style><iframe src="${child}"></iframe>`,
      }));
      await page.goto(parent);
      const game = page.frames()[1];
      await game.waitForFunction(() => !!window.__game && window.__game.isIdle());
      await game.evaluate(() => document.documentElement.classList.add('android'));
      await page.evaluate((data) => frames[0].postMessage(data, location.origin), { ...HEADER, type: 'ready' });
      await game.waitForSelector('#cover-scores:visible');

      const covIcons = await game.evaluate(() => {
        const nav = document.querySelector('.cover-links');
        const btns = [...document.querySelectorAll('.cover-link-btn')].filter((b) => !b.hidden);
        return {
          hasScores: Boolean(nav?.classList.contains('has-scores')),
          items: btns.map((b) => {
            const ic = b.querySelector('.icon');
            const cs = getComputedStyle(b);
            return { id: b.id, iconDisplay: ic ? getComputedStyle(ic).display : 'missing', textDec: cs.textDecorationLine };
          }),
        };
      });
      t.equal(covIcons.hasScores, true, 'hosted Cover has .has-scores');
      for (const it of covIcons.items) {
        t.expect(it.iconDisplay !== 'none' && it.iconDisplay !== 'missing', `${it.id} icon visible at 320px (${it.iconDisplay})`);
        t.equal(it.textDec, 'none', `${it.id} text-decoration-line:none`);
      }
      await t.shot('W11-320x568-hosted-cover-icons');

      // Start Vein Easy daily via real Editions UI so s.playerIssue === true (src/core/state.js:715)
      await game.tap('#cover-link-editions');
      await game.waitForSelector('#ed-mode-vein:visible');
      await game.tap('#ed-mode-vein');
      await game.waitForSelector('#ed-daily-tiers button:visible');
      await game.tap('#ed-daily-tiers button:first-child');
      await game.waitForSelector('.grid-cell:visible');
      await game.waitForFunction(() => window.__game.isIdle());
      const start = await game.evaluate(() => window.__game.getState());
      t.equal(start.mode, 'vein', 'real UI opened Thermal Vein mode');
      t.equal(start.tier, 'easy', 'real UI opened Easy tier');
      const sol = solveMvr(start.givens, start.mode);
      const empties = start.grid.flatMap((v, i) => (v ? [] : [i]));
      for (let idx = 0; idx < empties.length; idx++) {
        const i = empties[idx];
        if (idx === 1) await game.evaluate(() => { window.pressClock += 3000; });
        if ((await game.evaluate(() => window.__game.getState().selectedCell)) !== i) {
          await game.tap(`.grid-cell[data-cell="${i}"]`);
        }
        await game.tap(`#desk-controls [data-digit="${sol[i]}"]`);
      }
      const post = await game.evaluate(() => {
        const st = window.__game.getState();
        const ks = document.getElementById('keepsake-score');
        return { solved: st.solved, blanks: st.grid.filter((v) => !v).length, ksHidden: ks?.hidden, lc: st.lastCompletion, trHidden: document.getElementById('keepsake-tray')?.hidden, rows: document.getElementById('keepsake-seals-row')?.textContent };
      });
      t.log('W11-04 post-solve', JSON.stringify(post));
      await game.waitForSelector('#keepsake-score:visible', { timeout: 6000 });
      await game.waitForFunction(() => window.__game.isIdle());

      const tray = await game.evaluate(() => {
        const tr = document.getElementById('keepsake-tray');
        const row = document.getElementById('keepsake-seals-row');
        const trRect = tr?.getBoundingClientRect();
        const rRect = row?.getBoundingClientRect();
        const btns = [...document.querySelectorAll('#keepsake-beat3-row button')].filter((b) => !b.hidden);
        const btnMetrics = btns.map((b) => {
          const ic = b.querySelector('.icon');
          return { id: b.id, h: Math.round(b.getBoundingClientRect().height), iconDisplay: ic ? getComputedStyle(ic).display : 'missing' };
        });
        return {
          scrollTop: tr?.scrollTop ?? -1,
          rowText: row?.textContent?.trim() || '',
          rowVisibleAtTop: Boolean(trRect && rRect && rRect.top >= trRect.top - 1.5 && rRect.bottom <= trRect.bottom + 1.5),
          btnMetrics,
        };
      });
      t.equal(tray.scrollTop, 0, '320x568 hosted Vein tray starts at scrollTop=0');
      t.expect(/Alpha Fault\s*9\/9/i.test(tray.rowText), `320x568 hosted Vein seals row shows Alpha Fault 9/9 (got "${tray.rowText}")`);
      t.equal(tray.rowVisibleAtTop, true, `320x568 hosted Vein #keepsake-seals-row visible without scrolling (${JSON.stringify(tray)})`);
      for (const b of tray.btnMetrics) {
        t.expect(b.h >= 44, `${b.id} height >=44px (${b.h})`);
        t.expect(b.iconDisplay !== 'none' && b.iconDisplay !== 'missing', `${b.id} icon visible (${b.iconDisplay})`);
      }
      await t.shot('W11-320x568-hosted-vein-solved');
    },
  },
];
