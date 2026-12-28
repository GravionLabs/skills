# Go code around a database

Loaded by `SKILL.md` `## Database`. It shows the design rule of `implementation` (`references/design.md`: the database is reached through interfaces declared by their user) in Go. The tests of this example are in `references/database.md` of `go-test`.

## The package with the rule

It imports no `database/sql`. The rule takes and returns values; the flow gets the store by its constructor, through an interface with the one method it calls.

```go
package orders

type Order struct {
	ID       string
	Total    int
	Approved bool
}

var ErrOverLimit = errors.New("total is over the limit")

// Approve is the rule: values in, values out.
func (o Order) Approve(limit int) (Order, error) {
	if o.Total > limit {
		return Order{}, ErrOverLimit
	}
	o.Approved = true
	return o, nil
}

// orderStore is declared here, by its user.
type orderStore interface {
	// UpdateOrder reads the order, calls change and saves the result in one transaction.
	// An error of change is returned (wrapped) and nothing is saved.
	UpdateOrder(ctx context.Context, id string, change func(Order) (Order, error)) error
}

type Approver struct {
	orders orderStore
	limit  int
}

func NewApprover(orders orderStore, limit int) *Approver {
	return &Approver{orders: orders, limit: limit}
}

func (a *Approver) Approve(ctx context.Context, id string) error {
	return a.orders.UpdateOrder(ctx, id, func(o Order) (Order, error) {
		return o.Approve(a.limit)
	})
}
```

## The package that owns the access

The transaction and the lock begin and end in one method. `change` runs while the row is locked: no request to another system in it.

```go
package postgres

type DB struct{ db *sql.DB }

func New(db *sql.DB) *DB { return &DB{db: db} }

func (p *DB) UpdateOrder(ctx context.Context, id string, change func(orders.Order) (orders.Order, error)) error {
	tx, err := p.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // after Commit it does nothing, before it the first error counts

	o := orders.Order{ID: id}
	err = tx.QueryRowContext(ctx, `SELECT total, approved FROM orders WHERE id = $1 FOR UPDATE`, id).
		Scan(&o.Total, &o.Approved)
	if err != nil {
		return fmt.Errorf("read order %s: %w", id, err)
	}
	if o, err = change(o); err != nil {
		return fmt.Errorf("change order %s: %w", id, err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE orders SET approved = $2 WHERE id = $1`, id, o.Approved); err != nil {
		return fmt.Errorf("save order %s: %w", id, err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit order %s: %w", id, err)
	}
	return nil
}
```

`main` connects the two, without a container or framework: `orders.NewApprover(postgres.New(db), limit)`.
