# Skills

- A script of a skill is PowerShell 7+ (`pwsh scripts/<Name>.ps1`) or `.mts` run with `node`. A `.mts` imports only `node:` modules and files of its skill: an installed skill has no `node_modules`.
- A key of `.agents/config.json`, those under `models` included, stands in the script that reads it, in `shared/implementation/schema/config.schema.json` and in `site/usage/project-config.md`: change all three.
- The two cases in which a design finding blocks stand in `shared/code-review/references/design-findings.md` and, in short, in `delivery/deliver/scripts/loop/review-brief.mts`: change both.
- A finding of a skills.sh audit (Snyk, Socket, Agent Trust Hub) is accepted when it names what the skill is for: it changes configuration or GitHub state, installs tools, reads text of GitHub as data, or uses `GravionLabs/ci@v<major>`. Do not change the skill for it.
