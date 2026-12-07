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

  it('merges the machine config over the repository, the machine wins', () => {
    const machine = { file: '/m/deliver.json', workerEnv: { CARGO_BUILD_JOBS: '4', A: 'machine' } };
    expect(workerEnv({ workerEnv: { A: 'repo', B: 'repo' } }, machine)).toEqual({
      CARGO_BUILD_JOBS: '4',
      A: 'machine',
      B: 'repo',
    });
    expect(workerEnv(undefined, machine)).toEqual({ CARGO_BUILD_JOBS: '4', A: 'machine' });
  });

  it('refuses a name of the machine config and names its file', () => {
    expect(() =>
      workerEnv({}, { file: '/m/deliver.json', workerEnv: { GITHUB_TOKEN: 'x' } }),
    ).toThrow(/\/m\/deliver\.json.*GITHUB_TOKEN.*refused/);
  });

  it('is a known key of deliver', () => {
    expect(unknownConfigKeys({ workerEnv: {} })).toBeUndefined();
  });
});
