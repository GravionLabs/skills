// Gate `guard` of a ready issue (#1427, #1459): within the plan the ready mark accepted, no level hands over,
// a protected path the Technical Notes name passes and a workflow change never does.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Compare,
  guardCheck,
  readyOf,
} from '../../../skills/delivery/deliver/scripts/gates/guard.mts';
import { runGate } from '../../../skills/delivery/deliver/scripts/gates/result.mts';
import { reasonCode } from '../../../skills/delivery/deliver/scripts/events.mts';
import { protectedList } from '../../../skills/delivery/deliver/scripts/protected-paths.mts';
import { bodyHash, markComment } from '../../../skills/delivery/planner/scripts/ready-mark.mts';

const skill = path.resolve(__dirname, '../../../skills/delivery/deliver');
const script = path.join(skill, 'scripts/gates/guard.mts');
const LIST = protectedList(undefined);

const pkg = (extra: object) => JSON.stringify({ name: 'x', dependencies: { a: '1' }, ...extra });
/** `package.json` changes its scripts: a hit, not dependency-only. */
const compare: Compare = {
  refs: () => ({ base: 'base-sha', head: 'head-sha' }),
  fileAt: (sha, file) =>
    file === 'package.json' ? pkg(sha === 'base-sha' ? {} : { scripts: { x: 'y' } }) : undefined,
};
const ready = (...named: string[]) => ({ named });

describe('guardCheck of a ready issue', () => {
  it('passes every level: the level hands nothing over (#1459)', () => {
    for (const risk of ['low', 'medium', 'high'])
      expect(guardCheck({ files: ['src/a.ts'], risk, merge: true, ready: ready() })).toEqual({
        result: 'pass',
        reason: 'ready issue',
        evidence: { ready: true, risk },
      });
  });

  it('passes a level above the issue and says raised', () => {
    expect(
      guardCheck({
        files: ['src/a.ts'],
        risk: 'high',
        raised: true,
        merge: true,
        ready: ready(),
      }),
    ).toMatchObject({ result: 'pass', evidence: { ready: true, risk: 'high', raised: true } });
  });

  it('passes a named protected path, hands an unnamed one over', () => {
    const named = ready('package.json');
    expect(
      guardCheck({ files: ['package.json'], compare, protectedList: LIST, ready: named }),
    ).toMatchObject({ result: 'pass' });
    expect(
      guardCheck({
        files: ['package.json', 'pnpm-workspace.yaml'],
        compare,
        protectedList: LIST,
        ready: named,
      }),
    ).toEqual({
      result: 'owner',
      reason: 'protected path not named in the ready issue: pnpm-workspace.yaml, merge it yourself',
      evidence: { hits: ['pnpm-workspace.yaml'], ready: true },
    });
  });

  it('hands a workflow change over, named or not', () => {
    const files = ['.github/workflows/ci.yml'];
    for (const named of [ready('.github/workflows/ci.yml'), ready()])
      expect(guardCheck({ files, protectedList: [], ready: named })).toEqual({
        result: 'owner',
        reason: 'workflow change (.github/workflows/ci.yml), merge it yourself',
        evidence: { workflows: files, ready: true },
      });
  });

  it('still hands a pull request without a level over', () => {
    expect(guardCheck({ files: [], merge: true, ready: ready() })).toEqual({
      result: 'owner',
      reason: 'no risk level in ## Risk of the pull request, merge it yourself',
      evidence: { risk: null, ready: true },
    });
  });

  it('gives the new reasons the code of protected paths', () => {
    expect(reasonCode('workflow change (.github/workflows/ci.yml), merge it yourself')).toBe(
      'deliver.protected-paths',
    );
    expect(reasonCode('protected path not named in the ready issue: x, merge it yourself')).toBe(
      'deliver.protected-paths',
    );
  });
});

