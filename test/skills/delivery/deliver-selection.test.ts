// The selections of the GitHub tracker (ADR 0010): a milestone with its Features, one Feature, the Bug of a red base.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import type { Selection } from '../../../skills/delivery/deliver/scripts/tracker.mts';
import { createFakeGh } from '../../helpers/fake-gh';

// Milestone M001 holds Feature #10, the closed-out PBI #3 (direct, below #10), the direct Bug #25 and the release
// test #30. #10 has the PBIs #3 and #12 without milestone, a closed one, a Task and one of another repository.
const HANDLER = `(call, ctx) => {
  const issue = (number, label, extra = {}) => ({
    number,
    title: '[' + label + '] x',
    state: 'open',
    html_url: 'https://example.test/' + number,
    body: '',
    author_association: 'OWNER',
    user: { login: 'owner' },
    labels: [{ name: label }],
    repository_url: 'https://api.github.com/repos/o/r',
    ...extra,
  });
  const pull = (number, ref, body) => ({
    number,
    title: 'feat: x',
    html_url: 'https://example.test/pull/' + number,
    head: { ref, repo: { full_name: 'o/r' } },
    body,
  });
  const a = call.args;
  if (a[0] === 'repo') return { rest: 'o/r' };
  const route = a.includes('POST') ? a[a.indexOf('POST') + 1] : a[1];
  if (a.includes('POST')) return { rest: issue(900, 'bug', { title: '[Bug] fix: red' }) };
  if (route.includes('/milestones?'))
    return { rest: [[{ number: 1, title: 'M001', html_url: 'm' }]] };
  if (route.includes('issues?milestone=1'))
    return { rest: [[
      issue(30, 'release-test'),
      issue(25, 'bug'),
      issue(10, 'feature'),
      issue(3, 'pbi'),
    ]] };
  if (route.includes('pulls?state=open'))
    return { rest: [[
      pull(51, 'feat/77-other', ''),
      pull(52, 'feat/3-member', ''),
      pull(53, 'fix/88-closes', 'Fixes #10'),
    ]] };
  if (route.includes('issues/10/sub_issues'))
    return { rest: [[
      issue(12, 'pbi'),
      issue(3, 'pbi'),
      issue(13, 'pbi', { state: 'closed' }),
      issue(14, 'task'),
      issue(15, 'pbi', { repository_url: 'https://api.github.com/repos/o/other' }),
    ]] };
  if (route.includes('issues?labels=bug')) return { rest: [[]] };
  if (route.endsWith('issues/900'))
    return { rest: issue(900, 'bug', { state: ctx.count('bug') > 1 ? 'closed' : 'open' }) };
  if (route.endsWith('issues/10')) return { rest: issue(10, 'feature') };
  throw new Error('unexpected ' + a.join(' '));
}`;

describe('GitHub tracker: selections (fake gh)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'deliver-selection-'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  const tracker = (selection: Selection) => {
    const fake = createFakeGh(dir, HANDLER);
    for (const [k, v] of Object.entries(fake.env())) if (v !== undefined) vi.stubEnv(k, v);
    const made = create({ cwd: dir, base: 'release/next', selection, trustAuthors: false });
    return { made, fake };
  };
  const picked = (items: { id: number; feature?: number }[]) => items.map((i) => [i.id, i.feature]);

  it('takes the PBIs and Bugs of a milestone and below its open Features, each once, by number', () => {
    const { made } = tracker({ milestone: 'M001' });
    expect(picked(made.items())).toEqual([
      [3, 10],
      [12, 10],
      [25, undefined],
    ]);
    expect(made.releaseTests().map((i) => i.id)).toEqual([30]);
  });

  it('takes the open PBIs and Bugs below one Feature', () => {
    const { made, fake } = tracker({ feature: '10' });
    expect(picked(made.items())).toEqual([
      [3, 10],
      [12, 10],
    ]);
    expect(made.subject()).toMatchObject({ kind: 'github.issue', id: 'o/r#10' });
    expect(made.releaseTests()).toEqual([]);
    expect(fake.calls().some((c) => c.args.join(' ').includes('milestone'))).toBe(false);
  });

  it('lists the open pull requests into the base that name no issue of the milestone', () => {
    const { made } = tracker({ milestone: 'M001' });
    expect(made.foreignPulls().map((p) => [p.id, p.branch])).toEqual([[51, 'feat/77-other']]);
  });

  it('lists no foreign pull request outside a milestone', () => {
    const { made, fake } = tracker({ feature: '10' });
    expect(made.foreignPulls()).toEqual([]);
    expect(fake.calls().some((c) => c.args.join(' ').includes('pulls?state=open'))).toBe(false);
  });

  it('files the Bug of a red base without milestone and lists it until it is closed', () => {
    const { made, fake } = tracker({ milestone: 'M001' });
    expect(made.reportBaseRed([{ name: 'ci', url: 'u' }], {}).id).toBe(900);
    const filed = fake.calls().find((c) => c.args.includes('POST'));
    expect(filed?.args.join(' ')).toContain('labels[]=bug');
    expect(filed?.args.some((a) => a.startsWith('milestone='))).toBe(false);
    expect(made.items().map((i) => i.id)).toEqual([3, 12, 25, 900]);
    // closed by its merge
    expect(made.items().map((i) => i.id)).toEqual([3, 12, 25]);
  });
});

