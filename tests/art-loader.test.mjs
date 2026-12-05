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
      t.expect(boot.displayFontVar.includes('Grenze Gotisch'), `--fd switches to Grenze Gotisch (${boot.displayFontVar})`);
      t.equal(boot.artStatus.coverLoaded, true, 'masthead-engraving.webp decoded');
      t.equal(boot.coverImgW, 960, 'masthead-engraving naturalWidth === 960');
      t.equal(boot.coverSvgHidden, true, 'inline SVG hidden once woodcut decoded');
      t.equal(boot.assetUrls.some((u) => u.includes('clip-')), false, '0 lazy clip-*.webp requests on boot');
      t.equal(boot.assetUrls.some((u) => u.includes('/vendor/masthead-font.css')), true, 'vendor/masthead-font.css loaded cleanly on boot');

      if (t.viewport === 'desktop') {
        t.equal(boot.artStatus.verandaLoaded, true, 'veranda-table.webp loaded on Daylight desktop >=768px');
        t.equal(boot.artStatus.verandaActive, true, 'veranda-table active on Daylight desktop');
        t.equal(boot.verandaW, 1024, 'veranda-table naturalWidth === 1024');
        t.equal(boot.verandaHidden, false, 'veranda layer visible on Daylight desktop');
      } else {
        t.equal(boot.artStatus.verandaRequested, false, '0 B veranda requested on <768px mobile');
        t.equal(boot.assetUrls.some((u) => u.includes('veranda-table')), false, 'zero veranda-table resource entries on mobile');
      }

      await t.checkLayout();
      await t.shot(`w3s302-cover-day-${t.viewport}`);

      // Switch to Night Lamp: veranda must hide & woodcut must get #hsg-night-woodcut filter
      await t.page.evaluate(() => window.__game.act('setTheme', 'night_lamp'));
      await t.waitIdle();
      const night = await t.page.evaluate(() => {
        const img = document.getElementById('cover-engraving-img');
        const veranda = document.getElementById('veranda-table-layer');
        return {
          artStatus: window.__game.getState().artStatus,
          coverFilter: img ? getComputedStyle(img).filter : '',
          verandaHidden: veranda ? Boolean(veranda.hidden) : true,
        };
      });
      t.equal(night.artStatus.verandaActive, false, 'veranda inactive in Night Lamp');
      t.equal(night.verandaHidden, true, 'veranda layer hidden in Night Lamp');
      t.expect(night.coverFilter.includes('hsg-night-woodcut'), `Night Lamp woodcut filter applied (got ${night.coverFilter})`);
      await t.shot(`w3s302-cover-night-${t.viewport}`);

      // Lazy Scrapbook open: unlock Clipping #1, click card, verify clip-geology.webp decodes with 0 focus theft
      await t.page.evaluate(() => {
        window.__game.act('setTheme', 'daylight');
        window.__game.act('triggerVictory');
        window.__game.scene('scrapbook');
      });
      await t.page.click('[data-clip-id="1"]');
      await t.page.waitForFunction(() => {
        const img = document.querySelector('#scrapbook-reader .clip-woodcut-img');
        return Boolean(img && img.complete && img.naturalWidth === 480);
      }, { timeout: 3000 });
      const clipCheck = await t.page.evaluate(() => ({
        focusedClipId: document.activeElement?.dataset?.clipId || null,
        clipFilter: getComputedStyle(document.querySelector('#scrapbook-reader .clip-woodcut-img')).filter,
        loadedIds: window.__game.getState().artStatus.loadedIds,
      }));
      t.equal(clipCheck.focusedClipId, '1', 'lazy woodcut decode must not steal DOM focus from clipping card');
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
        return {
          theme: st.prefs.theme,
          artStatus: st.artStatus,
          webps,
          coverFilter: img ? getComputedStyle(img).filter : '',
        };
      });
      t.equal(check.theme, 'night_lamp', 'booted cleanly into Night Lamp');
      t.equal(check.artStatus.verandaRequested, false, '0 B veranda requested on cold Night Lamp desktop boot');
      t.equal(check.webps.some((u) => u.includes('veranda-table')), false, 'zero veranda-table resource entries in Night Lamp');
      t.equal(check.artStatus.coverLoaded, true, 'masthead-engraving loaded on Night Lamp boot');
      t.expect(check.coverFilter.includes('hsg-night-woodcut'), 'Night Lamp filter active on cover woodcut');
    },
  },
];