describe('guardCheck with deliver.mergeProtected (#1728)', () => {
  const ci = '.github/workflows/ci.yml';
  it('passes a workflow change and an unnamed protected path of a ready issue', () => {
    expect(
      guardCheck({
        files: [ci, 'package.json', 'pnpm-workspace.yaml'],
        compare,
        protectedList: LIST,
        risk: 'high',
        merge: true,
        ready: ready(),
        mergeProtected: true,
      }),
    ).toEqual({
      result: 'pass',
      reason: 'ready issue',
      evidence: { ready: true, risk: 'high', mergeProtected: true },
    });
  });

  it('passes a protected path without a ready mark and says the paths were not checked', () => {
    expect(
      guardCheck({
        files: ['.agents/config.json', ci],
        protectedList: LIST,
        risk: 'low',
        merge: true,
        mergeProtected: true,
      }),
    ).toEqual({
      result: 'pass',
      reason: 'paths not checked (deliver.mergeProtected)',
      evidence: { mergeProtected: true },
    });
  });

  it('still hands over without a level and with unreadable files', () => {
    expect(
      guardCheck({ files: [ci], merge: true, ready: ready(), mergeProtected: true }),
    ).toMatchObject({
      result: 'owner',
      reason: 'no risk level in ## Risk of the pull request, merge it yourself',
    });
    expect(
      guardCheck({ files: { error: 'HTTP 502' }, risk: 'low', merge: true, mergeProtected: true }),
    ).toMatchObject({
      result: 'owner',
      reason: 'could not read the changed files (HTTP 502), merge it yourself',
    });
  });

  it('hands over as before without the key', () => {
    expect(guardCheck({ files: [ci], ready: ready(ci) })).toMatchObject({ result: 'owner' });
    expect(guardCheck({ files: ['.agents/config.json'], protectedList: LIST })).toMatchObject({
      result: 'owner',
    });
  });
});

describe('readyOf', () => {
  const body = '## What\n\nx\n\n## Technical notes\n\nFiles: `package.json`, `src/a.ts`.\n';
  const mark = {
    id: 1,
    body: markComment(bodyHash(body), '2026-12-04'),
    authorAssociation: 'OWNER',
    author: 'owner',
  };
  const tracker = (state: Partial<{ body: string; labels: string[]; comments: unknown[] }>) => ({
    issueMark: () => ({ body, labels: ['ready'], comments: [mark], ...state }) as never,
    canWrite: (login: string) => login !== 'reader',
  });

  it('names the files of the Technical Notes of a ready issue', async () => {
    const out = await readyOf(tracker({}), 7);
    expect(out?.named).toEqual(expect.arrayContaining(['package.json', 'src/a.ts']));
  });

  it.each([
    ['no label', { labels: [] }],
    ['an edit after the mark', { body: `${body}more\n` }],
    ['a mark of an outsider', { comments: [{ ...mark, authorAssociation: 'NONE' }] }],
    ['a mark of an author without write access', { comments: [{ ...mark, author: 'reader' }] }],
  ])('is no ready issue with %s', async (_name, state) => {
    await expect(readyOf(tracker(state), 7)).resolves.toBeUndefined();
  });

  it('is no ready issue for a tracker without the read or a failing one', async () => {
    await expect(readyOf({}, 7)).resolves.toBeUndefined();
    const failing = {
      issueMark: () => {
        throw new Error('HTTP 500');
      },
    };
    await expect(readyOf(failing, 7)).resolves.toBeUndefined();
  });
});

