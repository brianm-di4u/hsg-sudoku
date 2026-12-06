# Central Avenue Sudoku

An original heritage broadsheet Sudoku puzzle game (*The Central Avenue Press · Est. 1924 · Heritage Print Edition*) set in Hot Springs, Arkansas. Part of **Hot Springs Games**, an open-source (MIT) collection of self-contained browser games set in the town.

The game ships as a single self-contained `index.html` (`645.66 KB` raw `<= 650 KB` soft target / `194.59 KB` level-9 gzip, `0` pipeline warnings, zero external network calls, `24/24` WebP `file://` parity), `24` museum-grade skeuomorphic WebP illustrations & Blender 5.2 Cycles 3D hardware renders in `assets/` (`1,208.1 KB` total `<= 3,584 KB`, `opaquePaperInteriorPx === 0` across transparent engravings, all 4 Scrapbook Beats in companion 1920s gouache incl. HABS drab-gray `clip-geology.webp` & Whittington Park `clip-civic.webp`, `25:1` cedar pencil & satin-matte dark keys), and one offline SIL OFL 1.1 heritage typography stylesheet in `vendor/masthead-font.css` (`168.44 KB <= 200 KB`, `7` Latin-subset faces across `4` families: `Grenze Gotisch 700`, `Old Standard TT 700`, `Libre Caslon Text 400/400i/700`, and `Josefin Sans 600/700`; combined licenses in `vendor/OFL.txt`). Audio is `0 B` binary assets — 100% synthesized in-browser via WebAudio (`C = 0.851` limiter, `24` canonical Broadsheet-Desk Foley cues split into `ui` vs. `protected` lanes, `4 × 64 s` live-varied parlor chamber-jazz tracks, and `3 × 30 s` ambience beds).

- **Pure Classic 9×9** across 4 human-technique difficulty tiers (*Morning* Easy / *Midday* Medium / *Evening* Hard / *Sunday Extra* Expert) — every puzzle DLX-proven unique and 100% solvable by pure forward human logic (zero guessing, zero Unique Rectangles).
- **Alpha Fault Thermal Vein Variant (`M_alpha`)**: Fixed 180°-symmetric 10th logical house (`[(1,1),(1,5),(2,7),(5,2),(4,4),(3,6),(6,1),(7,3),(7,7)]`) with 1 cell per 3×3 box, 4 symmetric Row/Column bridges (`r1, r7, c1, c7`), 32 new non-collinear peer edges, and build-time True Vein Necessity (`classicSolutions >= 2 && veinSolutions === 1`), plus curated Slot-3 Intro Primer `#513` (*Alpha Fault Primer*).
- **Daily Edition & 3 Protected Checkpoint Slots**: Deterministic local-date (`YYYY-MM-DD`) non-repeating 64-day permutation cycles per `(mode, tier)`, Featured Mon–Sun headline (`Mon Easy`, `Tue–Wed Med`, `Thu–Sat Hard`, `Sun Expert`) with inclusive 4-tier daily access, strictly separated Classic vs. Thermal Vein ledgers/streaks, DST-safe UTC day diffs, cross-midnight `dateKey` binding, and 1-tap inline overwrite confirmation.
- **Tactile Broadsheet Craft & Accessibility**: Render-on-Demand 2-buffer Canvas (`0 Hz` idle rAF sleep, `0` `ctx.shadowBlur`), 27-variant tapered `#2` graphite strokes (`0 ms` lockout), 18 open-bowl `3×3` micro-note skeletons, non-destructive Derived-Mask peer notes, binary non-numeral eraser ghost smudges, Daylight (`P6 linen-postcard`) & Night Lamp dual polarities (`544/544` linear-RGB Machado 2009 CVD `>= 4.525:1` / `>= 4.565:1`), `4`-stage Note-Aware Smart Hints with `hintEliminatedMask[81]`, Editorial Proofread separated from non-spoiling Conflict-First, Pure Newsprint & Relaxed (untimed) modes, 1-stop WAI-ARIA roving grid (`<= 0.5px` Voronoi sync), complete Standard / Arrows+Numpad / WASD presets, `forced-colors: active` Canvas+DOM woodcut polarity sync, `28` dual-provenance Hot Springs Press Clippings (`4 Beats × 7`, post-solve Scrapbook only), and spoiler-free `3×3` Unicode Press Proof Share Cards.

