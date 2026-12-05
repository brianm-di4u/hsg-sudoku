# Central Avenue Sudoku — Art Generation Prompts & Pack Log (`art-src/PROMPTS.md`)

- **Title**: Central Avenue Sudoku (*The Central Avenue Press · Est. 1924 · Heritage Print Edition*)
- **Generator**: AI painted editorial plates (`image-generator`) + physically raytraced **Blender 5.2 Cycles AgX** procedural hardware (`art-src/blender/press_hardware.py`)
- **Date**: 2026-12-05 (Wave 6 — `OD-W5-01` + `OQ-WF6-R3-01` + `W6-S1-01` + `W6-S6-01`)
- **Historical & Style References**: `research/visual-style-guide.md`, `research/geography-lakes-mountains.md`, `wf-3/CONTRACT.md` (§2C, §3A, §4C, `CD-WF3-04`, `CD-WF3-05`), `wf-6/CONTRACT.md` (`CD-WF6-05`, `CD-WF6-22`, `CD-WF6-24`)
- **Provenance Policy (Decisions 4, 51, 136)**: Raw master files live strictly in gitignored `art-src/painted/` and `art-src/blender/renders/` (never staged or committed). The in-game Colophon displays a single plain vendor-neutral credit line (*"Original woodcut and desk illustrations were created with AI image tools."*).
- **Matte, Polarity & Reproducibility Contract (`CD-WF6-05`, `CD-WF6-24`, `OQ-WF6-R3-01`)**:
  - Transparent woodcut engravings (`masthead-engraving.webp` generated on pure `#FFFFFF` studio white + `masthead-engraving-night.webp` hot-foil antique gold-leaf on transparent alpha) are packed and audited by `npm run pack:art` (`shared/test-harness/art-pack.mjs`) with global luminance keying (`keyPaperLuma: { yClear: 200, yRampStart: 172, maxChroma: 60 }`) + pre-halving RGB ink defringing and MUST pass `opaquePaperInteriorPx === 0`.
  - Opaque full-bleed 1920s tinted editorial plates (`cover-hero`, `veranda-table`, `table-walnut-night`, `paper-newsprint`, `paper-newsprint-night`, `clip-geology`, `clip-landmarks`, `clip-civic`, `clip-legends`) ship as dedicated Daylight & Night Lamp WebPs (`24` total active WebPs = `~1.14 MB <= 3.50 MB` ceiling under `OD-W5-01`). `clip-geology.webp` additionally passes an automated Chromium pixel `hueAudit` (`orangeSharePct < 1.0%` & `turquoiseSharePct < 1.0%`) locking HABS drab-gray Display Spring tufa accuracy (`CD-WF3-05`).
  - Orphaned `typewriter-key-gold.webp` (`12.8 KB`, `0` code references) was deleted in Wave 6 (`W6-S6-01`).

---

## Shipped 24-Asset Inventory (`OD-W5-01` + `OQ-WF6-R3-01` + `W6-S1-01`)

