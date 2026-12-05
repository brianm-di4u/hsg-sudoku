// Layer 1: Curated 28-entry Hot Springs Press Clippings (4 Beats x 7) + build-only dual provenance.
// Player-facing runtime records omit build-only URLs and review flags so index.html ships zero external URLs.

export const CLIPPING_BEATS = Object.freeze([
  Object.freeze({
    id: 1,
    slug: 'geology',
    title: 'Thermal Waters & Geology',
    shortTitle: 'Thermal Waters',
    sealName: 'Thermal Survey',
    beatAssetId: 'clip-geology.webp',
    rangeStart: 1,
    rangeEnd: 7,
  }),
  Object.freeze({
    id: 2,
    slug: 'landmarks',
    title: 'Central Avenue & Landmarks',
    shortTitle: 'Central Ave.',
    sealName: 'Central Ave Beat',
    beatAssetId: 'clip-landmarks.webp',
    rangeStart: 8,
    rangeEnd: 14,
  }),
  Object.freeze({
    id: 3,
    slug: 'civic',
    title: 'Spa City Sports, Arts & Civic Life',
    shortTitle: 'Civic & Sports',
    sealName: 'Civic Desk',
    beatAssetId: 'clip-civic.webp',
    rangeStart: 15,
    rangeEnd: 21,
  }),
  Object.freeze({
    id: 4,
    slug: 'legends',
    title: 'Legends & Oddities',
    shortTitle: 'Legends',
    sealName: 'Folklore File',
    beatAssetId: 'clip-legends.webp',
    rangeStart: 22,
    rangeEnd: 28,
  }),
]);

// 7:1 Beat woodcut recombination (WF-3 M-10): distinct focal crop windows, alternating float,
// 3 rotated/mirrored scissor deckles, and subtle +/-1.2 deg card cant (0 deg under Reduced Motion).
const SLOT_FRAMES = Object.freeze([
  ['18% 24%', 1.06, 'left', 0, false, -1.0],
  ['78% 24%', 1.11, 'right', 1, false, 0.9],
  ['42% 30%', 1.08, 'left', 2, false, -0.7],
  ['74% 64%', 1.13, 'right', 0, true, 1.1],
  ['26% 68%', 1.05, 'left', 1, true, -1.2],
  ['66% 52%', 1.12, 'right', 2, true, 0.8],
  ['48% 44%', 1.09, 'left', 0, false, -0.6],
]);

