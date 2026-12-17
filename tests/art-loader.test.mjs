export const tests = [
  {
    name: 'W3-S3-02: Cover woodcut, Daylight >=768 veranda vs mobile 0 B firewall, Night Lamp filter & lazy Scrapbook',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();
      await t.page.waitForFunction(() => window.__game.getState().artStatus.fontLoaded === true, null, { timeout: 3000 });
      const boot = await t.page.evaluate(() => {
        const res = performance.getEntriesByType('resource').map((r) => r.name);
        const st = window.__game.getState();
        const coverImg = document.getElementById('cover-engraving-img');
        const coverSvg = document.querySelector('#cover-engraving-slot .cover-skyline-svg');
        const veranda = document.getElementById('veranda-table-layer');
        return {
          artStatus: st.artStatus,
          mastheadFont: document.documentElement.dataset.mastheadFont,
          mastheadFontVar: getComputedStyle(document.documentElement).getPropertyValue('--font-masthead'),
          displayFontVar: getComputedStyle(document.documentElement).getPropertyValue('--fd'),
          fontLinks: document.querySelectorAll('link[data-hsg-masthead-font]').length,
          assetUrls: res.filter((u) => u.includes('/assets/') || u.includes('/vendor/')),
          coverImgW: coverImg?.naturalWidth || 0,
          coverSvgHidden: coverSvg ? getComputedStyle(coverSvg).display === 'none' : true,
          verandaW: veranda?.naturalWidth || 0,
          verandaHidden: veranda ? Boolean(veranda.hidden) : true,
        };
      });

      t.equal(boot.mastheadFont, 'hybrid', 'data-masthead-font syncs synchronously to hybrid');
      t.equal(boot.artStatus.fontRequested, true, 'OD-W1-01: vendor/masthead-font.css requested via dynamic JS injection');
      t.equal(boot.artStatus.fontLoaded, true, 'OD-W1-01: Grenze Gotisch 700 stylesheet loaded');
      t.equal(boot.artStatus.fontHref, 'vendor/masthead-font.css', 'fontHref points to repo-local vendor/masthead-font.css');
      t.equal(boot.fontLinks, 1, 'exactly 1 dynamic masthead font <link> injected');
      t.expect(boot.mastheadFontVar.includes('Grenze Gotisch'), `--font-masthead switches to Grenze Gotisch (${boot.mastheadFontVar})`);
      t.expect(boot.displayFontVar.includes('Old Standard TT'), `--fd uses Old Standard TT serif (${boot.displayFontVar})`);
      t.equal(boot.artStatus.coverLoaded, true, 'masthead-engraving.webp decoded');
      t.equal(boot.coverImgW, 1120, 'masthead-engraving naturalWidth === 1120');
      t.equal(boot.coverSvgHidden, true, 'inline SVG hidden once engraving decoded');
      t.equal(boot.assetUrls.some((u) => u.includes('clip-')), false, '0 lazy clip-*.webp requests on boot');
      t.equal(boot.assetUrls.some((u) => u.includes('/vendor/masthead-font.css')), true, 'vendor/masthead-font.css loaded cleanly on boot');

      if (t.viewport === 'desktop') {
        t.equal(boot.artStatus.coverHeroActive, true, 'cover-hero active on Front Cover desktop');
      } else {
        t.equal(boot.artStatus.verandaRequested, false, '0 B veranda requested on <768px mobile');
        t.equal(boot.assetUrls.some((u) => u.includes('veranda-table')), false, 'zero veranda-table resource entries on mobile');
        // W6-S6-03: Mobile Cover must download 0 B of desktop-only or endgame Cycles props
        const forbiddenMobileCoverProps = ['prop-cedar-pencil', 'prop-bevel-eraser', 'prop-brass-loupe', 'broadsheet-clasp', 'seal-wax-brass'];
        const leakedProps = boot.assetUrls.filter((u) => forbiddenMobileCoverProps.some((p) => u.includes(p)));
        t.equal(leakedProps.length, 0, `W6-S6-03: mobile Cover downloads 0 B of desktop/endgame props (leaked: ${leakedProps.join(', ')})`);
      }

      await t.checkLayout();
      await t.shot(`w3s302-cover-day-${t.viewport}`);

      // Switch to Night Lamp on Cover: twilight cover-hero-night + gold-leaf engraving mount cleanly, veranda hidden
      await t.page.evaluate(() => window.__game.act('setTheme', 'night_lamp'));
      await t.waitIdle();
      await t.page.waitForFunction(() => {
        const hero = document.getElementById('cover-hero-layer');
        const eng = document.getElementById('cover-engraving-img');
        return Boolean(
          hero && (hero.getAttribute('src') || '').includes('cover-hero-night.webp') && hero.naturalWidth === 1440 &&
          eng && (eng.getAttribute('src') || '').includes('masthead-engraving-night.webp')
        );
      }, null, { timeout: 3000 });
      const night = await t.page.evaluate(() => {
        const img = document.getElementById('cover-engraving-img');
        const hero = document.getElementById('cover-hero-layer');
        const veranda = document.getElementById('veranda-table-layer');
        return {
          artStatus: window.__game.getState().artStatus,
          woodcutInvert: document.documentElement.dataset.woodcutInvert,
          heroNight: document.documentElement.dataset.heroNight,
          heroSrc: hero?.getAttribute('src') || '',
          heroFilter: hero ? getComputedStyle(hero).filter : '',
          coverSrc: img?.getAttribute('src') || '',
          coverFilter: img ? getComputedStyle(img).filter : '',
          verandaHidden: veranda ? Boolean(veranda.hidden) : true,
        };
      });
      t.equal(night.artStatus.verandaActive, false, 'veranda inactive in Night Lamp');
      t.equal(night.verandaHidden, true, 'veranda layer hidden in Night Lamp');
      t.equal(night.woodcutInvert, 'true', 'Night Lamp sets data-woodcut-invert=true');
      t.equal(night.heroNight, 'true', 'W6-S1-02: Night Cover sets data-hero-night=true');
      t.expect(night.heroSrc.includes('cover-hero-night.webp'), `W6-S1-02: Night Cover swaps to twilight cover-hero-night.webp (got ${night.heroSrc})`);
      t.equal(night.heroFilter.includes('brightness(0.36)'), false, `W6-S1-02: twilight hero is not crushed by brightness(0.36) (got ${night.heroFilter})`);
      t.expect(night.coverSrc.includes('masthead-engraving-night.webp'), `Night Cover uses gold-leaf engraving (got ${night.coverSrc})`);
      t.expect(night.coverFilter.includes('sepia') || night.coverFilter.includes('hsg-night-woodcut'), `Night Lamp engraving filter applied (got ${night.coverFilter})`);
      await t.shot(`w3s302-cover-night-${t.viewport}`);

      // Open Daylight Desk on Desktop: verify oiled walnut veranda-table.webp (1440px) mounts cleanly
      if (t.viewport === 'desktop') {
        await t.page.evaluate(() => { window.__game.act('setTheme', 'daylight'); window.__game.scene('desk'); });
        await t.waitIdle();
        await t.page.waitForFunction(() => document.getElementById('veranda-table-layer')?.naturalWidth === 1440, null, { timeout: 3000 });
        const deskBg = await t.page.evaluate(() => ({
          verandaActive: window.__game.getState().artStatus.verandaActive,
          verandaW: document.getElementById('veranda-table-layer')?.naturalWidth || 0,
          verandaHidden: Boolean(document.getElementById('veranda-table-layer')?.hidden),
        }));
        t.equal(deskBg.verandaActive, true, 'veranda-table active on Daylight desktop Desk');
        t.equal(deskBg.verandaW, 1440, 'veranda-table naturalWidth === 1440');
        t.equal(deskBg.verandaHidden, false, 'veranda layer visible on Daylight desktop Desk');
      }

      // Lazy Scrapbook open: unlock Clipping #1, click card, verify clip-geology.webp (768px) decodes with 0 focus theft
      await t.page.evaluate(() => {
        window.__game.act('setTheme', 'daylight');
        window.__game.act('triggerVictory');
        window.__game.scene('scrapbook');
      });
      await t.page.click('[data-clip-id="1"]');
      const heading = await t.page.locator('#scrapbook-reader .clip-reader-title').elementHandle();
      t.expect(await heading.evaluate(el => document.activeElement === el), 'intentional article jump takes focus');
      await t.page.waitForFunction(() => {
        const img = document.querySelector('#scrapbook-reader .clip-woodcut-img');
        return Boolean(img && img.complete && img.naturalWidth === 768);
      }, { timeout: 3000 });
      t.expect(await heading.evaluate(el => document.activeElement === el), 'lazy woodcut keeps the original article heading focused');
      await t.page.keyboard.press('Shift+Tab');
      const clipCheck = await t.page.evaluate(() => ({
        focusedClipId: document.activeElement?.dataset?.clipId || null,
        clipFilter: getComputedStyle(document.querySelector('#scrapbook-reader .clip-woodcut-img')).filter,
        loadedIds: window.__game.getState().artStatus.loadedIds,
      }));
      t.equal(clipCheck.focusedClipId, '1', 'after lazy woodcut decode, reverse Tab returns focus to the original clipping card');
      t.expect(clipCheck.loadedIds.includes('clip-geology'), 'clip-geology recorded in loadedIds');
      await t.shot(`w3s302-scrapbook-clip1-${t.viewport}`);
    },
  },
  {
    name: 'W3-S3-02: ?art=0 clean inline SVG fallback with 0 WebP requests',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0',
    async run(t) {
      await t.waitIdle();
      const res = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const webps = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.includes('.webp'));
        const coverSvg = document.querySelector('#cover-engraving-slot .cover-skyline-svg');
        const coverImg = document.getElementById('cover-engraving-img');
        return {
          artDisabled: st.artStatus.artDisabled,
          settled: st.artStatus.initialArtSettled,
          webps,
          svgHidden: coverSvg ? getComputedStyle(coverSvg).display === 'none' : true,
          hasCoverImg: Boolean(coverImg && !coverImg.hidden),
        };
      });
      t.equal(res.artDisabled, true, '?art=0 reports artDisabled=true');
      t.equal(res.settled, true, '?art=0 immediately settled');
      t.equal(res.webps.length, 0, '?art=0 issues 0 WebP requests');
      t.equal(res.svgHidden, false, '?art=0 keeps inline skyline SVG visible');
      t.equal(res.hasCoverImg, false, '?art=0 mounts no cover raster img');
      await t.checkLayout();

      // Verify Scrapbook renders inline fallback SVG with 0 WebP requests under ?art=0
      await t.page.evaluate(() => {
        window.__game.act('triggerVictory');
        window.__game.scene('scrapbook');
      });
      await t.page.click('[data-clip-id="1"]');
      const heading = await t.page.locator('#scrapbook-reader .clip-reader-title').elementHandle();
      t.expect(await heading.evaluate(el => document.activeElement === el), 'intentional article jump takes focus');
      const scrap = await t.page.evaluate(() => ({
        hasFallbackSvg: Boolean(document.querySelector('#scrapbook-reader .clip-fallback-svg')),
        webps: performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.includes('.webp')),
      }));
      t.equal(scrap.hasFallbackSvg, true, '?art=0 Scrapbook renders compact inline SVG fallback');
      t.equal(scrap.webps.length, 0, '?art=0 Scrapbook still issues 0 WebP requests');
    },
  },
  {
    name: 'W3-S3-02: Night Lamp cold desktop boot issues 0 B veranda-table.webp request',
    viewports: ['desktop'],
    initScript: () => {
      try {
        localStorage.setItem('hsg-sudoku:save:v1', JSON.stringify({
          schemaVersion: 1,
          prefs: { theme: 'night_lamp' },
        }));
      } catch {}
    },
    async run(t) {
      await t.waitIdle();
      const check = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const webps = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.includes('.webp'));
        const img = document.getElementById('cover-engraving-img');
        const hero = document.getElementById('cover-hero-layer');
        return {
          theme: st.prefs.theme,
          artStatus: st.artStatus,
          webps,
          heroNight: document.documentElement.dataset.heroNight,
          heroSrc: hero?.getAttribute('src') || '',
          coverFilter: img ? getComputedStyle(img).filter : '',
        };
      });
      t.equal(check.theme, 'night_lamp', 'booted cleanly into Night Lamp');
      t.equal(check.artStatus.verandaRequested, false, '0 B veranda requested on cold Night Lamp desktop boot');
      t.equal(check.webps.some((u) => u.includes('veranda-table')), false, 'zero veranda-table resource entries in Night Lamp');
      t.equal(check.webps.some((u) => u.endsWith('/cover-hero.webp')), false, 'W6-S1-02: cold Night Lamp Cover downloads 0 B daylight cover-hero.webp');
      t.equal(check.heroNight, 'true', 'W6-S1-02: cold Night Lamp Cover sets data-hero-night=true');
      t.expect(check.heroSrc.includes('cover-hero-night.webp'), `W6-S1-02: cold Night Lamp Cover mounts cover-hero-night.webp (got ${check.heroSrc})`);
      t.equal(check.artStatus.coverLoaded, true, 'masthead-engraving loaded on Night Lamp boot');
      t.expect(check.coverFilter.includes('sepia') || check.coverFilter.includes('hsg-night-woodcut'), 'Night Lamp filter active on cover engraving');
    },
  },
  {
    name: 'W6-S6-05 / W6-S1-01: openDirectToDesk cold boot loads Old Standard TT & repaints Canvas + clip-geology HABS drab-gray hue audit',
    viewports: ['desktop'],
    initScript: () => {
      try {
        localStorage.setItem('hsg-sudoku:save:v1', JSON.stringify({
          schemaVersion: 1,
          prefs: { openDirectToDesk: true, theme: 'daylight' },
          ledgers: { classic: { totalSolves: 1 } },
        }));
      } catch {}
    },
    async run(t) {
      await t.waitIdle();
      await t.page.waitForFunction(() => window.__game.getState().artStatus.fontLoaded === true, null, { timeout: 5000 });
      await t.page.waitForFunction(
        () => [...document.fonts].some((f) => f.family.replace(/^["']|["']$/g, '') === 'Old Standard TT' && f.status === 'loaded'),
        null,
        { timeout: 5000 },
      );
      const check = await t.page.evaluate(async () => {
        const st = window.__game.getState();
        const families = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family.replace(/^["']|["']$/g, '')}:${f.weight}`);
        // Also decode assets/clip-geology.webp in live Chromium canvas to verify HABS drab-gray tufa (zero Yellowstone orange/turquoise)
        const im = new Image();
        im.src = 'assets/clip-geology.webp';
        await im.decode();
        const cv = document.createElement('canvas');
        cv.width = im.naturalWidth; cv.height = im.naturalHeight;
        const g = cv.getContext('2d');
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, cv.width, cv.height).data;
        let orangePx = 0, turqPx = 0;
        const tot = cv.width * cv.height;
        for (let i = 0; i < tot; i++) {
          const r = d[i * 4] / 255, gr = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255;
          const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b), df = mx - mn;
          const s = mx > 0 ? df / mx : 0;
          if (df < 0.08 || s < 0.34 || mx < 0.28) continue;
          let h = mx === r ? 60 * (((gr - b) / df) % 6) : (mx === gr ? 60 * ((b - r) / df + 2) : 60 * ((r - gr) / df + 4));
          if (h < 0) h += 360;
          if (h >= 14 && h <= 48 && s >= 0.42 && mx >= 0.45) orangePx++;
          if (h >= 165 && h <= 215 && s >= 0.38 && mx >= 0.38) turqPx++;
        }
        return {
          screen: st.screen,
          hasOldStandard: families.some((f) => f.startsWith('Old Standard TT:700')),
          hasCaslonBold: [...document.fonts].some((f) => f.family.replace(/^["']|["']$/g, '') === 'Libre Caslon Text' && String(f.weight) === '700'),
          orangePct: Number(((orangePx / tot) * 100).toFixed(3)),
          turqPct: Number(((turqPx / tot) * 100).toFixed(3)),
        };
      });
      t.equal(check.screen, 'desk', 'openDirectToDesk boots directly to Desk');
      t.equal(check.hasOldStandard, true, 'W6-S6-05: Old Standard TT 700 loads cleanly under openDirectToDesk cold boot');
      t.equal(check.hasCaslonBold, true, 'W6-S6-02: Libre Caslon Text 700 face is registered in bundled stylesheet');
      t.expect(check.orangePct < 1.0, `W6-S1-01: clip-geology.webp Yellowstone-orange share ${check.orangePct}% < 1.0%`);
      t.expect(check.turqPct < 1.0, `W6-S1-01: clip-geology.webp turquoise share ${check.turqPct}% < 1.0%`);
    },
  },
];
