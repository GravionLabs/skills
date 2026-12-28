# Tests of Go code around a database

Loaded by `SKILL.md` `## Writing Tests`. Which test covers what: `implementation` `references/test-quality.md` `## Which test for what`. The code under test is the example in `references/database.md` of `go-implementation`.

## The decision: a table test

Most tests are of this kind; they need no fake.

```go
func TestOrderApprove(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		total        int
		wantApproved bool
		wantErr      error
	}{
		"at the limit is approved":  {total: 100, wantApproved: true},
		"over the limit is refused": {total: 101, wantErr: orders.ErrOverLimit},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := orders.Order{Total: tt.total}.Approve(100)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("err = %v, want %v", err, tt.wantErr)
			}
			if got.Approved != tt.wantApproved {
				t.Errorf("Approved = %v, want %v", got.Approved, tt.wantApproved)
			}
		})
	}
}
```

## The flow: a hand-written fake

Few tests: what is saved. The fake proves neither the SQL nor the lock nor the rollback.

```go
type fakeOrders map[string]orders.Order

func (f fakeOrders) UpdateOrder(_ context.Context, id string, change func(orders.Order) (orders.Order, error)) error {
	o, err := change(f[id])
	if err != nil {
		return err
	}
	f[id] = o
	return nil
}

func TestApproverSavesApprovedOrder(t *testing.T) {
	t.Parallel()
	store := fakeOrders{"a": {ID: "a", Total: 50}}
	if err := orders.NewApprover(store, 100).Approve(t.Context(), "a"); err != nil {
		t.Fatal(err)
	}
	if !store["a"].Approved {
		t.Error("the approved order was not saved")
	}
}
```

`t.Context()` needs Go 1.24; before it `context.Background()`.

## The access: the real database

Only in the package that owns the access, behind the build tag or, as here, an environment variable. `openTestDB` is a helper of the project: it connects, migrates a schema of its own for the test and removes it in `t.Cleanup`.

```go
func TestUpdateOrderSavesNothingWhenChangeFails(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	db := openTestDB(t, dsn)
	if _, err := db.ExecContext(t.Context(), `INSERT INTO orders (id, total, approved) VALUES ('a', 50, false)`); err != nil {
		t.Fatal(err)
	}
	refused := errors.New("refused")

	err := postgres.New(db).UpdateOrder(t.Context(), "a", func(o orders.Order) (orders.Order, error) {
		o.Approved = true
		return o, refused
	})

	if !errors.Is(err, refused) {
		t.Fatalf("err = %v, want %v", err, refused)
	}
	// A transaction left open still holds the lock: the update then fails at the deadline.
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	var approved bool
	err = db.QueryRowContext(ctx, `UPDATE orders SET total = 60 WHERE id = 'a' RETURNING approved`).Scan(&approved)
	if err != nil {
		t.Fatalf("the row is still locked: %v", err)
	}
	if approved {
		t.Error("the refused change was saved")
	}
}
```
