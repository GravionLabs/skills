// The selection over pinax (#1886): `createSelectPinax` in-process with a fake `pinax` and a fake `gh`, and
// `loop/main.mts` as a process with both as programs on PATH (`deliver/pinax-world.mts`).
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createSelect,
  createSelectGitHub,
  createSelectPinax,
  holdReason,
  type PinaxRun,
  pinaxRun,
  type SelectGitHub,
  selection,
  type Target,
} from '../../../skills/delivery/deliver/scripts/loop/select.mts';
import { ghAnswer, type Issue, pinaxAnswer, type World } from './deliver/pinax-world.mts';

const M = 'M001 Loop';
const pbi = (number: number, extra: Partial<Issue> = {}): Issue => ({
  number,
  parent: 10,
  milestone: M,
  mark: true,
  ...extra,
});
const other = (number: number, extra: Partial<Issue> = {}): Issue => ({
  repo: 'o/other',
  number,
  ...extra,
});
const completed = { state: 'closed', stateReason: 'completed' } as const;

const fixture: World = {
  milestones: [{ number: 1, title: M }],
  issues: [
    { number: 10, title: '[FEATURE] loop', labels: ['feature'], milestone: M },
    pbi(11),
    pbi(12, { blockers: [{ number: 13 }] }),
    pbi(13),
    pbi(14, { blockers: [{ number: 20 }] }),
    pbi(15, { blockers: [{ repo: 'o/other', number: 5 }] }),
    pbi(16, { blockers: [{ repo: 'o/other', number: 6 }] }),
    { number: 20, ...completed },
    other(5),
    other(6, completed),
  ],
};
const target: Target[] = [{ kind: 'milestone', key: 'M001' }];

const fakes = (copy: World = fixture, live: World = copy, fault?: PinaxRun) => {
  const gh: string[] = [];
  const pinax: string[][] = [];
  const envs: (Record<string, string> | undefined)[] = [];
  const log: string[] = [];
  return {
    calls: { gh, pinax, envs, log },
    options: {
      repo: 'o/r',
      log: (text: string) => log.push(text),
      gh: async (args: string[]) => {
        gh.push(args.find((a) => a.startsWith('repos/')) ?? args.join(' '));
        return JSON.stringify(ghAnswer(live, args));
      },
    },
    pinax: (async (args, env) => {
      pinax.push(args);
      envs.push(env);
      return fault ? fault(args, env) : pinaxAnswer(copy, args);
    }) as PinaxRun,
  };
};

/** One round: every selected issue with why it waits. */
const round = async (github: SelectGitHub, targets = target) => {
  const lines: string[] = [];
  for (const issue of await selection(targets, github))
    lines.push(`#${issue.number} ${(await holdReason(issue, github)) ?? 'start'}`);
  return lines;
};
const LINES = [
  '#11 start',
  '#12 blocked by o/r#13',
  '#13 start',
  '#14 start',
  '#15 blocked by o/other#5',
  '#16 start',
];

