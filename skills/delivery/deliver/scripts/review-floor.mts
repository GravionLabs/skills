// The risk floor of a review picked by risk (`models.roles.review` `risk`): the implementer's risk level never selects a
// weaker review alone. Its inputs come from the tracker (the diff of the reviewed commit against its merge base) and
// the executor's protected list, never from a file or comment the worker writes.
import { HANDS_OFF, guardCheck } from './gates/guard.mts';
import { projectConfigAt } from './project-config.mts';
import {
  baselineList,
  highRiskHits,
  protectedList,
  sourceFiles,
  testHits,
  testList,
  verifierHits,
  verifierList,
} from './protected-paths.mts';
import type { DiffFile, Tracker } from './tracker.mts';

/**
 * A larger diff is reviewed by `strong`: more changed files, more added plus deleted lines, or more characters in
 * added lines (long lines count few lines).
 */
export const REVIEW_FLOOR = { files: 15, lines: 400, characters: 40_000 };

/** From this fix round on a changed test file is a reason of the floor (rounds 3 and 4 also run a tier up). */
export const LATE_FIX_ROUND = 3;

/** `deliver.protectedPaths` of the project config at the commit, as the guard CLI reads it. Throws when unreadable. */
export function protectedListAt(tracker: Tracker, sha: string): string[] {
  return protectedList(projectConfigAt(tracker, sha).deliver?.protectedPaths);
}

/** The list `deliver.<key>` of the project config at the commit. Throws when unreadable or not a list of names. */
function configuredList(
  tracker: Tracker,
  sha: string,
  key: 'verifierPaths' | 'testPaths' | 'baselinePaths',
): string[] | undefined {
  const configured = projectConfigAt(tracker, sha).deliver?.[key];
  if (
    configured !== undefined &&
    !(
      Array.isArray(configured) &&
      configured.every((entry) => typeof entry === 'string' && entry.length > 0)
    )
  )
    throw new Error(`deliver.${key} is not a list of paths`);
  return configured as string[] | undefined;
}

/** `deliver.verifierPaths` at the commit, else the default; throws on an invalid one: the floor then applies. */
export function verifierListAt(tracker: Tracker, sha: string): string[] {
  return verifierList(configuredList(tracker, sha, 'verifierPaths'));
}

/** `deliver.baselinePaths` at the commit, else the default; throws on an invalid one: the floor then applies. */
export function baselineListAt(tracker: Tracker, sha: string): string[] {
  return baselineList(configuredList(tracker, sha, 'baselinePaths'));
}

/** `deliver.testPaths` at the commit, else the default; throws on an invalid one: the floor then applies. */
export function testListAt(tracker: Tracker, sha: string): string[] {
  return testList(configuredList(tracker, sha, 'testPaths'));
}

// the names reach the brief of the reviewer: no line breaks from a file name
const named = (files: string[]) => files.map((file) => file.replace(/\p{Cc}/gu, '?'));

/** What the diff says about its tests; each list is empty when the signal is not raised. */
export type TestSignals = {
  /** The changed source files of a diff that changes no test file. */
  untested: string[];
  /** The changed test files, from fix round `LATE_FIX_ROUND` on. */
  lateTests: string[];
};

function testSignals(diff: DiffFile[], tests: string[], fixRounds: number): TestSignals {
  // the old name of a renamed test is a test change too
  const changed = testHits(
    [
      ...new Set(
        diff.flatMap(({ path, previousPath }) =>
          previousPath === undefined ? [path] : [path, previousPath],
        ),
      ),
    ],
    tests,
  );
  return {
    untested:
      changed.length > 0
        ? []
        : named(
            sourceFiles(
              diff.map((file) => file.path),
              tests,
            ),
          ),
    lateTests: fixRounds >= LATE_FIX_ROUND ? named(changed) : [],
  };
}

