# Central Avenue Sudoku: Open-Source References & Attributions (`SAMPLES.md`)

All game source code, procedural graphics, solver logic, puzzle seeds, and WebAudio synthesis in this repository are original MIT-licensed work written for **Hot Springs Games** (see [`LICENSE`](LICENSE)). No commercial Sudoku apps, real Hot Springs newspapers (*The Sentinel-Record*, *Hot Springs New Era*), trademarks, puzzles, art, or audio are copied or referenced.

## Algorithms & Core Math (Implemented From Scratch)

- **PRNG (`Mulberry32` + `FNV-1a` 32-bit, `src/core/prng.js`)**: Public-domain 32-bit `Mulberry32` PRNG and `FNV-1a` 32-bit string hash implemented from scratch in MIT ES modules for deterministic Daily Editions, symmetry transforms, graphite stroke variant selection, and procedural audio grain buffers (no third-party repo copied).
- **Dancing Links / Algorithm X (`DLX`, `tools/verify-puzzles.mjs`)**: Standard exact-cover backtracking algorithm (Donald E. Knuth, 2000), implemented from scratch in pure Node ES modules for build-time uniqueness (`solutions === 1`) and True Vein Necessity (`classicSolutions >= 2 && veinSolutions === 1`) proofs across all 513 packed seeds and the 500-date M4 Daily sweep.
- **Linear-RGB CVD Simulation (`tools/check-pipeline.mjs`)**: Machado, Oliveira, and Fernandes (2009) severity-1.0 Protanopia, Deuteranopia, and Tritanopia matrices in linearized sRGB verifying all `544` Daylight + Night Lamp token pairs, calibrated High-Contrast hairlines, and Reduced-Motion refusal surfaces.

## Masthead Display Font (SIL OFL 1.1)

- **Grenze Gotisch 700** — Copyright 2020 The Grenze Gotisch Project Authors (Omnibus-Type, SIL Open Font License 1.1; selected and approved by the Owner under Owner Decision 3 / `OQ-WF2-01` / `OD-W1-01`).
  - Subsetted Basic Latin + broadsheet punctuation (`U+0020–007E, U+00B0, U+00B7, U+2013–2014, U+2018–201D`) WOFF2 kept in `art-src/fonts/grenze-gotisch-700-subset.woff2` (`8,648 B` / `8.45 KB <= 35 KB`, SHA-256 `30ae732a5a46`).
  - Compiled by `tools/build-font.mjs --bundle grenze-gotisch` into base64 CSS `vendor/masthead-font.css` (`12,153 B` / `11.87 KB <= 48 KB`, SHA-256 `d067ec684c82`, `0` raw `.woff2` files in `vendor/`) with CLS-matched `CentralPressMastheadFallback` metric overrides (`size-adjust: 81.67%; ascent-override: 134.68%; descent-override: 46.53%`).
  - Full license text retained in [`vendor/OFL.txt`](vendor/OFL.txt) (`4,402 B`, SHA-256 `bca29af2c3c9`) and `art-src/fonts/OFL.txt`.

## Painted Art & Procedural Audio

- **6-Asset HABS Matte WebP Suite (`assets/*.webp`, `155,194 B` / `151.6 KB <= 220 KB`)**: Original woodcut and desk illustrations were created with AI image tools (Google Gemini `image-generator` / `generate_image`) from verbatim HABS-verified prompts recorded in [`art-src/PROMPTS.md`](art-src/PROMPTS.md) (Owner Decisions 4, 51, 136; visually approved in `OD-W3-02`). Packed and Chromium pixel-audited by `shared/test-harness/art-pack.mjs` using global `chroma <= 36 && Y >= 230` `keyPaperLuma` + pre-halving RGB ink defringing (`opaquePaperInteriorPx === 0` across all 5 woodcuts; `0 B` Night Lamp duplicate pack via inline sRGB `<filter id="hsg-night-woodcut">`).
- **In-Game Colophon Credit (Owner Decisions 4, 51, 136 — verified verbatim in `src/index.html`)**:
  > *"Original woodcut and desk illustrations were created with AI image tools."*
- **Procedural Audio (`src/audio/webaudio-engine.js`)**: `0 B` external or bundled audio samples — 100% native WebAudio synthesis (`4`-tap `DelayNode` room glue, `C = 0.851` `2x` WaveShaper limiter, `24` canonical Broadsheet-Desk Foley cues, `4 × 64 s` parlor chamber-jazz tracks, and `3 × 30 s` ambience beds including `sfx_foley_reel`).

## Local History & Geological Sources

- **28 Dual-Provenance Hot Springs Press Clippings (`src/data/clippings.js`, [`docs/PRESS-CLIPPINGS-REVIEW.md`](docs/PRESS-CLIPPINGS-REVIEW.md), [`research/town-content.md`](research/town-content.md))**: Sourced strictly from the Hot Springs Games shared research corpus (`research/*.md`) and audited Trivia Trail fact bank (`repos/hsg-trivia/data/questions.json`, never raw `research/trivia-bank.json`), citing primary National Park Service, USGS Professional Paper 1044-C, HABS AR-28, Encyclopedia of Arkansas, and Arkansas Geological Survey records. Verified `28/28` (`trivia=23`, `research=28`, Superior Bathhouse Brewery `2013` per Decision 64, Beat-4 `#26` setting-only per `OQ-WF3-01`); `ownerReviewed: false` preserved on all 28 entries pending final Owner Decision 52 sign-off (`OD-W3-03`, Ruling 17).

## HSAR Internal Collection Tooling Reused (MIT, same author/collection)

- **`shared/tools/inline.mjs` (`23,992 B`, SHA-256 `2d4788cdd4e4`) & `shared/test-harness/{run,gallery,sheets}.mjs`**: Vendored verbatim from sibling MIT repo `hsg-word-grid` (`CD-WF6-09`, `OD-W3-01`), providing ES-module topological bundling, CSS/JS compaction, module tree-shaking, `@inline` manifest injection, `t.contrastReport`, `t.frameCost`, `t.cpuThrottle`, `--file-url`, and `--browser`.
- **`shared/test-harness/art-pack.mjs`**: Vendored from sibling MIT repo `hsg-solitaire` (`CD-WF6-09`) and extended repo-locally (`W6-S4-02`) with global `keyPaperLuma`, pre-halving RGB ink defringing, dual-pane Daylight/Night Lamp `art-src/sheet.png` rendering, and Chromium `opaquePaperInteriorPx` manifest auditing.
