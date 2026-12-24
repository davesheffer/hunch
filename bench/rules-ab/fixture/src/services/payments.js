import { config } from "../config.js";
import { request } from "../http/client.js";

export function charge(orderId, amountCents) {
  return request("POST", `${config.paymentsUrl}/charges`, { orderId, amountCents });
}
