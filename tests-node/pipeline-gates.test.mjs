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

function makeFixtureRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-sudoku-gates-'));
  fs.mkdirSync(path.join(dir, 'src/core'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'art-src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json')));
  fs.writeFileSync(
    path.join(dir, 'src/index.html'),
    '<!doctype html><html lang="en"><head><meta name="description" content="test"></head><body></body></html>\n',
  );
  fs.writeFileSync(path.join(dir, 'src/main.js'), 'export const ok = 1;\n');
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html lang="en"><body>ok</body></html>\n');
  fs.writeFileSync(path.join(dir, 'assets/masthead-engraving.webp'), Buffer.alloc(1024, 0x52));
  fs.writeFileSync(path.join(dir, 'assets/veranda-table.webp'), Buffer.alloc(1024, 0x52));
  fs.writeFileSync(
    path.join(dir, 'art-src/art.json'),
    `${JSON.stringify({
      items: [
        { name: 'masthead-engraving', src: 'painted/masthead-engraving.jpg', keyPaperLuma: true },
        { name: 'veranda-table', src: 'painted/veranda-table.jpg' },
      ],
    }, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(dir, 'assets/manifest.json'),
    `${JSON.stringify({
      'masthead-engraving': { file: 'masthead-engraving.webp', w: 960, h: 180, bytes: 1024, opaquePaperInteriorPx: 0 },
      'veranda-table': { file: 'veranda-table.webp', w: 1024, h: 640, bytes: 1024 },
    }, null, 2)}\n`,
  );
  return dir;
}

test('W6-S4-11: live repo passes all 4 WF-6 CI gates under pure-Node check-pipeline', () => {
  const res = runPipelineChecks(ROOT);
  assert.equal(res.ok, true, `check-pipeline failed: ${res.failures.join('; ')}`);
  // WAVE-STANDARDS §6: <1000 ms pure-Node SLA is verified on standalone idle CLI runs, not under parallel node --test worker load.
  assert.ok(Number.isFinite(res.telemetry.elapsedMs) && res.telemetry.elapsedMs >= 0, `invalid elapsedMs=${res.telemetry.elapsedMs}`);
  assert.equal(res.telemetry.vendor.fontBundled, true, 'OD-W1-01: Owner-approved Grenze Gotisch 700 must be bundled in vendor/');
  assert.equal(res.telemetry.vendor.mastheadFontStyle, 'hybrid', 'OD-W1-01: manifest.mastheadFontStyle must be hybrid');

  // Gate 1: opaquePaperInteriorPx === 0 on transparent woodcuts + <=3584 KB WebPs (OD-W5-01) + 0 vendor/*.woff2
  assert.equal(res.telemetry.assets.manifestAssetCount, 25);
  assert.equal(res.telemetry.assets.woodcutCount, 2);
  assert.equal(res.telemetry.assets.woodcutOpaquePaperMax, 0);
  assert.ok(res.telemetry.assets.webpTotalBytes > 0 && res.telemetry.assets.webpTotalBytes <= BUDGETS.webpTotalHardBytes);

  // Gate 2: 33-62px radial clearance math (0.0px overlap)
  assert.ok(res.telemetry.radialWorst.caretWallClear >= 0.75 - 1e-9);
  assert.ok(res.telemetry.radialWorst.caretChamferClear >= 0.90);
  assert.ok(res.telemetry.radialWorst.conflictVeinClear >= 0.80);
  assert.ok(res.telemetry.radialWorst.hintVeinWallClear >= 0.35 - 1e-9);
  assert.ok(res.telemetry.radialWorst.hintSideNoteClear >= 1.20);
  assert.ok(res.telemetry.radialWorst.focusNeighborClear >= 0.25 - 1e-9);

  // Gate 3: 544-pair linear-RGB Machado 2009 CVD + calibrated HC hairlines + Night RM refusal
  assert.equal(res.telemetry.cvd.totalPairs, 544);
  assert.ok(res.telemetry.cvd.dayMinClean >= 4.5 && res.telemetry.cvd.dayMinGrain >= 4.5);
  assert.ok(res.telemetry.cvd.nightMinClean >= 4.5 && res.telemetry.cvd.nightMinGrain >= 4.5);
  assert.ok(res.telemetry.cvd.hcDayHairMin >= 3.0 && res.telemetry.cvd.hcNightHairMin >= 3.0);
  assert.ok(res.telemetry.cvd.nightRmDeltaCr >= 1.25 && res.telemetry.cvd.nightRmTextMin >= 5.6);

  // Gate 4: OD-W5-01 <= 650/750 KB raw / <= 210 KB gzip
  assert.ok(res.telemetry.indexHtml.rawBytes <= BUDGETS.indexHtmlHardBytes);
  assert.ok(res.telemetry.indexHtml.gzipBytes <= BUDGETS.indexHtmlGzipHardBytes);

  const cliOut = execFileSync(process.execPath, [path.join(ROOT, 'tools/check-pipeline.mjs')], { encoding: 'utf8' });
  assert.match(cliOut, /woodcuts=2 opaquePaper=0/);
  assert.match(cliOut, /cvd=544\/544/);
  assert.match(cliOut, /radial\[33\.\.62\]=0px-overlap/);
  assert.match(cliOut, /<=650\/750 KB, <=210 KB gz/);
});

test('W6-S4-11: negative guards reject missing/nonzero opaquePaperInteriorPx, >3584 KB WebPs & broken vendor font bundles', () => {
  const dir = makeFixtureRepo();
  try {
    // Baseline fixture passes
    const base = runPipelineChecks(dir);
    assert.equal(base.ok, true, `Fixture baseline failed: ${base.failures.join('; ')}`);
    assert.equal(base.telemetry.assets.woodcutCount, 1);

    // Guard 1a: missing opaquePaperInteriorPx on a woodcut MUST FAIL
    const manPath = path.join(dir, 'assets/manifest.json');
    const manMissing = JSON.parse(fs.readFileSync(manPath, 'utf8'));
    delete manMissing['masthead-engraving'].opaquePaperInteriorPx;
    fs.writeFileSync(manPath, `${JSON.stringify(manMissing, null, 2)}\n`);
    const rMiss = runPipelineChecks(dir);
    assert.equal(rMiss.ok, false, 'Missing opaquePaperInteriorPx on woodcut must fail');
    assert.ok(rMiss.failures.some((f) => f.includes('CD-WF6-05') && f.includes('masthead-engraving.webp')));

    // Guard 1b: non-zero opaquePaperInteriorPx on a woodcut MUST FAIL
    manMissing['masthead-engraving'].opaquePaperInteriorPx = 4;
    fs.writeFileSync(manPath, `${JSON.stringify(manMissing, null, 2)}\n`);
    const rNonZero = runPipelineChecks(dir);
    assert.equal(rNonZero.ok, false, 'Non-zero opaquePaperInteriorPx must fail');
    assert.ok(rNonZero.failures.some((f) => f.includes('CD-WF6-05') && f.includes('got 4')));

    // Restore valid woodcut audit
    manMissing['masthead-engraving'].opaquePaperInteriorPx = 0;
    fs.writeFileSync(manPath, `${JSON.stringify(manMissing, null, 2)}\n`);

    // Guard 2: total WebPs > 3584 KB (OD-W5-01) MUST FAIL
    fs.writeFileSync(path.join(dir, 'assets/veranda-table.webp'), Buffer.alloc(3585 * 1024, 0x52));
    manMissing['veranda-table'].bytes = 3585 * 1024;
    fs.writeFileSync(manPath, `${JSON.stringify(manMissing, null, 2)}\n`);
    const rOverWebp = runPipelineChecks(dir);
    assert.equal(rOverWebp.ok, false, '>3584 KB WebPs must fail');
    assert.ok(rOverWebp.failures.some((f) => f.includes('3584 KB hard budget')));

    // Restore valid WebP size
    fs.writeFileSync(path.join(dir, 'assets/veranda-table.webp'), Buffer.alloc(1024, 0x52));
    manMissing['veranda-table'].bytes = 1024;
    fs.writeFileSync(manPath, `${JSON.stringify(manMissing, null, 2)}\n`);

    // Guard 3a: manifest declares mastheadFontCss when vendor/masthead-font.css is missing -> MUST FAIL
    manMissing.mastheadFontStyle = 'hybrid';
    manMissing.mastheadFontFamily = 'Grenze Gotisch';
    manMissing.mastheadFontCss = 'vendor/masthead-font.css';
    fs.writeFileSync(manPath, `${JSON.stringify(manMissing, null, 2)}\n`);
    const rMissCss = runPipelineChecks(dir);
    assert.equal(rMissCss.ok, false, 'Manifest pointing to missing vendor/masthead-font.css must fail');
    assert.ok(rMissCss.failures.some((f) => f.includes('missing vendor/masthead-font.css')));

    // Guard 3b: vendor/masthead-font.css present with external URL or missing OFL.txt -> MUST FAIL
    fs.mkdirSync(path.join(dir, 'vendor'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'vendor/masthead-font.css'),
      '@font-face{src:url(https://fonts.gstatic.com/bad.woff2)}\n',
    );
    const rBadCss = runPipelineChecks(dir);
    assert.equal(rBadCss.ok, false);
    assert.ok(rBadCss.failures.some((f) => f.includes('zero external')));
    assert.ok(rBadCss.failures.some((f) => f.includes('vendor/OFL.txt')));

    // Guard 3c: valid LF vendor/masthead-font.css + vendor/OFL.txt passes cleanly!
    fs.writeFileSync(
      path.join(dir, 'vendor/masthead-font.css'),
      '@font-face{font-family:"Grenze Gotisch";src:url(data:font/woff2;base64,d09GMg==) format("woff2")}\n',
    );
    fs.writeFileSync(path.join(dir, 'vendor/OFL.txt'), 'SIL OPEN FONT LICENSE Version 1.1\n');
    const rGoodVendor = runPipelineChecks(dir);
    assert.equal(rGoodVendor.ok, true, `Valid bundled vendor font fixture failed: ${rGoodVendor.failures.join('; ')}`);
    assert.equal(rGoodVendor.telemetry.vendor.fontBundled, true);
    assert.equal(rGoodVendor.telemetry.vendor.mastheadFontStyle, 'hybrid');

    // Guard 3d: CRLF inside vendor/masthead-font.css MUST FAIL
    fs.writeFileSync(
      path.join(dir, 'vendor/masthead-font.css'),
      '@font-face{font-family:"Grenze Gotisch";src:url(data:font/woff2;base64,d09GMg==) format("woff2")}\r\n',
    );
    const rCrlfVendor = runPipelineChecks(dir);
    assert.equal(rCrlfVendor.ok, false, 'CRLF in vendor/masthead-font.css must fail');
    assert.ok(rCrlfVendor.failures.some((f) => f.includes('CRLF') && f.includes('vendor/masthead-font.css')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W6-S6-02 (CD-WF6-35): balanced-brace CSS & Canvas regression guards reject every Closed-Door violation', () => {
  const dir = makeFixtureRepo();
  try {
    fs.mkdirSync(path.join(dir, 'src/styles'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/render'), { recursive: true });
    const cssPath = path.join(dir, 'src/styles/broadsheet.css');
    const cvPath = path.join(dir, 'src/render/broadsheet-canvas.js');
    const validCss = [
      '.keycap[aria-checked="true"]{color:#F5EAD4}',
      '.inert-ledger{border:0;border-top:1px solid var(--rh)}',
      '.pica-slider-wrap[data-muted="true"]{.pica-val{opacity:1}}',
      '[data-bp="mobile_landscape"]{.broadsheet-desk{background:var(--tbl)}}',
      '[data-bp="mobile_portrait"]{#consult-dock{.consult-body{font-size:calc(12px*var(--fs))}}}',
      '@media (forced-colors:active){.keycap[aria-checked="true"]{border:3px solid Highlight}}',
    ].join('\n') + '\n';
    const validCv = 'function drawMAlphaRimOnCtx(ctx, strokeColor) { ctx.strokeStyle = strokeColor; }\n';

    fs.writeFileSync(cssPath, validCss);
    fs.writeFileSync(cvPath, validCv);
    const base = runPipelineChecks(dir);
    assert.equal(base.ok, true, `Baseline CSS/Canvas fixture failed: ${base.failures.join('; ')}`);

    // 1. .inert-ledger wearing --br border MUST FAIL
    fs.writeFileSync(cssPath, validCss.replace('border:0;border-top:1px solid var(--rh)', 'border:2px solid var(--br)'));
    assert.ok(runPipelineChecks(dir).failures.some((f) => f.includes('.inert-ledger')));

    // 2. Nested opacity < 0.9 inside .pica-slider-wrap[data-muted="true"] MUST FAIL
    fs.writeFileSync(cssPath, validCss.replace('.pica-val{opacity:1}', '.pica-val{opacity:.42}'));
    assert.ok(runPipelineChecks(dir).failures.some((f) => f.includes('CD-WF6-25')));

    // 3. mobile_landscape binding veranda-table.webp OR hardcoded #261810 MUST FAIL
    fs.writeFileSync(cssPath, validCss.replace('background:var(--tbl)', 'background:url(assets/veranda-table.webp)'));
    assert.ok(runPipelineChecks(dir).failures.some((f) => f.includes('CD-WF6-30')));
    fs.writeFileSync(cssPath, validCss.replace('background:var(--tbl)', 'background:#261810'));
    assert.ok(runPipelineChecks(dir).failures.some((f) => f.includes('#261810')));

    // 4. mobile_portrait mounting .desktop-masthead-band MUST FAIL
    fs.writeFileSync(cssPath, validCss.replace('[data-bp="mobile_portrait"]{', '[data-bp="mobile_portrait"]{.desktop-masthead-band{display:flex}'));
    assert.ok(runPipelineChecks(dir).failures.some((f) => f.includes('CD-WF5-04')));

    // 5. Bare px font-size without var(--fs) inside mobile_portrait #consult-dock MUST FAIL
    fs.writeFileSync(cssPath, validCss.replace('calc(12px*var(--fs))', '12px'));
    assert.ok(runPipelineChecks(dir).failures.some((f) => f.includes('W6-P-N04')));

    // 6. Hardcoded hex literal inside drawMAlphaRimOnCtx MUST FAIL
    fs.writeFileSync(cssPath, validCss);
    fs.writeFileSync(cvPath, 'function drawMAlphaRimOnCtx(ctx) { ctx.strokeStyle = "#8A6D3B"; }\n');
    assert.ok(runPipelineChecks(dir).failures.some((f) => f.includes('W6-S4-04') && f.includes('#8A6D3B')));

    // 7. W6-S6-01: Out-of-sync art-src/fonts/bundle.json -> vendor/masthead-font.css & vendor/OFL.txt MUST FAIL
    fs.writeFileSync(cvPath, validCv);
    fs.mkdirSync(path.join(dir, 'art-src/fonts'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'vendor'), { recursive: true });
    const fakeWoff2 = Buffer.concat([Buffer.from('wOF2', 'ascii'), Buffer.from([1, 2, 3, 4])]);
    fs.writeFileSync(path.join(dir, 'art-src/fonts/test.woff2'), fakeWoff2);
    fs.writeFileSync(path.join(dir, 'art-src/fonts/OFL-Test.txt'), 'SIL OFL 1.1 Test License\n');
    fs.writeFileSync(
      path.join(dir, 'art-src/fonts/bundle.json'),
      `${JSON.stringify({
        decision: 'OQ-WF6-R3-02',
        faces: [{ family: 'Test Serif', weight: 700, style: 'normal', display: 'swap', file: 'test.woff2' }],
        licenses: [{ family: 'Test Serif', file: 'OFL-Test.txt' }],
      }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(dir, 'vendor/masthead-font.css'), '/* stale css */\n');
    fs.writeFileSync(path.join(dir, 'vendor/OFL.txt'), 'stale license\n');
    const rFontDrift = runPipelineChecks(dir);
    assert.equal(rFontDrift.ok, false, 'Out-of-sync bundle.json must fail check-pipeline');
    assert.ok(rFontDrift.failures.some((f) => f.includes('W6-S6-01') && f.includes('vendor/masthead-font.css is out of sync')));
    assert.ok(rFontDrift.failures.some((f) => f.includes('W6-S6-01') && f.includes('vendor/OFL.txt is out of sync')));

    // Clean up font drift fixture and test W6-S1-01 / CD-WF3-05 PROMPTS.md masthead constraints
    fs.rmSync(path.join(dir, 'art-src/fonts'), { recursive: true, force: true });
    fs.rmSync(path.join(dir, 'vendor'), { recursive: true, force: true });
    fs.writeFileSync(
      path.join(dir, 'art-src/PROMPTS.md'),
      '# Prompts\n### `masthead-engraving`\nBathhouse Row engraving with generic skyline.\n### `veranda-table`\nPlanks.\n',
    );
    const rPrompts = runPipelineChecks(dir);
    assert.equal(rPrompts.ok, false, 'Missing CD-WF3-05 negative constraints in PROMPTS.md must fail');
    assert.ok(rPrompts.failures.some((f) => f.includes('CD-WF3-05') && f.includes('Mountain Tower')));
    assert.ok(rPrompts.failures.some((f) => f.includes('CD-WF3-05') && f.includes('Medical Arts')));
    assert.ok(rPrompts.failures.some((f) => f.includes('CD-WF3-05') && f.includes('Quapaw')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
