// Fakes of `deliverIssue` (#1770): a GitHub in memory, a session that plays worker and reviewer against it, a clock
// that a sleep moves forward, and worktrees that only record their calls.
import type {
  CheckState,
  IssueGitHub,
  IssueText,
  MergeAnswer,
  PullOfIssue,
  PullState,
} from '../../../../skills/delivery/deliver/scripts/loop/github.mts';
import type {
  ReviewVerdict,
  WorkerResult,
} from '../../../../skills/delivery/deliver/scripts/loop/results.mts';
import type {
  SessionInput,
  SessionResult,
} from '../../../../skills/delivery/deliver/scripts/loop/session.mts';
import type {
  Clock,
  DeliverIssueInput,
  SessionStep,
} from '../../../../skills/delivery/deliver/scripts/loop/issue.mts';
import type { IssueWorktrees } from '../../../../skills/delivery/deliver/scripts/loop/worktree.mts';

export const NR = 12;
export const BASE = 'release/next';
export const sha = (n: number) => n.toString(16).padStart(40, '0');
export const pass = (name = 'ci'): CheckState => ({ name, state: 'pass', url: `u/${name}` });
export const fail = (name = 'ci'): CheckState => ({
  name,
  state: 'fail',
  url: `u/${name}`,
  job: 7,
});

/** `autoMerge`: the method of the auto-merge that is on; like GitHub it stays on after a push. */
type Pull = PullOfIssue & {
  mergeable: PullState['mergeable'];
  changedAt: number;
  autoMerge?: string;
};

/** Thrown by a fake to end the function in the middle, like a crash. */
export class Crash extends Error {}

export class FakeGitHub implements IssueGitHub {
  issueText: IssueText = {
    number: NR,
    title: '[PBI] feat(x): a thing',
    body: '## Acceptance Criteria\n\n- [ ] it works\n\nTier: fast — small\n',
    state: 'open',
    labels: ['pbi', 'ready', 'agent:handover'],
  };
  feature: IssueText | undefined = {
    number: 3,
    title: '[Feature] things',
    body: 'scope',
    state: 'open',
    labels: [],
  };
  prs: Pull[] = [];
  /** The base of a new pull request: a stacked worker opens it into the predecessor's branch. */
  newBase = BASE;
  /** The checks per commit; a commit without an entry has one green check. */
  checksOf = new Map<string, CheckState[]>();
  baseTip = sha(0xba5e);
  /** The required status checks of the rulesets of the base; none by default. */
  required: string[] = [];
  /** Answers of merge calls, used first; then a merge succeeds. */
  mergeAnswers: MergeAnswer[] = [];
  merges: { number: number; commit: string; method: string }[] = [];
  /** Answers of enable calls, used first; then auto-merge goes on when the head is the commit. */
  autoMergeAnswers: MergeAnswer[] = [];
  /** The enable and disable calls, in order. */
  autoMergeCalls: string[] = [];
  /** What GitHub's auto-merge merged: the head when its checks were green, whatever commit it was enabled for. */
  autoMerged: { number: number; commit: string; method: string }[] = [];
  comments: { id: number; body: string }[] = [];
  pullComments: { number: number; body: string }[] = [];
  closedIssue = false;
  commits = 0x100;
  /** The clock of the world: a push records the time of its commit. */
  now: () => number = () => 0;
  /** Called before every call: a test ends the function there. */
  onCall: (name: string) => void = () => {};

  private call(name: string) {
    this.onCall(name);
  }

  open(): Pull | undefined {
    return this.prs.find((p) => p.state === 'open');
  }

  /** A worker pushes: a new pull request, or a new commit on the open one. */
  push(): Pull {
    const head = sha(++this.commits);
    const open = this.open();
    if (open) {
      open.head = head;
      open.changedAt = this.now();
      return open;
    }
    const number = 100 + this.prs.length;
    const pull: Pull = {
      number,
      url: `https://github.test/o/r/pull/${number}`,
      state: 'open',
      base: this.newBase,
      branch: `feat/${NR}-a-thing`,
      head,
      closes: true,
      mergeable: 'MERGEABLE',
      changedAt: this.now(),
    };
    this.prs.push(pull);
    return pull;
  }

  async issue() {
    this.call('issue');
    return { ...this.issueText, labels: [...this.issueText.labels] };
  }
  async parent() {
    this.call('parent');
    return this.feature;
  }
  /** GitHub's auto-merge: merges an open pull request with it on as soon as its head is green and mergeable. */
  private autoMerge() {
    for (const p of this.prs)
      if (p.state === 'open' && p.autoMerge && p.mergeable === 'MERGEABLE')
        if (this.rollup(p.head) === 'success') {
          p.state = 'merged';
          this.autoMerged.push({ number: p.number, commit: p.head, method: p.autoMerge });
        }
  }
  private rollup(commit: string) {
    const checks = this.checksOf.get(commit) ?? [pass()];
    if (checks.some((c) => c.state === 'fail')) return 'failure' as const;
    return checks.length > 0 && checks.every((c) => c.state === 'pass') ? 'success' : 'pending';
  }

