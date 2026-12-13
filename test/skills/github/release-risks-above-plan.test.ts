import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const root = path.resolve(__dirname, '../../..');
const skillDir = path.join(root, 'skills/github/github-release');
const script = path.join(skillDir, 'scripts/Get-RaisedRisks.ps1');

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const section = (prs: unknown[]) => {
  const f = path.join(dir, `prs-${Math.random()}.json`);
  fs.writeFileSync(f, JSON.stringify(prs));
  const r = spawnSync('pwsh', ['-NoProfile', '-File', script, '-PrsFile', f], { encoding: 'utf8' });
  expect(r.status).toBe(0);
  return r.stdout.trim();
};

describe('github-release: Risks above plan (#1428)', () => {
  it('lists a risk-raised pull request with both levels and the first sentence', () => {
    const out = section([
      {
        number: 7,
        title: 'feat: x (#3)',
        body: '## Summary\n\nx\n\n## Risk\n\nLevel: high. Changes the merge gate. Backout: revert.\n\n## Visual proof\n\nN/A',
        issueBody: '## Risk\n\nLevel: low. Small.\n',
      },
    ]);
    expect(out).toBe(
      '## Risks above plan\n\n- #7 feat: x (#3): issue low, pull request high. Changes the merge gate.',
    );
  });

  it('shows None. without such pull requests', () => {
    expect(section([])).toBe('## Risks above plan\n\nNone.');
  });

  it('is wired into the skill, the release body and the help', () => {
    const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
    expect(read('skills/github/github-release/references/finish.md')).toContain(
      'Get-RaisedRisks.ps1',
    );
    expect(read('skills/github/github-pull-request/references/release-mode.md')).toContain(
      '## Risks above plan',
    );
    expect(read('skills/github/github-release/references/help.md')).toContain(
      '## Risks above plan',
    );
  });
});
