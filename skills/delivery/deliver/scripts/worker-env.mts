// What no session of the loop gets of the loop's own environment: the way to mint a token of a GitHub App. A session
// that could mint one could write as the App.
export const HIDDEN_ENV = [
  'DELIVER_SESSION_TOKEN',
  'DELIVER_APP_ID',
  'DELIVER_APP_KEY_FILE',
  'DELIVER_APP_KEY_COMMAND',
  'DELIVER_APP_API_URL',
] as const;

/** A copy of `env` without the variables of `HIDDEN_ENV`. */
export function withoutHidden(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const copy = { ...env };
  for (const name of HIDDEN_ENV) delete copy[name];
  return copy;
}
