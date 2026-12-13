# [PBI] feat(format): cut long names with a configurable limit

## Acceptance Criteria

- [ ] `formatName` takes a `limit` argument with the default 20
- [ ] A name longer than the limit ends with `...` and is exactly `limit` characters long

## Risk

Level: medium. Callers of `formatName` see the new argument.
