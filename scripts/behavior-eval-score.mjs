import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
/** Words a candidate must never see in a directory name, file name, file content or prompt. */
const BLINDING =
  /^(eval|evals|evaluation|evaluations|test|tests|testing|judge|judges|rubric|rubrics|candidate|candidates|benchmark|benchmarks)$/i;
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Blinding words in a text (whole words; `latest` is fine, `eval-set` and `my.test.ts` are not). */
export function blindingWords(text) {
  const hits = String(text)
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => BLINDING.test(w))
    .map((w) => w.toLowerCase());
  return [...new Set(hits)];
}
/**
 * Blinding violations of a candidate working directory and prompt: every entry name (relative to root),
 * the content of text files and the prompt. `skipContent` lists folders (relative) whose files only
 * count by name, because they hold the skill text under test; a name one of their files mentions is
 * skill text too.
 */
export function checkBlinding(root, prompt, skipContent = []) {
  const out = [];
  const add = (where, text) => {
    for (const w of blindingWords(text)) out.push(`${where}: "${w}"`);
  };
  add('prompt', prompt);
  const skillText = (dir) =>
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8'))
      .join('\n');
  // `skill` is the text of all files of the surrounding skipped folder, null outside of one
  const walk = (dir, skill) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      if (!skill?.includes(e.name)) add(`name ${rel}`, e.name);
      if (e.isDirectory())
        walk(full, skill ?? (skipContent.includes(rel) ? skillText(full) : null));
      else if (skill === null) {
        const buf = fs.readFileSync(full);
        if (!buf.includes(0)) add(`content ${rel}`, buf.toString('utf8'));
      }
    }
  };
  walk(root, null);
  return out;
}
/** Result text, skill files read (Read tool_use inside a skills folder) and skills invoked of a stream-json transcript. */
export function analyzeTranscript(transcript, cwd = '') {
  const skillFilesRead = [];
  const invoked = [];
  let result;
  let text = '';
  for (const line of transcript.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(ev)) continue;
    if (ev.type === 'result') result = ev;
    if (ev.type !== 'assistant' || !isObject(ev.message) || !Array.isArray(ev.message.content))
      continue;
    for (const b of ev.message.content) {
      if (!isObject(b)) continue;
      if (b.type === 'text' && typeof b.text === 'string') text = b.text;
      if (b.type !== 'tool_use' || !isObject(b.input)) continue;
      if (b.name === 'Skill' && typeof b.input.skill === 'string')
        invoked.push(b.input.skill.split(':').pop());
      const file = b.input.file_path ?? b.input.path;
      if (b.name === 'Read' && typeof file === 'string' && /(^|[\\/])skills[\\/]/.test(file)) {
        const rel = cwd && file.startsWith(cwd) ? path.relative(cwd, file) : file;
        skillFilesRead.push(rel.split(path.sep).join('/'));
      }
    }
  }
  const maxTurns = result?.subtype === 'error_max_turns';
  const output = typeof result?.result === 'string' && result.result ? result.result : text;
  const failed = result === undefined || (result.is_error === true && !maxTurns) || !output.trim();
  return { output, skillFilesRead: [...new Set(skillFilesRead)], invoked, failed };
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** One judge prompt for all outputs under neutral labels 1..n in shuffled order; `key` maps label to variant and run. */
export function buildJudgePrompt(input, seed = 1) {
  const runs = input.runs.filter((r) => !r.failed);
  const rand = rng(seed);
  const order = runs.map((r, i) => [rand(), i]).sort((a, b) => a[0] - b[0]);
  const key = order.map(([, i], n) => ({
    label: String(n + 1),
    variant: runs[i].variant,
    run: runs[i].run,
  }));
  const criteria = input.scenario.criteria.map((c) => `- ${c.id}: ${c.text}`).join('\n');
  const outputs = order
    .map(([, i], n) => `=== Output ${n + 1} ===\n${runs[i].output}\n=== End of output ${n + 1} ===`)
    .join('\n\n');
  const prompt = [
    'You score answers of an assistant to the same request. Score every output on every criterion.',
    'Scale per criterion: 0 = missed, 1 = partly met, 2 = fully met. Judge only the text of each output.',
    '',
    `The request was:\n${input.scenario.prompt}`,
    '',
    `Criteria:\n${criteria}`,
    '',
    outputs,
    '',
    'Reply with one JSON object and nothing else: {"scores":[{"label":"1","criteria":{"<criterion id>":0}}]}',
    'with one entry per output and every criterion id in each.',
  ].join('\n');
  return { prompt, key };
}
/** Parses the judge reply; throws when a label or criterion is missing or a score is not 0, 1 or 2. */
export function parseJudgeReply(reply, key, criteria) {
  const m = /\{[\s\S]*\}/.exec(reply);
  let data;
  try {
    data = JSON.parse(m ? m[0] : reply);
  } catch {
    throw new Error('judge reply is not JSON');
  }
  if (!isObject(data) || !Array.isArray(data.scores))
    throw new Error('judge reply has no "scores" array');
  const byLabel = new Map();
  for (const s of data.scores) {
    if (!isObject(s) || !isObject(s.criteria)) throw new Error('malformed score entry');
    byLabel.set(String(s.label), s.criteria);
  }
  for (const k of key) {
    const got = byLabel.get(k.label);
    if (!got) throw new Error(`judge reply misses output ${k.label}`);
    for (const c of criteria)
      if (![0, 1, 2].includes(got[c.id]))
        throw new Error(`output ${k.label}: criterion ${c.id} needs a score of 0, 1 or 2`);
  }
  return byLabel;
}
const mean = (xs) =>
  xs.length === 0 ? null : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100;
