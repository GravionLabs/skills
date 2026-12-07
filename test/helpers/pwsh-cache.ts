import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// setupFiles (#56): every pwsh a test starts inherits XDG_CACHE_HOME, so the pwsh processes of one worker slot (one test file
// at a time) share a cache directory and no two parallel test files touch the same startup profile (see pwsh-cache-global.ts).
const root = process.env.VITEST_PWSH_CACHE_ROOT;
if (root) {
  const dir = path.join(root, `slot-${process.env.VITEST_POOL_ID ?? '0'}`);
  fs.mkdirSync(dir, { recursive: true });
  process.env.XDG_CACHE_HOME = dir;
}

// #1078: writers default to the per-user events directory and prune it; no test may reach the real one
const state = path.join(root ?? os.tmpdir(), `state-${process.env.VITEST_POOL_ID ?? '0'}`);
delete process.env.AGENT_EVENTS_DIR;
process.env.XDG_STATE_HOME = state;
process.env.LOCALAPPDATA = state;

// #1552: the loop reads the GitHub App from the environment, else from the machine config (`deliver.json`) below
// XDG_CONFIG_HOME; no test may use the owner's (a case that needs an app sets its own). gh keeps its login directory.
for (const name of [
  'DELIVER_APP_ID',
  'DELIVER_APP_KEY_FILE',
  'DELIVER_APP_KEY_COMMAND',
  'DELIVER_SESSION_TOKEN',
])
  delete process.env[name];
process.env.GH_CONFIG_DIR ??= path.join(
  process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'),
  'gh',
);
process.env.XDG_CONFIG_HOME = path.join(state, 'config');

// #1554: a loop case never starts the machine's sccache server
process.env.DELIVER_BUILD_CACHE = 'off';
