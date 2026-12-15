// #1218: the review tier follows the risk level of the pull request, with a floor from the diff. The loop
// over the fake harness (the same scenarios as the leaf flow in deliver-leaf.test.ts), and the floor itself.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  baselineFilesOf,
  baselineListAt,
  reviewFloor,
  testListAt,
  testSignalsOf,
  verifierListAt,
} from '../../../skills/delivery/deliver/scripts/review-floor.mts';
import { startAction } from '../../../skills/delivery/deliver/scripts/leaf-brief.mts';
import { protectedList } from '../../../skills/delivery/deliver/scripts/protected-paths.mts';
import type { DiffFile, Tracker } from '../../../skills/delivery/deliver/scripts/tracker.mts';
import {
  ADDED_CHARACTERS,
  FILE_CONTENT,
  create,
} from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import { createFakeGh } from '../../helpers/fake-gh';
import { type Scenario, fixture, loop } from './deliver/run-loop';

fixture();

describe('deliver loop: the review model by risk', () => {
  async function run(id: number, more: Partial<Scenario>) {
    const title = `[PBI] feat: risk ${id}`;
    const out = await loop(
      {
        items: [{ id, title }],
        repositories: {
          'fake/repo': {
            issues: [{ number: id, title, labels: ['pbi'], body: '' }],
          },
        },
        shared: true,
        ...more,
      },
      { args: ['--base', 'release/next'] },
    );
    // 3: a high risk is handed over after the review
    expect([0, 3]).toContain(out.status);
    return out.results[0]!.sessions!.filter((s) => s.role === 'review').map(
      ({ model, tier, tierFrom }) => [model, tier, tierFrom],
    );
  }
  const haiku = ['haiku', 'fast', 'risk'];

  it('reviews a low risk with haiku and a high one with opus', async () => {
    expect(await run(601, { risks: { 601: 'low' } })).toEqual([haiku]);
    expect(await run(602, { risks: { 602: 'high' } })).toEqual([['opus', 'strong', 'risk']]);
  });

  it('reviews a low risk on a large diff with opus', async () => {
    const diff = [{ path: 'src/a.ts', lines: 401, characters: 900 }];
    expect(await run(603, { risks: { 603: 'low' }, diff })).toEqual([['opus', 'strong', 'floor']]);
  });

  it('records a stated low risk on a workflow change as high (#1757)', async () => {
    const title = '[PBI] feat: risk 605';
    const out = await loop(
      {
        items: [{ id: 605, title }],
        repositories: {
          'fake/repo': { issues: [{ number: 605, title, labels: ['pbi'], body: '' }] },
        },
        shared: true,
        risks: { 605: 'low' },
        files: ['.github/workflows/ci.yml', 'test/a.test.ts'],
      },
      { args: ['--base', 'release/next'] },
    );
    expect(out.results[0]!.risk).toBe('high');
  });

  it('reviews again with opus after a fix round that raises the risk to high', async () => {
    expect(
      await run(604, {
        risks: { 604: ['low', 'high'] },
        verdicts: ['changes'],
      }),
    ).toEqual([haiku, ['opus', 'strong', 'risk']]);
  });
});

