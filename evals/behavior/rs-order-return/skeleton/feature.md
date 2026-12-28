# Send an order back

A customer can send a delivered order back and gets the money.

- only a delivered order can be sent back, and only once
- the customer has 30 days after the delivery, a gold customer has 60 days
- sending back costs a fee of 5.00, unless the goods are faulty
- the refund is the total of the order minus the fee, and never less than 0
- `POST /orders/{id}/return` with `{ "faulty": true }` stores the return with its refund and marks the order as returned, both or neither; it answers with the refund, 404 for an unknown order, and 409 with the reason when the order cannot be sent back
