import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const suites = ['nav','subjective','exam','retry','bank_check','local_parse','multi',
  'import','feature','injection','sync','sync_e2e','progress'];
let failed = 0;
for (const suite of suites) {
  const file = suite === 'bank_check' ? '_bank_check.mjs' : '_' + suite + '_test.mjs';
  const result = spawnSync(process.execPath, [file], { cwd:root, encoding:'utf8' });
  if (result.status !== 0) {
    failed++;
    console.error(file, result.error || result.stderr, result.stdout);
  } else console.log(file, result.stdout.trim().split('\n').at(-1));
}
process.exitCode = failed ? 1 : 0;
