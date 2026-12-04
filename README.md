# Central Avenue Sudoku

An original heritage broadsheet Sudoku puzzle game (*The Central Avenue Press · Est. 1924*) set in Hot Springs, Arkansas. Part of **Hot Springs Games**, an open-source (MIT) collection of self-contained browser games.

- **Pure Classic 9×9** across 4 human-technique difficulty tiers (Easy / Medium / Hard / Expert)
- **Alpha Fault Thermal Vein Variant** (`M_alpha`, fixed 180°-symmetric 10th house with 4 Row/Col bridges)
- **Daily Edition** (deterministic local calendar date `YYYY-MM-DD`, separate Classic & Thermal Vein ledgers)
- **Tactile Broadsheet Craft**: multi-variant `#2` graphite strokes, 3×3 candidate notes, non-numeral eraser ghost smudges, Daylight & Night Lamp palettes, 0 B procedural WebAudio, and 28 sourced Hot Springs Press Clippings

## Develop

```bash
npm run setup     # install Playwright & Chromium in shared/test-harness
npm run build     # build src/ -> index.html + run static pipeline checks
npm run sim       # verify DLX uniqueness, fixed-point human solver & 513-seed pack
npm run facts     # verify 28 dual-provenance Hot Springs Press Clippings
npm run check     # verify byte budgets, acyclic DAG, radial clearances & Machado CVD
npm test          # run Node unit tests, fact/pipeline checks, and Playwright browser suites
```

Edit `src/`, never the generated `index.html`. Rebuild after edits.

## Paths outside this repo

The game, build, and `npm test` run strictly repo-locally with zero external network calls. Optional fact verification reads shared workspace research only when `HSG_WORKSPACE` is explicitly set (or falls back cleanly when absent).

## Credits and licences

- Code: MIT (`LICENSE`).
- Audio: `0 B` binary assets — 100% synthesized in-browser via WebAudio.
- Painted art & masthead font attributions are updated once assets are packed and owner-approved.
