export const tests = [
  {
    name: 'scaffold boots cleanly with window.__game and zero layout overflow',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const s = await t.state();
      t.equal(s.ready, true, 'game reports ready');
      t.equal(s.screen, 'cover', 'boots to cover');
      await t.checkLayout();
      await t.shot('01-cover-scaffold');
    },
  },
];
