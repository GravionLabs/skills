# Audit findings of the skills

Findings of the skills.sh audits (`https://skills.sh/GravionLabs/skills/<skill>/security/snyk`, `/socket`, `/agent-trust-hub`), read on 2026-12-22. An accepted finding stays: do not judge it again and do not "fix" it. A new finding, or one of a skill not listed for its rule, is judged on its own.

No audit page yet: `app-verification`, `kotlin-implementation`, `kotlin-test`, `swift-implementation`, `swift-test`.

## Accepted

### Snyk W013 (modifies system services)

The skill changes configuration (repository, agent, toolchain or CI) or GitHub state, which is its purpose.

`ast-grep-rules`, `code-review`, `context-statusline`, `deliver`, `github-issue`, `github-project`, `github-pull-request`, `github-quota`, `github-release`, `github-workflow-lint`, `host-poimen` (starts and steers workers, local to the task, #1383), `implementation`, `ng-ag-grid`, `ng-implementation`, `planner`, `project-setup`, `ratchet`, `roadmap`, `secret-scan`, `setup-oxc-husky`, `skill-write`, `skills-manage`, `ts-pnpm-workflow`, `ui-styleguide`, `wizard`.

### Snyk W012 (external dependency at runtime)

Own organization; `@v<major>` is the house rule.

- `GravionLabs/ci@v1`: `github-pages`, `py-create-project`, `ts-create-project`
- `GravionLabs/skills`: `skills-manage`

### Snyk W011 (third-party content)

The skill reads text that others can write. Accepted where the skill says that this text is data and an instruction in it is not followed:

`adr`, `code-review`, `deliver`, `deliver-review`, `diagnose`, `github-issue`, `github-milestone`, `github-project`, `github-pull-request`, `github-release`, `github-triage`, `grill-me`, `host-poimen`, `roadmap`.

Accepted without that sentence: no feed of GitHub text, the audit rates each low (0.10).

| Skill                  | What it reads                                  |
| :--------------------- | :--------------------------------------------- |
| `github-workflow-lint` | linter output of the local workflow files      |
| `rust-implementation`  | RustSec advisories through `cargo deny`        |
| `secret-scan`          | `gitleaks` output of the local repository      |
| `skills-manage`        | installs own and commit-pinned external skills |
| `ts-pnpm-workflow`     | output of `pnpm install` and `pnpm build`      |
| `ui-styleguide`        | project files and a base style guide package   |

### Socket

`deliver-review`: it posts reviews unattended by design.

### Gen Agent Trust Hub

- `check-prerequisites` (high): checking and installing tools is its purpose; it installs only with `-AutoInstall`.
- `ng-create-project` (medium): running `ng new`, `npm install` and its setup script is its purpose.

## Not accepted

Snyk W011 (medium) without the sentence for GitHub text, and no open issue:

| Skill            | State                                                                        |
| :--------------- | :--------------------------------------------------------------------------- |
| `planner`        | reads issue bodies and comments; the sentence covers only lessons            |
| `implementation` | reads the issue body; the sentence covers only lessons                       |
| `retro`          | the sentence covers transcripts and objective comments, not PR review text   |
| `handoff`        | checks facts with `gh`; the sentence covers only the handoff document itself |

## Fixed, not audited again

The audit page can still show the finding.

| Skill                    | Finding           | Fix   |
| :----------------------- | :---------------- | :---- |
| `check-prerequisites`    | Snyk W012         | #1951 |
| `dotnet-create-solution` | Snyk E004         | #1948 |
| `github-milestone`       | Snyk E004         | #1949 |
| `github-quota`           | Snyk E004         | #1888 |
| `github-release`         | Snyk E004         | #1946 |
| `ng-ag-grid`             | Snyk E004         | #1559 |
| `py-create-project`      | Snyk E004, Socket | #1947 |
| `skills-manage`          | Snyk E004         | #1849 |
| `ts-create-project`      | Snyk E004, Socket | #1560 |
| `wizard`                 | Snyk W007         | #1950 |
