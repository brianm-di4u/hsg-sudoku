# Central Avenue Sudoku (`hsg-sudoku`) — Empirical Release & Quality Report

> **Build Verified:** `pipeline/wave-8` (`OD-W5-01` + `OQ-WF6-R3-01..02` + `OD-W6-01` + `OQ-WF6-R5-01` + `OQ-WF6-R6-01` Full 34-Finding Surgical Remediation, 2026-12-05) · **Profile:** `hsar-web` · **Master Charter:** `WF-6 CONTRACT.md` (`WF-6 > WF-5 > WF-4 > WF-3 > WF-2 > WF-1`, `95` Closed Doors `CD-WF1-01..CD-WF6-35`) · **Ratified Owner Decisions:** `OQ-WF1-01..03`, `OQ-WF2-01`, `OQ-WF3-01`, `OQ-WF4-01`, `OD-007`, `OD-W1-01..03`, `OD-W2-01..02`, `OD-W3-01..04`, `OD-W5-01`, `OQ-WF6-R3-01..02`, `OD-W6-01`, `OQ-WF6-R5-01`, `OQ-WF6-R6-01`

---

## 1. What Was Built

**Central Avenue Sudoku** (`hsg-sudoku`, *The Central Avenue Press · Est. 1924 · Heritage Print Edition*) is an original, zero-network heritage broadsheet Sudoku game set in Hot Springs, Arkansas, built for the MIT-licensed **Hot Springs Games** collection.

- **Self-Contained Offline Delivery (`OD-W5-01`, `OQ-WF6-R3-01`, `OQ-WF6-R3-02`, `OQ-WF6-R5-01`, `OQ-WF6-R6-01`, `CD-WF6-09`, `CD-WF6-24`, `CD-WF6-30`, `CD-WF6-35`):** Ships as one self-contained `index.html` (**`645.66 KB` raw** `<= 650 KB` soft target / `<= 750 KB` hard, `0` warnings · **`194.59 KB` level-9 gzip** `<= 210 KB` via 100% verbatim `shared/tools/inline.mjs` SHA-256 `2d4788cdd4e4` matching `repos/hsg-word-grid`, `21` downward-only acyclic ES modules `L0..L7`, `allSrcWired: true`, `source: 'exact-inline'`), **`24` museum-grade skeuomorphic WebPs** in `assets/` (**`1,208.1 KB` / `1.18 MB` total `<= 3,584 KB`**, reproducible on clean clones via `npm run pack:art --from-assets` preserving `hueAudit` on all `minMeanSat` plates, 2-space `manifest.json` & 24-asset Day/Night `sheet.png`: `11` painted Hot Springs gouache plates incl. Beat-1 `clip-geology.webp` Maurice Display Spring `orange=0%/turq=0%/meanSat=0.165`, Beat-3 `clip-civic.webp` Whittington Park grandstand `meanSat=0.436`, slate-sage `veranda-table.webp`, emerald-lamp `table-walnut-night.webp`, trimmed Day & direct-decoded gold-leaf Night `masthead-engraving*.webp` `opaquePaperInteriorPx === 0` + `13` Blender 5.2 Cycles 3D hardware renders incl. satin `coat_rough=0.24` ebony/navy keys & `25:1` `#2` cedar pencil), and `1` SIL OFL 1.1 heritage font stylesheet in `vendor/masthead-font.css` (**`168.44 KB <= 200 KB`**, `7` Latin-subset WOFF2 faces across `4` families: `Grenze Gotisch 700 >= 24px`, `Old Standard TT 700`, `Libre Caslon Text 400 / 400i / 700`, `Josefin Sans 600 / 700` + combined `vendor/OFL.txt`, `0` raw `vendor/*.woff2`). Zero runtime network calls, zero `fetch()` calls, zero `https://` URLs in `index.html`, `0 B` binary audio, `0 B` tabletop on `mobile_landscape`, `0 B` unseen Cover WebPs on `openDirectToDesk` / Desk Night-Lamp toggle / Night Lamp cold boot, and `24/24` WebP `file://` parity.
- **Wave-8 Surgical Certification Remediation (`OQ-WF6-R6-01`, `CD-WF6-31..35`):** Closed all `34` active WF-6 Round-6 findings across `W8-B01..W8-B09` (deleted banned `23px` mobile `.desktop-masthead-band` + synced `MOBILE_PORTRAIT` chrome & `MOBILE_INLINE_HINT_MIN_SPARE_H = 118` so `360×680`/`390×680–720` route to `two_state` while `390×740–844` flex-fit 3-button `PROOFREAD_ERRORS` 100% unclipped with `var(--fs)` Large Print scaling, bold inline prefix & scroll fade cue; Pure Newsprint proof-scoped `detectStaleManualNotes()`, Standard R7 peer-hidden note preservation, `collectColor()` `dist >= 2` + BFS `bParH` chain houses & re-harvested `vein/expert`, `vein/medium` `42/64` (65.6%) non-bridge `M_alpha` givens lifting Turn-1 singles to med `9`; live expired `currentStreak`, stale `PROOFREAD_ERRORS` dismissal, Pure Newsprint Stage-1 `hint_pure_newsprint` confirmation slip, `!pureNewsprint` sweep gate; Stage-0 Checkerboard house spotlight + zero-overlap `[ ]` brackets + `Focus Stale Cell`, pure Mineral-Sage `M_alpha` rims & deepened `(4,4)` corners, Channel-2 `conflictColor` peer-blocked pulse; Daylight `mobile_landscape` `var(--tbl)` `#3D4941` surround + single-line Cover almanac ears, Night Lamp 3D `action-key-navy.webp` active Hint vs. `action-key-gold.webp` Notes ON, Daylight recessed `#C5B99E` disabled keys, `200%` desktop zoom `.kbd-hint` hide, `0.64` Night prop falloff, tall-mobile Keepsake Gestalt proximity + centered tray + Beat thumb; deduplicated Cover CTAs across all states, Scrapbook scroll-to-reader + `Jump to Edition Ledgers`, Edition-Switcher first-time Vein Rung-4 pulse with clean canvas cancellation, modality-safe touch whispers; `CD-WF6-34` stationary mouse re-click deselect parity, `applyTheme` barrier ordering + single-driver pull-chain tug, Pressroom tablist Arrow/Home/End roving tabindex, `prevHintActive` 1 Hz audio tick guard, clean-clone `--from-assets` `hueAudit`, balanced-brace CI guardrails & `npm run sim` in GitHub CI). Verified by **`154/154` Node**, **`68/68` Playwright** across **Chromium + Gecko/Firefox 157.0 (`2/2`) + WebKit (`3/3`)**, and **`16/16` live Chromium number-key forensic checks**.
- **Fixed-Point Human Solver, `M_alpha` Alpha Fault & 513-Seed Bank (`W6-S3-04`, `W6-S3-01`, `W6-S6-08`, `W6-S3-06`, `W6-S3-11`):** Zero-heap `Uint16Array(81)` fixed-point human solver covering `36` pure forward techniques (`T1..T4`, Classic-before-Vein precedence, `9!` invariance, zero UR/BUG+1/guessing, `dist >= 2` Simple Coloring with BFS parent-edge chain houses & `<= 155`-char Wrap/Trap prose, peak `151 <= 155`) driving both build-time grading (`tools/human-solver-batch.mjs`) and runtime `4`-stage Smart Hints (`hintEliminatedMask[81]`, observable-only 3-way Stage-0, proof-scoped Pure Newsprint `detectStaleManualNotes()`, targeted `2–4`-cell proof notes). Backed by `src/data/seeds-packed.js` (`26.29 KB <= 27 KB`, `513/513` unique canonical solved grids, `minHamming = 30`, `ladder = 0`, `256` Classic + `256` Thermal Vein incl. `42/64` `vein/medium` with 1–2 non-bridge `M_alpha` givens & `0/64` `vein/expert` front-loaded walls + `#513` Slot-3 *Alpha Fault Primer*) and isolated Classic vs. 2-automorphism `M_alpha` transforms.
- **Canonical `hsg-sudoku:save:v1`, Daily & `R5b` Integrity (`W6-S6-01`, `W6-P-N02`, `W6-S3-02`, `W6-S5-09`):** `getSafeStorage()` stateless fallback, Owner Decision 1 `schemaVersion > 1` read-only locks (boot, pre-write, pre-delete), two-tab monotonic union-merge + conflict slip, `QuotaExceeded` compaction, `Date.now()` `visibilitychange`/`blur`/`pagehide` flushes, DST-safe UTC streaks, non-repeating 64-day permutation cycles, 3 lossless checkpoint slots + inline cross-tier/stale-date overwrite confirmations, monotonic `attemptFlags` anti-laundering, hidden own-cell note preservation + Pure Newsprint note-bake, `lastCleanBoardSnapshot` (`> 200` moves), `R5b` visible-state sensory firewall (`>= 1500 ms` house sweep cooldown, `> 9` badge, `BOARD_FULL_CONFLICT`).
- **Render-on-Demand 2-Buffer Canvas & Four-Layer FSM (`W6-S4-01`, `W6-S4-03`, `W6-S4-10`, `W4-S2-01`, `W6-S5-02`):** Strict `2` full-board Canvas buffers (`boardCanvas` + `settledBoardCache`), `0 Hz` idle rAF sleep, `0` `ctx.shadowBlur`, `<= 35` peak active draws, `27` tapered single-polygon `#2` graphite skeletons (`1`-stroke `'7'`, `2`-stroke `'4'`/`'5'`), `18` open-bowl `3×3` micro-notes, binary `smudgeState: 0 | 1` decals, `0.0px` overlap across every `c ∈ [33..62]`, calibrated `#786F5D/#8E8475` HC hairlines, upgraded Night `#38312B` + `1.5px` press-lock bar RM refusal, `0 ms` input lockout, M-08 oldest-active auto-bake eviction, `selectionSource` auto-focus promotion, Same-Digit Truth Table, global retirement of destructive selected-cell `280 ms` double-tap, and two-thumb pointer isolation.
- **16-Surface Broadsheet UI, Accessibility & 28 Press Clippings (`W6-S4-09`, `W6-S2-12`, `W6-P-N04`, `W6-S2-01`, `W5-S5-01`, `W6-P-N03`, `W5-S5-03`, `W3-S3-04`, `W3-S3-16`, `W6-S2-05`, `OD-W3-04`):** Single-mount M-09 grid across `22` verified viewports (`0px` scroll, `0.0px` solved shift, `>= 44×44px` external controls, `48/44/56px` Post-Solve ribbons, diagonal Landscape FLIP, `320×568` header, 6-state Consult Dock, custom dry-matte `.pica-slider`), 1-stop WAI-ARIA roving grid (`<= 0.5px` Voronoi sync), `inert` focus traps, complete Standard / `Arrows+Numpad` / `WASD` presets + WCAG 2.1.4 `Single-Key OFF`, live dark/light `forced-colors: active` Canvas+DOM woodcut polarity sync, `125–200%` zoom reflow, `28` dual-provenance Hot Springs Press Clippings (`ownerReviewed: false` preserved per `OD-W3-03` / Ruling 17), `0/28 -> 28/28` deckled Scrapbook (`7:1` focal crops, 4 Beat seals, Colophon Master Archivist stamp, R10 Practice Replay), and real `boxEvents[9]` `3×3` Unicode Press Proof Share Card + `<textarea readonly>` fallback.
- **0 B Procedural WebAudio (`W6-S5-01`, `W6-P-N01`, `W6-S5-04`, `W4-S4-04`):** Sample-rate-agnostic 4-tap `DelayNode` room glue (`0` `ConvolverNode`), `C = 0.851` `2x` WaveShaper limiter (`0%` THD `<= 0.70`, worst full-volume peak `0.7898 < 0.95`, `0` clips), iOS `'interrupted'` recovery + `suspendEpoch` guards, partitioned `S5a`/`S5b`/`S5c` states with unmuffled slider auditioning, `24` canonical Broadsheet-Desk Foley IDs + `2` stress mixes + `4 × 64 s` parlor chamber-jazz tracks + `3 × 30 s` ambience beds (including `sfx_foley_reel`), and `M` dual SFX+Music muting.

