#!/usr/bin/env node
// The two mechanical steps of working a decision map (`github-issue` `references/decision-map.md`):
//   node map.mts frontier <nr> [--repo <owner/repo>]
//   node map.mts resolve <map> <decision> --answer-file <path> --gist <text> [--out-of-scope] [--repo <owner/repo>]
// `frontier` prints one JSON object; a decision PBI with an open blocker is `blocked` even when assigned.
// It reads from the local copy of `pinax` >= MIN_PINAX when installed, else and for what that lacks from `gh`.
// `resolve` comments, closes and adds one line to the map; a repeated run adds neither comment nor line.
// Exit 1 with one `error:` line.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE =
  'usage: map.mts frontier <nr> | resolve <map> <decision> --answer-file <path> --gist <text> [--out-of-scope], both with [--repo <owner/repo>]';
const SECTIONS = ['Destination', 'Decisions so far', 'Not yet specified', 'Out of scope'];
const MIN_PINAX = '0.14.0';

type Issue = {
  number: number;
  title: string;
  url: string;
  state: string;
  body: string;
  repo: string;
  labels: string[];
  assignees: string[];
};
export type Entry = {
  number: number;
  title: string;
  url: string;
  type: string;
  blockers?: string[];
};
export type Frontier = {
  map: { number: number; title: string; url: string; sections: string[] };
  frontier: Entry[];
  blocked: Entry[];
  claimed: Entry[];
  closed: Entry[];
  cleared: boolean;
};
export type Resolution = {
  map: number;
  decision: number;
  answerFile: string;
  gist: string;
  outOfScope?: boolean;
};

const ISSUE =
  '{number,title,url:.html_url,state,body,repo:(.repository_url|sub(".*/repos/";"")),labels:[.labels[].name],assignees:[.assignees[].login]}';

/** Runs `gh` with these arguments and returns its output. */
type Gh = (...args: string[]) => string;

/** Runs `pinax` with these arguments and returns its output. */
type Pinax = (...args: string[]) => string;

type Listed = {
  number: number;
  title: string;
  state: string;
  labels: string[];
  assignees: string[];
  blocked_by: { issue: string; state: string | null }[];
};
type Local = {
  url: (repo: string, nr: number) => string;
  map: Issue;
  links: { repo: string; number: number }[];
  issues: Map<number, Listed>;
};
/** A child of the map; `blockedBy` only when it comes from pinax. */
type Child = Issue & { blockedBy?: Listed['blocked_by'] };

const sameRepo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Every item of a list route, one compact JSON object per line over all pages. */
function list<T>(gh: Gh, route: string, jq: string): T[] {
  return gh('api', '--paginate', `${route}?per_page=100`, '--jq', `.[]|${jq}`)
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as T);
}

const readIssue = (gh: Gh, repo: string, nr: number): Issue =>
  JSON.parse(gh('api', `repos/${repo}/issues/${nr}`, '--jq', ISSUE)) as Issue;

const children = (gh: Gh, repo: string, nr: number): Issue[] =>
  list<Issue>(gh, `repos/${repo}/issues/${nr}/sub_issues`, ISSUE);

const decisionType = (issue: Issue): string | undefined =>
  issue.labels
    .map((label) => /^decision:(.+)$/i.exec(label)?.[1])
    .find(Boolean)
    ?.toLowerCase();

type Section = { name: string; start: number; end: number };

/** The `## ` sections of a body as offsets; a heading inside a code fence does not count. */
function sections(body: string): Section[] {
  const found: Section[] = [];
  let fence = '';
  let offset = 0;
  for (const line of body.split('\n')) {
    const text = line.replace(/\r$/, '');
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    if (fence) {
      if (marker && marker[1]!.startsWith(fence) && !marker[2]!.trim()) fence = '';
    } else if (marker) {
      fence = marker[1]!;
    } else if (/^##[ \t]/.test(text)) {
      const last = found.at(-1);
      if (last) last.end = offset;
      found.push({ name: text.slice(2).trim(), start: offset, end: body.length });
    }
    offset += line.length + 1;
  }
  return found;
}

const sectionText = (body: string, section: Section): string =>
  body.slice(section.start, section.end);

/** The body with `entry` at the end of the section `name`; a missing section is appended. No other byte changes. */
function addLine(body: string, name: string, entry: string): string {
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const section = sections(body).find((s) => s.name === name);
  if (!section) {
    const gap = body.endsWith(eol + eol) ? '' : body.endsWith(eol) ? eol : eol + eol;
    return `${body}${gap}## ${name}${eol}${eol}${entry}${eol}`;
  }
  const text = sectionText(body, section).trimEnd();
  const lines = text.split(/\r?\n/);
  const inList = lines.length > 1 && /^(\s*[-*+] |\s+\S)/.test(lines.at(-1)!);
  const at = section.start + text.length;
  return `${body.slice(0, at)}${inList ? eol : eol + eol}${entry}${body.slice(at)}`;
}

