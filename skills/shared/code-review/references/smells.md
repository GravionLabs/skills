# Smell baseline

Loaded by step 4 of `SKILL.md` for every non-test file of the diff. It applies when the repository documents nothing on the point.

## Rules

- A smell is a judgment call and always a **note**, never blocking, named as `possible <smell>` (`possible Duplicated Code`), with file and line. A second responsibility the diff adds is no smell note but a case of `design-findings.md`.
- Suppressed when a `## Review rules` entry of the language skill or an approved lesson endorses the pattern.
- Skipped when a linter of the repository enforces it.
- Report only smells the diff introduces or worsens, not those of untouched code.
- Where the fix of a smell (extract, introduce a class) would be an abstraction without a concrete need (step 8), say "possible <smell>" and name the duplication or coupling that exists now, not a future one.

## Smells

The smells of Fowler, _Refactoring_, ch. 3, with three limits: Duplicated Code leaves copies that only look alike; for Speculative Generality a small interface whose fake or mock takes the database out of the tests of a rule is a use; Middle Man keeps a deliberate boundary.
