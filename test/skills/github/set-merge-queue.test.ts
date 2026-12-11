import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createFakeGh } from '../../helpers/fake-gh';
import { PwshWorker } from '../../helpers/pwsh-worker';

const root = path.resolve(__dirname, '../../..');
const script = path.join(root, 'skills/github/github-release/scripts/Set-MergeQueue.ps1');

const ruleset = (id: number, include: string, method: string, checks: string[]) => ({
  id,
  name: `set-${id}`,
  target: 'branch',
  enforcement: 'active',
  conditions: { ref_name: { include: [include], exclude: [] } },
  rules: [
    { type: 'deletion' },
    { type: 'pull_request', parameters: { allowed_merge_methods: [method] } },
    {
      type: 'required_status_checks',
      parameters: { required_status_checks: checks.map((context) => ({ context })) },
    },
  ],
});
const main = ruleset(1, '~DEFAULT_BRANCH', 'merge', ['PR checks passed']);
const release = ruleset(2, 'refs/heads/release/**', 'squash', [
  'PR checks passed',
  'checks / title',
  'Test (1)',
]);

const workflow = (on: string) => `name: CI
${on}
jobs:
  checks:
    uses: ./.github/workflows/pr-checks.yml
  test:
    name: Test
    strategy:
      matrix:
        shard: [1, 2]
  gate:
    name: "PR checks passed" # the required one
    steps:
      - name: not a job name
`;
const withQueue = workflow('on:\n  pull_request:\n  merge_group:');

