// One-off: moves the run folders of `<git-common-dir>/deliver/` of this repository into the state directory
// (`state-dir.mts`) and adds a line per run to `runs.jsonl`. A run that is already there stays where it is.
//   node migrate-run-data.mts [--dry-run]     run it inside the repository
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import {
  appendRunIndex,
  legacyRuns,
  repositoryRuns,
  repositorySlug,
  stateRoot,
} from './state-dir.mts';

const dry = process.argv.includes('--dry-run');
const legacy = legacyRuns(process.cwd());
if (!legacy) {
  console.error('migrate-run-data: not in a git repository');
  process.exit(1);
}
const target = repositoryRuns(process.cwd());
const repository = repositorySlug(process.cwd());
const RUN = /^(\d{8})T(\d{6})-\d+$/;
const rows = (file: string): Record<string, unknown>[] => {
  try {
    return readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line) => {
        try {
          return line ? [JSON.parse(line) as Record<string, unknown>] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
};

let moved = 0;
for (const name of existsSync(legacy) ? readdirSync(legacy).sort() : []) {
  const from = path.join(legacy, name);
  const match = RUN.exec(name);
  if (!match || !statSync(from).isDirectory()) continue;
  const to = path.join(target, name);
  if (existsSync(to)) {
    console.log(`skip ${name}: already in ${to}`);
    continue;
  }
  console.log(`${dry ? 'would move' : 'move'} ${from} -> ${to}`);
  moved++;
  if (dry) continue;
  mkdirSync(target, { recursive: true });
  try {
    renameSync(from, to);
  } catch {
    // another file system
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
  const results = rows(path.join(to, 'results.jsonl'));
  const [, day, time] = match as unknown as [string, string, string];
  const count = (outcome: string) => results.filter((row) => row.outcome === outcome).length;
  appendRunIndex({
    repository,
    run: name,
    start: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}Z`,
    end: new Date(
      statSync(path.join(to, existsSync(path.join(to, 'results.jsonl')) ? 'results.jsonl' : '.'))
        .mtimeMs,
    ).toISOString(),
    counts: {
      merged: count('merged'),
      aside: count('aside'),
      waiting: count('waiting'),
      handedOver: count('handover'),
    },
  });
}
const log = path.join(legacy, 'loop.log');
if (!dry && existsSync(log) && !existsSync(path.join(target, 'loop.log'))) {
  mkdirSync(target, { recursive: true });
  appendFileSync(path.join(target, 'loop.log'), readFileSync(log));
}
console.log(
  `${moved} run(s) ${dry ? 'to move' : 'moved'} into ${target}; index: ${path.join(stateRoot(), 'runs.jsonl')}`,
);
