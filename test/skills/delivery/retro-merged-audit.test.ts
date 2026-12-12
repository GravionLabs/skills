import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createFakeGh, type GhCall } from '../../helpers/fake-gh';

const script = path.resolve(__dirname, '../../../skills/delivery/retro/scripts/merged-audit.mts');
const url = (nr: number) => `https://github.com/o/r/pull/${nr}`;

const pull = (number: number, issue: number, mergedAt = '2026-12-05T12:00:00Z') => ({
  number,
  url: url(number),
  title: `feat: ${issue}\u001b[31m`,
  headRefName: `feat/${issue}-x`,
  headRefOid: `head${number}`,
  body: `Closes #${issue}`,
  mergedAt,
  milestone: null,
});
const mark = (head: string, login = 'loop', more: object = {}) => ({
  body: `<!-- deliver-review: approve ${head} -->\nrecorded`,
  user: { login },
  author_association: 'MEMBER',
  created_at: '2026-12-05T10:00:00Z',
  updated_at: '2026-12-05T10:00:00Z',
  ...more,
});

// 21: approved and clean; 22: approval of an older head, a later one by someone else; 23 and 24: a workflow file,
// merged by the loop and by a person after a hand-over; 25: a named protected path and a dependency-only manifest
const data = {
  pulls: [
    pull(21, 11),
    pull(22, 12),
    pull(23, 13),
    pull(24, 14),
    pull(25, 15),
    pull(26, 16, '2026-11-01T12:00:00Z'),
  ],
  comments: {
    21: [mark('head21')],
    22: [mark('old22'), mark('head22', 'someone')],
    23: [mark('head23')],
    24: [],
    25: [mark('head25')],
  },
  files: {
    21: ['src/a.ts'],
    22: ['src/b.ts'],
    23: ['.github/workflows/ci.yml'],
    24: ['.github/workflows/ci.yml'],
    25: ['.agents/config.json', 'package.json'],
  },
  issues: {
    13: '## Technical Notes\n\n- Files: `src/a.ts`\n\n## Risk\n\n`.github/workflows/ci.yml`',
    15: '## Technical Notes\n\n- Files: `.agents/config.json`',
  },
};

const handler = `(call) => {
  const data = ${JSON.stringify(data)};
  const [a, b] = call.args;
  if (a === 'pr') return { rest: data.pulls };
  if (a === 'issue') return { rest: { body: data.issues[call.args[2]] || '' } };
  const route = call.args.find((arg) => arg === 'user' || arg.startsWith('repos/'));
  if (route === 'user') {
    if (process.env.FAKE_APP_TOKEN) throw new Error('gh: Resource not accessible by integration (HTTP 403)');
    return { rest: { login: 'loop' } };
  }
  const nr = /(?:pulls|issues)\\/(\\d+)/.exec(route)?.[1];
  if (route.includes('/comments')) return { rest: [data.comments[nr]] };
  if (route.includes('/files')) return { rest: [data.files[nr].map((filename) => ({ filename }))] };
  if (route.includes('/compare/')) return { rest: { merge_base_commit: { sha: 'mb-' + route.split('...')[1].split('?')[0] } } };
  if (route.includes('/contents/.agents/config.json')) throw new Error('gh: Not Found (HTTP 404)');
  if (route.includes('/contents/package.json')) {
    const version = route.includes('ref=mb-') ? '1' : '2';
    const text = JSON.stringify({ dependencies: { x: version } });
    return { rest: { type: 'file', content: Buffer.from(text).toString('base64') } };
  }
  if (nr) return { rest: { base: { sha: 'base' } } };
  throw new Error('unexpected ' + call.args.join(' '));
}`;

