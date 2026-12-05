# Central Avenue Sudoku: Product Requirements Document (PRD)

## 1. Vision & Target Experience

**Central Avenue Sudoku** (`hsg-sudoku`, *The Central Avenue Press · Est. 1924 · Heritage Print Edition*) is an original, zero-network broadsheet Sudoku puzzle game set in Hot Springs, Arkansas, built for the MIT-licensed **Hot Springs Games** collection.

- **Primary Target Experience**: *Mastery of a Challenge / Skill* — calm, mathematically pure human deductive craft where every Classic 9×9, Daily Edition, and Alpha Fault Thermal Vein puzzle is uniquely solvable without guessing, bifurcation, mandatory Unique Rectangles, 3-strike lockouts, or hidden-answer spoilers.
- **Secondary Target Experience**: *Alternate Fantasy* — the unhurried physical ritual of working Hot Springs' fictional heritage broadsheet in `#2` graphite on a sunlit Central Avenue veranda (`Daylight`) or under a warm evening banker's lamp (`Night Lamp`).
- **Strict Core Pillar Precedence (`P1 > P2 > P3 > P4`)**:
  1. **`P1` Deductive Clarity & Ownership First** — undisputed 9×9 figure-ground hierarchy (Checkerboard Principle), Solver-Hint Parity, and dual-coded non-color cues.
  2. **`P2` Ink, Graphite, and Newsprint (Zero Lag)** — `0 ms` input lockout, upright hot-metal serif Givens, 27-variant tapered `#2` graphite strokes, 3×3 micro-notes, non-numeral eraser ghost smudges, orthogonal wax/drafting marks, and `0 B` procedural Broadsheet-Desk WebAudio.
  3. **`P3` Interlocking 10-House Depth Without Bloat** — exactly 5 paper-authentic verbs (`Inscribe`, `Pencil`, `Rub/Rewind`, `Scan`, `Consult`) intersecting one fixed, bridge-enabled Alpha Fault Thermal Vein (`M_alpha`).
  4. **`P4` Authentic Hot Springs Heritage Edition** — living 1924 heritage broadsheet voice harmonizing live `YYYY-MM-DD` Daily dates with 28 strictly sourced post-solve Press Clippings (`4 Beats × 7`), completely quarantined from active solving (`CD-WF1-02`, `CD-WF2-11`).
- **Hard Anti-Goals**: Zero 3-strike heart lockouts, countdown fail timers, coins/XP/combo multipliers, confetti/firework bursts, active-board trivia popups, real Hot Springs newspaper references (*The Sentinel-Record*, *Hot Springs New Era*), commercial Sudoku trademarks, or glossy cyan/walnut visual drift overlapping sibling HSAR games (`CD-WF1-01..12`, `CD-WF2-04`).

## 2. Modes, Rules & Progression Summary

- **Pure Classic 9×9**: Four deterministic human-technique tiers (*Morning* Easy, *Midday* Medium, *Evening* Hard, *Sunday Extra* Expert) backed by `64` unique canonical base seeds per tier (`256` Classic seeds × `9!` + Classic symmetry group).
- **Alpha Fault Thermal Vein Variant (`M_alpha`)**: Adds one permanent, 180°-symmetric 10th logical house (`[(1,1),(1,5),(2,7),(5,2),(4,4),(3,6),(6,1),(7,3),(7,7)]`, 1 cell per 3×3 box, 4 Row/Col bridges `r1/r7/c1/c7`, 32 new non-collinear edges) backed by `256` tiered seeds (`64/tier`) + curated Slot-3 Intro Primer `#513` (*Alpha Fault Primer*, `veinSolves === 0` onboarding). Every Vein seed satisfies build-time True Vein Necessity (`classicSolutions >= 2 && veinSolutions === 1`).
- **Daily Edition (`OQ-WF1-02`)**: Independent Classic Daily and Thermal Vein Daily ledgers & streaks driven by deterministic local-date (`YYYY-MM-DD`) non-repeating 64-seed permutation cycles, featuring a Mon–Sun headline tier (`Mon Easy`, `Tue–Wed Medium`, `Thu–Sat Hard`, `Sun Expert`) with inclusive 4-tier daily access per mode, cross-midnight `dateKey` binding (`R11`), 3 protected checkpoint slots (Slot 1 Classic Daily, Slot 2 Thermal Vein Daily, Slot 3 Active Free Issue or Intro `#513`), and 1-tap inline same-day cross-tier / stale-date overwrite confirmation.
- **Relaxed & Pure Newsprint Modes (`R8`, `R10`, `OQ-WF1-03`)**:
  - *Relaxed* hides the clock everywhere while keeping full Daily streak credit, Press Clippings, and neutral craft seals (suppressing best-time records).
  - *Pure Newsprint* disables peer shading, same-digit matching highlights, auto-note pruning, digit-pad counts/retirement slashes, `S3_DOMINO_FLOW`, and Auto-Check while preserving keyboard/ARIA focus, permanent `M_alpha` rims, Undo/Redo, and an independently toggleable Conflict-First setting (default ON per `OQ-WF1-03`).
- **Post-Solve Press Clippings & Share Card (`W6-S2-05`)**: Completing any fresh `puzzleInstanceId` awards 1 unread clipping (`0/28 -> 28/28`) inside the Scrapbook drawer (zero gameplay gating; deterministic cadence: Solve `#1 -> #01` Alpha Fault, First Vein Solve `-> #02` Display Spring, then balanced Beat `1->2->3->4` rotation), plus an offline spoiler-free `3×3` Unicode Press Proof Share Card with automatic `<textarea readonly>` fallback when clipboard is unavailable.

## 3. Authoritative Locked Contracts & Ratified Owner Decisions

