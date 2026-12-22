// One tracker in memory, answered as `gh api` (REST) and as `pinax --json` (#1886). As a program it is both on PATH:
// `node pinax-world.mts gh|pinax <args>` reads `$PINAX_FAKE_DIR/<gh|pinax>.json`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { bodyHash, markComment } from '../../../../skills/delivery/planner/scripts/ready-mark.mts';

export type Ref = { repo?: string; number: number };
export type Issue = Ref & {
  title?: string;
  body?: string;
  labels?: string[];
  state?: 'open' | 'closed';
  stateReason?: string;
  parent?: number;
  milestone?: string;
  blockers?: Ref[];
  /** A ready mark of the owner for the body; `changed`: the body changed after it. */
  mark?: true | 'changed';
};
export type World = {
  issues: Issue[];
  milestones?: { number: number; title: string; state?: string }[];
  /** `owner/repo#n` whose state pinax does not know. */
  unknown?: string[];
};

const OWN = 'o/r';
const repoOf = (ref: Ref) => ref.repo ?? OWN;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const find = (world: World, repo: string, number: number) =>
  world.issues.find((i) => same(repoOf(i), repo) && i.number === number);
const stateOf = (issue?: Issue) => issue?.state ?? 'open';
const titleOf = (i: Issue) => i.title ?? `[PBI] feat(x): thing ${i.number}`;
const labelsOf = (i: Issue) => i.labels ?? ['pbi', 'ready'];
const below = (world: World, nr: number, repo = OWN) =>
  world.issues.filter((i) => same(repoOf(i), repo) && i.parent === nr);
const milestoneNamed = (world: World, title: string, repo = OWN) =>
  world.issues.filter((i) => same(repoOf(i), repo) && i.milestone === title);
const comments = (i: Issue) =>
  i.mark
    ? [
        {
          id: i.number,
          body: markComment(bodyHash(i.mark === true ? (i.body ?? '') : 'before'), '2026-12-15'),
          author_association: 'OWNER',
          author: 'owner',
        },
      ]
    : [];

class Failed extends Error {
  stderr: string;
  constructor(stderr: string) {
    super(stderr);
    this.stderr = stderr;
  }
}

const rest = (i: Issue) => ({
  number: i.number,
  title: titleOf(i),
  body: i.body ?? '',
  state: stateOf(i),
  state_reason: i.stateReason ?? null,
  labels: labelsOf(i).map((name) => ({ name })),
  milestone: i.milestone ? { title: i.milestone } : null,
  repository_url: `https://api.github.com/repos/${repoOf(i)}`,
  html_url: `https://github.com/${repoOf(i)}/issues/${i.number}`,
});

/** The answer of `gh api <route>`. */
export function ghAnswer(world: World, args: string[]): unknown {
  const route = args.find((a) => a.startsWith('repos/')) ?? '';
  const [, repo = '', tail = ''] = /^repos\/([^/]+\/[^/?]+)\/?(.*)$/.exec(route) ?? [];
  const page = (items: unknown[]) => (args.includes('--slurp') ? [items] : items);
  const missing = () => {
    throw new Failed('gh: Not Found (HTTP 404)');
  };
  if (tail.startsWith('collaborators/')) return { permission: 'admin' };
  if (tail.startsWith('milestones'))
    return page((world.milestones ?? []).map((m) => ({ state: 'open', ...m })));
  if (tail.startsWith('issues?milestone=')) {
    const number = Number(/milestone=(\d+)/.exec(tail)?.[1]);
    const title = world.milestones?.find((m) => m.number === number)?.title ?? '';
    return page(
      milestoneNamed(world, title)
        .filter((i) => stateOf(i) === 'open')
        .map(rest),
    );
  }
  const [, nr, sub = ''] = /^issues\/(\d+)\/?([\w/]*)/.exec(tail) ?? [];
  const issue = find(world, repo, Number(nr)) ?? missing();
  if (sub === '') return rest(issue!);
  if (sub === 'parent') return rest(find(world, repo, issue!.parent ?? 0) ?? missing()!);
  if (sub === 'sub_issues') return page(below(world, issue!.number).map(rest));
  if (sub === 'comments')
    return page(comments(issue!).map((c) => ({ ...c, user: { login: c.author } })));
  return page(
    (issue!.blockers ?? []).map((b) => rest(find(world, repoOf(b), b.number) ?? { ...b })),
  );
}

// a link of pinax names the repository only, for one of the owner of the repository shown
const link = (ref: Ref, from = OWN) => ({
  repo: repoOf(ref).startsWith(`${from.split('/')[0]}/`) ? repoOf(ref).split('/')[1] : repoOf(ref),
  number: ref.number,
});

/** The answer of `pinax <args>`: the text of its `--json`, or of `--version`. */
export function pinaxAnswer(world: World, args: string[], version = '0.14.0'): string {
  const [command, argument = '--'] = args;
  if (command === '--version') return `pinax ${version}\n`;
  const at = args.indexOf('--repo');
  const repo = at < 0 ? OWN : (args[at + 1] as string);
  // a repository other than the run's has no local copy yet: its refresh reads everything
  if (command === 'refresh')
    return repo === OWN
      ? '{"outcome":"incremental","rest_calls":4,"graphql_points":0}'
      : '{"outcome":"full","rest_calls":30,"graphql_points":12}';
  const answer = (result: unknown) => JSON.stringify({ as_of: '2026-12-20T10:00:00Z', result });
  const own = world.issues.filter((i) => same(repoOf(i), repo));
  const summary = (i: Issue) => ({
    number: i.number,
    state: stateOf(i),
    state_reason: i.stateReason ?? null,
  });
  if (command === 'list')
    return answer(
      own.map((i) => ({
        ...summary(i),
        blocked_by: (i.blockers ?? []).map((b) => {
          const id = `${repoOf(b)}#${b.number}`;
          const state = world.unknown?.includes(id)
            ? null
            : stateOf(find(world, repoOf(b), b.number));
          return { issue: id, state };
        }),
      })),
    );
  if (command === 'milestone') {
    if (argument.startsWith('--'))
      return answer((world.milestones ?? []).map((m) => ({ state: 'open', ...m })));
    return answer({ title: argument, issues: milestoneNamed(world, argument, repo).map(summary) });
  }
  const issue = find(world, repo, Number(argument));
  if (!issue) throw new Failed(`pinax: no issue #${argument}`);
  return answer({
    ...summary(issue),
    title: titleOf(issue),
    body: issue.body ?? '',
    labels: labelsOf(issue),
    milestone: issue.milestone ?? null,
    created_at: '2026-12-01T00:00:00Z',
    closed_at: null,
    parent: issue.parent ? link({ repo, number: issue.parent }, repo) : null,
    sub_issues: below(world, issue.number, repo).map((i) => link({ ...i, repo }, repo)),
    blocked_by: (issue.blockers ?? []).map((b) => link(b.repo ? b : { ...b, repo }, repo)),
    comments: comments(issue),
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [kind = '', ...args] = process.argv.slice(2);
  const file = path.join(process.env.PINAX_FAKE_DIR as string, `${kind}.json`);
  const world = JSON.parse(readFileSync(file, 'utf8')) as World;
  try {
    process.stdout.write(
      kind === 'gh'
        ? JSON.stringify(ghAnswer(world, args))
        : pinaxAnswer(world, args, process.env.PINAX_FAKE_VERSION),
    );
  } catch (error) {
    process.stderr.write((error as Error).message);
    process.exitCode = 1;
  }
}
