import * as fs from 'fs';
import * as path from 'path';

const prSkill = fs.readFileSync(
  path.resolve(__dirname, '../../../skills/github/github-pull-request/SKILL.md'),
  'utf-8',
);

describe('github-pull-request review notes', () => {
  it('review_notes replaces the review-fanout inputs', () => {
    expect(prSkill).toMatch(/`review_notes` \(default: empty\)/);
    expect(prSkill).toMatch(/add `## Review notes`[^\n]*before the footer/);
    expect(prSkill).toMatch(/never turn `Closes` into `Refs`/);
    expect(prSkill).not.toMatch(/advisories_not_fixed|follow_up_candidates/);
  });
});

describe('github-pull-request base (#736)', () => {
  it('defaults to the default branch, to release/next for a milestone, and never stops on main', () => {
    const input = /- `base_branch` [^\n]*/.exec(prSkill)?.[0] ?? '';
    expect(input).toContain('default: the default branch');
    expect(input).toContain('`release/next` when the caller works through a milestone');
    expect(prSkill).not.toContain('belongs on `release/next`');
  });
});

describe('github-pull-request spec_notes (#87)', () => {
  it('renders spec_notes as plain lines in ## Spec before ## Review notes', () => {
    expect(prSkill).toMatch(/- `spec_notes` \(default: empty\)/);
    const rule = /`spec_notes` non-empty: [^\n]*/.exec(prSkill)?.[0] ?? '';
    expect(rule).toContain('`## Spec`');
    expect(rule).toMatch(/plain lines, no bullets/);
    expect(rule).toMatch(/before `## Review notes`/);
    expect(prSkill.split('\n').length).toBeLessThanOrEqual(100);
  });
});