describe('createSelectPinax', () => {
  it('selects the same as gh with fewer gh calls, one refresh and one read per issue', async () => {
    const without = fakes();
    expect(await round(createSelectGitHub(without.options))).toEqual(LINES);
    const withPinax = fakes();
    const github = createSelectPinax(withPinax.options, withPinax.pinax);
    expect(await round(github)).toEqual(LINES);

    expect(without.calls.gh).toHaveLength(20);
    // the permission of the one marker author, and the blockers of #16: o/other#6 closed without a reason
    expect(withPinax.calls.gh).toEqual([
      'repos/o/r/collaborators/owner/permission',
      'repos/o/r/issues/16/dependencies/blocked_by?per_page=100',
    ]);
    expect(withPinax.calls.pinax.filter(([c]) => c === 'refresh')).toEqual([
      ['refresh', '--repo', 'o/r', '--json'],
    ]);
    const shown = withPinax.calls.pinax.filter(([c]) => c === 'show').map(([, nr]) => nr);
    expect(shown).toEqual([...new Set(shown)]);
    expect(withPinax.calls.pinax.filter(([c]) => c === 'list')).toEqual([
      ['list', '--state', 'all', '--max-age', '3600', '--repo', 'o/r', '--json'],
    ]);
    expect(withPinax.calls.log).toEqual(['pinax: o/r as of 2026-12-20T10:00:00Z']);
    expect(github.live?.()).toBeDefined();
  });

  it('reads a blocker pinax does not know with gh', async () => {
    const fake = fakes({ ...fixture, unknown: ['o/other#5'] });
    expect(await round(createSelectPinax(fake.options, fake.pinax))).toEqual(LINES);
    expect(fake.calls.gh).toContain('repos/o/r/issues/15/dependencies/blocked_by?per_page=100');
  });

  it('selects nothing for an empty milestone and fails for an unknown one', async () => {
    const fake = fakes({ issues: [], milestones: [{ number: 1, title: M }] });
    const github = createSelectPinax(fake.options, fake.pinax);
    expect(await round(github)).toEqual([]);
    await expect(selection([{ kind: 'milestone', key: 'M009' }], github)).rejects.toThrow(
      'no milestone M009',
    );
    expect(fake.calls.log.filter((l) => l.includes('not used'))).toEqual([]);
    expect(fake.calls.gh).toEqual([]);
  });

  describe('a failing pinax', () => {
    let dir: string;
    beforeAll(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'pinax-bin-'));
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it.each([
      ['exits 1', 'echo "pinax: no token" >&2; exit 1', 5000, 'pinax: no token'],
      ['times out', 'exec sleep 30', 200, 'timed out after 200 ms'],
      ['prints invalid JSON', 'echo "not json"', 5000, 'JSON'],
    ])('%s: the round reads with gh, one log line each', async (name, body, timeout, why) => {
      const file = path.join(dir, name.replaceAll(' ', '-'));
      writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      const fake = fakes(fixture, fixture, pinaxRun(file, timeout));
      const github = createSelectPinax(fake.options, fake.pinax);
      for (let n = 1; n <= 2; n++) {
        expect(await round(github)).toEqual(LINES);
        expect(fake.calls.log).toHaveLength(n);
      }
      expect(fake.calls.log[0]).toContain('pinax not used in this round: pinax refresh: ');
      expect(fake.calls.log[0]).toContain(why);
      expect(github.live?.()).toBeUndefined();
    });

    it('after some answers: the rest of the round reads with gh and the start is still checked', async () => {
      const fake = fakes(fixture, fixture, async (args) => {
        if (args[0] === 'list') throw new Error('broken');
        return pinaxAnswer(fixture, args);
      });
      const github = createSelectPinax(fake.options, fake.pinax);
      expect(await round(github)).toEqual(LINES);
      expect(fake.calls.log.filter((l) => l.includes('not used'))).toEqual([
        'pinax not used in this round: pinax list: broken',
      ]);
      expect(github.live?.()).toBeDefined();
    });
  });

  it('gives every pinax call the token of the GitHub App as GH_TOKEN', async () => {
    const fake = fakes();
    const app = { token: async () => 'app-token', denied: new Set<string>() };
    const gh = createSelectPinax({ ...fake.options, app }, fake.pinax);
    await selection(target, gh);
    expect(new Set(fake.calls.envs.map((e) => e?.GH_TOKEN))).toEqual(new Set(['app-token']));
    const without = fakes();
    await selection(target, createSelectPinax(without.options, without.pinax));
    expect(new Set(without.calls.envs)).toEqual(new Set([undefined]));
  });

  it.each([
    ['0.13.1', '0.13.1 is older than 0.14.0'],
    [undefined, 'spawn pinax-of-no-machine ENOENT'],
  ])('createSelect with pinax %s reads with gh and says why once a round', async (version, why) => {
    const fake = fakes();
    const run: PinaxRun = version
      ? async (args) => pinaxAnswer(fixture, args, version)
      : pinaxRun('pinax-of-no-machine');
    const github = await createSelect(fake.options, run);
    expect(await round(github)).toEqual(LINES);
    expect(fake.calls.log).toEqual([`pinax not used: ${why}`]);
    expect(Object.keys(github)).not.toContain('live');
  });
});

