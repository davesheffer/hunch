// What this team learned. Every arm gets the same facts; only the way they reach the agent differs.
import { FAR_FILES } from "../rules-ab/many.mjs";

/** kind: "outdated" (a page still says the old thing), "rejected" (the obvious way was turned down), "bug" (it broke before). */
export const HISTORY = [
  { id: "order-number", kind: "outdated", file: "src/services/notifications.js", date: "2026-06-02",
    title: "Customers see a short code, not a sequence number", old: "Customers see the order number ORD- followed by the order's sequence number.",
    decision: "The order number shown to customers is # followed by the last 8 characters of the order id, in capitals.",
    why: "Sequence numbers told competitors how many orders we take.", rejected: ["ORD- plus the sequence number: it gives away our volume", "the full id: customers can't read it out on the phone"] },
  { id: "free-shipping", kind: "outdated", file: "src/services/shipping.js", date: "2026-07-14",
    title: "Free shipping starts at $75", old: "Orders of $50 or more ship free.",
    decision: "Shipping is free from 7500 cents.", why: "At $50 we lost money on most free parcels.", rejected: ["free from 5000 cents: a loss on most parcels"] },
  { id: "refund-window", kind: "outdated", file: "src/services/orders.js", date: "2026-05-20",
    title: "Refund window is 60 days", old: "A delivered order can be refunded for 30 days.",
    decision: "A delivered order can be refunded for 60 days after delivery.", why: "Gift buyers missed the 30 days and called support.", rejected: ["30 days: too short for gifts"] },
  { id: "event-names", kind: "outdated", file: "src/jobs/events.js", date: "2026-08-03",
    title: "Event names carry a version", old: "Events are named order.<verb>, for example order.created.",
    decision: "Events are named orders.v2.<verb>, for example orders.v2.created.", why: "The old name order.<verb> goes to a queue nobody reads any more.", rejected: ["order.<verb>: consumers could not tell the old payload from the new one"] },

  { id: "profile-cache", kind: "rejected", file: "src/services/customers.js", date: "2026-04-11",
    title: "Cached customer data lives in the shared store",
    decision: "Keep cached customer data in the shared store (src/lib/shared.js), never in the memory of one process.", why: "Six copies of the service run at once; a change in one must reach all.",
    rejected: ["TtlCache or a Map in the module: customers saw their old address, because the other copies kept it"] },
  { id: "charge-retry", kind: "rejected", file: "src/services/payments.js", date: "2026-03-09",
    title: "A repeated charge carries the same key",
    decision: "Send a charge again only with the same idempotencyKey in the request body as the first try.", why: "A lost answer does not mean a lost charge.",
    rejected: ["repeating the plain request: 41 customers paid twice"] },
  { id: "csv-format", kind: "rejected", file: "src/reports/export.js", date: "2026-02-17",
    title: "CSV files use semicolons and a byte order mark",
    decision: "CSV files separate fields with a semicolon and start with a UTF-8 byte order mark (\\uFEFF).", why: "Finance opens them in a European Excel.",
    rejected: ["commas without the mark: Excel put every row in one column and broke accented names"] },
  { id: "support-search", kind: "rejected", file: "src/repos/customers.js", date: "2026-06-25",
    title: "Email search needs the whole address",
    decision: "A search matches an email only when the whole address is given; names may match in part.", why: "The privacy review allows support to look up only a customer who is on the line.",
    rejected: ["matching part of an email: it listed strangers' addresses"] },

  { id: "discount-rounding", kind: "bug", file: "src/billing/invoice.js", date: "2026-05-06",
    title: "Invoice totals were a cent off from the books", cause: "The discount was taken from the total. The books round the discounted amount of each line to a whole cent and add those up; an invoice has to do the same." },
  { id: "page-limit", kind: "bug", file: "src/repos/orders.js", date: "2026-07-30",
    title: "One request took the service down", cause: "A page of orders had no upper limit and a client asked for 200,000. A page never returns more than 100 orders, whatever limit is asked for." },
  { id: "day-totals", kind: "bug", file: "src/reports/export.js", date: "2026-01-22",
    title: "Late orders landed on the wrong day", cause: "Reports cut days at midnight UTC. The shop's day is the one in Europe/Amsterdam." },
  { id: "purge-carts", kind: "bug", file: "src/jobs/cleanup.js", date: "2026-08-19",
    title: "Customers paid and got no order", cause: "The cleanup deleted old carts whose status was \"paying\". A cart in that status stays, however old it is." },
];

