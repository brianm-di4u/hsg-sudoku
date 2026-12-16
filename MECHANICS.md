# Central Avenue Sudoku: Core Mechanics & Engine Architecture

Authoritative mechanics and systems reference distilled from locked `WF-1`, `WF-3`, `WF-4`, `WF-5`, and `WF-6` (`CD-WF1-01..CD-WF6-12`) contracts and verified against `pipeline/wave-4` (`10ca41b`).

## 1. Houses & Fixed `M_alpha` Alpha Fault Geometry (`src/core/houses.js`)

- **28 Houses**: `9` Rows (`r0..r8`), `9` Columns (`c0..c8`), `9` 3×3 Boxes (`b0..b8`), plus `1` permanent **Alpha Fault Thermal Vein** house (`M_alpha`):
  - **0-indexed `(r, c)`**: `[(1,1), (1,5), (2,7), (5,2), (4,4), (3,6), (6,1), (7,3), (7,7)]`
  - **Cell indices**: `[10, 14, 25, 47, 40, 33, 55, 66, 70]` (center hub `(4,4) = 40`)
- **Verified Topological Invariants**:
  - `|M_alpha ∩ Box| === 1` across all 9 boxes (eliminating impossible Box↔Vein locks).
  - Exact 180° rotational symmetry around center vent `(4,4)`.
  - **4 symmetric 2-cell Row/Col bridges**: `r1 {(1,1),(1,5)}`, `r7 {(7,3),(7,7)}`, `c1 {(1,1),(6,1)}`, `c7 {(2,7),(7,7)}` — enabling mathematically genuine **Vein ↔ Line Locked Candidates** (Pointing & Claiming Pairs).
  - **Exact 32 new non-collinear Vein peer edges** (`C(9,2) = 36` pairs minus `4` collinear bridges), giving Vein cells `26–28` peers vs. `20` in Classic.

## 2. Fixed-Point Human Solver, 513-Seed Bank & Isolated Transforms (`src/core/human-solver.js`, `transforms.js`, `src/data/seeds-packed.js`)

- **Pre-Allocated Fixed-Point Solver (`human-solver.js`)**: Runs on pre-allocated `Uint16Array(81)` candidate bitmasks (zero per-step heap allocations) across **35 techniques** spanning 4 strict monotonic tiers (`T1` Full House / Hidden Single / Naked Single -> `T2` Locked Candidates Box↔Line & Vein↔Line + Naked/Hidden Pair -> `T3` Triples / Naked Quad / X-Wing / Skyscraper / 2-String Kite + Vein-Bridged equivalents -> `T4` XY-Wing / XYZ-Wing / W-Wing / Swordfish / Empty Rectangle / Simple Coloring `<= 4` strong links + Vein-Bridged Wings).
  - Evaluates **Classic (Row/Col/Box) before Thermal Vein (`M_alpha`)** inside every tier, breaking ties deterministically by min `(cellIndex, digit)` for `9!` digit-permutation & symmetry invariance.
  - Strictly bans Unique Rectangles (UR), BUG+1, Nishio, bifurcation, and guessing globally (`CD-WF1-03`).
  - Per `OD-W1-03`, build-only batch grading (`solveHuman()`) is split into `tools/human-solver-batch.mjs` while runtime `human-solver.js` drives live `findNextStep()` Smart Hints with `100%` Solver–Hint Parity.
- **270-Bit Base-1000 Packed 513-Seed Bank (`src/data/seeds-packed.js`, `26.30 KB <= 27 KB`)**:
  - `512` tiered seeds (`64/tier × 4 tiers × 2 modes`, `ladder = 0`) + `#513` curated Rung-4 Intro Easy `M_alpha` (*Alpha Fault Primer*, empty `(4,4)` is non-Classic single and immediate Vein Turn-1 single).
  - Every seed is verified by `tools/verify-puzzles.mjs`: DLX `solutions === 1`, `solveMvr()` exact parity, `513/513` unique canonical solved grids (`minHamming = 25`), True Vein Necessity (`classicSolutions >= 2 && veinSolutions === 1` + tier-scaled Vein steps) on all `257` Vein seeds, `10`-permutation invariance, `postCruxSingles <= 22`, and `513/513` zero-note Stage-3 Hint convergence (`0` repeated hints).