/** The map and the issues of its repository from pinax; undefined when pinax cannot be used. */
function readLocal(pinax: Pinax, repo: string, nr: number): Local | undefined {
  try {
    const version = /\d+\.\d+\.\d+/.exec(pinax('--version'))?.[0];
    if (!version || version.localeCompare(MIN_PINAX, undefined, { numeric: true }) < 0) return;
    const host = process.env['GH_HOST'] || 'github.com';
    const at = host === 'github.com' ? repo : `${host}/${repo}`;
    const read = (...args: string[]) => JSON.parse(pinax(...args, '--repo', at, '--json')).result;
    const shown = read('show', String(nr));
    const listed: Listed[] = read('list', '--state', 'all');
    if (typeof shown.body !== 'string' || !Array.isArray(shown.sub_issues)) return;
    const url = (of: string, n: number) => `https://${host}/${of}/issues/${n}`;
    const { title, state, body, labels, assignees } = shown;
    return {
      url,
      map: { number: nr, title, url: url(repo, nr), state, body, repo, labels, assignees },
      links: shown.sub_issues,
      issues: new Map(listed.map((issue) => [issue.number, issue])),
    };
  } catch {
    return;
  }
}

/** The children of the map from pinax; those of another repository or missing there are read with `gh`. */
function localChildren(gh: Gh, repo: string, nr: number, local: Local): Child[] {
  const owner = repo.split('/')[0];
  let remote: Issue[] | undefined;
  return local.links.flatMap((link): Child[] => {
    const of = link.repo.includes('/') ? link.repo : `${owner}/${link.repo}`;
    const found = sameRepo(of, repo) ? local.issues.get(link.number) : undefined;
    if (!found) {
      remote ??= children(gh, repo, nr);
      return remote.filter((c) => c.number === link.number && sameRepo(c.repo, of));
    }
    const { number, title, state, labels, assignees, blocked_by: blockedBy } = found;
    const url = local.url(repo, number);
    return [{ number, title, url, state, body: '', repo, labels, assignees, blockedBy }];
  });
}

/** The titles of the open blockers from pinax; undefined when it lacks one of them. */
function localBlockers(repo: string, child: Child, local?: Local): string[] | undefined {
  if (!local || !child.blockedBy) return;
  const titles: string[] = [];
  for (const blocker of child.blockedBy) {
    if (blocker.state === 'closed') continue;
    const [, of, number] = /^(.+)#(\d+)$/.exec(blocker.issue) ?? [];
    const found = of && sameRepo(of, repo) ? local.issues.get(Number(number)) : undefined;
    if (blocker.state !== 'open' || !found) return;
    titles.push(found.title);
  }
  return titles;
}

const remoteBlockers = (gh: Gh, child: Issue): string[] =>
  list<{ state: string; title: string }>(
    gh,
    `repos/${child.repo}/issues/${child.number}/dependencies/blocked_by`,
    '{state,title}',
  )
    .filter((blocker) => blocker.state !== 'closed')
    .map((blocker) => blocker.title);

function checkMap(map: Issue, nr: number): Issue {
  map.body ??= '';
  if (!sections(map.body).some((s) => s.name === 'Destination'))
    throw new Error(`#${nr} is no map: it has no ## Destination section`);
  return map;
}

const readMap = (gh: Gh, repo: string, nr: number): Issue => checkMap(readIssue(gh, repo, nr), nr);

