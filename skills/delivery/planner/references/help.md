# /planner

Plans an issue one level down with blockers and sizes, grills the open decisions, creates the approved issues. `refine <nr>` checks readiness.

## Usage

```text
/planner <nr>
/planner <owner/repo#nr>
/planner <free description>
/planner refine <nr>
/planner refine --check <nr…> --result <file>
/planner help
```

## Arguments and flags

- `<nr>`: issue number to plan; the input level decides the output level:
  - Objective gives Features in the target repositories (each item names its `repo`, same owner)
  - Epic gives Features
  - Feature gives PBIs and a short `## Architecture` section for the Feature
  - PBI or Bug that fits one session: no items (use `refine <nr>`); size L or more than one session: split into sibling PBIs under the same Feature
- `<owner/repo#nr>`: an issue of another repository, e.g. an Objective; the Features are created in their repositories and linked to it as sub-issues
- `<free description>`: internal steps only, no issues are created
- `refine <nr>`: no plan, no new issues except an approved split; checks the issue against the readiness list of its level, adds a missing `Tier:`, `Touches:` or `Design:` line from the code, grills the gaps and updates the body (`## Decisions`); a research or review PBI has a list of its own
- `ready` is set only by your answer: `refine` shows one summary of the leaves that pass (id, title, risk level with its cause) and asks `all`, `these` (ids) or `none`; a chosen leaf gets the ready mark, which any edit of the body voids
- Depth, named in the request: `quick` (~5 key files), `standard` (default), `deep` (call sites, tests, docs of every affected area)
- Interactive session: plan, grill the open decisions round by round (`grill-me`), then you approve granularity, blockers and which items to create (also with zero questions); nothing is created before; the answers go under `## Decisions` of the created issues
- A split of an L-sized PBI is created only after your approval
- Milestones: created PBIs get none (set at merge; a PBI or Bug without a parent issue gets one only when you name it, set with `assign`); for Features created from an Epic or Objective plan you are asked once for a milestone (optional)
- Non-interactive (a workflow subagent): no questions, no issues; the plan with `questions[]` is returned as data; `refine` returns the summary as one `questions[]` entry and sets no label
- `help` (also `--help`, `-h`): print this file

## Examples

```text
/planner 42
/planner GravionLabs/skills#3
/planner refine 42
/planner deep plan for #42
/planner add rate limiting to the gateway
/planner help
```

## Config

- `governance` in `.agents/config.json`: switches on the ADR and spec rules (decision PBI `docs: ADR <topic>` that blocks the implementing item, spec criterion); without it planning is unchanged. See https://gravionlabs.github.io/skills/usage/project-config

## See also

- `grill-me`, `github-issue`, `deliver`
- https://gravionlabs.github.io/skills/usage/governance
