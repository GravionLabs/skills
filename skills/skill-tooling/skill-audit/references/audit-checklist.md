## Skill Audit Checklist

Severities only. The rules are in `../../skill-write/references/skill-writing-rules.md`: read that first and check the skill against every rule of each section.

Severity: 🔴 critical (invalid, fails validation) · 🟡 important (reduces reliability or triggering) · 🟢 suggestion.

| Section of the rules  | Severity of a broken rule                                                                           |
| :-------------------- | :-------------------------------------------------------------------------------------------------- |
| Placement and naming  | 🔴                                                                                                  |
| Frontmatter           | 🔴 for what `pnpm test` reports; 🟡 for the rest                                                    |
| Body                  | 🟡; 🟢 for the form of a decision and for a skill tied to one concrete task                         |
| Companion directories | 🟡; 🔴 for an interactive prompt in a script and for an absolute path; 🟢 for unpinned dependencies |

A section without a row: 🟡. Size: `skill-slim` `scripts/Get-SkillReport.ps1` reports it; do not count by hand.
