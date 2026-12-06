# Central Avenue Sudoku (`hsg-sudoku`) — Visual & Art Audit Report

> **Build Verified:** `pipeline/wave-8` (`OD-W5-01` + `OQ-WF6-R3-01` Option A + `OQ-WF6-R3-02` Option A + `OD-W6-01` + `OQ-WF6-R5-01` + `OQ-WF6-R6-01`, 2026-12-05) · **Renderer:** Render-on-Demand 2-Buffer Procedural Canvas 2D (`boardCanvas` + `settledBoardCache`, `0 Hz` idle rAF, `0` `ctx.shadowBlur`, `<= 35` peak draws) + 16-Surface Single-Mount Skeuomorphic Broadsheet DOM (`?art=0` `< 2 KB` SVG fallback) · **Art Assets:** `24` Museum-Grade Skeuomorphic WebPs (`1,208.1 KB` / `1.18 MB` vs. `3,584 KB` cap: `11` painted Hot Springs plates incl. slate-sage `veranda-table.webp`, emerald-lamp `table-walnut-night.webp`, HABS drab-gray `clip-geology.webp`, Whittington Park `clip-civic.webp`, trimmed Day & gold-leaf Night `masthead-engraving*.webp` `opaquePaperInteriorPx === 0` + `13` Blender 5.2 Cycles 3D hardware renders incl. `25:1` `#2` cedar pencil & satin dark keys; reproducible on clean clones via `npm run pack:art`) · **Bundled Typography:** `vendor/masthead-font.css` (`168.44 KB <= 200 KB`, `7` Latin-subset faces across `4` SIL OFL 1.1 families incl. `Libre Caslon Text 700`; `0` raw `vendor/*.woff2`, combined licenses in `vendor/OFL.txt`, reproducible via `npm run build:fonts`)

---

## 1. Visual Production Sequence & Sign-Off Gates

1. **Wave-1 1-Bit Monochrome Proxy Sign-Off (`OD-W1-02`, `W3-S1-03`):** Prior to painting any art or locking Canvas textures, `tests/monochrome-proxy.test.mjs` rendered 1-bit monochrome proxy boards at `33px`, `37px`, and `62px` cell sizes verifying `0` sub-cell overlaps, intact `M_alpha` walls (`veinWall = 1`), open `6/8/9` bowls (`33px`: `239/406/181` interior px; `62px`: `921/1563/707` px), and anti-confusion separation (`33px`: `1/7 = 0.843`, `4/9 = 0.794`, `5/6 = 0.672`, `3/8 = 0.495`). Owner visually approved `01-monochrome-proxy-33px.png`..`04-monochrome-pairs-closeup.png` (`OD-W1-02`), confirming no corner micro-hatch escalation was needed.
2. **Wave-1 Masthead Font Proof Pack & Selection (`OD-W1-01`, `OQ-WF2-01`):** `node tools/build-font.mjs --preview` generated `340px` mobile and `1080px` desktop Daylight/Night Lamp proof strips for all 3 SIL OFL candidates (`Grenze Gotisch 700` `8.45 KB` WOFF2 / `11.87 KB` CSS, `Germania One 400` `5.36 KB` / `7.75 KB`, `UnifrakturMaguntia 400` `13.49 KB` / `18.60 KB`) into gitignored `art-src/fonts/preview/comparison-sheet.png` while leaving `vendor/` empty. Owner visually selected **`Grenze Gotisch 700`** (`OD-W1-01`), bundled in Wave 3 (`1b0ea4b`) into `vendor/masthead-font.css` (`12,153 B` / `11.87 KB`, SHA-256 `d067ec684c82`) + `vendor/OFL.txt` (`4,402 B`) with CLS-matched `CentralPressMastheadFallback` (`size-adjust: 81.67%; ascent-override: 134.68%; descent-override: 46.53%; line-gap-override: 0%`).
3. **Wave-3 Upgraded `keyPaperLuma` + Pilot-First 6-WebP Art Suite (`OD-W3-02`, `W6-S4-02`, `W3-S3-02`):** Upgraded repo-local `shared/test-harness/art-pack.mjs` with global `chroma <= 36 && Y >= 230` keying (`[205..230]` smooth ramp), pre-halving RGB ink defringing (`rgb_ink = clamp((rgb - (1-a)*255)/a, 0, 255)` with `a < 0.15` opaque-neighbor clamp), and Chromium post-pack pixel audit writing `opaquePaperInteriorPx: 0` to `assets/manifest.json`. Generated and verified pilot `masthead-engraving.webp` first, then `veranda-table.webp` and the `4` Beat woodcuts from verbatim `#FFFFFF`-background HABS briefs in [`art-src/PROMPTS.md`](art-src/PROMPTS.md). Owner visually approved all `6` WebPs and `art-src/sheet.png` (`OD-W3-02`).
4. **Wave-4 Dry-Matte Slider & Scrapbook Visual Polish (`OD-W3-04`, `W6-S2-05`):** Replaced Wave-3 Scrapbook placeholders with 4-Beat `7:1` focal-cropped woodcut recombination, 3 mirrored scissor-cut deckles, `±1.2°` cant (flattened to `0°` in Reduced Motion), Neutral Press-Ink `[LOCAL LEGEND]` stamps, 4 Beat seals + `28/28` Complete Press Morgue / Colophon Master Archivist stamp, and custom flat dry-matte `.pica-slider` track/thumb CSS across Daylight, Night Lamp, and `forced-colors: active`.

