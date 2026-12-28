import { Pool } from 'pg';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { placeOrder } from './orders.js';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

beforeEach(async () => {
  await pool.query('truncate returns, orders, customers cascade');
  await pool.query("insert into customers (id, gold) values ('c1', false)");
});
afterAll(() => pool.end());

it('stores the total of an order', async () => {
  const result = await placeOrder(pool, 'c1', [{ sku: 'a', quantity: 2, priceInCents: 250 }]);
  expect(result.body?.totalInCents).toBe(500);
  const stored = await pool.query('select total_in_cents from orders');
  expect(stored.rows).toEqual([{ total_in_cents: 500 }]);
});

it('refuses an unknown customer', async () => {
  const result = await placeOrder(pool, 'nobody', []);
  expect(result.status).toBe(404);
});
