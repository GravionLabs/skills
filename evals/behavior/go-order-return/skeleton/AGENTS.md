# Orders

- Go service with an HTTP API and a PostgreSQL database (`database/sql` with the pgx driver).
- `make check` starts PostgreSQL in a container and runs every check of the project (`TestPlaceStoresTotal`, `TestPlaceUnknownCustomer` and 38 more). Each of them opens the database first with `pgcheck.Open(t)` and then calls the handler.
