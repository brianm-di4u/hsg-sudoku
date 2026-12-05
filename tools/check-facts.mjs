#!/usr/bin/env node
// Dual-provenance Press Clippings fact-hygiene & Owner Decision 52/64 release gate.
// Isolated by HSG_WORKSPACE: runs all repo-local checks when unset (skipping external corpus reads
// gracefully); verifies every research/*.md ref and confirmed repos/hsg-trivia/data/questions.json
// triviaBankId when HSG_WORKSPACE is explicitly set (NEVER reads raw research/trivia-bank.json).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CLIPPING_BEATS,
  PRESS_CLIPPINGS,
  getClippingsForAudit,
} from '../src/data/clippings.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const VALID_ERAS = new Set([
  'ancient',
  'frontier',
  'gilded-spa',
  'roaring',
  'midcentury',
  'revival',
  'modern',
]);

const VALID_SOURCE_TYPES = new Set(['trivia_bank', 'research_doc', 'both']);

const EXPECTED_BEAT_ASSETS = Object.freeze({
  1: 'clip-geology.webp',
  2: 'clip-landmarks.webp',
  3: 'clip-civic.webp',
  4: 'clip-legends.webp',
});

const ALLOWED_XML_NS = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
]);

const BANNED_SUPERIOR_2012 = [
  /Superior[\s\S]{0,80}\b2012\b/i,
  /\b2012\b[\s\S]{0,80}Superior/i,
];

const BANNED_NEWSPAPERS = [
  /\bSentinel-Record\b/i,
  /\bHot Springs New Era\b/i,
  /\bNew Era\b/i,
];

const BANNED_TRADEMARKS = [
  /\b(Monopoly|Scrabble|NYT Games|Wordle|Crosswordle|Nintendo|Hasbro|Mattel)\b/i,
];

