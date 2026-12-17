// Build only. Encode givens in scan order as an occupancy mask and a mixed-radix
// number. Each index addresses the digits still legal after all earlier givens.
// The staged decoder reconstructs those same lists, including the Vein house.
import { getCellHousesForMode } from '../src/core/houses.js';
import fs from 'node:fs';
import path from 'node:path';
import * as canonical from '../src/data/seeds-packed.js';

const seedSource = fs.readFileSync(new URL('../src/data/seeds-packed.js',import.meta.url),'utf8');
export const projections = ['assets/manifest.json','src/data/seeds-packed.js'];
export function projectedInput(root, file) {
  const raw = fs.readFileSync(file,'utf8');
  const name = path.relative(root,file).split(path.sep).join('/');
  if (name === 'assets/manifest.json') {
    const runtime = {};
    for (const [key, value] of Object.entries(JSON.parse(raw))) {
      if (typeof value?.file === 'string') runtime[key] = {file:value.file};
      else if (['mastheadFontCss','mastheadFontStyle','mastheadFontFamily'].includes(key)) runtime[key] = value;
    }
    return JSON.stringify(runtime);
  }
  if (name === 'src/data/seeds-packed.js') {
    if (raw !== seedSource) throw Error('Puzzle bank changed during export');
    return asModule(canonical);
  }
  return raw;
}
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function archive(grid, mode) {
  const seen = new Uint16Array(28);
  let occupied = 0n, rank = 0n, factor = 1n;
  for (let i = 0; i < 81; i++) {
    const digit = grid[i];
    if (!digit) continue;
    const houses = getCellHousesForMode(i, mode);
    let used = 0;
    for (const h of houses) used |= seen[h];
    let choices = 0, index = -1;
    for (let d = 1; d <= 9; d++) if (!(used & (1 << d))) {
      if (d === digit) index = choices;
      choices++;
    }
    if (index < 0) throw Error('Clue conflicts with an earlier clue');
    for (const h of houses) seen[h] |= 1 << digit;
    occupied |= 1n << BigInt(i);
    rank += factor * BigInt(index);
    factor *= BigInt(choices);
  }
  let code = '';
  for (let n = occupied | (rank << 81n); n; n >>= 6n) code = alphabet[Number(n & 63n)] + code;
  return code;
}

function asModule(bank) {
  const byMode = {};
  for (const mode of bank.SEED_MODES) {
    byMode[mode] = {};
    for (const tier of bank.SEED_TIERS) {
      const codes = Array.from({ length: bank.getSeedCount(mode,tier) }, (_,index) =>
        archive(bank.decodeBankSeed(mode, tier, index), mode));
      byMode[mode][tier] = codes.join('.');
    }
  }
  const primer = archive(bank.decodeIntroAlphaSeed(), 'vein');
  return `// Staged offline representation. Canonical codes stay in the unmodified audited bank.
import { getCellHousesForMode, isVeinMode } from '../core/houses.js';
export const INTRO_ALPHA_SEED_ID = ${JSON.stringify(bank.INTRO_ALPHA_SEED_ID)};
const alphabet = '${alphabet}';
const rows = ${JSON.stringify(byMode)};
function bucket(mode, tier) {
  return rows[isVeinMode(mode) ? 'vein' : 'classic'][tier]?.split('.');
}
export function getSeedCount(mode,tier) {
  return bucket(mode,tier)?.length || 0;
}
function expand(code, mode, outGrid) {
  let value = 0n;
  for (const c of code) value = (value << 6n) | BigInt(alphabet.indexOf(c));
  let rank = value >> 81n;
  const grid = outGrid || new Uint8Array(81);
  const seen = new Uint16Array(28), digits = new Uint8Array(9);
  for (let i = 0; i < 81; i++) {
    grid[i] = 0;
    if (!(value & (1n << BigInt(i)))) continue;
    const houses = getCellHousesForMode(i, mode);
    let used = 0, count = 0;
    for (const h of houses) used |= seen[h];
    for (let d = 1; d <= 9; d++) if (!(used & (1 << d))) digits[count++] = d;
    const digit = digits[Number(rank % BigInt(count))];
    rank /= BigInt(count);
    grid[i] = digit;
    for (const h of houses) seen[h] |= 1 << digit;
  }
  return grid;
}
export function decodeBankSeed(mode,tier,index,outGrid = null) {
  const codes = bucket(mode,tier);
  if (!codes) throw Error('Unknown seed bucket: ' + mode + '/' + tier);
  return expand(codes[((index % codes.length) + codes.length) % codes.length],mode,outGrid);
}
export function decodeIntroAlphaSeed(outGrid = null) {
  return expand('${primer}','vein',outGrid);
}
`;
}
