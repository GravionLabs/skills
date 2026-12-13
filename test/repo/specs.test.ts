import { spawnSync } from 'node:child_process';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;

describe.skipIf(!hasPwsh)('docs/specs', () => {
  it('holds three well-formed capability specs with at least six scenarios each', () => {
    const r = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-File',
        'skills/shared/implementation/scripts/Get-SpecScenarios.ps1',
        '-Path',
        'docs/specs',
      ],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const { specs } = JSON.parse(r.stdout) as {
      specs: { file: string; scenarios: unknown[] }[];
    };
    expect(specs.map((s) => s.file)).toEqual([
      'docs/specs/code-review.md',
      'docs/specs/deliver.md',
      'docs/specs/planner.md',
    ]);
    for (const s of specs) expect(s.scenarios.length, s.file).toBeGreaterThanOrEqual(6);
  });
});
