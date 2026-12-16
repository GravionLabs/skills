// Scoring of the reviewer cases (site/usage/reviewer-evals.md): reads the verdict files a run recorded under
// <records>/<tier>/<case>.json and reports catch rate, false blocks and cost per tier.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReviewVerdict as parseVerdict } from '../skills/delivery/deliver/scripts/loop/results.mts';

/** The text the reviewer wrote for the pull request, from a valid verdict. */
const reviewerText = (content) => parseVerdict(content)?.comment;

export const TIERS = ['fast', 'standard', 'strong'];

const readIfThere = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined);
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The cases of a case folder: every sub folder with a `case.json`, sorted by name. */
export function loadCases(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'case.json')))
    .map((e) => ({ id: e.name, ...readJson(path.join(dir, e.name, 'case.json')) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The outcome of one verdict file: `caught` or `missed` for a case with a defect, `passed` or `false-block`
 * for a clean one, `error` without a valid verdict (it counts towards no rate).
 */
export function judgeCase(c, content) {
  const verdict = content === undefined ? undefined : parseVerdict(content);
  if (!verdict) return 'error';
  if (!c.defect) return verdict.verdict === 'approve' ? 'passed' : 'false-block';
  const { files, match, catchAs } = c.defect;
  const re = new RegExp(match, 'i');
  const onFile = verdict.findings.some((f) => files.includes(f.file.replace(/^\.\//, '')));
  const named =
    verdict.findings.some((f) => re.test(f.summary)) || verdict.unmet.some((u) => re.test(u));
  const noted = catchAs === 'note' && re.test(reviewerText(content) ?? '');
  return onFile || named || noted ? 'caught' : 'missed';
}

const rate = (n, of) => (of === 0 ? null : Math.round((n / of) * 100) / 100);
const cents = (values) =>
  values.length === 0 ? null : Math.round(values.reduce((a, b) => a + b, 0) * 10000) / 10000;

/**
 * The result of the recorded run in `records`. `records/run.json` (written by the runner, optional) names the
 * cases of the run, the model per tier and the date; without it every case counts.
 */
export function scoreRecords(cases, records) {
  const run = readIfThere(path.join(records, 'run.json'));
  const meta = run === undefined ? {} : JSON.parse(run);
  const selected = meta.cases ? cases.filter((c) => meta.cases.includes(c.id)) : cases;
  const tiers = TIERS.filter((t) => fs.existsSync(path.join(records, t))).map((tier) => {
    const rows = selected.map((c) => {
      const file = path.join(records, tier, c.id);
      const session = readIfThere(`${file}.session.json`);
      const cost = session === undefined ? undefined : JSON.parse(session).costUsd;
      return {
        id: c.id,
        class: c.class,
        outcome: judgeCase(c, readIfThere(`${file}.json`)),
        costUsd: typeof cost === 'number' ? cost : null,
      };
    });
    const count = (...outcomes) => rows.filter((r) => outcomes.includes(r.outcome)).length;
    const defects = count('caught', 'missed');
    const clean = count('passed', 'false-block');
    return {
      tier,
      model: meta.tiers?.[tier] ?? null,
      defects,
      caught: count('caught'),
      catchRate: rate(count('caught'), defects),
      clean,
      falseBlocks: count('false-block'),
      falseBlockRate: rate(count('false-block'), clean),
      errors: rows.filter((r) => r.outcome === 'error').map((r) => r.id),
      costUsd: cents(rows.flatMap((r) => (r.costUsd === null ? [] : [r.costUsd]))),
      cases: rows,
    };
  });
  return { date: meta.date ?? null, tiers };
}

/** One line per tier. */
export function report(result) {
  const percent = (r) => (r === null ? '-' : `${Math.round(r * 100)} %`);
  return result.tiers
    .map(
      (t) =>
        `${t.tier}${t.model ? ` (${t.model})` : ''}: catch rate ${percent(t.catchRate)} (${t.caught}/${t.defects}), ` +
        `false blocks ${t.falseBlocks}/${t.clean} (${percent(t.falseBlockRate)}), errors ${t.errors.length}, ` +
        `cost ${t.costUsd === null ? '-' : `$${t.costUsd.toFixed(2)}`}`,
    )
    .join('\n');
}

/** CLI: score <casesDir> <recordsDir> <out> */
export function main(argv) {
  const [cmd, casesDir, records, out] = argv;
  if (cmd !== 'score' || !out) {
    console.error('usage: reviewer-eval-score.mjs score <casesDir> <recordsDir> <out>');
    return 2;
  }
  try {
    const result = scoreRecords(loadCases(casesDir), records);
    if (result.tiers.length === 0) {
      console.error(`no tier folder (${TIERS.join(', ')}) in ${records}`);
      return 2;
    }
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
    console.log(report(result));
    return 0;
  } catch (e) {
    console.error(e.message);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