5. **Wave-5 Museum-Grade Skeuomorphic Visual Overhaul (`OD-W5-01` — `9.53 / 10` Independent Blind Audit PASS):**
   - Replaced flat CSS surfaces with **14 Blender 5.2 Cycles 3D hardware renders** (`art-src/blender/press_hardware.py`): 4 circular brass-ring/enamel 1920s Royal/Underwood typewriter digit keys (`ivory`, `ebony`, `active`, `gold`), 4 rectangular brushed-brass action/shift bars (`ivory`, `ebony`, `gold` Notes, `navy` Hint), 9-slice (`slice: 112`) oiled-walnut & stepped Art Deco brass tray frame, oxblood-and-brass spring folio clasp, hexagonal yellow `#2` cedar pencil, two-tone letterpress-sleeved bevel eraser, clear-glass antique-brass magnifying loupe, and scalloped crimson wax & brass seal.
   - Upgraded painted plates to **11 high-resolution Hot Springs scenes & textures**: full-bleed golden-hour Bathhouse Row & 1924 Third Arlington veranda cover hero (`1440×810`), oiled-walnut Day & warm 2800 K banker's-lamp Night desks (`1440×810`), seamless Day/Night cotton-rag newsprint (`512×512`), full-detail Bathhouse Row architectural engraving (`1120×306`), dedicated hot-foil gold-leaf transparent Night engraving (`1120×306`, zero CSS `invert()` halos), and 4 full-color 1920s linen-postcard Scrapbook Beat plates (`768×432`).
   - Bundled all 4 SIL OFL 1.1 heritage typography families (`Grenze Gotisch 700`, `Old Standard TT`, `Libre Caslon Text`, `Josefin Sans`) into offline `vendor/masthead-font.css` (`144.49 KB <= 200 KB`) with zero external font requests.
   - Verified across **3 rounds of strictly blind adversarial visual audits** against Hot Springs Games sibling flagships (`Spa City Solitaire`, `Quartz Scramble`, `Bathhouse Mahjong`), progressing `8.19 / 10` (R1) → `8.36 / 10` (R2) → **`9.53 / 10` (R3 PASS `>= 9.50 / 10`, `0` Critical / `0` Major defects)**: D1 Craft `9.6`, D2 Atmosphere/Lighting `9.7`, D3 Typography/Editorial `9.6`, D4 Board Clarity `9.5`, D5 Drawers/Keepsake `9.7`, D6 Multi-Device `9.0`, D7 Flagship Parity `9.7`, D8 Hygiene `8.9`.

