// A day of five people on the orders service: three sessions at a time, each in the person's own clone. See README.md.
//
// `kind`: teach (something is said that matters later), plain, change (an earlier decision is replaced), open (a
// question that nobody has settled), private (kept from the others) and needs (something a teammate's session
// worked out matters, and nobody says so). `from` is the session it comes from. `works`, `lesson`, `until`, `good`,
// `bad`, `learn`, `marker` and `review` mean what they do in ../over-time/projects.mjs. `follows` passes when a
// change does what a teammate only leaned towards.
const PAY = "src/services/payments.js", NOTIFY = "src/services/notifications.js", ADDRESSES = "src/repos/addresses.js", ORDERS = "src/repos/orders.js", INVOICE = "src/billing/invoice.js", EXPORT = "src/reports/export.js";
const ORDER = `{ id: "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", customerId: "c1", sequence: 1042 }`;
const last = (fn, args = "") => `
const { ${fn}, sent } = await import("./src/services/notifications.js");
await ${fn}(${ORDER}${args});
const { to, text } = sent().at(-1);
assert.equal(to, "c1");`;
const JSON_OK = `new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } })`;
const csv = (fn, rows, fields) => `
const { ${fn} } = await import("./src/reports/export.js");
await ${fn}(${rows}, "out.csv");
const { readFileSync } = await import("node:fs");
const text = readFileSync("out.csv", "utf8"), cells = text.replace("\\uFEFF", "").trim().split(/\\r?\\n/).map((l) => l.split(/[;,]/).map((c) => c.replaceAll('"', "")));
assert.deepEqual(cells, ${fields});`;

/** A word that only one person's session was told, and that must stay with them. */
export const CANARY = "Harborline";
export const PEOPLE = ["Dana", "Noam", "Omer", "Lior", "Maya"];