| Asset (`assets/`) | Dimensions | Source | Role & Visual Spec |
|---|---:|---|---|
| `cover-hero.webp` | `1440x810` | Painted plate | Full-bleed golden-hour Bathhouse Row & 1924 Third Arlington veranda panorama |
| `veranda-table.webp` | `1440x810` | Painted plate | Sun-washed painted slate-sage 1920s veranda planks (`OQ-WF6-R3-01` Option A, Daylight desktop `>= 768px`) |
| `table-walnut-night.webp` | `1440x810` | Painted plate | Oiled dark American walnut study desk w/ warm 2800 K tungsten falloff & subtle emerald-glass banker's-lamp rim cast (`OQ-WF6-R3-01` Option A, Night desktop `>= 768px`) |
| `paper-newsprint.webp` | `512x512` | Painted plate | Seamless warm cotton-rag newsprint tile (Daylight sheet stock) |
| `paper-newsprint-night.webp` | `512x512` | Painted plate | Seamless warm dark espresso cotton-rag paper tile (Night Lamp sheet stock) |
| `masthead-engraving.webp` | `1120x306` | Transparent woodcut (`opaquePaperInteriorPx: 0`) | HABS 1924–1930 Bathhouse Row architectural steel-plate engraving keyed from pure `#FFFFFF` studio white |
| `masthead-engraving-night.webp` | `1120x306` | Transparent gold-leaf intaglio (`opaquePaperInteriorPx: 0`) | Hot-foil antique gold-leaf steel-plate engraving on transparent alpha for Night Cover |
| `clip-geology.webp` | `768x432` | Painted editorial plate (`hueGuard: habs-drab-tufa`) | Beat 1: HABS Maurice Historic Display Spring — circular stone basin, dark wrought-iron grate, white thermal steam, drab slate-gray tufa (`orangeSharePct = 0%`, `turquoiseSharePct = 0%`) |
| `clip-landmarks.webp` | `768x432` | Painted editorial plate | Beat 2: Central Avenue & Bathhouse Row 1920s linen-postcard editorial plate |
| `clip-civic.webp` | `768x432` | Painted editorial plate | Beat 3: Spa City Sports, Arts & Civic Life 1920s editorial plate |
| `clip-legends.webp` | `768x432` | Painted editorial plate | Beat 4: Legends & Oddities atmospheric 1920s twilight veranda editorial plate (zero violence) |
| `typewriter-key-ivory.webp` | `224x224` | Blender 5.2 Cycles | 1920s Royal/Underwood domed ivory enamel circular keycap in machined brushed-brass ring |
| `typewriter-key-ebony.webp` | `224x224` | Blender 5.2 Cycles | Glossy dark-espresso ebony circular keycap in machined brushed-brass ring (Night Lamp) |
| `typewriter-key-active.webp` | `224x224` | Blender 5.2 Cycles | Pressed/selected heritage-navy enamel circular keycap in glowing antique-gold brass ring |
| `action-key-ivory.webp` | `224x140` | Blender 5.2 Cycles | 9-slice rectangular brushed-brass & ivory enamel typewriter action bar |
| `action-key-ebony.webp` | `224x140` | Blender 5.2 Cycles | 9-slice rectangular brushed-brass & dark ebony action bar (Night Lamp) |
| `action-key-gold.webp` | `224x140` | Blender 5.2 Cycles | 9-slice rectangular brushed-brass gilded Notes-ON latched action bar |
| `action-key-navy.webp` | `224x140` | Blender 5.2 Cycles | 9-slice rectangular velvet-navy enamel & antique-gold brass Hint action bar |
| `tray-frame-brass.webp` | `512x512` | Blender 5.2 Cycles | 9-slice (`slice: 112`) recessed oiled-walnut & stepped Art Deco brass compositor's tray frame |
| `broadsheet-clasp.webp` | `360x220` | Blender 5.2 Cycles | Burnished antique-brass spring pressroom folio clasp w/ crimson-oxblood enamel crest & brass diamond |
| `prop-cedar-pencil.webp` | `960x180` | Blender 5.2 Cycles | Hexagonal golden-yellow `#2` cedar pencil w/ sharpened graphite tip, crimped brass ferrule & coral eraser |
| `prop-bevel-eraser.webp` | `320x200` | Blender 5.2 Cycles | Two-tone vulcanized coral & slate beveled rubber eraser w/ embossed cream paper sleeve |
| `prop-brass-loupe.webp` | `320x320` | Blender 5.2 Cycles | Knurled antique-brass copy-editor's magnifying loupe w/ convex glass lens & turned ebony handle |
| `seal-wax-brass.webp` | `256x256` | Blender 5.2 Cycles | Scalloped brass rosette & poured crimson wax Master Archivist seal w/ 8-point compass star |

---

## Painted Plate Prompts (`11` Plates)

### 1. `cover-hero` (`1440x810`, `art-src/painted/cover-hero.jpg`)
> Full-bleed 16:9 golden-hour 1920s American editorial gouache and linen-postcard panoramic illustration of Hot Springs, Arkansas Central Avenue and Bathhouse Row seen from a sunlit veranda overlooking the 1924 twin-towered Third Arlington Hotel, Hale, Fordyce, and Quapaw domed bathhouses, Southern magnolias, and misty Ouachita pine ridges under warm amber morning sky. Crisp painterly brushwork, museum-grade depth, zero text, zero watermarks, zero borders.

### 2. `veranda-table` (`1440x810`, `art-src/painted/veranda-table.jpg` — `OQ-WF6-R3-01` Option A)
> Full-bleed 16:9 strict top-down flat-lay texture of wide sun-washed painted wooden 1920s Hot Springs veranda table planks in muted historic slate-sage porch paint (`#5C6E63`–`#7B8D81`), subtle natural wood grain beneath matte paint, crisp dark horizontal plank seams with gentle bevel patina, soft warm morning veranda light and subtle corner vignetting. Zero objects, zero papers, zero text, zero borders.

### 3. `table-walnut-night` (`1440x810`, `art-src/painted/table-walnut-night.jpg` — `OQ-WF6-R3-01` Option A)
> Full-bleed 16:9 strict top-down flat-lay texture of a rich dark hand-rubbed oiled American walnut study desk (`#1C140E`–`#2F2016`), fine longitudinal wood grain, warm 2800 K golden tungsten lamp falloff across upper-center paired with a subtle, tasteful translucent emerald-glass banker's-lamp rim glow (`#123D2B`–`#1D5A3F`) kissing only the upper-left desk perimeter, deep espresso-walnut center and lower-right. Zero physical lamp, zero objects, zero text.

### 4. `paper-newsprint` & 5. `paper-newsprint-night` (`512x512`, `art-src/painted/paper-newsprint.{jpg,webp}`)
> Seamless tileable 1:1 macro scan of vintage 1920s cotton-rag broadsheet newsprint paper stock (`paper-newsprint`: warm cream parchment `#F3E9D2` with faint cellulose fibers and soft press tooth; `paper-newsprint-night`: warm dark espresso rag paper `#1E1A16` derived for Night Lamp low-glare reading). Zero stains, zero text, zero borders.

