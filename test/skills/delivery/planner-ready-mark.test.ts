// planner: the ready mark script (#1370), its exported functions with a fake tracker.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGate } from '../../../skills/delivery/deliver/scripts/gates/result.mts';
import { createFakeGh } from '../../helpers/fake-gh';
import {
  type Comment,
  type IssueState,
  type MarkPort,
  bodyHash,
  markComment,
  setMark,
  verifyMark,
} from '../../../skills/delivery/planner/scripts/ready-mark.mts';

// the login `reader` has read access only, `unknown` cannot be read
function fake(state: IssueState) {
  let nextId = 100;
  const port: MarkPort = {
    issue: () => structuredClone(state),
    addLabel: (_n, l) => void state.labels.push(l),
    removeLabel: (_n, l) => void (state.labels = state.labels.filter((x) => x !== l)),
    postComment: (_n, body) =>
      void state.comments.push({ id: nextId++, body, authorAssociation: 'OWNER', author: 'owner' }),
    editComment: (id, body) => {
      const c = state.comments.find((x) => x.id === id) as Comment;
      c.body = body;
    },
    canWrite: (login) => (login === 'unknown' ? undefined : login !== 'reader'),
  };
  return { port, state };
}

describe('ready-mark', () => {
  it('verify passes right after set and fails after an edit of the body', () => {
    const { port, state } = fake({ body: 'text', labels: ['needs-refinement'], comments: [] });
    setMark(port, 1, '2026-12-04');
    expect(state.labels).toEqual(['ready']);
    expect(verifyMark(port, 1).result).toBe('pass');
    state.body = 'text edited';
    const failed = verifyMark(port, 1);
    expect(failed.result).toBe('fail');
    expect(failed.reason).toMatch(/edited/);
  });

  it('a second set on an unchanged issue changes nothing: one marker comment', () => {
    const { port, state } = fake({ body: 'text', labels: [], comments: [] });
    setMark(port, 1, '2026-12-04');
    const again = setMark(port, 1, '2026-12-05');
    expect(again.reason).toMatch(/already/);
    expect(state.comments).toHaveLength(1);
  });

  it('set after an edit updates the one marker comment', () => {
    const { port, state } = fake({ body: 'a', labels: [], comments: [] });
    setMark(port, 1, '2026-12-04');
    state.body = 'b';
    setMark(port, 1, '2026-12-05');
    expect(state.comments).toHaveLength(1);
    expect(state.comments[0]!.body).toContain(bodyHash('b'));
    expect(verifyMark(port, 1).result).toBe('pass');
  });

  it('a label without a marker, and a marker without a label, fail', () => {
    expect(verifyMark(fake({ body: 'a', labels: ['ready'], comments: [] }).port, 1).reason).toMatch(
      /no ready marker/,
    );
    const marker = {
      id: 1,
      body: markComment(bodyHash('a'), 'd'),
      authorAssociation: 'OWNER',
      author: 'owner',
    };
    expect(verifyMark(fake({ body: 'a', labels: [], comments: [marker] }).port, 1).reason).toMatch(
      /no label/,
    );
  });

  it('a marker of a stranger does not count', () => {
    const marker = { id: 1, body: markComment(bodyHash('a'), 'd'), authorAssociation: 'NONE' };
    const r = verifyMark(fake({ body: 'a', labels: ['ready'], comments: [marker] }).port, 1);
    expect(r.result).toBe('fail');
  });

  it.each([
    ['with read access', 'reader'],
    ['whose permission cannot be read', 'unknown'],
  ])('a marker of a collaborator %s does not count', (_name, author) => {
    const marker = {
      id: 1,
      body: markComment(bodyHash('a'), 'd'),
      authorAssociation: 'COLLABORATOR',
      author,
    };
    const r = verifyMark(fake({ body: 'a', labels: ['ready'], comments: [marker] }).port, 1);
    expect(r).toMatchObject({ result: 'fail', reason: '#1 has no ready marker comment' });
  });

  it('the hash ignores CRLF and covers the whole body', () => {
    expect(bodyHash('a\r\nb')).toBe(bodyHash('a\nb'));
    expect(bodyHash('## Risk\nLevel: high.')).not.toBe(bodyHash('## Risk\nLevel: low.'));
  });

  it('set removes both hold labels', () => {
    const { port, state } = fake({
      body: 'a',
      labels: ['needs-refinement', 'needs-decision', 'x'],
      comments: [],
    });
    setMark(port, 1, 'd');
    expect(state.labels.sort()).toEqual(['ready', 'x']);
  });
});

describe('ready-mark.mts verify (fake gh)', () => {
  const script = path.resolve(__dirname, '../../../skills/delivery/planner/scripts/ready-mark.mts');

  it.each([
    ['write', 'pass'],
    ['read', 'fail'],
  ])('reads the permission of the marker author: %s gives %s', async (permission, result) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ready-mark-'));
    const comment = {
      id: 1,
      body: markComment(bodyHash('a'), 'd'),
      authorAssociation: 'COLLABORATOR',
      author: 'someone',
    };
    const gh = createFakeGh(
      dir,
      `(call) => {
        if (call.args[0] === 'issue') return { rest: { body: 'a', labels: [{ name: 'ready' }] } };
        if (call.args[1] === 'repos/o/r/collaborators/someone/permission')
          return { rest: { permission: '${permission}' } };
        return { rest: ${JSON.stringify(JSON.stringify(comment))} };
      }`,
    );
    try {
      await expect(
        runGate(script, ['verify', '1', '--repo', 'o/r'], { cwd: dir, env: gh.env() }),
      ).resolves.toMatchObject({ result });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
