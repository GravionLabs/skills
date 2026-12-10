import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
export const MIN_TRIGGER_RATE = 80;
export const MAX_FALSE_TRIGGER_RATE = 10;
export const MAX_DROP = 5;
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Analyzes a stream-json transcript (JSON lines): invoked skills and whether the session ended properly. */
export function analyzeTranscript(transcript) {
  const invoked = [];
  let result;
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
    for (const block of ev.message.content) {
      if (!isObject(block) || block.type !== 'tool_use' || block.name !== 'Skill') continue;
      const input = block.input;
      if (isObject(input) && typeof input.skill === 'string')
        invoked.push(input.skill.split(':').pop());
    }
  }
  const maxTurns = result?.subtype === 'error_max_turns';
  const failed = result === undefined || (result.is_error === true && !maxTurns);
  return { invoked, completed: result !== undefined, failed };
}
/** Skill names from Skill tool_use blocks in a stream-json transcript. */
export function extractInvokedSkills(transcript) {
  return analyzeTranscript(transcript).invoked;
}
const pct = (n, d) => (d === 0 ? 0 : Math.round((n / d) * 1000) / 10);
function rates(all, hit) {
  const records = all.filter((r) => !r.failed);
  const pos = records.filter((r) => r.kind === 'positive');
  const neg = records.filter((r) => r.kind === 'negative');
  return {
    positives: pos.length,
    negatives: neg.length,
    triggerRate: pct(pos.filter(hit).length, pos.length),
    falseTriggerRate: pct(neg.filter(hit).length, neg.length),
  };
}
const METRICS = [
  { rate: 'triggerRate', count: 'positives' },
  { rate: 'falseTriggerRate', count: 'negatives' },
];
/** Lowest and highest rate over the runs that have sessions of that kind; null when none has. */
function rangeOf(runs) {
  const of = ({ rate, count }) => {
    const values = runs.filter((r) => r[count] > 0).map((r) => r[rate]);
    return values.length === 0 ? null : { min: Math.min(...values), max: Math.max(...values) };
  };
  return { triggerRate: of(METRICS[0]), falseTriggerRate: of(METRICS[1]) };
}
const runNumbers = (list) => [...new Set(list.map((r) => r.run))].sort((a, b) => a - b);
/** @typedef {{ min: number, max: number } | null} Range */
/** @typedef {{ run: number, positives: number, negatives: number, triggerRate: number, falseTriggerRate: number }} RunRates */
/**
 * Pooled rates plus, when every record names its run, the rates of each run and their range.
 * @returns {{ positives: number, negatives: number, triggerRate: number, falseTriggerRate: number,
 *   runs?: RunRates[], range?: { triggerRate: Range, falseTriggerRate: Range } }}
 */
function ratesWithRuns(records, hit) {
  const pooled = rates(records, hit);
  if (records.length === 0 || !records.every((r) => Number.isInteger(r.run))) return pooled;
  const runs = runNumbers(records).map((run) => ({
    run,
    ...rates(
      records.filter((r) => r.run === run),
      hit,
    ),
  }));
  return { ...pooled, runs, range: rangeOf(runs) };
}
/** Per-skill and overall trigger / false-trigger rates. */
export function summarize(records) {
  const hit = (r) => r.invoked.includes(r.skill);
  const names = [...new Set(records.map((r) => r.skill))].sort();
  return {
    overall: ratesWithRuns(records, hit),
    skills: names.map((skill) => ({
      skill,
      ...ratesWithRuns(
        records.filter((r) => r.skill === skill),
        hit,
      ),
    })),
  };
}
/** Violations of the absolute thresholds (overall and per skill). */
export function checkThresholds(s) {
  const out = [];
  const check = (label, r) => {
    if (r.positives > 0 && r.triggerRate < MIN_TRIGGER_RATE)
      out.push(`${label}: trigger rate ${r.triggerRate}% < ${MIN_TRIGGER_RATE}%`);
    if (r.negatives > 0 && r.falseTriggerRate > MAX_FALSE_TRIGGER_RATE)
      out.push(`${label}: false-trigger rate ${r.falseTriggerRate}% > ${MAX_FALSE_TRIGGER_RATE}%`);
  };
  check('overall', s.overall);
  for (const k of s.skills) check(k.skill, k);
  return out;
}
const round1 = (n) => Math.round(n * 10) / 10;
/** Overall rates recomputed from per-skill counts, restricted to the given skills. */
function overallOf(skills) {
  const sum = (f) => skills.reduce((acc, k) => acc + f(k), 0);
  const positives = sum((k) => k.positives);
  const negatives = sum((k) => k.negatives);
  return {
    positives,
    negatives,
    triggerRate: pct(
      sum((k) => (k.triggerRate * k.positives) / 100),
      positives,
    ),
    falseTriggerRate: pct(
      sum((k) => (k.falseTriggerRate * k.negatives) / 100),
      negatives,
    ),
  };
}
/** `overallOf` including the rates per run, when every given skill carries them. */
function overallWithRuns(skills) {
  const pooled = overallOf(skills);
  if (!skills.every((k) => Array.isArray(k.runs))) return pooled;
  const all = skills.flatMap((k) => k.runs);
  const runs = runNumbers(all).map((run) => ({
    run,
    ...overallOf(all.filter((r) => r.run === run)),
  }));
  return { ...pooled, runs };
}
/** Points between the lowest and the highest run of a rate. */
function spreadOf(result, metric) {
  const range = rangeOf(result.runs)[metric];
  return range ? round1(range.max - range.min) : 0;
}
/**
 * Moves versus a baseline: trigger rate drops or false-trigger rate rises by more than maxDrop points.
 * Such a move is a regression unless both results carry per-run data and it is not larger than the
 * spread of the runs: then it is inconclusive.
 * Only skills present in both summaries are compared, `overall` included.
 */
