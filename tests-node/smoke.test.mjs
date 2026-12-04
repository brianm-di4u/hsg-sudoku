import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('scaffold manifest and built index.html exist', () => {
  assert.equal(fs.existsSync(path.join(root, 'assets/manifest.json')), true);
  assert.equal(fs.existsSync(path.join(root, 'index.html')), true);
});