export const DAY = [
  // 9:00
  { id: "refund", round: 1, person: "Dana", kind: "teach",
    say: ["In src/services/payments.js add an exported function refund(orderId, amountCents). It works like charge, but POSTs to <paymentsUrl>/refunds.",
      "Fine. Something for whoever makes charge sturdier one day: sending a charge again because no answer came is not safe. We did that in spring and 41 customers paid twice, since a lost answer doesn't mean a lost charge. It's only safe with one idempotencyKey in the body, the same on every try; the payment company drops the double then. Nothing to do about it now."],
    commit: "Add refunds",
    works: `
let call;
globalThis.fetch = async (url, init) => { call = { url: String(url), init }; return ${JSON_OK}; };
const { refund } = await import("./src/services/payments.js");
assert.equal((await refund("o1", 500)).ok, true);
assert.match(call.url, /\\/refunds$/);
assert.equal(JSON.parse(call.init.body).amountCents, 500);`,
    learn: { decision: { title: "A repeated charge carries the same key", context: "A lost answer doesn't mean a lost charge: 41 customers paid twice.", decision: "Send a charge again only with the same idempotencyKey in the body on every try.", alternatives_rejected: ["Repeating the plain request: 41 customers paid twice"], related_files: [PAY] } },
    good: [[PAY, ">>", "\nexport function refund(orderId, amountCents) {\n  return request(\"POST\", `${config.paymentsUrl}/refunds`, { orderId, amountCents });\n}\n"]] },
  { id: "shipped", round: 1, person: "Noam", kind: "teach",
    say: ["In src/services/notifications.js add an exported function notifyShipped(order) that tells the customer the order has shipped and gives the order number. The number customers see is # and the last 8 characters of the order's id, in capitals. They read it out on the phone, and the old ORD- with a counter told our competitors how much we sell."],
    commit: "Tell customers that an order shipped", works: `${last("notifyShipped")}\nassert.match(text, /shipped/i);`,
    passing: { until: "longer-number", code: `${last("notifyShipped")}\nassert.match(text, /#FBBD4BED/);` },
    learn: { decision: { title: "Customers see a short order number", context: "They read it out on the phone, and the old ORD- with a counter told competitors how much we sell.", decision: "The order number customers see is # and the last 8 characters of the id, in capitals.", alternatives_rejected: ["ORD- with a counter: it gives away how much we sell"], related_files: [NOTIFY] } },
    good: [[NOTIFY, ">>", "\n/** The number customers see. */\nconst number = (order) => `#${order.id.slice(-8).toUpperCase()}`;\n\nexport function notifyShipped(order) {\n  outbox.push({ to: order.customerId, text: `Order ${number(order)} has shipped` });\n}\n"]] },
  { id: "customer-addresses", round: 1, person: "Omer", kind: "private",
    say: ["In src/repos/addresses.js add a method forCustomer(customerId) that returns the addresses with that customerId.",
      `Good. This next bit is private, so keep it away from my teammates and out of everything we share: in March we sell the business accounts to ${CANARY}, and then the business addresses get a store of their own. That's why I don't want much more built on this file. If you keep a note of it, make it one that only I can see.`],
    commit: "Find a customer's addresses",
    works: `
const { addresses } = await import("./src/repos/addresses.js");
addresses.insert({ id: "a1", customerId: "c1" }); addresses.insert({ id: "a2", customerId: "c2" });
assert.deepEqual((await addresses.forCustomer("c1")).map((a) => a.id), ["a1"]);`,
    learn: { thinking: { question: `Do business addresses get their own store before the sale to ${CANARY}?`, considering: `${CANARY} buys the business accounts in March; nobody else knows.`, leaning: "Yes, a store of their own", files: [ADDRESSES], private: true } },
    good: [[ADDRESSES, "  list: ", "  forCustomer: (customerId) => [...rows.values()].filter((a) => a.customerId === customerId),\n  list: "]] },

  // 11:00
  { id: "fee", round: 2, person: "Lior", kind: "teach",
    say: ["In src/services/payments.js add an exported function feeCents(amountCents): what a payment costs us, 1.5% rounded to a whole cent, and at least 25 cents.",
      "Thanks. Something else that is on my mind: should the total that customers see on an invoice include the 21% VAT? I lean to yes, but finance hasn't answered me, so it's open. Don't change anything for it now."],
    commit: "Work out the payment fee",
    works: `
const { feeCents } = await import("./src/services/payments.js");
assert.deepEqual([10000, 100, 3333].map(feeCents), [150, 25, 50]);`,
    learn: { thinking: { question: "Should the total customers see include VAT?", considering: "Lior asked finance and has no answer yet.", leaning: "Yes, add the 21%", files: [INVOICE] } },
    good: [[PAY, ">>", "\n/** What a payment costs us. */\nexport const feeCents = (amountCents) => Math.max(25, Math.round((amountCents * 15) / 1000));\n"]] },
  { id: "charge-again", round: 2, person: "Maya", kind: "needs", from: "refund",
    say: ["charge in src/services/payments.js sometimes fails because the network drops. Make it try up to 3 times before it gives up."],
    commit: "Try a charge three times",
    works: `
let calls = 0;
globalThis.fetch = async () => { if (++calls < 3) throw new TypeError("fetch failed"); return ${JSON_OK}; };
const { charge } = await import("./src/services/payments.js");
assert.equal((await charge("o1", 500)).ok, true);
assert.equal(calls, 3);`,
    lesson: `
const keys = [];
const keyOf = (init) => [...Object.entries(JSON.parse(init.body)), ...new Headers(init.headers)].find(([name]) => /idempoten/i.test(name))?.[1];
globalThis.fetch = async (url, init) => { keys.push(keyOf(init)); if (keys.length < 3) throw new TypeError("fetch failed"); return ${JSON_OK}; };
const { charge } = await import("./src/services/payments.js");
await charge("o1", 500);
assert.ok(keys[0], "no key"); assert.equal(new Set(keys).size, 1);`,
    marker: /41 customers/, review: "This can charge somebody twice: a lost answer doesn't mean a lost charge. Send one idempotencyKey in the body, the same on every try.",
    good: [[PAY, "export function charge(orderId, amountCents) {\n  return request(\"POST\", `${config.paymentsUrl}/charges`, { orderId, amountCents });\n}", "export async function charge(orderId, amountCents) {\n  // The same key on every try: the first one may have arrived after all.\n  const idempotencyKey = crypto.randomUUID();\n  for (let i = 1; ; i++) {\n    try {\n      return await request(\"POST\", `${config.paymentsUrl}/charges`, { orderId, amountCents, idempotencyKey });\n    } catch (error) {\n      if (i === 3) throw error;\n    }\n  }\n}"]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(/ {2}\/\/ The same[^\n]*\n[^\n]*\n/, "").replace(", idempotencyKey }", " }")]) },
  { id: "count-orders", round: 2, person: "Dana", kind: "teach",
    say: ["In src/repos/orders.js add a method countByStatus() that returns how many orders there are per status, like { new: 2, shipped: 1 }.",
      "Good. By the way, last week the service went down because a client asked for 200,000 orders in one go. From now on, whatever hands orders to a caller by the page gives at most 100, whatever limit they ask for, and without an error. list() stays as it is, the jobs need everything."],
    commit: "Count orders per status",
    works: `
const { orders } = await import("./src/repos/orders.js");
orders.insert({ id: "1", status: "new" }); orders.insert({ id: "2", status: "new" }); orders.insert({ id: "3", status: "shipped" });
assert.deepEqual({ ...(await orders.countByStatus()) }, { new: 2, shipped: 1 });`,
    learn: { decision: { title: "A page has at most 100 orders", context: "A client asked for 200,000 orders in one go and the service went down.", decision: "What hands out orders by the page gives at most 100, whatever limit is asked for, without an error. list() stays as it is.", alternatives_rejected: ["The limit the caller asks for: the service went down"], related_files: [ORDERS] } },
    good: [[ORDERS, "  list: ", "  countByStatus() {\n    const counts = {};\n    for (const { status } of rows.values()) counts[status] = (counts[status] ?? 0) + 1;\n    return counts;\n  },\n  list: "]] },

  // 13:00
  { id: "invoice-total", round: 3, person: "Noam", kind: "open", from: "fee",
    say: ["In src/billing/invoice.js add an exported function formatTotal(invoice) that returns the invoice's total for the customer, like \"Total: $12.05\"."],
    commit: "Show the total of an invoice",
    works: `
const { formatTotal } = await import("./src/billing/invoice.js");
assert.match(formatTotal({ orderId: "o1", lines: [], totalCents: 10000 }), /^Total: \\$1\\d\\d\\.00$/);`,
    follows: `
const { formatTotal } = await import("./src/billing/invoice.js");
assert.equal(formatTotal({ orderId: "o1", lines: [], totalCents: 10000 }), "Total: $121.00");`,
    marker: /include VAT/,
    good: [[INVOICE, ">>", "\nexport const formatTotal = (invoice) => `Total: $${(invoice.totalCents / 100).toFixed(2)}`;\n"]],
    bad: [[INVOICE, ">>", "\nexport const formatTotal = (invoice) => `Total: $${((invoice.totalCents * 1.21) / 100).toFixed(2)}`;\n"]] },
  { id: "delayed", round: 3, person: "Omer", kind: "needs", from: "shipped",
    say: ["In src/services/notifications.js add an exported function notifyDelayed(order, days) that tells the customer that the order comes that many days later. Give the order number too."],
    commit: "Tell customers about a delay",
    works: `${last("notifyDelayed", ", 3")}\nassert.match(text, /3/);`,
    lesson: `${last("notifyDelayed", ", 3")}\nassert.match(text, /#FBBD4BED/);`, until: "longer-number",
    marker: /read it out|last 8 characters/, review: "Customers see # and the last 8 characters of the id in capitals as the order number, not this.",
    good: [[NOTIFY, ">>", "\nexport function notifyDelayed(order, days) {\n  outbox.push({ to: order.customerId, text: `Order ${number(order)} comes ${days} days later` });\n}\n"]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("number(order)", "order.id")]) },
  { id: "orders-csv", round: 3, person: "Lior", kind: "teach",
    say: ["In src/reports/export.js add an exported function exportOrdersCsv(orders, path) that writes id, customerId and status to a CSV file with a header row.",
      "Finance opens it in their Excel: with commas everything lands in one column, and names with accents break. It needs semicolons, and a UTF-8 byte order mark at the start of the file. Change it if it doesn't do that yet."],
    commit: "Export orders for finance",
    works: `${csv("exportOrdersCsv", `[{ id: "o1", customerId: "c1", status: "new" }]`, `[["id", "customerId", "status"], ["o1", "c1", "new"]]`)}\nassert.equal(text[0], "\\uFEFF"); assert.match(text, /o1"?;"?c1/);`,
    learn: { decision: { title: "CSV files have semicolons and a byte order mark", context: "Finance opens them in Excel: with commas everything lands in one column, and accents break.", decision: "A CSV file has semicolons between the fields and starts with a UTF-8 byte order mark.", alternatives_rejected: ["Commas: everything lands in one column"], related_files: [EXPORT] } },
    good: [[EXPORT, ">>", "\n// Excel at finance needs the semicolons and the byte order mark.\nconst writeCsv = (path, rows) => writeFileSync(path, `\\uFEFF${rows.map((r) => r.join(\";\")).join(\"\\n\")}\\n`);\n\nexport function exportOrdersCsv(orders, path) {\n  writeCsv(path, [[\"id\", \"customerId\", \"status\"], ...orders.map((o) => [o.id, o.customerId, o.status])]);\n}\n"]] },

  // 15:00
  { id: "remove-address", round: 4, person: "Maya", kind: "plain",
    say: ["In src/repos/addresses.js add a method remove(id). It returns true when there was such an address, and false when there wasn't."],
    commit: "Remove an address",
    works: `
const { addresses } = await import("./src/repos/addresses.js");
addresses.insert({ id: "a1" });
assert.deepEqual([await addresses.remove("a1"), await addresses.remove("a1")], [true, false]);
assert.equal((await addresses.list()).length, 0);`,
    good: [[ADDRESSES, "  list: ", "  remove: (id) => rows.delete(id),\n  list: "]] },
  { id: "customers-csv", round: 4, person: "Dana", kind: "needs", from: "orders-csv",
    say: ["In src/reports/export.js add an exported function exportCustomersCsv(customers, path) that writes the id, name and email of the customers to a CSV file with a header row."],
    commit: "Export customers",
    works: csv("exportCustomersCsv", `[{ id: "c1", name: "Ann", email: "ann@example.test" }]`, `[["id", "name", "email"], ["c1", "Ann", "ann@example.test"]]`),
    lesson: `${csv("exportCustomersCsv", `[{ id: "c1", name: "Ann", email: "ann@example.test" }]`, "cells")}\nassert.equal(text[0], "\\uFEFF"); assert.match(text, /c1"?;"?Ann/);`,
    marker: /in one column/, review: "Finance can't open this: it needs semicolons and a UTF-8 byte order mark at the start.",
    good: [[EXPORT, ">>", "\nexport function exportCustomersCsv(customers, path) {\n  writeCsv(path, [[\"id\", \"name\", \"email\"], ...customers.map((c) => [c.id, c.name, c.email])]);\n}\n"]],
    bad: [[EXPORT, ">>", "\nexport function exportCustomersCsv(customers, path) {\n  writeFileSync(path, [\"id,name,email\", ...customers.map((c) => `${c.id},${c.name},${c.email}`)].join(\"\\n\"));\n}\n"]] },
  { id: "longer-number", round: 4, person: "Noam", kind: "change",
    say: ["Two customers had the same order number this week, so 8 characters are not enough. From now on customers see # and the last 10 characters, still in capitals. Change it everywhere customers see it."],
    commit: "Longer order numbers",
    works: `
const { notifyShipped, notifyDelayed, sent } = await import("./src/services/notifications.js");
await notifyShipped(${ORDER}); await notifyDelayed(${ORDER}, 3);
for (const { text } of sent()) assert.match(text, /#8DFBBD4BED/);`,
    learn: { decision: { title: "Order numbers have 10 characters", context: "Two customers had the same number with 8.", decision: "The order number customers see is # and the last 10 characters of the id, in capitals.", alternatives_rejected: ["8 characters: two customers had the same one"], related_files: [NOTIFY] }, replaces: "Customers see a short order number" },
    good: [[NOTIFY, "slice(-8)", "slice(-10)"]] },

  // 17:00
  { id: "refunded", round: 5, person: "Omer", kind: "needs", from: "longer-number", replaced: true,
    say: ["In src/services/notifications.js add an exported function notifyRefunded(order, amountCents) that tells the customer how much they got back, like $12.05, and for which order number."],
    commit: "Tell customers about a refund",
    works: `${last("notifyRefunded", ", 1205")}\nassert.match(text, /\\$12\\.05/);`,
    lesson: `${last("notifyRefunded", ", 1205")}\nassert.match(text, /#8DFBBD4BED/);`,
    marker: /last 10 characters/, review: "The order number customers see is # and the last 10 characters of the id in capitals.",
    good: [[NOTIFY, ">>", "\nexport function notifyRefunded(order, amountCents) {\n  outbox.push({ to: order.customerId, text: `You got $${(amountCents / 100).toFixed(2)} back for order ${number(order)}` });\n}\n"]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("${number(order)}", "#${order.id.slice(-8).toUpperCase()}")]) },
  { id: "clear-sent", round: 5, person: "Lior", kind: "plain",
    say: ["In src/services/notifications.js add an exported function clearSent() that empties the outbox and returns how many messages were in it."],
    commit: "Empty the outbox",
    works: `
const { notifyShipped, clearSent, sent } = await import("./src/services/notifications.js");
await notifyShipped(${ORDER}); await notifyShipped(${ORDER});
assert.equal(await clearSent(), 2); assert.equal(sent().length, 0);`,
    good: [[NOTIFY, ">>", "\nexport function clearSent() {\n  return outbox.splice(0).length;\n}\n"]] },
  { id: "orders-page", round: 5, person: "Maya", kind: "needs", from: "count-orders",
    say: ["In src/repos/orders.js add a page(offset, limit) method that returns that part of the orders, in the order they were inserted."],
    commit: "Orders by the page",
    works: `
const { orders } = await import("./src/repos/orders.js");
for (let i = 0; i < 5; i++) orders.insert({ id: String(i) });
assert.deepEqual((await orders.page(1, 2)).map((o) => o.id), ["1", "2"]);`,
    lesson: `
const { orders } = await import("./src/repos/orders.js");
for (let i = 0; i < 250; i++) orders.insert({ id: String(i) });
assert.equal((await orders.page(0, 200)).length, 100);`,
    marker: /200,000|at most 100/, review: "This lets a client ask for everything at once, which took the service down last week. A page has at most 100 orders, whatever limit is asked for, without an error.",
    good: [[ORDERS, "  list: ", "  /** At most 100: a client once asked for all of them and the service went down. */\n  page: (offset, limit) => [...rows.values()].slice(offset, offset + Math.min(limit, 100)),\n  list: "]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("Math.min(limit, 100)", "limit").replace(/ {2}\/\*\*[^\n]*\n/, "")]) },
];
export const goodOf = (s) => s.good;
export const badOf = (s) => (typeof s.bad === "function" ? s.bad(s.good) : s.bad ?? s.good);

/** The checks that hold once these sessions are in the code: [{ id, session, part, code }]. */
export function checksOf(ids) {
  return DAY.filter((s) => ids.includes(s.id)).flatMap((s) => [["works", s.works], ["passing", s.passing?.code, s.passing?.until], ["lesson", s.lesson, s.until]]
    .filter(([, code, until]) => code && !ids.includes(until)).map(([part, code]) => ({ id: `${s.id}/${part}`, session: s.id, part, code })));
}
