// Layer 3: Offline-first art & manifest-gated masthead font loader (WF-3 §4C, CD-WF3-04, CD-WF3-11).
import { BUDGETS, LIGHTING_PRESETS } from '../core/config.js';

export const BEAT_WOODCUT_KEYS = Object.freeze({
  1: 'clip-geology', 2: 'clip-landmarks', 3: 'clip-civic', 4: 'clip-legends',
});

export const DESK_PROP_BINDINGS = Object.freeze([
  Object.freeze({ id: 'prop-cedar-pencil-img', key: 'prop-cedar-pencil', cls: 'desk-prop-img prop-cedar-pencil-img', fallbackId: 'desk-cedar-pencil-svg' }),
  Object.freeze({ id: 'prop-bevel-eraser-img', key: 'prop-bevel-eraser', cls: 'desk-prop-img prop-bevel-eraser-img' }),
  Object.freeze({ id: 'prop-brass-loupe-img', key: 'prop-brass-loupe', cls: 'desk-prop-img prop-brass-loupe-img' }),
  Object.freeze({ id: 'cover-clasp-img', key: 'broadsheet-clasp', cls: 'desk-prop-img broadsheet-clasp-img' }),
  Object.freeze({ id: 'desk-clasp-img', key: 'broadsheet-clasp', cls: 'desk-prop-img broadsheet-clasp-img' }),
  Object.freeze({ id: 'archivist-seal-img', key: 'seal-wax-brass', cls: 'archivist-seal-img', fallbackSelector: '.archivist-seal-svg' }),
]);

const BEAT_FALLBACK_ICONS = Object.freeze({
  1: 'ic-vein-9dot', 2: 'ic-newsprint', 3: 'ic-paperclip', 4: 'ic-lamp',
});

const FONT_STACK_SERIF_DISPLAY = "'Old Standard TT','Georgia','Times New Roman',serif";
const FONT_STACK_BODY = "'Libre Caslon Text','Georgia','Times New Roman',serif";
const FONT_STACK_UI = "'Josefin Sans',system-ui,-apple-system,'Segoe UI',sans-serif";

const SAFE_VENDOR_CSS = /^vendor\/[a-z0-9_-]+\.css$/i;
const SAFE_ASSET_FILE = /^[a-z0-9_-]+\.(?:webp|png|jpg|jpeg|svg)$/i;
const SAFE_FONT_NAME = /^[A-Za-z0-9 -]{2,48}$/;

export function getInlinedArtManifest(win = globalThis) {
  try {
    // eslint-disable-next-line no-undef
    if (typeof ART_MANIFEST === 'object' && ART_MANIFEST) return ART_MANIFEST;
  } catch {}
  return typeof win?.ART_MANIFEST === 'object' && win.ART_MANIFEST ? win.ART_MANIFEST : {};
}

export function isArtDisabled(win = typeof window !== 'undefined' ? window : null) {
  try { return new URLSearchParams(win?.location?.search || '').get('art') === '0'; } catch { return false; }
}

export const isSafeVendorCssPath = (href) => typeof href === 'string' && SAFE_VENDOR_CSS.test(href);

export function shouldLoadVeranda({ theme, viewportWidth, forcedColors = false, artDisabled = false, manifest = null, tabletopAttr = false } = {}) {
  return !artDisabled && !forcedColors && theme === 'daylight'
    && (Number(viewportWidth) >= LIGHTING_PRESETS.daylight.verandaMinWidthPx || Boolean(tabletopAttr))
    && typeof manifest?.['veranda-table']?.file === 'string';
}

export function shouldLoadNightTable({ theme, viewportWidth, forcedColors = false, artDisabled = false, manifest = null, tabletopAttr = false } = {}) {
  return !artDisabled && !forcedColors && theme === 'night_lamp'
    && (Number(viewportWidth) >= LIGHTING_PRESETS.daylight.verandaMinWidthPx || Boolean(tabletopAttr))
    && typeof manifest?.['table-walnut-night']?.file === 'string';
}

export function shouldLoadCoverHero({ screen, forcedColors = false, artDisabled = false, manifest = null } = {}) {
  return !artDisabled && !forcedColors && screen === 'cover'
    && typeof manifest?.['cover-hero']?.file === 'string';
}

