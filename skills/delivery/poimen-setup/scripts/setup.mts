// Adds what the GravionLabs skills need to the user's poimen settings (~/.config/poimen/config.json): the runner
// `deliver-loop`, the levels `objective` and `pbi`, the needs-you labels `interactive` and `release-test`.
// Usage: node setup.mts [--apply [--replace-runner]]   (without --apply: a dry run, nothing is written)
// A list is merged, never replaced. A `deliver-loop` entry that differs stays, unless --replace-runner is given.
// Exit 0 ok, 1 refused (reason on stderr, nothing written), 2 usage error. Node >= 22.18, no dependencies.
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  fchmodSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { child, format, insert, type Json, type Node, parse, replace } from './jsonc-edit.mts';

const USAGE = 'usage: node setup.mts [--apply [--replace-runner]]';

/** The first poimen that reads `runners` and no longer has our labels as defaults (GravionLabs/poimen#2431, #2429). */
const MIN_VERSION = '0.84.0';

const RUNNER = {
  name: 'deliver-loop',
  command: ['deliver-loop'],
  targets: ['milestone', 'issues'],
  watchArgs: ['--watch'],
  missingHint: 'Install it with /skills-manage delivery.',
};

// A list in config.json replaces the default of poimen, so a list the user has not set starts from these copies of
// poimen's leading-labels.json and settings_runs.rs.
const DEFAULT_LEVELS = [
  { name: 'epic', tone: 'accent' },
  { name: 'feature', tone: 'warning' },
  { name: 'task', tone: 'primary' },
  { name: 'bug', tone: 'danger' },
  { name: 'issue', tone: 'neutral' },
];
const DEFAULT_NEEDS_YOU = ['needs-decision'];

const OBJECTIVE = { name: 'objective', tone: 'success', icon: 'target' };
const PBI = { name: 'pbi', tone: 'primary', icon: 'bookmark' };
const NEEDS_YOU = ['interactive', 'release-test'];

export type Change = {
  setting: string;
  action: 'add' | 'merge' | 'unchanged' | 'differs';
  current?: Json;
  proposed: Json;
  note?: string;
};

const isObject = (v: Json | undefined): v is { [key: string]: Json } =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const nameOf = (v: Json) => (isObject(v) && typeof v.name === 'string' ? v.name.trim() : undefined);

/** The value at `path`; undefined when a key is missing. Throws when a key on the way is no object. */
function find(text: string, path: string[]): Node | undefined {
  let node: Node | undefined = parse(text);
  path.forEach((key, i) => {
    if (!node) return;
    if (!isObject(node.value)) throw new Error(`${path.slice(0, i).join('.')} is not an object`);
    node = child(node, key);
  });
  return node;
}

function findList(text: string, path: string[]): (Node & { value: Json[] }) | undefined {
  const node = find(text, path);
  if (node && !Array.isArray(node.value)) throw new Error(`${path.join('.')} is not a list`);
  return node as (Node & { value: Json[] }) | undefined;
}

/** Sets the missing key `path`, with the objects on the way that are missing too. */
function add(text: string, path: string[], value: Json): string {
  let depth = path.length - 1;
  while (depth > 0 && !find(text, path.slice(0, depth))) depth--;
  const parent = find(text, path.slice(0, depth)) as Node;
  const nested = path.slice(depth + 1).reduceRight<Json>((v, key) => ({ [key]: v }), value);
  return insert(text, parent, parent.children?.length ?? 0, nested, path[depth]);
}

type Item = { name: string; value: Json; at: (names: string[]) => number };

/** Merges `items` into the list at `path`; the entries of the user keep their order. */
function mergeList(
  text: string,
  path: string[],
  defaults: Json[],
  items: Item[],
  name: (v: Json) => string | undefined,
): { text: string; change: Change } {
  const setting = path.join('.');
  const current = findList(text, path)?.value;
  const proposed = [...(current ?? defaults)];
  let next = text;
  for (const item of items) {
    const names = proposed.map((v) => name(v)?.toLowerCase() ?? '');
    if (names.includes(item.name)) continue;
    const index = item.at(names);
    proposed.splice(index, 0, item.value);
    if (current) next = insert(next, findList(next, path) as Node, index, item.value);
  }
  if (!current) {
    const note = `not set; the default of poimen is ${defaults.map(name).join(', ')}`;
    return { text: add(text, path, proposed), change: { setting, action: 'add', proposed, note } };
  }
  const action = proposed.length === current.length ? 'unchanged' : 'merge';
  return { text: next, change: { setting, action, current, proposed } };
}

