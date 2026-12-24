// The world of `scripts/loop/main.mts` in its process tests (#1771), loaded through DELIVER_LOOP_FAKES: a GitHub in
// the memory of the loop process, read from `$FAKE_DIR/world.json`, worktrees that are plain folders and a clock that
// a sleep moves forward. The fake `claude` (`loop-claude.mjs`) pushes by writing `$FAKE_DIR/pushes/<issue>-<n>` with
// the `--base` of its command; a retarget and the loop's base merge (ADR 0030) change the pull request here: the
// loop process is the one writer of the state, `pulls.json` is its copy for the fake sessions. Every write of the loop
// goes to `$FAKE_DIR/calls.jsonl`. Every call of its GitHubs counts as one `gh` call of the run's budget (#1792).
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

type Issue = {
  number: number;
  title: string;
  body?: string;
  labels?: string[];
  state?: 'open' | 'closed';
  stateReason?: string;
  repo?: string;
  /** true: a valid ready mark; `changed`: the body changed after it; missing: none. */
  ready?: true | 'changed';
  parent?: number;
  milestone?: string;
  blockers?: { repo: string; number: number }[];
  /** The checks of every head of its pull request: `pass` (default) or `fail`. */
  checks?: 'pass' | 'fail';
  /** `refuse`: every merge of its pull request is refused, until the merge limit makes it needs you. */
  merge?: 'refuse';
};
type World = {
  issues: Issue[];
  /** Issues of other repositories. */
  others?: Issue[];
  milestones?: { number: number; title: string; state?: string }[];
  branches?: string[];
  defaultBranch?: string;
  /** A merge takes this long (ms of real time): two merges at once would overlap. */
  mergeMs?: number;
  /** While the first branch is deleted this issue gets its ready mark, and the deletion takes a moment. */
  readyOnDelete?: number;
};
type Pull = {
  number: number;
  url: string;
  issue: number;
  state: 'open' | 'closed' | 'merged';
  /** The base it targets; without one the base of the run. */
  base?: string;
  branch: string;
  head: string;
  changedAt: number;
};

const dir = process.env.FAKE_DIR as string;
const sha = (n: number) => n.toString(16).padStart(40, '0');

/** `target` whose every method counts one `gh` call first. */
function counted<T extends object>(
  target: T,
  budget?: { count(kind: 'calls', route: string, token: string): void },
): T {
  return new Proxy(target, {
    get(object, prop, receiver) {
      const value = Reflect.get(object, prop, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        budget?.count('calls', String(prop), 'login');
        return (value as (...a: unknown[]) => unknown).apply(object, args);
      };
    },
  });
}

