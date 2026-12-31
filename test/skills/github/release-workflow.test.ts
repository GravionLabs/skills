import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'yaml';

const root = path.resolve(__dirname, '../../..');
const files = {
  workflow: '.github/workflows/release-branch.yml',
  template: 'skills/github/github-release/templates/release-branch.yml',
};

describe.each(Object.entries(files))('release-branch caller %s (#358)', (_name, rel) => {
  const wf = parse(fs.readFileSync(path.join(root, rel), 'utf-8'));
  const job = wf.jobs['release-branch'];

  it('is valid YAML triggered by release branches', () => {
    expect(wf.on.push.branches).toEqual(['release/**']);
    expect(wf.on.workflow_dispatch.inputs['dry-run'].type).toBe('boolean');
  });

  it('has no permissions at the top and grants the job what the reusable workflow requests', () => {
    expect(wf.permissions).toEqual({});
    expect(job.permissions).toEqual({
      contents: 'read',
      issues: 'write',
      'pull-requests': 'write',
    });
  });

  it('calls the reusable release-branch.yml of GravionLabs/ci with explicit secrets and a project', () => {
    expect(job.uses).toBe('GravionLabs/ci/.github/workflows/release-branch.yml@v1');
    expect(job.with['project-url']).toMatch(/^https:\/\/github\.com\/users\//);
    expect(job.secrets).toEqual({
      CI_APP_ID: '${{ secrets.CI_APP_ID }}',
      CI_APP_PRIVATE_KEY: '${{ secrets.CI_APP_PRIVATE_KEY }}',
      PROJECT_TOKEN: '${{ secrets.PROJECT_TOKEN }}',
    });
    expect(job.secrets).not.toHaveProperty('GH_PAT');
    expect(job.with).not.toHaveProperty('label');
    expect(job.with).not.toHaveProperty('project-status');
    expect(job.steps).toBeUndefined();
  });
});

describe('issue-events.yml (#358)', () => {
  const wf = parse(fs.readFileSync(path.join(root, '.github/workflows/issues.yml'), 'utf-8'));
  const job = wf.jobs.issues;

  it('calls issues.yml of GravionLabs/ci with the Needs sync and explicit secrets', () => {
    expect(job.uses).toBe('GravionLabs/ci/.github/workflows/issues.yml@v1');
    expect(job.with.needs).toBe(true);
    expect(job.permissions).toEqual({ issues: 'write' });
    expect(job.secrets).toEqual({
      GH_PAT: '${{ secrets.GH_PAT }}',
      PROJECT_TOKEN: '${{ secrets.PROJECT_TOKEN }}',
    });
  });
});

describe('release workflow and template call the same reusable workflow (#489)', () => {
  it('differ only in the project URL, the comments and the project-url placeholder', () => {
    const [w, t] = [files.workflow, files.template].map((f) =>
      parse(fs.readFileSync(path.join(root, f), 'utf-8')),
    );
    const strip = (x: { jobs: Record<string, { with?: unknown }> }) => ({
      ...x,
      jobs: { 'release-branch': { ...x.jobs['release-branch'], with: undefined } },
    });
    expect(strip(w)).toEqual(strip(t));
  });
});

const skillDir = path.join(root, 'skills/github/github-release');
const skill = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf-8');

describe('github-release skill (#358, #769)', () => {
  it('has the closing reference and the state script', () => {
    expect(fs.existsSync(path.join(skillDir, 'references/closing.md'))).toBe(true);
    expect(fs.existsSync(path.join(skillDir, 'scripts/Get-ReleaseState.ps1'))).toBe(true);
  });

  it('is at most 60 lines and fences shell blocks as powershell', () => {
    expect(skill.split('\n').length).toBeLessThanOrEqual(60);
    const fences = skill.match(/```\w*/g) ?? [];
    expect(fences.filter((f) => f !== '```').every((f) => f === '```powershell')).toBe(true);
  });
});
