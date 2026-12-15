// The review rounds of the leaf flow (leaf.mts): the model of a reviewer, its Feature file, the start of a round and
// what a verdict leaves on the pull request and the issue. Every end of a task is in leaf.mts.
import path from 'node:path';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { countOf, previousVerdictFile, reviewRound, type RunEvent } from './gates/limits.mts';
import { verdictSha256 } from './gates/merge-approved.mts';
import type { GateResult } from './gates/result.mts';
import { leafExecutor, reviewComment, reviewNote } from './handover.mts';
import { fieldsOf, readIfThere, stepName } from './leaf-events.mts';
import type { Body } from './leaf-types.mts';
import { type LeafState, type StepAt, itemOf } from './leaf-state.mts';
import { type HarnessName, secondReview } from './resolve-model.mts';
import {
  type TestSignals,
  baselineFilesOf,
  baselineListAt,
  protectedListAt,
  reviewFloor,
  testListAt,
  testSignalsOf,
  verifierFilesOf,
  verifierListAt,
} from './review-floor.mts';
import {
  type Verdict,
  changedFilesOr,
  judgeRisk,
  mergeVerdicts,
  parseVerdict,
  reviewSettings,
  reviewerText,
  writeFeatureFile,
} from './review.mts';
import { sessionModels } from './session-models.mts';
import type { Pull, Tracker } from './tracker.mts';

/**
 * The Feature file of a review attempt of the step `name` (`writeFeatureFile`, the text of the loop). A failed read is
 * a failed review attempt, as in the loop: it is read once more while the step has its second try (`spent`: the
 * attempt about to start is that try already).
 */
export function readFeature(
  s: LeafState,
  name: string,
  spent: boolean,
): { file?: string; retried: boolean } | { problem: string } {
  const { all, issue, repo } = s;
  for (let retried = false; ; retried = true) {
    try {
      return {
        file: writeFeatureFile(s.tracker, itemOf(s), s.runDir),
        retried,
      };
    } catch (error) {
      const more =
        !spent &&
        !retried &&
        s.gates.limits({ events: all, issue, kind: 'retry', repo, step: name }).result === 'pass';
      if (!more)
        return {
          problem: String((error as Error)?.message ?? error).split('\n')[0]!,
        };
    }
  }
}

/** The `step.finished` of a review round that ends without a verdict. */
export function failedRound(s: LeafState, started: RunEvent): void {
  const step = fieldsOf(started, 'step');
  // the failed second reviewer ends the round, which is the step without `-second`
  const name = String(step.name).replace(/-second$/, '');
  s.emit(
    'step.finished',
    {
      task: s.task,
      step: { ...step, name, text: `review round ${Number(step.n)}: failed` },
    },
    'warning',
  );
}

/**
 * What the `step.finished` of a review round keeps: the verdict, the commit, its file and the SHA-256 of the content the
 * round decided on; the merge gate merges only a file with that hash (ADR 0013).
 */
export function roundRecord(verdict: string, head: string, file: string, content: string): Body {
  return { deliver: { verdict, head, verdictFile: file, verdictSha256: verdictSha256(content) } };
}

/**
 * The model and effort of the review of `head`, picked as the loop picks them (`reviewSettings`, `sessionModels`):
 * with the risk level of `## Risk` of the pull request, at least the expected level of the issue (without one the
 * highest is assumed), and the floor of the
 * diff. The fields of its `step.started`.
 */
