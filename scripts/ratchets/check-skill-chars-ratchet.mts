// Ratchet: characters of every SKILL.md over the budget of Get-SkillReport.ps1. Prints
// `path<TAB>characters` per such file to the baseline helper of the ratchet skill: a file that grows or
// a new one fails, a file that shrank is stale until `--prune`.
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';

// The tools are those next to this script; the skills and the baseline are those of the working directory.
const SHARED = path.resolve(import.meta.dirname, '../../skills');
const REPORT = path.join(SHARED, 'skill-tooling/skill-slim/scripts/Get-SkillReport.ps1');
const HELPER = path.join(SHARED, 'shared/ratchet/scripts/baseline.mts');
const BASELINE = path.resolve('scripts/ratchets/skill-chars.baseline.json');

function main(): number {
  const report = spawnSync('pwsh', ['-NoProfile', '-File', REPORT, '-Root', '.'], {
    encoding: 'utf8',
  });
  if (report.status !== 0) {
    process.stderr.write(report.error?.message ?? report.stderr);
    return 2;
  }
  const { overBudget } = JSON.parse(report.stdout) as {
    overBudget: { path: string; chars: number }[];
  };
  const lines = overBudget.map((s) => `${s.path.replaceAll('\\', '/')}\t${s.chars}`);
  const r = spawnSync(
    process.execPath,
    [HELPER, '--baseline', BASELINE, '--kind', 'count', ...process.argv.slice(2)],
    { input: lines.sort().join('\n'), encoding: 'utf8' },
  );
  process.stdout.write(r.stdout ?? '');
  process.stderr.write(r.stderr ?? '');
  return r.status ?? 2;
}

process.exitCode = main();
