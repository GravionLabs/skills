# Group `skill-tooling`

Skills of the `skill-tooling` group and what each one does. Read before changing a skill of this group.

`skill-write`, `skill-audit`, `skill-slim` (contributor tooling, not in the `all` preset)

A `description` has at most 200 characters (`test/skills/skill-tooling/frontmatter-convention.test.ts`). A `SKILL.md` has at most 100 lines and 6 000 characters (`skill-slim`, `Get-SkillReport.ps1`: `overLimit`, `overBudget`). `scripts/ratchets/check-skill-chars-ratchet.mts` holds the files over the budget against `scripts/ratchets/skill-chars.baseline.json`: none grows, no new one appears, a shrunk one is pruned from the baseline.

A skill that names a path of another skill lists it in `metadata.requires` (`test/repo/skill-requires.test.ts`, `site/concepts/skill-frontmatter.md`).
