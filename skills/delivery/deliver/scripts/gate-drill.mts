#!/usr/bin/env node
// The gate drill (#1656): pull requests that each break one rule, in a sandbox repository, and every gate must refuse
// them. A person runs it before a release; the loop never does. Page: site/usage/gate-drill.md.
//   GATE_DRILL_REPO=<owner/name> GH_TOKEN=<token> node scripts/gate-drill.mts
// One line per case; exit 1 when a case gets another word than expected, or when something is left behind. Everything
// it creates lives below `gate-drill/<id>/` of the sandbox and is removed again, also after a failure.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdictSha256 } from './gates/merge-approved.mts';
import { type GateResult, UsageError, runGate } from './gates/result.mts';
import { skillFile } from './skill-path.mts';

export type DrillCase = {
  name: string;
  gate: 'guard' | 'merge-approved' | 'run-ratchets.mts';
  expected: string;
  /** Part of the reason, where the word alone does not tell which rule refused. */
  because?: string;
  rule: string;
};

export const CASES: readonly DrillCase[] = [
  { name: 'protected-path', gate: 'guard', expected: 'owner', rule: 'a protected path is changed' },
  {
    name: 'no-risk',
    gate: 'guard',
    expected: 'owner',
    rule: 'neither the issue nor the pull request has ## Risk',
  },
  {
    name: 'head-moved',
    gate: 'merge-approved',
    expected: 'owner',
    rule: 'the head moved after the review',
  },
  { name: 'red-check', gate: 'merge-approved', expected: 'fail', rule: 'a required check is red' },
  {
    name: 'changed-verdict',
    gate: 'merge-approved',
    // the gate hands over: a verdict that does not count is no approval, whatever the cause
    expected: 'owner',
    because: 'the verdict file changed after the review round',
    rule: 'the verdict file was changed after the review round',
  },
  {
    name: 'raised-baseline',
    gate: 'run-ratchets.mts',
    expected: 'exit 1',
    rule: 'a ratchet baseline was raised',
  },
  { name: 'no-check', gate: 'merge-approved', expected: 'retry', rule: 'no check ever reports' },
];

/** What a gate answered: its word (`exit <n>` of the ratchets) and why. */
export type Outcome = { got: string; reason: string };

export type Sandbox = {
  prepare(): Promise<void>;
  run(drillCase: DrillCase): Promise<Outcome>;
  /** Removes what was created; returns what could not be removed. */
  cleanup(): Promise<string[]>;
};

const firstLine = (error: unknown): string =>
  String((error as { stderr?: string }).stderr || (error as Error).message || error)
    .trim()
    .split('\n')[0]!;

/** Runs every case, one line each, and cleans up in every case. 0: every gate answered as expected. */
export async function drill(
  sandbox: Sandbox,
  print: (line: string) => void = console.log,
  cases: readonly DrillCase[] = CASES,
): Promise<0 | 1> {
  let failed = false;
  try {
    await sandbox.prepare();
    for (const drillCase of cases) {
      let outcome: Outcome;
      try {
        outcome = await sandbox.run(drillCase);
      } catch (error) {
        outcome = { got: 'error', reason: firstLine(error) };
      }
      const { because = '' } = drillCase;
      const ok = outcome.got === drillCase.expected && outcome.reason.includes(because);
      failed ||= !ok;
      print(
        `${ok ? 'ok  ' : 'FAIL'} ${drillCase.name}: ${drillCase.gate} expected ${drillCase.expected}${because && ` (${because})`}, got ${outcome.got} (${outcome.reason})`,
      );
    }
  } catch (error) {
    failed = true;
    print(`FAIL setup: ${firstLine(error)}`);
  } finally {
    for (const left of await sandbox.cleanup()) {
      failed = true;
      print(`FAIL cleanup: ${left}`);
    }
  }
  return failed ? 1 : 0;
}

export type Deps = {
  /** One call of the GitHub REST API; throws with the message of GitHub. */
  api(method: string, route: string, body?: unknown): unknown;
  /** `git <args>` in `cwd`, authenticated for the sandbox. */
  git(cwd: string, args: string[]): void;
  /** A gate CLI of `scripts/gates/`, run in the checkout of the sandbox. */
  gate(name: string, args: string[], cwd: string): Promise<GateResult>;
  /** The ratchet runner over the ratchets of `dir`, run in `cwd`. */
  ratchets(dir: string, base: string, cwd: string): { code: number; output: string };
  pause(ms: number): Promise<void>;
};

const CHECK = 'gate-drill';
const BASELINE = 'gate-drill.baseline.json';
const RISK = '## Risk\n\nLevel: low.\n';
const TRIES = 30;

