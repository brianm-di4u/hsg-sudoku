// End-to-end Playwright gameplay verification suite for Central Avenue Sudoku (W3-B05 / W6-S4-11).
// Covers: Classic, Thermal Vein (M_alpha & Intro #513 Slot-3), Daily 3-slot & cross-tier overwrite confirm,
// Relaxed, Pure Newsprint (OQ-WF1-03 Conflict-First, note-bake, no auto-prune), 4-stage Smart Hints,
// Editorial Proofread (Clean, Errors, Clear Marked Errors, Rewind Clean), BOARD_FULL_CONFLICT,
// Restart anti-laundering, Scrapbook (0->1->2, locked stub, beat woodcut, separated ledgers),
// offline spoiler-free Share Card, and full browser reload persistence.

const FIXED_DATE = '2026-12-04';

const M_ALPHA_CELLS = [10, 14, 25, 33, 40, 47, 55, 66, 70];

function pickMutableWithLegalCandidates(st) {
  const isVein = st.mode === 'vein';
  const veinSet = new Set(M_ALPHA_CELLS);
  for (let i = 0; i < 81; i++) {
    if ((st.givens[i] | 0) !== 0 || (st.grid[i] | 0) !== 0) continue;
    const r = Math.floor(i / 9), c = i % 9;
    const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
    const peerDigits = new Set();
    let rowGivenDigit = 0;
    for (let k = 0; k < 9; k++) {
      const rv = st.grid[r * 9 + k] | 0;
      if (rv > 0) { peerDigits.add(rv); if (!rowGivenDigit) rowGivenDigit = rv; }
      const cv = st.grid[k * 9 + c] | 0;
      if (cv > 0) peerDigits.add(cv);
      const bv = st.grid[(br + Math.floor(k / 3)) * 9 + (bc + (k % 3))] | 0;
      if (bv > 0) peerDigits.add(bv);
    }
    if (isVein && veinSet.has(i)) {
      for (const vc of M_ALPHA_CELLS) {
        const vv = st.grid[vc] | 0;
        if (vv > 0) peerDigits.add(vv);
      }
    }
    const legal = [];
    for (let d = 1; d <= 9; d++) if (!peerDigits.has(d)) legal.push(d);
    if (legal.length >= 2 && rowGivenDigit > 0) {
      return { cell: i, legal, rowConflictDigit: rowGivenDigit };
    }
  }
  return null;
}

