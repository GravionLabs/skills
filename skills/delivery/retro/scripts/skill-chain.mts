// The skills a worker session loaded against the ones its edits call for, for `transcript-audit.mts` and
// `skill-audit.mts`. Only skill names and paths leave this module; the transcript text it reads is data.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { skillFile } from '../../deliver/scripts/skill-path.mts';

/** A tool call of a transcript with its result, if one arrived. */
export type Call = {
  name: string;
  input: { skill?: unknown; file_path?: unknown; command?: unknown };
  failed: boolean;
  output: string;
};
export type Chain = {
  loaded: string[];
  expected: string[];
  missing: { skill: string; file: string }[];
  notInstalled: string[];
};

const RETRO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANGUAGES: Record<string, string> = {
  '.ts': 'ts',
  '.tsx': 'ts',
  '.mts': 'ts',
  '.cts': 'ts',
  '.rs': 'rust',
  '.py': 'py',
  '.go': 'go',
  '.cs': 'dotnet',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.swift': 'swift',
};
const SKILL_PATH = /(?:^|[/\\])([a-z0-9-]+)[/\\]SKILL\.md$/;
const PRINTERS = new Set(
  ['cat', 'head', 'tail', 'sed', 'awk', 'less', 'more', 'bat', 'nl'].concat([
    'get-content',
    'gc',
    'type',
  ]),
);
const TOKEN = /"(?:\\.|[^"\\])*"|'[^']*'|&>>?|\d*>>?&?|<|\|\||&&|[;&|\n()]|[^\s"'<>;&|()]+/g;

/** A shell command without the bodies of its heredocs: text it only writes. */
export const withoutHeredocs = (command: string): string =>
  command.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g, '$3');

/** The words of each simple command, grouped by pipeline; quotes are removed from a word. */
function pipelines(command: string): { words: string[]; redirected: boolean }[][] {
  const empty = () => ({ words: [] as string[], redirected: false });
  let part = empty();
  let pipeline = [part];
  const all = [pipeline];
  let redirect: string | undefined;
  for (const [token] of withoutHeredocs(command).replace(/\\\n/g, ' ').matchAll(TOKEN)) {
    if (token === '|') pipeline.push((part = empty()));
    else if (/^(\|\||&&|[;&\n()])$/.test(token)) all.push((pipeline = [(part = empty())]));
    else if (/[<>]/.test(token) && !/^["']/.test(token)) redirect = token;
    else if (redirect) {
      // stdout into a file or a pipe-less target; `2>…` and `>&2` still show it
      if (/^(1|&)?>/.test(redirect) && !(redirect.endsWith('&') && /^\d$/.test(token)))
        part.redirected = true;
      redirect = undefined;
    } else part.words.push(token.replace(/^(["'])([\s\S]*)\1$/, '$2'));
  }
  return all;
}

/** Whether a simple command shows what it reads. */
function prints({ words, redirected }: { words: string[]; redirected: boolean }): boolean {
  const [program = '', ...rest] = words;
  const name = program.split('/').pop()!.toLowerCase();
  if (redirected || !PRINTERS.has(name)) return false;
  return name !== 'sed' || !rest.some((word) => /^(-[a-zA-Z]*i|--in-place)/.test(word));
}

/** The skills whose `SKILL.md` a shell command prints. */
function printedSkills(command: string): string[] {
  return pipelines(command).flatMap((pipeline) =>
    pipeline.flatMap((part, at) =>
      pipeline.slice(at).every(prints)
        ? part.words.slice(1).flatMap((word) => SKILL_PATH.exec(word)?.[1] ?? [])
        : [],
    ),
  );
}

/** The skills one tool call loaded. */
export function loadsOf({ name, input, failed, output }: Call): string[] {
  if (failed) return [];
  if (name === 'Skill') {
    const skill = String(input.skill).split(':').pop()!;
    return /^[a-z0-9-]+$/.test(skill) ? [skill] : [];
  }
  if (name === 'Read') return SKILL_PATH.exec(String(input.file_path))?.slice(1) ?? [];
  if (name !== 'Bash' && name !== 'PowerShell') return [];
  // a pipe or `|| true` hides the exit code of a missing file
  return printedSkills(String(input.command ?? '')).filter(
    (skill) => !output.includes(`${skill}/SKILL.md: No such file`),
  );
}

/** The language of an edited file (`relative` to the repository); `ng` for Angular sources below an `angular.json`. */
function languageOf(relative: string, repo: string): string | undefined {
  const extension = path.extname(relative);
  if (extension === '.ts' || extension === '.html')
    for (let dir = path.dirname(relative); ; dir = path.dirname(dir)) {
      if (existsSync(path.join(repo, dir, 'angular.json'))) return 'ng';
      if (dir === path.dirname(dir)) break;
    }
  return LANGUAGES[extension];
}

function installed(skill: string, repo: string): boolean {
  return (
    ['.agents', '.claude'].some((client) =>
      existsSync(path.join(repo, client, 'skills', skill, 'SKILL.md')),
    ) || skillFile(skill, RETRO_DIR) !== undefined
  );
}

/**
 * `calls` in the order of the transcript; `edited` are the edited files relative to the worktree, `repo` the repository
 * they are looked up in. `reasons` holds per expected skill the first edited file that calls for it.
 */
export function skillChain(
  calls: Call[],
  edited: string[],
  repo: string,
): Chain & { reasons: Map<string, string> } {
  const loaded = [...new Set(calls.flatMap(loadsOf))];
  const reasons = new Map<string, string>();
  for (const file of edited) {
    const language = languageOf(file, repo);
    const skills = ['implementation'];
    if (language) skills.push(`${language}-implementation`, `${language}-test`);
    for (const skill of skills) if (!reasons.has(skill)) reasons.set(skill, file);
  }
  const expected = [...reasons.keys()];
  const notInstalled = expected.filter((skill) => !installed(skill, repo));
  const missing = expected
    .filter((skill) => !notInstalled.includes(skill) && !loaded.includes(skill))
    .map((skill) => ({ skill, file: reasons.get(skill)! }));
  return { loaded, expected, missing, notInstalled, reasons };
}
