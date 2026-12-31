import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// #327: only `github-milestone assign` sets a milestone.
describe('milestone rule (#327)', () => {
  it('setting a milestone: only github-milestone assign, no skill file edits it with gh issue edit', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.md')) files.push(p);
      }
    };
    walk(path.join(root, 'skills'));
    expect(files.length).toBeGreaterThan(0);
    // Scripts (Get-Milestones.ps1 implements assign, close and insert) are out of scope: skill files only.
    // A line that forbids the call ("never", "instead of", "not used") is prose, not a call.
    const call = /gh issue edit\b[^\n`]*--(remove-)?milestone\b/;
    const prohibition = /never|instead of|not used|not by hand/i;
    const offenders = files.filter((f) =>
      fs
        .readFileSync(f, 'utf8')
        .split('\n')
        .some((line) => call.test(line) && !prohibition.test(line)),
    );
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
    expect(read('site/guides/release.md')).toContain('/github-milestone assign');
  });
});

// #1816: a PBI or Bug without a parent issue may be planned; one with a parent is planned through its Feature.
describe('milestone rule: PBI or Bug without a parent issue (#1816)', () => {
  it('ADR 0010 amends decision 9 with decision 11', () => {
    const adr = read(
      'docs/adr/0010-milestones-hold-features-as-a-roadmap-and-record-what-a-release-shipped.md',
    );
    expect(adr).toMatch(/^## Amendment \(#1816\)/m);
    expect(adr).toMatch(
      /^11\. A PBI or Bug \*\*without a parent issue\*\* may get a planned milestone/m,
    );
    expect(adr).toContain('replaces decision 9');
    expect(adr).toContain('2026-12-17');
  });
});

describe('objective level (#535)', () => {
  it('the site names the title of an Objective', () => {
    expect(read('site/concepts/issue-model.md')).toContain('[Objective] <outcome>');
  });
});
