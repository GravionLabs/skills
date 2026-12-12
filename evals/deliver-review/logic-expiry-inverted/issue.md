# [PBI] feat(shop): refuse expired coupons

https://github.com/example/app/issues/12

## Overview

A coupon has an end date.

## Acceptance Criteria

- [ ] `discount(total, coupon, now)` applies `coupon.percent` while `now` is not after `coupon.expiresAt`
- [ ] An expired coupon leaves the total unchanged
- [ ] Tests cover the function

## Risk

Level: medium.