---

## 2. Acceptance Criteria & Five-Principles Status (`PRD.md` & `WF-6 CONTRACT.md`)

| Area / Principle | Status | Empirical Evidence |
|---|---|---|
| **Vision (`G11-P01`)** | **Met** *(Owner Decision 52 28-clipping flip pending)* | Living *The Central Avenue Press · Est. 1924 · Heritage Print Edition* materiality, `0` arcade/gamification leaks, `0` real-newspaper or sibling drift, HABS-accurate 6-WebP suite visually approved (`OD-W3-02`), `Grenze Gotisch 700` approved (`OD-W1-01`). |
| **Agency (`G11-P02`)** | **Met** *(physical mobile spot-check queued)* | Two-State Broadsheet Fold (`1`-tap launch, Visit-1 Easy linear start + veteran bypass, optional `openDirectToDesk`), `<= 2`-tap action economy, lossless 3-slot switching + inline same-day cross-tier confirm, 4-level `Esc` cascade, complete keyboard/touch/one-button parity. |
| **Game Feel (`G11-P03`)** | **Met** *(human-ear WAV audition & handset check queued)* | `0 ms` lockout, `0.0px` board recoil/solved shift, `2/3`-power-law graphite LUTs synced to `ctx.currentTime`, `t = 275 ms` platen contact sync, `0.13–0.18 ms` steady `taskMs`, `0 Hz` idle rAF, full-volume peak `0.7898 < 0.95` (`0` clips), custom dry-matte `.pica-slider`. |
| **Systems (`G11-P04`)** | **Met** | `513/513` unique solved seeds (`minHamming = 30`), `100%` DLX & `solveMvr` parity, `100%` True Vein Necessity, `100%` zero-note Stage-3 Hint convergence, `13/13` M4 showcases + `500`-date Daily sweep (`4,000` editions, `0` 64-day repeats), `R5b` sensory firewall, `attemptFlags` anti-laundering. |
| **Discovery (`G11-P05`)** | **Met** *(Owner Decision 52 sign-off queued)* | Visit-1 `t=22s` whisper, Rung-1/2/4 whispers in 6th Consult Dock state (incl. Edition-Switcher Vein Rung-4), Slot-3 `#513` *Alpha Fault Primer*, deduplicated Cover CTAs, progressive Cover chips, `0/28 -> 28/28` deckled Scrapbook (`4` Beat seals + Colophon Master Archivist stamp + Ledger jump), deterministic `3×3` Unicode Press Proof Share Card. |
| **Offline, Storage & Zero-Network (`hsar-web`)** | **Met** | `645.66 KB` raw (`0` warnings) / `194.59 KB` gz (`OD-W5-01`), `0` external URLs, `0` `fetch()`, `0 B` binary audio, `24/24` WebP `file://` parity, `0 B` mobile/landscape tabletop & Desk Night-Lamp / `openDirectToDesk` Cover waste, OD1 `schemaVersion > 1` boot/pre-write/pre-delete locks, `SecurityError` & `QuotaExceeded` resilience. |
| **95 Closed Doors (`CD-WF1-01..CD-WF6-35`)** | **Met (`0` active violations)** | Full 95-row audit table in §6 below; enforced by `tools/check-pipeline.mjs`, `tools/check-facts.mjs`, `tools/verify-puzzles.mjs`, `154/154` Node tests, and `68/68` Playwright tests (Chromium + Firefox 157.0 + WebKit). |

---

## 3. `M4-TOOLBOX-SWEET-SPOT` Verification (`node tools/verify-puzzles.mjs --m4`)

