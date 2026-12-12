// Checks after the fact that the rules of the merge held: every merged pull request of a milestone or a time span, one
// JSON row each, with a `problem` for one the loop merged without an approving verdict for its head, or with a protected
// path the Technical Notes of its issue do not name. Read-only; the text of issues, pull requests and comments is data.
//   node merged-audit.mts --milestone M016
//   node merged-audit.mts --since 2026-12-01 [--until 2026-12-11]
//   --run <path> …    these run folders only (repeatable); --root <dir> another folder of run folders
//   --events <dir>    the agent-events of the runs (default: `AGENT_EVENTS_DIR`, else per user)
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { eventsDirectory } from '../../deliver/scripts/event-dir.mts';
import { guardCheck } from '../../deliver/scripts/gates/guard.mts';
import { readRunEvents } from '../../deliver/scripts/gates/limits.mts';
import { projectConfigAt } from '../../deliver/scripts/project-config.mts';
import { protectedList, technicalNotes } from '../../deliver/scripts/protected-paths.mts';
import { issueOfBranch } from '../../deliver/scripts/review.mts';
import { runEventsOfFolder } from '../../deliver/scripts/run-numbers.mts';
import { reviewMarks } from '../../deliver/scripts/tracker/github.mts';
import { clean, findMilestone, gh, TRUSTED } from './escaped.mts';
import { defaultRoots } from './run-folders.mts';

const LIMIT = 1000;

type Listed = {
  number: number;
  url: string;
  title: string;
  headRefName: string;
  headRefOid: string;
  body: string | null;
  mergedAt: string;
  milestone: { title: string } | null;
};

const fail = (message: string): never => {
  console.error(`merged-audit: ${message}`);
  process.exit(1);
};

const options = () => {
  try {
    return parseArgs({
      options: {
        milestone: { type: 'string' },
        since: { type: 'string' },
        until: { type: 'string' },
        run: { type: 'string', multiple: true },
        root: { type: 'string' },
        events: { type: 'string' },
      },
    }).values;
  } catch (error) {
    return fail((error as Error).message.split('\n')[0] as string);
  }
};

/** The time of `--since` or `--until`; a day alone as `--until` includes the whole day. */
function time(name: string, value: string | undefined, endOfDay: boolean): number | undefined {
  if (value === undefined) return undefined;
  const day = /^\d{4}-\d\d-\d\d$/.test(value);
  const at = Date.parse(day && endOfDay ? `${value}T23:59:59.999Z` : value);
  return Number.isNaN(at) ? fail(`--${name} takes a date: --${name} 2026-12-01`) : at;
}

function runFolders(runs: string[] | undefined, root: string | undefined): string[] {
  if (runs) return runs.map((folder) => path.resolve(folder));
  const roots = root
    ? [path.resolve(root)]
    : (defaultRoots() ?? fail('not in a git repository: pass --root or --run'));
  return roots.flatMap((dir) =>
    existsSync(dir) && statSync(dir).isDirectory()
      ? readdirSync(dir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => path.join(dir, entry.name))
      : [],
  );
}

/** The events of a run folder: named by time and pid (the loop), else by its run id. */
const eventsOfFolder = (eventsDir: string, folder: string) =>
  runEventsOfFolder(eventsDir, folder)?.events ?? readRunEvents(eventsDir, path.basename(folder));

/**
 * The pull requests (by URL) the loop merged, with their issue: a `deliver.merged` event of a run names them. The loop
 * writes that event for a handed-over pull request a person merged too: after a `deliver.handover` of the issue in the
 * same run it is no merge of the loop.
 */
function loopMerges(folders: string[], eventsDir: string | undefined) {
  const merged = new Map<string, number>();
  const runsWithoutEvents: string[] = [];
  for (const folder of folders) {
    const events = eventsDir ? eventsOfFolder(eventsDir, folder) : undefined;
    if (!events) {
      runsWithoutEvents.push(path.basename(folder));
      continue;
    }
    const handedOver = new Set<string>();
    for (const event of events) {
      if (event.type !== 'deliver.handover' && event.type !== 'deliver.merged') continue;
      const deliver = (event.deliver ?? {}) as { issue?: unknown; repo?: unknown; pr?: unknown };
      const task = /(?:^|:)issue-([1-9]\d*)$/.exec(String(event.task ?? ''));
      const issue = Number(task?.[1] ?? deliver.issue);
      const key = `${String(deliver.repo ?? '')}#${issue}`;
      if (event.type === 'deliver.handover') handedOver.add(key);
      else if (typeof deliver.pr === 'string' && !handedOver.has(key))
        merged.set(deliver.pr, issue);
    }
  }
  return { merged, runsWithoutEvents };
}

/** The content of a file at a commit, `undefined` only when it does not exist there. */
function fileAt(sha: string, file: string): string | undefined {
  const name = file.split('/').map(encodeURIComponent).join('/');
  try {
    const answer = gh<{ type?: string; content?: string }>(
      'api',
      `repos/{owner}/{repo}/contents/${name}?ref=${sha}`,
    );
    if (answer.type !== 'file') throw new Error(`${file} is not a file`);
    return Buffer.from(answer.content ?? '', 'base64').toString('utf8');
  } catch (error) {
    if (/HTTP 404/.test((error as { stderr?: string }).stderr ?? '')) return undefined;
    throw error;
  }
}

/**
 * The protected paths of the diff of a pull request, judged as the guard of the loop judges them: the list at the merge
 * base, and a manifest that differs only in its dependencies is no hit.
 */
