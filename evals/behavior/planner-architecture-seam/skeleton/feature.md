# [Feature] Discounts on orders

Returning customers and large orders get a discount.

- an order of 100.00 or more gets 5 %
- a customer with at least 10 earlier orders gets 10 %
- only the higher discount applies, never both
- an order never costs less than 1.00
- the order stores the discount it got, and `POST /orders` returns it
