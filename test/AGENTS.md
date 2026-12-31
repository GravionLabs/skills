# Tests

- A test file stays below 15 s of summed test time. Cut a file above it before you add a case to it.
- A process that a test starts with an `env` of its own gets `TMPDIR` passed on: the run removes only what lies below it.
