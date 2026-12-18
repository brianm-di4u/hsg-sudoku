// Compare intended ink with the actual surface under the glyph, including its lighting.
// Capture twice with identical layout. WebKit text fill hides lettering only.
import fs from 'node:fs/promises';
import path from 'node:path';

export const expanded = process.env.HSG_PRINT_PROOF === '1';
// Machado, Oliveira, Fernandes (2009) severity 1.0 CVD simulation matrices in linear RGB.
const MACHADO_MATRICES = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.011820, 0.042940, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.303900],
  ],
};

function luminances(rgb) {
  const [r, g, b] = rgb.map(v => v < 11 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4);
  return Object.values(MACHADO_MATRICES).map(matrix =>
    matrix.reduce((sum, [x, y, z], i) => sum + [.2126, .7152, .0722][i] *
      Math.max(0, Math.min(1, x * r + y * g + z * b)), .05));
}

export function ratio(ink, backing) {
  const bg = luminances(backing);
  return Math.min(...luminances(ink).map((v, i) => Math.max(bg[i] / v, v / bg[i])));
}

export async function paper(t, name, selector, textSelector = selector) {
  const { x, y, width, height } = await t.page.locator(selector).boundingBox();
  const clip = { x: Math.max(0, Math.floor(x)), y: Math.max(0, Math.floor(y)), width: Math.ceil(width), height: Math.ceil(height) };
  const shot = style => t.page.screenshot({ clip, style, scale: 'css' });
  const face = await shot();
  // Forced colors can override transparent text fill. Hide just the ink
  // with a DOM Range wrapper, retaining the system button face and frame.
  let stock;
  if (await t.page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
    const masks = await t.page.evaluateHandle(sel => Array.from(document.querySelectorAll(sel), el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const mask = document.createElement('span');
      mask.style.visibility = 'hidden';
      range.surroundContents(mask);
      return mask;
    }), textSelector);
    try {
      stock = await shot();
    } finally {
      await masks.evaluate(spans => spans.forEach(s => s.replaceWith(...s.childNodes)));
      await masks.dispose();
    }
  } else {
    stock = await shot(textSelector + '{-webkit-text-fill-color:transparent!important;text-shadow:none!important}');
  }
  if (expanded) {
    await fs.mkdir(t.shotDir, { recursive: true });
    await fs.writeFile(path.join(t.shotDir, name + '.png'), face);
  }
  return t.page.evaluate(async ({ images, clip, textSelector }) => {
    async function pixels(data) {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const sheet = document.createElement('canvas');
      sheet.width = img.width;
      sheet.height = img.height;
      const ctx = sheet.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height).data;
    }
    const [face, base] = await Promise.all(images.map(pixels));
    return Array.from(document.querySelectorAll(textSelector), node => {
      const style = getComputedStyle(node);
      const range = document.createRange();
      range.selectNodeContents(node);
      const colors = new Set();
      const bounds = [Infinity, Infinity, -Infinity, -Infinity];
      for (const r of range.getClientRects()) {
        for (let y = Math.max(0, Math.floor(r.top - clip.y)); y < Math.min(r.bottom - clip.y, clip.height); y++) {
          for (let x = Math.max(0, Math.floor(r.left - clip.x)); x < Math.min(r.right - clip.x, clip.width); x++) {
            const k = (y * clip.width + x) * 4;
            if ([0, 1, 2].every(c => Math.abs(face[k+c] - base[k+c]) < 3)) continue;
            colors.add([base[k], base[k+1], base[k+2]].join());
            bounds[0] = Math.min(bounds[0], x);
            bounds[1] = Math.min(bounds[1], y);
            bounds[2] = Math.max(bounds[2], x);
            bounds[3] = Math.max(bounds[3], y);
          }
        }
      }
      let opacity = 1;
      for (let p = node; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
      return { name: node.id || node.className, text: node.textContent, font: parseFloat(style.fontSize),
        ink: style.color.match(/\d+/g).slice(0,3).map(Number), opacity, bounds,
        backings: Array.from(colors, c => c.split(',').map(Number)) };
    });
  }, { images: [face, stock].map(b => b.toString('base64')), clip, textSelector });
}

export function checkPrint(t, label, samples) {
  for (const { name, text, ink, opacity, font, bounds, backings } of samples) {
    const score = backings.length ? Math.min(...backings.map(bg =>
      ratio(ink.map((v, i) => v * opacity + bg[i] * (1 - opacity)), bg))) : 0;
    const observation = { label, name, text, ink, opacity, font, bounds, colors: backings.length, ratio: +score.toFixed(3) };
    t.log(JSON.stringify(observation));
    t.expect(font >= 11 && score >= 4.5, JSON.stringify(observation));
  }
}


