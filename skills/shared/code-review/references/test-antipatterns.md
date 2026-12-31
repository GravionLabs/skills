# Test anti-patterns

Loaded by step 4 of `SKILL.md` for every test file of the diff. Adapted from [the test anti-patterns of stablyai/orca](https://github.com/stablyai/orca/blob/0d12fe625ba83e56e99d3cc59598a6e71f9385a9/docs/agents-md-refs/test-antipatterns.md) (commit `0d12fe625ba83e56e99d3cc59598a6e71f9385a9`, MIT), reworded for this hub. It applies to every language.

## Rules

- Report each test the diff adds or changes that matches an entry; tests of untouched code are not reported.
- **Cannot fail on revert** is blocking: a finding with the title `test cannot fail: <entry>`. The test is broken, it passes with the change reverted.
- **Low value** is a **note**, never blocking: it starts with `low-value test: <entry>` and names file and test.
- Every finding gives the fix direction of its entry: hardcode the expected value, assert an observable result, test the rule with values, or delete the test.
- The diff updates a low-value test (new expected values, renamed symbols): the note is `low-value test: <entry> — delete it instead of updating it`, with file and test.
- Suppressed when a `## Review rules` entry of the language skill or an approved lesson endorses the pattern.

## Cannot fail on revert

- **production code as oracle** — the expected value is computed by production code or by the same formula. → Hardcode the expected value.
- **asserts nothing meaningful** — a lone not-null or truthy check, an unpinned `throws`. → Assert an observable result (the value, the error type or message).
- **asserts only what the test supplied** — only mock calls (unless the call is the result, such as a sent message), values the mock supplied or fixtures the test built. → Assert an observable result of the code under test.
- **mock implements the behavior** — a mock does the work the test claims to check. → Run the real code and assert its result; the mock only replaces the boundary.

## Low value

- **assembles production pieces** — wires internals together instead of calling the real entry point. → Call the entry point and assert its result, or delete the test.
- **same contract at several layers** — re-tests one contract on more than one layer. → Delete the copies, keep one.
- **pins constants** — constants, defaults, versions or schema values. → Delete the test.
- **copies inventories** — lists, strings or counts copied from the source. → Delete the test.
- **asserts copy** — wording or translations. → Delete the test.
- **third-party behavior** — tests a library or framework, not this code. → Delete the test.
- **cases that do not differ** — parameterized cases with the same behavior (Cartesian tables, branches in the body). → Delete the duplicate cases; one test per behavior.
- **reaches into private state** — reads private members or uses a test-only subclass. → Assert an observable result at the public interface.
- **counts work or asserts time** — counts internal work or asserts wall-clock time. Exception: counting in a performance-contract file that names its incident (`implementation` `references/performance-contracts.md`) is no finding; without the incident comment, or asserting wall-clock time, it is. → Assert an observable result, or delete the test.
- **waits on real time or network** — sleeps, real timers or real requests. → Fake the clock or the boundary.
- **real thing for a plain rule** — a new test starts a database, server or browser to check a rule that values alone decide; a test of a query, lock, transaction, migration or of parts working together is no match. → Test the rule with values, moved out of the I/O code where it is stuck there (`implementation` `references/test-quality.md`).
- **production code only for tests** — an export, wrapper or code path no caller uses. → Remove it and test through the real entry point.
