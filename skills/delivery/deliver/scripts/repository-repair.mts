// The repair phase of the run of one repository (run-repository.mts, #1503): before new issues, the loop's own open
// pull requests into the base that are red, conflicting or set aside (`agent:handover`) are driven through the leaf
// flow again, each with the budget of this run (2 fix rounds, 3 update rounds). `--repair` runs only this phase.
import { stageOf } from './stage.mts';
import { firstLine } from './repository-common.mts';
import { type LeafSetup, driveItem } from './repository-drive.mts';
import type { RepositoryRun } from './repository-run.mts';
import type { Item, Pull } from './tracker.mts';

/** Hand-over kinds (`reasonKind`) of a rule: a person acts, the loop does not repair them. */
const OWNER_KINDS = new Set(['protected-paths', 'more-pulls']);

/** Why a pull request needs repair: its gate or the stage label; `undefined` for one that is fine. */
function needsRepair(r: RepositoryRun, item: Item, pull: Pull): string | undefined {
  const gate = r.tracker.gate(pull);
  if (gate.state === 'red') return 'red';
  if (gate.state === 'conflict') return 'conflict';
  if (gate.state === 'merged' || gate.state === 'closed' || gate.state === 'queued')
    return undefined;
  return stageOf(item.labels) ? 'set aside' : undefined;
}

/**
 * Repairs what the earlier runs left open. A pull request with a commit of another author or an issue that waits for
 * a decision is listed, not repaired; one handed over by rule (protected path, more than one pull request) is listed too.
 * Up to `slots.limit` pull requests at once. A failing read of one pull request is logged and skips it.
 */
export async function repairPhase(r: RepositoryRun, leaf: LeafSetup): Promise<void> {
  if (!r.tracker.loopPulls || r.options.unit) return;
  let found: ReturnType<NonNullable<typeof r.tracker.loopPulls>>;
  try {
    found = r.tracker.loopPulls();
  } catch (error) {
    r.log(`repair: pull requests not read: ${firstLine(error)}`, 'warn');
    return;
  }
  const work: { item: Item; why: string }[] = [];
  for (const { item, pull, foreign, handed } of found) {
    try {
      const why = needsRepair(r, item, pull);
      if (!why) continue;
      const held = item.labels.includes('needs-decision')
        ? 'needs-decision'
        : handed && OWNER_KINDS.has(handed)
          ? `handed over: ${handed}`
          : undefined;
      if (foreign || held) {
        const note = foreign ? 'has commits of someone else' : held;
        r.log(`repair: #${item.id} ${why}, not repaired: ${note}, ${pull.url}`, 'warn');
        r.needsYou.push(`#${item.id} ${why}, not repaired (${note}), ${pull.url}`);
        continue;
      }
      work.push({ item, why });
    } catch (error) {
      r.log(`repair: #${item.id} not read: ${firstLine(error)}`, 'warn');
    }
  }
  if (work.length === 0) return;
  r.total += work.length;
  r.log(`repair: ${work.map(({ item, why }) => `#${item.id} (${why})`).join(', ')}`, 'info');
  const queue = [...work];
  const lane = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (r.signal.stopped || r.harnessDead) return;
      r.log(`#${next.item.id} repair: ${next.item.title}`, 'info');
      r.emit('task.started', {
        task: `issue-${next.item.id}`,
        subject: r.tracker.itemSubject(next.item),
      });
      await driveItem(r, leaf, next.item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(r.slots.limit, work.length) }, lane));
}