// Tuple fields: [id, beat, eraId, eraStamp, headline, body, sourceLabel]
const CLIPPING_ROWS = Object.freeze([
  // Beat 1: Thermal Waters & Geology (#01-#07)
  [1, 1, 'ancient', 'ANCIENT · ALPHA FAULT', 'The Alpha Fault Beneath Central Ave.',
    'Two thrust faults, alpha and beta, lift heated rainwater up Hot Springs Mountain. The alpha fault roughly follows Central Avenue and Fountain Street. Rain sinks through novaculite ridges for over 4,000 years before rising near 143°F.',
    'NPS Display Spring · USGS PP 1044-C'],
  [2, 1, 'roaring', '1930S · DISPLAY SPRING', 'Display Spring, Gray Tufa & Hot Algae',
    'Forty-seven springs (roughly 43 flowing) yield 700,000 to about 1,000,000 gallons daily. Uncovered behind the Maurice in the 1930s, Display Spring deposits drab gray tufa. Rare alga Phormidium treleasei thrives where hot water meets air.',
    'NPS Display Spring · EoA · USGS'],
  [3, 1, 'gilded-spa', '1882–86 · CREEK ARCH', 'Hot Springs Creek Under Central Ave.',
    'Crews enclosed Hot Springs Creek in an underground arch in 1882–83 (other records cite 1884 or 1886). Built for flood control, the tunnel runs under Bathhouse Row. The creek daylights south of the Row and empties into Lake Hamilton.',
    'NPS History & Culture · HSNP CLI'],
  [4, 1, 'ancient', 'ANCIENT · NOVACULITE', 'Ouachita Novaculite Whetstone Ridges',
    'Dense novaculite caps the Ouachita ridges around Hot Springs and recharges the thermal water. Native peoples quarried over 120 Arkansas sites for millennia. Commercial mines began by 1818, crafting fine Washita and Arkansas whetstones.',
    'EoA Novaculite · AR Geological Survey'],
  [5, 1, 'gilded-spa', '1878–1901 · RAL SPRING', 'Ral Spring & the 1901 Enclosures',
    'Free-flowing Ral Spring on Hot Springs Mountain drew hundreds of health seekers to "Ral City," likely named for "neuralgia." By 1901, nearby well drilling cut its flow just as federal crews walled and covered every park spring.',
    'NPS Ral Spring · NPS History'],
  [6, 1, 'midcentury', '1967 · ACT 128 QUARTZ', 'Mount Ida Clear Quartz & 1967 Act 128',
    'About 36 miles west in Montgomery County, Mount Ida lies in an Ouachita belt prized for clear quartz crystals. On February 22, 1967, Governor Winthrop Rockefeller signed Act 128 naming quartz crystal Arkansas\'s official state mineral.',
    'EoA Official State Mineral · AR Act 128'],
  [7, 1, 'frontier', '1804 · FRONTIER SURVEY', 'The 1804 Dunbar–Hunter Valley Survey',
    'Thomas Jefferson sent William Dunbar and George Hunter to survey the "boiling springs" in late 1804. They logged four main springs at 148–150°F and noted novaculite rock. They also reported tiny organisms living inside the hot water.',
    'EoA Hunter–Dunbar Expedition · NPS'],

  // Beat 2: Central Avenue & Landmarks (#08-#14)
  [8, 2, 'frontier', '1832 / 1921 · FEDERAL PARK', '1832 Reservation to 1921 National Park',
    'President Andrew Jackson reserved the springs as federal land on April 20, 1832—40 years before Yellowstone. After decades of title disputes, the Supreme Court upheld federal ownership. On March 4, 1921, it became the 18th national park.',
    'NPS History & Culture · EoA HSNP'],
  [9, 2, 'roaring', '1875–1924 · THE "Y"', 'Three Arlingtons at Central\'s "Y"',
    'Three Arlingtons have anchored Hot Springs: the 1875 wooden original, an 1892–93 brick successor burned in 1923, and today\'s 1924 landmark. Set off federal land at Central\'s "Y," Mann & Stern\'s twin-tower hotel rose in just 11 months.',
    'Arlington Hotel History · EoA · NPS'],
  [10, 2, 'roaring', '1915–1922 · ROW CRAFT', 'Quapaw Chevron Dome & Fordyce Brick',
    'Mann & Stern designed Bathhouse Row\'s grandest neighbors. The 1914–15 Fordyce layers brown lozenge brick over a cream base and skylight. Next door, the 1922 Quapaw lifts its chevron-tiled dome and lantern 58–60 feet, highest on the Row.',
    'NPS Bathhouse Row · HABS AR-28'],
  [11, 2, 'roaring', '1929–30 · ART DECO', '16-Story Art Deco Medical Arts Tower',
    'Built in 1929–30 at 236 Central by Almand & Stuck, the 16-story Medical Arts Building cost $375,000. Its flat-crowned Art Deco limestone slab features carved reliefs and bronze grilles. It stood as Arkansas\'s tallest building until 1960.',
    'EoA Medical Arts Building · NRHP'],
  [12, 2, 'midcentury', '1890S–1960S · PROMENADES', 'Grand Promenade & Magnolia Walk',
    'Robert Stevens shaped Central Avenue\'s Magnolia Walk in the 1890s with bronze eagles and Southern magnolias. Behind the Row, grading on the half-mile brick Grand Promenade began in the 1930s, finishing between 1958 and the early 1960s.',
    'NPS Bathhouse Row CLI · HABS AR-28'],
  [13, 2, 'roaring', '1923–1983 · PLEASANT ST.', 'Woodmen of Union & "Black Broadway"',
    'Built in 1923–24 at 501 Malvern by architect W. T. Bailey, the Woodmen of Union anchored Pleasant Street\'s "Black Broadway." It paired a bath hotel, hospital, bank, and 2,000–2,500-seat hall. National Baptists acquired it in 1948 or 1950.',
    'NPS African Americans & the Baths · NRHP'],
  [14, 2, 'gilded-spa', '1892–1912 · LIVING ROW', 'Buckstaff Baths & 1892 Hale Walls',
    'Built in 1892–93 and refaced in Mission style in 1939–40, the Hale is Bathhouse Row\'s oldest surviving house, now Hotel Hale. Down the walk, the 1912 Buckstaff remains the Row\'s only continuously operating traditional bathhouse.',
    'NPS Buckstaff · EoA Bathhouse Row'],

  // Beat 3: Spa City Sports, Arts & Civic Life (#15-#21)
  [15, 3, 'roaring', 'DEC. 1924 · KTHS RADIO', 'KTHS Takes to the Air From the Arlington',
    'Built atop the new Arlington Hotel, KTHS aired its first regular broadcast on December 20, 1924 under director Campbell Arnoux. Live big-band ballroom music filled early schedules, and the station launched comedy duo Lum and Abner.',
    'EoA KTHS Radio · Arlington Archive'],
  [16, 3, 'gilded-spa', '1886–1930S · SPRING BALL', '1886 Spring Training & Sam Guinn Field',
    'Chicago\'s White Stockings held baseball\'s first organized spring camp here in 1886, though earlier Southern trips existed. Big leaguers packed Whittington and Fogel fields into the 1920s; Sam Guinn Field (1933) hosted Negro League camps.',
    'Hot Springs Baseball Trail · EoA'],
  [17, 3, 'roaring', '1904–1936 · OAKLAWN', 'Oaklawn, 1936 Derby & 50¢ Corned Beef',
    'Oaklawn opened in February 1904 or 1905 (sources differ) before pari-mutuel racing became legal in 1935. The first Arkansas Derby ran in 1936 for a $5,000 purse. Opening-weekend 50-cent corned beef sandwiches remain a track ritual.',
    'EoA Oaklawn Park · ADG Archive'],
  [18, 3, 'roaring', '1942–1946 · WARTIME SPA', 'WWII Hospital Town & 1946 Bath Peak',
    'The 1887 Army–Navy Hospital became the largest WWII adult-polio center, while downtown hotels hosted 32,000+ troops. Bathing peaked in 1946: sources cite over 1 million total baths, alongside a 649,270 record logged on Bathhouse Row.',
    'EoA Army–Navy Hospital · EoA Row'],
  [19, 3, 'midcentury', '1924–1953 · THREE LAKES', 'Three Dams & the Ouachita Lake Chain',
    'Three dams shaped the Ouachita River into a stair-step lake chain. Remmel Dam built Lake Catherine (1924), and Carpenter Dam formed Lake Hamilton (1931–32). Blakely Mountain Dam (1953) created Lake Ouachita, dotted with about 200 islands.',
    'USGS · EoA Hot Springs · USACE'],
  [20, 3, 'modern', '2004–2006 · STREET RITUALS', '98-Foot Bridge Street & Bathtub Races',
    'Ripley\'s dubbed ~98-foot Bridge Street the shortest everyday street in the 1940s; since 2004 it hosts a tiny St. Patrick\'s Day parade. In 2006, downtown added the Running of the Tubs, racing wheeled bathtubs along Central Avenue.',
    'Visit Hot Springs · EoA · ACHP'],
  [21, 3, 'modern', '1916 / 2013 · ADAPTIVE REUSE', 'Superior Bathhouse Brewery Opens in 2013',
    'Built in 1916 at Bathhouse Row\'s north end, the Superior closed in 1983–84. Reborn as Superior Bathhouse Brewery in 2013, it brews with ~140°F piped thermal water and is billed as the only brewery inside a U.S. national park.',
    'NPS Superior Sheet · All About Beer'],

  // Beat 4: Legends & Oddities (#22-#28, all isLegend: true)
  [22, 4, 'ancient', '1541 LORE · LOCAL LEGEND', 'The 1541 De Soto Springs Legend',
    'A statue inside the Fordyce recalls tales that Hernando de Soto\'s 1541 expedition bathed at the springs. Historians find no firm proof he ever visited here. A 1939 route panel was even vice-chaired by Hot Springs booster John R. Fordyce.',
    'EoA Garland County · EoA De Soto Route'],
  [23, 4, 'ancient', 'FOLKLORE · LOCAL LEGEND', 'Valley of the Vapors & Neutral Ground',
    'Resort lore cast the "Valley of the Vapors" as neutral ground where rival tribes bathed in peace. Historians call that tale a tourism-era embellishment, though the steamy nickname stuck and late-1700s records note Native bathing.',
    'EoA Hot Springs · NPS HOSP Archive'],
  [24, 4, 'gilded-spa', '1918 LORE · LOCAL LEGEND', 'Babe Ruth\'s 1918 573-Foot Estimate',
    'On March 17, 1918 at Whittington Park, Babe Ruth launched a drive into an Alligator Farm pond across the avenue. Engineers estimated ~573 feet in 2011, though historian Bill Jenkinson cautions the distance cannot be proven with certainty.',
    'Baseball Trail · EoA · KNWA'],
  [25, 4, 'modern', '8TH FLOOR · LOCAL LEGEND', 'Arlington Room 824 & 8th-Floor Lore',
    'Among Hot Springs hotel ghost lore, the Arlington\'s eighth-floor Room 824 draws the tallest tales. Stories describe a bathroom sink turning on by itself to steam up the room, items tumbling down, and lights flickering between 3 and 4 a.m.',
    'Visit Hot Springs · Hotel Folklore'],
  [26, 4, 'roaring', '1920S–40S · LOCAL LEGEND', 'Rumored Tunnels & Suite 443 vs. 442',
    'The 1920s–1940s open-town era left unverified rumors of tunnels linking downtown hotels to Central Avenue clubs. Even the Arlington\'s storied fourth-floor suite stays disputed: hotel lore cites Room 443, while other reports name Room 442.',
    'Arlington History · Hot Springs Archives'],
  [27, 4, 'gilded-spa', '1888–1902 · LOCAL LEGEND', 'Happy Hollow & Alligator Farm Curios',
    'Spa tourists prized quirky curios. From 1888, Norman McLeod\'s Happy Hollow studio made comic trick postcards. Nearby, the 1902 Alligator Farm showed an allegedly mummified "Merman"—a classic sideshow gaff Ripley\'s twice tried to buy.',
    'EoA Alligator Farm · EoA Happy Hollow'],
  [28, 4, 'gilded-spa', '1871–1877 · LOCAL LEGEND', '"America\'s Baden-Baden" & Cold Springs',
    'An 1877 rail booklet billed Hot Springs as "America\'s Baden-Baden," evoking European spa lore. Yet not all famous local water runs 143°F: Mountain Valley, bottled since 1871, rises from a cold spring about a dozen miles north of downtown.',
    'NPS Getting There · EoA Mountain Valley'],
]);

