import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createFakeGh, type GhCall } from '../../helpers/fake-gh';

const script = path.resolve(__dirname, '../../../skills/delivery/retro/scripts/merged-audit.mts');
const url = (nr: number) => `https://github.com/o/r/pull/${nr}`;
const sha = (digit: string) => digit.repeat(40);

const pull = (number: number, issue: number, mergedAt = '2026-12-05T12:00:00Z') => ({
  number,
  url: url(number),
  title: `feat: ${issue}\u001b[31m`,
  headRefName: `feat/${issue}-x`,
  headRefOid: sha(String(number % 10)),
  body: `Closes #${issue}`,
  mergedAt,
  milestone: null,
});

// the events of one issue: its reviews, the merge step of the loop unless a person merged, and its end
const events = (
  issue: number,
  pr: number,
  reviews: { verdict: string; head?: string }[],
  byLoop = true,
) => {
  const task = `issue-${issue}`;
  return [
    ...reviews.flatMap((deliver, i) => [
      { type: 'step.started', task, step: { name: `review-${i + 1}` } },
      {
        type: 'step.finished',
        task,
        step: { name: `review-${i + 1}` },
        deliver,
      },
    ]),
    ...(byLoop
      ? [
          {
            type: 'step.finished',
            task,
            step: { name: 'merge' },
            outcome: 'succeeded',
          },
        ]
      : []),
    { type: 'task.finished', task, deliver: { end: 'merged', pull: pr } },
  ];
};
const approve = (digit: string) => ({ verdict: 'approve', head: sha(digit) });

// 21: approved at the merged head; 22: approved at an older head, `changes` for the merged one; 23: merged by a person;
// 24: a run from before the events named the head; 25: no verdict at all; 26: before the span
const pulls = [
  pull(21, 11),
  pull(22, 12),
  pull(23, 13),
  pull(24, 14),
  pull(25, 15),
  pull(26, 16, '2026-11-01T12:00:00Z'),
];

describe('merged-audit.mts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-merged-audit-'));
  const file = path.join(dir, 'run-a.jsonl');
  let gh: ReturnType<typeof createFakeGh>;

  const audit = (args: string[]) =>
    spawnSync(process.execPath, [script, ...args, '--run', file], {
      encoding: 'utf8',
      env: gh.env(),
    });

  beforeAll(() => {
    gh = createFakeGh(dir, `() => ({ rest: ${JSON.stringify(pulls)} })`);
    const lines = [
      { type: 'run.started', profiles: ['deliver@3'], subject: { id: 'o/r' } },
      ...events(11, 21, [approve('1')]),
      ...events(12, 22, [approve('9'), { verdict: 'changes', head: sha('2') }]),
      ...events(13, 23, [approve('9')], false),
      ...events(14, 24, [{ verdict: 'approve' }]),
      ...events(15, 25, []),
    ];
    fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  describe('a time span', () => {
    let result: ReturnType<typeof audit>;
    let calls: GhCall[];
    type Row = { number: number; problem: string | null };
    const row = (nr: number) =>
      (JSON.parse(result.stdout).pulls as Row[]).find((r) => r.number === nr);
    beforeAll(() => {
      result = audit(['--since', '2026-12-01', '--until', '2026-12-05']);
      calls = gh.calls();
    });

    it('lists the merged pull requests of the span', () => {
      expect(result.status, result.stderr).toBe(0);
      const out = JSON.parse(result.stdout);
      expect((out.pulls as Row[]).map((r) => r.number)).toEqual([21, 22, 23, 24, 25]);
      expect(out.truncated).toBe(false);
    });

    it('passes a merge of the loop at the approved head', () => {
      expect(row(21)).toMatchObject({
        loop: true,
        issue: 11,
        approvedHead: sha('1'),
        problem: null,
        title: 'feat: 11 [31m',
      });
    });

    it('reports an approval of another head than the merged one', () => {
      expect(row(22)).toMatchObject({
        head: sha('2'),
        approvedHead: sha('9'),
        problem: 'no approving verdict for the merged head',
      });
    });

    it('reports a merge of the loop without any verdict', () => {
      expect(row(25)).toMatchObject({
        loop: true,
        approvedHead: null,
        problem: 'no approving verdict for the merged head',
      });
    });

    it('judges neither a merge of a person nor a run whose events name no head', () => {
      expect(row(23)).toMatchObject({ loop: false, problem: null });
      expect(row(24)).toMatchObject({
        loop: true,
        approvedHead: null,
        problem: null,
      });
    });

    it('only reads, with one call', () => {
      expect(calls.map((call) => call.args.slice(0, 2).join(' '))).toEqual(['pr list']);
    });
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
