import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Structure only (docs/agents-md-refs/tests.md): the scripts the adapter names exist, no wording.
const delivery = path.resolve(import.meta.dirname, '../../../skills/delivery');
const skill = readFileSync(path.join(delivery, 'host-poimen/SKILL.md'), 'utf8');

describe('host-poimen', () => {
  it('names scripts of deliver that exist', () => {
    const named = [...skill.matchAll(/<deliver-skill-dir>\/(scripts\/[\w./-]+\.mts)/g)].map(
      (m) => m[1]!,
    );
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((file) => !existsSync(path.join(delivery, 'deliver', file)))).toEqual([]);
  });
});
