import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const skill = path.resolve(__dirname, '../../../skills/github/github-quota');
const REPORT = path.join(skill, 'scripts/report.mts');

const line = (
  time: string,
  cwd: string,
  agent: string,
  method: string,
  call: string,
  cache?: string,
) =>
  [time, 'node', 'zsh', cwd, '-', agent, 'login', method, call, ...(cache ? [cache] : [])].join(
    '\t',
  );

const LOG = [
  line('2026-12-19T07:00:00Z', '/w/a', 'claude', '-', 'pr checks'),
  line('2026-12-19T07:00:30Z', '/w/a', 'claude', '-', 'pr checks', 'pass'),
  line('2026-12-19T07:01:40Z', '/w/a', 'claude', '-', 'pr checks'),
  line('2026-12-19T07:10:00Z', '/w/a', 'claude', 'GET', 'api repos/o/r/pulls', 'hit'),
  line('2026-12-19T07:11:00Z', '/w/a', 'claude', 'GET', 'api repos/o/r/pulls', 'miss'),
  line('2026-12-19T07:20:00Z', '/w/b', '-', 'POST', 'api graphql'),
  line('2026-12-19T07:30:00Z', '/w/b', '-', '-', 'run watch'),
  'a broken line',
  line('2026-12-19T09:05:00Z', '/w/b', '-', '-', 'auth status'),
  '',
].join('\n');

const EXPECTED = `2026-12-19 (UTC): 8 calls: REST 3, GraphQL 4, other 1; cache: hit 1, miss 1, pass 1

07:00 UTC: 7 calls: REST 3, GraphQL 4, other 0; cache: hit 1, miss 1, pass 1
  by directory and agent:
     5  /w/a  claude
     2  /w/b  -
  by call:
     3  graphql  pr checks
     2  rest     api repos/o/r/pulls
     1  graphql  api graphql
     1  rest     run watch
  polls (same call, same directory):
     3  pr checks  /w/a  shortest gap 30 s
     2  api repos/o/r/pulls  /w/a  shortest gap 60 s

09:00 UTC: 1 call: REST 0, GraphQL 0, other 1
  by directory and agent:
     1  /w/b  -
  by call:
     1  other    auth status
  polls: none
`;

describe('github-quota report.mts', () => {
  let home: string;
  let logs: string;
  beforeAll(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-quota-report-'));
    logs = path.join(home, 'state/gh-calls');
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(logs, '2026-12-19.tsv'), LOG);
  });
  afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

  const report = (...args: string[]) =>
    spawnSync(process.execPath, [REPORT, ...args], {
      encoding: 'utf8',
      env: { ...process.env, XDG_STATE_HOME: path.join(home, 'state') },
    });

  it('lists hours, callers, calls and polls of a day from a fixed log', () => {
    const r = report('--day', '2026-12-19');
    expect(r.stderr).toBe('');
    expect(r.stdout).toBe(EXPECTED);
    expect(r.status).toBe(0);
  });

  it('says so for a day without a log', () => {
    expect(report('--day', '2026-12-18')).toMatchObject({
      status: 0,
      stdout: '2026-12-18 (UTC): no calls logged\n',
    });
  });

  it('removes log files older than 14 days and keeps the others', () => {
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    for (const ago of [20, 15, 14, 3]) fs.writeFileSync(path.join(logs, `${day(ago)}.tsv`), '');
    report('--day', day(3));
    const left = fs.readdirSync(logs);
    expect(left).toEqual(expect.arrayContaining([`${day(14)}.tsv`, `${day(3)}.tsv`]));
    expect(left).not.toContain(`${day(15)}.tsv`);
    expect(left).not.toContain(`${day(20)}.tsv`);
  });

  it.each([[['--day', '19.12.2026']], [['--week']]])('rejects %j with exit 2', (args) => {
    expect(report(...args).status).toBe(2);
  });
});
