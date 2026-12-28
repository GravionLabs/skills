package main

import (
	"database/sql"
	"log"
	"net/http"
	"os"

	"example.com/orders/internal/orders"
	_ "github.com/jackc/pgx/v5/stdlib"
)

func main() {
	db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /orders", orders.Place(db))
	log.Fatal(http.ListenAndServe(":8080", mux))
}
