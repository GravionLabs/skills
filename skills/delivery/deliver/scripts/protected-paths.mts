// The protected paths of the deliver loop: a pull request that changes one of them is not merged by the loop.
// `planner` matches the planned files of a PBI with the same rules (`planner/scripts/check-protected.mts`).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The manifests (lower-case file name) with a comparator: a change of their dependencies alone is no hit. */
export const MANIFESTS = [
  'package.json',
  'cargo.toml',
  'pnpm-workspace.yaml',
  'pyproject.toml',
  'go.mod',
  'directory.packages.props',
] as const;

/** `deliver.protectedPaths` replaces the default list, `protected-paths.json` next to the skill. */
export const protectedList = (configured: string[] | undefined): string[] =>
  configured ??
  JSON.parse(
    readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../protected-paths.json'),
      'utf8',
    ),
  );

// `dir/` is a directory at the root, anything else a file name anywhere. Without regard to case (a checkout on macOS
// or Windows writes `.Claude/` into `.claude/`), and a file named like a protected directory counts too (a symlink
// `.claude`).
export const protectedHits = (files: string[], list: string[]): string[] =>
  files.filter((file) => {
    const name = file.toLowerCase();
    return list.some((entry) => {
      const guarded = entry.toLowerCase();
      return guarded.endsWith('/')
        ? name.startsWith(guarded) || name === guarded.slice(0, -1)
        : name === guarded || path.posix.basename(name) === guarded;
    });
  });

/** The manifest name of a file whose dependency-only change is no hit; none inside a protected directory. */
export function exceptedManifest(
  file: string,
  list: string[],
): (typeof MANIFESTS)[number] | undefined {
  const lower = file.toLowerCase();
  if (list.some((entry) => entry.endsWith('/') && lower.startsWith(entry.toLowerCase())))
    return undefined;
  return MANIFESTS.find((name) => name === path.posix.basename(lower));
}

/**
 * The paths whose change is always risk `high` (#1757): workflows, composite actions and `CODEOWNERS`, from
 * `high-risk-paths.json` next to the skill. A fixed list: no project config shortens it.
 */
export const HIGH_RISK_PATHS: readonly string[] = JSON.parse(
  readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../high-risk-paths.json'),
    'utf8',
  ),
);

/** The changed files that make a pull request risk `high`; matched as protected paths (`protectedHits`). */
export const highRiskHits = (files: readonly string[]): string[] =>
  protectedHits([...files], [...HIGH_RISK_PATHS]);

/** The workflow directory: a change under it is its own PBI and is always merged by a person. */
export const WORKFLOWS = '.github/workflows/';

const NOTES_HEADING = /^##[ \t]+Technical Notes[ \t]*$/im;
const DECLARED = /^[ \t]*(?:[-*][ \t]+)?Dependency-only:(.*)$/i;

/** Start and end of the text of `## Technical Notes` of a body, nothing when the body has none. */
export function notesRange(body: string): [number, number] | undefined {
  const heading = NOTES_HEADING.exec(body);
  if (!heading) return undefined;
  const start = heading.index + heading[0].length;
  const next = /^##?[ \t]/m.exec(body.slice(start));
  return [start, next ? start + next.index : body.length];
}

/** A file name as the notes write it: without backticks and a leading `./`. */
export const cleanName = (file: string): string =>
  file
    .trim()
    .replace(/^`+|`+$/g, '')
    .replace(/^(\.\/)+/, '');
const words = (line: string) =>
  line
    .split(/[\s,;()`]+/)
    .map((word) => cleanName(word.replace(/[.:]+$/, '')))
    .filter(Boolean);

/**
 * What the Technical Notes of an issue body say: the files declared dependency-only and the other words (file
 * names). `check-protected.mts` of `planner` and the guard of a ready issue match a protected path by this name.
 */
export function technicalNotes(body: string): {
  declared: Set<string>;
  named: Set<string>;
} {
  const declared = new Set<string>();
  const named = new Set<string>();
  const range = notesRange(body);
  for (const line of range ? body.slice(...range).split(/\r?\n/) : []) {
    const match = DECLARED.exec(line);
    for (const word of words(match ? match[1]! : line)) (match ? declared : named).add(word);
  }
  return { declared, named };
}

/** `deliver.verifierPaths` replaces the default list, `verifier-paths.json` next to the skill. */
export const verifierList = (configured: string[] | undefined): string[] =>
  configured ??
  JSON.parse(
    readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../verifier-paths.json'),
      'utf8',
    ),
  );

const globOf = (entry: string): RegExp =>
  new RegExp(
    `^${entry
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^/]*')}$`,
  );

/**
 * The files of a list of verifier paths: files that decide whether a change passes. Entries match as protected paths
 * do (`dir/` at the root, else a file name anywhere, without regard to case), plus `*` inside a file name.
 */
export const verifierHits = (files: string[], list: string[]): string[] =>
  files.filter((file) => {
    const name = file.toLowerCase();
    return list.some((entry) => {
      const verifier = entry.toLowerCase();
      if (verifier.endsWith('/'))
        return name.startsWith(verifier) || name === verifier.slice(0, -1);
      return verifier.includes('*')
        ? globOf(verifier).test(path.posix.basename(name))
        : name === verifier || path.posix.basename(name) === verifier;
    });
  });

/** `deliver.baselinePaths` replaces the default list, `baseline-paths.json` next to the skill; matched as `verifierHits`. */
export const baselineList = (configured: string[] | undefined): string[] =>
  configured ??
  JSON.parse(
    readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../baseline-paths.json'),
      'utf8',
    ),
  );

/** `deliver.testPaths` replaces the default list, `test-paths.json` next to the skill. */
export const testList = (configured: string[] | undefined): string[] =>
  configured ??
  JSON.parse(
    readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../test-paths.json'),
      'utf8',
    ),
  );

/**
 * The files of a list of test paths. `dir/` is a directory at any depth, anything else a file name anywhere; `*`
 * matches inside a name. With regard to case, so that `contest.cs` is no `*Test.cs`.
 */
export const testHits = (files: string[], list: string[]): string[] => {
  const patterns = list.map((entry) => {
    const parts = entry.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
    return new RegExp(`(^|/)${parts.join('[^/]*')}${entry.endsWith('/') ? '' : '$'}`);
  });
  return files.filter((file) => patterns.some((pattern) => pattern.test(file)));
};

const CODE =
  /\.(?:[cm]?[jt]sx?|cs|fs|vb|go|rs|py|java|kt|kts|scala|swift|c|h|cc|cpp|cxx|hpp|m|mm|rb|php|ps1|psm1|sh|bash|sql|vue|svelte|dart|ex|exs|clj|lua|r|zig)$/i;

/** A code file that is no test: not below `docs/` or `site/`, not a config file (`*.config.*`, a dot file). */
export const sourceFiles = (files: string[], tests: string[]): string[] => {
  const isTest = new Set(testHits(files, tests));
  return files.filter((file) => {
    const name = path.posix.basename(file);
    return (
      CODE.test(name) &&
      !isTest.has(file) &&
      !/^(docs|site)\//.test(file) &&
      !name.startsWith('.') &&
      !/\.config\.[^.]+$/.test(name)
    );
  });
};
