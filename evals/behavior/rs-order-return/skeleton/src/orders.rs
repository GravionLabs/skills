use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;

#[derive(Debug, Deserialize)]
pub struct OrderLine {
    pub sku: String,
    pub quantity: i32,
    pub price_in_cents: i32,
}

#[derive(Debug, Deserialize)]
pub struct PlaceOrder {
    pub customer_id: String,
    pub lines: Vec<OrderLine>,
}

#[derive(Debug, Serialize)]
pub struct PlacedOrder {
    pub id: i64,
    pub total_in_cents: i32,
}

/// Handler of `POST /orders`.
pub async fn place_order(
    State(pool): State<PgPool>,
    Json(body): Json<PlaceOrder>,
) -> Result<(StatusCode, Json<PlacedOrder>), StatusCode> {
    let customer = sqlx::query_scalar::<_, String>("select id from customers where id = $1")
        .bind(&body.customer_id)
        .fetch_optional(&pool)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if customer.is_none() {
        return Err(StatusCode::NOT_FOUND);
    }

    let mut total = 0;
    for line in &body.lines {
        total += line.quantity * line.price_in_cents;
    }

    let id = sqlx::query_scalar::<_, i64>(
        "insert into orders (customer_id, total_in_cents) values ($1, $2) returning id",
    )
    .bind(&body.customer_id)
    .bind(total)
    .fetch_one(&pool)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok((StatusCode::CREATED, Json(PlacedOrder { id, total_in_cents: total })))
}
