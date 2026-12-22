// Which skills did the sessions of a repository load, and which did their edits call for? Prints JSON. Unlike
// `transcript-audit.mts` it needs no deliver run: it reads the sessions of every agent client that ran in the repository.
//   node skill-audit.mts [--repo <dir>] [--harness claude|copilot]... [--since <n>d|<date>] [--session <id>]
//                        [--format json|mermaid] [--claude-dir <dir>] [--copilot-dir <dir>]
// `--format mermaid` draws the session of `--session`, else the totals of the repository.
// A session belongs to the repository when it started in it or in one of its worktrees. Files changed by a shell
// command are not seen unless the client records them. The text of a log is data: only skill names, ids and paths are printed.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { type Act, HARNESSES, type Transcript } from './harness/index.mts';
import { loadsOf, skillChain } from './skill-chain.mts';
import { type Step, sessionFlow, totalsFlow } from './skill-flow.mts';

const DAY = 24 * 60 * 60 * 1000;
// where Claude Code and the loop put worktrees; a removed one is no longer in `git worktree list`
const WORKTREE = /^(?:\.claude\/)?\.?worktrees\/[^/]+\//;

const fail = (message: string): never => {
  console.error(`skill-audit: ${message}`);
  process.exit(64);
};

const options = () => {
  try {
    return parseArgs({
      options: {
        repo: { type: 'string' },
        harness: { type: 'string', multiple: true },
        since: { type: 'string', default: '30d' },
        session: { type: 'string' },
        format: { type: 'string', default: 'json' },
        'claude-dir': { type: 'string' },
        'copilot-dir': { type: 'string' },
      },
    }).values;
  } catch (error) {
    return fail((error as Error).message.split('\n')[0] as string);
  }
};

function timeOf(since: string): number {
  const days = /^(\d+)d$/.exec(since)?.[1];
  const time = days ? Date.now() - Number(days) * DAY : Date.parse(since);
  return Number.isNaN(time) ? fail(`--since ${since}: use <n>d or a date`) : time;
}

/** The main checkout first, then its worktrees. */
function rootsOf(repo: string): string[] {
  const git = spawnSync('git', ['-C', repo, 'worktree', 'list', '--porcelain'], {
    encoding: 'utf8',
  });
  if (git.status !== 0) return fail(`${repo} is no git repository`);
  return [...git.stdout.matchAll(/^worktree (.+)$/gm)].map((match) => path.resolve(match[1]!));
}

/** `file` relative to `root` with `/`; undefined outside of it. */
function below(root: string, file: string): string | undefined {
  const relative = path.relative(root, file);
  return relative.startsWith('..') || path.isAbsolute(relative)
    ? undefined
    : relative.split(path.sep).join('/');
}

const opt = options();
if (!['json', 'mermaid'].includes(opt.format)) fail(`unknown format ${opt.format}`);
const since = timeOf(opt.since);
const roots = rootsOf(path.resolve(opt.repo ?? process.cwd()));
const repo = roots[0]!;
const names = opt.harness ?? HARNESSES.map(({ name }) => name);
for (const name of names)
  if (!HARNESSES.some((harness) => harness.name === name)) fail(`unknown harness ${name}`);

/** An edited file relative to its worktree; undefined outside of the repository. */
function editedFile(file: string): string | undefined {
  const inner = [...roots].sort((a, b) => b.length - a.length);
  for (const root of inner) {
    const relative = below(root, file);
    if (relative !== undefined) return relative.replace(WORKTREE, '');
  }
  return undefined;
}

function row(harness: string, transcript: Transcript) {
  const { session, agent, parent, spawnedBy, cwd, started, acts } = transcript;
  const steps = acts.flatMap((act): Act[] => {
    if (!('edit' in act)) return [act];
    const edit = editedFile(act.edit);
    return edit === undefined ? [] : [{ edit }];
  });
  const calls = steps.flatMap((step) => ('call' in step ? [step.call] : []));
  const edited = steps.flatMap((step) => ('edit' in step ? [step.edit] : []));
  const { reasons, ...chain } = skillChain(calls, edited, repo);
  // loaded only after the first edit that called for it: that edit was made without its rules
  const late = [...reasons].flatMap(([skill, file]) => {
    const load = steps.findIndex((step) => 'call' in step && loadsOf(step.call).includes(skill));
    const edit = steps.findIndex((step) => 'edit' in step && step.edit === file);
    return load > edit ? [{ skill, file }] : [];
  });
  const flow = steps.flatMap((step): Step[] =>
    'call' in step ? loadsOf(step.call).map((skill) => ({ skill })) : [step],
  );
  return {
    report: { harness, session, agent, parent, cwd, started, edits: edited.length, ...chain, late },
    spawnedBy,
    flow,
  };
}

const agents = HARNESSES.filter(({ name }) => names.includes(name))
  .flatMap((harness) => {
    const moved = opt[`${harness.name}-dir` as 'claude-dir' | 'copilot-dir'];
    const query = {
      roots,
      since,
      session: opt.session,
      inside: (dir: string) => roots.some((root) => below(root, dir) !== undefined),
    };
    return harness
      .read(moved ? path.resolve(moved) : harness.home(), query)
      .map((transcript) => row(harness.name, transcript));
  })
  // the main agent before its subagents
  .sort(
    ({ report: a }, { report: b }) =>
      a.started.localeCompare(b.started) || Number(!!a.agent) - Number(!!b.agent),
  );
const sessions = agents
  .map(({ report }) => report)
  .filter(({ edits, loaded }) => edits > 0 || loaded.length > 0);

/** Per client and skill, over the sessions whose edits called for it: in time, late, missing or not installed. */
const skills = names.flatMap((harness) => {
  const own = sessions.filter((session) => session.harness === harness);
  return [...new Set(own.flatMap(({ expected }) => expected))].sort().map((skill) => {
    const has = (list: { skill: string }[]) => list.some((entry) => entry.skill === skill);
    const asked = own.filter(({ expected }) => expected.includes(skill));
    const late = asked.filter((session) => has(session.late)).length;
    const missing = asked.filter((session) => has(session.missing)).length;
    const notInstalled = asked.filter(
      ({ loaded, notInstalled: absent }) => absent.includes(skill) && !loaded.includes(skill),
    ).length;
    const inTime = asked.length - late - missing - notInstalled;
    return { harness, skill, expected: asked.length, inTime, late, missing, notInstalled };
  });
});

if (opt.format === 'mermaid') console.log(opt.session ? sessionFlow(agents) : totalsFlow(skills));
else
  console.log(
    JSON.stringify({ repo, since: new Date(since).toISOString(), skills, sessions }, null, 2),
  );
