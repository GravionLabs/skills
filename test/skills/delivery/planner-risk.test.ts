// The expected risk of a PBI (#1366, ADR 0020): planner writes it, refine checks it, the pull request states at least it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('the expected risk of a PBI', () => {
  it('has an ADR that amends ADR 0018 and is superseded by ADR 0029', () => {
    const adr = read(
      'docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md',
    );
    expect(adr).toContain('- Status: Superseded by [ADR 0029]');
    expect(adr).toContain('- Amends: [ADR 0018]');
    for (const term of ['floor', 'Lowered:', 'Merge: lead', 'review tier']) {
      expect(adr).toContain(term);
    }
  });

  it('has the planner assess the risk of every PBI it creates', () => {
    expect(read('skills/delivery/planner/SKILL.md')).toContain('`## Risk` section');
    const risk = read('skills/github/github-pull-request/references/risk.md');
    for (const term of ['persisted format', 'migration', 'authentication']) {
      expect(risk).toContain(term);
    }
  });

  it('has refine flag a PBI without ## Risk as not ready', () => {
    const ready = read('skills/delivery/planner/references/ready.md');
    const pbi = ready.slice(ready.indexOf('## PBI'), ready.indexOf('## Bug'));
    expect(pbi).toContain('`## Risk` section');
    expect(pbi).toContain('not ready');
    expect(read('skills/delivery/planner/references/refine.md')).toContain('Missing `## Risk`');
  });

  it('has github-issue write the section into created PBIs and the templates carry it', () => {
    expect(read('skills/github/github-issue/references/create-from-plan.md')).toContain(
      '`## Risk`',
    );
    expect(read('.github/ISSUE_TEMPLATE/pbi.md')).toContain('## Risk');
  });

  it('has deliver and github-pull-request take the level of the issue as the floor', () => {
    expect(read('skills/delivery/deliver/SKILL.md')).toContain('at least the level');
    expect(read('skills/github/github-pull-request/SKILL.md')).toContain('never lower');
  });

  it('has ADR 0021 accepted, linked from the table and amending ADR 0020', () => {
    const adr = read(
      'docs/adr/0021-an-additive-backward-compatible-interface-change-is-medium-risk.md',
    );
    expect(adr).toContain('- Status: Accepted');
    expect(adr).toContain('[ADR 0020]');
    expect(read('skills/github/github-pull-request/references/risk.md')).toContain('ADR 0021');
    expect(
      read('docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md'),
    ).toContain('Amended by: [ADR 0021]');
  });
});