Measured on `pipeline/wave-8` (`npm run sim` + `node tools/verify-puzzles.mjs --m4`, `0` failures, `36` techniques; `hint p95 = 0.041 ms`, `max = 1.52 ms`):

### A. 13 Representative Showcase Puzzles (`>= 12` Required, `100%` DLX Unique, `100%` 10-Perm Invariant, `0` UR/Guessing)

| # | Showcase Label | Mode | Tier | Givens | Turn-1 Singles | Post-Crux Singles (`<= 22`) | Vein Steps | Classic Sols | Zero-Note Hint Steps | Verified Technique Highlights |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | `intro#513-alpha-primer` | Vein | Easy | `36` | `17` | `0` | `1` (T1) | `>= 2` | `45` | `(4,4)` non-Classic single & immediate Vein Turn-1 single (`full_house_vein`, `hidden_single_vein_peer`) |
| 2 | `classic-easy#0` | Classic | Easy | `25` | `8` | `0` | `0` | `1` | `56` | `full_house`, `hidden_single`, `naked_single` |
| 3 | `classic-medium#0` | Classic | Medium | `29` | `8` | `22` | `0` | `1` | `53` | `locked_candidates_pointing`, `naked_pair` |
| 4 | `classic-hard#0` | Classic | Hard | `28` | `8` | `21` | `0` | `1` | `55` | `locked_candidates_claiming`, `skyscraper`, `two_string_kite` |
| 5 | `classic-expert#0` | Classic | Expert | `26` | `8` | `20` | `0` | `1` | `56` | `xy_wing`, `w_wing` |
| 6 | `vein-easy#0` | Vein | Easy | `27` | `4` | `0` | `3` (T1) | `>= 2` | `54` | `full_house_vein`, `hidden_single_vein`, `naked_single_vein`, `hidden_single_vein_peer` |
| 7 | `vein-medium#0` | Vein | Medium | `30` | `4` | `20` | `3` (T2) | `>= 2` | `55` | `locked_candidates_vein_pointing`, `locked_candidates_vein_claiming`, `naked_pair` |
| 8 | `vein-hard#0` | Vein | Hard | `23` | `2` | `18` | `8` (T3) | `>= 2` | `74` | `locked_candidates_vein_pointing`, `vein_skyscraper`, `vein_two_string_kite`, `hidden_pair` |
| 9 | `vein-expert#1` | Vein | Expert | `25` | `4` | `20` | `3` (T4) | `>= 2` | `60` | `vein_xy_wing`, `vein_xyz_wing`, `vein_w_wing`, `vein_simple_coloring` |
| 10 | `daily-dst-spring-2026-03-08` | Classic | Expert | `27` | `9` | `21` | `0` | `1` | `63` | DST spring-forward date; `x_wing`, `skyscraper`, `two_string_kite`, `xy_wing` |
| 11 | `daily-dst-fall-2026-11-01` | Vein | Expert | `25` | `3` | `22` | `8` (T4) | `>= 2` | `66` | DST fall-back date; `vein_skyscraper`, `vein_two_string_kite`, `empty_rectangle`, `vein_simple_coloring` |
| 12 | `daily-year-rollover-2027-01-01` | Classic | Hard | `27` | `10` | `20` | `0` | `1` | `55` | Year rollover; `skyscraper` |
| 13 | `daily-leap-day-2028-02-29` | Vein | Medium | `32` | `11` | `12` | `2` (T2) | `>= 2` | `50` | Leap day; `locked_candidates_vein_pointing`, `locked_candidates_vein_claiming` |

### B. 500-Consecutive-Date Daily Sweep (`2026-10-19` .. `2028-03-01`)

- **Resolved Editions Across All 8 `(mode × tier)` Buckets:** **`4,000`** (`500` consecutive local calendar dates × `2` modes × `4` tiers; Featured Mon–Sun counts: `72` Easy, `144` Medium, `213` Hard, `71` Expert).
- **64-Day Non-Repeating Epoch Integrity:** **`3,496 / 3,496`** sliding 64-day windows verified with **`0` repeated structural seed indices**.
- **Materialized Featured Boards Verified:** **`1,000 / 1,000`** (`500` Featured Classic + `500` Featured Thermal Vein) — `100%` DLX unique, `100%` True Vein Necessity (`classicSolutions >= 2`), `100%` zero-note Stage-3 Hint convergence, `maxPostCrux = 22 <= 22`, UTC streak = **`500d`** across DST transitions, year rollovers, and `2028-02-29` leap day, Node Hint latency **`p95 = 0.038 ms / max = 1.489–1.642 ms`**.

---

## 4. Measured Telemetry: Bundle Budgets, Assets, Performance, VRAM & `file://` Parity

Measured directly on `pipeline/wave-8` via `tools/check-pipeline.mjs`, `tests/perf-offline.test.mjs`, `run-probe.mjs --generic`, and `run-probe.mjs probes/play.test.mjs`:

| Budget / Metric | Measured (`pipeline/wave-8`) | Ceiling / Target | Headroom / Status |
|---|---:|---:|---|
| Compiled `index.html` Raw (`OD-W5-01`, verbatim `inline.mjs`) | **`645.66 KB`** | `650 KB` soft / `750 KB` hard | **PASS** (`+4.34 KB` under soft cap, `0` warnings) |
| Compiled `index.html` Gzip level-9 (`OD-W5-01`) | **`194.59 KB`** | `210.00 KB` | **`+15.41 KB` headroom** PASS |
| Acyclic ES Module DAG (`allSrcWired`, `exact-inline`) | **`21` modules (`L0..L7`)** | `0` cycles / `0` orphan src | Exact PASS (`audio 46.0`, `core 190.7`, `data 47.7`, `render 213.7`, `root 53.1`, `styles 71.8`, `ui 131.2 KB`) |
| Packed Skeuomorphic WebP Assets (`24` files, `assets/*.webp`) | **`1,208.1 KB`** (`1.18 MB`) | `3,584.0 KB` (`3.50 MB`) | **`+2,375.9 KB` headroom** PASS (`woodcuts=2 opaquePaper=0`, `clip-geology orange=0%/turq=0%/meanSat=0.165`, `clip-civic meanSat=0.436`) |
| Heritage Font Bundle (`vendor/masthead-font.css` + `OFL.txt`) | **`168.44 KB`** CSS (`7` faces / `4` SIL OFL families) | `<= 200 KB` CSS | **`+31.56 KB` headroom** PASS (`0` raw `vendor/*.woff2`, real `Libre Caslon Text 700`) |
| Independent Visual & UI Skeuomorphism Audit (`OD-W5-01`) | **`9.53 / 10`** (Wave-5 R3) + Wave-6/7/8 polish | `>= 9.50 / 10` | **PASS** (3D navy/gold Night keys, slate-sage landscape, gouache Beats 1–4, `25:1` pencil, satin dark keys) |
| Packed 513-Seed Bank (`src/data/seeds-packed.js`) | **`26.29 KB`** | `<= 27.00 KB` | **`+0.71 KB` headroom** PASS (`513/513` unique solved grids, `minHamming = 30`, `vein/medium` `42/64` non-bridge `M_alpha`, `vein/expert` `0/64` walls & `0` `dist=1`) |
| Binary Audio / `https://` URLs / `fetch()` Calls | **`0 B` / `0` / `0`** | `0` / `0` / `0` | Exact PASS |
| Steady Active Desk `taskMs` (`perf-offline.test.mjs`) | **Desktop `0.14 ms` · `4×`-CPU Mobile `0.13 ms`** | `<= 3.5 ms` D / `<= 6.0 ms` M | `> 25×` PASS (`60.9–61.2 fps`, `0 Hz` idle rAF sleep) |
| `4×`-CPU Smart Hint Latency (`n=20`, Classic+Vein Expert) | **`p50 = 1.3 ms` · `p95 = max = 3.0 ms`** | `<= 8.0 ms` p95 / `<= 16.0 ms` max | PASS (`2.6×` headroom under p95) |
| Canvas Buffers, `ctx.shadowBlur`, Idle rAF & Peak Draws | **`2` buffers · `0` `shadowBlur` · `0 Hz` sleep · `<= 35` draws** | `<= 2` / `0` / `0 Hz` / `<= 45` | Exact PASS (`rAFActive === false` on Cover, Desk, Pause, Solved) |
| GPU / Canvas VRAM Ceilings (`perf-offline.test.mjs`) | **`9.38 MiB`** (`360@3x`) · **`12.29 MiB`** (`414@3x`) · **`15.65 MiB`** (`1440@2.5x`) | `<= 10.5` / `<= 13.5` / `<= 16.5 MiB` | PASS (DPR caps `3.0` mobile / `2.5` desktop enforced) |
| `file://` Offline Parity (`perf-offline.test.mjs`) | **`0` fetch/CORS/taint, `24/24` WebPs, `Grenze Gotisch 700` & `Old Standard TT`** | `1:1` HTTP parity | PASS (Chromium + Firefox + WebKit) |

