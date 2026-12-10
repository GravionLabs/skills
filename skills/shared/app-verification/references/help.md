# /app-verification

Generate a `verify-<app>` skill for the app of this repository and prove it once, or keep it true to the app.

## Usage

`/app-verification create [<app or directory>]`

`/app-verification maintain [<app>]`

## Arguments and flags

- `create`: write the skill, its feature map and the `.claude/skills/` link, check it and run it once.
- `maintain`: read every mapped feature from source, drive it live and correct the skill; ends `clean`, `changed` (one pull request) or `blocked`. Product code is never changed.
- `<app or directory>`: which app, when the repository has more than one.
- `help`, `--help`, `-h`: this text.

## Examples

- `/app-verification create`
- `/app-verification create web`
- `/app-verification create apps/api`
- `/app-verification maintain`
- `/app-verification maintain web`

## Config

None.

## See also

- `implementation`: tests and the gate; `verify-<app>` proves the behavior in the running app.
