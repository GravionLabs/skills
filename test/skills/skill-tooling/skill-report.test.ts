import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PwshWorker } from '../../helpers/pwsh-worker';

const repo = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(repo, 'skills/skill-tooling/skill-slim/scripts/Get-SkillReport.ps1');
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;
// timeout: the tests start pwsh, which needs more than the 5 s default on a loaded machine
vi.setConfig({ testTimeout: 30000, hookTimeout: 30000 });

describe.skipIf(!hasPwsh || process.platform === 'win32')('Get-SkillReport.ps1 (#775)', () => {
  let worker: PwshWorker;
  let dir: string;
  beforeAll(() => {
    worker = new PwshWorker(SCRIPT);
  });
  afterAll(() => worker.close());
  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-report-')));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const write = (rel: string, content = 'x\n') => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  };
  const skill = (name: string, body: string) =>
    write(`skills/${name}/SKILL.md`, `---\nname: ${name}\n---\n\n${body}\n`);
  const run = async (...args: string[]) => {
    const r = await worker.run(['-Root', dir, '-Allowlist', path.join(dir, 'allow.txt'), ...args], {
      cwd: dir,
    });
    return { ...r, report: r.stdout.trim() ? JSON.parse(r.stdout) : null };
  };
  const refs = (report: { danglingCandidates: { skill: string; ref: string }[] }) =>
    report.danglingCandidates.map((d) => `${d.skill}: ${d.ref}`);

  it('does not flag references/help.md named by the help pointer line', async () => {
    skill(
      'gamma',
      '`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.',
    );
    write('skills/gamma/references/help.md', '# /gamma\n');
    const r = await run();
    expect(refs(r.report)).toEqual([]);
  });

  it('resolves every reference form and still exits 0 with dangling references without -FailOnDangling', async () => {
    // one sentence per form: same-sentence owner (missing, existing), <skill>/ and ../<skill>/ prefixes, a prefix of
    // another tool (not ours), repo-root paths against -Root, and references/*.md resolved against their own skill
    skill(
      'alpha',
      [
        'See `beta` `references/missing.md` for the tier.',
        'See `beta` `references/there.md` for the tier.',
        'Read `beta/references/gone.md`, `../beta/references/gone2.md` and `beta/references/ok.md`.',
        'Uses `vendor/scripts/run.sh` of a vendor.',
        'See `docs/there.md`, `docs/gone.md`, `site/page.md`, `site/gone.md`, `AGENTS.md` and `scripts/tool.mjs`.',
      ].join('\n\n'),
    );
    skill('beta', 'Beta.');
    write('skills/beta/references/there.md');
    write('skills/beta/references/ok.md');
    write(
      'skills/alpha/references/r.md',
      'Needs `references/own-missing.md` and `references/r.md`.\n',
    );
    write('docs/there.md');
    write('site/page.md');
    write('scripts/tool.mjs');
    const r = await run();
    expect(r.status).toBe(0);
    expect(refs(r.report).sort()).toEqual([
      'alpha: AGENTS.md',
      'alpha: beta/references/gone.md',
      'alpha: beta/references/gone2.md',
      'alpha: beta/references/missing.md',
      'alpha: docs/gone.md',
      'alpha: references/own-missing.md',
      'alpha: site/gone.md',
    ]);
  });

  it('-FailOnDangling exits 1 for what the allowlist leaves', async () => {
    skill('alpha', 'See `beta` `references/missing.md`. See `beta` `references/known.md`.');
    skill('beta', 'Beta.');
    write('allow.txt', '# beta ships it at runtime\nalpha: beta/references/known.md  # why\n');
    const r = await run('-FailOnDangling');
    expect(r.status).toBe(1);
    expect(refs(r.report)).toEqual(['alpha: beta/references/missing.md']);
    expect(r.stderr).toContain('dangling references: 1');
  });

  it('-FailOnOverLimit exits 1 and names the file, the limit and the fix', async () => {
    skill('long', 'x\n'.repeat(10));
    const r = await run('-FailOnOverLimit', '-LineLimit', '5');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/skills.long.SKILL\.md: \d+ lines, limit 5; move .*references\//);
    expect((await run('-LineLimit', '5')).status).toBe(0);
  });

  it('reports chars per skill and lists the files over -CharLimit in overBudget', async () => {
    skill('big', 'x'.repeat(6000));
    skill('small', 'x');
    // CRLF counts as one character
    write('skills/crlf/SKILL.md', 'ab\r\ncd\r\n');
    const { report } = await run();
    const chars = Object.fromEntries(
      report.skills.map((s: { name: string; chars: number }) => [s.name, s.chars]),
    );
    expect(chars).toEqual({ big: 6020, crlf: 6, small: 23 });
    expect(report.overBudget.map((s: { name: string }) => s.name)).toEqual(['big']);
    const low = await run('-CharLimit', '22');
    expect(low.report.overBudget.map((s: { name: string }) => s.name)).toEqual(['big', 'small']);
  });

  it('lists the lines shared by skills with their extra bytes and the total', async () => {
    const long = `${'a'.repeat(59)}é`; // 60 characters, 61 UTF-8 bytes
    const short = 'b'.repeat(50);
    skill('one', [long, short, 'c'.repeat(49), 'd'.repeat(60), 'd'.repeat(60)].join('\n'));
    skill('two', [long, short, 'c'.repeat(49)].join('\n'));
    skill('three', long);
    const { report } = await run();
    expect(report.duplicatedLines).toEqual([
      { skills: ['one', 'three', 'two'], line: long, extraBytes: 122 },
      { skills: ['one', 'two'], line: short, extraBytes: 50 },
    ]);
    expect(report.duplicatedExtraBytes).toBe(172);
  });

  it('no SKILL.md of this repository is over the line limit', async () => {
    const r = await worker.run(['-Root', repo, '-FailOnOverLimit'], { cwd: repo });
    expect(r.status, r.stderr).toBe(0);
  });

  // happy path: -FailOnDangling exits 0 on a clean tree
  it('this repository has no dangling references', async () => {
    const r = await worker.run(['-Root', repo, '-FailOnDangling'], { cwd: repo });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).danglingCandidates).toEqual([]);
  });
});

describe('CI and skill-slim (#775)', () => {
  it('ci.yml passes -FailOnDangling and skill-slim documents the switch', () => {
    const ci = fs.readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf-8');
    expect(ci).toMatch(/Get-SkillReport\.ps1 -Root \. -FailOnDangling/);
    const md = fs.readFileSync(
      path.join(repo, 'skills/skill-tooling/skill-slim/SKILL.md'),
      'utf-8',
    );
    expect(md).toContain('-FailOnDangling');
    expect(md).toContain('skill-report-allowlist.txt');
  });
});
