#!/usr/bin/env node
// Scaffold pipeline check stub — expanded across WF-7 Waves 1-3.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(root, 'index.html');
if (!fs.existsSync(htmlPath)) {
  console.error('FAIL: index.html missing (run npm run build)');
  process.exit(1);
}
const bytes = fs.statSync(htmlPath).size;
if (bytes > 220 * 1024) {
  console.error(`FAIL: index.html ${bytes} B exceeds 220 KB hard budget`);
  process.exit(1);
}
console.log(`OK check-pipeline (scaffold): index.html=${(bytes / 1024).toFixed(2)} KB <= 220 KB`);