> **Idle-Machine Timing Notice (`WAVE-STANDARDS.md` §6):** Final release-grade idle-machine timing verdicts run externally via `quiet-pass.sh`, `full-volume.mjs`, and `render-audio.mjs` on an idle workstation prior to WF-6 Round-7 Certification.

---

## 5. 0 B Procedural WebAudio, Full-Volume & 7-WAV Preview Measurements

Per `WAVE-STANDARDS.md` §7, `window.__game.audioRender()` routes every cue, ambience bed, music piece, and simultaneous stress mix through the exact shared post-volume, post-limiter DSP graph (`sfx 0.62 / ui 0.45 / music 0.30 / roomReturn 0.20` + 4-tap sample-rate-agnostic `DelayNode` room glue -> `DynamicsCompressor [-6 dB, 8:1, 3ms/90ms]` -> `preScaleGain(0.25)` -> `4096`-pt `2x` `WaveShaperNode` exact linear `|x| <= 0.70`, asymptotic `C = 0.851 = -1.4 dBFS`, worst 2x Gibbs `<= 0.927 < 0.95`).

### A. Full-Volume Stress Probe (`wf-0/evidence/full-volume.json`, `patched: false`, `errors: []`)

- **Default Levels (`sfx: 0.75, music: 0.40`, `31` cues × `6` repeats + `4` mixes):** Worst peak = **`0.6427`** (`mix:victory_cascade (night_lamp)`; loudest single cue `sfx_foley_reel = 0.4693`, `sfx_stamp_victory = 0.4224`, **`0` clipped samples**).
- **Full Maximum Volume (`sfx: 1.00, music: 1.00`, `31` cues × `6` repeats + `4` mixes):** Worst peak = **`0.7898`** (`mix:victory_cascade (night_lamp)`; margin **`-0.1602`** below `0.95` HSAR clipping gate; loudest single cue `sfx_foley_reel = 0.6257`, `sfx_stamp_victory = 0.5632`, `mix:rapid_notes_music = 0.6169`, **`0` clipped samples**).
- **Live Playthrough Probe (`wf-0/evidence/play-desktop.json` / `play-mobile.json`):** `96` source starts, `0` starts while suspended, live destination peak **`0.21`** desktop / **`0.21`** mobile, **`0` clipped samples** (refreshed on `pipeline/wave-8` prior to WF-6 Round-7 Certification).

### B. Staged Wave-4 Owner-Audition WAV Previews (`_game_pipeline/runs/hsg-sudoku/wf-7/wave-4-suites/W4-B02-probes/audio/`)

| WAV Preview File | Kind | Duration | Peak (Linear / dBFS) | RMS dBFS | Max Silence | Musical Form / Notes |
|---|---|---:|---:|---:|---:|---|
| `music-veranda_day.wav` | Music (Day D Maj) | `64 s` | `0.2101` (`-13.6 dB`) | `-35.7 dB` | `1 s` | `19/19` distinct bars, `25` pitches, `215` notes |
| `music-study_night.wav` | Music (Night G Maj) | `64 s` | `0.2240` (`-13.0 dB`) | `-36.0 dB` | `1 s` | `18/18` distinct bars, `25` pitches, `203` notes |
| `music-crux_focus.wav` | Music (Midgame) | `64 s` | `0.2020` (`-13.9 dB`) | `-35.5 dB` | `0 s` | `20/20` distinct bars, `25` pitches, `231` notes |
| `music-victory_suite.wav` | Music (Post-Solve) | `64 s` | `0.2410` (`-12.4 dB`) | `-36.1 dB` | `1 s` | `18/18` distinct bars, `20` pitches, `202` notes |
| `ambience-veranda_breeze.wav` | Ambience (Day) | `30 s` | `0.0183` (`-34.8 dB`) | `-48.8 dB` | `0 s` | Quiet veranda air bed (`0%` birdsong/water) |
| `ambience-lamp_hum.wav` | Ambience (Night) | `30 s` | `0.0181` (`-34.9 dB`) | `-42.5 dB` | `0 s` | Quiet study lamp air bed (`0%` rumble) |
| `ambience-sfx_foley_reel.wav` | Foley Showcase | `30 s` | `0.4620` (`-6.7 dB`) | `-37.1 dB` | `1 s` | All signature Broadsheet-Desk Foley cues paced at `~1.1 s` |

---

## 6. Complete 95 Closed Doors Audit Table (`closed_doors.json`)

Every single one of the **`95` Closed Doors** (`CD-WF1-01..12` through `CD-WF6-01..35`) is verified honored on `pipeline/wave-8` (`0` active violations; `CD-WF2-01`/`CD-WF3-05`/`CD-WF3-09`/`CD-WF6-09` reflect ratified Owner amendments `OD-W5-01` & `OQ-WF6-R3-01..02`):

