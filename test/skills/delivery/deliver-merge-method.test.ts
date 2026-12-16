import { describe, expect, it } from 'vitest';
import { mergeMethodFor } from '../../../skills/delivery/deliver/scripts/loop/github.mts';

describe('merge method per base', () => {
  it.each([
    ['main', 'main', 'merge'],
    ['release/next', 'main', 'squash'],
    ['develop', 'trunk', 'squash'],
  ])('base %s with default %s merges with %s', (base, def, method) => {
    expect(mergeMethodFor(base, def)).toBe(method);
  });
});
