// The agent CLI of the tests of the deliver loop (DELIVER_HARNESS): `node fake-harness.mjs <dir> <prompt>`.
// It records the session in <dir>/sessions.jsonl, "opens" the pull request by writing <dir>/pr-<id> (unless the
// scenario says noPull) and exits with the code the scenario names for this session.
// Every session line has its pid and start time (`at`); <dir>/ends.jsonl gets `{ pid, at }` when it exits.
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

const [dir, prompt] = process.argv.slice(2);
const [, command, id] = /^\/(deliver|deliver-review) (\d+)/.exec(prompt) ?? [];
const scenario = JSON.parse(readFileSync(path.join(dir, 'scenario.json'), 'utf8'));
const at = Date.now();
// what a session leaves in its temp dir (#1298): a file in a directory without write permission, as a cache has them
const tmp = process.env.TMPDIR;
if (scenario.leaves && tmp) {
  mkdirSync(path.join(tmp, 'cache'), { recursive: true });
  writeFileSync(path.join(tmp, 'cache', 'left'), 'x');
  chmodSync(path.join(tmp, 'cache'), 0o500);
  appendFileSync(path.join(dir, 'scratch.jsonl'), `${JSON.stringify({ tmp, pid: process.pid })}\n`);
}
process.on('exit', () =>
  appendFileSync(
    path.join(dir, 'ends.jsonl'),
    `${JSON.stringify({ pid: process.pid, at: Date.now() })}\n`,
  ),
);
// scenario.hangsOn: the sessions that never end, `<id>` (implementer) or `review:<id>`
const hang = async () => {
  console.log('working');
  setInterval(() => {}, 1000);
  await new Promise(() => {});
};
// scenario.sessionMs: every implementer and review session works this long before it answers
const working = () => new Promise((done) => setTimeout(done, scenario.sessionMs ?? 0));
// scenario.init: implementer and review sessions start like a Claude Code stream, `session-<pid>` as their id
if (scenario.init && command)
  console.log(
    JSON.stringify({ type: 'system', subtype: 'init', session_id: `session-${process.pid}` }),
  );
// scenario.rateLimit: an implementer, review or retro session prints a rate_limit_event line of its stream (#1550)
const rateLimit = () =>
  console.log(
    JSON.stringify({
      type: 'rate_limit_event',
      rate_limit_info: { status: 'allowed', resetsAt: 1 },
    }),
  );