export const PRESS_CLIPPINGS = Object.freeze(CLIPPING_ROWS.map((row) => {
  const [id, beat, eraId, eraStamp, headline, body, sourceLabel] = row;
  const beatMeta = CLIPPING_BEATS[beat - 1];
  const slot = SLOT_FRAMES[(id - 1) % 7];
  const cantSign = (beat % 2 === 0) ? -1 : 1;
  return Object.freeze({
    id,
    beat,
    beatAssetId: beatMeta.beatAssetId,
    eraId,
    eraStamp,
    unlockPriority: id,
    headline,
    body,
    sourceLabel,
    isLegend: beat === 4,
    cropPos: slot[0],
    cropScale: slot[1],
    floatSide: slot[2],
    deckleIdx: (slot[3] + beat - 1) % 3,
    deckleMirror: beat % 2 === 0 ? !slot[4] : slot[4],
    cantDeg: Number((slot[5] * cantSign).toFixed(1)),
  });
}));

export function getBeatMeta(beatId) {
  return CLIPPING_BEATS.find((b) => b.id === beatId) || CLIPPING_BEATS[0];
}

export function getClippingById(id) {
  const num = Number(id);
  return PRESS_CLIPPINGS.find((c) => c.id === num) || null;
}

export function getClippingsByBeat(beatId) {
  return PRESS_CLIPPINGS.filter((c) => c.beat === beatId);
}

