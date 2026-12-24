// When the loop deletes the branch of a merged issue that another one is stacked on (#1983).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { branchCalls, first, issue, loop } from './deliver/loop-run.ts';

describe('loop/main.mts: the branch of a merged issue with follow-ups', () => {
  it('keeps the branch of a merged issue for a follow-up whose first worker still runs, deletes it after it', async () => {
    const o = await loop(
      {
        branches: [],
        mergeMs: 400,
        issues: [issue(12, { body: 'Touches: src/a.mjs' }), issue(13, { body: 'Touches: src/' })],
      },
      ['12', '13'],
      { plan: { 13: { work: ['pr-late'] } } },
    );
    expect(o.status).toBe(0);
    expect(first(o, 13)).toMatchObject({ base: 'feat/12-thing' });
    expect(branchCalls(o)).toEqual([
      'merge 100',
      'retarget 101',
      'merge 101',
      'delete feat/13-thing',
      'delete feat/12-thing',
    ]);
  });

  it('deletes the branch of an issue with two follow-ups once, after the last of them', async () => {
    const o = await loop(
      {
        branches: [],
        mergeMs: 400,
        issues: [
          issue(12, { body: 'Touches: src/a.mjs, src/b.mjs' }),
          issue(13, { body: 'Touches: src/a.mjs' }),
          issue(14, { body: 'Touches: src/b.mjs' }),
        ],
      },
      ['12', '13', '14'],
      { plan: { 14: { work: ['pr-late'], review: ['changes', 'approve'] } } },
    );
    expect(o.status).toBe(0);
    for (const nr of [13, 14]) expect(first(o, nr)).toMatchObject({ base: 'feat/12-thing' });
    const calls = branchCalls(o);
    expect(calls.filter((c) => c === 'delete feat/12-thing')).toHaveLength(1);
    const merges = calls.filter((c) => c.startsWith('merge '));
    expect(merges).toHaveLength(3);
    expect(calls.indexOf('delete feat/12-thing')).toBeGreaterThan(calls.indexOf(merges[2]!));
  });

  it('deletes the held branch when the follow-up ends as needs you without a pull request', async () => {
    const o = await loop(
      {
        branches: [],
        mergeMs: 400,
        issues: [
          issue(12, { body: 'Touches: src/a.mjs' }),
          issue(13, { body: 'Touches: src/a.mjs' }),
        ],
      },
      ['12', '13'],
      { plan: { 13: { work: ['question-late'] } } },
    );
    expect(o.status).toBe(2);
    expect(o.stdout).toContain('#13 needs you: the worker asks: which colour?');
    const at = (call: string) => o.calls.findIndex((c) => c.call === call);
    expect(branchCalls(o)).toEqual(['merge 100', 'delete feat/12-thing']);
    expect(at('deleteBranch')).toBeGreaterThan(at('addLabel'));
  });

  it('deletes the held branch when the follow-up is stopped', async () => {
    let atStop = '';
    const o = await loop(
      {
        branches: [],
        mergeMs: 400,
        issues: [
          issue(12, { body: 'Touches: src/a.mjs' }),
          issue(13, { body: 'Touches: src/a.mjs' }),
        ],
      },
      ['12', '13'],
      {
        plan: { 13: { work: ['hang'] } },
        stopWhen: async (dir, stop) => {
          const calls = path.join(dir, 'calls.jsonl');
          // timeout: the loop is a process of its own that runs two sessions
          await vi.waitFor(() => expect(readFileSync(calls, 'utf8')).toContain('removeWorktree'), {
            timeout: 10_000,
          });
          await vi.waitFor(() => expect(existsSync(path.join(dir, 'hanging'))).toBe(true));
          atStop = readFileSync(calls, 'utf8');
          stop();
        },
      },
    );
    expect(o.status).toBe(130);
    expect(atStop).not.toContain('deleteBranch');
    expect(branchCalls(o)).toEqual(['merge 100', 'delete feat/12-thing']);
  });

  it('starts an issue blocked by the merged one while the worker of the follow-up still runs', async () => {
    const o = await loop(
      {
        branches: [],
        mergeMs: 400,
        issues: [
          issue(12, { body: 'Touches: src/a.mjs' }),
          issue(13, { body: 'Touches: src/a.mjs' }),
          issue(14, { body: 'Touches: docs/b.md', blockers: [{ repo: 'o/r', number: 12 }] }),
        ],
      },
      ['12', '13', '14'],
      {
        plan: { 13: { work: ['hang'] } },
        stopWhen: async (dir, stop) => {
          // timeout: the loop is a process of its own that runs three sessions
          await vi
            .waitFor(
              () =>
                expect(readFileSync(path.join(dir, 'sessions.jsonl'), 'utf8')).toContain(
                  '"issue":14',
                ),
              { timeout: 10_000 },
            )
            .finally(stop);
        },
      },
    );
    expect(o.status).toBe(130);
    expect(o.stdout).toContain('stacked on #12');
    expect(first(o, 14)).toMatchObject({ base: 'main' });
  });

  it('stacks nothing on a merged issue whose branch is being deleted', async () => {
    const o = await loop(
      {
        branches: [],
        readyOnDelete: 13,
        issues: [
          issue(12, { body: 'Touches: src/a.mjs' }),
          issue(13, { body: 'Touches: src/a.mjs', ready: false }),
        ],
      },
      ['12', '13', '--watch'],
      {
        stopWhen: async (dir, stop) => {
          // timeout: the loop is a process of its own that runs two sessions
          await vi.waitFor(
            () =>
              expect(readFileSync(path.join(dir, 'calls.jsonl'), 'utf8')).toContain(
                '"call":"close","issue":13',
              ),
            { timeout: 10_000 },
          );
          stop();
        },
      },
    );
    expect(o.stdout).not.toContain('stacked on');
    expect(first(o, 13)).toMatchObject({ base: 'main' });
  });
});
