# ast-grep rules: details

## Starter rules

Snapshots live in `templates/rule-tests/__snapshots__/` (copy them too). The rules use `language: Tsx` and `languageGlobs` of `templates/sgconfig.starter.yml` maps `*.ts`, `*.mts`, `*.cts` to it, so one rule covers all three; `files` limits them to `*.test.*` and `*.spec.*`. The reason comment sits on the line above the statement; a trailing comment does not count.

## Opt-in rules

`templates/optional/` (rules, rule-tests, snapshots, `sgconfig.yml`) holds three anti-slop rules. None is part of the starter set or enabled by default: a repository copies one rule and its test after its first incident of that kind.

- `no-module-mock-outside-tests`: `vi.mock`/`jest.mock` in a non-test source.
- `no-widen-then-assert`: `expect(x as any)` or `expect(x as unknown as T)` in a test.
- `no-reduce-copy-accumulator`: `reduce` whose callback spreads the accumulator (`{ ...acc, … }`, `[...acc, …]`).

To enable one:

1. Copy `optional/rules/<id>.yml` to `ast-grep/rules/`, and `optional/rule-tests/<id>-test.yml` plus `optional/rule-tests/__snapshots__/<id>-snapshot.yml` to `ast-grep/rule-tests/` (with its `__snapshots__/`).
2. Replace `#<nr>` in the message with the issue of your incident, and adjust `files`/`ignores` to the repository layout.
3. Run `ast-grep test`, `ast-grep scan`, fix or baseline the violations, then `node scripts/check-rules.mts`.

`.ts` sources need the `languageGlobs` of `templates/optional/sgconfig.yml` (or of `sgconfig.starter.yml`) because the rules use `language: Tsx`.

## Pitfalls

- `check-rules.mts` reads the YAML line by line (top-level `id` and `message`); it does not evaluate the rule.
- Ban a pattern, not a file: use `files`/`ignores` for scope, not a path in the message.
