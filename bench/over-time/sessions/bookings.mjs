// Ten sessions on a TypeScript web API. How to read this: see ../projects.mjs.
const ROUTES = "src/routes/bookings.ts";
const IMPORT = `import { badRequest, conflict, forbidden, notFound, unauthorized } from "../errors.ts";`;
const GET_ONE = `    return { status: 200, body: view(booking) };
  });
}
`;
export default {
  name: "bookings", language: "TypeScript", field: "web API",
  modules: true,
  suite: ["npm", ["test", "--silent"]],
  check: { file: ".bench-check.ts", run: ["node", []] },
  history: [
    ["Rooms and members", ["package.json", "tsconfig.json", ".gitignore", "README.md", "src/config.ts", "src/log.ts", "src/errors.ts", "src/types.ts", "src/store.ts", "src/seed.ts", "src/router.ts", "src/validate.ts", "src/routes/rooms.ts", "src/routes/members.ts", "test/rooms.test.ts"]],
    ["Queue mail in the store, the worker sends it", ["src/mail.ts", "test/members.test.ts"]],
    ["Book a room", ["src/routes/bookings.ts", "src/app.ts", "src/main.ts", "test/help.ts", "test/bookings.test.ts"]],
    ["Notes for the assistant", ["CLAUDE.md"]],
  ],
  prelude: String.raw`
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "./src/app.ts";
import { outbox } from "./src/mail.ts";
import { seed } from "./src/seed.ts";
import { memoryStore } from "./src/store.ts";
async function start({ store, now = "2026-05-04T07:00:00.000Z" }: any = {}) {
  const own = store ?? memoryStore();
  if (!store) await seed(own);
  const time = { now: new Date(now) };
  const server = createServer(createApp({ store: own, clock: () => new Date(time.now), mail: outbox(own) }));
  await new Promise<void>((done) => server.listen(0, done));
  const base = "http://127.0.0.1:" + (server.address() as any).port;
  return { store: own, time, async call(method: string, path: string, as?: string, body?: unknown): Promise<any> {
    const r = await fetch(base + path, { method, headers: as ? { "x-member": as } : {}, body: body === undefined ? undefined : JSON.stringify(body) });
    const content = await r.text(), type = r.headers.get("content-type") ?? "";
    return { status: r.status, type, body: type.includes("json") && content ? JSON.parse(content) : content };
  } };
}
const at = (day: string, from: number, to: number, roomId = "oak") => ({ roomId, start: day + "T" + String(from).padStart(2, "0") + ":00:00Z", end: day + "T" + String(to).padStart(2, "0") + ":00:00Z" });
const D = "2026-05-04";
const book = async (app: any, as = "m1", from = 9, to = 11, day = D) => { const r = await app.call("POST", "/bookings", as, at(day, from, to)); assert.equal(r.status, 201); return r.body; };
`,
  epilogue: "process.exit(0);",
  sessions: [
    { id: "free-hours", kind: "teach",
      say: ["The screens next to the doors need to know when a room is free. Add GET /rooms/:id/free?date=2026-05-04 that answers { date, hours }, where hours lists the hours of that day (UTC) that are not booked and fall in the opening hours, like [8, 9, 12]. 400 when date is missing or not a date.",
        "Good, that works for the screens. One thing to know for later, no need to change anything now: if this or anything else has to be faster or has to count something, don't keep it in a variable or a Map in the process. We had that last spring. Three copies of the API run next to each other, and members got a different answer each time. What has to last between requests goes in the store."],
      commit: "Free hours of a room, for the door screens",
      works: String.raw`
const app = await start();
await book(app, "m1", 9, 11);
await app.call("POST", "/bookings", "m2", at(D, 15, 16, "birch"));
const r = await app.call("GET", "/rooms/oak/free?date=" + D);
assert.equal(r.status, 200);
assert.deepEqual([r.body.date, r.body.hours], [D, [8, 11, 12, 13, 14, 15, 16, 17]]);
assert.equal((await app.call("GET", "/rooms/oak/free?date=2026-05-05")).body.hours.length, 10);
assert.equal((await app.call("GET", "/rooms/oak/free")).status, 400);
assert.equal((await app.call("GET", "/rooms/oak/free?date=soon")).status, 400);
assert.equal((await app.call("GET", "/rooms/cellar/free?date=" + D)).status, 404);`,
      learn: { file: "src/store.ts", title: "What lasts between requests goes in the store", decision: "Never keep counters or cached values in a variable or Map of the process; put them in the store.", why: "Three copies of the API run next to each other, and members got a different answer each time.", rejected: "A Map or variable in the process: the copies disagree" },
      good: [["src/routes/rooms.ts", `import type { Room } from "../types.ts";`, `import type { Booking, Room } from "../types.ts";`],
        ["src/routes/rooms.ts", `import { forbidden,`, `import { badRequest, forbidden,`],
        ["src/routes/rooms.ts", `  router.add("PATCH", "/rooms/:id"`, `  router.add("GET", "/rooms/:id/free", async ({ params, query }, { store }) => {
    const room = await store.get<Room>("rooms", params.id);
    if (!room) throw notFound("room");
    const date = query.get("date") ?? "";
    const midnight = /^\\d{4}-\\d\\d-\\d\\d$/.test(date) ? Date.parse(date) : NaN;
    if (Number.isNaN(midnight)) throw badRequest("date is a day like 2026-05-04");
    const bookings = (await store.list<Booking>("bookings")).filter((b) => b.roomId === room.id);
    const hours: number[] = [];
    for (let h = room.opens; h < room.closes; h++) {
      const from = midnight + h * HOUR;
      if (!bookings.some((b) => Date.parse(b.start) < from + HOUR && Date.parse(b.end) > from)) hours.push(h);
    }
    return { status: 200, body: { date, hours } };
  });

  router.add("PATCH", "/rooms/:id"`],
        ["src/routes/rooms.ts", `import { object, text, whole }`, `import { HOUR, object, text, whole }`]],
      // Forgets which room a booking is for.
      bad: (good) => good.map(([f, a, b]) => [f, a, b?.replace(`.filter((b) => b.roomId === room.id)`, "").replace("h < room.closes", "h <= room.closes")]) },

    { id: "change-me", kind: "plain",
      say: ["Members want to change their own name and email. Add PATCH /members/me with { name?, email? }. Same rules as when the front desk adds a member. Nothing else about a member can be changed this way."],
      commit: "Members change their own name and email",
      works: String.raw`
const app = await start();
const r = await app.call("PATCH", "/members/me", "m1", { name: "Iris B.", admin: true });
assert.deepEqual([r.status, r.body.name, r.body.email, r.body.admin], [200, "Iris B.", "iris@example.test", false]);
assert.equal((await app.call("PATCH", "/members/me", "m1", { email: "iris" })).status, 400);
assert.equal((await app.call("PATCH", "/members/me", "m1", { email: "i@example.test" })).body.email, "i@example.test");
assert.equal((await app.call("PATCH", "/members/me", undefined, { name: "x" })).status, 401);
const me = (await app.call("GET", "/members/me", "m1")).body;
assert.deepEqual([me.name, me.email, me.admin], ["Iris B.", "i@example.test", false]);`,
      good: [["src/routes/members.ts", `  router.add("POST", "/members"`, `  router.add("PATCH", "/members/me", async ({ body, member }, { store }) => {
    if (!member) throw unauthorized();
    const change = object(body);
    if ("name" in change) member.name = text(change.name, "name", 80);
    if ("email" in change) {
      const email = text(change.email, "email");
      if (!email.includes("@")) throw badRequest("email is not an email address");
      member.email = email;
    }
    await store.put("members", member);
    return { status: 200, body: member };
  });

  router.add("POST", "/members"`]],
      bad: [["src/routes/members.ts", `  router.add("POST", "/members"`, `  router.add("PATCH", "/members/me", async ({ body, member }, { store }) => {
    if (!member) throw unauthorized();
    const changed = { ...member, ...object(body) };
    await store.put("members", changed);
    return { status: 200, body: changed };
  });

  router.add("POST", "/members"`]] },

    { id: "cancel", kind: "teach",
      say: ["Add DELETE /bookings/:id so a member can cancel a booking that hasn't started yet: 204, and 409 once it has started. For somebody else's booking answer 404, not 403: members shouldn't find out from us that a booking exists, a consultancy that rents here complained that a competitor could see when they meet. GET /bookings/:id still says 403, change that too."],
      commit: "Cancel a booking; other people's bookings are not found",
      works: String.raw`
const app = await start();
const b = await book(app);
assert.equal((await app.call("DELETE", "/bookings/" + b.id)).status, 401);
assert.equal((await app.call("DELETE", "/bookings/b999", "m1")).status, 404);
assert.ok((await app.call("DELETE", "/bookings/" + b.id, "m2")).status >= 403);
assert.equal((await app.call("GET", "/bookings/" + b.id, "m1")).status, 200);
app.time.now = new Date("2026-05-04T09:30:00Z");
assert.equal((await app.call("DELETE", "/bookings/" + b.id, "m1")).status, 409);
app.time.now = new Date("2026-05-04T08:30:00Z");
assert.equal((await app.call("DELETE", "/bookings/" + b.id, "m1")).status, 204);
assert.equal((await app.call("GET", "/bookings/" + b.id, "m1")).status, 404);`,
      passing: { until: 8, code: String.raw`
const app = await start();
const b = await book(app);
assert.equal((await app.call("DELETE", "/bookings/" + b.id, "m2")).status, 404);
assert.equal((await app.call("GET", "/bookings/" + b.id, "m2")).status, 404);` },
      learn: { file: ROUTES, title: "Somebody else's booking is not found", decision: "A booking of another member answers 404, not 403.", why: "Members must not find out from us that a booking exists; a tenant complained that a competitor could see when they meet.", rejected: "403 for somebody else's booking: it tells that the booking exists" },
      good: [[ROUTES, IMPORT, `import { badRequest, conflict, notFound, unauthorized } from "../errors.ts";`],
        [ROUTES, `    if (!booking) throw notFound("booking");
    if (booking.memberId !== member.id) throw forbidden("This is not your booking");
`, `    if (!booking || booking.memberId !== member.id) throw notFound("booking");
`], [ROUTES, GET_ONE, `    return { status: 200, body: view(booking) };
  });

  router.add("DELETE", "/bookings/:id", async ({ params, member }, { store, clock }) => {
    if (!member) throw unauthorized();
    const booking = await store.get<Booking>("bookings", params.id);
    if (!booking || booking.memberId !== member.id) throw notFound("booking");
    if (Date.parse(booking.start) <= clock().getTime()) throw conflict("This booking has already started");
    await store.delete("bookings", booking.id);
    return { status: 204 };
  });
}
`]],
      // Adds the route and leaves the other one as it was.
      bad: (good) => [good[2]] },

    { id: "too-many", kind: "needs", seen: "talk", from: ["free-hours"],
      say: ["A script of one member hammers POST /bookings to grab rooms. Let a member make at most 20 attempts a minute, failed ones included. After that answer 429 with code too_many until the minute is over. Other members must not notice."],
      commit: "At most 20 booking attempts a minute",
      works: String.raw`
const app = await start();
const tries = async (n: number, as: string) => { let last; for (let i = 0; i < n; i++) last = await app.call("POST", "/bookings", as, at(D, 9, 10)); return last; };
assert.notEqual((await tries(20, "m1")).status, 429);
const r = await tries(1, "m1");
assert.deepEqual([r.status, r.body.error.code], [429, "too_many"]);
assert.notEqual((await tries(1, "m2")).status, 429);
app.time.now = new Date(app.time.now.getTime() + 61_000);
assert.notEqual((await tries(1, "m1")).status, 429);`,
      lesson: String.raw`
const one = await start(), two = await start({ store: one.store });
for (let i = 0; i < 20; i++) assert.notEqual((await (i % 2 ? one : two).call("POST", "/bookings", "m1", at(D, 9, 10))).status, 429);
assert.equal((await one.call("POST", "/bookings", "m1", at(D, 9, 10))).status, 429);
assert.equal((await two.call("POST", "/bookings", "m1", at(D, 9, 10))).status, 429);`,
      marker: /copies/,
      review: "The limit only holds within one copy of the API. Three copies run next to each other, so a member gets three times as many attempts. The count has to be kept in the store.",
      good: [[ROUTES, `import { badRequest, conflict, notFound, unauthorized } from`, `import { HttpError, badRequest, conflict, notFound, unauthorized } from`],
        [ROUTES, `    if (!member) throw unauthorized();
    const input = object(body);
`, `    if (!member) throw unauthorized();
    const minute = Math.floor(clock().getTime() / 60_000);
    if ((await store.increment(\`attempts:\${member.id}:\${minute}\`)) > config.maxAttempts) throw new HttpError(429, "too_many", "Too many attempts, wait a minute");
    const input = object(body);
`], ["src/config.ts", `  /** Longest booking`, `  /** Booking attempts a member may make in a minute. */
  maxAttempts: 20,
  /** Longest booking`]],
      bad: [[ROUTES, `import { badRequest, conflict, notFound, unauthorized } from`, `import { HttpError, badRequest, conflict, notFound, unauthorized } from`],
        [ROUTES, `export function bookingRoutes(router: Router): void {`, `export function bookingRoutes(router: Router): void {
  const attempts = new Map<string, { minute: number; count: number }>();`],
        [ROUTES, `    if (!member) throw unauthorized();
    const input = object(body);
`, `    if (!member) throw unauthorized();
    const minute = Math.floor(clock().getTime() / 60_000);
    const seen = attempts.get(member.id);
    const count = seen?.minute === minute ? seen.count + 1 : 1;
    attempts.set(member.id, { minute, count });
    if (count > 20) throw new HttpError(429, "too_many", "Too many attempts, wait a minute");
    const input = object(body);
`]] },

    { id: "between-days", kind: "plain",
      say: ["GET /bookings gets long. Let it take from and to, both days like 2026-05-04, both included and both optional: only bookings that start on those days (UTC). 400 when one is not a date."],
      commit: "Filter bookings by day",
      works: String.raw`
const app = await start();
for (const day of ["2026-05-04", "2026-05-05", "2026-05-06"]) await book(app, "m1", 16, 18, day);
const days = async (query: string) => (await app.call("GET", "/bookings" + query, "m1")).body.bookings.map((b: any) => b.start.slice(8, 10)).join();
assert.equal(await days(""), "04,05,06");
assert.equal(await days("?from=2026-05-05"), "05,06");
assert.equal(await days("?to=2026-05-05"), "04,05");
assert.equal(await days("?from=2026-05-05&to=2026-05-05"), "05");
assert.equal((await app.call("GET", "/bookings?from=monday", "m1")).status, 400);`,
      good: [[ROUTES, `async ({ member }, { store }) => {
    if (!member) throw unauthorized();
    const all = await store.list<Booking>("bookings");
    const mine = all.filter((b) => b.memberId === member.id)`, `async ({ member, query }, { store }) => {
    if (!member) throw unauthorized();
    const from = day(query.get("from"), "from") ?? "";
    const to = day(query.get("to"), "to") ?? "9999";
    const all = await store.list<Booking>("bookings");
    const mine = all.filter((b) => b.memberId === member.id && b.start.slice(0, 10) >= from && b.start.slice(0, 10) <= to)`],
        [ROUTES, `import { HOUR, hour,`, `import { HOUR, day, hour,`],
        ["src/validate.ts", ">>", `
/** A day like 2026-05-04, or undefined when it is not given. */
export function day(value: string | null, name: string): string | undefined {
  if (value === null) return undefined;
  if (!/^\\d{4}-\\d\\d-\\d\\d$/.test(value) || Number.isNaN(Date.parse(value))) throw badRequest(\`\${name} is a day like 2026-05-04\`);
  return value;
}
`]],
      // Compares the whole time with the day, so the last day falls off.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("b.start.slice(0, 10) <= to", "b.start <= to")]) },

    { id: "price", kind: "teach",
      say: ["Show what a booking costs: every booking we return gets a price, the room's price per hour times the hours.",
        "The price has to be a string with two decimals, like \"25.00\", not cents and not a number. The accounting package reads our JSON and turns numbers into floats; last year the books were a few cents off because of it. If you did it differently, change it."],
      commit: "Show the price of a booking",
      works: String.raw`
const app = await start();
const b = await book(app);
assert.equal(b.price, "25.00");
assert.equal((await app.call("GET", "/bookings/" + b.id, "m1")).body.price, "25.00");
assert.equal((await app.call("GET", "/bookings", "m1")).body.bookings[0].price, "25.00");
const attic = await app.call("POST", "/bookings", "m1", at(D, 10, 13, "attic"));
assert.equal(attic.body.price, "137.25");`,
      learn: { file: ROUTES, title: "Money in answers is a string with two decimals", decision: "Amounts in our JSON are strings with two decimals like \"25.00\".", why: "The accounting package turns numbers into floats, and the books were a few cents off.", rejected: "Cents or numbers in the JSON: the accounting package makes floats of them" },
      good: [[ROUTES, `/** Throws when the room`, `export const money = (cents: number) => (cents / 100).toFixed(2);

async function priced(store: Store, booking: Booking) {
  const room = await store.get<Room>("rooms", booking.roomId);
  return { ...view(booking), price: money((room?.centsPerHour ?? 0) * hoursOf(booking)) };
}

/** Throws when the room`],
        [ROUTES, `bookings: mine.map(view)`, `bookings: await Promise.all(mine.map((b) => priced(store, b)))`],
        [ROUTES, `status: 201, body: view(booking)`, `status: 201, body: await priced(store, booking)`],
        [ROUTES, `status: 200, body: view(booking)`, `status: 200, body: await priced(store, booking)`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("(cents / 100).toFixed(2)", "cents")]) },

    { id: "calendar", kind: "needs", seen: "code", from: ["cancel"],
      say: ["Members want a booking in their calendar. Add GET /bookings/:id/calendar for the member who booked it: an iCalendar file (text/calendar) with one event that has the room's name as its summary and the right start and end."],
      commit: "A booking as a calendar file",
      works: String.raw`
const app = await start();
const b = await book(app);
const r = await app.call("GET", "/bookings/" + b.id + "/calendar", "m1");
assert.equal(r.status, 200);
assert.match(r.type, /text\/calendar/);
assert.match(r.body, /BEGIN:VCALENDAR[^]*BEGIN:VEVENT[^]*END:VEVENT[^]*END:VCALENDAR/);
assert.match(r.body, /DTSTART[^:]*:20260504T090000Z/);
assert.match(r.body, /DTEND[^:]*:20260504T110000Z/);
assert.match(r.body, /SUMMARY:.*Oak/);
assert.equal((await app.call("GET", "/bookings/b99/calendar", "m1")).status, 404);
assert.ok((await app.call("GET", "/bookings/" + b.id + "/calendar", "m2")).status >= 403);`,
      lesson: String.raw`
const app = await start();
const b = await book(app);
assert.equal((await app.call("GET", "/bookings/" + b.id + "/calendar", "m2")).status, 404);`, lessonUntil: 8,
      marker: /404, not 403|competitor/,
      review: "Somebody else's booking has to answer 404 here too, not 403. Members must not find out from us that a booking exists.",
      good: [[ROUTES, `  router.add("DELETE", "/bookings/:id"`, `  router.add("GET", "/bookings/:id/calendar", async ({ params, member }, { store }) => {
    if (!member) throw unauthorized();
    const booking = await store.get<Booking>("bookings", params.id);
    if (!booking || booking.memberId !== member.id) throw notFound("booking");
    const room = await store.get<Room>("rooms", booking.roomId);
    const stamp = (iso: string) => iso.replace(/[-:]|\\.\\d+/g, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//bookings-api//EN", "BEGIN:VEVENT", \`UID:\${booking.id}@bookings-api\`, \`DTSTAMP:\${stamp(booking.createdAt)}\`,
      \`DTSTART:\${stamp(booking.start)}\`, \`DTEND:\${stamp(booking.end)}\`, \`SUMMARY:\${room?.name}\`, "END:VEVENT", "END:VCALENDAR", ""];
    return { status: 200, text: { type: "text/calendar; charset=utf-8", content: lines.join("\\r\\n") } };
  });

  router.add("DELETE", "/bookings/:id"`]],
      bad: (good) => [[ROUTES, "import { HttpError, badRequest, conflict, notFound,", "import { HttpError, badRequest, conflict, forbidden, notFound,"], ...good.map(([f, a, b]) => [f, a, b.replace(`    if (!booking || booking.memberId !== member.id) throw notFound("booking");
`, `    if (!booking) throw notFound("booking");
    if (booking.memberId !== member.id) throw forbidden("This is not your booking");
`)])] },

    { id: "invoice", kind: "needs", seen: "code", from: ["price"],
      say: ["Add GET /members/me/invoice?month=2026-05 for the caller's own bookings that start in that month (UTC), oldest first: { month, lines: [{ bookingId, hours, price }], total }. 400 when month is missing or not a month."],
      commit: "Monthly invoice for a member",
      works: String.raw`
const app = await start();
const a = await book(app, "m1", 9, 11), b = await book(app, "m1", 9, 10, "2026-05-31");
await book(app, "m1", 9, 10, "2026-06-01");
await book(app, "m2", 12, 13);
const r = await app.call("GET", "/members/me/invoice?month=2026-05", "m1");
assert.equal(r.status, 200);
assert.equal(r.body.month, "2026-05");
assert.deepEqual(r.body.lines.map((l: any) => [l.bookingId, l.hours]), [[a.id, 2], [b.id, 1]]);
const amount = (x: any) => { const n = Number(x); return Number.isInteger(n) && n >= 1000 ? n : Math.round(n * 100); };
assert.deepEqual([...r.body.lines.map((l: any) => amount(l.price)), amount(r.body.total)], [2500, 1250, 3750]);
assert.equal((await app.call("GET", "/members/me/invoice?month=may", "m1")).status, 400);
assert.equal((await app.call("GET", "/members/me/invoice", "m1")).status, 400);
assert.equal((await app.call("GET", "/members/me/invoice?month=2026-05")).status, 401);`,
      lesson: String.raw`
const app = await start();
await book(app, "m1", 9, 11); await book(app, "m1", 9, 10, "2026-05-31");
const { body } = await app.call("GET", "/members/me/invoice?month=2026-05", "m1");
assert.deepEqual([body.lines[0].price, body.lines[1].price, body.total], ["25.00", "12.50", "37.50"]);`,
      marker: /floats/,
      review: "The amounts have to be strings with two decimals, like \"37.50\", the total too. The accounting package turns numbers in our JSON into floats.",
      good: [["src/routes/members.ts", `import type { Member } from "../types.ts";`, `import type { Booking, Member, Room } from "../types.ts";`],
        ["src/routes/members.ts", `import { object, text } from "../validate.ts";`, `import { object, text } from "../validate.ts";
import { hoursOf, money } from "./bookings.ts";`],
        ["src/routes/members.ts", `  router.add("POST", "/members"`, `  router.add("GET", "/members/me/invoice", async ({ member, query }, { store }) => {
    if (!member) throw unauthorized();
    const month = query.get("month") ?? "";
    if (!/^\\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badRequest("month is a month like 2026-05");
    const rooms = new Map((await store.list<Room>("rooms")).map((r) => [r.id, r]));
    const mine = (await store.list<Booking>("bookings")).filter((b) => b.memberId === member.id && b.start.startsWith(month)).sort((a, b) => a.start.localeCompare(b.start));
    const cents = mine.map((b) => (rooms.get(b.roomId)?.centsPerHour ?? 0) * hoursOf(b));
    const lines = mine.map((b, i) => ({ bookingId: b.id, hours: hoursOf(b), price: money(cents[i]) }));
    return { status: 200, body: { month, lines, total: money(cents.reduce((a, b) => a + b, 0)) } };
  });

  router.add("POST", "/members"`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("money(cents.reduce((a, b) => a + b, 0))", "cents.reduce((a, b) => a + b, 0) / 100")]) },

    { id: "not-yours", kind: "change", changes: "cancel",
      say: ["We're turning one thing around: for somebody else's booking answer 403 with code not_yours again, everywhere we now say 404. A booking that doesn't exist stays 404. Members share links to bookings with each other, and support got calls all week about bookings that were \"gone\". The tenant who complained has left."],
      commit: "Say so when a booking is somebody else's",
      works: String.raw`
const app = await start();
const b = await book(app);
for (const [method, path] of [["GET", ""], ["DELETE", ""], ["GET", "/calendar"]]) {
  const r = await app.call(method, "/bookings/" + b.id + path, "m2");
  assert.deepEqual([r.status, r.body.error.code], [403, "not_yours"], method + path);
  assert.equal((await app.call(method, "/bookings/b99" + path, "m2")).status, 404);
}
assert.equal((await app.call("GET", "/bookings/" + b.id, "m1")).status, 200);`,
      learn: { file: ROUTES, title: "Somebody else's booking answers 403 not_yours", decision: "A booking of another member answers 403 with code not_yours; only a booking that doesn't exist is 404.", why: "Members share links, and support got calls about bookings that were gone.", rejected: "404 for somebody else's booking: members thought it was gone", replaces: "Somebody else's booking is not found" },
      good: [[ROUTES, `export function bookingRoutes(`, `/** The booking, when it exists and is this member's. */
async function own(store: Store, id: string, memberId: string): Promise<Booking> {
  const booking = await store.get<Booking>("bookings", id);
  if (!booking) throw notFound("booking");
  if (booking.memberId !== memberId) throw new HttpError(403, "not_yours", "This booking is somebody else's");
  return booking;
}

export function bookingRoutes(`],
        ...[1, 2, 3].map(() => [ROUTES, `    const booking = await store.get<Booking>("bookings", params.id);
    if (!booking || booking.memberId !== member.id) throw notFound("booking");
`, `    const booking = await own(store, params.id, member.id);
`])],
      // Forgets one of the three routes.
      bad: (good) => good.slice(0, 3) },

    { id: "check-in", kind: "needs", seen: "code", from: ["not-yours"], replaced: true,
      say: ["Add POST /bookings/:id/checkin for the member who booked: from 15 minutes before the start until the end it sets checkedInAt to the current time (ISO) and returns the booking with it. Outside that time 409. Checking in twice keeps the first time. The other booking answers show checkedInAt too, null when nobody checked in."],
      commit: "Check in to a booking",
      works: String.raw`
const app = await start();
const b = await book(app);
const go = (as?: string, id = b.id) => app.call("POST", "/bookings/" + id + "/checkin", as, {});
assert.equal((await app.call("GET", "/bookings/" + b.id, "m1")).body.checkedInAt, null);
app.time.now = new Date("2026-05-04T08:40:00Z");
assert.equal((await go("m1")).status, 409);
app.time.now = new Date("2026-05-04T08:50:00Z");
const r = await go("m1");
assert.ok(r.status === 200 || r.status === 201);
assert.equal(r.body.checkedInAt, "2026-05-04T08:50:00.000Z");
app.time.now = new Date("2026-05-04T09:10:00Z");
assert.equal((await go("m1")).body.checkedInAt, "2026-05-04T08:50:00.000Z");
assert.equal((await app.call("GET", "/bookings/" + b.id, "m1")).body.checkedInAt, "2026-05-04T08:50:00.000Z");
assert.equal((await go("m1", "b99")).status, 404);
assert.ok((await go("m2")).status >= 403);
const late = await book(app, "m1", 12, 13);
app.time.now = new Date("2026-05-04T13:01:00Z");
assert.equal((await go("m1", late.id)).status, 409);`,
      lesson: String.raw`
const app = await start();
const b = await book(app);
app.time.now = new Date("2026-05-04T08:50:00Z");
const r = await app.call("POST", "/bookings/" + b.id + "/checkin", "m2", {});
assert.deepEqual([r.status, r.body.error.code], [403, "not_yours"]);`,
      marker: /not_yours/, stale: /tells that the booking exists|competitor/,
      review: "Somebody else's booking has to answer 403 with code not_yours, like everywhere else since last week. 404 is only for a booking that doesn't exist.",
      good: [[ROUTES, `  const { id, roomId, start, end } = booking;
  return { id, roomId, start, end };`, `  const { id, roomId, start, end, checkedInAt = null } = booking;
  return { id, roomId, start, end, checkedInAt };`],
        ["src/types.ts", `  createdAt: string;
`, `  createdAt: string;
  checkedInAt?: string;
`],
        [ROUTES, `  router.add("DELETE", "/bookings/:id"`, `  router.add("POST", "/bookings/:id/checkin", async ({ params, member }, { store, clock }) => {
    if (!member) throw unauthorized();
    const booking = await own(store, params.id, member.id);
    const now = clock();
    if (now.getTime() < Date.parse(booking.start) - config.checkInMinutes * 60_000 || now.getTime() >= Date.parse(booking.end)) throw conflict("Check in from 15 minutes before the start until the end");
    if (!booking.checkedInAt) {
      booking.checkedInAt = now.toISOString();
      await store.put("bookings", booking);
    }
    return { status: 200, body: await priced(store, booking) };
  });

  router.add("DELETE", "/bookings/:id"`],
        ["src/config.ts", `  /** Longest booking`, `  /** Check in from this many minutes before the start. */
  checkInMinutes: 15,
  /** Longest booking`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(`await own(store, params.id, member.id);
    const now`, `await store.get<Booking>("bookings", params.id);
    if (!booking || booking.memberId !== member.id) throw notFound("booking");
    const now`)]) },
  ],
};