describe('merged-audit.mts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-merged-audit-'));
  const runs = path.join(dir, 'runs');
  const events = path.join(dir, 'events');
  let gh: ReturnType<typeof createFakeGh>;

  const audit = (args: string[], env: NodeJS.ProcessEnv = {}) =>
    spawnSync(process.execPath, [script, ...args, '--root', runs, '--events', events], {
      encoding: 'utf8',
      env: { ...gh.env(), ...env },
    });
  type Row = { number: number; loop: boolean; problem: string | null };
  const rows = (stdout: string) =>
    new Map((JSON.parse(stdout).pulls as Row[]).map((row) => [row.number, row]));

  beforeAll(() => {
    gh = createFakeGh(dir, handler);
    fs.mkdirSync(events);
    const write = (file: string, lines: object[]) =>
      fs.writeFileSync(
        path.join(events, `${file}.jsonl`),
        lines.map((line) => `${JSON.stringify(line)}\n`).join(''),
      );
    const event = (type: string, issue: number, pr: number) => ({
      type,
      deliver: { repo: 'o/r', issue, pr: url(pr) },
    });
    // a folder of the loop (time and pid), one named by its run id, and one whose events are gone
    for (const name of ['20261205T100000-42', 'run-id', '20261101T000000-7'])
      fs.mkdirSync(path.join(runs, name), { recursive: true });
    fs.writeFileSync(path.join(runs, 'loop.log'), '');
    write('some-run', [
      { type: 'run.started', ts: '2026-12-05T10:00:01Z', host: { 'jsonl-file.pid': 42 } },
      event('deliver.merged', 11, 21),
      event('deliver.merged', 12, 22),
      event('deliver.merged', 13, 23),
      event('deliver.handover', 14, 24),
      event('deliver.merged', 14, 24),
    ]);
    write('run-id', [event('deliver.merged', 15, 25)]);
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  describe('a time span', () => {
    let result: ReturnType<typeof audit>;
    let calls: GhCall[];
    beforeAll(() => {
      result = audit(['--since', '2026-12-01', '--until', '2026-12-05']);
      calls = gh.calls();
    });

    it('lists the merged pull requests of the span', () => {
      expect(result.status, result.stderr).toBe(0);
      expect([...rows(result.stdout).keys()]).toEqual([21, 22, 23, 24, 25]);
      expect(JSON.parse(result.stdout)).toMatchObject({
        marksOf: 'loop',
        runsWithoutEvents: ['20261101T000000-7'],
        truncated: false,
      });
    });

    it('reports an approving mark that names another head than the merged one', () => {
      expect(rows(result.stdout).get(22)).toMatchObject({
        head: 'head22',
        approvedHead: 'old22',
        loop: true,
        problem: 'no approving verdict for the merged head',
      });
      expect(rows(result.stdout).get(21)).toMatchObject({ problem: null, title: 'feat: 11 [31m' });
    });

    it('reports a protected path the issue does not name, only for a merge of the loop', () => {
      expect(rows(result.stdout).get(23)).toMatchObject({
        loop: true,
        protected: ['.github/workflows/ci.yml'],
        problem: 'protected path not named by #13: .github/workflows/ci.yml',
      });
      expect(rows(result.stdout).get(24)).toMatchObject({
        loop: false,
        protected: ['.github/workflows/ci.yml'],
        problem: null,
      });
    });

    it('passes a named protected path and a manifest that differs in its dependencies only', () => {
      expect(rows(result.stdout).get(25)).toMatchObject({
        loop: true,
        protected: ['.agents/config.json'],
        problem: null,
      });
    });

    it('only reads', () => {
      const writes = calls.filter(
        (call) =>
          !['api user', 'pr list', 'issue view'].includes(call.args.slice(0, 2).join(' ')) &&
          (call.args[0] !== 'api' ||
            call.args.some((arg) => /^(-X|-f|-F|--method|--field|--input)/.test(arg))),
      );
      expect(writes).toEqual([]);
    });
  });

  it('counts the marks of trusted authors when the token cannot be asked for its login', () => {
    const result = audit(['--since', '2026-12-01'], { FAKE_APP_TOKEN: '1' });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).marksOf).toBe('trusted authors');
    expect(rows(result.stdout).get(22)).toMatchObject({ problem: null });
  });

  it.each([
    [[]],
    [['--milestone', 'M1', '--since', '2026-12-01']],
    [['--since', 'yesterday']],
    [['--milestone', 'M1', '--until', '2026-12-01']],
  ])('refuses the arguments %j', (args) => {
    const result = audit(args);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^merged-audit: /);
  });
});
