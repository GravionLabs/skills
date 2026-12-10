# Mode `create`

## Interview the repository

Answer from the code (manifests, scripts, `AGENTS.md`, README, CI workflows, compose and AppHost files, test configs):

| Question                   | Look for                                                                                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface                    | web UI, HTTP API, CLI, TUI, desktop, library with a sample host                                                                                             |
| How it runs                | the start command, ports, services it needs, seed data, test accounts, env variables                                                                        |
| What can drive it          | existing harnesses first: Playwright, Cypress, an API test client, a CLI test helper. Only then what the surface needs (`curl`, a browser tool of the host) |
| What evidence exists       | screenshots, traces, response bodies, logs, exit codes, database rows                                                                                       |
| Two instances side by side | configurable port, data directory, database name, container project name                                                                                    |

- Ask the user only what the code cannot answer (a credential, which of two apps, an external service without a local stand-in). One message, all questions.
- Add no new harness or dependency without asking. Do not build a browser or PTY harness.
- More than one app and none named: ask which one; `<app>` is its kebab-case name.

## Write

- Target: `.agents/skills/verify-<app>/`. If `git check-ignore -q` matches it, add an exception to `.gitignore`: the skill is committed.
- Link, from the repository root (not needed when `.claude/skills` already is a link to `.agents/skills`):

  ```powershell
  New-Item -ItemType Directory -Force .claude/skills | Out-Null
  New-Item -ItemType SymbolicLink -Path .claude/skills/verify-<app> -Target ../../.agents/skills/verify-<app>
  ```

- The frontmatter keeps `name` and `description` only, and the description names the app and says when to use the skill. No `disable-model-invocation`: other agents load it by themselves.
- Pick features a user would name ("sign in", "create an order"), not modules. `## Source` lists the paths or globs of that feature's code, checked to exist.
- Write real commands and selectors found in the repository, never guessed ones.

## Rules of the generated skill

- Every shell block is PowerShell and runs on its own: no variable of an earlier block. State (process id, port) goes into a file of the run folder.
- Cleanup never kills by process name: it stops only what Launch started, by process id, container id or compose project name.
- Evidence goes to a folder that Cleanup does not remove, and no secret, token or personal data goes into it.
- Doctor changes nothing and fails with a non-zero exit when the app is not healthy.
- Drive uses the app as a user does; it does not call internal functions or edit the database to fake a result.
- Two instances cannot run side by side: Launch refuses when the state file of a run exists.

## Proof run

1. Run the blocks of the generated `SKILL.md` as written, not from memory: Launch, Doctor, the `## Driving it` of one mapped feature, Evidence, Cleanup.
2. A block fails: fix the skill (not the app), run Cleanup, run `Test-VerifySkill.ps1` again and start over from Launch. A fault of the app itself is reported to the user, not worked around.
3. Once Launch ran, Cleanup runs, also after a failure.
4. After Cleanup: list the evidence files and open at least one. Gone or empty: the proof run failed.
5. Something outside the repository is missing (credential, tool, service): stop, report the skill as `draft` with the step and the cause. Never report a skill that was not run as proven.
