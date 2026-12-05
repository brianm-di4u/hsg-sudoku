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
      t.equal(sealTxt.trim(), 'Relaxed Edition', 'Solved Relaxed board displays Relaxed Edition seal');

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

      // Collapse to State B via [Let Me Try] -> Header-Swap / live Digit Pad restored
      await t.page.click('#consult-actions button:last-child');
      const stB = await t.state();
      t.equal(stB.deskPhase, 'HINT_INSPECT_B', '[Let Me Try] enters State B');
      const swapVis = await t.page.evaluate(() => !document.getElementById('header-swap-ribbon').hidden);
      t.equal(swapVis, true, 'State B pins non-blocking Header-Swap ribbon');
      await t.page.click('#btn-header-swap-reopen');
      t.equal((await t.state()).deskPhase, 'HINT_INSPECT_A', 'tapping Header-Swap reopens State A');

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

      // Re-place wrong digit -> Proofread -> Rewind to Last Clean
      await t.game('act', 'placeDigit', { cell: pick.cell, digit: wrongDigit });
      await t.game('act', 'proofread');
      await t.page.click('#consult-actions button:nth-child(2)'); // Rewind to Last Clean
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

      // Scrapbook: 1/28 unlocked card decodes lazy Beat-1 woodcut; locked card opens concise stub; separated ledgers
      await t.page.click('#keepsake-clipping-btn');
      t.equal((await t.page.textContent('#scrapbook-count-badge')).trim(), '1 / 28', 'Scrapbook shows 1 / 28');
      await t.page.click('[data-clip-id="1"]');
      await t.page.waitForFunction(() => {
        const img = document.querySelector('#scrapbook-reader .clip-woodcut-img');
        return Boolean(img && img.complete && img.naturalWidth === 480);
      }, { timeout: 3000 });
      await t.page.click('[data-clip-id="10"]');
      const lockedText = await t.page.textContent('#scrapbook-reader');
      t.expect(/Unclipped Silhouette #10/i.test(lockedText), `Locked card opens concise morgue stub ("${lockedText}")`);
      const ledgerTexts = await t.page.evaluate(() => ({
        classic: document.getElementById('ledger-classic-stats').textContent,
        vein: document.getElementById('ledger-vein-stats').textContent,
      }));
      t.expect(ledgerTexts.classic.includes('Editions Solved1'), 'Classic ledger shows 1 solve');
      t.expect(ledgerTexts.vein.includes('Editions Solved0'), 'Thermal Vein ledger stays strictly separated at 0 solves');
      if (t.viewport === 'desktop') await t.shot('gameplay-scrapbook-ledgers-desktop');
      await t.page.click('#btn-close-pressroom');

      // Solve fresh Thermal Vein Easy Daily -> Clipping #02 unlocked, Vein Clean Ink=1, Share Card uses ◆
      await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: FIXED_DATE });
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      const solved2 = await t.state();
      t.equal(solved2.ledgers.vein.totalSolves, 1, 'Thermal Vein totalSolves=1');
      t.equal(solved2.ledgers.vein.cleanInkSolves, 1, 'Clean Thermal Vein solve increments cleanInkSolves');
      t.equal(solved2.unlockedClippings, [1, 2], 'First Thermal Vein solve unlocks Beat-1 Clipping #02');
      await t.page.click('#keepsake-share-btn');
      const shareVein = await t.page.inputValue('#keepsake-share-text');
      t.expect(shareVein.includes('◆') && shareVein.includes('Thermal Vein'), 'Thermal Vein Share Card renders ◆ glyphs');
      await t.page.click('#keepsake-share-close');

      // Replay already-claimed Classic Daily -> 0 extra clippings farmed, dailyFirstFinishLocked preserved
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.game('act', 'restart');
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      const replaySt = await t.state();
      t.equal(replaySt.activeClipCount, 2, 'Replay of claimed seed awards 0 extra Press Clippings');
      t.equal(replaySt.dailyFirstFinishLocked, true, 'dailyFirstFinishLock protects finished Daily record');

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
];