- **Strict Transform Isolation (`src/core/transforms.js`, `CD-WF3-09`)**:
  - `transformClassic(seed, rng)`: full Sudoku symmetry group (band/stack swaps, row/col swaps within bands, transpose, reflections, `9!` digit relabeling).
  - `transformAlphaVein(seed, rng)`: strictly limited to the exact stabilizer-2 automorphism group `{identity, 180° rotation} × 9!` (`725,760` boards/seed × `64` seeds = `46.4M+` unique boards/tier) preserving exact `M_alpha` coordinates.

## 3. Five Paper-Authentic Verbs, Smart Hints & `R5b` Sensory Firewall (`src/core/state.js`)

- **5 Verbs**: **Inscribe** (`placeDigit`), **Pencil** (`toggleNote`), **Rub/Rewind** (`eraseCell` / `undo` / `redo` / `rewindToLastClean`), **Scan** (selection + matching-digit highlight, disabled in Pure Newsprint), and **Consult** (4-stage Smart Hint & Editorial Proofread `Check`).
- **Smart Hint Runtime Candidate Bridge (`W6-S3-01`)**:
  - Effective candidates per empty cell = `derivedValidMask(c) & ~hintEliminatedMask[c]`, where `hintEliminatedMask[81]` is undoable, persisted per slot, and undoably cleared when manually erasing/overwriting a cell.
  - **3-Way Stage-0 Diagnostics**: (1) *Observable board contradiction ONLY* (visible peer duplicate or `0`-candidate empty cell — **NEVER reads hidden `solution[]`**); (2) *Stale/incomplete `manualNotes` repair* without touching placements; (3) *Normal Stage 1 (Nudge) -> Stage 2 (Explain with 2–4-cell proof overlay) -> Stage 3 (Optional Apply seeding only the 2–4 proof cells, never an 81-cell dump)*.
- **Clean Ink & Zero-Oracle Boundary (`CD-WF6-01`)**:
  - Free Stage-0 observable checks preserve `Clean Ink` & `Pure Newsprint`.
  - Any hidden `solution[]` check (Editorial Proofread / Auto-Check) OR any Stage-1 Nudge immediately latches `cleanInkEligible = false` & `pureNewsprintEligible = false`, tracking `nudgesUsed` separately from `hintsUsed`.
  - Move-0 Pure Newsprint Proofread triggers a 1-line inline confirmation guard inside the Unified Consult Dock.
- **`R7`/`R8` Notes & `lastCleanBoardSnapshot`**:
  - `manualNotes[c]` is preserved hidden underneath committed `grid[c]` and resurfaces cleanly on wrong-digit erase or `Clear Marked Errors`; pressing `Erase` on an empty cell clears `manualNotes[c]`.
  - Switching `Standard -> Pure Newsprint` mid-solve atomically bakes visible derived notes into `manualNotes[c]` (`1` undo frame); Pure Newsprint never auto-prunes peer notes on placement or Stage-3 Hint Apply.
  - A compact `~250 B` `lastCleanBoardSnapshot` persists per slot so `Rewind to Last Clean State` works even after `> 200` moves exceed the `undoStack` ring buffer.
- **`R5b` Visible-State Sensory Firewall (`CD-WF6-03`)**:
  - House/Vein completion sweeps (`>= 1500 ms` per-house debounce cooldown), `9/9` digit retirement, Vein `k/9` pips, `sfx_digit_retire`, and `S3_DOMINO_FLOW` inspect ONLY visible board legality (`9` distinct digits with `0` observable conflicts) and NEVER read hidden `solution[]`.
  - Digits placed `> 9` times stay active with a `"+N"` over-count badge; `emptyCells === 0` with unresolved clashes opens calm `BOARD_FULL_CONFLICT` recovery inside the Unified Consult Dock.

## 4. Daily Determinism, 3 Checkpoint Slots & Canonical `hsg-sudoku:save:v1` (`daily.js`, `save.js`)

The final legal digit stops active time. Before issuing the proof, cooperating browser tabs take an exclusive Web Lock, reconcile saved progress and recheck the current revision. A Daily belongs to its original date, variant and tier. Free uses the actual issue ID. A duplicate is practice, with no new article, solve credit or record. A distinct solve gets its own credit, even when a disputed draft must stay on disk until the player chooses. The optional v1 `freeWins` list remembers the last 48 Free wins after slot replacement, including finishes after the archive is full. Older saves retain all existing grants. Without shared writable storage, proof and progress are local to the session. With storage but no Web Locks, the recheck still covers delayed notifications, though simultaneous writes cannot be guaranteed atomic.

