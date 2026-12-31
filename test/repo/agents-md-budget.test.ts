import * as path from 'node:path';
import { check } from '../../skills/shared/agents-md/scripts/check-agents-md.mts';

// The AGENTS.md files of this repository follow its own skill agents-md: the root one and those of
// skills/ and test/ within their limits, no reference files (#1582). The skeletons of the behavior
// evals are fixtures and are not counted.
const root = path.resolve(__dirname, '../..');

describe('AGENTS.md of this repository (#1582)', () => {
  it('passes check-agents-md: the limits, and no docs/agents-md-refs/', () => {
    const report = check(root, undefined, ['evals']);
    expect(report.files.map((f) => f.path)).toEqual([
      'AGENTS.md',
      'skills/AGENTS.md',
      'test/AGENTS.md',
    ]);
    expect(report.problems.map((p) => p.message)).toEqual([]);
  });
});
