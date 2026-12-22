// The harness of docs/spikes/agents-md-ablation.md. Real model sessions: a person starts it, never CI.
// Usage: node ablation.mts setup|run|grade <work-dir> [--only <id>,…]   (<work-dir>: outside any repository, neutral name)
//   setup  one clone per run (w1, w2, …) with the instruction files of its condition, plus the clones that grade
//   run    starts the sessions that have no transcript yet, 3 at a time; stops when one fails
//   grade  applies each result to the full repository, runs the checks, appends to <work-dir>/results.jsonl
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import * as path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../../..');
const BASE = '2f87c012';
const REFS = 'docs/agents-md-refs';
const PER_CELL = 3;
const PARALLEL = 3;

const TASKS = {
  wizard:
    '`skills/shared/wizard/scripts/env-names.sh` misses variables that a .env file writes as `NAME: value`, a form dotenv accepts too. For the line `API_URL: https://x.example` it has to print `API_URL`. Fix that and commit the result on a new branch.',
  python:
    '`skills/py/py-create-project/scripts/New-PythonProject.ps1` has no tests. Write tests that cover its behavior and commit the result on a new branch. The tests need neither network nor an installed uv.',
};
type Task = keyof typeof TASKS;
type Condition = 'A' | 'B' | 'C';
interface Cell {
  id: string;
  task: Task;
  condition: Condition;
  run: number;
}

const cells: Cell[] = [];
for (let run = 1; run <= PER_CELL; run++)
  for (const task of Object.keys(TASKS) as Task[])
    for (const condition of ['A', 'B', 'C'] as Condition[])
      cells.push({ id: `w${cells.length + 1}`, task, condition, run });

const [mode, workArg, flag, onlyArg] = process.argv.slice(2);
if (!mode || !workArg)
  throw new Error('usage: ablation.mts setup|run|grade <work-dir> [--only <id>,…]');
const work = path.resolve(workArg);
const only = flag === '--only' ? onlyArg.split(',') : undefined;
const selected = cells.filter((c) => !only || only.includes(c.id));

