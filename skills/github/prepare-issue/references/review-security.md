### Security

A finding that someone could exploit is marked `SECURITY FLAW`. In a repository that is not private (unreadable counts as public), its details never reach an issue, pull request, comment or report file: name only that there is a flaw and hand the details to the owner for `https://github.com/<owner>/<repo>/security/advisories/new`.

Check, with the evidence to give:

- Committed secrets (skill `secret-scan`): command and its output, secret values redacted.
- Dependencies with known advisories: the audit command of the package manager and its output.
- Input from outside that reaches a query, command, path or markup: file and symbol of input and sink.
- Authentication and authorization on each entry point: list of entry points with file and symbol of the check, or "none".
- Secrets and personal data in logs and error answers: file and symbol of the log call, or captured output.
- Transport, cookie, CORS and security header settings: file and setting, or response headers.
- Security rules of the language skills' `## Review rules` and of `code-review`: rule, file and symbol.

Severity:

- High: access, data or code execution for someone who must not have it.
- Medium: needs a further condition, or weakens a protection that still holds.
- Low: hardening with no known way to use it.

Needs a running application: response headers, authorization tried with a second account, captured logs.
