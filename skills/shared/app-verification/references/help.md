# /app-verification

Generate a `verify-<app>` skill for the app of this repository and prove it once.

## Usage

`/app-verification create [<app or directory>]`

## Arguments and flags

- `create`: write the skill, its feature map and the `.claude/skills/` link, check it and run it once.
- `<app or directory>`: which app, when the repository has more than one.
- `help`, `--help`, `-h`: this text.

## Examples

- `/app-verification create`
- `/app-verification create web`
- `/app-verification create apps/api`

## Config

None.

## See also

- `implementation`: tests and the gate; `verify-<app>` proves the behavior in the running app.
