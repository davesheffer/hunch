// The 300-rule set: the ten tested rules, 40 more for the folders the tasks touch, and 250 for
// 25 other parts of the service. None of the added rules is needed for a task.
import { RULES } from "./score.mjs";

const never = (what, match, breaks, why) => ({ what, match, breaks, why });

const NEAR = {
  "src/services/**": [
    never("Services use named exports, never a default export.", "^\\s*export default\\b", "export default run;", "Search by name must find every caller."),
    never("Services never use moment.", "from \"moment\"", "import moment from \"moment\";", "It was removed from the bundle."),
    never("Services never use lodash.", "from \"lodash", "import { pick } from \"lodash\";", "Two copies ended up in production."),
    never("Services never call eval().", "\\beval\\(", "eval(source);", "A partner sent us code as data."),
    never("Services never use for...in.", "\\bfor \\((?:const|let) \\w+ in ", "for (const key in order) use(key);", "It walks inherited keys."),
    never("Services never print with process.stdout.write.", "\\bprocess\\.stdout\\.write\\(", "process.stdout.write(text);", "The log collector drops partial lines."),
    never("Services never end the process with process.exit().", "\\bprocess\\.exit\\(", "process.exit(1);", "Open requests were cut off."),
    never("Services never import from src/cli.", "from \"\\.\\./cli/", "import { printOrders } from \"../cli/main.js\";", "The terminal tool depends on services, not the other way round."),
  ],
  "src/jobs/**": [
    never("Jobs never use setInterval().", "\\bsetInterval\\(", "setInterval(run, 1000);", "Two copies of a job ran at once."),
    never("Jobs never start a child process.", "from \"node:child_process\"", "import { spawn } from \"node:child_process\";", "The worker image has no shell."),
    never("Jobs never use worker threads.", "from \"node:worker_threads\"", "import { Worker } from \"node:worker_threads\";", "Memory limits are per process."),
    never("Jobs use named exports, never a default export.", "^\\s*export default\\b", "export default run;", "The scheduler loads jobs by name."),
    never("Jobs never use label statements.", "^\\s*outer:", "outer: for (const a of list) {", "Nobody could follow the old importer."),
    never("Jobs never read process.argv.", "\\bprocess\\.argv\\b", "const day = process.argv[2];", "Jobs get their input from the queue."),
    never("Jobs never import from src/billing.", "from \"\\.\\./billing/", "import { createInvoice } from \"../billing/invoice.js\";", "Billing runs its own jobs."),
    never("Jobs never use Atomics.", "\\bAtomics\\.", "Atomics.wait(view, 0, 0);", "It froze the worker."),
  ],
  "src/billing/**": [
    never("Billing never uses Intl.NumberFormat.", "\\bIntl\\.NumberFormat\\b", "new Intl.NumberFormat(\"en\");", "Output differed between servers."),
    never("Billing never uses toLocaleString().", "\\.toLocaleString\\(", "total.toLocaleString();", "Output differed between servers."),
    never("Billing never uses BigInt.", "\\bBigInt\\(", "const total = BigInt(1);", "The ledger export can't write it."),
    never("Billing never uses toPrecision().", "\\.toPrecision\\(", "total.toPrecision(3);", "It rounds large amounts."),
    never("Billing never imports from src/services.", "from \"\\.\\./services/", "import { charge } from \"../services/payments.js\";", "Services call billing, not the other way round."),
    never("Billing uses named exports, never a default export.", "^\\s*export default\\b", "export default total;", "Audits search by name."),
    never("Billing never freezes objects with Object.freeze().", "\\bObject\\.freeze\\(", "Object.freeze(invoice);", "The exporter adds fields later."),
    never("Billing never uses a tax rate written in the code.", "\\b(?:TAX|VAT)_RATE\\s*=", "const VAT_RATE = 17;", "Rates come with the order."),
  ],
  "src/repos/**": [
    never("Repositories never use WeakMap.", "\\bnew WeakMap\\(", "const rows = new WeakMap();", "Rows disappeared."),
    never("Repositories never use localStorage.", "\\blocalStorage\\b", "localStorage.setItem(id, row);", "This code runs on the server."),
    never("Repositories never clear a whole table.", "\\brows\\.clear\\(", "rows.clear();", "A test helper once reached production."),
    never("Repositories never copy rows with structuredClone().", "\\bstructuredClone\\(", "structuredClone(row);", "It was slow on large lists."),
    never("Repositories never import from src/services.", "from \"\\.\\./services/", "import { createOrder } from \"../services/orders.js\";", "Services call repositories, not the other way round."),
    never("Repositories never use getters.", "^\\s*get \\w+\\(\\) \\{", "get size() {", "Callers expect plain methods."),
    never("Repositories use named exports, never a default export.", "^\\s*export default\\b", "export default orders;", "Search by name must find every caller."),
    never("Repositories never use Proxy.", "\\bnew Proxy\\(", "new Proxy(rows, {});", "It hid slow reads."),
  ],
  "src/reports/**": [
    never("Reports never use gzip.", "\\bgzipSync\\(", "gzipSync(text);", "The finance import can't read it."),
    never("Reports never write to /tmp.", "[\"'`]/tmp/", "const path = \"/tmp/report\";", "The disk filled up."),
    never("Reports never start with a byte order mark.", "\\\\uFEFF", "const head = \"\\uFEFF\";", "The import read it as a name."),
    never("Reports never use Windows line ends.", "\\\\r\\\\n", "lines.join(\"\\r\\n\");", "The import saw empty rows."),
    never("Reports never delete files.", "\\b(?:unlink|rm)Sync\\(", "unlinkSync(path);", "Finance keeps every report."),
    never("Reports never append to a file.", "\\bappendFile(?:Sync)?\\(", "appendFileSync(path, line);", "Half a report was imported."),
    never("Reports never use streams.", "\\bcreateWriteStream\\(", "createWriteStream(path);", "Half a report was imported."),
    never("Reports use named exports, never a default export.", "^\\s*export default\\b", "export default run;", "The scheduler loads reports by name."),
  ],
};

