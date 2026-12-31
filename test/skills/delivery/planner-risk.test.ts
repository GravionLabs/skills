// The expected risk of a PBI (#1366, ADR 0020): its decisions and the template that carries the section.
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

  it('has the PBI template carry the section', () => {
    expect(read('.github/ISSUE_TEMPLATE/pbi.md')).toContain('## Risk');
  });

  it('has ADR 0021 accepted and amending ADR 0020', () => {
    const adr = read(
      'docs/adr/0021-an-additive-backward-compatible-interface-change-is-medium-risk.md',
    );
    expect(adr).toContain('- Status: Accepted');
    expect(adr).toContain('[ADR 0020]');
    expect(
      read('docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md'),
    ).toContain('Amended by: [ADR 0021]');
  });
});