// Build-only dual-provenance registry (unimported by runtime UI; tree-shaken from index.html).
export const CLIPPING_PROVENANCE = Object.freeze({
  1: { sourceType: 'both', triviaBankId: 'hs-0152', researchRef: 'research/geography-lakes-mountains.md#Recharge, faults and geology', sourceUrl: 'https://www.nps.gov/places/maurice-historic-display-spring.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  2: { sourceType: 'research_doc', triviaBankId: null, researchRef: 'research/geography-lakes-mountains.md#Tufa, algae and steam (visual-science facts)', sourceUrl: 'https://www.nps.gov/hosp/learn/photosmultimedia/tufa.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  3: { sourceType: 'both', triviaBankId: 'hs-0117', researchRef: 'research/geography-lakes-mountains.md#Hot Springs Creek and the arch', sourceUrl: 'https://www.nps.gov/hosp/learn/historyculture/bathhouse-row.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  4: { sourceType: 'both', triviaBankId: 'hs-0144', researchRef: 'research/geography-lakes-mountains.md#Novaculite', sourceUrl: 'https://encyclopediaofarkansas.net/entries/novaculite-2220/', requiresDecision52LineApproval: false, ownerReviewed: false },
  5: { sourceType: 'both', triviaBankId: 'hs-0475', researchRef: 'research/geography-lakes-mountains.md#Named springs, display springs and fountains', sourceUrl: 'https://www.nps.gov/places/ral-spring.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  6: { sourceType: 'both', triviaBankId: 'hs-0129', researchRef: 'research/geography-lakes-mountains.md#Quartz crystal and Mount Ida', sourceUrl: 'https://encyclopediaofarkansas.net/entries/official-state-mineral-3138/', requiresDecision52LineApproval: false, ownerReviewed: false },
  7: { sourceType: 'both', triviaBankId: 'hs-0003', researchRef: 'research/geography-lakes-mountains.md#Temperature', sourceUrl: 'https://encyclopediaofarkansas.net/entries/hunter-dunbar-expedition-2205/', requiresDecision52LineApproval: false, ownerReviewed: false },
  8: { sourceType: 'both', triviaBankId: 'hs-0001', researchRef: 'research/hot-springs-national-park.md#Timeline', sourceUrl: 'https://www.nps.gov/hosp/learn/historyculture/index.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  9: { sourceType: 'both', triviaBankId: 'hs-0112', researchRef: 'research/downtown-and-landmarks.md#Arlington Hotel', sourceUrl: 'https://en.wikipedia.org/wiki/Arlington_Hotel_(Hot_Springs_National_Park)', requiresDecision52LineApproval: false, ownerReviewed: false },
  10: { sourceType: 'both', triviaBankId: 'hs-0082', researchRef: 'research/bathhouse-row-and-springs.md#Quapaw Bathhouse', sourceUrl: 'https://en.wikipedia.org/wiki/Bathhouse_Row', requiresDecision52LineApproval: false, ownerReviewed: false },
  11: { sourceType: 'research_doc', triviaBankId: null, researchRef: 'research/downtown-and-landmarks.md#Tall buildings and commercial blocks', sourceUrl: 'https://encyclopediaofarkansas.net/entries/medical-arts-building-6047/', requiresDecision52LineApproval: false, ownerReviewed: false },
  12: { sourceType: 'both', triviaBankId: 'hs-0163', researchRef: 'research/bathhouse-row-and-springs.md#Promenades, entrance and landscape', sourceUrl: 'https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  13: { sourceType: 'research_doc', triviaBankId: null, researchRef: 'research/downtown-and-landmarks.md#Pleasant Street "Black Broadway" and Malvern Avenue (African American history)', sourceUrl: 'https://www.nps.gov/articles/000/african-americans-and-the-hot-springs-baths.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  14: { sourceType: 'both', triviaBankId: 'hs-0062', researchRef: 'research/bathhouse-row-and-springs.md#Buckstaff Bathhouse', sourceUrl: 'https://www.nps.gov/hosp/learn/historyculture/buckstaff-bathhouse.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
  15: { sourceType: 'both', triviaBankId: 'hs-0405', researchRef: 'research/culture-events-food.md#Radio', sourceUrl: 'https://encyclopediaofarkansas.net/entries/kths-radio-station-6423/', requiresDecision52LineApproval: false, ownerReviewed: false },
  16: { sourceType: 'both', triviaBankId: 'hs-0182', researchRef: 'research/baseball-spring-training.md#Spring training origins', sourceUrl: 'https://en.wikipedia.org/wiki/Hot_Springs,_Arkansas', requiresDecision52LineApproval: false, ownerReviewed: false },
  17: { sourceType: 'both', triviaBankId: 'hs-0214', researchRef: 'research/oaklawn-and-racing.md#Arkansas Derby', sourceUrl: 'https://encyclopediaofarkansas.net/entries/oaklawn-park-racetrack-3636/', requiresDecision52LineApproval: false, ownerReviewed: false },
  18: { sourceType: 'both', triviaBankId: 'hs-0035', researchRef: 'research/downtown-and-landmarks.md#Army and Navy Hospital / Arkansas Career Training Institute', sourceUrl: 'https://encyclopediaofarkansas.net/entries/Arkansas-Career-Training-Institute-2236', requiresDecision52LineApproval: false, ownerReviewed: false },
  19: { sourceType: 'both', triviaBankId: 'hs-0126', researchRef: 'research/geography-lakes-mountains.md#Lakes', sourceUrl: 'https://en.wikipedia.org/wiki/Lake_Ouachita', requiresDecision52LineApproval: false, ownerReviewed: false },
  20: { sourceType: 'both', triviaBankId: 'hs-0379', researchRef: 'research/culture-events-food.md#Event profiles', sourceUrl: 'https://hotsprings.org/media-room/press-releases/first-ever-running-of-the-tubs-website-provides-registration-fun-and-background-information-for-2026-world-championship-bathtub/', requiresDecision52LineApproval: false, ownerReviewed: false },
  21: { sourceType: 'both', triviaBankId: 'hs-0102', researchRef: 'research/bathhouse-row-and-springs.md#Superior Bathhouse', sourceUrl: 'https://allaboutbeer.com/superior-bathhouse-brewery/', requiresDecision52LineApproval: false, ownerReviewed: false },
  22: { sourceType: 'both', triviaBankId: 'hs-0471', researchRef: 'research/culture-events-food.md#Folklore, legends and ghost stories', sourceUrl: 'https://encyclopediaofarkansas.net/entries/garland-county-770/', requiresDecision52LineApproval: false, ownerReviewed: false },
  23: { sourceType: 'research_doc', triviaBankId: null, researchRef: 'research/culture-events-food.md#Folklore, legends and ghost stories', sourceUrl: 'https://encyclopediaofarkansas.net/entries/hot-springs-887/', requiresDecision52LineApproval: false, ownerReviewed: false },
  24: { sourceType: 'both', triviaBankId: 'hs-0184', researchRef: 'research/baseball-spring-training.md#Babe Ruth\'s 573-foot home run', sourceUrl: 'https://digital-release.nwahomepage.com/news/the-home-run-in-hot-springs-that-made-babe-ruth-a-star/amp/', requiresDecision52LineApproval: false, ownerReviewed: false },
  25: { sourceType: 'both', triviaBankId: 'hs-0501', researchRef: 'research/culture-events-food.md#Folklore, legends and ghost stories', sourceUrl: 'https://hotsprings.org/blog/spa-stories-to-tell-in-the-dark-haunt-springs/', requiresDecision52LineApproval: false, ownerReviewed: false },
  26: { sourceType: 'research_doc', triviaBankId: null, researchRef: 'research/culture-events-food.md#Folklore, legends and ghost stories', sourceUrl: 'https://www.arlingtonhotel.com/history/', requiresDecision52LineApproval: true, ownerReviewed: false },
  27: { sourceType: 'both', triviaBankId: 'hs-0484', researchRef: 'research/alligator-farm.md#The Merman', sourceUrl: 'https://encyclopediaofarkansas.net/entries/arkansas-alligator-farm-and-petting-zoo-20827/', requiresDecision52LineApproval: false, ownerReviewed: false },
  28: { sourceType: 'both', triviaBankId: 'hs-0018', researchRef: 'research/culture-events-food.md#Mountain Valley Spring Water', sourceUrl: 'https://www.nps.gov/hosp/learn/kidsyouth/getting-to-hot-springs-national-park.htm', requiresDecision52LineApproval: false, ownerReviewed: false },
});

export function getClippingsForAudit() {
  return PRESS_CLIPPINGS.map((clip) => Object.freeze({
    ...clip,
    ...(CLIPPING_PROVENANCE[clip.id] || {}),
  }));
}
