# Risk

Input `risk`: `level` (low|medium|high), `what` could break and for whom, `backout` how to undo it. Body: `Level: <level>. <what>. Backout: <backout>.` Without the input: `Risk: not assessed`.

| Level  | Changes                                                                                                                                                                                                                                                       | Example                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| low    | docs, tests, an internal refactor with tests                                                                                                                                                                                                                  | Clarify the planner skill text                                          |
| medium | a behavior change inside one module, or an additive, backward-compatible change of a public interface                                                                                                                                                         | Add an optional field to a protocol message that old clients ignore     |
| high   | a breaking change of a public interface, a persisted format or a migration, authentication, authorization or security, deleting or overwriting user data, writing outside the repository, a workflow, composite action or `CODEOWNERS` (always `high`, #1757) | Add a persisted file format for the run data: an old reader fails on it |

Backward-compatible: an old reader keeps working and no existing field, command or tool changes meaning. A new optional field, request, command or read-only tool that changes no existing behavior is `medium`; a change that breaks an old client is `high` ([ADR 0021](https://github.com/GravionLabs/skills/blob/main/docs/adr/0021-an-additive-backward-compatible-interface-change-is-medium-risk.md)).

When changes of several levels meet, the highest level wins.