if (scenario.rateLimit && command) rateLimit();
if (command === 'deliver-review') {
  // a review session is recorded in reviews.jsonl; scenario.verdicts (by review index, default approve):
  // 'approve', 'changes', 'invalid', 'none' (no file) or 'fail' (exit 1 without a file)
  const reviews = path.join(dir, 'reviews.jsonl');
  const nr = existsSync(reviews) ? readFileSync(reviews, 'utf8').trim().split('\n').length : 0;
  appendFileSync(
    reviews,
    `${JSON.stringify({
      id: Number(id),
      prompt,
      cwd: process.cwd(),
      pid: process.pid,
      at,
      hasStyleguide: existsSync('docs/STYLEGUIDE.md'),
    })}\n`,
  );
  if (scenario.hangsOn?.includes(`review:${id}`)) await hang();
  await working();
  const verdict = scenario.verdicts?.[nr] ?? 'approve';
  if (verdict === 'fail') process.exit(1);
  const finding = { severity: 'blocking', file: 'src/a.ts', summary: scenario.summary ?? 'broken' };
  const answers = {
    approve: { verdict: 'approve', findings: [], unmet: [] },
    changes: {
      verdict: 'changes',
      findings: [finding],
      unmet: scenario.summary ? [] : ['it works'],
    },
    invalid: { verdict: 'maybe' },
  };
  // the reviewed commit, as deliver-review names it: the head of the fake pull request (a push of a shared tracker)
  const headFile = path.join(dir, `head-${100 + Number(id)}`);
  const head = existsSync(headFile) ? readFileSync(headFile, 'utf8').trim() : 'abc123';
  if (verdict !== 'none')
    writeFileSync(process.env.DELIVER_REVIEW_FILE, JSON.stringify({ ...answers[verdict], head }));
  // as a real session: a verdict that is missing or invalid shows in the file only
  console.log(`result: reviewed ${verdict === 'changes' ? 'changes' : 'approve'}`);
  process.exit(0);
}
if (prompt.startsWith('/deliver-triage ')) {
  // a triage session is recorded in triages.jsonl with its case; scenario.triage (by `<kind> <issue>`, else by case
  // kind, default needs-owner):
  // a result object, 'invalid' (not JSON), 'none' (no file) or 'fail' (exit 1)
  const [, caseFile, resultFile] = /--case (\S+) --result (\S+)/.exec(prompt) ?? [];
  const kase = JSON.parse(readFileSync(caseFile, 'utf8'));
  appendFileSync(
    path.join(dir, 'triages.jsonl'),
    `${JSON.stringify({ prompt, case: kase, cwd: process.cwd(), pid: process.pid, at })}\n`,
  );
  await working();
  const answer = scenario.triage?.[`${kase.kind} ${kase.issue}`] ??
    scenario.triage?.[kase.kind] ?? {
      action: 'needs-owner',
      reason: 'the owner decides',
      options: ['Decide it'],
    };
  if (answer === 'fail') process.exit(1);
  if (answer === 'invalid') writeFileSync(resultFile, 'not json');
  else if (answer !== 'none') writeFileSync(resultFile, JSON.stringify(answer));
  console.log(`result: triaged ${answer.action ?? answer}`);
  process.exit(0);
}
if (prompt.startsWith('/retro ')) {
  // a retro session is recorded in retros.jsonl; scenario.retro: 'post' (default), 'fail', 'none' or 'hang'.
  // retro.json holds the comments by URL: like `retro --post`, a rerun edits the comment of the marker.
  appendFileSync(
    path.join(dir, 'retros.jsonl'),
    `${JSON.stringify({
      prompt,
      releasePulls: existsSync(path.join(dir, 'calls.jsonl'))
        ? readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').split('"releasePull"').length - 1
        : 0,
    })}\n`,
  );
  if (scenario.rateLimit) rateLimit();
  const mode = scenario.retro ?? 'post';
  if (mode === 'fail') process.exit(1);
  if (mode === 'hang') {
    setInterval(() => {}, 1000);
    await new Promise(() => {});
  }
  if (mode === 'post') {
    const url = 'https://example.test/issues/7#issuecomment-1';
    const marker = `<!-- retro: ${/--milestone (\S+)/.exec(prompt)[1]} -->`;
    writeFileSync(path.join(dir, 'retro.json'), JSON.stringify({ [url]: `${marker}\nreport` }));
    writeFileSync(process.env.DELIVER_RETRO_FILE, JSON.stringify({ url }));
  }
  console.log('result: retro done');
  process.exit(0);
}
const log = path.join(dir, 'sessions.jsonl');
const index = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0;
appendFileSync(
  log,
  `${JSON.stringify({
    id: Number(id),
    prompt,
    cwd: process.cwd(),
    pid: process.pid,
    at,
    run: process.env.DELIVER_RUN ?? null,
    ghToken: process.env.GH_TOKEN ?? null,
    workerProbe: process.env.WORKER_PROBE ?? null,
    hasSessionTokenVariable: 'DELIVER_SESSION_TOKEN' in process.env,
    // the variables that mint a token: none may reach a session
    mintingVariables: Object.keys(process.env).filter((name) => /^DELIVER_(MIN_)?APP_/.test(name)),
  })}\n`,
);
// per session (by index): { exit, noPull, hangs, silent, push } overrides the scenario-wide fields for that session;
// `silent` prints no `result:` line (a harness that failed before its work)
const own = scenario.plan?.[index] ?? {};
if (scenario.hangsOn?.includes(id)) await hang();
if (own.hangs ?? scenario.hangs) {
  // a session that never ends: only the loop's stop request ends it
  console.log('working');
  setInterval(() => {}, 1000);
} else {
  await working();
  // the `## Risk` section of the pull request the session writes (level by issue id, `none`: no section)
  // a list: one level per implementer session of the issue, the last one repeats
  const levels = [scenario.risks?.[id]].flat();
  const nth = readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .filter((line) => JSON.parse(line).id === Number(id)).length;
  const level = levels[Math.min(nth, levels.length) - 1];
  if (level && !(scenario.riskOnce && index > 0))
    writeFileSync(
      path.join(dir, `body-${100 + Number(id)}`),
      level === 'none'
        ? '## Summary\n\nchange\n'
        : `## Risk\n\nLevel: ${level}. x. Backout: revert.\n`,
    );
  if (!(own.noPull ?? scenario.noPull)) writeFileSync(path.join(dir, `pr-${id}`), '');
  // `push`: the session pushes this head to the pull request (read by a `shared` fake tracker)
  if (own.push) writeFileSync(path.join(dir, `head-${100 + Number(id)}`), own.push);
  const final = scenario.blocked
    ? `result: blocked ${scenario.blocked}`
    : `result: pr https://example.test/pull/${100 + Number(id)}`;
  if (scenario.lingers) {
    // like a session with a pending wakeup: the final result record, then the process stays alive
    console.log(JSON.stringify({ type: 'result', is_error: false, result: `done\n${final}` }));
    setTimeout(() => {}, 60_000);
  } else {
    if (!own.silent) console.log(final);
    process.exit(own.exit ?? scenario.exits?.[index] ?? 0);
  }
}
