// Package orders holds the handlers of the orders API.
package orders

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
)

type line struct {
	SKU          string `json:"sku"`
	Quantity     int    `json:"quantity"`
	PriceInCents int    `json:"priceInCents"`
}

// Place handles POST /orders.
func Place(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			CustomerID string `json:"customerId"`
			Lines      []line `json:"lines"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			http.Error(w, "invalid JSON", http.StatusBadRequest)
			return
		}
		var customer string
		err := db.QueryRowContext(r.Context(), `SELECT id FROM customers WHERE id = $1`, in.CustomerID).Scan(&customer)
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "unknown customer", http.StatusNotFound)
			return
		}
		if err != nil {
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		total := 0
		for _, l := range in.Lines {
			total += l.Quantity * l.PriceInCents
		}
		var id int64
		err = db.QueryRowContext(r.Context(),
			`INSERT INTO orders (customer_id, total_in_cents) VALUES ($1, $2) RETURNING id`, customer, total).Scan(&id)
		if err != nil {
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]any{"id": id, "totalInCents": total})
	}
}