| Closed Door | Workflow | Locked Boundary (Short Topic) | Status | Verification Proof |
|---|---|---|---|---|
| `CD-WF1-01` | WF-1 | No punitive 3-strike lockouts, fail timers, XP/coins, or confetti | **PASS** | `state.js`, `broadsheet-canvas.js`, `gameplay.test.mjs` |
| `CD-WF1-02` | WF-1 | No active-board narrative, mid-solve trivia, or Scrapbook mode gating | **PASS** | `broadsheet-ui.js`, `gameplay.test.mjs` (post-solve Scrapbook only) |
| `CD-WF1-03` | WF-1 | No blank-count grading, guessing, bifurcation, or Unique Rectangles | **PASS** | `human-solver.js`, `solver.test.mjs`, `verify-puzzles --m4` |
| `CD-WF1-04` | WF-1 | Fixed 180°-symmetric bridged `M_alpha` + True Vein Necessity only | **PASS** | `houses.js`, `core-houses.test.mjs`, `verify-puzzles` (`257/257`) |
| `CD-WF1-05` | WF-1 | No crossed-cell fault lines, interior corner icons, or Thermal Blocks drift | **PASS** | `broadsheet-canvas.js`, `canvas-radial.test.mjs`, `VISUAL-REPORT.md` |
| `CD-WF1-06` | WF-1 | Non-spoiling Conflict-First, Auto-Check default OFF, distinct ochre Proofread | **PASS** | `state.js`, `config.js`, `save-state.test.mjs`, `gameplay.test.mjs` |
| `CD-WF1-07` | WF-1 | No Dog-Ear manual branching save-scum buttons | **PASS** | `index.html`, `broadsheet-ui.js` (Derived-Mask + Rewind Clean + Undo) |
| `CD-WF1-08` | WF-1 | Non-numeral ghost smudges (`<= 8%/10%`) & no double-rub buffing | **PASS** | `offscreen-cache.js`, `canvas-radial.test.mjs` (`smudgeState: 0\|1`) |
| `CD-WF1-09` | WF-1 | Living *Est. 1924 · Heritage Print Edition*; zero real-newspaper imitation | **PASS** | `check-facts.mjs`, `clippings-facts.test.mjs` (bans Sentinel-Record/New Era) |
| `CD-WF1-10` | WF-1 | Offline 513-seed bank, no Web Workers, no Auto-Complete endgame | **PASS** | `seeds-packed.js`, `transforms.js`, `perf-offline.test.mjs` (`file://`) |
| `CD-WF1-11` | WF-1 | `0 ms` animation lockout, no modal launch walls, disciplined v1 cut-line | **PASS** | `motion-fsm.js`, `fsm-input.test.mjs`, `broadsheet-ui.test.mjs` |
| `CD-WF1-12` | WF-1 | Separated Classic/Vein ledgers, monotonic R10 latches, Clipping dedup | **PASS** | `state.js`, `save.js`, `save-state.test.mjs`, `gameplay.test.mjs` |
| `CD-WF2-01` | WF-2 | No raw P6 text, pure `#000/#FFF`, or foreground-washing Hint dimming | **PASS** | `config.js`, `check-pipeline.mjs` (`544/544` CVD), `ui-motion.test.mjs` |
| `CD-WF2-02` | WF-2 | Matte Mineral-Sage `M_alpha` (`#216343/#7BCE9F`) & 5 orthogonal channels | **PASS** | `config.js`, `check-pipeline.mjs`, `VISUAL-REPORT.md` §3 |
| `CD-WF2-03` | WF-2 | Tick-free chamfered `M_alpha` rims & outward-flush Focus Ring | **PASS** | `broadsheet-canvas.js`, `canvas-radial.test.mjs`, `monochrome-proxy` |
| `CD-WF2-04` | WF-2 | 100% dry-matte paper/ink, slate-sage veranda (`<= 220 KB` WebPs) | **PASS** | `art-pack.mjs`, `art-manifest.test.mjs`, `broadsheet-canvas.js` |
| `CD-WF2-05` | WF-2 | No Pirata One / ALL-CAPS Fraktur; Owner-approved `<= 35 KB` font | **PASS** | `OD-W1-01` (`Grenze Gotisch 700`, `8.45 KB` WOFF2, `glyphs-metrics.test.mjs`) |
| `CD-WF2-06` | WF-2 | 90° flat-lay camera, integer `BoardLayoutMetrics`, flush Voronoi grid | **PASS** | `layout-metrics.js`, `visual-matrix.test.mjs` (`<= 0.5px` sync) |
| `CD-WF2-07` | WF-2 | `5+5` mobile pad + 5-verb Action Bar (w/ Redo) + 2-col Landscape | **PASS** | `broadsheet-ui.js`, `visual-matrix.test.mjs` (22 viewports, `>= 44px`) |
| `CD-WF2-08` | WF-2 | Zero board occlusion, Two-State Mobile Hint Sheet, 100% opaque Pause | **PASS** | `broadsheet-ui.js`, `broadsheet-ui.test.mjs`, `play.test.mjs` |
| `CD-WF2-09` | WF-2 | Two-State Front-Page Fold, Visit-1 Easy start, opt-in `openDirectToDesk` | **PASS** | `broadsheet-ui.js`, `main.js`, `broadsheet-ui.test.mjs` |
| `CD-WF2-10` | WF-2 | Two-Tier open-rule inert metadata vs. 4-sided raised keycaps (`>= 4.5:1`) | **PASS** | `broadsheet.css`, `visual-matrix.test.mjs`, `play.test.mjs` |
| `CD-WF2-11` | WF-2 | Active-header Scrapbook quarantine, deckled silhouettes (no padlocks) | **PASS** | `index.html`, `broadsheet-ui.js`, `gameplay.test.mjs` |
| `CD-WF2-12` | WF-2 | Benign Given taps silent/no-shake; inline confirm on Free overwrite | **PASS** | `motion-fsm.js`, `state.js`, `fsm-input.test.mjs`, `save-state.test.mjs` |
| `CD-WF3-01` | WF-3 | 27 tapered Bezier ribbons (`1`-stroke `'7'`), 18 open-bowl `lod_note`s | **PASS** | `glyph-rigs.js`, `glyphs-metrics.test.mjs`, `monochrome-proxy.test.mjs` |
| `CD-WF3-02` | WF-3 | Outward-flush Focus, `(4,4)` outer miters, fixed `~42°` gliding nib | **PASS** | `broadsheet-canvas.js`, `canvas-radial.test.mjs` |
| `CD-WF3-03` | WF-3 | Hybrid CVD grain (`0.0` `hint_dim`), binary smudge, `0%` Layer-2 fold | **PASS** | `config.js`, `offscreen-cache.js`, `check-pipeline.mjs` |
| `CD-WF3-04` | WF-3 | Global `keyPaperLuma`, sRGB `<feColorMatrix>`, `0 B` Night/mobile veranda | **PASS** | `art-pack.mjs`, `art-loader.js`, `art-manifest.test.mjs`, `art-loader.test.mjs` |
| `CD-WF3-05` | WF-3 | HABS accuracy (flat Medical Arts, gray tufa, no weapons/clutter) | **PASS** | `art-src/PROMPTS.md`, `art-src/sheet.png` (`OD-W3-02`) |
| `CD-WF3-06` | WF-3 | `1 cell = 15–16 mm` scale (`<= 41.6px` passive pencil `>= 1180px`, `0 B` gauge) | **PASS** | `broadsheet.css`, `layout-metrics.js`, `visual-matrix.test.mjs` |
| `CD-WF3-07` | WF-3 | `0 Hz` idle rAF, `2` full-board buffers, `18`-glyph strip, DPR caps | **PASS** | `broadsheet-canvas.js`, `perf-offline.test.mjs` (VRAM & rAF) |
| `CD-WF3-08` | WF-3 | `7:1` Beat woodcut crops, single-mount M-09 DOM, zero-GC pools | **PASS** | `art-loader.js`, `broadsheet-ui.js`, `broadsheet-canvas.js` |
| `CD-WF3-09` | WF-3 | Pure Canvas 2D, verbatim `inline.mjs`, 270-bit 513 seeds, isolated Vein xform | **PASS** | `inline.mjs` (`2d4788cdd4e4`), `seeds-packed.js`, `transforms.js` |
| `CD-WF3-10` | WF-3 | Dynamic font CSS injection, `0` raw `vendor/*.woff2`, `vendor/OFL.txt`, `@inline` | **PASS** | `art-loader.js`, `check-pipeline.mjs`, `pipeline-gates.test.mjs` |
| `CD-WF3-11` | WF-3 | Verbatim harness `window.__game` hooks & `<= 1500 ms` `isIdle()` settle | **PASS** | `main.js`, `perf-offline.test.mjs` |
| `CD-WF3-12` | WF-3 | Dual-provenance facts, `2013` brewery, Decision 52 gating, plain AI credit | **PASS** | `check-facts.mjs`, `clippings-facts.test.mjs`, `art-manifest.test.mjs` |
| `CD-WF4-01` | WF-4 | `2/3`-power-law LUTs, `1`-polygon `ctx.fill('nonzero')`, stateless `evalPose` | **PASS** | `glyph-rigs.js`, `broadsheet-canvas.js`, `glyphs-metrics.test.mjs` |
| `CD-WF4-02` | WF-4 | `0.0px` board shift, `0 ms` nib re-anchor, exact `t = 275 ms` stamp sync | **PASS** | `motion-fsm.js`, `broadsheet-canvas.js`, `canvas-audio.test.mjs` |
| `CD-WF4-03` | WF-4 | Four-Layer FSM, M-08 oldest-active eviction, `> 3`-cell bulk fold, L0 flush | **PASS** | `motion-fsm.js`, `fsm-input.test.mjs` |
| `CD-WF4-04` | WF-4 | Two-thumb pointers, safe double-tap, Hint State-A 1-tap, live RM listener | **PASS** | `motion-fsm.js`, `broadsheet-ui.js`, `fsm-input.test.mjs` |
| `CD-WF4-05` | WF-4 | Planar-friction eraser crumbs ONLY (`<= 18/24`, Night `0.78` alpha) | **PASS** | `broadsheet-canvas.js`, `canvas-radial.test.mjs` |
| `CD-WF4-06` | WF-4 | `1`-draw Zone-D sweeps, `1` composite Vein `Path2D`, 32-pair arcs, RM tint | **PASS** | `broadsheet-canvas.js`, `canvas-radial.test.mjs` |
| `CD-WF4-07` | WF-4 | `0 B` native WebAudio, LUT automation on `ctx.currentTime`, `±0.28` pan | **PASS** | `webaudio-engine.js`, `audio-dsp.test.mjs` |
| `CD-WF4-08` | WF-4 | Sample-rate-agnostic 4-tap `DelayNode`, iOS `'interrupted'`, `suspendEpoch`, probes | **PASS** | `webaudio-engine.js`, `audio-dsp.test.mjs`, `fullvol-settings.mjs` |
| `CD-WF4-09` | WF-4 | Pre-scaled `2x` `WaveShaperNode` (`C = 0.851` per `CD-WF6-09`) `< 0.95` peak | **PASS** | `webaudio-engine.js`, `full-volume.mjs` (`0.7898 < 0.95`, `0` clips) |
| `CD-WF4-10` | WF-4 | Broadsheet Foley motifs, orthogonal R4/R5/R6, neutral Given whisper, RM ADSR | **PASS** | `webaudio-engine.js`, `audio-dsp.test.mjs`, `ambience-sfx_foley_reel.wav` |
| `CD-WF4-11` | WF-4 | Shared polarity key registry (D Maj/G Maj), `<= 4+6` voices, voice collapse | **PASS** | `webaudio-engine.js`, `audio-dsp.test.mjs` |
| `CD-WF4-12` | WF-4 | Zero percussion/water/birdsong, `setTimeout` lookahead (`0` rAF), no Relaxed S3 | **PASS** | `webaudio-engine.js`, `audio-dsp.test.mjs`, `measurements.json` |
| `CD-WF5-01` | WF-5 | 2 flat drawers (Edition + 3-Tab Pressroom), 1-step `drawerAutoPause`, `scene()` | **PASS** | `broadsheet-ui.js`, `main.js`, `perf-offline.test.mjs` |
| `CD-WF5-02` | WF-5 | Zero `alert/confirm/prompt`, custom dry-matte switches & `.pica-slider` | **PASS** | `broadsheet.css`, `ui-motion.test.mjs`, `broadsheet-ui.test.mjs` (`OD-W3-04`) |
| `CD-WF5-03` | WF-5 | Channel-pure UI, clickable `9/9` retired keys, `>= 11px` floor, linear CVD | **PASS** | `broadsheet.css`, `broadsheet-ui.test.mjs`, `check-pipeline.mjs` |
| `CD-WF5-04` | WF-5 | Timer in inert Center Ledger, zero mobile mini-masthead/`143°F` slug, `Notes`/`Check` | **PASS** | `index.html`, `broadsheet-ui.js`, `broadsheet-ui.test.mjs` |
| `CD-WF5-05` | WF-5 | Zero-saccade in-place Digit-Pad states & centered `<= 1080px` broadsheet | **PASS** | `broadsheet.css`, `visual-matrix.test.mjs` |
| `CD-WF5-06` | WF-5 | `142px` Combined Hint State A, live `spareH >= 68px` gate, 2-col Landscape Cover | **PASS** | `layout-metrics.js`, `broadsheet.css`, `visual-matrix.test.mjs` |
| `CD-WF5-07` | WF-5 | `48/44/56px` Post-Solve ribbons, `<= 142px` Keepsake Tray, Cover-only OD1 notice | **PASS** | `broadsheet.css`, `broadsheet-ui.test.mjs`, `visual-matrix.test.mjs` |
| `CD-WF5-08` | WF-5 | `0 ms` atomic `applyTheme()`, GPU-only mograph, `html[data-motion]` | **PASS** | `ui-motion.js`, `broadsheet.css`, `ui-motion.test.mjs` |
| `CD-WF5-09` | WF-5 | Clipped nib bleed, `250 ms` Victory-skip arm guard, paused-WAAPI ceremonies | **PASS** | `broadsheet.css`, `ui-motion.js`, `broadsheet-ui.test.mjs` |
| `CD-WF5-10` | WF-5 | 1-stop roving tabindex, strict `inert` traps, synced M-09 Tab order, `#sr-polite` | **PASS** | `broadsheet-ui.js`, `accessibility.test.mjs` |
| `CD-WF5-11` | WF-5 | Zero-timing Digit-First, `event.code` Shift+1-9, modifier/IME guards, `pinch-zoom` | **PASS** | `broadsheet-ui.js`, `keyboard-a11y.test.mjs`, `accessibility.test.mjs` |
| `CD-WF5-12` | WF-5 | Live dark/light HCM Canvas sync, AAA HC notes, scoped Large Print, `file://` Share | **PASS** | `broadsheet-ui.js`, `accessibility.test.mjs`, `cross-browser.test.mjs` |
| `CD-WF6-01` | WF-6 | Observable-only free Stage 0, immediate Stage-1 Clean-Ink latch, `attemptFlags` | **PASS** | `state.js`, `save-state.test.mjs`, `gameplay.test.mjs` |
| `CD-WF6-02` | WF-6 | Same-day Daily tier overwrite confirm & `hintEliminatedMask[81]` 2–4 proof notes | **PASS** | `state.js`, `human-solver.js`, `save-state.test.mjs`, `solver.test.mjs` |
| `CD-WF6-03` | WF-6 | `R5b` visible-state sensory firewall (`>= 1500 ms` cooldown) & `BOARD_FULL_CONFLICT` | **PASS** | `state.js`, `save-state.test.mjs`, `gameplay.test.mjs` |
| `CD-WF6-04` | WF-6 | Intact `M_alpha` walls, P-F01 outer-right Caret, `#786F5D/#8E8475` HC hairlines | **PASS** | `broadsheet-canvas.js`, `check-pipeline.mjs`, `canvas-radial.test.mjs` |
| `CD-WF6-05` | WF-6 | `#FFFFFF` prompts, `chroma<=36 && Y>=230`, RGB defringe, `opaquePaper=0`, HCM sync | **PASS** | `art-pack.mjs`, `art-manifest.test.mjs`, `check-pipeline.mjs`, `accessibility` |
| `CD-WF6-06` | WF-6 | `48/44/56px` ribbons, `<= 312px` `320×568` header, Cover+Banner & Band-3 clamps | **PASS** | `broadsheet.css`, `broadsheet-ui.test.mjs`, `visual-matrix.test.mjs` |
| `CD-WF6-07` | WF-6 | `S5a/b/c` unmuffled audition, `ambience: ['sfx_foley_reel']`, nominal `audioRender`, 64 s `victory_suite` | **PASS** | `webaudio-engine.js`, `audio-dsp.test.mjs`, `render-audio.mjs` |
| `CD-WF6-08` | WF-6 | `selectionSource`, global double-tap ban, `Arrows+Numpad`/`WASD`, Night `#38312B` RM detent | **PASS** | `motion-fsm.js`, `broadsheet-ui.js`, `fsm-input.test.mjs`, `accessibility` |
| `CD-WF6-09` | WF-6 | Canonical vendor provenance, `C = 0.851` limiter & ratified **`OD-W5-01`** `<= 650/750 KB` / `<= 210 KB gz` | **PASS** *(amended `OD-W5-01`)* | `inline.mjs` (`2d4788cdd4e4`), `check-pipeline.mjs` (`645.66 / 194.59 KB`), `full-volume` (`0.7898`) |
| `CD-WF6-10` | WF-6 | Multi-family `build-font.mjs`, canonical `save:v1` union-merge & `Date.now()` flush, acyclic DAG | **PASS** | `build-font.mjs` (`bundle.json`), `save.js`, `check-pipeline.mjs`, `save-state.test.mjs` |
| `CD-WF6-11` | WF-6 | Slot-3 `#513` Primer (Slot-2 Daily intact), restored Rung-2 pulse, `ONBOARDING_WHISPER` | **PASS** | `state.js`, `broadsheet-ui.js`, `broadsheet-ui.test.mjs`, `gameplay.test.mjs` |
| `CD-WF6-12` | WF-6 | `WF-6 > WF-5 > .. > WF-1` precedence & ratified Owner Decisions | **PASS** | `OWNER-DECISIONS.json` (`OQ-WF1-01..OD-W6-01`), `STANDARDS.md` |
| `CD-WF6-13..18` | WF-6 | Wave-5 Pause/Switch timer clear, dual-clock 0 Hz anim, Stage-2 circled proofs, non-spoiler Stage-1, Easy 34–38 givens, Hard diversity | **PASS** | `state.js`, `motion-fsm.js`, `broadsheet-canvas.js`, `seeds-packed.js`, `test:node` |
| `CD-WF6-19` | WF-6 | Zero unverified UI state aliases (`dailyCompleted`/`moveCount`), zero Relaxed seal suppression, persisted `practiceReplay`/`newlyUnlockedClippingId` | **PASS** | `broadsheet-ui.js`, `save.js`, `state.js`, `wave6-regressions.test.mjs` |
| `CD-WF6-20` | WF-6 | Zero Stage-0B auto-fill injection / Snyder ambush, Pure Newsprint Stage-3 pruning, clear `proofreadErrors` on assist OFF | **PASS** | `human-solver.js`, `state.js`, `solver.test.mjs`, `save-state.test.mjs` |
| `CD-WF6-21` | WF-6 | Zero Stage-1 focus/ARIA answer spoilers (`stage >= 2`), zero compact-mobile Jump-to-Clash keypad lockout | **PASS** | `main.js`, `broadsheet-ui.js`, `motion-fsm.js`, `wave6-regressions.test.mjs` |
| `CD-WF6-22` | WF-6 | Zero art=1 keycap opacity dimming, 9-slice action bezels, `3+2` 200%-zoom reflow, 1:1 outer Cycles props, open-rule `.inert-ledger`, `>= 24px` Grenze Gotisch, zero active-desk `Press Morgue` | **PASS** | `broadsheet.css`, `check-pipeline.mjs`, `accessibility.test.mjs`, `wave6-regressions.test.mjs` |
| `CD-WF6-23` | WF-6 | Live `vi` music variation, Victory TAG, 45 s thinning, all-layer voice steals, pending-resume cue queue, frame-accurate note/eraser/undo/Stage-3 kinematics, modal toast clear | **PASS** | `webaudio-engine.js`, `broadsheet-canvas.js`, `main.js`, `broadsheet-ui.js` |
| `CD-WF6-24` | WF-6 | Reproducible `pack:art` & multi-family `build:fonts`, HABS `clip-geology` hue guardrail, `0 B` mobile Cover prop waste, single hide/blur coordinator, O(1) slider drag | **PASS** | `art-pack.mjs`, `build-font.mjs`, `art-loader.js`, `main.js`, `art-loader.test.mjs` |
| `CD-WF6-25` | WF-6 | Zero opacity container dimming on muted `.pica-slider`, `>= 4.5:1` / `>= 3.0:1` opacity-composited muted slider contrast, `[aria-checked="true"]` standard & forced-colors parity | **PASS** | `broadsheet.css`, `check-pipeline.mjs`, `wave7-regressions.test.mjs` |
| `CD-WF6-26` | WF-6 | `inputNowMs()` FSM clock sync, `syncAutoCheckErrors()` hydration across restore/undo/redo/slot-switch/storage/tab-conflict, nullish `stage ?? 1` + neutral stage-0 handling | **PASS** | `motion-fsm.js`, `state.js`, `main.js`, `broadsheet-ui.js`, `save-state.test.mjs`, `fsm-input.test.mjs` |
| `CD-WF6-27` | WF-6 | Fair unassisted `bestTimesMs` gate, Pure Newsprint `stale_notes` auto-prune seal forfeiture, `restartIssue()` per-attempt counter reset preserving anti-laundering, `confirmAutoCheck` clears `pureNewsprint` | **PASS** | `state.js`, `human-solver.js`, `broadsheet-ui.js`, `save-state.test.mjs`, `wave7-regressions.test.mjs` |
| `CD-WF6-28` | WF-6 | Flat recessed disabled `.keycap-action` (`border-image: none`), satin dark Cycles keys (`coat_rough=0.24`), Midnight Press-Ink Slate Night chrome, Vein-only green badges, rail-docked `mobile_landscape` toast & visible `640×360` Vein count | **PASS** | `broadsheet.css`, `press_hardware.py`, `wave7-regressions.test.mjs`, `broadsheet-ui.test.mjs` |
| `CD-WF6-29` | WF-6 | Tall mobile (`390×740`/`390×844`) 0px scroll / 0.0px shift bottom-anchored controls + compact keepsake, unclipped `320×568` `CLEAN INK`, `<= 38`-char `two_state` whispers, Alpha Primer & novice-step Cover cadence, `two_state`-only `HINT_INSPECT_B` | **PASS** | `broadsheet.css`, `broadsheet-ui.js`, `motion-fsm.js`, `main.js`, `wave7-regressions.test.mjs`, `gameplay.test.mjs` |
| `CD-WF6-30` | WF-6 | Verbatim `shared/tools/inline.mjs` (`2d4788cdd4e4`) with `<= 650 KB` raw `src/` compaction (`0` warnings), `0 B` `mobile_landscape` tabletop & `openDirectToDesk`/Night Cover waste, single decode-before-reveal art ownership, `25:1` Cycles pencil & gouache Beat-1/Beat-3 plates | **PASS** | `art-loader.js`, `main.js`, `art-pack.mjs`, `press_hardware.py`, `check-pipeline.mjs`, `wave7-regressions.test.mjs` |
| `CD-WF6-31` | WF-6 | Zero mobile `.desktop-masthead-band`, real-corridor tall-mobile `#consult-dock` unclipping all 3 Proofread buttons (`360×680..390×844` & `768×541`), `var(--fs)` Large Print scaling, compact inline bold prefix & scroll fade cue | **PASS** | `layout-metrics.js`, `broadsheet.css`, `broadsheet-ui.js`, `check-pipeline.mjs`, `wave8-regressions.test.mjs` |
| `CD-WF6-32` | WF-6 | Proof-scoped Pure Newsprint `detectStaleManualNotes()` & Standard R7 preservation, `collectColor()` `dist >= 2` + BFS chain houses (`vein/expert` & `vein/medium` curated), live expired `currentStreak`, stale `PROOFREAD_ERRORS` dismiss, Pure Newsprint Stage-1 Hint confirm, `!pureNewsprint` sweep gate | **PASS** | `human-solver.js`, `state.js`, `seeds-packed.js`, `solver.test.mjs`, `save-state.test.mjs`, `wave8-regressions.test.mjs` |
| `CD-WF6-33` | WF-6 | Stage-0 Checkerboard house spotlight + zero-overlap `[ ]` + `Focus Stale Cell`, pure Mineral-Sage `M_alpha` rims (zero hardcoded brass) & deepened `(4,4)` corners, Channel-2 `conflictColor` peer pulse, Daylight `#3D4941` landscape surround, 3D navy Night Hint vs. gold Notes, `#C5B99E` recessed disabled keys, `200%` zoom `.kbd-hint` hide, `0.64` Night props, tall Keepsake Gestalt + Beat thumb | **PASS** | `broadsheet-canvas.js`, `broadsheet.css`, `broadsheet-ui.js`, `check-pipeline.mjs`, `wave8-regressions.test.mjs` |
| `CD-WF6-34` | WF-6 | Deduplicated Cover CTAs across all states, Scrapbook scroll-to-reader + `Jump to Edition Ledgers`, Edition-Switcher first-time Vein Rung-4 pulse with clean canvas cancel, modality-safe touch whispers, stationary mouse re-click deselect parity, `applyTheme` barrier ordering + single-driver pull-chain tug, Pressroom tablist Arrow/Home/End roving tabindex | **PASS** | `motion-fsm.js`, `ui-motion.js`, `broadsheet-ui.js`, `main.js`, `wave8-regressions.test.mjs`, `test_numkeys_forensic.mjs` |
| `CD-WF6-35` | WF-6 | Clean-clone `pack:art --from-assets` preserves `hueAudit` on `minMeanSat` plates, balanced-brace CI guardrails + `npm run sim` in GitHub CI, Desk Night-Lamp toggle `0 B` unseen `masthead-engraving-night.webp` + font `<link>` `onerror`, `prevHintActive` 1 Hz audio tick guard, synced release docs | **PASS** | `art-pack.mjs`, `check-pipeline.mjs`, `art-loader.js`, `webaudio-engine.js`, `.github/workflows/test.yml`, `art-manifest.test.mjs`, `pipeline-gates.test.mjs`, `wave8-regressions.test.mjs` |

