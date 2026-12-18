import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { projectedInput, projections } from './offline-inputs.mjs';
import { printChecks, runPipelineChecks } from './check-pipeline.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const stage = fs.mkdtempSync(path.join(root, '.offline-'));
try {
  fs.cpSync(path.join(root, 'src'), path.join(stage, 'src'), {recursive:true});
  fs.mkdirSync(path.join(stage, 'assets'));
  for (const name of projections) {
    fs.writeFileSync(path.join(stage, name), projectedInput(root, path.join(root, name)));
  }
  execFileSync(process.execPath, ['shared/tools/inline.mjs', stage], {cwd:root,stdio:'inherit'});
  const candidate = path.join(stage,'index.html');
  const report = runPipelineChecks(root, {candidate});
  printChecks(report);
  if (!report.telemetry.projectedBundle?.allSrcWired) throw Error('Incomplete runtime module graph');
  if (report.ok) fs.renameSync(candidate, path.join(root,'index.html'));
} finally {
  if (path.dirname(stage) !== path.resolve(root)) throw Error('Unexpected build path');
  fs.rmSync(stage,{recursive:true,force:true});
}
