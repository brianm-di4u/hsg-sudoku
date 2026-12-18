# Central Avenue Sudoku

An original heritage broadsheet Sudoku puzzle game (*The Central Avenue Press · Est. 1924 · Heritage Print Edition*) set in Hot Springs, Arkansas. Part of **Hot Springs Games**, an open-source (MIT) collection of self-contained browser games set in the town.

The game ships as a single self-contained `index.html` (`676.69 KB` raw, `692,934 B`, soft-target warning `> 650 KB` / `<= 750 KB` hard; `209.60 KB` level-9 gzip, `214,631 B`, `409 B` spare below `210.00 KB` / `215,040 B` hard; `0` raw CSS Nesting rules + paired `-webkit-mask-image`, zero external network calls, `25/25` WebP `file://` parity), `25` museum-grade skeuomorphic WebP illustrations & Blender 5.2 Cycles 3D hardware renders in `assets/` (`1,175.5 KB` total `<= 3,584 KB`, `opaquePaperInteriorPx === 0` across HABS 1924–1930 Day & gold-leaf Night masthead engravings, `7/7` Cycles keycaps `p5 >= 5.03:1` Machado 2009 CVD incl. satin glare-free dark keys, dedicated twilight `cover-hero-night.webp` alongside untouched daylight `cover-hero.webp`, all 4 Scrapbook Beats in companion 1920s gouache incl. HABS drab-gray `clip-geology.webp` & Whittington Park `clip-civic.webp`, & `25:1` cedar pencil), and one offline SIL OFL 1.1 heritage typography stylesheet in `vendor/masthead-font.css` (`168.44 KB <= 200 KB`, `7` Latin-subset faces across `4` families: `Grenze Gotisch 700`, `Old Standard TT 700`, `Libre Caslon Text 400/400i/700`, and `Josefin Sans 600/700`; combined licenses in `vendor/OFL.txt`). Audio is `0 B` binary assets — 100% synthesized in-browser via WebAudio (`C = 0.851` limiter, single-key diatonic D Maj/B Aeolian & G Maj/E Aeolian chamber-jazz harmony, `24` canonical Broadsheet-Desk Foley cues split into `ui` vs. `protected` lanes, `4 × 64 s` live-varied parlor chamber-jazz tracks, and `3 × 30 s` ambience beds including zero-120Hz `lamp_hum`).

- **Pure Classic 9×9** across 4 human-technique difficulty tiers (*Morning* Easy / *Midday* Medium / *Evening* Hard / *Sunday Extra* Expert) — every puzzle DLX-proven unique and 100% solvable by pure forward human logic (zero guessing, zero Unique Rectangles).
- **Alpha Fault Thermal Vein Variant (`M_alpha`)**: Fixed 180°-symmetric 10th logical house (`[(1,1),(1,5),(2,7),(5,2),(4,4),(3,6),(6,1),(7,3),(7,7)]`) with 1 cell per 3×3 box, 4 symmetric Row/Column bridges (`r1, r7, c1, c7`), 32 new non-collinear peer edges, and build-time True Vein Necessity (`classicSolutions >= 2 && veinSolutions === 1`), plus curated Slot-3 Intro Primer `#513` (*Alpha Fault Primer*).
- **Daily Edition & 3 Protected Checkpoint Slots**: Deterministic local-date (`YYYY-MM-DD`) non-repeating 64-day permutation cycles per `(mode, tier)`, Featured Mon–Sun headline (`Mon Easy`, `Tue–Wed Med`, `Thu–Sat Hard`, `Sun Expert`) with inclusive 4-tier daily access, strictly separated Classic vs. Thermal Vein ledgers/streaks, DST-safe UTC day diffs, cross-midnight `dateKey` binding, and 1-tap inline overwrite confirmation.
- **Tactile Broadsheet Craft & Accessibility**: Render-on-Demand 2-buffer Canvas (`0 Hz` idle rAF sleep, `0` `ctx.shadowBlur`), 27-variant tapered `#2` graphite strokes (`0 ms` lockout), 18 open-bowl `3×3` micro-note skeletons, non-destructive Derived-Mask peer notes, binary non-numeral eraser ghost smudges, Daylight (`P6 linen-postcard`) & Night Lamp dual polarities (`544/544` linear-RGB Machado 2009 CVD `>= 4.525:1` / `>= 4.556:1`), `4`-stage Note-Aware Smart Hints with `hintEliminatedMask[81]`, Stage-1 geometric house perimeters & Stage-2 focus feedback, Editorial Proofread separated from non-spoiling Conflict-First, Pure Newsprint & Relaxed (untimed) modes, 1-stop WAI-ARIA roving grid (`<= 0.5px` Voronoi sync), complete Standard / Arrows+Numpad / WASD presets with dynamic keycap badges, cross-polarity Light & Dark `forced-colors: active` Canvas+DOM polarity sync, `28` dual-provenance Hot Springs Press Clippings (`4 Beats × 7`, post-solve Scrapbook only), and spoiler-free `3×3` Unicode Press Proof Share Cards.

