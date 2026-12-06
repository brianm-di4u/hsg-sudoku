# Central Avenue Sudoku: Open-Source References & Attributions (`SAMPLES.md`)

All game source code, procedural graphics, solver logic, puzzle seeds, and WebAudio synthesis in this repository are original MIT-licensed work written for **Hot Springs Games** (see [`LICENSE`](LICENSE)). No commercial Sudoku apps, real Hot Springs newspapers (*The Sentinel-Record*, *Hot Springs New Era*), trademarks, puzzles, art, or audio are copied or referenced.

## Algorithms & Core Math (Implemented From Scratch)

- **PRNG (`Mulberry32` + `FNV-1a` 32-bit, `src/core/prng.js`)**: Public-domain 32-bit `Mulberry32` PRNG and `FNV-1a` 32-bit string hash implemented from scratch in MIT ES modules for deterministic Daily Editions, symmetry transforms, graphite stroke variant selection, and procedural audio grain buffers (no third-party repo copied).
- **Dancing Links / Algorithm X (`DLX`, `tools/verify-puzzles.mjs`)**: Standard exact-cover backtracking algorithm (Donald E. Knuth, 2000), implemented from scratch in pure Node ES modules for build-time uniqueness (`solutions === 1`) and True Vein Necessity (`classicSolutions >= 2 && veinSolutions === 1`) proofs across all 513 packed seeds and the 500-date M4 Daily sweep.
- **Linear-RGB CVD Simulation (`tools/check-pipeline.mjs`)**: Machado, Oliveira, and Fernandes (2009) severity-1.0 Protanopia, Deuteranopia, and Tritanopia matrices in linearized sRGB verifying all `544` Daylight + Night Lamp token pairs, calibrated High-Contrast hairlines, and Reduced-Motion refusal surfaces.

## Heritage Typography Bundle (SIL OFL 1.1)

- **4 Bundled SIL OFL 1.1 Font Families (`7` Latin-subset WOFF2 faces)** (`vendor/masthead-font.css`, `168.44 KB <= 200 KB`, built deterministically from `art-src/fonts/bundle.json` via `npm run build:fonts`, `0` raw `.woff2` files in `vendor/`, full per-family licenses combined in [`vendor/OFL.txt`](vendor/OFL.txt)):
  - **Grenze Gotisch 700** (The Grenze Gotisch Project Authors / Omnibus-Type; approved under Owner Decision 3 / `OQ-WF2-01` / `OD-W1-01`) — broadsheet blackletter nameplate (`>= 24px` Title-Case only) with CLS-matched `CentralPressMastheadFallback`.
  - **Old Standard TT 700** (Alexey Kryukov, SIL OFL 1.1) — hot-metal serif Givens, stamps, sub-24px slim nameplates, and display headings.
  - **Libre Caslon Text 400 / 400 Italic / 700** (Impallari Type, SIL OFL 1.1, ratified `OQ-WF6-R3-02` Option A) — broadsheet editorial copy, hints, and true-bold Press Clippings headlines (zero faux-bold synthesis).
  - **Josefin Sans 600 / 700** (Santiago Orozco, SIL OFL 1.1) — crisp tabular counters and tactile keycap labels.

## Painted Art, 3D Hardware & Procedural Audio

