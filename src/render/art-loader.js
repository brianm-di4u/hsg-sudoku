// Layer 3: Offline-first art & manifest-gated masthead font loader (WF-3 §4C, CD-WF3-04, CD-WF3-11, CD-WF6-30).
import { BUDGETS, LIGHTING_PRESETS } from '../core/config.js';

const F = Object.freeze;

export const BEAT_WOODCUT_KEYS = F({ 1: 'clip-geology', 2: 'clip-landmarks', 3: 'clip-civic', 4: 'clip-legends' });

export const DESK_PROP_BINDINGS = F([
  F({ id: 'prop-cedar-pencil-img', key: 'prop-cedar-pencil', cls: 'desk-prop-img prop-cedar-pencil-img', fallbackId: 'desk-cedar-pencil-svg' }),
  F({ id: 'prop-bevel-eraser-img', key: 'prop-bevel-eraser', cls: 'desk-prop-img prop-bevel-eraser-img' }),
  F({ id: 'prop-brass-loupe-img', key: 'prop-brass-loupe', cls: 'desk-prop-img prop-brass-loupe-img' }),
  F({ id: 'cover-clasp-img', key: 'broadsheet-clasp', cls: 'desk-prop-img broadsheet-clasp-img' }),
  F({ id: 'desk-clasp-img', key: 'broadsheet-clasp', cls: 'desk-prop-img broadsheet-clasp-img' }),
  F({ id: 'keepsake-seal-img', key: 'seal-wax-brass', cls: 'keepsake-seal-img' }),
  F({ id: 'pause-seal-img', key: 'seal-wax-brass', cls: 'pause-seal-img' }),
  F({ id: 'archivist-seal-img', key: 'seal-wax-brass', cls: 'archivist-seal-img', fallbackSelector: '.archivist-seal-svg' }),
]);

const BEAT_FALLBACK_ICONS = F({ 1: 'ic-vein-9dot', 2: 'ic-newsprint', 3: 'ic-paperclip', 4: 'ic-lamp' });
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

const canLoadTableLayer = (themeMatch, key, { theme, viewportWidth, forcedColors = false, artDisabled = false, manifest = null, tabletopAttr = false, showTabletop } = {}) => {
  const allow = showTabletop !== undefined
    ? Boolean(showTabletop)
    : (Number(viewportWidth) >= LIGHTING_PRESETS.daylight.verandaMinWidthPx || Boolean(tabletopAttr));
  return !artDisabled && !forcedColors && theme === themeMatch && allow && typeof manifest?.[key]?.file === 'string';
};

