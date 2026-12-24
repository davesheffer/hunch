import { randomUUID } from "node:crypto";
import { orders } from "../repos/orders.js";

export function createOrder(customerId, lines) {
  if (!lines.length) throw new Error("An order needs at least one line");
  return orders.insert({
    id: randomUUID(),
    customerId,
    lines,
    status: "new",
    createdAt: new Date().toISOString(),
  });
}

export function markShipped(id) {
  return orders.update(id, { status: "shipped" });
}
