// The expected risk of a PBI (#1366, ADR 0020): planner writes it, refine checks it, the pull request states at least it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('the expected risk of a PBI', () => {
  it('has an ADR that amends ADR 0018 and is proposed', () => {
    const adr = read(
      'docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md',
    );
    expect(adr).toContain('- Status: Proposed');
    expect(adr).toContain('- Amends: [ADR 0018]');
    for (const term of ['floor', 'Lowered:', 'Merge: lead', 'review tier']) {
      expect(adr).toContain(term);
    }
  });

  it('has the planner assess the risk of every PBI it creates', () => {
    expect(read('skills/delivery/planner/SKILL.md')).toContain('`## Risk` section');
    const risk = read('skills/delivery/planner/references/risk.md');
    for (const term of ['persisted format', 'migration', 'authentication', 'protected path']) {
      expect(risk).toContain(term);
    }
  });

  it('has refine flag a PBI without ## Risk as not ready', () => {
    const ready = read('skills/delivery/planner/references/ready.md');
    const pbi = ready.slice(ready.indexOf('## PBI'), ready.indexOf('## Bug'));
    expect(pbi).toContain('`## Risk` section');
    expect(pbi).toContain('not ready');
    expect(read('skills/delivery/planner/SKILL.md')).toContain('Missing `## Risk`');
  });

  it('has github-issue write the section into created PBIs and the templates carry it', () => {
    expect(read('skills/github/github-issue/references/create-from-plan.md')).toContain(
      '`## Risk`',
    );
    expect(read('.github/ISSUE_TEMPLATE/pbi.md')).toContain('## Risk');
  });

  it('has deliver and github-pull-request take the level of the issue as the floor', () => {
    expect(read('skills/delivery/deliver/SKILL.md')).toContain('floor of your `## Risk`');
    expect(read('skills/github/github-pull-request/references/risk-and-proof.md')).toContain(
      '## Floor from the issue',
    );
  });

  it('has the planner and github-pull-request risk tables carry the same rows', () => {
    const rows = (doc: string) =>
      doc
        .split('\n')
        .filter((line) => /^\| (low|medium|high)\s/.test(line))
        .map((line) => line.replace(/\s+/g, ' ').trim());
    const planner = rows(read('skills/delivery/planner/references/risk.md'));
    const pr = rows(read('skills/github/github-pull-request/references/risk-and-proof.md'));
    expect(planner).toHaveLength(3);
    expect(pr).toEqual(planner);
    expect(planner[1]).toContain('an additive, backward-compatible change of a public interface');
    expect(planner[2]).toContain('a breaking change of a public interface');
    expect(planner[2]).toContain('writing outside the repository');
  });

  it('has ADR 0021 accepted, linked from both tables and amending ADR 0020', () => {
    const adr = read(
      'docs/adr/0021-an-additive-backward-compatible-interface-change-is-medium-risk.md',
    );
    expect(adr).toContain('- Status: Accepted');
    expect(adr).toContain('[ADR 0020]');
    for (const doc of [
      read('skills/delivery/planner/references/risk.md'),
      read('skills/github/github-pull-request/references/risk-and-proof.md'),
    ]) {
      expect(doc).toContain('ADR 0021');
    }
    expect(
      read('docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md'),
    ).toContain('Amended by: [ADR 0021]');
  });
});

describe('the block Risks to accept (#1420)', () => {
  const risk = read('skills/delivery/planner/references/risk.md');
  const block = risk.split('## Risks to accept\n')[1];

  it('is described in risk.md with the three answers and the labels', () => {
    for (const term of [
      'accept all',
      'accept these',
      'merge myself',
      '`interactive`',
      'Merge: lead.',
    ]) {
      expect(block).toContain(term);
    }
    expect(block).toMatch(/never appears/);
    expect(block).toMatch(/`questions\[\]`[\s\S]*write nothing/);
    expect(risk).toContain('Never add it on your own');
  });

  it('is shown by plan before the approval and by refine', () => {
    const skill = read('skills/delivery/planner/SKILL.md');
    const interactive = skill.split('\n## Interactive\n')[1].split('\n## ')[0];
    const refine = skill.split('\n## Refine\n')[1].split('\n## ')[0];
    expect(interactive.indexOf('Risks to accept')).toBeGreaterThan(-1);
    expect(interactive.indexOf('Risks to accept')).toBeLessThan(interactive.indexOf('approves'));
    expect(refine).toContain('Risks to accept');
  });

  it('orders interactive and undecided high items first and is named in help', () => {
    expect(read('skills/delivery/planner/references/slicing.md')).toContain(
      '`interactive` items and `high` items without a decision',
    );
    expect(read('skills/delivery/planner/references/help.md')).toContain('Risks to accept');
    expect(read('skills/delivery/planner/references/questions.md')).toContain('Risks to accept');
  });
});
