import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createFakeGh } from '../../helpers/fake-gh';
import { PwshWorker } from '../../helpers/pwsh-worker';

const root = path.resolve(__dirname, '../../..');
const script = path.join(root, 'skills/github/github-milestone/scripts/Get-Milestones.ps1');

// REST GET answers from FAKE_* env JSON, writes are recorded.
const handler = `(call) => {
  const env = (k, d) => JSON.parse(process.env[k] || d);
  const a = call.args;
  const fail = env('FAKE_FAIL', '{}');
  if (a[0] === 'issue') {
    if (fail.edit === a[2]) throw new Error('edit failed');
    return { rest: {} };
  }
  if (a.includes('-X')) {
    if (fail.patch) throw new Error('patch failed');
    return { rest: {} };
  }
  const p = a[1];
  if (p.includes('/git/ref/tags/')) {
    const tag = p.split('/git/ref/tags/')[1];
    if (!env('FAKE_TAGS', '[]').includes(tag)) throw new Error('Not Found (HTTP 404)');
    return { rest: { ref: 'refs/tags/' + tag } };
  }
  if (p.includes('/tags?')) return { rest: [env('FAKE_TAGS', '[]').map((name) => ({ name }))] };
  if (p.endsWith('/parent')) {
    const n = Number(/issues\\/(\\d+)\\/parent$/.exec(p)[1]);
    if (fail.parent === n) throw new Error('Server Error (HTTP 500)');
    if (!env('FAKE_PARENTS', '[]').includes(n)) throw new Error('Not Found (HTTP 404)');
    return { rest: { number: 1 } };
  }
  if (!a.includes('--paginate') || !a.includes('--slurp')) throw new Error('not paginated: ' + p);
  if (p.includes('/milestones?')) return { rest: [env('FAKE_MILESTONES', '[]')] };
  if (p.includes('/issues?')) {
    const n = /milestone=(\\d+)/.exec(p)[1];
    const pages = env('FAKE_ISSUE_PAGES', '{}')[n];
    return { rest: pages || [env('FAKE_ISSUES', '{}')[n] || []] };
  }
  throw new Error('unexpected path ' + p);
}`;

export const ms = (number: number, title: string, state = 'open') => ({
  number,
  title,
  state,
  open_issues: 0,
  closed_issues: 0,
  due_on: null,
  html_url: `https://x/m/${number}`,
});
export const issue = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `issue ${number}`,
  labels: [],
  assignees: [],
  ...extra,
});

// Get-Milestones.ps1 -Mode close against a fake gh. Call inside a describe: one pwsh per describe.
export function useCloseRunner() {
  let worker: PwshWorker;
  let tmp: string;
  let fake: ReturnType<typeof createFakeGh>;
  beforeAll(() => {
    worker = new PwshWorker(script);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'milestones-close-'));
    fake = createFakeGh(tmp, handler);
  });
  afterAll(() => worker.close());

  const base = {
    FAKE_TAGS: ['v1.2.0'],
    FAKE_MILESTONES: [ms(5, '1.2.0'), ms(6, '1.3.0'), ms(4, '1.1.0', 'closed')],
  };
  // runs close and returns the result plus the write calls (PATCH and issue edit) it made
  const close = async (args: string[], env: Record<string, unknown> = {}) => {
    const before = fake.calls().length;
    const r = await worker.run(['-Mode', 'close', ...args], {
      cwd: tmp,
      env: {
        ...fake.env(),
        ...Object.fromEntries(
          Object.entries({ ...base, ...env }).map(([k, v]) => [k, JSON.stringify(v)]),
        ),
      },
    });
    const writes = fake
      .calls()
      .slice(before)
      .filter((c) => c.args.includes('-X') || c.args[0] === 'issue')
      .map((c) => c.args);
    return { r, writes };
  };
  const ok = async (args: string[], env: Record<string, unknown> = {}) => {
    const { r, writes } = await close(args, env);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    return { out: JSON.parse(r.stdout), writes };
  };
  return { close, ok };
}