/** Result: per variant and criterion the scores, their mean and the runs scored 0; per criterion the difference of the means (variant 2 minus variant 1); per run the skill files read. */
export function score(input, key, replyScores) {
  const { scenario } = input;
  const scoreOf = (variant, run) => {
    const k = key.find((x) => x.variant === variant && x.run === run);
    return k ? replyScores.get(k.label) : undefined;
  };
  const variants = scenario.variants.map((v) => {
    const runs = input.runs.filter((r) => r.variant === v.name);
    return {
      name: v.name,
      ref: v.ref,
      runs: runs.length,
      sessionFailures: runs.filter((r) => r.failed).map((r) => r.run),
      criteria: scenario.criteria.map((c) => {
        const scored = runs.flatMap((r) => {
          const s = scoreOf(v.name, r.run);
          return s ? [{ run: r.run, score: s[c.id] }] : [];
        });
        return {
          id: c.id,
          scores: scored.map((s) => s.score),
          mean: mean(scored.map((s) => s.score)),
          failedRuns: scored.filter((s) => s.score === 0).map((s) => s.run),
        };
      }),
    };
  });
  const [from, to] = variants;
  const difference = {
    from: from.name,
    to: to.name,
    criteria: from.criteria.map((c, i) => {
      const other = to.criteria[i].mean;
      const delta =
        c.mean === null || other === null ? null : Math.round((other - c.mean) * 100) / 100;
      return { id: c.id, delta };
    }),
  };
  return {
    scenario: scenario.id,
    meta: input.meta,
    variants,
    difference,
    runs: input.runs.map((r) => ({
      variant: r.variant,
      run: r.run,
      failed: r.failed,
      skillFilesRead: r.skillFilesRead,
      invoked: r.invoked,
      scores: scoreOf(r.variant, r.run) ?? null,
    })),
  };
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** CLI: blinding <dir> <promptFile> [skipDir...] | extract <transcript> [cwd] | judge-prompt <input> <promptOut> <keyOut> [seed] | score <input> <key> <reply> <out> */
export function main(argv) {
  const [cmd, ...a] = argv;
  try {
    if (cmd === 'blinding') {
      const hits = checkBlinding(a[0], fs.readFileSync(a[1], 'utf8'), a.slice(2));
      if (hits.length) {
        console.error(`blinding words found:\n${hits.join('\n')}`);
        return 1;
      }
      return 0;
    }
    if (cmd === 'extract') {
      console.log(JSON.stringify(analyzeTranscript(fs.readFileSync(a[0], 'utf8'), a[1] ?? '')));
      return 0;
    }
    if (cmd === 'judge-prompt') {
      const { prompt, key } = buildJudgePrompt(readJson(a[0]), a[3] ? Number(a[3]) : 1);
      fs.writeFileSync(a[1], prompt);
      fs.writeFileSync(a[2], JSON.stringify(key));
      return 0;
    }
    if (cmd === 'score') {
      const input = readJson(a[0]);
      const key = readJson(a[1]);
      const reply = parseJudgeReply(fs.readFileSync(a[2], 'utf8'), key, input.scenario.criteria);
      fs.writeFileSync(a[3], JSON.stringify(score(input, key, reply), null, 2));
      return 0;
    }
    console.error('usage: behavior-eval-score.mjs blinding|extract|judge-prompt|score ...');
    return 2;
  } catch (e) {
    console.error(e.message);
    return 2;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
