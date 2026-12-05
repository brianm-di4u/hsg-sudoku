import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { BUDGETS } from '../src/core/config.js';
import { runPipelineChecks } from '../tools/check-pipeline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ============================================================================
// OD-W1-03: Bundle Compaction (Split Build-Only Solver Batch Helpers to tools/)
//           & Amended Ceilings (<= 320/350 KB raw, <= 110 KB gz, verbatim inline.mjs)
// ============================================================================

test('OD-W1-03: BUDGETS and check-pipeline enforce <= 320/350 KB raw & <= 110 KB gz with projected telemetry', () => {
  assert.equal(BUDGETS.indexHtmlSoftBytes, 320 * 1024);
  assert.equal(BUDGETS.indexHtmlHardBytes, 350 * 1024);
  assert.equal(BUDGETS.indexHtmlGzipHardBytes, 110 * 1024);

  const res = runPipelineChecks(ROOT);
  assert.equal(res.ok, true, `check-pipeline failed: ${res.failures.join('; ')}`);
  assert.ok(res.telemetry.projectedBundle, 'Ruling 1 projectedBundle telemetry must be present');
  assert.ok(res.telemetry.projectedBundle.rawBytes > 0);
  assert.ok(res.telemetry.projectedBundle.gzipBytes > 0);
  assert.ok(res.telemetry.projectedBundle.rawBytes <= BUDGETS.indexHtmlSoftBytes);
  assert.ok(res.telemetry.projectedBundle.gzipBytes <= BUDGETS.indexHtmlGzipHardBytes);

  const cliOut = execFileSync(process.execPath, [path.join(ROOT, 'tools/check-pipeline.mjs')], { encoding: 'utf8' });
  assert.match(cliOut, /<=320\/350 KB, <=110 KB gz/);
  assert.match(cliOut, /proj=\d+\.\d+ KB raw \/ \d+\.\d+ KB gz/);

  // Negative & boundary guards on a minimal isolated fixture repo
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-sudoku-odw103-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json')));
    fs.writeFileSync(path.join(tmpDir, 'assets/manifest.json'), '{}\n');
    fs.writeFileSync(path.join(tmpDir, 'src/index.html'), '<html lang="en"><head><meta name="description" content="x"></head><body></body></html>\n');
    fs.writeFileSync(path.join(tmpDir, 'src/main.js'), 'export const ok = 1;\n');

    // 250 KB compressible HTML (would have failed old 220 KB cap, MUST PASS under OD-W1-03 320 KB soft cap)
    const html250 = `<!doctype html><html><body><!-- ${'a'.repeat(250 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html250);
    const r250 = runPipelineChecks(tmpDir);
    assert.equal(r250.ok, true, `250 KB HTML must pass OD-W1-03: ${r250.failures.join('; ')}`);
    assert.equal(r250.warnings.some((w) => w.includes('soft target')), false);

    // 330 KB compressible HTML (between 320 KB soft and 350 KB hard -> passes with soft warning)
    const html330 = `<!doctype html><html><body><!-- ${'b'.repeat(330 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html330);
    const r330 = runPipelineChecks(tmpDir);
    assert.equal(r330.ok, true, `330 KB HTML must pass hard cap with warning: ${r330.failures.join('; ')}`);
    assert.ok(r330.warnings.some((w) => w.includes('320 KB soft target')), '330 KB HTML must warn above 320 KB soft');

    // 360 KB HTML -> MUST FAIL > 350 KB hard raw cap
    const html360 = `<!doctype html><html><body><!-- ${'c'.repeat(360 * 1024)} --></body></html>\n`;
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html360);
    const r360 = runPipelineChecks(tmpDir);
    assert.equal(r360.ok, false, '360 KB HTML must fail > 350 KB hard raw budget');
    assert.ok(r360.failures.some((f) => f.includes('350 KB hard budget')));

    // High-entropy > 110 KB gzipped (under 350 KB raw) -> MUST FAIL > 110 KB gzip budget
    let seed = 0x12345678;
    const chunks = [];
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
    for (let i = 0; i < 160 * 1024; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      chunks.push(alphabet[(seed >>> 26) & 63]);
    }
    fs.writeFileSync(path.join(tmpDir, 'index.html'), `<!doctype html><html><body><!-- ${chunks.join('')} --></body></html>\n`);
    const rGz = runPipelineChecks(tmpDir);
    assert.equal(rGz.ok, false, '> 110 KB gzipped HTML must fail gzip hard budget');
    assert.ok(rGz.failures.some((f) => f.includes('110 KB hard budget')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
