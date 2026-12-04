#!/usr/bin/env node
// Zero-dependency bundler: turns games/<slug>/src/ into one self-contained games/<slug>/index.html.
//
//   node shared/tools/inline.mjs games/<slug> [--watch] [--out other.html]
//
// Input: games/<slug>/src/index.html, a normal HTML page that references local files:
//   <link rel="stylesheet" href="styles/main.css">   → inlined as <style>
//   <script src="js/engine.js"></script>             → inlined as <script>
//   <script type="module" src="js/main.js"></script> → ES modules are bundled: each local `import ... from './x.js'`
//                                                       is resolved, wrapped in a function scope and ordered by dependency.
//   <!-- @inline data/schools.json as SCHOOLS -->     → becomes <script>const SCHOOLS = {...};</script>
// All paths, including @inline ones, resolve relative to src/ (use ../data/x.json for games/<slug>/data/).
// Imports become snapshots (`const { a } = __m3`), not live bindings: export objects you mutate,
// never a `let` you reassign later.
// Output is written to games/<slug>/index.html with a generated-file banner.
// Remote URLs (http:, https:, //) are a build error: games must not load anything from the network.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const args = process.argv.slice(2);
const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
if (!target) { console.error('usage: node shared/tools/inline.mjs games/<slug> [--watch] [--out file.html]'); process.exit(2); }
const gameDir = path.resolve(target);
const srcDir = path.join(gameDir, 'src');
const entry = path.join(srcDir, 'index.html');
const outAt = args.indexOf('--out');
const outFile = outAt >= 0 ? path.resolve(args[outAt + 1]) : path.join(gameDir, 'index.html');

const isRemote = (u) => /^(https?:)?\/\//i.test(u);
// Normalise to LF: in a CRLF source the import rewrite below starts its match between CR and LF and leaves bare CRs.
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');
// Keep `</script>` and `</style>` inside inlined code from closing the tag early.
const safeScript = (s) => s.replace(/<\/script/gi, '<\\/script');
const safeStyle = (s) => s.replace(/<\/style/gi, '<\\/style');

function compactCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,>])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

function inlineCss(file, seen = new Set()) {
  if (seen.has(file)) return '';
  seen.add(file);
  const raw = read(file).replace(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*;/g, (m, rel) => {
    if (isRemote(rel)) throw new Error(`remote @import not allowed: ${rel} in ${file}`);
    return inlineCss(path.resolve(path.dirname(file), rel), seen);
  });
  return compactCss(raw);
}

// Skip a '…' / "…" string or a `…${…}…` template starting at code[i]; returns the index just past it.
function skipQuoted(code, i) {
  const q = code[i];
  for (i++; i < code.length; i++) {
    const c = code[i];
    if (c === '\\') { i++; continue; }
    if (c === q) return i + 1;
    if (q === '`' && c === '$' && code[i + 1] === '{') {
      let depth = 1;
      for (i += 2; i < code.length && depth; i++) {
        const d = code[i];
        if (d === '"' || d === "'" || d === '`') { i = skipQuoted(code, i) - 1; continue; }
        if (d === '{') depth++; else if (d === '}') depth--;
      }
      i--;
    }
  }
  return code.length;
}

// The code with strings, templates and comments blanked (newlines kept), for keyword checks.
function blankLiterals(code) {
  let out = '';
  for (let i = 0; i < code.length;) {
    const c = code[i];
    let end = -1;
    if (c === '"' || c === "'" || c === '`') end = skipQuoted(code, i);
    else if (c === '/' && code[i + 1] === '/') { end = code.indexOf('\n', i); if (end < 0) end = code.length; }
    else if (c === '/' && code[i + 1] === '*') { end = code.indexOf('*/', i + 2); end = end < 0 ? code.length : end + 2; }
    if (end < 0) { out += c; i++; continue; }
    out += code.slice(i, end).replace(/[^\n]/g, ' ');
    i = end;
  }
  return out;
}

