// Central Avenue Sudoku — Milestone-0 Scaffold (replaced incrementally across WF-7 Waves 1-4)
const state = {
  ready: true,
  screen: 'cover',
  mode: 'classic',
  tier: 'easy',
  dateKey: '2026-12-04',
  theme: 'daylight',
  seed: 1,
  schemaVersion: 1,
};

window.__game = {
  seed(n) { state.seed = Number(n) || 1; },
  getState() { return { ...state }; },
  setState(snap) { Object.assign(state, snap || {}); },
  isIdle() { return true; },
  scene(name) { state.screen = name || 'cover'; },
  newGame(opts) { Object.assign(state, opts || {}, { screen: 'desk' }); },
  act(type, payload) {
    if (type === 'openDesk') state.screen = 'desk';
    if (type === 'setTheme' && payload) state.theme = payload;
  },
};
