import { describe, expect, it } from 'vitest';
import { workerEnv } from '../../../skills/delivery/deliver/scripts/worker-env.mts';
import { unknownConfigKeys } from '../../../skills/delivery/deliver/scripts/legacy.mts';

// deliver.workerEnv (#1441): variables every worker session gets; the ones that change the gates are refused.
describe('deliver.workerEnv', () => {
  it('returns the variables, nothing when the key is absent', () => {
    expect(workerEnv(undefined)).toEqual({});
    expect(workerEnv({})).toEqual({});
    expect(workerEnv({ workerEnv: { RUSTC_WRAPPER: 'sccache' } })).toEqual({
      RUSTC_WRAPPER: 'sccache',
    });
  });

  it.each(['DELIVER_RUN', 'GH_TOKEN', 'GITHUB_TOKEN', 'gh_host', 'DELIVER_REVIEW_FILE'])(
    'refuses %s with a usage error',
    (name) => {
      expect(() => workerEnv({ workerEnv: { [name]: 'x' } })).toThrow(/refused/);
    },
  );

  it('refuses a value that is no object of strings', () => {
    expect(() => workerEnv({ workerEnv: ['A'] })).toThrow(/object/);
    expect(() => workerEnv({ workerEnv: { A: 1 } })).toThrow(/string/);
    expect(() => workerEnv({ workerEnv: { 'A B': 'x' } })).toThrow(/variable name/);
  });

  it('is a known key of deliver', () => {
    expect(unknownConfigKeys({ workerEnv: {} })).toBeUndefined();
  });
});
