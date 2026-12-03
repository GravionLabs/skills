# ADR 0021: An additive, backward-compatible interface change is medium risk

- Status: Accepted
- Date: 2026-12-03
- Issues: #1419 (Feature #1418)
- Amends: [ADR 0020](0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md): the risk table of the expected risk and of the pull request

## Context

The risk tables of `planner` (`references/risk.md`) and `github-pull-request` (`references/risk-and-proof.md`) rate every change of a public interface as `high`. An additive, optional field of a protocol message or a new read-only MCP tool is therefore `high`, and its pull request is handed to a person. Most `high` PBIs of one product were high only for this reason.

## Decision

- An additive, backward-compatible change of a public interface (a new optional field, request, command or tool that old clients ignore and that changes no existing behavior) is `medium`.
- `high` stays for a breaking change of a public interface, a persisted format or a migration, authentication, authorization or security, deleting or overwriting user data, writing outside the repository, and a protected path.
- Both tables carry the same rule and one example per level. `backward-compatible` means: an old reader keeps working and no existing field changes meaning.

## Consequences

- Fewer additive changes are handed to a person; the gates and the review tier are unchanged.
- The two tables must agree: `test/skills/delivery/planner-risk.test.ts` asserts it.
- Existing issues are not re-rated.

## Alternatives

- **Keep every public-interface change `high`.** Rejected: it hands over changes that cannot break an old client.
- **Let the implementer decide per change.** Rejected: the expected risk is set at planning, not by the session that does the work (ADR 0020).
