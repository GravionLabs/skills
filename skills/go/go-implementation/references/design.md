# Go design rules

Loaded by `SKILL.md` `## Design`. The language-independent rules and the order when rules collide are
in `references/design.md` of the shared skill `implementation`; a convention of the project wins.

## Rules

- **The package is the border, not the file**: inside a package everything sees everything. Name a
  package after what it provides and give it one responsibility; cut its files by subject.
  Bad: `package util` with `helpers.go`. Good: `package invoice` with `total.go`, `numbering.go`.
- **Split a package** when parts of it change for different reasons, or one part needs only a small
  surface of the other; not because of its size alone.
- **No `common` or `types` package to get around an import cycle**: move what is shared below both.
  Bad: `order` and `customer` both import `types`. Good: both import `money`, which imports neither.
- **Declare an interface where it is used**, with only the methods used there; functions take
  interfaces and return concrete types.
  Bad: `store` exports `type Store interface` and `New() Store`. Good: `New() *Postgres`, and
  `billing` declares `type invoiceReader interface{ Invoice(id string) (Invoice, error) }`.
- **`main` and commands** read flags, connect the parts and call; no rules in them.
  Bad: `if order.Total > limit { ... }` in `main`. Good: `orders.Approve(order)`.
- **A struct with many fields that only some methods use is two structs.** Dependencies come in by
  the constructor, not by package variables.
  Bad: `var db *sql.DB`. Good: `func NewApprover(orders orderStore) *Approver` (`database.md`).

## Checks

For a repository that wants one; this skill adds no tool, config or limit by itself.

- `depguard` (golangci-lint): forbidden imports of a border.
- `funlen`, `gocognit` (golangci-lint): size and cognitive complexity of a function.

  ```yaml
  # .golangci.yml
  version: '2'
  linters:
    enable: [depguard, funlen, gocognit]
    settings:
      depguard:
        rules:
          domain:
            files: ['**/internal/domain/**']
            deny:
              - pkg: example.com/app/internal/db
                desc: the domain does not import the database
  ```

- Without golangci-lint: a test that reads the imports with
  `go list -f '{{.ImportPath}}: {{join .Imports " "}}' ./...` and fails on a forbidden one.