---

## 7. Automated Test Suite & Cross-Browser Verification Summary

Full inventory, mutation proofs, and Wave 1–8 progression live in [`TEST-CAMPAIGN.md`](TEST-CAMPAIGN.md):

- **Node Unit Suites (`npm.cmd run test:node`):** **`154/154` PASS** across `13` files (`9.7 s`).
- **Build, Fact, Pipeline & M4 CLIs:** `npm.cmd run build` (`645.66 KB` raw / `194.59 KB` gz, `0` warnings, `1,050 ms`), `npm.cmd run pack:art` (`24` assets `1,208.1 KB`, clean-clone `--from-assets` `hueAudit` verified, 2-space `manifest.json`, 24-asset Day/Night `sheet.png`), `npm.cmd run build:fonts` (`7` faces `168.44 KB`), `npm.cmd run facts` (`28/28` `workspace=VERIFIED`, `--release` safely exits `1` on `28/28 ownerReviewed: false`), `npm.cmd run sim` (`513/513`, `minHamming = 30`, curated `vein/medium` & `vein/expert`), and `node tools/verify-puzzles.mjs --m4` (`13` showcases + `500`-day sweep) all **PASS**.
- **Playwright Browser Suites (`npm.cmd test`):** **`68/68` PASS** across `13` files (incl. `tests/wave6-regressions.test.mjs`, `tests/wave7-regressions.test.mjs` & `tests/wave8-regressions.test.mjs`, `EXIT_CODE=0`, `0` failures, `0` console errors, `24/24` WebPs verified under `file://`).
- **Live Number-Key Forensic Stress Suite:** **`16/16` PASS** (`CD-WF6-34` stationary mouse re-click deselect verified, `0` console/page errors).
- **Cross-Browser Portability (`tests/cross-browser.test.mjs`):** Chromium (`desktop`, `mobile`, `file://`) **PASS**; locally installed **Gecko/Firefox 157.0 (`2/2` PASS)**; locally installed **WebKit (`3/3` PASS**, graceful WinCairo no-WebAudio fallback, `0` console errors).

