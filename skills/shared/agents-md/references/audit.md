# Audit of an existing AGENTS.md

Read the file statement by statement; a line or bullet can hold several. The audit is done by reading, with no classifier script. Give every statement one class.

| Class | The statement                            | What happens to it                                                         |
| :---- | :--------------------------------------- | :------------------------------------------------------------------------- |
| (a)   | restates code, configuration or a script | Removed                                                                    |
| (b)   | is enforced by a check                   | Removed, once the failure message of the check names the limit and the fix |
| (c)   | is enforceable but unchecked             | Stays, and goes into the pull request description as a suggested check     |
| (d)   | is judgment that no check can make       | Stays                                                                      |
| (e)   | tells the state of work                  | Removed, not moved to another file                                         |

Class (e) is what is built so far, what is missing and what is planned (`SKILL.md` `## No state of work`). It wins over (a) to (d); a rule in the same line stays.

## Before removing a statement of class (b)

- Verify that the check exists and fails: break the rule on a fixture or a scratch copy and read the output. A report that only lists a violation and exits 0 enforces nothing.
- The check runs where the change is verified: the gate or CI.
- A message that does not name the limit and the fix is improved first, in the same change.
- A check that covers only part of the statement removes only that part.

## Operational, security and policy rules

Such a rule (never push to a branch, never commit a secret, who approves a release) stays until an enforcing check exists and passes. A planned or suggested check is not enough.

## Fix at the highest level that works

For a recurring mistake, in this order: architecture, types, a lint whose error names the fix, a test, documentation last. No duplicate prose stays beside the check.

Adopted, not verbatim, from `correct` and `no-prose` of pstack (`cursor/plugins`, MIT).

## Result

The pull request description holds a table of each removed statement with its enforcing check or source, and the suggested checks for class (c).