All games in the collection are original designs. Real places appear as setting and history only; no real newspapers (*The Sentinel-Record*, *Hot Springs New Era*), commercial Sudoku apps, or logos are referenced or imitated, and nothing implies endorsement.

## Play

Open `index.html` directly in a browser (`file://`), or serve the folder (`python -m http.server 8765`) and open `http://127.0.0.1:8765/`.

- Add `?art=0` to run with `< 2 KB` inline SVG masthead fallback and `0` WebP requests.
- Audio unlocks automatically on the first pointer or keyboard gesture. Per ratified `OQ-WF4-01`, tactile Broadsheet-Desk SFX default ON (`0.75`) and procedural Veranda Chamber-Jazz music defaults OFF (opt-in at `0.40` from the 0-scroll Pause or Pressroom Quick Strip with unmuffled live auditioning).

## Develop

```bash
npm run setup     # install Playwright & Chromium + Firefox + WebKit in shared/test-harness
npm run build     # build src/ -> index.html (verbatim shared/tools/inline.mjs) + run static pipeline gate
npm run pack:art  # pack/audit WebP assets -> assets/manifest.json & gitignored art-src/sheet.png
npm run build:fonts # rebuild 7-face multi-family vendor/masthead-font.css + vendor/OFL.txt from art-src/fonts/bundle.json
npm run sim       # verify 513 packed seeds (DLX uniqueness, True Vein Necessity, 36 implemented / 33 bank-exercised Solver-Hint parity)
node tools/verify-puzzles.mjs --m4  # M4-TOOLBOX-SWEET-SPOT (13 showcase puzzles + 500-date Daily sweep)
npm run facts     # verify 28 dual-provenance Hot Springs Press Clippings (--release requires ownerReviewed: true)
npm run check     # pure-Node DAG, byte budgets, flat CSS/mask-image, manifest/opaquePaper=0/hueAudit/keycapContrastAudit, font parity, 544-pair Machado CVD & 33-62px radial math
npm run test:node # 404 Node unit tests across 34 tests-node/*.test.mjs suites
npm test          # pretest (404 Node + facts + check) + 513 Playwright Chromium runs across 101 suites (incl. --slow)
```

Edit `src/`, never the generated `index.html`. Rebuild after every `src/` edit so `index.html` stays byte-synced.

