import * as path from 'node:path';
import { check, DEFAULT_BUDGET } from '../../skills/shared/agents-md/scripts/check-agents-md.mts';

// The AGENTS.md of this repository follows its own skill agents-md: within the budget, every
// reference file named with a reading condition (#1582)
const root = path.resolve(__dirname, '../..');

describe('AGENTS.md of this repository (#1582)', () => {
  it('passes check-agents-md: budget, reading conditions, no unreferenced or missing file', () => {
    const report = check(root, DEFAULT_BUDGET);
    expect(report.files.map((f) => f.path)).toEqual(
      expect.arrayContaining(['AGENTS.md', 'docs/agents-md-refs/shared.md']),
    );
    expect(report.problems.map((p) => p.message)).toEqual([]);
  });
});