function reviewModel(
  s: LeafState,
  at: Tracker,
  pull: Pull,
  head: string,
  body: string,
): {
  picked: Body;
  risk: string;
  verifierFiles: string[];
  baselineFiles: string[];
  signals: TestSignals;
} {
  const { config, input } = s;
  const harness = config.deliver?.harness ?? 'claude';
  const settings = reviewSettings({
    flags: {},
    config: config.deliver?.review,
    implementer: { harnessName: harness },
  });
  let compared: ReturnType<Tracker['compareRefs']> | undefined;
  const refs = () => (compared ??= at.compareRefs(pull, head));
  let stated: string | undefined;
  try {
    // a workflow, composite action or CODEOWNERS in the diff makes it high (#1757)
    const files = changedFilesOr(() => {
      const { base, head: reviewed } = refs();
      return at
        .diffOf(base, reviewed)
        .flatMap(({ path, previousPath }) =>
          previousPath === undefined ? [path] : [path, previousPath],
        );
    });
    stated = judgeRisk(at.pullBody(pull), body, files).level;
  } catch {
    // unreadable is unknown
  }
  const risk = stated ?? 'high';
  const testPaths = (base: string) => testListAt(at, base);
  const fixRounds = countOf(s.all, s.issue, 'fix', s.repo);
  const reviewHarness = input.reviewHarness ?? (harness as HarnessName);
  // a model or effort set for another harness is none of the reviewer
  const own = settings.harnessName === reviewHarness ? settings : undefined;
  const { model, tier, tierFrom } = sessionModels({
    layers: input.layers ?? [],
    harness: harness as HarnessName,
    reviewHarness,
    reviewModel: own?.model,
  }).review(body, {
    risk,
    floor: () =>
      reviewFloor({
        tracker: at,
        refs,
        protectedPaths: (base) => protectedListAt(at, base),
        verifierPaths: (base) => verifierListAt(at, base),
        testPaths,
        baselinePaths: (base) => baselineListAt(at, base),
        fixRounds,
      }),
  });
  let verifierFiles: string[] = [];
  try {
    verifierFiles = verifierFilesOf({
      tracker: at,
      refs,
      verifierPaths: (base) => verifierListAt(at, base),
    });
  } catch {
    // unreadable: the floor applies, no file is named
  }
  let baselineFiles: string[] = [];
  try {
    baselineFiles = baselineFilesOf({
      tracker: at,
      refs,
      baselinePaths: (base) => baselineListAt(at, base),
    });
  } catch {
    // unreadable: the floor applies, no file is named
  }
  let signals: TestSignals = { untested: [], lateTests: [] };
  try {
    signals = testSignalsOf({ tracker: at, refs, testPaths, fixRounds });
  } catch {
    // unreadable: the floor applies, no file is named
  }
  return {
    risk,
    verifierFiles,
    baselineFiles,
    signals,
    picked: {
      model,
      tier,
      ...(own?.effort && { effort: own.effort }),
      ...(tierFrom && { tierFrom }),
    },
  };
}

/** The marker of the comment that names the verifier files of a pull request (once per pull request). */
const VERIFIER_MARKER = '<!-- deliver:verifier-files -->';

/**
 * The next review round of the open pull request `pull` at `head`: its verdict file is new, its model picked and its
 * Feature read; from the second round on it names the verdict file of the round before. `start` writes its `step.started`; `feature` says whether the Feature could be read.
 */