The complete binding specification lives in `_game_pipeline/runs/hsg-sudoku/`:

- **Master Charter & Precedence**: `wf-6/CONTRACT.md` (`WF-6 > WF-5 > WF-4 > WF-3 > WF-2 > WF-1`, `CD-WF6-12`) superseding all upstream conflicts via Section 1's 10-clause Supersession Ledger.
- **Discipline Contracts**: `wf-1/CONTRACT.md` (Vision & Mechanics), `wf-2/CONTRACT.md` (Visual Hierarchy & Spatial), `wf-3/CONTRACT.md` (World, Character & Tech Art), `wf-4/CONTRACT.md` (Motion, VFX & Audio), `wf-5/CONTRACT.md` (UX, UI & Mograph).
- **72 Closed Doors**: `closed_doors.json` (`CD-WF1-01..12` through `CD-WF6-01..12`).
- **Ratified Owner Decisions (`OWNER-DECISIONS.json`)**:
  - `OQ-WF1-01`: Targeted `33–43px` physical-geometry waiver for 9×9 grid cells on `< 414px` portrait & `<= 540px`-height compact mobile landscape phones (paired with flush Voronoi hitboxes, `12px` glide/cancel slop, and zero-timing Digit-First parity), strictly enforcing `>= 44×44px` on 100% of external controls.
  - `OQ-WF1-02`: Mon–Sun Featured Classic & Thermal Vein Daily headline plus inclusive 4-tier deterministic daily access per mode within 3 checkpoint slots and inline cross-tier overwrite confirmation.
  - `OQ-WF1-03`: Keep Conflict-First independently toggleable inside Pure Newsprint (default ON).
  - `OQ-WF2-01` & `OD-W1-01`: Approved **`Grenze Gotisch 700`** (SIL OFL 1.1, `8.45 KB` WOFF2 / `11.87 KB` base64 CSS in `vendor/masthead-font.css`, `hybrid`, `allCapsSafe: true`, license in `vendor/OFL.txt`).
  - `OQ-WF3-01` & `OD-W3-03`: Beat-4 Clipping `#26` strictly setting-only (zero named gangsters, zero violence); keep `ownerReviewed: false` on all 28 Press Clippings in `src/data/clippings.js` through Wave 4 & empirical WF-6 Re-Audit, folding verbatim approval of `docs/PRESS-CLIPPINGS-REVIEW.md` into the final Pre-Publish Sign-Off Packet (Owner Decision 52 & 64).
  - `OQ-WF4-01` & `OD-W2-02`: Ship safe pre-audition launch default `musicEnabled: false` (opt-in at `0.40`; tactile SFX default ON at `0.75`), with formal Human-Ear WAV audition scheduled at the Wave 4 Pre-Release Sign-Off Gate.
  - `OD-W1-02`: Approved Wave-1 1-bit monochrome proxy renders (`33/37/62px` `M_alpha` chamfered-octagon rims and `27 + 18` glyph skeletons).
  - `OD-W1-03` -> `OD-W2-01` -> `OD-W3-01`: Final ratified `CD-WF6-09` compiled `index.html` ceiling of **`<= 560 KB` soft / `<= 600 KB` hard raw** and **`<= 175 KB` gzipped** while keeping `shared/tools/inline.mjs` 100% verbatim from `repos/hsg-word-grid`, zero new build dependencies, and readable `src/` code (Ruling 12).
  - `OD-W3-02`: Visually approved all `6` packed HABS matte WebPs (`151.6 KB`, `opaquePaperInteriorPx === 0`, `art-src/sheet.png`).
  - `OD-W3-04`: Approved custom flat dry-matte `.pica-slider` track/thumb CSS (`CD-WF5-02`), `M` dual SFX+Music muting, immediate 1 Hz timer resumption on reloading active `firstMoveArmed` drafts, and removal of Wave-3 placeholder strings.

## 4. Non-Functional & Platform Constraints (`hsar-web`)

- **Self-Contained Zero-Network Delivery**: Single `index.html` (`544.78 KB` raw / `161.12 KB` gzip) + `6` local WebPs (`151.6 KB`) + `vendor/masthead-font.css` (`11.87 KB`); `0` runtime network calls, `0` `fetch()` calls, `0 B` binary audio, `1:1` `file://` parity.
- **Persistence Resilience (Owner Decision 1)**: Canonical key `hsg-sudoku:save:v1` with `getSafeStorage()` `SecurityError` stateless fallback, pre-write & pre-delete `schemaVersion > 1` read-only lock, two-tab `storage`-event monotonic union-merge + non-blocking conflict slip, tiered `QuotaExceededError` compaction, and synchronous `Date.now()` wall-clock flush on mutation/`visibilitychange`/`blur`/`pagehide`.
- **Accessibility Baseline**: `544/544` linear-RGB Machado 2009 CVD pairs `>= 4.50:1` (`>= 4.525:1` Day / `>= 4.565:1` Night), zero color-only gameplay cues, 1-stop WAI-ARIA roving grid, strict `inert` drawer/Pause focus traps, `forced-colors: active` dark & light Canvas+DOM woodcut sync, Large Print `1.25×`, `125%/150%/200%` font-only zoom reflow, and 11-class `html[data-motion="reduced"]` parity.
- **Performance Budget**: `<= 16.67 ms` phone frame budget (`0.13–0.18 ms` measured steady `taskMs`), `0 Hz` idle rAF sleep, `<= 2` full-board Canvas buffers, `0` `ctx.shadowBlur`, `<= 8.0 ms` p95 / `<= 16.0 ms` max `4×`-CPU Smart Hint latency (`5.4–6.2 ms` measured), and `<= 10.5 / 13.5 / 16.5 MiB` VRAM ceilings (`9.38 / 12.29 / 15.65 MiB` measured).