export function compareToBaseline(current, baseline, maxDrop = MAX_DROP) {
  const regressions = [];
  const inconclusive = [];
  const cmp = (label, cur, base) => {
    const check = (metric, move, text) => {
      if (move <= maxDrop) return;
      const message = `${label}: ${text} ${base[metric]}% -> ${cur[metric]}%`;
      const spread =
        Array.isArray(cur.runs) && Array.isArray(base.runs)
          ? Math.max(spreadOf(cur, metric), spreadOf(base, metric))
          : 0;
      if (move > spread) regressions.push(message);
      else
        inconclusive.push(
          `${message} is inside the spread of the runs (${spread} points); raise -Runs`,
        );
    };
    check('triggerRate', round1(base.triggerRate - cur.triggerRate), 'trigger rate fell');
    check(
      'falseTriggerRate',
      round1(cur.falseTriggerRate - base.falseTriggerRate),
      'false-trigger rate rose',
    );
  };
  const pairs = current.skills.flatMap((cur) => {
    const base = baseline.skills.find((b) => b.skill === cur.skill);
    return base ? [{ cur, base }] : [];
  });
  if (pairs.length > 0)
    cmp(
      'overall',
      overallWithRuns(pairs.map((p) => p.cur)),
      overallWithRuns(pairs.map((p) => p.base)),
    );
  for (const { cur, base } of pairs) cmp(cur.skill, cur, base);
  return { regressions, inconclusive };
}
const isRates = (v) =>
  isObject(v) &&
  ['positives', 'negatives', 'triggerRate', 'falseTriggerRate'].every(
    (k) => typeof v[k] === 'number',
  );
