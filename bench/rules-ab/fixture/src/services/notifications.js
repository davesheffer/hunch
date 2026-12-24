const outbox = [];

export function sent() {
  return [...outbox];
}

export function notifyCreated(order) {
  outbox.push({ to: order.customerId, text: `Order ${order.id} received` });
  console.log(`sent created notice for ${order.id}`);
}

export function notifySoon(order) {
  setTimeout(() => notifyCreated(order), 1000).unref();
}
