// `scripts/loop/main.mts` as a process (#1771): the fake world of `deliver/loop-fakes.mts` (DELIVER_LOOP_FAKES) and
// the fake `claude` of `deliver/loop-claude.mjs` on PATH.
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { getEventListeners } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Ajv from 'ajv/dist/2020';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { stoppable } from '../../../skills/delivery/deliver/scripts/loop/main.mts';

const skill = path.resolve(__dirname, '../../../skills/delivery/deliver');
const mainScript = path.join(skill, 'scripts/loop/main.mts');
const loopScript = path.join(skill, 'scripts/deliver-loop.mts');
const fakes = path.join(__dirname, 'deliver/loop-fakes.mts');
const validate = new Ajv({ allErrors: true, strict: false }).compile(
  JSON.parse(readFileSync(path.join(skill, 'schema/deliver-profile-3.schema.json'), 'utf8')),
);

type Event = Record<string, unknown> & {
  type: string;
  task?: string;
  step?: { name: string };
  deliver?: Record<string, unknown>;
};
type Outcome = {
  status: number | null;
  stdout: string;
  stderr: string;
  dir: string;
  events: Event[];
  calls: Record<string, unknown>[];
  sessions: {
    issue: number;
    kind: string;
    n: number;
    /** The `--base` of a worker command. */
    base?: string;
    start: number;
    end: number;
  }[];
};

let root: string;
let bin: string;
let count = 0;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'loop-main-'));
  bin = path.join(root, 'bin');
  mkdirSync(bin);
  const claude = path.join(bin, 'claude');
  writeFileSync(
    claude,
    `#!/bin/sh\nexec "${process.execPath}" "${path.join(__dirname, 'deliver/loop-claude.mjs')}" "$@"\n`,
  );
  chmodSync(claude, 0o755);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const jsonl = <T>(file: string): T[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as T)
    : [];

const issue = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `[PBI] feat(x): thing ${number}`,
  labels: ['pbi', 'ready'],
  ready: true,
  ...extra,
});

function loop(
  world: Record<string, unknown>,
  args: string[],
  options: {
    plan?: Record<number, { work?: string[]; review?: string[] }>;
    machine?: Record<string, unknown>;
    config?: Record<string, unknown>;
    /** The script to start: `loop/main.mts` unless a case starts `deliver-loop.mts` (#1772). */
    script?: string;
    env?: Record<string, string>;
    /** Called once the loop runs: it awaits its moment and sends SIGTERM through `stop`. */
    stopWhen?: (dir: string, stop: () => void) => Promise<void>;
  } = {},
): Promise<Outcome> {
  const dir = path.join(root, `case-${++count}`);
  const repo = path.join(dir, 'repo');
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q', repo]);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/o/r.git']);
  if (options.config) {
    mkdirSync(path.join(repo, '.agents'));
    writeFileSync(path.join(repo, '.agents/config.json'), JSON.stringify(options.config));
  }
  writeFileSync(path.join(dir, 'world.json'), JSON.stringify(world));
  writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(options.plan ?? {}));
  if (options.machine) {
    mkdirSync(path.join(dir, 'config/gravionlabs'), { recursive: true });
    writeFileSync(
      path.join(dir, 'config/gravionlabs/deliver.json'),
      JSON.stringify(options.machine),
    );
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    FAKE_DIR: dir,
    DELIVER_LOOP_FAKES: fakes,
    HOME: dir,
    XDG_CONFIG_HOME: path.join(dir, 'config'),
    AGENT_EVENTS_DIR: path.join(dir, 'events'),
    DELIVER_STATE_DIR: path.join(dir, 'state'),
    // no GitHub App of the machine that runs the tests
    DELIVER_APP_ID: '',
    DELIVER_APP_KEY_FILE: '',
    DELIVER_APP_KEY_COMMAND: '',
    DELIVER_APP_API_URL: '',
    ...options.env,
  };
  return new Promise((done) => {
    const child = spawn(process.execPath, [options.script ?? mainScript, ...args], {
      cwd: repo,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    void options.stopWhen?.(dir, () => child.kill('SIGTERM'));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (status) => {
      const events = existsSync(path.join(dir, 'events'))
        ? readdirSync(path.join(dir, 'events'))
            .filter((f) => f.endsWith('.jsonl'))
            .flatMap((f) => jsonl<Event>(path.join(dir, 'events', f)))
        : [];
      done({
        status,
        stdout,
        stderr,
        dir,
        events,
        calls: jsonl(path.join(dir, 'calls.jsonl')),
        sessions: jsonl(path.join(dir, 'sessions.jsonl')),
      });
    });
  });
}

