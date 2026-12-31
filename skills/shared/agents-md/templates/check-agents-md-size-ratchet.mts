// AGENTS.md size ratchet: copy to `scripts/ratchets/check-agents-md-size-ratchet.mts`. Counts the characters of the
// AGENTS.md at the root above BUDGET and of every AGENTS.md in a folder above NESTED_BUDGET, and freezes the existing
// ones in a count baseline (`path` → characters). A file within its budget needs no entry. A higher count fails; a
// lower count fails as stale until `--prune`. A new file over the budget fails, and so does a `docs/agents-md-refs/`.
// `run-ratchets.mts` (skill `ratchet`) runs it and passes `--init` / `--prune`.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

const BUDGET = 8000;
const NESTED_BUDGET = 2000;
const REFS_DIR = 'docs/agents-md-refs';
const BASELINE = path.resolve('scripts/ratchets/baselines/agents-md-size.json');
// The copy of the ratchet skill's baseline.mts beside this script.
const HELPER = process.env.RATCHET_BASELINE_HELPER ?? path.join(import.meta.dirname, 'baseline.mts');
// Not counted: dependencies, build output, fixtures, templates, and a skill (a folder with a SKILL.md).
const EXCLUDE =
  /^(?:node_modules|\..*|dist|build|out|coverage|bin|obj|target|vendor|fixtures|testdata|templates)$/;

function violations(root = '.'): string[] {
  const lines: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDE.test(entry.name) && !existsSync(path.join(full, 'SKILL.md'))) walk(full);
      } else if (entry.name === 'AGENTS.md') {
        const rel = path.posix.join(...path.relative(root, full).split(path.sep));
        const characters = readFileSync(full, 'utf8').length;
        if (characters > (rel === 'AGENTS.md' ? BUDGET : NESTED_BUDGET))
          lines.push(`${rel}\t${characters}`);
      }
    }
  };
  walk(root);
  return lines;
}

if (existsSync(REFS_DIR)) {
  console.error(
    `${REFS_DIR}: reference files are no longer used; put what the skill agents-md admits into the AGENTS.md of the folder it holds for, then delete ${REFS_DIR}`,
  );
  process.exit(1);
}
const flags = process.argv.slice(2); // --init or --prune from the runner
mkdirSync(path.dirname(BASELINE), { recursive: true });
const r = spawnSync(process.execPath, [HELPER, '--baseline', BASELINE, '--kind', 'count', ...flags], {
  input: violations().join('\n'),
  encoding: 'utf8',
});
process.stdout.write(r.stdout ?? '');
process.stderr.write(r.stderr ?? '');
process.exit(r.status ?? 2);
