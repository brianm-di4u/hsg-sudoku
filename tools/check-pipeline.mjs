#!/usr/bin/env node
// Pure-Node (<1 s) static & mathematical pipeline gate for Central Avenue Sudoku (hsg-sudoku).
// Verifies:
//   (1) 8-layer downward-only acyclic ES import DAG across src/**/*.js, L4 audio isolation,
//       zero inline.mjs forbidden exports, src/index.html & package.json hygiene;
//   (2) Compiled index.html <= 650 KB soft / <= 750 KB hard (<= 210 KB gzipped, OD-W5-01) + projected telemetry;
//   (3) assets/manifest.json parity, WebP <= 3,584 KB, transparent woodcut opaquePaperInteriorPx === 0,
//       HABS clip-geology hue guardrail, art.json src schema, PROMPTS.md parity, <= 200 KB font CSS & zero vendor/*.woff2;
//   (4) 544-pair linear-RGB Machado 2009 CVD contrast >= 4.50:1 (clean + bipolar grain),
//       calibrated HC hairlines (#786F5D/#8E8475), HC digit hierarchy, Night RM refusal (#38312B),
//       plus Wave-6 CSS/chrome invariants (>=24px Grenze Gotisch, open-rule .inert-ledger, no art=1 opacity keycap dimming, no active-desk Press Morgue);
//   (5) Exact 33-62px WF-6 Section 3.1 sub-cell radial clearance math (0.0px overlap);
//   (6) Strict LF line endings & zero external https:// / http:// URLs in built index.html.

import crypto from 'node:crypto';
import { projectedInput } from './offline-inputs.mjs';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  BUDGETS,
  DAG_LAYERS,
  LIGHTING_PRESETS,
  MATERIAL_CONFIG,
  PALETTES,
  computeRadialGeometry,
} from '../src/core/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'src');

// Machado, Oliveira, Fernandes (2009) severity 1.0 CVD simulation matrices in linear RGB.
const MACHADO_MATRICES = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.011820, 0.042940, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.303900],
  ],
};

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function walkFiles(dir, filterFn = null, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, filterFn, out);
    } else if (!filterFn || filterFn(full)) {
      out.push(full);
    }
  }
  return out;
}

function skipQuoted(code, start) {
  const quote = code[start];
  for (let i = start + 1; i < code.length; i++) {
    const ch = code[i];
    if (ch === '\\') { i++; continue; }
    if (ch === quote) return i + 1;
    if (quote === '`' && ch === '$' && code[i + 1] === '{') {
      let depth = 1;
      for (i += 2; i < code.length && depth > 0; i++) {
        const inner = code[i];
        if (inner === '"' || inner === "'" || inner === '`') {
          i = skipQuoted(code, i) - 1;
          continue;
        }
        if (inner === '{') depth++;
        else if (inner === '}') depth--;
      }
      i--;
    }
  }
  return code.length;
}

function blankCommentsAndStrings(code, keepStrings = false) {
  const chunks = [];
  const len = code.length;
  let seg = 0;
  for (let i = 0; i < len;) {
    const cc = code.charCodeAt(i);
    if (cc === 34 || cc === 39 || cc === 96) {
      const end = skipQuoted(code, i);
      if (!keepStrings) {
        if (i > seg) chunks.push(code.slice(seg, i));
        chunks.push(code.slice(i, end).replace(/[^\n]/g, ' '));
        seg = end;
      }
      i = end;
      continue;
    }
    if (cc === 47) {
      const nc = code.charCodeAt(i + 1);
      if (nc === 47) {
        if (i > seg) chunks.push(code.slice(seg, i));
        const nl = code.indexOf('\n', i + 2);
        const end = nl < 0 ? len : nl;
        chunks.push(' '.repeat(end - i));
        seg = end;
        i = end;
        continue;
      }
      if (nc === 42) {
        if (i > seg) chunks.push(code.slice(seg, i));
        const close = code.indexOf('*/', i + 2);
        const end = close < 0 ? len : close + 2;
        chunks.push(code.slice(i, end).replace(/[^\n]/g, ' '));
        seg = end;
        i = end;
        continue;
      }
    }
    i++;
  }
  if (seg < len) chunks.push(code.slice(seg));
  return chunks.join('');
}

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
const NO_ASI_AFTER = new Set([
  '{', '(', '[', ',', ';', ':', '?', '=', '+=', '-=', '*=', '/=', '%=', '&&=', '||=', '??=', '**=',
  '=>', '&&', '||', '??', '==', '!=', '===', '!==', '<', '>', '<=', '>=', '<<', '>>', '>>>',
  '&', '|', '^', '*', '/', '%', '**', '.', '?.', '...', '!', '~',
]);
const NO_ASI_BEFORE = new Set([')', ']', '}', ',', ';', ':', '?', '&&', '||', '??', '?.', '.']);
const BLOCK_CONT_KEYWORDS = new Set(['else', 'catch', 'finally']);