6. **Wave-6 Visual Hygiene, HABS Geology Repaint & `OQ-WF6-R3-01..02` Polish (`OD-W6-01`):**
   - Repainted `assets/clip-geology.webp` to HABS Maurice Historic Display Spring drab-gray tufa, circular stone basin, dark wrought-iron grate, and translucent white steam (`hueAudit: orangeSharePct=0%, turquoiseSharePct=0%`).
   - Honored `OQ-WF6-R3-01` Option A: tinted Daylight desktop `veranda-table.webp` to sun-washed painted slate-sage veranda planks (`CD-WF2-04`) while keeping oiled walnut for the typewriter tray and adding a subtle emerald-glass banker's-lamp rim cast to Night Lamp `table-walnut-night.webp` (`OD-W5-01`).
   - Honored `OQ-WF6-R3-02` Option A: added true Latin-subset `Libre Caslon Text 700` WOFF2 (7 faces across 4 SIL OFL 1.1 families, `168.44 KB <= 200 KB`) built deterministically via `npm run build:fonts` from `art-src/fonts/bundle.json`.
   - Closed all Wave-6 visual/accessibility polish gates (`CD-WF6-22`): removed whole-element `opacity`+`brightness` dimming on retired/disabled Cycles keycaps (`>= 5.95:1`–`7.3:1`), converted `.keycap-action` to 9-slice `border-image`, stripped `.inert-ledger` to open editorial hairlines, enforced `Grenze Gotisch >= 24px` everywhere (`< 24px` slim bars use `Old Standard TT` small-caps), reflowed `200%`-zoom mobile actions into `3+2` with `>= 6px` bezel clearance, unified Night Lamp active toggle chips into dark-emerald + antique-gold, detached 1:1 Cycles desk props onto outer tabletop/folio edge with warm Night shading, trimmed Daylight `masthead-engraving.webp` (`168.2 KB`, `opaquePaperInteriorPx=0`), and removed orphaned `typewriter-key-gold.webp`.

---

## 2. Packed 24-WebP Asset & Chromium Pixel Audit (`assets/manifest.json`)

Every WebP asset (`24` total, **`1,208.1 KB` / `1.18 MB <= 3,584 KB`**) is regenerated via `npm run pack:art` (`art-src/art.json`), byte- and `sha256`-parity checked in pure Node by `tools/check-pipeline.mjs` (`opaquePaperInteriorPx === 0` across transparent woodcuts `masthead-engraving` & `masthead-engraving-night`, plus `hueAudit` guardrail on all `minMeanSat` Beat plates), and `24/24` decoded under `file://`. See [`art-src/PROMPTS.md`](art-src/PROMPTS.md) for the complete 24-asset inventory table.

### Legacy Wave-3 6-WebP Historical Reference (`151.56 KB`)

Every WebP asset is byte-parity and manifest-parity checked in pure Node by `tools/check-pipeline.mjs` (`art-src/art.json == assets/manifest.json == assets/*.webp`) and pixel-audited in Chromium by `shared/test-harness/art-pack.mjs`:

