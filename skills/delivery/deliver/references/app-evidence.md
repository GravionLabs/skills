# App evidence

For a repository with a skill `.agents/skills/verify-<app>/`. Run it after the gate is green and the change is committed.

1. Find the touched features:

   ```powershell
   pwsh <app-verification-dir>/scripts/Get-TouchedFeatures.ps1 -Path .agents/skills/verify-<app> -Files (git diff --name-only origin/<base>...HEAD)
   ```

   `[]`: nothing changes, no drive and no line in the pull request.

2. Drive each printed feature once, following that verify skill: launch, doctor, drive (the feature's file), evidence, cleanup. Cleanup runs also after a failure.
3. A drive that fails because of your change: fix it and run the gate and the drive again.
4. Add one line per feature to the proof, with the result and the evidence path (`github-pull-request` `references/risk-and-proof.md`).
5. A feature that cannot be driven (a broken verify skill, a missing tool or service) is stated as `not verified: <reason>`, never left out. Do not repair the verify skill (`/app-verification maintain` does) and do not block the pull request on it.