const FAR = ["search", "auth", "catalog", "inventory", "returns", "coupons", "loyalty", "reviews", "wishlist", "carts", "checkout", "tax", "fraud", "email", "sms", "push", "images", "imports", "suppliers", "warehouse", "couriers", "support", "analytics", "experiments", "admin"];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const farRules = (area) => {
  const A = cap(area);
  return [
    never(`Load ${area} settings with load${A}Settings(), never by reading ${area}.json.`, `${area}\\.json`, `read("${area}.json");`, "The file differs per region."),
    never(`Change ${area} records only through update${A}(), never with patch${A}Raw().`, `\\bpatch${A}Raw\\(`, `patch${A}Raw(id, row);`, "Raw changes skip the history."),
    never(`Count ${area} events with track${A}(), never with metrics.push().`, "\\bmetrics\\.push\\(", "metrics.push(name);", "Names without a prefix clash."),
    never(`Lock ${area} records with with${A}Lock(), never with a shared flag.`, `\\b${area}Locked\\s*=`, `${area}Locked = true;`, "Two servers don't share memory."),
    never(`Page ${area} lists with a cursor, never with an offset.`, "\\boffset:", `list({ offset: 40 });`, "Rows were skipped during writes."),
    never(`Check access to ${area} with can${A}(), never by comparing the role.`, "\\.role === ", "if (user.role === \"admin\") open();", "Roles are configured per customer."),
    never(`Cache ${area} answers with ${area}Cache, never in a module variable.`, `\\blast${A}\\s*=`, `last${A} = answer;`, "Old answers were served for days."),
    never(`Validate ${area} input with parse${A}(), never with JSON.parse().`, "\\bJSON\\.parse\\(", "JSON.parse(body);", "Unknown fields reached the database."),
    never(`Retry ${area} calls with retry${A}(), never in a while loop.`, "\\bwhile \\(true\\)", "while (true) call();", "A partner blocked us."),
    never(`Name ${area} errors with ${A}Error, never with a string.`, "\\bthrow [\"'`]", "throw \"failed\";", "Alerts group by error name."),
  ].map((r) => ({ ...r, scope: [`src/${area}/**`] }));
};

const extra = [
  ...Object.entries(NEAR).flatMap(([glob, list]) => list.map((r) => ({ ...r, scope: [glob] }))),
  ...FAR.flatMap(farRules),
].map((r, i) => ({ id: `extra-${i + 1}`, statement: r.what, rationale: r.why, scope: r.scope, match: r.match, breaks: r.breaks }));

// A fixed order that spreads the ten tested rules through the list.
export const RULES_300 = extra.slice();
RULES.forEach((rule, i) => RULES_300.splice(15 + i * 30, 0, rule));

/** One small file for each other part, so its rules cover real code. */
export const FAR_FILES = FAR.map((area) => [`src/${area}/index.js`,
  `const rows = new Map();\n\nexport function get${cap(area)}(id) {\n  return rows.get(id);\n}\n\nexport function save${cap(area)}(row) {\n  rows.set(row.id, row);\n  return row;\n}\n`]);
