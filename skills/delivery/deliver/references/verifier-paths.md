# Verifier paths

Files that decide whether a change passes. Default: `verifier-paths.json` of the skill (the gate `check-changed.*`, ratchet scripts, ast-grep, linter, secret-scan and test runner configs, `tsconfig*.json`). Baseline files are not in it: they count only when added or raised (below).

- `deliver.verifierPaths` of the project config replaces the list. It is read at the merge base, as `protectedPaths`. Entries match as protected paths do (`dir/` at the root, else a file name anywhere), plus `*` inside a file name.
- A diff that touches one (also the old name of a rename) is reviewed on `strong` whatever the risk says: `reviewFloor` names the files in its reason. It is never a hand-over.
- The brief of the review lists the files and asks whether the change weakens a check.
- The executor posts one comment with the marker `<!-- deliver:verifier-files -->` (`commentOnce`), also after a fix round or a resume.
- An invalid list fails closed: `strong`.

## Workflow and code-owner files

A workflow runs with the repository's secrets and `GITHUB_TOKEN`. Fixed list: `high-risk-paths.json` of the skill (`.github/workflows/`, `.github/actions/`, `CODEOWNERS`); no project config shortens it (#1757).

- A diff that adds, changes, deletes or renames such a file (also the old name of a rename) is risk `high` whatever `## Risk` states (`judgeRisk` with the changed files): the review runs on `strong`, a configured [second review](second-review.md) runs, and the merge is commented as a high-risk merge. A pull request without a level still goes to the owner.
- `reviewFloor` names the files too, whatever `deliver.protectedPaths` says.
- On GitHub a loop repository also carries `.github/CODEOWNERS` with the owner on `/.github/workflows/`, `/.github/actions/` and `/.github/CODEOWNERS`, and "Require review from Code Owners" on `main` (site guide `deliver.md`, "Workflow changes").

## Baseline files

#1646 fails a grown ratchet baseline, but passes a new baseline file and judges no hand-written budget or count. Default list: `baseline-paths.json` of the skill (`*.baseline.json`, `*.baseline.txt`, `*-baseline.json`, `budget.json`, `scripts/ratchets/baselines/`).

- `deliver.baselinePaths` of the project config replaces the list; read at the merge base, entries match as verifier paths do.
- A diff that adds such a file, or raises it against the merge base, is reviewed on `strong`: `reviewFloor` names the files. A raise is a higher number, a new key, element or line, or any other changed value; a key under a renamed path counts as its old key.
- Removed entries, lower counts and a deleted file keep the tier of the risk.
- A file that cannot be parsed, and an invalid list, fail closed: `strong`.
- The brief of the review lists the files and asks whether the change accepts new violations.