const comparable = (v: Json): Json =>
  isObject(v) && Array.isArray(v.targets)
    ? { ...v, targets: v.targets.map(String).sort((a, b) => a.localeCompare(b)) }
    : v;

function mergeRunner(text: string, replaceRunner: boolean): { text: string; change: Change } {
  const setting = `runners (${RUNNER.name})`;
  const list = findList(text, ['runners']);
  const entry = list?.children?.find((c) => nameOf(c.node.value) === RUNNER.name)?.node;
  if (!entry) {
    const next = list
      ? insert(text, list, list.value.length, RUNNER)
      : add(text, ['runners'], [RUNNER]);
    return { text: next, change: { setting, action: 'add', proposed: RUNNER } };
  }
  const change = { setting, current: entry.value, proposed: RUNNER as Json };
  if (isDeepStrictEqual(comparable(entry.value), comparable(RUNNER)))
    return { text, change: { ...change, action: 'unchanged', proposed: entry.value } };
  if (!replaceRunner)
    return {
      text,
      change: {
        ...change,
        action: 'differs',
        note: 'stays; replace it with --apply --replace-runner',
      },
    };
  return {
    text: replace(text, entry, RUNNER),
    change: { ...change, action: 'differs', note: 'is replaced' },
  };
}

/** The settings of `text` with ours merged in, and what changes. Throws when `text` cannot be edited safely. */
export function plan(text: string, replaceRunner = false): { text: string; changes: Change[] } {
  const before = parse(text).value;
  if (!isObject(before)) throw new Error('it is not a JSON object');
  const runner = mergeRunner(text, replaceRunner);

  const end = (names: string[]) => names.length;
  const levels = mergeList(
    runner.text,
    ['github', 'leadingLabels'],
    DEFAULT_LEVELS,
    [
      { name: 'objective', value: OBJECTIVE, at: () => 0 },
      {
        name: 'pbi',
        value: PBI,
        at: (n) => (n.includes('feature') ? n.indexOf('feature') + 1 : n.length),
      },
    ],
    nameOf,
  );

  const labels = findList(text, ['runs', 'needsYouLabels'])?.value;
  // poimen ignores the whole list then, so a merged one would have no effect
  if (labels?.some((l) => typeof l !== 'string' || !l.trim()))
    throw new Error('runs.needsYouLabels has an entry that is no label');
  const needsYou = mergeList(
    levels.text,
    ['runs', 'needsYouLabels'],
    DEFAULT_NEEDS_YOU,
    NEEDS_YOU.map((name) => ({ name, value: name, at: end })),
    (v) => (typeof v === 'string' ? v.trim() : undefined),
  );

  // The text edit must give exactly the planned values and leave every other key alone.
  const expected = structuredClone(before);
  const section = (key: string) => (isObject(expected[key]) ? expected[key] : {});
  expected.github = { ...section('github'), leadingLabels: levels.change.proposed };
  expected.runs = { ...section('runs'), needsYouLabels: needsYou.change.proposed };
  const runners = (Array.isArray(expected.runners) ? expected.runners : []) as Json[];
  const at = runners.findIndex((r) => nameOf(r) === RUNNER.name);
  if (at < 0) runners.push(RUNNER);
  else if (runner.change.action === 'differs' && replaceRunner) runners[at] = RUNNER;
  expected.runners = runners;
  if (!isDeepStrictEqual(parse(needsYou.text).value, JSON.parse(JSON.stringify(expected))))
    throw new Error('the edit would change more than the settings above; edit the file by hand');
  return { text: needsYou.text, changes: [runner.change, levels.change, needsYou.change] };
}

const configFile = () => join(homedir(), '.config', 'poimen', 'config.json');