- **25-Asset Skeuomorphic WebP Suite (`assets/*.webp`, `1,175.5 KB <= 3,584 KB`, `OD-W5-01` + `OQ-WF6-R3-01` + `OQ-WF6-R5-01..R8-01`, reproducible via `npm run pack:art`)**:
  - **12 Painted Plates & Engravings**: Original Bathhouse Row golden-hour daylight cover panorama (`cover-hero.webp`, preserved untouched per `CD-WF6-40`), dedicated twilight veranda cover backdrop (`cover-hero-night.webp`), sun-washed slate-sage veranda planks (`veranda-table.webp`), emerald-lamp oiled walnut study desk (`table-walnut-night.webp`), cotton-rag Day/Night paper tiles, HABS 1924–1930 Day & hot-foil gold-leaf Night masthead engravings (`opaquePaperInteriorPx === 0`, zero 1983 Mountain Tower per `CD-WF3-05`), and 4 full-color 1920s editorial Scrapbook Beat plates (incl. HABS drab-gray Maurice Display Spring `clip-geology.webp`, `orangeSharePct=0%` / `turquoiseSharePct=0%`, `meanSat=0.165`) created with AI image tools from prompts kept in [`art-src/PROMPTS.md`](art-src/PROMPTS.md) (Owner Decisions 4, 51, 136).
  - **13 Procedural 3D Hardware Renders (`art-src/blender/press_hardware.py`)**: Original MIT-licensed Blender 5.2 Cycles procedural models (`typewriter-key-{ivory,ebony,active}`, 9-slice `action-key-{ivory,ebony,gold,navy}`, 9-slice `tray-frame-brass`, `broadsheet-clasp`, `prop-cedar-pencil`, `prop-bevel-eraser`, `prop-brass-loupe`, and `seal-wax-brass`).
- **In-Game Colophon Credit (Owner Decisions 4, 51, 136 — verified verbatim in `src/index.html`)**:
  > *"Original woodcut, gouache, and desk illustrations were created with AI image tools."*
- **Procedural Audio (`src/audio/webaudio-engine.js`)**: `0 B` external or bundled audio samples — 100% native WebAudio synthesis (`4`-tap `DelayNode` room glue, `C = 0.851` `2x` WaveShaper limiter, strictly single-key diatonic D Maj/B Aeolian & G Maj/E Aeolian chamber-jazz harmony, `24` canonical Broadsheet-Desk Foley cues, `4 × 64 s` parlor chamber-jazz tracks, and `3 × 30 s` ambience beds including zero-120Hz `lamp_hum` and `sfx_foley_reel`).

## Local History & Geological Sources

- **28 Dual-Provenance Hot Springs Press Clippings (`src/data/clippings.js`, [`docs/PRESS-CLIPPINGS-REVIEW.md`](docs/PRESS-CLIPPINGS-REVIEW.md), [`research/town-content.md`](research/town-content.md))**: Sourced strictly from the Hot Springs Games shared research corpus (`research/*.md`) and audited Trivia Trail fact bank (`repos/hsg-trivia/data/questions.json`, never raw `research/trivia-bank.json`), citing primary National Park Service, USGS Professional Paper 1044-C, HABS AR-28, Encyclopedia of Arkansas, and Arkansas Geological Survey records. Verified `28/28` (`trivia=23`, `research=28`, Superior Bathhouse Brewery `2013` per Decision 64, Beat-4 `#26` setting-only per `OQ-WF3-01`); `ownerReviewed: false` preserved on all 28 entries pending final Owner Decision 52 sign-off (`OD-W3-03`, Ruling 17).

## HSAR Internal Collection Tooling Reused (MIT, same author/collection)

- **`shared/tools/inline.mjs` (`23,992 B`, SHA-256 `2d4788cdd4e4`) & `shared/test-harness/{run,gallery,sheets}.mjs`**: Vendored verbatim from sibling MIT repo `hsg-word-grid` (`CD-WF6-09`, `OD-W3-01`), providing ES-module topological bundling, CSS/JS compaction, module tree-shaking, `@inline` manifest injection, `t.contrastReport`, `t.frameCost`, `t.cpuThrottle`, `--file-url`, and `--browser`.
- **`shared/test-harness/art-pack.mjs`**: Vendored from sibling MIT repo `hsg-solitaire` (`CD-WF6-09`) and extended repo-locally (`W6-S4-02`, `W6-S4-03`) with global `keyPaperLuma`, pre-halving RGB ink defringing, dual-pane Daylight/Night Lamp `art-src/sheet.png` rendering, Chromium `opaquePaperInteriorPx` woodcut auditing, and Machado 2009 linear-RGB `keycapContrastAudit` across all 7 Cycles keycap WebPs.