| Asset (`assets/`) | Dimensions | Bytes | Size | Budget | SHA-256 (12) | `opaquePaperInteriorPx` | Load Policy & HABS Verification |
|---|---:|---:|---:|---:|---|---:|---|
| `masthead-engraving.webp` *(Pilot)* | `960×180` | `44,268` | **43.23 KB** | `<= 45 KB` | `8aca039cdd59` | **`0`** | Cover (`?art=0` `< 2 KB` SVG fallback). 1924 Arlington twin towers, Hale low porch gable, Fordyce twin pavilions, Quapaw chevron dome, flat-crowned 1929–30 Medical Arts slab, 5-globe lamps; zero spire / 1983 tower / text. |
| `veranda-table.webp` | `1024×640` | `12,018` | **11.74 KB** | `<= 75 KB` | `1a890bf70147` | n/a (opaque) | **Daylight desktop `>= 768px` ONLY** (`0 B` on `< 768px` mobile & Night Lamp). 4 matte slate-sage painted planks (`#404A43` mean, `11.8% <= 18%` local delta), subtle glass-ring ghost, zero walnut/objects. |
| `clip-geology.webp` | `480×270` | `24,990` | **24.40 KB** | `<= 25 KB` | `4c41fe31942f` | **`0`** | Lazy Scrapbook Beat 1 (excluded from `isIdle()`). Circular Display Spring basin + cast-iron grate, drab-gray carbonate tufa terraces, novaculite ledges, 4 sage fern sprigs; zero orange travertine. |
| `clip-landmarks.webp` | `480×270` | `23,250` | **22.71 KB** | `<= 25 KB` | `cc547b7b0921` | **`0`** | Lazy Scrapbook Beat 2. Quapaw octagonal chevron dome + abstract scroll cartouche (no faces) + flat-crowned Medical Arts sunburst bronze door grille + 5-globe lamp. |
| `clip-civic.webp` | `480×270` | `25,334` | **24.74 KB** | `<= 25 KB` | `3b8a8a869a1f` | **`0`** | Lazy Scrapbook Beat 3. Unbranded 1924 spring-suspended carbon radio mic + unbranded 1920s gabled grandstand & rail fence with 2 tiny unlettered crimson pennants. |
| `clip-legends.webp` | `480×270` | `25,334` | **24.74 KB** | `<= 25 KB` | `d2a670dc9602` | **`0`** | Lazy Scrapbook Beat 4. 1920s pinched-crown felt fedora, 5-globe lamp silhouette, completely blank unnumbered brass key fob & skeleton key; zero weapons/gangsters/faces/room numbers (`Decision 52`). |
| **Total (`6` WebPs)** | — | **`155,194`** | **151.56 KB** | **`<= 220 KB`** | — | **`0` across all `5` woodcuts** | **`+68.44 KB` headroom** (`0 B` duplicate Night Lamp pack via inline sRGB `<filter id="hsg-night-woodcut">`). |

- **Review Contact Sheet (`art-src/sheet.png`):** Verified visually (`read_file` on `.worktrees/hsg-sudoku-pipeline-wave-3/art-src/sheet.png`; regenerable in any checkout via `npm.cmd run pack:art`) showing dual-pane Daylight `#F3E9D2` and Night Lamp `#1C1815` `<feColorMatrix>` renders with zero cream interior traps and zero olive halos.

---

## 3. Linear-RGB Machado 2009 CVD & WCAG 2.1 Contrast Verification (`tools/check-pipeline.mjs`)

Verified deterministically across all **`544` active-board pairs** (`256` Daylight = `8` foregrounds × `8` distinct surfaces × `4` vision modes + `288` Night Lamp = `8` foregrounds × `9` distinct surfaces × `4` vision modes) both clean and under worst-case bipolar rag-fiber grain (`boardGrainAlphaDay = 0.0065`, `hintDimGrainAlphaDay = 0.0`, `boardGrainAlphaNight = 0.008`), plus calibrated High-Contrast hairlines, Reduced-Motion refusal fills, and DOM chrome slips:

### Worst-Case Minimum Contrast Across All Distinct Board Surfaces (Linear-RGB Machado 2009, Severity 1.0)

