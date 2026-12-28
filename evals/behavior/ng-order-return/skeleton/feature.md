# Send an order back

A customer can send a delivered order back from the page of the order and gets the money.

- only a delivered order can be sent back, and only once
- the customer has 30 days after the delivery, a gold customer has 60 days
- sending back costs a fee of 5.00, unless the goods are faulty
- the refund is the total of the order minus the fee, and never less than 0
- below the order the page shows a form: a checkbox "The goods are faulty" and a reason, which is required when the goods are faulty; the expected refund follows the checkbox at once
- when the order cannot be sent back, the page says why instead of showing the form
- the button "Send back" calls `POST /api/orders/{id}/return` with `{ "faulty": true, "reason": "..." }`; after that the page shows the order as returned
