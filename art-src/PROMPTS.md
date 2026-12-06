# Central Avenue Sudoku — Art Generation Prompts & Pack Log (`art-src/PROMPTS.md`)

- **Title**: Central Avenue Sudoku (*The Central Avenue Press · Est. 1924 · Heritage Print Edition*)
- **Generator**: AI painted editorial plates (`image-generator`) + physically raytraced **Blender 5.2 Cycles AgX** procedural hardware (`art-src/blender/press_hardware.py`)
- **Date**: 2026-12-05 (Wave 10 — `OD-W5-01` + `OD-026` + `OQ-WF6-R3-01` + `OQ-WF6-R5-01` + `OQ-WF6-R7-01` + `CD-WF6-28..45`)
- **Historical & Style References**: `research/visual-style-guide.md`, `research/geography-lakes-mountains.md`, `wf-3/CONTRACT.md` (§2C, §3A, §4C, `CD-WF3-04`, `CD-WF3-05`), `wf-6/CONTRACT.md` (`CD-WF6-05`, `CD-WF6-22`, `CD-WF6-24`, `CD-WF6-28`, `CD-WF6-30`)
- **Provenance Policy (Decisions 4, 51, 136)**: Raw master files live strictly in gitignored `art-src/painted/` and `art-src/blender/renders/` (never staged or committed). The in-game Colophon displays a single plain vendor-neutral credit line (*"Original woodcut, gouache, and desk illustrations were created with AI image tools."*).
- **Matte, Polarity & Reproducibility Contract (`CD-WF6-05`, `CD-WF6-24`, `OQ-WF6-R3-01`, `W6-S1-01`)**:
  - Transparent woodcut engravings (`masthead-engraving.webp` generated on pure `#FFFFFF` studio white + `masthead-engraving-night.webp` hot-foil antique gold-leaf on transparent alpha) are packed and audited by `npm run pack:art` (`shared/test-harness/art-pack.mjs`) with global luminance keying (`keyPaperLuma: { yClear: 200, yRampStart: 172, maxChroma: 60 }`) + pre-halving RGB ink defringing and MUST pass `opaquePaperInteriorPx === 0`.
  - Opaque full-bleed 1920s gouache editorial plates (`cover-hero`, `cover-hero-night`, `veranda-table`, `table-walnut-night`, `paper-newsprint`, `paper-newsprint-night`, `clip-geology`, `clip-landmarks`, `clip-civic`, `clip-legends`) ship as dedicated Daylight & Night Lamp WebPs (`25` total active WebPs <= `3.50 MB` ceiling under `OD-W5-01`). All four Scrapbook Beat plates pass an automated Chromium saturation floor (`meanSat >= 0.16`, preventing monochrome linework drift), and `clip-geology.webp` additionally passes the HABS drab-gray tufa hue guard (`orangeSharePct: 0% < 1.0%`, `turquoiseSharePct: 0% < 1.0%`, `meanSat: 0.165`; `CD-WF3-05`).
  - Orphaned `typewriter-key-gold.webp` (`12.8 KB`, `0` code references) was deleted in Wave 6 (`W6-S6-01`).

---

## Shipped 25-Asset Inventory (`OD-W5-01` + `OQ-WF6-R3-01` + `OQ-WF6-R7-01`)

