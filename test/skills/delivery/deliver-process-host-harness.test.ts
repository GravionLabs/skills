// deliver: the process host starts a reviewer on the harness its start action names (`models.secondReview`, #1586).
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { STAGE_TIMEOUT_S } from '../../../skills/delivery/deliver/scripts/leaf.mts';
import { processHost } from '../../../skills/delivery/deliver/scripts/process-host.mts';
import { fixture, repo, root } from './deliver/run-loop';

fixture();

describe('the process host', () => {
  it('hands the harness of a start to the command and the session', async () => {
    const seen: { harness?: string; asked?: string }[] = [];
    const host = processHost({
      root: repo,
      runDir: path.join(root, 'host-harness-run'),
      command: ({ harness }) => {
        seen.push({ harness });
        return [process.execPath, '-e', ''];
      },
      session: (_role, harness) => {
        seen.push({ asked: harness });
        return { harness: harness ?? 'claude' };
      },
      prompt: () => '/deliver-review 5',
      env: async () => ({ ...process.env }),
      acquire: async () => () => {},
      stopped: () => false,
      enlist: () => () => {},
      sessionMs: 10_000,
      graceMs: 50,
      tickMs: 1,
    });
    const started = await host.startWorker({
      role: 'reviewer',
      name: '#5 review 1 second',
      brief: '',
      branch: 'feat/5-five',
      base: 'main',
      model: 'gpt-5.5',
      head: 'HEAD',
      harness: 'copilot',
      env: {},
    });
    expect(started.error).toBeUndefined();
    await host.waitAny([started.handle!], STAGE_TIMEOUT_S);
    expect(seen).toContainEqual({ harness: 'copilot' });
    expect(seen).toContainEqual({ asked: 'copilot' });
  });
});