describe('reviewFloor', () => {
  const floor = (
    diff: DiffFile[] | 'throw',
    files: Record<string, string[]> = {},
    fixRounds = 0,
  ) => {
    const tracker = {
      diffOf: () => {
        if (diff === 'throw') throw new Error('HTTP 500\nmore');
        return diff;
      },
      // [base, head] of a file
      fileAt: (sha: string, file: string) => files[file]?.[sha === 'base' ? 0 : 1],
    } as unknown as Tracker;
    return reviewFloor({
      tracker,
      refs: () => ({ base: 'base', head: 'head' }),
      protectedPaths: () => protectedList(undefined),
      verifierPaths: (base) => verifierListAt(tracker, base),
      testPaths: (base) => testListAt(tracker, base),
      baselinePaths: (base) => baselineListAt(tracker, base),
      fixRounds,
    });
  };
  const aTest: DiffFile = { path: 'test/a.test.ts', lines: 0, characters: 0 };
  const many = (count: number, lines: number): DiffFile[] =>
    Array.from({ length: count }, (_, i) => ({
      path: `src/${i}.ts`,
      lines,
      characters: 20,
    }));

  it('passes 400 lines in 15 unprotected files', () => {
    const big = {
      path: 'src/big.ts',
      lines: 386,
      characters: 40_000 - 13 * 20,
    };
    expect(floor([...many(13, 1), big, aTest])).toBeUndefined();
  });

  it('passes a rename without a content change', () => {
    const renamed = {
      path: 'b.png',
      previousPath: 'a.png',
      lines: 0,
      characters: 0,
    };
    expect(floor([renamed])).toBeUndefined();
  });

  it.each<[string, DiffFile[] | 'throw', string]>([
    ['401 lines', [{ path: 'a.ts', lines: 401, characters: 900 }], 'changes more than 400 lines'],
    [
      '40001 characters in two files',
      [
        { path: 'a.js', lines: 1, characters: 40_000 },
        { path: 'b.js', lines: 1, characters: 1 },
      ],
      'changes more than 40000 characters in added lines',
    ],
    [
      'a file without diff text',
      [{ path: 'a.bin', lines: 0 }],
      'the diff cannot be read (no diff of a.bin)',
    ],
    ['16 files', many(16, 0), 'changes more than 15 files'],
    [
      'a protected path',
      [{ path: '.github/dependabot.yml', lines: 1, characters: 20 }],
      'changes protected paths (.github/dependabot.yml)',
    ],
    [
      'a rename out of a protected path',
      [{ path: 'a.md', previousPath: '.claude/a.md', lines: 0, characters: 0 }],
      'changes protected paths (.claude/a.md)',
    ],
    ['an unreadable diff', 'throw', 'the diff cannot be read (HTTP 500)'],
  ])('applies for %s', (_, diff, reason) => {
    expect(floor(diff)).toBe(reason);
  });

  describe('workflow and code-owner files (#1757)', () => {
    const touch = (...paths: string[]) => paths.map((path) => ({ path, lines: 1, characters: 20 }));
    it.each([
      '.github/workflows/ci.yml',
      '.github/actions/setup/action.yml',
      '.github/CODEOWNERS',
      'CODEOWNERS',
      'docs/CODEOWNERS',
    ])('names %s', (file) => {
      expect(floor(touch(file))).toBe(`changes workflow or code-owner files (${file})`);
    });
    it('names them even when the protected list leaves .github/ out', () => {
      const tracker = {
        diffOf: () => touch('.github/workflows/ci.yml'),
        fileAt: () => undefined,
      } as unknown as Tracker;
      expect(
        reviewFloor({
          tracker,
          refs: () => ({ base: 'base', head: 'head' }),
          protectedPaths: () => [],
          verifierPaths: () => [],
          testPaths: () => [],
          baselinePaths: () => [],
          fixRounds: 0,
        }),
      ).toBe('changes workflow or code-owner files (.github/workflows/ci.yml)');
    });
    it('names the old name of a rename out of the workflow directory', () => {
      expect(
        floor([
          { path: 'old/ci.yml', previousPath: '.github/workflows/ci.yml', lines: 0, characters: 0 },
        ]),
      ).toBe('changes workflow or code-owner files (.github/workflows/ci.yml)');
    });
    it('leaves other files under .github/ to the protected list', () => {
      expect(floor(touch('.github/workflows-notes.md'))).toBe(
        'changes protected paths (.github/workflows-notes.md)',
      );
    });
  });

  describe('verifier files', () => {
    const touch = (...paths: string[]) => paths.map((path) => ({ path, lines: 1, characters: 20 }));
    it.each([
      'scripts/check-changed.ps1',
      '.oxlintrc.json',
      'sgconfig.yml',
      'ast-grep/rules/a.yml',
      'pkg/tsconfig.base.json',
      'tools/check-foo-ratchet.mts',
      'vitest.config.ts',
    ])('names %s', (file) => {
      expect(floor(touch(file))).toBe(`changes verifier files (${file})`);
    });
    it('does not raise the tier for a ratchet baseline', () => {
      expect(floor(touch('.ratchet/baseline.json', 'src/a.test.ts'))).toBeUndefined();
    });
    it('names the old name of a rename', () => {
      const renamed = [
        {
          path: 'a.md',
          previousPath: '.editorconfig',
          lines: 0,
          characters: 0,
        },
      ];
      expect(floor(renamed)).toBe('changes verifier files (.editorconfig)');
    });
    it('replaces the list by the config at the merge base', () => {
      const config = {
        'config.json': undefined,
        '.agents/config.json': [JSON.stringify({ deliver: { verifierPaths: ['x.cfg'] } })],
      };
      expect(floor(touch('.oxlintrc.json'), config as never)).toBeUndefined();
      expect(floor(touch('conf/x.cfg'), config as never)).toBe(
        'changes verifier files (conf/x.cfg)',
      );
    });
    it('fails closed on an invalid list', () => {
      const bad = {
        '.agents/config.json': [JSON.stringify({ deliver: { verifierPaths: 'x' } })],
      };
      expect(floor(touch('src/a.ts'), bad)).toContain('the diff cannot be read');
    });
  });

  describe('test signals', () => {
    const touch = (...paths: string[]) => paths.map((path) => ({ path, lines: 1, characters: 20 }));
    const config = (testPaths: unknown) => ({
      '.agents/config.json': [JSON.stringify({ deliver: { testPaths } })],
    });

    it('raises the tier for source files without a test file, and names them', () => {
      expect(floor(touch('src/a.ts', 'b/c.py', 'README.md'))).toBe(
        'changes source files and no test file (src/a.ts, b/c.py)',
      );
    });
    it.each([
      'test/x.ts',
      'a/Tests/x.cs',
      'src/__tests__/a.js',
      'src/a.spec.ts',
      'pkg/a_test.go',
      'py/test_a.py',
      'App.Tests/Helper.cs',
      'src/OrderTests.cs',
    ])('counts %s as a test', (file) => {
      expect(floor(touch('src/a.ts', file))).toBeUndefined();
    });
    it('raises nothing for docs, site pages and config files', () => {
      expect(
        floor(
          touch(
            'README.md',
            'docs/x.ts',
            'site/.vitepress/theme/index.ts',
            'a/x.json',
            'knip.config.ts',
          ),
        ),
      ).toBeUndefined();
    });
    it('raises the tier for a test change from fix round 3 on', () => {
      const diff = touch('src/a.ts', 'src/a.test.ts');
      expect(floor(diff, {}, 2)).toBeUndefined();
      expect(floor(diff, {}, 3)).toBe('changes test files after 3 fix rounds (src/a.test.ts)');
      expect(floor(diff, {}, 4)).toContain('after 4 fix rounds');
    });
    it('replaces the list by the config at the merge base', () => {
      expect(floor(touch('src/a.ts', 'checks/a.ts'), config(['checks/']))).toBeUndefined();
      expect(floor(touch('src/a.ts', 'test/a.ts'), config(['checks/']))).toBe(
        'changes source files and no test file (src/a.ts, test/a.ts)',
      );
    });
    it.each(['x', [1], ['']])('fails closed on the invalid list %j', (testPaths) => {
      expect(floor(touch('README.md'), config(testPaths))).toContain(
        'deliver.testPaths is not a list of paths',
      );
    });
    it('gives the files of both signals on their own', () => {
      const signals = (paths: string[], fixRounds: number) =>
        testSignalsOf({
          tracker: { diffOf: () => touch(...paths) } as unknown as Tracker,
          refs: () => ({ base: 'base', head: 'head' }),
          testPaths: () => ['*.test.*'],
          fixRounds,
        });
      expect(signals(['a.ts'], 3)).toEqual({ untested: ['a.ts'], lateTests: [] });
      expect(signals(['a.ts', 'a.test.ts'], 3)).toEqual({
        untested: [],
        lateTests: ['a.test.ts'],
      });
    });
  });

  it('judges a manifest as the guard does: dependencies alone are no hit', () => {
    const diff = [{ path: 'package.json', lines: 2, characters: 40 }];
    const pkg = (version: string, scripts = {}) =>
      JSON.stringify({ dependencies: { a: version }, scripts });
    expect(floor(diff, { 'package.json': [pkg('1'), pkg('2')] })).toBeUndefined();
    expect(floor(diff, { 'package.json': [pkg('1'), pkg('1', { x: 'y' })] })).toContain(
      'package.json: scripts',
    );
  });
});

