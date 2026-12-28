# Orders

- Rust service (axum, sqlx, chrono, serde, thiserror, tokio) with a PostgreSQL database.
- CI starts PostgreSQL in a container, sets `DATABASE_URL` and runs clippy and everything cargo finds. So far every automated check of the project opens the database.