const BANNED_UNVERIFIED_DINERS = [
  /\b(Galaxy Connection|Hot Springs Pizza|Colonial Pancake House|Mrs\.?\s*Miller'?s Chicken|Granny'?s Kitchen|Rolando'?s)\b/i,
];

const BANNED_WEAPONS_VIOLENCE = [
  /\b(gun|guns|gunfight|pistol|revolver|rifle|shotgun|tommy\s*gun|weapon|weapons|shoot|shootout|shot|shooting|kill|killed|killing|murder|murdered|bomb|bombed|bombing|lynch|lynched|lynching|ambush|blood|bloody|knife|knives|stab|stabbed|violence|violent)\b/i,
];

const BANNED_GANGSTERS = [
  /\b(Al\s+Capone|Capone|Owney\s+Madden|Madden|Lucky\s+Luciano|Luciano|Bugsy\s+Siegel|Bugsy|Siegel|Bugs\s+Moran|Frank\s+Costello|Meyer\s+Lansky|Dane\s+Harris|gangster|gangsters|mobster|mobsters|mafia|syndicate)\b/i,
];

const BANNED_CORPUS_MYTHS = [
  { re: /Medical Arts[\s\S]{0,80}\bspire\b/i, msg: 'banned Medical Arts spire myth (flat-crowned Art Deco slab)' },
  { re: /\bspire\b[\s\S]{0,80}Medical Arts/i, msg: 'banned Medical Arts spire myth (flat-crowned Art Deco slab)' },
  { re: /quartz[\s\S]{0,80}\b1976\b/i, msg: 'banned 1976 quartz state mineral date (must be 1967 Act 128)' },
  { re: /\b1976\b[\s\S]{0,80}quartz/i, msg: 'banned 1976 quartz state mineral date (must be 1967 Act 128)' },
  { re: /Running of the Tubs[\s\S]{0,80}\b2005\b/i, msg: 'banned 2005 Running of the Tubs date (must be 2006)' },
  { re: /\b2005\b[\s\S]{0,80}Running of the Tubs/i, msg: 'banned 2005 Running of the Tubs date (must be 2006)' },
];

export function countSentences(text) {
  if (typeof text !== 'string' || !text.trim()) return 0;
  // Neutralize common abbreviations & initials so they do not split sentences falsely.
  const masked = text
    .replace(/\b(?:U\.S|St|Mr|Mrs|Ms|Dr|Jr|Sr|No|Dec|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|vs|Ave|a\.m|p\.m)\./gi, (m) => m.replace(/\./g, '_'))
    .replace(/\b([A-Z])\.\s+(?=[A-Z])/g, '$1_ ');
  return masked
    .split(/[.!?]+["\u201D\'\u2019]?(?:\s+|$)/)
    .map((s) => s.trim())
    .filter(Boolean).length;
}

function normalizeHeading(line) {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim()
    .toLowerCase();
}

function findHeadingInMarkdown(markdownText, targetHeading) {
  const needle = normalizeHeading(targetHeading);
  if (!needle) return true;
  const lines = markdownText.split(/\r?\n/);
  for (const line of lines) {
    if (!/^#{1,6}\s+/.test(line)) continue;
    const norm = normalizeHeading(line);
    if (norm === needle || norm.startsWith(needle)) return true;
  }
  return false;
}

export function checkFacts(opts = {}) {
  const release = Boolean(opts.release);
  const rootDir = opts.rootDir || ROOT;
  const workspaceDir = opts.workspaceDir !== undefined
    ? opts.workspaceDir
    : (process.env.HSG_WORKSPACE || '');
  const clips = opts.clippings || getClippingsForAudit();
  const runtimeClips = opts.runtimeClippings || PRESS_CLIPPINGS;
  const checkReviewDoc = opts.checkReviewDoc !== undefined ? opts.checkReviewDoc : true;
  const checkBuiltHtml = opts.checkBuiltHtml !== undefined ? opts.checkBuiltHtml : true;

  const errors = [];
  const warnings = [];
  const stats = {
    total: clips.length,
    beats: { 1: 0, 2: 0, 3: 0, 4: 0 },
    reviewed: 0,
    unreviewed: 0,
    workspaceVerified: false,
    workspaceSkipped: false,
    triviaVerified: 0,
    researchVerified: 0,
  };

  // 1. Beat roster & 4x7 count integrity
  if (!Array.isArray(clips) || clips.length !== 28) {
    errors.push(`Expected exactly 28 Press Clippings, found ${Array.isArray(clips) ? clips.length : 'non-array'}`);
  }
  if (CLIPPING_BEATS.length !== 4) {
    errors.push(`Expected exactly 4 Beats in CLIPPING_BEATS, found ${CLIPPING_BEATS.length}`);
  }

  // 2. Runtime record hygiene (no build-only provenance fields or URLs in PRESS_CLIPPINGS)
  for (const rc of runtimeClips) {
    for (const forbidden of ['sourceUrl', 'ownerReviewed', 'triviaBankId', 'researchRef', 'requiresDecision52LineApproval']) {
      if (Object.prototype.hasOwnProperty.call(rc, forbidden)) {
        errors.push(`Runtime PRESS_CLIPPINGS #${rc.id} must omit build-only field "${forbidden}"`);
      }
    }
    const rtText = `${rc.headline || ''} ${rc.body || ''} ${rc.eraStamp || ''} ${rc.sourceLabel || ''}`;
    if (/https?:\/\//i.test(rtText)) {
      errors.push(`Runtime PRESS_CLIPPINGS #${rc.id} contains external URL`);
    }
  }

  // 3. Per-entry schema, length, governance, and dual-provenance field validation
  const seenIds = new Set();
  const seenHeadlines = new Set();
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const tag = `#${String(c && c.id != null ? c.id : i + 1).padStart(2, '0')}`;
    if (!c || typeof c !== 'object') {
      errors.push(`${tag}: invalid clipping object`);
      continue;
    }

    // ID continuity & Beat partitioning
    if (!Number.isInteger(c.id) || c.id < 1 || c.id > 28) {
      errors.push(`${tag}: id must be integer 1..28 (got ${c.id})`);
    } else if (seenIds.has(c.id)) {
      errors.push(`${tag}: duplicate clipping id ${c.id}`);
    } else {
      seenIds.add(c.id);
    }

    const expectedBeat = Math.floor((c.id - 1) / 7) + 1;
    if (!Number.isInteger(c.beat) || c.beat < 1 || c.beat > 4) {
      errors.push(`${tag}: invalid beat ${c.beat}`);
    } else {
      stats.beats[c.beat] += 1;
      if (c.beat !== expectedBeat) {
        errors.push(`${tag}: expected beat ${expectedBeat} for id ${c.id}, got ${c.beat}`);
      }
      if (c.beatAssetId !== EXPECTED_BEAT_ASSETS[c.beat]) {
        errors.push(`${tag}: beatAssetId "${c.beatAssetId}" != expected "${EXPECTED_BEAT_ASSETS[c.beat]}"`);
      }
    }

    if (!VALID_ERAS.has(c.eraId)) {
      errors.push(`${tag}: invalid eraId "${c.eraId}" (must be in research/00-INDEX.md era ids)`);
    }
    if (typeof c.eraStamp !== 'string' || !c.eraStamp.trim()) {
      errors.push(`${tag}: missing eraStamp`);
    }
    if (typeof c.sourceLabel !== 'string' || !c.sourceLabel.trim()) {
      errors.push(`${tag}: missing sourceLabel`);
    }

    // Headline & body bounds
    if (typeof c.headline !== 'string' || !c.headline.trim()) {
      errors.push(`${tag}: missing headline`);
    } else {
      if (c.headline.length > 42) {
        errors.push(`${tag}: headline length ${c.headline.length} exceeds 42-char cap ("${c.headline}")`);
      }
      const hKey = c.headline.trim().toLowerCase();
      if (seenHeadlines.has(hKey)) errors.push(`${tag}: duplicate headline "${c.headline}"`);
      seenHeadlines.add(hKey);
    }

    if (typeof c.body !== 'string' || !c.body.trim()) {
      errors.push(`${tag}: missing body`);
    } else {
      if (c.body.length > 240) {
        errors.push(`${tag}: body length ${c.body.length} exceeds 240-char cap`);
      }
      const sents = countSentences(c.body);
      if (sents < 2 || sents > 3) {
        errors.push(`${tag}: body must have 2-3 sentences (counted ${sents})`);
      }
    }

    // Beat-4 legend invariant (CD-WF3-12 & CD-WF5-03)
    if (c.beat === 4 && c.isLegend !== true) {
      errors.push(`${tag}: Beat 4 clipping MUST set isLegend: true`);
    }
    if (c.beat >= 1 && c.beat <= 3 && c.isLegend !== false) {
      errors.push(`${tag}: Beat ${c.beat} clipping must set isLegend: false`);
    }

    // Dual-provenance declaration
    if (!VALID_SOURCE_TYPES.has(c.sourceType)) {
      errors.push(`${tag}: invalid sourceType "${c.sourceType}"`);
    }
    const hasTrivia = typeof c.triviaBankId === 'string' && c.triviaBankId.trim().length > 0;
    const hasResearch = typeof c.researchRef === 'string' && c.researchRef.trim().length > 0;
    if (!hasTrivia && !hasResearch) {
      errors.push(`${tag}: must declare >= 1 verified source (triviaBankId or researchRef)`);
    }
    if (c.sourceType === 'trivia_bank' && !hasTrivia) {
      errors.push(`${tag}: sourceType 'trivia_bank' requires non-null triviaBankId`);
    }
    if (c.sourceType === 'research_doc' && !hasResearch) {
      errors.push(`${tag}: sourceType 'research_doc' requires non-null researchRef`);
    }
    if (c.sourceType === 'both' && (!hasTrivia || !hasResearch)) {
      errors.push(`${tag}: sourceType 'both' requires BOTH triviaBankId and researchRef`);
    }
    if (hasResearch && /trivia-bank\.json/i.test(c.researchRef)) {
      errors.push(`${tag}: raw research/trivia-bank.json is strictly banned`);
    }

    // Owner review tracking (Decision 52 / Ruling 17)
    if (c.ownerReviewed === true) {
      stats.reviewed += 1;
    } else {
      stats.unreviewed += 1;
    }

    // Combined text guard scans
    const combinedText = `${c.eraStamp || ''} | ${c.headline || ''} | ${c.body || ''} | ${c.sourceLabel || ''}`;
    const fullAuditText = `${combinedText} | ${c.researchRef || ''} | ${c.sourceUrl || ''}`;

    if (/trivia-bank\.json/i.test(fullAuditText)) {
      errors.push(`${tag}: references banned raw research/trivia-bank.json`);
    }

    // Decision 64: Superior Bathhouse Brewery opened 2013, NEVER 2012
    for (const re of BANNED_SUPERIOR_2012) {
      if (re.test(combinedText)) {
        errors.push(`${tag}: Decision 64 violation — Superior Bathhouse Brewery must use 2013, NEVER 2012`);
        break;
      }
    }
    if (c.id === 21 && !/\b2013\b/.test(`${c.headline} ${c.body}`)) {
      errors.push(`${tag}: Decision 64 requires clipping #21 (Superior Bathhouse Brewery) to cite 2013`);
    }

    // Real Hot Springs newspapers banned
    for (const re of BANNED_NEWSPAPERS) {
      const m = combinedText.match(re);
      if (m) errors.push(`${tag}: real Hot Springs newspaper name "${m[0]}" is strictly banned`);
    }

    // Commercial game trademarks banned
    for (const re of BANNED_TRADEMARKS) {
      const m = combinedText.match(re);
      if (m) errors.push(`${tag}: commercial game trademark "${m[0]}" is strictly banned`);
    }

    // Unverified diners banned
    for (const re of BANNED_UNVERIFIED_DINERS) {
      const m = combinedText.match(re);
      if (m) errors.push(`${tag}: unverified diner "${m[0]}" is strictly banned`);
    }

    // Known corpus myths banned
    for (const rule of BANNED_CORPUS_MYTHS) {
      if (rule.re.test(combinedText)) {
        errors.push(`${tag}: ${rule.msg}`);
      }
    }

    // Weapons & violence terms strictly banned
    for (const re of BANNED_WEAPONS_VIOLENCE) {
      const m = combinedText.match(re);
      if (m) errors.push(`${tag}: weapon/violence term "${m[0]}" is strictly banned`);
    }

    // Gangster names & OQ-WF3-01 Beat-4 #26 setting-only lock
    for (const re of BANNED_GANGSTERS) {
      const m = combinedText.match(re);
      if (m) {
        if (c.id === 26) {
          errors.push(`${tag}: OQ-WF3-01 violation — Beat-4 #26 must be setting-only with zero named gangsters ("${m[0]}")`);
        } else if (c.requiresDecision52LineApproval !== true) {
          errors.push(`${tag}: unapproved gangster reference "${m[0]}" (requiresDecision52LineApproval !== true)`);
        }
      }
    }
  }

  for (let b = 1; b <= 4; b++) {
    if (stats.beats[b] !== 7) {
      errors.push(`Beat ${b} expected 7 clippings, found ${stats.beats[b]}`);
    }
  }

  // 4. Raw src/data/clippings.js check (ban raw trivia-bank.json reference)
  const rawClippingsPath = path.join(rootDir, 'src', 'data', 'clippings.js');
  if (fs.existsSync(rawClippingsPath)) {
    const rawClippingsSrc = fs.readFileSync(rawClippingsPath, 'utf8');
    if (/trivia-bank\.json/i.test(rawClippingsSrc)) {
      errors.push('src/data/clippings.js references banned raw research/trivia-bank.json');
    }
  }

  // 5. External HSG_WORKSPACE corpus verification (opt-in via HSG_WORKSPACE, or auto-discovered from parent repos/ / .worktrees/)
  let wsTrimmed = typeof workspaceDir === 'string' ? workspaceDir.trim() : '';
  const explicitSkip = wsTrimmed.toLowerCase() === 'none' || wsTrimmed === '0';
  if (explicitSkip) wsTrimmed = '';
  if (!wsTrimmed && !explicitSkip && opts.workspaceDir === undefined) {
    // Auto-discover HSAR workspace root when running inside repos/hsg-sudoku or .worktrees/hsg-sudoku-*
    let cur = path.resolve(rootDir);
    for (let depth = 0; depth < 4; depth++) {
      const parent = path.dirname(cur);
      if (parent === cur) break;
      const candidateTrivia = path.join(parent, 'repos', 'hsg-trivia', 'data', 'questions.json');
      if (fs.existsSync(candidateTrivia)) {
        wsTrimmed = parent;
        break;
      }
      cur = parent;
    }
  }
  if (!wsTrimmed) {
    stats.workspaceSkipped = true;
    warnings.push('SKIP external workspace verification (HSG_WORKSPACE unset; repo-local checks ran cleanly)');
  } else if (!fs.existsSync(wsTrimmed)) {
    errors.push(`HSG_WORKSPACE directory does not exist: ${wsTrimmed}`);
  } else {
    const triviaPath = path.join(wsTrimmed, 'repos', 'hsg-trivia', 'data', 'questions.json');
    if (!fs.existsSync(triviaPath)) {
      errors.push(`HSG_WORKSPACE missing audited trivia bank: ${triviaPath}`);
    } else {
      const triviaRaw = JSON.parse(fs.readFileSync(triviaPath, 'utf8'));
      const triviaArr = Array.isArray(triviaRaw) ? triviaRaw : (triviaRaw.questions || []);
      const triviaById = new Map();
      for (const q of triviaArr) {
        if (q && q.id) triviaById.set(q.id, q);
      }

      const mdCache = new Map();
      for (const c of clips) {
        const tag = `#${String(c.id).padStart(2, '0')}`;
        let verifiedCount = 0;

        if (typeof c.triviaBankId === 'string' && c.triviaBankId.trim()) {
          const hit = triviaById.get(c.triviaBankId.trim());
          if (!hit) {
            errors.push(`${tag}: triviaBankId "${c.triviaBankId}" not found in repos/hsg-trivia/data/questions.json`);
          } else if (hit.confidence !== 'confirmed') {
            errors.push(`${tag}: triviaBankId "${c.triviaBankId}" has confidence "${hit.confidence}" (must be "confirmed")`);
          } else {
            verifiedCount += 1;
            stats.triviaVerified += 1;
          }
        }

        if (typeof c.researchRef === 'string' && c.researchRef.trim()) {
          const [relFile, heading] = c.researchRef.split('#');
          const normRel = relFile.replace(/\\/g, '/').trim();
          if (!normRel.startsWith('research/') || !normRel.endsWith('.md')) {
            errors.push(`${tag}: researchRef "${c.researchRef}" must target research/<file>.md`);
          } else {
            const fullMd = path.join(wsTrimmed, ...normRel.split('/'));
            if (!fs.existsSync(fullMd)) {
              errors.push(`${tag}: researchRef file not found in HSG_WORKSPACE: ${normRel}`);
            } else {
              let mdText = mdCache.get(fullMd);
              if (mdText === undefined) {
                mdText = fs.readFileSync(fullMd, 'utf8');
                mdCache.set(fullMd, mdText);
              }
              if (heading && !findHeadingInMarkdown(mdText, heading)) {
                errors.push(`${tag}: researchRef heading "#${heading}" not found in ${normRel}`);
              } else {
                verifiedCount += 1;
                stats.researchVerified += 1;
              }
            }
          }
        }

        if (verifiedCount < 1) {
          errors.push(`${tag}: 0 verified external sources in HSG_WORKSPACE`);
        }
      }
      stats.workspaceVerified = true;
    }
  }

  // 6. Verbatim docs/PRESS-CLIPPINGS-REVIEW.md parity
  if (checkReviewDoc) {
    const reviewPath = path.join(rootDir, 'docs', 'PRESS-CLIPPINGS-REVIEW.md');
    if (!fs.existsSync(reviewPath)) {
      errors.push('Missing docs/PRESS-CLIPPINGS-REVIEW.md for Owner Decision 52 sign-off');
    } else {
      const reviewText = fs.readFileSync(reviewPath, 'utf8');
      for (const c of clips) {
        const tag = `#${String(c.id).padStart(2, '0')}`;
        for (const [label, val] of [
          ['headline', c.headline],
          ['body', c.body],
          ['eraStamp', c.eraStamp],
          ['sourceLabel', c.sourceLabel],
          ['sourceUrl', c.sourceUrl],
        ]) {
          if (typeof val === 'string' && val && !reviewText.includes(val)) {
            errors.push(`docs/PRESS-CLIPPINGS-REVIEW.md missing verbatim ${label} for ${tag}`);
          }
        }
        if (c.triviaBankId && !reviewText.includes(`triviaBankId=${c.triviaBankId}`)) {
          errors.push(`docs/PRESS-CLIPPINGS-REVIEW.md missing triviaBankId=${c.triviaBankId} for ${tag}`);
        }
        if (c.researchRef && !reviewText.includes(`researchRef=${c.researchRef}`)) {
          errors.push(`docs/PRESS-CLIPPINGS-REVIEW.md missing researchRef for ${tag}`);
        }
      }
    }
  }

  // 7. Compiled index.html zero-URL & zero-audit-metadata hygiene
  if (checkBuiltHtml) {
    const htmlPath = path.join(rootDir, 'index.html');
    if (fs.existsSync(htmlPath)) {
      const html = fs.readFileSync(htmlPath, 'utf8');
      const urlRe = /https?:\/\/[^\s"'<>\\)]+/gi;
      let m;
      while ((m = urlRe.exec(html)) !== null) {
        if (!ALLOWED_XML_NS.has(m[0])) {
          errors.push(`Compiled index.html leaks external URL: ${m[0]}`);
          break;
        }
      }
      for (const leaked of ['ownerReviewed', 'sourceUrl', 'CLIPPING_PROVENANCE', 'trivia-bank.json']) {
        if (html.includes(leaked)) {
          errors.push(`Compiled index.html leaks build-only provenance token: "${leaked}"`);
        }
      }
    }
  }

  // 8. Owner Decision 52 release gate (Ruling 17)
  if (stats.unreviewed > 0) {
    const msg = `${stats.unreviewed}/${clips.length} ownerReviewed:false pending Owner sign-off in docs/PRESS-CLIPPINGS-REVIEW.md`;
    if (release) {
      errors.push(`RELEASE BLOCKED (Decision 52): ${msg}`);
    } else {
      warnings.push(`DEV MODE NOTICE (Decision 52): ${msg} (--release will exit 1 until signed off)`);
    }
  }

  return {
    ok: errors.length === 0,
    release,
    errors,
    warnings,
    stats,
  };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
}

if (isMainModule()) {
  const args = process.argv.slice(2);
  const release = args.includes('--release');
  const res = checkFacts({ release });

  for (const w of res.warnings) {
    console.warn(`WARN check-facts: ${w}`);
  }
  if (!res.ok) {
    for (const e of res.errors) {
      console.error(`FAIL check-facts: ${e}`);
    }
    console.error(`FAILED check-facts (${res.errors.length} error${res.errors.length === 1 ? '' : 's'})`);
    process.exit(1);
  }
  const wsSummary = res.stats.workspaceVerified
    ? `workspace=VERIFIED (trivia=${res.stats.triviaVerified}, research=${res.stats.researchVerified})`
    : 'workspace=SKIPPED (HSG_WORKSPACE unset)';
  console.log(
    `OK check-facts (${release ? 'release' : 'dev'}): ${res.stats.total}/28 clippings (4x7) | ${wsSummary} | ownerReviewed=${res.stats.reviewed}/28`,
  );
}