// Skip a /…/flags regex literal starting at code[i]; returns the index just past it.
function skipRegex(code, i) {
  let inClass = false;
  for (i++; i < code.length; i++) {
    const c = code[i];
    if (c === '\\') { i++; continue; }
    if (c === '\n') return i;
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      i++;
      while (i < code.length && /[a-z]/i.test(code[i])) i++;
      return i;
    }
  }
  return code.length;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'in', 'instanceof',
  'new', 'yield', 'await', 'of', 'else', 'do',
]);
const CTRL_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);
const IDENT_CHAR = /[\w$]/;

// Safe comment & horizontal-whitespace compactor for bundled JS modules.
// Preserves strings, template literals, regex literals, and statement newlines (ASI-safe).
function compactJs(code) {
  let out = '';
  let prevKind = 'punct'; // 'word' | 'num' | 'str' | 'regex' | 'punct' | 'closeParen' | 'closeCtrlParen' | 'closeBracket' | 'incdec'
  let prevVal = '';
  let hadNewline = false;
  const parenStack = []; // true if '(' opened an if/while/for/with condition
  let lastWasCtrlKw = false;

  function needSpace(nextKind, nextVal) {
    if (!out || out.endsWith('\n')) return false;
    if ((prevKind === 'word' || prevKind === 'num') && (nextKind === 'word' || nextKind === 'num')) return true;
    if (prevVal === '+' && nextVal.startsWith('+')) return true;
    if (prevVal === '-' && nextVal.startsWith('-')) return true;
    if (prevKind === 'incdec' && (nextVal.startsWith('+') || nextVal.startsWith('-'))) return true;
    if (prevVal === '/' && (nextVal.startsWith('/') || nextVal.startsWith('*'))) return true;
    if (prevKind === 'word' && nextKind === 'regex') return true;
    return false;
  }

const NO_ASI_AFTER = new Set([
  '{', '(', '[', ',', ';', ':', '?', '=', '+=', '-=', '*=', '/=', '%=', '&&=', '||=', '??=', '**=',
  '=>', '&&', '||', '??', '==', '!=', '===', '!==', '<', '>', '<=', '>=', '<<', '>>', '>>>',
  '&', '|', '^', '*', '/', '%', '**', '.', '?.', '...', '!', '~',
]);
const NO_ASI_BEFORE = new Set([')', ']', '}', ',', ';', ':', '?', '&&', '||', '??', '?.', '.']);
const BLOCK_CONT_KEYWORDS = new Set(['else', 'catch', 'finally']);

  function emit(kind, val) {
    // Strip trailing comma before } and redundant semicolon before } (never touch sparse array commas before ])
    if ((prevVal === ',' || prevVal === ';') && val === '}') {
      out = out.slice(0, -1);
    }
    let emittedNl = false;
    if (hadNewline && out && !out.endsWith('\n')) {
      const skipNl = NO_ASI_AFTER.has(prevVal) || NO_ASI_BEFORE.has(val) || (prevVal === '}' && BLOCK_CONT_KEYWORDS.has(val));
      if (!skipNl) {
        out += '\n';
        emittedNl = true;
      }
    }
    if (!emittedNl && needSpace(kind, val)) {
      out += ' ';
    }
    out += val;
    prevKind = kind;
    prevVal = val;
    hadNewline = false;
  }

  function canStartRegex() {
    if (!out) return true;
    if (prevKind === 'word') return REGEX_PRECEDING_KEYWORDS.has(prevVal);
    if (prevKind === 'closeCtrlParen') return true;
    if (prevKind === 'punct') return true;
    return false;
  }

  for (let i = 0; i < code.length;) {
    const c = code[i];
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '\n') { hadNewline = true; i++; continue; }

    // Comments
    if (c === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i + 2);
      if (nl < 0) break;
      hadNewline = true;
      i = nl + 1;
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end < 0) break;
      if (code.slice(i + 2, end).includes('\n')) hadNewline = true;
      i = end + 2;
      continue;
    }

    // Strings & template literals
    if (c === '"' || c === "'" || c === '`') {
      const end = skipQuoted(code, i);
      emit('str', code.slice(i, end));
      lastWasCtrlKw = false;
      i = end;
      continue;
    }

    // Regex literal vs division operator
    if (c === '/' && canStartRegex()) {
      const end = skipRegex(code, i);
      emit('regex', code.slice(i, end));
      lastWasCtrlKw = false;
      i = end;
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < code.length && IDENT_CHAR.test(code[j])) j++;
      const word = code.slice(i, j);
      emit('word', word);
      lastWasCtrlKw = CTRL_PAREN_KEYWORDS.has(word);
      i = j;
      continue;
    }

    // Numeric literals (incl. 0x, 0b, 1e-5, 1_000, BigInt)
    if ((c >= '0' && c <= '9') || (c === '.' && code[i + 1] >= '0' && code[i + 1] <= '9')) {
      let j = i + 1;
      while (j < code.length && /[\w.$]/.test(code[j])) {
        if ((code[j] === 'e' || code[j] === 'E') && (code[j + 1] === '+' || code[j + 1] === '-')) j += 2;
        else j++;
      }
      emit('num', code.slice(i, j));
      lastWasCtrlKw = false;
      i = j;
      continue;
    }

    // Multi-char operators we want intact
    const two = code.slice(i, i + 2);
    const three = code.slice(i, i + 3);
    if (three === '===' || three === '!==' || three === '>>>' || three === '...' || three === '??=' || three === '&&=' || three === '||=' || three === '**=') {
      emit('punct', three);
      lastWasCtrlKw = false;
      i += 3;
      continue;
    }
    if (two === '++' || two === '--') {
      emit('incdec', two);
      lastWasCtrlKw = false;
      i += 2;
      continue;
    }
    if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '&&' || two === '||' || two === '??' || two === '=>' || two === '?.' || two === '**' || two === '<<' || two === '>>' || two === '+=' || two === '-=' || two === '*=' || two === '/=' || two === '%=' || two === '&=' || two === '|=' || two === '^=') {
      emit('punct', two);
      lastWasCtrlKw = false;
      i += 2;
      continue;
    }

    // Single-char punctuators
    if (c === '(') {
      parenStack.push(lastWasCtrlKw);
      emit('punct', c);
      lastWasCtrlKw = false;
    } else if (c === ')') {
      const isCtrl = parenStack.pop() || false;
      emit(isCtrl ? 'closeCtrlParen' : 'closeParen', c);
      lastWasCtrlKw = false;
    } else if (c === ']') {
      emit('closeBracket', c);
      lastWasCtrlKw = false;
    } else {
      emit('punct', c);
      lastWasCtrlKw = false;
    }
    i++;
  }
  return out;
}

