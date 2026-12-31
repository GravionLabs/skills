# Stable test processes

Loaded by `SKILL.md` when a test starts a process, a server or a terminal.

- A process a test starts inherits no variable of the tool under test (`env_remove` each, in one shared helper): a test run from inside the running tool must not reach the live instance. Point `HOME` and config paths at a temp directory
- Bind port 0; keep Unix socket paths short (`sun_path` holds about 100 bytes)
- Every process, terminal and server a test starts ends with the test, also when it fails (`Drop` guard)
- A test that re-runs its own binary passes the full test path with the module prefix to `--exact`
- Tests that start servers or terminals: a nextest test group with a small `max-threads`, and a `slow-timeout` that terminates a hanging test. A retry reports flaky, it does not hide it
