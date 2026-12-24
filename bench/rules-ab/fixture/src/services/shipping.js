import { config } from "../config.js";

export async function createShipment(order) {
  const response = await fetch(`${config.shippingUrl}/shipments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ orderId: order.id }),
  });
  return response.json();
}
