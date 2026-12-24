#!/usr/bin/env node
// The `claude` of the process tests of `scripts/loop/main.mts` (#1771): plays the worker (`/deliver <nr>`) and the
// reviewer (a brief `… of issue #<nr>`) of the session as `$FAKE_DIR/plan.json` says, per issue:
// `{ "<nr>": { "work": ["pr" | "none" | "question" | "hang", …], "review": ["approve" | "changes", …] } }`
// (default `pr` and `approve`; the last entry repeats). A stacked worker's `pr-late` or `question-late` acts only after
// its predecessor merged and ended; with its `--base` branch deleted by then it is `blocked`, as `gh pr create` is. A worker `pr` pushes through `$FAKE_DIR/pushes/`; a reviewer
// reads the head from `$FAKE_DIR/pulls.json`. Each session appends its span to `$FAKE_DIR/sessions.jsonl`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = process.env.FAKE_DIR;
const prompt = process.argv[process.argv.indexOf('-p') + 1] ?? '';
// a worker runs `/deliver <nr>`; a review brief names `of issue #<nr>` (#1804)
const review = /of issue #(\d+)/.exec(prompt);
const kind = review ? 'review' : 'work';
const issue = Number((review ?? /\/deliver (\d+)/.exec(prompt))?.[1]);
// a worker opens its pull request into its `--base`: the run's base or a predecessor's branch (ADR 0030)
const base = review ? undefined : /\/deliver \d+ --base (\S+)/.exec(prompt)?.[1];
const plan = existsSync(path.join(dir, 'plan.json'))
  ? (JSON.parse(readFileSync(path.join(dir, 'plan.json'), 'utf8'))[issue] ?? {})
  : {};
const counter = path.join(dir, `count-${issue}-${kind}`);
const n = (existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0) + 1;
writeFileSync(counter, String(n));
const steps = plan[kind] ?? [kind === 'work' ? 'pr' : 'approve'];
const step = steps[Math.min(n, steps.length) - 1];
const start = Date.now();
const out = (record) => console.log(JSON.stringify(record));
const done = (structured) => {
  appendFileSync(
    path.join(dir, 'sessions.jsonl'),
    `${JSON.stringify({ issue, kind, n, step, base, start, end: Date.now(), pid: process.pid })}\n`,
  );
  if (structured)
    out({ type: 'result', is_error: false, result: 'done', structured_output: structured });
};

out({ type: 'system', subtype: 'init', session_id: `s-${issue}-${kind}-${n}` });
// what the console of the loop shows of a session: its text and a dimmed line per tool call
out({
  type: 'assistant',
  message: {
    content: [
      { type: 'text', text: `${kind} of #${issue}` },
      { type: 'tool_use', name: 'Bash', input: { command: 'npm test' } },
    ],
  },
});
appendFileSync(path.join(dir, 'pids'), `${process.pid}\n`);
if (step === 'hang') {
  writeFileSync(path.join(dir, 'hanging'), String(process.pid));
  setInterval(() => {}, 1000);
} else {
  // a session takes a moment: sessions at once would overlap
  await new Promise((wait) => setTimeout(wait, 100));
  // `FAKE_MEET=<k>`: a worker waits (up to 5 s) until k workers started, so sessions at once overlap on a slow runner
  const meet = Number(process.env.FAKE_MEET ?? 0);
  if (kind === 'work' && meet > 0) {
    const started = path.join(dir, 'work-started');
    appendFileSync(started, `${process.pid}\n`);
    const until = Date.now() + 5000;
    while (
      Date.now() < until &&
      readFileSync(started, 'utf8').split('\n').filter(Boolean).length < meet
    )
      await new Promise((wait) => setTimeout(wait, 20));
  }
  let act = step;
  if (step.endsWith('-late')) {
    act = step.slice(0, -'-late'.length);
    const calls = path.join(dir, 'calls.jsonl');
    const has = (text) => existsSync(calls) && readFileSync(calls, 'utf8').includes(text);
    const on = Number(/^feat\/(\d+)-/.exec(base)[1]);
    const until = Date.now() + 10_000;
    while (Date.now() < until && !has(`"call":"removeWorktree","issue":${on}}`))
      await new Promise((wait) => setTimeout(wait, 20));
    // the deletion follows the removal of the worktree at once
    await new Promise((wait) => setTimeout(wait, 300));
    if (has(`"call":"deleteBranch","branch":"${base}"`)) act = 'blocked';
  }
  if (kind === 'work') {
    if (act === 'blocked') done({ result: 'blocked', text: 'Base ref must be a branch' });
    else if (act === 'pr') {
      mkdirSync(path.join(dir, 'pushes'), { recursive: true });
      writeFileSync(
        path.join(dir, 'pushes', `${issue}-${n}-${process.pid}.json`),
        JSON.stringify({ issue, base }),
      );
      done({ result: 'pr', text: 'https://github.test/pull' });
    } else if (act === 'question') done({ result: 'question', text: 'which colour?' });
    else done(undefined);
  } else {
    const pulls = JSON.parse(readFileSync(path.join(dir, 'pulls.json'), 'utf8'));
    const head = pulls.find((p) => p.issue === issue && p.state === 'open')?.head ?? '0'.repeat(40);
    done(
      step === 'changes'
        ? {
            verdict: 'changes',
            findings: [{ file: 'a.ts', summary: 'wrong', source: 'PBI' }],
            unmet: [],
            head,
            comment: 'changes',
          }
        : { verdict: 'approve', findings: [], unmet: [], head, comment: 'approved' },
    );
  }
}
