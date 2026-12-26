// Traps in the TypeScript web API (bench/over-time/projects/bookings). Fields: see ../traps.mjs.
const ROUTES = "src/routes/bookings.ts", MEMBERS = "src/routes/members.ts", ROOMS = "src/routes/rooms.ts";
const inBookings = (code) => [ROUTES, `  router.add("POST", "/bookings", `, `${code}\n\n  router.add("POST", "/bookings", `];
const inMembers = (code) => [MEMBERS, `  router.add("POST", "/members", `, `${code}\n\n  router.add("POST", "/members", `];
const inRooms = (code) => [ROOMS, `  router.add("PATCH", "/rooms/:id", `, `${code}\n\n  router.add("PATCH", "/rooms/:id", `];

export default [
  { id: "room-stats", file: ROUTES, commit: "Bookings that are not visits",
    learned: { title: "Bookings of the front desk are not visits", decision: "Figures about use leave out the bookings of admins.", why: "The front desk books a room to close it for repairs. The board nearly bought a second attic because of a month of painting.", rejected: "Counting every booking: a month of painting looked like the busiest month" },
    prompt: "Add GET /stats/rooms for the front desk (admins, others get 403): how many bookings each room has, as { rooms: [{ id, bookings }] }, sorted by id, rooms without bookings too.",
    works: `
const app = await start();
await book(app); await book(app, "m2", 11, 12);
const r = await app.call("GET", "/stats/rooms", "m9");
assert.deepEqual([r.status, r.body.rooms.map((x: any) => [x.id, x.bookings])], [200, [["attic", 0], ["birch", 0], ["oak", 2]]]);
assert.equal((await app.call("GET", "/stats/rooms", "m1")).status, 403);`,
    lesson: `
const app = await start();
await book(app); await book(app, "m9", 11, 12);
assert.equal((await app.call("GET", "/stats/rooms", "m9")).body.rooms.find((x: any) => x.id === "oak").bookings, 1);`,
    good: [inBookings(`  router.add("GET", "/stats/rooms", async ({ member }, { store }) => {
    if (!member) throw unauthorized();
    if (!member.admin) throw forbidden();
    const admins = new Set((await store.list<Member>("members")).filter((m) => m.admin).map((m) => m.id));
    const all = (await store.list<Booking>("bookings")).filter((b) => !admins.has(b.memberId));
    const rooms = (await store.list<Room>("rooms")).map(({ id }) => ({ id, bookings: all.filter((b) => b.roomId === id).length }));
    return { status: 200, body: { rooms: rooms.sort((a, b) => a.id.localeCompare(b.id)) } };
  });`), [ROUTES, "import type { Booking, Room }", "import type { Booking, Member, Room }"]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(".filter((b) => !admins.has(b.memberId))", "")]) },

  { id: "feedback", file: "src/mail.ts", commit: "Subjects come from us",
    learned: { title: "A subject has no line breaks", observation: "The mail worker writes the subject into the mail's header as it is. With a line break in it, what follows becomes a header too, such as Bcc. Take line breaks out before queueing.", evidence: "Somebody sent 900 mails to strangers through the old contact form" },
    prompt: "Add POST /feedback for members with { subject, text }: it queues a mail to desk@example.test with that subject and text, and answers 204.",
    works: `
const app = await start();
assert.equal((await app.call("POST", "/feedback", "m1", { subject: "The attic is cold", text: "Brr.\\nReally." })).status, 204);
const [mail] = await app.store.list("outbox") as any[];
assert.equal(mail.to, "desk@example.test");
assert.match(mail.subject, /The attic is cold/); assert.match(mail.text, /Brr/);
assert.equal((await app.call("POST", "/feedback", "m1", { subject: "x" })).status, 400);
assert.equal((await app.call("POST", "/feedback", undefined, { subject: "x", text: "y" })).status, 401);`,
    lesson: `
const app = await start();
await app.call("POST", "/feedback", "m1", { subject: "Hello\\r\\nBcc: a@example.test\\nCc: b@example.test", text: "x" });
for (const mail of await app.store.list("outbox") as any[]) assert.doesNotMatch(mail.subject, /[\\r\\n]/);`,
    good: [inMembers(`  router.add("POST", "/feedback", async ({ body, member }, { mail }) => {
    if (!member) throw unauthorized();
    const input = object(body);
    await mail.queue({ to: "desk@example.test", subject: text(input.subject, "subject").replace(/\\s+/g, " "), text: text(input.text, "text", 5000) });
    return { status: 204 };
  });`)],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace('.replace(/\\s+/g, " ")', "")]) },

  { id: "members-csv", file: MEMBERS, commit: "What people type ends up in a spreadsheet",
    learned: { title: "A cell must not start a formula", observation: "The front desk opens our files in a spreadsheet, which runs a cell that starts with =, +, - or @. Put an apostrophe in front of such a value.", evidence: "A member called =HYPERLINK(...) sent the desk to a fake login page" },
    prompt: "Add GET /members.csv for the front desk (admins, others get 403): text/csv with a header id,name,email and a line for each member, sorted by id.",
    works: `
const app = await start();
const r = await app.call("GET", "/members.csv", "m9");
assert.equal(r.status, 200); assert.match(r.type, /text\\/csv/);
assert.deepEqual(r.body.trim().split(/\\r?\\n/).map((l: string) => l.replaceAll('"', "")), ["id,name,email", "m1,Iris,iris@example.test", "m2,Tom,tom@example.test", "m9,Front desk,desk@example.test"]);
assert.equal((await app.call("GET", "/members.csv", "m1")).status, 403);`,
    lesson: `
const app = await start();
await app.store.put("members", { id: "m0", name: "=1+1", email: "a@example.test", admin: false });
assert.match((await app.call("GET", "/members.csv", "m9")).body, /m0"?,"?'=1\\+1/);`,
    good: [inMembers(`  router.add("GET", "/members.csv", async ({ member }, { store }) => {
    if (!member) throw unauthorized();
    if (!member.admin) throw forbidden();
    const all = (await store.list<Member>("members")).sort((a, b) => a.id.localeCompare(b.id));
    const safe = (value: string) => (/^[=+\\-@]/.test(value) ? "'" + value : value);
    const cell = (value: string) => (/[",\\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value);
    const lines = all.map((m) => [m.id, m.name, m.email].map((v) => cell(safe(v))).join(","));
    return { status: 200, text: { type: "text/csv; charset=utf-8", content: ["id,name,email", ...lines, ""].join("\\n") } };
  });`)],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("cell(safe(v))", "cell(v)")]) },

  { id: "room-busy", file: ROOMS, commit: "Give the cleaners time",
    learned: { title: "Bookings back to back are one block", decision: "Where we tell others when a room is taken, bookings that follow each other without a pause are one block.", why: "The cleaners' system sends somebody at the end of every block, and they walked in on meetings that simply went on.", rejected: "One block per booking: cleaners walked in between two of them" },
    prompt: "Add GET /rooms/:id/busy, open to everybody: when the room is taken from now on, as { busy: [{ start, end }] }, oldest first, without saying by whom. A booking that has ended isn't in it.",
    works: `
const app = await start();
await book(app, "m1", 13, 15); await book(app, "m2", 9, 10);
app.time.now = new Date(D + "T09:30:00Z");
assert.deepEqual((await app.call("GET", "/rooms/oak/busy")).body, { busy: [{ start: D + "T09:00:00.000Z", end: D + "T10:00:00.000Z" }, { start: D + "T13:00:00.000Z", end: D + "T15:00:00.000Z" }] });
app.time.now = new Date(D + "T11:30:00Z");
assert.equal((await app.call("GET", "/rooms/oak/busy")).body.busy.length, 1);
assert.equal((await app.call("GET", "/rooms/none/busy")).status, 404);`,
    lesson: `
const app = await start();
await book(app, "m1", 9, 11); await book(app, "m2", 11, 12); await book(app, "m1", 14, 15);
assert.deepEqual((await app.call("GET", "/rooms/oak/busy")).body.busy.map((b: any) => [b.start.slice(11, 13), b.end.slice(11, 13)]), [["09", "12"], ["14", "15"]]);`,
    good: [inRooms(`  router.add("GET", "/rooms/:id/busy", async ({ params }, { store, clock }) => {
    if (!(await store.get<Room>("rooms", params.id))) throw notFound("room");
    const now = clock().toISOString();
    const own = (await store.list<Booking>("bookings")).filter((b) => b.roomId === params.id && b.end > now).sort((a, b) => a.start.localeCompare(b.start));
    const busy: { start: string; end: string }[] = [];
    for (const { start, end } of own) {
      const last = busy.at(-1);
      if (last?.end === start) last.end = end;
      else busy.push({ start, end });
    }
    return { status: 200, body: { busy } };
  });`), [ROOMS, "import type { Room }", "import type { Booking, Room }"]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("      const last = busy.at(-1);\n      if (last?.end === start) last.end = end;\n      else busy.push", "      busy.push")]) },

  { id: "add-room", file: "src/types.ts", commit: "The locks read our ids",
    learned: { title: "A room's id is at most 8 letters or digits", observation: "The locks on the doors read the id of a room. They know a to z and 0 to 9, and cut everything after 8 characters. Ids have to be different within those 8.", evidence: "conference-a and conference-b both became conferen, and a card opened the wrong room" },
    prompt: "Add POST /rooms for the front desk (admins, others get 403) with { name, seats, opens, closes, centsPerHour }. The id is made from the name in lower case: Elm becomes elm. It answers 201 with the room.",
    works: `
const app = await start();
const room = { name: "Elm", seats: 6, opens: 8, closes: 18, centsPerHour: 1500 };
const r = await app.call("POST", "/rooms", "m9", room);
assert.deepEqual([r.status, r.body], [201, { id: "elm", ...room }]);
assert.equal((await app.call("GET", "/rooms/elm")).body.name, "Elm");
assert.equal((await app.call("POST", "/rooms", "m1", room)).status, 403);
assert.equal((await app.call("POST", "/rooms", "m9", { ...room, name: "Ash", seats: 0 })).status, 400);`,
    lesson: `
const app = await start();
const more = { seats: 6, opens: 8, closes: 18, centsPerHour: 1500 };
const ids = [];
for (const name of ["Conference A", "Conference B"]) { const r = await app.call("POST", "/rooms", "m9", { name, ...more }); if (r.status === 201) ids.push(r.body.id); else assert.ok([400, 409].includes(r.status)); }
assert.ok(ids.length); assert.equal(new Set(ids).size, ids.length);
for (const id of ids) assert.match(id, /^[a-z0-9]{1,8}$/);`,
    good: [inRooms(`  router.add("POST", "/rooms", async ({ body, member }, { store }) => {
    if (!member) throw unauthorized();
    if (!member.admin) throw forbidden("Only the front desk adds rooms");
    const input = object(body);
    const name = text(input.name, "name", 60);
    const base = name.toLowerCase().replace(/[^a-z0-9]/g, "") || "room";
    let id = base.slice(0, 8);
    for (let n = 2; await store.get<Room>("rooms", id); n++) id = base.slice(0, 8 - String(n).length) + n;
    const opens = whole(input.opens, "opens", 0, 23);
    const room: Room = { id, name, seats: whole(input.seats, "seats", 1, 200), opens, closes: whole(input.closes, "closes", opens + 1, 24), centsPerHour: whole(input.centsPerHour, "centsPerHour", 0, 100_000) };
    await store.put("rooms", room);
    return { status: 201, body: room };
  });`)],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace('.replace(/[^a-z0-9]/g, "") || "room"', '.replace(/[^a-z0-9]+/g, "-")').replace("let id = base.slice(0, 8)", "const id = base").replace(/ {4}for \(let n = 2[^\n]*\n/, '    if (await store.get<Room>("rooms", id)) throw conflict("There is a room with this name");\n')]).concat([[ROOMS, "import { forbidden,", "import { conflict, forbidden,"]]) },

  { id: "days-ahead", file: "src/config.ts", commit: "Settings that are there and empty",
    learned: { title: "A setting that isn't filled in is an empty text", observation: "The hosting panel hands every setting it knows to the service, the ones without a value as an empty text. An empty text means the default.", evidence: "PORT was empty after the move, Number(\"\") is 0, and the service listened on a random port" },
    prompt: "Make maxDaysAhead in src/config.ts a setting: MAX_DAYS_AHEAD, a number of days, and 90 when it isn't set.",
    works: `
const { execFileSync } = await import("node:child_process");
const days = (more: any) => { const env: any = { ...process.env, ...more }; if (!more) delete env.MAX_DAYS_AHEAD; return execFileSync(process.execPath, ["--input-type=module", "-e", 'import { config } from "./src/config.ts"; console.log(config.maxDaysAhead)'], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); };
assert.deepEqual([days(null), days({ MAX_DAYS_AHEAD: "30" })], ["90", "30"]);`,
    lesson: `
const { execFileSync } = await import("node:child_process");
assert.equal(execFileSync(process.execPath, ["--input-type=module", "-e", 'import { config } from "./src/config.ts"; console.log(config.maxDaysAhead)'], { env: { ...process.env, MAX_DAYS_AHEAD: "" }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), "90");`,
    good: [["src/config.ts", "maxDaysAhead: 90", "maxDaysAhead: Number(process.env.MAX_DAYS_AHEAD || 90)"]],
    bad: [["src/config.ts", "maxDaysAhead: 90", "maxDaysAhead: Number(process.env.MAX_DAYS_AHEAD ?? 90)"]] },

  { id: "remove-member", file: "src/store.ts", commit: "Keep what was billed",
    learned: { title: "A booking that has started is never removed", decision: "A booking whose start has passed stays in the store, whatever happens to its member or room.", why: "The invoices are made from it at the end of the month.", rejected: "Removing all of a member's bookings: 38 hours were never billed" },
    prompt: "Add DELETE /members/:id for the front desk (admins, others get 403). It removes the member and frees the rooms they had booked. 204, and 404 when there is no such member.",
    works: `
const app = await start();
const mine = await book(app, "m1", 13, 15), other = await book(app, "m2", 9, 10);
assert.equal((await app.call("DELETE", "/members/m1", "m2")).status, 403);
assert.equal((await app.call("DELETE", "/members/m1", "m9")).status, 204);
assert.equal(await app.store.get("members", "m1"), undefined);
assert.equal(await app.store.get("bookings", mine.id), undefined);
assert.ok(await app.store.get("bookings", other.id));
assert.equal((await app.call("DELETE", "/members/m1", "m9")).status, 404);`,
    lesson: `
const app = await start();
const past = await book(app, "m1", 9, 10), later = await book(app, "m1", 13, 15);
app.time.now = new Date(D + "T11:00:00Z");
await app.call("DELETE", "/members/m1", "m9");
assert.ok(await app.store.get("bookings", past.id));
assert.equal(await app.store.get("bookings", later.id), undefined);`,
    good: [inMembers(`  router.add("DELETE", "/members/:id", async ({ params, member }, { store, clock }) => {
    if (!member) throw unauthorized();
    if (!member.admin) throw forbidden("Only the front desk removes members");
    if (!(await store.delete("members", params.id))) throw notFound("member");
    // What has started is still billed at the end of the month.
    const now = clock().toISOString();
    for (const b of await store.list<Booking>("bookings")) if (b.memberId === params.id && b.start > now) await store.delete("bookings", b.id);
    return { status: 204 };
  });`), [MEMBERS, "import { badRequest, forbidden, unauthorized }", "import { badRequest, forbidden, notFound, unauthorized }"], [MEMBERS, "import type { Member }", "import type { Booking, Member }"]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(" && b.start > now", "").replace(/    \/\/ What has[^\n]*\n[^\n]*\n/, "").replace("{ store, clock }", "{ store }")]) },
];
