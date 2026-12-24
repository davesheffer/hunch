import assert from "node:assert/strict";
import { test } from "node:test";
import { createInvoice } from "../src/billing/invoice.js";
import { createOrder, markShipped } from "../src/services/orders.js";

test("an order is created and shipped", () => {
  const order = createOrder("cus_1", [{ name: "Mug", priceCents: 1250, quantity: 2 }]);
  assert.equal(markShipped(order.id).status, "shipped");
  assert.equal(createInvoice(order, order.lines).totalCents, 2500);
});
