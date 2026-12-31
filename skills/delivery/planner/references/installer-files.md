# Skill installer files

A PBI that installs, updates or syncs skills (`skills-manage`, `npx skills add` or `update`) also changes what the installer writes. List these in its `files`, or they stay stale:

- `skills-lock.json`
- `.claude/skills/<name>` (the link, a copy on Windows) and `.agents/skills/<name>/` per installed or removed skill; `.claude/skills/*` when the names are not known yet

Leave out a path the repository ignores (`git check-ignore <path>`): it is local install state and in no pull request.
