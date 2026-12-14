// The two measured defaults of the loop (#1665, docs/adr/0027-fix-round-cap-and-fast-tier.md): a change of either
// needs a new ADR that supersedes it.
import { describe, expect, it } from 'vitest';
import { FIX_ROUNDS, LIMITS } from '../../../skills/delivery/deliver/scripts/gates/limits.mts';
import {
  DEFAULT_REVIEW_BY_RISK,
  DEFAULT_ROLES,
  resolveModel,
} from '../../../skills/delivery/deliver/scripts/resolve-model.mts';

describe('defaults decided by ADR 0027', () => {
  it('caps the fix rounds of an issue at four', () => {
    expect([FIX_ROUNDS, LIMITS.fix]).toEqual([4, 4]);
  });

  it('reviews on the fast tier for low risk only', () => {
    expect(DEFAULT_ROLES.review).toBe('risk');
    expect(DEFAULT_REVIEW_BY_RISK).toEqual({ low: 'fast', medium: 'standard', high: 'strong' });
    expect(
      ['low', 'medium', 'high'].map(
        (risk) => resolveModel({ role: 'review', risk, harness: 'claude' }).tier,
      ),
    ).toEqual(['fast', 'standard', 'strong']);
  });
});
