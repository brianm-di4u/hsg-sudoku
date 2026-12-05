import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  CLIPPING_BEATS,
  CLIPPING_PROVENANCE,
  PRESS_CLIPPINGS,
  getBeatMeta,
  getClippingById,
  getClippingsByBeat,
  getClippingsForAudit,
} from '../src/data/clippings.js';
import { checkFacts, countSentences } from '../tools/check-facts.mjs';
import { createGameState, pickNextClippingId } from '../src/core/state.js';
import {
  buildOfflineShareCard,
  encodePressProofGrid,
  formatLockedMorgueStub,
  getCompletedBeatSeals,
} from '../src/ui/broadsheet-ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function cloneAuditClippings() {
  return getClippingsForAudit().map((c) => ({ ...c }));
}

test('W3-S3-04: 28 curated Press Clippings across 4 Beats x 7 with strict caps & ownerReviewed:false', () => {
  assert.equal(CLIPPING_BEATS.length, 4);
  assert.deepEqual(
    CLIPPING_BEATS.map((b) => b.sealName),
    ['Thermal Survey', 'Central Ave Beat', 'Civic Desk', 'Folklore File'],
  );
  assert.equal(PRESS_CLIPPINGS.length, 28);

  const audit = getClippingsForAudit();
  assert.equal(audit.length, 28);
  for (let b = 1; b <= 4; b++) {
    assert.equal(getClippingsByBeat(b).length, 7);
    assert.equal(getBeatMeta(b).id, b);
  }

  for (let i = 0; i < 28; i++) {
    const id = i + 1;
    const rt = PRESS_CLIPPINGS[i];
    const au = audit[i];
    assert.equal(rt.id, id);
    assert.equal(getClippingById(id).headline, rt.headline);
    assert.ok(rt.headline.length > 0 && rt.headline.length <= 42, `#${id} headline len ${rt.headline.length}`);
    assert.ok(rt.body.length > 0 && rt.body.length <= 240, `#${id} body len ${rt.body.length}`);
    const sents = countSentences(rt.body);
    assert.ok(sents >= 2 && sents <= 3, `#${id} sentences ${sents}`);
    assert.equal(rt.isLegend, rt.beat === 4, `#${id} isLegend`);
    assert.equal(au.ownerReviewed, false, `#${id} must never self-approve Decision 52`);
    assert.ok(Math.abs(rt.cantDeg) <= 1.2, `#${id} cantDeg ${rt.cantDeg}`);

    // Player-facing runtime records must never contain build-only provenance fields or URLs.
    for (const forbidden of ['sourceUrl', 'ownerReviewed', 'triviaBankId', 'researchRef', 'requiresDecision52LineApproval']) {
      assert.equal(Object.prototype.hasOwnProperty.call(rt, forbidden), false, `#${id} leaks ${forbidden}`);
    }
    assert.doesNotMatch(`${rt.headline} ${rt.body} ${rt.sourceLabel}`, /https?:\/\//i);
  }

  // Decision 64 (#21 Superior Bathhouse Brewery opened 2013, never 2012)
  const c21 = getClippingById(21);
  assert.match(`${c21.headline} ${c21.body}`, /\b2013\b/);
  assert.doesNotMatch(`${c21.headline} ${c21.body}`, /\b2012\b/);

  // OQ-WF3-01 (#26 Beat-4 open-town lore strictly setting-only: zero named gangsters, zero violence)
  const c26 = audit.find((c) => c.id === 26);
  assert.equal(c26.isLegend, true);
  assert.equal(c26.requiresDecision52LineApproval, true);
  assert.match(c26.body, /443/);
  assert.match(c26.body, /442/);
  assert.doesNotMatch(`${c26.headline} ${c26.body}`, /Capone|Madden|Luciano|Siegel|Moran|gangster|mobster|gun|murder|bomb/i);

  // Research-only topics (#02, #13, #23) accommodated cleanly
  for (const id of [2, 13, 23]) {
    assert.equal(CLIPPING_PROVENANCE[id].sourceType, 'research_doc');
    assert.equal(CLIPPING_PROVENANCE[id].triviaBankId, null);
    assert.ok(CLIPPING_PROVENANCE[id].researchRef.startsWith('research/'));
  }
});

test('W3-S3-04: verbatim docs/PRESS-CLIPPINGS-REVIEW.md & zero external URLs/audit tokens in index.html', () => {
  const reviewPath = path.join(ROOT, 'docs', 'PRESS-CLIPPINGS-REVIEW.md');
  assert.equal(fs.existsSync(reviewPath), true);
  const reviewText = fs.readFileSync(reviewPath, 'utf8');
  assert.equal(reviewText.includes('\r\n'), false, 'docs/PRESS-CLIPPINGS-REVIEW.md must use LF endings');

  for (const c of getClippingsForAudit()) {
    assert.ok(reviewText.includes(c.headline), `Missing headline #${c.id}`);
    assert.ok(reviewText.includes(c.body), `Missing body #${c.id}`);
    assert.ok(reviewText.includes(c.eraStamp), `Missing eraStamp #${c.id}`);
    assert.ok(reviewText.includes(c.sourceUrl), `Missing sourceUrl #${c.id}`);
  }

  const htmlPath = path.join(ROOT, 'index.html');
  assert.equal(fs.existsSync(htmlPath), true);
  const html = fs.readFileSync(htmlPath, 'utf8');
  const urls = (html.match(/https?:\/\/[^\s"'<>\\)]+/gi) || []).filter(
    (u) => u !== 'http://www.w3.org/2000/svg' && u !== 'http://www.w3.org/1999/xlink',
  );
  assert.deepEqual(urls, [], `index.html leaked external URLs: ${urls.join(', ')}`);
  for (const token of ['ownerReviewed', 'sourceUrl', 'CLIPPING_PROVENANCE']) {
    assert.equal(html.includes(token), false, `index.html leaked build-only token "${token}"`);
  }
});

test('W3-S3-16: check-facts CLI honors HSG_WORKSPACE isolation and --release Decision 52 gate', () => {
  const cli = path.join(ROOT, 'tools', 'check-facts.mjs');

  // 1a. HSG_WORKSPACE=none -> graceful repo-local pass (standalone clone isolation)
  const outIsolated = execFileSync(process.execPath, [cli], {
    cwd: ROOT,
    env: { ...process.env, HSG_WORKSPACE: 'none' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.match(outIsolated, /OK check-facts \(dev\): 28\/28 clippings \(4x7\) \| workspace=SKIPPED/);

  // 1b. W6-S6-06: HSG_WORKSPACE unset -> auto-discovers parent repos/ from .worktrees/ (or skips cleanly if standalone)
  const envUnset = { ...process.env };
  delete envUnset.HSG_WORKSPACE;
  const outUnset = execFileSync(process.execPath, [cli], {
    cwd: ROOT,
    env: envUnset,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parentWs = path.resolve(ROOT, '..', '..');
  if (fs.existsSync(path.join(parentWs, 'repos', 'hsg-trivia', 'data', 'questions.json'))) {
    assert.match(outUnset, /OK check-facts \(dev\): 28\/28 clippings \(4x7\) \| workspace=VERIFIED \(trivia=23, research=28\)/);
  } else {
    assert.match(outUnset, /OK check-facts \(dev\): 28\/28 clippings \(4x7\) \| workspace=SKIPPED/);
  }

  // 2. --release fails citing 28/28 ownerReviewed:false pending Owner sign-off
  let releaseFailed = false;
  try {
    execFileSync(process.execPath, [cli, '--release'], {
      cwd: ROOT,
      env: envUnset,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    releaseFailed = true;
    assert.equal(err.status, 1);
    assert.match(String(err.stderr), /28\/28 ownerReviewed:false pending Owner sign-off/);
  }
  assert.equal(releaseFailed, true, '--release must exit 1 while entries are unreviewed');

  // 3. HSG_WORKSPACE set (if parent workspace is present) -> verifies all 28 entries
  const wsCandidate = process.env.HSG_WORKSPACE || path.resolve(ROOT, '..', '..');
  if (fs.existsSync(path.join(wsCandidate, 'repos', 'hsg-trivia', 'data', 'questions.json'))) {
    const outWs = execFileSync(process.execPath, [cli], {
      cwd: ROOT,
      env: { ...process.env, HSG_WORKSPACE: wsCandidate },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.match(outWs, /OK check-facts \(dev\): 28\/28 clippings \(4x7\) \| workspace=VERIFIED \(trivia=23, research=28\)/);
  }
});

test('W3-S3-16: checkFacts negative mutation guards catch every forbidden pattern and gate', () => {
  const baseOpts = { workspaceDir: '', checkReviewDoc: false, checkBuiltHtml: false };

  // Baseline dev passes, release fails
  assert.equal(checkFacts({ ...baseOpts, clippings: cloneAuditClippings(), release: false }).ok, true);
  assert.equal(checkFacts({ ...baseOpts, clippings: cloneAuditClippings(), release: true }).ok, false);

  // Release passes only when all 28 are ownerReviewed: true
  const allApproved = cloneAuditClippings().map((c) => ({ ...c, ownerReviewed: true }));
  assert.equal(checkFacts({ ...baseOpts, clippings: allApproved, release: true }).ok, true);

  // Decision 64: Superior 2012 must fail
  const bad2012 = cloneAuditClippings();
  bad2012[20].body = 'Built in 1916 on Bathhouse Row, Superior Bathhouse Brewery opened in 2012. It brews with piped thermal water.';
  const r2012 = checkFacts({ ...baseOpts, clippings: bad2012 });
  assert.equal(r2012.ok, false);
  assert.match(r2012.errors.join('\n'), /Decision 64/);

  // Real Hot Springs newspapers must fail
  const badPaper = cloneAuditClippings();
  badPaper[14].body = 'The Sentinel-Record covered the 1924 KTHS launch from the Arlington. Early shows aired live big-band music.';
  const rPaper = checkFacts({ ...baseOpts, clippings: badPaper });
  assert.equal(rPaper.ok, false);
  assert.match(rPaper.errors.join('\n'), /Sentinel-Record/);

  const badNewEra = cloneAuditClippings();
  badNewEra[9].sourceLabel = 'Hot Springs New Era';
  const rNewEra = checkFacts({ ...baseOpts, clippings: badNewEra });
  assert.equal(rNewEra.ok, false);
  assert.match(rNewEra.errors.join('\n'), /New Era/);

  // Weapons / violence terms must fail
  const badViolence = cloneAuditClippings();
  badViolence[6].body = 'Dunbar and Hunter surveyed the springs in 1804 after a pistol accident. They logged four main springs at 148–150°F.';
  const rViol = checkFacts({ ...baseOpts, clippings: badViolence });
  assert.equal(rViol.ok, false);
  assert.match(rViol.errors.join('\n'), /weapon\/violence/i);

  // OQ-WF3-01: Beat-4 #26 named gangster must fail EVEN with requiresDecision52LineApproval: true
  const badC26 = cloneAuditClippings();
  badC26[25].body = 'During the 1930s Al Capone stayed in Suite 443 or 442 at the Arlington. Rumored tunnels still spark local debate.';
  const rC26 = checkFacts({ ...baseOpts, clippings: badC26 });
  assert.equal(rC26.ok, false);
  assert.match(rC26.errors.join('\n'), /OQ-WF3-01/);

  // Unapproved gangster on another clipping must fail
  const badGangster = cloneAuditClippings();
  badGangster[8].body = 'Three Arlingtons stood at Central Avenue. Owney Madden later lived in town after the 1924 landmark opened.';
  const rGang = checkFacts({ ...baseOpts, clippings: badGangster });
  assert.equal(rGang.ok, false);
  assert.match(rGang.errors.join('\n'), /unapproved gangster/i);

  // Missing isLegend: true on Beat 4 must fail
  const badLegend = cloneAuditClippings();
  badLegend[21].isLegend = false;
  const rLeg = checkFacts({ ...baseOpts, clippings: badLegend });
  assert.equal(rLeg.ok, false);
  assert.match(rLeg.errors.join('\n'), /isLegend: true/);

  // Headline > 42 chars & body > 240 chars must fail
  const badLen = cloneAuditClippings();
  badLen[0].headline = 'A'.repeat(43);
  badLen[1].body = `${'A'.repeat(120)}. ${'B'.repeat(125)}.`;
  const rLen = checkFacts({ ...baseOpts, clippings: badLen });
  assert.equal(rLen.ok, false);
  assert.match(rLen.errors.join('\n'), /exceeds 42-char/);
  assert.match(rLen.errors.join('\n'), /exceeds 240-char/);

  // Raw research/trivia-bank.json reference must fail
  const badRaw = cloneAuditClippings();
  badRaw[0].researchRef = 'research/trivia-bank.json';
  const rRaw = checkFacts({ ...baseOpts, clippings: badRaw });
  assert.equal(rRaw.ok, false);
  assert.match(rRaw.errors.join('\n'), /trivia-bank\.json/);

  // Commercial trademark & unverified diner must fail
  const badTm = cloneAuditClippings();
  badTm[16].body = 'Oaklawn opened in 1904 or 1905 like a real-life Monopoly board. The first Arkansas Derby ran in 1936.';
  badTm[19].body = 'Bridge Street is ~98 feet long near Rolando\'s downtown. In 2006 teams raced bathtubs down Central Avenue.';
  const rTm = checkFacts({ ...baseOpts, clippings: badTm });
  assert.equal(rTm.ok, false);
  assert.match(rTm.errors.join('\n'), /trademark/i);
  assert.match(rTm.errors.join('\n'), /unverified diner/i);

  // Workspace unconfirmed triviaBankId ('claim') must fail when HSG_WORKSPACE is present
  const wsCandidate = process.env.HSG_WORKSPACE || path.resolve(ROOT, '..', '..');
  if (fs.existsSync(path.join(wsCandidate, 'repos', 'hsg-trivia', 'data', 'questions.json'))) {
    const badClaim = cloneAuditClippings();
    badClaim[25].sourceType = 'both';
    badClaim[25].triviaBankId = 'hs-0486'; // claim, not confirmed
    const rClaim = checkFacts({ ...baseOpts, workspaceDir: wsCandidate, clippings: badClaim });
    assert.equal(rClaim.ok, false);
    assert.match(rClaim.errors.join('\n'), /must be "confirmed"/);
  }

  // W3-S3-16 follow-up: curly-quoted sentence boundaries & zero UTF-8 mojibake in tools/check-facts.mjs
  assert.equal(countSentences('Locals called it \u201Cthe row.\u201D Springs ran hot.'), 2);
  assert.equal(countSentences('He wrote \u2018143 degrees.\u2019 Then it steamed.'), 2);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'tools', 'check-facts.mjs'), 'utf8'), /â€/);
});

test('W6-S2-05: real boxEvents 3x3 Unicode Press Proof Grid, offline Share Card, locked morgue stubs, Beat seals & read tracking', () => {
  // 1. Deterministic 3x3 Unicode Press Proof Grid encoding across Classic & Thermal Vein
  assert.deepEqual(encodePressProofGrid([0, 0, 0, 0, 0, 0, 0, 0, 0], 'classic'), [
    '■ ■ ■',
    '■ ■ ■',
    '■ ■ ■',
  ]);
  assert.deepEqual(encodePressProofGrid([0, 0, 0, 0, 0, 0, 0, 0, 0], 'vein'), [
    '◆ ◆ ◆',
    '◆ ◈ ◆',
    '◆ ◆ ◆',
  ]);
  assert.deepEqual(encodePressProofGrid([1, 0, 2, 0, 0, 1, 2, 0, 0], 'classic'), [
    '◩ ■ ◪',
    '■ ■ ◩',
    '◪ ■ ■',
  ]);
  assert.deepEqual(encodePressProofGrid([1, 0, 2, 0, 1, 0, 0, 2, 0], 'vein'), [
    '◩ ◆ ◪',
    '◆ ◩ ◆',
    '◆ ◪ ◆',
  ]);

  // 2. Real boxEvents exposure in state.js + Share Card reflection (Clean -> Rubbed -> Assisted -> Practice Replay)
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  let clock = 1764806400000;
  const gs = createGameState({ storage, dateKey: '2026-12-04', nowFn: () => clock });
  gs.openDaily({ mode: 'vein', tier: 'easy', dateKey: '2026-12-04', confirmed: true });

  const st0 = gs.getState();
  assert.deepEqual(st0.boxEvents, [0, 0, 0, 0, 0, 0, 0, 0, 0], 'getState() exposes clean boxEvents[9]');
  assert.deepEqual(st0.readClippings, [], 'getState() exposes readClippings[]');

  // Erase a placed digit in Box 0 -> boxEvents[0] becomes 1 (◩ Rubbed)
  let box0Cell = -1;
  for (let r = 0; r < 3 && box0Cell < 0; r++) {
    for (let c = 0; c < 3 && box0Cell < 0; c++) {
      const idx = r * 9 + c;
      if (st0.givens[idx] === 0) box0Cell = idx;
    }
  }
  assert.ok(box0Cell >= 0, 'found mutable cell in Box 0');
  gs.placeDigit(box0Cell, 1);
  gs.eraseCell(box0Cell);
  assert.equal(gs.getState().boxEvents[0], 1, 'eraseCell sets boxEvents[0]=1 (Rubbed)');

  // Hint Stage 2 marks target box as 2 (◪ Assisted)
  gs.requestHint();
  const h2 = gs.advanceHintToExplain();
  assert.equal(h2.ok, true);
  const targetCell = h2.hint.stage2.targetCells[0];
  const targetBox = Math.floor(Math.floor(targetCell / 9) / 3) * 3 + Math.floor((targetCell % 9) / 3);
  assert.equal(gs.getState().boxEvents[targetBox], 2, 'Hint Stage 2 sets target boxEvent=2 (Assisted)');

  const comp = gs.solveActiveDirectlyForTest();
  assert.equal(comp.newlyUnlockedClipping, 1, 'First overall solve unlocks #01 Alpha Fault');
  const solvedSt = gs.getState();
  assert.equal(solvedSt.boxEvents[targetBox], 2, 'Solved getState().boxEvents retains real box events');

  const card = buildOfflineShareCard(solvedSt);
  assert.match(card, /Thermal Vein \(Easy\)/);
  assert.match(card, /Nudges: 1 · Hints: 1/);
  assert.match(card, /◪/);
  assert.match(card, /Key: ◆ Vein Clean · ◈ Hub · ◩ Rubbed · ◪ Assisted/);
  assert.equal(/[1-9]{9}/.test(card), false, 'Share card leaks zero board digits');
  // Zero emoji in Unicode Press Proof Grid
  assert.equal(/\p{Extended_Pictographic}/u.test(card), false, 'Share card uses pure Unicode geometry, zero emoji');

  // 3. markClippingRead: rejects locked IDs, persists unlocked IDs once
  assert.equal(gs.markClippingRead(10).ok, false, 'Cannot mark locked clipping as read');
  const r1 = gs.markClippingRead(1);
  assert.equal(r1.ok, true);
  assert.equal(r1.changed, true);
  assert.deepEqual(gs.getState().readClippings, [1]);
  assert.equal(gs.markClippingRead(1).changed, false, 'Repeated markClippingRead is idempotent');

  // 4. Locked morgue stub copy & Beat completion seals (0/28 -> 7/28 -> 28/28)
  const clip10 = getClippingById(10);
  const stub10 = formatLockedMorgueStub(clip10, getBeatMeta(clip10.beat));
  assert.equal(
    stub10,
    `${clip10.eraStamp} · Central Avenue & Landmarks — Complete any fresh edition to clip this story.`,
  );

  assert.deepEqual(getCompletedBeatSeals([]), []);
  assert.deepEqual(getCompletedBeatSeals([1, 2, 3, 4, 5, 6]), [], '6/7 in Beat 1 earns 0 seals');
  assert.deepEqual(
    getCompletedBeatSeals([1, 2, 3, 4, 5, 6, 7]).map((s) => s.sealName),
    ['Thermal Survey'],
  );
  const all28 = Array.from({ length: 28 }, (_, i) => i + 1);
  assert.deepEqual(
    getCompletedBeatSeals(all28).map((s) => s.sealName),
    ['Thermal Survey', 'Central Ave Beat', 'Civic Desk', 'Folklore File'],
  );

  // 5. Full 0/28 -> 28/28 deterministic unlock cadence terminates cleanly at null
  const unlocked = [];
  for (let i = 0; i < 28; i++) {
    const next = pickNextClippingId(unlocked, {
      mode: i === 1 ? 'vein' : 'classic',
      totalSolvesBefore: i,
      veinSolvesBefore: i <= 1 ? 0 : 1,
    });
    assert.ok(next >= 1 && next <= 28 && !unlocked.includes(next), `Step ${i} unlocked valid unique clipping ${next}`);
    unlocked.push(next);
  }
  assert.equal(unlocked[0], 1, 'Solve #1 guarantees #01 Alpha Fault');
  assert.equal(unlocked[1], 2, 'First Vein solve guarantees #02 Display Spring');
  assert.equal(unlocked.length, 28);
  assert.equal(pickNextClippingId(unlocked, { mode: 'classic', totalSolvesBefore: 28, veinSolvesBefore: 5 }), null, '28/28 returns null (0 extra unlocks)');

  // 6. Zero Wave-3 B01 placeholder typo anywhere in src/ui/broadsheet-ui.js
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'broadsheet-ui.js'), 'utf8');
  assert.equal(uiSrc.includes('Dispatches Dispatch'), false);
  assert.equal(uiSrc.includes('Press Dispatch #'), false);
  assert.equal(uiSrc.includes('Unclipped Silhouette'), false);
});
