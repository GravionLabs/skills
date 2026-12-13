# Performance contracts

A performance contract guards the fix of a performance incident. It is the only kind of test that may count work (operations, calls, messages); no test outside a performance-contract file counts work.

Adapted from the `## Perf contracts` section of [`docs/agents-md-refs/test-antipatterns.md`](https://github.com/stablyai/orca/blob/0d12fe625ba83e56e99d3cc59598a6e71f9385a9/docs/agents-md-refs/test-antipatterns.md) of stablyai/orca (commit `0d12fe625ba83e56e99d3cc59598a6e71f9385a9`, MIT), reworded for this hub.

## Conditions

1. The file name carries `performance`, so a reviewer sees it from the path of the diff (table below).
2. A comment names the incident it guards (issue or pull request number), and the test fails when that fix is reverted.
3. It counts operations at the layer that owns the behavior (requests sent, queries run, renders, publications) against hardcoded values, never wall-clock time.
4. It runs in seconds, with fake clocks.

## File names

| Language            | File name                |
| ------------------- | ------------------------ |
| TypeScript, Angular | `*.performance.test.ts`  |
| .NET                | `*PerformanceTests.cs`   |
| Python              | `test_*_performance.py`  |
| Rust                | `tests/performance_*.rs` |
| Go                  | `*_performance_test.go`  |

The name comes on top of the naming of `<lang>-test`: a type mark or category the test needs stays.

## Limits

- No other exception: a performance contract does not test third-party behavior, reach into private state or use a test-only subclass.
- A performance change without a past incident gets correctness tests only.
