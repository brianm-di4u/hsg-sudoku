// Layer 0: Canonical 28-house Sudoku & Alpha Fault Thermal Vein (M_alpha) topology.
// Fixed 180-deg-symmetric M_alpha: [(1,1),(1,5),(2,7),(5,2),(4,4),(3,6),(6,1),(7,3),(7,7)].
// Properties: |Vein ∩ Box| === 1 across all 9 boxes, 4 symmetric Row/Col bridges (r1,r7,c1,c7),
// exact 32 non-collinear new Vein peer edges, precomputed zero-alloc peer & house tables.

export const BOARD_SIZE = 9;
export const CELL_COUNT = 81;
export const CLASSIC_HOUSE_COUNT = 27;
export const TOTAL_HOUSE_COUNT = 28;
export const VEIN_HOUSE_INDEX = 27;

export function cellIndex(row, col) {
  return row * BOARD_SIZE + col;
}

export function cellCoords(idx) {
  return [(idx / BOARD_SIZE) | 0, idx % BOARD_SIZE];
}

export function rotate180(idx) {
  return (CELL_COUNT - 1) - idx;
}

// Fixed canonical M_alpha ("The Alpha Fault") 0-indexed coordinates (WF-1 Section 2).
export const M_ALPHA_COORDS = Object.freeze([
  Object.freeze([1, 1]),
  Object.freeze([1, 5]),
  Object.freeze([2, 7]),
  Object.freeze([5, 2]),
  Object.freeze([4, 4]),
  Object.freeze([3, 6]),
  Object.freeze([6, 1]),
  Object.freeze([7, 3]),
  Object.freeze([7, 7]),
]);

export const M_ALPHA_CENTER_CELL = cellIndex(4, 4); // 40

export const M_ALPHA_CELLS = Object.freeze(
  M_ALPHA_COORDS.map(([r, c]) => cellIndex(r, c)),
);

export const M_ALPHA_CELLS_SORTED = Object.freeze(
  M_ALPHA_CELLS.slice().sort((a, b) => a - b),
);

export const IS_VEIN_CELL = new Uint8Array(CELL_COUNT);
for (const idx of M_ALPHA_CELLS) IS_VEIN_CELL[idx] = 1;

export function isVeinCell(idx) {
  return idx >= 0 && idx < CELL_COUNT && IS_VEIN_CELL[idx] === 1;
}

export const CELL_ROW = new Uint8Array(CELL_COUNT);
export const CELL_COL = new Uint8Array(CELL_COUNT);
export const CELL_BOX = new Uint8Array(CELL_COUNT);

for (let i = 0; i < CELL_COUNT; i++) {
  const r = (i / BOARD_SIZE) | 0;
  const c = i % BOARD_SIZE;
  CELL_ROW[i] = r;
  CELL_COL[i] = c;
  CELL_BOX[i] = ((r / 3) | 0) * 3 + ((c / 3) | 0);
}

// Build all 28 houses: 0..8 rows, 9..17 cols, 18..26 boxes, 27 Thermal Vein (M_alpha).
const housesBuild = [];

for (let r = 0; r < BOARD_SIZE; r++) {
  const cells = new Uint8Array(BOARD_SIZE);
  for (let c = 0; c < BOARD_SIZE; c++) cells[c] = cellIndex(r, c);
  housesBuild.push(Object.freeze({
    id: `r${r}`,
    index: r,
    kind: 'row',
    unitIndex: r,
    label: `Row ${r + 1}`,
    shortLabel: `R${r + 1}`,
    cells,
  }));
}

for (let c = 0; c < BOARD_SIZE; c++) {
  const cells = new Uint8Array(BOARD_SIZE);
  for (let r = 0; r < BOARD_SIZE; r++) cells[r] = cellIndex(r, c);
  housesBuild.push(Object.freeze({
    id: `c${c}`,
    index: 9 + c,
    kind: 'col',
    unitIndex: c,
    label: `Col ${c + 1}`,
    shortLabel: `C${c + 1}`,
    cells,
  }));
}

for (let b = 0; b < BOARD_SIZE; b++) {
  const br = ((b / 3) | 0) * 3;
  const bc = (b % 3) * 3;
  const cells = new Uint8Array(BOARD_SIZE);
  let k = 0;
  for (let dr = 0; dr < 3; dr++) {
    for (let dc = 0; dc < 3; dc++) {
      cells[k++] = cellIndex(br + dr, bc + dc);
    }
  }
  housesBuild.push(Object.freeze({
    id: `b${b}`,
    index: 18 + b,
    kind: 'box',
    unitIndex: b,
    label: `Box ${b + 1}`,
    shortLabel: `B${b + 1}`,
    cells,
  }));
}

housesBuild.push(Object.freeze({
  id: 'vein',
  index: VEIN_HOUSE_INDEX,
  kind: 'vein',
  unitIndex: 0,
  label: 'Thermal Vein',
  shortLabel: 'Vein',
  cells: Uint8Array.from(M_ALPHA_CELLS_SORTED),
}));

