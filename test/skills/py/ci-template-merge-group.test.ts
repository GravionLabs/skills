import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// #1624, #1947: pull requests and the merge queue of the py-create-project CI template get no secret and no
// write access beyond reporting; only a push to main calls the publishing workflow.
type Job = {
  if?: string;
  uses?: string;
  permissions?: Record<string, string>;
  secrets?: Record<string, string>;
};
const file = path.resolve(
  __dirname,
  '../../../skills/py/py-create-project/templates/.github/workflows/ci.yml',
);
const workflow = parse(readFileSync(file, 'utf8')) as {
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
};

// Permissions the jobs of python-package.yml@v1 request; GitHub checks them all at startup, skipped jobs included.
const requested: Record<string, Record<string, 'read' | 'write'>> = {
  publish: { 'id-token': 'write' },
  release: { contents: 'write', issues: 'write', 'pull-requests': 'read' },
};
const rank: Record<string, number> = { none: 0, read: 1, write: 2 };

describe('py-create-project CI template', () => {
  it('has the merge_group trigger and pushes only from main', () => {
    expect(workflow.on).toHaveProperty('merge_group');
    expect(workflow.on.push).toEqual({ branches: ['main'] });
  });

  it('grants nothing at workflow level', () => {
    expect(workflow.permissions).toEqual({});
    expect(Object.keys(workflow.jobs).sort()).toEqual(['build', 'check']);
  });

  it('builds and tests pull requests and the merge queue without secret or extra write permission', () => {
    // The whole job is compared, so a secret or token added anywhere in it fails.
    expect(workflow.jobs['check']).toEqual({
      if: "github.event_name == 'pull_request' || github.event_name == 'merge_group'",
      'runs-on': 'ubuntu-latest',
      permissions: { contents: 'read', checks: 'write', 'pull-requests': 'write' },
      steps: [
        {
          name: 'Build',
          uses: 'GravionLabs/ci/python/build@v1',
          with: { 'python-version': '3.14', version: '0.0.0' },
        },
        { name: 'Test', uses: 'GravionLabs/ci/python/test@v1' },
      ],
    });
  });

  it('publishes on a push with the PyPI token and every permission python-package.yml@v1 requests', () => {
    const job = workflow.jobs['build'];
    expect(job?.if).toBe("github.event_name == 'push'");
    expect(job?.uses).toBe('GravionLabs/ci/.github/workflows/python-package.yml@v1');
    expect(job?.secrets).toEqual({ 'publish-api-key': '${{ secrets.PYPI_TOKEN }}' });
    for (const [called, scopes] of Object.entries(requested)) {
      for (const [scope, level] of Object.entries(scopes)) {
        const granted = rank[job?.permissions?.[scope] ?? 'none'];
        expect(granted, `${called}: ${scope}`).toBeGreaterThanOrEqual(rank[level]);
      }
    }
  });
});
