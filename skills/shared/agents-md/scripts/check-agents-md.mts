// Checks every AGENTS.md of a repository and the reference files under docs/agents-md-refs/ (of the root
// and of each directory with an AGENTS.md): size against the budget, each file of the root named by an
// AGENTS.md with a reading condition, each target present. Hints (they never change the exit code): lines
// of these files outside code fences whose wording reads like the state of work.
// Usage: node check-agents-md.mts [repo] [--budget <n>] [--ref-budget <n>] [--json]. Exit 1 on any problem, 2 on bad usage.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_BUDGET = 8000;
export const DEFAULT_REF_BUDGET = 8000;
const REFS_DIR = 'docs/agents-md-refs';
const REF_RE = /docs\/agents-md-refs\/[^\s`'"()<>[\]]+\.md/g;
const CONDITION_RE = /\bbefore\b.+\bread\b/i;
const STATE_RE = /\bso far\b|\b(?:not|no)(?: \w+)? yet\b(?! another\b)/i;

export interface Problem {
  kind: 'over-budget' | 'ref-over-budget' | 'unreferenced' | 'no-condition' | 'missing';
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
  refBudget: number;
  files: FileSize[];
  problems: Problem[];
  hints: Hint[];
  ok: boolean;
}

const posix = (p: string): string => p.split(sep).join('/');

function walk(dir: string, visit: (file: string) => void): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      walk(join(dir, entry.name), visit);
    } else if (entry.isFile()) visit(join(dir, entry.name));
  }
}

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

export function check(
  root: string,
  budget = DEFAULT_BUDGET,
  refBudget = DEFAULT_REF_BUDGET,
): Report {
  const agents: string[] = [];
  const markdown: string[] = [];
  walk(root, (f) => {
    const rel = posix(relative(root, f));
    if (f.endsWith(`${sep}AGENTS.md`)) agents.push(rel);
    else if (rel.endsWith('.md')) markdown.push(rel);
  });
  agents.sort();
  // the reference files of the root and of each directory with an AGENTS.md
  const prefixes = ['', ...agents.map((a) => a.slice(0, -'AGENTS.md'.length))];
  const refFiles = markdown
    .filter((m) => prefixes.some((p) => m.startsWith(`${p}${REFS_DIR}/`)))
    .sort();

  const files: FileSize[] = [];
  const problems: Problem[] = [];
  const hints: Hint[] = [];
  const named = new Set<string>(); // reference files named with a condition by some AGENTS.md
  const mentioned = new Set<string>(); // named at all

  for (const rel of agents) {
    const text = readFileSync(join(root, rel), 'utf8');
    const characters = text.length;
    const overBudget = characters > budget;
    files.push({ path: rel, characters, budget, overBudget });
    if (overBudget)
      problems.push({
        kind: 'over-budget',
        file: rel,
        message: `${rel}: ${characters} / ${budget} characters, ${characters - budget} over; move a section to ${REFS_DIR}/<topic>.md`,
      });

    hints.push(...stateHints(rel, text));
    for (const [line] of proseLines(text)) {
      for (const target of new Set(line.match(REF_RE) ?? [])) {
        mentioned.add(target);
        if (!CONDITION_RE.test(line))
          problems.push({
            kind: 'no-condition',
            file: rel,
            message: `${rel}: ${target} is named without a reading condition; write "before <task>, read ${target}"`,
          });
        else named.add(target);
        const exists =
          existsSync(join(root, target)) || existsSync(join(root, dirname(rel), target));
        if (!exists)
          problems.push({
            kind: 'missing',
            file: rel,
            message: `${rel}: ${target} is named but does not exist`,
          });
      }
    }
  }

  for (const ref of refFiles) {
    const text = readFileSync(join(root, ref), 'utf8');
    hints.push(...stateHints(ref, text));
    const characters = text.length;
    const overBudget = characters > refBudget;
    files.push({ path: ref, characters, budget: refBudget, overBudget });
    if (overBudget)
      problems.push({
        kind: 'ref-over-budget',
        file: ref,
        message: `${ref}: ${characters} / ${refBudget} characters, ${characters - refBudget} over; split it by topic or drop what the code or a skill already says`,
      });
    if (ref.startsWith(`${REFS_DIR}/`) && !mentioned.has(ref))
      problems.push({
        kind: 'unreferenced',
        file: ref,
        message: `${ref}: no AGENTS.md names this file; add "before <task>, read ${ref}" or delete it`,
      });
  }

  return { root, budget, refBudget, files, problems, hints, ok: problems.length === 0 };
}

export function format(report: Report): string {
  const lines = report.files.map((f) => `${f.path}: ${f.characters} / ${f.budget}`);
  for (const p of report.problems) lines.push(`problem [${p.kind}] ${p.message}`);
  for (const h of report.hints) lines.push(`hint ${h.message}`);
  if (!report.files.some((f) => f.path.endsWith('AGENTS.md'))) lines.push('no AGENTS.md found');
  return lines.join('\n');
}

function main(argv: string[]): number {
  let budget = DEFAULT_BUDGET;
  let refBudget = DEFAULT_REF_BUDGET;
  let json = false;
  let repo: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--budget' || a === '--ref-budget') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n <= 0) {
        console.error(`${a} needs a positive integer`);
        return 2;
      }
      if (a === '--budget') budget = n;
      else refBudget = n;
    } else if (a.startsWith('-')) {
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
  const report = check(root, budget, refBudget);
  console.log(json ? JSON.stringify(report, null, 2) : format(report));
  return report.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