// Runtime-only JSON sanitizer for `@inline ... runtime` (Wave 1 Ruling 2 / OD-W1-01):
// strips editorial provenance URLs & build-derivation metadata so zero https:// URLs ship in index.html.
function filterRuntimeJson(data) {
  if (!data || typeof data !== 'object') return data;
  if (data.format === 'hsg-word-grid-specimens-v1' && Array.isArray(data.cards)) {
    return {
      format: data.format,
      stamps: data.stamps,
      trays: data.trays,
      cards: data.cards.map((c) => {
        const { sourceUrl, ownerReviewed, ...rest } = c;
        return rest;
      }),
    };
  }
  if (data.format === 'hsg-word-grid-cubes-v1' && data.sets && typeof data.sets === 'object') {
    const sets = {};
    for (const [k, s] of Object.entries(data.sets)) {
      if (s && Array.isArray(s.cubes)) {
        sets[k] = {
          gridSize: s.gridSize,
          cubes: s.cubes.map((cube) => ({ faces: cube.faces })),
        };
      }
    }
    return { format: data.format, sets };
  }
  return data;
}

// Names bound by the declarators of `export const|let|var …` starting at code[i]:
//   a = 1, b = 2   { a, b: c, d = 1, ...e } = o   [x, , y] = arr
// Scans to the end of the statement (top-level `;`, or a newline that ASI would end it at).
function declaredNames(code, i, where) {
  const names = [];
  let depth = 0, expectName = true, last = '';
  while (i < code.length) {
    if (expectName) {
      const m = /^\s*([\w$]+|\{[^{}]*\}|\[[^[\]]*\])/.exec(code.slice(i, i + 4000));
      if (!m) throw new Error(`unsupported export declaration in ${where}: ${code.slice(i, i + 60).trim()}`);
      const p = m[1];
      if (p[0] === '{' || p[0] === '[') {
        for (let part of p.slice(1, -1).split(',')) {
          part = part.trim().replace(/^\.\.\./, '').split('=')[0].trim();
          if (p[0] === '{' && part.includes(':')) part = part.split(':')[1].trim();
          if (!part) continue;
          if (!/^[\w$]+$/.test(part)) throw new Error(`unsupported destructuring export in ${where}: ${p}`);
          names.push(part);
        }
      } else names.push(p);
      i += m[0].length; expectName = false; last = 'x';
      continue;
    }
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(code, i); last = 'x'; continue; }
    if (c === '/' && code[i + 1] === '/') { const e = code.indexOf('\n', i); i = e < 0 ? code.length : e; continue; }
    if (c === '/' && code[i + 1] === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? code.length : e + 2; continue; }
    if (c === '\\') { i += 2; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === ',') expectName = true;
    else if (depth === 0 && c === ';') break;
    else if (depth === 0 && c === '\n') {
      const next = (/\S/.exec(code.slice(i, i + 200)) || [''])[0];
      if (!/[,=+\-*/%&|^<>?:([{.!~]/.test(last) && !/[,.?:+\-*/%&|^=<>]/.test(next)) break;
    }
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return names;
}

// Safe iterative dead top-level function elimination for non-entry bundled modules.
// Only removes top-level functions that are neither exported (used by any importer)
// nor referenced anywhere else in the raw source (zero false positives with templates/strings).
function treeShakeModule(code, keptExports) {
  let out = code;
  for (let pass = 0; pass < 64; pass++) {
    let changed = false;
    const blanked = blankLiterals(out);
    // Compute brace depth at each line start to guarantee top-level (depth === 0) declarations only
    let depth = 0;
    const lineDepths = new Map();
    for (let i = 0; i < blanked.length; i++) {
      if (i === 0 || blanked[i - 1] === '\n') lineDepths.set(i, depth);
      const ch = blanked[i];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    const re = /^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/gm;
    let m;
    while ((m = re.exec(blanked)) !== null) {
      if (lineDepths.get(m.index) !== 0) continue;
      const name = m[1];
      if (keptExports.has(name)) continue;
      const refs = out.match(new RegExp(`\\b${name}\\b`, 'g'));
      if (!refs || refs.length !== 1) continue;
      // Skip parameter list (...) first so default params like `opts = {}` aren't mistaken for body `{`
      let pDepth = 1, pIdx = m.index + m[0].length;
      while (pIdx < blanked.length && pDepth > 0) {
        if (blanked[pIdx] === '(') pDepth++;
        else if (blanked[pIdx] === ')') pDepth--;
        pIdx++;
      }
      const braceOpen = blanked.indexOf('{', pIdx);
      if (braceOpen < 0) continue;
      let d = 0, end = -1;
      for (let i = braceOpen; i < blanked.length; i++) {
        if (blanked[i] === '{') d++;
        else if (blanked[i] === '}') {
          d--;
          if (d === 0) { end = i + 1; break; }
        }
      }
      if (end > m.index) {
        out = out.slice(0, m.index) + out.slice(end);
        changed = true;
        break;
      }
    }
    if (changed) continue;
    // Also prune side-effect-free top-level `const NAME = (Object.freeze|deepFreeze|new Set|[|{|literal)...;`
    const cRe = /^const\s+([\w$]+)\s*=\s*(?:Object\.freeze\(|deepFreeze\(|new Set\(|[\[{'"\d-])/gm;
    while ((m = cRe.exec(blanked)) !== null) {
      if (lineDepths.get(m.index) !== 0) continue;
      const name = m[1];
      if (keptExports.has(name)) continue;
      const refs = out.match(new RegExp(`\\b${name}\\b`, 'g'));
      if (!refs || refs.length !== 1) continue;
      let dP = 0, dB = 0, dK = 0, end = -1;
      for (let i = m.index; i < blanked.length; i++) {
        const ch = blanked[i];
        if (ch === '(') dP++; else if (ch === ')') dP--;
        else if (ch === '{') dB++; else if (ch === '}') dB--;
        else if (ch === '[') dK++; else if (ch === ']') dK--;
        else if (ch === ';' && dP === 0 && dB === 0 && dK === 0) { end = i + 1; break; }
      }
      if (end > m.index) {
        out = out.slice(0, m.index) + out.slice(end);
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return out;
}

// Minimal ES module bundler for local relative imports. Supports:
//   import X from './a.js'; import { a, b as c } from './a.js'; import * as ns from './a.js'; import './a.js';
//   export const/let/var a = 1, b = 2; export const { a, b } = o; export function/class name;
//   export { a, b as c }; export default expr;
// Any other `export` form fails the build rather than shipping a stray keyword.
function bundleModules(entryFile) {
  const order = [];
  const ids = new Map();
  const usedExports = new Map(); // file -> Set<exportName> | '*'
  const markUsed = (file, names) => {
    if (names === '*') { usedExports.set(file, '*'); return; }
    const cur = usedExports.get(file);
    if (cur === '*') return;
    const set = cur || new Set();
    for (const n of names) set.add(n);
    usedExports.set(file, set);
  };
  markUsed(entryFile, '*');

  const visit = (file, stack = []) => {
    if (ids.has(file)) return;
    if (stack.includes(file)) throw new Error('circular import: ' + [...stack, file].map((f) => path.relative(srcDir, f)).join(' → '));
    const code = read(file);
    const deps = [];
    code.replace(/^\s*import\s+(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]\s*;?/gm, (m, what, spec) => {
      if (isRemote(spec)) throw new Error(`remote import not allowed: ${spec} in ${file}`);
      if (!spec.startsWith('.')) throw new Error(`bare import not supported (vendor it into src/): ${spec} in ${file}`);
      const depFile = path.resolve(path.dirname(file), spec);
      deps.push(depFile);
      if (what) {
        const w = what.trim();
        if (/^\*\s+as\s+/.test(w)) markUsed(depFile, '*');
        else {
          const names = [];
          const def = w.match(/^([\w$]+)\s*(?:,\s*(\{[\s\S]*\}))?$/);
          let named = w.startsWith('{') ? w : null;
          if (def) { names.push('default'); named = def[2] || null; }
          if (named) {
            for (const s of named.replace(/[{}]/g, '').split(',').map((x) => x.trim()).filter(Boolean)) {
              names.push(s.split(/\s+as\s+/)[0].trim());
            }
          }
          markUsed(depFile, names);
        }
      }
    });
    for (const d of deps) visit(d, [...stack, file]);
    ids.set(file, '__m' + ids.size);
    order.push(file);
  };
  visit(entryFile);

  const parts = [];
  for (const file of order) {
    const id = ids.get(file);
    let code = read(file);
    const exportsList = [];
    code = code.replace(/^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm, (m, what, spec) => {
      const dep = ids.get(path.resolve(path.dirname(file), spec));
      const out = [];
      what = what.trim();
      const ns = what.match(/^\*\s+as\s+([\w$]+)$/);
      if (ns) return `const ${ns[1]} = ${dep};`;
      const def = what.match(/^([\w$]+)\s*(?:,\s*(\{[\s\S]*\}))?$/);
      let named = what.startsWith('{') ? what : null;
      if (def) { out.push(`const ${def[1]} = ${dep}.default;`); named = def[2] || null; }
      if (named) {
        const specs = named.replace(/[{}]/g, '').split(',').map((s) => s.trim()).filter(Boolean)
          .map((s) => { const [a, b] = s.split(/\s+as\s+/); return b ? `${a.trim()}: ${b.trim()}` : a.trim(); });
        out.push(`const { ${specs.join(', ')} } = ${dep};`);
      }
      return out.join(' ');
    });
    code = code.replace(/^\s*import\s+['"]([^'"]+)['"]\s*;?/gm, '');
    code = code.replace(/^(\s*)export\s+default\s+/m, (m, ws) => { exportsList.push('default: __default'); return `${ws}const __default = `; });
    const where = path.relative(srcDir, file);
    code = code.replace(/^(\s*)export\s+(const|let|var)(?=[\s{[])/gm, (m, ws, kw, off, all) => {
      exportsList.push(...declaredNames(all, off + m.length, where));
      return `${ws}${kw}`;
    });
    code = code.replace(/^(\s*)export\s+(function\s*\*?|async\s+function\s*\*?|class)\s*([\w$]+)/gm, (m, ws, kw, name) => { exportsList.push(name); return `${ws}${kw.trim()} ${name}`; });
    code = code.replace(/^\s*export\s*\{([^}]*)\}\s*;?/gm, (m, list) => {
      for (const s of list.split(',').map((x) => x.trim()).filter(Boolean)) {
        const [a, b] = s.split(/\s+as\s+/);
        exportsList.push(b ? `${b.trim()}: ${a.trim()}` : a.trim());
      }
      return '';
    });
    const stray = /^[ \t]*export\b.*$/m.exec(blankLiterals(code));
    if (stray) {
      const line = code.slice(0, stray.index).split('\n').length;
      throw new Error(`unsupported export form in ${where} (bundled line ${line}): ${stray[0].trim().slice(0, 80)}`);
    }
    const used = usedExports.get(file);
    let keptExportEntries = exportsList;
    if (used instanceof Set) {
      keptExportEntries = exportsList.filter((e) => used.has(e.split(':')[0].trim()));
      const keptLocal = new Set(keptExportEntries.map((e) => (e.includes(':') ? e.split(':')[1] : e).trim()));
      code = treeShakeModule(code, keptLocal);
    }
    parts.push(`const ${id}=(()=>{\n${compactJs(code)}\nreturn{${keptExportEntries.join(',')}};\n})();`);
  }
  const bundled = parts.join('\n');
  // Parse-check compacted bundle at build time so syntax bugs fail fast.
  new vm.Script(`"use strict";\n${bundled}`, { filename: path.relative(gameDir, outFile) });
  return bundled;
}

function build() {
  let html = read(entry).replace(/>\s*\n+\s*</g, '><');
  html = html.replace(/<link\s+[^>]*rel=["']stylesheet["'][^>]*>/gi, (tag) => {
    const href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
    if (!href) return tag;
    if (isRemote(href)) throw new Error('remote stylesheet not allowed: ' + href);
    return `<style>\n${safeStyle(inlineCss(path.resolve(srcDir, href)))}\n</style>`;
  });
  html = html.replace(/<script\s+([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (tag, pre, src, post) => {
    if (isRemote(src)) throw new Error('remote script not allowed: ' + src);
    const file = path.resolve(srcDir, src);
    if (/type=["']module["']/i.test(pre + post)) return `<script>\n"use strict";\n${safeScript(bundleModules(file))}\n</script>`;
    return `<script>\n${safeScript(read(file))}\n</script>`;
  });
  html = html.replace(/<!--\s*@inline\s+(\S+)\s+as\s+(\w+)(?:\s+(runtime))?\s*-->/g, (m, rel, name, mode) => {
    const file = path.resolve(srcDir, rel);
    const raw = read(file);
    let value;
    if (rel.endsWith('.json')) {
      const parsed = JSON.parse(raw);
      value = JSON.stringify(mode === 'runtime' ? filterRuntimeJson(parsed) : parsed);
    } else {
      value = JSON.stringify(raw.trim());
    }
    return `<script>const ${name} = ${safeScript(value)};</script>`;
  });
  const banner = `<!-- GENERATED by shared/tools/inline.mjs from src/ – edit src/, not this file. -->\n`;
  html = html.replace(/^(<!doctype html>)/i, `$1\n${banner}`);
  fs.writeFileSync(outFile, html);
  console.log(`built ${path.relative(process.cwd(), outFile)} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
}

build();
if (args.includes('--watch')) {
  let timer = null;
  fs.watch(srcDir, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => { try { build(); } catch (e) { console.error('build failed:', e.message); } }, 100);
  });
  console.log('watching ' + path.relative(process.cwd(), srcDir));
}
