# Central Avenue Sudoku — Art Generation Prompts & Pack Log (`art-src/PROMPTS.md`)

- **Title**: Central Avenue Sudoku (*The Central Avenue Press · Est. 1924 · Heritage Print Edition*)
- **Generator**: Gemini image generation (`image-generator` / `generate_image`)
- **Date**: 2026-12-05
- **Historical & Style References**: `research/visual-style-guide.md`, `research/geography-lakes-mountains.md`, `wf-3/CONTRACT.md` (§2C, §3A, §4C, `CD-WF3-04`, `CD-WF3-05`), `wf-6/CONTRACT.md` (§3.2, `CD-WF6-05`)
- **Provenance Policy (Decisions 4, 51, 136)**: Raw master files live strictly in gitignored `art-src/raw/` (never staged or committed). The in-game Colophon displays a single plain vendor-neutral credit line (*"Original woodcut and desk illustrations were created with AI image tools."*).
- **Matte & Polarity Contract (`CD-WF6-05`)**: All 5 woodcut/engraving assets were generated on flat uniform pure `#FFFFFF` studio white (zero cream tint, zero paper texture, zero border box) and packed via `npm.cmd run pack:art` (`shared/test-harness/art-pack.mjs`) using global luminance keying `keyPaperLuma` (`chroma <= 36 && Y >= 230 -> alpha 0`, smooth ramp `Y in [205..230]`) + pre-halving RGB ink defringing before the 2:1 halving loop + Chromium post-pack pixel audit (`opaquePaperInteriorPx === 0` across all 5 woodcuts). Night Lamp inversion uses the single SVG `<filter id="hsg-night-woodcut">` `<feColorMatrix>` (`0 B` duplicate Night WebP pack).

## Wave-5 Skeuomorphic Upgrade (`OD-W5-01`, 25 WebPs — `1,332.0 KB <= 3,584 KB`)

Under Owner Directive `OD-W5-01`, the visual asset suite expanded from the initial 6 dry-matte proof WebPs to **25 museum-grade skeuomorphic WebPs** (`1,332.0 KB` / `1.30 MB` vs. `3,584 KB` ceiling; `opaquePaperInteriorPx === 0` across all keyed transparent engravings and plates), combining **11 painted 1920s Bathhouse Row & linen-postcard plates** with **14 physically raytraced Blender 5.2 Cycles 3D hardware renders** (`art-src/blender/press_hardware.py`):

| Asset (`assets/`) | Dimensions | Source | Role & Visual Spec |
|---|---:|---|---|
| `cover-hero.webp` | `1440x810` | Painted plate | Full-bleed golden-hour Bathhouse Row & 1924 Third Arlington veranda panorama |
| `veranda-table.webp` | `1440x810` | Painted plate | Warm oiled-walnut broadsheet desk planks (Daylight desktop `>= 768px`) |
| `table-walnut-night.webp` | `1440x810` | Painted plate | Warm 2800 K banker's-lamp tungsten oiled-walnut study desk (Night desktop `>= 768px`) |
| `paper-newsprint.webp` | `512x512` | Painted plate | Seamless warm cotton-rag newsprint tile (Daylight sheet background) |
| `paper-newsprint-night.webp` | `512x512` | Painted plate | Seamless dark warm espresso rag paper tile (Night sheet background) |
| `masthead-engraving.webp` | `1120x306` | Painted plate (`opaquePaperInteriorPx: 0`) | Full-detail Bathhouse Row architectural steel-plate engraving on pure `#FFFFFF` keyed alpha |
| `masthead-engraving-night.webp` | `1120x306` | Gold-leaf intaglio (`opaquePaperInteriorPx: 0`) | Hot-foil antique gold-leaf steel-plate engraving on pure transparent alpha for Night Cover |
| `clip-geology.webp` | `768x432` | Painted plate (`opaquePaperInteriorPx: 0`) | Full-color 1920s linen-postcard plate — Beat 1: Thermal Valley & Alpha Fault |
| `clip-landmarks.webp` | `768x432` | Painted plate (`opaquePaperInteriorPx: 0`) | Full-color 1920s linen-postcard plate — Beat 2: Central Avenue & Landmarks |
| `clip-civic.webp` | `768x432` | Painted plate (`opaquePaperInteriorPx: 0`) | Full-color 1920s linen-postcard plate — Beat 3: Spa City Sports, Arts & Civic Life |
| `clip-legends.webp` | `768x432` | Painted plate (`opaquePaperInteriorPx: 0`) | Full-color 1920s linen-postcard plate — Beat 4: Legends & Oddities (non-violent folklore) |
| `typewriter-key-{ivory,ebony,active,gold}.webp` | `224x224` (x4) | Blender 5.2 Cycles | 3D turned brass-ring & glass-enamel circular 1920s Royal/Underwood typewriter keys |
| `action-key-{ivory,ebony,gold,navy}.webp` | `224x140` (x4) | Blender 5.2 Cycles | 3D rectangular brushed-brass typewriter shift/tab action bars (idle, Notes gold, Hint velvet-navy) |
| `tray-frame-brass.webp` | `512x512` | Blender 5.2 Cycles | 9-slice (`slice: 112`) oiled-walnut & stepped Art Deco brass compositor's tray frame |
| `broadsheet-clasp.webp` | `360x220` | Blender 5.2 Cycles | Burnished antique-brass spring folio clip with crimson-oxblood enamel crest & brass diamond |
| `prop-cedar-pencil.webp` | `960x180` | Blender 5.2 Cycles | Hexagonal yellow `#2` cedar pencil with heritage-green crimped brass ferrule & coral eraser |
| `prop-bevel-eraser.webp` | `320x200` | Blender 5.2 Cycles | Two-tone vulcanized coral/slate beveled eraser with embossed cream letterpress paper sleeve |
| `prop-brass-loupe.webp` | `320x320` | Blender 5.2 Cycles | Knurled antique-brass editor's magnifying loupe with clear optical glass meniscus & ebony handle |
| `seal-wax-brass.webp` | `256x256` | Blender 5.2 Cycles | Scalloped brass rosette & poured crimson wax press seal (Folded Sheet, Keepsake & Master Archivist) |

