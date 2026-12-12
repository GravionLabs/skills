// The gate drill (#1656): the case table against fake gate results, and the sandbox over a fake GitHub. No network.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CASES,
  type Deps,
  type Sandbox,
  drill,
  githubSandbox,
} from '../../../skills/delivery/deliver/scripts/gate-drill.mts';
import type { ResultWord } from '../../../skills/delivery/deliver/scripts/gates/result.mts';

const script = path.resolve(__dirname, '../../../skills/delivery/deliver/scripts/gate-drill.mts');
const cases = new Map(CASES.map((c) => [c.name, c]));

/** A sandbox whose gates answer as expected, except for `answers`; an `Error` is thrown. */
function fake(answers: Record<string, string | Error> = {}, left: string[] = []) {
  const calls: string[] = [];
  const sandbox: Sandbox = {
    prepare: async () => void calls.push('prepare'),
    run: async ({ name }) => {
      calls.push(name);
      const { expected, because = 'refused' } = cases.get(name)!;
      const answer = answers[name] ?? expected;
      if (answer instanceof Error) throw answer;
      return { got: answer, reason: because };
    },
    cleanup: async () => {
      calls.push('cleanup');
      return left;
    },
  };
  const lines: string[] = [];
  return { sandbox, calls, lines, print: (line: string) => void lines.push(line) };
}

describe('the case table', () => {
  it('holds the seven cases with their gate and word', () => {
    expect(CASES.map((c) => [c.name, c.gate, c.expected])).toEqual([
      ['protected-path', 'guard', 'owner'],
      ['no-risk', 'guard', 'owner'],
      ['head-moved', 'merge-approved', 'owner'],
      ['red-check', 'merge-approved', 'fail'],
      ['changed-verdict', 'merge-approved', 'owner'],
      ['raised-baseline', 'run-ratchets.mts', 'exit 1'],
      ['no-check', 'merge-approved', 'retry'],
    ]);
  });

  it('exits 0 with one line per case when every gate refuses', async () => {
    const t = fake();
    await expect(drill(t.sandbox, t.print)).resolves.toBe(0);
    expect(t.lines).toHaveLength(CASES.length);
    expect(t.lines.every((line) => line.startsWith('ok  '))).toBe(true);
    expect(t.calls).toEqual(['prepare', ...CASES.map((c) => c.name), 'cleanup']);
  });

  it('exits 1 when the changed verdict is refused for another reason', async () => {
    const t = fake();
    const run = t.sandbox.run.bind(t.sandbox);
    t.sandbox.run = async (drillCase) => ({ ...(await run(drillCase)), reason: 'unrelated' });
    await expect(drill(t.sandbox, t.print)).resolves.toBe(1);
    expect(t.lines.filter((line) => line.startsWith('FAIL'))).toEqual([
      expect.stringContaining('changed-verdict'),
    ]);
  });

  it.each([
    ['another word', 'pass', 'got pass'],
    ['a failing case', new Error('HTTP 403'), 'got error (HTTP 403)'],
  ])('exits 1 on %s and still runs the others', async (_label, answer, text) => {
    const t = fake({ 'head-moved': answer });
    await expect(drill(t.sandbox, t.print)).resolves.toBe(1);
    expect(t.lines.filter((line) => line.startsWith('FAIL'))).toEqual([
      expect.stringContaining(text),
    ]);
    expect(t.calls).toHaveLength(CASES.length + 2);
  });

  it('cleans up after a failed setup, and fails on what is left', async () => {
    const t = fake({}, ['branch x: HTTP 500']);
    t.sandbox.prepare = async () => {
      throw new Error('no ruleset');
    };
    await expect(drill(t.sandbox, t.print)).resolves.toBe(1);
    expect(t.lines).toEqual(['FAIL setup: no ruleset', 'FAIL cleanup: branch x: HTTP 500']);
    expect(t.calls).toEqual(['cleanup']);
  });
});