/** The file to write: behind a link its target. Throws for a link to nothing. */
function resolveTarget(file: string): string {
  if (!lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) return file;
  try {
    return realpathSync(file);
  } catch {
    throw new Error('it is a link whose target cannot be opened');
  }
}

/** The text of the settings; undefined when there is no file. */
export function readConfig(file: string): string | undefined {
  const target = resolveTarget(file);
  if (!statSync(target, { throwIfNoEntry: false })) return undefined;
  // a wrong byte would be written back as U+FFFD
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(target));
}

/**
 * Replaces the settings in one step (a temporary file beside the target, then a rename), as poimen does. `before` is
 * the text the edit started from: when the file has changed since, nothing is written. poimen's lock on
 * config.json.lock cannot be taken from Node, so a save between that check and the rename is lost.
 */
export function writeConfig(file: string, before: string | undefined, text: string): void {
  const target = resolveTarget(file);
  mkdirSync(dirname(target), { recursive: true });
  const mode = statSync(target, { throwIfNoEntry: false })?.mode;
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    const fd = openSync(tmp, 'wx', mode === undefined ? undefined : mode & 0o777);
    try {
      if (mode !== undefined) fchmodSync(fd, mode & 0o777); // the umask cut the mode of openSync
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (readConfig(file) !== before) throw new Error('it changed in the meantime; run it again');
    renameSync(tmp, target);
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** Why the installed poimen cannot take the settings, else its version. */
function checkPoimen(): { version: string } | { problem: string } {
  const run = spawnSync('poimen', ['--version'], { encoding: 'utf8', timeout: 10_000 });
  if (run.error && 'code' in run.error && run.error.code === 'ENOENT')
    return { problem: 'poimen is not on PATH' };
  const version = /\d+\.\d+\.\d+/.exec(run.stdout ?? '')?.[0];
  if (!version) return { problem: '`poimen --version` names no version' };
  if (version.localeCompare(MIN_VERSION, 'en', { numeric: true }) < 0)
    return {
      problem: `poimen ${version} does not know the setting runners; update it to ${MIN_VERSION} or newer`,
    };
  return { version };
}

function isStrictJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function print({ setting, action, current, proposed, note }: Change) {
  const show = (v: Json) => format(v, '  ', '  ', '\n');
  console.log(`\n${setting}: ${action}${action === 'differs' ? ` (${note})` : ''}`);
  console.log(`  current: ${current === undefined ? (note ?? 'no entry') : show(current)}`);
  if (action !== 'unchanged') console.log(`  proposed: ${show(proposed)}`);
}

function refuse(message: string, code = 1): never {
  console.error(`poimen-setup: ${message}`);
  process.exit(code);
}

function main() {
  let options: { apply?: boolean; 'replace-runner'?: boolean; help?: boolean };
  try {
    options = parseArgs({
      options: {
        apply: { type: 'boolean' },
        'replace-runner': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values;
  } catch {
    return refuse(USAGE, 2);
  }
  if (options.help) return console.log(USAGE);
  if (options['replace-runner'] && !options.apply) refuse(USAGE, 2);

  const poimen = checkPoimen();
  if ('problem' in poimen) return refuse(`${poimen.problem}. Nothing was written.`);
  const file = configFile();
  try {
    const before = readConfig(file);
    const result = plan(before ?? '{}\n', options['replace-runner']);
    console.log(`${file}${before === undefined ? ' (new file)' : ''}, poimen ${poimen.version}`);
    result.changes.forEach(print);
    if (!isStrictJson(result.text))
      console.log(
        `\nwarning: the file has comments. poimen ${MIN_VERSION} cannot read it then and uses its defaults for every setting; remove the comments if your settings have no effect`,
      );
    const changed = result.text !== (before ?? '{}\n');
    if (changed && options.apply) writeConfig(file, before, result.text);
    if (!changed) console.log('\nnothing to write');
    else console.log(options.apply ? '\nwritten' : '\ndry run, nothing written: --apply writes it');
  } catch (error) {
    refuse(`${file} was not changed: ${(error as Error).message}`);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