**Measured Wave 7 (`pipeline/dec12-wave-7`, Round 4 WF-6 refinement):** `404/404` Node (`34` files, `18.59 s`) + `513/513` Playwright Chromium runs (`101` files incl. `--slow` and `tests/wave6..11-regressions.test.mjs`), `npm run sim` **`2.27 s`** (`513/513` unique solved grids: `256` classic + `257` vein, `26.29 KB <= 27 KB`, `minHamming=30`, `33` bank-exercised techniques + `3` R3(c) synthetic Vein subset fixtures, Alpha Fault Primer `#513` Move-0 `(4,4)` Hint), `npm run check` **`244.4 ms`** (`< 750 ms` SLA), `index.html` **`676.69 KB` raw (`692,934 B`, `WARN > 650 KB` soft target, `<= 750 KB` hard) / `209.60 KB` gzip9 (`214,631 B`, `409 B` spare below `210.00 KB` / `215,040 B` hard `OD-W5-01`)**, `0` raw CSS Nesting rules + paired `-webkit-mask-image`, verbatim `shared/tools/inline.mjs`, `25` WebPs **`1,175.5 KB`** (`<= 3,584 KB`, `woodcuts=2 opaquePaper=0`, `keycaps=7 p5>=5.03:1` Machado 2009 CVD), `cvd=544/544` (`Day>=4.525:1 Night>=4.556:1`), `vendor/masthead-font.css` `168.44 KB` (`<= 200 KB`, `7` faces across `4` SIL OFL families), full-volume `1.00/1.00` audio peak **`0.7956 < 0.95`** (`mix:victory_cascade (night_lamp)`, `src/audio/webaudio-engine.js` unchanged from Wave 6; `0` clipped samples, `7/7` stereo WAV previews pending human-ear audition). Cold-process `tools/measure-press.mjs --paired` `notes` A/B attribution (D3D11, DPR 3, 8 cases) confirmed all `reused` contexts hold `59.9–60.0 fps / 16.7–16.8 ms` (`corr missed=0`, `idleBad=0`), while disabling `settledCtx` `willReadFrequently: true`, disabling Chromium `prime()`, and reduced-motion rAF coalescing each regressed or failed to beat baseline (`fresh` stalls remain Chromium/D3D11 cold pipeline init, worst on Night Lamp), so baseline render/audio code was kept untouched. Open human-only gates remain `ownerReviewed: false` on `28/28` clippings (`docs/PRESS-CLIPPINGS-REVIEW.md`, Decision 52), physical Android/iOS checks, human-ear 7-WAV audition, and live screen-reader pass.

Design & verification docs: [`PRD.md`](PRD.md), [`MECHANICS.md`](MECHANICS.md), [`DEV-PLAN.md`](DEV-PLAN.md), [`SAMPLES.md`](SAMPLES.md), [`VISUAL-PLAN.md`](VISUAL-PLAN.md), [`VISUAL-REPORT.md`](VISUAL-REPORT.md), [`TEST-CAMPAIGN.md`](TEST-CAMPAIGN.md), [`REPORT.md`](REPORT.md), [`art-src/PROMPTS.md`](art-src/PROMPTS.md), [`docs/PRESS-CLIPPINGS-REVIEW.md`](docs/PRESS-CLIPPINGS-REVIEW.md), and [`research/town-content.md`](research/town-content.md).

## Paths outside this repo

The game, `npm run build`, and `npm test` run strictly repo-locally with zero external network calls. Optional cross-workspace fact auditing in `tools/check-facts.mjs` checks sibling Hot Springs research automatically when present in a parent/grandparent workspace layout (including `.worktrees/`), or via explicit `HSG_WORKSPACE="C:\HSAR Games"`, and falls back cleanly with a skip notice when standalone (`HSG_WORKSPACE=none` disables auto-discovery):

- `tools/check-facts.mjs`: cross-checks all `28` Press Clippings against `$HSG_WORKSPACE/research/*.md` and `$HSG_WORKSPACE/repos/hsg-trivia/data/questions.json` (never raw `research/trivia-bank.json`).

## Credits and licences

- **Code:** MIT (see [`LICENSE`](LICENSE)).
- **Heritage Typography:** *Grenze Gotisch 700*, *Old Standard TT*, *Libre Caslon Text*, and *Josefin Sans* (all SIL Open Font License 1.1; base64-bundled offline in `vendor/masthead-font.css`, full licenses in [`vendor/OFL.txt`](vendor/OFL.txt)).
- **Painted Art & 3D Hardware:** Original woodcut, gouache, and desk illustrations were created with AI image tools from prompts kept in [`art-src/PROMPTS.md`](art-src/PROMPTS.md) (Owner Decisions 4, 51, 136); 3D typewriter keys, walnut-brass tray, clasp, desk props, and wax seal are MIT-licensed procedural Blender 5.2 Cycles models (`art-src/blender/press_hardware.py`).
- **Audio:** `0 B` binary assets — 100% synthesized in-browser via WebAudio (`src/audio/webaudio-engine.js`).
- **Local History Facts:** `28` dual-provenance Hot Springs Press Clippings in `src/data/clippings.js` and [`docs/PRESS-CLIPPINGS-REVIEW.md`](docs/PRESS-CLIPPINGS-REVIEW.md) (`ownerReviewed: false` pending final Owner Decision 52 pre-publish sign-off per `OD-W3-03` / Ruling 17).
