// Wave-7 empirical regression gate covering CD-WF6-25..CD-WF6-30:
// W6-S4-02 (opacity-composited muted slider contrast + aria-checked), W6-S4-01/W6-S1-03 (disabled flat keys + Midnight Slate Night chrome),
// W6-S5-01/W6-S1-05/W6-S4-08 (tall mobile 390x740 & 390x844 zero-scroll zero-shift + compact keepsake + 320x568 Clean Ink),
// W6-S4-05 (mobile_landscape toast rail dock + 640x360 Vein count), W6-S2-01..05/W6-S5-10/W6-P-N03,
// W6-S6-01/W6-S6-02 (resize tabletop sync, mobile_landscape 0 B tabletop, openDirectToDesk 0 B cover, Night Lamp direct cover engraving).

const FIXED_DATE = '2026-12-04';

export const tests = [
  {
    name: 'W6-S4-02 / W6-S4-01 / W6-S1-03: Opacity-composited muted slider WCAG contrast, recessed disabled keys & Midnight Slate Night chrome',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_DATE });
      await t.waitIdle();

      for (const theme of ['daylight', 'night_lamp']) {
        await t.game('act', 'setTheme', theme);
        await t.game('act', 'setPrefs', { musicEnabled: false });
        await t.waitIdle();

        // Check disabled Undo keycap has border-image: none (no glossy 3D brass rim on disabled state)
        const keyAudit = await t.page.evaluate(() => {
          const undo = document.querySelector('[data-ctrl="undo"]');
          const cs = undo ? getComputedStyle(undo) : null;
          return {
            disabled: Boolean(undo?.disabled || undo?.getAttribute('aria-disabled') === 'true'),
            borderImageSource: cs ? cs.borderImageSource : '',
            filter: cs ? cs.filter : '',
          };
        });
        t.equal(keyAudit.disabled, true, `${theme}: Undo starts disabled on fresh board`);
        t.equal(keyAudit.borderImageSource, 'none', `${theme} W6-S4-01: disabled action keycap clears 3D border-image`);

        // Open Pressroom -> inspect muted Music slider contrast (including effective opacity compositing!)
        await t.page.click('#btn-menu');
        await t.waitForStable(1500);

        const sliderAudit = await t.page.evaluate(() => {
          const parseRgb = (s) => {
            const m = String(s || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null;
          };
          const blend = (fg, bg, a) => [
            fg[0] * a + bg[0] * (1 - a),
            fg[1] * a + bg[1] * (1 - a),
            fg[2] * a + bg[2] * (1 - a),
          ];
          const relLum = (rgb) => {
            const ch = rgb.slice(0, 3).map((v) => {
              const c = v / 255;
              return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
          };
          const cr = (a, b) => {
            const l1 = relLum(a), l2 = relLum(b);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          };
          const effOpacity = (el) => {
            let op = 1;
            for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
              op *= parseFloat(getComputedStyle(n).opacity || '1');
            }
            return op;
          };
          const findOpaqueBg = (el) => {
            for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
              const bg = parseRgb(getComputedStyle(n).backgroundColor);
              if (bg && bg[3] >= 0.95) return bg;
            }
            return [243, 233, 210, 1];
          };

          const wrap = document.querySelector('.pica-slider-wrap[data-muted="true"]');
          const val = wrap?.querySelector('.pica-val');
          const inp = wrap?.querySelector('input[type="range"]');
          const bg = findOpaqueBg(val || wrap);
          const wrapOp = wrap ? parseFloat(getComputedStyle(wrap).opacity) : 0;
          const valOp = val ? effOpacity(val) : 0;
          const valFg = val ? parseRgb(getComputedStyle(val).color) : null;
          const compValFg = (valFg && bg) ? blend(valFg, bg, valFg[3] * valOp) : null;
          const valCr = (compValFg && bg) ? cr(compValFg, bg) : 0;

          const activeSwitch = document.querySelector('#drawer-pressroom .keycap[aria-checked="true"], #drawer-pressroom .keycap[aria-pressed="true"]');
          const swBg = activeSwitch ? getComputedStyle(activeSwitch).backgroundImage + ' ' + getComputedStyle(activeSwitch).backgroundColor : '';

          return {
            foundMutedWrap: Boolean(wrap),
            wrapOp,
            valOp,
            valCr: Number(valCr.toFixed(2)),
            hasInput: Boolean(inp),
            swBg,
          };
        });

        t.equal(sliderAudit.foundMutedWrap, true, `${theme} W6-S4-02: muted Music slider wrap present`);
        t.expect(sliderAudit.wrapOp >= 0.99, `${theme} W6-S4-02: muted slider wrap keeps opacity=1 (got ${sliderAudit.wrapOp})`);
        t.expect(sliderAudit.valCr >= 4.5, `${theme} W6-S4-02: opacity-composited muted slider .pica-val contrast ${sliderAudit.valCr}:1 >= 4.50:1`);
        if (theme === 'night_lamp') {
          t.equal(/31,\s*46,\s*36|#1F2E24/i.test(sliderAudit.swBg), false, 'W6-S1-03: Night Lamp active chrome never uses Vein emerald #1F2E24');
          t.equal(/56,\s*46,\s*34|#382E22/i.test(sliderAudit.swBg), false, 'W6-S1-03: Night Lamp active chrome never uses flat brown #382E22');
        }
        await t.shot(`w7-pressroom-muted-${theme}`);
        await t.page.click('#btn-close-pressroom');
        await t.waitForStable(1500);
      }
      await t.game('act', 'setTheme', 'daylight');
    },
  },
  {
    name: 'W6-S5-01 / W6-S1-05 / W6-S4-08: Tall mobile (390x740 & 390x844) 0px scroll/shift + compact keepsake & 320x568 Clean Ink',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle();
      for (const vp of [{ w: 390, h: 740 }, { w: 390, h: 844 }]) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_DATE });
        await t.waitIdle();

        const before = await t.page.evaluate(() => ({
          boardTop: document.getElementById('board-well')?.getBoundingClientRect().top || 0,
          ctrlTop: document.getElementById('desk-controls')?.getBoundingClientRect().top || 0,
          ctrlBottom: document.getElementById('desk-controls')?.getBoundingClientRect().bottom || 0,
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
        }));

        await t.game('act', 'hint');
        await t.waitIdle();

        const duringHint = await t.page.evaluate(() => {
          const dock = document.getElementById('consult-dock');
          const dr = dock?.getBoundingClientRect();
          const btn = document.querySelector('#consult-actions button:first-child');
          const br = btn?.getBoundingClientRect();
          return {
            boardTop: document.getElementById('board-well')?.getBoundingClientRect().top || 0,
            ctrlTop: document.getElementById('desk-controls')?.getBoundingClientRect().top || 0,
            ctrlBottom: document.getElementById('desk-controls')?.getBoundingClientRect().bottom || 0,
            dockHidden: Boolean(dock?.hidden),
            actionVisible: Boolean(dr && br && br.height >= 43.5 && br.bottom <= dr.bottom + 2),
            scrollY: document.documentElement.scrollHeight - window.innerHeight,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          };
        });

        t.equal(duringHint.dockHidden, false, `${vp.w}x${vp.h} W6-S5-01: Smart Hint dock visible`);
        t.equal(duringHint.actionVisible, true, `${vp.w}x${vp.h} W6-S5-01: Smart Hint action buttons visible without scrolling dock`);
        t.expect(Math.abs(duringHint.boardTop - before.boardTop) < 0.5,
          `${vp.w}x${vp.h} W6-S5-01: 0.0px board Y-shift on Hint open (${before.boardTop} -> ${duringHint.boardTop})`);
        t.expect(Math.abs(duringHint.ctrlTop - before.ctrlTop) <= 1.5,
          `${vp.w}x${vp.h} W6-S5-01: bottom-anchored #desk-controls stays locked (${before.ctrlTop} -> ${duringHint.ctrlTop})`);
        t.expect(duringHint.scrollY <= 1 && duringHint.overflowX <= 0,
          `${vp.w}x${vp.h} W6-S5-01: 0px scroll with Hint open (sy=${duringHint.scrollY}, ox=${duringHint.overflowX})`);
        t.expect(duringHint.ctrlBottom <= vp.h + 1, `${vp.w}x${vp.h} W6-S5-01: #desk-controls never clips below viewport`);
        await t.shot(`w7-tall-${vp.w}x${vp.h}-hint`);

        await t.game('act', 'dismissConsult');
        await t.game('scene', 'solved');
        await t.waitIdle();
        const solvedTall = await t.page.evaluate(() => {
          const cert = document.getElementById('keepsake-certificate');
          return {
            certHidden: Boolean(cert?.hidden),
            isCompact: Boolean(cert?.classList.contains('is-compact')),
            scrollY: document.documentElement.scrollHeight - window.innerHeight,
          };
        });
        t.expect(solvedTall.scrollY <= 1, `${vp.w}x${vp.h} W6-S1-05: 0px scroll on solved tall mobile`);
        if (vp.h >= 844) {
          t.equal(solvedTall.certHidden, false, `${vp.w}x${vp.h} W6-S1-05: compact keepsake certificate visible on solved tall mobile`);
          t.equal(solvedTall.isCompact, true, `${vp.w}x${vp.h} W6-S1-05: keepsake uses compact horizontal layout`);
          await t.shot(`w7-tall-${vp.w}x${vp.h}-solved`);
        }
      }

      // 320x568 narrow solved ribbon must not clip "Clean Ink"
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.game('scene', 'solved');
      await t.waitIdle();
      const narrowRibbon = await t.page.evaluate(() => {
        const seal = document.getElementById('solved-ribbon-seal');
        return {
          text: seal?.textContent?.trim() || '',
          clipped: seal ? (seal.scrollWidth > seal.clientWidth + 2) : true,
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
        };
      });
      t.expect(/Clean Ink/i.test(narrowRibbon.text), `320x568 W6-S4-08: ribbon shows Clean Ink ("${narrowRibbon.text}")`);
      t.equal(narrowRibbon.clipped, false, '320x568 W6-S4-08: Clean Ink seal never clips horizontally');
      t.expect(narrowRibbon.scrollY <= 1, '320x568 W6-S4-08: 0px scroll');
      await t.shot('w7-320x568-solved-ribbon');

      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
    },
  },
  {
    name: 'W6-S4-05 / W6-S5-10 / W6-S2-01..05 / W6-P-N03: Landscape toast rail dock, clamped arrows, desktop Hint stability & Auto-Check',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      // 1. 640x360 mobile_landscape: toast docked inside control rail, never covering board, Vein count visible
      await t.page.setViewportSize({ width: 640, height: 360 });
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_DATE });
      await t.waitIdle();
      const landCheck = await t.page.evaluate(() => {
        const toast = document.getElementById('ui-toast');
        if (toast) { toast.textContent = 'Notes mode on'; toast.hidden = false; }
        const tr = toast?.getBoundingClientRect();
        const br = document.getElementById('board-well')?.getBoundingClientRect();
        const veinCount = document.getElementById('land-vein-count');
        return {
          toastLeft: tr ? tr.left : 0,
          boardRight: br ? br.right : 999,
          veinHidden: Boolean(veinCount?.hidden),
          veinText: veinCount?.textContent?.trim() || '',
        };
      });
      t.expect(landCheck.toastLeft >= landCheck.boardRight - 2,
        `640x360 W6-S4-05: #ui-toast docks inside control rail (${landCheck.toastLeft} >= ${landCheck.boardRight})`);
      t.equal(landCheck.veinHidden, false, '640x360 W6-S4-05: #land-vein-count stays visible');
      await t.shot('w7-640x360-landscape-toast');

      // 2. Desktop: Arrow keys clamp at 0..8 without wrap (W6-S5-10) + Hint does not collapse on cell click (W6-S2-05)
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.game('newGame', { mode: 'classic', tier: 'medium', dateKey: FIXED_DATE });
      await t.waitIdle();

      await t.game('act', 'selectCell', { cell: 0, source: 'user', toggleDeselect: false });
      await t.page.keyboard.press('ArrowLeft');
      t.equal((await t.state()).selectedCell, 0, 'W6-S5-10: ArrowLeft at col 0 clamps (does not wrap to col 8)');
      await t.page.keyboard.press('ArrowUp');
      t.equal((await t.state()).selectedCell, 0, 'W6-S5-10: ArrowUp at row 0 clamps (does not wrap to row 8)');

      await t.game('act', 'hint');
      await t.waitIdle();
      // Click an unrelated cell on desktop right_rail -> Hint dock MUST stay visible (never collapse to HINT_INSPECT_B)
      await t.page.click('#grid-overlay [data-cell="80"]');
      await t.waitIdle();
      const desktopHintStillOpen = await t.page.evaluate(() => !document.getElementById('consult-dock')?.hidden);
      t.equal(desktopHintStillOpen, true, 'W6-S2-05: Desktop right_rail Hint stays visible across benign cell tap');
      await t.game('act', 'dismissConsult');

      // 3. W6-P-N03: confirmAutoCheck from Pure Newsprint exits Pure Newsprint and enables Auto-Check
      await t.game('act', 'setPrefs', { pureNewsprint: true, autoCheck: false });
      await t.game('scene', 'settings');
      await t.waitForStable(1500);
      await t.page.click('[data-act="requestAutoCheck"]');
      const confirmVisible = await t.page.evaluate(() => !document.getElementById('preview-autocheck-slip')?.hidden);
      t.equal(confirmVisible, true, 'W6-P-N03: Auto-Check confirmation opens when Pure Newsprint is active');
      await t.page.click('[data-act="confirmAutoCheck"]');
      await t.waitIdle();
      const afterConfirm = await t.state();
      t.equal(afterConfirm.prefs.pureNewsprint, false, 'W6-P-N03: confirmAutoCheck clears pureNewsprint');
      t.equal(afterConfirm.prefs.autoCheck, true, 'W6-P-N03: confirmAutoCheck enables autoCheck');
      await t.game('act', 'closeDrawer');
    },
  },
  {
    name: 'W6-S6-01: Resize crossing 768px boundary mounts/hides veranda-table & mobile_landscape loads 0 B tabletop',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      const reqs = [];
      t.page.on('request', (req) => {
        const u = req.url();
        if (u.includes('.webp')) reqs.push(u.split('/').pop());
      });

      // Shrink to mobile_landscape 844x390 -> Desk must fetch 0 B tabletop WebPs
      await t.page.setViewportSize({ width: 844, height: 390 });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();
      const landTableReqs = reqs.filter((f) => f === 'veranda-table.webp' || f === 'table-walnut-night.webp');
      t.equal(landTableReqs.length, 0, `W6-S6-01: mobile_landscape 844x390 loads 0 B tabletop WebPs (got ${landTableReqs.join(',')})`);

      // Widen across 768px boundary -> veranda-table MUST mount and become visible!
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.page.waitForFunction(() => {
        const v = document.getElementById('veranda-table-layer');
        return Boolean(v && !v.hidden && v.naturalWidth === 1440);
      }, null, { timeout: 4000 });
      const wideVisible = await t.page.evaluate(() => !document.getElementById('veranda-table-layer')?.hidden);
      t.equal(wideVisible, true, 'W6-S6-01: widening across 768px mounts and shows veranda-table.webp');

      // Shrink back below 768px -> veranda-table MUST hide!
      await t.page.setViewportSize({ width: 600, height: 800 });
      await t.waitFrames(3);
      const narrowHidden = await t.page.evaluate(() => Boolean(document.getElementById('veranda-table-layer')?.hidden));
      t.equal(narrowHidden, true, 'W6-S6-01: shrinking below 768px hides veranda-table.webp');

      await t.page.setViewportSize({ width: 1280, height: 800 });
    },
  },
  {
    name: 'W6-S6-02: Night Lamp cold-boot loads masthead-engraving-night directly (0 B Daylight engraving) & openDirectToDesk skips Cover WebPs',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();

      // 1. Persist Night Lamp theme, track network requests, reload on Cover -> 0 B Daylight masthead-engraving.webp!
      await t.game('act', 'setPrefs', { theme: 'night_lamp', openDirectToDesk: false });
      const nightReqs = [];
      const onReq = (req) => {
        const u = req.url();
        if (u.includes('.webp')) nightReqs.push(u.split('/').pop());
      };
      t.page.on('request', onReq);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.waitIdle();
      await t.page.waitForFunction(() => Boolean(document.getElementById('cover-engraving-img')?.naturalWidth === 1120), null, { timeout: 4000 });
      t.page.off('request', onReq);

      t.equal(nightReqs.includes('masthead-engraving.webp'), false,
        `W6-S6-02: Night Lamp Cover cold-boot fetches 0 B Daylight masthead-engraving.webp (got ${nightReqs.join(',')})`);
      t.equal(nightReqs.includes('masthead-engraving-night.webp'), true,
        'W6-S6-02: Night Lamp Cover cold-boot directly fetches masthead-engraving-night.webp');

      // 2. Enable openDirectToDesk with an active unfinished draft -> reload -> lands straight on Desk with 0 B Cover WebPs!
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      const emptyCell = await t.page.evaluate(() => window.__game.getState().givens.findIndex((v) => v === 0));
      await t.game('act', 'placeDigit', { cell: emptyCell, digit: 1 });
      await t.game('act', 'setPrefs', { theme: 'daylight', openDirectToDesk: true });
      await t.waitIdle();

      const directReqs = [];
      const onDirectReq = (req) => {
        const u = req.url();
        if (u.includes('.webp')) directReqs.push(u.split('/').pop());
      };
      t.page.on('request', onDirectReq);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.waitIdle();
      t.page.off('request', onDirectReq);

      const landedScreen = (await t.state()).screen;
      t.equal(landedScreen, 'desk', 'W6-S6-02: openDirectToDesk boots directly to Desk');
      t.equal(directReqs.includes('cover-hero.webp'), false,
        `W6-S6-02: openDirectToDesk boot fetches 0 B cover-hero.webp (got ${directReqs.join(',')})`);
      t.equal(directReqs.includes('masthead-engraving.webp'), false,
        `W6-S6-02: openDirectToDesk boot fetches 0 B masthead-engraving.webp (got ${directReqs.join(',')})`);
      t.equal(directReqs.includes('masthead-engraving-night.webp'), false,
        'W6-S6-02: openDirectToDesk boot fetches 0 B masthead-engraving-night.webp');

      // Reset prefs for cleanliness
      await t.game('act', 'setPrefs', { openDirectToDesk: false });
    },
  },
];
