// deliver: a base without required checks starts a run only with the flag or `deliver.noChecks`, and a failed read of
// the required checks is no "none required" (#1645).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fixture, loop, repo } from './deliver/run-loop';

fixture();

afterEach(() => rmSync(path.join(repo, '.agents'), { recursive: true, force: true }));

describe('deliver loop: no required checks', () => {
  it('starts on a base without required checks when the config says the repository has no CI', async () => {
    mkdirSync(path.join(repo, '.agents'), { recursive: true });
    writeFileSync(
      path.join(repo, '.agents/config.json'),
      JSON.stringify({ deliver: { noChecks: true } }),
    );
    const out = await loop({ items: [{ id: 72, title: '[PBI] feat: no ci' }], required: [] });
    expect(out.status).toBe(0);
    expect(out.stderr).not.toContain('ignored');
    expect(out.merges).toHaveLength(1);
  });

  it('ends the start when the required checks cannot be read', async () => {
    const out = await loop({ items: [{ id: 73, title: '[PBI] feat: x' }], required: 'throw' });
    expect(out.status).toBe(3);
    expect(out.stderr).toContain(
      'the required checks of main in fake/repo are not readable: HTTP 502',
    );
    expect(out.sessions).toEqual([]);
  });
});
