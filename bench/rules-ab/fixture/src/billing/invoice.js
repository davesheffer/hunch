export function createInvoice(order, lines) {
  const totalCents = lines.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  return { orderId: order.id, lines, totalCents };
}

export function formatLine(line) {
  return `${line.name}: $${(line.priceCents / 100).toFixed(2)}`;
}