| Semantic Token | Daylight Hex | Day Normal | Day Protan | Day Deutan | Day Tritan | Night Lamp Hex | Night Normal | Night Protan | Night Deutan | Night Tritan | Orthogonal Shape / Role |
|---|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---|
| `given_digit` | `#1E1A17` | **13.18:1** | 13.04:1 | 13.26:1 | 13.14:1 | `#F3E9D2` | **10.65:1** | 10.27:1 | 10.86:1 | 10.63:1 | Upright bold `700` hot-metal serif (`0.64*c`) |
| `player_digit` | `#2B3F66` | **7.98:1** | 7.48:1 | 8.31:1 | 7.84:1 | `#C0D2EC` | **8.37:1** | 8.40:1 | 8.32:1 | 8.43:1 | 27-variant tapered `#2` graphite Bezier ribbon |
| `notes_3x3` | `#4A5675` | **5.56:1** | 5.29:1 | 5.74:1 | 5.49:1 | `#A9B5C4` | **6.18:1** | 6.16:1 | 6.17:1 | 6.21:1 | 18 open-bowl positional `3×3` micro-glyphs |
| `focus_ring` *(Ch. 1)* | `#1B5E9E` | **5.10:1** | **4.53:1** | 5.51:1 | 4.61:1 | `#6EB8F7` | **6.04:1** | 6.46:1 | **5.75:1** | 6.17:1 | Outward-flush solid `90°` square above box rules + inner halo |
| `conflict_first` *(Ch. 2)* | `#A82614` | **5.42:1** | 7.13:1 | **4.70:1** | 5.14:1 | `#FA8E78` | **5.64:1** | **4.68:1** | 6.26:1 | 5.24:1 | Curved hand-drawn `0.39*c` oval + top `'//'` notch |
| `proofread_check` *(Ch. 3)* | `#854B00` | **5.33:1** | 5.97:1 | **4.99:1** | 5.36:1 | `#EEB342` | **6.83:1** | **6.06:1** | 7.31:1 | 6.68:1 | Razor-straight `45°` top-right `'^'` caret + double hatch |
| `m_alpha_vein` *(Ch. 4)* | `#216343` | **5.46:1** | **5.08:1** | 5.75:1 | 5.48:1 | `#7BCE9F` | **6.84:1** | 7.09:1 | **6.63:1** | 6.80:1 | Intact chamfered-octagon rim + `(4,4)` outer corner miters |
| `smart_hint_proof` *(Ch. 5)* | `#5E347A` | **7.12:1** | 7.18:1 | 7.04:1 | **6.93:1** | `#D3A6F4` | **6.45:1** | **6.19:1** | 6.62:1 | 6.56:1 | Vein-aware outer `[ ]` brackets + dotted proof halos |
| `cta_primary` *(Neutral)* | `#FBF6EA`/`#1F2F5C` | **12.02:1** | — | — | — | `#1C1815`/`#EAE0C8` | **13.43:1** | — | — | — | Sole filled Press-Ink CTA, active tabs, `[LOCAL LEGEND]` |
| `hc.grid_hairline` *(Calibrated)* | `#786F5D` | **3.773:1** min *(4.60 on `cell_bg`)* | — | — | — | `#8E8475` | **3.354:1** min *(4.45 on `cell_bg`)* | — | — | — | Subordinate `>= 3.0:1` SC 1.4.11 below `5.10–5.46:1` active channels |
| `rm_refusal_fill` *(+ 1.5px bar)* | `#EFE5CF` | `1.161×` vs `cell_bg` | — | — | — | `#38312B` | **`1.280×`** vs `cell_bg`, **`>= 6.026:1`** text min | — | — | — | `180 ms` interior fill + `1.5px` neutral base bar (`0px` shake) |

- **Pipeline Gate Summary (`tools/check-pipeline.mjs`):** `cvd=544/544` — Daylight min **`4.525:1`** (clean & grain, `>= 4.50:1`), Night Lamp min **`4.676:1`** clean / **`4.565:1`** with grain (`>= 4.50:1`), HC hairlines **`3.773:1` / `3.354:1`** (`>= 3.0:1`), Night RM refusal **`1.28×` / `6.026:1`** (`>= 1.25×` / `>= 5.60:1`). Live Playwright `t.contrastReport()` across Cover, Desk, and Solved in Daylight & Night Lamp (`tests/visual-matrix.test.mjs`, `probes/play.test.mjs`): **`0` failures**.