### 6. `masthead-engraving` & 7. `masthead-engraving-night` (`1120x306`, `art-src/painted/masthead-engraving.{jpg,webp}`)
> Slim ~3.65:1 horizontal panoramic 1924–1930 American broadsheet steel-plate architectural engraving of Hot Springs, Arkansas Central Avenue on flat pure `#FFFFFF` studio white (zero cream tint, zero border box): left-to-right HABS-accurate 1924 Third Arlington Hotel twin bell-domed towers, Hale Bathhouse hip roof + low Mission gable, Fordyce Bathhouse twin hipped pavilions + flat parapet, Quapaw Bathhouse octagonal drum + chevron half-ellipse dome + lantern, flat-crowned stepped Art Deco Medical Arts Building, Southern magnolias, cast-iron globe street lamps along engraved baseline rule, and crosshatched Ouachita hills. `masthead-engraving` keyed via `keyPaperLuma` (`opaquePaperInteriorPx: 0`); `masthead-engraving-night` rendered as transparent hot-foil antique gold-leaf engraving (`opaquePaperInteriorPx: 0`) for Night Lamp Cover.

### 8. `clip-geology` (`768x432`, `art-src/painted/clip-geology.jpg` — `W6-S1-01`, `CD-WF3-05`)
> Full-bleed 16:9 richly tinted 1920s American heritage editorial lithograph / intaglio plate illustration of Hot Springs National Park's Maurice Historic Display Spring: weathered circular carved limestone spring basin fitted with a dark wrought-iron viewing grate over dark reflective slate-charcoal thermal water, soft translucent white steam rising toward muted Ozark pine/oak trees, terraced shelves of authentic DRAB GRAY-SLATE layered carbonate tufa rock and dark Arkansas novaculite ledges with restrained olive-emerald Phormidium moss wisps in damp crevices. Strictly ZERO golden-orange Yellowstone travertine, ZERO turquoise/cyan water, ZERO borders, ZERO text, ZERO people. Verified via `hueAudit` (`orangeSharePct: 0%`, `turquoiseSharePct: 0%`).

### 9. `clip-landmarks` (`768x432`, `art-src/painted/clip-landmarks.jpg`)
> Full-bleed 16:9 richly tinted 1920s linen-postcard editorial plate of Central Avenue & Bathhouse Row promenade in Hot Springs, Arkansas: stately Spanish Colonial and Renaissance Revival bathhouse facades, arched brick colonnade, twin-towered Arlington rising beyond flowering magnolias, vintage cast-iron five-globe street lamps, and warm morning sunlight. Zero text, zero modern cars, zero borders.

### 10. `clip-civic` (`768x432`, `art-src/painted/clip-civic.jpg`)
> Full-bleed 16:9 richly tinted 1920s American editorial plate celebrating Hot Springs Spa City spring-training baseball diamonds, bandstand promenade concerts, and oak-shaded civic park life in warm archival gouache and intaglio ink linework. Zero text, zero trademark logos, zero borders.

### 11. `clip-legends` (`768x432`, `art-src/painted/clip-legends.jpg`)
> Full-bleed 16:9 richly tinted 1920s twilight editorial plate depicting an atmospheric gas-lit Hot Springs historic stone veranda corridor, mist-veiled hillside arches, and warm glowing parlor windows evoking Spa City folklore and architectural mystery. Zero violence, zero weapons, zero named historical figures, zero text, zero borders.

---

## Blender 5.2 Cycles AgX Procedural Hardware (`13` Assets)

All 13 3D tactile hardware and desk-prop assets are deterministically generated from `art-src/blender/press_hardware.py` (`Blender 5.2.3 LTS`, `Cycles`, `AgX - Punchy`, `96` samples, transparent film RGBA PNG -> WebP via `npm run pack:art`):
- **Command:** `"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --factory-startup --python art-src/blender/press_hardware.py -- art-src/blender/renders`
- **Circular Royal/Underwood Typewriter Keys (`224x224`):** `typewriter-key-ivory`, `typewriter-key-ebony`, `typewriter-key-active` (lathed brushed-brass chamfered bezel ring, dark fillet groove, domed clear-coated glass-enamel keycap).
- **Rectangular 9-Slice Action Bars (`224x140`):** `action-key-ivory`, `action-key-ebony`, `action-key-gold`, `action-key-navy` (stepped brushed-brass outer bezel, recessed inner groove, enamel plate rendered at `256x160` -> packed `224x140`, mounted via CSS 9-slice `border-image`).
- **Compositor Tray & Folio Hardware:** `tray-frame-brass` (`512x512`, `TRAY_FRAME_SLICE = 112` oiled walnut + stepped brass frame), `broadsheet-clasp` (`360x220`, spring brass clip w/ oxblood enamel crest & brass diamond), `seal-wax-brass` (`256x256`, scalloped brass rosette + poured crimson wax + 8-point compass star).
- **1:1 Desk Tool Props (`OD-W5-01`):** `prop-cedar-pencil` (`960x180`), `prop-bevel-eraser` (`320x200`), `prop-brass-loupe` (`320x320`).
