// deliver: the risk level of a pull request hands nothing over; a pull request without one is handed over (#1459).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fixture, loop, repo } from './deliver/run-loop';

fixture();

const config = (deliver: object) => {
  mkdirSync(path.join(repo, '.agents'), { recursive: true });
  writeFileSync(path.join(repo, '.agents/config.json'), JSON.stringify({ deliver }));
};
afterEach(() => rmSync(path.join(repo, '.agents'), { recursive: true, force: true }));

const items = (...ids: number[]) => ids.map((id) => ({ id, title: '[PBI] feat: risky' }));

describe('deliver loop: risk level', () => {
  it('merges every level: the level hands nothing over (#1459)', async () => {
    const out = await loop({
      items: items(901, 902, 905),
      risks: { 901: 'high', 902: 'low', 905: 'medium' },
    });
    expect(out.status).toBe(0);
    expect(out.merges).toHaveLength(3);
    expect(out.stdout).toMatch(/needs you \(1\):\n {2}#901 risk high/);
  });

  it('ignores a deliver.mergeRisk of the config and refuses --merge-risk', async () => {
    config({ mergeRisk: 'low' });
    const kept = await loop({ items: items(904), risks: { 904: 'medium' } });
    expect(kept.status).toBe(0);
    expect(kept.merges).toHaveLength(1);
    const out = await loop({ items: items(908) }, { args: ['--merge-risk', 'high'] });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("Unknown option '--merge-risk'");
    expect(out.sessions).toEqual([]);
  });

  it.each([
    ['no ## Risk section', 'none'],
    ['an unknown word', 'tiny'],
  ])('hands a pull request with %s over', async (_name, level) => {
    const out = await loop({ items: items(907), risks: { 907: level } });
    expect(out.status).toBe(3);
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toBe(
      'no risk level in ## Risk of the pull request, merge it yourself',
    );
    expect(out.stages.filter((s) => s.id === 907).at(-1)?.stage).toBe('handover');
    expect(out.comments.filter((c) => c.id === 907).at(-1)?.marker).toBe(
      '<!-- deliver-handover: merge-risk abc123 -->',
    );
    expect(out.events).toContainEqual(
      expect.objectContaining({ type: 'deliver.handover', reason: 'deliver.merge-risk' }),
    );
  });

  it('waits for the person and lists a pull request they merged no more', async () => {
    const out = await loop(
      {
        items: items(903),
        risks: { 903: 'none' },
        // the merge gate of the loop, then the wait: merged by a person
        gates: [{ state: 'ready', reported: true, head: 'abc123' }, { state: 'merged' }],
      },
      { args: ['--handover-minutes', '5'] },
    );
    expect(out.status).toBe(0);
    expect(out.merges).toEqual([]);
    expect(out.stdout).toContain('waiting for handed-over pull requests');
    expect(out.stdout).toContain('needs you (0):');
  });

  it('reads the level the pull request states now, not one of an earlier run', async () => {
    const scenario = { items: items(909), risks: { 909: 'none' } };
    const first = await loop({ ...scenario, verdicts: ['invalid', 'invalid'] });
    expect(first.results[0]?.reason).toContain('review failed');
    // the pull request states a level by now: nothing of the first run holds it
    const out = await loop({ items: items(909), earlierPull: true, risks: { 909: 'low' } });
    expect(out.status).toBe(0);
    expect(out.merges).toHaveLength(1);
  });

  // deliver.workerEnv (#1441)
  it('gives every session the variables of deliver.workerEnv', async () => {
    config({ workerEnv: { WORKER_PROBE: 'warm' } });
    const out = await loop({ items: items(910), risks: { 910: 'low' } });
    expect(out.status).toBe(0);
    expect(out.sessions.length).toBeGreaterThan(0);
    expect(out.sessions.every((s) => (s as { workerProbe?: string }).workerProbe === 'warm')).toBe(
      true,
    );
  });

  it('exits 64 before any session when deliver.workerEnv names a gate variable', async () => {
    config({ workerEnv: { GITHUB_TOKEN: 'x' } });
    const out = await loop({ items: items(911) });
    expect(out.status).toBe(64);
    expect(out.stderr).toContain('GITHUB_TOKEN is refused');
    expect(out.sessions).toEqual([]);
  });
});
