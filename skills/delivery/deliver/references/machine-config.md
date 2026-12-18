# Machine config

`$XDG_CONFIG_HOME/gravionlabs/deliver.json` (`~/.config/…` without it, `%APPDATA%\…` on Windows). No file: no error; invalid JSON or an unknown key: exit 64 naming file and key. Read by `scripts/machine-config.mts`.

- `sessions`: the sessions at once of every loop of the machine ([loop](loop.md), default 4); `machineSessions` is read as its old name.
- `app`: the GitHub App `{ "appId": …, "keyFile": "~/…" }` (or `keyCommand`) whose installation token the loop and the opt-in `gh` wrapper (`bin/gh`) read with; `DELIVER_APP_*` come first. The wrapper caches tokens in `gh-tokens/<owner>/<repo>.json` (mode 0600) below the state directory ([loop](loop.md)).
- `maxLoad` and `workerEnv` belonged to the old loop: known and ignored.
