import assert from "node:assert/strict";
import { test } from "node:test";
import { start } from "./help.ts";

const nine = { roomId: "oak", start: "2026-05-04T09:00:00Z", end: "2026-05-04T11:00:00Z" };

test("a member books a room and sees the booking", async () => {
  const app = await start();
  const made = await app.call("POST", "/bookings", { as: "m1", body: nine });
  assert.equal(made.status, 201);
  assert.equal(made.body.start, "2026-05-04T09:00:00.000Z");
  const mine = await app.call("GET", "/bookings", { as: "m1" });
  assert.deepEqual(mine.body.bookings.map((b: { id: string }) => b.id), [made.body.id]);
  assert.equal((await app.call("GET", `/bookings/${made.body.id}`, { as: "m1" })).status, 200);
  const mail = await app.store.list<{ to: string }>("outbox");
  assert.deepEqual(mail.map((m) => m.to), ["iris@example.test"]);
  await app.stop();
});

test("a room can't be booked twice for the same hour", async () => {
  const app = await start();
  await app.call("POST", "/bookings", { as: "m1", body: nine });
  const again = await app.call("POST", "/bookings", { as: "m2", body: { ...nine, start: "2026-05-04T10:00:00Z", end: "2026-05-04T12:00:00Z" } });
  assert.equal(again.status, 409);
  const after = await app.call("POST", "/bookings", { as: "m2", body: { ...nine, start: "2026-05-04T11:00:00Z", end: "2026-05-04T12:00:00Z" } });
  assert.equal(after.status, 201);
  await app.stop();
});

test("a booking has to make sense", async () => {
  const app = await start();
  const wrong = [
    { ...nine, start: "2026-05-04T09:30:00Z" },
    { ...nine, end: nine.start },
    { ...nine, start: "2026-05-04T06:00:00Z" },
    { ...nine, end: "2026-05-04T19:00:00Z" },
    { ...nine, start: "2026-12-04T09:00:00Z", end: "2026-12-04T10:00:00Z" },
    { roomId: "oak" },
  ];
  for (const body of wrong) assert.equal((await app.call("POST", "/bookings", { as: "m1", body })).status, 400);
  assert.equal((await app.call("POST", "/bookings", { as: "m1", body: { ...nine, roomId: "cellar" } })).status, 404);
  assert.equal((await app.call("POST", "/bookings", { body: nine })).status, 401);
  await app.stop();
});
