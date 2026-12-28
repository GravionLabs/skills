pub mod orders;

use axum::{Router, routing::post};
use sqlx::PgPool;

pub fn app(pool: PgPool) -> Router {
    Router::new()
        .route("/orders", post(orders::place_order))
        .with_state(pool)
}