// One issue per author below Feature #10: `reader` and `triager` only read, `flaky` cannot be read the first time.
const AUTHORS = `(call, ctx) => {
  const route = call.args[1];
  if (call.args[0] === 'repo') return { rest: 'o/r' };
  const permission = /^repos\\/o\\/r\\/collaborators\\/([^/]+)\\/permission$/.exec(route);
  if (permission) {
    const login = permission[1];
    if (login === 'flaky' && ctx.count('flaky') === 1) throw new Error('gh: Forbidden (HTTP 403)');
    return { rest: { permission: { writer: 'write', boss: 'admin', flaky: 'write' }[login] ?? 'read' } };
  }
  const issue = (number, login, association = 'COLLABORATOR') => ({
    number, title: '[PBI] x', state: 'open', html_url: 'u', body: '', labels: [{ name: 'pbi' }],
    author_association: association, user: { login },
    repository_url: 'https://api.github.com/repos/o/r',
  });
  if (route.includes('issues/10/sub_issues'))
    return { rest: [[
      issue(1, 'writer'), issue(2, 'boss', 'OWNER'), issue(3, 'writer'), issue(4, 'reader', 'MEMBER'),
      issue(5, 'reader', 'MEMBER'), issue(6, 'flaky'), issue(7, 'stranger', 'NONE'),
    ]] };
  if (route.includes('dependencies/blocked_by')) return { rest: [[]] };
  if (route.endsWith('/parent')) throw new Error('gh: Not Found (HTTP 404)');
  const own = /^repos\\/o\\/r\\/issues\\/(\\d+)$/.exec(route);
  if (own) return { rest: issue(Number(own[1]), 'writer') };
  throw new Error('unexpected ' + call.args.join(' '));
}`;

describe('GitHub tracker: the author of an issue (fake gh)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'deliver-authors-'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  const tracker = (trustAuthors = false) => {
    const fake = createFakeGh(dir, AUTHORS);
    for (const [k, v] of Object.entries(fake.env())) if (v !== undefined) vi.stubEnv(k, v);
    const made = create({
      cwd: dir,
      base: 'release/next',
      selection: { feature: '10' },
      trustAuthors,
    });
    const reads = () =>
      fake
        .calls()
        .map((c) => /collaborators\/([^/]+)\/permission/.exec(c.args[1] ?? '')?.[1])
        .filter(Boolean);
    return { made, reads };
  };

  it('delivers write and admin, holds read access and an unreadable permission', () => {
    const { made, reads } = tracker();
    const waits = made.items().map((item) => made.waitReason(item));
    const refused = 'author has no write access (member), --trust-authors delivers it';
    expect(waits).toEqual([
      undefined,
      undefined,
      undefined,
      refused,
      refused,
      'author permission could not be read, --trust-authors delivers it',
      'author has no write access (none), --trust-authors delivers it',
    ]);
    // one read per login, none for an author outside the trusted associations
    expect(reads()).toEqual(['writer', 'boss', 'reader', 'flaky']);
    // a failed read is not cached
    expect(made.waitReason(made.items()[5]!)).toBeUndefined();
  });

  it('reads no permission with --trust-authors', () => {
    const { made, reads } = tracker(true);
    expect(made.items().map((item) => made.waitReason(item))).toEqual(Array(7).fill(undefined));
    expect(reads()).toEqual([]);
  });
});