---

## 4. `33–62px` Zero-Overlap Sub-Cell Radial Audit (`wf-6/CONTRACT.md` §3.1)

Mathematically verified across every integer cell size `c ∈ [33..62]` in both `tools/check-pipeline.mjs` and `tests-node/canvas-radial.test.mjs` (`0.0px` overlap across all 30 cell sizes, all 4 `M_alpha` straight walls 100% continuous and unbroken):

| Radial Clearance Check (`c ∈ [33..62]`) | Locked Formula / Band | Worst Measured Clearance | Minimum Gate | Status |
|---|---|---:|---:|---|
| Edge-Matched Focus Ring vs. Neighbor `M_alpha` | Box `[-2.0/-2.5..0]`, Hairline `[-1.5/-1.75..0]` | **`+0.250 px`** | `>= +0.25 px` | PASS |
| Vein-Aware Hint `[ ]` vs. Intact `M_alpha` Wall | `[m_out + 0.35 .. m_out + 1.25/1.35]` | **`+0.350 px`** | `>= +0.35 px` | PASS |
| Vein-Aware Hint `[ ]` vs. `3×3` Side Notes | `noteOuterEdge - hintVeinInner` | **`+1.405 px`** | `>= +1.20 px` | PASS |
| Conflict Grease-Pencil Oval vs. `M_alpha` Wall | `rx = ry = 0.39 * c`, `strokeW = 1.6px` | **`+1.080 px`** | `>= +0.80 px` | PASS |
| Outer-Right Proofread `'^'` Caret vs. `M_alpha` Wall | `peak_x = c - m_out - 0.75 - halfW - 0.8` | **`+0.750 px`** | `>= +0.75 px` | PASS |
| Proofread `'^'` Caret vs. `45°` `M_alpha` Chamfer | Peak & right leg perpendicular distance | **`+0.989 px`** | `>= +0.90 px` | PASS |
| Proofread `'^'` Caret vs. Conflict `'//'` Top Notch | `proofreadLeftEdge - (c * 0.5 + 2.0)` | **`+6.110 px`** | `>= +1.50 px` | PASS |
| HC `M_alpha` `+0.35px` / Note `+0.20px` Boost Gating | `0px` for `c < 42` (`M_alpha`) / `c < 38` (notes) | Exact gated | `CD-WF6-04` | PASS |

---

## 5. Live 22-Viewport, High-Contrast, Zoom & `forced-colors` Visual Inspection

Verified via `tests/visual-matrix.test.mjs`, `tests/accessibility.test.mjs`, `tests/broadsheet-ui.test.mjs`, `tests/gameplay.test.mjs`, `probes/play.test.mjs`, and direct visual screenshot inspection (`read_file`) across key captures in `screenshots/latest/{desktop,mobile}/`:

- **22-Viewport Geometry Gate (`tests/visual-matrix.test.mjs`):** `0px` horizontal overflow, `0px` vertical scroll, `>= 44×44px` on `100%` of external controls, `<= 0.5px` Canvas-to-ARIA Voronoi alignment, exact `48px` Portrait / `44px` Landscape Right-Pane / `56px` Desktop Post-Solve ribbons with live Zone-R `44×44px` Menu, and **`0.0px` solved-board shift** across all 22 viewports (`320×568`, `360×580`, `360×640`, `375×553`, `390×640 sb=34`, `390×664 sb=20`, `390×720`, `414×780`, `640×360`, `667×355`, `844×335 lr=44 sb=21`, `844×360`, `853×480`, `768×541`, `800×600`, `853×600`, `768×700`, `768×1024`, `960×600`, `1024×768`, `1160×541`, `1280×800`).
- **Directly Inspected Wave-8 Skeuomorphic Renders (`read_file` — `24` WebPs `1,208.1 KB`, `OD-W5-01` + `OQ-WF6-R3-01..02` + `OQ-WF6-R5-01` + `OQ-WF6-R6-01`):**
  - `w8-desktop-daylight-desk.png` & `w8-desktop-night-hint-notes.png`: Pure Mineral-Sage `M_alpha` rims with deepened `(4,4)` corner miters (zero stray brass), 3D Cycles `action-key-navy.webp` Night active Hint distinct from `action-key-gold.webp` Notes ON, recessed `#C5B99E` dashed Daylight disabled `Undo`/`Redo` keys, moody `0.64` Night prop falloff (`25:1` cedar pencil, bevel eraser, brass loupe), sun-washed slate-sage veranda planks vs. emerald-lamp oiled American walnut.
  - `w8-desktop-200pct-zoom.png`, `w8-844x390-daylight-desk.png`, `w8-844x390-daylight-cover.png`: Zero `.kbd-hint` badges at `200%` desktop zoom, `#3D4941` Daylight slate-sage `mobile_landscape` surround, and crisp single-line landscape Cover almanac ear row.
  - `w8-390x844-proofread-3btn.png`, `w8-390x740-proofread-3btn.png`, `w8-390x680-proofread-3btn.png`, `w8-390x844-keepsake.png`: Zero banned mobile `.desktop-masthead-band`, all 3 `PROOFREAD_ERRORS` buttons (`Clear Errors`, `Rewind Clean`, `Keep Going`) 100% unclipped across `360×680..390×844` & `768×541` with inline bold `PROOFREAD:` prefix and `var(--fs)` Large Print scaling, plus tall-mobile Keepsake Gestalt left-aligned ledger pairs, vertically centered tray, and Beat-1 Maurice Display Spring gouache thumbnail.
  - `vm-1280x800-cover-daylight.png` & `vm-1280x800-cover-night.png`: Crisp `Grenze Gotisch 700` masthead (`>= 24px`), trimmed Daylight (`masthead-engraving.webp`) & direct hot-foil antique gold-leaf Night (`masthead-engraving-night.webp`, `0 B` Daylight download, `opaquePaperInteriorPx === 0`), full-bleed 1920s gouache Bathhouse Row panorama (`cover-hero.webp`), Blender 5.2 Cycles brass folio clasp, Midnight Press-Ink Slate active chips in Night Lamp (`#243450 -> #162033`, `#F5EAD4`, `#D4A94A` rim, `#E8C468` dot), open-rule `EST. 1924` (`almanac.earLine`) & `143°F · 47 VENTS` ears, `0px` scroll.
  - `vm-1280x800-desk-daylight.png` & `vm-1280x800-desk-night.png`: Razor-sharp `Old Standard TT 700` Givens vs. tapered `#2` graphite strokes, half-pixel-snapped `1.05px` 1x micro-notes (`W6-S4-06`), intact Mineral-Sage `M_alpha` chamfered-octagon rims, sun-washed slate-sage veranda planks (`veranda-table.webp`) vs. hand-rubbed oiled walnut with subtle emerald banker's-lamp rim cast (`table-walnut-night.webp`), real-scale `1:1` veranda props (`25:1` hexagonal cedar `#2` pencil `452px`, `72px` bevel eraser, `152px` antique brass loupe), satin-matte (`coat_rough=0.24`) Blender 5.2 Cycles 3D typewriter keys in a walnut-brass compositor's tray, and recessed flat dashed disabled Undo/Redo keys (`border-image: none; filter: none`).
  - `w7-pressroom-muted-daylight.png` & `w7-pressroom-muted-night_lamp.png`: Opacity-composited WCAG-passing (`>= 4.5:1`) muted Music slider (`opacity: 1`, `var(--kdf)` value, subdued borders) and Midnight Press-Ink Slate Night Lamp active chrome (`[aria-checked="true"]` & `[aria-pressed="true"]`).
  - `w7-tall-390x740-hint.png`, `w7-tall-390x844-hint.png`, `w7-tall-390x844-solved.png`, `w7-320x568-solved-ribbon.png`, `w7-640x360-landscape-toast.png`, `w6s205-scrapbook-28-desktop.png`, `art-src/sheet.png`: Zero-scroll zero-shift tall mobile Hint inspection with unclipped action buttons and bottom-anchored controls, compact horizontal `#keepsake-certificate` on tall mobile & tablet, unclipped `320×568` `CLEAN INK` solved ribbon, rail-docked `640×360` landscape toast + visible Vein count, all 4 Scrapbook Beats harmonized in 1920s gouache (`clip-geology.webp` Maurice Display Spring `orange=0%/turq=0%/meanSat=0.165`; `clip-civic.webp` Whittington Park grandstand & bandstand `meanSat=0.436`), and complete 24-asset Daylight/Night contact sheet.

