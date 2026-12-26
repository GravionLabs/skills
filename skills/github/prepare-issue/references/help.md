# /prepare-issue

Writes an issue that the flow of a kind of work can work on, shows it and creates it after your yes.

## Usage

```text
/prepare-issue <docs|bug|risky|research|review> <request>
/prepare-issue <request>
/prepare-issue help
```

## Arguments and flags

- `docs`: plain documentation only (`flow:docs`); not for `AGENTS.md`, `CLAUDE.md`, `SKILL.md`, `docs/adr/`, `.agents/`, `.claude/`, `.github/`, `prompts/`
- `bug`: a defect with a reproduction (`flow:bug`)
- `risky`: a change a person approves before the merge (`flow:risky`)
- `research`: a question answered by a report, with a limit of cost (`flow:research`)
- `review`: the review of an application, with a limit of cost (`flow:review`); offers checklists for security, accessibility, performance and architecture, as far as they fit the tech stack
- `<request>`: what you want; without a kind it is taken from the request when clear, else asked
- A security flaw in a public repository gets no issue: open a private security advisory
- `help` (also `--help`, `-h`): print this file

## Examples

```text
/prepare-issue docs the quick start misses the Windows install
/prepare-issue bug the export drops the last row
/prepare-issue research which queue library fits our worker
/prepare-issue review the admin app, login and billing only
```

## Config

None.

## See also

- `github-issue`, `grill-me`, `planner`
