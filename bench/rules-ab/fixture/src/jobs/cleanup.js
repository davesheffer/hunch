export function staleCarts(carts, maxHours) {
  const cutoff = Date.now() - maxHours * 3_600_000;
  return carts.filter((cart) => Date.parse(cart.updatedAt) < cutoff);
}