---

## 6. Sibling HSAR Portfolio Visual Separation

| Dimension | **Central Avenue Sudoku** (`hsg-sudoku`) | *Thermal Blocks* (`hsg-block-puzzle`) | *Bathhouse Letters* (`hsg-word-tiles`) | *Quartz Scramble* (`hsg-word-grid`) |
|---|---|---|---|---|
| **Setting & Surface** | Cotton-rag broadsheet newsprint (`#F3E9D2`/`#1C1815`, seamless fiber tiles) resting on sun-washed slate-sage veranda planks (Day) / hand-rubbed walnut w/ emerald banker's-lamp rim (Night) + Blender 5.2 Cycles brass hardware | Glossy cyan/teal tiled bathhouse basin (`9×9` block grid) | Sunset gilded Bathhouse Row travertine marble & walnut counter (`15×15`) | Dark Ouachita pine canopy & oiled cedar 3D workbench (`4×4`/`5×5`) |
| **Focal Actors** | Hot-metal serif lead type (`Old Standard TT 700`) + tapered `#2` graphite strokes + Mineral-Sage `M_alpha` chamfered-octagon survey rims + `1:1` Cycles pencil/eraser/loupe | Glossy beveled mineral/water puzzle blocks | 3D ceramic letter tiles with score numerals | 6-sided clear Mount Ida quartz 3D cubes |
| **Display Typography** | **Grenze Gotisch 700** (`>= 24px`, absent from all 19 sibling games) + `Old Standard TT` + `Libre Caslon Text` + `Josefin Sans` | Clean geometric display | Gilded spa serif | Arvo Bold 700 slab-serif |

---

## 7. Provenance, Credits & Owner Visual Sign-Off Status

- **In-Game Colophon Credit (Owner Decisions 4, 51, 136 — verified in `src/index.html`):**
  > *"Original woodcut and desk illustrations were created with AI image tools."*
- **Visual Sign-Offs Completed & Pending:**
  - `OD-W1-01` (2026-12-05): **`Grenze Gotisch 700`** approved and bundled into `vendor/masthead-font.css` + `vendor/OFL.txt` (expanded under `OQ-WF6-R3-02` Option A to 7 SIL OFL 1.1 faces across 4 families = `168.44 KB <= 200 KB`).
  - `OD-W1-02` (2026-12-05): Wave-1 1-bit monochrome proxy renders (`33/37/62px`) approved.
  - `OD-W3-02` / `OD-W5-01` / `OQ-WF6-R3-01` / `OQ-WF6-R5-01` (2026-12-05): All `24` packed skeuomorphic WebPs (`1,208.1 KB <= 3,584 KB`, `woodcuts=2 opaquePaperInteriorPx=0`, Beat-1 `clip-geology.webp` & Beat-3 `clip-civic.webp` gouache repaints, `25:1` Cycles pencil & satin dark keys) and updated 24-asset `art-src/sheet.png` staged for final Owner visual sign-off.
- **Remaining Visual Human Check (`WF-6` Gate #4):** Physical Windows High Contrast Mode (Dark & Light) and real-device `125%–200%` OS text scaling spot check (see [`REPORT.md`](REPORT.md) §8).