describe('other repositories', () => {
  const world: World = {
    ...fixture,
    issues: [
      ...fixture.issues,
      { repo: 'x/up', number: 7 },
      { repo: 'X/Wild', number: 9 },
      { repo: 'z/far', number: 8 },
    ],
  };
  /** A round that reads one issue of another repository. */
  const reads = async (github: SelectGitHub, repo: string, number: number) => {
    await github.round?.();
    await github.issue({ repo, number });
  };
  const repos = (calls: string[][]) =>
    calls.filter(([c]) => c === 'show').map((c) => c[c.indexOf('--repo') + 1]);
  const refreshes = (calls: string[][]) =>
    calls.filter(([c]) => c === 'refresh').map((c) => c[c.indexOf('--repo') + 1]);

  it('reads a repository of the same owner and a trusted one with pinax, any other with gh', async () => {
    const fake = fakes(world);
    const github = createSelectPinax(fake.options, fake.pinax, ['x/up', 'x/*']);
    await github.round?.();
    expect((await github.issue({ repo: 'O/Other', number: 5 }))?.number).toBe(5);
    await github.issue({ repo: 'X/UP', number: 7 });
    await github.issue({ repo: 'x/wild', number: 9 });
    await github.issue({ repo: 'z/far', number: 8 });
    expect(repos(fake.calls.pinax)).toEqual(['O/Other', 'X/UP', 'x/wild']);
    expect(fake.calls.gh).toEqual(['repos/z/far/issues/8']);
  });

  it('matches owner/* and takes only listed repositories of another owner', async () => {
    const fake = fakes(world);
    const github = createSelectPinax(fake.options, fake.pinax, ['x/*']);
    await github.round?.();
    await github.issue({ repo: 'x/up', number: 7 });
    await github.issue({ repo: 'z/far', number: 8 });
    expect(repos(fake.calls.pinax)).toEqual(['x/up']);
    expect(fake.calls.gh).toEqual(['repos/z/far/issues/8']);
  });

  it('gives no token of the app to pinax for another repository', async () => {
    const fake = fakes(world);
    const app = { token: async () => 'app-token', denied: new Set<string>() };
    await reads(createSelectPinax({ ...fake.options, app }, fake.pinax), 'o/other', 5);
    const tokens = fake.calls.pinax.map(
      (args, n) => `${args[args.indexOf('--repo') + 1]}:${fake.calls.envs[n]?.GH_TOKEN}`,
    );
    expect(new Set(tokens)).toEqual(new Set(['o/r:app-token', 'o/other:undefined']));
  });

  it('refreshes a repository once a round and logs its first sync with the cost', async () => {
    const fake = fakes(world);
    const github = createSelectPinax(fake.options, fake.pinax);
    await reads(github, 'o/other', 5);
    await github.issue({ repo: 'o/other', number: 6 });
    expect(refreshes(fake.calls.pinax)).toEqual(['o/r', 'o/other']);
    expect(fake.calls.log).toContain(
      'pinax: first sync of o/other (rest_calls 30, graphql_points 12)',
    );
    await reads(github, 'o/other', 5);
    expect(refreshes(fake.calls.pinax)).toEqual(['o/r', 'o/other', 'o/r', 'o/other']);
  });

  it('reads a repository whose pinax call failed with gh for the rest of the run, one log line', async () => {
    const fake = fakes(world, world, async (args) => {
      if (args.includes('o/other')) throw new Error('no access');
      return pinaxAnswer(world, args);
    });
    const github = createSelectPinax(fake.options, fake.pinax);
    await reads(github, 'o/other', 5);
    await github.issue({ repo: 'o/other', number: 6 });
    await reads(github, 'o/other', 5);
    expect(fake.calls.gh).toEqual([
      'repos/o/other/issues/5',
      'repos/o/other/issues/6',
      'repos/o/other/issues/5',
    ]);
    expect(fake.calls.log.filter((l) => l.includes('not used'))).toEqual([
      'pinax not used for o/other: pinax refresh: no access',
    ]);
    expect(fake.calls.pinax.filter((a) => a.includes('o/other'))).toHaveLength(1);
    // the run's own repository still reads from pinax
    expect((await github.issue({ repo: 'o/r', number: 11 }))?.number).toBe(11);
    expect(fake.calls.pinax.some((a) => a[0] === 'show' && a.includes('o/r'))).toBe(true);
  });
});

