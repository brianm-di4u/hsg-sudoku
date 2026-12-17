// The portal owns its dialogs and all public data. The game only offers an earned time.
import { DAILY_MODES, DAILY_TIERS, MS_PER_DAY, isValidDateKey } from '../core/daily.js';

function eligible(r) {
  return r && DAILY_MODES.includes(r.mode) && DAILY_TIERS.includes(r.tier)
    && typeof r.pureNewsprint === 'boolean'
    && (r.dateKey === null || isValidDateKey(r.dateKey))
    && Number.isInteger(r.elapsedMs) && r.elapsedMs >= 1000 && r.elapsedMs <= MS_PER_DAY;
}

export function bindPortalScores(win, getTime, element, listen, focus) {
  const host = win?.parent, loc = win?.location;
  const web = loc?.protocol === 'https:' || loc?.protocol === 'http:';
  const open = element('cover-scores'), share = element('keepsake-score');
  const direct = element('cover-scores-link'), pause = element('pause-scores');
  const game = 'sudoku', channel = 'hsg-scores-v1', ids = new WeakMap();
  let ready = false, opener = null;

  function sync() {
    const canShare = ready && !!(win.crypto?.randomUUID || win.crypto?.getRandomValues) && !!eligible(getTime());
    if (share.hidden === !canShare) return;
    share.hidden = !canShare;
    share.parentElement.classList.toggle('has-scores', canShare);
    const proof = element('keepsake-share-btn');
    proof.querySelector('span').textContent = canShare ? 'Proof Card' : 'Share';
    proof.setAttribute('aria-label', canShare ? 'Copy Proof Card' : 'Copy Share Card');
  }

  function send(type, data) {
    try {
      host.postMessage({ channel, game, type, ...data }, loc.origin);
    } catch {
      ready = false;
      opener = null;
      open.hidden = pause.hidden = true;
      open.parentElement.classList.remove('has-scores');
      sync();
    }
  }

  if (web && host && host !== win && typeof loc.origin === 'string' && loc.origin !== 'null') {
    listen(win, 'message', ({ origin, source, data }) => {
      if (origin !== loc.origin || source !== host || !data || typeof data !== 'object'
          || Array.isArray(data) || data.game !== game || data.channel !== channel) return;
      if (data.type === 'ready') {
        ready = true;
        open.hidden = pause.hidden = false;
        open.parentElement.classList.add('has-scores');
        sync();
      } else if (data.type === 'closed' && opener) {
        if (!opener.closest('[hidden],[inert]') && focus(opener)) opener.scrollIntoView?.({block:'nearest'});
        opener = null;
      }
    });
    send('hello');
  } else if (web && host === win && loc.hostname === 'www.hsargames.com'
      && ['/g/sudoku/', '/g/sudoku/index.html'].includes(loc.pathname)) {
    direct.hidden = false;
    direct.parentElement.classList.add('has-scores');
  }

  return {
    sync,
    open(button = open) {
      if (!ready || (button !== open && button !== pause) || button.closest('[hidden],[inert]')) return;
      opener = button;
      send('open');
    },
    share() {
      if (!ready || share.closest('[hidden],[inert]')) return;
      const r = getTime();
      if (!eligible(r)) return;
      if (!ids.has(r)) {
        const id = win.crypto.randomUUID?.() || Array.from(win.crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
        ids.set(r, id);
      }
      const dimensions = { variant: r.mode, difficulty: r.tier, rules: r.pureNewsprint ? 'pure-newsprint' : 'standard' };
      if (r.dateKey) dimensions.date = r.dateKey;
      opener = share;
      send('share', { board: r.dateKey ? 'daily' : 'free', dimensions, value: r.elapsedMs, runId: ids.get(r) });
    },
  };
}
