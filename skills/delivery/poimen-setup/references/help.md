# /poimen-setup

## Usage

```
/poimen-setup
/poimen-setup help
```

Adds what the GravionLabs skills need to your poimen settings, `~/.config/poimen/config.json` on macOS, Linux and Windows. It shows the changes first and writes them after your confirmation. Needs poimen 0.84.0 or newer on `PATH`.

- `runners`: the entry `deliver-loop`, for issues and milestones.
- `github.leadingLabels`: the levels `objective` (first) and `pbi` (after `feature`).
- `runs.needsYouLabels`: `interactive` and `release-test`.

Your own entries, all other settings and the comments of the file stay. An entry `deliver-loop` of your own is replaced only after a separate question. A second run changes nothing.

## Arguments and flags

None. The script behind it takes `--apply` (write) and `--replace-runner` (with `--apply`: replace an own `deliver-loop` entry).

## Examples

```
/poimen-setup
/poimen-setup help
node scripts/setup.mts
```

The last one, in the skill directory, is the dry run without an agent.

## Config

None in `.agents/config.json`.

## See also

- poimen settings: https://gravionlabs.github.io/poimen/guide/settings#runners
- `/skills-manage delivery` installs the command `deliver-loop`