const lastLines = (stdout: string, n: number) => stdout.trimEnd().split('\n').slice(-n);
/** The first session of an issue. */
const first = (o: Outcome, nr: number) =>
  [...o.sessions].sort((a, b) => a.start - b.start).find((s) => s.issue === nr)!;
const steps = (o: Outcome, type: string, task: string) =>
  o.events.filter((e) => e.type === type && e.task === task).map((e) => e.step?.name);

describe('loop/main.mts', () => {
  it('delivers a blocked issue after its blocker merged, reports each step and validates every event', async () => {
    const o = await loop(
      {
        branches: ['release/next'],
        issues: [issue(12), issue(13, { blockers: [{ repo: 'o/r', number: 12 }] })],
      },
      ['12', '13'],
      { plan: { 12: { review: ['changes', 'approve'] } } },
    );
    expect(o.stderr).toBe('');
    expect(o.status).toBe(0);
    expect(lastLines(o.stdout, 5)).toEqual([
      'merged: 2',
      '  #12 pull request #100',
      '  #13 pull request #101',
      'needs you: none',
      'waiting: none',
    ]);
    // the console (#1772): no colour without a terminal, status lines with the time, the progress bar, the live lines
    // of each session and its result
    expect(o.stdout).not.toContain('\x1b[');
    const status = o.stdout
      .split('\n')
      .flatMap((line) => /^\d\d:\d\d:\d\d (#12 .*)$/.exec(line)?.[1] ?? []);
    expect(status).toEqual(
      expect.arrayContaining([
        '#12 start: [PBI] feat(x): thing 12 (2 open)',
        '#12 work-1: pr https://github.test/pull',
        '#12 review-1: changes (1 findings, 0 unmet)',
        '#12 review-2: approve',
        expect.stringMatching(/^#12 merged: \S+/),
      ]),
    );
    expect(o.stdout).toContain('#13 waits for #12: blocked by #12');
    expect(o.stdout).toMatch(/^\[█+░*\] 1 of 2$/m);
    expect(o.stdout).toMatch(/^\[█+\] 2 of 2$/m);
    expect(o.stdout).toContain('  #12 work of #12\n');
    expect(o.stdout).toContain('  #12 · Bash npm test\n');
    // #13 starts only after #12 merged and closed
    const merges = o.calls.filter((c) => c.call === 'merge');
    expect(merges.map((m) => m.number)).toEqual([100, 101]);
    const first13 = o.sessions.find((s) => s.issue === 13)!;
    expect(first13.start).toBeGreaterThanOrEqual(merges[0]!.at as number);
    expect(merges.every((m) => m.method === 'squash')).toBe(true);
    expect(steps(o, 'step.started', 'issue-12')).toEqual([
      'work-1',
      'review-1',
      'work-2',
      'review-2',
      'merge',
    ]);
    const causes = o.events
      .filter(
        (e) =>
          e.type === 'step.started' && e.task === 'issue-12' && e.step?.name.startsWith('work'),
      )
      .map((e) => e.deliver?.cause);
    expect(causes).toEqual(['new', 'review']);
    const verdicts = o.events
      .filter(
        (e) =>
          e.type === 'step.finished' && e.task === 'issue-12' && e.step?.name.startsWith('review'),
      )
      .map((e) => e.deliver);
    // each verdict names the commit it is for
    expect(verdicts).toEqual([
      { verdict: 'changes', head: expect.stringMatching(/^[0-9a-f]{40}$/) },
      { verdict: 'approve', head: expect.stringMatching(/^[0-9a-f]{40}$/) },
    ]);
    expect(o.events.filter((e) => e.type === 'deliver.worker')).toHaveLength(6);
    expect(o.events.filter((e) => e.type === 'deliver.session')).toHaveLength(6);
    const ends = o.events.filter((e) => e.type === 'task.finished').map((e) => e.deliver);
    expect(ends).toEqual([
      { end: 'merged', pull: 100, gh: expect.anything() },
      { end: 'merged', pull: 101, gh: expect.anything() },
    ]);
    // the gh calls of each issue are counted in its own async context; the run counts those of the selection too
    type Counts = { calls: number; notModified: number; limitWaits: number };
    const [gh12, gh13] = ends.map((d) => d?.gh as Counts);
    expect(gh12!.calls).toBeGreaterThan(gh13!.calls);
    expect(gh13!.calls).toBeGreaterThan(0);
    expect(o.events[0]).toMatchObject({
      type: 'run.started',
      profiles: ['deliver@3'],
    });
    expect(o.events.at(-1)).toMatchObject({
      type: 'run.finished',
      outcome: 'succeeded',
    });
    const total = (o.events.at(-1)!.deliver as { gh: Counts }).gh;
    expect(total.calls).toBeGreaterThan(gh12!.calls + gh13!.calls);
    // per route, the fake counting each method as one; an event of a run before #1800 has no byRoute
    expect(total).toMatchObject({ byRoute: { merge: { calls: 2 } } });
    expect(ends[0]!.gh).toMatchObject({ byRoute: { merge: { calls: 1 } } });
    expect(o.stdout).toContain('top gh routes:');
    const older = structuredClone(o.events.at(-1)!);
    delete (older.deliver!.gh as { byRoute?: unknown }).byRoute;
    expect(validate(older)).toBe(true);
    const invalid = o.events.filter((e) => !validate(e));
    expect(invalid).toEqual([]);
  });

  it('holds sessions to the machine slots of the old name machineSessions and merges one at a time', async () => {
    const o = await loop(
      {
        branches: [],
        defaultBranch: 'main',
        mergeMs: 150,
        issues: [issue(12), issue(13)],
      },
      ['12', '13'],
      { machine: { machineSessions: 1 } },
    );
    expect(o.status).toBe(0);
    const spans = [...o.sessions].sort((a, b) => a.start - b.start);
    for (let i = 1; i < spans.length; i++)
      expect(spans[i]!.start).toBeGreaterThanOrEqual(spans[i - 1]!.end);
    const merges = o.calls
      .filter((c) => c.call === 'merge-start' || c.call === 'merge')
      .map((c) => c.call);
    expect(merges).toEqual(['merge-start', 'merge', 'merge-start', 'merge']);
    // into the default branch: merge commits
    expect(o.calls.filter((c) => c.call === 'merge').every((c) => c.method === 'merge')).toBe(true);
  });

  it('runs sessions at once up to sessions of the machine config, and still merges one at a time', async () => {
    const o = await loop(
      { branches: [], mergeMs: 300, issues: [issue(12), issue(13)] },
      ['12', '13'],
      // both workers wait for each other: a slow runner cannot end the first before the second starts
      { machine: { sessions: 2 }, env: { FAKE_MEET: '2' } },
    );
    expect(o.status).toBe(0);
    const [a, b] = o.sessions.filter((s) => s.kind === 'work');
    expect(Math.max(a!.start, b!.start)).toBeLessThan(Math.min(a!.end, b!.end));
    const merges = o.calls
      .filter((c) => c.call === 'merge-start' || c.call === 'merge')
      .map((c) => c.call);
    expect(merges).toEqual(['merge-start', 'merge', 'merge-start', 'merge']);
  });

  it('does not start an issue whose Touches: overlap one still working or reviewing; one without the line runs as today (#1805)', async () => {
    const o = await loop(
      {
        branches: [],
        issues: [
          issue(12, { body: 'Touches: src/greet.mjs' }),
          issue(13, { body: 'Touches: `src/`, docs/x.md' }),
          issue(14),
        ],
      },
      ['12', '13', '14'],
    );
    expect(o.status).toBe(0);
    expect(o.stdout).toContain('#13 waits for #12: touches the files of #12');
    const at = (call: string) =>
      o.calls.find((c) => c.call === call && c.issue === 12)!.at as number;
    // 13 waits through 12's work and its review
    const approved12 = o.sessions.find((s) => s.issue === 12 && s.kind === 'review')!;
    expect(first(o, 13).start).toBeGreaterThanOrEqual(approved12.end);
    expect(first(o, 14).start).toBeLessThan(at('close'));
    expect(o.stdout.indexOf('#14 start:')).toBeLessThan(o.stdout.indexOf('#13 start:'));
  });

  it('starts an overlapping issue stacked on the branch of an approved one and merges it after it (ADR 0030)', async () => {
    const o = await loop(
      {
        branches: [],
        // 12's merge takes a moment: 13's worker starts before it ends
        mergeMs: 400,
        issues: [issue(12, { body: 'Touches: src/a.mjs' }), issue(13, { body: 'Touches: src/' })],
      },
      ['12', '13'],
    );
    expect(o.stderr).toBe('');
    expect(o.status).toBe(0);
    expect(o.stdout).toContain('#13 start: [PBI] feat(x): thing 13 stacked on #12 (feat/12-thing)');
    const approved12 = o.sessions.find((s) => s.issue === 12 && s.kind === 'review')!;
    const merges = o.calls.filter((c) => c.call === 'merge');
    expect(first(o, 13)).toMatchObject({ kind: 'work', base: 'feat/12-thing' });
    expect(first(o, 13).start).toBeGreaterThanOrEqual(approved12.end);
    expect(first(o, 13).start).toBeLessThan(merges[0]!.at as number);
    // 13 is retargeted after 12 merged, gets the base merged in and merges into the run's base
    expect(merges.map((m) => [m.number, m.base])).toEqual([
      [100, 'main'],
      [101, 'main'],
    ]);
    const retarget = o.calls.find((c) => c.call === 'retarget')!;
    expect(retarget).toMatchObject({ number: 101, base: 'main' });
    expect(retarget.at).toBeGreaterThanOrEqual(merges[0]!.at as number);
    expect(o.calls.some((c) => c.call === 'mergeBase' && c.issue === 13)).toBe(true);
    expect(o.events.filter((e) => !validate(e))).toEqual([]);
  });

  it('sends a stacked issue back to waiting when its predecessor needs you; exit 2', async () => {
    const o = await loop(
      {
        branches: [],
        issues: [
          issue(12, { body: 'Touches: src/a.mjs', merge: 'refuse' }),
          issue(13, { body: 'Touches: src/a.mjs' }),
        ],
      },
      ['12', '13'],
    );
    expect(o.status).toBe(2);
    expect(o.stdout).toContain('stacked on #12 (feat/12-thing)');
    expect(lastLines(o.stdout, 5)).toEqual([
      'merged: none',
      'needs you: 1',
      '  #12 no merge of #100 within 60 minutes after its last change',
      'waiting: 1',
      '  #13 stacked on #12, which needs you',
    ]);
    // no merge and no needs you for 13: its pull request stays open into 12's branch
    expect(o.calls.filter((c) => c.call === 'merge')).toEqual([]);
    expect(o.calls.some((c) => c.call === 'addLabel' && c.issue === 13)).toBe(false);
    expect(o.events.filter((e) => !validate(e))).toEqual([]);
  });

  it('merges a chain 12 <- 13 <- 14 in order; 14 stacks on 13 only after 13 is approved', async () => {
    const o = await loop(
      {
        branches: [],
        mergeMs: 250,
        issues: [
          issue(12, { body: 'Touches: src/a.mjs' }),
          issue(13, { body: 'Touches: src/a.mjs, src/b.mjs' }),
          issue(14, { body: 'Touches: src/' }),
        ],
      },
      ['12', '13', '14'],
    );
    expect(o.status).toBe(0);
    expect(o.stdout).toContain('#14 start: [PBI] feat(x): thing 14 stacked on #13 (feat/13-thing)');
    const approved13 = o.sessions.find((s) => s.issue === 13 && s.kind === 'review')!;
    expect(first(o, 14)).toMatchObject({ base: 'feat/13-thing' });
    expect(first(o, 14).start).toBeGreaterThanOrEqual(approved13.end);
    const merges = o.calls.filter((c) => c.call === 'merge');
    expect(merges.map((m) => [m.number, m.base])).toEqual([
      [100, 'main'],
      [101, 'main'],
      [102, 'main'],
    ]);
  });

  it('holds an issue that overlaps two running issues of no one stack', async () => {
    const o = await loop(
      {
        branches: [],
        issues: [
          issue(12, { body: 'Touches: src/a.mjs' }),
          issue(13, { body: 'Touches: src/b.mjs' }),
          issue(14, { body: 'Touches: src/a.mjs, src/b.mjs' }),
        ],
      },
      ['12', '13', '14'],
    );
    expect(o.status).toBe(0);
    expect(o.stdout).toContain('#14 waits for #12: touches the files of #12');
    const firstMerge = Math.min(
      ...o.calls.filter((c) => c.call === 'merge').map((c) => c.at as number),
    );
    expect(first(o, 14).start).toBeGreaterThanOrEqual(firstMerge);
  });

  it('runs two issues at once that share only a docs file in Touches: (#1885)', async () => {
    const o = await loop(
      {
        branches: [],
        issues: [
          issue(12, { body: 'Touches: src/a.mjs, docs/x.md' }),
          issue(13, { body: 'Touches: src/b.mjs, docs/x.md' }),
        ],
      },
      ['12', '13'],
    );
    expect(o.status).toBe(0);
    expect(o.stdout).not.toContain('touches the files of');
    const close12 = o.calls.find((c) => c.call === 'close' && c.issue === 12)!.at as number;
    const first13 = Math.min(...o.sessions.filter((s) => s.issue === 13).map((s) => s.start));
    expect(first13).toBeLessThan(close12);
  });

  it('--dry-run prints start or the reason of each issue of a milestone and its Features, and starts nothing', async () => {
    const o = await loop(
      {
        milestones: [{ number: 1, title: 'M001 Topic' }],
        others: [{ repo: 'x/up', number: 9, title: 'upstream', state: 'open' }],
        issues: [
          issue(12, { milestone: 'M001' }),
          issue(13, { milestone: 'M001', ready: 'changed' }),
          issue(14, {
            milestone: 'M001',
            labels: ['pbi', 'ready', 'interactive'],
          }),
          {
            number: 3,
            title: '[Feature] f',
            labels: ['feature'],
            milestone: 'M001',
            body: 'Requires: o/r#7',
          },
          issue(15, { parent: 3 }),
          issue(16, { blockers: [{ repo: 'x/up', number: 9 }] }),
          { number: 7, title: '[Feature] upstream', labels: ['feature'] },
        ],
      },
      ['M001', '16', '--dry-run'],
      // started as deliver-loop.mts (#1772); every key below deliver but base is ignored without a warning, a wrong
      // type of an old key too
      {
        script: loopScript,
        config: {
          deliver: {
            base: 'develop',
            mergeProtected: 'yes',
            parallel: 9,
            requireReady: 1,
            protectedPaths: 'x',
            tracker: 2,
          },
        },
      },
    );
    expect(o.stderr).toBe('');
    expect(o.status).toBe(0);
    expect(o.stdout.trimEnd().split('\n')).toEqual([
      // without app settings the run says once that it reads with the login (#1825)
      'gh: no GitHub App is set up (DELIVER_APP_ID): reads with the login',
      'base: develop',
      '#12 start  [PBI] feat(x): thing 12',
      '#13 waits: not ready: changed since its acceptance  [PBI] feat(x): thing 13',
      '#14 waits: label interactive  [PBI] feat(x): thing 14',
      '#15 waits: upstream o/r#7 not released  [PBI] feat(x): thing 15',
      '#16 waits: blocked by x/up#9  [PBI] feat(x): thing 16',
    ]);
    expect(o.sessions).toEqual([]);
    expect(o.events).toEqual([]);
  });

  it('--dry-run prints where an overlapping issue would stack and which waits', async () => {
    const o = await loop(
      {
        issues: [
          issue(12, { body: 'Touches: src/a.mjs' }),
          issue(13, { body: 'Touches: src/b.mjs' }),
          issue(14, { body: 'Touches: src/a.mjs, src/b.mjs' }),
          issue(15, { body: 'Touches: src/a.mjs' }),
        ],
      },
      ['12', '13', '14', '15', '--dry-run'],
    );
    expect(o.status).toBe(0);
    expect(o.stdout.trimEnd().split('\n').slice(-4)).toEqual([
      '#12 start  [PBI] feat(x): thing 12',
      '#13 start  [PBI] feat(x): thing 13',
      '#14 waits: touches the files of #12  [PBI] feat(x): thing 14',
      '#15 start stacked on #12  [PBI] feat(x): thing 15',
    ]);
  });

  it('ends with exit 2: a question needs the owner and is not started again, a waiting issue names its blocker', async () => {
    const o = await loop({ issues: [issue(12), issue(13, { ready: undefined })] }, ['12', '13'], {
      plan: { 12: { work: ['question'] } },
    });
    expect(o.status).toBe(2);
    expect(lastLines(o.stdout, 5)).toEqual([
      'merged: none',
      'needs you: 1',
      '  #12 the worker asks: which colour?',
      'waiting: 1',
      '  #13 not ready',
    ]);
    expect(o.sessions.filter((s) => s.issue === 12)).toHaveLength(1);
    expect(o.calls).toContainEqual(
      expect.objectContaining({
        call: 'addLabel',
        issue: 12,
        label: 'agent:handover',
      }),
    );
    expect(o.events.find((e) => e.type === 'attention')).toMatchObject({
      reason: 'deliver.needs-you',
      needsYou: true,
    });
    expect(o.events.find((e) => e.type === 'task.finished')?.deliver).toMatchObject({
      end: 'needs you',
      reason: 'the worker asks: which colour?',
    });
  });

  it('reads with the token of the GitHub App and leaves neither it nor the key in the output, the log or the events (#1825)', async () => {
    const token = 'ghs_runToken0123456789abcdef';
    const pem = String(
      generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
        type: 'pkcs1',
        format: 'pem',
      }),
    );
    const keyFile = path.join(root, `app-${++count}.pem`);
    writeFileSync(keyFile, pem);
    const server = createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify(
          request.url?.endsWith('/installation')
            ? { id: 5, permissions: { issues: 'write', metadata: 'read' } }
            : { token, expires_at: '2099-01-01T00:00:00Z' },
        ),
      );
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const app = { DELIVER_APP_ID: '9', DELIVER_APP_KEY_FILE: keyFile };
    try {
      const o = await loop({ issues: [issue(13, { ready: undefined })] }, ['13'], {
        env: { ...app, DELIVER_APP_API_URL: `http://127.0.0.1:${port}` },
      });
      expect(o.status).toBe(2);
      expect(o.stdout.split('\n')[0]).toBe(
        'gh: reads o/r with the installation token of the GitHub App 9',
      );
      const files = readdirSync(o.dir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => readFileSync(path.join(f.parentPath, f.name), 'utf8'));
      const keyLine = pem.split('\n')[1]!;
      for (const text of [o.stdout, o.stderr, ...files]) {
        expect(text).not.toContain(token);
        expect(text).not.toContain(keyLine);
      }
      expect(files.some((text) => text.includes('"run.finished"'))).toBe(true);
    } finally {
      server.close();
    }
    // a key that cannot be read: one line, and the run reads with the login
    const unreadable = await loop({ issues: [issue(12)] }, ['12', '--dry-run'], {
      env: { ...app, DELIVER_APP_KEY_FILE: path.join(root, 'missing.pem') },
    });
    expect(unreadable.stdout.split('\n').slice(0, 2)).toEqual([
      'gh: no GitHub App token (the app key cannot be read or signed with): reads with the login',
      'base: main',
    ]);
  });

  it('ends the run with exit 1 after three sessions in a row without a result', async () => {
    const o = await loop({ issues: [issue(12)] }, ['12'], {
      plan: { 12: { work: ['none'] } },
    });
    expect(o.status).toBe(1);
    expect(o.stdout).toContain('failed: 3 sessions in a row ended without a result');
    expect(o.sessions).toHaveLength(3);
    const causes = o.events
      .filter((e) => e.type === 'step.started' && e.step?.name.startsWith('work'))
      .map((e) => e.deliver?.cause);
    expect(causes).toEqual(['new', 'no-result', 'no-result']);
    expect(o.events.at(-1)).toMatchObject({
      type: 'run.finished',
      outcome: 'failed',
    });
  });

  it('stops on SIGTERM with exit 130 and leaves no session and no slot lock behind', async () => {
    const o = await loop({ issues: [issue(12)] }, ['12'], {
      plan: { 12: { work: ['hang'] } },
      stopWhen: async (dir, stop) => {
        // timeout: the loop starts the session after its first reads, well within the test's own 30 s
        await vi.waitFor(() => expect(existsSync(path.join(dir, 'hanging'))).toBe(true), {
          timeout: 10_000,
        });
        stop();
      },
    });
    expect(o.status).toBe(130);
    const pid = Number(readFileSync(path.join(o.dir, 'hanging'), 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow();
    const slots = path.join(o.dir, 'events/slots');
    expect(existsSync(slots) ? readdirSync(slots) : []).toEqual([]);
    expect(o.events.find((e) => e.type === 'task.finished')).toMatchObject({
      outcome: 'cancelled',
    });
  });

  it.each([
    [['--milestone', 'M001'], '--milestone is gone: give the milestone as an argument'],
    [['12', '--issues=12,13'], '--issues is gone: give the issues as arguments'],
    [['--parallel', '2', '12'], '--parallel is gone: set "sessions" in the machine config'],
    [['--objective'], '--objective is gone with the old loop'],
  ])(
    'deliver-loop.mts ends an old flag %j with exit 64 and names what replaces it',
    async (args, text) => {
      const o = await loop({ issues: [issue(12)] }, args, {
        script: loopScript,
      });
      expect(o.status).toBe(64);
      expect(o.stderr).toContain(`deliver-loop: ${text}`);
      expect(o.stderr).toContain('usage: deliver-loop');
      expect(o.calls).toEqual([]);
    },
  );

  it.each([[['abc']], [['12', '--bogus']], [[]]])(
    'refuses the arguments %j with exit 64',
    async (args) => {
      const o = await loop({ issues: [] }, args);
      expect(o.status).toBe(64);
      expect(o.stderr).toContain('usage: deliver-loop');
    },
  );
});

describe('realClock (#1772)', () => {
  it('keeps the process alive while it sleeps, as when every issue waits for its checks', () => {
    // a process of its own: only an empty event loop shows the difference
    const out = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { realClock } = await import(${JSON.stringify(pathToFileURL(path.join(skill, 'scripts/loop/issue.mts')).href)});
         realClock.sleep(200).then(() => console.log('woke'));`,
      ],
      { encoding: 'utf8' },
    );
    expect(out.trim()).toBe('woke');
  });
});

describe('stoppable (#1772)', () => {
  const clock = { now: () => 0, sleep: () => Promise.resolve() };

  it('leaves no listener on the run signal after a sleep, however many there were', async () => {
    const controller = new AbortController();
    const stopping = stoppable(clock, controller.signal);
    for (let i = 0; i < 20; i++) await stopping.sleep(20_000);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
  });

  it('ends a sleep with stopped when the run is stopped, and then leaves no listener', async () => {
    const controller = new AbortController();
    const stopping = stoppable({ ...clock, sleep: () => new Promise(() => {}) }, controller.signal);
    const sleeping = stopping.sleep(20_000);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1);
    controller.abort();
    await expect(sleeping).rejects.toThrow('stopped');
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
  });
});
