// deliver: a pull request above `deliver.mergeRisk` is handed over instead of merged (#1063).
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

describe('deliver loop: merge risk', () => {
  it('hands a high pull request over by default and goes on with the next issue', async () => {
    const out = await loop({ items: items(901, 902), risks: { 901: 'high', 902: 'low' } });
    expect(out.status).toBe(3);
    expect(out.merges.map((m) => m.pull)).toEqual([1002]);
    expect(out.results[0]).toMatchObject({
      outcome: 'aside',
      risk: 'high',
      reason: 'risk high, merge it yourself',
    });
    expect(out.stages.filter((s) => s.id === 901).at(-1)?.stage).toBe('handover');
    const comment = out.comments.filter((c) => c.id === 901).at(-1);
    expect(comment?.marker).toBe('<!-- deliver-handover: merge-risk abc123 -->');
    expect(comment?.body).toContain('merge it yourself');
    expect(out.stdout).toMatch(/needs you \(1\):\n {2}#901 risk high, https:\S+\n/);
    expect(out.events).toContainEqual(
      expect.objectContaining({ type: 'deliver.handover', reason: 'deliver.merge-risk' }),
    );
  });

  it('waits for the person and lists a pull request they merged no more', async () => {
    const out = await loop(
      {
        items: items(903),
        risks: { 903: 'high' },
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

  it('merges a high pull request when the config allows it', async () => {
    const deliver = { mergeRisk: 'high' };
    config(deliver);
    const out = await loop({
      items: items(904),
      risks: { 904: 'high' },
      projectConfig: { base: JSON.stringify({ deliver }) },
    });
    expect(out.status).toBe(0);
    expect(out.merges).toHaveLength(1);
    expect(out.stdout).toMatch(/needs you \(1\):\n {2}#904 risk high/);
  });

  it('merges medium and low by default', async () => {
    const out = await loop({ items: items(905, 906), risks: { 905: 'medium' } });
    expect(out.status).toBe(0);
    expect(out.merges).toHaveLength(2);
  });

  it.each([
    ['no ## Risk section', 'none'],
    ['an unknown word', 'tiny'],
  ])('hands a pull request with %s over, whatever the merge risk', async (_name, level) => {
    const out = await loop({
      items: items(907),
      risks: { 907: level },
      projectConfig: { base: '{"deliver":{"mergeRisk":"high"}}' },
    });
    expect(out.status).toBe(3);
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toBe(
      'no risk level in ## Risk of the pull request, merge it yourself',
    );
    expect(out.events).toContainEqual(
      expect.objectContaining({ type: 'deliver.handover', reason: 'deliver.merge-risk' }),
    );
  });

  it('reads the level the pull request states now, not one of an earlier run', async () => {
    const scenario = { items: items(909), risks: { 909: 'high' } };
    const first = await loop({ ...scenario, verdicts: ['invalid', 'invalid'] });
    expect(first.results[0]?.reason).toContain('review failed');
    // the pull request says low by now: nothing of the first run holds it
    const out = await loop({ items: items(909), earlierPull: true, risks: { 909: 'low' } });
    expect(out.status).toBe(0);
    expect(out.merges).toHaveLength(1);
  });

  it.each([
    ['the flag', {}, ['--merge-risk', 'none']],
    ['the config', { mergeRisk: 3 }, []],
  ])('exits 2 with a message on an invalid value of %s', async (_name, deliver, args) => {
    config(deliver);
    const out = await loop({ items: items(908) }, { args });
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('--merge-risk (deliver.mergeRisk) is one of low, medium, high');
    expect(out.sessions).toEqual([]);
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