---

## 8. Mandatory 5-Part Pre-Release Human & Owner Sign-Off Packet (`wf-6/CONTRACT.md` §6)

Per `wf-6/CONTRACT.md` §6 and `OWNER-DECISIONS.json`, final pre-publish clearance covers 5 human/Owner checkpoints (**Parts 1, 2, 3d, 4, and 5 queued for final Pre-Publish Sign-Off**):

| Part | Sign-Off Domain | Current Status | Exact Artifacts / Paths & Required Action |
|---:|---|---|---|
| **1** | **Human-Ear & Phone-Speaker Audio Audition (`OD-W2-02`, `OQ-WF4-01`)** | **PENDING HUMAN CHECK** | Audition all `7` stereo 44.1 kHz WAV previews in `_game_pipeline/runs/hsg-sudoku/wf-0/evidence/audio/` plus live `vi`-varied parlor jazz, Victory TAG, and graphite/eraser Foley, and confirm keeping `musicEnabled: false` (`OQ-WF4-01`) or enabling opt-in music default. |
| **2** | **Physical Mobile Touch & Two-Thumb Ergonomics (`OQ-WF1-01`, `W6-P-N01`)** | **PENDING HUMAN CHECK** | Playtest live `index.html` on physical iOS Safari & Android Chrome handsets: confirm `33–43px` Voronoi hit comfort, `12px` glide slop, two-thumb tapping, `320 ms` Digit-First lock, iOS `'interrupted'` audio recovery, and compact `two_state` 1-tap Jump-to-Clash. |
| **3** | **Visual Art, Font Stack & Hardware Polish (`OD-W5-01`, `OQ-WF6-R3-01..02`, `OQ-WF6-R5-01`, `OQ-WF6-R6-01`, Decisions `4/51/136`)** | **WAVE-8 READY FOR FINAL VISUAL SIGN-OFF** | Visually confirm gouache Beat-1 `clip-geology.webp` (HABS drab-gray Display Spring) & Beat-3 `clip-civic.webp` (Whittington Park grandstand), sun-washed slate-sage `veranda-table.webp` & `#3D4941` landscape surround, emerald-lamp `table-walnut-night.webp`, `25:1` Cycles pencil & satin dark keys + 3D navy Night Hint / gold Notes plaques, pure Mineral-Sage `M_alpha` rims, updated 24-asset `art-src/sheet.png`, and 7-face `vendor/masthead-font.css` (`168.44 KB`). |
| **4** | **Screen-Reader, Physical Windows HCM & `200%` Zoom (`W5-S5-01`, `W6-S4-02`)** | **PENDING HUMAN CHECK** | Verify live `index.html` with **NVDA / JAWS** and **VoiceOver**: 1-stop `role="grid"`, Stage-1 zero-spoiler ARIA (`W6-P-N03`), `inert` focus traps, real Windows HCM Dark & Light, and `200%` text scaling (`3+2` mobile action tray). |
| **5** | **Verbatim Historical Facts — Owner Decisions 52 & 64 (`OD-W3-03`)** | **PENDING OWNER SIGN-OFF** *(`ownerReviewed: false` preserved on all `28/28` entries)* | Review all `28` Hot Springs Press Clippings verbatim in **[`docs/PRESS-CLIPPINGS-REVIEW.md`](docs/PRESS-CLIPPINGS-REVIEW.md)**. One-pass Owner sign-off authorizes flipping `ownerReviewed: true` in `src/data/clippings.js`, unlocking `node tools/check-facts.mjs --release` (exit `0`). |

---

## 9. V1 Scope Cut-Line (`R14`) & Re-Audit Handoff

- **Intentional V1 Deferrals (`R14`, `CD-WF1-07`, `CD-WF1-11`):** Dog-Ear branching bookmarks, multi-constellation Vein banks, 30-day archive calendar browser UI, hold-to-magnify mobile loupe, double-rub smudge buffing, and custom gamepad glyph chrome remain intentionally excluded from v1.
- **Cross-Browser Coverage:** Chromium, Gecko/Firefox 157.0 (`2/2`), and WebKit (`3/3`) all executed and passed locally; physical macOS/iOS Safari WebAudio + touch ergonomics remain in the Pre-Publish Human Sign-Off Packet (§8).
- **Next Pipeline Steps:** After `pipeline/wave-8` passes idle-machine evidence refresh and empirical **WF-6 Round-7 Certification**, deliver the Final 5-Part Pre-Publish Sign-Off Packet to the Owner. Keep `repos/hsg-sudoku` strictly local (`main` untouched at `33cdb52`) until explicit Owner publish approval.