- **Daily Schedule & DST-Safe UTC Streaks (`src/core/daily.js`)**:
  - Non-repeating 64-seed Feistel/LCG permutation cycles per `(mode, tier)` epoch (zero structural repeats across every 64-day sliding window; verified over `500` consecutive dates / `3,496` windows in `--m4`).
  - Streak day-diffs use `Math.floor(Date.UTC(y, m - 1, d) / 86400000)` (immune to DST spring-forward, fall-back, leap days, and year rollovers).
- **3 Checkpoint Slots & Anti-Laundering `attemptFlags` (`W6-P-N02`)**:
  - Slot 1 (`Today's Classic`), Slot 2 (`Today's Thermal Vein`), Slot 3 (`Active Free Issue` or Intro `#513` — keeping Slot 2 Daily untouched).
  - Cross-slot switching is lossless and zero-confirmation; same-day cross-tier or stale-date overwrites inside an unfinished slot trigger a 1-tap inline confirmation slip.
  - Persisted `attemptFlags[puzzleInstanceId] = { everAssisted, everRestarted, clippingClaimed, updatedAt }` blocks Restart / slot-bounce Clean Ink & Best-Time laundering (`'Restarted Edition'`) while granting exactly `1` Press Clipping per unique completed `puzzleInstanceId`.
- **Canonical Storage (`src/core/save.js`)**: `hsg-sudoku:save:v1` wraps `localStorage` in `getSafeStorage()` (`SecurityError` stateless fallback), enforces Owner Decision 1 `schemaVersion > 1` read-only locks on boot, pre-write, AND `clearAllData()`, runs two-tab `storage`-event monotonic union-merge (`ledgers`, `dailyFirstFinishLock`, `clippings`, `attemptFlags`) + conflict slip, compacts `undoStack` (`200->50->0`) & `> 30d` flags on `QuotaExceededError`, and flushes `Date.now()` wall-clock `elapsedMs` synchronously on mutation/`visibilitychange`/`blur`/`pagehide`.

## 5. 8-Layer Acyclic ES Module DAG, Input FSM & `window.__game` (`main.js`, `motion-fsm.js`, `webaudio-engine.js`)

- **Downward-Only Acyclic DAG (`21` modules, enforced by `tools/check-pipeline.mjs`)**:
  - **L0**: `core/config.js`, `core/prng.js`, `core/rig-context.js`, `core/houses.js`
  - **L1**: `core/human-solver.js`, `core/transforms.js`, `core/daily.js`, `core/save.js`, `data/seeds-packed.js`, `data/clippings.js`
  - **L2**: `core/state.js`
  - **L3**: `render/layout-metrics.js`, `render/glyph-rigs.js`, `render/offscreen-cache.js`, `render/art-loader.js`
  - **L4**: `audio/webaudio-engine.js` *(imports pure kinematics LUTs from `render/glyph-rigs.js` only)*
  - **L5**: `render/motion-fsm.js`, `render/broadsheet-canvas.js`, `ui/ui-motion.js`
  - **L6**: `ui/broadsheet-ui.js`
  - **L7**: `main.js`
- **Four-Layer Interruptible Motion FSM & Input (`motion-fsm.js`, `broadsheet-ui.js`)**:
  - `0 ms` lockout, rapid same-cell snap, 8-stroke / 12-note M-08 oldest-active auto-bake eviction, `> 3`-cell bulk-mutation folding, independent `boardPointerId` vs. `controlsPointerId` two-thumb tracking with `12px` touch slop, `selectionSource: 'auto' | 'user'` Visit-1 tap promotion, Same-Digit Truth Table, global retirement of destructive selected-cell `280 ms` double-tap, complete Standard / Arrows+Numpad / WASD keyboard presets + WCAG 2.1.4 `Single-Key Shortcuts: OFF`, and live `prefers-reduced-motion` subscription.
- **Unified `window.__game` Harness Contract (`wf-6/CONTRACT.md` §5.4)**: Exposes `seed`, `getState` (`41` canonical fields incl. `boxEvents` & `timerRunning`), `setState`, `isIdle`, `scene` (`cover`, `desk`, `solved`, `paused`, `settings`, `scrapbook`), `newGame`, `act` (`23+` actions incl. `animAt`), `audioList`, `audioRender`, `audioTrace`, `layoutMetrics`, and `perfStats`.
- **Android hooks (2026-12 Back-gesture fix)**: `backGuard(opts)` returns the Android Back guard `{android, armed, onEntry, live, arms, caught}`; `opts.android` (bool) turns the Android behaviour (the guard and the `html.android` edge margins) on or off, `opts.arm` arms it now if a puzzle is live. `canvasLoss()` returns the board canvas context-loss state `{lost, recoveries, settled}`.