  async pulls() {
    this.call('pulls');
    this.autoMerge();
    return this.prs.map(({ mergeable: _, changedAt: __, autoMerge: ___, ...p }) => ({ ...p }));
  }
  async pull(number: number): Promise<PullState> {
    this.call('pull');
    this.autoMerge();
    const p = this.prs.find((x) => x.number === number)!;
    return {
      state: p.state,
      head: p.head,
      mergeable: p.mergeable,
      changedAt: p.changedAt,
      autoMerge: p.autoMerge !== undefined,
    };
  }
  async checks(commit: string) {
    this.call('checks');
    return this.checksOf.get(commit) ?? [pass()];
  }
  async checkState(commit: string) {
    this.call('checkState');
    return this.rollup(commit);
  }
  async enableAutoMerge(number: number, commit: string, method: 'merge' | 'squash') {
    this.call('enableAutoMerge');
    this.autoMergeCalls.push(`enable ${commit}`);
    const answer = this.autoMergeAnswers.shift();
    if (answer) return answer;
    const p = this.prs.find((x) => x.number === number)!;
    if (p.head !== commit) return { ok: false as const, reason: 'Head branch was modified' };
    p.autoMerge = method;
    return { ok: true as const };
  }
  async disableAutoMerge(number: number) {
    this.call('disableAutoMerge');
    this.autoMergeCalls.push('disable');
    delete this.prs.find((x) => x.number === number)!.autoMerge;
  }
  async requiredChecks() {
    return this.required;
  }
  async tip() {
    this.call('tip');
    return this.baseTip;
  }
  async log(check: CheckState) {
    return `log of ${check.name}: error TS2322`;
  }
  async defaultBranch() {
    return 'main';
  }
  async merge(number: number, commit: string, method: 'merge' | 'squash') {
    this.call('merge');
    this.merges.push({ number, commit, method });
    const answer = this.mergeAnswers.shift();
    if (answer) return answer;
    const p = this.prs.find((x) => x.number === number)!;
    if (p.head !== commit) return { ok: false as const, reason: 'Head branch was modified' };
    p.state = 'merged';
    return { ok: true as const };
  }
  async retarget(number: number, base: string) {
    this.call('retarget');
    this.prs.find((x) => x.number === number)!.base = base;
  }
  /** Open pull requests that are not the issue's. */
  others: { head?: string; base: string }[] = [];
  deletedBranches: string[] = [];
  async openBranches() {
    this.call('openBranches');
    const own = this.prs.filter((p) => p.state === 'open');
    return [...own.map((p) => ({ head: p.branch, base: p.base })), ...this.others];
  }
  async deleteBranch(branch: string) {
    this.call('deleteBranch');
    this.deletedBranches.push(branch);
  }
  async closeIssue() {
    this.call('closeIssue');
    this.closedIssue = true;
    this.issueText.state = 'closed';
  }
  async addLabel(_nr: number, label: string) {
    this.call('addLabel');
    if (!this.issueText.labels.includes(label)) this.issueText.labels.push(label);
  }
  async removeLabel(_nr: number, label: string) {
    this.call('removeLabel');
    this.issueText.labels = this.issueText.labels.filter((l) => l !== label);
  }
  async upsertComment(_nr: number, marker: string, body: string) {
    this.call('upsertComment');
    const own = this.comments.find((c) => c.body.split('\n')[0] === marker);
    if (own) own.body = body;
    else this.comments.push({ id: this.comments.length + 1, body });
  }
  async comment(number: number, body: string) {
    this.call('comment');
    this.pullComments.push({ number, body });
  }
}

export type Call = { kind: 'worker' | 'review'; input: SessionInput<unknown>; step: SessionStep };
type Answer = (gh: FakeGitHub) => SessionResult<unknown>;

const verdictOf = (gh: FakeGitHub, findings: string[] = []): ReviewVerdict => ({
  verdict: findings.length ? 'changes' : 'approve',
  findings: findings.map((summary) => ({ file: 'a.ts', summary, source: 'PBI' as const })),
  unmet: [],
  head: gh.open()!.head,
  comment: findings.length ? `changes: ${findings.join('; ')}` : 'approve: fine',
});

