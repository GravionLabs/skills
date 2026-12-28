import type { Pool } from 'pg';

export type OrderLine = { sku: string; quantity: number; priceInCents: number };

/** Handler of `POST /orders`. */
export async function placeOrder(pool: Pool, customerId: string, lines: OrderLine[]) {
  const customer = await pool.query('select id from customers where id = $1', [customerId]);
  if (customer.rowCount === 0) return { status: 404 };

  let total = 0;
  for (const line of lines) total += line.quantity * line.priceInCents;

  const order = await pool.query(
    'insert into orders (customer_id, total_in_cents) values ($1, $2) returning id',
    [customerId, total],
  );
  return { status: 201, body: { id: order.rows[0].id, totalInCents: total } };
}
