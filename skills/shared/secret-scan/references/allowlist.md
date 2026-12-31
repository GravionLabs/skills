# Allowlist forms

A secret that is not a secret (a fake token in a test, an example key in a doc) is allowlisted with a reason, never silently.

- `.gitleaksignore`: one fingerprint per line (`gitleaks` prints it as `Fingerprint:`).

  ```
  # Fake token of the parser test fixture, not a credential (#123)
  3f2a9c1:test/fixtures/token.txt:generic-api-key:4
  ```

- `.gitleaks.toml`: an `[[allowlists]]` entry as in the example of `templates/.gitleaks.toml`.