export function frontier(gh: Gh, repo: string, nr: number, pinax?: Pinax): Frontier {
  const local = pinax && readLocal(pinax, repo, nr);
  const map = local ? checkMap(local.map, nr) : readMap(gh, repo, nr);
  const present = sections(map.body);
  const result: Frontier = {
    map: {
      number: map.number,
      title: map.title,
      url: map.url,
      sections: SECTIONS.filter((name) => present.some((s) => s.name === name)),
    },
    frontier: [],
    blocked: [],
    claimed: [],
    closed: [],
    cleared: false,
  };
  const all: Child[] = local ? localChildren(gh, repo, nr, local) : children(gh, repo, nr);
  for (const child of all.sort((a, b) => a.number - b.number)) {
    const type = decisionType(child);
    if (!type) continue;
    const entry: Entry = { number: child.number, title: child.title, url: child.url, type };
    if (child.state === 'closed') {
      result.closed.push(entry);
      continue;
    }
    const blockers = localBlockers(repo, child, local) ?? remoteBlockers(gh, child);
    if (blockers.length) result.blocked.push({ ...entry, blockers });
    else if (child.assignees.length) result.claimed.push(entry);
    else result.frontier.push(entry);
  }
  const fog = present.find((s) => s.name === 'Not yet specified');
  const foggy =
    !!fog &&
    sectionText(map.body, fog)
      .replace(/^.*\n?/, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim() !== '';
  result.cleared =
    !foggy && !result.frontier.length && !result.blocked.length && !result.claimed.length;
  return result;
}

const normalized = (text: string): string => text.replace(/\r\n/g, '\n').trim();

/** Returns what it wrote, so a repeated run returns an empty list. */
export function resolve(gh: Gh, repo: string, resolution: Resolution): string[] {
  const { map, decision, answerFile, outOfScope } = resolution;
  const gist = resolution.gist.replace(/\s+/g, ' ').trim();
  const answer = normalized(readFileSync(answerFile, 'utf8'));
  if (!answer) throw new Error(`the answer file ${answerFile} is empty`);
  if (!gist) throw new Error('--gist is empty');
  readMap(gh, repo, map);
  // a child may live in another repository, one of the map's own wins over the same number elsewhere
  const matches = children(gh, repo, map).filter((c) => c.number === decision);
  const child = matches.find((c) => c.repo.toLowerCase() === repo.toLowerCase()) ?? matches[0];
  if (!child) throw new Error(`#${decision} is no child of the map #${map}`);
  if (!decisionType(child)) throw new Error(`#${decision} has no decision:<type> label`);

  const done: string[] = [];
  const route = `repos/${child.repo}/issues/${decision}`;
  const comments = list<{ body: string }>(gh, `${route}/comments`, '{body}');
  if (!comments.some((c) => normalized(c.body ?? '') === answer)) {
    gh('api', '-X', 'POST', `${route}/comments`, '-F', `body=@${answerFile}`);
    done.push('comment');
  }
  if (child.state !== 'closed') {
    gh('api', '-X', 'PATCH', route, '-f', 'state=closed');
    done.push('close');
  }
  // read again right before the write: others edit the map too
  const body = readMap(gh, repo, map).body;
  const name = outOfScope ? 'Out of scope' : 'Decisions so far';
  const section = sections(body).find((s) => s.name === name);
  if (!section || !sectionText(body, section).includes(`](${child.url})`)) {
    const dir = mkdtempSync(path.join(tmpdir(), 'map-'));
    try {
      const file = path.join(dir, 'body.md');
      writeFileSync(file, addLine(body, name, `- [${child.title}](${child.url}): ${gist}`));
      gh('api', '-X', 'PATCH', `repos/${repo}/issues/${map}`, '-F', `body=@${file}`);
      done.push('map');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return done;
}

const number = (text: string | undefined): number => {
  if (!/^[1-9]\d*$/.test(text ?? '')) throw new Error(USAGE);
  return Number(text);
};

/** The command line; returns the exit code. */
export function main(
  args: string[],
  gh: Gh,
  out: (line: string) => void = console.log,
  err: (line: string) => void = console.error,
  pinax?: Pinax,
): number {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        repo: { type: 'string' },
        'answer-file': { type: 'string' },
        gist: { type: 'string' },
        'out-of-scope': { type: 'boolean' },
      },
    });
    const [command, first, second] = positionals;
    const wanted = command === 'frontier' ? 2 : command === 'resolve' ? 3 : 0;
    if (positionals.length !== wanted) throw new Error(USAGE);
    const map = number(first);
    const repo = () =>
      values.repo ?? gh('repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner');
    if (command === 'frontier') {
      out(JSON.stringify(frontier(gh, repo(), map, pinax)));
      return 0;
    }
    const decision = number(second);
    const { 'answer-file': answerFile, gist } = values;
    if (!answerFile || gist === undefined) throw new Error(USAGE);
    const outOfScope = values['out-of-scope'];
    const done = resolve(gh, repo(), { map, decision, answerFile, gist, outOfScope });
    out(
      done.length ? `resolved #${decision}: ${done.join(', ')}` : `#${decision} already resolved`,
    );
    return 0;
  } catch (error) {
    const e = error as { stderr?: string; message: string };
    err(
      `error: ${String(e.stderr || e.message)
        .trim()
        .replace(/\s*\n\s*/g, ' ')}`,
    );
    return 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const run =
    (command: string) =>
    (...args: string[]) =>
      execFileSync(command, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      }).trim();
  process.exitCode = main(process.argv.slice(2), run('gh'), undefined, undefined, run('pinax'));
}
