// `deliver-loop --objective <owner>/<repo>#<nr>` without `--dry-run`: one frontier over the repositories of the
// Objective (objective-run.mts). Each repository is cloned from DELIVER_REPOS_DIR; the fake tracker works the
// milestone of a unit from `repositories`.
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Scenario,
  type Span,
  fixture,
  git,
  lines,
  loop,
  repo,
  root,
} from './deliver/run-loop';
import { objective } from './deliver/objective-scenario';
import { type ProfileEvent, profileValidator } from '../../helpers/agent-events-profile.ts';

type Event = ProfileEvent & {
  run: string;
  seq: number;
  reason?: string;
  needsYou?: boolean;
  deliver: Record<string, unknown>;
};
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);

const overlap = (a: Span, b: Span) => a.at < b.end && b.at < a.end;
const implementer = (spans: Span[], id: number) => spans.find((s) => s.id === id && !s.review);

describe('deliver-loop --objective', () => {
  fixture();
  let reposDir: string;
  beforeAll(() => {
    // every repository of the Objective is a copy of the fixture origin, with the head of the fake pull requests
    git(repo, 'push', '--quiet', 'origin', 'abc123');
    reposDir = path.join(root, 'remotes');
    for (const name of ['app', 'lib', 'cli']) {
      mkdirSync(path.join(reposDir, 'x'), { recursive: true });
      execFileSync('git', [
        'clone',
        '--quiet',
        '--bare',
        path.join(root, 'origin.git'),
        path.join(reposDir, 'x', `${name}.git`),
      ]);
    }
  });
  const run = (
    scenario: Scenario,
    extra: {
      parallel?: number;
      args?: string[];
      env?: Record<string, string>;
    } = {},
  ) =>
    loop(
      { sessionMs: 0, ...scenario },
      {
        args: ['--objective', 'x/app#1', '--no-retro', ...(extra.args ?? [])],
        parallel: extra.parallel ?? 2,
        env: { DELIVER_REPOS_DIR: reposDir, ...extra.env },
      },
    );

  it('runs two independent issues of different repositories at once', async () => {
    const out = await run({
      ...objective({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] }),
      sessionMs: 400,
    });
    expect(out.status, out.stdout + out.stderr).toBe(0);
    const [a, b] = [implementer(out.spans, 11), implementer(out.spans, 21)];
    expect(a && b && overlap(a, b)).toBe(true);
    expect(out.merges.map((m) => m.pull).sort((a, b) => a - b)).toEqual([111, 121]);
    expect(out.calls.filter((c) => c === 'releasePull')).toHaveLength(2);
    // a section per repository, then the verdict
    expect(out.stdout).toMatch(
      /x\/app\n  merged \(1\):\n    #11 [\s\S]*x\/cli\n  merged \(0\):[\s\S]*x\/lib\n  merged \(1\):\n    #21 /,
    );
    expect(out.stdout.trim().split('\n').pop()).toBe('done');
    // a repository without a Feature has nothing to do
    expect(out.stdout).toMatch(/x\/cli \(no unit\)/);
  });

  it('runs the current Objective of a bare --objective and names it', async () => {
    const out = await loop(
      { sessionMs: 0, ...objective({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] }) },
      {
        args: ['--objective', '--no-retro'],
        parallel: 2,
        env: { DELIVER_REPOS_DIR: reposDir, FAKE_REPO: 'x/app' },
      },
    );
    expect(out.status, out.stdout + out.stderr).toBe(0);
    expect(out.stdout.split('\n')[0]).toBe('objective: x/app#1 (the only ready of 1 open)');
    expect(out.merges.map((m) => m.pull).sort((a, b) => a - b)).toEqual([111, 121]);
  });

  it('never runs more than maxSessions across repositories nor more than parallel in one', async () => {
    const out = await run(
      {
        ...objective({
          'x/app': [{ work: [14, 15] }],
          'x/lib': [{ work: [27, 28] }],
          'x/cli': [{ work: [34, 35] }],
        }),
        sessionMs: 300,
      },
      { parallel: 1, args: ['--max-sessions', '2'] },
    );
    expect(out.status, out.stdout + out.stderr).toBe(0);
    // the sessions running at the start of each one: the highest number at the same moment
    const peak = (spans: Span[]) =>
      Math.max(0, ...spans.map((s) => spans.filter((o) => o.at <= s.at && s.at < o.end).length));
    expect(peak(out.spans)).toBe(2);
    for (const tens of [1, 2, 3])
      expect(peak(out.spans.filter((s) => Math.floor(s.id / 10) === tens))).toBe(1);
  });

  it('starts a repository with an unreleased upstream milestone after the release, never before', async () => {
    const out = await run({
      ...objective({
        'x/app': [{ work: [12], body: 'Requires: x/lib@M001 released' }],
        'x/lib': [{ work: [22] }],
      }),
      releaseOnPull: ['x/lib'],
    });
    expect(out.status, out.stdout + out.stderr).toBe(0);
    expect(out.stdout).toContain('x/app M001: upstream x/lib@M001 not released, waits');
    const [upstream, dependent] = [implementer(out.spans, 22), implementer(out.spans, 12)];
    expect(dependent?.at).toBeGreaterThanOrEqual(upstream?.end ?? Number.POSITIVE_INFINITY);
    expect(out.merges.map((m) => m.pull)).toEqual([122, 112]);
  });

  describe('with a GitHub App', () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    let server: Server;
    let apiUrl = '';
    // a fake API: the installation id and the token name the repository; `x/lib` has no installation in `missing`
    let missing: string[] = [];
    beforeAll(async () => {
      server = createServer((req, res) => {
        let raw = '';
        req.on('data', (chunk) => {
          raw += chunk;
        });
        req.on('end', () => {
          const installation = /^\/repos\/(.+)\/installation$/.exec(req.url ?? '')?.[1];
          res.setHeader('Content-Type', 'application/json');
          if (installation) {
            res.statusCode = missing.includes(installation) ? 404 : 200;
            res.end(JSON.stringify({ id: 77 }));
            return;
          }
          const name = (JSON.parse(raw) as { repositories: string[] }).repositories[0];
          res.end(
            JSON.stringify({
              token: `token-of-${name}`,
              expires_at: new Date(Date.now() + 3_600_000).toISOString(),
            }),
          );
        });
      });
      await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
      apiUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    });
    afterAll(() => {
      server.close();
    });
    const withApp = () => {
      const keyFile = path.join(root, 'app-key.pem');
      writeFileSync(keyFile, privateKey);
      return run(objective({ 'x/app': [{ work: [16] }], 'x/lib': [{ work: [29] }] }), {
        env: {
          DELIVER_APP_ID: '4242',
          DELIVER_APP_KEY_FILE: keyFile,
          DELIVER_APP_KEY_COMMAND: '',
          DELIVER_APP_API_URL: apiUrl,
        },
      });
    };

    it('gives each session the token of its repository and nothing to mint one', async () => {
      missing = [];
      const out = await withApp();
      expect(out.status, out.stdout + out.stderr).toBe(0);
      expect(Object.fromEntries(out.sessions.map((s) => [s.id, s.ghToken]))).toEqual({
        16: 'token-of-app',
        29: 'token-of-lib',
      });
      for (const session of out.sessions) {
        expect(session.mintingVariables).toEqual([]);
        expect(session.hasSessionTokenVariable).toBe(false);
      }
    });

    it('makes a failed mint a needs-you of that repository only', async () => {
      missing = ['x/lib'];
      const out = await withApp();
      expect(out.status, out.stdout + out.stderr).toBe(2);
      expect(out.sessions.map((s) => s.id)).toEqual([16]);
      expect(out.merges.map((m) => m.pull)).toEqual([116]);
      const needsYou = out.stdout.slice(out.stdout.lastIndexOf('needs you ('));
      expect(needsYou).toContain(
        'x/lib: clone failed: GitHub GET /repos/x/lib/installation: HTTP 404',
      );
      expect(needsYou).not.toContain('x/app');
    });
  });

  it('holds back only the dependents of a repository that waits for a person', async () => {
    const out = await run({
      ...objective({
        'x/app': [{ work: [13], body: 'Requires: x/lib@M001 released' }],
        'x/lib': [{ work: [23] }],
        'x/cli': [{ work: [33] }],
      }),
      // the release of x/lib waits for its release test: a person tests it and merges the release pull request
      releaseTests: [90],
    });
    expect(out.status, out.stdout + out.stderr).toBe(3);
    expect(out.merges.map((m) => m.pull).sort((a, b) => a - b)).toEqual([123, 133]);
    expect(implementer(out.spans, 13)).toBeUndefined();
    expect(out.stdout).toMatch(
      /x\/app\n[\s\S]*?waiting \(1\):\n    M001: upstream x\/lib@M001 not released\n[\s\S]*?needs you \(1\):\n    M001: upstream/,
    );
    expect(out.stdout).toMatch(/x\/lib\n[\s\S]*needs you \(1\):\n    M001: #90/);
    expect(out.stdout.trim().split('\n').pop()).toBe('needs you: nothing else can start');
  });

  it('works an item added during the run and skips a deferred Feature', async () => {
    const out = await run(
      {
        ...objective(
          { 'x/lib': [{ work: [24] }, { work: [25], labels: ['deferred'] }] },
          { 'x/lib': [{ number: 26, title: '[PBI] feat: added later', addedAfter: 24 }] },
        ),
      },
      { parallel: 1 },
    );
    expect(out.status, out.stdout + out.stderr).toBe(0);
    expect(out.merges.map((m) => m.pull)).toEqual([124, 126]);
    expect(implementer(out.spans, 25)).toBeUndefined();
  });

  it('stops every repository with one stop file and resumes each where it stopped', async () => {
    const scenario = objective({
      'x/app': [{ work: [41] }],
      'x/lib': [{ work: [42] }],
      'x/cli': [{ work: [43] }],
    });
    let stopped = false;
    // x/cli merges its issue, x/app hangs in its review, x/lib hangs in its implementer session
    const first = await loop(
      { sessionMs: 0, ...scenario, hangsOn: ['review:41', '42'] },
      {
        args: ['--objective', 'x/app#1', '--no-retro', '--max-sessions', '3'],
        env: { DELIVER_REPOS_DIR: reposDir },
        whenStdout: (stdout) => {
          const file = /stop file: (.+)/.exec(stdout)?.[1];
          const hanging = stdout.match(/\[x\/(app|lib)\] {3}working/g)?.length ?? 0;
          if (stopped || !file || hanging < 2 || !stdout.includes('#43 merged:')) return;
          stopped = true;
          writeFileSync(file, '');
        },
      },
    );
    expect(first.status, first.stdout + first.stderr).toBe(130);
    expect(first.merges.map((m) => m.pull)).toEqual([143]);
    // no session of the run is alive
    for (const { pid } of first.spans) expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
    // a stopped item is handed to nobody: no label is written
    expect(first.stages.filter((s) => s.stage !== null)).toEqual([]);

    const second = await loop(
      { sessionMs: 0, ...scenario },
      {
        args: ['--objective', 'x/app#1', '--no-retro', '--max-sessions', '3'],
        env: { DELIVER_REPOS_DIR: reposDir },
        resume: first.dir,
      },
    );
    expect(second.status, second.stdout + second.stderr).toBe(0);
    expect(second.merges.map((m) => m.pull).sort()).toEqual([141, 142, 143]);
    // both runs together: #41 was built once, #43 is not touched again, #42 got one new implementer session
    const started = (review: boolean) =>
      second.spans
        .filter((s) => s.review === review)
        .map((s) => s.id)
        .sort();
    expect(started(false)).toEqual([41, 42, 42, 43]);
    expect(started(true)).toEqual([41, 41, 42, 43]);
    // every repository syncs its labels in both runs
    expect(second.calls.filter((c) => c === 'syncStageLabels')).toHaveLength(6);
  });

  it('runs the leaf flow in every repository', async () => {
    const repositories = () => objective({ 'x/app': [{ work: [18] }], 'x/lib': [{ work: [28] }] });
    const workers = (events: unknown[]) =>
      (events as Event[]).flatMap((e) => (e.type === 'deliver.worker' ? [e.deliver['repo']] : []));
    const leaf = await run(repositories());
    expect(leaf.status, leaf.stdout + leaf.stderr).toBe(0);
    expect(workers(leaf.events).sort()).toEqual(['x/app', 'x/app', 'x/lib', 'x/lib']);
  });

  it('writes one run folder and one events run for two repositories', async () => {
    const out = await run(
      objective({
        'x/app': [{ work: [16], body: 'Requires: x/lib@M001 released' }],
        'x/lib': [{ work: [16] }],
      }),
    );
    // nothing releases x/lib: x/app waits for it
    expect(out.status, out.stdout + out.stderr).toBe(3);
    const events = out.events as unknown as Event[];
    profile.expectRun(events);
    const dir = path.join(path.dirname(out.eventsFile), 'deliver');
    const folder = path.join(dir, readdirSync(dir)[0]!);
    expect(lines<{ issue?: number }>(path.join(folder, 'x/lib/results.jsonl'))[0]).toMatchObject({
      issue: 16,
      outcome: 'merged',
    });
    // one run: gapless, one start that names the Objective, one end
    expect(events.map((e) => [e.run, e.seq])).toEqual(
      events.map((_, i) => [events[0]!.run, i + 1]),
    );
    expect(events[0]).toMatchObject({
      type: 'run.started',
      deliver: { objective: 'x/app#1' },
      subject: { id: 'x/app#1', title: '[Objective] o' },
    });
    expect(events.filter((e) => e.type.startsWith('run.')).map((e) => e.type)).toEqual([
      'run.started',
      'run.finished',
    ]);
    for (const event of events) expect(event.deliver).toMatchObject({ objective: 'x/app#1' });
    for (const event of events.filter((e) => !e.type.startsWith('run.')))
      expect(event.deliver).toHaveProperty('repo', expect.stringMatching(/^x\//));
    expect(events.find((e) => e.type === 'task.started')).toMatchObject({
      task: 'x/lib:issue-16',
      deliver: { repo: 'x/lib' },
    });
    expect(events.find((e) => e.type === 'deliver.merged')).toMatchObject({
      deliver: { repo: 'x/lib', issue: 16 },
    });
    const waits = events.filter((e) => e.reason === 'deliver.waiting-upstream');
    expect(waits.map((e) => e.needsYou)).toEqual([false, true]);
    expect(waits[1]).toMatchObject({
      type: 'attention',
      text: 'x/app M001: upstream x/lib@M001 not released',
      deliver: { objective: 'x/app#1', repo: 'x/app' },
    });
  });

  it('reports an Objective with only deferred Features open as partly released', async () => {
    const out = await run(objective({ 'x/lib': [{ work: [29], labels: ['deferred'] }] }));
    expect(out.status, out.stdout + out.stderr).toBe(0);
    expect(out.stdout).toMatch(/x\/lib\n[\s\S]*?deferred \(1\):\n    #101 \[Feature\] f\n/);
    expect(out.stdout.trim().split('\n').pop()).toBe('partly released');
    expect(out.events.at(-1)).toMatchObject({
      type: 'run.finished',
      outcome: 'succeeded',
      text: expect.stringMatching(/^partly released:/),
    });
  });
});
