import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as config from '../src/core/config.js';

test('the offline page carries live limits but no build budget or calibration tables', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const auditKey of ['indexHtmlGzipHardBytes', 'nightWoodcutColorMatrix', 'verandaMinWidthPx']) {
    assert.equal(html.includes(auditKey), false, auditKey);
  }
  for (const [live, audit] of [
    [config.GAME_LIMITS, config.BUDGETS],
    [config.BOARD_MATERIAL, config.MATERIAL_CONFIG],
  ]) {
    assert.ok(Object.isFrozen(live) && Object.isFrozen(audit));
    for (const [key, value] of Object.entries(live)) {
      assert.equal(audit[key], value, key);
      assert.ok(html.includes(key), key);
    }
  }
  assert.equal(config.VERANDA_MIN_WIDTH, config.LIGHTING_PRESETS.daylight.verandaMinWidthPx);
});

test('the two printed themes share one hardware shadow and navy plate definition', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const token of ['--psh:', '--dgas:', '--akpi:']) {
    assert.equal(html.split(token).length - 1, 1, token);
  }
});