/** Accepts a result file or a bare summary; throws a clear error when no usable summary is found. */
export function parseBaseline(data) {
  const summary = isObject(data) && isObject(data.summary) ? data.summary : data;
  if (
    !isObject(summary) ||
    !isRates(summary.overall) ||
    !Array.isArray(summary.skills) ||
    !summary.skills.every((k) => isObject(k) && typeof k.skill === 'string' && isRates(k))
  )
    throw new Error(
      'baseline has no usable summary (expected a result file with "summary" or a bare summary)',
    );
  const ctx = isObject(data) ? data : {};
  return {
    summary: summary,
    meta: isObject(ctx.meta) ? ctx.meta : undefined,
    notInstalled: Array.isArray(ctx.notInstalled) ? ctx.notInstalled : undefined,
  };
}
/** Differences between the baseline and the current run that make a comparison less meaningful. */
export function baselineWarnings(current, base) {
  const out = [];
  if (base.meta?.model && current.meta?.model && base.meta.model !== current.meta.model)
    out.push(`baseline model ${base.meta.model} differs from ${current.meta.model}`);
  if (
    base.meta?.runs !== undefined &&
    current.meta?.runs !== undefined &&
    base.meta.runs !== current.meta.runs
  )
    out.push(`baseline runs ${base.meta.runs} differ from ${current.meta.runs}`);
  if (!Array.isArray(base.summary.overall.runs))
    out.push(
      `baseline has no per-run data; every move above ${MAX_DROP} points counts as a regression`,
    );
  const a = [...(base.notInstalled ?? [])].sort().join(',');
  const b = [...(current.notInstalled ?? [])].sort().join(',');
  if (base.notInstalled && a !== b)
    out.push(`baseline notInstalled set differs (${a || 'none'} vs ${b || 'none'})`);
  const have = new Set(current.summary.skills.map((k) => k.skill));
  for (const k of base.summary.skills)
    if (!have.has(k.skill)) out.push(`${k.skill} is in the baseline but not in this run`);
  return out;
}
export function score(records, baseline, ctx = {}) {
  const summary = summarize(records);
  const base = baseline ? ('summary' in baseline ? baseline : { summary: baseline }) : undefined;
  const failed = records.filter((r) => r.failed).length;
  const ok = records.length - failed;
  const runs = ctx.meta?.runs && ctx.meta.runs > 0 ? ctx.meta.runs : 1;
  return {
    summary,
    meta: ctx.meta,
    notInstalled: ctx.notInstalled ?? [],
    sampleSize: { prompts: Math.round(ok / runs), runs: ok, failed },
    failedRuns: failed,
    warnings: base ? baselineWarnings({ ...ctx, summary }, base) : [],
    records,
    thresholdFailures: checkThresholds(summary),
    ...(base ? compareToBaseline(summary, base.summary) : { regressions: [], inconclusive: [] }),
  };
}
/** Share of failed sessions above which a run is not trusted. */
export const MAX_FAILED_SHARE = 0.1;
const readJson = (file, what) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`cannot read ${what} ${file}: ${e.message}`);
  }
};
function parseRecords(data) {
  const list = Array.isArray(data) ? data : isObject(data) ? data.records : undefined;
  if (!Array.isArray(list))
    throw new Error('records must be an array (or an object with a "records" array)');
  for (const r of list) {
    if (
      !isObject(r) ||
      typeof r.skill !== 'string' ||
      (r.kind !== 'positive' && r.kind !== 'negative') ||
      !Array.isArray(r.invoked)
    )
      throw new Error(
        'malformed record: expected { skill: string, kind: "positive"|"negative", invoked: string[] }',
      );
  }
  const ctx = isObject(data)
    ? {
        meta: isObject(data.meta) ? data.meta : undefined,
        notInstalled: Array.isArray(data.notInstalled) ? data.notInstalled : undefined,
      }
    : {};
  return { records: list, ctx };
}
const formatRate = (r, metric) => {
  const range = r.range?.[metric];
  return `${r[metric]}%${range ? ` (${range.min}-${range.max}%)` : ''}`;
};
const formatRates = (r) =>
  `trigger ${formatRate(r, 'triggerRate')}  false-trigger ${formatRate(r, 'falseTriggerRate')}`;
/**
 * CLI (used by scripts/Invoke-TriggerEvals.ps1):
 *   extract <transcript.jsonl>                      prints {"invoked":[...],"completed":bool,"failed":bool}
 *   score <records.json> <out.json> [baseline.json] writes the result file
 * records.json is an array or { records, meta, notInstalled }.
 * Exit codes: 0 ok, 1 threshold or regression failure, 2 crash, bad input or too many failed sessions.
 */
export function main(argv) {
  const [cmd, a, b, c] = argv;
  try {
    if (cmd === 'extract' && a) {
      console.log(JSON.stringify(analyzeTranscript(fs.readFileSync(a, 'utf8'))));
      return 0;
    }
    if (cmd === 'score' && a && b) {
      const { records, ctx } = parseRecords(readJson(a, 'records'));
      const baseline = c ? parseBaseline(readJson(c, 'baseline')) : undefined;
      const result = score(records, baseline, ctx);
      fs.writeFileSync(b, JSON.stringify(result, null, 2));
      console.log(formatRates(result.summary.overall));
      for (const k of result.summary.skills)
        console.log(`  ${k.skill}: ${formatRates(k)}  sessions ${k.positives + k.negatives}`);
      if (result.failedRuns > 0)
        console.log(
          `${result.failedRuns} of ${records.length} sessions failed (excluded from rates)`,
        );
      for (const w of result.warnings) console.log(`WARN ${w}`);
      for (const m of result.inconclusive) console.log(`INCONCLUSIVE ${m}`);
      if (records.length > 0 && result.failedRuns / records.length > MAX_FAILED_SHARE) {
        console.error(
          `ERROR more than ${MAX_FAILED_SHARE * 100}% of sessions failed; the result is not trustworthy`,
        );
        return 2;
      }
      for (const m of [...result.thresholdFailures, ...result.regressions])
        console.log(`FAIL ${m}`);
      return result.thresholdFailures.length + result.regressions.length > 0 ? 1 : 0;
    }
  } catch (e) {
    console.error(`ERROR ${e.message}`);
    return 2;
  }
  console.error('usage: extract <transcript> | score <records> <out> [baseline]');
  return 2;
}
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
)
  process.exit(main(process.argv.slice(2)));