export function create({
  repo,
  budget,
}: {
  repo: string;
  root: string;
  budget?: { count(kind: 'calls', route: string, token: string): void };
}) {
  const world = JSON.parse(readFileSync(path.join(dir, 'world.json'), 'utf8')) as World;
  const issues = new Map(world.issues.map((i) => [i.number, { state: 'open' as const, ...i }]));
  const pulls: Pull[] = [];
  let now = Date.now();
  let commits = 0x100;
  const record = (call: Record<string, unknown>) =>
    appendFileSync(
      path.join(dir, 'calls.jsonl'),
      `${JSON.stringify({ at: Date.now(), ...call })}\n`,
    );
  const save = () => {
    writeFileSync(path.join(dir, 'pulls.tmp'), JSON.stringify(pulls));
    renameSync(path.join(dir, 'pulls.tmp'), path.join(dir, 'pulls.json'));
  };
  save();
  /** The pushes of the fake sessions since the last read. */
  const ingest = () => {
    const pushes = path.join(dir, 'pushes');
    if (!existsSync(pushes)) return;
    for (const name of readdirSync(pushes).sort()) {
      if (!name.endsWith('.json')) continue;
      const { issue, base } = JSON.parse(readFileSync(path.join(pushes, name), 'utf8')) as {
        issue: number;
        base: string;
      };
      renameSync(path.join(pushes, name), path.join(pushes, `${name}.done`));
      const head = sha(++commits);
      const open = pulls.find((p) => p.issue === issue && p.state === 'open');
      if (open) Object.assign(open, { head, changedAt: now });
      else {
        const number = 100 + pulls.length;
        // a new pull request goes into the `--base` of its worker: the run's base or another issue's branch
        pulls.push({
          number,
          url: `https://github.test/${repo}/pull/${number}`,
          issue,
          state: 'open',
          base,
          branch: `feat/${issue}-thing`,
          head,
          changedAt: now,
        });
      }
    }
    save();
  };
  const text = (i: Issue) => ({
    number: i.number,
    title: i.title,
    body: i.body ?? '',
    state: i.state ?? 'open',
    labels: [...(i.labels ?? [])],
  });
  const tracked = (i: Issue) => ({
    ...text(i),
    repo: i.repo ?? repo,
    url: `https://github.test/${i.repo ?? repo}/issues/${i.number}`,
    ...(i.stateReason && { stateReason: i.stateReason }),
    ...(i.milestone && { milestone: i.milestone }),
  });
  /** An issue as the selection reads it: a marked one carries the label `ready`. */
  const selected = (i: Issue) => ({
    ...tracked(i),
    labels: [...(i.labels ?? []), ...(i.ready ? ['ready'] : [])],
  });
  const find = (ref: { repo: string; number: number }) =>
    ref.repo === repo
      ? issues.get(ref.number)
      : world.others?.find((o) => o.repo === ref.repo && o.number === ref.number);
  const headOf = (commit: string) => pulls.find((p) => p.head === commit);
  /** The heads the loop's base merge pushed: each contains the tip of the base. */
  const withBase = new Set<string>();

  const issuesGitHub = {
    async issue(nr: number) {
      return text(issues.get(nr)!);
    },
    async parent(nr: number) {
      const parent = issues.get(nr)?.parent;
      return parent ? text(issues.get(parent)!) : undefined;
    },
    async pulls(nr: number, base: string) {
      ingest();
      return pulls
        .filter((p) => p.issue === nr)
        .map(({ number, url, state, branch, head, ...p }) => ({
          number,
          url,
          state,
          base: p.base ?? base,
          branch,
          head,
          closes: true,
        }));
    },
    async pull(number: number) {
      ingest();
      const p = pulls.find((x) => x.number === number)!;
      return {
        state: p.state,
        head: p.head,
        mergeable: 'MERGEABLE' as const,
        changedAt: p.changedAt,
        autoMerge: false,
      };
    },
    // no required checks: the loop merges by itself and never hands the merge to auto-merge
    async checkState() {
      return 'pending' as const;
    },
    async enableAutoMerge() {
      return { ok: false as const, reason: 'no auto-merge in the loop fakes' };
    },
    async disableAutoMerge() {},
    async checks(commit: string) {
      const pull = headOf(commit);
      const state = pull && issues.get(pull.issue)?.checks === 'fail' ? 'fail' : 'pass';
      return [{ name: 'ci', state, url: 'https://github.test/ci' } as const];
    },
    async requiredChecks() {
      return [];
    },
    async tip() {
      return sha(0xba5e);
    },
    async log() {
      return 'the log';
    },
    async defaultBranch() {
      return world.defaultBranch ?? 'main';
    },
    async merge(number: number, commit: string, method: string) {
      record({ call: 'merge-start', number });
      await new Promise((done) => setTimeout(done, world.mergeMs ?? 0));
      const p = pulls.find((x) => x.number === number)!;
      if (issues.get(p.issue)?.merge === 'refuse') return { ok: false as const, reason: 'refused' };
      p.state = 'merged';
      save();
      record({ call: 'merge', number, commit, method, base: p.base });
      return { ok: true as const };
    },
    async retarget(number: number, base: string) {
      pulls.find((x) => x.number === number)!.base = base;
      save();
      record({ call: 'retarget', number, base });
    },
    async openBranches() {
      return pulls
        .filter((p) => p.state === 'open')
        .map((p) => ({ head: p.branch, base: p.base ?? '' }));
    },
    async deleteBranch(branch: string) {
      record({ call: 'deleteBranch', branch });
      const late = world.readyOnDelete && issues.get(world.readyOnDelete);
      if (late && !late.ready) {
        late.ready = true;
        await new Promise((done) => setTimeout(done, 500));
      }
    },
    async closeIssue(nr: number) {
      issues.get(nr)!.state = 'closed';
      record({ call: 'close', issue: nr });
    },
    async addLabel(nr: number, label: string) {
      const issue = issues.get(nr)!;
      issue.labels = [...(issue.labels ?? []), label];
      record({ call: 'addLabel', issue: nr, label });
    },
    async removeLabel(nr: number, label: string) {
      const issue = issues.get(nr)!;
      issue.labels = (issue.labels ?? []).filter((l) => l !== label);
      record({ call: 'removeLabel', issue: nr, label });
    },
    async upsertComment(nr: number, marker: string, body: string) {
      record({ call: 'upsertComment', issue: nr, marker, body });
    },
    async comment(nr: number, body: string) {
      record({ call: 'comment', number: nr, body });
    },
  };

  const select = {
    repo,
    async issue(ref: { repo: string; number: number }) {
      const issue = find(ref);
      return issue && selected(issue);
    },
    async parent(ref: { repo: string; number: number }) {
      const parent = find(ref)?.parent;
      return parent ? selected(issues.get(parent)!) : undefined;
    },
    async subIssues(ref: { repo: string; number: number }) {
      return [...issues.values()].filter((i) => i.parent === ref.number).map(selected);
    },
    async milestones() {
      return (world.milestones ?? []).map((m) => ({
        title: m.title,
        closed: m.state === 'closed',
      }));
    },
    async hasTag() {
      return false;
    },
    async mergeCommits() {
      return [];
    },
    async latestReleaseTag() {
      return undefined;
    },
    async tagContains() {
      return false;
    },
    async blockers(ref: { repo: string; number: number }) {
      return (find(ref)?.blockers ?? []).map((b) => {
        const blocker = find(b);
        return { ...b, state: blocker?.state ?? 'open' };
      });
    },
    async milestoneIssues(key: string) {
      if (!(world.milestones ?? []).some((m) => m.title.startsWith(key))) return undefined;
      return [...issues.values()]
        .filter((i) => i.milestone === key && i.state === 'open')
        .map(selected);
    },
    async readyReason({ number }: { number: number }) {
      const ready = issues.get(number)?.ready;
      if (ready === true) return undefined;
      return ready === 'changed' ? 'not ready: changed since its acceptance' : 'not ready';
    },
    async branchExists(name: string) {
      return (world.branches ?? []).includes(name);
    },
    async defaultBranch() {
      return world.defaultBranch ?? 'main';
    },
  };

  const worktrees = {
    async place(issue: number) {
      const wt = path.join(dir, 'worktrees', `wt-${issue}`);
      mkdirSync(wt, { recursive: true });
      return { dir: wt };
    },
    async sameDiff() {
      return false;
    },
    async changes() {
      return { files: 'M\tsrc/a.ts', diff: '+export const a = 1;' };
    },
    // merges the base into the branch of the issue's open pull request and pushes a new head
    async mergeBase(issue: number, branch: string, head: string, base: string) {
      const p = pulls.find((x) => x.issue === issue && x.state === 'open')!;
      Object.assign(p, { head: sha(++commits), changedAt: now });
      withBase.add(p.head);
      save();
      record({ call: 'mergeBase', issue, branch, from: head, base });
      return { head: p.head };
    },
    async contains(_issue: number, head: string) {
      return withBase.has(head);
    },
    async remove(issue: number) {
      record({ call: 'removeWorktree', issue });
      return undefined;
    },
  };

  const clock = {
    now: () => now,
    // a sleep moves the clock; the minute of `--watch` also takes a little real time
    sleep: async (ms: number) => {
      now += ms;
      await new Promise((done) => setTimeout(done, ms >= 60_000 ? 50 : 0));
    },
  };

  return {
    issues: counted(issuesGitHub, budget),
    select: counted(select, budget),
    worktrees,
    clock,
  };
}
