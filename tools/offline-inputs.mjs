// Build only. Stack choices in reverse so the decoder can replay the givens
// in scan order. For the presence of each clue use the sparse board's typical
// 2:1 odds. A blank consumes either of two residues, a clue the third.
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
function archive(grid, mode, rank = 0n) {
  const stack = [];
  const seen = new Uint16Array(28);
  for (let i = 0; i < 81; i++) {
    const digit = grid[i];
    if (!digit) {
      stack.push(null);
      continue;
    }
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
    stack.push({ index, choices });
  }
  for (const clue of stack.reverse()) {
    if (clue) {
      rank = rank * BigInt(clue.choices) + BigInt(clue.index);
      rank = rank * 3n + 2n;
    } else {
      rank = rank / 2n * 3n + rank % 2n;
    }
  }
  return rank;
}
function encode(rank) {
  let code = '';
  for (let n = rank; n; n >>= 6n) code = alphabet[Number(n & 63n)] + code;
  return code;
}

// One separator and one partial base64 digit per four boards. Bound the
// amount of work for random access even when the bank grows.
const groupSize = 4;
function asModule(bank) {
  const byMode = {};
  for (const mode of bank.SEED_MODES) {
    byMode[mode] = {};
    for (const tier of bank.SEED_TIERS) {
      const codes = [];
      const count = bank.getSeedCount(mode, tier);
      if (count % groupSize) throw Error('Expected complete seed groups');
      for (let i = 0; i < count; i += groupSize) {
        let rank = 0n;
        for (let j = groupSize - 1; j >= 0; j--) {
          rank = archive(bank.decodeBankSeed(mode, tier, i + j), mode, rank);
        }
        codes.push(encode(rank));
      }
      byMode[mode][tier] = codes.join('.');
    }
  }
  const primer = encode(archive(bank.decodeIntroAlphaSeed(), 'vein'));
  return `// Staged offline representation. Canonical codes stay in the unmodified audited bank.
import { getCellHousesForMode, isVeinMode } from '../core/houses.js';
export const INTRO_ALPHA_SEED_ID = ${JSON.stringify(bank.INTRO_ALPHA_SEED_ID)};
const alphabet = '${alphabet}';
const groupSize = ${groupSize};
const rows = ${JSON.stringify(byMode)};
function bucket(mode, tier) {
  return rows[isVeinMode(mode) ? 'vein' : 'classic'][tier]?.split('.');
}
export function getSeedCount(mode,tier) {
  return (bucket(mode,tier)?.length || 0) * groupSize;
}
function expand(code, mode, outGrid, offset = 0) {
  let value = 0n;
  for (const c of code) value = (value << 6n) | BigInt(alphabet.indexOf(c));
  const grid = outGrid || new Uint8Array(81);
  const seen = new Uint16Array(28), digits = new Uint8Array(9);
  for (let n = 0; n <= offset; n++) {
    seen.fill(0);
    for (let i = 0; i < 81; i++) {
      const residue = value % 3n;
      value /= 3n;
      grid[i] = 0;
      if (residue !== 2n) {
        value = value * 2n + residue;
        continue;
      }
      const houses = getCellHousesForMode(i, mode);
      let used = 0, count = 0;
      for (const h of houses) used |= seen[h];
      for (let d = 1; d <= 9; d++) if (!(used & (1 << d))) digits[count++] = d;
      const digit = digits[Number(value % BigInt(count))];
      value /= BigInt(count);
      grid[i] = digit;
      for (const h of houses) seen[h] |= 1 << digit;
    }
  }
  return grid;
}
export function decodeBankSeed(mode,tier,index,outGrid = null) {
  const codes = bucket(mode,tier);
  if (!codes) throw Error('Unknown seed bucket: ' + mode + '/' + tier);
  const size = codes.length * groupSize;
  const position = ((index % size) + size) % size;
  if (!Number.isInteger(position)) throw new TypeError('Invalid seed index');
  return expand(codes[Math.floor(position / groupSize)], mode, outGrid, position % groupSize);
}
export function decodeIntroAlphaSeed(outGrid = null) {
  return expand('${primer}','vein',outGrid);
}
`;
}
