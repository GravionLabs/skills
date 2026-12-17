import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PwshWorker } from '../../helpers/pwsh-worker';

const root = path.resolve(__dirname, '../../..');
const skill = path.join(root, 'skills/delivery/roadmap');
const script = path.join(skill, 'scripts/New-Roadmap.ps1');

const issue = (number: number, level: string, extra: Record<string, unknown> = {}) => ({
  number,
  level,
  title: `[${level}] title ${number}`,
  size: 'M',
  labels: [level],
  parent: null,
  blockedBy: [],
  milestone: null,
  url: null,
  ...extra,
});
const ms = (number: number, title: string, extra: Record<string, unknown> = {}) => ({
  number,
  title,
  state: 'open',
  open: 2,
  closed: 1,
  progress: 33,
  ...extra,
});

describe('New-Roadmap.ps1', () => {
  let worker: PwshWorker;
  let dir: string;
  beforeAll(() => {
    worker = new PwshWorker(script);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap-md-'));
  });
  afterAll(() => worker.close());

  const run = (state: unknown, args: string[] = []) =>
    worker.run(
      ['-State', JSON.stringify(state), '-Path', 'ROADMAP.md', '-Date', '2026-11-04', ...args],
      { cwd: dir },
    );
  const file = () => path.join(dir, 'ROADMAP.md');
  // tables are padded like Biome pads them: compare the cell text only
  const flat = (t: string) => t.replace(/ {2,}/g, ' ').replace(/-{4,}/g, '---');
  const reset = () => fs.rmSync(file(), { force: true });

  const open = {
    latestTag: 'v1.5.0',
    issues: [
      issue(1, 'epic'),
      issue(2, 'feature', { parent: 1, milestone: 'M3 Roadmap' }),
      issue(3, 'feature', { parent: 1, milestone: 'M3 Roadmap', size: 'L' }),
      // below Feature 2: still in an older milestone, without size, blocked by a PBI of Feature 3
      issue(4, 'pbi', {
        parent: 2,
        milestone: 'M2',
        size: null,
        blockedBy: [6],
      }),
      issue(5, 'pbi', {
        parent: 2,
        blockedBy: [4],
        labels: ['pbi', 'needs-decision'],
      }),
      issue(6, 'pbi', { parent: 3, size: 'S' }),
      issue(7, 'feature'),
      issue(8, 'bug', { parent: 7, blockedBy: [2] }),
      issue(9, 'pbi', { labels: ['pbi', 'needs-decision'] }),
      issue(10, 'bug', { milestone: 'M3 Roadmap' }),
      issue(11, 'pbi', {
        milestone: 'M3 Roadmap',
        labels: ['pbi', 'release-test'],
      }),
    ],
    milestones: [ms(3, 'M3 Roadmap')],
  };

  it('creates a fresh file from the template with all generated tables', async () => {
    reset();
    const r = await run(open, ['-Write']);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const text = flat(fs.readFileSync(file(), 'utf8'));
    expect(text).toContain('Updated 2026-11-04. Last release `v1.5.0`.');
    expect(text).toContain('| #1 [epic] title 1 | open: #2, #3 | not scheduled |');
    expect(text).toContain('## M3 Roadmap');
    // Features only: #3 blocks #2 through their PBIs, so it comes first; a blocker inside #2 is left out
    expect(text).toContain('| Order | Feature | Title | Size | Open PBIs and Bugs |');
    expect(text).toContain('| 1 | #3 | [feature] title 3 | 1 S | #6 | |');
    expect(text).toContain(
      '| 2 | #2 | [feature] title 2 | 1 M, 1 ? | #4, #5 | `needs-decision`; blocked by #3 |',
    );
    expect(text).not.toMatch(/\| \d \| #(4|5|6|10|11) \|/);
    // later: the unscheduled Feature and the PBIs and Bugs without a Feature
    expect(text).toContain('| #7 | [feature] title 7 | blocked by #2 |');
    expect(text).toContain('| #9 | [pbi] title 9 | unplanned, ships at merge; `needs-decision` |');
    // a Bug without a Feature that has the milestone is listed in it, not under later
    expect(text).toContain('PBIs and Bugs without a Feature:');
    expect(text).toContain('| Issue | Title | Size | Depends on / decision |');
    expect(text).toContain('| #10 | [bug] title 10 | M | |');
    expect(text.slice(text.indexOf('roadmap:begin later'))).not.toContain('| #10 |');
    expect(text).not.toContain('| #8 | [bug]');
    expect(text).not.toContain('| #11 |');
    expect(text).toContain('## Risks');
    expect(r.stdout).toContain('wrote ROADMAP.md');
  });

  it('keeps hand-written text and replaces only the generated blocks', async () => {
    const before = fs
      .readFileSync(file(), 'utf8')
      .replace('## Risks', 'Hand-written note about M3.\n\n## Risks')
      .replace('Order of work', 'My own intro. Order of work');
    fs.writeFileSync(file(), before);
    const next = { ...open, issues: open.issues.filter((i) => i.number !== 3) };
    const r = await run(next, ['-Write']);
    expect(r.status).toBe(0);
    const text = fs.readFileSync(file(), 'utf8');
    expect(text).toContain('Hand-written note about M3.');
    expect(text).toContain('My own intro.');
    expect(text).not.toContain('title 3');
    expect(text.match(/<!-- roadmap:begin plan M3 -->/g)).toHaveLength(1);
  });

  it('moves a closed milestone from the plan to Done with its issues', async () => {
    const closed = {
      latestTag: 'v1.6.0',
      issues: [issue(9, 'pbi', { milestone: 'M4' })],
      milestones: [
        ms(3, 'M3 Roadmap (1.6.0)', {
          state: 'closed',
          open: 0,
          closed: 2,
          progress: 100,
          issues: [
            { number: 4, title: '[PBI] four' },
            { number: 5, title: '[PBI] five | piped' },
          ],
        }),
        ms(4, 'M4'),
      ],
    };
    const r = await run(closed, ['-Write']);
    expect(r.status).toBe(0);
    const text = flat(fs.readFileSync(file(), 'utf8'));
    expect(text).not.toContain('roadmap:begin plan M3');
    expect(text).toContain('<!-- roadmap:begin done M3 -->\n\n## Done in M3 Roadmap (1.6.0)');
    expect(text).toContain('| #4 | [PBI] four |');
    expect(text).toContain('| #5 | [PBI] five \\| piped |');
    expect(text).toContain('## M4');
    expect(text.indexOf('done M3')).toBeLessThan(text.indexOf('plan M4'));
    expect(text).toContain('Hand-written note about M3.');
    expect(text).toContain('Last release `v1.6.0`');
  });

  it('shows the diff and writes nothing without -Write', async () => {
    const before = fs.readFileSync(file(), 'utf8');
    const r = await run({ ...open, latestTag: 'v9.9.9' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('+Updated 2026-11-04. Last release `v9.9.9`.');
    expect(r.stdout).toContain('dry run');
    expect(fs.readFileSync(file(), 'utf8')).toBe(before);
  });

  it('does not create the file without -Write and reports a current file', async () => {
    reset();
    const dry = await run(open);
    expect(dry.status).toBe(0);
    expect(fs.existsSync(file())).toBe(false);
    await run(open, ['-Write']);
    const again = await run(open);
    expect(again.stdout).toContain('is current');
  });

  it('counts decision PBIs on the Epic row and keeps them out of later and rollups', async () => {
    reset();
    const decision = { labels: ['pbi', 'needs-decision', 'decision:grilling'] };
    const map = {
      issues: [
        issue(1, 'epic'),
        issue(2, 'pbi', { parent: 1, ...decision }),
        issue(3, 'pbi'),
        issue(4, 'epic'),
        issue(5, 'pbi', { parent: 4, ...decision }),
        issue(6, 'pbi', { parent: 4, labels: ['pbi', 'Decision:task'] }),
        // below a Feature it still adds no size, label or blocker
        issue(7, 'feature', { parent: 4, milestone: 'M3 Roadmap' }),
        issue(8, 'pbi', { parent: 7, blockedBy: [3], ...decision }),
      ],
      milestones: [ms(3, 'M3 Roadmap')],
    };
    const r = await run(map, ['-Write']);
    expect(r.status).toBe(0);
    const text = flat(fs.readFileSync(file(), 'utf8'));
    expect(text).toContain('| #1 [epic] title 1 | open: #2; 1 decision open | not scheduled |');
    expect(text).toContain(
      '| #4 [epic] title 4 | open: #5, #6, #7; 2 decisions open | not scheduled |',
    );
    expect(text).toContain('| 1 | #7 | [feature] title 7 | M | | |');
    const later = text.slice(text.indexOf('roadmap:begin later'));
    expect(later).toContain('| #3 | [pbi] title 3 | unplanned, ships at merge |');
    expect(later).not.toMatch(/\| #(2|5|6|8) \|/);
  });

  it('rejects state that is not JSON', async () => {
    const r = await worker.run(['-State', 'not json', '-Path', 'ROADMAP.md'], {
      cwd: dir,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('not valid JSON');
  });
});