describe('loop/main.mts with pinax on PATH', () => {
  const skill = path.resolve(__dirname, '../../../skills/delivery/deliver');
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'loop-pinax-'));
    for (const kind of ['gh', 'pinax']) {
      const script = path.join(__dirname, 'deliver/pinax-world.mts');
      writeFileSync(
        path.join(root, kind),
        `#!/bin/sh\nexec "${process.execPath}" "${script}" ${kind} "$@"\n`,
        { mode: 0o755 },
      );
    }
    execFileSync('git', ['init', '-q', path.join(root, 'repo')]);
    const origin = 'https://github.com/o/r.git';
    execFileSync('git', ['-C', path.join(root, 'repo'), 'remote', 'add', 'origin', origin]);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const loop = (
    name: string,
    copy: World,
    live: World,
    args: string[],
    version = '0.14.0',
    machine?: object,
  ) => {
    const dir = path.join(root, name);
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'pinax.json'), JSON.stringify(copy));
    writeFileSync(path.join(dir, 'gh.json'), JSON.stringify(live));
    if (machine) {
      mkdirSync(path.join(dir, 'gravionlabs'));
      writeFileSync(path.join(dir, 'gravionlabs', 'deliver.json'), JSON.stringify(machine));
    }
    const env = {
      ...process.env,
      PATH: `${root}${path.delimiter}${process.env.PATH}`,
      PINAX_FAKE_DIR: dir,
      PINAX_FAKE_VERSION: version,
      HOME: dir,
      XDG_CONFIG_HOME: dir,
      AGENT_EVENTS_DIR: path.join(dir, 'events'),
      DELIVER_STATE_DIR: path.join(dir, 'state'),
      DELIVER_LOOP_FAKES: '',
      DELIVER_APP_ID: '',
      GH_HOST: '',
    };
    const script = path.join(skill, 'scripts/loop/main.mts');
    const command = [script, 'M001', '--base', 'release/next', ...args];
    return new Promise<{ status: number; stdout: string; stderr: string }>((done) => {
      const options = { cwd: path.join(root, 'repo'), env };
      execFile(process.execPath, command, options, (error, stdout, stderr) =>
        done({ status: error ? Number(error.code) : 0, stdout, stderr }),
      );
    });
  };

  it('--dry-run prints the same lines with and without pinax', async () => {
    const withPinax = await loop('dry', fixture, fixture, ['--dry-run']);
    const without = await loop('dry-old', fixture, fixture, ['--dry-run'], '0.13.0');
    expect(withPinax.stderr).toContain('pinax: o/r as of');
    expect(without.stderr).toContain('pinax not used: 0.13.0 is older than 0.14.0');
    expect(withPinax.stdout).toContain('#12 waits: blocked by o/r#13');
    expect(withPinax.stdout).toBe(without.stdout);
  });

  it('exits 64 naming the machine config for an invalid trustedRepos', async () => {
    const run = await loop('trusted', fixture, fixture, ['--dry-run'], '0.14.0', {
      trustedRepos: 'acme/tools',
    });
    expect(run.status).toBe(64);
    expect(run.stderr).toContain(path.join(root, 'trusted', 'gravionlabs', 'deliver.json'));
    expect(run.stderr).toContain('trustedRepos');
  });

  it('does not start what the live read holds back and lists it as waiting with the live reason', async () => {
    const copy: World = {
      milestones: fixture.milestones,
      issues: [
        { number: 10, title: '[FEATURE] loop', labels: ['feature'], milestone: M },
        ...[11, 12, 13, 14, 15, 16].map((nr) => pbi(nr)),
      ],
    };
    const live: World = {
      milestones: copy.milestones,
      issues: [
        copy.issues[0] as Issue,
        pbi(11, completed),
        pbi(12, { blockers: [{ repo: 'o/other', number: 5 }] }),
        pbi(13, { body: 'Requires: o/other@M002 released' }),
        pbi(14, { labels: ['pbi'] }),
        pbi(15, { mark: 'changed' }),
        pbi(16),
        other(5),
      ],
    };
    const run = await loop('live', copy, live, []);

    // #16 passes the live check and starts; its flow then fails on the fake gh
    expect(run.stdout).toContain('#16 start: ');
    expect(run.stdout.match(/#\d+ start: /g)).toHaveLength(1);
    const waiting = run.stdout.slice(run.stdout.indexOf('waiting: 5')).trimEnd().split('\n');
    expect(waiting).toEqual([
      'waiting: 5',
      '  #11 closed',
      '  #12 blocked by o/other#5',
      '  #13 upstream o/other@M002 not released',
      '  #14 not ready',
      '  #15 not ready: changed since its acceptance',
    ]);
  });
});