| Asset (`assets/`) | Dimensions | Source | Role & Visual Spec |
|---|---:|---|---|
| `cover-hero.webp` | `1440x810` | Painted plate | Full-bleed golden-hour Bathhouse Row & 1924 Third Arlington veranda panorama (HABS Ozark Bathhouse + Arlington hillside, preserved untouched per `CD-WF6-40`) |
| `cover-hero-night.webp` | `1440x810` | Painted plate | Full-bleed twilight Bathhouse Row & Third Arlington veranda backdrop w/ lit 5-globe streetlamps, warm parlor windows, rising thermal steam, emerald banker's-lamp veranda warmth & pure forested Ouachita ridge (`W6-S1-02`) |
| `veranda-table.webp` | `1440x810` | Painted plate | Sun-washed painted slate-sage 1920s veranda planks (`OQ-WF6-R3-01` Option A, Daylight desktop `>= 768px`) |
| `table-walnut-night.webp` | `1440x810` | Painted plate | Oiled dark American walnut study desk w/ warm 2800 K tungsten falloff & subtle emerald-glass banker's-lamp rim cast (`OQ-WF6-R3-01` Option A, Night desktop `>= 768px`) |
| `paper-newsprint.webp` | `512x512` | Painted plate | Seamless warm cotton-rag newsprint tile (Daylight sheet stock) |
| `paper-newsprint-night.webp` | `512x512` | Painted plate | Seamless warm dark espresso cotton-rag paper tile (Night Lamp sheet stock) |
| `masthead-engraving.webp` | `1120x306` | Transparent woodcut (`opaquePaperInteriorPx: 0`) | HABS 1924–1930 Bathhouse Row architectural steel-plate engraving keyed from pure `#FFFFFF` studio white |
| `masthead-engraving-night.webp` | `1120x306` | Transparent gold-leaf intaglio (`opaquePaperInteriorPx: 0`) | Hot-foil antique gold-leaf steel-plate engraving on transparent alpha for Night Cover |
| `clip-geology.webp` | `768x432` | Painted gouache plate (`hueGuard: habs-drab-tufa`, `minMeanSat: 0.16`) | Beat 1: HABS Maurice Historic Display Spring in companion 1920s gouache — circular stone basin, dark wrought-iron grate, white thermal steam, drab slate-gray tufa & olive Ozark ferns (`orangeSharePct = 0%`, `turquoiseSharePct = 0%`, `meanSat = 0.165`) |
| `clip-landmarks.webp` | `768x432` | Painted gouache plate (`minMeanSat: 0.16`) | Beat 2: Central Avenue & Bathhouse Row 1920s linen-postcard editorial plate (`meanSat = 0.496`) |
| `clip-civic.webp` | `768x432` | Painted gouache plate (`minMeanSat: 0.16`) | Beat 3: Whittington Park 1920s wooden spring-training baseball grandstand, diamond, oak-shaded promenade & octagonal park bandstand w/ crimson-navy bunting — zero Arlington towers (`meanSat = 0.436`) |
| `clip-legends.webp` | `768x432` | Painted gouache plate (`minMeanSat: 0.16`) | Beat 4: Legends & Oddities atmospheric 1920s twilight veranda editorial plate, zero violence (`meanSat = 0.486`) |
| `typewriter-key-ivory.webp` | `224x224` | Blender 5.2 Cycles | 1920s Royal/Underwood domed ivory enamel circular keycap in machined brushed-brass ring |
| `typewriter-key-ebony.webp` | `224x224` | Blender 5.2 Cycles | Dark-espresso ebony circular keycap in machined brushed-brass ring (Night Lamp) |
| `typewriter-key-active.webp` | `224x224` | Blender 5.2 Cycles | Pressed/selected satin heritage-navy enamel circular keycap in glowing antique-gold brass ring (`face_rough = 0.42`, `face_coat = 0.15`, `coat_rough = 0.42`, `p5 = 8.37:1` Machado CVD) |
| `action-key-ivory.webp` | `224x140` | Blender 5.2 Cycles | 9-slice (`30 34 fill`) rectangular brushed-brass & satin ivory enamel typewriter action bar (`p5 = 9.41:1` Machado CVD) |
| `action-key-ebony.webp` | `224x140` | Blender 5.2 Cycles | 9-slice (`30 34 fill`) rectangular brushed-brass & satin-matte dark ebony action bar (`face_rough = 0.48`, `face_coat = 0.12`, `coat_rough = 0.45`, `top_glint_mult = 0.0`, `p5 = 9.75:1` Machado CVD, Night Lamp) |
| `action-key-gold.webp` | `224x140` | Blender 5.2 Cycles | 9-slice (`30 34 fill`) rectangular brushed-brass gilded Notes-ON latched action bar (`p5 = 6.20:1` Machado CVD) |
| `action-key-navy.webp` | `224x140` | Blender 5.2 Cycles | 9-slice (`30 34 fill`) rectangular satin velvet-navy enamel & antique-gold brass Hint action bar (`face_rough = 0.46`, `face_coat = 0.12`, `coat_rough = 0.45`, `top_glint_mult = 0.0`, `p5 = 7.77:1` Machado CVD) |
| `tray-frame-brass.webp` | `512x512` | Blender 5.2 Cycles | 9-slice (`slice: 112`) recessed oiled-walnut & stepped Art Deco brass compositor's tray frame |
| `broadsheet-clasp.webp` | `360x220` | Blender 5.2 Cycles | Burnished antique-brass spring pressroom folio clasp w/ crimson-oxblood enamel crest & brass diamond |
| `prop-cedar-pencil.webp` | `960x108` | Blender 5.2 Cycles | Real-scale `25:1` hexagonal golden-yellow `#2` cedar pencil w/ sharpened graphite tip, crimped brass ferrule, heritage-green band & coral eraser |
| `prop-bevel-eraser.webp` | `320x200` | Blender 5.2 Cycles | Two-tone vulcanized coral & slate beveled rubber eraser w/ embossed cream paper sleeve |
| `prop-brass-loupe.webp` | `320x320` | Blender 5.2 Cycles | Knurled antique-brass copy-editor's magnifying loupe w/ convex glass lens & turned ebony handle |
| `seal-wax-brass.webp` | `256x256` | Blender 5.2 Cycles | Scalloped brass rosette & poured crimson wax Master Archivist seal w/ 8-point compass star |