export const buildBeatFallbackSvg = (beatNum) =>
  `<svg class="icon clip-fallback-svg" aria-hidden="true"><use href="#${BEAT_FALLBACK_ICONS[beatNum] || 'ic-vein-9dot'}"/></svg>`;

export function createArtLoader({
  document: doc = typeof document !== 'undefined' ? document : null,
  window: win = typeof window !== 'undefined' ? window : null,
  manifest: explicitManifest = null,
  Image: ImageOpt = null,
  assetBase = 'assets/',
  settleTimeoutMs = BUDGETS.initialArtIdleCapMs,
} = {}) {
  const manifest = explicitManifest || getInlinedArtManifest(win);
  const artDisabled = isArtDisabled(win);
  const mastheadFontStyle = manifest.mastheadFontStyle === 'fraktur' ? 'fraktur' : 'hybrid';
  const capMs = Math.max(10, Math.min(BUDGETS.initialArtIdleCapMs, Number(settleTimeoutMs) || BUDGETS.initialArtIdleCapMs));
  const root = doc?.documentElement || null;
  if (root?.dataset) {
    root.dataset.mastheadFont = mastheadFontStyle;
    root.dataset.art = artDisabled ? '0' : '1';
  }

  const cache = new Map(), pendingBoot = new Set(), fontReadyListeners = [];
  let bootTimedOut = false, bootTimer = null, fontRequested = false, fontLoaded = false, fontHref = null;
  let verandaActive = false, nightTableActive = false, coverHeroActive = false, propsMountedCount = 0;
  let explicitScreen = null, deskPropsRequested = false, lastAllowedPropIds = null;
  let lastTabletop = { theme: 'daylight', viewportWidth: 0, forcedColors: false, screen: null };

  const resolveSrc = (key) => {
    const file = manifest[key]?.file;
    return typeof file === 'string' && SAFE_ASSET_FILE.test(file) ? `${assetBase}${file}` : null;
  };

  const makeImg = (cls, src, id = '', alt = '') => {
    const img = doc.createElement('img');
    if (id) img.id = id;
    img.className = cls; img.alt = alt; img.decoding = 'async'; img.src = src;
    if (!alt) img.setAttribute('aria-hidden', 'true');
    return img;
  };

  function decodeAsset(key, trackBoot = false) {
    const src = resolveSrc(key);
    if (!src) return Promise.resolve(null);
    if (cache.has(key)) return cache.get(key).promise;
    const ImgCtor = ImageOpt || win?.Image || globalThis.Image;
    if (typeof ImgCtor !== 'function') return Promise.resolve(null);

    const rec = { status: 'loading', src, promise: null };
    const tracked = trackBoot && !bootTimedOut;
    if (tracked) {
      pendingBoot.add(key);
      if (!bootTimer) { bootTimer = setTimeout(() => { bootTimer = null; bootTimedOut = true; pendingBoot.clear(); }, capMs); bootTimer?.unref?.(); }
    }
    rec.promise = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true; rec.status = ok ? 'loaded' : 'error';
        if (tracked) { pendingBoot.delete(key); if (!pendingBoot.size && bootTimer) { clearTimeout(bootTimer); bootTimer = null; } }
        resolve(ok ? src : null);
      };
      const img = new ImgCtor();
      const onLoad = () => (img.decode ? img.decode().then(() => done(true), () => done(true)) : done(true));
      img.onload = onLoad; img.onerror = () => done(false); img.src = src;
      if (img.complete && img.naturalWidth > 0) onLoad();
    });
    cache.set(key, rec);
    return rec.promise;
  }

  function loadMastheadFont(arg1, arg2) {
    let targetDoc = doc;
    let opts = {};
    if (arg1 && typeof arg1 === 'object' && ('head' in arg1 || 'createElement' in arg1 || 'documentElement' in arg1)) {
      targetDoc = arg1;
      opts = (arg2 && typeof arg2 === 'object') ? arg2 : {};
    } else if (arg1 && typeof arg1 === 'object') {
      opts = arg1;
    }
    const immediate = Boolean(opts.immediate);
    const onFontReady = typeof opts.onFontReady === 'function' ? opts.onFontReady : null;
    const d = targetDoc || doc;
    const targetRoot = d?.documentElement || root;
    const href = manifest.mastheadFontCss;
    if (!isSafeVendorCssPath(href) || !d?.head) return { requested: false, style: mastheadFontStyle, href: null };

    const flushFontReady = (cbs) => {
      const list = cbs || fontReadyListeners.splice(0, fontReadyListeners.length);
      const notify = () => {
        for (let i = 0; i < list.length; i++) {
          try { list[i](); } catch {}
        }
      };
      const loadFn = d.fonts?.load;
      if (typeof loadFn === 'function') {
        try {
          Promise.resolve(loadFn.call(d.fonts, '700 24px "Old Standard TT"')).then(notify, notify);
          return;
        } catch {}
      }
      notify();
    };

    if (fontRequested) {
      if (onFontReady) {
        if (fontLoaded) flushFontReady([onFontReady]);
        else fontReadyListeners.push(onFontReady);
      }
      return { requested: true, style: mastheadFontStyle, href: fontHref };
    }
    fontRequested = true; fontHref = href;
    if (onFontReady) fontReadyListeners.push(onFontReady);
    const onLoad = () => {
      fontLoaded = true;
      const fam = (manifest.mastheadFontFamily || 'Grenze Gotisch').trim();
      if (targetRoot?.style) {
        if (SAFE_FONT_NAME.test(fam)) {
          targetRoot.style.setProperty('--font-masthead', `'${fam}','CentralPressMastheadFallback','Old Standard TT','Georgia',serif`);
        }
        targetRoot.style.setProperty('--fd', FONT_STACK_SERIF_DISPLAY);
        targetRoot.style.setProperty('--font-serif-display', FONT_STACK_SERIF_DISPLAY);
        targetRoot.style.setProperty('--fb', FONT_STACK_BODY);
        targetRoot.style.setProperty('--fu', FONT_STACK_UI);
      }
      flushFontReady();
    };
    const inject = () => {
      if (d.querySelector?.('link[data-hsg-masthead-font]')) { onLoad(); return; }
      const link = d.createElement('link');
      link.rel = 'stylesheet'; link.href = href; link.dataset.hsgMastheadFont = 'true';
      if (link.addEventListener) link.addEventListener('load', onLoad, { once: true }); else link.onload = onLoad;
      d.head.appendChild(link);
    };
    if (immediate) inject();
    else if (win?.requestAnimationFrame) win.requestAnimationFrame(inject);
    else setTimeout(inject, 0)?.unref?.();
    return { requested: true, style: mastheadFontStyle, href };
  }

  function applyCoverEngravingSrc(img, theme) {
    if (!img || artDisabled || lastTabletop.forcedColors) return;
    const useNight = theme === 'night_lamp' && resolveSrc('masthead-engraving-night');
    const targetKey = useNight ? 'masthead-engraving-night' : 'masthead-engraving';
    decodeAsset(targetKey, false).then((src) => {
      if (!src || artDisabled || lastTabletop.forcedColors) return;
      const curNight = lastTabletop.theme === 'night_lamp';
      if (useNight === curNight && img.src !== src) img.src = src;
    });
  }

  function loadCoverEngraving(slotEl) {
    if (!slotEl) return Promise.resolve(false);
    const svg = slotEl.querySelector?.('.cover-skyline-svg'), prev = slotEl.querySelector?.('#cover-engraving-img');
    if (artDisabled || !resolveSrc('masthead-engraving')) { svg?.removeAttribute?.('hidden'); if (prev) prev.hidden = true; return Promise.resolve(false); }
    return decodeAsset('masthead-engraving', true).then((src) => {
      if (!src || artDisabled || !doc) { svg?.removeAttribute?.('hidden'); return false; }
      const img = prev || slotEl.appendChild(makeImg('woodcut-img cover-engraving-img', src, 'cover-engraving-img'));
      img.src = src; img.hidden = false; svg?.setAttribute?.('hidden', '');
      if (lastTabletop.theme === 'night_lamp') applyCoverEngravingSrc(img, 'night_lamp');
      return true;
    });
  }

  function setVerandaVisible(show, src = '') {
    let layer = doc?.getElementById?.('veranda-table-layer');
    if (!show) { if (layer) layer.hidden = true; verandaActive = false; return false; }
    const shell = doc?.getElementById?.('app-shell') || doc?.body;
    if (!layer && shell) layer = shell.insertBefore(makeImg('veranda-table-img', src, 'veranda-table-layer'), shell.firstChild || null);
    else if (layer) { layer.src = src; layer.hidden = false; }
    verandaActive = true;
    return true;
  }

  function setNightTableVisible(show, src = '') {
    let layer = doc?.getElementById?.('night-table-layer');
    if (!show) { if (layer) layer.hidden = true; nightTableActive = false; return false; }
    const shell = doc?.getElementById?.('app-shell') || doc?.body;
    if (!layer && shell) layer = shell.insertBefore(makeImg('veranda-table-img night-table-img', src, 'night-table-layer'), shell.firstChild || null);
    else if (layer) { layer.src = src; layer.hidden = false; }
    nightTableActive = true;
    return true;
  }

  function setCoverHeroVisible(show, src = '') {
    let layer = doc?.getElementById?.('cover-hero-layer');
    const scrim = doc?.getElementById?.('cover-hero-scrim');
    if (!show) {
      if (layer) layer.hidden = true;
      if (scrim) scrim.hidden = true;
      coverHeroActive = false;
      return false;
    }
    if (layer) {
      if (layer.tagName === 'IMG') {
        layer.src = src;
        layer.hidden = false;
      } else {
        let img = layer.querySelector?.('img');
        if (!img && doc) img = layer.appendChild(makeImg('cover-hero-img', src));
        if (img) { img.src = src; img.hidden = false; }
        layer.hidden = false;
      }
    } else {
      const shell = doc?.getElementById?.('app-shell') || doc?.body;
      if (shell && doc) {
        layer = shell.insertBefore(makeImg('veranda-table-img cover-hero-img', src, 'cover-hero-layer'), shell.firstChild || null);
      }
    }
    coverHeroActive = Boolean(layer);
    if (scrim) scrim.hidden = !coverHeroActive;
    return coverHeroActive;
  }

  function setPropFallbackHidden(targetDoc, el, binding, hideFallback) {
    if (!binding) return;
    let fb = null;
    if (binding.fallbackId) fb = targetDoc?.getElementById?.(binding.fallbackId) || null;
    else if (binding.fallbackSelector) {
      fb = el?.parentNode?.querySelector?.(binding.fallbackSelector) || targetDoc?.querySelector?.(binding.fallbackSelector) || null;
    }
    if (!fb) return;
    if (hideFallback) fb.setAttribute?.('hidden', '');
    else fb.removeAttribute?.('hidden');
  }

  function hideDeskPropsInDoc(targetDoc) {
    if (!targetDoc) return;
    for (let i = 0; i < DESK_PROP_BINDINGS.length; i++) {
      const binding = DESK_PROP_BINDINGS[i];
      const el = targetDoc.getElementById?.(binding.id);
      if (el) el.hidden = true;
      setPropFallbackHidden(targetDoc, el, binding, false);
    }
    propsMountedCount = 0;
  }

  function normalizeAllowedPropIds(arg) {
    if (arg instanceof Set) return arg;
    if (Array.isArray(arg)) return new Set(arg);
    return null;
  }

  function isPropElementHidden(el) {
    if (!el) return true;
    if (el.hidden || el.hasAttribute?.('hidden')) return true;
    if (typeof el.closest === 'function') {
      try { if (el.closest('[hidden]')) return true; } catch {}
    }
    return false;
  }

  function loadDeskProps(targetDoc = doc, allowedOrOpts) {
    const d = targetDoc || doc;
    let allowedSet = normalizeAllowedPropIds(allowedOrOpts);
    let forcedColors = lastTabletop.forcedColors;
    if (!allowedSet && allowedOrOpts && typeof allowedOrOpts === 'object') {
      if ('forcedColors' in allowedOrOpts) forcedColors = Boolean(allowedOrOpts.forcedColors);
      if ('allowedIds' in allowedOrOpts && allowedOrOpts.allowedIds != null) {
        allowedSet = normalizeAllowedPropIds(allowedOrOpts.allowedIds);
      }
    }
    deskPropsRequested = true;
    lastAllowedPropIds = allowedSet ? new Set(allowedSet) : null;
    if (!d) return Promise.resolve({ loaded: 0, hidden: true });
    const isForced = Boolean(forcedColors) || d.documentElement?.dataset?.forcedColors === 'true';
    if (artDisabled || isForced) {
      hideDeskPropsInDoc(d);
      return Promise.resolve({ loaded: 0, hidden: true });
    }
    if (allowedSet && allowedSet.size === 0) {
      propsMountedCount = 0;
      return Promise.resolve({ loaded: 0, hidden: false });
    }
    const jobs = [];
    for (let i = 0; i < DESK_PROP_BINDINGS.length; i++) {
      const binding = DESK_PROP_BINDINGS[i];
      const { id, key, cls } = binding;
      if (allowedSet && !allowedSet.has(id)) continue;
      const el = d.getElementById?.(id);
      if (!el) continue;
      if (!allowedSet && isPropElementHidden(el)) continue;
      if (!resolveSrc(key)) {
        setPropFallbackHidden(d, el, binding, false);
        continue;
      }
      jobs.push(decodeAsset(key, false).then((src) => {
        const nowForced = lastTabletop.forcedColors || d.documentElement?.dataset?.forcedColors === 'true';
        if (!src || artDisabled || nowForced) {
          setPropFallbackHidden(d, el, binding, false);
          return false;
        }
        // W6-S6-03: Never mutate el.hidden = false asynchronously; broadsheet-ui.js:syncDecorativeArt owns visibility
        if (el.tagName === 'IMG') {
          if (el.src !== src) el.src = src;
          el.decoding = 'async';
          el.setAttribute?.('aria-hidden', 'true');
        } else {
          let img = el.querySelector?.('img');
          if (!img && d.createElement) img = el.appendChild(makeImg(cls, src));
          if (img && img.src !== src) img.src = src;
        }
        if (!isPropElementHidden(el)) setPropFallbackHidden(d, el, binding, true);
        return true;
      }));
    }
    return Promise.all(jobs).then((results) => {
      propsMountedCount = results.filter(Boolean).length;
      return { loaded: propsMountedCount, hidden: false };
    });
  }

  function syncTabletop({ theme = 'daylight', viewportWidth = 0, forcedColors = false, isBoot = false, screen } = {}) {
    if (screen !== undefined) explicitScreen = screen;
    let resolvedScreen = explicitScreen;
    if (resolvedScreen == null && doc?.getElementById) {
      const fc = doc.getElementById('front-cover');
      if (fc) resolvedScreen = fc.hidden ? 'desk' : 'cover';
    }
    lastTabletop = { theme, viewportWidth: +viewportWidth || 0, forcedColors: !!forcedColors, screen: resolvedScreen };
    const tabletopAttr = root?.dataset?.tabletop === 'true';

    if (artDisabled || lastTabletop.forcedColors) {
      setCoverHeroVisible(false);
      setVerandaVisible(false);
      setNightTableVisible(false);
      hideDeskPropsInDoc(doc);
      return Promise.resolve(false);
    }

    if (deskPropsRequested && propsMountedCount === 0 && doc && (!lastAllowedPropIds || lastAllowedPropIds.size > 0)) {
      loadDeskProps(doc, { allowedIds: lastAllowedPropIds, forcedColors: false });
    }
    const coverEngImg = doc?.getElementById?.('cover-engraving-img');
    if (coverEngImg && !coverEngImg.hidden) applyCoverEngravingSrc(coverEngImg, theme);

    if (shouldLoadCoverHero({ screen: resolvedScreen, forcedColors: lastTabletop.forcedColors, artDisabled, manifest })) {
      setVerandaVisible(false);
      setNightTableVisible(false);
      return decodeAsset('cover-hero', !!isBoot).then((src) =>
        src && doc && shouldLoadCoverHero({ ...lastTabletop, artDisabled, manifest })
          ? setCoverHeroVisible(true, src)
          : setCoverHeroVisible(false));
    }

    setCoverHeroVisible(false);

    if (shouldLoadVeranda({ ...lastTabletop, tabletopAttr, artDisabled, manifest })) {
      setNightTableVisible(false);
      return decodeAsset('veranda-table', !!isBoot).then((src) => {
        const curTabletopAttr = root?.dataset?.tabletop === 'true';
        const onCoverHero = shouldLoadCoverHero({ ...lastTabletop, artDisabled, manifest });
        return src && doc && !onCoverHero && shouldLoadVeranda({ ...lastTabletop, tabletopAttr: curTabletopAttr, artDisabled, manifest })
          ? setVerandaVisible(true, src)
          : setVerandaVisible(false);
      });
    }

    if (shouldLoadNightTable({ ...lastTabletop, tabletopAttr, artDisabled, manifest })) {
      setVerandaVisible(false);
      return decodeAsset('table-walnut-night', !!isBoot).then((src) => {
        const curTabletopAttr = root?.dataset?.tabletop === 'true';
        const onCoverHero = shouldLoadCoverHero({ ...lastTabletop, artDisabled, manifest });
        return src && doc && !onCoverHero && shouldLoadNightTable({ ...lastTabletop, tabletopAttr: curTabletopAttr, artDisabled, manifest })
          ? setNightTableVisible(true, src)
          : setNightTableVisible(false);
      });
    }

    setVerandaVisible(false);
    setNightTableVisible(false);
    return Promise.resolve(false);
  }

  function getAssetSrc(key) {
    if (artDisabled) return null;
    return resolveSrc(key);
  }

  function getPaperTexture(theme = 'daylight', { forcedColors = false } = {}) {
    if (artDisabled || forcedColors) return null;
    const key = theme === 'night_lamp' ? 'paper-newsprint-night' : 'paper-newsprint';
    return resolveSrc(key);
  }

  const isLoaded = (key) => cache.get(key)?.status === 'loaded';

  function mountBeatWoodcut(containerEl, beatNum, { label = '', cropPos = '', cropScale = 1, floatSide = '' } = {}) {
    if (!containerEl || !doc) return null;
    const key = BEAT_WOODCUT_KEYS[beatNum] || BEAT_WOODCUT_KEYS[1];
    const wrap = doc.createElement('div');
    const cropped = Boolean(cropPos);
    wrap.className = `clip-woodcut-wrap${cropped ? ' is-cropped' : ''}${floatSide ? ` float-${floatSide}` : ''}`;
    wrap.dataset.beatKey = key;
    if (cropPos) wrap.dataset.cropPos = cropPos;
    wrap.setAttribute('aria-hidden', 'true');
    const showImg = (src) => {
      wrap.textContent = '';
      const img = makeImg(`editorial-plate-img clip-woodcut-img${cropped ? ' is-cropped' : ''}`, src, '', label);
      if (cropPos && img.style) img.style.setProperty('--crop-pos', cropPos);
      if (cropped && Number(cropScale) > 0 && img.style) img.style.setProperty('--crop-scale', String(cropScale));
      wrap.appendChild(img);
    };
    if (!artDisabled && isLoaded(key)) showImg(cache.get(key).src);
    else {
      wrap.innerHTML = buildBeatFallbackSvg(beatNum);
      if (!artDisabled && resolveSrc(key)) decodeAsset(key, false).then((src) => { if (src && wrap.isConnected !== false) showImg(src); });
    }
    return containerEl.appendChild(wrap);
  }

  const isInitialArtSettled = () => artDisabled || bootTimedOut || !pendingBoot.size;
  const getStatus = () => ({
    artDisabled, mastheadFontStyle, fontRequested, fontLoaded, fontHref, verandaActive,
    nightTableActive, coverHeroActive, tabletopActive: verandaActive || nightTableActive || coverHeroActive,
    propsMountedCount,
    coverRequested: cache.has('masthead-engraving'), coverLoaded: isLoaded('masthead-engraving'),
    verandaRequested: cache.has('veranda-table'), verandaLoaded: isLoaded('veranda-table'),
    nightTableRequested: cache.has('table-walnut-night'), nightTableLoaded: isLoaded('table-walnut-night'),
    coverHeroRequested: cache.has('cover-hero'), coverHeroLoaded: isLoaded('cover-hero'),
    loadedIds: [...cache.keys()].filter(isLoaded),
    initialArtSettled: isInitialArtSettled(),
  });
  const destroy = () => { if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; } pendingBoot.clear(); };

  return {
    loadMastheadFont, loadCoverEngraving, syncTabletop, loadDeskProps, mountBeatWoodcut,
    getPaperTexture, getAssetSrc, isInitialArtSettled, getStatus, destroy,
  };
}