All games in the collection are original designs. Real places appear as setting and history only; no real newspapers (*The Sentinel-Record*, *Hot Springs New Era*), commercial Sudoku apps, or logos are referenced or imitated, and nothing implies endorsement.

## Play

Open `index.html` directly in a browser (`file://`), or serve the folder (`python -m http.server 8765`) and open `http://127.0.0.1:8765/`.

- Add `?art=0` to run with `< 2 KB` inline SVG masthead fallback and `0` WebP requests.
- Audio unlocks automatically on the first pointer or keyboard gesture. Per ratified `OQ-WF4-01`, tactile Broadsheet-Desk SFX default ON (`0.75`) and procedural Veranda Chamber-Jazz music defaults OFF (opt-in at `0.40` from the 0-scroll Pause or Pressroom Quick Strip with unmuffled live auditioning).

## Develop

```bash
npm run setup     # install Playwright & Chromium in shared/test-harness
npm run build     # build src/ -> index.html (verbatim shared/tools/inline.mjs) + run static pipeline gate
npm run pack:art  # pack/audit WebP assets -> assets/manifest.json & gitignored art-src/sheet.png
npm run build:fonts # rebuild 7-face multi-family vendor/masthead-font.css + vendor/OFL.txt from art-src/fonts/bundle.json
npm run sim       # verify 513 packed seeds (DLX uniqueness, True Vein Necessity, 36-technique Solver-Hint parity)
node tools/verify-puzzles.mjs --m4  # M4-TOOLBOX-SWEET-SPOT (13 showcase puzzles + 500-date Daily sweep)
npm run facts     # verify 28 dual-provenance Hot Springs Press Clippings (--release requires ownerReviewed: true)
npm run check     # pure-Node DAG, byte budgets, manifest/opaquePaper=0/hueAudit, 544-pair Machado CVD & 33-62px radial math
npm run test:node # 154 Node unit tests across 13 tests-node/*.test.mjs suites
npm test          # pretest (154 Node + facts + check) + 68 Playwright runs across 13 suites (Chromium + Firefox + WebKit)
```

Edit `src/`, never the generated `index.html`. Rebuild after every `src/` edit so `index.html` stays byte-synced.

**Measured Wave 8 baseline (`pipeline/wave-8`, `OD-W5-01` + `OQ-WF6-R3-01..02` + `OQ-WF6-R5-01` + `OQ-WF6-R6-01`):** `154/154` Node (`13` files) + `68/68` Playwright (`13` files incl. `tests/wave7-regressions.test.mjs` & `tests/wave8-regressions.test.mjs` across **Chromium + Gecko/Firefox 157.0 (`2/2`) + WebKit (`3/3`)**, `0` console errors, `0` external requests, `24/24` WebPs under `file://`) + `16/16` live Chromium number-key forensic checks (`CD-WF6-34` stationary mouse re-click deselect verified), `index.html` `645.66 KB` raw / `194.59 KB` gzip (`<= 650 KB` soft & `<= 210 KB` gzip `OD-W5-01`, `0` warnings, `allSrcWired: true`, `exact-inline`, verbatim `inline.mjs`), `24` skeuomorphic WebPs `1,208.1 KB` (`<= 3,584 KB`, `woodcuts=2 opaquePaperInteriorPx=0`, clean-clone `--from-assets` `hueAudit` preserved, `clip-geology orange=0%/turq=0%/meanSat=0.165`, `clip-civic meanSat=0.436`), `vendor/masthead-font.css` `168.44 KB` (`<= 200 KB`, `7` faces across `4` SIL OFL families, `0` raw `vendor/*.woff2`), `src/data/seeds-packed.js` `26.29 KB` (`513/513` unique solved grids, `minHamming = 30`, `vein/medium` `42/64` non-bridge `M_alpha` givens, `vein/expert` `0/64` front-loaded walls & `0` `dist=1` Simple Coloring, `0/155` false Vein Turbot bridges, max Stage-2 prose `151 <= 155`), `M4 --m4` `13` showcase puzzles + `500`-date Daily sweep (`4,000` resolved editions, `0` repeats across `3,496` 64-day windows, `1,000/1,000` boards verified), `4×`-CPU Smart Hint `p95 = max = 3.0 ms` (`<= 8.0 / 16.0 ms`), steady `taskMs` `0.14 ms` desktop / `0.13 ms` `4×`-CPU mobile (`0 Hz` idle rAF sleep, `2` full-board buffers, `0` `shadowBlur`), VRAM `9.38 / 12.29 / 15.65 MiB` (`<= 10.5 / 13.5 / 16.5 MiB`), full-volume `1.00/1.00` audio peak `0.7898 < 0.95` (`0` clipped samples), and `7/7` stereo WAV previews staged for human-ear audition.