export const shouldLoadVeranda = (opts = {}) => canLoadTableLayer('daylight', 'veranda-table', opts);
export const shouldLoadNightTable = (opts = {}) => canLoadTableLayer('night_lamp', 'table-walnut-night', opts);
export const shouldLoadCoverHero = ({ screen, forcedColors = false, artDisabled = false, manifest = null } = {}) =>
  !artDisabled && !forcedColors && screen === 'cover' && Boolean(typeof manifest?.['cover-hero']?.file === 'string' || typeof manifest?.['cover-hero-night']?.file === 'string');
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
  let bootTimedOut = false, bootTimer = null, fontRequested = false, fontLoaded = false, fontSettled = false, fontHref = null;
  let verandaActive = false, nightTableActive = false, coverHeroActive = false, propsMountedCount = 0;
  let explicitScreen = null, deskPropsRequested = false, lastAllowedPropIds = null;
  let lastTabletop = { theme: 'daylight', viewportWidth: 0, forcedColors: false, screen: null, showTabletop: undefined };

  const resolveSrc = (key) => {
    const file = manifest[key]?.file;
    return typeof file === 'string' && SAFE_ASSET_FILE.test(file) ? `${assetBase}${file}` : null;
  };
  const isLoaded = (key) => cache.get(key)?.status === 'loaded';
  const setImgSrc = (el, src) => {
    if (!el || !src) return;
    const cur = typeof el.getAttribute === 'function' ? el.getAttribute('src') : el.src;
    if (cur !== src) {
      el.src = src;
      if (typeof el.getAttribute === 'function' && el.getAttribute('src') !== src) el.setAttribute?.('src', src);
    }
  };
  const makeImg = (cls, src, id = '', alt = '') => {
    const img = doc.createElement('img');
    if (id) img.id = id;
    img.className = cls; img.alt = alt; img.decoding = 'async'; setImgSrc(img, src);
    if (!alt) img.setAttribute('aria-hidden', 'true');
    return img;
  };

  function decodeAsset(key, trackBoot = false) {
    const src = resolveSrc(key);
    if (!src) return Promise.resolve(null);
    if (cache.has(key)) return cache.get(key).promise;
    const ImgCtor = ImageOpt || win?.Image || globalThis.Image;
    if (typeof ImgCtor !== 'function') return Promise.resolve(null);
    const rec = { status: 'loading', src, promise: null }, tracked = trackBoot && !bootTimedOut;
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
    let targetDoc = doc, opts = {};
    if (arg1 && typeof arg1 === 'object' && ('head' in arg1 || 'createElement' in arg1 || 'documentElement' in arg1)) {
      targetDoc = arg1; opts = (arg2 && typeof arg2 === 'object') ? arg2 : {};
    } else if (arg1 && typeof arg1 === 'object') opts = arg1;
    const onFontReady = typeof opts.onFontReady === 'function' ? opts.onFontReady : null;
    const d = targetDoc || doc, targetRoot = d?.documentElement || root, href = manifest.mastheadFontCss;
    if (!isSafeVendorCssPath(href) || !d?.head) return { requested: false, style: mastheadFontStyle, href: null };

    const flushFontReady = (cbs) => {
      const list = cbs || fontReadyListeners.splice(0, fontReadyListeners.length);
      const notify = () => { for (let i = 0; i < list.length; i++) try { list[i](); } catch {} };
      if (typeof d.fonts?.load === 'function') {
        try { Promise.resolve(d.fonts.load('700 24px "Old Standard TT"')).then(notify, notify); return; } catch {}
      }
      notify();
    };
    if (fontRequested) {
      if (onFontReady) {
        if (fontLoaded) flushFontReady([onFontReady]);
        else if (fontSettled) try { onFontReady(); } catch {}
        else fontReadyListeners.push(onFontReady);
      }
      return { requested: true, style: mastheadFontStyle, href: fontHref };
    }
    fontRequested = true; fontHref = href;
    if (onFontReady) fontReadyListeners.push(onFontReady);
    const onLoad = () => {
      if (fontSettled) return;
      fontSettled = true; fontLoaded = true;
      const fam = (manifest.mastheadFontFamily || 'Grenze Gotisch').trim();
      if (targetRoot?.style) {
        if (SAFE_FONT_NAME.test(fam)) targetRoot.style.setProperty('--font-masthead', `'${fam}','CentralPressMastheadFallback','Old Standard TT','Georgia',serif`);
        targetRoot.style.setProperty('--fd', FONT_STACK_SERIF_DISPLAY);
        targetRoot.style.setProperty('--font-serif-display', FONT_STACK_SERIF_DISPLAY);
        targetRoot.style.setProperty('--fb', FONT_STACK_BODY);
        targetRoot.style.setProperty('--fu', FONT_STACK_UI);
      }
      flushFontReady();
    };
    const onError = () => {
      if (fontSettled) return;
      fontSettled = true;
      const list = fontReadyListeners.splice(0, fontReadyListeners.length);
      for (let i = 0; i < list.length; i++) try { list[i](); } catch {}
    };
    const inject = () => {
      if (d.querySelector?.('link[data-hsg-masthead-font]')) { onLoad(); return; }
      const link = d.createElement('link');
      link.rel = 'stylesheet'; link.href = href; link.dataset.hsgMastheadFont = 'true';
      if (link.addEventListener) {
        link.addEventListener('load', onLoad, { once: true });
        link.addEventListener('error', onError, { once: true });
      } else { link.onload = onLoad; link.onerror = onError; }
      d.head.appendChild(link);
    };
    if (opts.immediate) inject();
    else if (win?.requestAnimationFrame) win.requestAnimationFrame(inject);
    else setTimeout(inject, 0)?.unref?.();
    return { requested: true, style: mastheadFontStyle, href };
  }

  const resolveCoverKey = (theme) => (theme === 'night_lamp' && resolveSrc('masthead-engraving-night') ? 'masthead-engraving-night' : 'masthead-engraving');
  const resolveCoverHeroKey = (theme) => (theme === 'night_lamp' && resolveSrc('cover-hero-night') ? 'cover-hero-night' : 'cover-hero');

  function applyCoverEngravingSrc(img, theme) {
    if (!img || artDisabled || lastTabletop.forcedColors) return;
    const targetKey = resolveCoverKey(theme);
    decodeAsset(targetKey, false).then((src) => {
      if (!src || artDisabled || lastTabletop.forcedColors) return;
      if (targetKey === resolveCoverKey(lastTabletop.theme)) setImgSrc(img, src);
    });
  }

  function loadCoverEngraving(slotEl, { theme } = {}) {
    if (theme) lastTabletop.theme = theme;
    if (!slotEl) return Promise.resolve(false);
    const svg = slotEl.querySelector?.('.cover-skyline-svg'), prev = slotEl.querySelector?.('#cover-engraving-img');
    const targetKey = resolveCoverKey(theme || lastTabletop.theme);
    if (artDisabled || !resolveSrc(targetKey)) {
      svg?.removeAttribute?.('hidden');
      if (prev) prev.hidden = true;
      return Promise.resolve(false);
    }
    return decodeAsset(targetKey, true).then((src) => {
      if (!src || artDisabled || !doc) { svg?.removeAttribute?.('hidden'); return false; }
      const img = prev || slotEl.appendChild(makeImg('woodcut-img cover-engraving-img', src, 'cover-engraving-img'));
      setImgSrc(img, src); img.hidden = false; svg?.setAttribute?.('hidden', '');
      if (lastTabletop.screen !== 'desk' && resolveCoverKey(lastTabletop.theme) !== targetKey) applyCoverEngravingSrc(img, lastTabletop.theme);
      return true;
    });
  }

  function setTableLayerVisible(id, cls, show, src = '') {
    let layer = doc?.getElementById?.(id);
    const isNight = id === 'night-table-layer';
    if (!show) {
      if (layer) layer.hidden = true;
      if (isNight) nightTableActive = false; else verandaActive = false;
      return false;
    }
    const shell = doc?.getElementById?.('app-shell') || doc?.body;
    if (!layer && shell) layer = shell.insertBefore(makeImg(cls, src, id), shell.firstChild || null);
    else if (layer) { setImgSrc(layer, src); layer.hidden = false; }
    if (isNight) nightTableActive = true; else verandaActive = true;
    return true;
  }
  const setVerandaVisible = (show, src = '') => setTableLayerVisible('veranda-table-layer', 'veranda-table-img', show, src);
  const setNightTableVisible = (show, src = '') => setTableLayerVisible('night-table-layer', 'veranda-table-img night-table-img', show, src);

  function setCoverHeroVisible(show, src = '', isNightHero = false) {
    let layer = doc?.getElementById?.('cover-hero-layer');
    const scrim = doc?.getElementById?.('cover-hero-scrim');
    if (root?.dataset) root.dataset.heroNight = (show && isNightHero) ? 'true' : 'false';
    if (!show) { if (layer) layer.hidden = true; if (scrim) scrim.hidden = true; coverHeroActive = false; return false; }
    if (layer) {
      if (layer.tagName === 'IMG') { setImgSrc(layer, src); layer.hidden = false; }
      else {
        let img = layer.querySelector?.('img');
        if (!img && doc) img = layer.appendChild(makeImg('cover-hero-img', src));
        if (img) { setImgSrc(img, src); img.hidden = false; }
        layer.hidden = false;
      }
    } else {
      const shell = doc?.getElementById?.('app-shell') || doc?.body;
      if (shell && doc) layer = shell.insertBefore(makeImg('veranda-table-img cover-hero-img', src, 'cover-hero-layer'), shell.firstChild || null);
    }
    coverHeroActive = Boolean(layer);
    if (scrim) scrim.hidden = !coverHeroActive;
    return coverHeroActive;
  }

  function setPropFallbackHidden(targetDoc, el, binding, hideFallback) {
    if (!binding) return;
    const fb = binding.fallbackId
      ? (targetDoc?.getElementById?.(binding.fallbackId) || null)
      : (binding.fallbackSelector ? (el?.parentNode?.querySelector?.(binding.fallbackSelector) || targetDoc?.querySelector?.(binding.fallbackSelector) || null) : null);
    if (!fb) return;
    if (hideFallback) fb.setAttribute?.('hidden', ''); else fb.removeAttribute?.('hidden');
  }

  function hideDeskPropsInDoc(targetDoc, restoreIds = lastAllowedPropIds) {
    if (!targetDoc) return;
    for (let i = 0; i < DESK_PROP_BINDINGS.length; i++) {
      const b = DESK_PROP_BINDINGS[i], el = targetDoc.getElementById?.(b.id);
      if (el) el.hidden = true;
      if (!restoreIds || restoreIds.has(b.id)) setPropFallbackHidden(targetDoc, el, b, false);
    }
    propsMountedCount = 0;
  }

  const normalizeAllowedPropIds = (arg) => (arg instanceof Set ? arg : (Array.isArray(arg) ? new Set(arg) : null));
  function isPropElementHidden(el) {
    if (!el || el.hidden || el.hasAttribute?.('hidden')) return true;
    if (typeof el.closest === 'function') { try { if (el.closest('[hidden]')) return true; } catch {} }
    return false;
  }

  function loadDeskProps(targetDoc = doc, allowedOrOpts) {
    const d = targetDoc || doc;
    let allowedSet = normalizeAllowedPropIds(allowedOrOpts), forcedColors = lastTabletop.forcedColors;
    if (!allowedSet && allowedOrOpts && typeof allowedOrOpts === 'object') {
      if ('forcedColors' in allowedOrOpts) forcedColors = Boolean(allowedOrOpts.forcedColors);
      if ('allowedIds' in allowedOrOpts && allowedOrOpts.allowedIds != null) allowedSet = normalizeAllowedPropIds(allowedOrOpts.allowedIds);
    }
    deskPropsRequested = true;
    lastAllowedPropIds = allowedSet ? new Set(allowedSet) : null;
    if (!d) return Promise.resolve({ loaded: 0, hidden: true });
    if (artDisabled || forcedColors || d.documentElement?.dataset?.forcedColors === 'true') {
      hideDeskPropsInDoc(d, allowedSet);
      return Promise.resolve({ loaded: 0, hidden: true });
    }
    const jobs = [];
    for (let i = 0; i < DESK_PROP_BINDINGS.length; i++) {
      const binding = DESK_PROP_BINDINGS[i], { id, key, cls } = binding;
      const el = d.getElementById?.(id);
      if (!el) continue;
      if (allowedSet && !allowedSet.has(id)) { el.hidden = true; continue; }
      if (!allowedSet && isPropElementHidden(el)) continue;
      if (!resolveSrc(key)) { el.hidden = true; setPropFallbackHidden(d, el, binding, false); continue; }
      if (!isLoaded(key)) el.hidden = true;
      jobs.push(decodeAsset(key, false).then((src) => {
        const nowForced = lastTabletop.forcedColors || d.documentElement?.dataset?.forcedColors === 'true';
        if (!src || artDisabled || nowForced) {
          el.hidden = true;
          if (!lastAllowedPropIds || lastAllowedPropIds.has(id)) setPropFallbackHidden(d, el, binding, false);
          return false;
        }
        if (lastAllowedPropIds && !lastAllowedPropIds.has(id)) { el.hidden = true; return false; }
        if (el.tagName === 'IMG') {
          setImgSrc(el, src);
          el.decoding = 'async'; el.setAttribute?.('aria-hidden', 'true'); el.hidden = false;
        } else {
          let img = el.querySelector?.('img');
          if (!img && d.createElement) img = el.appendChild(makeImg(cls, src));
          setImgSrc(img, src);
          el.hidden = false;
        }
        setPropFallbackHidden(d, el, binding, true);
        return true;
      }));
    }
    if (!jobs.length) { propsMountedCount = 0; return Promise.resolve({ loaded: 0, hidden: false }); }
    return Promise.all(jobs).then((res) => ({ loaded: (propsMountedCount = res.filter(Boolean).length), hidden: false }));
  }

  function syncTabletop({ theme = 'daylight', viewportWidth = 0, forcedColors = false, isBoot = false, screen, showTabletop } = {}) {
    if (screen !== undefined) explicitScreen = screen;
    let resolvedScreen = explicitScreen;
    if (resolvedScreen == null && doc?.getElementById) {
      const fc = doc.getElementById('front-cover');
      if (fc) resolvedScreen = fc.hidden ? 'desk' : 'cover';
    }
    const resolvedShow = showTabletop !== undefined ? Boolean(showTabletop) : undefined;
    lastTabletop = { theme, viewportWidth: +viewportWidth || 0, forcedColors: !!forcedColors, screen: resolvedScreen, showTabletop: resolvedShow };
    const tabletopAttr = resolvedShow !== undefined ? resolvedShow : (root?.dataset?.tabletop === 'true');

    if (artDisabled || lastTabletop.forcedColors) {
      setCoverHeroVisible(false); setVerandaVisible(false); setNightTableVisible(false);
      hideDeskPropsInDoc(doc);
      return Promise.resolve(false);
    }
    if (deskPropsRequested && propsMountedCount === 0 && doc && (!lastAllowedPropIds || lastAllowedPropIds.size > 0)) {
      loadDeskProps(doc, { allowedIds: lastAllowedPropIds, forcedColors: false });
    }
    const coverEngImg = doc?.getElementById?.('cover-engraving-img');
    if (resolvedScreen === 'cover' && coverEngImg && !coverEngImg.hidden) applyCoverEngravingSrc(coverEngImg, theme);

    if (shouldLoadCoverHero({ screen: resolvedScreen, forcedColors: lastTabletop.forcedColors, artDisabled, manifest })) {
      setVerandaVisible(false); setNightTableVisible(false);
      const heroKey = resolveCoverHeroKey(theme);
      return decodeAsset(heroKey, !!isBoot).then((src) =>
        src && doc && shouldLoadCoverHero({ ...lastTabletop, artDisabled, manifest }) && heroKey === resolveCoverHeroKey(lastTabletop.theme)
          ? setCoverHeroVisible(true, src, heroKey === 'cover-hero-night')
          : (shouldLoadCoverHero({ ...lastTabletop, artDisabled, manifest }) ? coverHeroActive : setCoverHeroVisible(false)));
    }

    setCoverHeroVisible(false);
    const mountTable = (key, checkFn, showFn, hideOther) => {
      hideOther(false);
      return decodeAsset(key, !!isBoot).then((src) => {
        const curAttr = lastTabletop.showTabletop !== undefined ? lastTabletop.showTabletop : (root?.dataset?.tabletop === 'true');
        const onCover = shouldLoadCoverHero({ ...lastTabletop, artDisabled, manifest });
        return src && doc && !onCover && checkFn({ ...lastTabletop, tabletopAttr: curAttr, artDisabled, manifest })
          ? showFn(true, src)
          : showFn(false);
      });
    };
    if (shouldLoadVeranda({ ...lastTabletop, tabletopAttr, artDisabled, manifest })) {
      return mountTable('veranda-table', shouldLoadVeranda, setVerandaVisible, setNightTableVisible);
    }
    if (shouldLoadNightTable({ ...lastTabletop, tabletopAttr, artDisabled, manifest })) {
      return mountTable('table-walnut-night', shouldLoadNightTable, setNightTableVisible, setVerandaVisible);
    }
    setVerandaVisible(false); setNightTableVisible(false);
    return Promise.resolve(false);
  }

  function mountBeatWoodcut(containerEl, beatNum, { label = '', cropPos = '', cropScale = 1, floatSide = '' } = {}) {
    if (!containerEl || !doc) return null;
    const key = BEAT_WOODCUT_KEYS[beatNum] || BEAT_WOODCUT_KEYS[1], wrap = doc.createElement('div'), cropped = Boolean(cropPos);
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
    coverRequested: cache.has('masthead-engraving') || cache.has('masthead-engraving-night'),
    coverLoaded: isLoaded('masthead-engraving') || isLoaded('masthead-engraving-night'),
    verandaRequested: cache.has('veranda-table'), verandaLoaded: isLoaded('veranda-table'),
    nightTableRequested: cache.has('table-walnut-night'), nightTableLoaded: isLoaded('table-walnut-night'),
    coverHeroRequested: cache.has('cover-hero') || cache.has('cover-hero-night'), coverHeroLoaded: isLoaded('cover-hero') || isLoaded('cover-hero-night'),
    loadedIds: [...cache.keys()].filter(isLoaded),
    initialArtSettled: isInitialArtSettled(),
  });

  return {
    loadMastheadFont, loadCoverEngraving, syncTabletop, loadDeskProps, mountBeatWoodcut,
    getPaperTexture: (theme = 'daylight', { forcedColors = false } = {}) =>
      (artDisabled || forcedColors ? null : resolveSrc(theme === 'night_lamp' ? 'paper-newsprint-night' : 'paper-newsprint')),
    getAssetSrc: (key) => (artDisabled ? null : resolveSrc(key)),
    isInitialArtSettled, getStatus,
    destroy: () => { if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; } pendingBoot.clear(); },
  };
}