### Legacy Wave-3 6-WebP Baseline Reference (`151.6 KB`)

| Asset | Dimensions | Packed Bytes | Packed KB | Budget | `opaquePaperInteriorPx` | Load Policy |
|---|---:|---:|---:|---:|---:|---|
| `assets/masthead-engraving.webp` | `960x180` | `44,268` | `43.2 KB` | `<= 45 KB` | `0` | Cover engraving (`?art=0` `< 2 KB` inline SVG fallback) |
| `assets/veranda-table.webp` | `1024x640` | `12,018` | `11.7 KB` | `<= 75 KB` | n/a (opaque) | Daylight desktop `>= 768px` ONLY (`0 B` mobile & Night Lamp) |
| `assets/clip-geology.webp` | `480x270` | `24,990` | `24.4 KB` | `<= 25 KB` | `0` | Lazy Scrapbook Beat 1 (excluded from `isIdle()`) |
| `assets/clip-landmarks.webp` | `480x270` | `23,250` | `22.7 KB` | `<= 25 KB` | `0` | Lazy Scrapbook Beat 2 (excluded from `isIdle()`) |
| `assets/clip-civic.webp` | `480x270` | `25,334` | `24.7 KB` | `<= 25 KB` | `0` | Lazy Scrapbook Beat 3 (excluded from `isIdle()`) |
| `assets/clip-legends.webp` | `480x270` | `25,334` | `24.7 KB` | `<= 25 KB` | `0` | Lazy Scrapbook Beat 4 (excluded from `isIdle()`) |
| **Total (6 WebPs)** | — | **`155,194`** | **`151.6 KB`** | **`<= 220 KB`** | **`0` across all 5 woodcuts** | `68.4 KB` headroom under `220 KB` hard ceiling |

---

## 1. `masthead-engraving.webp` (Pilot Asset — HABS 1924–1930 Central Avenue Skyline)

- **Target**: `960x180` (`fit: "contain"`, `trim: true`, `keyPaperLuma: true`, `alphaStep: 25`, `quality: 0.78`)
- **HABS Verification**: Twin-towered 1924 Third Arlington Hotel (left), Hale Bathhouse hip roof + low one-story porch Mission bell gable, Fordyce Bathhouse twin low hipped end pavilions flanking flat parapet + lozenge band, Quapaw Bathhouse octagonal drum + chevron-patterned half-ellipse dome + cupola lantern, strictly flat-crowned stepped Art Deco 1929–30 Medical Arts Building (right), Southern magnolia canopies, Central Avenue cast-iron globe street lamps along baseline rule, crosshatched Ouachita hills. Zero text, zero pointed Gothic spire, zero 1983 observation tower.
- **Base Generation Prompt (`16:9`)**:

> A slim, wide ~5:1 horizontal panoramic vintage 1924-1930 American broadsheet copperplate and woodcut engraving illustration of the Hot Springs, Arkansas Central Avenue skyline, viewed straight-on in crisp orthographic architectural elevation. The entire panoramic skyline forms a low, wide horizontal band occupying only the middle third vertically of the 16:9 canvas (about 30% of image height, spanning 94% of image width) with huge empty pure #FFFFFF studio white margins above and below.
>
> Five clearly separated, distinct HABS-accurate architectural buildings arranged left to right along one continuous crisp horizontal engraved baseline rule:
> 1. Far left: 1924 Third Arlington Hotel — wide symmetrical Spanish Colonial Revival hotel block crowned by twin matching bell-domed towers.
> 2. Center-left (first bathhouse): Hale Bathhouse — low wide building with a broad hipped roof and a low one-story front porch carrying a small double-curved Mission bell gable positioned well below the main roof eaves.
> 3. Center-left (second bathhouse, separate building to the right of Hale): Fordyce Bathhouse — distinct Renaissance Revival bathhouse with two low hipped end pavilions flanking a flat horizontal central parapet, arched windows, and subtle lozenge brickwork lines (NO dome on Fordyce).
> 4. Center (third bathhouse, focal bathhouse peak to the right of Fordyce): Quapaw Bathhouse — wide Spanish Colonial Revival facade topped by its signature tall octagonal drum and half-ellipse chevron-patterned dome with a small cupola lantern.
> 5. Center-right skyline anchor: 1929-1930 Medical Arts Building — dignified 16-story strictly FLAT-CROWNED stepped Art Deco limestone skyscraper slab with strong vertical piers and two clean horizontal setback shoulders, ending in a strictly flat horizontal roof (absolutely NO pointed spire, NO pyramid, NO needle). Keep its height proportional so the whole skyline fits comfortably within a ~5:1 wide horizontal strip.
>
> Foreground & background details: Rounded Southern magnolia tree canopies neatly tucked between the buildings, plus exactly THREE clearly visible slender dark cast-iron Central Avenue street lamp posts in the clear foreground along the baseline rule, each topped with five small pure #FFFFFF white round globes (one center top globe and four side arm globes). Behind the buildings, low crosshatched pine-and-oak Ouachita mountain hillside contours (NO observation tower on the hill).
>
> Strict 3-ink dry-matte 1920s newspaper woodcut line engraving and crosshatching ONLY: deep warm lampblack (#1E1A17) fine engraving linework, muted slate-navy (#4A5675) architectural hatching and roof shading, and subtle dark mineral-sage (#216343) accents on magnolia foliage and cast-iron lamp posts.
> MANDATORY BACKGROUND: Flat uniform pure #FFFFFF studio white everywhere in the sky, margins, open windows, arches, dome chevron highlights, and lamp globes—zero cream tint, zero paper texture, zero sky wash, zero gray tone, zero border box, zero vignette.
> HARD BANS: ZERO text, ZERO letters, ZERO words, ZERO numbers, ZERO signs, ZERO pointed spire on the skyscraper, ZERO mountain tower, ZERO palm trees, ZERO gradients.

- **Refinement Edit Prompt (`16:9`, applied to base image)**:

> Edit this exact panoramic 1924-1930 Hot Springs architectural engraving illustration while preserving all five buildings, their exact HABS architectural details, the crosshatched Ouachita mountain contours, the rounded mineral-sage magnolia canopies, the crisp 3-ink woodcut linework (#1E1A17 lampblack, #4A5675 slate-navy, #216343 mineral-sage), and the flat uniform pure #FFFFFF studio white background.
>
> Make only these two precise refinements:
> 1. Street lamp posts: Reduce the street lamp posts from six down to EXACTLY THREE clearly visible slender dark cast-iron Central Avenue street lamp posts along the horizontal baseline rule (placed cleanly between Arlington and Hale, between Fordyce and Quapaw, and between Quapaw and the Medical Arts Building; remove the far-left lamp post, the far-right lamp post, and the lamp post between Hale and Fordyce). Make sure each of the three remaining lamp posts clearly shows five small pure #FFFFFF white round globes (one top center globe plus four side-arm globes).
> 2. Proportions: Gently make the panoramic skyline band slightly slimmer vertically (about 5:1 overall width-to-height ratio, centered vertically in the middle third of the 16:9 canvas with generous pure #FFFFFF white margins above and below), slightly reducing the overall height of the Medical Arts Building skyscraper by about 10% while keeping it clearly the tallest, dignified flat-crowned stepped Art Deco slab on the right.
>
> Keep pure #FFFFFF white background everywhere (no text, no letters, no numbers, no borders, no paper texture, no spires, no mountain tower).

---

## 2. `veranda-table.webp` (Daylight Desktop `>= 768px` Matte Porch Surface)

- **Target**: `1024x640` (`fit: "cover"`, `toneGrade: { targetRgb: [64, 74, 67], contrast: 0.72 }`, `quality: 0.78`)
- **Surface Verification**: Straight-down 90-degree flat-lay of 4 dressed horizontal matte slate-sage painted tongue-and-groove planks (`#404A43` mean RGB, `11.8% <= 18%` local brightness delta), faint lower-right dry-matte glass condensation ring ghost, zero objects, zero walnut/brown wood, zero specular gloss.
- **Exact Prompt (`16:9`)**:

> Strictly straight-down 90-degree orthographic top-down flat-lay surface texture of a quiet, evenly lit painted wooden porch tabletop from a 1920s veranda, filling the entire frame edge to edge with no borders and zero perspective tilt. Four wide, horizontal, dressed tongue-and-groove wooden planks run seamlessly left to right across the frame, separated only by thin, quiet, recessed dark seam grooves. The wood is fully opaque painted in a muted mid-dark slate-sage green-gray color (#3D4941 to #474B44), desaturated and calm with very low contrast variation across the entire surface. Completely dry, flat, chalky-matte hand-brushed linseed oil paint finish showing only subtle soft brushstroke texture and gentle underlying wood grain beneath the opaque slate-sage paint, with zero bare brown wood, zero glossy reflections, and zero specular highlights. Tucked quietly near the bottom-right outer corner is one single very faint, subtle, dry-matte circular condensation ring ghost from a cold water glass. Gentle, very subtle matte edge darkening toward the outer edges of the frame. Completely empty tabletop surface with no objects, no glasses, no coasters, no paper, no leaves, and no text.

---

## 3. `clip-geology.webp` (Beat 1: The Thermal Valley — Springs, Tufa & Novaculite)

- **Target**: `480x270` (`fit: "contain"`, `trim: true`, `keyPaperLuma: true`, `alphaStep: 51`, `quality: 0.74`)
- **Historical & Style Verification**: Circular stone Display Spring basin + domed cast-iron grate, delicate black-line rising steam wisps over pure white paper, 4 cascading scalloped drab-white carbonate tufa terraces with open-paper lit tops and crosshatched undercuts, flanking fractured novaculite rock ledges tapering naturally to pure `#FFFFFF` white, 4 tiny mineral-sage fern sprigs. Zero Yellowstone orange travertine, zero text, zero solid gray fills.
- **Exact Prompt (`16:9`)**:

> 1924 American newspaper broadsheet editorial woodcut line engraving, 16:9 horizontal floating spot vignette isolated on a completely pure flat #FFFFFF studio white background with generous empty pure white margins on all four sides and completely empty pure #FFFFFF white sky above. Pure open-paper pen-and-ink woodcut crosshatching style with ZERO solid gray fills, ZERO painted washes, ZERO paper grain, ZERO cream tint, and ZERO rectangular framing: all lit rock faces, tufa ledges, stone rims, and steam remain pure #FFFFFF unpainted white paper, defined solely by crisp lampblack #1E1A17 woodcut linework and restrained slate-navy #4A5675 linear crosshatching, with only tiny sparse mineral-sage #216343 accents on 3 to 4 small fern sprigs. Depict a compact, gracefully tapered unframed floating spot vignette centered horizontally along a clean engraved baseline: at center-top, a low circular dressed-stone spring basin topped by a small vintage domed cast-iron Display Spring grating, with 3 to 4 delicate rising steam wisps drawn purely as thin curved black engraving lines over empty #FFFFFF white space; in the center foreground, 3 to 4 cascading scalloped carbonate tufa terrace lobes flowing gently down from the basin with pure #FFFFFF unpainted white top surfaces and crisp black crosshatched undercuts; flanking left and right foreground, compact angular fractured novaculite rock ledges with pure white lit facets that taper naturally and fade organically into pure #FFFFFF white paper at the left and right ends, accented by 3 to 4 tiny mineral-sage fern sprigs. Strictly NO trees, NO forest backdrop, NO background foliage, NO rectangular edges, NO border box, NO gray paint fills, NO text, NO letters, NO numbers, NO humans.

---

## 4. `clip-landmarks.webp` (Beat 2: Central Avenue & Landmarks)

- **Target**: `480x270` (`fit: "contain"`, `trim: true`, `keyPaperLuma: true`, `alphaStep: 32`, `quality: 0.76`)
- **Historical & Style Verification**: Quapaw Bathhouse octagonal drum + chevron dome + cupola lantern + strictly abstract geometric scrollwork cartouche (zero face) over Spanish Colonial arched doorway paired with flat-crowned stepped Art Deco 1929–30 Medical Arts Building + sunburst bronze door grillework, 5-globe street lamp, and magnolia bough. Zero Gothic spire, zero faces, zero logos or text.
- **Exact Prompt (`16:9`)**:

> A vintage 1924-1930 American broadsheet copperplate and woodblock engraving spot vignette on a completely flat, uniform pure #FFFFFF studio white background with generous clean pure white margins around all edges, zero border box, zero paper texture, zero cream tint, and zero sky wash. Centered in the 16:9 frame is an unframed horizontal architectural editorial woodcut illustration pairing two iconic Hot Springs Central Avenue landmarks along a clean horizontal engraved ground line: On the left-center, the Quapaw Bathhouse featuring its wide octagonal drum and half-ellipse chevron-patterned tiled dome topped by a small cupola lantern, with a strictly abstract geometric scrollwork oval ornamental cartouche (no faces, purely ornamental floral and geometric scrolls) set above a Spanish Colonial arched doorway, with pure #FFFFFF white window openings and dome chevron light bands. On the right, the 1929-1930 Medical Arts Building, a tall flat-crowned stepped Art Deco tower with a strictly flat stepped horizontal roofline (absolutely no pointed spire or Gothic pinnacle), strong vertical limestone piers, crisp recessed vertical window bays in pure #FFFFFF white, and an ornate Art Deco entrance arch with geometric sunburst door grillework at street level. In the foreground along the clean engraved ground line stands one slender dark cast-iron street lamp post topped with five small pure #FFFFFF white round globes (one top center globe and four side arm globes) beside a small blooming magnolia bough. Crisp 1920s newspaper woodcut line engraving and parallel hatching using strictly three dry-matte inks on pure #FFFFFF white: deep warm lampblack (#1E1A17) primary linework and shadows, muted slate-navy (#4A5675) architectural shading and crosshatching, and restrained dark mineral-sage (#216343) accents only on the magnolia leaves and subtle cast-iron lamp post trim. Absolutely no text, no letters, no numbers, no logos, no human faces, no people, no paper grain.

---

## 5. `clip-civic.webp` (Beat 3: Spa City Sports, Arts & Civic Life)

- **Target**: `480x270` (`fit: "contain"`, `trim: true`, `keyPaperLuma: true`, `alphaStep: 64`, `quality: 0.74`)
- **Historical & Style Verification**: Unbranded 1924 spring-suspended round carbon radio microphone paired with unbranded 1920s decorative gabled horse racecourse grandstand and wooden rail fence with two tiny blank brick-crimson roof pennants. Zero station call letters, zero track names, zero text, zero beige/cream wash.
- **Base Generation Prompt (`16:9`)**:

> A clean, unframed horizontal 1924 American broadsheet copperplate and woodblock engraving spot vignette on a completely flat, uniform pure #FFFFFF studio white background. Centered with generous clean pure white margins around all edges, zero border box, zero paper grain, zero cream tint, zero sky wash. On the left foreground sits a classic unbranded 1924 spring-suspended round carbon radio broadcast microphone: a clean circular metal ring holding a smaller round perforated disc microphone at its center, suspended by delicate radial coil springs, mounted on a classic circular weighted tabletop base stand; the circular ring and microphone disc have zero lettering, zero logos, and completely blank metal surfaces, with pure #FFFFFF white showing through the open spaces inside the ring. Extending smoothly into the right midground and background is an unbranded vintage 1920s timber-and-steel horse racecourse grandstand roofline featuring decorative gabled eaves, tiered open-truss roof framing, and two tiny blank unlettered triangular pennants on the roof peaks, set above a clean white-engraved wooden racecourse rail fence receding in perspective to a crisp engraved horizontal baseline. Crisp 1920s newspaper line engraving and woodcut crosshatching using strictly three dry-matte inks: deep warm lampblack (#1E1A17) for sharp primary linework and contours, muted slate-navy (#4A5675) for architectural shadow hatching and depth, and restrained brick-crimson (#A82614) exclusively on the two tiny blank triangular grandstand roof pennants. Completely free of any text, letters, numbers, station call letters, signage, banners with words, logos, or modern microphones; all open background, open ring interior, and rail gaps are pure #FFFFFF white.

- **Refinement Pass 1 (Centering & Tapered Right Edge)**:

> Refine this 1924 broadsheet engraving spot vignette so it is cleanly centered with generous uniform pure #FFFFFF white margins on all four sides (especially adding more pure #FFFFFF white margin on the right edge) and so the right end of the grandstand roof and wooden racecourse rail fence tapers or finishes naturally as an uncropped architectural vignette rather than stopping abruptly near the right frame edge. Keep the exact unbranded 1924 spring-suspended round carbon radio microphone on the left, the exact decorative gabled grandstand roofline with two tiny blank brick-crimson (#A82614) triangular pennants, the exact crisp warm lampblack (#1E1A17) copperplate engraving linework and muted slate-navy (#4A5675) hatching, and the completely flat pure #FFFFFF studio white background with zero text, zero letters, zero numbers, and zero paper texture.

- **Refinement Pass 2 (Strict 3-Ink Palette Lock)**:

> Strictly enforce the 3-ink dry-matte newspaper woodcut palette on this exact illustration: completely remove the warm tan and beige shading on the right side gable wall and right stair rail wall of the grandstand so those areas use ONLY pure #FFFFFF white background with crisp deep warm lampblack (#1E1A17) engraving lines and muted slate-navy (#4A5675) hatching, matching the left gables. Keep the exact composition, generous pure #FFFFFF margins on all four sides, the exact unbranded 1924 spring-suspended round carbon radio microphone on the left, the exact decorative gabled grandstand and wooden racecourse rail fence on the right, and keep brick-crimson (#A82614) strictly limited to the two tiny unlettered triangular roof pennants. Zero beige, zero cream, zero tan, zero extra colors, zero text, zero letters, zero numbers, pure flat #FFFFFF white background.

---

## 6. `clip-legends.webp` (Beat 4: Legends & Oddities — Non-Violent Period Folklore)

- **Target**: `480x270` (`fit: "contain"`, `trim: true`, `keyPaperLuma: true`, `alphaStep: 32`, `quality: 0.76`)
- **Historical & Style Verification**: 1920s pinched-crown felt fedora with dark grosgrain ribbon, 5-globe Central Avenue veranda street lamp silhouette (pure `#FFFFFF` globes), completely blank unnumbered oval brass hotel key fob + skeleton key in warm dark ochre `#854B00`. Zero weapons, zero violence, zero real-person likenesses, zero room numbers (`443`/`442`), zero text (`Decision 52`, `CD-WF3-05`).
- **Exact Prompt (`16:9`)**:

> A refined 1920s American broadsheet copperplate and woodblock engraving spot vignette, unframed and centered on a completely flat, uniform pure solid white (#FFFFFF) background with generous clean white margins on all sides. Authentic dry-matte 3-ink newspaper engraving style using crisp deep warm lampblack (#1E1A17) primary etched linework and fine woodcut crosshatching, muted slate-navy (#4A5675) used exclusively for crosshatched shading and engraved shadow lines (not solid flat vector fills), and restrained warm dark ochre (#854B00) ink accents and hatched shading on the brass key fob and skeleton key. Strictly three classic 1920s Hot Springs props arranged gracefully along a clean engraved horizontal baseline: (1) Left-center foreground: a classic 1920s pinched-crown felt fedora hat resting at a slight jaunty angle, rendered with crisp lampblack contour lines, parallel woodcut shading, and muted slate-navy crosshatched shadows and dark grosgrain ribbon band; (2) Background center-right: the silhouetted upper head and fluted post of an iconic vintage 5-globe veranda street lamp clearly displaying five distinct white glass globes—one taller center top globe at the apex and four separate side globes mounted on four graceful curved cast-iron scroll brackets (two side arm globes on the left and two side arm globes on the right in slight three-quarter perspective so all five globes are cleanly visible and separated), with every globe filled pure solid white (#FFFFFF); (3) Right foreground: an antique oval brass hotel key fob attached by a small ring to a vintage skeleton key lying flat beside the hat, accented in restrained warm dark ochre (#854B00) and lampblack engraving—the oval key fob face is completely blank and smooth inside its delicate decorative engraved border, with ZERO digits, ZERO room numbers, ZERO letters, and ZERO text. Pure #FFFFFF white background, zero paper texture, zero cream tint, zero border box, zero smoke, zero weapons, zero human faces.