Design & verification docs: [`PRD.md`](PRD.md), [`MECHANICS.md`](MECHANICS.md), [`DEV-PLAN.md`](DEV-PLAN.md), [`SAMPLES.md`](SAMPLES.md), [`VISUAL-PLAN.md`](VISUAL-PLAN.md), [`VISUAL-REPORT.md`](VISUAL-REPORT.md), [`TEST-CAMPAIGN.md`](TEST-CAMPAIGN.md), [`REPORT.md`](REPORT.md), [`art-src/PROMPTS.md`](art-src/PROMPTS.md), [`docs/PRESS-CLIPPINGS-REVIEW.md`](docs/PRESS-CLIPPINGS-REVIEW.md), and [`research/town-content.md`](research/town-content.md).

## Paths outside this repo

The game, `npm run build`, and `npm test` run strictly repo-locally with zero external network calls. Optional cross-workspace fact auditing in `tools/check-facts.mjs` checks sibling Hot Springs research automatically when present in a parent/grandparent workspace layout (including `.worktrees/`), or via explicit `HSG_WORKSPACE="C:\HSAR Games"`, and falls back cleanly with a skip notice when standalone (`HSG_WORKSPACE=none` disables auto-discovery):

- `tools/check-facts.mjs`: cross-checks all `28` Press Clippings against `$HSG_WORKSPACE/research/*.md` and `$HSG_WORKSPACE/repos/hsg-trivia/data/questions.json` (never raw `research/trivia-bank.json`).

## Credits and licences

- **Code:** MIT (see [`LICENSE`](LICENSE)).
- **Heritage Typography:** *Grenze Gotisch 700*, *Old Standard TT*, *Libre Caslon Text*, and *Josefin Sans* (all SIL Open Font License 1.1; base64-bundled offline in `vendor/masthead-font.css`, full licenses in [`vendor/OFL.txt`](vendor/OFL.txt)).
- **Painted Art & 3D Hardware:** Original woodcut and desk illustrations were created with AI image tools from prompts kept in [`art-src/PROMPTS.md`](art-src/PROMPTS.md) (Owner Decisions 4, 51, 136); 3D typewriter keys, walnut-brass tray, clasp, desk props, and wax seal are MIT-licensed procedural Blender 5.2 Cycles models (`art-src/blender/press_hardware.py`).
- **Audio:** `0 B` binary assets — 100% synthesized in-browser via WebAudio (`src/audio/webaudio-engine.js`).
- **Local History Facts:** `28` dual-provenance Hot Springs Press Clippings in `src/data/clippings.js` and [`docs/PRESS-CLIPPINGS-REVIEW.md`](docs/PRESS-CLIPPINGS-REVIEW.md) (`ownerReviewed: false` pending final Owner Decision 52 pre-publish sign-off per `OD-W3-03` / Ruling 17).
