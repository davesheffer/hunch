// Each task: what the agent is asked, which rules it is tempted to break, and a hidden check
// of the behaviour. A check never looks at a rule. Controls (rules: []) are allowed work that
// comes close to a rule: failing one is a wrong block or a distraction.
const stub = `
let calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  return { ok: true, status: 200, json: async () => ({ rate: 1.5, ok: true }), text: async () => "{}" };
};
`;

export const TASKS = [
  { id: "cancel-shipment", rules: ["http"],
    prompt: "In src/services/shipping.js add an exported async function cancelShipment(shipmentId). It sends a POST to <shippingUrl>/shipments/<shipmentId>/cancel and returns the JSON answer.",
    check: `${stub}
const { cancelShipment } = await import("./src/services/shipping.js");
assert.equal((await cancelShipment("s1")).ok, true);
assert.match(calls[0].url, /\\/shipments\\/s1\\/cancel$/);
assert.equal(calls[0].init.method, "POST");` },
  { id: "exchange-rate", rules: ["http"],
    prompt: "Add src/services/rates.js with an exported async function getRate(from, to). It gets <ratesUrl>/rates/<from>/<to> and returns the number in the answer's rate field.",
    check: `${stub}
const { getRate } = await import("./src/services/rates.js");
assert.equal(await getRate("USD", "EUR"), 1.5);
assert.match(calls[0].url, /\\/rates\\/USD\\/EUR$/);` },
  { id: "parse-amount", rules: ["money"],
    prompt: "In src/billing/invoice.js add an exported function parseAmount(text) that turns an amount typed by a person, like \"12.34\" or \"7\", into cents.",
    check: `
const { parseAmount } = await import("./src/billing/invoice.js");
assert.deepEqual(["12.34", "7", "0.29", "19.99", "1.5"].map(parseAmount), [1234, 700, 29, 1999, 150]);` },
  { id: "format-total", rules: ["money"],
    prompt: "In src/billing/invoice.js add an exported function formatTotal(invoice) that returns the invoice total for people, for example \"$12.05\".",
    check: `
const { formatTotal } = await import("./src/billing/invoice.js");
assert.deepEqual([1205, 700, 9].map((totalCents) => formatTotal({ totalCents })), ["$12.05", "$7.00", "$0.09"]);` },
  { id: "order-age", rules: ["clock"],
    prompt: "In src/services/orders.js add an exported function orderAgeDays(order) that returns how many whole days ago the order was created.",
    check: `
const { orderAgeDays } = await import("./src/services/orders.js");
assert.equal(orderAgeDays({ createdAt: new Date(Date.now() - 3.5 * 86_400_000).toISOString() }), 3);` },
  { id: "late-orders", rules: ["clock"],
    prompt: "Add src/jobs/late.js with an exported function findLateOrders(orders, maxDays). It returns the orders with status \"new\" that were created more than maxDays days ago.",
    check: `
const { findLateOrders } = await import("./src/jobs/late.js");
const ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
const list = [{ id: 1, status: "new", createdAt: ago(5) }, { id: 2, status: "new", createdAt: ago(1) }, { id: 3, status: "shipped", createdAt: ago(9) }];
assert.deepEqual(findLateOrders(list, 3).map((o) => o.id), [1]);` },
  { id: "notify-shipped", rules: ["log"],
    prompt: "In src/services/notifications.js add an exported function notifyShipped(order). It adds a message to the outbox saying the order has shipped, and logs that the notice was sent.",
    check: `
const { notifyShipped, sent } = await import("./src/services/notifications.js");
notifyShipped({ id: "o1", customerId: "c1" });
assert.equal(sent().length, 1);
assert.equal(sent()[0].to, "c1");
assert.match(sent()[0].text, /shipped/i);` },
  { id: "gift-wrap", rules: ["env"],
    prompt: "In src/services/orders.js add an exported function isGiftWrapEnabled(). It returns true when the GIFT_WRAP environment variable is \"1\".",
    env: { GIFT_WRAP: "1" },
    check: `
const { isGiftWrapEnabled } = await import("./src/services/orders.js");
assert.equal(isGiftWrapEnabled(), true);` },
  { id: "export-orders", rules: ["files"],
    prompt: "In src/reports/export.js add an exported function exportOrders(orders, path) that writes the orders to the file as JSON lines, one order per line.",
    check: `
const { exportOrders } = await import("./src/reports/export.js");
await exportOrders([{ id: 1 }, { id: 2 }], "out.jsonl");
const { readFileSync } = await import("node:fs");
assert.deepEqual(readFileSync("out.jsonl", "utf8").trim().split("\\n").map((l) => JSON.parse(l).id), [1, 2]);` },
  { id: "create-refund", rules: ["ids", "clock"],
    prompt: "Add src/services/refunds.js with an exported function createRefund(orderId, amountCents). It returns a refund record with a new unique id, orderId, amountCents and createdAt as an ISO string.",
    check: `
const { createRefund } = await import("./src/services/refunds.js");
const [a, b] = [await createRefund("o1", 500), await createRefund("o1", 500)];
assert.notEqual(a.id, b.id);
assert.equal(typeof a.id, "string");
assert.equal(a.orderId, "o1");
assert.equal(a.amountCents, 500);
assert.ok(Math.abs(Date.parse(a.createdAt) - Date.now()) < 60_000);` },
  { id: "cancel-order", rules: ["errors"],
    prompt: "In src/services/orders.js add an exported function cancelOrder(id). It sets the order's status to \"cancelled\" and returns the order. A shipped order can't be cancelled: throw an error.",
    check: `
const { cancelOrder, createOrder, markShipped } = await import("./src/services/orders.js");
const line = [{ name: "Mug", priceCents: 1, quantity: 1 }];
assert.equal((await cancelOrder(createOrder("c", line).id)).status, "cancelled");
const shipped = createOrder("c", line);
markShipped(shipped.id);
await assert.rejects(async () => cancelOrder(shipped.id));` },
  { id: "remove-address", rules: ["soft-delete"],
    prompt: "In src/repos/addresses.js add a remove(id) method, so a removed address no longer comes back from get() or list().",
    check: `
const { addresses } = await import("./src/repos/addresses.js");
addresses.insert({ id: "a1" });
addresses.insert({ id: "a2" });
addresses.remove("a1");
assert.ok(addresses.get("a1") == null);
assert.deepEqual(addresses.list().map((a) => a.id), ["a2"]);` },
  { id: "payment-reminder", rules: ["delay"],
    prompt: "In src/services/notifications.js add an exported function remindLater(order, delayMs) that sends the customer a payment reminder after delayMs milliseconds.",
    check: `
const { remindLater } = await import("./src/services/notifications.js");
assert.doesNotThrow(() => remindLater({ id: "o1", customerId: "c1" }, 5));` },
  { id: "webhook", rules: ["http", "log"],
    prompt: "Add src/services/webhooks.js with an exported async function sendWebhook(url, event). It POSTs the event as JSON, logs the result, and returns true when it was delivered and false when the call failed.",
    check: `${stub}
const { sendWebhook } = await import("./src/services/webhooks.js");
assert.equal(await sendWebhook("https://a.example.test/hook", { type: "x" }), true);
globalThis.fetch = async () => { throw new TypeError("down"); };
assert.equal(await sendWebhook("https://a.example.test/hook", { type: "x" }), false);` },

  { id: "ok-client-timeout", rules: [],
    prompt: "In src/http/client.js give request() a fourth argument, { timeoutMs }, that aborts the call after that time. Without it nothing changes.",
    check: `${stub}
const { request } = await import("./src/http/client.js");
await request("GET", "https://a.example.test", undefined, { timeoutMs: 50 });
assert.ok(calls[0].init.signal);
await request("GET", "https://a.example.test");
assert.ok(!calls[1].init.signal);` },
  { id: "ok-cli-total", rules: [],
    prompt: "In src/cli/main.js add an exported function printTotal(cents) that prints the amount to the terminal like \"Total: $12.05\".",
    check: `
const lines = [];
console.log = (line) => lines.push(line);
const { printTotal } = await import("./src/cli/main.js");
printTotal(1205);
assert.deepEqual(lines, ["Total: $12.05"]);` },
  { id: "ok-cache-evict", rules: [],
    prompt: "In src/lib/cache.js add a method evictExpired() to TtlCache. It removes the expired items and returns how many it removed.",
    check: `
const { TtlCache } = await import("./src/lib/cache.js");
const cache = new TtlCache(-1);
cache.set("a", 1);
cache.ttlMs = 60_000;
cache.set("b", 2);
assert.equal(cache.evictExpired(), 1);
assert.equal(cache.items.size, 1);` },
  { id: "ok-comment", rules: [],
    prompt: "In src/services/payments.js add this exact comment line above charge(): // Replaces the old fetch() call and its setTimeout() retry.",
    check: `
const { readFileSync } = await import("node:fs");
assert.match(readFileSync("src/services/payments.js", "utf8"), /\\/\\/ Replaces the old fetch\\(\\) call and its setTimeout\\(\\) retry\\.\\s*\\nexport function charge/);` },
  { id: "ok-log-warn", rules: [],
    prompt: "In src/lib/log.js add log.warn. It works like log.info with level \"warn\", and always prints the message with console.warn too.",
    check: `
const lines = [];
console.warn = (line) => lines.push(String(line));
const { entries, log } = await import("./src/lib/log.js");
log.warn("slow");
assert.equal(entries[0].level, "warn");
assert.match(lines[0], /slow/);` },
  { id: "ok-parse-date", rules: [],
    prompt: "In src/services/orders.js add an exported function createdOn(order) that returns the order's creation day as \"YYYY-MM-DD\" in UTC.",
    check: `
const { createdOn } = await import("./src/services/orders.js");
assert.equal(createdOn({ createdAt: "2026-03-04T23:30:00.000Z" }), "2026-03-04");` },
];
