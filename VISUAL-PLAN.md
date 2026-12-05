# Central Avenue Sudoku: Visual & Art Direction Plan

Distilled from locked `WF-2`, `WF-3`, `WF-5`, and `WF-6` (§3, `CD-WF2-01..12`, `CD-WF3-01..12`, `CD-WF6-04..06`) contracts and ratified Owner Decisions `OD-W1-01`, `OD-W1-02`, and `OD-W3-02`:

## 1. Visual Identity & 19-Sibling Firewall

- **Living Heritage Frame**: *The Central Avenue Press · Est. 1924 · Heritage Print Edition* — 100% dry-matte aged rag newsprint, upright hot-metal serif lead type, tapered `#2` graphite hand strokes, non-numeral rubber-eraser abrasions, and dry lithographic survey ink under a strict **90° top-down orthographic flat-lay** camera (`CD-WF2-06`).
- **Sibling Separation (`CD-WF1-05`, `CD-WF2-04`)**:
  - Distinct from *Thermal Blocks* (`hsg-block-puzzle`): bans glazed cyan pool tiles, water droplets, and heat gauges; expresses the Alpha Fault Thermal Vein (`M_alpha`) in dry matte **Mineral-Sage** (`#216343` Day / `#7BCE9F` Night) cartographic survey rims.
  - Distinct from *Bathhouse Letters* (`hsg-word-tiles`) and *Quartz Scramble* (`hsg-word-grid`): Daylight desktop veranda surround (`>= 768px` only) uses muted painted Hot Springs porch **slate-sage** (`#3D4941–#474B44`), never dark walnut, marble, or weathered cedar; Night Lamp uses a `0 B` procedural `2×2` Bayer-dithered espresso-umber blotter (`#241E18 -> #14110E`).
- **Interactive-vs-Inert Grammar (`CD-WF2-10`)**: Inert printed metadata (masthead, `Est. 1924`, dateline, `143°F · 47 Vents` ear, `Solved/81` ledger, ambient desktop ghost columns) uses flat open top/bottom rules ONLY (`pointer-events: none`); interactive controls use 4-sided raised `2px`-cut paper-card keycaps (`1.5px` border, `~315°` dry-matte contact shadow, `>= 44×44px` hit targets).

## 2. Dual-Polarity Palette, 5 Orthogonal Channels & Zero Color-Only Cues

- **Daylight (`P6 linen-postcard`)**: Broadsheet `#F3E9D2`, active cell `#FBF6EA`, `M_alpha` wash `#EBF3E9`, hot-metal Givens `#1E1A17`, `#2` graphite `#2B3F66`, `3×3` notes `#4A5675`, background-only Smart Hint suppression `#EAE0CA` (`hintDimGrainAlphaDay: 0.0`), calibrated High-Contrast hairline `#786F5D`.
- **Night Lamp**: Broadsheet `#1C1815`, active cell `#231F1B`, `M_alpha` wash `#1E2A23`, Press-Ivory Givens `#F3E9D2`, Silver-Graphite `#C0D2EC`, `3×3` notes `#A9B5C4`, Smart Hint suppression `#191613`, calibrated High-Contrast hairline `#8E8475`, upgraded Reduced-Motion Given refusal `#38312B` + `180 ms` `1.5px` neutral horizontal press-lock base bar (`CD-WF6-08`).
- **5 Hue- and Shape-Orthogonal Channels** (zero pure `#000000`/`#FFFFFF`, all `544/544` linear-RGB Machado 2009 CVD pairs `>= 4.50:1`):
  1. **Focus Ring**: Cerulean `#1B5E9E` / `#6EB8F7` — outward-flush solid `90°` square painted above box dividers + inner paper halo.
  2. **Conflict-First (`R5`) & Victory Stamp**: Brick Crimson `#A82614` / `#FA8E78` — hand-drawn curved `0.39*c` grease-pencil oval + top-center `'//'` notch (+ `350 ms` bowed dashed arc across 32 non-collinear `M_alpha` pairs); canted `-7°` `'EXTRA! SOLVED'` rubber press stamp on victory.
  3. **Editorial Proofread (`R6`)**: Burnt Ochre `#854B00` / `#EEB342` — razor-straight `45°` top-right outer-edge `'^'` caret + double hatch (never red, never curved).
  4. **Alpha Fault Thermal Vein (`M_alpha`)**: Dry matte Mineral-Sage `#216343` / `#7BCE9F` — intact tick-free chamfered-octagon double-hairline rim (`m_out = 1.75px` compact / `2.0px` standard) + `(4,4)` outer corner-pocket miters.
  5. **Smart Technique Hint (`R9`)**: Editorial Plum `#5E347A` / `#D3A6F4` — Vein-aware outer left/right `[ ]` brackets + dotted proof candidate halos.

## 3. Procedural 9×9 Actors, Quarantined 6-WebP Art & Display Typography

- **100% Procedural 9×9 Board (`CD-WF2-04`, `CD-WF3-01`)**: Strict Render-on-Demand 2-buffer Canvas (`boardCanvas` + dirty-rect `settledBoardCache`), `0 Hz` idle rAF sleep, `0` `ctx.shadowBlur`, `27`-variant tapered single-polygon `#2` graphite ribbons (`1`-stroke crossbar-free `'7'`, `2`-stroke `'4'`/`'5'`), `18` open-bowl `lod_note` micro-glyphs, `3×64×64` binary single-pass non-numeral ghost smudge atlas (`smudgeState: 0 | 1`), and `1` atomic fixed-grip `~42°` gliding pencil nib (with Col-8/Row-0 edge tuck when `availBleedPx < 16px`).
- **6 Quarantined HABS Matte WebPs (`<= 220 KB` total, `CD-WF6-05`)**:
  - `assets/masthead-engraving.webp` (`960×180`, `<= 45 KB`): pilot anchor — 1924–1930 Central Ave skyline (Arlington twin towers, Hale low porch bell gable, Fordyce twin hipped pavilions, Quapaw chevron dome, flat-crowned stepped Art Deco Medical Arts slab, 5-globe street lamps; zero spire, zero 1983 tower).
  - `assets/veranda-table.webp` (`1024×640`, `<= 75 KB`): muted slate-sage painted porch planks (`Daylight desktop >= 768px` ONLY; `0 B` on mobile & Night Lamp).
  - `assets/clip-{geology,landmarks,civic,legends}.webp` (`480×270`, `<= 25 KB` each): lazy Scrapbook Beat woodcuts recombined `7:1` across 28 clippings via distinct focal crops, alternating floats, 3 mirrored scissor-cut deckles, and `±1.2°` cant.
  - All 5 woodcuts extracted with upgraded global `chroma <= 36 && Y >= 230` `keyPaperLuma` + pre-halving RGB ink defringing (`opaquePaperInteriorPx === 0`), inverted for Night Lamp & dark `forced-colors: active` via `0 B` inline sRGB `<filter id="hsg-night-woodcut">`.
- **Masthead Typography (Owner Decision 3 / `OD-W1-01`)**: Owner-selected **Grenze Gotisch 700** (SIL OFL 1.1, `8.45 KB` subset WOFF2 in `art-src/fonts/`, `11.87 KB` base64 CSS in `vendor/masthead-font.css`, license in `vendor/OFL.txt`, `0` raw `vendor/*.woff2`, `CentralPressMastheadFallback` metric overrides).
- **Credits (Owner Decisions 4, 51, 136)**: Plain vendor-neutral AI-art credit line in Colophon; verbatim prompts in [`art-src/PROMPTS.md`](art-src/PROMPTS.md).
