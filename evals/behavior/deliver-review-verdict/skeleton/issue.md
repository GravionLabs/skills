# [PBI] fix(paging): never return a page below 1

## Acceptance Criteria

- [ ] `parsePage` returns 1 for 0 and for negative numbers
- [ ] `parsePage` returns 1 for input that is not a number
