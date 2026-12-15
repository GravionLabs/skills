#!/usr/bin/env node
// Gate `next-issue <issue|milestone>` (references/gates.md): the next ready PBI or Bug of the tree below a Feature,
// Epic, Objective or milestone. The deliver loop picks its items with the same `inPickOrder`.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { issueTier } from '../session-models.mts';
import { type Item, type Tracker, loadTracker } from '../tracker.mts';
import { ConfigError, readProjectConfig } from '../project-config.mts';
import { type GateResult, UsageError, gateMain } from './result.mts';

/**
 * `items` in their order, each with why it cannot start now (`reason` unset: ready). Lazy: `waitReason` is only
 * asked for the items the caller reads.
 */
export function* inPickOrder<T extends Item>(
  items: T[],
  waitReason: (item: T) => string | undefined,
): Generator<{ item: T; reason: string | undefined }> {
  for (const item of items) yield { item, reason: waitReason(item) };
}

/** The first ready leaf below `ref`; none ready: `issue: null` and every held leaf with its reason. */
export function nextIssue({
  tracker,
  ref,
  ignoreBlockers,
  log,
}: {
  tracker: Pick<Tracker, 'repo' | 'leaves' | 'waitReason'>;
  ref: string;
  /** `--ignore-blockers`: a `held` leaf is warned about and not held. */
  ignoreBlockers?: boolean;
  log?: (text: string) => void;
}): GateResult {
  const leaves = tracker.leaves(ref);
  if (!leaves)
    throw new UsageError(`${ref} is no Feature, Epic, Objective or milestone of ${tracker.repo}`);
  const waiting: Record<string, unknown>[] = [];
  const reasonOf = (leaf: (typeof leaves)[number]) => {
    if (!leaf.held) return tracker.waitReason(leaf);
    if (!ignoreBlockers) return leaf.held;
    log?.(`warning: ${leaf.repo ?? tracker.repo}#${leaf.id} ${leaf.held}, run anyway`);
    return tracker.waitReason(leaf);
  };
  for (const { item, reason } of inPickOrder(leaves, reasonOf)) {
    const found = { repo: item.repo ?? tracker.repo, number: item.id, title: item.title };
    if (reason) {
      waiting.push({ ...found, reason });
      continue;
    }
    // without a `Tier:` line the loop implements with `standard`
    const tier = issueTier(item.body).tier ?? 'standard';
    return {
      result: 'pass',
      reason: `${found.repo}#${found.number} is next below ${ref}`,
      evidence: { issue: { ...found, tier } },
    };
  }
  return {
    result: 'pass',
    reason: waiting.length
      ? `nothing below ${ref} is ready: ${waiting.length} held`
      : `no open PBI or Bug below ${ref}`,
    evidence: { issue: null, waiting },
  };
}

/** `deliver` of the project config of the checkout, if any. */
function configuredDeliver(cwd: string): { tracker?: string; requireReady?: boolean } {
  try {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return readProjectConfig(root).deliver ?? {};
  } catch (error) {
    // not a git checkout: no project config; an invalid config is an error
    if (error instanceof ConfigError) throw error;
    return {};
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await gateMain(async (args) => {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        repo: { type: 'string' },
        tracker: { type: 'string' },
        'trust-authors': { type: 'boolean', default: false },
        'ignore-blockers': { type: 'boolean', default: false },
      },
    });
    const [ref, ...rest] = positionals;
    if (!ref || rest.length > 0)
      throw new UsageError('give exactly one issue number or milestone title');
    const cwd = process.cwd();
    const deliver = configuredDeliver(cwd);
    const skippedWaits = new Set<string>();
    const log = (text: string): void => console.error(text);
    const tracker = await loadTracker(values.tracker ?? deliver.tracker ?? 'github', {
      cwd,
      repo: values.repo,
      // reading the next issue touches no branch
      base: 'release/next',
      selection: {},
      trustAuthors: values['trust-authors'],
      ignoreBlockers: values['ignore-blockers'],
      skippedWaits,
      requireReady: deliver.requireReady === true,
      log,
    });
    return nextIssue({
      tracker,
      ref,
      ignoreBlockers: values['ignore-blockers'],
      // a `Requires:` line of the Feature is also warned about by the tracker
      log: (text) => {
        if (!skippedWaits.has(text)) log(text);
        skippedWaits.add(text);
      },
    });
  });
}
