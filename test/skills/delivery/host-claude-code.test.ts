import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const delivery = path.resolve(import.meta.dirname, '../../../skills/delivery');
const skill = readFileSync(path.join(delivery, 'host-claude-code/SKILL.md'), 'utf8').replaceAll(
  '\r\n',
  '\n',
);

describe('host-claude-code', () => {
  it.each(['isolation', 'worktree', 'run_in_background', 'SendMessage'])('names %s', (name) => {
    expect(skill).toContain(name);
  });

  it('links the verb contract', () => {
    expect(skill).toContain('](../deliver/references/host-verbs.md)');
  });

  it('says how an isolated worker writes into the checkout of the lead', () => {
    expect(skill).toMatch(/isolated agent cannot write into the lead's checkout.*one plain `mv`/);
  });

  it('says what the worktree guard refuses and where an isolated lead writes its results', () => {
    expect(skill).toMatch(/heredocs.*`git -C`.*file tool and plain separate commands/);
    expect(skill).toMatch(
      /scratchpad directory\): a lead that is isolated itself puts its `--result` files there/,
    );
  });

  it('passes the model of the resolver to every start', () => {
    expect(skill).toContain('resolve-model.mts <role>');
  });
});