describe('Set-MergeQueue.ps1', () => {
  let tmp: string;
  let worker: PwshWorker;
  let fake: ReturnType<typeof createFakeGh>;
  let n = 0;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-queue-'));
    worker = new PwshWorker(script);
    // the fake keeps its state in a file, so a second run sees what the first one wrote
    fake = createFakeGh(
      tmp,
      `(call) => {
        const fs = require('fs');
        const file = process.env.FAKE_STATE;
        const state = JSON.parse(fs.readFileSync(file, 'utf8'));
        const a = call.args;
        const method = a[1] === '-X' ? a[2] : 'GET';
        const p = a[1] === '-X' ? a[3] : a[1];
        const save = () => fs.writeFileSync(file, JSON.stringify(state));
        if (method === 'PUT') {
          if (state.refuse) throw new Error("gh: Validation Failed: Invalid rule 'merge_queue' (HTTP 422)");
          state.rulesets.find((r) => String(r.id) === p.split('/').pop()).rules = call.body.rules;
          save(); return { rest: {} };
        }
        if (method === 'PATCH') {
          for (const f of a.filter((x) => x.includes('='))) { const [k, v] = f.split('='); state.repo[k] = v; }
          save(); return { rest: {} };
        }
        if (/\\/rulesets\\?/.test(p)) return { rest: state.rulesets.map(({ id, target, enforcement }) => ({ id, target, enforcement })) };
        if (/\\/rulesets\\//.test(p)) return { rest: state.rulesets.find((r) => String(r.id) === p.split('/').pop()) };
        if (/\\/branches\\//.test(p)) return { rest: {} };
        if (/\\/contents\\/\\.github\\/workflows\\?/.test(p)) return { rest: [{ name: 'ci.yml', path: '.github/workflows/ci.yml' }] };
        if (/\\/contents\\//.test(p)) return { rest: { content: Buffer.from(state.workflow).toString('base64') } };
        return { rest: state.repo };
      }`,
    );
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const setup = (over: Record<string, unknown> = {}) => {
    const file = path.join(tmp, `state-${++n}.json`);
    const repo = {
      default_branch: 'main',
      private: false,
      owner: { type: 'Organization', login: 'o' },
      merge_commit_title: 'MERGE_MESSAGE',
      merge_commit_message: 'PR_TITLE',
    };
    fs.writeFileSync(
      file,
      JSON.stringify({ repo, rulesets: [main, release], workflow: withQueue, ...over }),
    );
    const run = async (...args: string[]) => {
      const before = fake.calls().length;
      const r = await worker.run(['-Repository', 'o/r', ...args], {
        cwd: tmp,
        env: { ...fake.env(), FAKE_STATE: file },
      });
      const writes = fake
        .calls()
        .slice(before)
        .filter((c) => c.args[1] === '-X');
      return { ...r, writes, json: r.status === 0 ? JSON.parse(r.stdout) : undefined };
    };
    const state = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    const env = { ...process.env, ...fake.env(), FAKE_STATE: file };
    return { run, state, env };
  };
  const statuses = (json: { rulesets: { status: string }[] }) => json.rulesets.map((r) => r.status);

  it('adds the rule per branch, sets the merge commit title, then reports unchanged', async () => {
    const { run, state } = setup();
    const first = await run();
    expect(first.stderr).toBe('');
    expect(statuses(first.json)).toEqual(['added', 'added']);
    expect(first.json.settings).toBe('set');
    const [m, r] = state().rulesets;
    expect(m.rules.slice(0, 3)).toEqual(main.rules);
    expect(m.rules[3]).toMatchObject({
      type: 'merge_queue',
      parameters: {
        merge_method: 'MERGE',
        min_entries_to_merge: 1,
        min_entries_to_merge_wait_minutes: 0,
        check_response_timeout_minutes: 20,
      },
    });
    expect(r.rules[3].parameters.merge_method).toBe('SQUASH');
    expect(state().repo).toMatchObject({
      merge_commit_title: 'PR_TITLE',
      merge_commit_message: 'PR_BODY',
    });

    const second = await run();
    expect(statuses(second.json)).toEqual(['unchanged', 'unchanged']);
    expect(second.json.settings).toBe('unchanged');
    expect(second.writes).toEqual([]);

    const removed = await run('-Remove');
    expect(statuses(removed.json)).toEqual(['removed', 'removed']);
    expect(state().rulesets).toEqual([main, release]);
    expect(state().repo.merge_commit_title).toBe('PR_TITLE');
  });

  it('-WhatIf prints the change as the only output and writes nothing', () => {
    const { env, state } = setup();
    // a real process: the worker's captured stdout has no host output
    const { status, stdout } = spawnSync(
      'pwsh',
      ['-NoProfile', '-File', script, '-Repository', 'o/r', '-WhatIf'],
      { cwd: tmp, env, encoding: 'utf8' },
    );
    expect(status).toBe(0);
    const json = JSON.parse(stdout);
    expect(statuses(json)).toEqual(['added', 'added']);
    expect(json.rulesets[0].change.type).toBe('merge_queue');
    expect(json.settings).toBe('set');
    expect(state().rulesets).toEqual([main, release]);
    expect(state().repo.merge_commit_title).toBe('MERGE_MESSAGE');
  });

  it('-Remove writes a ruleset whose only rule is merge_queue', async () => {
    const only = { ...main, rules: [{ type: 'merge_queue', parameters: {} }] };
    const { run, state } = setup({ rulesets: [only] });
    const r = await run('-Remove');
    expect(statuses(r.json)).toEqual(['removed']);
    expect(state().rulesets[0].rules).toEqual([]);
  });

  it('reports an empty list when no ruleset matches', async () => {
    const { run } = setup({ rulesets: [] });
    expect((await run()).json.rulesets).toEqual([]);
  });

  it.each([
    ['lacks merge_group', workflow('on:\n  pull_request:'), 'does not run on merge_group'],
    [
      'only mentions it inline',
      workflow('on: [push] # merge_group'),
      'does not run on merge_group',
    ],
    ['has no job for the check', 'on: merge_group\njobs:\n  other:\n', 'no workflow'],
  ])('a workflow that %s: exit 1, no write', async (_, text, message) => {
    const { run } = setup({ workflow: text });
    const r = await run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("'PR checks passed'");
    expect(r.stderr).toContain(message);
    expect(r.writes).toEqual([]);
  });

  it.each([
    ['user-owned', { owner: { type: 'User', login: 'u' } }, {}],
    ['refused by GitHub', {}, { refuse: true }],
  ])('%s repository: skipped, exit 0', async (_, repo, over) => {
    const base = {
      default_branch: 'main',
      private: false,
      owner: { type: 'Organization', login: 'o' },
    };
    const { run, state } = setup({ repo: { ...base, ...repo }, ...over });
    const r = await run();
    expect(r.status).toBe(0);
    expect(statuses(r.json)).toEqual(['skipped', 'skipped']);
    expect(r.json.settings).toBeNull();
    expect(state().rulesets).toEqual([main, release]);
  });
});
