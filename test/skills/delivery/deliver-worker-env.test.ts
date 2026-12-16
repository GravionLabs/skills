import { describe, expect, it } from 'vitest';
import { HIDDEN_ENV, withoutHidden } from '../../../skills/delivery/deliver/scripts/worker-env.mts';

describe('the environment of a session', () => {
  it('holds none of the hidden variables and keeps the others', () => {
    const env = Object.fromEntries(HIDDEN_ENV.map((name) => [name, 'secret']));
    expect(withoutHidden({ ...env, PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });

  it('leaves the given environment as it is', () => {
    const env = { DELIVER_APP_ID: '1' };
    withoutHidden(env);
    expect(env).toEqual({ DELIVER_APP_ID: '1' });
  });
});
