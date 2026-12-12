export function discount(total, coupon) {
  return total - (total * coupon.percent) / 100;
}
