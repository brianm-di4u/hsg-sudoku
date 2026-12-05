// Layer 3: Offline-first art & manifest-gated masthead font loader (WF-3 §4C, CD-WF3-04, CD-WF3-11).
import { BUDGETS, LIGHTING_PRESETS } from '../core/config.js';

export const BEAT_WOODCUT_KEYS = Object.freeze({
  1: 'clip-geology', 2: 'clip-landmarks', 3: 'clip-civic', 4: 'clip-legends',
});

const BEAT_FALLBACK_ICONS = Object.freeze({
  1: 'ic-vein-9dot', 2: 'ic-newsprint', 3: 'ic-paperclip', 4: 'ic-lamp',
});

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

export function shouldLoadVeranda({ theme, viewportWidth, forcedColors = false, artDisabled = false, manifest = null } = {}) {
  return !artDisabled && !forcedColors && theme === 'daylight'
    && Number(viewportWidth) >= LIGHTING_PRESETS.daylight.verandaMinWidthPx
    && typeof manifest?.['veranda-table']?.file === 'string';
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
  if (root?.dataset) root.dataset.mastheadFont = mastheadFontStyle;

  const cache = new Map(), pendingBoot = new Set();
  let bootTimedOut = false, bootTimer = null, fontRequested = false, fontLoaded = false, fontHref = null, verandaActive = false;
  let lastTabletop = { theme: 'daylight', viewportWidth: 0, forcedColors: false };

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

  function loadMastheadFont({ immediate = false } = {}) {
    const href = manifest.mastheadFontCss;
    if (!isSafeVendorCssPath(href) || !doc?.head) return { requested: false, style: mastheadFontStyle, href: null };
    if (fontRequested) return { requested: true, style: mastheadFontStyle, href: fontHref };
    fontRequested = true; fontHref = href;
    const onLoad = () => {
      fontLoaded = true;
      const fam = (manifest.mastheadFontFamily || '').trim();
      if (root?.style && SAFE_FONT_NAME.test(fam)) {
        root.style.setProperty('--fd', `'${fam}','CentralPressMastheadFallback','Newsreader','Georgia','Times New Roman',serif`);
      }
    };
    const inject = () => {
      if (doc.querySelector?.('link[data-hsg-masthead-font]')) { onLoad(); return; }
      const link = doc.createElement('link');
      link.rel = 'stylesheet'; link.href = href; link.dataset.hsgMastheadFont = 'true';
      if (link.addEventListener) link.addEventListener('load', onLoad, { once: true }); else link.onload = onLoad;
      doc.head.appendChild(link);
    };
    if (immediate) inject();
    else if (win?.requestAnimationFrame) win.requestAnimationFrame(inject);
    else setTimeout(inject, 0)?.unref?.();
    return { requested: true, style: mastheadFontStyle, href };
  }

  function loadCoverEngraving(slotEl) {
    if (!slotEl) return Promise.resolve(false);
    const svg = slotEl.querySelector?.('.cover-skyline-svg'), prev = slotEl.querySelector?.('#cover-engraving-img');
    if (artDisabled || !resolveSrc('masthead-engraving')) { svg?.removeAttribute?.('hidden'); if (prev) prev.hidden = true; return Promise.resolve(false); }
    return decodeAsset('masthead-engraving', true).then((src) => {
      if (!src || artDisabled || !doc) { svg?.removeAttribute?.('hidden'); return false; }
      const img = prev || slotEl.appendChild(makeImg('woodcut-img cover-engraving-img', src, 'cover-engraving-img'));
      img.src = src; img.hidden = false; svg?.setAttribute?.('hidden', '');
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

  function syncTabletop({ theme = 'daylight', viewportWidth = 0, forcedColors = false, isBoot = false } = {}) {
    lastTabletop = { theme, viewportWidth: +viewportWidth || 0, forcedColors: !!forcedColors };
    if (!shouldLoadVeranda({ ...lastTabletop, artDisabled, manifest })) return Promise.resolve(setVerandaVisible(false));
    return decodeAsset('veranda-table', !!isBoot).then((src) =>
      src && doc && shouldLoadVeranda({ ...lastTabletop, artDisabled, manifest }) ? setVerandaVisible(true, src) : setVerandaVisible(false));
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
      const img = makeImg(`woodcut-img clip-woodcut-img${cropped ? ' is-cropped' : ''}`, src, '', label);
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
    coverRequested: cache.has('masthead-engraving'), coverLoaded: isLoaded('masthead-engraving'),
    verandaRequested: cache.has('veranda-table'), verandaLoaded: isLoaded('veranda-table'),
    loadedIds: [...cache.keys()].filter(isLoaded),
    initialArtSettled: isInitialArtSettled(),
  });
  const destroy = () => { if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; } pendingBoot.clear(); };

  return { loadMastheadFont, loadCoverEngraving, syncTabletop, mountBeatWoodcut, isInitialArtSettled, getStatus, destroy };
}
