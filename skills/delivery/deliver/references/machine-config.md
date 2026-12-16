# Machine config

`$XDG_CONFIG_HOME/gravionlabs/deliver.json` (`~/.config/…` without it, `%APPDATA%\…` on Windows). No file: no error; invalid JSON or an unknown key: exit 64 naming file and key. Read by `scripts/machine-config.mts`.

- `sessions`: the sessions at once of every loop of the machine ([loop](loop.md), default 4); `machineSessions` is read as its old name.
- `maxLoad`, `workerEnv` and `app` belonged to the old loop: known and ignored.
