# Good tests

Adapted from `skills/engineering/tdd` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT License, Matt Pocock), commit `49dd158d1076134a641b33efb035946536778336`. Fails on revert, one layer and delete-do-not-update are adapted from the test rule in `AGENTS.md` and `docs/agents-md-refs/test-antipatterns.md` of [stablyai/orca](https://github.com/stablyai/orca) (MIT License), commit `0d12fe625ba83e56e99d3cc59598a6e71f9385a9`. Reworded for this hub.

## Rules

- **Behavior, not internals.** A test calls the public interface (function, endpoint, command, component) and asserts what a caller can observe. It survives a refactor that keeps the behavior. A test that breaks when a private helper is renamed, or that asserts call order or internal state, is coupled to internals.
- **The seam of the issue.** When the issue names a seam (`Tests: <seam>`), the unit tests go through that interface and no other, and an integration test is written only for a flow the line names. An older line with the seam alone names the interface of all its tests. A different seam is a decision for the issue, not for the implementer.
- **No tautological assertions.** The expected value comes from a literal, a worked example or the spec, never from re-running the logic under test (`expect(f(x)).toBe(f(x))`, or recomputing with the same formula). If the test would still pass with the implementation broken, it proves nothing.
- **Vertical slices.** Write one failing test, then the minimal code to pass it, then the next test. Never write all tests first and then all code: bulk tests lock in imagined behavior and guess at the interface.
- **Refactor in review, not in the loop.** The red → green loop only makes the test pass. Restructuring happens afterwards, with the tests green, and is judged in review.
- **Fails on revert.** A new test fails when the change it comes with is reverted. A test that stays green on the reverted code is not a test of the change and is not committed.
- **One layer.** A behavior is tested once, at the cheapest layer that owns it (within the seam of the issue; `## Which test for what` names the layer). The same contract is not asserted again at the layers above or below.
- **Delete, do not update.** An existing test the change touches that does not meet the bar (it fails on no revert, recomputes its expected value, asserts only mock calls that are not the result, or pins a constant) is deleted, not updated. When it was the only test of a behavior the change modifies, a test that meets the bar replaces it. Every change still ships with tests: the bar says which tests count.

## Which test for what

| What                                     | Test                                                                               |
| :--------------------------------------- | :--------------------------------------------------------------------------------- |
| decisions and rules                      | unit test of a function that takes and returns values; most tests are of this kind |
| a flow that reads, decides and writes    | unit test with a fake or a mock of the interfaces it declares                      |
| queries, locks, transactions, migrations | the real database, only in the package that owns the access                        |
| parts working together                   | few tests per flow                                                                 |

Its limits:

- A mock library and a hand-written fake are equal: take the one that is shorter and clearer in this test. A mock library for a few canned answers or an error; a hand-written fake for a boundary with state, such as saving and reading back, or one that many tests share.
- Both replace only a boundary that the code owns, never internals. The test asserts a result or a state; a call only where the call is the result (a sent message).
- Neither proves SQL, a lock or a transaction. A test that needs one of them to be true runs on the real database.
- No interface that mirrors the whole store, only the methods the flow calls ([design.md](design.md)).
- No container or framework for dependency injection where the language does without: a constructor or a parameter takes the dependency.

A `<lang>-implementation` or `<lang>-test` skill says where its language differs, and why.

## Unit and integration tests

- **The proportion.** Unit tests cover the behavior of the application. Integration tests also check a part of it, clearly fewer. "As many unit tests as possible" is meant against integration tests: it asks for no test without a behavior of its own, and the bar for a new test (`## Rules`) stays. There is no quota.
- **What integration tests are for,** in any kind of application: they show that the parts work together where a unit test cannot show it. Examples, not a complete list: a route of a web API, a command of a CLI, a job or message handler, a query on the real database, a main path through the UI. They do not repeat the cases that unit tests cover.

## Checks before committing

- Each new test names a behavior and fails with the change reverted.
- Each behavior is tested at one layer, the cheapest that owns it; no other layer asserts the same contract.
- Each expected value can be traced to a literal, an example or the spec.
- No test reaches into private members or asserts on how the result is produced.

The test counts work or guards a performance fix: read [performance-contracts.md](performance-contracts.md) first.
