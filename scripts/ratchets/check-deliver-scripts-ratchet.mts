// Ratchet: the lines of skills/delivery/deliver/scripts/, all files together (#1774). The loop was deleted once
// because it had grown to 19,600 lines: a new rule pays with lines. Prints `<directory><TAB>lines` to the baseline
// helper of the ratchet skill: more lines fail, fewer are stale until `--prune`.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

// The helper is the one next to this script; the counted directory and the baseline are those of the working directory.
const HELPER = path.resolve(
  import.meta.dirname,
  '../../skills/shared/ratchet/scripts/baseline.mts',
);
const DIR = 'skills/delivery/deliver/scripts';
const BASELINE = path.resolve('scripts/ratchets/deliver-scripts.baseline.json');

function lines(dir: string): number {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((sum, entry) => {
      const text = readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
      return sum + (text.match(/\n/g)?.length ?? 0) + (text && !text.endsWith('\n') ? 1 : 0);
    }, 0);
}

function main(): number {
  if (!existsSync(DIR)) {
    console.error(`${DIR} does not exist`);
    return 2;
  }
  const r = spawnSync(
    process.execPath,
    [HELPER, '--baseline', BASELINE, '--kind', 'count', ...process.argv.slice(2)],
    { input: `${DIR}\t${lines(DIR)}`, encoding: 'utf8' },
  );
  process.stdout.write(r.stdout ?? '');
  process.stderr.write(r.stderr ?? '');
  return r.status ?? 2;
}

process.exitCode = main();