describe('guard CLI of a ready issue', () => {
  let repo: string;
  let fake: string;
  const tracker = path.resolve(__dirname, 'deliver/tracker');

  beforeAll(() => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gate-guard-ready-'));
    repo = path.join(dir, 'repo');
    fake = path.join(dir, 'fake');
    mkdirSync(path.join(repo, '.agents'), { recursive: true });
    mkdirSync(fake);
    execFileSync('git', ['init', '-q', repo]);
    writeFileSync(path.join(repo, '.agents/config.json'), '{}');
  });
  afterAll(() => rmSync(path.dirname(repo), { recursive: true, force: true }));

  /** Issue #7 (branch `feat/7-fake`) at `medium`, naming `notes` in its Technical Notes; `marked` sets the mark. */
  const run = ({
    risk,
    files,
    notes = 'src/a.ts',
    marked = true,
    extra = '',
    config = { base: JSON.stringify({ deliver: { mergeRisk: 'low' } }) },
  }: {
    risk: string;
    files?: string[];
    notes?: string;
    marked?: boolean;
    /** `.agents/config.json` at the merge base and at the head of the pull request. */
    config?: { base?: string; head?: string };
    /** More lines of `## Risk` of the pull request. */
    extra?: string;
  }) => {
    const body = `## Risk\n\nLevel: medium. Why.\n\n## Technical notes\n\nFiles: \`${notes}\`.\n`;
    writeFileSync(path.join(fake, 'body-7'), `## Risk\n\nLevel: ${risk}. x.\n${extra}`);
    const mark = {
      body: markComment(bodyHash(body), '2026-12-04'),
      authorAssociation: 'OWNER',
      author: 'owner',
    };
    writeFileSync(
      path.join(fake, 'scenario.json'),
      JSON.stringify({
        items: [{ id: 7, title: 'x', body, labels: ['ready'], comments: marked ? [mark] : [] }],
        // default: a key the guard no longer reads (#1459)
        projectConfig: config,
        ...(files && { files }),
      }),
    );
    return runGate(script, ['7', '--tracker', 'fake'], {
      cwd: repo,
      env: { ...process.env, DELIVER_TRACKER_DIR: tracker, FAKE_DIR: fake, DELIVER_TICK_MS: '1' },
    });
  };

  it('passes a raised level and says raised', async () => {
    await expect(run({ risk: 'high' })).resolves.toMatchObject({
      result: 'pass',
      evidence: { pr: 7, ready: true, risk: 'high', raised: true },
    });
  });

  it('passes a named protected path, hands a workflow change over', async () => {
    await expect(
      run({ risk: 'medium', files: ['pnpm-workspace.yaml'], notes: 'pnpm-workspace.yaml' }),
    ).resolves.toMatchObject({ result: 'pass' });
    const ci = '.github/workflows/ci.yml';
    await expect(run({ risk: 'medium', files: [ci], notes: ci })).resolves.toMatchObject({
      result: 'owner',
      reason: `workflow change (${ci}), merge it yourself`,
    });
  });

  it('takes the level of the issue for a lower one, a Lowered line or Merge: lead of the pull request', async () => {
    const extra = 'Lowered: only the docs of the format changed.\nMerge: lead.\n';
    await expect(run({ risk: 'low', extra })).resolves.toMatchObject({
      result: 'pass',
      evidence: { ready: true, risk: 'medium' },
    });
  });

  it('merges a workflow change with deliver.mergeProtected at the merge base, not at the head (#1728)', async () => {
    const ci = '.github/workflows/ci.yml';
    const on = JSON.stringify({ deliver: { mergeProtected: true } });
    await expect(
      run({ risk: 'medium', files: [ci, 'package.json'], config: { base: on } }),
    ).resolves.toMatchObject({ result: 'pass', evidence: { ready: true, mergeProtected: true } });
    await expect(
      run({ risk: 'medium', files: [ci], config: { base: '{}', head: on } }),
    ).resolves.toMatchObject({
      result: 'owner',
      reason: `workflow change (${ci}), merge it yourself`,
    });
  });

  it('honours no named protected path without a valid mark', async () => {
    await expect(
      run({
        risk: 'medium',
        files: ['pnpm-workspace.yaml'],
        notes: 'pnpm-workspace.yaml',
        marked: false,
      }),
    ).resolves.toMatchObject({
      result: 'owner',
      reason: expect.stringMatching(/^changes protected paths \(pnpm-workspace\.yaml/),
    });
  });
});
