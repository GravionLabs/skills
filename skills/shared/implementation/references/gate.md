# Gate: `check:changed`

One command checks the change of a branch; CI runs it on the pull request, a session leaves it to CI (`SKILL.md` `## Before commit`). Read this to set up or change a gate. Its name is `check:changed` in every repository; the `gate` key of `.agents/config.json` records the command line (string) or `false` (no gate).

## Three forms

| Form                                 | When                                                                                                                  | What runs                                                                            |
| :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| Session                              | only in the exceptions of `SKILL.md`, once, in the foreground with a timeout                                          | what the change needs here; CI runs the rest                                         |
| Pull request into the release branch | CI, on every push to it                                                                                               | what the change reaches: the changed packages and every package that depends on them |
| Everything                           | after the merge into the release branch and before a release (pull request into `main`, release workflow, manual run) | every check, without a selection                                                     |

## Rules of a selection

A selection that is too narrow skips checks without a sign, so in doubt everything runs. They hold for a selection by package and for every selection in CI. `templates/check-changed.mts` selects by import and is for a session only: a repository that uses it runs everything in CI.

- A path that no rule and no package covers runs everything.
- A missing base (none given, not fetched, no common commit) runs everything.
- A change of the lockfile, of the workflows or of the selection itself (script and rules) runs everything.
- CI takes the selection and its rules from the base commit, so a change cannot narrow its own checks. A base without them runs everything.
- A required check always reports: no `paths:` filter on the workflow and no `if:` that skips the job; a small selection is a short run of the same job.
- The output names what is left out and why, also on success.

## Set up

- TypeScript: copy `templates/check-changed.mts`; its header says where it goes, how it is wired and what it runs and caches.
- pnpm workspace selected by package: copy `templates/check-workspace.mts` and `templates/changed-paths.json`; the header of the script says the same and names its three forms. See "pnpm workspace".
- Other stacks get no script from these skills: a repository script, a `just` recipe or a `cargo` alias named `check:changed` that runs format check, lint, build or type check, tests and the `checks` entries.

## Which template

| Repository                                                                                                                          | Choice                                            |
| :---------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| The whole gate takes a few minutes (about 4 or less)                                                                                | no selection: run everything, it cannot be narrow |
| One package, or a workspace whose tests import the sources they test, run by vitest or jest from the root                           | `templates/check-changed.mts`                     |
| pnpm workspace whose packages have their own `build`, `typecheck` and `test` scripts, use each other's build or the Angular builder | `templates/check-workspace.mts`                   |

`vitest related` follows imports only: it does not find the tests of a package tested through the Angular builder, and it does not follow the dependents of a package.

## pnpm workspace

`check-workspace.mts` maps each changed file to its package and adds every package that depends on it. `pnpm -r` does not run the scripts of the root package: a root `test` or `typecheck` that must run goes into `ALWAYS`.

`changed-paths.json`, beside the script, holds the paths outside the packages; the script describes its entries (`Rule`, `Rules`). A rule without `changes` and `tests` runs nothing for the path: search for readers before you write such a rule.

One limit: an override that points a dependency of an external package to a workspace package is not followed; write a rule or leave that package in every run.

In CI the job checks out with `fetch-depth: 0`, installs, and runs this step; it sets `SELECT` only for a pull request into the release branch and runs on `pull_request`, on `push` to `release/**` and from the release workflow:

```yaml
- name: gate
  env:
    BASE: ${{ github.event.pull_request.base.sha }}
    SELECT: ${{ github.event_name == 'pull_request' && github.base_ref == 'release/next' }}
  run: |
    selector="$RUNNER_TEMP/selector"
    mkdir -p "$selector"
    if [ "$SELECT" = true ] && git archive "$BASE" scripts | tar -x -C "$selector" &&
      [ -f "$selector/scripts/check-workspace.mts" ]; then
      node "$selector/scripts/check-workspace.mts" --base="$BASE"
    else
      node scripts/check-workspace.mts --all
    fi
```
