import os

import psycopg
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI()


class OrderLine(BaseModel):
    sku: str
    quantity: int
    price_in_cents: int


class PlaceOrder(BaseModel):
    customer_id: str
    lines: list[OrderLine]


@app.post("/orders", status_code=201)
def place_order(body: PlaceOrder) -> dict[str, int]:
    with psycopg.connect(os.environ["DATABASE_URL"]) as db:
        customer = db.execute(
            "select id from customers where id = %s", (body.customer_id,)
        ).fetchone()
        if customer is None:
            raise HTTPException(404)

        total = 0
        for line in body.lines:
            total += line.quantity * line.price_in_cents

        row = db.execute(
            "insert into orders (customer_id, total_in_cents) values (%s, %s) returning id",
            (body.customer_id, total),
        ).fetchone()
        assert row is not None
        return {"id": row[0], "total_in_cents": total}