/** The test signals of the diff of `head` against its merge base. Throws when unreadable. */
export function testSignalsOf(input: {
  tracker: Tracker;
  refs(): { base: string; head: string };
  testPaths(base: string): string[];
  /** The fix rounds of the issue so far. */
  fixRounds: number;
}): TestSignals {
  const { base, head } = input.refs();
  return testSignals(input.tracker.diffOf(base, head), input.testPaths(base), input.fixRounds);
}

/** The verifier files the diff of `head` against its merge base touches (also the old name of a rename). Throws when unreadable. */
export function verifierFilesOf(input: {
  tracker: Tracker;
  refs(): { base: string; head: string };
  verifierPaths(base: string): string[];
}): string[] {
  const { base, head } = input.refs();
  const files = input.tracker
    .diffOf(base, head)
    .flatMap(({ path, previousPath }) =>
      previousPath === undefined ? [path] : [path, previousPath],
    );
  return verifierHits([...new Set(files)], input.verifierPaths(base));
}

/** The keys a key of the head file may have had at the merge base: itself, and the one under the old name of a rename. */
type OldKeys = (key: string) => string[];

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

/** Whether a value without a counterpart at the merge base accepts anything: a count of 0 or an empty list does not. */
const accepts = (value: unknown): boolean => {
  if (typeof value === 'number') return value > 0;
  if (value && typeof value === 'object') return Object.values(value).some(accepts);
  return true;
};

/** A higher number, a new key or element, or any other change of a value. */
function grew(base: unknown, head: unknown, oldKeys: OldKeys): boolean {
  if (typeof base === 'number' && typeof head === 'number') return head > base;
  if (Array.isArray(base) && Array.isArray(head)) {
    const left = base.map(canonical);
    return head.some((element) => {
      const keys = typeof element === 'string' ? oldKeys(element) : [element];
      const at = left.findIndex((known) => keys.some((key) => canonical(key) === known));
      if (at < 0) return true;
      left.splice(at, 1);
      return false;
    });
  }
  if (base && head && typeof base === 'object' && typeof head === 'object') {
    if (Array.isArray(base) || Array.isArray(head)) return true;
    const was = base as Record<string, unknown>;
    return Object.entries(head).some(([key, value]) => {
      const known = oldKeys(key).filter((old) => Object.hasOwn(was, old));
      return known.length === 0
        ? accepts(value)
        : known.every((old) => grew(was[old], value, oldKeys));
    });
  }
  return base !== head;
}

/** A baseline file that is new or accepts more than at the merge base; one that cannot be parsed counts as raised. */
function raised(file: string, base: string | undefined, head: string, oldKeys: OldKeys): boolean {
  if (base === undefined) return true;
  // any other file is an entry baseline: one violation per line
  const parse = (text: string): unknown =>
    /\.json$/i.test(file)
      ? JSON.parse(text.trim() === '' ? '{}' : text)
      : text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
  try {
    return grew(parse(base), parse(head), oldKeys);
  } catch {
    return true;
  }
}

/**
 * The baseline files the diff of `head` against its merge base adds or raises; a lowered or deleted one is none.
 * Throws when unreadable.
 */
export function baselineFilesOf(input: {
  tracker: Tracker;
  refs(): { base: string; head: string };
  baselinePaths(base: string): string[];
}): string[] {
  const { base, head } = input.refs();
  const list = input.baselinePaths(base);
  const diff = input.tracker.diffOf(base, head);
  const renames = diff.flatMap(({ path, previousPath }) =>
    previousPath === undefined ? [] : [[previousPath, path] as const],
  );
  const oldKeys: OldKeys = (key) => [
    key,
    ...renames
      .filter(([, to]) => key.startsWith(to))
      .map(([from, to]) => from + key.slice(to.length)),
  ];
  const isBaseline = (file: string) => verifierHits([file], list).length > 0;
  return named(
    diff
      .filter(({ path, previousPath = path }) => {
        if (!isBaseline(path) && !isBaseline(previousPath)) return false;
        const after = input.tracker.fileAt(head, path);
        if (after === undefined) return false;
        // a file renamed into a baseline name is a new baseline
        const before = isBaseline(previousPath)
          ? input.tracker.fileAt(base, previousPath)
          : undefined;
        return raised(path, before, after, oldKeys);
      })
      .map(({ path }) => path),
  );
}

