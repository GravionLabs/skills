// Checks the AGENTS.md files of a repository: the one at the root against the budget, one in a folder against
// NESTED_BUDGET, and that no docs/agents-md-refs/ is left. Not counted: node_modules, dot folders, fixtures,
// testdata, templates, a skill (a folder with a SKILL.md) and each --exclude <folder>. Hints (they never change
// the exit code): lines outside code fences whose wording reads like the state of work.
// Usage: node check-agents-md.mts [repo] [--budget <n>] [--exclude <folder>]... [--json]. Exit 1 on any problem, 2 on bad usage.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_BUDGET = 8000;
export const NESTED_BUDGET = 2000;
const REFS_DIR = 'docs/agents-md-refs';
const SKIPPED = new Set(['node_modules', 'fixtures', 'testdata', 'templates']);
const STATE_RE = /\bso far\b|\b(?:not|no)(?: \w+)? yet\b(?! another\b)/i;

export interface Problem {
  kind: 'over-budget' | 'reference-files';
  file: string;
  message: string;
}
export interface Hint {
  file: string;
  line: number;
  message: string;
}
export interface FileSize {
  path: string;
  characters: number;
  budget: number;
  overBudget: boolean;
}
export interface Report {
  root: string;
  budget: number;
  nestedBudget: number;
  files: FileSize[];
  problems: Problem[];
  hints: Hint[];
  ok: boolean;
}

const posix = (p: string): string => p.split(sep).join('/');

// The lines outside code fences; a fence closes only with its own character, at least as long.
function* proseLines(text: string): Generator<[line: string, number: number]> {
  let fence = '';
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const [, marker = '', rest = ''] = /^\s*(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (fence) {
      if (marker.startsWith(fence) && !rest.trim()) fence = '';
    } else if (marker && !(marker.startsWith('`') && rest.includes('`'))) fence = marker;
    else yield [line, i + 1];
  }
}

function stateHints(file: string, text: string): Hint[] {
  const hints: Hint[] = [];
  for (const [line, number] of proseLines(text)) {
    const words = STATE_RE.exec(line)?.[0];
    if (words)
      hints.push({
        file,
        line: number,
        message: `${file}:${number}: "${words}" reads like the state of work; delete the statement (code and issues show it), keep it only if it is a rule`,
      });
  }
  return hints;
}

export function check(root: string, budget = DEFAULT_BUDGET, exclude: string[] = []): Report {
  const agents: string[] = [];
  const problems: Problem[] = [];
  const excluded = new Set(exclude.map((e) => e.replace(/\/+$/, '')));
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = posix(relative(root, full));
      if (!entry.isDirectory()) {
        if (entry.name === 'AGENTS.md') agents.push(rel);
        continue;
      }
      if (rel === REFS_DIR || rel.endsWith(`/${REFS_DIR}`))
        problems.push({
          kind: 'reference-files',
          file: rel,
          message: `${rel}: reference files are no longer used; put what the skill agents-md admits into the AGENTS.md of the folder it holds for, then delete ${rel}`,
        });
      const skipped =
        SKIPPED.has(entry.name) ||
        entry.name.startsWith('.') ||
        excluded.has(rel) ||
        existsSync(join(full, 'SKILL.md'));
      if (!skipped) walk(full);
    }
  };
  walk(root);

  const files: FileSize[] = [];
  const hints: Hint[] = [];
  const isRoot = (rel: string): boolean => rel === 'AGENTS.md';
  // the root file first, then by path
  agents.sort((a, b) => Number(isRoot(b)) - Number(isRoot(a)) || (a < b ? -1 : 1));
  for (const rel of agents) {
    const text = readFileSync(join(root, rel), 'utf8');
    const limit = isRoot(rel) ? budget : NESTED_BUDGET;
    const characters = text.length;
    const overBudget = characters > limit;
    files.push({ path: rel, characters, budget: limit, overBudget });
    if (overBudget)
      problems.push({
        kind: 'over-budget',
        file: rel,
        message: `${rel}: ${characters} / ${limit} characters, ${characters - limit} over; delete what a check reports or the code shows${isRoot(rel) ? ', and move what holds for one folder into its AGENTS.md' : ''}`,
      });
    hints.push(...stateHints(rel, text));
  }
  return {
    root,
    budget,
    nestedBudget: NESTED_BUDGET,
    files,
    problems,
    hints,
    ok: !problems.length,
  };
}

export function format(report: Report): string {
  const lines = report.files.map((f) => `${f.path}: ${f.characters} / ${f.budget}`);
  for (const p of report.problems) lines.push(`problem [${p.kind}] ${p.message}`);
  for (const h of report.hints) lines.push(`hint ${h.message}`);
  if (!report.files.length) lines.push('no AGENTS.md found');
  return lines.join('\n');
}

function main(argv: string[]): number {
  let budget = DEFAULT_BUDGET;
  let json = false;
  let repo: string | undefined;
  const exclude: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--budget') {
      budget = Number(argv[++i]);
      if (!Number.isInteger(budget) || budget <= 0) {
        console.error(`${a} needs a positive integer`);
        return 2;
      }
    } else if (a === '--exclude' && argv[i + 1]) exclude.push(argv[++i]);
    else if (a.startsWith('-')) {
      console.error(`unknown option ${a}`);
      return 2;
    } else repo = a;
  }
  let root: string;
  try {
    root = resolve(
      repo ?? execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim(),
    );
    if (!statSync(root).isDirectory()) throw new Error('not a directory');
  } catch {
    console.error('repository not found: pass a directory or run inside a git repository');
    return 2;
  }
  const report = check(root, budget, exclude);
  console.log(json ? JSON.stringify(report, null, 2) : format(report));
  return report.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
