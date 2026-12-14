---
template: splash
title: GravionLabs skills
editUrl: false
vpHero:
  name: GravionLabs skills
  text: Agent skills for issue-driven delivery
  tagline: Skills in the agentskills.io format, installed with npx skills, that load unchanged on Claude Code, OpenCode and GitHub Copilot.
hero:
  actions:
    - text: Get started
      link: /quick-start
      variant: primary
    - text: Read the overview
      link: /overview
      variant: minimal
    - text: Browse the skills
      link: /skill-list
      variant: minimal
    - text: View on GitHub
      link: https://github.com/GravionLabs/skills
      variant: minimal
features:
  - title: One skill, three clients
    details: Each SKILL.md follows the agentskills.io format and works on Claude Code, OpenCode and Copilot without changes.
  - title: Install with npx skills
    details: Groups for GitHub, delivery, .NET, TypeScript, Python, Angular, Rust and Go; /skills-manage detects the stack and installs the matching skills.
  - title: Workflows are skills
    details: Issue planning, implementation, review and release are skills that compose; each one owns a workflow and the others delegate to it by name.
  - title: Delivery as a skill
    details: /deliver runs the implementation and review skills in subagents on Claude Code, OpenCode and Copilot CLI; a GitHub ruleset gates the merge.
---
