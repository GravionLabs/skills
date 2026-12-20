# Skill `github-quota`

Read before changing `skills/github/github-quota/`.

- User-invoked: `/github-quota setup|remove|status [--dir <dir>]`, `/github-quota report [--day <date>]`; macOS, Linux and Windows.
- The skill owns no wrapper, cache, log format or report: they are pinax's (GravionLabs/pinax, `gh-wrapper` and `report` on its site). A change of them is an issue there.
- No scripts: `SKILL.md` has one PowerShell block for all modes. It maps the mode to `pinax setup-wrapper|remove-wrapper|wrapper-status|report`, passes `--dir` or `--day`, returns pinax's exit code, prints the install lines and exits 1 without `pinax`, and after a successful `setup` removes `gh-cache/*.json`, the cache entries of the former wrapper.
- `pinax setup-wrapper` replaces the former wrapper of this skill (and its hand-made predecessor) by their marker lines; an installed old wrapper keeps working until then.
- Guide: `site/guides/github-quota.md`. Tests: `test/skills/github/github-quota-pinax.test.ts` runs the block of `SKILL.md`; its cases with the real `pinax` (report parity on `fixtures/gh-calls-2026-12-19.tsv`, replacing the old wrapper) are skipped when it is not installed, as in CI.
