import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// #1624: the py-create-project CI template runs build and test for a merge group; the secret-bearing job never does.
type Job = { if?: string; secrets?: Record<string, string> };
const file = path.resolve(
  __dirname,
  '../../../skills/py/py-create-project/templates/.github/workflows/ci.yml',
);
const workflow = parse(readFileSync(file, 'utf8')) as {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
};

describe('py-create-project CI template merge group', () => {
  it('has the merge_group trigger', () => {
    expect(workflow.on).toHaveProperty('merge_group');
  });

  it('runs a merge-group job that has no secret', () => {
    const job = workflow.jobs['merge-group'];
    expect(job?.if).toBe("github.event_name == 'merge_group'");
    expect(job?.secrets).toBeUndefined();
  });

  it('keeps the publishing job off the merge group', () => {
    expect(workflow.jobs['build']?.if).toBe("github.event_name != 'merge_group'");
    expect(workflow.jobs['build']?.secrets).toBeDefined();
  });
});