// the fake `gh` is a POSIX script
describe.skipIf(process.platform === 'win32')('diffOf of the GitHub tracker', () => {
  /** `blob`: the blob of every file at the merge base. */
  function diffOf(answer: object[], blob = 'old') {
    const dir = mkdtempSync(path.join(tmpdir(), 'diff-of-'));
    const fake = createFakeGh(
      dir,
      `(call) => { const all = call.args.join(' ');
        return { rest: all.includes('compare/b...h') ? ${JSON.stringify(JSON.stringify(answer))}
          : all.includes('contents/') ? '${blob}' : 'o/r' }; }`,
    );
    const saved = process.env.PATH;
    process.env.PATH = `${fake.bin}${path.delimiter}${saved}`;
    try {
      const context = {
        cwd: dir,
        base: 'main',
        selection: {},
        trustAuthors: false,
      };
      return create(context).diffOf('b', 'h');
    } finally {
      process.env.PATH = saved;
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const file = {
    filename: 'b.ts',
    previous_filename: null,
    status: 'modified',
    sha: 'new',
    additions: 3,
    deletions: 2,
    characters: 50,
  };
  const renamed = {
    ...file,
    filename: 'c.png',
    previous_filename: 'a.png',
    status: 'renamed',
    additions: 0,
    deletions: 0,
    characters: null,
  };

  it('sums added and deleted lines and keeps the old name of a rename', () => {
    expect(diffOf([file, { ...file, filename: 'c.ts', previous_filename: 'a.ts' }])).toEqual([
      { path: 'b.ts', lines: 5, characters: 50 },
      { path: 'c.ts', previousPath: 'a.ts', lines: 5, characters: 50 },
    ]);
  });

  it('leaves the characters of a file without a patch unset', () => {
    expect(diffOf([{ ...file, additions: 0, deletions: 0, characters: null }])).toEqual([
      { path: 'b.ts', lines: 0 },
    ]);
  });

  it('counts a rename without a patch as empty only for the same content', () => {
    const entry = { path: 'c.png', previousPath: 'a.png', lines: 0 };
    expect(diffOf([renamed], 'new')).toEqual([{ ...entry, characters: 0 }]);
    expect(diffOf([renamed], 'old')).toEqual([entry]);
  });

  // the fake `gh` runs no jq: the filter is run on its own, where jq is installed
  it.skipIf(spawnSync('jq', ['--version']).status !== 0)(
    'counts the characters of the added lines only',
    () => {
      const count = (patch?: string) =>
        spawnSync('jq', [ADDED_CHARACTERS], {
          input: JSON.stringify({ patch }),
          encoding: 'utf8',
        }).stdout.trim();
      const long = 'x'.repeat(50_000);
      expect(count(`@@ -1,2 +1,2 @@ ${long}\n ${long}\n-${long}\n+abc\n+\n+de`)).toBe('5');
      expect(count('@@ -1 +0,0 @@\n-gone')).toBe('0');
      expect(count()).toBe('null');
    },
  );

  it('throws for a file without its line counts', () => {
    expect(() => diffOf([{ ...file, additions: null }])).toThrow('incomplete diff');
  });
});

// the fake `gh` is a POSIX script
describe.skipIf(process.platform === 'win32')('fileAt of the GitHub tracker', () => {
  /** `out`: what `gh` prints for the contents call, after its jq filter. */
  function withTracker<T>(out: string, use: (tracker: Tracker) => T): T {
    const dir = mkdtempSync(path.join(tmpdir(), 'file-at-'));
    const fake = createFakeGh(
      dir,
      `(call) => ({ rest: call.args.join(' ').includes('contents/') ? ${JSON.stringify(out)} : 'o/r' })`,
    );
    const saved = process.env.PATH;
    process.env.PATH = `${fake.bin}${path.delimiter}${saved}`;
    try {
      return use(create({ cwd: dir, base: 'main', selection: {}, trustAuthors: false }));
    } finally {
      process.env.PATH = saved;
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('reads an empty file as empty and rejects what is no file', () => {
    expect(withTracker('', (tracker) => tracker.fileAt('h', 'x.txt'))).toBe('');
    expect(() => withTracker('-', (tracker) => tracker.fileAt('h', 'dir'))).toThrow(
      'dir is not a file',
    );
  });

  it('keeps the tier of the risk for an entry baseline lowered to empty', () => {
    const name = 'scripts/ratchets/baselines/todo.txt';
    const reason = withTracker('', (github) =>
      baselineFilesOf({
        tracker: {
          diffOf: () => [{ path: name, lines: 1, characters: 0 }],
          fileAt: (sha: string, file: string) => github.fileAt(sha, file),
        } as unknown as Tracker,
        refs: () => ({ base: 'b', head: 'h' }),
        baselinePaths: () => [name.split('/').at(-1)!],
      }),
    );
    expect(reason).toEqual([]);
  });

  // the fake `gh` runs no jq: the filter is run on its own, where jq is installed
  it.skipIf(spawnSync('jq', ['--version']).status !== 0)('tells an empty file from no file', () => {
    const filtered = (answer: object) =>
      spawnSync('jq', ['-r', FILE_CONTENT], {
        input: JSON.stringify(answer),
        encoding: 'utf8',
      }).stdout.trim();
    expect(filtered({ type: 'file', content: '', size: 0 })).toBe('');
    expect(filtered({ type: 'file', content: 'YQ==', size: 1 })).toBe('YQ==');
    expect(filtered({ type: 'file', content: '', size: 2_000_000 })).toBe('-');
    expect(filtered([{ type: 'file' }] as object)).toBe('-');
    expect(filtered({ type: 'symlink' })).toBe('-');
  });
});

describe('reviewFloor: baselines', () => {
  const file = 'scripts/x.baseline.json';
  const entries = 'scripts/ratchets/baselines/todo.txt';
  const floor = (
    files: Record<string, [string | undefined, string | undefined]>,
    diff: Partial<DiffFile>[] = Object.keys(files)
      .filter((path) => !path.startsWith('.agents/'))
      .map((path) => ({ path })),
  ) => {
    const tracker = {
      diffOf: () => diff.map((d) => ({ lines: 1, characters: 9, ...d })),
      fileAt: (sha: string, name: string) => files[name]?.[sha === 'base' ? 0 : 1],
    } as unknown as Tracker;
    return reviewFloor({
      tracker,
      refs: () => ({ base: 'base', head: 'head' }),
      protectedPaths: () => [],
      verifierPaths: () => [],
      testPaths: (base) => testListAt(tracker, base),
      baselinePaths: (base) => baselineListAt(tracker, base),
      fixRounds: 0,
    });
  };
  const reason = (name: string) => `adds or raises a baseline (${name})`;

  it.each<[string, string, string | undefined, string]>([
    ['a higher count', file, '{"a":1}', '{"a":2}'],
    ['a new key', file, '{"a":1}', '{"a":1,"b":1}'],
    ['a new file', file, undefined, '{}'],
    ['a higher budget', 'budget.json', '{"maxKb":200}', '{"maxKb":400}'],
    ['a new element', 'lint-baseline.json', '[{"f":"a"}]', '[{"f":"a"},{"f":"b"}]'],
    ['a changed text value', 'budget.json', '{"max":"200kb"}', '{"max":"400kb"}'],
    ['a new line', entries, 'a\n', 'a\nb\n'],
    ['an unparseable file', file, '{"a":1}', '{'],
  ])('is strong for %s', (_, name, before, after) => {
    expect(floor({ [name]: [before, after] })).toBe(reason(name));
  });

  it.each<[string, string, string, string | undefined]>([
    ['a lower count and a removed key', file, '{"a":2,"b":1}', '{"a":1}'],
    ['a key with the count 0', file, '{}', '{"a":0}'],
    ['a removed line', entries, 'a\nb\n', 'b\n'],
    ['a removed element', 'lint-baseline.json', '[{"f":"a"},{"f":"b"}]', '[{"f":"b"}]'],
    ['a deleted file', file, '{"a":1}', undefined],
  ])('keeps the tier of the risk for %s', (_, name, before, after) => {
    expect(floor({ [name]: [before, after] })).toBeUndefined();
  });

  it('takes a key under a renamed path as its old key', () => {
    const diff = [{ path: file }, { path: 'docs/b.md', previousPath: 'docs/a.md' }];
    expect(floor({ [file]: ['{"docs/a.md":2}', '{"docs/b.md":2}'] }, diff)).toBeUndefined();
    expect(floor({ [file]: ['{"docs/a.md":2}', '{"docs/b.md":3}'] }, diff)).toBe(reason(file));
  });

  it('takes a file renamed to a baseline name as a new one', () => {
    const diff = [{ path: file, previousPath: 'x.json' }];
    expect(floor({ [file]: [undefined, '{}'], 'x.json': ['{}', undefined] }, diff)).toBe(
      reason(file),
    );
  });

  it('replaces the default list with deliver.baselinePaths', () => {
    const config = JSON.stringify({ deliver: { baselinePaths: ['limits.json'] } });
    const files = {
      '.agents/config.json': [config, config] as [string, string],
      'limits.json': ['{"a":1}', '{"a":2}'] as [string, string],
      [file]: ['{"a":1}', '{"a":2}'] as [string, string],
    };
    expect(floor(files)).toBe(reason('limits.json'));
  });
});

describe('the brief of a review step', () => {
  const brief = (verifierFiles?: string[], more: Record<string, string[]> = {}) => {
    const started = {
      type: 'step.started',
      task: '#9',
      step: { name: 'review-1', n: 1, text: 'review' },
      deliver: {
        role: 'reviewer',
        base: 'main',
        branch: 'feat/9-x',
        pr: 'https://x/pull/3',
        number: 3,
        head: 'abc',
        model: 'opus',
        tier: 'strong',
        verdictFile: '/tmp/v.json',
        ...(verifierFiles && { verifierFiles }),
        ...more,
      },
    };
    return (startAction(9, started as never, {}) as { brief: string }).brief;
  };

  it('lists the verifier files and asks whether the change weakens a check', () => {
    const text = brief(['.oxlintrc.json', 'scripts/check-changed.ps1']);
    expect(text).toContain('.oxlintrc.json, scripts/check-changed.ps1');
    expect(text).toContain('weakens a check');
  });

  it('says nothing about them without any', () => {
    expect(brief()).not.toContain('weakens a check');
    expect(brief()).not.toContain('test file');
  });

  it('lists the baseline files and asks whether the change accepts new violations', () => {
    const text = brief(undefined, { baselineFiles: ['a.baseline.json'] });
    expect(text).toContain('baseline files: a.baseline.json.');
    expect(text).toContain('accepts new violations');
  });

  it('names the source files without a test and the late test changes', () => {
    expect(brief(undefined, { untestedFiles: ['src/a.ts'] })).toContain('no test file: src/a.ts.');
    expect(brief(undefined, { lateTestFiles: ['a.test.ts'] })).toContain(
      'changes test files: a.test.ts.',
    );
  });
});
