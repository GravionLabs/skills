// planner: the map script (#1398), its exported functions with a recorded gh double.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Frontier,
  frontier,
  main,
  resolve,
} from '../../../skills/delivery/planner/scripts/map.mts';

type Fake = {
  number: number;
  title: string;
  url: string;
  state: string;
  body: string;
  repo: string;
  labels: string[];
  assignees: string[];
};

const issue = (nr: number, over: Partial<Fake> = {}): Fake => ({
  number: nr,
  title: `issue ${nr}`,
  url: `https://github.com/o/r/issues/${nr}`,
  state: 'open',
  body: '',
  repo: 'o/r',
  labels: ['pbi', 'decision:grilling'],
  assignees: [],
  ...over,
});

const BODY = [
  'Intro  ',
  '',
  '## Destination',
  '',
  'Known.',
  '',
  '## Decisions so far',
  '',
  '- [old](https://github.com/o/r/issues/1): kept',
  '',
  '```md',
  '## Out of scope',
  '```',
  '',
  '## Not yet specified',
  '',
  '## Out of scope',
  '',
  '## Notes',
  '',
  'tail',
  '',
].join('\r\n');

/** A tracker of one map (#10); a list route returns its first page only unless `--paginate` is passed. */
function fake(pages: Fake[][], body = BODY, blockers: Record<number, [string, string][]> = {}) {
  const map = issue(10, { title: 'the map', body, labels: ['epic'] });
  const comments: Record<string, string[]> = {};
  const writes: string[] = [];
  const lines = (items: unknown[]) => items.map((item) => JSON.stringify(item)).join('\n');
  const gh = (...args: string[]): string => {
    const route = args.find((a) => a.startsWith('repos/'))!.replace(/\?.*/, '');
    const [, nr, rest] = /issues\/(\d+)\/?(.*)$/.exec(route)!;
    const child = pages.flat().find((c) => c.number === Number(nr));
    const method = args.includes('-X') ? args[args.indexOf('-X') + 1] : 'GET';
    const field = args.at(-1)!;
    if (method === 'POST') {
      writes.push('comment');
      (comments[nr!] ??= []).push(readFileSync(field.slice('body=@'.length), 'utf8'));
    } else if (method === 'PATCH' && field === 'state=closed') {
      writes.push('close');
      child!.state = 'closed';
    } else if (method === 'PATCH') {
      writes.push('body');
      map.body = readFileSync(field.slice('body=@'.length), 'utf8');
    } else if (rest === 'sub_issues') {
      return lines(args.includes('--paginate') ? pages.flat() : pages[0]!);
    } else if (rest === 'comments') {
      return lines((comments[nr!] ?? []).map((text) => ({ body: text })));
    } else if (rest === 'dependencies/blocked_by') {
      return lines((blockers[Number(nr)] ?? []).map(([state, title]) => ({ state, title })));
    } else {
      return JSON.stringify(map);
    }
    return '';
  };
  return { gh, map, writes };
}

let dir: string;
let answer: string;
let empty: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'planner-map-'));
  answer = path.join(dir, 'answer.md');
  empty = path.join(dir, 'empty.md');
  writeFileSync(answer, 'We take A.\n');
  writeFileSync(empty, ' \n');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('map frontier', () => {
  it('sorts the decision PBIs of all pages into the four lists and ignores a Feature', () => {
    const { gh } = fake(
      [
        [issue(5), issue(4, { assignees: ['a'] }), issue(6, { labels: ['feature'] })],
        [issue(3, { state: 'closed' }), issue(2, { labels: ['Decision:Research'] })],
      ],
      BODY,
      {
        5: [['closed', 'done']],
        2: [
          ['open', 'first this'],
          ['closed', 'done'],
        ],
      },
    );
    const result = frontier(gh, 'o/r', 10);
    expect(result.map.sections).toEqual([
      'Destination',
      'Decisions so far',
      'Not yet specified',
      'Out of scope',
    ]);
    expect(result.frontier.map((e) => e.number)).toEqual([5]);
    expect(result.blocked).toMatchObject([
      { number: 2, type: 'research', blockers: ['first this'] },
    ]);
    expect(result.claimed.map((e) => e.number)).toEqual([4]);
    expect(result.closed.map((e) => e.number)).toEqual([3]);
    expect(result.cleared).toBe(false);
  });

  it.each([
    ['', true],
    ['<!-- none -->', true],
    ['- how to store it', false],
  ])('with fog %j and no open decision cleared is %s', (fog, cleared) => {
    const body = `## Destination\n\nx\n\n## Not yet specified\n\n${fog}\n`;
    const { gh } = fake([[issue(3, { state: 'closed' })]], body);
    expect(frontier(gh, 'o/r', 10).cleared).toBe(cleared);
  });
});

