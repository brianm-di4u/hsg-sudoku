export const tests = ['easy', 'hard', 'vein', 'free', 'primer'].map(kind => ({
  name: 'Continue the ' + kind + ' draft after removing its only mark or consulting without ink',
  reducedMotion: true,
  async run(t) {
    const p = t.page, mobile = t.viewport === 'mobile';
    const press = selector => mobile ? p.locator(selector).tap() : p.click(selector);
    const date = () => t.game('act', 'setDate', '2026-12-12');
    const prior = ['easy', 'vein'].includes(kind), consult = ['free', 'vein'].includes(kind);
    const focus = () => p.evaluate(() => document.activeElement.id);
    const capture = async label => {
      const s = await t.state();
      t.log(JSON.stringify([kind,label,await focus(),s.puzzleInstanceId,s.activeRules,s.elapsedMs,s.redoDepth,s.nudgesUsed,s.cleanInkEligible]));
      if (kind !== 'primer') await t.shot('restore-' + kind + '-' + label);
    };
    await date();
    if (kind === 'easy') await press('#cover-primary-cta');
    else {
      await press('#cover-link-editions');
      if (consult) await press('#ed-mode-vein');
      await press(kind === 'primer' ? '#ed-intro-alpha-btn' : kind === 'free' ? '#ed-free-tiers button:first-child'
        : '#ed-daily-tiers button:nth-child(' + (kind === 'hard' ? 3 : 1) + ')');
    }
    const cell = kind === 'hard' ? 1 : (await t.state()).grid.indexOf(0);
    if (consult) {
      await press('[data-ctrl=hint]');
      t.equal((await t.state()).nudgesUsed, 0, 'choice before consultation');
      await press('#consult-actions button:first-child');
      t.equal((await t.state()).nudgesUsed, 1, 'paid consultation');
    } else {
      if ((await t.state()).selectedCell !== cell) await press('.grid-cell[data-cell="' + cell + '"]');
      let digit = kind === 'hard' ? 2 : 9;
      if (kind !== 'primer') await press('[data-ctrl=pencil]');
      await press('[data-digit="' + digit + '"]');
      await press('[data-ctrl=undo]');
      t.equal((await t.state()).redoDepth, 1, 'one reversible edit');
    }
    await press('#btn-pause');
    await press('#pause-btn-cover');
    await t.game('act','setPrefs',{relaxedDefault:true,pureNewsprint:true,applyToActiveSlot:false,theme:prior?'night_lamp':'daylight'});
    const before = await t.state();
    await p.reload();
    await p.waitForFunction(() => !!window.__game);
    await t.game('act', 'setDate', prior ? '2026-12-13' : '2026-12-12');
    const label = await p.locator('#cover-primary-cta').innerText();
    await capture('cover');
    t.expect(/Continue/i.test(label) && /Timed.*Standard/is.test(label), label);
    if (prior) t.expect(/Dec 12/i.test(label), 'original date');
    if (!/Continue/i.test(label)) throw Error('lost the draft after reload');
    await press('#cover-link-editions');
    const text = await p.locator('#editions-slots button').nth(before.activeSlotIndex).innerText();
    t.expect(/Timed.*Standard/is.test(text), text);
    if (kind === 'vein') await press('#ed-mode-vein');
    await press(kind === 'free' ? '#ed-intro-alpha-btn' : kind === 'primer' ? '#ed-free-tiers button:first-child' : '#ed-daily-tiers button:nth-child(2)');
    t.equal(await focus(), 'editions-confirm-keep', 'safe confirmation');
    await capture('slip');
    if (mobile) await press('#editions-confirm-keep'); else await p.keyboard.press('Enter');
    await press('#btn-close-editions');
    await press('#cover-primary-cta');
    const after = await t.state();
    for (const key of ['puzzleInstanceId','activeRules','cleanInkEligible','manualNotes','grid','nudgesUsed','redoDepth'])
      t.equal(after[key], before[key], key);
    t.expect(after.elapsedMs >= before.elapsedMs, 'time retained');
    if (!consult) {
      await press('[data-ctrl=redo]');
      const s = await t.state();
      t.equal(kind === 'primer' ? s.grid[cell] : s.manualNotes[cell], kind === 'hard' ? 2 : kind === 'primer' ? 9 : 256, 'original mark');
    }
    await capture('resumed');
  },
}));