function compactJsExact(code) {
  const chunks = [];
  let hasOut = false;
  let endsNl = false;
  let prevKind = 'punct';
  let prevVal = '';
  let hadNewline = false;
  const parenStack = [];
  let lastWasCtrlKw = false;

  const needSpace = (nextKind, nextVal) => {
    if (!hasOut || endsNl) return false;
    if ((prevKind === 'word' || prevKind === 'num') && (nextKind === 'word' || nextKind === 'num')) return true;
    if (prevVal === '+' && nextVal.charCodeAt(0) === 43) return true;
    if (prevVal === '-' && nextVal.charCodeAt(0) === 45) return true;
    if (prevKind === 'incdec' && (nextVal.charCodeAt(0) === 43 || nextVal.charCodeAt(0) === 45)) return true;
    if (prevVal === '/' && (nextVal.charCodeAt(0) === 47 || nextVal.charCodeAt(0) === 42)) return true;
    if (prevKind === 'word' && nextKind === 'regex') return true;
    return false;
  };
  const emit = (kind, val) => {
    if ((prevVal === ',' || prevVal === ';') && val === '}') {
      const last = chunks.pop();
      if (last && last.length > 1) chunks.push(last.slice(0, -1));
      hasOut = chunks.length > 0;
      endsNl = hasOut && chunks[chunks.length - 1].endsWith('\n');
    }
    let emittedNl = false;
    if (hadNewline && hasOut && !endsNl) {
      const skipNl = NO_ASI_AFTER.has(prevVal) || NO_ASI_BEFORE.has(val) || (prevVal === '}' && BLOCK_CONT_KEYWORDS.has(val));
      if (!skipNl) { chunks.push('\n'); endsNl = true; emittedNl = true; }
    }
    if (!emittedNl && needSpace(kind, val)) chunks.push(' ');
    chunks.push(val);
    hasOut = true;
    endsNl = val.charCodeAt(val.length - 1) === 10;
    prevKind = kind;
    prevVal = val;
    hadNewline = false;
  };
  const canStartRegex = () => !hasOut || (prevKind === 'word' ? REGEX_PRECEDING_KEYWORDS.has(prevVal) : (prevKind === 'closeCtrlParen' || prevKind === 'punct'));

  const isIdentStart = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || cc === 95 || cc === 36;
  const isIdentPart = (cc) => isIdentStart(cc) || (cc >= 48 && cc <= 57);
  const TWO_PUNCT = new Set(['==', '!=', '<=', '>=', '&&', '||', '??', '=>', '?.', '**', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=']);
  const THREE_PUNCT = new Set(['===', '!==', '>>>', '...', '??=', '&&=', '||=', '**=']);

  const len = code.length;
  for (let i = 0; i < len;) {
    const cc = code.charCodeAt(i);
    if (cc === 32 || cc === 9 || cc === 13) { i++; continue; }
    if (cc === 10) { hadNewline = true; i++; continue; }
    if (cc === 47) {
      const nc = code.charCodeAt(i + 1);
      if (nc === 47) {
        const nl = code.indexOf('\n', i + 2);
        if (nl < 0) break;
        hadNewline = true; i = nl + 1; continue;
      }
      if (nc === 42) {
        const end = code.indexOf('*/', i + 2);
        if (end < 0) break;
        if (code.indexOf('\n', i + 2) >= 0 && code.indexOf('\n', i + 2) < end) hadNewline = true;
        i = end + 2; continue;
      }
      if (canStartRegex()) {
        const end = skipRegex(code, i);
        emit('regex', code.slice(i, end)); lastWasCtrlKw = false; i = end; continue;
      }
    }
    if (cc === 34 || cc === 39 || cc === 96) {
      const end = skipQuoted(code, i);
      emit('str', code.slice(i, end)); lastWasCtrlKw = false; i = end; continue;
    }
    if (isIdentStart(cc)) {
      let j = i + 1;
      while (j < len && isIdentPart(code.charCodeAt(j))) j++;
      const word = code.slice(i, j);
      emit('word', word); lastWasCtrlKw = CTRL_PAREN_KEYWORDS.has(word); i = j; continue;
    }
    if ((cc >= 48 && cc <= 57) || (cc === 46 && code.charCodeAt(i + 1) >= 48 && code.charCodeAt(i + 1) <= 57)) {
      let j = i + 1;
      while (j < len) {
        const jc = code.charCodeAt(j);
        if (!isIdentPart(jc) && jc !== 46) break;
        if ((jc === 101 || jc === 69) && (code.charCodeAt(j + 1) === 43 || code.charCodeAt(j + 1) === 45)) j += 2;
        else j++;
      }
      emit('num', code.slice(i, j)); lastWasCtrlKw = false; i = j; continue;
    }
    if (i + 2 < len) {
      const three = code.slice(i, i + 3);
      if (THREE_PUNCT.has(three)) { emit('punct', three); lastWasCtrlKw = false; i += 3; continue; }
    }
    if (i + 1 < len) {
      const two = code.slice(i, i + 2);
      if (two === '++' || two === '--') { emit('incdec', two); lastWasCtrlKw = false; i += 2; continue; }
      if (TWO_PUNCT.has(two)) { emit('punct', two); lastWasCtrlKw = false; i += 2; continue; }
    }
    const c = code[i];
    if (cc === 40) { parenStack.push(lastWasCtrlKw); emit('punct', c); lastWasCtrlKw = false; }
    else if (cc === 41) { emit(parenStack.pop() ? 'closeCtrlParen' : 'closeParen', c); lastWasCtrlKw = false; }
    else if (cc === 93) { emit('closeBracket', c); lastWasCtrlKw = false; }
    else { emit('punct', c); lastWasCtrlKw = false; }
    i++;
  }
  return chunks.join('');
}

function compactCssApprox(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,>])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

function declaredExportNames(code, i) {
  const names = [];
  let depth = 0, expectName = true, last = '';
  while (i < code.length) {
    if (expectName) {
      const m = /^\s*([\w$]+|\{[^{}]*\}|\[[^[\]]*\])/.exec(code.slice(i, i + 4000));
      if (!m) break;
      const p = m[1];
      if (p[0] === '{' || p[0] === '[') {
        for (let part of p.slice(1, -1).split(',')) {
          part = part.trim().replace(/^\.\.\./, '').split('=')[0].trim();
          if (p[0] === '{' && part.includes(':')) part = part.split(':')[1].trim();
          if (part && /^[\w$]+$/.test(part)) names.push(part);
        }
      } else names.push(p);
      i += m[0].length; expectName = false; last = 'x'; continue;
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

function treeShakeModuleExact(code, keptExports) {
  let out = code;
  for (let pass = 0; pass < 64; pass++) {
    const blanked = blankCommentsAndStrings(out, false);
    const idCounts = new Map();
    const idRe = /\b[\w$]+\b/g;
    let im;
    while ((im = idRe.exec(out)) !== null) idCounts.set(im[0], (idCounts.get(im[0]) || 0) + 1);
    let depth = 0;
    const lineDepths = new Map();
    for (let i = 0; i < blanked.length; i++) {
      if (i === 0 || blanked[i - 1] === '\n') lineDepths.set(i, depth);
      const ch = blanked.charCodeAt(i);
      if (ch === 123) depth++;
      else if (ch === 125) depth--;
    }
    const cuts = [];
    const re = /^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/gm;
    let m;
    while ((m = re.exec(blanked)) !== null) {
      if (lineDepths.get(m.index) !== 0) continue;
      const name = m[1];
      if (keptExports.has(name) || idCounts.get(name) !== 1) continue;
      let pDepth = 1, pIdx = m.index + m[0].length;
      while (pIdx < blanked.length && pDepth > 0) {
        const pc = blanked.charCodeAt(pIdx);
        if (pc === 40) pDepth++;
        else if (pc === 41) pDepth--;
        pIdx++;
      }
      const braceOpen = blanked.indexOf('{', pIdx);
      if (braceOpen < 0) continue;
      let d = 0, end = -1;
      for (let i = braceOpen; i < blanked.length; i++) {
        const bc = blanked.charCodeAt(i);
        if (bc === 123) d++;
        else if (bc === 125) { d--; if (d === 0) { end = i + 1; break; } }
      }
      if (end > m.index) cuts.push([m.index, end]);
    }
    const cRe = /^const\s+([\w$]+)\s*=\s*(?:Object\.freeze\(|deepFreeze\(|new Set\(|[\[{'"\d-])/gm;
    while ((m = cRe.exec(blanked)) !== null) {
      if (lineDepths.get(m.index) !== 0) continue;
      const name = m[1];
      if (keptExports.has(name) || idCounts.get(name) !== 1) continue;
      let dP = 0, dB = 0, dK = 0, end = -1;
      for (let i = m.index; i < blanked.length; i++) {
        const cc = blanked.charCodeAt(i);
        if (cc === 40) dP++; else if (cc === 41) dP--;
        else if (cc === 123) dB++; else if (cc === 125) dB--;
        else if (cc === 91) dK++; else if (cc === 93) dK--;
        else if (cc === 59 && dP === 0 && dB === 0 && dK === 0) { end = i + 1; break; }
      }
      if (end > m.index) cuts.push([m.index, end]);
    }
    if (!cuts.length) break;
    cuts.sort((a, b) => a[0] - b[0]);
    let nextOut = '', pos = 0;
    for (const [s, e] of cuts) {
      if (s < pos) continue;
      nextOut += out.slice(pos, s);
      pos = e;
    }
    out = nextOut + out.slice(pos);
  }
  return out;
}

// Pure in-memory reproduction of shared/tools/inline.mjs bundling (0 disk writes, 0 mtime checks).
function buildInlineHtmlInMemory(srcDir, entryHtmlPath) {
  const readLf = (f) => projectedInput(path.dirname(srcDir), f).replace(/\r\n?/g, '\n');
  const safeScript = (s) => s.replace(/<\/script/gi, '<\\/script');
  const safeStyle = (s) => s.replace(/<\/style/gi, '<\\/style');
  const inlineCss = (file, seen = new Set()) => {
    if (seen.has(file) || !fs.existsSync(file)) return '';
    seen.add(file);
    const raw = readLf(file).replace(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*;/g, (_, rel) =>
      inlineCss(path.resolve(path.dirname(file), rel), seen));
    return compactCssApprox(raw);
  };
  const bundleModules = (entryFile) => {
    const order = [], ids = new Map(), usedExports = new Map();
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
      if (ids.has(file) || stack.includes(file) || !fs.existsSync(file)) return;
      const code = readLf(file), deps = [];
      code.replace(/^\s*import\s+(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]\s*;?/gm, (_, what, spec) => {
        if (!spec.startsWith('.')) return;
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
      let code = readLf(file);
      const exportsList = [];
      code = code.replace(/^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm, (_, what, spec) => {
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
      code = code.replace(/^(\s*)export\s+default\s+/m, (_, ws) => { exportsList.push('default: __default'); return `${ws}const __default = `; });
      code = code.replace(/^(\s*)export\s+(const|let|var)(?=[\s{[])/gm, (m, ws, kw, off, all) => {
        exportsList.push(...declaredExportNames(all, off + m.length));
        return `${ws}${kw}`;
      });
      code = code.replace(/^(\s*)export\s+(function\s*\*?|async\s+function\s*\*?|class)\s*([\w$]+)/gm, (_, ws, kw, name) => {
        exportsList.push(name);
        return `${ws}${kw.trim()} ${name}`;
      });
      code = code.replace(/^\s*export\s*\{([^}]*)\}\s*;?/gm, (_, list) => {
        for (const s of list.split(',').map((x) => x.trim()).filter(Boolean)) {
          const [a, b] = s.split(/\s+as\s+/);
          exportsList.push(b ? `${b.trim()}: ${a.trim()}` : a.trim());
        }
        return '';
      });
      const used = usedExports.get(file);
      // The canonical bank also supplies build-only tools. Never silently bind
      // a new runtime import to undefined after projecting its smaller API.
      if (file === path.resolve(srcDir, 'data/seeds-packed.js')) {
        if (!(used instanceof Set)) throw Error('Import named runtime seed accessors only');
        for (const name of used) {
          if (!exportsList.includes(name)) throw Error('Missing runtime seed accessor: ' + name);
        }
      }
      let kept = exportsList;
      if (used instanceof Set) {
        kept = exportsList.filter((e) => used.has(e.split(':')[0].trim()));
        const keptLocal = new Set(kept.map((e) => (e.includes(':') ? e.split(':')[1] : e).trim()));
        code = treeShakeModuleExact(code, keptLocal);
      }
      parts.push(`const ${id}=(()=>{\n${compactJsExact(code)}\nreturn{${kept.join(',')}};\n})();`);
    }
    return parts.join('\n');
  };

  let html = readLf(entryHtmlPath).replace(/>\s*\n+\s*</g, '><');
  let bundledModule = false;
  html = html.replace(/<link\s+[^>]*rel=["']stylesheet["'][^>]*>/gi, (tag) => {
    const href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
    if (!href || /^(https?:)?\/\//i.test(href)) return tag;
    return `<style>\n${safeStyle(inlineCss(path.resolve(srcDir, href)))}\n</style>`;
  });
  html = html.replace(/<script\s+([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (tag, pre, src, post) => {
    if (/^(https?:)?\/\//i.test(src)) return tag;
    const file = path.resolve(srcDir, src);
    if (!fs.existsSync(file)) return tag;
    if (/type=["']module["']/i.test(pre + post)) {
      bundledModule = true;
      return `<script>\n"use strict";\n${safeScript(bundleModules(file))}\n</script>`;
    }
    return `<script>\n${safeScript(readLf(file))}\n</script>`;
  });
  html = html.replace(/<!--\s*@inline\s+(\S+)\s+as\s+(\w+)(?:\s+(runtime))?\s*-->/g, (_, rel, name) => {
    const file = path.resolve(srcDir, rel);
    if (!fs.existsSync(file)) return `<script>const ${name} = {};</script>`;
    const raw = readLf(file);
    const value = rel.endsWith('.json') ? JSON.stringify(JSON.parse(raw)) : JSON.stringify(raw.trim());
    return `<script>const ${name} = ${safeScript(value)};</script>`;
  });
  const banner = '<!-- GENERATED by shared/tools/inline.mjs from src/ – edit src/, not this file. -->\n';
  html = html.replace(/^(<!doctype html>)/i, `$1\n${banner}`);
  return bundledModule ? Buffer.from(html, 'utf8') : null;
}

function hexToRgb(hex) {
  const clean = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`invalid 6-digit hex color: ${hex}`);
  }
  const n = parseInt(clean.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function srgbChannelToLinear(c255) {
  const v = c255 / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function simulateLinearCvd(linRgb, mode) {
  const m = MACHADO_MATRICES[mode];
  return [
    Math.min(1, Math.max(0, m[0][0] * linRgb[0] + m[0][1] * linRgb[1] + m[0][2] * linRgb[2])),
    Math.min(1, Math.max(0, m[1][0] * linRgb[0] + m[1][1] * linRgb[1] + m[1][2] * linRgb[2])),
    Math.min(1, Math.max(0, m[2][0] * linRgb[0] + m[2][1] * linRgb[1] + m[2][2] * linRgb[2])),
  ];
}

function relativeLuminanceLinear(linRgb) {
  return 0.2126 * linRgb[0] + 0.7152 * linRgb[1] + 0.0722 * linRgb[2];
}

function contrastRatioRgb(rgbA, rgbB, mode = 'normal') {
  const linA = simulateLinearCvd(rgbA.map(srgbChannelToLinear), mode);
  const linB = simulateLinearCvd(rgbB.map(srgbChannelToLinear), mode);
  const l1 = relativeLuminanceLinear(linA);
  const l2 = relativeLuminanceLinear(linB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function blendRgb(rgb, targetRgb, alpha) {
  return [
    rgb[0] * (1 - alpha) + targetRgb[0] * alpha,
    rgb[1] * (1 - alpha) + targetRgb[1] * alpha,
    rgb[2] * (1 - alpha) + targetRgb[2] * alpha,
  ];
}

function collectHexStrings(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const keyPath = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string' && v.startsWith('#')) {
      out.push([keyPath, v]);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      collectHexStrings(v, keyPath, out);
    }
  }
  return out;
}

export function runPipelineChecks(rootDir = ROOT, opts = {}) {
  const palettes = opts.palettes || PALETTES;
  const materialConfig = opts.materialConfig || MATERIAL_CONFIG;
  const lightingPresets = opts.lightingPresets || LIGHTING_PRESETS;
  const budgets = opts.budgets || BUDGETS;
  const dagLayers = opts.dagLayers || DAG_LAYERS;
  const radialFn = opts.radialFn || computeRadialGeometry;
  const t0 = performance.now();
  const srcDir = path.join(rootDir, 'src');
  const failures = [];
  const warnings = [];
  const telemetry = {};

  // --- (1) Package.json & src/index.html Hygiene ---
  const pkgPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    failures.push('package.json missing');
  } else {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.type !== 'module') failures.push(`package.json "type" must be "module" (got ${pkg.type})`);
    if (pkg.license !== 'MIT') failures.push(`package.json "license" must be "MIT" (got ${pkg.license})`);
    const scripts = pkg.scripts || {};
    for (const req of ['build', 'check', 'facts', 'sim', 'test:node', 'pretest', 'test']) {
      if (!scripts[req]) failures.push(`package.json missing required script "${req}"`);
    }
  }

  const srcHtmlPath = path.join(srcDir, 'index.html');
  if (!fs.existsSync(srcHtmlPath)) {
    failures.push('src/index.html missing');
  } else {
    const srcHtml = fs.readFileSync(srcHtmlPath, 'utf8');
    if (!/<html\b[^>]*\blang=["']en["']/i.test(srcHtml)) {
      failures.push('src/index.html missing <html lang="en">');
    }
    if (!/<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["'][^"']+["']/i.test(srcHtml)) {
      failures.push('src/index.html missing non-empty <meta name="description">');
    }
    if (/<link\b[^>]*href=["'][^"']*vendor\//i.test(srcHtml)) {
      failures.push('CD-WF3-10 violation: static <link> referencing vendor/ in src/index.html');
    }
  }

  // --- (1b) 8-Layer Downward-Only Acyclic ES Module DAG & inline.mjs Forbidden Exports ---
  const jsFiles = walkFiles(srcDir, (f) => f.endsWith('.js')).sort();
  const graph = new Map();
  const srcBytesBySubsystem = {};

  for (const absFile of jsFiles) {
    const rel = toPosix(path.relative(srcDir, absFile));
    const subsystem = rel.includes('/') ? rel.split('/')[0] : 'root';
    const raw = fs.readFileSync(absFile, 'utf8');
    srcBytesBySubsystem[subsystem] = (srcBytesBySubsystem[subsystem] || 0) + Buffer.byteLength(raw, 'utf8');

    const layer = dagLayers[rel];
    if (layer === undefined) {
      failures.push(`DAG violation: unclassified module src/${rel} is not in canonical 8-layer DAG_LAYERS`);
    }

    const noComments = blankCommentsAndStrings(raw, true);
    const blanked = blankCommentsAndStrings(raw, false);
    const deps = [];

    // Extract static relative imports (comments stripped, strings preserved; never cross ';')
    const importRe = /^\s*import\s+(?:['"]([^'"]+)['"]|[^;'"]+?\s+from\s+['"]([^'"]+)['"])\s*;?/gm;
    let match;
    while ((match = importRe.exec(noComments)) !== null) {
      const spec = match[1] || match[2];
      if (/^(https?:)?\/\//i.test(spec)) {
        failures.push(`DAG violation: remote import "${spec}" in src/${rel}`);
        continue;
      }
      if (!spec.startsWith('.')) {
        failures.push(`DAG violation: bare import "${spec}" in src/${rel} (inline.mjs requires relative paths)`);
        continue;
      }
      const resolved = path.resolve(path.dirname(absFile), spec);
      if (!fs.existsSync(resolved)) {
        failures.push(`DAG violation: missing import target "${spec}" in src/${rel}`);
        continue;
      }
      const depRel = toPosix(path.relative(srcDir, resolved));
      deps.push(depRel);
      const depLayer = dagLayers[depRel];
      if (layer !== undefined && depLayer !== undefined && depLayer > layer) {
        failures.push(`DAG violation: upward import src/${rel} (L${layer}) -> src/${depRel} (L${depLayer})`);
      }
      if (rel === 'audio/webaudio-engine.js' && depLayer !== 0 && depRel !== 'render/glyph-rigs.js') {
        failures.push(`DAG L4 isolation violation: src/${rel} may only import L0 or render/glyph-rigs.js (imported src/${depRel})`);
      }
    }
    graph.set(rel, deps);

    // Check inline.mjs forbidden export forms (comments & strings blanked)
    if (/^\s*export\s+\*\s+from\b/m.test(blanked) || /^\s*export\s*\{[^}]*\}\s*from\b/m.test(blanked)) {
      failures.push(`inline.mjs forbidden re-export ("export * / export ... from") in src/${rel}`);
    }
    const exportLetRe = /^\s*export\s+let\s+([\w$]+)\s*(=[^;\n]*)?/gm;
    while ((match = exportLetRe.exec(blanked)) !== null) {
      const varName = match[1];
      const afterDecl = blanked.slice(match.index + match[0].length);
      const reassignRe = new RegExp(`\\b${varName}\\s*(?:=(?!=)|[+\\-*/%&|^]=|\\+\\+|--)`);
      const isReassigned = reassignRe.test(afterDecl);
      const initRhs = (match[2] || '').trim();
      const looksNonObject = !initRhs || /^=\s*(?:[^\{\[\w]|true\b|false\b|null\b|undefined\b|\d)/.test(initRhs);
      if (isReassigned || looksNonObject) {
        failures.push(`inline.mjs forbidden "export let ${varName}" in src/${rel} (export mutable const object instead)`);
      }
    }
  }

  // DFS cycle detection over src/**/*.js
  const visitState = new Map(); // 0=unvisited, 1=visiting, 2=done
  const dfsStack = [];
  function dfs(node) {
    visitState.set(node, 1);
    dfsStack.push(node);
    for (const dep of graph.get(node) || []) {
      const st = visitState.get(dep) || 0;
      if (st === 1) {
        const cycleStart = dfsStack.indexOf(dep);
        failures.push(`DAG circular import: ${[...dfsStack.slice(cycleStart), dep].join(' -> ')}`);
      } else if (st === 0) {
        dfs(dep);
      }
    }
    dfsStack.pop();
    visitState.set(node, 2);
  }
  for (const node of graph.keys()) {
    if (!visitState.get(node)) dfs(node);
  }

  // Record CSS source bytes and check whether 100% of src/**/*.js modules are wired into main.js.
  const cssFiles = walkFiles(path.join(srcDir, 'styles'), (f) => f.endsWith('.css'));
  srcBytesBySubsystem.styles = cssFiles.reduce((sum, f) => sum + fs.statSync(f).size, 0);

  const reachableFromMain = new Set();
  const markReachable = (node) => {
    if (reachableFromMain.has(node) || !graph.has(node)) return;
    reachableFromMain.add(node);
    for (const dep of graph.get(node) || []) markReachable(dep);
  };
  markReachable('main.js');
  const allSrcWired = graph.size > 0 && reachableFromMain.size === graph.size;

  // --- (2) Compiled index.html Byte Budgets & Per-Subsystem Telemetry ---
  const htmlPath = opts.candidate || path.join(rootDir, 'index.html');
  let htmlBuf = null;
  if (!fs.existsSync(htmlPath)) {
    failures.push('index.html missing (run npm.cmd run build)');
  } else {
    htmlBuf = fs.readFileSync(htmlPath);
    const htmlText = htmlBuf.toString('utf8');
    const rawBytes = htmlBuf.length;
    const gzipBytes = zlib.gzipSync(htmlBuf, { level: 9 }).length;

    const styleBytes = (htmlText.match(/<style>[\s\S]*?<\/style>/gi) || [])
      .reduce((sum, m) => sum + Buffer.byteLength(m, 'utf8'), 0);
    const scriptMatches = htmlText.match(/<script>[\s\S]*?<\/script>/gi) || [];
    let manifestInlineBytes = 0;
    let jsBundleBytes = 0;
    for (const s of scriptMatches) {
      const len = Buffer.byteLength(s, 'utf8');
      if (s.includes('const ART_MANIFEST =')) manifestInlineBytes += len;
      else jsBundleBytes += len;
    }

    telemetry.indexHtml = {
      rawBytes,
      gzipBytes,
      styleBytes,
      manifestInlineBytes,
      jsBundleBytes,
      shellBytes: Math.max(0, rawBytes - styleBytes - manifestInlineBytes - jsBundleBytes),
      srcBytesBySubsystem,
    };

    const softKb = (budgets.indexHtmlSoftBytes / 1024).toFixed(0);
    const hardKb = (budgets.indexHtmlHardBytes / 1024).toFixed(0);
    const gzHardKb = (budgets.indexHtmlGzipHardBytes / 1024).toFixed(0);
    if (rawBytes > budgets.indexHtmlHardBytes) {
      failures.push(`index.html raw ${(rawBytes / 1024).toFixed(2)} KB exceeds ${hardKb} KB hard budget`);
    } else if (rawBytes > budgets.indexHtmlSoftBytes) {
      warnings.push(`index.html raw ${(rawBytes / 1024).toFixed(2)} KB exceeds ${softKb} KB soft target (<= ${hardKb} KB hard)`);
    }
    if (gzipBytes > budgets.indexHtmlGzipHardBytes) {
      failures.push(`index.html gzip ${(gzipBytes / 1024).toFixed(2)} KB exceeds ${gzHardKb} KB hard budget`);
    }

    // --- (6b) Zero External URLs in Built index.html ---
    const urlRe = /https?:\/\/[^\s"'<>\\)]+/gi;
    const allowedNamespaces = new Set([
      'http://www.w3.org/2000/svg',
      'http://www.w3.org/1999/xlink',
    ]);
    const foundUrls = [];
    let uMatch;
    while ((uMatch = urlRe.exec(htmlText)) !== null) {
      const url = uMatch[0];
      if (!allowedNamespaces.has(url)) foundUrls.push(url);
    }
    if (foundUrls.length > 0) {
      failures.push(`Built index.html contains external URL(s): ${foundUrls.slice(0, 5).join(', ')}`);
    }
  }

  // Ruling-1 projected compacted bundle telemetry: exact in-memory inline.mjs bundle when 100% wired
  // (zero disk writes, zero filesystem mtime checks), falling back to compactJsExact when partially wired.
  let projectedRawBytes;
  let projectedGzipBytes;
  let projectedSource = 'approx';
  const exactInMemBuf = allSrcWired && fs.existsSync(srcHtmlPath)
    ? buildInlineHtmlInMemory(srcDir, srcHtmlPath)
    : null;
  if (exactInMemBuf !== null) {
    projectedRawBytes = exactInMemBuf.length;
    projectedGzipBytes = (htmlBuf && telemetry.indexHtml && exactInMemBuf.equals(htmlBuf))
      ? telemetry.indexHtml.gzipBytes
      : zlib.gzipSync(exactInMemBuf, { level: 9 }).length;
    projectedSource = 'exact-inline';
  } else {
    const projectedJsParts = [];
    for (const absFile of jsFiles) {
      const raw = fs.readFileSync(absFile, 'utf8');
      projectedJsParts.push(`const __m=(()=>{${compactJsExact(raw)}})();`);
    }
    const projectedCss = cssFiles.map((f) => compactCssApprox(fs.readFileSync(f, 'utf8'))).join('\n');
    const projectedShell = fs.existsSync(srcHtmlPath) ? fs.readFileSync(srcHtmlPath, 'utf8') : '';
    const manifestPathForProj = path.join(rootDir, 'assets', 'manifest.json');
    const projectedManifest = fs.existsSync(manifestPathForProj) ? fs.readFileSync(manifestPathForProj, 'utf8') : '{}';
    const projectedBuf = Buffer.from(
      `${projectedShell}\n<style>${projectedCss}</style>\n<script>const ART_MANIFEST=${projectedManifest};</script>\n<script>"use strict";\n${projectedJsParts.join('\n')}\n</script>\n`,
      'utf8',
    );
    projectedRawBytes = projectedBuf.length;
    projectedGzipBytes = zlib.gzipSync(projectedBuf, { level: 9 }).length;
  }
  telemetry.projectedBundle = {
    rawBytes: projectedRawBytes,
    gzipBytes: projectedGzipBytes,
    moduleCount: jsFiles.length,
    allSrcWired,
    source: projectedSource,
    softHeadroomBytes: budgets.indexHtmlSoftBytes - projectedRawBytes,
    hardHeadroomBytes: budgets.indexHtmlHardBytes - projectedRawBytes,
    gzipHeadroomBytes: budgets.indexHtmlGzipHardBytes - projectedGzipBytes,
  };
  const sameAsBuiltHtml = projectedSource === 'exact-inline'
    && telemetry.indexHtml
    && htmlBuf
    && exactInMemBuf
    && exactInMemBuf.equals(htmlBuf);
  if (projectedSource === 'exact-inline' && htmlBuf && exactInMemBuf && !exactInMemBuf.equals(htmlBuf)) {
    failures.push('Stale index.html: built index.html differs from src/ or assets/manifest.json (run npm run build)');
  }
  if (!sameAsBuiltHtml) {
    if (projectedRawBytes > budgets.indexHtmlHardBytes) {
      warnings.push(
        `Projected all-src compacted bundle ${(projectedRawBytes / 1024).toFixed(2)} KB exceeds ${(budgets.indexHtmlHardBytes / 1024).toFixed(0)} KB hard budget`,
      );
    } else if (projectedRawBytes > budgets.indexHtmlSoftBytes) {
      warnings.push(
        `Projected all-src compacted bundle ${(projectedRawBytes / 1024).toFixed(2)} KB exceeds ${(budgets.indexHtmlSoftBytes / 1024).toFixed(0)} KB soft target`,
      );
    }
    if (projectedGzipBytes > budgets.indexHtmlGzipHardBytes) {
      warnings.push(
        `Projected all-src compacted bundle gzip ${(projectedGzipBytes / 1024).toFixed(2)} KB exceeds ${(budgets.indexHtmlGzipHardBytes / 1024).toFixed(0)} KB hard gzip budget`,
      );
    }
  }

  // --- (3) assets/manifest.json Parity, Woodcut opaquePaperInteriorPx === 0 & Zero Raw vendor/*.woff2 ---
  const assetsDir = path.join(rootDir, 'assets');
  const manifestPath = path.join(assetsDir, 'manifest.json');
  let webpTotalBytes = 0;
  let manifestAssetCount = 0;
  let woodcutCount = 0;
  let woodcutOpaquePaperMax = 0;
  let keycapAuditCount = 0;
  let keycapWorstP5 = Infinity;
  let parsedManifest = null;

  if (!fs.existsSync(manifestPath)) {
    failures.push('assets/manifest.json missing');
  } else {
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      failures.push(`assets/manifest.json invalid JSON: ${err.message}`);
    }
    if (manifest && (typeof manifest !== 'object' || Array.isArray(manifest))) {
      failures.push('assets/manifest.json must be a JSON object');
    } else if (manifest) {
      parsedManifest = manifest;
      const diskWebps = walkFiles(assetsDir, (f) => f.endsWith('.webp'))
        .map((f) => path.basename(f))
        .sort();
      const manifestFiles = new Set();
      const assetKeys = [];
      const artSpecPath = path.join(rootDir, 'art-src', 'art.json');
      const woodcutNamesFromSpec = new Set();
      const specByName = new Map();
      let artSpec = null;
      if (fs.existsSync(artSpecPath)) {
        try {
          artSpec = JSON.parse(fs.readFileSync(artSpecPath, 'utf8'));
          for (const item of artSpec.items || []) {
            if (!item || !item.name) continue;
            specByName.set(item.name, item);
            if (item.keyPaperLuma || item.woodcut || item.auditWoodcut) woodcutNamesFromSpec.add(item.name);
            if (typeof item.src !== 'string' || !item.src.trim()) {
              failures.push(`W6-S6-01: art-src/art.json item "${item.name}" is missing required non-empty "src" path`);
            }
          }
        } catch (err) {
          failures.push(`art-src/art.json invalid JSON: ${err.message}`);
        }
      }

      for (const [key, entry] of Object.entries(manifest)) {
        if (!entry || typeof entry !== 'object' || !('file' in entry)) continue;
        assetKeys.push(key);
        manifestAssetCount++;
        manifestFiles.add(entry.file);
        const assetPath = path.join(assetsDir, entry.file);
        if (!fs.existsSync(assetPath)) {
          failures.push(`assets/manifest.json references missing file assets/${entry.file}`);
          continue;
        }
        const diskBuf = fs.readFileSync(assetPath);
        const actualBytes = diskBuf.length;
        if (typeof entry.bytes === 'number' && entry.bytes !== actualBytes) {
          failures.push(`assets/manifest.json byte mismatch for ${entry.file}: manifest=${entry.bytes} disk=${actualBytes}`);
        }
        if (typeof entry.sha256 === 'string' && entry.sha256.length >= 12) {
          const actualSha = crypto.createHash('sha256').update(diskBuf).digest('hex').slice(0, entry.sha256.length);
          if (actualSha !== entry.sha256) {
            failures.push(`assets/manifest.json sha256 mismatch for ${entry.file}: manifest=${entry.sha256} disk=${actualSha} (run npm run pack:art)`);
          }
        }
        const specItem = specByName.get(key);
        // Transparent keyed woodcuts vs full-bleed opaque painted plates (W6-S6-01):
        // Require opaquePaperInteriorPx === 0 ONLY on transparent keyed woodcuts.
        const isWoodcut = woodcutNamesFromSpec.has(key)
          || key === 'masthead-engraving'
          || key === 'masthead-engraving-night';
        if (isWoodcut) {
          woodcutCount++;
          if (typeof entry.opaquePaperInteriorPx !== 'number' || entry.opaquePaperInteriorPx !== 0) {
            const reported = entry.opaquePaperInteriorPx;
            if (typeof reported === 'number' && reported > woodcutOpaquePaperMax) woodcutOpaquePaperMax = reported;
            failures.push(`CD-WF6-05 violation: woodcut ${entry.file} must report opaquePaperInteriorPx === 0 (got ${reported})`);
          }
        } else if ('opaquePaperInteriorPx' in entry && entry.opaquePaperInteriorPx !== 0) {
          failures.push(`CD-WF6-05 violation: ${entry.file} has opaquePaperInteriorPx=${entry.opaquePaperInteriorPx} (must be 0)`);
        }
        // W6-S1-01 HABS drab-gray tufa hue guardrail & gouache saturation floor
        if (specItem && (specItem.hueGuard === 'habs-drab-tufa' || typeof specItem.minMeanSat === 'number')) {
          const ha = entry.hueAudit;
          if (!ha || typeof ha.orangeSharePct !== 'number' || typeof ha.turquoiseSharePct !== 'number' || typeof ha.meanSat !== 'number') {
            failures.push(`W6-S1-01 violation: ${entry.file} missing hueAudit metadata (run npm run pack:art)`);
          } else {
            if (specItem.hueGuard === 'habs-drab-tufa') {
              if (ha.orangeSharePct >= 1.0) {
                failures.push(`W6-S1-01 violation: ${entry.file} Yellowstone-orange share ${ha.orangeSharePct}% >= 1.0% (CD-WF3-05 drab-gray tufa required)`);
              }
              if (ha.turquoiseSharePct >= 1.0) {
                failures.push(`W6-S1-01 violation: ${entry.file} bright turquoise share ${ha.turquoiseSharePct}% >= 1.0% (CD-WF3-05 drab-gray tufa required)`);
              }
            }
            if (typeof specItem.minMeanSat === 'number' && ha.meanSat < specItem.minMeanSat) {
              failures.push(`W6-S1-01 violation: painted plate ${entry.file} meanSat=${ha.meanSat} < ${specItem.minMeanSat} (monochrome engraving drift banned)`);
            }
          }
        }
        // W6-S4-03 / W6-P-N03: Sampled Cycles keycap WebP linear-RGB Machado 2009 interior contrast guard
        if (specItem && specItem.contrastAudit) {
          const ka = entry.keycapContrastAudit;
          const minReq = typeof specItem.contrastAudit.minP5 === 'number' ? specItem.contrastAudit.minP5 : 4.5;
          if (!ka || typeof ka.minP5 !== 'number' || typeof ka.sampleCount !== 'number' || ka.sampleCount < 500) {
            failures.push(`W6-S4-03 / W6-P-N03 violation: keycap ${entry.file} missing valid keycapContrastAudit metadata (run npm run pack:art)`);
          } else {
            keycapAuditCount++;
            if (ka.minP5 < keycapWorstP5) keycapWorstP5 = ka.minP5;
            if (ka.minP5 < minReq) {
              failures.push(`W6-S4-03 / W6-P-N03 violation: keycap ${entry.file} interior Machado p5=${ka.minP5}:1 < ${minReq.toFixed(2)}:1 (${ka.worstCase || 'unknown'})`);
            }
          }
        }
      }

      for (const webpName of diskWebps) {
        const size = fs.statSync(path.join(assetsDir, webpName)).size;
        webpTotalBytes += size;
        if (!manifestFiles.has(webpName)) {
          failures.push(`assets/${webpName} is not listed in assets/manifest.json`);
        }
      }

      if (webpTotalBytes > budgets.webpTotalHardBytes) {
        failures.push(`assets/*.webp total ${(webpTotalBytes / 1024).toFixed(2)} KB exceeds ${(budgets.webpTotalHardBytes / 1024).toFixed(0)} KB hard budget`);
      }

      if (artSpec) {
        const specNames = (artSpec.items || []).map((i) => i.name).sort();
        const manNames = assetKeys.slice().sort();
        if (JSON.stringify(specNames) !== JSON.stringify(manNames)) {
          failures.push(`art-src/art.json (${specNames.join(',')}) != assets/manifest.json (${manNames.join(',')})`);
        }
        // W6-S1-09: PROMPTS.md provenance parity for every painted plate in art-src/art.json
        const promptsPath = path.join(rootDir, 'art-src', 'PROMPTS.md');
        if (fs.existsSync(promptsPath)) {
          const promptsText = fs.readFileSync(promptsPath, 'utf8');
          if (/0 B`? duplicate Night WebP pack/i.test(promptsText)) {
            failures.push('W6-S1-09: art-src/PROMPTS.md contains stale "0 B duplicate Night WebP pack" claim');
          }
          for (const item of artSpec.items || []) {
            if (item && item.source === 'painted-plate' && !promptsText.includes(item.name)) {
              failures.push(`W6-S1-09: painted plate "${item.name}" in art-src/art.json is missing from art-src/PROMPTS.md`);
            }
          }
          // W6-S1-01 / CD-WF3-05 / CD-WF6-40 / W6-S6-06: PROMPTS.md masthead-engraving negative constraints
          const mastheadPromptMatch = /###\s+(?:\d+\.\s*)?`masthead-engraving`/.exec(promptsText);
          const mastheadSection = mastheadPromptMatch
            ? promptsText.slice(mastheadPromptMatch.index, mastheadPromptMatch.index + 1800)
            : promptsText;
          if (!/(?:no|zero)\s+1983\s+Mountain\s+Tower/i.test(mastheadSection)) {
            failures.push('CD-WF3-05 violation: art-src/PROMPTS.md masthead-engraving prompt must explicitly ban the 1983 Mountain Tower');
          }
          if (!/flat[\s\w-]*Art\s+Deco[\s\w-]*Medical\s+Arts|Medical\s+Arts[\s\S]{0,120}flat/i.test(mastheadSection)) {
            failures.push('CD-WF3-05 violation: art-src/PROMPTS.md masthead-engraving prompt must enforce flat-crowned Art Deco Medical Arts');
          }
          if (!/zero\s+double-stacked\s+dome|single\s+octagonal\s+drum/i.test(mastheadSection)) {
            failures.push('CD-WF3-05 violation: art-src/PROMPTS.md masthead-engraving prompt must enforce single Quapaw dome');
          }
        }
      }
    }
  }

  const vendorDir = path.join(rootDir, 'vendor');
  let fontBundled = false;
  let fontCssBytes = 0;
  if (fs.existsSync(vendorDir)) {
    const rawWoff2 = walkFiles(vendorDir, (f) => f.toLowerCase().endsWith('.woff2'));
    if (rawWoff2.length > 0) {
      failures.push(`CD-WF3-10 violation: raw *.woff2 banned in vendor/ (${rawWoff2.map((f) => path.basename(f)).join(', ')})`);
    }
    const fontCssPath = path.join(vendorDir, 'masthead-font.css');
    if (fs.existsSync(fontCssPath)) {
      fontBundled = true;
      fontCssBytes = fs.statSync(fontCssPath).size;
      if (fontCssBytes > budgets.fontCssHardBytes) {
        failures.push(`vendor/masthead-font.css ${(fontCssBytes / 1024).toFixed(2)} KB exceeds ${(budgets.fontCssHardBytes / 1024).toFixed(0)} KB budget`);
      }
      const fontCssText = fs.readFileSync(fontCssPath, 'utf8');
      if (/https?:\/\//i.test(fontCssText)) {
        failures.push('CD-WF3-10 violation: vendor/masthead-font.css must contain zero external http(s):// URLs');
      }
      const oflPath = path.join(vendorDir, 'OFL.txt');
      if (!fs.existsSync(oflPath) || fs.statSync(oflPath).size === 0) {
        failures.push('CD-WF3-10 violation: non-empty vendor/OFL.txt required whenever vendor/masthead-font.css is shipped');
      }
    }
  }

  if (parsedManifest && parsedManifest.mastheadFontCss) {
    const cssRel = parsedManifest.mastheadFontCss;
    if (typeof cssRel !== 'string' || !/^vendor\/[a-z0-9_-]+\.css$/i.test(cssRel)) {
      failures.push(`CD-WF3-10 violation: assets/manifest.json mastheadFontCss must be a repo-local vendor/*.css path (got ${cssRel})`);
    } else {
      const resolvedCss = path.join(rootDir, cssRel);
      if (!fs.existsSync(resolvedCss)) {
        failures.push(`CD-WF3-10 violation: assets/manifest.json references missing ${cssRel}`);
      }
      if (!fs.existsSync(path.join(vendorDir, 'OFL.txt'))) {
        failures.push('CD-WF3-10 violation: vendor/OFL.txt missing while manifest.mastheadFontCss is configured');
      }
    }
    if (parsedManifest.mastheadFontStyle !== 'hybrid' && parsedManifest.mastheadFontStyle !== 'fraktur') {
      failures.push(`CD-WF2-05 violation: manifest.mastheadFontStyle must be "hybrid" or "fraktur" (got ${parsedManifest.mastheadFontStyle})`);
    }
  }

  const artFontsDir = path.join(rootDir, 'art-src', 'fonts');
  if (fs.existsSync(artFontsDir)) {
    for (const entry of fs.readdirSync(artFontsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.woff2')) {
        const size = fs.statSync(path.join(artFontsDir, entry.name)).size;
        if (size > budgets.fontWoff2HardBytes) {
          failures.push(`art-src/fonts/${entry.name} ${(size / 1024).toFixed(2)} KB exceeds 35 KB subset budget`);
        }
      }
    }
    // W6-S6-01: Exact art-src/fonts/bundle.json -> vendor/masthead-font.css + vendor/OFL.txt parity check
    const bundleJsonPath = path.join(artFontsDir, 'bundle.json');
    if (fs.existsSync(bundleJsonPath) && fs.existsSync(path.join(vendorDir, 'masthead-font.css'))) {
      try {
        const bSpec = JSON.parse(fs.readFileSync(bundleJsonPath, 'utf8'));
        const faces = Array.isArray(bSpec.faces) ? bSpec.faces : [];
        const cssDisk = fs.readFileSync(path.join(vendorDir, 'masthead-font.css'), 'utf8');
        const oflDisk = fs.existsSync(path.join(vendorDir, 'OFL.txt')) ? fs.readFileSync(path.join(vendorDir, 'OFL.txt'), 'utf8') : '';
        const expectedLines = [
          '/* Central Avenue Sudoku (hsg-sudoku) — Bundled SIL OFL 1.1 Editorial Font Suite',
          ` * Decision: ${bSpec.decision || 'OQ-WF6-R3-02'} | Families: ${[...new Set(faces.map((f) => f.family))].join(', ')}`,
          ' * Built deterministically by tools/build-font.mjs from art-src/fonts/bundle.json (0 external URLs).',
          ' */',
        ];
        if (bSpec.fallback) {
          const fb = bSpec.fallback;
          const localSrc = (fb.local || []).map((n) => `local('${n}')`).join(', ');
          expectedLines.push(
            '@font-face {',
            `  font-family: '${fb.family || 'CentralPressMastheadFallback'}';`,
            `  src: ${localSrc};`,
            `  font-weight: ${fb.weight || 700};`,
            `  font-style: ${fb.style || 'normal'};`,
            `  size-adjust: ${fb.sizeAdjust || '92.2%'};`,
            `  ascent-override: ${fb.ascentOverride || '104.5%'};`,
            `  descent-override: ${fb.descentOverride || '27.8%'};`,
            `  line-gap-override: ${fb.lineGapOverride || '0%'};`,
            '}',
          );
        }
        for (const face of faces) {
          const wp = path.join(artFontsDir, face.file);
          if (!fs.existsSync(wp)) {
            failures.push(`W6-S6-01: art-src/fonts/bundle.json references missing font file ${face.file}`);
            continue;
          }
          const buf = fs.readFileSync(wp);
          if (buf.length < 4 || buf.subarray(0, 4).toString('ascii') !== 'wOF2') {
            failures.push(`W6-S6-01: art-src/fonts/${face.file} is not a valid WOFF2 binary`);
            continue;
          }
          expectedLines.push(
            '@font-face {',
            `  font-family: '${face.family}';`,
            `  font-style: ${face.style || 'normal'};`,
            `  font-weight: ${face.weight || 400};`,
            `  font-display: ${face.display || 'swap'};`,
            `  src: url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2');`,
            '}',
          );
        }
        const expectedCss = `${expectedLines.join('\n')}\n`;
        if (cssDisk.replace(/\r\n?/g, '\n') !== expectedCss) {
          failures.push('W6-S6-01: vendor/masthead-font.css is out of sync with art-src/fonts/bundle.json (run npm run build:fonts)');
        }
        const licChunks = [];
        for (const lic of bSpec.licenses || []) {
          const lp = path.join(artFontsDir, lic.file);
          if (!fs.existsSync(lp)) {
            failures.push(`W6-S6-01: art-src/fonts/bundle.json references missing license file ${lic.file}`);
            continue;
          }
          const body = fs.readFileSync(lp, 'utf8').replace(/\r\n?/g, '\n').trim();
          licChunks.push(`========================================================================\n${lic.family} — SIL Open Font License 1.1\n========================================================================\n\n${body}`);
        }
        if (licChunks.length > 0 && oflDisk.replace(/\r\n?/g, '\n') !== `${licChunks.join('\n\n')}\n`) {
          failures.push('W6-S6-01: vendor/OFL.txt is out of sync with art-src/fonts/bundle.json licenses (run npm run build:fonts)');
        }
      } catch (err) {
        failures.push(`W6-S6-01: art-src/fonts/bundle.json invalid JSON: ${err.message}`);
      }
    }
  }

  telemetry.assets = {
    manifestAssetCount,
    webpTotalBytes,
    woodcutCount,
    woodcutOpaquePaperMax,
    keycapAuditCount,
    keycapWorstP5: keycapAuditCount > 0 && Number.isFinite(keycapWorstP5) ? Number(keycapWorstP5.toFixed(2)) : null,
  };
  telemetry.vendor = { fontBundled, fontCssBytes, mastheadFontStyle: parsedManifest?.mastheadFontStyle || null };

  // --- (4) 544-Pair Linear-RGB Machado 2009 CVD Contrast + HC Hairlines + Night RM Refusal ---
  for (const [keyPath, hex] of collectHexStrings(palettes)) {
    const upper = hex.toUpperCase();
    if (upper === '#000000' || upper === '#FFFFFF') {
      failures.push(`CD-WF2-01 violation: pure ${upper} banned in PALETTES.${keyPath}`);
    }
  }
  if (materialConfig.hintDimGrainAlphaDay !== 0) {
    failures.push(`CD-WF3-03 violation: MATERIAL_CONFIG.hintDimGrainAlphaDay must be 0 (got ${materialConfig.hintDimGrainAlphaDay})`);
  }
  for (const pol of ['daylight', 'night_lamp']) {
    if (lightingPresets[pol].layer2VignetteAlpha !== 0 || lightingPresets[pol].layer2FoldAlpha !== 0) {
      failures.push(`CD-WF3-03 violation: Layer-2 active-grid vignette/fold must be 0.0 in LIGHTING_PRESETS.${pol}`);
    }
  }

  const cvdModes = Object.keys(MACHADO_MATRICES);
  let totalPairs = 0;
  let dayMinClean = Infinity;
  let dayMinGrain = Infinity;
  let nightMinClean = Infinity;
  let nightMinGrain = Infinity;

  for (const polKey of ['daylight', 'night_lamp']) {
    const pal = palettes[polKey];
    const isDay = polKey === 'daylight';
    const worstGrainTarget = isDay ? [0, 0, 0] : [255, 255, 255];

    for (const [fgName, fgHex] of Object.entries(pal.foregrounds)) {
      const fgRgb = hexToRgb(fgHex);
      for (const surfName of pal.distinctSurfaces) {
        const bgHex = pal.surfaces[surfName];
        const bgRgb = hexToRgb(bgHex);
        const grainAlpha = isDay
          ? (surfName === 'cell_hint_dim'
            ? materialConfig.hintDimGrainAlphaDay
            : (surfName === 'sheet_bg' ? materialConfig.marginGrainAlphaDay : materialConfig.boardGrainAlphaDay))
          : (surfName === 'sheet_bg' ? materialConfig.marginGrainAlphaNight : materialConfig.boardGrainAlphaNight);
        const bgPerturbed = grainAlpha > 0 ? blendRgb(bgRgb, worstGrainTarget, grainAlpha) : bgRgb;

        for (const mode of cvdModes) {
          totalPairs++;
          const crClean = contrastRatioRgb(fgRgb, bgRgb, mode);
          const crGrain = contrastRatioRgb(fgRgb, bgPerturbed, mode);
          if (isDay) {
            if (crClean < dayMinClean) dayMinClean = crClean;
            if (crGrain < dayMinGrain) dayMinGrain = crGrain;
          } else {
            if (crClean < nightMinClean) nightMinClean = crClean;
            if (crGrain < nightMinGrain) nightMinGrain = crGrain;
          }
          if (crClean < 4.5) {
            failures.push(`CVD fail (clean): ${polKey}.${fgName}(${fgHex}) on ${surfName}(${bgHex}) [${mode}] = ${crClean.toFixed(3)}:1 < 4.50:1`);
          }
          if (crGrain < 4.5) {
            failures.push(`CVD fail (grain α=${grainAlpha}): ${polKey}.${fgName}(${fgHex}) on ${surfName}(${bgHex}) [${mode}] = ${crGrain.toFixed(3)}:1 < 4.50:1`);
          }
        }
      }
    }
  }

  if (totalPairs !== 544) {
    failures.push(`CVD matrix count mismatch: expected 544 pairs (256 Day + 288 Night), got ${totalPairs}`);
  }

  // Calibrated High-Contrast hairlines (#786F5D Day / #8E8475 Night) & HC digit hierarchy
  const hcDayHair = palettes.daylight.highContrast.grid_hairline;
  const hcNightHair = palettes.night_lamp.highContrast.grid_hairline;
  if (hcDayHair.toUpperCase() !== '#786F5D') {
    failures.push(`CD-WF6-04 violation: Daylight HC hairline must be #786F5D (got ${hcDayHair})`);
  }
  if (hcNightHair.toUpperCase() !== '#8E8475') {
    failures.push(`CD-WF6-04 violation: Night Lamp HC hairline must be #8E8475 (got ${hcNightHair})`);
  }

  let hcDayHairMin = Infinity;
  let hcDayHairMax = 0;
  for (const surfName of palettes.daylight.distinctSurfaces) {
    const bgRgb = hexToRgb(palettes.daylight.surfaces[surfName]);
    for (const mode of cvdModes) {
      const r = contrastRatioRgb(hexToRgb(hcDayHair), bgRgb, mode);
      if (r < hcDayHairMin) hcDayHairMin = r;
      if (r > hcDayHairMax) hcDayHairMax = r;
    }
  }
  if (hcDayHairMin < 3.0 || hcDayHairMax >= 5.10) {
    failures.push(`Daylight HC hairline ${hcDayHair} out of [3.00, 5.10) subordinate band: min=${hcDayHairMin.toFixed(3)} max=${hcDayHairMax.toFixed(3)}`);
  }

  let hcNightHairMin = Infinity;
  let hcNightHairMax = 0;
  for (const surfName of palettes.night_lamp.distinctSurfaces) {
    const bgRgb = hexToRgb(palettes.night_lamp.surfaces[surfName]);
    for (const mode of cvdModes) {
      const r = contrastRatioRgb(hexToRgb(hcNightHair), bgRgb, mode);
      if (r < hcNightHairMin) hcNightHairMin = r;
      if (r > hcNightHairMax) hcNightHairMax = r;
    }
  }
  if (hcNightHairMin < 3.0 || hcNightHairMax >= 5.64) {
    failures.push(`Night HC hairline ${hcNightHair} out of [3.00, 5.64) subordinate band: min=${hcNightHairMin.toFixed(3)} max=${hcNightHairMax.toFixed(3)}`);
  }

  // Verify HC hierarchy: Given > Player > Notes > Hairline on cell_bg + AAA (>=7.0:1) for Player/Notes
  for (const polKey of ['daylight', 'night_lamp']) {
    const pal = palettes[polKey];
    const cellBg = hexToRgb(pal.surfaces.cell_bg);
    const crGiven = contrastRatioRgb(hexToRgb(pal.highContrast.given_digit), cellBg, 'normal');
    const crPlayer = contrastRatioRgb(hexToRgb(pal.highContrast.player_digit), cellBg, 'normal');
    const crNotes = contrastRatioRgb(hexToRgb(pal.highContrast.notes_3x3), cellBg, 'normal');
    const crHair = contrastRatioRgb(hexToRgb(pal.highContrast.grid_hairline), cellBg, 'normal');
    if (!(crGiven > crPlayer && crPlayer > crNotes && crNotes > crHair)) {
      failures.push(`${polKey} HC hierarchy broken (must be Given > Player > Notes > Hairline): ${crGiven.toFixed(2)}, ${crPlayer.toFixed(2)}, ${crNotes.toFixed(2)}, ${crHair.toFixed(2)}`);
    }
    for (const mode of cvdModes) {
      const nCvd = contrastRatioRgb(hexToRgb(pal.highContrast.notes_3x3), cellBg, mode);
      if (nCvd < 7.0) {
        failures.push(`${polKey} HC notes_3x3 [${mode}] = ${nCvd.toFixed(3)}:1 < 7.00:1 AAA`);
      }
    }
  }

  // Night RM refusal (#38312B) & Day RM refusal (#EFE5CF)
  const nightRmFill = palettes.night_lamp.accents.rm_refusal_fill;
  if (nightRmFill.toUpperCase() !== '#38312B') {
    failures.push(`CD-WF6-08 violation: Night RM refusal fill must be #38312B (got ${nightRmFill})`);
  }
  const nightRmDeltaCr = contrastRatioRgb(hexToRgb(nightRmFill), hexToRgb(palettes.night_lamp.surfaces.cell_bg), 'normal');
  if (nightRmDeltaCr < 1.25) {
    failures.push(`Night RM refusal ${nightRmFill} vs cell_bg CR=${nightRmDeltaCr.toFixed(3)} < 1.25`);
  }
  let nightRmTextMin = Infinity;
  for (const k of ['given_digit', 'player_digit', 'notes_3x3']) {
    const fgRgb = hexToRgb(palettes.night_lamp.foregrounds[k]);
    for (const mode of cvdModes) {
      const r = contrastRatioRgb(fgRgb, hexToRgb(nightRmFill), mode);
      if (r < nightRmTextMin) nightRmTextMin = r;
      if (r < 5.60) {
        failures.push(`Night RM refusal ${nightRmFill} contrast fail for ${k} [${mode}] = ${r.toFixed(3)}:1 < 5.60:1`);
      }
    }
  }
  const dayRmFill = palettes.daylight.accents.rm_refusal_fill;
  for (const k of ['given_digit', 'player_digit', 'notes_3x3']) {
    const fgRgb = hexToRgb(palettes.daylight.foregrounds[k]);
    for (const mode of cvdModes) {
      const r = contrastRatioRgb(fgRgb, hexToRgb(dayRmFill), mode);
      if (r < 4.90) {
        failures.push(`Day RM refusal ${dayRmFill} contrast fail for ${k} [${mode}] = ${r.toFixed(3)}:1 < 4.90:1`);
      }
    }
  }

  // Verify WF-5 Chrome semantic slip & keycap contrast under linear-RGB Machado CVD
  for (const polKey of ['daylight', 'night_lamp']) {
    const ch = palettes[polKey].chrome;
    const chromePairs = [
      ['keycap_retired_fg', 'keycap_retired_bg', 4.5],
      ['keycap_disabled_fg', 'keycap_disabled_bg', 4.5],
      ['slip_proofread_fg', 'slip_proofread_bg', 4.5],
      ['slip_hint_fg', 'slip_hint_bg', 4.5],
      ['slip_vein_fg', 'slip_vein_bg', 4.5],
      ['slip_danger_fg', 'slip_danger_bg', 4.5],
      ['keycap_border', 'sheet_bg', 4.5],
      ['disabled_border', 'sheet_bg', 3.0],
    ];
    for (const [fgK, bgK, minCr] of chromePairs) {
      for (const mode of cvdModes) {
        const r = contrastRatioRgb(hexToRgb(ch[fgK]), hexToRgb(ch[bgK]), mode);
        if (r < minCr) {
          failures.push(`Chrome CVD fail: ${polKey}.chrome.${fgK} on ${bgK} [${mode}] = ${r.toFixed(3)}:1 < ${minCr.toFixed(2)}:1`);
        }
      }
    }
  }

  telemetry.cvd = {
    totalPairs,
    dayMinClean: Number(dayMinClean.toFixed(3)),
    dayMinGrain: Number(dayMinGrain.toFixed(3)),
    nightMinClean: Number(nightMinClean.toFixed(3)),
    nightMinGrain: Number(nightMinGrain.toFixed(3)),
    hcDayHairMin: Number(hcDayHairMin.toFixed(3)),
    hcNightHairMin: Number(hcNightHairMin.toFixed(3)),
    nightRmDeltaCr: Number(nightRmDeltaCr.toFixed(3)),
    nightRmTextMin: Number(nightRmTextMin.toFixed(3)),
  };

  // --- (5) Exact 33-62px Radial Clearance Math (wf-6/CONTRACT.md Section 3.1) ---
  const EPS = 1e-9;
  const radialWorst = {
    focusNeighborClear: Infinity,
    hintVeinWallClear: Infinity,
    hintSideNoteClear: Infinity,
    conflictVeinClear: Infinity,
    caretWallClear: Infinity,
    caretChamferClear: Infinity,
    caretNotchClear: Infinity,
  };

  for (let c = 33; c <= 62; c++) {
    const g = radialFn(c);
    const expectCompact = c < 42;
    const expectMOut = expectCompact ? 1.75 : 2.0;
    const expectHalo = expectCompact ? 0.75 : 1.0;

    if (Math.abs(g.mOut - expectMOut) > EPS || Math.abs(g.haloEnd - expectHalo) > EPS) {
      failures.push(`Radial c=${c}: expected mOut=${expectMOut}/halo=${expectHalo}, got ${g.mOut}/${g.haloEnd}`);
    }
    if (g.mOut <= g.haloEnd) {
      failures.push(`Radial c=${c}: M_alpha mOut=${g.mOut} collides with Focus haloEnd=${g.haloEnd}`);
    }
    if (c < 42 && g.hcMAlphaBoost !== 0) {
      failures.push(`CD-WF6-04 violation c=${c}: HC M_alpha boost must be 0 for c < 42 (got ${g.hcMAlphaBoost})`);
    }
    if (c < 38 && g.hcNoteBoost !== 0) {
      failures.push(`CD-WF6-04 violation c=${c}: HC 3x3 note boost must be 0 for c < 38 (got ${g.hcNoteBoost})`);
    }

    // 1. Edge-matched Focus Ring (0.0px board overhang, >= +0.25px clear of neighbor M_alpha)
    const maxBoxOut = expectCompact ? 2.0 : 2.5;
    if (g.focusBoxOut > maxBoxOut + EPS) {
      failures.push(`Radial c=${c}: focusBoxOut=${g.focusBoxOut} exceeds ${maxBoxOut}px box-rule limit`);
    }
    const focusNeighborClear = g.haloEnd - (g.focusHairOut - 1.0);
    radialWorst.focusNeighborClear = Math.min(radialWorst.focusNeighborClear, focusNeighborClear);
    if (focusNeighborClear < 0.25 - EPS) {
      failures.push(`Radial c=${c}: Focus hairline intrudes into neighbor M_alpha (clear=${focusNeighborClear.toFixed(3)}px < 0.25px)`);
    }

    // 2. Vein-aware Smart Hint [ ] brackets inside intact M_alpha walls
    const hintVeinWallClear = g.hintVeinOuter - g.mOut;
    radialWorst.hintVeinWallClear = Math.min(radialWorst.hintVeinWallClear, hintVeinWallClear);
    if (hintVeinWallClear < 0.35 - EPS) {
      failures.push(`Radial c=${c}: Vein Hint [ ] overlaps M_alpha wall (clear=${hintVeinWallClear.toFixed(3)}px < 0.35px)`);
    }
    const maxHintInner = g.mOut + (expectCompact ? 1.25 : 1.35);
    if (g.hintVeinInner > maxHintInner + EPS) {
      failures.push(`Radial c=${c}: Vein Hint inner=${g.hintVeinInner} exceeds ${maxHintInner}px`);
    }
    const noteGlyphHalfPad = (g.slotWidth - 0.59 * g.noteMaxHeight) * 0.5;
    const noteOuterEdge = g.zoneCInset + noteGlyphHalfPad;
    const hintSideNoteClear = noteOuterEdge - g.hintVeinInner;
    radialWorst.hintSideNoteClear = Math.min(radialWorst.hintSideNoteClear, hintSideNoteClear);
    if (hintSideNoteClear < 1.20) {
      failures.push(`Radial c=${c}: Vein Hint [ ] too close to 3x3 side notes (clear=${hintSideNoteClear.toFixed(3)}px < 1.20px)`);
    }

    // 3. Conflict grease-pencil oval (0.39*c, stroke 1.6px)
    if (Math.abs(g.conflictRadius - 0.39 * c) > EPS || Math.abs(g.conflictStrokeW - 1.6) > EPS) {
      failures.push(`Radial c=${c}: Conflict oval must use r=0.39*c & strokeW=1.6`);
    }
    const conflictVeinClear = (c * 0.5 - g.mOut) - (g.conflictRadius + g.conflictStrokeW * 0.5);
    radialWorst.conflictVeinClear = Math.min(radialWorst.conflictVeinClear, conflictVeinClear);
    if (conflictVeinClear < 0.80) {
      failures.push(`Radial c=${c}: Conflict oval overlaps M_alpha (clear=${conflictVeinClear.toFixed(3)}px < 0.80px)`);
    }

    // 4. Outer-right-edge P-F01 Proofread '^' caret anchor
    const caretWallClear = (c - g.mOut) - g.proofreadRightEdge;
    radialWorst.caretWallClear = Math.min(radialWorst.caretWallClear, caretWallClear);
    if (caretWallClear < 0.75 - EPS) {
      failures.push(`Radial c=${c}: Proofread '^' caret right edge breaches +0.75px M_alpha right-wall clearance (clear=${caretWallClear.toFixed(3)}px)`);
    }
    const halfStroke = g.proofreadStrokeW * 0.5;
    const chamferConst = c - 2 * g.mOut - g.bevel;
    const peakChamferClear = (chamferConst - (g.proofreadPeakX - g.proofreadPeakY)) / Math.SQRT2 - halfStroke;
    const legChamferClear = (chamferConst - ((g.proofreadPeakX + g.proofreadHalfW) - (g.proofreadPeakY + g.proofreadLegH))) / Math.SQRT2 - halfStroke;
    const caretChamferClear = Math.min(peakChamferClear, legChamferClear);
    radialWorst.caretChamferClear = Math.min(radialWorst.caretChamferClear, caretChamferClear);
    if (caretChamferClear < 0.90) {
      failures.push(`Radial c=${c}: Proofread '^' caret collides with M_alpha 45-deg chamfer (clear=${caretChamferClear.toFixed(3)}px < 0.90px)`);
    }
    const caretNotchClear = g.proofreadLeftEdge - (c * 0.5 + 2.0);
    radialWorst.caretNotchClear = Math.min(radialWorst.caretNotchClear, caretNotchClear);
    if (caretNotchClear < 1.50) {
      failures.push(`Radial c=${c}: Proofread '^' caret collides with top-center Conflict '//' notch (clear=${caretNotchClear.toFixed(3)}px < 1.50px)`);
    }
  }

  telemetry.radialWorst = Object.fromEntries(
    Object.entries(radialWorst).map(([k, v]) => [k, Number(v.toFixed(3))]),
  );

  // --- (6a) Wave-6/7/8 CSS, Canvas & Active-Desk Chrome Invariants (CD-WF6-22..35) ---
  function extractBalancedBlocks(src, headerRe) {
    const blocks = [];
    const re = new RegExp(headerRe.source, headerRe.flags.includes('g') ? headerRe.flags : `${headerRe.flags}g`);
    let m;
    while ((m = re.exec(src)) !== null) {
      const openIdx = src.indexOf('{', m.index);
      if (openIdx < 0) continue;
      let depth = 0;
      let endIdx = -1;
      for (let i = openIdx; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
          depth--;
          if (depth === 0) { endIdx = i; break; }
        }
      }
      if (endIdx > openIdx) {
        blocks.push({ header: src.slice(m.index, openIdx).trim(), body: src.slice(openIdx + 1, endIdx) });
      }
    }
    return blocks;
  }

  const broadsheetCssPath = path.join(srcDir, 'styles', 'broadsheet.css');
  if (fs.existsSync(broadsheetCssPath)) {
    const cssSrc = fs.readFileSync(broadsheetCssPath, 'utf8');
    const cssNoComments = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');

    // 0. W6-S6-02 / W6-P-N03 (CD-WF6-44): Zero raw CSS Nesting ('&' or nested style blocks) & paired -webkit-mask-image
    {
      let nestingErrors = 0;
      let ampErrors = 0;
      const stack = [];
      let segStart = 0;
      let inStr = null;
      for (let i = 0; i < cssNoComments.length; i++) {
        const ch = cssNoComments[i];
        if (inStr) {
          if (ch === '\\') { i++; continue; }
          if (ch === inStr) inStr = null;
          continue;
        }
        if (ch === '"' || ch === "'") { inStr = ch; continue; }
        if (ch === '{') {
          const prelude = cssNoComments.slice(segStart, i).trim();
          const isAtRule = /^@(?:media|supports|container|layer|keyframes|-webkit-keyframes|document|starting-style|scope)\b/i.test(prelude);
          const parent = stack.length > 0 ? stack[stack.length - 1] : null;
          if (parent && !parent.isAtRule) {
            nestingErrors++;
          }
          if (!isAtRule && /(?:^|[\s,+>~(])&/.test(prelude)) {
            ampErrors++;
          }
          stack.push({ isAtRule, openIdx: i });
          segStart = i + 1;
        } else if (ch === '}') {
          const top = stack.pop();
          if (top && !top.isAtRule) {
            const declBody = cssNoComments.slice(top.openIdx + 1, i);
            if (/(?:^|[;\s])mask-image\s*:/i.test(declBody) && !/-webkit-mask-image\s*:/i.test(declBody)) {
              failures.push('W6-S6-02 / W6-P-N03 violation: unprefixed mask-image declaration in src/styles/broadsheet.css must be paired with -webkit-mask-image');
            }
          }
          segStart = i + 1;
        } else if (ch === ';') {
          if (stack.length === 0 || stack[stack.length - 1].isAtRule) segStart = i + 1;
        }
      }
      if (nestingErrors > 0 || ampErrors > 0) {
        failures.push(`W6-S6-02 / W6-P-N03 violation: raw CSS Nesting banned in src/styles/broadsheet.css (nestedBlocks=${nestingErrors}, ampersandSelectors=${ampErrors})`);
      }
    }

    // 1. No < 24px Grenze Gotisch (--font-masthead) declarations
    const mastheadBlocks = [...cssSrc.matchAll(/\{[^{}]*font-family\s*:\s*var\(--font-masthead\)[^{}]*\}/g)];
    for (const mb of mastheadBlocks) {
      const blk = mb[0];
      const pxMatch = blk.match(/font-size\s*:\s*(?:clamp\(\s*)?(\d+(?:\.\d+)?)px/i);
      if (pxMatch && Number(pxMatch[1]) < 24) {
        failures.push(`W6-S1-07 / OD-W5-01:172 violation: --font-masthead (Grenze Gotisch) declared below 24px (${pxMatch[0]})`);
      }
    }
    // 2. No 4-sided raised brass bezel on .inert-ledger (--br or --brass-rim)
    for (const im of extractBalancedBlocks(cssSrc, /\.inert-ledger\s*\{/g)) {
      if (/border\s*:\s*[1-9][^;]*var\(--(?:br|brass-rim)\)/i.test(im.body)) {
        failures.push('W6-S4-03 / CD-WF2-10 violation: .inert-ledger must not wear a 4-sided raised brass border');
      }
    }
    // 3. No whole-element opacity+brightness dimming on retired Cycles digit keycaps
    for (const ret of extractBalancedBlocks(cssSrc, /\[data-art="1"\][^{]*\.keycap-digit\.keycap--retired[^{]*\{/g)) {
      if (/opacity\s*:\s*0?\.[0-8]/i.test(ret.body) && /brightness\(/i.test(ret.body)) {
        failures.push('W6-S4-01 / CD-WF6-22 violation: retired art-mode digit keycaps must not stack whole-element opacity + brightness() dimming');
      }
    }
    // 4. CD-WF6-25 / W6-S4-02: Muted slider balanced-brace check (zero container/child opacity < 0.9) + [aria-checked="true"] parity
    for (const ms of extractBalancedBlocks(cssSrc, /\.pica-slider-wrap\[data-muted="true"\][^{]*\{/g)) {
      const opMatch = ms.body.match(/opacity\s*:\s*(0?\.\d+)/i);
      if (opMatch && Number(opMatch[1]) < 0.9) {
        failures.push(`CD-WF6-25 / W6-S4-02 violation: .pica-slider-wrap[data-muted="true"] applies opacity:${opMatch[1]} < 0.9`);
      }
    }
    if (!/\.keycap\[aria-checked="true"\]/.test(cssSrc)) {
      failures.push('CD-WF6-25 / W6-S4-02 violation: missing .keycap[aria-checked="true"] styling in broadsheet.css');
    }
    const forcedBlocks = extractBalancedBlocks(cssSrc, /@media\s*\(\s*forced-colors\s*:\s*active\s*\)\s*\{/gi);
    if (forcedBlocks.length > 0 && !forcedBlocks.some((b) => /aria-checked="true"/.test(b.body))) {
      failures.push('CD-WF6-25 / W6-S4-02 violation: @media (forced-colors: active) missing [aria-checked="true"] parity');
    }
    // 5. CD-WF6-30 / CD-WF6-33: No CSS tabletop WebP url() or hardcoded #261810 Daylight surround on mobile_landscape
    const mobileLandBlocks = [
      ...extractBalancedBlocks(cssSrc, /\[data-bp="mobile_landscape"\][^{]*\{/g),
      ...extractBalancedBlocks(cssSrc, /@media[^{]*max-height\s*:\s*5[24]0px[^{]*\{/gi),
    ];
    for (const ml of mobileLandBlocks) {
      if (/url\([^)]*(?:veranda-table|table-walnut-night)\.webp/i.test(ml.body)) {
        failures.push('CD-WF6-30 / W6-S6-01 violation: mobile_landscape CSS must not bind desktop tabletop WebP url() backgrounds');
      }
      if (/#261810\b/i.test(ml.body)) {
        failures.push('CD-WF6-33 / W6-S4-02 violation: mobile_landscape CSS must not hardcode dark walnut #261810 surround (use var(--tbl))');
      }
    }
    // 6. CD-WF6-31 / CD-WF5-04 / W6-S6-06: Match BOTH flat & nested [data-bp="mobile_portrait"] rules
    for (const mp of extractBalancedBlocks(cssSrc, /\[data-bp="mobile_portrait"\][^{]*\{/g)) {
      if (/\.desktop-masthead-band\b/.test(mp.header) && /display\s*:\s*(?:flex|block|grid)/i.test(mp.body)) {
        failures.push('CD-WF6-31 / CD-WF5-04 violation: .desktop-masthead-band must not be displayed on mobile_portrait');
      }
      for (const band of extractBalancedBlocks(mp.body, /\.desktop-masthead-band[^{]*\{/g)) {
        if (/display\s*:\s*(?:flex|block|grid)/i.test(band.body)) {
          failures.push('CD-WF6-31 / CD-WF5-04 violation: .desktop-masthead-band must not be displayed on mobile_portrait');
        }
      }
      if (/#consult-dock\b/.test(mp.header)) {
        const bareFont = mp.body.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px(?![^;]*var\(--fs\))/i);
        if (bareFont) {
          failures.push(`CD-WF6-31 / W6-P-N04 violation: mobile_portrait #consult-dock hardcodes bare font-size:${bareFont[1]}px without var(--fs)`);
        }
      }
      for (const cd of extractBalancedBlocks(mp.body, /#consult-dock[^{]*\{/g)) {
        const bareFont = cd.body.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px(?![^;]*var\(--fs\))/i);
        if (bareFont) {
          failures.push(`CD-WF6-31 / W6-P-N04 violation: mobile_portrait #consult-dock hardcodes bare font-size:${bareFont[1]}px without var(--fs)`);
        }
      }
    }
  }
  // 7. CD-WF6-33 / W6-S4-04: Zero raw hex color literals inside drawMAlphaRimOnCtx() in broadsheet-canvas.js
  const canvasJsPath = path.join(srcDir, 'render', 'broadsheet-canvas.js');
  if (fs.existsSync(canvasJsPath)) {
    const cvSrc = fs.readFileSync(canvasJsPath, 'utf8');
    for (const fn of extractBalancedBlocks(cvSrc, /function\s+drawMAlphaRimOnCtx\s*\([^)]*\)\s*\{/g)) {
      const hexHit = fn.body.match(/#[0-9a-fA-F]{3,8}\b/);
      if (hexHit) {
        failures.push(`CD-WF6-33 / W6-S4-04 violation: drawMAlphaRimOnCtx() contains hardcoded hex ${hexHit[0]} (use pure palette strokeColor)`);
      }
    }
  }
  // 8. W6-S1-01 / W6-P-N03: Ban un-glossed "Press Morgue" across src/ui/**/*.js and src/index.html
  const morgueScanFiles = [
    ...walkFiles(path.join(srcDir, 'ui'), (f) => /\.(js|mjs)$/i.test(f)),
    ...(fs.existsSync(srcHtmlPath) ? [srcHtmlPath] : []),
  ];
  for (const mf of morgueScanFiles) {
    const rawM = fs.readFileSync(mf, 'utf8');
    const cleanM = mf.endsWith('.html') ? rawM.replace(/<!--[\s\S]*?-->/g, '') : blankCommentsAndStrings(rawM, true);
    if (/press\s+morgue(?!\s*\(archive\))/i.test(cleanM)) {
      failures.push(`W6-S1-01 / W6-P-N03 violation: un-glossed "Press Morgue" detected in ${toPosix(path.relative(rootDir, mf))} (must include "(Archive)" gloss or use "Press Archive")`);
    }
  }

  // --- (6b) Strict LF Line Endings Across Repo Source/Tool/Test/Workflow/Doc/Built Text Files ---
  const rootMdFiles = fs.existsSync(rootDir)
    ? fs.readdirSync(rootDir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.md$/i.test(e.name))
      .map((e) => path.join(rootDir, e.name))
    : [];
  const lfCandidates = [
    path.join(rootDir, 'package.json'),
    path.join(rootDir, 'assets', 'manifest.json'),
    path.join(rootDir, 'index.html'),
    ...rootMdFiles,
    ...walkFiles(srcDir, (f) => /\.(js|mjs|css|html|json)$/i.test(f)),
    ...walkFiles(path.join(rootDir, 'tools'), (f) => /\.(js|mjs|json)$/i.test(f)),
    ...walkFiles(path.join(rootDir, 'tests'), (f) => /\.(js|mjs|json)$/i.test(f)),
    ...walkFiles(path.join(rootDir, 'tests-node'), (f) => /\.(js|mjs|json)$/i.test(f)),
    ...walkFiles(vendorDir, (f) => /\.(css|txt|json)$/i.test(f)),
    ...walkFiles(path.join(rootDir, 'art-src'), (f) => /\.(json|md)$/i.test(f)),
    ...walkFiles(path.join(rootDir, '.github', 'workflows'), (f) => /\.ya?ml$/i.test(f)),
  ];
  const crlfFiles = [];
  for (const f of lfCandidates) {
    if (!fs.existsSync(f)) continue;
    const buf = fs.readFileSync(f);
    if (buf.includes(0x0d)) crlfFiles.push(toPosix(path.relative(rootDir, f)));
  }
  if (crlfFiles.length > 0) {
    failures.push(`CRLF line endings detected (LF required by .gitattributes): ${crlfFiles.join(', ')}`);
  }

  const elapsedMs = performance.now() - t0;
  telemetry.elapsedMs = Number(elapsedMs.toFixed(1));
  telemetry.moduleCount = jsFiles.length;

  return {
    ok: failures.length === 0,
    failures,
    warnings,
    telemetry,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) printChecks(runPipelineChecks(ROOT));
export function printChecks(res) {
  const { indexHtml, projectedBundle, assets, cvd, radialWorst, elapsedMs, moduleCount } = res.telemetry;
  for (const w of res.warnings) console.warn(`WARN: ${w}`);
  if (!res.ok) {
    for (const f of res.failures) console.error(`FAIL: ${f}`);
    console.error(`FAIL check-pipeline (${res.failures.length} failure(s), ${elapsedMs} ms)`);
    process.exitCode = 1;
    return;
  }
  const rawKb = indexHtml ? (indexHtml.rawBytes / 1024).toFixed(2) : '0.00';
  const gzKb = indexHtml ? (indexHtml.gzipBytes / 1024).toFixed(2) : '0.00';
  const projRawKb = projectedBundle ? (projectedBundle.rawBytes / 1024).toFixed(2) : '0.00';
  const projGzKb = projectedBundle ? (projectedBundle.gzipBytes / 1024).toFixed(2) : '0.00';
  const softLim = (BUDGETS.indexHtmlSoftBytes / 1024).toFixed(0);
  const hardLim = (BUDGETS.indexHtmlHardBytes / 1024).toFixed(0);
  const gzLim = (BUDGETS.indexHtmlGzipHardBytes / 1024).toFixed(0);
  const subParts = indexHtml
    ? Object.entries(indexHtml.srcBytesBySubsystem)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${(v / 1024).toFixed(1)}KB`)
      .join(' ')
    : '';
  console.log(
    `OK check-pipeline (${elapsedMs} ms): ` +
    `dag=${moduleCount} mods (acyclic L0..L7) | ` +
    `index.html=${rawKb} KB raw / ${gzKb} KB gz | proj=${projRawKb} KB raw / ${projGzKb} KB gz (<=${softLim}/${hardLim} KB, <=${gzLim} KB gz) [${subParts}] | ` +
    `assets=${assets.manifestAssetCount} (${(assets.webpTotalBytes / 1024).toFixed(1)} KB <=${(BUDGETS.webpTotalHardBytes / 1024).toFixed(0)} KB, woodcuts=${assets.woodcutCount} opaquePaper=${assets.woodcutOpaquePaperMax}${assets.keycapAuditCount ? ` keycaps=${assets.keycapAuditCount} p5>=${assets.keycapWorstP5}:1` : ''}) | ` +
    `cvd=${cvd.totalPairs}/544 (Day>=${cvd.dayMinGrain}:1 Night>=${cvd.nightMinGrain}:1 HC-hair=${cvd.hcDayHairMin}/${cvd.hcNightHairMin}:1 RM-Night=${cvd.nightRmDeltaCr}x/${cvd.nightRmTextMin}:1) | ` +
    `radial[33..62]=0px-overlap (wall>=+${radialWorst.caretWallClear}px chamf>=+${radialWorst.caretChamferClear}px oval>=+${radialWorst.conflictVeinClear}px hint>=+${radialWorst.hintSideNoteClear}px)`,
  );
}
