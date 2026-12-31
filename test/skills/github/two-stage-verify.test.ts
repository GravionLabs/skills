import * as fs from 'fs';
import * as path from 'path';

const pk = path.resolve(__dirname, '../../../skills');
const read = (p: string) => fs.readFileSync(path.join(pk, p), 'utf-8');

const skill = read('github/github-issue/SKILL.md');

const implementation = read('shared/implementation/SKILL.md');

describe('two-stage verify rule (#447, #771)', () => {
  it('implementation owns the rule: targeted tests per commit, the full run is CI, never red', () => {
    expect(implementation).not.toContain('build + full test suite');
    expect(implementation).toMatch(
      /Build passes when the stack compiles and compiled sources changed/,
    );
    expect(implementation).toMatch(/targeted tests pass/);
    expect(implementation).toMatch(/never the full suite/);
    expect(implementation).toMatch(/not run in a session/);
    expect(implementation).toMatch(/deliver\.localFullSuite/);
    expect(implementation).toMatch(/Never commit red/);
    expect(implementation).not.toMatch(/Final-Verify/);
  });

  it('SKILL.md delegates to implementation in one line', () => {
    const line = skill.split('\n').find((l) => l.startsWith('- Verify per `implementation`'))!;
    expect(line).toBeDefined();
    expect(line).toMatch(/never commit or move on with a red run/i);
    expect(skill).not.toMatch(/never the full suite|Two-stage verify/);
  });
});