export const HOUSES = Object.freeze(housesBuild);
export const CLASSIC_HOUSES = Object.freeze(housesBuild.slice(0, CLASSIC_HOUSE_COUNT));
export const VEIN_HOUSES = HOUSES;

// Dynamically compute the 4 symmetric Row/Col bridges where |Vein ∩ Line| === 2 (r1, r7, c1, c7).
const bridgesBuild = [];
for (let h = 0; h < 18; h++) {
  const house = HOUSES[h];
  const hit = [];
  for (let i = 0; i < house.cells.length; i++) {
    if (IS_VEIN_CELL[house.cells[i]]) hit.push(house.cells[i]);
  }
  if (hit.length === 2) {
    bridgesBuild.push(Object.freeze({
      id: house.id,
      kind: house.kind,
      unitIndex: house.unitIndex,
      houseIndex: house.index,
      label: house.shortLabel,
      cells: Object.freeze(hit),
    }));
  }
}
export const M_ALPHA_BRIDGES = Object.freeze(bridgesBuild);

// Dynamically compute all exact 32 non-collinear M_alpha pairs (CD-WF4-06).
const nonCollinearBuild = [];
for (let i = 0; i < M_ALPHA_CELLS_SORTED.length; i++) {
  const a = M_ALPHA_CELLS_SORTED[i];
  for (let j = i + 1; j < M_ALPHA_CELLS_SORTED.length; j++) {
    const b = M_ALPHA_CELLS_SORTED[j];
    if (CELL_ROW[a] !== CELL_ROW[b] && CELL_COL[a] !== CELL_COL[b]) {
      nonCollinearBuild.push(Object.freeze([a, b]));
    }
  }
}
export const M_ALPHA_NON_COLLINEAR_PAIRS = Object.freeze(nonCollinearBuild);

// Per-cell house membership and precomputed peer tables (Classic & Thermal Vein).
const cellHousesClassicBuild = new Array(CELL_COUNT);
const cellHousesVeinBuild = new Array(CELL_COUNT);
const peersClassicBuild = new Array(CELL_COUNT);
const peersVeinBuild = new Array(CELL_COUNT);
export const ADJ_CLASSIC = new Uint8Array(CELL_COUNT * CELL_COUNT);
export const ADJ_VEIN = new Uint8Array(CELL_COUNT * CELL_COUNT);

for (let i = 0; i < CELL_COUNT; i++) {
  const rH = CELL_ROW[i];
  const cH = 9 + CELL_COL[i];
  const bH = 18 + CELL_BOX[i];
  const classicList = Object.freeze([rH, cH, bH]);
  cellHousesClassicBuild[i] = classicList;
  cellHousesVeinBuild[i] = IS_VEIN_CELL[i]
    ? Object.freeze([rH, cH, bH, VEIN_HOUSE_INDEX])
    : classicList;

  const classicPeers = new Set();
  for (const hIdx of classicList) {
    const cells = HOUSES[hIdx].cells;
    for (let k = 0; k < cells.length; k++) {
      if (cells[k] !== i) classicPeers.add(cells[k]);
    }
  }
  const sortedClassic = Array.from(classicPeers).sort((a, b) => a - b);
  peersClassicBuild[i] = Uint8Array.from(sortedClassic);
  for (const p of sortedClassic) ADJ_CLASSIC[i * CELL_COUNT + p] = 1;

  const veinPeers = new Set(classicPeers);
  if (IS_VEIN_CELL[i]) {
    for (const v of M_ALPHA_CELLS_SORTED) {
      if (v !== i) veinPeers.add(v);
    }
  }
  const sortedVein = Array.from(veinPeers).sort((a, b) => a - b);
  peersVeinBuild[i] = Uint8Array.from(sortedVein);
  for (const p of sortedVein) ADJ_VEIN[i * CELL_COUNT + p] = 1;
}

export const CELL_HOUSES_CLASSIC = Object.freeze(cellHousesClassicBuild);
export const CELL_HOUSES_VEIN = Object.freeze(cellHousesVeinBuild);
export const PEERS_CLASSIC = Object.freeze(peersClassicBuild);
export const PEERS_VEIN = Object.freeze(peersVeinBuild);

export function isVeinMode(mode) {
  return mode === 'vein' || mode === 'thermal_vein' || mode === true;
}

export function getHousesForMode(mode) {
  return isVeinMode(mode) ? VEIN_HOUSES : CLASSIC_HOUSES;
}

export function getPeersForMode(mode) {
  return isVeinMode(mode) ? PEERS_VEIN : PEERS_CLASSIC;
}

export function getCellHousesForMode(idx, mode) {
  return isVeinMode(mode) ? CELL_HOUSES_VEIN[idx] : CELL_HOUSES_CLASSIC[idx];
}

export function arePeers(a, b, mode = 'classic') {
  if (a < 0 || a >= CELL_COUNT || b < 0 || b >= CELL_COUNT) return false;
  const table = isVeinMode(mode) ? ADJ_VEIN : ADJ_CLASSIC;
  return table[a * CELL_COUNT + b] === 1;
}
