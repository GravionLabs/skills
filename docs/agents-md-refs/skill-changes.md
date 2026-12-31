# Adding or changing a skill

Read before adding, changing, renaming or removing a skill or a group. The rules for the shape of a skill are in `skills/skill-tooling/skill-write/references/skill-writing-rules.md`: read them too.

## Steps

1. Use the `skill-write` skill (or copy its `assets/skill-template-optimized.md`) under `skills/<group>/<name>/`.
2. Update the group `description` in `.claude-plugin/marketplace.json` if the scope changed.
3. Update the table in README.md, and the file of the group in `docs/agents-md-refs/` when what binds several skills changed.

## Rules of this repository

- Scripts are PowerShell 7+ and are invoked as `pwsh scripts/<Name>.ps1`; TypeScript scripts (`.mts`) run with `node`.
- Every language group provides `<lang>-implementation` (conventions + `## Review rules`) and `<lang>-test`.
- There is no manifest per group and no version in any file of a skill: a release is a git tag.

## See also

- `site/concepts/skill-frontmatter.md`: why the frontmatter is restricted
- `CONTRIBUTING.md` `## Public surface and renames`: what a rename or removal needs