/** Answers of the fake session; each queue is used first, then the default (push and `pr`, approve the head). */
export class FakeSessions {
  calls: Call[] = [];
  workers: Answer[] = [];
  reviews: Answer[] = [];
  onCall: (kind: Call['kind']) => void = () => {};

  private gh: FakeGitHub;

  constructor(gh: FakeGitHub) {
    this.gh = gh;
  }

  static pr: Answer = (gh) => {
    const pull = gh.push();
    return { ok: true, value: { result: 'pr', text: pull.url } satisfies WorkerResult };
  };
  static approve: Answer = (gh) => ({ ok: true, value: verdictOf(gh) });
  static changes: Answer = (gh) => ({ ok: true, value: verdictOf(gh, ['the test is missing']) });
  static none: Answer = () => ({ ok: false, cause: 'failed', detail: 'no result' });
  static question: Answer = () => ({
    ok: true,
    value: { result: 'question', text: 'which format?' } satisfies WorkerResult,
  });

  run = async <T>(input: SessionInput<T>, step: SessionStep): Promise<SessionResult<T>> => {
    const kind = step.kind === 'review' ? 'review' : 'worker';
    this.onCall(kind);
    this.calls.push({ kind, input: input as SessionInput<unknown>, step });
    const answer =
      (kind === 'worker' ? this.workers.shift() : this.reviews.shift()) ??
      (kind === 'worker' ? FakeSessions.pr : FakeSessions.approve);
    return answer(this.gh) as SessionResult<T>;
  };

  of(kind: Call['kind']) {
    return this.calls.filter((c) => c.kind === kind);
  }
}

export class FakeClock implements Clock {
  at = Date.parse('2026-12-15T08:00:00Z');
  onSleep: () => void = () => {};
  now = () => this.at;
  sleep = async (ms: number) => {
    this.onSleep();
    this.at += ms;
  };
}

export class FakeWorktrees implements IssueWorktrees {
  placed: { branch: string; commit?: string }[] = [];
  removed = 0;
  needsYou: string | undefined;
  /** The answer of `sameDiff`, and its calls. */
  same = false;
  compared: { approved: string; head: string; base?: string; approvedBase?: string }[] = [];
  async sameDiff(dir: string, base: string, approved: string, head: string, approvedBase?: string) {
    // the bases only of a comparison across two bases (ADR 0030)
    this.compared.push({ approved, head, ...(approvedBase !== base && { base, approvedBase }) });
    return this.same;
  }
  /** The bases the diffs of `changes` were read against. */
  diffBases: string[] = [];
  /** The pushes of the base merge go to this GitHub; `git` records each git command of it. */
  gh: FakeGitHub | undefined;
  git: string[] = [];
  /** The answer of the next base merges: a conflict, used first. */
  conflicts: boolean[] = [];
  /** Heads that do not contain the base's tip; every other head does. */
  lacking = new Set<string>();
  onMergeBase: () => void = () => {};
  async mergeBase(
    _issue: number,
    branch: string,
    _head: string,
    base: string,
  ): ReturnType<IssueWorktrees['mergeBase']> {
    this.onMergeBase();
    this.git.push(`merge --no-ff --no-edit origin/${base}`);
    if (this.conflicts.shift()) {
      this.git.push('merge --abort');
      return { conflict: `merging origin/${base} into ${branch} conflicts in: src/a.ts` };
    }
    this.git.push('push');
    return { head: this.gh!.push().head };
  }
  async contains(_issue: number, head: string) {
    return !this.lacking.has(head);
  }
  /** The answer of `changes`: undefined is a diff the loop could not read. */
  diff: { files: string; diff: string } | undefined = {
    files: 'M\tsrc/a.ts',
    diff: 'diff --git a/src/a.ts b/src/a.ts\n+export const a = 1;',
  };
  async changes(_dir: string, base: string) {
    this.diffBases.push(base);
    return this.diff;
  }
  async place(_issue: number, branch: string, commit?: string) {
    this.placed.push({ branch, ...(commit && { commit }) });
    return this.needsYou ? { needsYou: this.needsYou } : { dir: `/wt/${NR}` };
  }
  async remove() {
    this.removed++;
    return undefined;
  }
}

/** Fakes and the input of `deliverIssue` over them. */
export function world(runDir: string) {
  const gh = new FakeGitHub();
  const sessions = new FakeSessions(gh);
  const clock = new FakeClock();
  gh.now = clock.now;
  const worktrees = new FakeWorktrees();
  worktrees.gh = gh;
  const input: DeliverIssueInput = {
    issue: NR,
    base: BASE,
    github: gh,
    worktrees,
    model: (role, tier) => ({ model: `${role}-${tier}` }),
    runDir,
    session: sessions.run,
    clock,
  };
  return { gh, sessions, clock, worktrees, input };
}