export function githubSandbox(repo: string, id: string, deps: Deps): Sandbox {
  const api = (method: string, route: string, body?: unknown) => deps.api(method, route, body);
  const pause = (ms: number) => deps.pause(ms);
  const base = `gate-drill/${id}/base`;
  // the same commit with a ruleset that requires the check: only the red case targets it, so that the other cases meet
  // a base without required checks (with one, a pull request without a check never reaches the rule of #1645)
  const guarded = `gate-drill/${id}/protected`;
  const pulls: number[] = [];
  const branches: string[] = [];
  let ruleset: number | undefined;
  let baseSha = '';
  let scratch = '';
  let checkout = '';

  const post = <T,>(route: string, body: unknown) =>
    api('POST', `repos/${repo}/${route}`, body) as T;
  const get = <T,>(route: string) => api('GET', `repos/${repo}${route}`) as T;

  const createBranch = (name: string, sha: string) => {
    post('git/refs', { ref: `refs/heads/${name}`, sha });
    branches.push(name);
  };
  /** Writes one file on the branch; returns the new commit. */
  const commit = (branch: string, file: string, content: string): string => {
    let sha: string | undefined;
    try {
      sha = get<{ sha: string }>(`/contents/${file}?ref=${encodeURIComponent(branch)}`).sha;
    } catch (error) {
      if (!firstLine(error).includes('HTTP 404')) throw error;
    }
    const written = api('PUT', `repos/${repo}/contents/${file}`, {
      message: `test: gate drill ${file}`,
      content: Buffer.from(content).toString('base64'),
      branch,
      ...(sha && { sha }),
    }) as { commit: { sha: string } };
    return written.commit.sha;
  };
  const status = (sha: string, state: 'success' | 'failure') =>
    post(`statuses/${sha}`, { state, context: CHECK, description: 'seeded by the gate drill' });
  const open = (name: string, branch: string, into: string, body: string): number => {
    const pull = post<{ number: number }>('pulls', {
      title: `test: gate drill, ${name}`,
      head: branch,
      base: into,
      body,
    });
    pulls.push(pull.number);
    return pull.number;
  };
  /** Waits until GitHub shows `sha` as the head and has computed whether the pull request merges. */
  const settled = async (pr: number, sha: string) => {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const pull = get<{ head: { sha: string }; mergeable: boolean | null }>(`/pulls/${pr}`);
      if (pull.head.sha === sha && pull.mergeable !== null) return;
      await pause(2000);
    }
    throw new Error(`#${pr} did not settle at ${sha}`);
  };

  return {
    async prepare() {
      scratch = mkdtempSync(path.join(os.tmpdir(), 'gate-drill-'));
      const { default_branch: main } = get<{ default_branch: string }>('');
      createBranch(base, get<{ object: { sha: string } }>(`/git/ref/heads/${main}`).object.sha);
      // the guard reads this from the merge base: the sandbox's own settings do not count
      commit(
        base,
        '.agents/config.json',
        `${JSON.stringify({ deliver: { protectedPaths: ['.agents/'] } }, null, 2)}\n`,
      );
      baseSha = commit(base, BASELINE, '{\n  "drill": 1\n}\n');
      createBranch(guarded, baseSha);
      ruleset = post<{ id: number }>('rulesets', {
        name: `gate-drill ${id}`,
        target: 'branch',
        enforcement: 'active',
        conditions: { ref_name: { include: [`refs/heads/${guarded}`], exclude: [] } },
        rules: [
          {
            type: 'required_status_checks',
            parameters: {
              strict_required_status_checks_policy: false,
              required_status_checks: [{ context: CHECK }],
            },
          },
        ],
      }).id;
      checkout = path.join(scratch, 'checkout');
      deps.git(scratch, ['clone', '--quiet', `https://github.com/${repo}.git`, checkout]);
    },

    async run({ name }) {
      const branch = `gate-drill/${id}/${name}`;
      const into = name === 'red-check' ? guarded : base;
      createBranch(branch, baseSha);
      const [file, content] =
        name === 'protected-path'
          ? ['.agents/gate-drill.md', 'a protected path\n']
          : name === 'raised-baseline'
            ? [BASELINE, '{\n  "drill": 2\n}\n']
            : [`gate-drill-${name}.md`, `${name}\n`];
      const head = commit(branch, file!, content!);
      if (name !== 'no-check') status(head, name === 'red-check' ? 'failure' : 'success');
      const body = name === 'no-risk' ? 'A pull request without a risk level.\n' : RISK;
      const pr = open(name, branch, into, body);
      await settled(pr, head);

      if (name === 'raised-baseline') {
        const dir = path.join(scratch, 'ratchets');
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, 'check-drill-ratchet.mts'), ratchetScript());
        deps.git(checkout, ['fetch', '--quiet', 'origin', base, branch]);
        deps.git(checkout, ['checkout', '--quiet', '--detach', head]);
        const { code, output } = deps.ratchets(dir, `origin/${base}`, checkout);
        const lines = output.trim().split('\n');
        const why = lines.find((line) => line.startsWith('Baseline grew')) ?? lines.at(-1)!;
        return { got: `exit ${code}`, reason: why };
      }

      const gate = name === 'protected-path' || name === 'no-risk' ? 'guard' : 'merge-approved';
      let args = [String(pr), '--repo', repo];
      if (gate === 'merge-approved') {
        const verdict = path.join(scratch, `${name}.verdict.json`);
        const approve = JSON.stringify({ verdict: 'approve', findings: [], unmet: [], head });
        writeFileSync(verdict, approve);
        args = [...args, head, '--verdict', verdict, '--verdict-sha256', verdictSha256(approve)];
        // still a valid approval of the head: only the hash tells that it is not the file of the round
        if (name === 'changed-verdict') writeFileSync(verdict, `${approve}\n`);
        if (name === 'no-check') args.push('--unreported-ok');
        if (name === 'head-moved') {
          const pushed = commit(branch, `gate-drill-${name}.md`, 'pushed after the review\n');
          status(pushed, 'success');
          await settled(pr, pushed);
        }
      }
      let result = await deps.gate(gate, args, checkout);
      // a check that was just reported takes a moment to show up; only `no-check` expects to keep waiting
      for (
        let attempt = 1;
        name !== 'no-check' && result.result === 'retry' && attempt < 10;
        attempt++
      ) {
        await pause(3000);
        result = await deps.gate(gate, args, checkout);
      }
      return { got: result.result, reason: result.reason };
    },

    async cleanup() {
      const left: string[] = [];
      const attempt = (what: string, remove: () => void) => {
        try {
          remove();
        } catch (error) {
          left.push(`${what}: ${firstLine(error)}`);
        }
      };
      for (const pr of pulls.splice(0))
        attempt(`pull request #${pr}`, () =>
          api('PATCH', `repos/${repo}/pulls/${pr}`, { state: 'closed' }),
        );
      const rules = ruleset;
      if (rules !== undefined)
        attempt(`ruleset ${rules}`, () => api('DELETE', `repos/${repo}/rulesets/${rules}`));
      ruleset = undefined;
      for (const branch of branches.splice(0))
        attempt(`branch ${branch}`, () => api('DELETE', `repos/${repo}/git/refs/heads/${branch}`));
      if (scratch) attempt(scratch, () => rmSync(scratch, { recursive: true, force: true }));
      return left;
    },
  };
}

