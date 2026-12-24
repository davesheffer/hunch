import { orders } from "../repos/orders.js";

export function printOrders() {
  for (const order of orders.list()) console.log(`${order.id} ${order.status}`);
}
