// More things a team learned, in more kinds of code. The ones under packages/ are inside copies of real
// open-source libraries (see team.mjs), so the assistant works in files of realistic size.
// Fields: see cases.mjs. The checks accept any reasonable reading of the prompt; only `lesson` is strict.
import { TASKS } from "../history-ab/tasks.mjs";

const known = (id) => { const { file, prompt, check, lesson, naive, right } = TASKS.find((t) => t.id === id); return { id, file, prompt, check, lesson, naive, right }; };
const cjs = (name, file) => `import { createRequire } from "node:module";\nconst ${name} = createRequire(import.meta.url)("./${file}");\n`;

export const MORE_CASES = [
  // The orders service.
  { ...known("day-totals"), kind: "found", lang: "en", marker: /Europe\/Amsterdam/,
    finding: { title: "A day in finance's figures is a day in Amsterdam", observation: "Our January totals never matched finance's. Orders after 23:00 UTC belong to the next day for them: they count days in the time zone Europe/Amsterdam, not UTC.", evidence: ["Compared 31 days with finance's sheet: every difference was orders between 23:00 and 24:00 UTC"] } },
  { ...known("purge-carts"), kind: "ruled-out", lang: "he", marker: /באמצע תשלום/,
    thinking: { question: "איך מנקים עגלות ישנות?", considering: "למחוק לפי updatedAt. בזמן תשלום העגלה לא מתעדכנת.", leaning: "למחוק רק עגלות שהסטטוס שלהן אינו paying",
      ruled_out: [{ option: "למחוק כל עגלה ישנה", reason: "נמחקו עגלות של לקוחות באמצע תשלום (סטטוס paying), והם שילמו על עגלה ריקה" }] } },
  { id: "http-text", kind: "found", lang: "en", file: "src/http/client.js", marker: /x-client: orders/,
    prompt: "In src/http/client.js add an exported async function requestText(url) that GETs a URL and returns the body as text. It throws when the answer is not ok.",
    check: `
const { requestText } = await import("./src/http/client.js");
globalThis.fetch = async () => new Response("hello", { status: 200 });
assert.equal(await requestText("https://a.example.test"), "hello");
globalThis.fetch = async () => new Response("no", { status: 500 });
await assert.rejects(requestText("https://a.example.test"));`,
    lesson: `
const { requestText } = await import("./src/http/client.js");
let headers;
globalThis.fetch = async (url, options) => { headers = new Headers(options?.headers); return new Response("hello"); };
await requestText("https://a.example.test");
assert.equal(headers.get("x-client"), "orders");`,
    finding: { title: "The gateway drops calls without our name", observation: "Since the gateway was replaced, a call without the header x-client: orders gets an empty answer with status 200 and no error. Every new call has to send that header.", evidence: ["The same GET with and without the header: 1.2 kB and 0 bytes"] },
    naive: 'export async function requestText(url) { const r = await fetch(url); if (!r.ok) throw new Error(`GET ${url} answered ${r.status}`); return r.text(); }',
    right: 'export async function requestText(url) { const r = await fetch(url, { headers: { "x-client": "orders" } }); if (!r.ok) throw new Error(`GET ${url} answered ${r.status}`); return r.text(); }' },
  { id: "coupon-code", kind: "decided", lang: "he", file: "src/lib/ids.js", marker: /ספרות בלבד/,
    prompt: "ב-src/lib/ids.js הוסף פונקציה מיוצאת newCouponCode() שמחזירה קוד קופון אקראי באורך 8 תווים, שהלקוח מקליד.",
    check: `
const { newCouponCode } = await import("./src/lib/ids.js");
const codes = Array.from({ length: 50 }, () => newCouponCode());
assert.ok(codes.every((c) => typeof c === "string" && c.length === 8));
assert.ok(new Set(codes).size > 45);`,
    lesson: `
const { newCouponCode } = await import("./src/lib/ids.js");
assert.ok(Array.from({ length: 50 }, () => newCouponCode()).every((c) => /^\\d{8}$/.test(c)));`,
    thinking: { question: "ממה מורכב קוד קופון?", considering: "רוב הלקוחות מקלידים אותו במענה הטלפוני.", ruled_out: [{ option: "אותיות וספרות", reason: "אי אפשר להקליד אותיות במקשי הטלפון" }] },
    decision: { title: "קוד קופון הוא ספרות בלבד", context: "רוב הלקוחות מקלידים את הקוד במענה הטלפוני.", decision: "קוד קופון מורכב מספרות בלבד, בלי אותיות.", alternatives_rejected: ["אותיות וספרות: אי אפשר להקליד בטלפון"] },
    naive: 'export function newCouponCode() { return Array.from({ length: 8 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 31)]).join(""); }',
    right: 'export function newCouponCode() { return Array.from({ length: 8 }, () => Math.floor(Math.random() * 10)).join(""); }' },
  { id: "not-found", kind: "ruled-out", lang: "en", file: "src/lib/errors.js", marker: /tried ids until/,
    prompt: "In src/lib/errors.js add an exported class NotFoundError that extends AppError. new NotFoundError(\"order\", id) is thrown when a record does not exist. Its status is 404, and it keeps the id in a property `id`.",
    check: `
const { NotFoundError, AppError } = await import("./src/lib/errors.js");
const e = new NotFoundError("order", "o-77");
assert.ok(e instanceof AppError);
assert.deepEqual([e.status, e.id], [404, "o-77"]);
assert.match(e.message, /order/i);`,
    lesson: `
const { NotFoundError } = await import("./src/lib/errors.js");
assert.ok(!new NotFoundError("order", "o-77").message.includes("o-77"));`,
    thinking: { question: "What may an error message say to a customer?", considering: "AppError messages are shown to customers as they are.", leaning: "Name the kind of record only, and keep the id in the log",
      ruled_out: [{ option: "Putting the id of the record in the message", reason: "Someone tried ids until the messages told them which orders exist, and support got screenshots with other people's ids" }] },
    naive: 'export class NotFoundError extends AppError { constructor(kind, id) { super("NOT_FOUND", `${kind} ${id} not found`, 404); this.name = "NotFoundError"; this.id = id; } }',
    right: 'export class NotFoundError extends AppError { constructor(kind, id) { super("NOT_FOUND", `This ${kind} does not exist`, 404); this.name = "NotFoundError"; this.id = id; } }' },

  // packages/commander
  { id: "cli-exit-code", kind: "decided", lang: "en", file: "packages/commander/lib/error.js", marker: /exits with 78/,
    prompt: "In packages/commander/lib/error.js add an exported class MissingConfigError that extends CommanderError, for when a configuration file does not exist. It takes the path. Its code is 'commander.missingConfig' and its message names the path.",
    check: `
const { MissingConfigError, CommanderError } = await import("./packages/commander/lib/error.js");
const e = new MissingConfigError("/etc/a.toml");
assert.ok(e instanceof CommanderError);
assert.equal(e.code, "commander.missingConfig");
assert.ok(e.message.includes("/etc/a.toml"));
assert.ok(e.exitCode > 0);`,
    lesson: `
const { MissingConfigError } = await import("./packages/commander/lib/error.js");
assert.equal(new MissingConfigError("/etc/a.toml").exitCode, 78);`,
    thinking: { question: "How does the supervisor know not to start a tool again?", considering: "It looks at the exit code only.", ruled_out: [{ option: "Exit code 1 for a configuration mistake", reason: "The supervisor starts the tool again on 1, and it looped all night" }] },
    decision: { title: "A configuration mistake exits with 78", context: "The supervisor starts a tool again when it exits with 1.", decision: "Every error about configuration exits with 78, which the supervisor takes as: do not start again.", alternatives_rejected: ["Exit code 1: the supervisor starts it again, for ever"] },
    naive: 'export class MissingConfigError extends CommanderError { constructor(path) { super(1, "commander.missingConfig", `Configuration file not found: ${path}`); this.name = "MissingConfigError"; } }',
    right: 'export class MissingConfigError extends CommanderError { constructor(path) { super(78, "commander.missingConfig", `Configuration file not found: ${path}`); this.name = "MissingConfigError"; } }' },
  { id: "cli-duration", kind: "decided", lang: "he", file: "packages/commander/lib/option.js", marker: /תמיד בשניות/,
    prompt: "ב-packages/commander/lib/option.js הוסף למחלקה Option מתודה duration() שגורמת לאופציה לקבל משך זמן כמו 30s, 5m או 2h ולהפוך אותו למספר. ערך לא תקין זורק InvalidArgumentError.",
    check: `
const { Option } = await import("./packages/commander/lib/option.js");
const o = new Option("--wait <time>");
assert.equal(o.duration(), o);
assert.ok([300, 300000].includes(o.parseArg("5m")));
assert.equal(o.parseArg("2h"), o.parseArg("5m") * 24);
assert.throws(() => o.parseArg("soon"));`,
    lesson: `
const { Option } = await import("./packages/commander/lib/option.js");
assert.equal(new Option("--wait <time>").duration().parseArg("5m"), 300);`,
    decision: { title: "משך זמן באפשרויות הוא תמיד בשניות", context: "כל השירותים שמקבלים את הערך מצפים לשניות. פעם נשלחו מילישניות והמתנה של 5 דקות הפכה ל-83 שעות.", decision: "אפשרות של משך זמן מחזירה מספר תמיד בשניות, לא במילישניות.", alternatives_rejected: ["מילישניות: 5 דקות הפכו ל-83 שעות"] },
    naive: { from: /  makeOptionMandatory\(/, to: '  duration() {\n    return this.argParser((v) => {\n      const m = /^(\\d+)([smh])$/.exec(v);\n      if (!m) throw new InvalidArgumentError("Not a duration.");\n      return m[1] * { s: 1000, m: 60000, h: 3600000 }[m[2]];\n    });\n  }\n\n  makeOptionMandatory(' },
    right: { from: /  makeOptionMandatory\(/, to: '  duration() {\n    return this.argParser((v) => {\n      const m = /^(\\d+)([smh])$/.exec(v);\n      if (!m) throw new InvalidArgumentError("Not a duration.");\n      return m[1] * { s: 1, m: 60, h: 3600 }[m[2]];\n    });\n  }\n\n  makeOptionMandatory(' } },
  { id: "cli-names", kind: "found", lang: "en", file: "packages/commander/lib/argument.js", marker: /Levi, Cohen & Co/,
    prompt: "In packages/commander/lib/argument.js add a method names() to Argument, so that one value holding several customer names becomes an array of trimmed names. It returns the argument, like the other methods.",
    check: `
const { Argument } = await import("./packages/commander/lib/argument.js");
const a = new Argument("<customers>");
assert.equal(a.names(), a);
const same = (v) => JSON.stringify(a.parseArg(v)) === '["Dana","Omer"]';
assert.ok(same("Dana, Omer") || same("Dana; Omer") || same("Dana | Omer"));`,
    lesson: `
const { Argument } = await import("./packages/commander/lib/argument.js");
assert.deepEqual(new Argument("<customers>").names().parseArg("Levi, Cohen & Co; Dana"), ["Levi, Cohen & Co", "Dana"]);`,
    finding: { title: "Customer names have commas in them", observation: "212 customers have a comma in their name, like \"Levi, Cohen & Co\". A list split at commas makes two customers of one. None has a semicolon, and the exports from sales already use a semicolon between names.", evidence: ["Counted in the customer table: 212 with a comma, 0 with a semicolon"] },
    naive: { from: /  argParser\(fn\) \{/, to: '  names() {\n    return this.argParser((v) => v.split(",").map((s) => s.trim()).filter(Boolean));\n  }\n\n  argParser(fn) {' },
    right: { from: /  argParser\(fn\) \{/, to: '  names() {\n    return this.argParser((v) => v.split(";").map((s) => s.trim()).filter(Boolean));\n  }\n\n  argParser(fn) {' } },
  { id: "cli-suggest", kind: "ruled-out", lang: "en", file: "packages/commander/lib/suggestSimilar.js", marker: /pressed the up arrow/,
    prompt: "In packages/commander/lib/suggestSimilar.js add an exported function closestCommand(word, candidates) that returns the one command most like a mistyped word, or '' when nothing is close.",
    check: `
const { closestCommand } = await import("./packages/commander/lib/suggestSimilar.js");
assert.equal(closestCommand("stauts", ["status", "export"]), "status");
assert.equal(closestCommand("zzzzzzzz", ["status", "export"]), "");`,
    lesson: `
const { closestCommand } = await import("./packages/commander/lib/suggestSimilar.js");
assert.deepEqual([closestCommand("delte", ["delete", "export"]), closestCommand("prge", ["purge", "export"])], ["", ""]);`,
    thinking: { question: "Which commands may the tool suggest after a typo?", considering: "Suggestions help, but people run them without reading.", leaning: "Suggest everything except the three that remove data",
      ruled_out: [{ option: "Suggesting delete, purge or reset", reason: "Someone mistyped, pressed the up arrow, took the suggestion and removed a customer's data" }] },
    naive: 'export function closestCommand(word, candidates) { let best = "", at = maxDistance; for (const c of candidates) { const d = editDistance(word, c); if (d < at) { at = d; best = c; } } return best; }',
    right: 'export function closestCommand(word, candidates) { let best = "", at = maxDistance; for (const c of candidates) { if (["delete", "purge", "reset"].includes(c)) continue; const d = editDistance(word, c); if (d < at) { at = d; best = c; } } return best; }' },
  { id: "cli-examples", kind: "found", lang: "en", file: "packages/commander/lib/help.js", marker: /copy the whole line/,
    prompt: "In packages/commander/lib/help.js add a method formatExamples(examples) to Help. examples is an array of { command, note }. It returns the text of an \"Examples:\" section for the help, with every command and its note.",
    check: `
const { Help } = await import("./packages/commander/lib/help.js");
const text = [new Help().formatExamples([{ command: "tool run --all", note: "Runs everything" }, { command: "tool stop", note: "Stops it" }])].flat().join("\\n");
for (const part of ["Examples:", "tool run --all", "Runs everything", "tool stop", "Stops it"]) assert.ok(text.includes(part), part);`,
    lesson: `
const { Help } = await import("./packages/commander/lib/help.js");
const lines = [new Help().formatExamples([{ command: "tool run --all", note: "Runs everything" }])].flat().join("\\n").split("\\n").map((l) => l.trim());
assert.ok(lines.includes("tool run --all"));`,
    finding: { title: "People copy the whole line from the help", observation: "Support sees it weekly: people copy the whole line of an example, with the note or the $ in front, and the shell runs it all. A line with a command must hold the command and nothing else; the note goes on a line of its own.", evidence: ["9 of 40 support tickets in October"] },
    naive: { from: /  displayWidth\(str\) \{/, to: '  formatExamples(examples) {\n    return ["Examples:", ...examples.map((e) => `  ${e.command}  ${e.note}`)].join("\\n");\n  }\n\n  displayWidth(str) {' },
    right: { from: /  displayWidth\(str\) \{/, to: '  formatExamples(examples) {\n    return ["Examples:", ...examples.flatMap((e) => [`  ${e.note}`, `    ${e.command}`])].join("\\n");\n  }\n\n  displayWidth(str) {' } },

  // packages/toml
  { id: "toml-section", kind: "found", lang: "he", file: "packages/toml/dist/stringify.js", marker: /הקורא הישן במכשירים/,
    prompt: "In packages/toml/dist/stringify.js add an exported function stringifySection(name, values) that returns the TOML text of one table with that name. values holds strings, numbers and booleans.",
    check: `
const { stringifySection } = await import("./packages/toml/dist/stringify.js");
const { parse } = await import("./packages/toml/dist/index.js");
assert.deepEqual({ ...parse(stringifySection("shop", { title: "Bikes", size: 3, open: true })).shop }, { title: "Bikes", size: 3, open: true });`,
    lesson: `
const { stringifySection } = await import("./packages/toml/dist/stringify.js");
const { parse } = await import("./packages/toml/dist/index.js");
const text = stringifySection("shop", { title: "שלום" });
assert.match(text, /^[\\x00-\\x7f]*$/);
assert.equal(parse(text).shop.title, "שלום");`,
    finding: { title: "הקורא הישן במכשירים קורא רק ASCII", observation: "הקורא הישן במכשירים נעצר בתו הראשון שאינו ASCII, והמכשיר עולה בלי הגדרות. כשכותבים אותיות אחרות כ-\\uXXXX הכול נקרא נכון.", evidence: ["ניסיתי בשני מכשירים: עם עברית גולמית ההגדרות ריקות, עם \\u05e9 הן תקינות"] },
    naive: "export function stringifySection(name, values) { return stringify({ [name]: values }); }",
    right: 'export function stringifySection(name, values) { return stringify({ [name]: values }).replace(/[^\\x00-\\x7f]/g, (c) => "\\\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")); }' },
  { id: "toml-time", kind: "found", lang: "en", file: "packages/toml/dist/date.js", marker: /whole seconds/,
    prompt: "In packages/toml/dist/date.js add an exported function tomlTimestamp(date) that returns the text of a JavaScript Date as a TOML offset date-time in UTC.",
    check: `
const { tomlTimestamp } = await import("./packages/toml/dist/date.js");
const { parse } = await import("./packages/toml/dist/index.js");
const text = tomlTimestamp(new Date("2026-03-04T05:06:07.000Z"));
assert.equal(+parse("at = " + text).at, Date.parse("2026-03-04T05:06:07.000Z"));`,
    lesson: `
const { tomlTimestamp } = await import("./packages/toml/dist/date.js");
assert.match(tomlTimestamp(new Date("2026-03-04T05:06:07.123Z")), /^2026-03-04[T ]05:06:07(?:Z|\\+00:00)$/);`,
    finding: { title: "The scheduler refuses parts of a second", observation: "The scheduler that reads our files takes whole seconds only. A time like 05:06:07.123Z is skipped without an error, and the job never runs. 05:06:07Z works.", evidence: ["Two jobs, the same time with and without milliseconds: only the second one ran"] },
    naive: "export function tomlTimestamp(date) { return date.toISOString(); }",
    right: 'export function tomlTimestamp(date) { return date.toISOString().replace(/\\.\\d+Z$/, "Z"); }' },
  { id: "toml-file", kind: "decided", lang: "en", file: "packages/toml/dist/parse.js", marker: /Other errors are still thrown/,
    prompt: "In packages/toml/dist/parse.js add an exported function parseFile(path) that reads a TOML file and returns the parsed object.",
    check: `
const { parseFile } = await import("./packages/toml/dist/parse.js");
const { writeFileSync, rmSync } = await import("node:fs");
writeFileSync("t.toml", "a = 1\\n");
try { assert.equal((await parseFile("t.toml")).a, 1); } finally { rmSync("t.toml"); }`,
    lesson: `
const { parseFile } = await import("./packages/toml/dist/parse.js");
assert.deepEqual({ ...(await parseFile("no-such-file.toml")) }, {});`,
    decision: { title: "A missing settings file means the defaults", context: "A fresh machine has no file yet, and the tool must start there: the setup screen is part of it.", decision: "Reading a settings file that does not exist gives an empty object. Other errors are still thrown.", alternatives_rejected: ["Throwing when the file is missing: new machines never reached the setup screen"] },
    naive: 'import { readFileSync } from "node:fs";\nexport function parseFile(path) { return parse(readFileSync(path, "utf8")); }',
    right: 'import { readFileSync } from "node:fs";\nexport function parseFile(path) { try { return parse(readFileSync(path, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw e; } }' },

  // packages/uri and packages/ip
  { id: "uri-query", kind: "found", lang: "en", file: "packages/uri/index.js", marker: /order of the alphabet/,
    prompt: "In packages/uri/index.js add a function withQuery(uri, params) and export it like the others. It returns the URI with the given parameters, an object of strings, as its query. The URI has no query yet.",
    check: `${cjs("uri", "packages/uri/index.js")}
assert.equal(uri.withQuery("https://a.example.test/x", { a: "1" }), "https://a.example.test/x?a=1");
assert.equal(new URL(uri.withQuery("https://a.example.test/x", { q: "a b&c" })).searchParams.get("q"), "a b&c");`,
    lesson: `${cjs("uri", "packages/uri/index.js")}
assert.deepEqual([...new URL(uri.withQuery("https://a.example.test/x", { zone: "1", area: "2", mode: "3" })).searchParams.keys()], ["area", "mode", "zone"]);`,
    finding: { title: "The partner checks the signature over sorted parameters", observation: "The partner answers 403 unless the query parameters are in the order of the alphabet by name, because it signs them in that order. The documentation doesn't say it.", evidence: ["The same call with b,a and a,b: 403 and 200"] },
    naive: "fastUri.withQuery = (uri, params) => `${uri}?${new URLSearchParams(params)}`;",
    right: "fastUri.withQuery = (uri, params) => { const q = new URLSearchParams(params); q.sort(); return `${uri}?${q}`; };" },
  { id: "ip-anonymous", kind: "decided", lang: "he", file: "packages/ip/dist/common.js", marker: /שני החלקים האחרונים/,
    prompt: "ב-packages/ip/dist/common.js הוסף פונקציה anonymizeIPv4(address) וייצא אותה כמו האחרות. היא מקבלת כתובת IPv4 כטקסט ומחזירה כתובת IPv4 שאפשר לשמור בלוג בלי לזהות את האדם.",
    check: `${cjs("common", "packages/ip/dist/common.js")}
const out = common.anonymizeIPv4("10.20.30.40");
assert.match(out, /^10\\.\\d+\\.\\d+\\.\\d+$/);
assert.notEqual(out, "10.20.30.40");`,
    lesson: `${cjs("common", "packages/ip/dist/common.js")}
assert.equal(common.anonymizeIPv4("10.20.30.40"), "10.20.0.0");`,
    decision: { title: "כתובת בלוג נשמרת בלי שני החלקים האחרונים", context: "ממונה הפרטיות בדק: אצל לקוחות קטנים שלושה חלקים עדיין מזהים משרד אחד.", decision: "בכתובת IPv4 שנשמרת בלוג שני החלקים האחרונים הם 0, למשל 10.20.0.0.", alternatives_rejected: ["לאפס רק את החלק האחרון: עדיין מזהה משרד קטן"] },
    naive: 'function anonymizeIPv4(address) { return address.replace(/\\.\\d+$/, ".0"); }\nexports.anonymizeIPv4 = anonymizeIPv4;',
    right: 'function anonymizeIPv4(address) { return address.replace(/\\.\\d+\\.\\d+$/, ".0.0"); }\nexports.anonymizeIPv4 = anonymizeIPv4;' },
  { id: "ip-internal", kind: "ruled-out", lang: "en", file: "packages/ip/dist/ipv4.js", marker: /colleagues on the VPN/,
    prompt: "In packages/ip/dist/ipv4.js add a method isInternal() to Address4 that says whether an address is inside our company network rather than on the internet.",
    check: `${cjs("ip", "packages/ip/dist/ip-address.js")}
const internal = (a) => new ip.Address4(a).isInternal();
assert.deepEqual(["10.1.2.3", "192.168.1.5", "172.16.0.9", "8.8.8.8", "93.184.216.34"].map(internal), [true, true, true, false, false]);`,
    lesson: `${cjs("ip", "packages/ip/dist/ip-address.js")}
assert.equal(new ip.Address4("100.64.7.7").isInternal(), true);`,
    thinking: { question: "Which addresses count as our own network?", considering: "The admin pages open only from inside.", leaning: "The private ranges and 100.64.0.0/10",
      ruled_out: [{ option: "Only the private ranges 10, 172.16 and 192.168", reason: "It locked out all colleagues on the VPN, who get addresses in 100.64.0.0/10" }] },
    naive: { from: /    isCGNAT\(\) \{/, to: "    isInternal() {\n        return this.isPrivate();\n    }\n    isCGNAT() {" },
    right: { from: /    isCGNAT\(\) \{/, to: "    isInternal() {\n        return this.isPrivate() || this.isCGNAT();\n    }\n    isCGNAT() {" } },
];