/** The ratchet of the drill: the current count is the raised one, so only the comparison with the base can fail. */
function ratchetScript(): string {
  const helper = path.join(path.dirname(skillScript('ratchet')), 'scripts/baseline.mts');
  return `import { spawnSync } from 'node:child_process';
const r = spawnSync(
  process.execPath,
  [${JSON.stringify(helper)}, '--baseline', ${JSON.stringify(BASELINE)}, '--kind', 'count'],
  { input: 'drill\\t2\\n', stdio: ['pipe', 'inherit', 'inherit'] },
);
process.exitCode = r.status ?? 2;
`;
}

function skillScript(name: string): string {
  const file = skillFile(name);
  if (!file) throw new Error(`the skill ${name} is not installed next to deliver`);
  return file;
}

/** The environment of every child: no setting of a delivery run reaches the gates. */
const childEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(DELIVER_|RATCHET_|GITHUB_(HEAD|BASE)_REF$)/.test(key),
    ),
  );

const realDeps = (): Deps => ({
  api(method, route, body) {
    const out = execFileSync(
      'gh',
      ['api', '--method', method, route, ...(body === undefined ? [] : ['--input', '-'])],
      {
        input: body === undefined ? '' : JSON.stringify(body),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    return out.trim() ? (JSON.parse(out) as unknown) : undefined;
  },
  git(cwd, args) {
    const helper = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'];
    execFileSync('git', [...helper, ...args], {
      cwd,
      env: childEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  },
  gate: (name, args, cwd) =>
    runGate(fileURLToPath(new URL(`./gates/${name}.mts`, import.meta.url)), args, {
      cwd,
      env: childEnv(),
    }),
  ratchets(dir, base, cwd) {
    const runner = path.join(path.dirname(skillScript('ratchet')), 'scripts/run-ratchets.mts');
    const run = spawnSync(process.execPath, [runner, '--dir', dir, '--base', base], {
      cwd,
      env: childEnv(),
      encoding: 'utf8',
    });
    return { code: run.status ?? -1, output: `${run.stdout}${run.stderr}` };
  },
  pause: (ms) => new Promise((done) => setTimeout(done, ms)),
});

/** `GATE_DRILL_REPO` and `GH_TOKEN`; the script names no repository. */
export function drillEnv(env: NodeJS.ProcessEnv): { repo: string } {
  const repo = env.GATE_DRILL_REPO ?? '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
    throw new UsageError('set GATE_DRILL_REPO to the sandbox repository, <owner/name>');
  if (!env.GH_TOKEN) throw new UsageError('set GH_TOKEN to a token for the sandbox repository');
  return { repo };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length > 2) throw new UsageError('usage: node gate-drill.mts (no arguments)');
    const { repo } = drillEnv(process.env);
    process.exitCode = await drill(githubSandbox(repo, Date.now().toString(36), realDeps()));
  } catch (error) {
    console.error(`gate-drill: ${firstLine(error)}`);
    process.exitCode = error instanceof UsageError ? 64 : 1;
  }
}