---

## Painted Plate Prompts (`12` Plates)

### 1. `cover-hero` (`1440x810`, `art-src/painted/cover-hero.jpg` — untouched per `CD-WF6-40`)
> Full-bleed 16:9 golden-hour 1920s American editorial gouache and linen-postcard panoramic illustration of Hot Springs, Arkansas Central Avenue and Bathhouse Row seen from a sunlit veranda overlooking the 1924 twin-towered Third Arlington Hotel, Hale, Fordyce, Quapaw domed bathhouse, Ozark Bathhouse twin stepped caps, Southern magnolias, and misty Ouachita pine ridges under warm amber morning sky. Crisp painterly brushwork, museum-grade depth, zero text, zero watermarks, zero borders.

### 1b. `cover-hero-night` (`1440x810`, `art-src/painted/cover-hero-night.jpg` — `W6-S1-02`)
> Full-bleed 16:9 1920s American editorial gouache panoramic twilight view of Hot Springs, Arkansas Central Avenue and Bathhouse Row from a sheltered dark stone veranda balustrade with flowering Southern magnolias and subtle emerald-glass banker's-lamp rim warmth on the left, overlooking lit five-globe dark-green cast-iron streetlamps, warm glowing arched hotel and bathhouse windows, drifting translucent thermal steam, the twin-towered 1924 Third Arlington Hotel on the left hillside, and Bathhouse Row (Hale, Fordyce, Quapaw single chevron dome, Ozark twin low pyramidal caps) beneath an unbroken, tower-free forested Ouachita pine ridge and calm midnight-indigo/twilight-violet evening sky. Strictly zero 1983 Mountain Tower, zero text, zero watermarks, zero borders.

### 2. `veranda-table` (`1440x810`, `art-src/painted/veranda-table.jpg` — `OQ-WF6-R3-01` Option A)
> Full-bleed 16:9 strict top-down flat-lay texture of wide sun-washed painted wooden 1920s Hot Springs veranda table planks in muted historic slate-sage porch paint (`#5C6E63`–`#7B8D81`), subtle natural wood grain beneath matte paint, crisp dark horizontal plank seams with gentle bevel patina, soft warm morning veranda light and subtle corner vignetting. Zero objects, zero papers, zero text, zero borders.