export function prepareReview(
  s: LeafState,
  w: StepAt,
  pull: Pull,
  head: string,
): { feature: ReturnType<typeof readFeature>; start: () => void } {
  const { all, issue, repo, runDir, task } = s;
  // numbered over the whole run as the limits gate numbers it, a restart too: the retry limit of a round applies,
  // and the verdict file of an earlier round is never removed or read as this one
  const round = reviewRound(all, issue, repo);
  const verdictFile = path.join(runDir, `${issue}.review-${round}.json`);
  rmSync(verdictFile, { force: true });
  // a later round blocks on rubric findings only where the round before named them or the code changed (#1566)
  const before = previousVerdictFile(all, issue, repo);
  const previousFile = before && before !== verdictFile && existsSync(before) ? before : undefined;
  const body = s.tracker.issue({ repo, number: issue })?.body ?? '';
  const { picked, risk, verifierFiles, baselineFiles, signals } = reviewModel(
    s,
    w.at,
    pull,
    head,
    body,
  );
  // a high-risk round has a second reviewer on another model family (`models.secondReview`), else it says so (#1586)
  const second = risk === 'high' ? secondReview(s.input.layers) : undefined;
  const secondNote =
    risk === 'high' ? (second ? { second } : { secondReview: 'not configured' }) : {};
  const feature = readFeature(s, `review-${round}`, false);
  const failed = 'problem' in feature;
  const start = () => {
    if (verifierFiles.length > 0) {
      try {
        w.at.commentOnce(
          { ...itemOf(s), id: pull.id },
          VERIFIER_MARKER,
          `${VERIFIER_MARKER}\nThis pull request changes files that decide whether a change passes: ${verifierFiles.map((f) => `\`${f}\``).join(', ')}. It is reviewed on the strong tier, which asks whether the change weakens a check.`,
        );
      } catch {
        // a failing comment never stops the flow
      }
    }
    s.emit('step.started', {
      task,
      step: {
        name: `review-${round}`,
        n: round,
        text: `review round ${round} of ${head}`,
      },
      deliver: {
        role: 'reviewer',
        base: w.base,
        branch: pull.branch,
        pr: pull.url,
        number: pull.id,
        head,
        ...picked,
        ...secondNote,
        verdictFile,
        ...(previousFile && { previousFile }),
        ...(verifierFiles.length > 0 && { verifierFiles }),
        ...(baselineFiles.length > 0 && { baselineFiles }),
        ...(signals.untested.length > 0 && { untestedFiles: signals.untested }),
        ...(signals.lateTests.length > 0 && { lateTestFiles: signals.lateTests }),
        ...(!failed && feature.file && { featureFile: feature.file }),
        // a failed read before this attempt used the second try of the step
        ...((failed || feature.retried) && { counted: 'retry' }),
      },
    });
  };
  return { feature, start };
}

/** The verdict the gate verified, never the file read again. */
export function verifiedVerdict(verdict: 'approve' | 'changes', checked: GateResult): Verdict {
  const { findings, unmet } = checked.evidence;
  return {
    verdict,
    findings: Array.isArray(findings) ? (findings as Verdict['findings']) : [],
    unmet: Array.isArray(unmet) ? (unmet as string[]) : [],
  };
}

const issueNote = (review: unknown): boolean =>
  typeof review === 'object' &&
  review !== null &&
  (review as { issueNote?: unknown }).issueNote === true;

/**
 * What a verdict leaves behind, before the `step.finished` of its round: the review text on the pull request (the
 * reviewer only writes it into the verdict file, #1246), the mark of the loop and, with `deliver.review.issueNote`, the
 * note of the round on the issue (#1456). A failing call never stops the flow.
 */
export function publishVerdict(
  s: LeafState,
  w: StepAt,
  round: number,
  review: Verdict,
  head: string,
  content: string,
): void {
  const { at, cd } = w;
  // before the mark: the retro takes the comment before a `changes` mark as the review of the round
  const comment = reviewComment(round, review, head, content);
  try {
    at.commentOnce({ ...itemOf(s), id: Number(cd.number) }, comment.marker, comment.body);
  } catch {
    // a failing comment never stops the flow
  }
  recordMark(s, w, head, review);
  // before the event, as the mark: a caller that dies in between writes the same marker again
  if (!issueNote(s.config.deliver?.review)) return;
  const note = reviewNote(round, review, head, String(cd.pr));
  try {
    s.tracker.commentOnce(itemOf(s), note.marker, note.body);
  } catch {
    // a failing comment never stops the flow
  }
}

/**
 * The mark of the review on the pull request, as the loop records it (`recordVerdict`): a later run of the loop
 * takes the findings from it. A failed write is no verdict: the step goes on.
 */
function recordMark(s: LeafState, { at, cd }: StepAt, head: string, review: Verdict): void {
  const pull: Pull = {
    id: Number(cd.number),
    title: '',
    url: String(cd.pr),
    branch: String(cd.branch),
  };
  try {
    const risk = judgeRisk(
      at.pullBody(pull),
      s.tracker.issue({ repo: s.repo, number: s.issue })?.body ?? '',
      changedFilesOr(() => at.changedFiles(pull)),
    ).level;
    at.recordVerdict(pull, review, head, risk, leafExecutor(s.issue));
  } catch {
    // unreadable or not written: the next run reviews again
  }
}

/**
 * After the first reviewer of a high-risk round: the second reviewer starts on the same head, as the step
 * `review-<n>-second` with its own verdict file. The round is not over before its verdict; the first verdict file stays
 * the one of the last try of the first reviewer. Returns the `step.started` event, or the reason the Feature failed.
 */
export function startSecond(
  s: LeafState,
  w: StepAt,
  firstWorker: unknown,
  firstHandle: string,
): { started: true } | { problem: string } {
  const { cd, current } = w;
  const second = cd.second as { harness: string; model: string };
  const round = Number(fieldsOf(current, 'step').n);
  const name = `review-${round}-second`;
  const feature = readFeature(s, name, false);
  if ('problem' in feature) return feature;
  const verdictFile = path.join(s.runDir, `${s.issue}.review-${round}.second.json`);
  rmSync(verdictFile, { force: true });
  const { model, tier, tierFrom, effort, attempt, counted, verdictFile: first, ...kept } = cd;
  s.emit('step.started', {
    task: s.task,
    step: {
      name,
      n: round,
      text: `second review round ${round} of ${String(cd.head)}`,
    },
    deliver: {
      ...kept,
      second: true,
      harness: second.harness,
      model: second.model,
      verdictFile,
      firstFile: first,
      firstModel: model,
      firstHarness: s.input.reviewHarness ?? s.config.deliver?.harness ?? 'claude',
      firstWorker,
      firstHandle,
      mergedFile: path.join(s.runDir, `${s.issue}.review-${round}.merged.json`),
      ...(feature.file && { featureFile: feature.file }),
      ...(feature.retried && { counted: 'retry' }),
    },
  });
  return { started: true };
}

/** The first step of the round of the second reviewer `w`: its last try is the first reviewer's verdict. */
function firstVerdict(s: LeafState, w: StepAt): Verdict | undefined {
  const content = readIfThere(String(w.cd.firstFile));
  return content === undefined ? undefined : parseVerdict(content);
}

/**
 * The verdict of a round of two reviewers: the file of the second reviewer is verified, the first one is read again,
 * and both merge (`mergeVerdicts`). The merged file holds `head` and one `comment` that names both models; it is the
 * verdict file of the round for the fix round and the merge gate. `undefined`: the first verdict is gone.
 */
export function mergeRound(
  s: LeafState,
  w: StepAt,
  second: Verdict,
  secondContent: string,
): { verdict: Verdict; content: string; file: string } | undefined {
  const first = firstVerdict(s, w);
  if (!first) return undefined;
  const { cd } = w;
  const verdict = mergeVerdicts(first, second);
  const names = [
    `${String(cd.firstHarness)}/${String(cd.firstModel)}`,
    `${String(cd.harness)}/${String(cd.model)}`,
  ];
  const text = (content: string | undefined) =>
    (content && reviewerText(content)) || 'No review text.';
  const consensus = verdict.findings.filter((f) => f.consensus);
  const comment = [
    `Two reviewers: ${names[0]} and ${names[1]}.`,
    ...(consensus.length
      ? ['', 'Consensus (both raised it):', ...consensus.map((f) => `- ${f.file}: ${f.summary}`)]
      : []),
    '',
    `## ${names[0]}`,
    text(readIfThere(String(cd.firstFile))),
    '',
    `## ${names[1]}`,
    text(secondContent),
  ].join('\n');
  const content = JSON.stringify({
    ...verdict,
    head: String(cd.head),
    comment,
  });
  const file = String(cd.mergedFile);
  writeFileSync(file, content);
  return { verdict, content, file };
}

/** The round of `w` is the second reviewer's. */
export const isSecond = (w: StepAt): boolean => stepName(w.current).endsWith('-second');
