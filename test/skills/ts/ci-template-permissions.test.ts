import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// #1560: a pull request run of the ts-create-project CI template gets no secret and no write access beyond reporting.
type Job = {
  if?: string;
  uses?: string;
  permissions?: Record<string, string>;
  secrets?: Record<string, string>;
  steps?: { uses?: string }[];
};
const file = path.resolve(
  __dirname,
  '../../../skills/ts/ts-create-project/templates/.github/workflows/ci.yml',
);
const workflow = parse(readFileSync(file, 'utf8')) as {
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
};
const jobs = Object.entries(workflow.jobs);
const runsOn = (event: string): [string, Job][] =>
  jobs.filter(([, job]) => job.if?.includes(`github.event_name == '${event}'`));

describe('ts-create-project CI template permissions', () => {
  it('grants nothing at workflow level and gates every job on its event', () => {
    expect(workflow.permissions).toEqual({});
    expect(runsOn('pull_request').length + runsOn('push').length).toBe(jobs.length);
  });

  it('gives the pull request job no secret and no write permission but checks and pull-requests', () => {
    const pr = runsOn('pull_request');
    expect(pr.length).toBeGreaterThan(0);
    for (const [name, job] of pr) {
      expect(job.secrets, name).toBeUndefined();
      expect(JSON.stringify(job), name).not.toContain('secrets.');
      const writes = Object.entries(job.permissions ?? {})
        .filter(([, level]) => level === 'write')
        .map(([scope]) => scope)
        .sort();
      expect(writes, name).toEqual(['checks', 'pull-requests']);
    }
  });

  it('publishes on push with the npm token and the permissions node-package.yml@v1 requests', () => {
    const [[name, job]] = runsOn('push');
    expect(job.uses, name).toBe('GravionLabs/ci/.github/workflows/node-package.yml@v1');
    expect(job.secrets).toEqual({ 'npm-token': '${{ secrets.NPM_TOKEN }}' });
    // build-test: checks, pull-requests; publish: packages, id-token; release: contents, issues.
    for (const scope of ['contents', 'checks', 'pull-requests', 'packages', 'id-token', 'issues']) {
      expect(job.permissions?.[scope], scope).toBe('write');
    }
  });
});