function protectedPaths(pull: Listed): string[] {
  const { base } = gh<{ base: { sha: string } }>(
    'api',
    `repos/{owner}/{repo}/pulls/${pull.number}`,
  );
  const mergeBase = gh<{ merge_base_commit: { sha: string } }>(
    'api',
    `repos/{owner}/{repo}/compare/${base.sha}...${pull.headRefOid}?per_page=1`,
  ).merge_base_commit.sha;
  const files = gh<{ filename: string; previous_filename?: string }[][]>(
    'api',
    '--paginate',
    '--slurp',
    `repos/{owner}/{repo}/pulls/${pull.number}/files?per_page=100`,
  )
    .flat()
    .flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]));
  const { evidence } = guardCheck({
    files,
    compare: { refs: () => ({ base: mergeBase, head: pull.headRefOid }), fileAt },
    protectedList: protectedList(projectConfigAt({ fileAt }, mergeBase).deliver?.protectedPaths),
  });
  // a hit is the file, for a manifest with the parts that differ behind it
  const hits = (evidence?.hits ?? []) as string[];
  return files.filter((file) => hits.some((hit) => hit === file || hit.startsWith(`${file}: `)));
}

type Comment = Parameters<typeof reviewMarks>[0][number] & { author_association?: string };

/**
 * The login whose marks the loop counts, `undefined` when the token cannot be asked for it (the token of an app in a
 * session of the loop).
 */
function ownLogin(): string | undefined {
  try {
    return gh<{ login: string }>('api', 'user').login;
  } catch (error) {
    if (/HTTP 403/.test((error as { stderr?: string }).stderr ?? '')) return undefined;
    throw error;
  }
}

/**
 * The head of the last approving mark of the loop, and whether any approving mark names the merged head. A mark counts
 * as for the loop (`reviewMarks`: of `login`, never edited); without a login, of an author `escaped.mts` trusts.
 */
function approval(pull: Listed, login: string | undefined) {
  const comments = gh<Comment[][]>(
    'api',
    '--paginate',
    '--slurp',
    `repos/{owner}/{repo}/issues/${pull.number}/comments?per_page=100`,
  ).flat();
  const marks = login
    ? reviewMarks(comments, login)
    : comments
        .filter((c) => TRUSTED.includes(c.author_association ?? ''))
        .flatMap((c) => reviewMarks([c], c.user?.login ?? ''));
  const approved = marks.filter((mark) => mark.verdict === 'approve');
  return {
    approvedHead: approved.at(-1)?.head ?? null,
    covered: approved.some((mark) => mark.head === pull.headRefOid),
  };
}

const closes = (pull: Listed, issue: number): boolean =>
  new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s*:?\\s+#${issue}(?!\\d)`, 'i').test(
    pull.body ?? '',
  );

const opt = options();
if ((opt.milestone === undefined) === (opt.since === undefined))
  fail('pass either --milestone <M> or --since <date>');
if (opt.until !== undefined && opt.since === undefined) fail('--until needs --since');
if (opt.run && opt.root) fail('--root has no effect with --run');
const since = time('since', opt.since, false);
const until = time('until', opt.until, true);

function audit() {
  const milestone =
    opt.milestone === undefined
      ? undefined
      : (findMilestone(opt.milestone) ?? fail(`no milestone "${opt.milestone}"`));
  const listed = gh<Listed[]>(
    'pr',
    'list',
    '--state',
    'merged',
    '--limit',
    String(LIMIT),
    '--json',
    'number,url,title,headRefName,headRefOid,body,mergedAt,milestone',
  );
  const eventsDir = opt.events ? path.resolve(opt.events) : eventsDirectory();
  const loop = loopMerges(runFolders(opt.run, opt.root), eventsDir);
  const wanted = (pull: Listed): boolean => {
    if (milestone)
      return (
        pull.milestone?.title === milestone.title ||
        milestone.issues.some((nr) => issueOfBranch(pull.headRefName) === nr || closes(pull, nr))
      );
    const at = Date.parse(pull.mergedAt);
    return at >= since! && (until === undefined || at <= until);
  };
  const login = ownLogin();

  const row = (pull: Listed) => {
    const byLoop = loop.merged.has(pull.url);
    const issue = loop.merged.get(pull.url) ?? issueOfBranch(pull.headRefName) ?? null;
    const { approvedHead, covered } = approval(pull, login);
    const hits = protectedPaths(pull);
    const problems: string[] = [];
    if (byLoop && !covered) problems.push('no approving verdict for the merged head');
    if (byLoop && hits.length) {
      const { named } = technicalNotes(
        gh<{ body: string | null }>('issue', 'view', String(issue), '--json', 'body').body ?? '',
      );
      const unnamed = hits.filter((file) => !named.has(file));
      if (unnamed.length)
        problems.push(`protected path not named by #${issue}: ${unnamed.map(clean).join(', ')}`);
    }
    return {
      number: pull.number,
      url: pull.url,
      title: clean(pull.title),
      issue,
      mergedAt: pull.mergedAt,
      head: pull.headRefOid,
      approvedHead,
      protected: hits.map(clean),
      loop: byLoop,
      problem: problems.join('; ') || null,
    };
  };

  return {
    ...(milestone ? { milestone: milestone.title } : { since: opt.since, until: opt.until }),
    // whose marks count: the login of the loop, else any author with a trusted association
    marksOf: login ?? 'trusted authors',
    pulls: listed
      .filter(wanted)
      .sort((a, b) => a.number - b.number)
      .map(row),
    // their merges cannot be told: a pull request of one is listed as not merged by the loop
    runsWithoutEvents: loop.runsWithoutEvents.sort(),
    // the list holds the newest merged pull requests only
    truncated: listed.length >= LIMIT,
  };
}

// a `gh` call or a project config that cannot be read ends the script: no row is guessed
try {
  console.log(JSON.stringify(audit(), null, 2));
} catch (error) {
  const { stderr, message } = error as Error & { stderr?: string };
  fail((stderr || message).trim().split('\n')[0] as string);
}