### 3. `table-walnut-night` (`1440x810`, `art-src/painted/table-walnut-night.jpg` — `OQ-WF6-R3-01` Option A)
> Full-bleed 16:9 strict top-down flat-lay texture of a rich dark hand-rubbed oiled American walnut study desk (`#1C140E`–`#2F2016`), fine longitudinal wood grain, warm 2800 K golden tungsten lamp falloff across upper-center paired with a subtle, tasteful translucent emerald-glass banker's-lamp rim glow (`#123D2B`–`#1D5A3F`) kissing only the upper-left desk perimeter, deep espresso-walnut center and lower-right. Zero physical lamp, zero objects, zero text.

### 4. `paper-newsprint` & 5. `paper-newsprint-night` (`512x512`, `art-src/painted/paper-newsprint.{jpg,webp}`)
> Seamless tileable 1:1 macro scan of vintage 1920s cotton-rag broadsheet newsprint paper stock (`paper-newsprint`: warm cream parchment `#F3E9D2` with faint cellulose fibers and soft press tooth; `paper-newsprint-night`: warm dark espresso rag paper `#1E1A16` derived for Night Lamp low-glare reading). Zero stains, zero text, zero borders.

### 6. `masthead-engraving` & 7. `masthead-engraving-night` (`1120x306`, `art-src/painted/masthead-engraving.{jpg,webp}` — `W6-S1-01`, `CD-WF3-05`)
> Slim horizontal panoramic 1924–1930 American broadsheet steel-plate architectural engraving of Hot Springs, Arkansas Central Avenue & Bathhouse Row on flat pure `#FFFFFF` studio white (zero cream tint, zero border box, zero text): pure softly forested Ouachita pine-and-oak ridgeline with strictly NO 1983 Mountain Tower, NO observation tower, NO lattice tower, and NO ridge spire (`CD-WF3-05`); left-to-right HABS-accurate 1924 Third Arlington Hotel twin bell-domed towers, Hale Bathhouse low Mission hip roof, Fordyce Bathhouse twin hipped pavilions + flat parapet, Quapaw Bathhouse single octagonal drum + chevron half-ellipse dome + single low lantern (zero double-stacked dome), 1929–1930 Medical Arts Building tall stepped Art Deco limestone skyscraper with strictly flat horizontal stepped Art Deco crown (zero cupola, zero belvedere, zero pitched roof, zero spire), modest Ozark Bathhouse low twin stepped pyramidal caps, Southern magnolias, and five-globe cast-iron streetlamps along a crisp engraved baseline rule. `masthead-engraving` keyed via `keyPaperLuma` (`opaquePaperInteriorPx: 0`); `masthead-engraving-night` derived deterministically from its exact alpha channel as transparent hot-foil antique gold-leaf engraving (`opaquePaperInteriorPx: 0`) for Night Lamp Cover.

### 8. `clip-geology` (`768x432`, `art-src/painted/clip-geology.jpg` — `W6-S1-01`, `CD-WF3-05`)
> Full-bleed 16:9 1920s editorial gouache illustration matching Beats 2–4's painterly brushwork, depicting Hot Springs National Park's Maurice Historic Display Spring: weathered circular pale-gray limestone spring basin fitted with a dark cast-iron viewing grate over dark reflective slate-charcoal thermal water, soft translucent cream-white steam rising toward a misty Ozark pine-and-oak hillside under pale mist-gray sky, cool slate-gray and charcoal-gray terraced rock ledges with muted olive-green moss and ferns. Strictly ZERO golden-orange Yellowstone travertine, ZERO turquoise/cyan water, ZERO borders, ZERO text, ZERO people. Verified via `hueAudit` (`orangeSharePct: 0%`, `turquoiseSharePct: 0%`, `meanSat: 0.165`).

