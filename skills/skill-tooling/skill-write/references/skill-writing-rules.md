## Skill Writing Rules

Single source of truth for how a skill is shaped. `skill-audit` and `skill-slim` check against this file; do not restate these rules elsewhere.

### Load it when

- A skill is being created, edited, audited or slimmed
- A skill includes CLI examples, command output, or output-format decisions

### Placement and naming

- A skill lives in `skills/<group>/<name>/`: `name` equals the folder and is unique across all groups, and a new group folder needs a plugin with a description in `.claude-plugin/marketplace.json`. `node scripts/check-marketplace.mjs` checks this and names the fix; with `--fix` it writes the skill lists.
- `name`: kebab-case, 1-64 chars, no leading, trailing or consecutive hyphens.

### Frontmatter

Skills must load unchanged on GitHub Copilot, Claude Code and OpenCode: only the keys below are allowed at the top level, custom annotations go under `metadata:`. `test/skills/skill-tooling/frontmatter-convention.test.ts` fails another key, a description over the limit and a missing pair, and names the fix; the reasons are in `site/concepts/skill-frontmatter.md`.

- `name`: required.
- `description`: required, at most 200 characters. Imperative, says what the skill does and when to use it, includes specific trigger keywords, not so broad it fires for unrelated tasks. Modes and flags go in the body or `references/help.md`.
- `license`: optional. SPDX identifier (e.g. `MIT`).
- `metadata`: optional. Map of free-form string annotations (authorship). Hosts ignore them; no nested platform configuration.
- `disable-model-invocation`: optional. `true` only for skills the user always starts (scaffolding, release workflows): the description leaves the model's skill list, `/<name>` still works (Claude Code, VS Code Copilot). Paired with `metadata.opencode/autoinvoke: 'false'`. Never on skills other skills load by name.
- `user-invocable`: optional. `false` hides the skill from the `/` menu while the model may still load it.
- `context` / `agent`: optional. `context: fork` runs the skill in a subagent (Claude Code); `agent` names the agent definition. Only for self-contained skills that return a small result and never ask the user or spawn subagents; the body states the return contract.

**Requirements:** a skill that names a path of another skill lists it in `metadata.requires`, one unquoted comma-separated line (`requires: implementation, lessons`); `test/repo/skill-requires.test.ts` fails a missing one.

### Body

- ≤ 100 lines (enforced by `skill-slim/scripts/Get-SkillReport.ps1 -FailOnOverLimit`); workflow, not long specs
- ≤ 6 000 characters (`overBudget` of the same report; `scripts/ratchets/check-skill-chars-ratchet.mts` holds it)
- Order: one-sentence overview, prerequisites, numbered instructions, gotchas, one-line report format
- Write conditional behavior as `If X → do Y; otherwise do Z`; no equal alternatives without a default
- Shell blocks use ` ```powershell `
- Include a code block only when the agent will copy it verbatim; inline fallbacks ≤ 5 lines, longer ones go in `references/`
- Don't explain what the model already knows (tool basics, generic best practice, flag tables); state repo conventions, contracts and non-obvious gotchas
- No vague advice ("handle errors appropriately"); not tied to one concrete task (hardcoded names, URLs, ids)
- Paths to `scripts/`, `references/` and `assets/` are relative to the skill directory; state that once in the skill. Never rely on `$env:SKILL_DIR`.

### Companion directories

| Content                                  | Location                                                       |
| ---------------------------------------- | -------------------------------------------------------------- |
| Workflow steps the agent follows         | `SKILL.md` body                                                |
| Stable specs, error codes, long tables   | `references/` (conditional load: "If X, read references/Y.md") |
| Templates and output formats > ~20 lines | `assets/` or `templates/` (conditional load)                   |
| Repeatable multi-step commands           | `scripts/` (`.ps1` preferred)                                  |

- Scripts: no interactive prompts, dependencies declared and pinned
- Load references conditionally, never all of them; keep chains one level deep (A → B, never A → B → C)
- Compose, don't duplicate: if two skills share a workflow, one delegates to the other (`implementation` dispatches to `<lang>-implementation` instead of restating each language's conventions)
- No content duplicated between body and references, or between two skills

### Help convention

A user-invoked skill with modes, arguments or flags answers the argument `help` (also `--help`, `-h`) by printing `references/help.md` unchanged and doing nothing else: no tool call besides reading the file, no GitHub or git call.

- `references/help.md` (English, ≤ 60 lines): `# /<skill>`, then `## Usage` (synopsis), `## Arguments and flags`, `## Examples` (3-6), `## Config` (keys of `.agents/config.json`, or "none"), `## See also`
- `SKILL.md` carries exactly one pointer line: `` `help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else. ``
- Every `--flag` of the usage line in `SKILL.md` appears in `help.md`; `test/helpers/skill-help.ts` (`skillHelpProblems`, `expectSkillHelp`) asserts this