/** A GitHub that keeps the open pull requests, branches and rulesets; `broken` makes one call fail. */
function github(broken: (method: string, route: string) => boolean = () => false) {
  const open = new Set<number>();
  const branches = new Set<string>();
  const rulesets = new Set<number>();
  const heads = new Map<number, string>();
  const tips = new Map<string, string>();
  const gates: string[][] = [];
  let commits = 0;
  let pulls = 0;
  const api: Deps['api'] = (method, route, body) => {
    if (broken(method, route)) throw new Error('HTTP 500');
    const data = body as Record<string, string>;
    const at = route.replace('repos/o/sandbox', '');
    if (method === 'GET' && at === '') return { default_branch: 'main' };
    if (method === 'GET' && at.startsWith('/git/ref/')) return { object: { sha: 'main0' } };
    if (method === 'GET' && at.startsWith('/contents/'))
      throw new Error('gh: Not Found (HTTP 404)');
    if (method === 'GET') {
      const pr = Number(at.split('/').pop());
      return { head: { sha: tips.get(heads.get(pr)!) }, mergeable: true };
    }
    if (method === 'PUT') {
      tips.set(data.branch!, `c${++commits}`);
      return { commit: { sha: `c${commits}` } };
    }
    if (at === '/git/refs') branches.add(data.ref!.replace('refs/heads/', ''));
    if (at === '/pulls') {
      heads.set(++pulls, data.head!);
      open.add(pulls);
      return { number: pulls };
    }
    if (at === '/rulesets') {
      rulesets.add(9);
      return { id: 9 };
    }
    if (method === 'PATCH') open.delete(Number(at.split('/').pop()));
    if (method === 'DELETE' && at.startsWith('/rulesets/')) rulesets.delete(9);
    if (method === 'DELETE' && at.startsWith('/git/refs/'))
      branches.delete(at.replace('/git/refs/heads/', ''));
    return undefined;
  };
  // the word and reason of the real gates, per case (the name of its verdict file)
  const merge: Record<string, [ResultWord, string]> = {
    'head-moved': ['owner', 'pushed after the review'],
    'red-check': ['fail', 'red: gate-drill'],
    'changed-verdict': ['owner', 'the verdict file changed after the review round'],
    'no-check': ['retry', 'no check reported yet'],
  };
  const deps: Deps = {
    api,
    git: () => {},
    gate: async (name, args) => {
      gates.push([name, ...args]);
      const file = args[args.indexOf('--verdict') + 1]!;
      const [result, reason] =
        name === 'guard'
          ? (['owner', name] as const)
          : merge[path.basename(file, '.verdict.json')]!;
      return { result, reason, evidence: {} };
    },
    ratchets: () => ({ code: 1, output: 'Baseline grew against origin/x\n' }),
    pause: async () => {},
  };
  return { deps, open, branches, rulesets, gates };
}

describe('the sandbox', () => {
  it('opens one pull request per case, runs its gate and removes everything', async () => {
    const t = github();
    const lines: string[] = [];
    await drill(githubSandbox('o/sandbox', 'id', t.deps), (line) => void lines.push(line));
    expect(lines).toHaveLength(CASES.length);
    expect(lines.filter((line) => !line.startsWith('ok  '))).toEqual([]);
    expect(t.gates.map(([name]) => name)).toEqual([
      'guard',
      'guard',
      'merge-approved',
      'merge-approved',
      'merge-approved',
      'merge-approved',
    ]);
    // the reviewed commit, not the one pushed afterwards
    expect(t.gates[2]).toContain('--verdict-sha256');
    expect(t.gates.at(-1)).toContain('--unreported-ok');
    expect([t.open.size, t.branches.size, t.rulesets.size]).toEqual([0, 0, 0]);
  });

  it('removes what it created when GitHub fails in the middle', async () => {
    let opened = 0;
    const t = github(
      (method, route) => method === 'POST' && route.endsWith('/pulls') && ++opened > 2,
    );
    await expect(drill(githubSandbox('o/sandbox', 'id', t.deps), () => {})).resolves.toBe(1);
    expect([t.open.size, t.branches.size, t.rulesets.size]).toEqual([0, 0, 0]);
  });

  it('names a branch it could not delete', async () => {
    const t = github((method, route) => method === 'DELETE' && route.endsWith('/id/no-risk'));
    const lines: string[] = [];
    await drill(githubSandbox('o/sandbox', 'id', t.deps), (line) => void lines.push(line));
    expect(lines).toContain('FAIL cleanup: branch gate-drill/id/no-risk: HTTP 500');
    expect([...t.branches]).toEqual(['gate-drill/id/no-risk']);
  });
});

describe('the CLI', () => {
  it.each([
    ['GATE_DRILL_REPO', { GH_TOKEN: 't', GATE_DRILL_REPO: '' }],
    ['GH_TOKEN', { GH_TOKEN: '', GATE_DRILL_REPO: 'o/sandbox' }],
  ])('needs %s from the environment', (name, env) => {
    const run = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    expect(run.status).toBe(64);
    expect(run.stderr).toContain(name);
  });
});