### 9. `clip-landmarks` (`768x432`, `art-src/painted/clip-landmarks.jpg`)
> Full-bleed 16:9 richly tinted 1920s linen-postcard editorial plate of Central Avenue & Bathhouse Row promenade in Hot Springs, Arkansas: stately Spanish Colonial and Renaissance Revival bathhouse facades, arched brick colonnade, twin-towered Arlington rising beyond flowering magnolias, vintage cast-iron five-globe street lamps, and warm morning sunlight. Zero text, zero modern cars, zero borders.

### 10. `clip-civic` (`768x432`, `art-src/painted/clip-civic.jpg` — `W6-S1-01`)
> Full-bleed 16:9 1920s American editorial gouache illustration of Hot Springs' historic Whittington Park spring-training wooden baseball grandstand and diamond framed by Southern oaks and forested Ouachita ridges, paired with an octagonal cream-trimmed park bandstand draped in unlettered crimson-and-navy bunting along a dappled golden-hour brick-edged promenade. Strictly ZERO hotel towers, ZERO text, ZERO trademark logos, ZERO borders (`meanSat: 0.436`).

### 11. `clip-legends` (`768x432`, `art-src/painted/clip-legends.jpg`)
> Full-bleed 16:9 richly tinted 1920s twilight editorial plate depicting an atmospheric gas-lit Hot Springs historic stone veranda corridor, mist-veiled hillside arches, and warm glowing parlor windows evoking Spa City folklore and architectural mystery. Zero violence, zero weapons, zero named historical figures, zero text, zero borders.

---

## Blender 5.2 Cycles AgX Procedural Hardware (`13` Assets)

All 13 3D tactile hardware and desk-prop assets are deterministically generated from `art-src/blender/press_hardware.py` (`Blender 5.2.3 LTS`, `Cycles`, `AgX - Punchy`, `96` samples, transparent film RGBA PNG -> WebP via `npm run pack:art`):
- **Command:** `"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --factory-startup --python art-src/blender/press_hardware.py -- art-src/blender/renders`
- **Circular Royal/Underwood Typewriter Keys (`224x224`):** `typewriter-key-ivory` (`p5 = 5.16:1`), `typewriter-key-ebony` (`p5 = 5.03:1`), `typewriter-key-active` (`face_rough = 0.42, face_coat = 0.15, coat_rough = 0.42, top_glint_mult = 0.0`, `p5 = 8.37:1`) — lathed brushed-brass chamfered bezel ring, dark fillet groove, satin-enamel keycap dish audited across all 4 Machado 2009 CVD modes.
- **Rectangular 9-Slice Action Bars (`224x140`):** `action-key-ivory` (`p5 = 9.41:1`), `action-key-ebony` (`face_rough = 0.48, face_coat = 0.12, coat_rough = 0.45, top_glint_mult = 0.0`, `p5 = 9.75:1`), `action-key-gold` (`p5 = 6.20:1`), `action-key-navy` (`face_rough = 0.46, face_coat = 0.12, coat_rough = 0.45, top_glint_mult = 0.0`, `p5 = 7.77:1`) — stepped brushed-brass outer bezel, recessed inner groove, rendered at `256x160` -> packed `224x140`, mounted via CSS 9-slice `30 34 fill` `border-image` with zero specular glare hotspots (`W6-S4-03`, `CD-WF6-43`).
- **Compositor Tray & Folio Hardware:** `tray-frame-brass` (`512x512`, `TRAY_FRAME_SLICE = 112` oiled walnut + stepped brass frame), `broadsheet-clasp` (`360x220`, spring brass clip w/ oxblood enamel crest & brass diamond), `seal-wax-brass` (`256x256`, scalloped brass rosette + poured crimson wax + 8-point compass star).
- **1:1 Desk Tool Props (`OD-W5-01`, `W6-S4-07`):** `prop-cedar-pencil` (`960x108`, authentic `25:1` `#2` slenderness), `prop-bevel-eraser` (`320x200`), `prop-brass-loupe` (`320x320`).