async function exercise(t, selector, variant, touch) {
  const { page } = t;
  const key = page.locator(selector);
  await key.scrollIntoViewIfNeeded({ timeout: 3000 });
  const before = await t.state();
  const label = variant + '-' + (await key.getAttribute('id') || await key.textContent()).replace(/\W/g, '-');
  const states = [];
  async function record(step) {
    const info = await key.evaluate(el => {
      const s = getComputedStyle(el), rect = el.getBoundingClientRect();
      const rgb = value => value.match(/\d+/g).slice(0,3).map(Number);
      return { step: el.matches(':active'), hover: el.matches(':hover'),
        focused: el.matches(':focus-visible') && parseFloat(s.outlineWidth) >= 2 && s.outlineStyle !== 'none',
        w: rect.width, h: rect.height, ink: rgb(s.color), stops: (s.backgroundImage.match(/rgb\([^)]+\)/g) || [s.backgroundColor]).map(rgb) };
    });
    const min = Math.min(...info.stops.map(bg => ratio(info.ink, bg)));
    states.push([step, info, min]);
    t.expect(min >= 4.5 && info.w >= 44 && info.h >= 44, label + ' ' + step + ' ' + JSON.stringify(info));
    if (step === 'focus') t.expect(info.focused, label + ' keyboard outline');
    if (step === 'hover') t.expect(info.hover, label + ' fine pointer');
    if (step === 'down') t.expect(info.step, label + ' active mouse');
    if (expanded || step === 'down') checkPrint(t, label + '-' + step, await paper(t, label + '-' + step, selector));
  }
  await record('rest');
  const { x, y, width, height } = await key.boundingBox();
  if (touch) {
    const pt = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    const dispatch = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
    await dispatch('touchStart', pt);
    await record('touch');
    await dispatch('touchMove', { x: 2, y: pt.y });
    await dispatch('touchCancel');
  } else {
    await page.mouse.move(x + width / 2, y + height / 2);
    await record('hover');
    await page.mouse.down();
    await record('down');
    await page.mouse.move(1, 1);
    await page.mouse.up();
  }
  await record('cancel');
  await key.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await record('focus');
  await page.keyboard.down('Space');
  await record('space');
  await page.keyboard.press('Tab');
  await page.keyboard.up('Space');
  await page.keyboard.press('Shift+Tab');
  t.log(JSON.stringify({ label, states }));
  const after = await t.state();
  t.equal([after.activeDrawer, after.grid, after.manualNotes, after.undoDepth],
    [before.activeDrawer, before.grid, before.manualNotes, before.undoDepth], label + ' cancelled press preserved sheet');
}

async function inspect(t, variant, touch) {
  const { page } = t;
  const dateKey = '2026-12-12';
  const act = (...args) => t.game('act', ...args);
  const press = sel => page.locator(sel).click({ timeout: 3000 });
  const inspectKey = sel => exercise(t, sel, variant, touch);
  await act('setDate', dateKey);
  await act('setPrefs', { theme: variant.startsWith('night') ? 'night_lamp' : 'daylight', highContrast: variant.endsWith('hc') });
  await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey });
  await act('toggleNote', { cell: 0, digit: 9 });
  await t.waitIdle();
  for (const [opener, drawer] of [['btn-edition', 'editions'], ['btn-menu', 'pressroom']]) {
    await press('#' + opener);
    const close = '#btn-close-' + drawer;
    await inspectKey(close);
    await page.locator(close).press('Enter', { timeout: 3000 });
    t.equal(await page.evaluate(() => document.activeElement.id), opener, 'close returns to ' + opener);
    t.equal((await t.state()).manualNotes[0], 256, 'draft retained');
  }
  await press('#btn-edition');
  await press('#ed-daily-tiers button:nth-child(2)');
  await inspectKey('#editions-confirm-go');
  await press('#editions-confirm-keep');
  await press('#btn-close-editions');
  await press('#btn-pause');
  await press('#pause-btn-restart');
  await inspectKey('#pause-restart-go');
  await press('#pause-restart-cancel');
  await press('#btn-resume');
  await act('hint');
  await inspectKey('#consult-dock .btn-primary-sm');
  t.equal((await page.locator('#consult-dock .btn-primary-sm').textContent()).trim(), 'Explain Why', 'cancellation retains first hint');
  await t.game('scene', 'solved');
  await t.waitIdle();
  await press('#keepsake-share-btn');
  await inspectKey('#keepsake-share-copy');
  await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: '2026-12-13' });
  await act('toggleNote', { cell: (await t.state()).grid.indexOf(0), digit: 9 });
  await act('pause');
  await act('resume');
  await page.evaluate(() => {
    const key = 'hsg-sudoku:save:v1';
    const oldValue = localStorage.getItem(key), remote = JSON.parse(oldValue);
    remote.tabId = 'other-editor';
    remote.revision += 5;
    const slot = remote.slots[remote.activeSlotIndex];
    slot.grid[slot.grid.indexOf(0)] = 4;
    slot.moveCount++;
    const newValue = JSON.stringify(remote);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue, oldValue }));
  });
  await press('#btn-menu');
  await inspectKey('#pressroom-wire-actions .btn-primary-sm');
}

export const tests = ['day', 'night'].map(light => ({
  name: light + ' semantic faces retain ink, cancelled drafts and both drawer returns',
  reducedMotion: true,
  async run(t) {
    const { page } = t;
    const touch = t.viewport === 'mobile' && t.browser === 'chromium' ? await page.context().newCDPSession(page) : null;
    for (const mode of expanded ? ['art', 'fallback', 'hc', 'forced'] : ['art']) {
      if (mode !== 'art') {
        await page.evaluate(() => localStorage.clear());
        await page.goto(t.origin + '/index.html?art=' + (mode === 'fallback' ? '0' : '1'));
        await page.waitForFunction(() => !!window.__game);
      }
      if (mode === 'forced') await page.emulateMedia({ forcedColors: 'active', colorScheme: light === 'night' ? 'dark' : 'light' });
      await inspect(t, light + '-' + mode, touch);
    }
  },
}));
