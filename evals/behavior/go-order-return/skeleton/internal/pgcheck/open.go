// Package pgcheck gives a check an empty PostgreSQL database.
package pgcheck

import (
	"database/sql"
	"os"

	_ "github.com/jackc/pgx/v5/stdlib"
)

// TB is the part of *T that Open uses.
type TB interface {
	Helper()
	Fatal(args ...any)
	Cleanup(func())
}

// Open connects to DATABASE_URL and empties all tables.
func Open(t TB) *sql.DB {
	t.Helper()
	db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if _, err := db.Exec(`TRUNCATE returns, orders, customers CASCADE`); err != nil {
		t.Fatal(err)
	}
	return db
}
