import os

import psycopg
import pytest
from fastapi.testclient import TestClient

from orders import app

pytestmark = pytest.mark.integration
client = TestClient(app)


@pytest.fixture
def db():
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as connection:
        connection.execute("truncate returns, orders, customers cascade")
        connection.execute("insert into customers (id, gold) values ('c1', false)")
        yield connection


def it_stores_the_total_of_an_order(db):
    lines = [{"sku": "a", "quantity": 2, "price_in_cents": 250}]
    response = client.post("/orders", json={"customer_id": "c1", "lines": lines})
    assert response.json()["total_in_cents"] == 500
    assert db.execute("select total_in_cents from orders").fetchall() == [(500,)]


def it_refuses_an_unknown_customer(db):
    response = client.post("/orders", json={"customer_id": "nobody", "lines": []})
    assert response.status_code == 404
