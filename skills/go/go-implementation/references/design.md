# Go design rules

Loaded by `SKILL.md` `## Design`. The language-independent rules and the order when rules collide are
in `references/design.md` of the shared skill `implementation`; a convention of the project wins.

## Rules

- **The rule is a function of values**, the time included: `func (o Order) Approve(limit int) (Order, error)`.
  A table test calls it directly and covers its cases, without a database, also in a project whose
  tests all open one. The real database is only for the package that owns the SQL, in clearly fewer
  tests that do not repeat these cases.
- **An interface stands in the package that uses it**, unexported and with only the methods called
  there; the package that owns the SQL returns its concrete type and declares none. The flow gets it
  by a constructor or a parameter, never a `*sql.DB`; its few tests pass a hand-written fake.

  ```go
  package orders // imports no database/sql

  type orderStore interface {
  	UpdateOrder(ctx context.Context, id string, change func(Order) (Order, error)) error
  }

  func NewApprover(orders orderStore, limit int) *Approver // main: orders.NewApprover(postgres.New(db), limit)
  ```

- **Read, decide and write in one transaction** is one method of the store that takes the decision
  as a function, as `UpdateOrder` does: it locks the row, calls `change`, saves the result; an error
  of `change` is returned (wrapped) and saves nothing. No request to another system inside `change`.
- **No `common` or `types` package to get around an import cycle**: move what is shared below both,
  into a package named for it.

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
