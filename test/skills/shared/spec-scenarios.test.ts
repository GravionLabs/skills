import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PwshWorker } from '../../helpers/pwsh-worker';

const SCRIPT = path.resolve(
  __dirname,
  '../../../skills/shared/implementation/scripts/Get-SpecScenarios.ps1',
);
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;
// timeout: the tests start pwsh, which needs more than the 5 s default on a loaded machine
vi.setConfig({ testTimeout: 30000, hookTimeout: 30000 });

const spec = (...blocks: string[]) =>
  ['# Reset', '', '## Purpose', '', 'Text.', '', '## Requirements', '', ...blocks, ''].join('\n');
const requirement = '### Requirement: Link\n\nOne sentence.\n';
const scenario = (name: string, ...steps: string[]) =>
  [`#### Scenario: ${name}`, '', ...steps.map((s) => `- ${s}`), ''].join('\n');

describe.skipIf(!hasPwsh)('Get-SpecScenarios.ps1', () => {
  let worker: PwshWorker;
  let repo: string;
  const git = (...args: string[]) => {
    const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  };
  const put = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), content);
  };
  const run = async (...args: string[]) => {
    const r = await worker.run(args, { cwd: repo });
    return { status: r.status, stderr: r.stderr, out: r.stdout ? JSON.parse(r.stdout) : null };
  };

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-scenarios-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    git('config', 'commit.gpgsign', 'false');
    put('.agents/config.json', JSON.stringify({ governance: {} }));
    put(
      'docs/specs/reset.md',
      spec(
        requirement,
        scenario('Same', 'WHEN a', 'THEN b'),
        scenario('Edited', 'WHEN a', 'THEN b'),
        scenario('Gone', 'WHEN a', 'THEN b'),
      ),
    );
    put('docs/specs/old.md', spec(requirement, scenario('Old', 'WHEN a', 'THEN b')));
    put('docs/specs/service.md', '# Service\n\n## API\n\n- GET /x\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');

    git('checkout', '-q', '-b', 'work');
    put(
      'docs/specs/reset.md',
      spec(
        requirement,
        scenario('Same', 'WHEN a', 'THEN b'),
        scenario('Edited', 'WHEN a', 'THEN c'),
        scenario('New', 'GIVEN a `link`, 31 min old', 'WHEN the user opens it', 'THEN x', 'AND y'),
      ),
    );
    put('docs/specs/fresh.md', spec(requirement, scenario('Fresh', 'WHEN a', 'THEN b')));
    fs.rmSync(path.join(repo, 'docs/specs/old.md'));
    git('add', '-A');
    git('commit', '-q', '-m', 'work');

    // untracked, outside specDir: read only with -Path
    put(
      'bad/errors.md',
      [
        '# Bad', // 1
        '## Requirements', // 2
        '#### Scenario: Outside', // 3
        '- WHEN a',
        '- THEN b',
        '### Requirement: Empty', // 6
        '### Requirement: Full',
        '#### Scenario: No when', // 8
        '- THEN b',
        '#### Scenario: Two whens', // 10
        '- WHEN a',
        '- WHEN b', // 12
        '- THEN c',
        '#### Scenario: No then', // 14
        '- WHEN a',
        '- AND b',
        '#### Scenario: Outside', // 17
        '- WHEN a',
        '- THEN b',
        '```markdown',
        '#### Scenario: Example in a fence',
        '```',
      ].join('\r\n'),
    );
    worker = new PwshWorker(SCRIPT);
  });
  afterAll(() => {
    worker?.close();
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it('lists the scenarios of every spec, a service spec without any', async () => {
    const r = await run();
    expect(r.status).toBe(0);
    expect(r.out.errors).toEqual([]);
    expect(r.out).not.toHaveProperty('removed');
    expect(r.out.specs.map((s: { file: string }) => s.file)).toEqual([
      'docs/specs/fresh.md',
      'docs/specs/reset.md',
      'docs/specs/service.md',
    ]);
    expect(r.out.specs[2]).toMatchObject({ capability: 'Service', scenarios: [] });
    expect(r.out.specs[1].capability).toBe('Reset');
    const { then: outcomes, ...added } = r.out.specs[1].scenarios[2];
    expect(added).toEqual({
      requirement: 'Link',
      name: 'New',
      given: ['a `link`, 31 min old'],
      when: 'the user opens it',
    });
    expect(outcomes).toEqual(['x', 'y']);
  });

  it('reports every format error with file and line and exits 1', async () => {
    const r = await run('-Path', 'bad');
    expect(r.status).toBe(1);
    expect(r.out.specs[0].scenarios).toHaveLength(5);
    expect(
      r.out.errors.map((e: { file: string; line: number; message: string }) => [
        e.file,
        e.line,
        e.message,
      ]),
    ).toEqual(
      [
        [3, "scenario 'Outside' is outside a requirement"],
        [6, "requirement 'Empty' has no scenario"],
        [8, "scenario 'No when' has no WHEN"],
        [12, "scenario 'Two whens' has more than one WHEN"],
        [14, "scenario 'No then' has no THEN"],
        [17, "scenario 'Outside' has the name of an earlier scenario of this file"],
      ].map((e) => ['bad/errors.md', ...e]),
    );
  });

  it.each([
    ['the working tree', 'work', []],
    ['-Head', 'main', ['-Head', 'work']],
  ])('-Base marks the changes, reading %s', async (_, branch, args) => {
    git('checkout', '-q', branch);
    const r = await run('-Base', 'main', ...args);
    git('checkout', '-q', 'work');
    expect(r.status).toBe(0);
    const changes = r.out.specs.flatMap((s: { scenarios: { name: string; change: string }[] }) =>
      s.scenarios.map((c) => `${c.name} ${c.change}`),
    );
    expect(changes).toEqual(['Fresh added', 'Same unchanged', 'Edited changed', 'New added']);
    expect(r.out.removed).toEqual([
      { file: 'docs/specs/old.md', requirement: 'Link', name: 'Old' },
      { file: 'docs/specs/reset.md', requirement: 'Link', name: 'Gone' },
    ]);
  });

  it.each([
    [['-Path', 'docs/nope.md'], 'no spec file at: docs/nope.md'],
    [['-Base', 'nope'], 'unknown ref: nope'],
  ])('fails on %j instead of reporting an empty result', async (args, message) => {
    const r = await run(...args);
    expect(r.status).toBe(1);
    expect(r.out).toBeNull();
    expect(r.stderr).toContain(message);
  });

  it('without a governance key and without -Path only says so', async () => {
    put('.agents/config.json', '{}');
    const without = await run();
    const withPath = await run('-Path', 'docs/specs/fresh.md');
    put('.agents/config.json', JSON.stringify({ governance: {} }));
    expect(without).toMatchObject({ status: 0, out: { governance: false } });
    expect(withPath.out.specs).toHaveLength(1);
  });
});
