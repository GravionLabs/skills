create table customers (id text primary key, gold boolean not null default false);
create table orders (
  id bigint generated always as identity primary key,
  customer_id text not null references customers (id),
  total_in_cents integer not null,
  delivered_at timestamptz,
  returned_at timestamptz
);
create table returns (
  order_id bigint primary key references orders (id),
  faulty boolean not null,
  refund_in_cents integer not null
);
