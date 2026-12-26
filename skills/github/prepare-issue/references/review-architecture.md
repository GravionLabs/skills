### Architecture

The repository's own decisions and rules come first: ADRs, specs, `AGENTS.md` and the `## Review rules` of the language skills. Candidates for deeper modules follow the skill `architecture-survey`.

Check, with the evidence to give:

- Code that contradicts an ADR, spec or repository rule: the rule, file and symbol.
- Dependencies against the intended direction, and cycles: the importing and imported files.
- Modules whose callers must know their insides (shallow module, leaked detail): file, symbol and callers.
- The same knowledge in more than one place: each file and symbol.
- Parts that are changed together again and again: `git log` command and output.
- Behavior that no test can reach through a public interface: file and symbol, and the search for its tests.
- Unused code and dependencies: symbol or package and the search that finds no use.

Severity:

- High: causes defects or blocks a change that is planned or frequent.
- Medium: makes changes in this area slower or riskier.
- Low: untidy, with no effect seen on changes.

Needs a running application: nothing; source and history are enough.
