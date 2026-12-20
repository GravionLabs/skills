# Machine config

`$XDG_CONFIG_HOME/gravionlabs/deliver.json` (`~/.config/…` without it, `%APPDATA%\…` on Windows). No file: no error; invalid JSON or an unknown key: exit 64 naming file and key. Read by `scripts/machine-config.mts`.

- `sessions`: the sessions at once of every loop of the machine ([loop](loop.md), default 4); `machineSessions` is read as its old name.
- `trustedRepos`: an array of `owner/name` or `owner/*` (case-insensitive) that the loop reads through pinax besides the repositories of the run's owner ([loop](loop.md#reads-from-pinax)); any other value: exit 64. Machine config only: a repository cannot make itself trusted.
- `maxLoad`, `workerEnv` and `app` belonged to the old loop: known and ignored.