export const tests = [
  {
    name: 'W6-S4-11: Classic, Thermal Vein (M_alpha non-collinear clash & Intro #513 Slot-3), Daily 3-slot & cross-tier confirm',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();
      const boot = await t.state();
      t.equal(boot.screen, 'cover', 'boots to Front-Page Cover');
      t.equal(boot.ready, true, 'reports ready');

      // Zero boot-time localStorage writes (Ruling 10)
      const rawBefore = await t.page.evaluate(() => localStorage.getItem('hsg-sudoku:save:v1'));
      t.equal(rawBefore, null, 'zero localStorage writes on cold Cover boot');

      await t.game('act', 'setDate', FIXED_DATE);
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();

      const classic0 = await t.state();
      t.equal(classic0.screen, 'desk', 'enters Active Solving Desk');
      t.equal(classic0.mode, 'classic', 'Visit-1 starts Classic');
      t.equal(classic0.tier, 'easy', 'Visit-1 starts Easy (Rung-0 safety)');
      t.equal(classic0.activeSlotIndex, 0, 'Classic Daily mounts in Slot 1');
      t.equal(classic0.firstMoveArmed, false, 'Move-0 clock rests unarmed before first input');

      // Find an empty cell with >=2 legal candidates + a row peer digit for conflict check
      const pick = pickMutableWithLegalCandidates(classic0);
      t.expect(pick !== null, 'found mutable fixture cell with >=2 legal candidates');

      // Toggle a note, place a digit over it, erase -> hidden own-cell note resurfaces & smudge=1
      await t.game('act', 'toggleNote', { cell: pick.cell, digit: pick.legal[0] });
      const afterNote = await t.state();
      t.equal(afterNote.firstMoveArmed, true, 'first note arms Move-0 clock');
      t.expect((afterNote.manualNotes[pick.cell] & (1 << (pick.legal[0] - 1))) !== 0, 'note bit recorded');

      await t.game('act', 'placeDigit', { cell: pick.cell, digit: pick.legal[0] });
      t.equal((await t.state()).grid[pick.cell], pick.legal[0], 'digit inscribed on cell');
      await t.game('act', 'erase', pick.cell);
      const afterErase = await t.state();
      t.equal(afterErase.grid[pick.cell], 0, 'erase clears placed digit');
      t.equal(afterErase.smudges[pick.cell], 1, 'erase leaves binary non-numeral ghost smudge=1');
      t.expect((afterErase.manualNotes[pick.cell] & (1 << (pick.legal[0] - 1))) !== 0, 'hidden own-cell note resurfaces after erase');

      // Visible Conflict-First duplicate + Undo/Redo
      await t.game('act', 'placeDigit', { cell: pick.cell, digit: pick.rowConflictDigit });
      const clashed = await t.state();
      t.equal(clashed.conflicts[pick.cell], 1, 'Conflict-First flags visible row duplicate');
      await t.game('act', 'undo');
      t.equal((await t.state()).grid[pick.cell], 0, 'Undo clears duplicate cleanly');
      await t.game('act', 'redo');
      t.equal((await t.state()).grid[pick.cell], pick.rowConflictDigit, 'Redo restores placement cleanly');
      await t.game('act', 'undo');
      await t.game('act', 'placeDigit', { cell: pick.cell, digit: pick.legal[0] });

      // Same-day cross-tier unfinished Daily overwrite confirmation inside Slot 1 (W6-P-N02)
      await t.page.click('#btn-edition');
      await t.page.click('#ed-daily-tiers button:nth-child(2)'); // Medium Daily in same Slot 1
      const slipVisible = await t.page.evaluate(() => !document.getElementById('editions-confirm-slip').hidden);
      t.equal(slipVisible, true, 'switching unfinished Classic Easy -> Medium Daily prompts inline confirmation');
      await t.page.click('#editions-confirm-keep');
      t.equal((await t.state()).tier, 'easy', 'Keep Draft preserves unfinished Classic Easy');

      await t.page.click('#ed-daily-tiers button:nth-child(2)');
      await t.page.click('#editions-confirm-go');
      await t.waitIdle();
      const medDaily = await t.state();
      t.equal(medDaily.tier, 'medium', 'Confirming Replace Draft switches Slot 1 to Classic Medium Daily');
      t.equal(medDaily.dateKey, FIXED_DATE, 'Classic Medium Daily binds exact dateKey');

      // Open Thermal Vein Daily in Slot 2 (lossless cross-slot switch, zero confirmation!)
      await t.page.click('#btn-edition');
      await t.page.click('#ed-mode-vein');
      await t.page.click('#ed-daily-tiers button:nth-child(1)'); // Vein Easy
      await t.waitIdle();
      const veinSt = await t.state();
      t.equal(veinSt.mode, 'vein', 'Thermal Vein Daily mounted');
      t.equal(veinSt.activeSlotIndex, 1, 'Thermal Vein Daily mounts in Slot 2');
      t.expect(veinSt.slots[0] !== null && veinSt.slots[0].tier === 'medium', 'Slot 1 Classic Daily preserved losslessly');

      // Verify M_alpha non-collinear Vein conflict detection (works whether M_alpha has givens or all empty)
      const veinClashFixture = await t.page.evaluate((veinCells) => {
        const st = window.__game.getState();
        const isPeerClassic = (a, b) => {
          const ra = Math.floor(a / 9), ca = a % 9, rb = Math.floor(b / 9), cb = b % 9;
          return ra === rb || ca === cb || (Math.floor(ra / 3) === Math.floor(rb / 3) && Math.floor(ca / 3) === Math.floor(cb / 3));
        };
        const classicUsed = (idx) => {
          const r = Math.floor(idx / 9), c = idx % 9, br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
          const s = new Set();
          for (let k = 0; k < 9; k++) {
            s.add(st.grid[r * 9 + k]); s.add(st.grid[k * 9 + c]);
            s.add(st.grid[(br + Math.floor(k / 3)) * 9 + (bc + (k % 3))]);
          }
          return s;
        };
        const filled = veinCells.filter((c) => (st.grid[c] | 0) > 0);
        const empty = veinCells.filter((c) => (st.grid[c] | 0) === 0);
        for (const a of filled) {
          const d = st.grid[a];
          for (const b of empty) {
            if (!isPeerClassic(a, b) && !classicUsed(b).has(d)) {
              return { targets: [b], digit: d };
            }
          }
        }
        // Fallback when all M_alpha cells are empty (or classic-blocked): place shared digit on 2 empty non-collinear M_alpha cells
        for (let i = 0; i < empty.length; i++) {
          for (let j = i + 1; j < empty.length; j++) {
            const a = empty[i], b = empty[j];
            if (isPeerClassic(a, b)) continue;
            const ua = classicUsed(a), ub = classicUsed(b);
            for (let d = 1; d <= 9; d++) {
              if (!ua.has(d) && !ub.has(d)) return { targets: [a, b], digit: d };
            }
          }
        }
        return null;
      }, M_ALPHA_CELLS);
      t.expect(veinClashFixture !== null, 'found non-collinear M_alpha cell pair');
      for (const cell of veinClashFixture.targets) {
        await t.game('act', 'placeDigit', { cell, digit: veinClashFixture.digit });
      }
      const veinClashed = await t.state();
      const lastTarget = veinClashFixture.targets[veinClashFixture.targets.length - 1];
      t.equal(veinClashed.conflicts[lastTarget], 1, 'Thermal Vein flags non-collinear M_alpha duplicate');
      t.expect(veinClashed.conflictPairs.some((p) => p.isVeinNonCollinear), 'conflictPairs flags isVeinNonCollinear=true');
      for (let i = 0; i < veinClashFixture.targets.length; i++) await t.game('act', 'undo');

      // Open Curated Intro Seed #513 ('Alpha Fault Primer') in Slot 3 without disturbing Slot 2 Daily
      await t.page.click('#btn-edition');
      await t.page.click('#ed-intro-alpha-btn');
      await t.waitIdle();
      const introSt = await t.state();
      t.equal(introSt.isIntroSeed, true, 'Alpha Fault Primer (#513) mounted');
      t.equal(introSt.activeSlotIndex, 2, 'Intro #513 mounts strictly in Slot 3');
      t.equal(introSt.selectedCell, 40, 'Intro #513 pre-focuses (4,4) hub index 40');
      t.expect(introSt.slots[1] !== null && introSt.slots[1].mode === 'vein', 'Slot 2 Thermal Vein Daily untouched by Intro #513');
      if (t.viewport === 'desktop') await t.shot('gameplay-vein-primer-desktop');
    },
  },
  {
    name: 'W6-S4-11: Relaxed mode, Pure Newsprint (OQ-WF1-03, note-bake, no auto-prune) & 4-stage Smart Hints',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);

      // 1. Relaxed (Untimed) mode via Cover chip -> Relaxed Edition seal
      await t.page.click('#chip-relaxed');
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();
      const rel0 = await t.state();
      t.equal(rel0.relaxedTouched, true, 'Relaxed chip latches relaxedTouched=true');
      const timerTxt = await t.page.textContent('#hdr-timer');
      t.equal(timerTxt.trim(), 'Relaxed', 'Relaxed hides live timer with calm Relaxed label');
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      const sealTxt = await t.page.textContent('#solved-ribbon-seal');
      t.equal(sealTxt.trim(), 'Clean Ink · Relaxed', 'W6-P-N02: Solved Relaxed zero-assist board composes Clean Ink · Relaxed seal');

      // 2. Pure Newsprint: Move-0 eligibility, hidden counts, OQ-WF1-03 Conflict-First default ON & toggleable
      await t.game('act', 'clearAllData');
      await t.game('act', 'setDate', FIXED_DATE);
      await t.game('act', 'setPrefs', { pureNewsprint: true });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();
      const pn = await t.state();
      t.equal(pn.pureNewsprintEligible, true, 'Move-0 Pure Newsprint latches pureNewsprintEligible=true');
      t.equal(pn.prefs.conflictFirst, true, 'OQ-WF1-03: Conflict-First defaults ON inside Pure Newsprint');
      t.equal(pn.digitPad.every((d) => d.showCount === false && d.retired === false), true, 'Pure Newsprint hides digit counts & retirement');

      const pnPick = pickMutableWithLegalCandidates(pn);
      await t.game('act', 'placeDigit', { cell: pnPick.cell, digit: pnPick.rowConflictDigit });
      t.equal((await t.state()).conflicts[pnPick.cell], 1, 'Conflict-First still detects visible duplicates in Pure Newsprint');
      const invalidWithCf = await t.page.getAttribute(`[data-cell="${pnPick.cell}"]`, 'aria-invalid');
      t.equal(invalidWithCf, 'true', 'gridcell aria-invalid="true" when Conflict-First is ON');

      await t.game('act', 'setPrefs', { conflictFirst: false });
      const invalidNoCf = await t.page.getAttribute(`[data-cell="${pnPick.cell}"]`, 'aria-invalid');
      t.equal(invalidNoCf, null, 'toggling Conflict-First OFF inside Pure Newsprint clears conflict highlight');
      await t.game('act', 'setPrefs', { conflictFirst: true, pureNewsprint: false });

      // 3. Mid-solve Standard -> Pure Newsprint atomic note-bake & no auto-prune (use fresh Free Issue)
      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy' });
      const bakeFixture = await t.page.evaluate(() => {
        const st = window.__game.getState();
        // Find two empty cells in the same row sharing a legal candidate d
        for (let r = 0; r < 9; r++) {
          const empties = [];
          for (let c = 0; c < 9; c++) if (st.grid[r * 9 + c] === 0) empties.push(r * 9 + c);
          if (empties.length < 2) continue;
          const a = empties[0], b = empties[1];
          const usedA = new Set(), usedB = new Set();
          const brA = Math.floor(r / 3) * 3, bcA = Math.floor((a % 9) / 3) * 3;
          const brB = Math.floor(r / 3) * 3, bcB = Math.floor((b % 9) / 3) * 3;
          for (let k = 0; k < 9; k++) {
            usedA.add(st.grid[r * 9 + k]); usedA.add(st.grid[k * 9 + (a % 9)]);
            usedA.add(st.grid[(brA + Math.floor(k / 3)) * 9 + (bcA + (k % 3))]);
            usedB.add(st.grid[r * 9 + k]); usedB.add(st.grid[k * 9 + (b % 9)]);
            usedB.add(st.grid[(brB + Math.floor(k / 3)) * 9 + (bcB + (k % 3))]);
          }
          const shared = [];
          for (let d = 1; d <= 9; d++) if (!usedA.has(d) && !usedB.has(d)) shared.push(d);
          if (shared.length >= 2) return { a, b, d1: shared[0], d2: shared[1] };
        }
        return null;
      });
      t.expect(bakeFixture !== null, 'found two same-row empty cells sharing >=2 legal candidates');
      // Jot both d1 & d2 in cell a, then place d1 in peer cell b (auto-hidden in Standard derived mask)
      await t.game('act', 'toggleNote', { cell: bakeFixture.a, digit: bakeFixture.d1 });
      await t.game('act', 'toggleNote', { cell: bakeFixture.a, digit: bakeFixture.d2 });
      await t.game('act', 'placeDigit', { cell: bakeFixture.b, digit: bakeFixture.d1 });
      // Switch Standard -> Pure Newsprint: d1 note MUST be baked away (no zombie resurrection), d2 preserved
      await t.game('act', 'setPrefs', { pureNewsprint: true });
      const bakedSt = await t.state();
      t.equal((bakedSt.manualNotes[bakeFixture.a] & (1 << (bakeFixture.d1 - 1))) === 0, true, 'Standard->Pure note-bake strips peer-hidden zombie note');
      t.equal((bakedSt.manualNotes[bakeFixture.a] & (1 << (bakeFixture.d2 - 1))) !== 0, true, 'Standard->Pure note-bake retains valid note');
      // In Pure Newsprint, placing d2 in peer cell b does NOT auto-prune manualNotes[a]
      await t.game('act', 'placeDigit', { cell: bakeFixture.b, digit: bakeFixture.d2 });
      t.equal(((await t.state()).manualNotes[bakeFixture.a] & (1 << (bakeFixture.d2 - 1))) !== 0, true, 'Pure Newsprint never auto-prunes peer manualNotes');
      await t.game('act', 'setPrefs', { pureNewsprint: false });

      // 4. 4-Stage Smart Hints: Free Stage-0 (observable only) -> Stage 1 Nudge -> State-B collapse -> Stage 2 Explain -> Stage 3 Apply
      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy' });
      const hPick = pickMutableWithLegalCandidates(await t.state());
      await t.game('act', 'placeDigit', { cell: hPick.cell, digit: hPick.rowConflictDigit });
      const s0Res = await t.game('act', 'hint');
      t.equal(s0Res.ok, true, 'Stage-0 diagnostic succeeds on visible duplicate');
      t.equal(s0Res.hint.kind, 'stage0', 'reports stage0 diagnostic');
      t.equal(s0Res.hint.isContradiction, true, 'detects observable board contradiction');
      t.equal((await t.state()).cleanInkEligible, true, 'CD-WF6-01: free Stage-0 preserves Clean Ink without peeking solution');
      await t.game('act', 'dismissConsult');
      await t.game('act', 'undo');

      // Stage 1 Nudge latches cleanInkEligible=false and increments nudgesUsed
      const s1Res = await t.game('act', 'hint');
      t.equal(s1Res.ok, true, 'Stage-1 Hint Nudge succeeds');
      t.equal(s1Res.stage, 1, 'opens at Stage 1');
      const stS1 = await t.state();
      t.equal(stS1.cleanInkEligible, false, 'CD-WF6-01: Stage-1 Nudge immediately forfeits Clean Ink');
      t.equal(stS1.nudgesUsed, 1, 'nudgesUsed tracked separately from hintsUsed');
      t.equal(stS1.hintsUsed, 0, 'hintsUsed remains 0 at Stage 1');

      // W6-S2-05 / CD-WF6-29: State-B collapse + Header-Swap apply strictly on two_state; wide/inline dismisses cleanly to DESK_ACTIVE
      const dockBeforeClose = await t.page.evaluate(() => document.documentElement.dataset.hintDock);
      await t.page.click('#consult-actions button:last-child');
      const stAfterClose = await t.state();
      if (dockBeforeClose === 'two_state') {
        t.equal(stAfterClose.deskPhase, 'HINT_INSPECT_B', 'two_state [Let Me Try] enters State B');
        const swapVis = await t.page.evaluate(() => !document.getElementById('header-swap-ribbon').hidden);
        t.equal(swapVis, true, 'two_state State B pins non-blocking Header-Swap ribbon');
        await t.page.click('#btn-header-swap-reopen');
        t.equal((await t.state()).deskPhase, 'HINT_INSPECT_A', 'tapping reopen returns to State A');
      } else {
        t.equal(stAfterClose.deskPhase, 'DESK_ACTIVE', 'CD-WF6-29: wide/inline [Dismiss] exits cleanly to DESK_ACTIVE');
        const headerVis = await t.page.evaluate(() => !document.getElementById('active-header-bar').hidden);
        t.equal(headerVis, true, 'CD-WF6-29: wide/inline keeps #active-header-bar intact');
        await t.game('act', 'hint');
        t.equal((await t.state()).deskPhase, 'HINT_INSPECT_A', 're-opening Hint restores State A');
      }

      // Advance to Stage 2 Explain
      await t.page.click('#consult-actions button:first-child');
      const stS2 = await t.state();
      t.equal(stS2.consultDock.stage, 2, 'Stage 2 Explain active');
      t.expect(stS2.consultDock.hint.stage2.explainText.length > 10, 'Stage 2 renders plain-English proof explanation');
      if (t.viewport === 'desktop') await t.shot('gameplay-hint-stage2-desktop');

      // Apply Stage 3
      const filledBefore = stS2.grid.filter((v) => v > 0).length;
      const applyRes = await t.game('act', 'applyHint');
      t.equal(applyRes.ok, true, 'Stage-3 Hint Apply succeeds');
      const stS3 = await t.state();
      t.expect(stS3.hintsUsed >= 1, 'Stage-3 increments hintsUsed');
      const filledAfter = stS3.grid.filter((v) => v > 0).length;
      t.expect(filledAfter > filledBefore || stS3.hintEliminatedMask.some((m) => m !== 0), 'Stage-3 Apply advances grid or hintEliminatedMask');
      await t.game('act', 'undo');
      t.equal((await t.state()).grid.filter((v) => v > 0).length, filledBefore, 'Undo cleanly reverses Stage-3 Hint Apply');
    },
  },
  {
    name: 'W6-S4-11: Editorial Proofread (Clean, Errors, Clear Marked Errors, Rewind Clean) & BOARD_FULL_CONFLICT recovery',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();

      const pick = pickMutableWithLegalCandidates(await t.state());
      t.expect(pick !== null, 'found cell with >=2 legal candidates');

      // Add an own-cell note first so we prove Clear Marked Errors restores it!
      await t.game('act', 'toggleNote', { cell: pick.cell, digit: pick.legal[0] });
      await t.game('act', 'toggleNote', { cell: pick.cell, digit: pick.legal[1] });

      // Try candidate 0 -> run Proofread: if clean, verify PROOFREAD_CLEAN then test candidate 1 (guaranteed wrong on unique puzzle!)
      await t.game('act', 'placeDigit', { cell: pick.cell, digit: pick.legal[0] });
      const pr0 = await t.game('act', 'proofread');
      t.equal(pr0.ok, true, 'first Proofread succeeds');
      t.equal((await t.state()).cleanInkEligible, false, 'Editorial Proofread forfeits Clean Ink');
      t.equal((await t.state()).proofreadCount, 1, 'proofreadCount incremented');

      let wrongDigit = pick.legal[0];
      if (pr0.clean) {
        t.equal((await t.state()).consultDock.kind, 'PROOFREAD_CLEAN', 'Clean board opens PROOFREAD_CLEAN slip');
        await t.game('act', 'dismissConsult');
        await t.game('act', 'undo');
        wrongDigit = pick.legal[1];
        await t.game('act', 'placeDigit', { cell: pick.cell, digit: wrongDigit });
        const pr1 = await t.game('act', 'proofread');
        t.equal(pr1.clean, false, 'alternate legal candidate on unique board triggers Proofread error');
      }

      const errSt = await t.state();
      t.equal(errSt.consultDock.kind, 'PROOFREAD_ERRORS', 'Wrong digit opens PROOFREAD_ERRORS Consult Dock');
      t.equal(errSt.proofreadErrors[pick.cell], 1, 'Proofread marks wrong cell with copper caret flag');
      t.equal(await t.page.getAttribute(`[data-cell="${pick.cell}"]`, 'aria-invalid'), 'true', 'wrong cell exposes aria-invalid="true"');
      if (t.viewport === 'desktop') await t.shot('gameplay-proofread-errors-desktop');

      // Clear Marked Errors clears wrong digit AND restores hidden own-cell notes
      await t.page.click('#consult-actions button:first-child');
      const afterClear = await t.state();
      t.equal(afterClear.grid[pick.cell], 0, 'Clear Marked Errors removes wrong digit');
      t.equal(afterClear.proofreadErrors[pick.cell], 0, 'Proofread error flag cleared');
      t.equal(afterClear.smudges[pick.cell], 1, 'Clear Marked Errors leaves binary smudge');
      t.expect((afterClear.manualNotes[pick.cell] & (1 << (pick.legal[0] - 1))) !== 0, 'own-cell notes resurface after Clear Marked Errors');

      // Re-place wrong digit -> Proofread -> Rewind to Last Clean (W6-S2-09 2-step confirmation)
      await t.game('act', 'placeDigit', { cell: pick.cell, digit: wrongDigit });
      await t.game('act', 'proofread');
      await t.page.click('#consult-actions button:nth-child(2)'); // Request Rewind to Last Clean
      t.equal((await t.state()).pendingConfirmation?.kind, 'rewind_clean', 'W6-S2-09: Rewind to Last Clean prompts inline confirmation');
      await t.page.click('#consult-actions button:first-child'); // Confirm Rewind
      const afterRewind = await t.state();
      t.equal(afterRewind.grid[pick.cell], 0, 'Rewind to Last Clean restores last zero-error snapshot');
      t.equal(afterRewind.consultDock.kind, 'IDLE', 'Consult Dock returns to IDLE after rewind');

      // BOARD_FULL_CONFLICT: fill all remaining empty cells with digit 1 -> calm recovery Consult Dock
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      const empties = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const out = [];
        for (let i = 0; i < 81; i++) if (st.grid[i] === 0) out.push(i);
        return out;
      });
      for (const c of empties) {
        await t.game('act', 'placeDigit', { cell: c, digit: 1 });
      }
      const fullClash = await t.state();
      t.equal(fullClash.solved, false, '81/81 conflicted board does NOT falsely trigger victory');
      t.equal(fullClash.consultDock.kind, 'BOARD_FULL_CONFLICT', '81/81 conflicted board opens BOARD_FULL_CONFLICT');
      t.equal(fullClash.digitPad[0].overCount > 0, true, 'Digit 1 >9 placements sets overCount > 0 badge');
      t.equal(fullClash.digitPad[0].retired, false, 'Digit 1 >9 stays active (not falsely retired)');

      // [Jump to Clash] focuses a conflicted cell; erasing it clears BOARD_FULL_CONFLICT
      await t.page.click('#consult-actions button:first-child');
      const jumped = await t.state();
      t.expect(jumped.selectedCell >= 0 && jumped.conflicts[jumped.selectedCell] === 1, 'Jump to Clash focuses a conflicted cell');
      await t.game('act', 'erase', empties[empties.length - 1]);
      t.equal((await t.state()).consultDock.kind, 'IDLE', 'erasing a cell clears BOARD_FULL_CONFLICT cleanly');
    },
  },
  {
    name: 'W6-S4-11: Restart anti-laundering, Scrapbook (0->1->2 & ledgers), offline Share Card & full reload persistence',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();

      const classicId = (await t.state()).puzzleInstanceId;
      const pick = pickMutableWithLegalCandidates(await t.state());
      await t.game('act', 'placeDigit', { cell: pick.cell, digit: pick.legal[0] });

      // Restart Issue via Pause Curtain inline confirmation -> latches everRestarted=true (anti-laundering)
      await t.page.click('#btn-pause');
      await t.page.click('#pause-btn-restart');
      await t.page.click('#pause-restart-go');
      await t.waitIdle();

      const restarted = await t.state();
      t.equal(restarted.restarted, true, 'Restart Issue sets restarted=true');
      t.equal(restarted.cleanInkEligible, false, 'Restarted issue forfeits Clean Ink');
      t.equal(restarted.pureNewsprintEligible, false, 'Restarted issue forfeits Pure Newsprint');
      t.equal(restarted.attemptFlags[classicId]?.everRestarted, true, 'attemptFlags persists everRestarted=true');

      // Solve restarted Classic Daily -> Best Time & Clean Ink NOT laundered, yet Clipping #01 honestly awarded once
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);

      const solved1 = await t.state();
      t.equal(solved1.ledgers.classic.totalSolves, 1, 'Classic totalSolves=1');
      t.equal(solved1.ledgers.classic.cleanInkSolves, 0, 'Restarted Classic solve does NOT launder Clean Ink');
      t.equal(solved1.ledgers.classic.bestTimesMs.easy, null, 'Restarted Classic solve does NOT launder Best Time');
      t.equal(solved1.activeClipCount, 1, 'First solve awards Clipping #01 despite earlier Move-1 restart');
      t.equal(solved1.unlockedClippings, [1], 'Guaranteed Beat-1 Clipping #01 unlocked');
      t.equal(solved1.attemptFlags[classicId]?.clippingClaimed, true, 'attemptFlags marks clippingClaimed=true');

      // Offline spoiler-free Share Card (<textarea readonly>, Unicode Press Proof Grid, 0 solution digits)
      await t.page.click('#keepsake-share-btn');
      const shareClassic = await t.page.inputValue('#keepsake-share-text');
      const isReadOnly = await t.page.evaluate(() => document.getElementById('keepsake-share-text').readOnly);
      t.equal(isReadOnly, true, 'Share Card uses <textarea readonly> fallback');
      t.expect(shareClassic.includes('The Central Avenue Press') && shareClassic.includes('■'), 'Classic Share Card renders broadsheet Press Proof Grid');
      t.equal(/[1-9]{9}/.test(shareClassic), false, 'Classic Share Card leaks zero solution digits');
      await t.page.click('#keepsake-share-close');

      // Scrapbook: 1/28 unlocked card shows real clipping #01 + Beat-1 focal-cropped woodcut; locked card opens concise stub + Return to Desk; separated ledgers
      const clipTitle1 = (await t.page.textContent('#keepsake-clip-title')).trim();
      t.equal(clipTitle1, 'The Alpha Fault Beneath Central Ave.', 'Keepsake Tray displays real Clipping #01 headline (zero placeholder typo)');
      await t.page.click('#keepsake-clipping-btn');
      t.equal((await t.page.textContent('#scrapbook-count-badge')).trim(), '1 / 28', 'Scrapbook shows 1 / 28');
      await t.page.waitForFunction(() => {
        const img = document.querySelector('#scrapbook-reader .clip-woodcut-img');
        return Boolean(img && img.complete && img.naturalWidth === 768);
      }, { timeout: 3000 });
      const reader1 = await t.page.evaluate(() => ({
        title: document.querySelector('#scrapbook-reader .clip-reader-title')?.textContent?.trim() || '',
        body: document.querySelector('#scrapbook-reader .clip-reader-body')?.textContent?.trim() || '',
        source: document.querySelector('#scrapbook-reader .clip-reader-source')?.textContent?.trim() || '',
        cropped: document.querySelector('#scrapbook-reader .clip-woodcut-img')?.classList.contains('is-cropped') || false,
        readClippings: window.__game.getState().readClippings,
        tablistRole: document.getElementById('scrapbook-filters')?.getAttribute('role'),
        tabCount: document.querySelectorAll('#scrapbook-filters [role="tab"]').length,
      }));
      t.equal(reader1.title, 'The Alpha Fault Beneath Central Ave.', 'Clicking Keepsake clipping opens straight to real Clipping #01');
      t.expect(reader1.body.includes('Two thrust faults'), 'Scrapbook reader displays full curated Clipping #01 body');
      t.expect(reader1.source.includes('NPS Display Spring'), 'Scrapbook reader displays source attribution');
      t.equal(reader1.cropped, true, 'Scrapbook woodcut applies 7:1 focal crop recombination');
      t.equal(reader1.readClippings.includes(1), true, 'Opening Clipping #01 marks it read');
      t.equal(reader1.tablistRole, 'tablist', 'W6-S2-05: Scrapbook Beat filter uses WAI-ARIA role="tablist"');
      t.equal(reader1.tabCount, 5, 'Scrapbook tablist has All 28 + 4 Beat tabs');

      await t.page.click('[data-clip-id="10"]');
      const lockedInfo = await t.page.evaluate(() => ({
        text: document.getElementById('scrapbook-reader')?.textContent?.trim() || '',
        hasReturnBtn: Array.from(document.querySelectorAll('#scrapbook-reader button')).some((b) => b.textContent.trim() === 'Return to Desk'),
      }));
      t.expect(
        lockedInfo.text.includes('Central Avenue & Landmarks — Complete any fresh edition to clip this story.'),
        `Locked card opens concise morgue stub ("${lockedInfo.text}")`,
      );
      t.equal(lockedInfo.hasReturnBtn, true, 'Locked morgue stub includes [Return to Desk] CTA');
      const ledgerTexts = await t.page.evaluate(() => ({
        classic: document.getElementById('ledger-classic-stats').textContent,
        vein: document.getElementById('ledger-vein-stats').textContent,
      }));
      t.expect(ledgerTexts.classic.includes('Editions Solved1'), 'Classic ledger shows 1 solve');
      t.expect(ledgerTexts.vein.includes('Editions Solved0'), 'Thermal Vein ledger stays strictly separated at 0 solves');
      if (t.viewport === 'desktop') await t.shot('gameplay-scrapbook-ledgers-desktop');
      await t.page.click('#btn-close-pressroom');

      // Solve fresh Thermal Vein Easy Daily -> Clipping #02 unlocked, Vein Clean Ink=1, Share Card uses real boxEvents (◆, ◈ hub, ◩ Rubbed)
      await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: FIXED_DATE });
      const box0Pick = await t.page.evaluate(() => {
        const st = window.__game.getState();
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) {
            const idx = r * 9 + c;
            if ((st.givens[idx] | 0) === 0) return idx;
          }
        }
        return -1;
      });
      await t.game('act', 'placeDigit', { cell: box0Pick, digit: 1 });
      await t.game('act', 'erase', box0Pick);
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      const solved2 = await t.state();
      t.equal(solved2.ledgers.vein.totalSolves, 1, 'Thermal Vein totalSolves=1');
      t.equal(solved2.ledgers.vein.cleanInkSolves, 1, 'Clean Thermal Vein solve increments cleanInkSolves');
      t.equal(solved2.unlockedClippings, [1, 2], 'First Thermal Vein solve unlocks Beat-1 Clipping #02');
      t.equal(solved2.boxEvents[0], 1, 'getState().boxEvents records Box 0 erase event');
      await t.page.click('#keepsake-share-btn');
      const shareVein = await t.page.inputValue('#keepsake-share-text');
      t.expect(
        shareVein.includes('◩ ◆ ◆') && shareVein.includes('◆ ◈ ◆') && shareVein.includes('Key: ◆ Vein Clean · ◈ Hub · ◩ Rubbed · ◪ Assisted'),
        `Thermal Vein Share Card renders real boxEvents 3x3 Press Proof Grid + legend ("${shareVein}")`,
      );
      await t.page.click('#keepsake-share-close');

      // Replay already-claimed Classic Daily -> 0 extra clippings farmed, R10 Practice Replay keepsake copy, 0 scissor audio
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.game('act', 'restart');
      const traceBeforeReplay = await t.page.evaluate(() => window.__game.audioTrace().length);
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      const replaySt = await t.state();
      t.equal(replaySt.activeClipCount, 2, 'Replay of claimed seed awards 0 extra Press Clippings');
      t.equal(replaySt.dailyFirstFinishLocked, true, 'dailyFirstFinishLock protects finished Daily record');
      const replayUi = await t.page.evaluate((prevLen) => ({
        title: document.getElementById('keepsake-clip-title')?.textContent?.trim() || '',
        shearPlayed: window.__game.audioTrace().slice(prevLen).some((e) => e.cueId === 'sfx_clipping_shear' && !e.suppressed),
      }), traceBeforeReplay);
      t.equal(
        replayUi.title,
        'Practice Replay · Official Record Preserved — View Edition Ledger',
        'R10 Practice Replay shows exact keepsake label',
      );
      t.equal(replayUi.shearPlayed, false, 'R10 Practice Replay fires 0 scissor shear audio');

      // Reload persistence: Free Issue draft + note + Night Lamp + ledgers + clippings + attemptFlags survive t.reload()
      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy' });
      const freeSt0 = await t.state();
      const freePick = pickMutableWithLegalCandidates(freeSt0);
      await t.game('act', 'toggleNote', { cell: freePick.cell, digit: freePick.legal[1] });
      await t.game('act', 'placeDigit', { cell: freePick.cell, digit: freePick.legal[0] });
      await t.game('act', 'setTheme', 'night_lamp');
      await t.waitIdle();

      await t.reload();
      await t.waitIdle();

      const afterReload = await t.state();
      t.equal(afterReload.theme, 'night_lamp', 'Night Lamp theme survives full reload');
      t.equal(afterReload.ledgers.classic.totalSolves, 1, 'Classic ledger survives reload');
      t.equal(afterReload.ledgers.vein.totalSolves, 1, 'Thermal Vein ledger survives reload');
      t.equal(afterReload.unlockedClippings, [1, 2], 'Unlocked clippings [1, 2] survive reload');
      t.equal(afterReload.attemptFlags[classicId]?.everRestarted, true, 'attemptFlags.everRestarted survives reload');
      t.equal(afterReload.attemptFlags[classicId]?.clippingClaimed, true, 'attemptFlags.clippingClaimed survives reload');
      t.equal(afterReload.activeSlotIndex, 2, 'Active Slot 3 Free Issue restored after reload');
      t.equal(afterReload.grid[freePick.cell], freePick.legal[0], 'Placed digit in Slot 3 survives reload');
      t.expect((afterReload.manualNotes[freePick.cell] & (1 << (freePick.legal[1] - 1))) !== 0, 'Hidden own-cell note survives reload');
    },
  },
  {
    name: 'W6-S2-05: 0/28 locked stub, 28/28 Complete Press Morgue + Colophon Master Archivist seal, Beat-4 [LOCAL LEGEND] & clipboard fallback',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();

      // 1. 0/28 Cover -> Scrapbook: 0 unlocked, 4-Beat role="tablist" ArrowRight navigation, locked stub + [Return to Desk]
      await t.page.click('#cover-link-scrapbook');
      const zeroCheck = await t.page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('#scrapbook-grid .clip-card'));
        const padlocks = document.querySelectorAll('#panel-scrapbook [href*="lock"], #panel-scrapbook .padlock').length;
        return {
          badge: document.getElementById('scrapbook-count-badge')?.textContent?.trim(),
          cardCount: cards.length,
          allLocked: cards.every((c) => c.classList.contains('is-locked')),
          decklesUsed: new Set(cards.map((c) => c.dataset.deckle)).size,
          padlocks,
          sealsHidden: document.getElementById('scrapbook-beat-seals')?.hidden,
        };
      });
      t.equal(zeroCheck.badge, '0 / 28', '0/28 Scrapbook starts empty');
      t.equal(zeroCheck.cardCount, 28, 'All 28 deckled silhouette cards rendered');
      t.equal(zeroCheck.allLocked, true, 'All 28 cards locked at 0/28');
      t.equal(zeroCheck.decklesUsed, 3, 'All 3 scissor-cut deckle variants applied');
      t.equal(zeroCheck.padlocks, 0, 'CD-WF2-11: zero padlock icons in Scrapbook');
      t.equal(zeroCheck.sealsHidden, true, '0/28 hides Beat-completion seal strip');

      // Keyboard ArrowRight inside Scrapbook tablist switches to Beat 1 (7 cards)
      await t.page.focus('#sb-tab-all');
      await t.page.keyboard.press('ArrowRight');
      const beat1Tab = await t.page.evaluate(() => ({
        selected: document.getElementById('sb-tab-1')?.getAttribute('aria-selected'),
        count: document.querySelectorAll('#scrapbook-grid .clip-card').length,
      }));
      t.equal(beat1Tab.selected, 'true', 'ArrowRight in role="tablist" selects Beat 1 tab');
      t.equal(beat1Tab.count, 7, 'Beat 1 tab filters to exact 7 Geology clippings');

      await t.page.click('[data-clip-id="1"]');
      const stub0 = await t.page.textContent('#scrapbook-reader');
      t.expect(stub0.includes('Complete any fresh edition to clip this story.'), 'Locked #01 displays exact morgue stub');
      const coverReturnText = (await t.page.textContent('#scrapbook-reader [data-act="closeDrawer"]')).trim();
      t.equal(coverReturnText, 'Return to Front Page', 'W6-S2-04: Locked Cover morgue stub labels Return to Front Page');
      await t.page.click('#scrapbook-reader [data-act="closeDrawer"]');
      t.equal((await t.state()).activeDrawer, null, '[Return to Front Page] inside Cover morgue stub closes Scrapbook cleanly');

      // 2. Seed 28/28 unlocked clippings into save:v1 -> reload -> verify Beat-4 [LOCAL LEGEND], 4 Beat seals, 28/28 keepsake seal, Colophon Master Archivist stamp & 0 scissor audio
      await t.page.evaluate(() => {
        const all28 = Array.from({ length: 28 }, (_, i) => i + 1);
        const doc = {
          schemaVersion: 1,
          revision: 5,
          tabId: 'test-28',
          updatedAt: Date.now(),
          activeSlotIndex: 0,
          slots: [null, null, null],
          attemptFlags: {},
          ledgers: {
            classic: { currentStreak: 2, bestStreak: 2, lastCompletedDateKey: '2026-12-04', totalSolves: 20, cleanInkSolves: 10, pureNewsprintSolves: 2, bestTimesMs: { easy: 120000, medium: null, hard: null, expert: null }, dailyCompleted: {}, dailyFirstFinishLock: {} },
            vein: { currentStreak: 1, bestStreak: 1, lastCompletedDateKey: '2026-12-04', totalSolves: 8, veinSolves: 8, cleanInkSolves: 4, pureNewsprintSolves: 0, bestTimesMs: { easy: 150000, medium: null, hard: null, expert: null }, dailyCompleted: {}, dailyFirstFinishLock: {} },
          },
          clippings: { unlocked: all28, read: all28.slice(0, 27), claimedInstanceIds: [] },
          freeShuffleBags: {},
          freeIssueCounters: {},
          prefs: { theme: 'daylight', sfxEnabled: true, musicEnabled: false },
        };
        localStorage.setItem('hsg-sudoku:save:v1', JSON.stringify(doc));
      });
      await t.page.reload({ waitUntil: 'load' });
      await t.waitIdle();

      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy' });
      const traceBefore28 = await t.page.evaluate(() => window.__game.audioTrace().length);
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);

      const solved28 = await t.page.evaluate((prevLen) => ({
        sealsText: document.getElementById('keepsake-seals-row')?.textContent || '',
        clipKicker: document.getElementById('keepsake-clip-kicker')?.textContent?.trim() || '',
        clipTitle: document.getElementById('keepsake-clip-title')?.textContent?.trim() || '',
        shearPlayed: window.__game.audioTrace().slice(prevLen).some((e) => e.cueId === 'sfx_clipping_shear' && !e.suppressed),
      }), traceBefore28);
      t.expect(solved28.sealsText.includes('Complete Press Morgue (Archive) · 28/28'), '28/28 Keepsake Tray displays glossed Complete Press Morgue (Archive) seal');
      t.expect(solved28.clipTitle.includes('Complete Press Morgue (Archive) · 28/28'), '28/28 Keepsake card promotes Master Archivist with (Archive) gloss');
      t.equal(solved28.shearPlayed, false, '28/28 solve fires 0 scissor shear audio');

      // Test clipboard-unavailable <textarea readonly> fallback
      await t.page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      });
      await t.page.click('#keepsake-share-btn');
      await t.page.click('#keepsake-share-copy');
      await t.page.waitForFunction(() => /copy/i.test(document.getElementById('sr-polite')?.textContent || ''), null, { timeout: 3000 });
      const fallbackShare = await t.page.evaluate(() => {
        const ta = document.getElementById('keepsake-share-text');
        return {
          readOnly: ta.readOnly,
          selectedLen: ta.selectionEnd - ta.selectionStart,
          value: ta.value,
          toastHidden: Boolean(document.getElementById('ui-toast')?.hidden),
          srPolite: document.getElementById('sr-polite')?.textContent?.trim() || '',
        };
      });
      t.equal(fallbackShare.readOnly, true, 'Share fallback keeps <textarea readonly>');
      t.expect(fallbackShare.selectedLen > 20, 'Clipboard-unavailable fallback auto-selects share card text');
      t.expect(fallbackShare.value.includes('Key: ■ Clean · ◩ Rubbed · ◪ Assisted'), 'Classic Share Card includes exact 1-line legend');
      t.equal(fallbackShare.toastHidden, true, 'Clipboard-unavailable fallback inside slip keeps #ui-toast hidden (W6-S2-07)');
      t.expect(/copy/i.test(fallbackShare.srPolite), `Clipboard-unavailable fallback announces copy guidance via #sr-polite (got "${fallbackShare.srPolite}")`);
      await t.page.click('#keepsake-share-close');

      // Open Scrapbook: 4 Beat seals + Beat-4 [LOCAL LEGEND] neutral Press-Ink stamp + Colophon Master Archivist stamp
      await t.page.click('#keepsake-clipping-btn');
      await t.page.click('#sb-tab-4');
      await t.page.click('[data-clip-id="26"]');
      const fullMorgue = await t.page.evaluate(() => {
        const seals = Array.from(document.querySelectorAll('#scrapbook-beat-seals .beat-seal-chip')).map((e) => e.textContent.trim());
        const legEl = document.querySelector('#scrapbook-reader .legend-stamp');
        const legBg = legEl ? getComputedStyle(legEl).backgroundColor : '';
        return {
          seals,
          legText: legEl?.textContent?.trim() || '',
          legBg,
          c26Body: document.querySelector('#scrapbook-reader .clip-reader-body')?.textContent?.trim() || '',
        };
      });
      t.expect(
        fullMorgue.seals.includes('Thermal Survey') && fullMorgue.seals.includes('Central Ave Beat')
        && fullMorgue.seals.includes('Civic Desk') && fullMorgue.seals.includes('Folklore File')
        && fullMorgue.seals.includes('Complete Press Morgue (Archive) · 28/28'),
        `All 4 Beat Press Seals + 28/28 seal rendered (${fullMorgue.seals.join(', ')})`,
      );
      t.equal(fullMorgue.legText, '[LOCAL LEGEND]', 'Beat-4 Clipping #26 renders visible [LOCAL LEGEND] stamp');
      t.equal(fullMorgue.legBg, 'rgb(31, 47, 92)', 'CD-WF5-03: [LOCAL LEGEND] uses Neutral Press-Ink (#1F2F5C), never Brick-Red');
      t.expect(fullMorgue.c26Body.includes('443') && fullMorgue.c26Body.includes('442'), 'Beat-4 #26 renders setting-only open-town lore');
      if (t.viewport === 'desktop') await t.shot('w6s205-scrapbook-28-desktop');

      // Colophon Master Archivist stamp visible at 28/28
      await t.page.click('#tab-colophon');
      const archivist = await t.page.evaluate(() => {
        const el = document.getElementById('colophon-archivist-seal');
        return { visible: Boolean(el && !el.hidden), text: el?.textContent?.trim() || '' };
      });
      t.equal(archivist.visible, true, '28/28 unlocks Colophon Master Archivist stamp');
      t.expect(archivist.text.includes('Master Archivist'), `Colophon displays Master Archivist seal ("${archivist.text}")`);
      if (t.viewport === 'desktop') await t.shot('w6s205-colophon-archivist-desktop');
    },
  },
];