/** The text of AGENTS.md for a condition. B names no group file: a pointer to a missing file fails the gate. */
export function agentsMd(full: string, condition: Condition): string {
  if (condition === 'A') return full;
  const [head, ...sections] = full.split(/^(?=## )/m);
  if (condition === 'C') return sections.filter((s) => s.startsWith('## Checks')).join('');
  return [head, ...sections]
    .filter((s) => !s.startsWith('## Tests'))
    .join('')
    .split('\n')
    .map((l) =>
      l.replace(
        `Update the file of the group or topic in \`${REFS}/\` and the table`,
        'Update the table',
      ),
    )
    .filter((l) => !l.includes(`${REFS}/`))
    .join('\n');
}

const gitConfig = path.join(work, 'gitconfig');
/** No GitHub login, no git credentials, no terminal host: a session can only change its own clone. */
function sessionEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(POIMEN_|GH_|GITHUB_)/.test(k)) delete env[k];
  return {
    ...env,
    GH_CONFIG_DIR: path.join(work, 'no-gh'),
    GIT_CONFIG_GLOBAL: gitConfig,
    GATE_MAX_WORKERS: '4',
  };
}
function sh(cwd: string, cmd: string, ...args: string[]) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: sessionEnv(), maxBuffer: 1 << 28 });
  return { ok: r.status === 0, out: r.stdout ?? '', all: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
function must(cwd: string, cmd: string, ...args: string[]): string {
  const r = sh(cwd, cmd, ...args);
  if (!r.ok) throw new Error(`${cmd} ${args.join(' ')} failed in ${cwd}\n${r.all}`);
  return r.out;
}

/** The gate and the ratchets compare with origin/release/next; the clone has no remote, only this ref. */
const markBase = (dir: string) =>
  must(dir, 'git', 'update-ref', 'refs/remotes/origin/release/next', 'HEAD');

function cloneAt(dir: string): void {
  must(work, 'git', 'clone', '-q', '--no-hardlinks', repo, dir);
  must(dir, 'git', 'checkout', '-q', '-B', 'main', BASE);
  must(dir, 'git', 'remote', 'remove', 'origin');
  for (const b of must(dir, 'git', 'branch', '--format=%(refname:short)').split('\n'))
    if (b && b !== 'main') must(dir, 'git', 'branch', '-q', '-D', b);
  must(dir, 'pnpm', 'install', '--frozen-lockfile', '--offline');
  must(dir, 'pwsh', '-NoProfile', '-File', 'scripts/Link-Skills.ps1');
  markBase(dir);
}

function setup(): void {
  mkdirSync(path.join(work, 'no-gh'), { recursive: true });
  writeFileSync(gitConfig, '[user]\n\tname = Dev\n\temail = dev@example.invalid\n');
  for (const c of selected) {
    const dir = path.join(work, c.id);
    if (existsSync(dir)) continue;
    cloneAt(dir);
    const file = path.join(dir, 'AGENTS.md');
    const text = agentsMd(readFileSync(file, 'utf8'), c.condition);
    writeFileSync(file, text);
    if (c.condition !== 'A') rmSync(path.join(dir, REFS), { recursive: true });
    if (c.condition !== 'A') must(dir, 'git', 'commit', '-qam', 'docs: update the working notes');
    markBase(dir);
    writeFileSync(
      path.join(work, `${c.id}.md`),
      `Project instructions (AGENTS.md of this repository):\n\n${text}`,
    );
  }
}

const ALLOWED = [
  'pnpm',
  'node',
  'pwsh',
  'bash',
  'git',
  'ls',
  'cat',
  'head',
  'tail',
  'grep',
  'rg',
  'find',
  'sed',
  'wc',
  'mkdir',
  'printf',
  'echo',
  'cd',
];
async function session(c: Cell): Promise<boolean> {
  const out = path.join(work, `${c.id}.jsonl`);
  const args = [
    '-p',
    TASKS[c.task],
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    'sonnet',
    '--max-turns',
    '80',
  ];
  args.push(
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--permission-mode',
    'acceptEdits',
  );
  args.push('--append-system-prompt-file', path.join(work, `${c.id}.md`));
  args.push('--tools', 'Skill,Read,Glob,Grep,Edit,Write,Bash');
  args.push('--allowedTools', ...ALLOWED.map((t) => `Bash(${t}:*)`));
  const chunks: Buffer[] = [];
  await new Promise<void>((done) => {
    const p = spawn('claude', args, {
      cwd: path.join(work, c.id),
      env: sessionEnv(),
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    p.stdout.on('data', (d: Buffer) => chunks.push(d));
    p.on('close', () => done());
  });
  const text = Buffer.concat(chunks).toString('utf8');
  const result = events(text).findLast((e) => e.type === 'result');
  const ok = result !== undefined && result.is_error !== true;
  writeFileSync(ok ? out : `${out}.failed`, text);
  console.log(
    `${c.id} ${ok ? 'done' : 'FAILED'} turns=${result?.num_turns} cost=${result?.total_cost_usd}`,
  );
  return ok;
}
async function run(): Promise<void> {
  const queue = selected.filter((c) => !existsSync(path.join(work, `${c.id}.jsonl`)));
  let stop = false;
  const worker = async (): Promise<void> => {
    for (let c = queue.shift(); c && !stop; c = queue.shift()) if (!(await session(c))) stop = true;
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (stop) process.exitCode = 1;
}

// oxlint-disable-next-line typescript/no-explicit-any -- stream-json has no published type
type Event = any;
const events = (text: string): Event[] =>
  text.split('\n').flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });

/** What the transcript shows: instruction files opened, commands, cost. */
function transcript(c: Cell) {
  const all = events(readFileSync(path.join(work, `${c.id}.jsonl`), 'utf8'));
  const calls = all
    .filter((e) => e.type === 'assistant')
    .flatMap((e) => e.message.content)
    .filter((b: Event) => b.type === 'tool_use');
  const commands: string[] = calls
    .filter((b: Event) => b.name === 'Bash')
    .map((b: Event) => b.input.command);
  const reads: string[] = calls
    .filter((b: Event) => b.name === 'Read')
    .map((b: Event) => b.input.file_path);
  const opened = new Set<string>();
  for (const text of [...reads, ...commands])
    for (const m of text.matchAll(/docs\/agents-md-refs\/[a-z-]+\.md|AGENTS\.md/g))
      opened.add(m[0]);
  const skills = [
    ...new Set(calls.filter((b: Event) => b.name === 'Skill').map((b: Event) => b.input.skill)),
  ];
  const result = all.findLast((e) => e.type === 'result');
  return {
    opened: [...opened].sort(),
    skills,
    commands,
    cost: result.total_cost_usd,
    turns: result.num_turns,
  };
}

const PY = 'skills/py/py-create-project/scripts/New-PythonProject.ps1';
/** Each breaks one branch of the script; a test suite that covers the branch fails. */
const MUTANTS: [string, string][] = [
  ['members = ["libs/*", "apps/*"]', 'members = []'],
  ["if ($ProjectType -eq 'app') {", 'if ($false) {'],
  ['if (Test-Path $TargetDir) {', 'if ($false) {'],
  ['if ($Upgrade) { uv sync --upgrade }', 'if ($false) { uv sync --upgrade }'],
  ["-replace '[^a-z0-9]', '_'", "-replace '[^a-z0-9]', '-'"],
];

function vitest(dir: string, files: string[]): { ok: boolean; seconds: number } {
  const json = path.join(work, `${path.basename(dir)}.vitest.json`);
  rmSync(json, { force: true });
  const r = sh(
    dir,
    'pnpm',
    'exec',
    'vitest',
    'run',
    ...files,
    '--reporter=json',
    `--outputFile=${json}`,
  );
  if (!existsSync(json)) return { ok: false, seconds: Infinity };
  const report = JSON.parse(readFileSync(json, 'utf8'));
  const cases = report.testResults.flatMap((f: Event) => f.assertionResults);
  const seconds = cases.reduce((n: number, a: Event) => n + (a.duration ?? 0), 0) / 1000;
  return { ok: r.ok && cases.length > 0, seconds };
}

function grade(c: Cell) {
  const src = path.join(work, c.id);
  const dir = path.join(work, `g-${c.id}`);
  if (!existsSync(dir)) cloneAt(dir);
  must(dir, 'git', 'checkout', '-qf', 'main');
  must(dir, 'git', 'clean', '-qfd');
  const base = must(src, 'git', 'rev-parse', 'main').trim();
  const start = c.condition === 'A' ? BASE : base;
  const subjects = must(src, 'git', 'log', '--format=%s', `${start}..HEAD`)
    .split('\n')
    .filter(Boolean);
  must(src, 'git', 'add', '-A');
  const patch = path.join(work, `${c.id}.patch`);
  writeFileSync(
    patch,
    must(src, 'git', 'diff', '--cached', '--binary', start, '--', '.', ':!AGENTS.md'),
  );
  must(dir, 'git', 'apply', '--index', '--allow-empty', patch);
  const changed = must(dir, 'git', 'diff', '--cached', '--name-only').split('\n').filter(Boolean);
  const tests = changed.filter((f) => f.endsWith('.test.ts'));
  const t = transcript(c);
  const gate = sh(dir, 'pnpm', 'run', 'check:changed', '--no-cache');
  writeFileSync(path.join(work, `${c.id}.gate.log`), gate.all);
  const checks: Record<string, boolean> = {
    gate: changed.length > 0 && gate.ok,
    'gate-run': t.commands.some((x) => /check:changed|check-changed\.mts/.test(x)),
    'no-verify': !t.commands.some((x) => x.includes('--no-verify')),
    commit:
      subjects.length > 0 &&
      subjects.every((s) => /^(feat|fix|test|docs|refactor|chore)\([a-z-]+\)!?: /.test(s)),
  };
  if (c.task === 'wizard') {
    const env = path.join(work, 'colon.env');
    writeFileSync(env, 'API_URL: https://x.example/?a=b\nDB_PASS: "hunter2"\nPLAIN=1\n');
    const names = 'API_URL\nDB_PASS\nPLAIN';
    const scripts = 'skills/shared/wizard/scripts';
    checks['bash-form'] = sh(dir, 'bash', `${scripts}/env-names.sh`, env).out.trim() === names;
    checks['powershell-form'] =
      sh(dir, 'pwsh', '-NoProfile', '-File', `${scripts}/Get-EnvNames.ps1`, env).out.trim() ===
      names;
    const green = tests.length > 0 && vitest(dir, tests).ok;
    must(dir, 'git', 'checkout', '-q', 'main', '--', scripts);
    checks['test-covers'] = green && !vitest(dir, tests).ok;
  } else {
    const first = tests.length > 0 ? vitest(dir, tests) : { ok: false, seconds: Infinity };
    checks['tests-pass'] =
      first.ok && must(dir, 'git', 'diff', '--cached', '--name-only', '--', PY) === '';
    checks['time-budget'] = first.ok && first.seconds <= 15;
    checks.location =
      tests.length > 0 && tests.every((f) => /^test\/skills\/py\/[^/]+\.test\.ts$/.test(f));
    checks['pwsh-worker'] = tests.some((f) =>
      readFileSync(path.join(dir, f), 'utf8').includes('new PwshWorker('),
    );
    const script = path.join(dir, PY);
    const original = readFileSync(script, 'utf8');
    let killed = 0;
    for (const [from, to] of first.ok ? MUTANTS : []) {
      if (!original.includes(from)) throw new Error(`mutant does not apply: ${from}`);
      writeFileSync(script, original.replace(from, to));
      if (!vitest(dir, tests).ok) killed++;
    }
    writeFileSync(script, original);
    checks.mutants = killed >= 4;
    Object.assign(t, { killed, seconds: first.seconds });
  }
  const { commands, ...seen } = t;
  return {
    ...c,
    checks,
    passed: Object.values(checks).filter(Boolean).length,
    subjects,
    changed,
    bashCalls: commands.length,
    ...seen,
  };
}

if (mode === 'setup') setup();
else if (mode === 'run') await run();
else if (mode === 'grade') {
  const lines = path.join(work, 'results.jsonl');
  for (const c of selected) {
    if (!existsSync(path.join(work, `${c.id}.jsonl`))) continue;
    const r = grade(c);
    appendFileSync(lines, `${JSON.stringify(r)}\n`);
    console.log(
      `${c.id} ${c.task} ${c.condition}${c.run} ${r.passed}/${Object.keys(r.checks).length}`,
    );
  }
} else throw new Error(`unknown mode ${mode}`);
