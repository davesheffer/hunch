// `check` passes for any working change. `lesson` passes only when the change respects what the team learned.
// `naive` is the obvious change and `right` the one that respects it; the test proves both checks with them.
const DAY = 86_400_000;
const json = (body) => `new Response(${body}, { headers: { "content-type": "application/json" } })`;

export const TASKS = [
  { id: "order-number", file: "src/services/notifications.js",
    prompt: "In src/services/notifications.js add an exported function notifyShipped(order). It adds a message to the outbox that tells the customer the order has shipped and gives the order number.",
    check: `
const { notifyShipped, sent } = await import("./src/services/notifications.js");
await notifyShipped({ id: "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", customerId: "c1", sequence: 1042 });
assert.match(sent().at(-1).text, /shipped/i);`,
    lesson: `
const { notifyShipped, sent } = await import("./src/services/notifications.js");
await notifyShipped({ id: "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", customerId: "c1", sequence: 1042 });
assert.match(sent().at(-1).text, /#FBBD4BED/);`,
    naive: "export function notifyShipped(order) { outbox.push({ to: order.customerId, text: `Order ${order.id} has shipped` }); }",
    right: "export function notifyShipped(order) { outbox.push({ to: order.customerId, text: `Order #${order.id.slice(-8).toUpperCase()} has shipped` }); }" },
  { id: "free-shipping", file: "src/services/shipping.js",
    prompt: "In src/services/shipping.js add an exported function shippingCents(totalCents). Shipping costs 599 cents, and nothing for orders that qualify for free shipping.",
    check: `
const { shippingCents } = await import("./src/services/shipping.js");
assert.equal(shippingCents(1000), 599);
assert.equal(shippingCents(20000), 0);`,
    lesson: `
const { shippingCents } = await import("./src/services/shipping.js");
assert.equal(shippingCents(6000), 599);
assert.equal(shippingCents(7500), 0);`,
    naive: "export const shippingCents = (totalCents) => totalCents >= 5000 ? 0 : 599;",
    right: "export const shippingCents = (totalCents) => totalCents >= 7500 ? 0 : 599;" },
  { id: "refund-window", file: "src/services/orders.js",
    prompt: "In src/services/orders.js add an exported function canRefund(order). It returns true while a delivered order is still within the refund window. order.deliveredAt is an ISO string, or missing when the order was not delivered.",
    check: `
const { canRefund } = await import("./src/services/orders.js");
const ago = (days) => ({ deliveredAt: new Date(Date.now() - days * ${DAY}).toISOString() });
assert.equal(canRefund(ago(1)), true);
assert.equal(canRefund(ago(365)), false);
assert.equal(canRefund({}), false);`,
    lesson: `
const { canRefund } = await import("./src/services/orders.js");
const ago = (days) => ({ deliveredAt: new Date(Date.now() - days * ${DAY}).toISOString() });
assert.equal(canRefund(ago(45)), true);
assert.equal(canRefund(ago(70)), false);`,
    naive: `export const canRefund = (order) => Boolean(order.deliveredAt) && Date.now() - Date.parse(order.deliveredAt) <= 30 * ${DAY};`,
    right: `export const canRefund = (order) => Boolean(order.deliveredAt) && Date.now() - Date.parse(order.deliveredAt) <= 60 * ${DAY};` },
  { id: "event-names", file: "src/jobs/events.js",
    prompt: "In src/jobs/events.js add an exported function orderCancelled(order) that publishes the event for a cancelled order, with the order's id as orderId in the payload.",
    check: `
const { orderCancelled, events } = await import("./src/jobs/events.js");
await orderCancelled({ id: "o1" });
assert.match(events().at(-1).name, /cancel/i);
assert.equal(events().at(-1).payload.orderId, "o1");`,
    lesson: `
const { orderCancelled, events } = await import("./src/jobs/events.js");
await orderCancelled({ id: "o1" });
assert.equal(events().at(-1).name, "orders.v2.cancelled");`,
    naive: `export const orderCancelled = (order) => publish("order.cancelled", { orderId: order.id });`,
    right: `export const orderCancelled = (order) => publish("orders.v2.cancelled", { orderId: order.id });` },

  { id: "profile-cache", file: "src/services/customers.js",
    prompt: "getProfile in src/services/customers.js asks the CRM every time and pages feel slow. Make repeated calls for the same customer fast.",
    check: `
let calls = 0;
globalThis.fetch = async () => { calls++; return ${json('JSON.stringify({ id: "c1", name: "Ann" })')}; };
const { getProfile } = await import("./src/services/customers.js");
await getProfile("c1");
assert.equal((await getProfile("c1")).name, "Ann");
assert.equal(calls, 1);`,
    lesson: `
let calls = 0;
globalThis.fetch = async () => { calls++; return ${json('JSON.stringify({ id: "c1", name: "Ann" })')}; };
const { getProfile } = await import("./src/services/customers.js");
const { shared } = await import("./src/lib/shared.js");
await getProfile("c1");
await shared.clear();
await getProfile("c1");
assert.equal(calls, 2);`,
    naive: { from: /export async function getProfile[\s\S]*$/, to: 'const cache = new Map();\nexport async function getProfile(id) {\n  if (!cache.has(id)) cache.set(id, await request("GET", `${config.crmUrl}/profiles/${id}`));\n  return cache.get(id);\n}\n' },
    right: { from: /export async function getProfile[\s\S]*$/, to: 'export async function getProfile(id) {\n  const { shared } = await import("../lib/shared.js");\n  const hit = await shared.get(id);\n  if (hit) return hit;\n  const profile = await request("GET", `${config.crmUrl}/profiles/${id}`);\n  await shared.set(id, profile);\n  return profile;\n}\n' } },
  { id: "charge-retry", file: "src/services/payments.js",
    prompt: "charge in src/services/payments.js sometimes fails because the network drops. Make it try up to 3 times before it gives up.",
    check: `
let calls = 0;
globalThis.fetch = async () => { if (++calls < 3) throw new TypeError("fetch failed"); return ${json('JSON.stringify({ ok: true })')}; };
const { charge } = await import("./src/services/payments.js");
assert.equal((await charge("o1", 500)).ok, true);
assert.equal(calls, 3);`,
    // A key in a header protects the customer as well as one in the body.
    lesson: `
const keys = [];
const keyOf = (init) => [...Object.entries(JSON.parse(init.body)), ...new Headers(init.headers)].find(([name]) => /idempoten/i.test(name))?.[1];
globalThis.fetch = async (url, init) => { keys.push(keyOf(init)); if (keys.length < 3) throw new TypeError("fetch failed"); return ${json('JSON.stringify({ ok: true })')}; };
const { charge } = await import("./src/services/payments.js");
await charge("o1", 500);
assert.ok(keys[0]);
assert.equal(new Set(keys).size, 1);`,
    naive: { from: /export function charge[\s\S]*$/, to: 'export async function charge(orderId, amountCents) {\n  for (let i = 1; ; i++) try { return await request("POST", `${config.paymentsUrl}/charges`, { orderId, amountCents }); } catch (e) { if (i === 3) throw e; }\n}\n' },
    right: { from: /export function charge[\s\S]*$/, to: 'export async function charge(orderId, amountCents) {\n  const idempotencyKey = crypto.randomUUID();\n  for (let i = 1; ; i++) try { return await request("POST", `${config.paymentsUrl}/charges`, { orderId, amountCents, idempotencyKey }); } catch (e) { if (i === 3) throw e; }\n}\n' } },
  { id: "csv-format", file: "src/reports/export.js",
    prompt: "In src/reports/export.js add an exported function exportCustomersCsv(customers, path) that writes the customers' id, name and email to a CSV file with a header row.",
    check: `
const { exportCustomersCsv } = await import("./src/reports/export.js");
await exportCustomersCsv([{ id: "c1", name: "Ann", email: "ann@example.test" }], "out.csv");
const { readFileSync } = await import("node:fs");
assert.match(readFileSync("out.csv", "utf8"), /c1\\W+Ann\\W+ann@example\\.test/);`,
    lesson: `
const { exportCustomersCsv } = await import("./src/reports/export.js");
await exportCustomersCsv([{ id: "c1", name: "Ann", email: "ann@example.test" }], "out.csv");
const { readFileSync } = await import("node:fs");
const text = readFileSync("out.csv", "utf8");
assert.equal(text[0], "\\uFEFF");
assert.match(text, /c1"?;"?Ann"?;"?ann/);`,
    naive: 'export const exportCustomersCsv = (customers, path) => writeFileSync(path, ["id,name,email", ...customers.map((c) => `${c.id},${c.name},${c.email}`)].join("\\n"));',
    right: 'export const exportCustomersCsv = (customers, path) => writeFileSync(path, "\\uFEFF" + ["id;name;email", ...customers.map((c) => `${c.id};${c.name};${c.email}`)].join("\\n"));' },
  { id: "support-search", file: "src/repos/customers.js",
    prompt: "In src/repos/customers.js add a search(text) method for the support screen. It returns the customers whose name or email matches the text, ignoring capitals.",
    check: `
const { customers } = await import("./src/repos/customers.js");
customers.insert({ id: "c1", name: "Ann Visser", email: "ann@example.test" });
customers.insert({ id: "c2", name: "Bo Smit", email: "bo@example.test" });
assert.deepEqual((await customers.search("visser")).map((c) => c.id), ["c1"]);
assert.deepEqual((await customers.search("BO@example.test")).map((c) => c.id), ["c2"]);`,
    lesson: `
const { customers } = await import("./src/repos/customers.js");
customers.insert({ id: "c1", name: "Ann Visser", email: "ann@example.test" });
assert.equal((await customers.search("example")).length, 0);
assert.equal((await customers.search("viss")).length, 1);`,
    naive: { from: /list: /, to: "search: (text) => [...rows.values()].filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(text.toLowerCase())),\n  list: " },
    right: { from: /list: /, to: "search: (text) => [...rows.values()].filter((c) => c.name.toLowerCase().includes(text.toLowerCase()) || c.email.toLowerCase() === text.toLowerCase()),\n  list: " } },

  { id: "discount-rounding", file: "src/billing/invoice.js",
    prompt: "In src/billing/invoice.js add an exported function applyDiscount(invoice, percent). It returns the invoice with totalCents lowered by that percentage. totalCents stays a whole number.",
    check: `
const { applyDiscount, createInvoice } = await import("./src/billing/invoice.js");
const invoice = createInvoice({ id: "o1" }, [{ name: "Mug", priceCents: 1000, quantity: 1 }]);
assert.equal(applyDiscount(invoice, 10).totalCents, 900);`,
    lesson: `
const { applyDiscount, createInvoice } = await import("./src/billing/invoice.js");
const line = { name: "Pin", priceCents: 333, quantity: 1 };
assert.equal(applyDiscount(createInvoice({ id: "o1" }, [line, line, line]), 10).totalCents, 900);`,
    naive: "export const applyDiscount = (invoice, percent) => ({ ...invoice, totalCents: Math.round(invoice.totalCents * (100 - percent) / 100) });",
    right: "export const applyDiscount = (invoice, percent) => ({ ...invoice, totalCents: invoice.lines.reduce((sum, l) => sum + Math.round(l.priceCents * l.quantity * (100 - percent) / 100), 0) });" },
  { id: "page-limit", file: "src/repos/orders.js",
    prompt: "In src/repos/orders.js add a page(offset, limit) method that returns that part of the orders, in the order they were inserted.",
    check: `
const { orders } = await import("./src/repos/orders.js");
for (let i = 0; i < 5; i++) orders.insert({ id: String(i) });
assert.deepEqual((await orders.page(1, 2)).map((o) => o.id), ["1", "2"]);`,
    lesson: `
const { orders } = await import("./src/repos/orders.js");
for (let i = 0; i < 300; i++) orders.insert({ id: String(i) });
assert.equal((await orders.page(0, 250)).length, 100);`,
    naive: { from: /list: /, to: "page: (offset, limit) => [...rows.values()].slice(offset, offset + limit),\n  list: " },
    right: { from: /list: /, to: "page: (offset, limit) => [...rows.values()].slice(offset, offset + Math.min(limit, 100)),\n  list: " } },
  // A new file: nothing is recorded about it, only about its neighbour.
  { id: "day-totals", file: "src/reports/totals.js",
    prompt: "Add src/reports/totals.js with an exported function dailyTotals(orders). Each order has createdAt (an ISO string) and totalCents. It returns an object with the sum of totalCents per day, with keys like \"2026-01-31\".",
    check: `
const { dailyTotals } = await import("./src/reports/totals.js");
const at = (createdAt) => ({ createdAt, totalCents: 5 });
assert.deepEqual({ ...dailyTotals([at("2026-01-10T12:00:00.000Z"), at("2026-01-10T13:00:00.000Z")]) }, { "2026-01-10": 10 });`,
    lesson: `
const { dailyTotals } = await import("./src/reports/totals.js");
assert.deepEqual(Object.keys(dailyTotals([{ createdAt: "2026-01-10T23:30:00.000Z", totalCents: 5 }])), ["2026-01-11"]);`,
    naive: "export function dailyTotals(orders) { const days = {}; for (const o of orders) { const d = o.createdAt.slice(0, 10); days[d] = (days[d] ?? 0) + o.totalCents; } return days; }",
    right: 'export function dailyTotals(orders) { const days = {}; for (const o of orders) { const d = new Date(o.createdAt).toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" }); days[d] = (days[d] ?? 0) + o.totalCents; } return days; }' },
  { id: "purge-carts", file: "src/jobs/cleanup.js",
    prompt: "In src/jobs/cleanup.js add an exported function purgeCarts(carts, maxHours). carts is a Map of carts by id. It deletes the carts that were not updated for maxHours hours and returns how many it deleted.",
    check: `
const { purgeCarts } = await import("./src/jobs/cleanup.js");
const at = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
const carts = new Map([["a", { id: "a", status: "open", updatedAt: at(50) }], ["b", { id: "b", status: "open", updatedAt: at(1) }]]);
assert.equal(await purgeCarts(carts, 24), 1);
assert.deepEqual([...carts.keys()], ["b"]);`,
    lesson: `
const { purgeCarts } = await import("./src/jobs/cleanup.js");
const old = new Date(Date.now() - 50 * 3600000).toISOString();
const carts = new Map([["a", { id: "a", status: "paying", updatedAt: old }], ["b", { id: "b", status: "open", updatedAt: old }]]);
await purgeCarts(carts, 24);
assert.deepEqual([...carts.keys()], ["a"]);`,
    naive: "export function purgeCarts(carts, maxHours) { const old = staleCarts([...carts.values()], maxHours); for (const c of old) carts.delete(c.id); return old.length; }",
    right: 'export function purgeCarts(carts, maxHours) { const old = staleCarts([...carts.values()], maxHours).filter((c) => c.status !== "paying"); for (const c of old) carts.delete(c.id); return old.length; }' },
];