describe('map frontier through pinax (#1887)', () => {
  type Ref = { repo?: string; number: number; state: string | null; title: string };
  const refRepo = (ref: Ref) => ref.repo ?? 'o/r';
  const known = (nr: number): Ref => ({ number: nr, state: 'open', title: `issue ${nr}` });
  const foreign: Ref = { repo: 'o/other', number: 7, state: 'open', title: 'over there' };
  // ten open decisions, one closed, one Feature
  const items = [
    ...[11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map((nr) =>
      issue(nr, { assignees: nr === 14 ? ['a'] : [] }),
    ),
    issue(3, { state: 'closed' }),
    issue(6, { labels: ['feature'] }),
  ];
  const BLOCKERS: Record<number, Ref[]> = {
    12: [known(11), { number: 3, state: 'closed', title: 'issue 3' }],
    13: [foreign, known(11)],
  };

  /** `frontier 10` over one tracker: the printed JSON, the `gh` and the `pinax` calls. */
  function run(
    options: {
      pinax?: (args: string[], answer: () => string) => string;
      tracker?: Fake[];
      blockers?: Record<number, Ref[]>;
    } = {},
  ) {
    const { tracker = items, blockers = BLOCKERS } = options;
    const pairs = Object.entries(blockers).map(([nr, refs]) => [
      nr,
      refs.map((ref): [string, string] => [ref.state ?? 'open', ref.title]),
    ]);
    const inner = fake([tracker], BODY, Object.fromEntries(pairs));
    const ghCalls: string[] = [];
    const pinaxCalls: string[][] = [];
    const answer = (args: string[]) => () => {
      if (args[0] === '--version') return 'pinax 0.14.0';
      const local = tracker.filter((i) => i.repo === 'o/r');
      const result =
        args[0] === 'show'
          ? {
              ...inner.map,
              sub_issues: tracker.map((i) => ({ repo: i.repo.slice(2), number: i.number })),
            }
          : local.map((i) => ({
              ...i,
              blocked_by: (blockers[i.number] ?? []).map((ref) => ({
                issue: `${refRepo(ref)}#${ref.number}`,
                state: ref.state,
              })),
            }));
      return JSON.stringify({ as_of: null, result });
    };
    const out: string[] = [];
    const pinax = options.pinax;
    const code = main(
      ['frontier', '10', '--repo', 'o/r'],
      (...args) => {
        ghCalls.push(args.find((a) => a.startsWith('repos/'))!.replace(/\?.*/, ''));
        return inner.gh(...args);
      },
      (line) => out.push(line),
      (line) => out.push(line),
      pinax &&
        ((...args) => {
          pinaxCalls.push(args);
          return pinax(args, answer(args));
        }),
    );
    expect(code).toBe(0);
    return { json: out.join(''), ghCalls, pinaxCalls };
  }
  const usable = (_args: string[], answer: () => string) => answer();

  it('prints the same JSON with fewer gh calls', () => {
    const without = run();
    const with_ = run({ pinax: usable });
    expect(with_.json).toBe(without.json);
    expect(without.ghCalls).toHaveLength(12);
    // only the decision with a blocker of another repository asks gh, whose title is in `blocked`
    expect(with_.ghCalls).toEqual(['repos/o/r/issues/13/dependencies/blocked_by']);
    expect((JSON.parse(with_.json) as Frontier).blocked).toMatchObject([
      { number: 12, blockers: ['issue 11'] },
      { number: 13, blockers: ['over there', 'issue 11'] },
    ]);
    expect(with_.pinaxCalls).toEqual([
      ['--version'],
      ['show', '10', '--repo', 'o/r', '--json'],
      ['list', '--state', 'all', '--repo', 'o/r', '--json'],
    ]);
  });

  it.each([
    [
      'is older',
      (args: string[], a: () => string) => (args[0] === '--version' ? 'pinax 0.9.9' : a()),
    ],
    [
      'exits 1',
      () => {
        throw new Error('exit 1');
      },
    ],
    ['prints invalid JSON', (args: string[]) => (args[0] === '--version' ? 'pinax 1.0.0' : '{no')],
    [
      'fails on list',
      (args: string[], a: () => string) => (args[0] === 'list' ? '{"result":null}' : a()),
    ],
  ])('falls back to gh when pinax %s', (_name, pinax) => {
    const without = run();
    const result = run({ pinax });
    expect(result.json).toBe(without.json);
    expect(result.ghCalls).toEqual(without.ghCalls);
  });

  it('reads a child pinax does not have and a blocker of unknown state with gh', () => {
    const tracker = [
      issue(11),
      issue(12),
      issue(30, { repo: 'o/x', url: 'https://github.com/o/x/issues/30' }),
    ];
    const blockers = { 12: [{ number: 99, state: null, title: 'somewhere' }] };
    const without = run({ tracker, blockers });
    const result = run({ tracker, blockers, pinax: usable });
    expect(result.json).toBe(without.json);
    expect(result.ghCalls).toEqual([
      'repos/o/r/issues/10/sub_issues',
      'repos/o/r/issues/12/dependencies/blocked_by',
      'repos/o/x/issues/30/dependencies/blocked_by',
    ]);
  });

  it('is not called by resolve', () => {
    const { gh } = fake([[issue(2)]]);
    const calls: string[][] = [];
    const args = ['resolve', '10', '2', '--gist', 'g', '--repo', 'o/r', '--answer-file', answer];
    const pinax = (...a: string[]) => String(calls.push(a));
    expect(
      main(
        args,
        gh,
        () => {},
        () => {},
        pinax,
      ),
    ).toBe(0);
    expect(calls).toEqual([]);
  });
});

describe('map resolve', () => {
  const resolution = () => ({ map: 10, decision: 2, answerFile: answer, gist: 'take A' });
  const line = '- [issue 2](https://github.com/o/r/issues/2): take A';

  it('comments, closes and adds one line to the section, once', () => {
    const { gh, map, writes } = fake([[issue(2)]]);
    expect(resolve(gh, 'o/r', resolution())).toEqual(['comment', 'close', 'map']);
    expect(resolve(gh, 'o/r', resolution())).toEqual([]);
    expect(writes).toEqual(['comment', 'close', 'body']);
    // the line follows the last content of the section, the fenced heading included
    expect(map.body).toBe(BODY.replace('```\r\n\r\n## Not', `\`\`\`\r\n\r\n${line}\r\n\r\n## Not`));
  });

  it('appends to a list without a blank line', () => {
    const body = '## Destination\n\nx\n\n## Decisions so far\n\n- a\n\n## Notes\n';
    const { gh, map } = fake([[issue(2)]], body);
    resolve(gh, 'o/r', resolution());
    expect(map.body).toBe(body.replace('- a\n', `- a\n${line}\n`));
  });

  it('writes to Out of scope with --out-of-scope', () => {
    const { gh, map } = fake([[issue(2)]]);
    resolve(gh, 'o/r', { ...resolution(), outOfScope: true });
    expect(map.body).toBe(
      BODY.replace(
        '## Out of scope\r\n\r\n## Notes',
        `## Out of scope\r\n\r\n${line}\r\n\r\n## Notes`,
      ),
    );
  });

  it.each([
    ['no map', '2', 'full', '## Notes\n', /is no map/],
    ['no child', '7', 'full', BODY, /no child of the map/],
    ['no decision label', '6', 'full', BODY, /no decision:<type> label/],
    ['an empty answer', '2', 'empty', BODY, /is empty/],
  ])('exits 1 and writes nothing for %s', (_name, decision, file, body, message) => {
    const { gh, writes } = fake([[issue(2), issue(6, { labels: ['feature'] })]], body);
    const errors: string[] = [];
    const args = ['resolve', '10', decision, '--gist', 'g', '--repo', 'o/r'];
    args.push('--answer-file', file === 'empty' ? empty : answer);
    expect(
      main(
        args,
        gh,
        () => {},
        (text) => errors.push(text),
      ),
    ).toBe(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^error: /);
    expect(errors[0]).toMatch(message);
    expect(writes).toEqual([]);
  });
});
