---
name: skill-write
description: 'Create or edit a SKILL.md that loads unchanged on Copilot, Claude Code and OpenCode. Use when drafting a skill.'
metadata:
  requires: skill-slim
---

Create or edit one skill so that it follows the skill-writing rules.

## Prerequisites

- Skill path, or the domain and name for a new skill
- Read `references/skill-writing-rules.md` and apply it throughout
- For a new skill, start from `assets/skill-template-optimized.md`

Paths to `references/` and `assets/` are relative to this skill's directory.

## Instructions

### 1. Plan and validate

1. Location, name and frontmatter as in the rules; the tests of the repository check them.

### 2. Create and structure

2. Create `SKILL.md` first; add `scripts/`, `references/` or `assets/` only if they reduce repeated context.

### 3. Validate

3. Run `node scripts/check-marketplace.mjs --fix` at the repo root so `.claude-plugin/marketplace.json` and `groups.json` list the skill.

Report: summary, files created or changed, and `skill-audit <skill-path>` to verify.
