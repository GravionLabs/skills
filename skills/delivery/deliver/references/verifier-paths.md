# Verifier paths

Files that decide whether a change passes. Default: `verifier-paths.json` of the skill (the gate `check-changed.*`, ratchet scripts, ast-grep, linter, secret-scan and test runner configs, `tsconfig*.json`). The baseline files of `ratchet` are not in it: #1646 judges them mechanically.

- `deliver.verifierPaths` of the project config replaces the list. It is read at the merge base, as `protectedPaths`. Entries match as protected paths do (`dir/` at the root, else a file name anywhere), plus `*` inside a file name.
- A diff that touches one (also the old name of a rename) is reviewed on `strong` whatever the risk says: `reviewFloor` names the files in its reason. It is never a hand-over.
- The brief of the review lists the files and asks whether the change weakens a check.
- The executor posts one comment with the marker `<!-- deliver:verifier-files -->` (`commentOnce`), also after a fix round or a resume.
- An invalid list fails closed: `strong`.