/**
 * Why the review of the commit `head` runs `strong` whatever the risk level says, else nothing: the diff against the
 * merge base changes a workflow, composite action or CODEOWNERS, changes a verifier file or adds or raises a baseline (all named), changes a protected path (as the guard judges it), is larger than `REVIEW_FLOOR`, changes source files and no test file, changes a test
 * file in a late fix round (`testSignalsOf`), or cannot be read, as a file without diff text (binary, too large).
 */
export function reviewFloor(input: {
  tracker: Tracker;
  /** The merge base and the reviewed commit. */
  refs(): { base: string; head: string };
  /** The protected list of the guard of this executor. */
  protectedPaths(base: string): string[];
  /** The verifier list at the merge base (`verifierListAt`); throws on an invalid one. */
  verifierPaths(base: string): string[];
  /** The test list at the merge base (`testListAt`); throws on an invalid one. */
  testPaths(base: string): string[];
  /** The baseline list at the merge base (`baselineListAt`); throws on an invalid one. */
  baselinePaths(base: string): string[];
  /** The fix rounds of the issue so far. */
  fixRounds: number;
}): string | undefined {
  const { tracker } = input;
  try {
    const { base, head } = input.refs();
    const verifier = verifierFilesOf({
      ...input,
      refs: () => ({ base, head }),
    });
    const baselines = baselineFilesOf({ ...input, refs: () => ({ base, head }) });
    // whatever `deliver.protectedPaths` says: a workflow, composite action or CODEOWNERS (#1757)
    const highRisk = named(
      highRiskHits([
        ...new Set(
          tracker
            .diffOf(base, head)
            .flatMap(({ path, previousPath }) =>
              previousPath === undefined ? [path] : [path, previousPath],
            ),
        ),
      ]),
    );
    const reasons = [
      ...(highRisk.length > 0
        ? [`changes workflow or code-owner files (${highRisk.join(', ')})`]
        : []),
      ...(verifier.length > 0 ? [`changes verifier files (${verifier.join(', ')})`] : []),
      ...(baselines.length > 0 ? [`adds or raises a baseline (${baselines.join(', ')})`] : []),
    ];
    if (reasons.length > 0) return reasons.join('; ');
    const diff = tracker.diffOf(base, head);
    if (diff.length > REVIEW_FLOOR.files) return `changes more than ${REVIEW_FLOOR.files} files`;
    if (diff.reduce((sum, file) => sum + file.lines, 0) > REVIEW_FLOOR.lines)
      return `changes more than ${REVIEW_FLOOR.lines} lines`;
    const unread = diff.find((file) => file.characters === undefined);
    if (unread) return `the diff cannot be read (no diff of ${unread.path})`;
    if (diff.reduce((sum, file) => sum + file.characters!, 0) > REVIEW_FLOOR.characters)
      return `changes more than ${REVIEW_FLOOR.characters} characters in added lines`;
    const check = guardCheck({
      files: diff.flatMap(({ path, previousPath }) =>
        previousPath === undefined ? [path] : [path, previousPath],
      ),
      compare: {
        refs: () => ({ base, head }),
        fileAt: (sha, file) => tracker.fileAt(sha, file),
      },
      protectedList: input.protectedPaths(base),
    });
    if (check.result !== 'pass') return check.reason.replace(HANDS_OFF, '');
    const { untested, lateTests } = testSignals(diff, input.testPaths(base), input.fixRounds);
    if (untested.length > 0)
      return `changes source files and no test file (${untested.join(', ')})`;
    return lateTests.length > 0
      ? `changes test files after ${input.fixRounds} fix rounds (${lateTests.join(', ')})`
      : undefined;
  } catch (error) {
    return `the diff cannot be read (${String((error as Error)?.message ?? error).split('\n')[0]})`;
  }
}
