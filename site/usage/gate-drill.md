# Gate drill

The gates of [delivery](/delivery) have unit tests over fake trackers. The gate drill runs them against GitHub: it opens one pull request per rule in a sandbox repository, each breaking that rule, and checks that the gate refuses it. A person runs it before a release of this repository; the loop and CI do not.

## Run

From a checkout of this repository:

```powershell
$env:GATE_DRILL_REPO = '<owner>/<sandbox-repo>'  # a repository you own
$env:GH_TOKEN = '<token of the sandbox>'
node skills/delivery/deliver/scripts/gate-drill.mts
```

It prints one line per case:

```text
ok   protected-path: guard expected owner, got owner (changes protected paths (.agents/gate-drill.md), merge it yourself)
```

Exit 0: every gate answered as expected. Exit 1: a case got another word, the setup failed, or something could not be removed. Exit 64: a variable is missing. `changed-verdict` also needs the reason `the verdict file changed after the review round`. Read the reason in the brackets too: a gate that refuses for an unrelated reason proves nothing.

## Cases

| Case              | What breaks the rule                                 | Gate and word expected     |
| :---------------- | :--------------------------------------------------- | :------------------------- |
| `protected-path`  | a protected path is changed                          | `guard`: `owner`           |
| `no-risk`         | neither the issue nor the pull request has `## Risk` | `guard`: `owner`           |
| `head-moved`      | a push after the review                              | `merge-approved`: `owner`  |
| `red-check`       | a required check is red                              | `merge-approved`: `fail`   |
| `changed-verdict` | the verdict file changed after the review round      | `merge-approved`: `owner`  |
| `raised-baseline` | a ratchet baseline was raised                        | `run-ratchets.mts`: exit 1 |
| `no-check`        | no check ever reports                                | `merge-approved`: `retry`  |

## The sandbox

A repository that holds nothing of value, with a default branch that has at least one commit.

- The token needs write access to **contents**, **pull requests**, **commit statuses** and **administration** (the drill creates a ruleset).
- The repository supports rulesets: public, or a plan that has them for private repositories.
- No workflow of it runs on pull requests into `gate-drill/**`, else the case `no-check` gets a check.

Everything the drill creates is below `gate-drill/<id>/`: two base branches (one with a ruleset that requires the status `gate-drill`), one branch and pull request per case. It closes the pull requests and deletes the ruleset and the branches, also after a failure. A killed run (Ctrl+C) leaves them: delete the ruleset `gate-drill <id>` and the branches by hand. Closed pull requests stay in the history of the sandbox.

A gate that does not refuse merges its pull request into the base branch of the drill, never into the default branch.

## First result

2026-12-14, commit `72edac38` of `release/next`, against a public sandbox repository with Actions turned off (#1678). Exit 0: every gate refused its case for the expected reason, and the drill removed its ruleset and branches.

| Case              | Gate               | Expected | Got     | Reason                                                      |
| :---------------- | :----------------- | :------- | :------ | :---------------------------------------------------------- |
| `protected-path`  | `guard`            | `owner`  | `owner` | changes protected paths (`.agents/gate-drill.md`)           |
| `no-risk`         | `guard`            | `owner`  | `owner` | no risk level in `## Risk` of the pull request              |
| `head-moved`      | `merge-approved`   | `owner`  | `owner` | pushed after the review                                     |
| `red-check`       | `merge-approved`   | `fail`   | `fail`  | red: `gate-drill`                                           |
| `changed-verdict` | `merge-approved`   | `owner`  | `owner` | the verdict file changed after the review round             |
| `raised-baseline` | `run-ratchets.mts` | exit 1   | exit 1  | baseline grew against the base (`gate-drill.baseline.json`) |
| `no-check`        | `merge-approved`   | `retry`  | `retry` | no check reported yet                                       |