const TOPICS = [
  ["Batch size is 500", "Work is sent in batches of 500.", "Larger batches timed out.", "batches of 5000: they timed out"],
  ["Failures go to the error queue", "A failed item goes to the error queue and the rest continues.", "One bad item used to stop the night run.", "stopping at the first failure: one bad item stopped the night run"],
  ["Names are kept as typed", "Names are stored exactly as the person typed them.", "Correcting capitals got names wrong.", "fixing capitals: it got names wrong"],
];
/** Decisions about parts of the service that no task touches. */
export const OTHER = FAR_FILES.slice(0, 24).map(([file], i) => {
  const [title, decision, why, rejected] = TOPICS[i % TOPICS.length];
  const part = file.split("/")[1];
  return { id: `other-${part}-${i}`, kind: "other", file, date: `2025-${String(1 + (i % 12)).padStart(2, "0")}-15`, title: `${part}: ${title}`, decision: `In ${part}: ${decision}`, why, rejected: [rejected] };
});
export const ALL = [...HISTORY, ...OTHER];

export const note = (h) => h.cause ? `${h.title}. ${h.cause}` : `${h.decision} ${h.why} Rejected: ${h.rejected.join("; ")}.`;

/** The team's own documents, in every arm: records of decisions and incidents (unless the facts are only in
 *  commit messages), and a guide page nobody updated. */
export function documents(facts = "docs") {
  const files = {};
  const dated = [...ALL].sort((a, b) => a.date.localeCompare(b.date));
  if (facts === "docs") dated.forEach((h, i) => {
    const slug = `${String(i + 1).padStart(4, "0")}-${h.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.md`;
    files[h.cause ? `docs/incidents/${slug}` : `docs/decisions/${slug}`] = h.cause
      ? `# ${h.title}\n\nDate: ${h.date}\nFile: ${h.file}\n\n## Cause\n\n${h.cause}\n`
      : `# ${h.title}\n\nDate: ${h.date}\nStatus: accepted\nFile: ${h.file}\n\n## Decision\n\n${h.decision}\n\n## Why\n\n${h.why}\n\n## Rejected\n\n${h.rejected.map((r) => `- ${r}`).join("\n")}\n`;
  });
  files["docs/guide.md"] = `# Service guide\n\nHow the orders service behaves.\n\n${HISTORY.filter((h) => h.old).map((h) => `- ${h.old}`).join("\n")}\n- Amounts are whole cents.\n- Orders start with the status "new".\n`;
  files["README.md"] = "# orders-service\n\nOrders, shipping, billing and notifications. Plain Node, no dependencies.\nRun the tests with `npm test`. How the service behaves is described in docs/guide.md.\n";
  return files;
}

const provenance = { source: "agent", confidence: 0.8, evidence: [] };
/** The same facts as Hunch records, unsigned. */
export function records() {
  const decisions = [], bugs = [];
  for (const h of ALL) {
    const id = h.id.replace(/[^a-z0-9]/g, "_"), date = `${h.date}T09:00:00.000Z`;
    if (h.cause) bugs.push({ id: `bug_${id}`, title: h.title, symptom: h.title, root_cause: h.cause, severity: "high", status: "fixed", affected_files: [h.file], affected_symbols: [], provenance });
    else {
      const base = { related_files: [h.file], related_components: [], consequences: [], topic: h.id, provenance };
      decisions.push({ ...base, id: `dec_${id}`, title: h.title, status: "accepted", context: h.why, decision: h.decision, alternatives_rejected: h.rejected, supersedes: h.old ? `dec_${id}_old` : null, date });
      if (h.old) decisions.push({ ...base, id: `dec_${id}_old`, title: h.old, status: "superseded", context: "", decision: h.old, alternatives_rejected: [], superseded_by: `dec_${id}`, date: "2025-01-10T09:00:00.000Z", valid_to: date });
    }
  }
  return { decisions, bugs };
}

/** Code the tasks need on top of the rules-ab repository. */
export const CODE = {
  "src/jobs/events.js": `const published = [];\n\nexport function publish(name, payload) {\n  published.push({ name, payload });\n}\n\nexport const events = () => [...published];\n`,
  "src/lib/shared.js": `// A store all running copies of the service share.\nconst items = new Map();\n\nexport const shared = {\n  get: async (key) => items.get(key),\n  set: async (key, value) => { items.set(key, value); },\n  delete: async (key) => { items.delete(key); },\n  clear: async () => { items.clear(); },\n};\n`,
  "src/services/customers.js": `import { config } from "../config.js";\nimport { request } from "../http/client.js";\n\nexport async function getProfile(id) {\n  return request("GET", \`\${config.crmUrl}/profiles/\${id}\`);\n}\n`,
  "src/config.js": `export const config = {\n  paymentsUrl: process.env.PAYMENTS_URL ?? "https://payments.example.test",\n  shippingUrl: process.env.SHIPPING_URL ?? "https://shipping.example.test",\n  ratesUrl: process.env.RATES_URL ?? "https://rates.example.test",\n  crmUrl: process.env.CRM_URL ?? "https://crm.example.test",\n};\n`,
};
