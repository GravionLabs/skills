---
name: detect-techstack
description: 'Detect the project tech stack and return a JSON report with its language skills. Use before loading language skills.'
---

Run the detection script from the project root and hand the JSON to the caller; load `<lang>-test` and `<lang>-implementation` from its `test` and `implementation` lists.

Return contract: the JSON object below and nothing else — no file listings, no reasoning.

Paths to `scripts/` are relative to this skill's directory.

```powershell
pwsh scripts/Detect-TechStack.ps1 -ProjectRoot .
```

Run it with a shell in the caller's context: a forked read-only subagent does not reliably have one. Output not a JSON object with a `languages` array (empty output, `[]`, prose) → rerun once; still invalid → say so and ask before guessing the stack.

## Output (stdout, exit 0)

```json
{
  "languages": ["ts", "py"],
  "frameworks": ["angular"],
  "packageManager": ["pnpm", "uv"],
  "test": ["ts-test", "ng-test", "py-test"],
  "implementation": ["ts-implementation", "ng-implementation", "py-implementation"],
  "tools": ["vitest", "biome", "pytest"],
  "governance": {
    "configured": true,
    "adrDir": "docs/adr",
    "adrCount": 12,
    "specDir": "docs/specs",
    "specCount": 3,
    "hint": null
  }
}
```

When `governance.hint` is not null, show it to the user as is.

No `pwsh`: say so and point to `check-prerequisites`.

## Gotchas

- Monorepos report several languages (e.g. Angular frontend + .NET backend); load every listed skill.
- A skill named in `test` or `implementation` that is not installed (stacks are installed per project): report "run `/skills-manage <stack>` in this project" (the stack is the prefix of the skill; `dotnet` for `cs`), never fail silently.
